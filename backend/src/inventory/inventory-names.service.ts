import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { nameWords } from '../common/name-matching';
import { entryOfShortName, suggestCatalogEntry } from '../technologies/catalog/catalog-suggestion';
import { entryBearers } from '../technologies/catalog/entry-bearer';
import { shippedKeysWithNothingPublished, TechnologyCatalogService, type CatalogProduct } from '../technologies/catalog/technology-catalog.service';
import { kindAnd, RECORD_KINDS } from '../technologies/software-kind';
import { cveListEnabled } from '../vulnerabilities/cve-list-feed.service';
import { CveNamesService } from '../vulnerabilities/cve-names.service';
import { cveNameKey } from '../vulnerabilities/cve-record';
import { isBareProductName, NO_PRODUCT_KEYS, publisherOf, readProductName, sameReadProduct, signsOf, technologyNameOf } from '../vulnerabilities/cve-product-name';
import { buildMatcherIndex, type ExistingAsset, type NetboxMatcherIndex } from '../netbox/netbox-matcher';
import type { SoftwareProduct, SoftwareTarget } from './inventory.types';
import type { KnownAsset } from './server-recognition';
import { softwareIdentity, type SoftwareIdentity } from './software-name';
import { RULED_CVE_PRODUCTS } from './software-rules';
import { cveProductKeys, factsOf, isGeneric, isPublisher, NameIndex, nameKeys, onlyNamed, recognize, type Named, type RecognitionNames } from './software-recognition';

export type PublishedName = { vendor: string; product: string; cves: number };
export type TrackedSoftware = TechnologyRow & { application_id: string };
type TechnologyRow = { id: string; name: string; editor: string | null; catalog_key: string | null; cve_names: unknown };

const pairs = (names: unknown): Array<{ vendor: string; product: string }> =>
  (Array.isArray(names) ? names : []).filter((name) => name && typeof name.product === 'string').map(({ vendor, product }) => ({ vendor: String(vendor ?? ''), product }));

type NamedApplication = { id: string; name: string; editor: string | null; version: string | null };
const CLEAR_MS = 60 * 60 * 1000;
const CLEAR_KEPT = 20_000;
const clearKey = (tenantId: string, { name, editor, version }: NamedApplication) => JSON.stringify([tenantId, name, editor, version]);

/** What the recognition compares a reading with, read in a handful of queries whatever its size. */
@Injectable()
export class InventoryNamesService {
  /** What `clearApplications` answered: the published names of a whole workspace take a while to read, and change little. */
  private readonly clear = new Map<string, { clear: boolean; at: number }>();

  constructor(private readonly catalog: TechnologyCatalogService, private readonly cveNames: CveNamesService) {}

