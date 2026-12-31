import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { addedCpeProducts, TechnologyCpeEvents } from '../technology-cpe-events';
import type { EntityManager } from 'typeorm';
import { AuditService, type AuditSourceOptions } from '../../audit/audit.service';
import { Features } from '../../config/features';
import { writingLanguage } from '../../common/workspace-language';
import { allocateItemNumbers } from '../../common/item-number.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { catalogCveNames, cveNameIdentity, sortCveNames, type CveName } from '../../vulnerabilities/cve-affected-rules';
import { cveNameMatches } from '../../vulnerabilities/cve-record';
import { defaultVulnerabilityAlerts } from '../../vulnerabilities/vulnerability-alerts';
import { readVulnerabilitySettings } from '../../vulnerabilities/vulnerability-settings.service';
import { hostingTypeOfMode, isCloudHostingType, resolveHostingType } from '../hosting-type';
import { everyKind, kindAnd, namespaceOf, RECORD_KINDS, softwareReference, type RecordKind, type SoftwareKind } from '../software-kind';
import { readSoftware, recordReference, VERSION_COLUMNS, type TechnologyVersionRow } from '../technology-rows';
import { catalogFamilyForTenant, completeTypedVersion, lowerSorted, mergeProduct, offeredState, validCatalogVersion, valuesOf } from './catalog-releases';
import { entryBearers } from './entry-bearer';
// The JSON file has its own name: under ts-node, Node resolves `./x` to `x.json` before `x.ts`.
import * as shipped from './technologies.catalog.json';
// Written for KANAP and kept apart from the catalog, which the script rebuilds from endoflife.date.
import * as shippedDescriptions from './technologies.descriptions.json';

export type CatalogVersion = {
  key: string;
  label: string;
  cpe_version: string | null;
  build_prefixes: string[];
  release_date: string | null;
  standard_support_end: string | null;
  extended_support_end: string | null;
  /** Page this version's dates were read from. Present on a product maintained by KANAP. */
  source_url?: string;
  /** Day those dates were last checked (`YYYY-MM-DD`). Present on a product maintained by KANAP. */
  checked_on?: string;
  /** The vendor states there is no planned end of support. Both end dates are then null. */
  no_planned_end?: boolean;
  /** The last number published in the cycle (`9.0.125`), in the cache alone (`technology_catalog_products`). */
  latest?: string;
};

export type CatalogProduct = {
  key: string;
  name: string;
  editor: string;
  family: string;
  /** What an adoption creates when nobody says it: a common tool of the servers. Absent: a technology. */
  kind?: 'utility';
  /** Installed or subscribed: the adoption writes the hosting type it stands for (`hosting-type.ts`). */
  mode: 'installed' | 'subscribed';
  /** A code of the default hosting types, when the entry names one: it wins over `mode`. */
  hosting_type?: string;
  cpe_products: string[];
  /**
   * CVE.org names the publisher writes, copied onto an adopted technology and kept by the sync
   * the same way as `cpe_products`. Absent: the entry names none.
   */
  cve_names?: CveName[];
  /**
   * Set when the entry has no CPE identifier on purpose (the reason). An empty `cpe_products`
   * without it is not a withdrawal: the sync keeps the identifiers and logs the pass.
   */
  noCpe?: string | true;
  /**
   * The entries that took the place of this one, which joined several products. It serves the technologies
   * that follow it (their versions, their identifiers) and is offered to nobody else (`OFFERED_PRODUCTS`).
   */
  split_into?: string[];
  source_url: string | null;
  /**
   * Day the vendor last updated the lifecycle page. Present on a product maintained by KANAP,
   * null when the page states none. Absent on an endoflife.date entry.
   */
  source_updated?: string | null;
  /**
   * Page where the distributor tracks vulnerabilities of an operating system. Copied into the
   * shipped file. Absent for Windows Server, CentOS, AIX, IBM i and Solaris.
   */
  security_tracker?: string;
  versions: CatalogVersion[];
};

type Opts = {
  manager: EntityManager;
  tenantId: string;
  userId?: string | null;
  /** The audit row's source: the screen leaves it out (`user`), Plaid names its preview. */
  audit?: AuditSourceOptions;
  /** What the record adopted is; what the entry says when left out. */
  kind?: SoftwareKind;
};

/** A record without an entry that an adoption would complete, with the labels of its versions. */
type Completion = { ref: string; id: string; kind: RecordKind; labels: Set<string>; description: string | null };

