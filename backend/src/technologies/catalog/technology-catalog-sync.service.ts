import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { ScheduledTasksService } from '../../admin/scheduled-tasks/scheduled-tasks.service';
import { AuditService } from '../../audit/audit.service';
import { withTenant } from '../../common/tenant-runner';
import { feedSwitchNow } from '../../installation/feeds-installation-settings';
import { InstallationSettingsService } from '../../installation/installation-settings.service';
import {
  endoflifeSlug,
  lowerSorted,
  valuesOf,
  versionsOfReleases,
  type CatalogState,
  type CatalogVersionValues,
} from './catalog-releases';
import { TENANT_LANGUAGE_METADATA_KEY, tenantSeedLanguage } from '../../analytics/recommended-dimensions.seed';
import { TechnologyCpeEvents } from '../technology-cpe-events';
import { catalogCveNames, cveNameIdentity, sortCveNames, type CveName } from '../../vulnerabilities/cve-affected-rules';
import { TechnologyCatalogService, type CatalogLanguage, type CatalogProduct } from './technology-catalog.service';
import { TRAILING_SLASHES } from '../../common/text-scan';

export const CATALOG_SYNC_TASK_NAME = 'technology-catalog';
export const ENDOFLIFE_DEFAULT_BASE_URL = 'https://endoflife.date/api/v1';
/** A product read successfully less than this long ago is not read again (a restart, a manual run). */
const FRESH_MS = 20 * 60 * 60 * 1000;
/** endoflife.date publishes no rate: one request a second stays polite (167 products, about three minutes). */
const SPACING_MS = 1000;
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 30_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** An answer of endoflife.date over this size is refused (a product page weighs a few dozen KB). */
export const MAX_ANSWER_BYTES = 1024 * 1024;

export type CatalogRuntime = {
  baseUrl: string;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  spacingMs: number;
  retryDelayMs: number;
};

export type CatalogSyncSummary = {
  refresh_enabled: boolean;
  /** The living catalog was turned off during the refresh: the products left were not read. */
  refresh_turned_off?: true;
  products: number;
  requests: number;
  refreshed: number;
  failed_products: string[];
  /** Release cycles left out because endoflife.date gave something unusable (logged). */
  rejected_releases: number;
  errors: string[];
  tenants_synced: number;
  technologies_updated: number;
  versions_added: number;
  versions_updated: number;
  versions_attached: number;
  cpe_added: number;
  /** CPE identifiers removed because the shipped file dropped them. */
  cpe_removed: number;
  /** CVE.org names added because the catalog gained them. */
  cve_names_added: number;
  /** CVE.org names removed because the shipped file dropped them. */
  cve_names_removed: number;
  /** Descriptions replaced with the catalog's new text. A description filled while empty is not counted. */
  descriptions_updated: number;
  /** Versions where a catalog date was not applied because it would contradict the other one (logged). */
  dates_kept: string[];
  /** Technologies whose unreadable `catalog_state` was rebuilt (logged). */
  malformed_states: number;
};

export type TenantSyncResult = {
  technologies: number;
  versions_added: number;
  versions_updated: number;
  cpe_added: number;
  /** CPE identifiers removed because the shipped file dropped them. */
  cpe_removed: number;
  /** CVE.org names added because the catalog gained them. */
  cve_names_added: number;
  /** CVE.org names removed because the shipped file dropped them. */
  cve_names_removed: number;
  /** Descriptions replaced with the catalog's new text. A description filled while empty is not counted. */
  descriptions_updated: number;
  /** Versions typed with a catalog label before the catalog had them, now attached to it. */
  versions_attached: number;
  /** One line per technology whose sync failed: its changes are undone, the others are kept. */
  errors: string[];
  /** Versions where a catalog date was not applied because it would contradict the other one. */
  dates_kept: string[];
  /** Technologies whose `catalog_state` was unreadable and was rebuilt. */
  malformed_states: string[];
};

const emptyResult = (): TenantSyncResult => ({
  technologies: 0, versions_added: 0, versions_updated: 0, cpe_added: 0, cpe_removed: 0, cve_names_added: 0, cve_names_removed: 0, descriptions_updated: 0, versions_attached: 0, errors: [], dates_kept: [], malformed_states: [],
});

function addResult(total: TenantSyncResult, one: TenantSyncResult) {
  total.technologies += one.technologies;
  total.versions_added += one.versions_added;
  total.versions_updated += one.versions_updated;
  total.cpe_added += one.cpe_added;
  total.cpe_removed += one.cpe_removed;
  total.cve_names_added += one.cve_names_added;
  total.cve_names_removed += one.cve_names_removed;
  total.descriptions_updated += one.descriptions_updated;
  total.versions_attached += one.versions_attached;
  total.errors.push(...one.errors);
  total.dates_kept.push(...one.dates_kept);
  total.malformed_states.push(...one.malformed_states);
}

const DATE_FIELDS = ['standard_support_end', 'extended_support_end'] as const;

function rowValues(row: VersionRow): CatalogVersionValues {
  return { standard_support_end: row.standard_support_end ?? null, extended_support_end: row.extended_support_end ?? null, cpe_version: row.cpe_version ?? null };
}

const consistent = (v: CatalogVersionValues) => !(v.standard_support_end && v.extended_support_end && v.extended_support_end < v.standard_support_end);

/**
 * Puts back the date (or, failing one, both dates) that `target` changes from `current` when the
 * two dates would contradict each other (extended before standard); returns the fields put back.
 */
function keepConsistent(target: CatalogVersionValues, current: CatalogVersionValues): Array<keyof CatalogVersionValues> {
  if (consistent(target)) return [];
  const moved = DATE_FIELDS.filter((field) => target[field] !== current[field]);
  for (const field of moved) {
    if (consistent({ ...target, [field]: current[field] })) {
      target[field] = current[field];
      return [field];
    }
  }
  for (const field of moved) target[field] = current[field];
  return moved;
}

/** An entry marked `noCpe` publishes an empty identifier list on purpose. */
function markedNoCpe(product: CatalogProduct): boolean {
  const flag = product.noCpe;
  return flag === true || (typeof flag === 'string' && flag.trim().length > 0);
}

/** A string list stored on `catalog_state`, lower case. Absent or null: unknown. A bad shape: unreadable. */
function optionalIdentifiers(raw: Record<string, unknown>, key: string): string[] | undefined | null {
  if (!Object.prototype.hasOwnProperty.call(raw, key) || raw[key] == null) return undefined;
  const value = raw[key];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return null;
  return lowerSorted(value);
}

/** A CVE.org name list. Null when the value is not one: the caller leaves the column alone. */
function nameList(raw: unknown): CveName[] | null {
  if (raw == null) return [];
  try {
    return catalogCveNames(raw);
  } catch {
    return null;
  }
}

/** A name list on `catalog_state`. Absent or null: unknown. A bad shape: unreadable. */
function optionalNameList(raw: Record<string, unknown>, key: string): CveName[] | undefined | null {
  if (!Object.prototype.hasOwnProperty.call(raw, key) || raw[key] == null) return undefined;
  return nameList(raw[key]);
}

