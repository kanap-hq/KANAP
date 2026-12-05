import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { parseString } from '@fast-csv/parse';
import { ChildProcess, spawn as nodeSpawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { DataSource, EntityManager } from 'typeorm';
import { TENANT_RESET_RUNNING_CODE, TenantResetService } from '../admin/tenants/tenant-reset.service';
import { capexDimensionTable } from '../analytics/capex-dimensions.seed';
import { DEFAULT_ANALYTICS_AXIS_CODE } from '../analytics/analytics-axes.util';
import {
  RECOMMENDED_DIMENSIONS,
  SEED_LANGUAGES,
  TENANT_LANGUAGE_METADATA_KEY,
  tenantSeedLanguage,
} from '../analytics/recommended-dimensions.seed';
import { AuthService } from '../auth/auth.service';
import { DEFAULT_ACCESS_TOKEN_TTL, parseDurationMs } from '../auth/token-ttl.util';
import { StripeConfigService } from '../billing/stripe/stripe.config';
import { Subscription, SubscriptionStatus } from '../billing/subscription.entity';
import { evaluateSubscriptionAccess, isTrialRunning } from '../billing/subscription-freeze.util';
import { trackBackgroundWork } from '../common/background-work';
import { NeverRejects } from '../common/never-rejects';
import { analyzeTables, lineImportTables } from '../spend/budget-import-statistics';
import { throwNotAvailableInMode } from '../common/feature-gates';
import { tenantSlugFromHost } from '../common/tenancy/request-tenancy.middleware';
import { withTenant } from '../common/tenant-runner';
import { resolveNotificationBaseUrl } from '../common/url';
import { Features } from '../config/features';
import { startingClassificationNames } from '../portfolio/starting-classification.seed';
import { TenantBaselineService } from '../tenants/tenant-baseline.service';
import { TenantStatus } from '../tenants/tenant.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { isTenantAdministrator } from '../onboarding/tenant-administrator';
import { User } from '../users/user.entity';

/**
 * Sample data (the Fromage & Co set) in a cloud tenant.
 *
 * The loader is the fixture script `fixtures/fromage-co/setup-tenant.mjs` in server mode, run
 * as a child process of the API. It calls the API of this installation on 127.0.0.1 with the
 * tenant's Host and an access token of the administrator who asked for the load, passed in its
 * environment only. The load is visible and not atomic: when it fails, the tenant is reset to
 * its post-activation state (TenantResetService) once the process has ended.
 *
 * The state lives in `tenants.metadata.demo` (every API process reads the same one), written by
 * conditional updates of that key alone:
 *   idle → loading → loaded            the load succeeded
 *          loading → resetting → failed the load failed, timed out or its process died
 *   loaded | failed → resetting → idle  a reset asked for by an administrator
 *   loading → resetting → idle          a load stopped on request (`cancelLoad`)
 * While the status is `resetting`, the tenancy middleware refuses the tenant's write requests
 * (409 `tenant_resetting`). Each run carries an id: a run only moves the state it claimed, so a
 * late write of an old run never moves a newer one.
 *
 * The services that save the whole `tenants.metadata` object (currency settings, IT operations
 * settings) lock the row before they read it, so these updates of one key merge with theirs. A
 * new writer of the whole object must lock the row first as well.
 */

export const DEMO_STATUSES = ['idle', 'loading', 'loaded', 'failed', 'resetting'] as const;
export type DemoStatus = (typeof DEMO_STATUSES)[number];

/** Why a load ended in `failed` (read by the interface, never a raw message). */
export type DemoErrorCode =
  | 'load_failed' // the loader reported an error or a warning
  | 'load_timeout' // the loader ran longer than the time limit and was stopped
  | 'load_not_started' // the loader process could not be started
  | 'load_interrupted' // the API process that ran the load stopped
  | 'reset_failed'; // the automatic reset after a failed load failed too

/**
 * The languages the sample data comes in: the English set and the sets generated from it
 * (fixtures/fromage-co/translations, DATASET_LANGUAGES there).
 */
export const DEMO_DATA_LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
export type DemoDataLanguage = (typeof DEMO_DATA_LANGUAGES)[number];

function isDemoDataLanguage(value: unknown): value is DemoDataLanguage {
  return typeof value === 'string' && (DEMO_DATA_LANGUAGES as readonly string[]).includes(value);
}

/** The sample data language for a requested one (a tenant language, `fr-FR` gives `fr`): any other value gives `en`. */
export function resolveDemoDataLanguage(language: unknown): DemoDataLanguage {
  const requested = String(language ?? '').trim().toLowerCase().split(/[-_]/, 1)[0];
  return isDemoDataLanguage(requested) ? requested : 'en';
}

/** The state of the sample data of a tenant, as `getStatus` returns it. */
export type DemoDataState = {
  status: DemoStatus;
  /** The step the running load is at (a loader step name), null otherwise. */
  step: string | null;
  started_at: string | null;
  heartbeat_at: string | null;
  loaded_at: string | null;
  /** The user who started the last load. */
  loaded_by: string | null;
  failed_at: string | null;
  error_code: DemoErrorCode | null;
  /** When an administrator hid the home banner (written by the interface). */
  dismissed_at: string | null;
  /** When sample data was last loaded in full. A reset keeps it: the home banner never shows again. */
  ever_loaded_at: string | null;
  /** When the last reset an administrator asked for failed; cleared by the next load or reset. */
  reset_failed_at: string | null;
  /** The sample data language of the last load; absent on a tenant loaded before the sample data had one. */
  language?: DemoDataLanguage;
};

/**
 * The stored state: the public one plus the id of the run that owns it and the administrator
 * who asked for the running reset (for the e-mail, also when another API process finishes it).
 */
type StoredDemoState = DemoDataState & {
  run_id: string | null;
  reset_by: string | null;
  /** A stop of the running load asked for (`cancelLoad`): when, and by whom. */
  cancel_requested_at: string | null;
  cancel_requested_by: string | null;
  /** False when the running reset sends no e-mail (`startReset` with `notify: false`); null otherwise. */
  reset_notify: boolean | null;
};

/** What the administration page and the home banner read (`GET /admin/sample-data`). */
export type DemoDataOverview = DemoDataState & {
  /**
   * Sample data can be loaded now: status `idle` or `failed`, the subscription in good standing,
   * the workspace in its starting state.
   */
  can_load: boolean;
  /** Why a load would be refused now (status `idle` or `failed`), null when it would not be. */
  load_refusal: DemoLoadRefusal | null;
  /**
   * What stands in the way when `load_refusal` is `tenant_not_empty`: each table, and how many of
   * its rows are outside the starting state (`countTenantContent`). Null otherwise. The banner
   * view leaves it null.
   */
  blocking: TenantContentCount[] | null;
  /** Objects users created since the load (`countCreatedSinceLoad`); null unless the status is `loaded`. */
  created_since_load: number | null;
  /**
   * "Erase everything" can start now (`startReset`): after a load, loaded or failed, and while
   * the trial runs, in an idle workspace that holds data (`load_refusal` `tenant_not_empty`).
   */
  can_reset: boolean;
  /** The name an administrator types to confirm a reset. */
  workspace_name: string;
  /** Who started the last load: their name, or their email address when they have none. */
  loaded_by_name: string | null;
  /**
   * The automatic load is waiting for a free slot in this API process (`provisioning`).
   * True only while the stored status is `idle` or `failed`. Not stored.
   */
  queued: boolean;
};

/**
 * `page`: everything, including `blocking` when the workspace is not empty. `banner`: what the
 * home banner needs, cheaply: no count of the objects created since a load, no list of what
 * blocks a load, and no check of the workspace content once the banner can no longer show
 * (hidden, or sample data loaded once): then `can_load` is false.
 */
export type DemoOverviewView = 'page' | 'banner';

/** The refusals of a load the page explains in advance (the same codes as the load's errors). */
export type DemoLoadRefusal = 'SUBSCRIPTION_FROZEN' | 'TRIAL_EXPIRED' | 'tenant_not_empty';

/** A reset started by `startReset`: the state it moved to, and the reset itself. */
export type StartedDemoReset = {
  state: DemoDataState;
  /** Resolves with the final state once the workspace is reset; rejects when the reset failed. */
  done: Promise<DemoDataState>;
};

/** The code of the 400 a reset gets when the typed workspace name does not match. */
export const CONFIRMATION_MISMATCH_CODE = 'confirmation_mismatch';

/** The code of the 403 the reset of a workspace holding its own data gets once the trial is over. */
export const RESET_TRIAL_ONLY_CODE = 'reset_trial_only';

/**
 * The main business tables of a workspace, and the configuration tables an administrator fills
 * before any business data. Sample data is loaded only into a workspace where they are all
 * empty, because the reset after a failed load erases them (`findTenantContent` adds the tables
 * that activation fills). None of them is written at activation, by a scheduled job or by
 * browsing: only by a user's own create, import or setting save. The dimension values are not
 * here: every workspace starts with those of the three CAPEX dimensions (lot C1), so
 * `findTenantContent` checks them apart, the seeded values left out.
 */
export const DEMO_LOAD_EMPTY_TABLES = [
  'applications',
  'app_instances',
  'assets',
  'business_processes',
  'connections',
  'contacts',
  'contracts',
  'cost_centers',
  'departments',
  'incidents',
  'interfaces',
  'locations',
  'portfolio_projects',
  'portfolio_requests',
  'spend_items',
  'suppliers',
  'tasks',
  // Configuration: portfolio classification (the starting sources and categories left out),
  // AI integrations and agents.
  'portfolio_sources',
  'portfolio_categories',
  'portfolio_streams',
  'ai_adapter_configs',
  'ai_agent_definitions',
] as const;

type SeededClassificationTable = 'portfolio_sources' | 'portfolio_categories';

/** The query parameter that holds the seeded names of a classification table (`countTenantContent`). */
const SEEDED_CLASSIFICATION_PARAM: Record<SeededClassificationTable, string> = {
  portfolio_sources: '$6',
  portfolio_categories: '$7',
};

/** The loader, from the backend directory (`src/`, `dist/` and `ci-dist/` all sit below it). */
export const DEMO_SCRIPT_RELATIVE_PATH = path.join('fixtures', 'fromage-co', 'setup-tenant.mjs');

/** The environment variables the loader gets besides its own `KANAP_DEMO_*` inputs. */
export const LOADER_INHERITED_ENV = ['PATH', 'NODE_ENV'] as const;

const STEP_LINE = /^KANAP_DEMO_STEP ([a-z0-9-]{1,64})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/** Lines of loader output kept in memory for the server log of a failed load. */
const OUTPUT_LINES_KEPT = 40;
const OUTPUT_LINE_MAX = 400;

/** The wait before the second try of the `loaded` update. */
const LOADED_RETRY_DELAY_MS = 1_000;

/**
 * The advisory lock namespace of the load claim ("DEMO"): the two-key form, apart from the
 * tenant reset lock and the other namespaces.
 */
const DEMO_LOCK_NAMESPACE = 0x44454d4f;
const DEMO_CLAIM_LOCK_KEY = 'demo-load-claim';

export type DemoLoaderConfig = {
  /** The loader script; null when it is not found below the backend directory. */
  scriptPath: string | null;
  /** The API root the loader calls: this installation, on the loopback address. */
  apiUrl: string;
  /** Loads running at once over every tenant (`DEMO_LOAD_MAX_CONCURRENT`, default 2). */
  maxConcurrent: number;
  heartbeatMs: number;
  /** A load or a reset whose heartbeat is older is dead: its API process stopped. */
  staleMs: number;
  /** A load running longer is stopped and counts as failed (below the token lifetime). */
  timeoutMs: number;
  /** At trial activation, a load refused for `demo_load_capacity` is tried again this often... */
  provisionRetryMs: number;
  /** ...for this long (`provisionTrialSampleData`). */
  provisionRetryMaxMs: number;
  spawn: typeof nodeSpawn;
};

/**
 * A trial created longer ago than this, still `idle`, was left that way on purpose.
 * The start-up resume ignores it. Next to `provisionRetryMaxMs` (the wait inside one process).
 */
const PROVISION_RESUME_MAX_AGE_MS = 2 * 60 * 60_000;

/**
 * The loader script, looked up from `from` up to the backend directory (the one holding
 * package.json and tsconfig.json, as `backendPath()` finds it); null when it is not there.
 */
export function findDemoScript(from: string = __dirname): string | null {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, DEMO_SCRIPT_RELATIVE_PATH);
    if (fs.existsSync(candidate)) return candidate;
    const backendRoot = fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'tsconfig.json'));
    if (backendRoot || path.dirname(dir) === dir) return null;
  }
}