/**
 * What an assistant adoption announced, checked again under the advisory lock before anything is
 * written: a new record, or the hand-typed record the card said the adoption completes.
 */
export type AdoptExpectation =
  | { mode: 'create' }
  | { mode: 'complete'; technologyId: string };

/** A cached product read longer ago than this (a product that keeps failing) gives way to the shipped file. */
export const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** The languages of the catalog descriptions. */
export type CatalogLanguage = 'en' | 'fr' | 'de' | 'es';
type Descriptions = Record<string, Partial<Record<CatalogLanguage, string>>>;

/**
 * The starting catalog of technologies KANAP ships (`technologies.catalog.json`, built by
 * `scripts/technologies/build-catalog.mjs` from endoflife.date and from the KANAP-maintained files
 * in `curated/`, MIT license for the endoflife.date part). It is offered, never
 * imposed: nothing is written until a tenant adopts an entry, which creates the technology, its
 * versions and its CPE identifiers. The catalog is living (lot C4): the versions endoflife.date
 * published since the shipped file was built come from the platform cache
 * `technology_catalog_products` (`effectiveProducts`), and the scheduled task `technology-catalog`
 * (`technology-catalog-sync.service.ts`) keeps the adopted technologies up to date
 * (`technologies.catalog_key`, `technologies.catalog_state`, `technology_versions.catalog_key`).
 */
const SHIPPED_PRODUCTS = (shipped as unknown as { products: CatalogProduct[] }).products;
/** The entries a search, a list or a likeness may propose: the one place that reads `split_into`. */
const OFFERED_PRODUCTS = SHIPPED_PRODUCTS.filter((product) => !product.split_into);
/** The names of the entries each one took the place of: a search for `vSphere` finds ESXi and vCenter Server. */
const FORMER_NAMES = new Map(SHIPPED_PRODUCTS.flatMap((product) => (product.split_into ?? []).map((key): [string, string] => [key, product.name.toLowerCase()])));
const SHIPPED_BY_KEY = new Map(SHIPPED_PRODUCTS.map((product) => [product.key, product]));
/** The end of the day the shipped file was read from endoflife.date (`source.retrieved_on`). */
const SHIPPED_AT = Date.parse(`${(shipped as unknown as { source?: { retrieved_on?: string } }).source?.retrieved_on ?? '1970-01-01'}T23:59:59.999Z`);

/**
 * The name of the catalog entry `key`, as the catalog screen shows it (the same in every
 * language; the living catalog changes versions, never a name), or null for a key the shipped
 * file does not hold.
 */
export function catalogEntryName(key: string | null | undefined): string | null {
  return (key && SHIPPED_BY_KEY.get(key)?.name) || null;
}

/** The keys of the catalog entries whose name contains `text`, without case. */
export function catalogKeysNameContaining(text: string): string[] {
  const needle = text.trim().toLowerCase();
  return needle ? SHIPPED_PRODUCTS.filter((product) => product.name.toLowerCase().includes(needle)).map((product) => product.key) : [];
}

/**
 * `product:version` keys whose shipped version says the vendor plans no end and stores both
 * dates empty. The end-of-support report leaves those versions out of the missing-date gaps.
 */
export function shippedKeysWithoutPlannedEnd(): readonly string[] {
  const keys: string[] = [];
  for (const product of SHIPPED_PRODUCTS) {
    for (const version of product.versions) {
      if (version.no_planned_end === true && version.standard_support_end == null && version.extended_support_end == null) {
        keys.push(`${product.key}:${version.key}`);
      }
    }
  }
  return keys;
}

/** The entries checked by hand under whose name nothing is published (`noCpe`): there is no identifier to add to them. */
export function shippedKeysWithNothingPublished(): readonly string[] {
  return SHIPPED_PRODUCTS.filter((product) => product.noCpe && product.cpe_products.length === 0 && !product.cve_names?.length).map((product) => product.key);
}

/**
 * The entries of the living catalog by key: the shipped ones, with the versions and dates of the
 * platform cache (`mergeProduct`) when it holds them. `keys` limits the read to those entries, a key
 * the shipped file does not hold gives none; without them, those on offer. The cache names no tenant: any manager reads it.
 *
 * The shipped file stays the base: a cached product counts only while the gate
 * `TECHNOLOGY_CATALOG_SYNC_ENABLED` is on, when it was read after the day the shipped file was
 * built (a newer KANAP version brings newer data), and when it was read less than
 * `CACHE_MAX_AGE_MS` before `now` (a product that keeps failing falls back to the shipped file).
 */