  /** `without`: the technologies and utilities to read the software as if they were not there. */
  async load(mg: EntityManager, tenantId: string, software: readonly SoftwareIdentity[], without: ReadonlySet<string> = new Set()): Promise<RecognitionNames> {
    const records: TechnologyRow[] = await mg.query(
      `SELECT id, name, editor, catalog_key, cve_names FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} ORDER BY item_number`, [tenantId],
    );
    const technologies = records.filter(({ id }) => !without.has(id));
    const applications: Array<{ id: string; name: string; editor: string | null; in_house: boolean }> = await mg.query(
      `SELECT id, name, editor, in_house FROM applications WHERE tenant_id = $1 AND lifecycle IS DISTINCT FROM 'retired' ORDER BY id`, [tenantId],
    );
    const known = new Map(applications.map((row) => [row.id, row]));
    const tracked = (await this.tracked(mg, tenantId)).filter(({ application_id }) => known.has(application_id));
    const tracking = new Set(tracked.map(({ application_id }) => application_id));
    // A technology of an entry that was split no longer speaks for its products once the workspace follows one of those that took its place.
    const replaced = (row: TechnologyRow) => !!row.catalog_key && !!this.catalog.shippedProduct(row.catalog_key)?.split_into?.some((key) => adopted.has(key));
    const adopted = new Map(technologies.filter((row) => row.catalog_key).map((row) => [row.catalog_key as string, row]));
    const byName = new Map(technologies.map((row) => [row.name.trim().toLowerCase(), row]));
    const products = Array.from((await this.catalog.effectiveProducts(mg)).values()).filter((product) => product.mode !== 'subscribed');

    const ofTechnology = (row: TechnologyRow): SoftwareTarget => ({ kind: 'technology', id: row.id });
    const bearerOf = entryBearers(technologies);
    const ofCatalog: RecognitionNames['ofCatalog'] = (key) => {
      const technology = adopted.get(key);
      const product = products.find((entry) => entry.key === key);
      const names = product ? namesOf(product) : [];
      if (technology) return { target: ofTechnology(technology), sure: true, names };
      if (!product) return null;
      const bearer = bearerOf(product);
      if (bearer) return { target: ofTechnology(bearer), sure: true, names };
      // Adopting an entry completes the technology typed under its name: only when it is the same product.
      const typed = byName.get(product.name.trim().toLowerCase());
      if (typed && (typed.catalog_key || !sameReadProduct(readProductName({ vendor: typed.editor, product: typed.name }), readProductName({ vendor: product.editor, product: product.name })))) {
        return { target: ofTechnology(typed), sure: false, names };
      }
      return { target: { kind: 'catalog', key, name: product.name, editor: product.editor }, sure: true, names };
    };

    const suggest = catalogSuggester(products);

    // Rules answer for the packages: only the other names are looked for on CVE.org.
    const keys = software.filter((item) => !item.package_format && !item.component)
      .flatMap((item) => cveProductKeys(readProductName({ vendor: item.publisher, product: item.name })));
    const published = await this.published(mg, [...keys, ...RULED_CVE_PRODUCTS]);
    const cve: Named[] = published.map((name) => ({ target: cveTarget(name), read: readProductName(name), weight: name.cves }));
    return {
      technologies: new NameIndex(technologies.flatMap((row) => [{ vendor: row.editor, product: row.name }, ...(replaced(row) ? [] : pairs(row.cve_names))]
        .map((name) => ({ target: ofTechnology(row), read: readProductName(name), weight: 0 })))),
      catalog: new NameIndex(products.filter((product) => !adopted.has(product.key)).flatMap((product) => {
        const bearer = bearerOf(product);
        const target: SoftwareTarget = bearer ? ofTechnology(bearer) : { kind: 'catalog', key: product.key, name: product.name, editor: product.editor };
        return [{ vendor: product.editor, product: product.name }, ...pairs(product.cve_names)].map((name) => ({ target, read: readProductName(name), weight: 0 }));
      })),
      suggested: (item) => {
        const product = suggest({ name: item.name, editor: item.publisher });
        const entry = product && ofCatalog(product.key);
        if (!product || !entry) return null;
        const { same_publisher } = factsOf(item, namesOf(product));
        return { target: entry.target, sure: entry.sure && same_publisher === true };
      },
      cve: new NameIndex(cve),
      applications: new NameIndex(applications.map(({ id, name }) => ({ target: { kind: 'application', id }, read: readProductName({ vendor: null, product: name }), weight: 0 }))),
      application: (id) => { const row = known.get(id); return row ? { id, editor: row.editor, in_house: row.in_house, tracks: tracking.has(id) } : null; },
      followers: (product) => tracked.filter((row) => isProduct(row, product)).map(({ application_id }) => application_id),
      ofCatalog,
      // The names the rules lead to are always looked for: none of them, and the list is off or not read yet.
      cveList: published.length > 0,
      ofCve: (vendor, product) => {
        const held = technologies.find((row) => pairs(row.cve_names).some((name) => cveNameKey(name.vendor) === cveNameKey(vendor) && cveNameKey(name.product) === cveNameKey(product)));
        const found = published.find((name) => cveNameKey(name.vendor) === cveNameKey(vendor) && cveNameKey(name.product) === cveNameKey(product));
        return held ? ofTechnology(held) : found ? cveTarget(found) : null;
      },
    };
  }