/** The longest a load may run: 12 minutes, and 60 s less than the lifetime of its access token. */
export const DEMO_LOAD_MAX_MS = 12 * 60_000;
const TOKEN_MARGIN_MS = 60_000;
const MIN_LOAD_TIMEOUT_MS = 30_000;

export function demoLoadTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  // The lifetime AuthService.signToken gives the token.
  const tokenMs = parseDurationMs(env.JWT_ACCESS_TOKEN_TTL || DEFAULT_ACCESS_TOKEN_TTL);
  return Math.max(MIN_LOAD_TIMEOUT_MS, Math.min(DEMO_LOAD_MAX_MS, tokenMs - TOKEN_MARGIN_MS));
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const text = String(raw ?? '').trim();
  if (!/^\d+$/.test(text)) return fallback;
  const value = Number(text);
  return Number.isSafeInteger(value) && value >= 1 ? value : fallback;
}

export function readDemoLoaderConfig(env: NodeJS.ProcessEnv = process.env): DemoLoaderConfig {
  return {
    scriptPath: findDemoScript(),
    apiUrl: `http://127.0.0.1:${positiveInt(env.PORT, 8080)}`,
    maxConcurrent: positiveInt(env.DEMO_LOAD_MAX_CONCURRENT, 2),
    heartbeatMs: 15_000,
    staleMs: 2 * 60_000,
    timeoutMs: demoLoadTimeoutMs(env),
    provisionRetryMs: 30_000,
    provisionRetryMaxMs: 10 * 60_000,
    spawn: nodeSpawn,
  };
}

export type LoaderInputs = {
  apiUrl: string;
  host: string;
  token: string;
  startingCompany: string;
  year: number;
  language: DemoDataLanguage;
};

/**
 * The loader's whole environment: PATH and NODE_ENV of the API, its six inputs, nothing else
 * (no database address, no secret of the API). The token travels only here.
 */
export function buildLoaderEnv(inputs: LoaderInputs, parent: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of LOADER_INHERITED_ENV) {
    const value = parent[key];
    if (value) env[key] = value;
  }
  env.KANAP_DEMO_API_URL = inputs.apiUrl;
  env.KANAP_DEMO_HOST = inputs.host;
  env.KANAP_DEMO_TOKEN = inputs.token;
  env.KANAP_DEMO_STARTING_COMPANY = inputs.startingCompany;
  env.KANAP_DEMO_YEAR = String(inputs.year);
  env.KANAP_DEMO_LANGUAGE = inputs.language;
  return env;
}

/** The host name of a request Host header: lower case, without the port; null when malformed. */
export function normalizeTenantHost(host: unknown): string | null {
  const name = String(host ?? '').trim().toLowerCase().split(':')[0] ?? '';
  return HOST_NAME.test(name) && name.length <= 253 ? name : null;
}

/** The account numbers of a chart of accounts template (its CSV, as the account import reads it). */
async function templateAccountNumbers(csv: string): Promise<string[]> {
  const numbers: string[] = [];
  await new Promise<void>((resolve, reject) => {
    parseString(csv.replace(/^\uFEFF/, ''), { headers: true, delimiter: ';', ignoreEmpty: true, trim: true })
      .on('data', (row: Record<string, string>) => {
        const value = Number.parseInt(String(row.account_number ?? ''), 10);
        if (Number.isSafeInteger(value)) numbers.push(String(value));
      })
      .on('error', reject)
      .on('end', () => resolve());
  });
  return numbers;
}

/**
 * The (dimension code, value name) pairs a tenant may hold in its starting state, lower case:
 * the recommended dimensions in the four languages, and the three CAPEX dimensions of the
 * tenants created before them.
 */
export function startingDimensionValues(): Array<[string, string]> {
  const pairs = new Map<string, [string, string]>();
  const add = (code: string, name: string) => pairs.set(`${code}\u0000${name.toLowerCase()}`, [code, name.toLowerCase()]);
  for (const language of SEED_LANGUAGES) {
    for (const dimension of RECOMMENDED_DIMENSIONS[language]) {
      const codes = dimension.key === 'cost_pool' ? [DEFAULT_ANALYTICS_AXIS_CODE, dimension.code] : [dimension.code];
      for (const code of codes) for (const value of dimension.values) add(code, value.name);
    }
  }
  for (const dimension of capexDimensionTable()) for (const value of dimension.values) add(dimension.code, value.name);
  return [...pairs.values()];
}

/** A table that holds rows outside the starting state, and how many (`countTenantContent`). */
export type TenantContentCount = { table: string; count: number };

/**
 * A document bound to a record (the description a page creates the first time it opens, an
 * incident review) belongs to that record. It is left out of the blocker count and of the
 * count of what was created since the load: the record is the object the page already lists,
 * and opening that page does not create something of the user's own. `d` is the documents row.
 * The link picker uses the same exclusion (`knowledge.service.ts`, `listLinkOptions`).
 */
const DOCUMENT_WITHOUT_BINDING_SQL =
  `NOT EXISTS (SELECT 1 FROM integrated_document_bindings b WHERE b.tenant_id = d.tenant_id AND b.document_id = d.id)`;

/**
 * The tables that hold more than activation leaves, each with how many rows are outside the
 * starting state (empty: the workspace is still in its starting state). Every table of
 * `DEMO_LOAD_EMPTY_TABLES` must be empty, so its count is every row. Activation also creates,
 * and these may hold only that: one company (the count is the companies beyond it); documents
 * in the templates library, and documents bound to a record (`DOCUMENT_WITHOUT_BINDING_SQL`);
 * the chart of accounts made from the default template, with that template's accounts; one
 * standard calendar of a country (region empty, code equal to the country); the values of the
 * recommended dimensions in any of the four languages (`recommended-dimensions.seed.ts`, the
 * cost pool on the default dimension or on `cost_pool`) and those of the three CAPEX dimensions
 * older tenants received (`capex-dimensions.seed.ts`), by dimension code and value name: a value
 * an administrator added, or renamed, counts. And no `.example` user (sample data users). The
 * counts are one query. Runs under the tenant's RLS context.
 */