export async function effectiveCatalogProducts(
  manager: Pick<EntityManager, 'query'>,
  keys?: readonly string[],
  opts: { now?: number } = {},
): Promise<Map<string, CatalogProduct>> {
  const wanted = keys ? keys.filter((key) => SHIPPED_BY_KEY.has(key)) : OFFERED_PRODUCTS.map((p) => p.key);
  const since = Math.max(SHIPPED_AT, (opts.now ?? Date.now()) - CACHE_MAX_AGE_MS);
  const rows: Array<{ catalog_key: string; versions: CatalogVersion[] }> = wanted.length && Features.TECHNOLOGY_CATALOG_SYNC_ENABLED
    ? await manager.query(
      `SELECT catalog_key, versions FROM technology_catalog_products
        WHERE catalog_key = ANY($1::text[]) AND last_success_at > $2`,
      [wanted, new Date(since)],
    )
    : [];
  // Only versions that can be written as they stand: an adoption or a sync never fails on the cache.
  const live = new Map(rows.map((row) => [row.catalog_key, Array.isArray(row.versions) ? row.versions.filter(validCatalogVersion) : null]));
  return new Map(wanted.map((key) => [key, mergeProduct(SHIPPED_BY_KEY.get(key)!, live.get(key) ?? null)]));
}

/** The catalog search: the name (or that of the entry it was part of), the editor, or a name the product's CVE records use, which leads to its entry and to no second technology. */
export function matchesSearch(product: CatalogProduct, needle: string): boolean {
  return product.name.toLowerCase().includes(needle)
    || !!FORMER_NAMES.get(product.key)?.includes(needle)
    || product.editor.toLowerCase().includes(needle)
    || (product.cve_names ?? []).some((name) => cveNameMatches(name, needle));
}

@Injectable()
export class TechnologyCatalogService {
  private readonly products: CatalogProduct[] = OFFERED_PRODUCTS;
  private readonly byKey = SHIPPED_BY_KEY;
  private readonly descriptions = (shippedDescriptions as unknown as { descriptions: Descriptions }).descriptions;