/** Empty the way PostgreSQL `btrim` sees it: null, or only spaces (U+0020). A line break is a text. */
function spaceBlank(value: string | null | undefined): boolean {
  return value == null || /^ *$/.test(value);
}

/**
 * The state of a technology without a usable one: the identifiers and versions of the shipped
 * file, the identifiers of the entry it holds, and the versions of the catalog it holds (with
 * their values), all counted as offered. The caller removes nothing from it: this state cannot
 * tell an identifier the shipped catalog withdrew from one the tenant added.
 */
function startingState(shipped: CatalogProduct | undefined, product: CatalogProduct, cpeProducts: string[], heldNames: readonly CveName[], rows: VersionRow[]): CatalogState {
  const held = new Set(cpeProducts.map((p) => p.toLowerCase()));
  const versions: Record<string, CatalogVersionValues> = Object.fromEntries((shipped?.versions ?? []).map((v) => [v.key, valuesOf(v)]));
  const prefix = `${product.key}:`;
  for (const row of rows) {
    if (!row.catalog_key?.startsWith(prefix)) continue;
    const key = row.catalog_key.slice(prefix.length);
    if (!versions[key]) versions[key] = rowValues(row);
  }
  const shippedIds = shipped?.cpe_products ?? [];
  const shippedNames = shipped ? catalogCveNames(shipped.cve_names ?? null) : [];
  const heldIds = new Set(heldNames.map((name) => cveNameIdentity(name)));
  const offered = new Map<string, CveName>();
  for (const name of shippedNames) offered.set(cveNameIdentity(name), name);
  for (const name of catalogCveNames(product.cve_names ?? null)) {
    const id = cveNameIdentity(name);
    if (heldIds.has(id)) offered.set(id, name);
  }
  return {
    cpe_products: Array.from(new Set([...shippedIds, ...product.cpe_products.filter((p) => held.has(p))])).sort(),
    cve_names: sortCveNames([...offered.values()]),
    versions,
    // No shipped entry: do not record the living product as the file. The next pass withdraws nothing.
    ...(shipped ? { shipped_cpe: lowerSorted(shipped.cpe_products), shipped_cve_names: shippedNames } : {}),
  };
}

/**
 * Names the catalog gained are added. A name the tenant removed stays out. A name is removed
 * only when the previous shipped file listed it, the catalog wrote it, the shipped file no
 * longer lists it, and the technology still holds it. An empty name list does withdraw.
 * A state without `shipped_cve_names`, or this bootstrap pass, withdraws nothing. The column
 * is left as it is when nothing is added or removed, so a tenant's order stays.
 */
function syncCveNames(
  state: CatalogState,
  shipped: CatalogProduct | undefined,
  product: CatalogProduct,
  held: readonly CveName[],
  bootstrap: boolean,
): { added: CveName[]; removed: CveName[]; column: CveName[] | null } {
  const heldById = new Map(held.map((name) => [cveNameIdentity(name), name]));
  const offeredBefore = new Set((state.cve_names ?? []).map((name) => cveNameIdentity(name)));
  const shippedNow = shipped ? catalogCveNames(shipped.cve_names ?? null) : [];
  const shippedNowIds = new Set(shippedNow.map((name) => cveNameIdentity(name)));
  const shippedKnown = Array.isArray(state.shipped_cve_names);
  const shippedBefore = state.shipped_cve_names ?? [];
  const productNames = catalogCveNames(product.cve_names ?? null);
  const added = productNames.filter((name) => {
    const id = cveNameIdentity(name);
    return !offeredBefore.has(id) && !heldById.has(id);
  });
  let removed: CveName[] = [];
  let recordShipped = true;
  if (bootstrap || !shippedKnown || !shipped) {
    if (!shipped) recordShipped = false;
  } else {
    const written = new Set((state.cve_names_written ?? []).map((name) => cveNameIdentity(name)));
    removed = shippedBefore.filter((name) => {
      const id = cveNameIdentity(name);
      return !shippedNowIds.has(id) && heldById.has(id) && written.has(id);
    });
  }
  const removedIds = new Set(removed.map((name) => cveNameIdentity(name)));
  const stillHeld = new Set([...heldById.keys()].filter((id) => !removedIds.has(id)));
  state.cve_names_written = sortCveNames([
    ...(state.cve_names_written ?? []).filter((name) => stillHeld.has(cveNameIdentity(name))),
    ...added,
  ]);
  const seenWithdrawn = recordShipped && shippedKnown && !bootstrap
    ? new Set(shippedBefore.map((name) => cveNameIdentity(name)).filter((id) => !shippedNowIds.has(id)))
    : new Set<string>();
  const offered = new Map<string, CveName>();
  for (const name of state.cve_names ?? []) {
    const id = cveNameIdentity(name);
    if (!seenWithdrawn.has(id)) offered.set(id, name);
  }
  for (const name of [...shippedNow, ...productNames]) {
    const id = cveNameIdentity(name);
    if (!seenWithdrawn.has(id)) offered.set(id, name);
  }
  state.cve_names = sortCveNames([...offered.values()]);
  if (recordShipped) state.shipped_cve_names = shippedNow;
  if (!added.length && !removed.length) return { added, removed, column: null };
  for (const id of removedIds) heldById.delete(id);
  for (const name of added) heldById.set(cveNameIdentity(name), name);
  return { added, removed, column: sortCveNames([...heldById.values()]) };
}

/** `technologies.catalog_state` when it has the expected shape; null when absent or unreadable. */
export function readState(raw: unknown): CatalogState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { cpe_products: cpe, versions } = raw as Record<string, unknown>;
  if (!Array.isArray(cpe) || !cpe.every((p) => typeof p === 'string')) return null;
  if (!versions || typeof versions !== 'object' || Array.isArray(versions)) return null;
  const record = raw as Record<string, unknown>;
  const description = record.description;
  if (description !== undefined && description !== null && typeof description !== 'string') return null;
  const shippedCpe = optionalIdentifiers(record, 'shipped_cpe');
  if (shippedCpe === null) return null;
  const cpeWritten = optionalIdentifiers(record, 'cpe_written');
  if (cpeWritten === null) return null;
  const descriptionLanguage = record.description_language;
  if (descriptionLanguage != null && (typeof descriptionLanguage !== 'string' || !['en', 'fr', 'de', 'es'].includes(descriptionLanguage))) return null;
  const cveNames = optionalNameList(record, 'cve_names');
  if (cveNames === null) return null;
  const shippedCveNames = optionalNameList(record, 'shipped_cve_names');
  if (shippedCveNames === null) return null;
  const cveNamesWritten = optionalNameList(record, 'cve_names_written');
  if (cveNamesWritten === null) return null;
  const out: CatalogState = {
    cpe_products: [...cpe],
    versions: {},
    ...(typeof description === 'string' ? { description } : {}),
    ...(shippedCpe !== undefined ? { shipped_cpe: shippedCpe } : {}),
    ...(cpeWritten !== undefined ? { cpe_written: cpeWritten } : {}),
    ...(cveNames !== undefined ? { cve_names: cveNames } : {}),
    ...(shippedCveNames !== undefined ? { shipped_cve_names: shippedCveNames } : {}),
    ...(cveNamesWritten !== undefined ? { cve_names_written: cveNamesWritten } : {}),
    ...(typeof descriptionLanguage === 'string' ? { description_language: descriptionLanguage as CatalogState['description_language'] } : {}),
  };
  for (const [key, value] of Object.entries(versions as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const v = value as Record<string, unknown>;
    const field = (x: unknown) => (x === undefined || x === null ? null : typeof x === 'string' ? x : undefined);
    const values = { standard_support_end: field(v.standard_support_end), extended_support_end: field(v.extended_support_end), cpe_version: field(v.cpe_version) };
    if (Object.values(values).some((x) => x === undefined)) return null;
    out.versions[key] = values as CatalogVersionValues;
  }
  return out;
}