export async function countTenantContent(manager: EntityManager, tenantId: string): Promise<TenantContentCount[]> {
  const [template]: Array<{ template_code: string; csv_payload: string | null }> = await manager.query(
    `SELECT template_code, csv_payload FROM coa_templates WHERE is_global = true AND loaded_by_default = true LIMIT 1`,
  );
  const [baselineChart]: Array<{ id: string }> = template
    ? await manager.query(`SELECT id FROM chart_of_accounts WHERE tenant_id = $1 AND code = $2 LIMIT 1`, [tenantId, template.template_code])
    : [];
  const templateNumbers = baselineChart && template?.csv_payload ? await templateAccountNumbers(template.csv_payload) : [];
  const checks = [
    ...DEMO_LOAD_EMPTY_TABLES.map((table) => SEEDED_CLASSIFICATION_PARAM[table as SeededClassificationTable]
      // The starting sources and categories (TenantBaselineService) do not count, in any seed language.
      ? `SELECT '${table}' AS t, count(*)::int AS n FROM ${table}
           WHERE tenant_id = $1 AND NOT (lower(name) = ANY(${SEEDED_CLASSIFICATION_PARAM[table as SeededClassificationTable]}::text[]))`
      : `SELECT '${table}' AS t, count(*)::int AS n FROM ${table} WHERE tenant_id = $1`),
    `SELECT 'companies' AS t, GREATEST(count(*) - 1, 0)::int AS n FROM companies WHERE tenant_id = $1`,
    `SELECT 'documents' AS t, count(*)::int AS n
       FROM documents d LEFT JOIN document_libraries l ON l.id = d.library_id AND l.tenant_id = d.tenant_id
      WHERE d.tenant_id = $1 AND l.slug IS DISTINCT FROM 'templates'
        AND ${DOCUMENT_WITHOUT_BINDING_SQL}`,
    `SELECT 'chart_of_accounts' AS t, count(*)::int AS n
       FROM chart_of_accounts WHERE tenant_id = $1 AND id IS DISTINCT FROM $2::uuid`,
    `SELECT 'accounts' AS t, count(*)::int AS n FROM accounts WHERE tenant_id = $1
        AND (coa_id IS DISTINCT FROM $2::uuid OR NOT (account_number::text = ANY($3::text[])))`,
    `SELECT 'working_day_profiles' AS t,
            (count(*) - CASE WHEN count(*) FILTER (
               WHERE region_code IS NULL AND country_iso IS NOT NULL AND code = country_iso) > 0
             THEN 1 ELSE 0 END)::int AS n
       FROM working_day_profiles WHERE tenant_id = $1`,
    `SELECT 'users' AS t, count(*)::int AS n FROM users WHERE tenant_id = $1 AND lower(email) LIKE '%.example'`,
    `SELECT 'analytics_categories' AS t, count(*)::int AS n
       FROM analytics_categories c
       JOIN analytics_axes a ON a.id = c.axis_id AND a.tenant_id = c.tenant_id
      WHERE c.tenant_id = $1
        AND NOT EXISTS (SELECT 1 FROM unnest($4::text[], $5::text[]) AS s(code, name)
                         WHERE lower(a.code) = s.code AND lower(c.name) = s.name)`,
  ];
  const seeded = startingDimensionValues();
  const rows: Array<{ t: string; n: number | string }> = await manager.query(checks.join(' UNION ALL '), [
    tenantId,
    baselineChart?.id ?? null,
    templateNumbers,
    seeded.map(([code]) => code),
    seeded.map(([, name]) => name),
    startingClassificationNames('portfolio_sources'),
    startingClassificationNames('portfolio_categories'),
  ]);
  return rows
    .map((row) => ({ table: row.t, count: Number(row.n) }))
    .filter((row) => row.count > 0);
}

/** The table names of `countTenantContent` (what a load's 409 lists). */
export async function findTenantContent(manager: EntityManager, tenantId: string): Promise<string[]> {
  return (await countTenantContent(manager, tenantId)).map((row) => row.table);
}

/**
 * The tables `countCreatedSinceLoad` reads: the business and configuration tables of a workspace
 * that has data, its dimension values, its companies and its documents (the templates library
 * included: a reset puts back only the starting templates; a document bound to a record is left
 * out, `DOCUMENT_WITHOUT_BINDING_SQL`). Each has `created_at` (checked by the spec). Users are
 * not counted: the reset keeps the real ones.
 */
export const DEMO_CREATED_SINCE_TABLES = [...DEMO_LOAD_EMPTY_TABLES, 'analytics_categories', 'companies', 'documents'] as const;

/**
 * How many objects were created in the workspace after `since` (the end of the sample data
 * load), which a reset erases too: the rows of `DEMO_CREATED_SINCE_TABLES`. A document bound to
 * a record is that record's and is not counted. Runs under the tenant's RLS context.
 */
export async function countCreatedSinceLoad(manager: EntityManager, tenantId: string, since: string): Promise<number> {
  const counts = DEMO_CREATED_SINCE_TABLES.map((table) => table === 'documents'
    ? `SELECT count(*)::int AS n FROM documents d
        WHERE d.tenant_id = $1 AND d.created_at > $2::timestamptz
          AND ${DOCUMENT_WITHOUT_BINDING_SQL}`
    : `SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1 AND created_at > $2::timestamptz`);
  const rows: Array<{ n: number }> = await manager.query(counts.join(' UNION ALL '), [tenantId, since]);
  return rows.reduce((sum, row) => sum + Number(row.n ?? 0), 0);
}

/** The name to type to confirm a reset: the workspace name, or its address name when it has none. */
export function workspaceConfirmationName(tenant: { name: string | null; slug: string }): string {
  return String(tenant.name ?? '').trim() || tenant.slug;
}

/**
 * Whether a typed confirmation matches the workspace name: case, spaces around it and repeated
 * spaces inside it ignored.
 */
export function confirmationMatches(typed: unknown, workspaceName: string): boolean {
  const normalize = (value: string) => value.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  return typeof typed === 'string' && normalize(typed) !== '' && normalize(typed) === normalize(workspaceName);
}

/**
 * Hides the home banner of the sample data for every administrator of the tenant:
 * `metadata.demo.dismissed_at`, one statement on that key alone. A reset keeps it. Returns the
 * state. `executor` is the data source, or a transaction that holds no lock a running reset
 * waits for.
 */
export async function markSampleDataBannerDismissed(
  executor: Pick<EntityManager, 'query'>,
  tenantId: string,
): Promise<DemoDataState> {
  const rows: Array<{ demo: unknown }> = await executor.query(
    `WITH updated AS (
       UPDATE tenants
          SET metadata = jsonb_set(
                CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END,
                '{demo}',
                ${DEMO_SQL} || jsonb_build_object('dismissed_at', $2::text),
                true)
        WHERE id = $1
        RETURNING metadata->'demo' AS demo
     )
     SELECT demo FROM updated`,
    [tenantId, nowIso()],
  );
  return publicState(readDemoState(rows[0]?.demo));
}