  constructor(
    private readonly audit: AuditService,
    private readonly itOps: ItOpsSettingsService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {}

  /** The hosting type an entry stands for: its own, else the one of its mode. */
  private hostingTypeOf(product: CatalogProduct): string {
    return product.hosting_type?.trim().toLowerCase() || hostingTypeOfMode(product.mode);
  }

  /** Every entry on offer. */
  all(): readonly CatalogProduct[] {
    return this.products;
  }

  /** The keys of every entry, those that are no longer offered among them: what a technology may follow. */
  keys(): string[] {
    return Array.from(this.byKey.keys());
  }

  /** The shipped entry `key`. */
  shippedProduct(key: string): CatalogProduct | undefined {
    return this.byKey.get(key);
  }

  /** `effectiveCatalogProducts`, for the callers that hold the service. */
  effectiveProducts(manager: EntityManager, keys?: readonly string[], opts: { now?: number } = {}): Promise<Map<string, CatalogProduct>> {
    return effectiveCatalogProducts(manager, keys, opts);
  }

  /** The short description of an entry in `language`, in English when that one is missing. */
  description(key: string, language: CatalogLanguage): string | null {
    const texts = this.descriptions[key];
    return texts?.[language]?.trim() || texts?.en?.trim() || null;
  }

  /** The short description written in `language` only, null when that language has none. */
  textIn(key: string, language: CatalogLanguage): string | null {
    return this.descriptions[key]?.[language]?.trim() || null;
  }

  /** The editors the catalog names, once each. */
  editors(): string[] {
    return Array.from(new Set(this.products.map((product) => product.editor)));
  }

  /**
   * The CVE.org names the living catalog's entries carry (`names`), and what the entries that match
   * `q` are called, their own name and every name without a version (`listed`): the products the
   * published names are compared with. Without `q`, every entry. `entry` is the entry's name.
   */
  async cveNames(manager: EntityManager, q?: string) {
    const products = Array.from((await this.effectiveProducts(manager)).values());
    const needle = String(q ?? '').trim().toLowerCase();
    return {
      names: products.flatMap((product) => (product.cve_names ?? []).map(({ vendor, product: name }) => ({ vendor, product: name, entry: product.name }))),
      listed: products.filter((product) => !needle || matchesSearch(product, needle)).flatMap((product) => [
        { vendor: product.editor, product: product.name },
        ...(product.cve_names ?? []).filter((name) => !name.version),
      ].map(({ vendor, product: name }) => ({ vendor, product: name, entry: product.name }))),
    };
  }

  /**
   * The entries the tenant has not adopted (`items`): no technology with its catalog key, nor a
   * technology of its name already tied to the catalog. A technology typed by hand under the entry's
   * name keeps the entry on offer: adopting it completes that technology (`adopt`). Each item carries
   * `completes`, the reference (`TEC-<item_number>`) of that hand-typed technology, compared without
   * case, or null. Filtered by `q` (name, editor, or a CVE.org name of
   * the entry) and `family`, sorted by name. `family` is the family
   * an adoption would write (`catalogFamilyForTenant`), so a catalog family the tenant does not list
   * is offered under the code the tenant would actually receive. An entry that is a utility (`kind`) is
   * left out until a search finds it: the list without a search is what applications may depend on.
   *
   * `adopted` is the same search over the entries the tenant already holds by catalog key
   * (`{ key, name, editor, family, family_label, reference, id }`, sorted by name). `reference` and
   * `id` are that technology. It is empty when `q` is blank, so an empty search does not list every
   * technology the tenant already has. `items` stays the entries still on offer.
   */
  async notAdopted(filters: { q?: string; family?: string; language?: unknown; attach?: { key: string; technologyId: string } }, opts: Opts) {
    const language = await writingLanguage(opts.manager, opts.tenantId, opts.userId, filters.language);
    const rows: Array<{ id: string; kind: RecordKind; catalog_key: string | null; cve_names: unknown; name: string; item_number: number | null; description: string | null }> = await opts.manager.query(
      `SELECT id, kind, catalog_key, cve_names, name, item_number, description FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)}`,
      [opts.tenantId],
    );
    const versionRows: Array<{ technology_id: string; label: string }> = await opts.manager.query(
      `SELECT technology_id, label FROM technology_versions WHERE tenant_id = $1`,
      [opts.tenantId],
    );
    const labelsByTechnology = new Map<string, string[]>();
    for (const row of versionRows) {
      const labels = labelsByTechnology.get(row.technology_id) ?? [];
      labels.push(row.label);
      labelsByTechnology.set(row.technology_id, labels);
    }
    const keys = new Set(rows.map((row) => row.catalog_key).filter(Boolean));
    const names = new Set(rows.filter((row) => row.catalog_key).map((row) => row.name.trim().toLowerCase()));
    const adoptedByKey = new Map<string, { id: string; kind: RecordKind; reference: string }>();
    for (const row of rows) {
      if (!row.catalog_key) continue;
      const reference = softwareReference(row.kind, row.item_number);
      if (!reference) continue;
      adoptedByKey.set(row.catalog_key, { id: row.id, kind: row.kind, reference });
    }
    const bearerOf = entryBearers(rows);
    const completesById = new Map<string, Completion>();
    const completesByName = new Map<string, Completion>();
    // `attach`: the hand-typed technology that entry would complete whatever its name (the proposal).
    let attached: Completion | null = null;
    for (const row of rows) {
      if (row.catalog_key) continue;
      const completion = {
        ref: softwareReference(row.kind, row.item_number)!,
        id: row.id,
        kind: row.kind,
        labels: new Set((labelsByTechnology.get(row.id) ?? []).map((label) => label.trim().toLowerCase())),
        description: row.description,
      };
      completesByName.set(row.name.trim().toLowerCase(), completion);
      completesById.set(row.id, completion);
      if (row.id === filters.attach?.technologyId) attached = completion;
    }
    const needle = String(filters.q ?? '').trim().toLowerCase();
    const family = String(filters.family ?? '').trim();
    const { hostingTypes, technologyFamilies } = await this.itOps.getSettings(opts.tenantId, { manager: opts.manager });
    const living = await this.effectiveProducts(opts.manager, Array.from(new Set([...this.products.map((product) => product.key), ...rows.flatMap((row) => row.catalog_key ?? [])])));
    const items = Array.from(living.values())
      .filter((product) => !keys.has(product.key) && !names.has(product.name.toLowerCase()) && (!!needle || product.kind !== 'utility' || product.key === filters.attach?.key))
      .map((product) => ({ product, family: catalogFamilyForTenant(product.family, technologyFamilies) }))
      .filter((row) => !family || row.family === family)
      .filter((row) => !needle || matchesSearch(row.product, needle))
      .sort((a, b) => a.product.name.localeCompare(b.product.name, 'en', { sensitivity: 'base' }))
      .map(({ product, family: resolved }) => {
        const completes = attached && product.key === filters.attach!.key
          ? attached
          : completesByName.get(product.name.trim().toLowerCase()) ?? completesById.get(bearerOf(product)?.id ?? '') ?? null;
        // What adopting under an existing hand-typed record adds: the missing catalog versions and,
        // when the record has none, the description. The card lists them beside the key.
        const missingVersions = completes
          ? product.versions.filter((version) => !completes.labels.has(version.label.trim().toLowerCase())).map((version) => version.label)
          : [];
        // The versions typed by hand under a label of the entry: they become the catalog's.
        const typedVersions = completes
          ? product.versions.filter((version) => completes.labels.has(version.label.trim().toLowerCase())).map((version) => version.label)
          : [];
        return {
          key: product.key,
          // What the adoption gives: the record it completes keeps its type.
          kind: completes?.kind ?? product.kind ?? 'technology',
          name: product.name,
          editor: product.editor,
          family: resolved,
          family_label: technologyFamilies.find((option) => option.code === resolved)?.label ?? resolved,
          hosting_type: resolveHostingType(hostingTypes, this.hostingTypeOf(product)),
          cpe_products: product.cpe_products,
          versions: product.versions.length,
          latest_version: product.versions[0]?.label ?? null,
          // The end-of-support range of the versions an adoption would write: the assistant's card.
          ...this.supportRange(product.versions),
          description: this.description(product.key, language),
          completes: completes?.ref ?? null,
          completes_id: completes?.id ?? null,
          completes_missing_versions: missingVersions,
          completes_typed_versions: typedVersions,
          completes_description_empty: !!completes && !String(completes.description ?? '').trim(),
        };
      });
    const adopted = needle
      ? Array.from(living.values()).flatMap((product) => {
        const tech = adoptedByKey.get(product.key);
        if (!tech) return [];
        const resolved = catalogFamilyForTenant(product.family, technologyFamilies);
        if (family && resolved !== family) return [];
        if (!matchesSearch(product, needle)) return [];
        return [{
          key: product.key,
          name: product.name,
          editor: product.editor,
          family: resolved,
          family_label: technologyFamilies.find((option) => option.code === resolved)?.label ?? resolved,
          reference: tech.reference,
          kind: tech.kind,
          id: tech.id,
        }];
      }).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
      : [];
    return { items, adopted };
  }

  /** The earliest and latest end of support among `versions` (extended when it is later). */
  private supportRange(versions: CatalogVersion[]): { support_from: string | null; support_to: string | null } {
    const dates = versions
      .map((version) => version.extended_support_end ?? version.standard_support_end)
      .filter((date): date is string => !!date)
      .sort();
    return { support_from: dates[0] ?? null, support_to: dates[dates.length - 1] ?? null };
  }

  /**
   * Adopt the entry `key` of the living catalog: the technology with its catalog key, editor,
   * family (`other` when the tenant's catalog no longer has it), hosting type (the entry's, else the
   * one its mode stands for, resolved against the tenant's hosting types), CPE identifiers, CVE.org
   * names and short description, and its versions with their dates; `catalog_state` records what was
   * offered, for the sync that follows (`technology-catalog-sync.service.ts`), including `shipped_cpe`,
   * the identifiers this adoption actually added (`cpe_written`), `shipped_cve_names`, the names this
   * adoption actually added (`cve_names_written`), and `description_language` (the
   * language of the description this adoption writes). The description is in `opts.language`, failing that the user's
   * stored language, failing that the workspace's (`writingLanguage`). Idempotent: an entry already adopted returns its
   * technology and adds nothing (a version the tenant deleted stays deleted); a technology of the
   * same name (typed before), else the one that bears a published name of the entry (`entryBearers`), receives the key, the identifiers it lacks, the CVE.org names it lacks
   * (a name already held, by normalized vendor, product and version, stays, including its text),
   * the missing versions, and the description when it has none. A new technology takes the default alert setting
   * (`defaultVulnerabilityAlerts`: an operating system or a cloud service, an entry of mode
   * `subscribed` or a hosting type of the cloud category, starts excluded); a technology of the
   * same name that receives the key of an operating system is excluded from vulnerability alerts,
   * as if it had been created from the entry (its version exceptions stay). Its hosting type does
   * not change, so its setting does not follow a `subscribed` entry. Two
   * adoptions of one entry at once run one after the other (transaction-level advisory lock).
   *
   * `into`: the technology that receives the entry whatever its name (the proposal made on its
   * record, `catalog-suggestion.ts`). It has no catalog key and no other technology holds this one.
   */
  async adopt(key: string, opts: Opts & { language?: unknown; expect?: AdoptExpectation; into?: string }) {
    const { manager: mg, tenantId } = opts;
    const shippedEntry = this.byKey.get(String(key || '').trim());
    if (!shippedEntry) throw new NotFoundException('Catalog entry not found');
    const kind = opts.kind ?? shippedEntry.kind ?? 'technology';
    // A record that is a technology or a utility is completed as what it is.
    const kinds = namespaceOf(kind);
    const read = (id: string, lock = false) => readSoftware(mg, tenantId, id, kinds, lock);
    const product = (await this.effectiveProducts(mg, [shippedEntry.key])).get(shippedEntry.key)!;
    const descriptionLanguage = await writingLanguage(mg, tenantId, opts.userId, opts.language);
    const description = this.description(product.key, descriptionLanguage);
    // `shipped_cpe` is the file, not the cache. `cpe_written` is only what this adoption adds:
    // an identifier the technology already holds stays the tenant's and is never withdrawn.
    // CVE.org names follow the same split: `shipped_cve_names` is the file, `cve_names_written`
    // is only a name this adoption adds. `description_language` is the language of the text this adoption writes.
    const catalogNames = catalogCveNames(product.cve_names ?? null);
    const stateFor = (heldBefore: readonly string[], heldNames: readonly CveName[]) => {
      const held = new Set(heldBefore.map((id) => id.toLowerCase()));
      const heldNameIds = new Set(heldNames.map((name) => cveNameIdentity(name)));
      return JSON.stringify({
        ...offeredState(product),
        shipped_cpe: lowerSorted(shippedEntry.cpe_products),
        cpe_written: lowerSorted(product.cpe_products.filter((id) => !held.has(id.toLowerCase()))),
        shipped_cve_names: catalogCveNames(shippedEntry.cve_names ?? null),
        cve_names_written: catalogNames.filter((name) => !heldNameIds.has(cveNameIdentity(name))),
        description,
        description_language: descriptionLanguage,
      });
    };
    const mergedNames = (held: unknown) => {
      const current = catalogCveNames(Array.isArray(held) ? held : []);
      const have = new Set(current.map((name) => cveNameIdentity(name)));
      return sortCveNames([...current, ...catalogNames.filter((name) => !have.has(cveNameIdentity(name)))]);
    };
    await mg.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`technology-adopt:${tenantId}:${product.key}`]);