  /** What the name and the publisher of each of these say by themselves, as if the workspace had no record. */
  async read(mg: EntityManager, tenantId: string, software: readonly SoftwareIdentity[]): Promise<Array<ReturnType<typeof recognize>>> {
    if (software.length === 0) return [];
    const nobody = new NameIndex([]);
    const names: RecognitionNames = { ...(await this.load(mg, tenantId, software)), technologies: nobody, applications: nobody, followers: () => [], application: () => null };
    return software.map((item) => recognize(item, names));
  }

  /** Those of these applications whose product is clear, asked to nobody: one product alone, not an operating system, and whose vulnerabilities are published under its name. */
  async clearApplications(mg: EntityManager, tenantId: string, applications: readonly NamedApplication[]): Promise<Set<string>> {
    const now = Date.now();
    const found = new Set<string>();
    const unread: NamedApplication[] = [];
    for (const app of applications) {
      const answer = this.clear.get(clearKey(tenantId, app));
      if (!answer || now - answer.at >= CLEAR_MS) unread.push(app);
      else if (answer.clear) found.add(app.id);
    }
    if (unread.length > 0) {
      const clear = await this.readClear(mg, tenantId, unread);
      if (this.clear.size + unread.length > CLEAR_KEPT) this.clear.clear();
      for (const app of unread) this.clear.set(clearKey(tenantId, app), { clear: clear.has(app.id), at: now });
      for (const id of clear) found.add(id);
    }
    return found;
  }

  private async readClear(mg: EntityManager, tenantId: string, applications: readonly NamedApplication[]): Promise<Set<string>> {
    const named = applications.flatMap((app) => {
      const software = softwareIdentity({ name: app.name, publisher: app.editor, version: app.version });
      return software ? [{ app, software }] : [];
    });
    const read = await this.read(mg, tenantId, named.map(({ software }) => software));
    const all = this.catalog.all();
    const suggest = catalogSuggester(all);
    const unpublished = shippedKeysWithNothingPublished();
    // The records that would tell nothing more: a system, or one under whose name nothing is published.
    const silent = new Set((await mg.query(
      `SELECT id FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND (family = 'operating_system' OR (catalog_key = ANY($2::text[]) AND cardinality(cpe_products) = 0 AND cve_names = '[]'))`,
      [tenantId, unpublished],
    )).map((row: { id: string }) => row.id));
    return new Set(named.filter(({ app, software }, at) => {
      const { reason, candidates } = read[at];
      const target = read[at].target ?? (reason === 'publisher_missing' || reason === 'publisher_differs' ? onlyNamed(software.name, candidates, reason === 'publisher_differs') : null);
      if (target?.kind === 'technology') return !silent.has(target.id);
      const entry = target?.kind === 'catalog' ? this.catalog.shippedProduct(target.key) : suggest(app) ?? entryOfShortName(app, all);
      if (entry && (entry.family === 'operating_system' || unpublished.includes(entry.key))) return false;
      return !!entry || target?.kind === 'cve_name';
    }).map(({ app }) => app.id));
  }

  /** The software each application follows (`kind = 'application'`), one at most. */
  tracked(mg: EntityManager, tenantId: string): Promise<TrackedSoftware[]> {
    return mg.query(
      `SELECT l.application_id, t.id, t.name, t.editor, t.catalog_key, t.cve_names FROM application_technologies l
         JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
        WHERE l.tenant_id = $1 ORDER BY l.application_id, t.item_number`, [tenantId],
    );
  }

