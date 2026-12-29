import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { nameWords } from '../common/name-matching';
import { suggestCatalogEntry } from '../technologies/catalog/catalog-suggestion';
import { TechnologyCatalogService, type CatalogProduct } from '../technologies/catalog/technology-catalog.service';
import { kindAnd, RECORD_KINDS } from '../technologies/software-kind';
import { cveListEnabled } from '../vulnerabilities/cve-list-feed.service';
import { CveNamesService } from '../vulnerabilities/cve-names.service';
import { cveNameKey } from '../vulnerabilities/cve-record';
import { isBareProductName, NO_PRODUCT_KEYS, publisherOf, readProductName, sameReadProduct, signsOf, technologyNameOf } from '../vulnerabilities/cve-product-name';
import { buildMatcherIndex, type ExistingAsset, type NetboxMatcherIndex } from '../netbox/netbox-matcher';
import type { SoftwareProduct, SoftwareTarget } from './inventory.types';
import type { KnownAsset } from './server-recognition';
import type { SoftwareIdentity } from './software-name';
import { RULED_CVE_PRODUCTS } from './software-rules';
import { cveProductKeys, factsOf, isGeneric, isPublisher, NameIndex, nameKeys, type Named, type RecognitionNames } from './software-recognition';

export type PublishedName = { vendor: string; product: string; cves: number };
export type TrackedSoftware = TechnologyRow & { application_id: string };
type TechnologyRow = { id: string; name: string; editor: string | null; catalog_key: string | null; cve_names: unknown };

const pairs = (names: unknown): Array<{ vendor: string; product: string }> =>
  (Array.isArray(names) ? names : []).filter((name) => name && typeof name.product === 'string').map(({ vendor, product }) => ({ vendor: String(vendor ?? ''), product }));

/** What the recognition compares a reading with, read in a handful of queries whatever its size. */
@Injectable()
export class InventoryNamesService {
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
    const adopted = new Map(technologies.filter((row) => row.catalog_key).map((row) => [row.catalog_key as string, row]));
    const byName = new Map(technologies.map((row) => [row.name.trim().toLowerCase(), row]));
    const products = Array.from((await this.catalog.effectiveProducts(mg)).values()).filter((product) => product.mode !== 'subscribed');

    const ofTechnology = (row: TechnologyRow): SoftwareTarget => ({ kind: 'technology', id: row.id });
    // A record without an entry that bears a published name of one is that product, whatever it is called:
    // `Acrobat Reader` for Adobe Acrobat Reader. Two of them, as Firefox and its ESR, do not say which.
    const nameKey = ({ vendor, product }: { vendor: string; product: string }) => `${cveNameKey(vendor)}|${cveNameKey(product)}`;
    const bearers = new Map<string, TechnologyRow[]>();
    for (const row of technologies) {
      if (!row.catalog_key) for (const key of new Set(pairs(row.cve_names).map(nameKey))) bearers.set(key, [...(bearers.get(key) ?? []), row]);
    }
    const bearerOf = (product: CatalogProduct): TechnologyRow | null => {
      const rows = new Set(pairs(product.cve_names).flatMap((name) => bearers.get(nameKey(name)) ?? []));
      return rows.size === 1 ? Array.from(rows)[0] : null;
    };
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
      technologies: new NameIndex(technologies.flatMap((row) => [{ vendor: row.editor, product: row.name }, ...pairs(row.cve_names)]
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
   * catalog entry, which adopting the entry fills in.
   */
  async resolver(mg: EntityManager, tenantId: string): Promise<(target: SoftwareTarget) => { technology: string | null; completes: boolean; name: string }> {
    const rows: Array<Pick<TechnologyRow, 'id' | 'name' | 'catalog_key'>> = await mg.query(`SELECT id, name, catalog_key FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)}`, [tenantId]);
    const byKey = new Map(rows.map((row) => [row.catalog_key, row]));
    const byName = new Map(rows.map((row) => [row.name.trim().toLowerCase(), row]));
    const published = await this.cveNames.resolver(mg, tenantId);
    return (target) => {
      if (target.kind === 'technology' || target.kind === 'application' || target.kind === 'new_application') return { technology: target.kind === 'technology' ? target.id : null, completes: false, name: '' };
      if (target.kind === 'cve_name') {
        const { name, technology } = published(target);
        return { technology: technology?.id ?? null, completes: false, name: byName.has(target.name.trim().toLowerCase()) ? name : target.name };
      }
      const adopted = target.kind === 'catalog' ? byKey.get(target.key) : undefined;
      const row = adopted ?? byName.get(target.name.trim().toLowerCase());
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