    const existing: Array<{ id: string; catalog_key: string | null }> = await mg.query(
      `SELECT id, catalog_key FROM technologies
        WHERE tenant_id = $1 AND (catalog_key = $2 OR ${opts.into ? 'id = $3' : 'lower(name) = lower($3)'})${kindAnd(null, kinds)}
        ORDER BY (catalog_key = $2) DESC NULLS LAST LIMIT 1`,
      [tenantId, product.key, opts.into ?? product.name],
    );
    // A record of another name that bears a published name of the entry is that product.
    const bearer = opts.into || existing[0] ? null : entryBearers(await mg.query(
      `SELECT id, catalog_key, cve_names FROM technologies WHERE tenant_id = $1 AND catalog_key IS NULL${kindAnd(null, kinds)}`, [tenantId],
    ) as Array<{ id: string; catalog_key: string | null; cve_names: unknown }>)(product);
    if (bearer) existing.push(bearer);
    if (opts.into && (existing[0]?.id !== opts.into || existing[0].catalog_key)) {
      throw new ConflictException(`"${product.name}" can no longer be attached to this technology. Reload the page.`);
    }
    // The card announced a new record: a record of this name or this catalog key means the screen
    // adopted or typed it between the preview and the approval. Nothing is written.
    if (opts.expect?.mode === 'create' && existing[0]) {
      throw new ConflictException(`A technology of this name appeared after the preview was created: ${(
        await recordReference(mg, tenantId, await read(existing[0].id))
      )}.`);
    }
    // The card announced the hand-typed record it completes: the row is still there, still without a
    // catalog key, still under the same name, and it is the one the card named.
    if (opts.expect?.mode === 'complete') {
      const target: Array<{ id: string; catalog_key: string | null; name: string }> = await mg.query(
        `SELECT id, catalog_key, name FROM technologies WHERE tenant_id = $1 AND id = $2${kindAnd(null, kinds)} FOR NO KEY UPDATE`,
        [tenantId, opts.expect.technologyId],
      );
      const row = target[0];
      if (!row
        || row.catalog_key != null
        || (!opts.into && !bearer && row.name.trim().toLowerCase() !== product.name.trim().toLowerCase())
        || existing[0]?.id !== row.id) {
        throw new ConflictException(`Technology "${product.name}" changed after the preview was created.`);
      }
    }
    let technologyId: string;
    let created = false;
    if (existing[0]?.catalog_key === product.key) {
      // Adopted already: nothing is added, so a version the tenant deleted does not come back.
      const tech = await read(existing[0].id);
      return { ok: true, created: false, versions_added: 0, technology: { id: tech.id, kind: tech.kind, name: tech.name, reference: softwareReference(tech.kind, tech.item_number) } };
    } else if (existing[0]) {
      technologyId = existing[0].id;
      const before = await read(technologyId, true);
      if (before.catalog_key && before.catalog_key !== product.key) {
        throw new BadRequestException('A technology of this name is already linked to another catalog entry.');
      }
      const heldNames = catalogCveNames(Array.isArray(before.cve_names) ? before.cve_names : []);
      await mg.query(
        `UPDATE technologies
            SET catalog_key = $3,
                cpe_products = ARRAY(SELECT DISTINCT unnest(cpe_products || $4::text[]) ORDER BY 1),
                cve_names = $5::jsonb,
                editor = COALESCE(editor, $6),
                description = COALESCE(NULLIF(btrim(description), ''), $7), catalog_state = $8::jsonb,
                vulnerability_alerts = vulnerability_alerts AND $9::boolean,
                -- The default of the entry replaces a "yes": it is no longer anybody's choice.
                vulnerability_alerts_chosen = vulnerability_alerts_chosen AND (NOT vulnerability_alerts OR $9::boolean)
          WHERE tenant_id = $1 AND id = $2${everyKind('the row read above')}`,
        [tenantId, technologyId, product.key, product.cpe_products, JSON.stringify(mergedNames(before.cve_names)), product.editor, description, stateFor(before.cpe_products, heldNames),
          defaultVulnerabilityAlerts({ catalogKey: product.key })],
      );
      const after = await read(technologyId);
      await this.audit.log({ table: 'technologies', recordId: technologyId, action: 'update', before, after, userId: opts.userId ?? null, ...opts.audit }, { manager: mg });
      await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId, products: addedCpeProducts(before.cpe_products, after.cpe_products) });
    } else {
      const settings = await this.itOps.getSettings(tenantId, { manager: mg });
      const family = catalogFamilyForTenant(product.family, settings.technologyFamilies);
      const hostingType = resolveHostingType(settings.hostingTypes, this.hostingTypeOf(product));
      const itemNumber = await allocateItemNumbers('technology', tenantId, 1, mg);
      const [row]: Array<{ id: string }> = await mg.query(
        `INSERT INTO technologies (tenant_id, item_number, kind, name, editor, family, hosting_type, catalog_key, cpe_products, cve_names, description, catalog_state, vulnerability_alerts)
         VALUES ($1, $2, $13, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb, $12) RETURNING id`,
        [tenantId, itemNumber, product.name, product.editor, family, hostingType, product.key, product.cpe_products, JSON.stringify(mergedNames([])), description, stateFor([], []),
          defaultVulnerabilityAlerts({
            kind,
            utilitiesAlert: kind === 'utility' && (await readVulnerabilitySettings(mg, tenantId)).utilities_alert,
            family,
            catalogKey: product.key,
            cloudService: product.mode === 'subscribed' || isCloudHostingType(settings.hostingTypes, hostingType),
          }), kind],
      );
      technologyId = row.id;
      created = true;
      const after = await read(technologyId);
      await this.audit.log({ table: 'technologies', recordId: technologyId, action: 'create', before: null, after, userId: opts.userId ?? null, ...opts.audit }, { manager: mg });
      await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId, products: addedCpeProducts([], after.cpe_products) });
    }

    // The service created the record the card announced, or completed the one it named; anything
    // else would write where the card did not look.
    if (opts.expect?.mode === 'create' && !created) {
      throw new ConflictException(`Technology "${product.name}" changed after the preview was created.`);
    }
    if (opts.expect?.mode === 'complete' && technologyId !== opts.expect.technologyId) {
      throw new ConflictException(`Technology "${product.name}" changed after the preview was created.`);
    }

    // Only a record that was there holds versions typed by hand.
    if (!created) await this.completeTypedVersions(technologyId, product, opts);

    const versions = product.versions;
    const inserted: Array<{ id: string }> = versions.length
      ? await mg.query(
        `INSERT INTO technology_versions (tenant_id, technology_id, label, cpe_version, build_prefixes, standard_support_end, extended_support_end, catalog_key)
         SELECT $1, $2, v.label, v.cpe_version, ARRAY(SELECT jsonb_array_elements_text(v.build_prefixes)), v.standard_support_end::date,
                v.extended_support_end::date, $3 || ':' || v.key
           FROM jsonb_to_recordset($4::jsonb) AS v(key text, label text, cpe_version text, build_prefixes jsonb, standard_support_end text, extended_support_end text)
         ON CONFLICT (tenant_id, technology_id, lower(label)) DO NOTHING
         RETURNING id`,
        [tenantId, technologyId, product.key, JSON.stringify(versions)],
      )
      : [];
    if (inserted.length) {
      await this.audit.log({
        table: 'technology_versions', recordId: technologyId, action: 'create', before: null,
        after: { catalog_key: product.key, versions_added: inserted.length }, userId: opts.userId ?? null, ...opts.audit,
      }, { manager: mg });
    }
    const tech = await read(technologyId);
    return {
      ok: true,
      created,
      versions_added: inserted.length,
      technology: { id: tech.id, kind: tech.kind, name: tech.name, reference: softwareReference(tech.kind, tech.item_number) },
    };
  }

  /**
   * A version typed before under a label of the entry (case aside, the label the catalog publishes
   * now) becomes that version, as the daily sync does it: the catalog key, the dates and the
   * identifiers it lacks. What a person typed stays, and so do its links.
   */
  private async completeTypedVersions(technologyId: string, product: CatalogProduct, opts: Opts) {
    const { manager: mg, tenantId } = opts;
    const read = (): Promise<TechnologyVersionRow[]> => mg.query(
      `SELECT ${VERSION_COLUMNS} FROM technology_versions v
         JOIN technologies t ON t.tenant_id = v.tenant_id AND t.id = v.technology_id${everyKind('the versions of the row read above')}
        WHERE v.tenant_id = $1 AND v.technology_id = $2 ORDER BY v.id FOR UPDATE OF v`,
      [tenantId, technologyId],
    );
    const rows = await read();
    // The dates a catalog value could not be applied to stay the person's for the next sync too.
    const memos: Record<string, ReturnType<typeof valuesOf>> = {};
    for (const version of product.versions) {
      const catalogKey = `${product.key}:${version.key}`;
      const typed = rows.find((row) => !row.catalog_key && row.label.toLowerCase() === version.label.toLowerCase());
      if (!typed || rows.some((row) => row.catalog_key === catalogKey)) continue;
      const current = {
        standard_support_end: typed.standard_support_end, extended_support_end: typed.extended_support_end, cpe_version: typed.cpe_version,
      };
      const { target, memo, kept } = completeTypedVersion(current, valuesOf(version));
      if (kept.length) memos[version.key] = memo;
      await mg.query(
        `UPDATE technology_versions
            SET catalog_key = $4, standard_support_end = $5::date, extended_support_end = $6::date, cpe_version = $7, build_prefixes = $8::text[]
          WHERE tenant_id = $1 AND technology_id = $2 AND id = $3`,
        [tenantId, technologyId, typed.id, catalogKey, target.standard_support_end, target.extended_support_end, target.cpe_version,
          typed.build_prefixes.length ? typed.build_prefixes : version.build_prefixes ?? []],
      );
      const after = (await read()).find((row) => row.id === typed.id);
      await this.audit.log({ table: 'technology_versions', recordId: technologyId, action: 'update', before: typed, after, userId: opts.userId ?? null, ...opts.audit }, { manager: mg });
    }
    if (Object.keys(memos).length > 0) {
      await mg.query(
        `UPDATE technologies SET catalog_state = jsonb_set(catalog_state, '{versions}', (catalog_state -> 'versions') || $3::jsonb)
          WHERE tenant_id = $1 AND id = $2${everyKind('the row read above')}`,
        [tenantId, technologyId, JSON.stringify(memos)],
      );
    }
  }
}