function isDemoStatus(value: unknown): value is DemoStatus {
  return typeof value === 'string' && (DEMO_STATUSES as readonly string[]).includes(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The stored state read leniently: anything malformed reads as missing (status `idle`). */
export function readDemoState(raw: unknown): StoredDemoState {
  const demo = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    status: isDemoStatus(demo.status) ? demo.status : 'idle',
    step: text(demo.step),
    started_at: text(demo.started_at),
    heartbeat_at: text(demo.heartbeat_at),
    loaded_at: text(demo.loaded_at),
    loaded_by: text(demo.loaded_by),
    failed_at: text(demo.failed_at),
    error_code: text(demo.error_code) as DemoErrorCode | null,
    dismissed_at: text(demo.dismissed_at),
    ever_loaded_at: text(demo.ever_loaded_at),
    reset_failed_at: text(demo.reset_failed_at),
    run_id: text(demo.run_id),
    reset_by: text(demo.reset_by),
    cancel_requested_at: text(demo.cancel_requested_at),
    cancel_requested_by: text(demo.cancel_requested_by),
    reset_notify: demo.reset_notify === false ? false : null,
    ...(isDemoDataLanguage(demo.language) ? { language: demo.language } : {}),
  };
}

function publicState(state: StoredDemoState): DemoDataState {
  const {
    run_id: _runId,
    reset_by: _resetBy,
    cancel_requested_at: _cancelAt,
    cancel_requested_by: _cancelBy,
    reset_notify: _resetNotify,
    ...rest
  } = state;
  return rest;
}

const nowIso = () => new Date().toISOString();

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The `code` of an HTTP exception's answer, or the error message when it has none. */
const errorCode = (error: unknown): string => {
  const response = (error as { getResponse?: () => unknown })?.getResponse?.();
  const code = response && typeof response === 'object' ? (response as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : errorMessage(error);
};

type TenantRow = {
  id: string;
  slug: string;
  name: string;
  status: string;
  is_system_tenant: boolean | null;
  demo: unknown;
  /** The tenant's seed language (`metadata.language`, see TENANT_LANGUAGE_METADATA_KEY). */
  language: string | null;
};

/** What the stored state must be for a conditional update to apply. */
type StateCondition = {
  statuses: readonly DemoStatus[];
  /** The run that owns the state; undefined: any run. */
  runId?: string | null;
  /** The stored heartbeat; undefined: any. */
  heartbeatAt?: string | null;
  /** Whether a stop of the load was asked for (`cancel_requested_at` set); undefined: either. */
  cancelRequested?: boolean;
  /** True: only while the home banner is shown (`dismissed_at` absent); undefined: either. */
  bannerShown?: true;
};

type ExitOutcome = { code: number | null; signal: NodeJS.Signals | null; error?: Error };

type RunningLoad = {
  runId: string;
  child: ChildProcess | null;
  /** The API process is stopping: the run leaves its state for the reconciliation. */
  stopped: boolean;
  timedOut: boolean;
  /** A stop was asked for (`cancelLoad`) and the loader killed: the load ends `idle`. */
  cancelled: boolean;
};

const DEMO_SQL = `(CASE WHEN jsonb_typeof(metadata->'demo') = 'object' THEN metadata->'demo' ELSE '{}'::jsonb END)`;
const STATUS_SQL = `COALESCE(metadata->'demo'->>'status', 'idle')`;

@Injectable()
export class DemoDataService implements OnApplicationShutdown {
  private readonly logger = new Logger(DemoDataService.name);
  /** Read once at construction; specs replace fields (script, API address, delays, spawn). */
  readonly config: DemoLoaderConfig = readDemoLoaderConfig();
  /** Loads this API process runs, by tenant. */
  private readonly running = new Map<string, RunningLoad>();
  /** Trials whose provisioning is in progress in this process (`provisionTrialSampleData`). */
  private readonly provisioning = new Set<string>();
  private stopping = false;
  /** The lead process's periodic pass over the tenants (`reconcileOnStartup`). */
  private sweepTimer: NodeJS.Timeout | null = null;
  private sweeping: Promise<void> | null = null;
  /** Set on the first start-up pass: later passes do not resume idle trials. */
  private startupTrialsResumed = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly tenantReset: TenantResetService,
    private readonly baseline: TenantBaselineService,
    private readonly auth: AuthService,
    private readonly stripeConfig: StripeConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The tenant's sample data state. A load or a reset left by a stopped API process is taken over. */
  async getStatus(tenantId: string): Promise<DemoDataState> {
    const tenant = await this.readTenant(tenantId);
    return publicState(await this.reconcile(tenant.id, readDemoState(tenant.demo)));
  }

  /**
   * What an administrator of the tenant sees of its sample data: the state, whether a load can
   * start now, whether the automatic load is waiting for a slot (`queued`), the objects created
   * since a load, the name to type for a reset. The `banner` view skips what the home banner does
   * not need (`DemoOverviewView`).
   */
  async getOverview(params: { tenantId: string; actorId: string; view?: DemoOverviewView }): Promise<DemoDataOverview> {
    const tenant = await this.readTenant(params.tenantId);
    await withTenant(this.dataSource, tenant.id, (manager) => this.requireAdministrator(manager, tenant.id, params.actorId));
    const state = publicState(await this.reconcile(tenant.id, readDemoState(tenant.demo)));
    const banner = params.view === 'banner';
    // The trial load waits in this process before the stored status leaves `idle` or `failed`.
    const queued = (state.status === 'idle' || state.status === 'failed') && this.provisioning.has(tenant.id);
    return withTenant(this.dataSource, tenant.id, async (manager) => {
      const mayLoad = state.status === 'idle' || state.status === 'failed';
      const bannerOver = banner && (!!state.dismissed_at || !!state.ever_loaded_at);
      let refusal: DemoLoadRefusal | null = null;
      let blocking: TenantContentCount[] | null = null;
      if (mayLoad && !bannerOver) {
        refusal = await this.subscriptionRefusal(manager, tenant.id);
        if (!refusal) {
          const content = await countTenantContent(manager, tenant.id);
          if (content.length > 0) {
            refusal = 'tenant_not_empty';
            // The home banner only needs the refusal. The page lists the tables.
            if (!banner) blocking = content;
          }
        }
      }
      const canLoad = mayLoad && !bannerOver && refusal === null;
      const canReset = state.status === 'loaded' || state.status === 'failed'
        || (state.status === 'idle' && refusal === 'tenant_not_empty' && (await this.trialRunning(manager, tenant.id)));
      const createdSinceLoad = !banner && state.status === 'loaded' && state.loaded_at
        ? await countCreatedSinceLoad(manager, tenant.id, state.loaded_at)
        : null;
      let loadedByName: string | null = null;
      if (!banner && state.loaded_by && UUID.test(state.loaded_by)) {
        const [user]: Array<{ name: string | null }> = await manager.query(
          `SELECT COALESCE(NULLIF(trim(concat_ws(' ', first_name, last_name)), ''), email) AS name
             FROM users WHERE tenant_id = $1 AND id = $2`,
          [tenant.id, state.loaded_by],
        );
        loadedByName = user?.name ?? null;
      }
      return {
        ...state,
        can_load: canLoad,
        load_refusal: refusal,
        blocking,
        created_since_load: createdSinceLoad,
        can_reset: canReset,
        workspace_name: workspaceConfirmationName(tenant),
        loaded_by_name: loadedByName,
        queued,
      };
    });
  }

  /** Whether the tenant is a system tenant (the platform administration), which has no sample data. */
  async isSystemTenant(tenantId: string): Promise<boolean> {
    if (!UUID.test(String(tenantId ?? ''))) return false;
    const [row]: Array<{ system: boolean | null }> = await this.dataSource.query(
      `SELECT is_system_tenant AS system FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return row?.system === true;
  }

  /**
   * Hides the home banner for every administrator of the tenant: `metadata.demo.dismissed_at`,
   * one statement on that key alone. A reset keeps it.
   */
  async dismissBanner(params: { tenantId: string; actorId: string }): Promise<DemoDataState> {
    const tenant = await this.readTenant(params.tenantId);
    await withTenant(this.dataSource, tenant.id, (manager) => this.requireAdministrator(manager, tenant.id, params.actorId));
    return markSampleDataBannerDismissed(this.dataSource, tenant.id);
  }

  /**
   * The onboarding choice "start with my own data" (OnboardingService): hides the home banner
   * (`dismissed_at`, an earlier value kept) through the pool, committed at once, unless the
   * status is `loaded` (then the reset hides it, or nothing is erased). From then on a load at
   * activation that has not claimed its slot yet is refused (`claim`). Returns the state as it
   * stands, not taken over (`cancelLoad` stops a load first), and whether the banner was hidden.
   */
  async hideBannerUnlessLoaded(tenantId: string): Promise<{ state: DemoDataState; hidden: boolean }> {
    const tenant = await this.readTenant(tenantId);
    const rows: Array<{ demo: unknown }> = await this.dataSource.query(
      `WITH updated AS (
         UPDATE tenants
            SET metadata = jsonb_set(
                  CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END,
                  '{demo}',
                  ${DEMO_SQL} || jsonb_build_object('dismissed_at', COALESCE(${DEMO_SQL}->>'dismissed_at', $2::text)),
                  true)
          WHERE id = $1 AND ${STATUS_SQL} <> 'loaded'
          RETURNING metadata->'demo' AS demo
       )
       SELECT demo FROM updated`,
      [tenant.id, nowIso()],
    );
    if (rows[0]) return { state: publicState(readDemoState(rows[0].demo)), hidden: true };
    return { state: publicState(await this.readState(tenant.id)), hidden: false };
  }

  /**
   * Asks the running load of the tenant to stop, by one of its administrators (403
   * `administrator_required` otherwise): `cancel_requested_at` and `cancel_requested_by` in the
   * state, written while the status is `loading` with the same run, whatever its heartbeat. The
   * API process that runs the loader sees the request at once when it is this one, at its next
   * heartbeat otherwise, and kills the loader; the tenant is then reset and ends `idle`, with no
   * error code and no e-mail. A load whose API process stopped is then taken over here
   * (`reconcile`) as a stopped one, and ends `idle` as well. `requested`: the request was
   * written; otherwise nothing was, and `state` is the status the load had already reached
   * (`loaded`, `failed`, `resetting`, `idle`), or a newer load.
   */
  async cancelLoad(tenantId: string, actorId: string): Promise<{ state: DemoDataState; requested: boolean }> {
    const tenant = await this.readTenant(tenantId);
    await withTenant(this.dataSource, tenant.id, (manager) => this.requireAdministrator(manager, tenant.id, actorId));
    const current = readDemoState(tenant.demo);
    if (current.status === 'loading') {
      const now = nowIso();
      const requested = await this.update(tenant.id, { statuses: ['loading'], runId: current.run_id }, {
        cancel_requested_at: current.cancel_requested_at ?? now,
        cancel_requested_by: current.cancel_requested_by ?? actorId,
      });
      if (requested) {
        this.logger.log(`Stop of the sample data load of tenant ${tenant.id} asked for`);
        this.stopCancelledRun(tenant.id, requested);
        return { state: publicState(await this.reconcile(tenant.id, requested)), requested: true };
      }
    }
    return { state: publicState(await this.reconcile(tenant.id, await this.readState(tenant.id))), requested: false };
  }

  /**
   * The onboarding choice "start with my own data" on a workspace whose load failed and was
   * reset already (`failed`, any code but `reset_failed`): back to `idle` with no reset, the
   * code and dates of the failure cleared. Written only while the status is `failed` with the
   * same run; returns whether it was written. By one of its administrators.
   */
  async clearFailedLoad(tenantId: string, actorId: string): Promise<boolean> {
    const tenant = await this.readTenant(tenantId);
    await withTenant(this.dataSource, tenant.id, (manager) => this.requireAdministrator(manager, tenant.id, actorId));
    const state = readDemoState(tenant.demo);
    if (state.status !== 'failed' || state.error_code === 'reset_failed') return false;
    const cleared = await this.update(tenant.id, { statuses: ['failed'], runId: state.run_id }, this.idleState());
    if (cleared) this.logger.log(`Failed sample data load of tenant ${tenant.id} cleared: idle`);
    return !!cleared;
  }

  /**
   * Kills the loader of this process's run when the stored state asks for its stop (`cancelLoad`,
   * from this API process or another one). The run then resets the tenant and ends `idle`.
   */
  private stopCancelledRun(tenantId: string, state: StoredDemoState | null): void {
    if (!state || state.status !== 'loading' || !state.cancel_requested_at) return;
    const run = this.running.get(tenantId);
    if (!run || run.runId !== state.run_id || run.cancelled) return;
    run.cancelled = true;
    run.child?.kill('SIGKILL');
  }

  /**
   * Starts loading the sample data into the tenant and returns at once (status `loading`).
   * Only into a workspace still in its starting state, by one of its administrators, from a
   * host of the tenant, with a subscription in good standing, and while fewer than
   * `DEMO_LOAD_MAX_CONCURRENT` loads run over every tenant. The data comes in the tenant's seed
   * language, which a reset keeps: a load after a reset is in the same language.
   */
  async load(params: { tenantId: string; actorId: string; host: string }): Promise<DemoDataState> {
    return this.startLoad(params, { language: null });
  }

  /**
   * The load at trial activation (`provisionTrialSampleData`): the checks and the run of `load`,
   * empty workspace check included, with the tenant's own host given by the caller (still checked
   * against the tenant), in `language` (any language the sample data does not come in loads
   * English). A tenant just
   * activated is in its starting state; one whose administrator has started creating records is
   * refused (`tenant_not_empty`), so nothing is loaded over them or reset. With
   * `unlessBannerHidden` (the load at activation), a workspace whose home banner was hidden
   * (`dismissed_at`) is refused as well, checked by the claim itself (409 `demo_load_declined`).
   */
  async loadDemoData(
    tenantId: string,
    params: { language: unknown; actorId: string; host: string; unlessBannerHidden?: boolean },
  ): Promise<DemoDataState> {
    const language = resolveDemoDataLanguage(params.language);
    return this.startLoad(
      { tenantId, actorId: params.actorId, host: params.host },
      { language, unlessBannerHidden: params.unlessBannerHidden === true },
    );
  }

  /**
   * Loads the sample data into a trial tenant just activated, in the background: started by the
   * activation and, after a restart, by the lead process (`resumeIdleTrialLoads`). Never awaited.
   * Refused for `demo_load_capacity`, the load is tried again every `provisionRetryMs` for
   * `provisionRetryMaxMs`. Any other refusal (`tenant_not_empty` included: the administrator
   * started with their own records meanwhile) ends it at once, and so does the home banner hidden
   * meanwhile (`dismissed_at`: the onboarding choice "start with my own data" hides it). Each end
   * without a load is one warning in the server log. A second call for a tenant this process is
   * already provisioning returns at once (the activation still waiting, or two start-up passes).
   * `tenantUrl` is the tenant's address; its host is read here, inside the guard.
   */
  @NeverRejects()
  async provisionTrialSampleData(params: { tenantId: string; actorId: string; tenantUrl: string; language: unknown }): Promise<void> {
    if (this.provisioning.has(params.tenantId)) return;
    this.provisioning.add(params.tenantId);
    try {
      const host = new URL(params.tenantUrl).host;
      const giveUpAt = Date.now() + this.config.provisionRetryMaxMs;
      for (;;) {
        if (this.stopping) {
          this.logger.warn(`Sample data not loaded into the new trial tenant ${params.tenantId}: the server is stopping`);
          return;
        }
        try {
          if ((await this.readState(params.tenantId)).dismissed_at) {
            this.logger.warn(`Sample data not loaded into the new trial tenant ${params.tenantId}: declined meanwhile`);
            return;
          }
          // The claim checks the banner again: a choice made after the read above still counts.
          await this.loadDemoData(params.tenantId, { language: params.language, actorId: params.actorId, host, unlessBannerHidden: true });
          return;
        } catch (error) {
          const code = errorCode(error);
          if (code !== 'demo_load_capacity') {
            this.logger.warn(`Sample data not loaded into the new trial tenant ${params.tenantId}: ${code}`);
            return;
          }
          if (Date.now() + this.config.provisionRetryMs > giveUpAt) {
            this.logger.warn(`Sample data not loaded into the new trial tenant ${params.tenantId}: other loads kept running`);
            return;
          }
        }
        await this.waitUnlessStopping(this.config.provisionRetryMs);
      }
    } finally {
      this.provisioning.delete(params.tenantId);
    }
  }

  /** Waits `ms`, or less when the API process starts stopping (checked every second at most). */
  private async waitUnlessStopping(ms: number): Promise<void> {
    const until = Date.now() + ms;
    while (!this.stopping && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(1_000, until - Date.now())));
    }
  }

  /**
   * `load` and `loadDemoData`: a workspace that holds data is refused (`tenant_not_empty`).
   * The loader loads the set of `language`, or of the tenant's seed language when it is null,
   * and the state records it.
   */
  private async startLoad(
    params: { tenantId: string; actorId: string; host: string },
    opts: { language: DemoDataLanguage | null; unlessBannerHidden?: boolean },
  ): Promise<DemoDataState> {
    const tenant = await this.readTenant(params.tenantId);
    // Who asks comes first: nothing else about the workspace is told to a non-administrator.
    const actor = await withTenant(this.dataSource, tenant.id, (manager) =>
      this.requireAdministrator(manager, tenant.id, params.actorId));
    if (tenant.status !== TenantStatus.ACTIVE) {
      throw new ForbiddenException({ code: 'tenant_not_active', message: 'This workspace is not active.' });
    }
    const host = normalizeTenantHost(params.host);
    if (!host || !SLUG.test(tenant.slug) || tenantSlugFromHost(host) !== tenant.slug) {
      throw new BadRequestException({ code: 'host_mismatch', message: 'The request does not come from this workspace.' });
    }
    if (this.stopping) {
      throw new ServiceUnavailableException({ code: 'demo_data_unavailable', message: 'The server is restarting. Try again in a minute.' });
    }
    const scriptPath = this.config.scriptPath;
    if (!scriptPath || !fs.existsSync(scriptPath)) {
      this.logger.error(`Sample data loader not found (${DEMO_SCRIPT_RELATIVE_PATH} below the backend directory)`);
      throw new ServiceUnavailableException({ code: 'demo_data_unavailable', message: 'Sample data is not available on this server.' });
    }

    const state = await this.reconcile(tenant.id, readDemoState(tenant.demo));
    if (state.status !== 'idle' && state.status !== 'failed') throw this.statusConflict(state.status);

    const startingCompany = await withTenant(this.dataSource, tenant.id, async (manager) => {
      await this.assertSubscriptionAllowsLoad(manager, tenant.id);
      const content = await findTenantContent(manager, tenant.id);
      if (content.length > 0) {
        throw new ConflictException({
          code: 'tenant_not_empty',
          message: 'Sample data can only be loaded into a workspace that holds no data yet.',
          tables: content,
        });
      }
      // Objects created and then deleted leave their counters. The incident journal
      // addresses incidents by those numbers and checks the title, so a load into an
      // empty workspace starts every counter again at 1. Template documents and the
      // starting technologies (TenantBaselineService) already use theirs, which stay.
      // The starting company keeps its number (COMP-1): its counter starts again after it.
      await manager.query(
        `DELETE FROM item_sequences WHERE tenant_id = $1 AND entity_type NOT IN ('document', 'technology')`,
        [tenant.id],
      );
      await manager.query(
        `INSERT INTO item_sequences (tenant_id, entity_type, next_val)
         SELECT $1, 'company', max(item_number) + 1 FROM companies WHERE tenant_id = $1
         HAVING max(item_number) IS NOT NULL
         ON CONFLICT (tenant_id, entity_type) DO UPDATE SET next_val = EXCLUDED.next_val`,
        [tenant.id],
      );
      return (await this.baseline.resolveStartingCompany(manager, tenant)).companyName;
    });

    // The access token of the administrator, for the loader only (its environment, never an
    // argument, never logged). Signed before the claim: a claimed load always starts its run.
    const token = this.auth.signToken({ id: actor.id, email: actor.email, role: actor.role, tenant_id: tenant.id }).access_token;
    const runId = randomUUID();
    const language = opts.language ?? resolveDemoDataLanguage(tenant.language);
    const claimed = await this.claim(tenant.id, actor.id, runId, language, opts.unlessBannerHidden === true);
    this.runInBackground(`load of tenant ${tenant.id}`, () => this.runLoad({
      tenantId: tenant.id,
      actorId: actor.id,
      runId,
      scriptPath,
      env: buildLoaderEnv({
        apiUrl: this.config.apiUrl,
        host,
        token,
        startingCompany,
        year: new Date().getFullYear(),
        language,
      }),
      token,
    }));
    return publicState(claimed);
  }

  /**
   * Erases the tenant back to its post-activation state (TenantResetService), by one of its
   * administrators; then the status is `idle` again. After a load, loaded or failed, it is
   * allowed whatever the subscription (frozen, trial expired, subscribed). A workspace that holds
   * its own data and no sample data (`idle`) can be erased only while the trial runs (403
   * `reset_trial_only` after it); an idle workspace still in its starting state has nothing to
   * erase (409). Waits for the reset.
   */
  async reset(params: { tenantId: string; actorId: string }): Promise<DemoDataState> {
    const { done } = await this.startReset(params);
    return done;
  }

  /**
   * The checks of a reset and the move to `resetting`, then the reset itself in `done`, tracked
   * as background work (a stop waits for it). With `requireConfirmation`, the typed workspace
   * name `confirmName` must match (`confirmationMatches`), or 400 `confirmation_mismatch`. When
   * the reset succeeds, the workspace's administrators get an e-mail, unless `notify` is false
   * (the reset the onboarding choice "start with my own data" sets off); when it fails, the
   * state goes back to what it was with `reset_failed_at`, and `done` rejects. `dismissBanner`
   * also hides the home banner, in the write that moves the state to `resetting`.
   */
  async startReset(params: {
    tenantId: string;
    actorId: string;
    requireConfirmation?: boolean;
    confirmName?: unknown;
    notify?: boolean;
    dismissBanner?: boolean;
  }): Promise<StartedDemoReset> {
    const tenant = await this.readTenant(params.tenantId);
    await withTenant(this.dataSource, tenant.id, (manager) => this.requireAdministrator(manager, tenant.id, params.actorId));
    if (params.requireConfirmation && !confirmationMatches(params.confirmName, workspaceConfirmationName(tenant))) {
      throw new BadRequestException({
        code: CONFIRMATION_MISMATCH_CODE,
        message: 'The name typed does not match the name of this workspace.',
      });
    }
    if (this.stopping) {
      throw new ServiceUnavailableException({ code: 'demo_data_unavailable', message: 'The server is restarting. Try again in a minute.' });
    }
    const state = await this.reconcile(tenant.id, readDemoState(tenant.demo));
    if (state.status === 'idle') {
      await withTenant(this.dataSource, tenant.id, async (manager) => {
        if ((await findTenantContent(manager, tenant.id)).length === 0) throw this.statusConflict('idle');
        if (!(await this.trialRunning(manager, tenant.id))) {
          throw new ForbiddenException({
            code: RESET_TRIAL_ONLY_CODE,
            message: 'A workspace that holds your own data can only be erased during the trial.',
          });
        }
      });
    } else if (state.status !== 'loaded' && state.status !== 'failed') {
      throw this.statusConflict(state.status);
    }

    const runId = randomUUID();
    const notify = params.notify !== false;
    const now = nowIso();
    const moved = await this.update(tenant.id, { statuses: [state.status], runId: state.run_id }, {
      status: 'resetting',
      run_id: runId,
      reset_by: params.actorId,
      heartbeat_at: now,
      step: null,
      error_code: null,
      cancel_requested_at: null,
      cancel_requested_by: null,
      reset_notify: notify ? null : false,
      ...(params.dismissBanner && !state.dismissed_at ? { dismissed_at: now } : {}),
    });
    if (!moved) throw this.statusConflict((await this.readState(tenant.id)).status);

    // Tracked, which also marks a rejection as handled until the caller awaits `done`.
    const done = trackBackgroundWork(this.runReset(tenant.id, runId, params.actorId, state, notify));
    return { state: publicState(moved), done };
  }

  /**
   * The onboarding switch to the example in a workspace that holds data: the reset of
   * `startReset`, with the workspace name typed (`confirmName`) and the e-mail to the
   * administrators, then, once it has committed, the load of the sample data in `language` from
   * `host`, in the background. Answers with the `resetting` state; a failed reset loads nothing,
   * and a refused load leaves the workspace empty and `idle` (one warning in the server log).
   */
  async resetThenLoad(params: { tenantId: string; actorId: string; confirmName: unknown; host: string; language: unknown }): Promise<DemoDataState> {
    const { state, done } = await this.startReset({
      tenantId: params.tenantId,
      actorId: params.actorId,
      requireConfirmation: true,
      confirmName: params.confirmName,
    });
    trackBackgroundWork((async () => {
      try {
        await done;
      } catch {
        return; // runReset logged it and restored the state.
      }
      try {
        await this.loadDemoData(params.tenantId, { language: params.language, actorId: params.actorId, host: params.host });
      } catch (error) {
        this.logger.warn(`Sample data not loaded into tenant ${params.tenantId} after its reset: ${errorCode(error)}`);
      }
    })());
    return state;
  }

  /** Whether the tenant's trial runs (`isTrialRunning` on its latest subscription). */
  async isTrialRunning(tenantId: string): Promise<boolean> {
    return withTenant(this.dataSource, tenantId, (manager) => this.trialRunning(manager, tenantId));
  }

  private async runReset(
    tenantId: string,
    runId: string,
    actorId: string,
    previous: StoredDemoState,
    notify = true,
  ): Promise<DemoDataState> {
    try {
      await this.withHeartbeat(tenantId, runId, () => this.tenantReset.reset(tenantId, actorId));
    } catch (error) {
      // The reset is one transaction: nothing changed, the state goes back to what it was, with
      // the failure noted for the administrators.
      this.logger.error(`Sample data reset of tenant ${tenantId} failed: ${errorMessage(error)}`);
      await this.update(tenantId, { statuses: ['resetting'], runId }, { ...previous, reset_failed_at: nowIso() }).catch((restoreError) => {
        this.logger.error(`Sample data state of tenant ${tenantId} not restored after a failed reset: ${errorMessage(restoreError)}`);
      });
      throw error;
    }
    const settled = await this.update(tenantId, { statuses: ['resetting'], runId }, this.idleState());
    this.logger.log(`Tenant ${tenantId} reset to its starting state after sample data`);
    if (settled && notify) this.notifyReset(tenantId, actorId);
    return publicState(settled ?? (await this.readState(tenantId)));
  }

  /** The e-mail to the workspace's administrators after a reset one of them asked for. */
  private notifyReset(tenantId: string, actorId: string | null): void {
    if (!actorId) return;
    // Never rejects (@NeverRejects), tracked as background work, its own connections.
    void this.notifications.notifyWorkspaceReset({ tenantId, actorId, resetAt: new Date() });
  }

  /**
   * The lead process's pass over the tenants, at start-up and then every `staleMs`: loads and
   * resets left by a stopped API process are taken over (reset, then `failed` or `idle`). A load
   * another API process runs is never touched; deleted tenants are left out; one tenant that
   * cannot be taken over does not stop the pass. Resolves when the first pass has claimed what
   * it takes over (the resets run in the background); never rejects. The first pass also resumes
   * sample data for trial workspaces left `idle` just after activation (a restart during the
   * wait). That resume starts after this pass and does not delay it; the later passes do not
   * resume.
   */
  reconcileOnStartup(): Promise<void> {
    if (Features.SINGLE_TENANT || this.stopping) return Promise.resolve();
    if (!this.sweepTimer) {
      this.sweepTimer = setInterval(() => { void this.sweep(); }, this.config.staleMs);
      this.sweepTimer.unref();
    }
    const pass = this.sweep();
    if (!this.startupTrialsResumed) {
      this.startupTrialsResumed = true;
      void pass.then(() => {
        if (this.stopping || Features.SINGLE_TENANT) return;
        trackBackgroundWork(this.resumeIdleTrialLoads());
      });
    }
    return pass;
  }

  /** One pass (one at a time). */
  private sweep(): Promise<void> {
    if (this.stopping) return Promise.resolve();
    if (!this.sweeping) {
      this.sweeping = this.sweepOnce().finally(() => { this.sweeping = null; });
    }
    return this.sweeping;
  }

  private async sweepOnce(): Promise<void> {
    let rows: Array<{ id: string; demo: unknown }>;
    try {
      rows = await this.dataSource.query(
        `SELECT id, metadata->'demo' AS demo FROM tenants
          WHERE ${STATUS_SQL} IN ('loading', 'resetting')
            AND is_system_tenant IS NOT TRUE
            AND status NOT IN ('${TenantStatus.DELETING}', '${TenantStatus.DELETED}')`,
      );
    } catch (error) {
      this.logger.warn(`Sample data states not checked: ${errorMessage(error)}`);
      return;
    }
    for (const row of rows) {
      try {
        await this.reconcile(row.id, readDemoState(row.demo));
      } catch (error) {
        this.logger.warn(`Sample data state of tenant ${row.id} not checked: ${errorMessage(error)}`);
      }
    }
  }

  /**
   * Resumes the sample data load of trial workspaces left `idle` by a restart during the
   * activation wait. One query on `tenants` (no tenant context, as `sweepOnce`). `subscriptions`
   * is under FORCE RLS, so the trialing check is per tenant, inside `withTenant`, with the user.
   * Tenants are resumed one after the other: the load slots decide how many loaders run, and the
   * others wait inside `provisionTrialSampleData`. Never rejects.
   */
  private async resumeIdleTrialLoads(): Promise<void> {
    if (Features.SINGLE_TENANT || this.stopping) return;
    let rows: Array<{ id: string; slug: string; metadata: unknown }>;
    try {
      rows = await this.dataSource.query(
        `SELECT id, slug, metadata FROM tenants
          WHERE is_system_tenant IS NOT TRUE
            AND status = $1
            AND created_at > now() - make_interval(secs => $2::int)
            AND ${STATUS_SQL} = 'idle'
            AND metadata->'demo'->>'dismissed_at' IS NULL
            AND metadata->'demo'->>'ever_loaded_at' IS NULL
            AND metadata->'demo'->>'failed_at' IS NULL
          ORDER BY created_at, id`,
        [TenantStatus.ACTIVE, PROVISION_RESUME_MAX_AGE_MS / 1000],
      );
    } catch (error) {
      this.logger.warn(`Trial sample data not resumed: ${errorMessage(error)}`);
      return;
    }
    for (const row of rows) {
      if (this.stopping) return;
      try {
        await this.resumeOneIdleTrial(row);
      } catch (error) {
        this.logger.warn(`Sample data load of trial tenant ${row.id} not resumed: ${errorCode(error)}`);
      }
    }
  }

  /** One tenant of `resumeIdleTrialLoads`. A non-trial is left alone, with no log line. */
  private async resumeOneIdleTrial(row: { id: string; slug: string; metadata: unknown }): Promise<void> {
    const actorId = await this.trialActivationActor(row);
    if (!actorId) return;
    const tenantUrl = resolveNotificationBaseUrl(row.slug);
    this.logger.log(`Sample data load resumed for trial tenant ${row.id}`);
    // A tenant this process is already provisioning returns at once (`provisioning`).
    await this.provisionTrialSampleData({
      tenantId: row.id,
      actorId,
      tenantUrl,
      language: tenantSeedLanguage(row.metadata),
    });
  }

  /**
   * The person who activated the trial: the user of this tenant whose email is the trial
   * sign-up's, read under the tenant (`users` is under RLS). Null when the workspace is not a
   * trial. Throws when that person is missing or is not an administrator (one warning upstream).
   */
  private async trialActivationActor(row: { id: string; slug: string }): Promise<string | null> {
    return withTenant(this.dataSource, row.id, async (manager) => {
      const [subscription]: Array<{ status: string | null }> = await manager.query(
        `SELECT status::text AS status FROM subscriptions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [row.id],
      );
      if (subscription?.status !== SubscriptionStatus.TRIALING) return null;
      const [signup]: Array<{ email: string | null }> = await manager.query(
        `SELECT email FROM trial_signups WHERE slug = $1`,
        [row.slug],
      );
      const [user]: Array<{ id: string }> = signup?.email
        ? await manager.query(`SELECT id FROM users WHERE tenant_id = $1 AND email = $2`, [row.id, signup.email])
        : [];
      if (!user?.id) throw new Error('no administrator from the trial sign-up');
      await this.requireAdministrator(manager, row.id, user.id);
      return user.id;
    });
  }

  /**
   * At a stop of the API: the loads of this process are stopped and leave their state as it is
   * (`loading`); the next start takes them over once their heartbeat is stale. A reset already
   * running goes on (tracked background work).
   */
  stop(): void {
    this.stopping = true;
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
    for (const run of this.running.values()) {
      run.stopped = true;
      run.child?.kill('SIGKILL');
    }
  }

  onApplicationShutdown(): void {
    this.stop();
  }

  // ── State ─────────────────────────────────────────────────────────────────────────────────

  private async readTenant(tenantId: string): Promise<TenantRow> {
    if (Features.SINGLE_TENANT) throwNotAvailableInMode();
    if (!UUID.test(String(tenantId ?? ''))) throw new NotFoundException('Tenant not found');
    const [tenant]: TenantRow[] = await this.dataSource.query(
      `SELECT id, slug, name, status, is_system_tenant, metadata->'demo' AS demo, metadata->>'${TENANT_LANGUAGE_METADATA_KEY}' AS language
         FROM tenants WHERE id = $1`,
      [tenantId],
    );
    if (!tenant) throw new NotFoundException('Tenant not found');
    if (tenant.is_system_tenant) throw new BadRequestException('System tenants cannot be modified');
    if (tenant.status === TenantStatus.DELETED || tenant.status === TenantStatus.DELETING) {
      throw new BadRequestException('Tenant already deleted');
    }
    return tenant;
  }

  private async readState(tenantId: string, executor: Pick<EntityManager, 'query'> = this.dataSource): Promise<StoredDemoState> {
    const [row] = await executor.query(`SELECT metadata->'demo' AS demo FROM tenants WHERE id = $1`, [tenantId]);
    return readDemoState(row?.demo);
  }

  /**
   * Merges `patch` into `metadata.demo` when the stored state meets `condition`, in one
   * statement on that key alone. Returns the new state, or null when the condition failed.
   */
  private async update(
    tenantId: string,
    condition: StateCondition,
    patch: Partial<StoredDemoState>,
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<StoredDemoState | null> {
    const params: unknown[] = [tenantId, JSON.stringify(patch), [...condition.statuses]];
    let where = `id = $1 AND ${STATUS_SQL} = ANY($3::text[])`;
    if (condition.runId !== undefined) {
      params.push(condition.runId);
      where += ` AND (metadata->'demo'->>'run_id') IS NOT DISTINCT FROM $${params.length}::text`;
    }
    if (condition.heartbeatAt !== undefined) {
      params.push(condition.heartbeatAt);
      where += ` AND (metadata->'demo'->>'heartbeat_at') IS NOT DISTINCT FROM $${params.length}::text`;
    }
    if (condition.cancelRequested !== undefined) {
      where += ` AND (metadata->'demo'->>'cancel_requested_at') IS ${condition.cancelRequested ? 'NOT ' : ''}NULL`;
    }
    if (condition.bannerShown) where += ` AND (metadata->'demo'->>'dismissed_at') IS NULL`;
    // In a CTE: TypeORM answers a bare UPDATE with [rows, count], a SELECT with its rows.
    const rows: Array<{ demo: unknown }> = await executor.query(
      `WITH updated AS (
         UPDATE tenants
            SET metadata = (CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END)
                           || jsonb_build_object('demo', ${DEMO_SQL} || $2::jsonb)
          WHERE ${where}
          RETURNING metadata->'demo' AS demo
       )
       SELECT demo FROM updated`,
      params,
    );
    return rows[0] ? readDemoState(rows[0].demo) : null;
  }

  private idleState(): Partial<StoredDemoState> {
    return {
      status: 'idle',
      run_id: null,
      step: null,
      started_at: null,
      heartbeat_at: null,
      loaded_at: null,
      loaded_by: null,
      failed_at: null,
      error_code: null,
      reset_by: null,
      reset_failed_at: null,
      cancel_requested_at: null,
      cancel_requested_by: null,
      reset_notify: null,
    };
  }

  /**
   * The claim of a load: under a lock shared by every API process, count the live loads of all
   * tenants, then move this tenant from `idle` or `failed` to `loading`. A double click, or two
   * API processes at once, get one claim; the other is refused. `unlessBannerHidden`: only while
   * the home banner is shown (`dismissed_at` absent), read by the move itself, after any wait
   * for the tenant row; otherwise 409 `demo_load_declined`.
   */
  private async claim(
    tenantId: string,
    actorId: string,
    runId: string,
    language: DemoDataLanguage | null = null,
    unlessBannerHidden = false,
  ): Promise<StoredDemoState> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock($1::int, hashtext($2))`, [DEMO_LOCK_NAMESPACE, DEMO_CLAIM_LOCK_KEY]);
      const loading: Array<{ id: string; heartbeat_at: string | null }> = await manager.query(
        `SELECT id, metadata->'demo'->>'heartbeat_at' AS heartbeat_at FROM tenants WHERE ${STATUS_SQL} = 'loading'`,
      );
      const live = loading.filter((row) => row.id !== tenantId && !this.isStale(row.heartbeat_at));
      if (live.length >= this.config.maxConcurrent) {
        throw new ConflictException({
          code: 'demo_load_capacity',
          message: 'Other workspaces are loading sample data. Try again in a few minutes.',
        });
      }
      const now = nowIso();
      const condition: StateCondition = { statuses: ['idle', 'failed'], ...(unlessBannerHidden ? { bannerShown: true } : {}) };
      const claimed = await this.update(tenantId, condition, {
        status: 'loading',
        run_id: runId,
        step: null,
        started_at: now,
        heartbeat_at: now,
        loaded_at: null,
        loaded_by: actorId,
        failed_at: null,
        error_code: null,
        reset_failed_at: null,
        cancel_requested_at: null,
        cancel_requested_by: null,
        reset_notify: null,
        ...(language ? { language } : {}),
      }, manager);
      if (!claimed) {
        const current = await this.readState(tenantId, manager);
        if (unlessBannerHidden && current.dismissed_at && (current.status === 'idle' || current.status === 'failed')) {
          throw new ConflictException({
            code: 'demo_load_declined',
            message: 'The sample data was declined for this workspace.',
          });
        }
        throw this.statusConflict(current.status);
      }
      return claimed;
    });
  }

  private statusConflict(status: DemoStatus): ConflictException {
    const messages: Record<DemoStatus, string> = {
      idle: 'No sample data has been loaded into this workspace.',
      loading: 'Sample data is being loaded into this workspace.',
      loaded: 'Sample data is already loaded into this workspace.',
      failed: 'The last sample data load failed.',
      resetting: 'This workspace is being reset.',
    };
    return new ConflictException({ statusCode: HttpStatus.CONFLICT, code: 'demo_status_conflict', status, message: messages[status] });
  }

  private isStale(heartbeatAt: string | null | undefined): boolean {
    const at = Date.parse(String(heartbeatAt ?? ''));
    return !Number.isFinite(at) || Date.now() - at > this.config.staleMs;
  }

  /**
   * A load or a reset whose heartbeat is stale was left by a stopped API process: claimed (one
   * claimer wins), then the tenant is reset in the background and ends `failed` (a load, or the
   * reset after a failed load) or `idle` (a reset an administrator asked for, or a load whose
   * stop was asked for). Returns the state as it stands.
   */
  private async reconcile(tenantId: string, state: StoredDemoState): Promise<StoredDemoState> {
    if (state.status !== 'loading' && state.status !== 'resetting') return state;
    if (!this.isStale(state.heartbeat_at)) return state;
    const local = this.running.get(tenantId);
    if (local && local.runId === state.run_id) return state;

    const runId = randomUUID();
    const now = nowIso();
    // A load whose stop was asked for ends `idle`, as when its own API process stops it.
    const cancelled = state.status === 'loading' && !!state.cancel_requested_at;
    const failedLoad = state.status === 'loading' && !cancelled;
    const errorCode: DemoErrorCode | null = failedLoad ? 'load_interrupted' : cancelled ? null : state.error_code;
    const claimed = await this.update(
      tenantId,
      { statuses: [state.status], runId: state.run_id, heartbeatAt: state.heartbeat_at },
      {
        status: 'resetting',
        run_id: runId,
        heartbeat_at: now,
        step: null,
        ...(failedLoad ? { error_code: errorCode, failed_at: now } : {}),
      },
    );
    if (!claimed) return this.readState(tenantId);
    const what = cancelled ? 'load (stop asked for)' : state.status === 'loading' ? 'load' : 'reset';
    this.logger.warn(`Sample data ${what} of tenant ${tenantId} was left by a stopped API process: resetting the tenant`);
    // A reset an administrator asked for is finished for them (and they are e-mailed, unless the
    // reset was asked for without); a load, or the reset after a failed load, is finished for
    // whoever started the load.
    const by = state.status === 'resetting' && !state.error_code ? state.reset_by : state.loaded_by;
    const actorId = by && UUID.test(by) ? by : null;
    const notify = !cancelled && state.reset_notify !== false;
    this.runInBackground(`reset of tenant ${tenantId}`, () =>
      this.resetThenSettle(tenantId, runId, actorId, errorCode, { notify }));
    return claimed;
  }

  // ── Checks ────────────────────────────────────────────────────────────────────────────────

  /** The acting user: enabled, of this tenant, with the Administrator role (not a module level). */
  private async requireAdministrator(manager: EntityManager, tenantId: string, actorId: string): Promise<User> {
    const refused = () => new ForbiddenException({
      code: 'administrator_required',
      message: 'Only an administrator of this workspace can do this.',
    });
    if (!(await isTenantAdministrator(manager, tenantId, actorId))) throw refused();
    const user = await manager.getRepository(User).findOne({ where: { id: actorId, tenant_id: tenantId }, relations: ['role'] });
    if (!user) throw refused();
    return user;
  }

  /** Frozen subscriptions and expired trials get no sample data, like the AI features. */
  private async assertSubscriptionAllowsLoad(manager: EntityManager, tenantId: string): Promise<void> {
    const decision = await this.subscriptionDecision(manager, tenantId);
    if (!decision.allowed) {
      throw new ForbiddenException({ error: decision.reason, code: decision.reason, message: decision.message });
    }
  }

  /** The subscription's refusal of a load, or null (`assertSubscriptionAllowsLoad`). */
  private async trialRunning(manager: EntityManager, tenantId: string): Promise<boolean> {
    const subscription = await manager.getRepository(Subscription).findOne({ where: { tenant_id: tenantId }, order: { created_at: 'DESC' } });
    return isTrialRunning(subscription, Date.now());
  }

  private async subscriptionRefusal(manager: EntityManager, tenantId: string): Promise<'SUBSCRIPTION_FROZEN' | 'TRIAL_EXPIRED' | null> {
    const decision = await this.subscriptionDecision(manager, tenantId);
    return decision.allowed ? null : (decision.reason ?? 'SUBSCRIPTION_FROZEN');
  }

  private async subscriptionDecision(manager: EntityManager, tenantId: string) {
    const configured = this.stripeConfig.isConfigured();
    const subscription = configured
      ? await manager.getRepository(Subscription).findOne({ where: { tenant_id: tenantId }, order: { created_at: 'DESC' } })
      : null;
    return evaluateSubscriptionAccess(subscription, Date.now(), configured);
  }

  // ── Runs ──────────────────────────────────────────────────────────────────────────────────

  /** Work started by a call and not awaited: tracked for the stop, never rejects. */
  private runInBackground(label: string, work: () => Promise<void>): void {
    trackBackgroundWork((async () => {
      try {
        await work();
      } catch (error) {
        this.logger.error(`Sample data ${label} ended unexpectedly: ${errorMessage(error)}`);
      }
    })());
  }

  /**
   * Writes the run's heartbeat every `heartbeatMs` while `fn` runs, one write at a time: during a
   * reset the write waits for the reset's lock on the tenant row, and a beat still waiting is not
   * joined by another one (each would hold a pool connection).
   */
  private async withHeartbeat<T>(tenantId: string, runId: string, fn: () => Promise<T>): Promise<T> {
    let pending: Promise<void> | null = null;
    const timer = setInterval(() => {
      if (pending) return;
      pending = this.beat(tenantId, runId).finally(() => { pending = null; });
    }, this.config.heartbeatMs);
    timer.unref();
    try {
      return await fn();
    } finally {
      clearInterval(timer);
    }
  }

  private async beat(tenantId: string, runId: string): Promise<void> {
    try {
      const state = await this.update(tenantId, { statuses: ['loading', 'resetting'], runId }, { heartbeat_at: nowIso() });
      // A stop asked for from another API process: seen here, at the next heartbeat.
      this.stopCancelledRun(tenantId, state);
    } catch (error) {
      this.logger.warn(`Sample data heartbeat of tenant ${tenantId} not written: ${errorMessage(error)}`);
    }
  }

  /**
   * The planner's statistics of the budget tables once a load has written its lines:
   * without them the budget list of a large workspace reads the new lines as a few rows until
   * autovacuum analyses them. The loader's requests are committed; the ANALYZE runs on connections
   * of its own, in the background, and never fails the load (`analyzeTables`, which says why it
   * runs after the commit and how it stays clear of `data_access_sync_policies()`).
   */
  @NeverRejects()
  private async analyzeAfterLoad(): Promise<void> {
    await analyzeTables(this.dataSource, lineImportTables('opex'), 'a sample data load');
  }

  private async runLoad(run: {
    tenantId: string;
    actorId: string;
    runId: string;
    scriptPath: string;
    env: NodeJS.ProcessEnv;
    token: string;
  }): Promise<void> {
    const { tenantId, runId } = run;
    // Claimed while the API process was stopping: no loader starts, the state is left for the
    // next start to take over.
    const record: RunningLoad = { runId, child: null, stopped: this.stopping, timedOut: false, cancelled: false };
    this.running.set(tenantId, record);
    const startedAt = Date.now();
    this.logger.log(`Sample data load started for tenant ${tenantId}`);
    try {
      await this.withHeartbeat(tenantId, runId, async () => {
        const output: string[] = [];
        const outcome = await this.runLoader(run, record, output);

        if (record.stopped) {
          this.logger.warn(`Sample data load of tenant ${tenantId} stopped with the API process; the next start takes it over`);
          return;
        }
        if (outcome.code === 0 && !outcome.error && !record.cancelled) {
          // Not once a stop was asked for: then the load ends as stopped (below).
          const markLoaded = () => {
            const now = nowIso();
            return this.update(tenantId, { statuses: ['loading'], runId, cancelRequested: false }, {
              status: 'loaded',
              loaded_at: now,
              heartbeat_at: null,
              step: null,
              ever_loaded_at: now,
            });
          };
          // Once more after a database error: left `loading`, the load would be taken for dead
          // and erased.
          const loaded = await markLoaded().catch(async (error) => {
            this.logger.warn(`Sample data state of tenant ${tenantId} not written, trying again: ${errorMessage(error)}`);
            await new Promise((resolve) => setTimeout(resolve, LOADED_RETRY_DELAY_MS));
            return markLoaded();
          });
          if (loaded) {
            this.logger.log(`Sample data loaded into tenant ${tenantId} in ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
            void this.analyzeAfterLoad();
            return;
          }
          const current = await this.readState(tenantId);
          if (!(current.status === 'loading' && current.run_id === runId && current.cancel_requested_at)) {
            this.logger.warn(`Sample data load of tenant ${tenantId} finished, but its state was taken over meanwhile`);
            return;
          }
          // A stop asked for before the end: the loader is done, the load ends as stopped.
          record.cancelled = true;
        }

        const errorCode: DemoErrorCode = !record.child?.pid ? 'load_not_started' : record.timedOut ? 'load_timeout' : 'load_failed';
        if (!record.cancelled) {
          const how = outcome.error ? outcome.error.message : outcome.signal ? `signal ${outcome.signal}` : `exit code ${outcome.code}`;
          this.logger.warn(
            `Sample data load of tenant ${tenantId} failed (${errorCode}, ${how}); last loader output:\n${output.join('\n')}`,
          );
        }

        // The process has ended: no request of the loader is left to write after the reset.
        const now = nowIso();
        const moved = await this.update(tenantId, { statuses: ['loading'], runId }, record.cancelled
          ? { status: 'resetting', heartbeat_at: now, step: null }
          : { status: 'resetting', heartbeat_at: now, failed_at: now, error_code: errorCode, step: null });
        if (!moved) {
          this.logger.warn(`Sample data state of tenant ${tenantId} was taken over meanwhile: no reset from this run`);
          return;
        }
        // A stop asked for while the loader failed on its own counts as a stop too.
        const cancelled = record.cancelled || !!moved.cancel_requested_at;
        if (cancelled) this.logger.log(`Sample data load of tenant ${tenantId} cancelled: resetting the tenant`);
        await this.resetThenSettle(tenantId, runId, run.actorId, cancelled ? null : errorCode, { heartbeat: false, notify: false });
      });
    } finally {
      if (this.running.get(tenantId) === record) this.running.delete(tenantId);
    }
  }

  /**
   * Runs the loader to its end: steps from stdout into the state, the last lines of output kept
   * (token masked) for the server log, a time limit. Resolves once the process has exited and its output
   * streams have closed.
   */
  private async runLoader(
    run: { tenantId: string; runId: string; scriptPath: string; env: NodeJS.ProcessEnv; token: string },
    record: RunningLoad,
    output: string[],
  ): Promise<ExitOutcome> {
    if (record.stopped || record.cancelled) return { code: null, signal: null };
    let child: ChildProcess;
    try {
      child = this.config.spawn(process.execPath, [run.scriptPath, '--server-mode'], {
        shell: false,
        env: run.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      return { code: null, signal: null, error: error as Error };
    }
    record.child = child;
    if (record.stopped || record.cancelled) child.kill('SIGKILL');

    // The loader never prints the token; masked all the same, before anything else is done with the line.
    const keep = (raw: string) => {
      const line = raw.split(run.token).join('[token]');
      output.push(line.length > OUTPUT_LINE_MAX ? `${line.slice(0, OUTPUT_LINE_MAX)}...` : line);
      if (output.length > OUTPUT_LINES_KEPT) output.shift();
    };
    // An unhandled `error` event would end the API process: every one is handled.
    child.stdout?.on('error', (error) => this.logger.warn(`Sample data loader output of tenant ${run.tenantId}: ${errorMessage(error)}`));
    child.stderr?.on('error', (error) => this.logger.warn(`Sample data loader output of tenant ${run.tenantId}: ${errorMessage(error)}`));
    let steps: Promise<unknown> = Promise.resolve();
    if (child.stdout) {
      readline.createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
        const match = STEP_LINE.exec(line);
        if (!match) {
          keep(line);
          return;
        }
        steps = steps.then(() => this.update(run.tenantId, { statuses: ['loading'], runId: run.runId }, {
          step: match[1],
          heartbeat_at: nowIso(),
        })).catch((error) => {
          this.logger.warn(`Sample data step of tenant ${run.tenantId} not written: ${errorMessage(error)}`);
        });
      });
    }
    if (child.stderr) {
      readline.createInterface({ input: child.stderr, crlfDelay: Infinity }).on('line', keep);
    }

    const timer = setTimeout(() => {
      record.timedOut = true;
      child.kill('SIGKILL');
    }, this.config.timeoutMs);
    timer.unref();
    try {
      const outcome = await new Promise<ExitOutcome>((resolve) => {
        let spawnError: Error | undefined;
        child.on('error', (error) => {
          spawnError ??= error;
          if (child.pid === undefined) resolve({ code: null, signal: null, error });
        });
        child.once('close', (code, signal) => resolve({ code, signal, error: spawnError }));
      });
      await steps;
      return outcome;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The reset of a tenant in `resetting` owned by `runId`, then the final state: `failed` with
   * `errorCode` when there is one (a load that failed), `idle` otherwise. A reset that fails
   * leaves `failed` / `reset_failed`, which an administrator can reset again; a reset refused
   * because another one runs leaves the state to that one. Ending `idle`, the administrators get
   * the reset e-mail unless `notify` is false.
   */
  private async resetThenSettle(
    tenantId: string,
    runId: string,
    actorId: string | null,
    errorCode: DemoErrorCode | null,
    opts: { heartbeat?: boolean; notify?: boolean } = {},
  ): Promise<void> {
    const resetOnce = () => this.tenantReset.reset(tenantId, actorId);
    try {
      await (opts.heartbeat === false ? resetOnce() : this.withHeartbeat(tenantId, runId, resetOnce));
    } catch (error) {
      if ((error as any)?.getResponse?.()?.code === TENANT_RESET_RUNNING_CODE) {
        this.logger.warn(`Sample data reset of tenant ${tenantId} skipped: another reset of the tenant is running`);
        return;
      }
      this.logger.error(`Sample data reset of tenant ${tenantId} failed: ${errorMessage(error)}`);
      await this.update(tenantId, { statuses: ['resetting'], runId }, {
        status: 'failed',
        heartbeat_at: null,
        failed_at: nowIso(),
        error_code: 'reset_failed',
      });
      return;
    }
    const settled = await this.update(
      tenantId,
      { statuses: ['resetting'], runId },
      errorCode ? { status: 'failed', heartbeat_at: null, error_code: errorCode } : this.idleState(),
    );
    if (settled) {
      this.logger.log(`Tenant ${tenantId} reset to its starting state after ${errorCode ? `a failed sample data load (${errorCode})` : 'sample data'}`);
      // No error code: a reset an administrator asked for, taken over from a stopped API process.
      if (!errorCode && opts.notify !== false) this.notifyReset(tenantId, actorId);
    }
  }
}