  /**
   * What a target is in the workspace of now: the technology or the utility that answers for it (an entry adopted, a name
   * typed since), or the name a new one takes. `completes`: a technology typed by hand under the name of a
   * catalog entry, or that bears a published name of it, which adopting the entry fills in.
   */
  async resolver(mg: EntityManager, tenantId: string): Promise<(target: SoftwareTarget) => { technology: string | null; completes: boolean; name: string }> {
    const rows: Array<Pick<TechnologyRow, 'id' | 'name' | 'catalog_key' | 'cve_names'>> = await mg.query(`SELECT id, name, catalog_key, cve_names FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)}`, [tenantId]);
    const byKey = new Map(rows.map((row) => [row.catalog_key, row]));
    const byName = new Map(rows.map((row) => [row.name.trim().toLowerCase(), row]));
    const bearerOf = entryBearers(rows);
    const published = await this.cveNames.resolver(mg, tenantId);
    return (target) => {
      if (target.kind === 'technology' || target.kind === 'application' || target.kind === 'new_application') return { technology: target.kind === 'technology' ? target.id : null, completes: false, name: '' };
      if (target.kind === 'cve_name') {
        const { name, technology } = published(target);
        return { technology: technology?.id ?? null, completes: false, name: byName.has(target.name.trim().toLowerCase()) ? name : target.name };
      }
      const adopted = target.kind === 'catalog' ? byKey.get(target.key) : undefined;
      const entry = target.kind === 'catalog' ? this.catalog.shippedProduct(target.key) : null;
      const row = adopted ?? byName.get(target.name.trim().toLowerCase()) ?? (entry ? bearerOf(entry) : null);
      return { technology: row?.id ?? null, completes: target.kind === 'catalog' && !adopted && !!row, name: target.name };
    };
  }

  /** The published names of these products, with how many CVE each has. Nothing when the CVE.org list is off. */
  async published(mg: EntityManager, productKeys: readonly string[]): Promise<PublishedName[]> {
    const keys = Array.from(new Set(productKeys.map(cveNameKey))).filter((key) => !NO_PRODUCT_KEYS.includes(key));
    if (!cveListEnabled() || keys.length === 0) return [];
    const rows: Array<{ vendor: string; product: string; cves: number }> = await mg.query(
      `SELECT mode() WITHIN GROUP (ORDER BY a.vendor) AS vendor, mode() WITHIN GROUP (ORDER BY a.product) AS product, count(DISTINCT a.cve_id)::int AS cves
         FROM vulnerability_cve_affected a
         JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id AND r.state = 'published'
        WHERE a.product_key = ANY($1::text[]) AND a.vendor_key <> '' AND length(a.vendor) <= 200 AND length(a.product) <= 200
        GROUP BY a.vendor_key, a.product_key`,
      [keys],
    );
    return rows.map((row) => ({ vendor: row.vendor.trim(), product: row.product.trim(), cves: Number(row.cves) }));
  }

  /**
   * The spellings of one published product: a technology created from it carries them all. Most records may
   * name the product as its own publisher (`7-Zip / 7-Zip`, by Igor Pavlov). That name is added when the
   * vendor of the first one is a publisher the inventories give (`publishers`), and from that name, those of
   * these publishers: a fork, a plugin or another product of the same name is left out.
   */
  async spellings(mg: EntityManager, name: { vendor: string; product: string }, publishers: ReadonlyArray<string | null> = []): Promise<Array<{ vendor: string; product: string }>> {
    const read = readProductName(name);
    const own = new Set(nameKeys(read).filter((key) => !isBareProductName(key) && !isGeneric(key)));
    const itself = ({ vendor, product }: { vendor: string; product: string }) => cveNameKey(vendor) === cveNameKey(product);
    const given = (vendor: string) => publishers.some((publisher) => isPublisher(vendor, publisher));
    const found = (await this.published(mg, cveProductKeys(read))).filter((other) => sameReadProduct(read, readProductName(other))
      || (own.has(readProductName({ vendor: null, product: other.product }).words.join(' ')) && signsOf(other.product) === signsOf(name.product) && (itself(other) ? given(name.vendor) : itself(name) && given(other.vendor))));
    const key = (other: { vendor: string; product: string }) => `${cveNameKey(other.vendor)}|${cveNameKey(other.product)}`;
    return [{ vendor: name.vendor, product: name.product }, ...found.sort((a, b) => b.cves - a.cves).filter((other) => key(other) !== key(name)).map(({ vendor, product }) => ({ vendor, product }))].slice(0, 10);
  }