/** The body of an answer, refused past `MAX_ANSWER_BYTES` (announced or counted while it is read). */
async function readBody(response: Response): Promise<string> {
  const announced = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(announced) && announced > MAX_ANSWER_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new BadAnswer(`endoflife.date answered more than ${MAX_ANSWER_BYTES} bytes`);
  }
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_ANSWER_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new BadAnswer(`endoflife.date answered more than ${MAX_ANSWER_BYTES} bytes`);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export function defaultCatalogRuntime(): CatalogRuntime {
  return {
    baseUrl: ((process.env.ENDOFLIFE_API_BASE_URL ?? '').trim() || ENDOFLIFE_DEFAULT_BASE_URL).replace(TRAILING_SLASHES, ''),
    fetch: (input, init) => fetch(input, init),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    spacingMs: SPACING_MS,
    retryDelayMs: RETRY_DELAY_MS,
  };
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`endoflife.date answered HTTP ${status}`);
  }
}

/** A failure of the service (no answer, timeout, 429, 5xx) rather than of the product (404, a bad answer). */
function serviceFailure(error: unknown): boolean {
  if (error instanceof HttpError) return [408, 429].includes(error.status) || error.status >= 500;
  return !(error instanceof BadAnswer);
}

class BadAnswer extends Error {}

type TechnologyRow = { id: string; catalog_key: string; cpe_products: string[]; cve_names: unknown; description: string | null; catalog_state: CatalogState | null };
type TechnologyUpdate = {
  id: string;
  cpe_added: string[];
  cpe_removed: string[];
  /** The name list to write. Null leaves the column as it is. */
  cve_names: CveName[] | null;
  names_added: CveName[];
  names_removed: CveName[];
  description: string | null;
  description_mode: 'fill' | 'update' | null;
  description_seen: string | null;
  /** Language written into the state only when the description update is applied. */
  description_language: string | null;
  state: CatalogState;
};
type VersionRow = {
  id: string;
  technology_id: string;
  label: string;
  build_prefixes: string[];
  catalog_key: string | null;
  standard_support_end: string | null;
  extended_support_end: string | null;
  cpe_version: string | null;
};

const FIELDS: Array<keyof CatalogVersionValues> = ['standard_support_end', 'extended_support_end', 'cpe_version'];

/** JSON with the keys of every object sorted: PostgreSQL gives a jsonb back in its own key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The living catalog (lot C4, withdrawals and description corrections in lot C5): keeps the
 * technologies adopted from the catalog up to date with the versions, end-of-support dates and
 * CPE identifiers the catalog gains, and with the identifiers and descriptions the shipped
 * catalog corrects, leaving a value the tenant typed as the tenant left it.
 *
 * - Refresh (only while `TECHNOLOGY_CATALOG_SYNC_ENABLED`): the release cycles of endoflife.date
 *   (API v1, `GET /products/{product}`, `ENDOFLIFE_API_BASE_URL` to use a mirror) for the entries
 *   at least one tenant adopted, read into the platform cache `technology_catalog_products` with
 *   the rules of the shipped catalog (`catalog-releases.ts`). A product read less than 20 hours ago
 *   is skipped; one that fails keeps its last versions and is read again at the next run; after two
 *   failures of the service in a row, the others wait for the next run. A remote answer withdraws
 *   nothing: only the shipped file (`shippedProduct`) drops an identifier, and only one
 *   `cpe_written` records as written by the catalog. An identifier the cache added stays until
 *   that file lists it and then drops it. A shipped file that lists no identifier, and is not
 *   marked `noCpe`, drops nothing. An identifier the tenant typed is never dropped. A description
 *   follows the catalog in `description_language`, the language it was written in. A change of the
 *   tenant's language rewrites nothing. A state without that field takes the language whose catalog
 *   text equals the remembered description, and nothing is rewritten when none does.
 * - Sync, tenant by tenant, after each refresh and at every start (the shipped catalog of a new
 *   KANAP version, in both deployment modes): `syncTenant`.
 *
 * Scheduled task `technology-catalog` (daily, and once when the server starts), registered in both
 * modes: off, it reads nothing from the network and syncs the shipped catalog only. The scheduler
 * awaits the handler and records a failure; nothing here is started without being awaited.
 */
@Injectable()
export class TechnologyCatalogSyncService implements OnModuleInit {
  private readonly logger = new Logger(TechnologyCatalogSyncService.name);
  private lastRequestAt = 0;

  constructor(
    private readonly dataSource: DataSource,
    private readonly scheduledTasks: ScheduledTasksService,
    private readonly catalog: TechnologyCatalogService,
    private readonly audit: AuditService,
    /** Queues a rematch once the caller's transaction has committed (lot T6b). Absent in some specs. */
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
    /** The switch as stored, read again at the head of a run and before each product (`refreshOn`). */
    @Optional() private readonly installationSettings?: InstallationSettingsService,
  ) {}

  /** The living catalog's switch as stored now, not as this process's snapshot last saw it. */
  private refreshOn(): Promise<boolean> {
    return feedSwitchNow(this.installationSettings, 'technology_catalog_sync_enabled');
  }

  onModuleInit() {
    this.scheduledTasks.register({
      name: CATALOG_SYNC_TASK_NAME,
      description: 'Keeps the versions, end-of-support dates, product identifiers and CVE.org names of the technologies adopted from the catalog up to date, including identifiers, names and descriptions the shipped catalog corrects',
      defaultCron: '40 4 * * *',
      handler: () => this.run(),
      runOnStartup: true,
    });
  }