  /** The records a machine may be: no cluster, which is several machines. */
  async servers(mg: EntityManager, tenantId: string): Promise<{ index: NetboxMatcherIndex; assets: Map<string, KnownAsset> }> {
    const rows: ExistingAsset[] = await mg.query(
      `SELECT a.id, a.name, a.asset_reference, a.status, a.kind, a.location_id, a.sub_location_id, a.hostname, a.domain, a.fqdn, NULL AS operating_system,
              a.ip_addresses, h.serial_number, h.manufacturer, h.model, h.rack_location, h.rack_unit
         FROM assets a LEFT JOIN asset_hardware_info h ON h.asset_id = a.id AND h.tenant_id = a.tenant_id
        WHERE a.tenant_id = $1 AND NOT a.is_cluster`,
      [tenantId],
    );
    return { index: buildMatcherIndex(rows), assets: new Map(rows.map((row) => [row.id, row])) };
  }
}

/** The names of an entry, each with who publishes it: its own, the NVD's and CVE.org's. */
const namesOf = (product: Pick<CatalogProduct, 'name' | 'editor' | 'cpe_products' | 'cve_names'>) => [
  { vendor: product.editor, product: product.name },
  ...product.cpe_products.map((cpe) => { const [, vendor = '', name = ''] = cpe.replace(/_/g, ' ').split(':'); return { vendor, product: name }; }),
  ...pairs(product.cve_names),
];

/** Whether the software an application follows is this product: its entry of the catalog, one of its published names, or its name. */
export function isProduct(row: Omit<TechnologyRow, 'id'>, product: SoftwareProduct): boolean {
  if (product.kind === 'catalog' && row.catalog_key) return row.catalog_key === product.key;
  if (product.kind === 'cve_name' && pairs(row.cve_names).some((name) => cveNameKey(name.vendor) === cveNameKey(product.vendor) && cveNameKey(name.product) === cveNameKey(product.product))) return true;
  return row.name.trim().toLowerCase() === product.name.trim().toLowerCase();
}

const NOTHING_TAKEN = { keys: new Set<string>(), names: new Set<string>() };

/**
 * `suggestCatalogEntry` for the thousands of names of a reading. It compares what is left of two names
 * without their publisher's words in front: only the entries that share the end of one of theirs can
 * answer, and the others are not read. A technology of the workspace that has the entry takes nothing
 * away from it: the software is that technology (`ofCatalog`).
 */
export function catalogSuggester(products: readonly CatalogProduct[]): (technology: { name: string; editor: string | null }) => CatalogProduct | null {
  const endsOf = (name: string) => { const words = nameWords(name); return words.map((_, index) => words.slice(index).join('')); };
  const byEnd = new Map<string, CatalogProduct[]>();
  for (const product of products) {
    for (const end of new Set(namesOf(product).flatMap((name) => endsOf(name.product)))) byEnd.set(end, [...(byEnd.get(end) ?? []), product]);
  }
  return (technology) => {
    const near = new Set(endsOf(technology.name).flatMap((end) => byEnd.get(end) ?? []));
    return near.size > 0 ? suggestCatalogEntry(technology, Array.from(near), NOTHING_TAKEN) : null;
  };
}

function cveTarget({ vendor, product }: PublishedName): SoftwareTarget {
  return { kind: 'cve_name', vendor, product, name: technologyNameOf({ vendor, product }), editor: publisherOf(vendor) };
}