  /** The tenants in use, as the other scheduled tasks read them. */
  protected async tenantIds(): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM tenants WHERE status IN ('active', 'frozen') AND deleted_at IS NULL ORDER BY id ASC`,
    );
    return rows.map((r) => r.id);
  }

  /** The catalog keys adopted by at least one tenant, without saying which tenant adopted which. */
  async adoptedKeys(): Promise<string[]> {
    const keys = new Set<string>();
    for (const tenantId of await this.tenantIds()) {
      const rows: Array<{ catalog_key: string }> = await withTenant(this.dataSource, tenantId, (mg) => mg.query(
        `SELECT DISTINCT catalog_key FROM technologies WHERE tenant_id = $1 AND catalog_key IS NOT NULL`,
        [tenantId],
      ));
      for (const row of rows) keys.add(row.catalog_key);
    }
    return Array.from(keys).sort();
  }

  /** The scheduled run: refresh the cache (when on), then sync every tenant. */
  async run(runtime: CatalogRuntime = defaultCatalogRuntime()): Promise<CatalogSyncSummary> {
    const refreshEnabled = await this.refreshOn();
    const summary: CatalogSyncSummary = {
      refresh_enabled: refreshEnabled,
      products: 0, requests: 0, refreshed: 0, failed_products: [], rejected_releases: 0, errors: [],
      tenants_synced: 0, technologies_updated: 0, versions_added: 0, versions_updated: 0, versions_attached: 0, cpe_added: 0, cpe_removed: 0, cve_names_added: 0, cve_names_removed: 0, descriptions_updated: 0,
      dates_kept: [], malformed_states: 0,
    };
    if (refreshEnabled) await this.refresh(runtime, summary);
    const products = await this.catalog.effectiveProducts(this.dataSource.manager, undefined, { now: runtime.now() });
    for (const tenantId of await this.tenantIds()) {
      try {
        const result = await withTenant(this.dataSource, tenantId, (mg) => this.syncTenant(mg, tenantId, products));
        summary.tenants_synced += 1;
        summary.technologies_updated += result.technologies;
        summary.versions_added += result.versions_added;
        summary.versions_updated += result.versions_updated;
        summary.cpe_added += result.cpe_added;
        summary.cpe_removed += result.cpe_removed;
        summary.cve_names_added += result.cve_names_added;
        summary.cve_names_removed += result.cve_names_removed;
        summary.descriptions_updated += result.descriptions_updated;
        summary.versions_attached += result.versions_attached;
        summary.dates_kept.push(...result.dates_kept.map((line) => `${tenantId} ${line}`));
        summary.malformed_states += result.malformed_states.length;
        if (result.malformed_states.length) {
          this.logger.warn(`[${CATALOG_SYNC_TASK_NAME}] tenant ${tenantId}: unreadable catalog state rebuilt for ${result.malformed_states.join(', ')}`);
        }
        for (const error of result.errors) summary.errors.push(`Sync of tenant ${tenantId}: ${error}`);
      } catch (error: any) {
        summary.errors.push(`Sync of tenant ${tenantId}: ${error?.message ?? error}`);
      }
    }
    if (summary.dates_kept.length > 0) {
      this.logger.warn(`[${CATALOG_SYNC_TASK_NAME}] ${summary.dates_kept.length} catalog date(s) not applied, they would contradict the other date: ${summary.dates_kept.slice(0, 20).join(' | ')}`);
    }
    if (summary.errors.length > 0) this.logger.warn(`[${CATALOG_SYNC_TASK_NAME}] ${summary.errors.length} failure(s): ${summary.errors.join(' | ')}`);
    if (summary.products > 0 && summary.failed_products.length === summary.products) {
      throw new Error(`No product could be read from endoflife.date: ${summary.errors[0] ?? 'unknown error'}`);
    }
    // Everything else was done: the run is recorded as failed so that the failure shows in the
    // scheduled tasks, with what failed.
    if (summary.errors.length > 0) {
      throw new Error(`Partial failure, ${summary.errors.length} error(s): ${summary.errors.slice(0, 5).join(' | ')}`.slice(0, 2000));
    }
    return summary;
  }

  /** Reads the release cycles of the adopted entries into the cache; a product that fails is read again at the next run. */
  async refresh(runtime: CatalogRuntime, summary: CatalogSyncSummary): Promise<void> {
    const adopted = (await this.adoptedKeys())
      .map((key) => this.catalog.shippedProduct(key))
      .filter((p): p is CatalogProduct => !!p && endoflifeSlug(p) !== null);
    const keys = adopted.map((p) => p.key);
    const states: Array<{ catalog_key: string; last_success_at: Date | null; last_attempt_at: Date | null }> = keys.length
      ? await this.dataSource.query(
        `SELECT catalog_key, last_success_at, last_attempt_at FROM technology_catalog_products WHERE catalog_key = ANY($1::text[])`,
        [keys],
      )
      : [];
    const state = new Map(states.map((s) => [s.catalog_key, s]));
    const now = runtime.now();
    const due = adopted
      .filter((p) => {
        const success = state.get(p.key)?.last_success_at;
        return !success || now - new Date(success).getTime() >= FRESH_MS;
      })
      // Tried longest ago first, never tried first of all: every product gets its turn.
      .sort((a, b) => {
        const x = state.get(a.key)?.last_attempt_at ? new Date(state.get(a.key)!.last_attempt_at!).getTime() : null;
        const y = state.get(b.key)?.last_attempt_at ? new Date(state.get(b.key)!.last_attempt_at!).getTime() : null;
        if (x !== y) return x === null ? -1 : y === null ? 1 : x - y;
        return a.key.localeCompare(b.key);
      });
    summary.products = due.length;
    const today = new Date(now).toISOString().slice(0, 10);
    let failedInARow = 0;
    for (const product of due) {
      if (failedInARow >= 2) {
        summary.failed_products.push(product.key);
        continue;
      }
      // Read before each product: a catalog turned off during the pass asks endoflife.date nothing more.
      if (!(await this.refreshOn())) {
        summary.refresh_turned_off = true;
        break;
      }
      try {
        const page = await this.request(`${runtime.baseUrl}/products/${encodeURIComponent(endoflifeSlug(product)!)}`, runtime, summary);
        const releases = page?.result?.releases;
        if (!Array.isArray(releases)) throw new BadAnswer('endoflife.date answered without release cycles');
        const rejected: string[] = [];
        const versions = versionsOfReleases(releases, today, product.key, (reason) => rejected.push(reason));
        if (rejected.length) {
          summary.rejected_releases += rejected.length;
          this.logger.warn(`[${CATALOG_SYNC_TASK_NAME}] ${product.key}: ${rejected.length} release value(s) left out: ${rejected.slice(0, 10).join(' | ')}`);
        }
        await this.dataSource.query(
          `INSERT INTO technology_catalog_products (catalog_key, versions, last_success_at, last_attempt_at, last_error)
           VALUES ($1, $2::jsonb, $3, $3, NULL)
           ON CONFLICT (catalog_key) DO UPDATE SET versions = EXCLUDED.versions, last_success_at = $3, last_attempt_at = $3, last_error = NULL`,
          [product.key, JSON.stringify(versions), new Date(runtime.now())],
        );
        summary.refreshed += 1;
        failedInARow = 0;
      } catch (error: any) {
        failedInARow = serviceFailure(error) ? failedInARow + 1 : 0;
        const message = String(error?.message ?? error).slice(0, 500);
        summary.failed_products.push(product.key);
        summary.errors.push(`${product.key}: ${message}`);
        await this.dataSource.query(
          `INSERT INTO technology_catalog_products (catalog_key, last_attempt_at, last_error) VALUES ($1, $3, $2)
           ON CONFLICT (catalog_key) DO UPDATE SET last_attempt_at = $3, last_error = EXCLUDED.last_error`,
          [product.key, message, new Date(runtime.now())],
        ).catch(() => undefined);
      }
    }
    const skipped = summary.failed_products.length - summary.errors.length;
    if (skipped > 0) summary.errors.push(`Stopped after two products failed in a row: ${skipped} product(s) left for the next run`);
  }

  /** One request at the cadence, tried `ATTEMPTS` times on a failure of the service. */
  private async request(url: string, runtime: CatalogRuntime, summary: CatalogSyncSummary): Promise<any> {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      const wait = this.lastRequestAt + runtime.spacingMs - runtime.now();
      if (wait > 0) await runtime.sleep(wait);
      this.lastRequestAt = runtime.now();
      summary.requests += 1;
      try {
        const response = await runtime.fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (!response.ok) throw new HttpError(response.status);
        const body = await readBody(response);
        try {
          return JSON.parse(body);
        } catch {
          throw new BadAnswer('endoflife.date answered with something other than JSON');
        }
      } catch (error) {
        lastError = error;
        if (!serviceFailure(error) || attempt === ATTEMPTS) break;
        await runtime.sleep(runtime.retryDelayMs * attempt);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /**
   * Brings the technologies of one tenant adopted from the catalog up to date with `products` (the
   * living catalog), in the caller's transaction, under the tenant's context:
   * - a version the catalog never offered to the technology is created with its dates (provenance:
   *   its `catalog_key`); one it offered and the tenant deleted is not created again; a version
   *   typed before with the same label (without case) and no `catalog_key` is attached to the
   *   catalog instead, its empty values filled;
   * - on a version of the catalog (`technology_versions.catalog_key`), each of the end of standard
   *   support, the end of extended support and `cpe_version` follows the catalog while it still
   *   holds the value the catalog last wrote (`catalog_state`); a value the tenant changed stays.
   *   An empty `cpe_version` is always completed. A date the catalog withdraws (null) never erases
   *   one. A catalog date that would contradict the other date (extended before standard) is not
   *   applied, the rest is, and the version is named in `dates_kept`;
   * - an identifier the catalog gained is added to `cpe_products`; one the tenant removed is not.
   *   One is removed only when `catalog_state.shipped_cpe` listed it (the shipped file at the
   *   previous pass), the shipped file no longer lists it, `catalog_state.cpe_written` lists it
   *   (the catalog wrote it and the tenant still holds it; a state without `cpe_written` withdraws
   *   nothing until the catalog writes one), and the technology still holds it (without case).
   *   A state without `shipped_cpe` withdraws nothing and records the current
   *   shipped file. An identifier the cache added (endoflife.date, one product per release) stays
   *   in the state while the cache omits it, so a missing cache neither removes it nor offers it
   *   again. An identifier the tenant removed stays in `cpe_products` until the shipped file has
   *   been seen to drop it. One the shipped file withdrew leaves the state, and is added again if
   *   the catalog offers it later. One the tenant added, absent from the state, stays. A shipped
   *   file that lists no identifier, and is not marked `noCpe`, withdraws nothing: the pass logs
   *   it and keeps the previous `shipped_cpe`;
   * - a CVE.org name the catalog gained is added. One the tenant removed is not. One is removed
   *   only when `shipped_cve_names` listed it, the shipped file no longer lists it,
   *   `cve_names_written` lists it, and the technology still holds it (normalized vendor, product
   *   and version). A state without `shipped_cve_names` withdraws nothing and records the current
   *   file. A state without `cve_names_written` withdraws nothing. An empty name list does
   *   withdraw. The column is rewritten only when a name is added or removed;
   * - an empty description the catalog never filled receives the catalog's short description, in
   *   the tenant's language (`tenantLanguage`), and `description_language` records that language.
   *   One the catalog wrote (`catalog_state.description`) and the tenant left unchanged (the same
   *   characters: `description IS NOT DISTINCT FROM` the remembered text) follows the catalog's
   *   description in `description_language` when that text changes. The state and the audit record
   *   the new text only for a row the update changed. A change of the tenant's language rewrites
   *   nothing. A state without `description_language` takes the language whose catalog text equals
   *   the remembered description, and is not rewritten when none does. One the tenant changed stays.
   *   One the catalog withdraws leaves the text in place.
   * A technology without a usable state (adopted before the living catalog, or an unreadable one,
   * named in `malformed_states`) starts from the shipped catalog and from what it holds of the
   * catalog, all counted as offered: what it lacks counts as removed by the tenant, an empty value
   * on a version is completed, and only later additions reach it. Nothing is removed on that pass.
   * `shipped_cpe` records the shipped file as it is now, so an identifier that file no longer lists
   * is not removed on a later pass either.
   * One audit row per technology changed (`system`, `technology-catalog`), including
   * `cpe_products_removed`, `cve_names_added`, `cve_names_removed` and `description_updated`. The scheduled task summary counts the
   * identifiers removed (`cpe_removed`), the names added and removed (`cve_names_added`,
   * `cve_names_removed`) and the descriptions replaced (`descriptions_updated`;
   * a description filled while empty is not counted). A technology whose CPE identifiers or
   * CVE.org names changed is matched again with the vulnerabilities once the transaction commits. A technology whose
   * writes fail is left as it was and named in `errors`; the others are synced.
   */
  async syncTenant(mg: EntityManager, tenantId: string, products: Map<string, CatalogProduct>): Promise<TenantSyncResult> {
    const result = emptyResult();
    const keys = Array.from(products.keys());
    if (keys.length === 0) return result;
    // Two processes starting at once sync one after the other; an adoption waits on the row locks.
    await mg.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`technology-catalog-sync:${tenantId}`]);
    const technologies: TechnologyRow[] = await mg.query(
      `SELECT id, catalog_key, cpe_products, cve_names, description, catalog_state FROM technologies
        WHERE tenant_id = $1 AND catalog_key = ANY($2::text[]) ORDER BY id FOR UPDATE`,
      [tenantId, keys],
    );
    if (technologies.length === 0) return result;
    const versions: VersionRow[] = await mg.query(
      `SELECT id, technology_id, label, build_prefixes, catalog_key, cpe_version,
              to_char(standard_support_end, 'YYYY-MM-DD') AS standard_support_end,
              to_char(extended_support_end, 'YYYY-MM-DD') AS extended_support_end
         FROM technology_versions WHERE tenant_id = $1 AND technology_id = ANY($2::uuid[])`,
      [tenantId, technologies.map((t) => t.id)],
    );
    const language = await this.tenantLanguage(mg, tenantId);
    // All technologies at once; when that fails, one at a time, each under its own savepoint: a
    // product whose values the database refuses holds back its own technologies only.
    await mg.query(`SAVEPOINT technology_catalog_sync`);
    try {
      const all = await this.apply(mg, tenantId, technologies, versions, products, language);
      await mg.query(`RELEASE SAVEPOINT technology_catalog_sync`);
      return all;
    } catch {
      await mg.query(`ROLLBACK TO SAVEPOINT technology_catalog_sync`);
    }
    for (const tech of technologies) {
      await mg.query(`SAVEPOINT technology_catalog_sync`);
      try {
        const one = await this.apply(mg, tenantId, [tech], versions.filter((v) => v.technology_id === tech.id), products, language);
        await mg.query(`RELEASE SAVEPOINT technology_catalog_sync`);
        addResult(result, one);
      } catch (error: any) {
        await mg.query(`ROLLBACK TO SAVEPOINT technology_catalog_sync`);
        result.errors.push(`${tech.catalog_key}: ${String(error?.message ?? error).slice(0, 300)}`);
      }
    }
    return result;
  }

  /**
   * The language of the descriptions the sync fills: the tenant's (`tenants.metadata.language`,
   * set at its creation) when it has one; otherwise the language most of its enabled users chose
   * (`users.locale`, the one the adoption reads), the first in en, fr, de, es order on a tie;
   * otherwise English.
   */
  private async tenantLanguage(mg: EntityManager, tenantId: string): Promise<CatalogLanguage> {
    const [tenant]: Array<{ metadata: unknown }> = await mg.query(`SELECT metadata FROM tenants WHERE id = $1`, [tenantId]);
    const metadata = tenant?.metadata && typeof tenant.metadata === 'object' ? (tenant.metadata as Record<string, unknown>) : {};
    if (metadata[TENANT_LANGUAGE_METADATA_KEY]) return tenantSeedLanguage(metadata);
    const rows: Array<{ locale: string; n: number }> = await mg.query(
      `SELECT lower(split_part(locale, '-', 1)) AS locale, count(*)::int AS n FROM users
        WHERE tenant_id = $1 AND status = 'enabled' AND lower(split_part(locale, '-', 1)) IN ('en', 'fr', 'de', 'es')
        GROUP BY 1`,
      [tenantId],
    );
    const order: CatalogLanguage[] = ['en', 'fr', 'de', 'es'];
    const best = rows.sort((a, b) => b.n - a.n || order.indexOf(a.locale as CatalogLanguage) - order.indexOf(b.locale as CatalogLanguage))[0];
    return (best?.locale as CatalogLanguage) ?? 'en';
  }

  /** The sync of `technologies` (see `syncTenant`), in one pass. */
  private async apply(
    mg: EntityManager,
    tenantId: string,
    technologies: TechnologyRow[],
    versions: VersionRow[],
    products: Map<string, CatalogProduct>,
    language: CatalogLanguage,
  ): Promise<TenantSyncResult> {
    const result = emptyResult();
    const byKey = new Map(versions.filter((v) => v.catalog_key).map((v) => [`${v.technology_id}|${v.catalog_key}`, v]));

    const inserts: Array<Record<string, unknown>> = [];
    const updates: Array<Record<string, unknown>> = [];
    const techUpdates: TechnologyUpdate[] = [];
    const changes = new Map<string, { label: string[]; updated: string[]; attached: string[]; cpe: string[]; removed: string[]; namesAdded: CveName[]; namesRemoved: CveName[]; description: boolean; descriptionUpdated: boolean }>();
    const changeOf = (id: string) => changes.get(id) ?? changes.set(id, { label: [], updated: [], attached: [], cpe: [], removed: [], namesAdded: [], namesRemoved: [], description: false, descriptionUpdated: false }).get(id)!;

    for (const tech of technologies) {
      const product = products.get(tech.catalog_key)!;
      // The shipped file is the only withdrawal base. A key it no longer lists is not replaced by
      // the living product (the cache included): nothing is removed, and `shipped_cpe` stays as
      // recorded. Versions still follow `product`.
      const shipped = this.catalog.shippedProduct(tech.catalog_key);
      const rows = versions.filter((v) => v.technology_id === tech.id);
      const parsed = readState(tech.catalog_state);
      if (tech.catalog_state !== null && tech.catalog_state !== undefined && !parsed) result.malformed_states.push(tech.catalog_key);
      // No usable state (adopted before the living catalog, or unreadable): what the shipped file
      // offers and what the technology holds of the catalog count as offered, so nothing the tenant
      // deleted comes back; an empty value on a version counts as the catalog's and is completed.
      const bootstrap = !parsed;
      const heldNames = nameList(tech.cve_names);
      const state: CatalogState = parsed ?? startingState(shipped, product, tech.cpe_products, heldNames ?? [], rows);

      const has = new Set(tech.cpe_products.map((p) => p.toLowerCase()));
      const offeredBefore = new Set(state.cpe_products.map((p) => p.toLowerCase()));
      const shippedNowList = shipped ? lowerSorted(shipped.cpe_products) : [];
      const shippedNow = new Set(shippedNowList);
      // Absent `shipped_cpe` (a state from before this field, or none at all): this pass withdraws
      // nothing and records the shipped file. The cache is not a withdrawal base.
      const shippedKnown = Array.isArray(state.shipped_cpe);
      const shippedBefore = new Set((state.shipped_cpe ?? []).map((p) => p.toLowerCase()));
      const offered = lowerSorted([...(shipped?.cpe_products ?? []), ...product.cpe_products]);
      const cpeAdded = lowerSorted(product.cpe_products).filter((p) => !offeredBefore.has(p) && !has.has(p));
      let cpeRemoved: string[] = [];
      let recordShipped = true;
      if (bootstrap || !shippedKnown || !shipped) {
        cpeRemoved = [];
        if (!shipped) recordShipped = false;
      } else {
        const gone = Array.from(shippedBefore).filter((p) => !shippedNow.has(p)).sort();
        // A file that lost every identifier without saying `noCpe` is a bad build, not a withdrawal.
        if (shippedNow.size === 0 && gone.length > 0 && !markedNoCpe(shipped)) {
          cpeRemoved = [];
          recordShipped = false;
          this.logger.warn(`[${CATALOG_SYNC_TASK_NAME}] ${tech.catalog_key}: the shipped file lists no CPE identifier and is not marked noCpe; no identifier was withdrawn`);
        } else {
          // Only an identifier the catalog wrote. One the tenant typed, or held before adoption, is absent here.
          const written = new Set((state.cpe_written ?? []).map((p) => p.toLowerCase()));
          cpeRemoved = gone.filter((p) => has.has(p) && written.has(p));
        }
      }
      const removedNow = new Set(cpeRemoved);
      const stillHeld = new Set(Array.from(has).filter((p) => !removedNow.has(p)));
      state.cpe_written = lowerSorted([
        ...(state.cpe_written ?? []).filter((p) => stillHeld.has(p.toLowerCase())),
        ...cpeAdded,
      ]);
      const seenWithdrawn = recordShipped && shippedKnown && !bootstrap
        ? new Set(Array.from(shippedBefore).filter((p) => !shippedNow.has(p)))
        : new Set<string>();
      // A cache identifier stays until the shipped file itself has listed it and then dropped it.
      state.cpe_products = lowerSorted([
        ...state.cpe_products.filter((p) => !seenWithdrawn.has(p.toLowerCase())),
        ...offered.filter((p) => !seenWithdrawn.has(p)),
      ]);
      if (recordShipped) state.shipped_cpe = shippedNowList;
      if (cpeAdded.length) changeOf(tech.id).cpe.push(...cpeAdded);
      if (cpeRemoved.length) changeOf(tech.id).removed.push(...cpeRemoved);
      const names = heldNames === null
        ? { added: [] as CveName[], removed: [] as CveName[], column: null as CveName[] | null }
        : syncCveNames(state, shipped, product, heldNames, bootstrap);
      if (names.added.length) changeOf(tech.id).namesAdded.push(...names.added);
      if (names.removed.length) changeOf(tech.id).namesRemoved.push(...names.removed);
      const loose = new Map(rows.filter((r) => !r.catalog_key).map((r) => [r.label.toLowerCase(), r]));

      for (const version of product.versions) {
        const next = valuesOf(version);
        const memo = state.versions[version.key];
        const fullKey = `${product.key}:${version.key}`;
        const row = byKey.get(`${tech.id}|${fullKey}`);
        if (!row) {
          const typed = loose.get(version.label.toLowerCase());
          if (typed) {
            // Typed with this label before the catalog had it (a server import, a link): attached to
            // the catalog, its empty values filled; a value the tenant gave stays the tenant's.
            loose.delete(version.label.toLowerCase());
            const current = rowValues(typed);
            const target: CatalogVersionValues = { ...current };
            for (const field of FIELDS) if (current[field] === null) target[field] = next[field];
            const kept = keepConsistent(target, current);
            if (kept.length) result.dates_kept.push(`${product.key} ${typed.label}`);
            const newMemo: CatalogVersionValues = { ...next };
            for (const field of kept) newMemo[field] = current[field];
            updates.push({
              id: typed.id, catalog_key: fullKey, ...target, attach: true,
              build_prefixes: typed.build_prefixes.length ? undefined : version.build_prefixes ?? [],
              seen: { ...current, catalog_key: null },
            });
            state.versions[version.key] = newMemo;
            continue;
          }
          if (!memo) {
            inserts.push({
              technology_id: tech.id, label: version.label, cpe_version: next.cpe_version, build_prefixes: version.build_prefixes ?? [],
              standard_support_end: next.standard_support_end, extended_support_end: next.extended_support_end, catalog_key: fullKey,
            });
          }
          // Offered before and gone: deleted by the tenant, left alone.
          state.versions[version.key] = next;
          continue;
        }
        const current = rowValues(row);
        const base = memo ?? current;
        const target: CatalogVersionValues = { ...current };
        const newMemo: CatalogVersionValues = { ...base };
        for (const field of FIELDS) {
          const was = base[field] ?? null;
          const now = current[field];
          const fresh = next[field];
          // An empty cpe_version on a version of the catalog is never the tenant's choice.
          const empty = now === null && (field === 'cpe_version' || bootstrap);
          if (now !== was && !empty) {
            newMemo[field] = fresh; // the tenant's value stays
            continue;
          }
          if (fresh === null && now !== null && field !== 'cpe_version') continue; // a date withdrawn upstream never erases one
          target[field] = fresh;
          newMemo[field] = fresh;
        }
        const kept = keepConsistent(target, current);
        if (kept.length) result.dates_kept.push(`${product.key} ${row.label}`);
        for (const field of kept) newMemo[field] = current[field];
        state.versions[version.key] = newMemo;
        // Prefixes the catalog names now, on a version that has none; the tenant's own stay.
        const prefixes = row.build_prefixes.length === 0 && version.build_prefixes?.length ? version.build_prefixes : undefined;
        if (!prefixes && !FIELDS.some((field) => target[field] !== current[field])) continue;
        updates.push({ id: row.id, catalog_key: row.catalog_key, ...target, attach: false, build_prefixes: prefixes, seen: { ...current, catalog_key: row.catalog_key } });
      }
      // An empty description the catalog never filled receives the catalog's, in the tenant's
      // language. One the catalog wrote follows a new text in the language it was written in
      // (`description_language`) while the tenant still holds the same characters. A space or a
      // line break the tenant added keeps it. A change of the tenant's language rewrites nothing.
      // Without a recorded language, the language whose catalog text equals the remembered
      // description is recorded, and nothing is rewritten when none equals it. One the tenant
      // changed stays. One the catalog withdraws leaves the text in place. The new text is written
      // into the state only when the update below changes the row.
      const catalogLanguages = ['en', 'fr', 'de', 'es'] as const;
      const remembered = typeof state.description === 'string' ? state.description : null;
      let descriptionLanguage = state.description_language ?? null;
      if (remembered && !spaceBlank(remembered) && !descriptionLanguage) {
        const matches = catalogLanguages.filter((code) => this.catalog.textIn(product.key, code) === remembered);
        descriptionLanguage = (matches.includes(language) ? language : matches[0]) ?? null;
        if (descriptionLanguage) state.description_language = descriptionLanguage;
      }
      const fresh = descriptionLanguage ? this.catalog.textIn(product.key, descriptionLanguage) : null;
      let description: string | null = null;
      let descriptionMode: 'fill' | 'update' | null = null;
      let descriptionSeen: string | null = null;
      let writtenLanguage: string | null = null;
      if (spaceBlank(remembered)) {
        const filled = this.catalog.description(product.key, language);
        if (spaceBlank(tech.description) && filled) {
          description = filled;
          descriptionMode = 'fill';
          writtenLanguage = language;
        }
      } else if (descriptionLanguage && tech.description === remembered && fresh !== null && fresh !== remembered) {
        description = fresh;
        descriptionMode = 'update';
        descriptionSeen = remembered;
        writtenLanguage = descriptionLanguage;
      }
      techUpdates.push({
        id: tech.id, cpe_added: cpeAdded, cpe_removed: cpeRemoved, cve_names: names.column,
        names_added: names.added, names_removed: names.removed, description,
        description_mode: descriptionMode, description_seen: descriptionSeen,
        description_language: writtenLanguage, state,
      });
    }

    if (inserts.length) {
      const added: Array<{ technology_id: string; label: string }> = await mg.query(
        `INSERT INTO technology_versions (tenant_id, technology_id, label, cpe_version, build_prefixes, standard_support_end, extended_support_end, catalog_key)
         SELECT $1, v.technology_id, v.label, v.cpe_version, ARRAY(SELECT jsonb_array_elements_text(v.build_prefixes)),
                v.standard_support_end::date, v.extended_support_end::date, v.catalog_key
           FROM jsonb_to_recordset($2::jsonb) AS v(technology_id uuid, label text, cpe_version text, build_prefixes jsonb,
                                                   standard_support_end text, extended_support_end text, catalog_key text)
         ON CONFLICT (tenant_id, technology_id, lower(label)) DO NOTHING
         RETURNING technology_id, label`,
        [tenantId, JSON.stringify(inserts)],
      );
      for (const row of added) changeOf(row.technology_id).label.push(row.label);
      result.versions_added = added.length;
    }
    if (updates.length) {
      // Compare and set: a value the tenant changed since it was read is not overwritten. An UPDATE
      // answers [rows, count]: read its rows through a CTE.
      const updated: Array<{ technology_id: string; label: string; attach: boolean }> = await mg.query(
        `WITH changed AS (
         UPDATE technology_versions v
            SET catalog_key = u.catalog_key,
                standard_support_end = u.standard_support_end::date,
                extended_support_end = u.extended_support_end::date,
                cpe_version = u.cpe_version,
                build_prefixes = CASE WHEN u.build_prefixes IS NULL THEN v.build_prefixes
                                      ELSE ARRAY(SELECT jsonb_array_elements_text(u.build_prefixes)) END
           FROM jsonb_to_recordset($2::jsonb) AS u(id uuid, catalog_key text, standard_support_end text, extended_support_end text,
                                                   cpe_version text, build_prefixes jsonb, attach boolean, seen jsonb)
          WHERE v.tenant_id = $1 AND v.id = u.id
            AND v.catalog_key IS NOT DISTINCT FROM u.seen->>'catalog_key'
            AND to_char(v.standard_support_end, 'YYYY-MM-DD') IS NOT DISTINCT FROM u.seen->>'standard_support_end'
            AND to_char(v.extended_support_end, 'YYYY-MM-DD') IS NOT DISTINCT FROM u.seen->>'extended_support_end'
            AND v.cpe_version IS NOT DISTINCT FROM u.seen->>'cpe_version'
         RETURNING v.technology_id, v.label, u.attach
         )
         SELECT technology_id, label, attach FROM changed`,
        [tenantId, JSON.stringify(updates)],
      );
      for (const row of updated) (row.attach ? changeOf(row.technology_id).attached : changeOf(row.technology_id).updated).push(row.label);
      result.versions_attached = updated.filter((row) => row.attach).length;
      result.versions_updated = updated.length - result.versions_attached;
    }
    const written = techUpdates.filter((tech) => {
      const original = technologies.find((t) => t.id === tech.id)!;
      return tech.cpe_added.length > 0 || tech.cpe_removed.length > 0 || tech.cve_names !== null || tech.description !== null || canonical(original.catalog_state) !== canonical(tech.state);
    });
    if (written.length) {
      // The description flag is computed on the row as it stands, then the update applies it.
      // An UPDATE answers [rows, count]: read the rows through the CTE. State and audit move
      // only for a description the statement changed.
      const described: Array<{ technology_id: string; description_applied: boolean; description_mode: 'fill' | 'update' | null }> = await mg.query(
        `WITH changed AS (
         UPDATE technologies t
            SET catalog_state = CASE
                  WHEN u.description_applied THEN u.state || jsonb_strip_nulls(jsonb_build_object(
                    'description', u.description, 'description_language', u.description_language))
                  ELSE u.state END,
                cpe_products = CASE
                  WHEN jsonb_array_length(u.cpe_added) = 0 AND jsonb_array_length(u.cpe_removed) = 0 THEN t.cpe_products
                  ELSE ARRAY(
                    SELECT DISTINCT id
                      FROM unnest(t.cpe_products || CASE WHEN jsonb_array_length(u.cpe_added) = 0 THEN '{}'::text[]
                                                         ELSE ARRAY(SELECT jsonb_array_elements_text(u.cpe_added)) END) AS id
                     WHERE NOT EXISTS (
                       SELECT 1 FROM jsonb_array_elements_text(u.cpe_removed) AS x WHERE lower(x) = lower(id))
                     ORDER BY 1)
                  END,
                description = CASE WHEN u.description_applied THEN u.description ELSE t.description END,
                cve_names = CASE WHEN u.cve_names IS NULL THEN t.cve_names ELSE u.cve_names END
           FROM (
             SELECT u.*,
                    (u.description IS NOT NULL AND (
                       (u.description_mode = 'fill' AND NULLIF(btrim(t2.description), '') IS NULL)
                       OR (u.description_mode = 'update' AND t2.description IS NOT DISTINCT FROM u.description_seen)
                    )) AS description_applied
               FROM jsonb_to_recordset($2::jsonb) AS u(id uuid, cpe_added jsonb, cpe_removed jsonb, cve_names jsonb, description text,
                                                       description_mode text, description_seen text, description_language text, state jsonb)
               JOIN technologies t2 ON t2.tenant_id = $1 AND t2.id = u.id
           ) AS u
          WHERE t.tenant_id = $1 AND t.id = u.id
         RETURNING t.id AS technology_id, u.description_applied, u.description_mode
         )
         SELECT technology_id, description_applied, description_mode FROM changed`,
        [tenantId, JSON.stringify(written)],
      );
      for (const row of described) {
        if (!row.description_applied) continue;
        if (row.description_mode === 'fill') changeOf(row.technology_id).description = true;
        else if (row.description_mode === 'update') changeOf(row.technology_id).descriptionUpdated = true;
      }
      result.cpe_added = written.reduce((sum, tech) => sum + tech.cpe_added.length, 0);
      result.cpe_removed = written.reduce((sum, tech) => sum + tech.cpe_removed.length, 0);
      result.cve_names_added = written.reduce((sum, tech) => sum + tech.names_added.length, 0);
      result.cve_names_removed = written.reduce((sum, tech) => sum + tech.names_removed.length, 0);
      result.descriptions_updated = described.filter((row) => row.description_applied && row.description_mode === 'update').length;
    }
    for (const [technologyId, change] of changes) {
      if (!change.label.length && !change.updated.length && !change.attached.length && !change.cpe.length && !change.removed.length && !change.namesAdded.length && !change.namesRemoved.length && !change.description && !change.descriptionUpdated) continue;
      result.technologies += 1;
      await this.audit.log({
        table: 'technologies', recordId: technologyId, action: 'update', before: null,
        after: {
          catalog_sync: {
            versions_added: change.label, versions_updated: change.updated, versions_attached: change.attached,
            cpe_products_added: change.cpe, cpe_products_removed: change.removed,
            cve_names_added: change.namesAdded, cve_names_removed: change.namesRemoved,
            description_filled: change.description, description_updated: change.descriptionUpdated,
          },
        },
        source: 'system', sourceRef: CATALOG_SYNC_TASK_NAME,
      }, { manager: mg });
    }
    for (const tech of written) {
      if (tech.cpe_added.length === 0 && tech.cpe_removed.length === 0 && tech.cve_names === null) continue;
      // Same bridge as a manual edit: after commit, the feed matches this technology again
      // (rows of a removed product disappear) and collects an identifier it has never seen.
      // A name change with no new identifier still matches again (`products` empty).
      await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId: tech.id, products: tech.cpe_added });
    }
    return result;
  }
}
