import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { isRedirectStatus, sameOriginRedirectFetch } from '../common/outbound-redirects';
import { NeverRejects } from '../common/never-rejects';
import { TechnologyCpeEvents, type CpeProductsAdded } from '../technologies/technology-cpe-events';
import { DataSource, EntityManager } from 'typeorm';
import { ScheduledTasksService } from '../admin/scheduled-tasks/scheduled-tasks.service';
import { withTenant } from '../common/tenant-runner';
import type { LinuxFeedSummary } from './linux-packages/linux-advisories-feed.service';
import { LinuxPackagesService } from './linux-packages/linux-packages.service';
import { Features } from '../config/features';
import { CveListFeedService, type CveListSummary } from './cve-list-feed.service';
import { KadratisFeedService, type KadratisSummary } from './kadratis-feed.service';
import type { VulnerabilityDigest } from '../notifications/notifications.service';
import { VulnerabilityMatchService } from './vulnerability-match.service';
import { ANNOUNCED_WITHIN_DAYS, severityRankSql, VulnerabilityNotificationsService, type RaisedCve } from './vulnerability-notifications.service';
import { SIGNALS_DISABLED_SUMMARY, VulnerabilitySignalsService } from './vulnerability-signals.service';
import { feedSwitchNow, nvdApiKey } from '../installation/feeds-installation-settings';
import { InstallationSettingsService } from '../installation/installation-settings.service';
import { cpeProduct } from './vulnerability-rules';
import { everyKind } from '../technologies/software-kind';

export const NVD_FEED_TASK_NAME = 'vulnerability-feed';
export const NVD_DEFAULT_BASE_URL = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
const DAY_MS = 24 * 60 * 60 * 1000;
/** The NVD refuses a date range over 120 consecutive days: one minute of margin. */
export const NVD_MAX_WINDOW_MS = 120 * DAY_MS - 60_000;
/** An incremental window starts this much before the last success: a CVE indexed late is not missed. */
const OVERLAP_MS = 60 * 60 * 1000;
/**
 * CVE asked per page. The NVD allows 2000; a Windows page of that size is about 18.6 MB and about
 * 68 s, and one of 500 is about 4.7 MB and about 6 s.
 */
export const NVD_PAGE_SIZE = 500;
/** Rolling 30 s window: 5 requests without a key, 50 with one (NVD "Rate Limits"). */
const RATE_WINDOW_MS = 30_000;
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 30_000;
const REQUEST_TIMEOUT_MS = 120_000;
/** How much of a product error `vulnerability_feed_sources.last_error` keeps. */
const FEED_ERROR_LIMIT = 300;
const NVD_SOURCE = 'nvd';
/** The Linux kernel, as the NVD names it: most of its flaws have no severity from their publisher. */
const KERNEL_PRODUCT = 'o:linux:linux_kernel';

export type ParsedCve = {
  cve_id: string;
  summary: string | null;
  cvss_score: number | null;
  severity: string | null;
  cvss_version: string | null;
  cvss_vector: string | null;
  published_at: string | null;
  last_modified_at: string | null;
  nvd_status: string | null;
  reference_urls: string[];
  matches: Array<{
    product: string;
    criteria: string;
    version_exact: string | null;
    version_start: string | null;
    start_including: boolean | null;
    version_end: string | null;
    end_including: boolean | null;
    vulnerable: boolean;
  }>;
};

/** The first metric of the first family present, primary source first (`Primary` before `Secondary`). */
function pickMetric(metrics: any): { version: string; score: number | null; severity: string | null; vector: string | null } | null {
  const families: Array<[string, string]> = [['cvssMetricV31', '3.1'], ['cvssMetricV30', '3.0'], ['cvssMetricV40', '4.0'], ['cvssMetricV2', '2.0']];
  for (const [key, version] of families) {
    const list: any[] = Array.isArray(metrics?.[key]) ? metrics[key] : [];
    if (list.length === 0) continue;
    const metric = list.find((m) => m?.type === 'Primary') ?? list[0];
    const data = metric?.cvssData ?? {};
    const score = Number(data.baseScore);
    // v2 keeps its severity on the metric, v3 and v4 inside cvssData.
    const severity = String(data.baseSeverity ?? metric?.baseSeverity ?? '').toLowerCase() || null;
    return {
      version,
      score: Number.isFinite(score) ? score : null,
      severity: severity && ['none', 'low', 'medium', 'high', 'critical'].includes(severity) ? severity : null,
      vector: typeof data.vectorString === 'string' ? data.vectorString.slice(0, 300) : null,
    };
  }
  return null;
}

/** One `vulnerabilities[].cve` of the NVD CVE API 2.0, as the cache keeps it; null when it has no valid id. */
export function parseNvdCve(cve: any): ParsedCve | null {
  const id = String(cve?.id ?? '').trim().toUpperCase();
  if (!/^CVE-\d{4}-\d{4,}$/.test(id)) return null;
  const descriptions: any[] = Array.isArray(cve?.descriptions) ? cve.descriptions : [];
  const summary = (descriptions.find((d) => d?.lang === 'en') ?? descriptions[0])?.value ?? null;
  const metric = pickMetric(cve?.metrics);
  const references: any[] = Array.isArray(cve?.references) ? cve.references : [];
  const urls = Array.from(new Set(references.map((r) => String(r?.url ?? '').trim()).filter((u) => /^https?:\/\//i.test(u) && u.length <= 2000))).slice(0, 50);
  const matches: ParsedCve['matches'] = [];
  const seen = new Set<string>();
  const status = typeof cve?.vulnStatus === 'string' ? cve.vulnStatus : null;
  if (status !== 'Rejected') {
    for (const config of Array.isArray(cve?.configurations) ? cve.configurations : []) {
      for (const node of Array.isArray(config?.nodes) ? config.nodes : []) {
        // A negated node lists what is NOT affected: never read as a vulnerable product.
        if (node?.negate === true) continue;
        for (const match of Array.isArray(node?.cpeMatch) ? node.cpeMatch : []) {
          const criteria = String(match?.criteria ?? '');
          const parsed = cpeProduct(criteria);
          if (!parsed) continue;
          const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 100) : null);
          const start = text(match.versionStartIncluding) ?? text(match.versionStartExcluding);
          const end = text(match.versionEndIncluding) ?? text(match.versionEndExcluding);
          const row = {
            product: parsed.product,
            criteria: criteria.slice(0, 500),
            version_exact: parsed.version ? parsed.version.slice(0, 100) : null,
            version_start: start,
            start_including: start ? text(match.versionStartIncluding) !== null : null,
            version_end: end,
            end_including: end ? text(match.versionEndIncluding) !== null : null,
            vulnerable: match.vulnerable === true,
          };
          const key = JSON.stringify(row);
          if (seen.has(key)) continue;
          seen.add(key);
          matches.push(row);
        }
      }
    }
  }
  return {
    cve_id: id,
    summary: typeof summary === 'string' ? summary.slice(0, 8000) : null,
    cvss_score: metric?.score ?? null,
    severity: metric?.severity ?? null,
    cvss_version: metric?.version ?? null,
    cvss_vector: metric?.vector ?? null,
    published_at: typeof cve?.published === 'string' ? cve.published : null,
    last_modified_at: typeof cve?.lastModified === 'string' ? cve.lastModified : null,
    nvd_status: status,
    reference_urls: urls,
    matches,
  };
}

/** The NVD answers in UTC without an offset (`2026-10-01T12:00:00.000`): read it as UTC. */
function utc(value: string | null): string | null {
  if (!value) return null;
  return /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`;
}

export type FeedRuntime = {
  baseUrl: string;
  apiKey: string | null;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** Minimum time between two requests, from the rolling window (6 s without a key, 0.6 s with one). */
  spacingMs: number;
  retryDelayMs: number;
  /** Tries per request: three for the scheduled run, one on demand. */
  attempts?: number;
};

/** What the last run could not do for a workspace, for the page to say it and the next runs to make it up. */
export type Behind = {
  /** Its software, or its Linux packages, could not be compared: when the last run that did began, null when none did. */
  software?: string | null;
  packages?: string | null;
  /**
   * Its e-mails could not be prepared: the news since `since`, when the first of these runs began, and the CVE raised
   * since. `told`: when the last run that ended before them began.
   */
  owed?: { since: string; told: string | null; raised: Array<RaisedCve & { at: string }> };
};
/** How far back a run looks for the news it owes. */
const OWED_FOR_MS = 7 * 24 * 60 * 60 * 1000;

export type FeedSummary = {
  products: number;
  requests: number;
  cves: number;
  failed_products: string[];
  errors: string[];
  tenants_matched: number;
  rows_added: number;
  rows_removed: number;
  /** The CVE.org pass of this run, when that service is wired. */
  cve_org?: CveListSummary;
  /** The Kadratis advisories feed read by this run. Absent when no key is shipped. */
  kadratis?: KadratisSummary;
  /** What the Linux distributions at least one server runs publish of their packages. */
  linux?: LinuxFeedSummary[];
  /** The feed was turned off during the collection: the products left were not asked for. */
  turned_off?: true;
};

/**
 * The summary of a run of a vulnerability task while the feed is off: a success that reads and
 * writes nothing (no attempt is recorded). The task stays registered so that its row keeps a
 * handler, its history and its schedule.
 */
export const FEED_DISABLED_SUMMARY = SIGNALS_DISABLED_SUMMARY;

export function defaultRuntime(): FeedRuntime {
  // NVD_API_KEY, else the key set on the installation's External feeds page.
  const apiKey = nvdApiKey();
  return {
    baseUrl: (process.env.NVD_API_BASE_URL ?? '').trim() || NVD_DEFAULT_BASE_URL,
    apiKey,
    fetch: (input, init) => fetch(input, init),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    spacingMs: Math.ceil(RATE_WINDOW_MS / (apiKey ? 50 : 5)),
    retryDelayMs: RETRY_DELAY_MS,
  };
}

class HttpError extends Error {
  constructor(readonly status: number, message = `NVD answered HTTP ${status}`) {
    super(message);
  }
}

/**
 * A failure of the service rather than of one product: no answer, a timeout, a server error, or a
 * refusal of the cadence (403, 429) after the retries. A 400 or a 404 is the product's own error.
 */
function serviceFailure(error: unknown): boolean {
  return !(error instanceof HttpError) || [403, 408, 429].includes(error.status) || error.status >= 500;
}

/** Stands for a technology in the queue: the packages of the servers of a workspace. */
const PACKAGES = 'packages';

/**
 * A technology to match at `at`, for every change that asked for it since `since`. `products`: the CPE
 * products the changes brought, empty for all those of the technology. `failures`: matchings that failed in a row.
 */
type DueMatch = { tenantId: string; technologyId: string; products: string[]; since: number; at: number; failures: number };

/**
 * The NVD feed (lot T6a): fills the platform cache (`vulnerability_cves`,
 * `vulnerability_cve_matches`) for the CPE products the tenants follow, then matches every tenant.
 *
 * - Products: the union of the `cpe_products` of the technologies not retired of every tenant in
 *   use, and the Linux kernel where a server has one that is examined, read tenant by tenant under its
 *   own context; the cache and the feed's progress (`vulnerability_feed_products`) name no tenant.
 * - Per product: every CVE at the first pass (pages only, no date), then the CVE modified since
 *   the last success (an hour of overlap), in windows of at most 120 days (`lastModStartDate` /
 *   `lastModEndDate`), 2,000 per page (`startIndex`). Products tried longest ago go first. Each window that completes moves the product's
 *   `last_success_at`: a failure resumes from there at the next run.
 * - Cadence: one request per 6 s without a key, per 0.6 s with `NVD_API_KEY` (the rolling 30 s
 *   window of the NVD); a refused or failed request is tried three times (30 s, then 60 s later);
 *   after two products failed in a row for a failure of the service (no answer, 5xx, 403, 429),
 *   the others wait for the next run; a 400 or 404 stays the product's own error.
 * - A CVE without CPE configuration yet (frequent since 2024) is kept with no criterion: it matches
 *   at the run that follows its analysis, when its `lastModified` brings it back.
 * Scheduled task `vulnerability-feed` (model: `cleanup/lifecycle-status-sync.service.ts`), always
 * registered: its handler reads `VULNERABILITY_FEED_ENABLED` first and, off, ends as a success that
 * says it was skipped, without recording an attempt. The same pass reads the CVE.org list
 * (`CveListFeedService`) after the NVD and before the workspaces are matched. Every workspace is
 * matched, then the signals already downloaded are stamped, then the owners are told. A failure of
 * CVE.org is named in the summary and does not stop the NVD collection or the matching.
 * The scheduler awaits the handler and records a failure; nothing here is started without being awaited.
 */
@Injectable()
export class NvdFeedService implements OnModuleInit {
  private readonly logger = new Logger(NvdFeedService.name);
  private lastRequestAt = 0;
  /** The CVE of the current run whose severity rose (`store`) and the severity each had before it, for the notifications. */
  private raisedCves = new Map<string, RaisedCve>();
  /** The collections on demand of this process, one after the other. */
  private onDemand: Promise<void> = Promise.resolve();
  /** `collectNew` calls not finished yet, their rematch included (the specs wait for them). */
  private demandPending = 0;
  /**
   * Workspaces to match once the on-demand queue is idle, and the products whose first collection
   * has succeeded. Several products collected one after another are matched once, with all of them
   * in the cache (`flushRematch`).
   */
  private readonly rematchTenants = new Set<string>();
  private readonly rematchProducts = new Set<string>();
  /** Technologies to match once the transaction that changed them has committed (`txid`). */
  private afterCommit: Array<{ tenantId: string; technologyId: string; products: string[]; txid: string; queuedAt: number }> = [];
  /** Technologies whose changes are committed, each once, with the time of its matching (`addDue`). */
  private readonly due = new Map<string, DueMatch>();
  /**
   * The technology taken out of `due` whose match has not finished. A record still says the match
   * is running for it: the rows are written only when the match commits.
   */
  private matchingNow: DueMatch | null = null;
  /**
   * Products whose on-demand collection has not finished. A record that carries one stays pending
   * through that collection, including a retry of a product whose previous attempt failed.
   */
  private readonly demandOpen = new Set<string>();
  /**
   * Products the scheduled run has started and not matched yet. Cleared when `run` ends, after the
   * match. A direct `collect` (the specs) may leave some: that instance does not serve the records.
   */
  private readonly scheduledOpen = new Set<string>();
  /**
   * Products taken out of `rematchProducts` whose follow-up match has not finished. The collection
   * has already set `last_success_at`: without this set the record would say nothing is to review
   * for the moment between the two.
   */
  private readonly rematchActive = new Set<string>();
  /** Workspaces whose servers wait for the first reading of a distribution. */
  private readonly packagesWaiting = new Set<string>();
  private draining = false;
  /** The last switch of the Kadratis feed being followed (`followKadratisSwitch`). */
  private kadratisSwitch: Promise<void> = Promise.resolve();
  /** The judgement of the packages after the last switch of theirs (`judgeQuietly`). */
  private linuxSwitch: Promise<unknown> = Promise.resolve();
  /** Starts the queue again after a failure, when nothing else is waiting. */
  private wake: NodeJS.Timeout | undefined;
  /** Reads of the transactions' status that failed in a row, and when the next one is tried. */
  private failedReads = 0;
  private nextReadAt = 0;
  /** How long the queue waits between two reads of the transactions' status. */
  drainDelayMs = 200;
  /** A technology is matched once its writes have paused this long, or `longestWaitMs` after the first. */
  quietMs = 1_000;
  longestWaitMs = 60_000;
  /** The wait after a first failure. It doubles each time, up to ten minutes. */
  retryMs = 5_000;

  constructor(
    private readonly dataSource: DataSource,
    private readonly scheduledTasks: ScheduledTasksService,
    private readonly matcher: VulnerabilityMatchService,
    private readonly notifier: VulnerabilityNotificationsService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
    /** Stamps exploitation signals already downloaded onto CVE this collection just cached. */
    @Optional() private readonly signals?: VulnerabilitySignalsService,
    /** The CVE.org list. Specs that build the service by hand leave it out. */
    @Optional() private readonly cveList?: CveListFeedService,
    /** The switch as stored, read again at the head of a run and before each product (`feedOn`). */
    @Optional() private readonly installationSettings?: InstallationSettingsService,
    /** The Kadratis advisories feed. Specs that build the service by hand leave it out. */
    @Optional() private readonly kadratisFeed?: KadratisFeedService,
    /** The packages of the Linux servers, and what their distributions publish. Specs that build the service by hand leave it out. */
    @Optional() private readonly linuxPackages?: LinuxPackagesService,
  ) {}

  /**
   * The vulnerability switch as stored now, not as this process's snapshot last saw it: a change
   * stored by another process holds here before the next refresh.
   */
  private feedOn(): Promise<boolean> {
    return feedSwitchNow(this.installationSettings, 'vulnerability_feed_enabled');
  }

  onModuleInit() {
    this.installationSettings?.onSwitched('kadratis_feed_enabled', () => this.followKadratisSwitch());
    this.installationSettings?.onSwitched('linux_packages_feed_enabled', () => this.followLinuxSwitch());
    this.cpeEvents?.subscribe((event) => this.onCpeProductsAdded(event));
    this.cpeEvents?.subscribePackages(({ manager, tenantId }) => this.onCpeProductsAdded({ manager, tenantId, technologyId: PACKAGES, products: [] }));
    this.signals?.onNewlyExploited((cveIds) => this.announceExploited(cveIds));
    this.scheduledTasks.register({
      name: NVD_FEED_TASK_NAME,
      description: 'Reads the published vulnerabilities from the NVD and from CVE.org, and matches them with each workspace',
      defaultCron: '20 */6 * * *',
      handler: () => this.runIfEnabled(),
    });
  }

  /**
   * The scheduled task's handler: the switch is read from the database at each run, so it follows
   * the External feeds page in every process, even before that process's snapshot does.
   */
  async runIfEnabled(): Promise<FeedSummary | typeof FEED_DISABLED_SUMMARY> {
    if (!(await this.feedOn())) return FEED_DISABLED_SUMMARY;
    return this.run();
  }

  /** The tenants in use, as the other scheduled tasks read them. */
  private async tenantIds(): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM tenants WHERE status IN ('active', 'frozen') AND deleted_at IS NULL ORDER BY id ASC`,
    );
    return rows.map((r) => r.id);
  }

  /**
   * The union of the CPE products every tenant follows, without saying which tenant follows which. The kernel is one
   * where a server has a kernel that is examined (`linux-packages/`): its distribution gives the flaws, and no severity.
   */
  async followedProducts(): Promise<string[]> {
    const products = new Set<string>();
    for (const tenantId of await this.tenantIds()) {
      const rows: Array<{ product: string }> = await withTenant(this.dataSource, tenantId, (mg) => mg.query(
        `SELECT DISTINCT lower(p) AS product FROM technologies t, unnest(t.cpe_products) AS p
          WHERE t.tenant_id = $1 AND t.lifecycle <> 'retired'${everyKind('the feed follows all that is tracked')}
         UNION
         SELECT $2 WHERE EXISTS (SELECT 1 FROM asset_external_links h WHERE h.tenant_id = $1 AND h.package_check->'kernel'->>'version' IS NOT NULL)`,
        [tenantId, KERNEL_PRODUCT],
      ));
      for (const row of rows) products.add(row.product);
    }
    return Array.from(products).sort();
  }

  /**
   * The tenants whose IT owners are told of new vulnerabilities (lot T6b): active ones only, as the
   * other scheduled notifications (a frozen workspace is matched, not mailed). Without the application
   * address, which the emails link to, they are prepared and wait for it.
   */
  protected async notifiedTenantIds(): Promise<Set<string>> {
    // Email off (no SMTP): nothing is claimed, so nothing is lost for a later announcement either.
    if (!Features.EMAIL_ENABLED) return new Set();
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM tenants WHERE status = 'active' AND deleted_at IS NULL`,
    );
    return new Set(rows.map((r) => r.id));
  }

  /** The scheduled run: collect the NVD, then CVE.org, then the Kadratis feed, match every tenant, stamp the signals, then tell the owners what is new. */
  async run(runtime: FeedRuntime = defaultRuntime()): Promise<FeedSummary> {
    this.raisedCves = new Map();
    try {
      return await this.runOnce(runtime);
    } finally {
      // The match inside `runOnce` has committed (or the run failed): these products are no longer in progress.
      this.scheduledOpen.clear();
    }
  }

  private async runOnce(runtime: FeedRuntime): Promise<FeedSummary> {
    // Turned off in the file, or while the vulnerabilities were off: let go before what this run looks at as news.
    if (this.kadratisFeed && !(await this.kadratisOn())) await this.followKadratisSwitch();
    if (this.linuxPackages && !(await this.linuxOn())) await this.followLinuxSwitch();
    const unfinished = await this.markNvdAttempt();
    // The rows detected from now on, whatever writes them, are this run's news (notifications), with
    // those of a run that stopped before its e-mails: a CVE told already is not told again.
    const [{ started }]: Array<{ started: Date }> = await this.dataSource.query(`SELECT clock_timestamp() AS started`);
    const since = unfinished ?? started;
    const summary = await this.collect(runtime);
    // Turned off during the collection: nothing more is read, matched or announced. The attempt
    // stays recorded without an outcome; the next run starts again where the products stopped.
    if (summary.turned_off) {
      this.logger.log(`[${NVD_FEED_TASK_NAME}] the vulnerability feed was turned off during the run: stopped`);
      return summary;
    }
    // CVE.org is its own pass. A failure here is recorded and does not skip the matching below,
    // nor does it undo the NVD collection that just finished.
    try {
      const firstRead = this.cveList ? await this.neverRead('cve_org') : false;
      const cveOrg = await this.cveList?.collect();
      if (firstRead) await this.markFirstRead('cve_org');
      if (cveOrg) {
        summary.cve_org = cveOrg;
        for (const error of cveOrg.errors) summary.errors.push(`CVE.org: ${error}`);
      }
    } catch (error: any) {
      summary.errors.push(`CVE.org: ${String(error?.message ?? error).slice(0, 300)}`);
    }
    // Before the matching, which reads it. It never throws: a refused file leaves the previous one.
    const kadratis = await this.readKadratis();
    if (kadratis && kadratis.status !== 'disabled') {
      summary.kadratis = kadratis;
      if (kadratis.error) summary.errors.push(`Kadratis: ${kadratis.error}`);
    }
    // Before the matching too: the packages of a server replace links it would read. It never throws.
    const linux = await this.linuxPackages?.collect(() => this.tenantIds());
    if (linux && linux.length > 0) {
      summary.linux = linux;
      for (const { source, error } of linux) if (error) summary.errors.push(`${source}: ${error}`);
    }
    const notified = await this.notifiedTenantIds();
    const matched: string[] = [];
    const before = await this.lastRun();
    // A workspace that fails keeps what the last run that compared it left: the page says so, and the news wait.
    const behind: Record<string, Behind> = {};
    const owing = new Set<string>();
    for (const tenantId of await this.tenantIds()) {
      const notCompared = (what: 'software' | 'packages') => {
        const earlier = before.behind[tenantId]?.[what];
        behind[tenantId] = { ...behind[tenantId], [what]: earlier === undefined ? before.compared : earlier };
      };
      // A switch moved during the run is followed first, without news.
      await Promise.all([this.kadratisSwitch, this.linuxSwitch]);
      try {
        const judged = await withTenant(this.dataSource, tenantId, async (mg) => this.linuxPackages?.judge(mg, tenantId));
        this.keepRaised(judged?.raised ?? []);
        if (judged && !judged.on) await this.matchQuietly(tenantId, judged.technologies);
      } catch (error: any) {
        summary.errors.push(`Packages of tenant ${tenantId}: ${error?.message ?? error}`);
        notCompared('packages');
      }
      // The judgement takes its time.
      await Promise.all([this.kadratisSwitch, this.linuxSwitch]);
      try {
        const result = await withTenant(this.dataSource, tenantId, (mg) => this.matcher.matchTenant(mg, tenantId));
        summary.tenants_matched += 1;
        summary.rows_added += result.added;
        summary.rows_removed += result.removed;
        this.keepRaised(result.rated ?? []);
        matched.push(tenantId);
      } catch (error: any) {
        summary.errors.push(`Matching of tenant ${tenantId}: ${error?.message ?? error}`);
        notCompared('software');
        owing.add(tenantId);
      }
    }
    // After every match: a CVE only CVE.org put in the cache receives the signals already
    // downloaded, before the mails read them. A new medium CVE already exploited is announced
    // at this run, not left to the signals task.
    await this.applyKnownSignals();
    await this.recountPackages(await this.tenantIds());
    const forgotten = Date.now() - OWED_FOR_MS;
    const owedTo = (tenantId: string) => {
      const earlier = before.behind[tenantId]?.owed;
      // The severity before the first of the runs counts, as within one of them.
      const raised = new Map((earlier?.raised ?? []).filter(({ at }) => Date.parse(at) >= forgotten).map((cve) => [cve.cveId, cve]));
      for (const cve of this.raisedCves.values()) if (!raised.has(cve.cveId)) raised.set(cve.cveId, { ...cve, at: started.toISOString() });
      return { since: earlier?.since ?? since.toISOString(), told: earlier ? earlier.told : before.ended, raised: Array.from(raised.values()) };
    };
    let unsent = false;
    for (const tenantId of matched) {
      if (!notified.has(tenantId)) continue;
      let digests: VulnerabilityDigest[] = [];
      try {
        // Claimed once the matching has committed, in its own transaction; sent without awaiting.
        // A claim that fails, or a run that stops before it, is taken up by the next run (`unfinished_since`).
        // One whose news the runs before could not prepare hears of what came since the first of them.
        const owed = owedTo(tenantId);
        const from = new Date(Math.min(since.getTime(), Math.max(Date.parse(owed.since), forgotten)));
        digests = await withTenant(this.dataSource, tenantId, (mg) => this.notifier.claim(mg, tenantId, from, owed.raised, started));
      } catch (error: any) {
        unsent = true;
        owing.add(tenantId);
        summary.errors.push(`Notifications of tenant ${tenantId}: ${error?.message ?? error}`);
      }
      // Even without news: it sends the e-mails of the earlier runs that wait.
      void this.notifier.send(tenantId, digests);
    }
    for (const tenantId of owing) behind[tenantId] = { ...behind[tenantId], owed: owedTo(tenantId) };
    // Without all its e-mails it did not end, as a run that stops: the next one looks at what it received as news.
    await this.markRun(started, behind, !unsent);
    // Before the throw below: a pass where every product failed still records that it failed.
    await this.markNvdOutcome(summary);
    if (summary.errors.length > 0) this.logger.warn(`[${NVD_FEED_TASK_NAME}] ${summary.errors.length} failure(s): ${summary.errors.join(' | ')}`);
    if (summary.failed_products.length > 0 && summary.failed_products.length === summary.products) {
      throw new Error(`No product could be read from the NVD: ${summary.errors[0] ?? 'unknown error'}`);
    }
    return summary;
  }

  /**
   * The age of the NVD pass (`vulnerability_feed_sources`, `source = 'nvd'`). A failed write is
   * logged and does not stop the pass. The cursor of another source is left alone. Its own says how the
   * runs went: `completed_run_at`, when the last one that ended began; `compared_run_at`, when the last one that
   * compared the workspaces did, and `behind`, what it could not do (`Behind`); `unfinished_since`, when the first
   * one began that has not prepared its e-mails yet, answered here (forgotten after a week).
   */
  private async markNvdAttempt(): Promise<Date | null> {
    try {
      const [row]: Array<{ since: Date | null }> = await this.dataSource.query(
        `WITH held AS (
           SELECT (cursor->>'unfinished_since')::timestamptz AS since FROM vulnerability_feed_sources
            WHERE source = $1 AND (cursor->>'unfinished_since')::timestamptz >= now() - interval '7 days'
         ), marked AS (
           INSERT INTO vulnerability_feed_sources AS s (source, last_attempt_at, cursor) VALUES ($1, now(), jsonb_build_object('unfinished_since', clock_timestamp()))
           ON CONFLICT (source) DO UPDATE SET last_attempt_at = now(),
             cursor = CASE WHEN EXISTS (SELECT 1 FROM held) THEN s.cursor ELSE s.cursor || EXCLUDED.cursor END
         )
         SELECT (SELECT since FROM held) AS since`,
        [NVD_SOURCE],
      );
      return row?.since ?? null;
    } catch (error) {
      this.warnProgress(error);
      return null;
    }
  }

  /** What the run before left: when the last one that ended and the last one that compared the workspaces began, and what it could not do. */
  private async lastRun(): Promise<{ ended: string | null; compared: string | null; behind: Record<string, Behind> }> {
    const [row]: Array<{ ended: string | null; compared: string | null; behind: Record<string, Behind> | null }> = await this.dataSource.query(
      `SELECT cursor->>'completed_run_at' AS ended, COALESCE(cursor->>'compared_run_at', cursor->>'completed_run_at') AS compared, cursor->'behind' AS behind
         FROM vulnerability_feed_sources WHERE source = $1`, [NVD_SOURCE],
    );
    return { ended: row?.ended ?? null, compared: row?.compared ?? null, behind: row?.behind ?? {} };
  }

  /** One write: what a run owes is never lost without the run that owes it being done again. */
  private async markRun(started: Date, behind: Record<string, Behind>, ended: boolean): Promise<void> {
    try {
      await this.dataSource.query(
        `UPDATE vulnerability_feed_sources
            SET cursor = (cursor - CASE WHEN $3::boolean THEN ARRAY['behind', 'unfinished_since'] ELSE ARRAY['behind'] END)
                         || jsonb_build_object('compared_run_at', $2::timestamptz)
                         || CASE WHEN $3::boolean THEN jsonb_build_object('completed_run_at', $2::timestamptz) ELSE '{}'::jsonb END
                         || $4::jsonb
          WHERE source = $1`,
        [NVD_SOURCE, started, ended, JSON.stringify(Object.keys(behind).length > 0 ? { behind } : {})],
      );
    } catch (error) {
      this.warnProgress(error);
    }
  }

  /** Whether a source was never read to its end. */
  private async neverRead(source: string): Promise<boolean> {
    const [row]: Array<{ at: Date | null }> = await this.dataSource.query(`SELECT last_success_at AS at FROM vulnerability_feed_sources WHERE source = $1`, [source]);
    return !row?.at;
  }

  /**
   * Keeps when a product, or the CVE.org list (`cve_org`), was read for the first time, in the cursor of the
   * NVD: what it brings then is its past, which the e-mails of that run leave out. A few days are enough:
   * a run looks at most a week back (`unfinished_since`).
   */
  private async markFirstRead(name: string): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO vulnerability_feed_sources AS s (source, cursor) VALUES ($1, jsonb_build_object('first_reads', jsonb_build_object($2::text, clock_timestamp())))
       ON CONFLICT (source) DO UPDATE SET cursor = s.cursor || jsonb_build_object('first_reads', (
         SELECT COALESCE(jsonb_object_agg(kept.key, kept.at), '{}'::jsonb) FROM jsonb_each_text(COALESCE(s.cursor->'first_reads', '{}'::jsonb)) AS kept(key, at)
          WHERE kept.at::timestamptz >= now() - interval '8 days') || (EXCLUDED.cursor->'first_reads'))`,
      [NVD_SOURCE, name],
    );
  }

  /** The severity a CVE had before the run: the first one seen counts. */
  private keepRaised(raised: RaisedCve[]): void {
    for (const cve of raised) if (!this.raisedCves.has(cve.cveId)) this.raisedCves.set(cve.cveId, cve);
  }

  /** Success clears the error and keeps the attempt time. A product failure keeps the previous success. */
  private async markNvdOutcome(summary: FeedSummary): Promise<void> {
    try {
      if (summary.failed_products.length === 0) {
        await this.dataSource.query(
          `INSERT INTO vulnerability_feed_sources (source, last_success_at, last_error) VALUES ($1, now(), NULL)
           ON CONFLICT (source) DO UPDATE SET last_success_at = now(), last_error = NULL`,
          [NVD_SOURCE],
        );
        return;
      }
      const message = String(summary.errors[0] ?? 'NVD feed failed').slice(0, FEED_ERROR_LIMIT);
      await this.dataSource.query(
        `INSERT INTO vulnerability_feed_sources (source, last_error) VALUES ($1, $2)
         ON CONFLICT (source) DO UPDATE SET last_error = EXCLUDED.last_error`,
        [NVD_SOURCE, message],
      );
    } catch (error) {
      this.warnProgress(error);
    }
  }

  private warnProgress(error: unknown): void {
    try {
      this.logger.warn(`[${NVD_FEED_TASK_NAME}] feed progress: ${String((error as { message?: string })?.message ?? error).slice(0, FEED_ERROR_LIMIT)}`);
    } catch {
      // A logger failure must not become an unhandled rejection.
    }
  }

  /**
   * A technology changed (CPE products received, a version or a link written: `TechnologyCpeEvents`,
   * lot T6b). The work waits for the commit of the caller's transaction: the event queues the
   * technology with the transaction's id (`txid_current()`), and a queue outside any request
   * transaction reads that transaction's status (`txid_status`): once `committed`, the technology is
   * matched with the cache from the committed state, then the products the feed never collected are
   * collected in the background. The matching waits for the writes on this technology to pause
   * (`quietMs`): the edit of two hundred links, each in its own transaction, makes one. Once the
   * collections are done, every workspace that carries a product whose first collection succeeded is
   * matched (`flushRematch`), so a product collected after the first is in the cache by then.
   * `aborted`, nothing happens. These matches send no email: the first match of a technology, and of
   * a CPE product just added to one already matched, stays a silent baseline (`vulnerability-notifications.service.ts`). Nothing while the feed is off.
   */
  async onCpeProductsAdded(event: CpeProductsAdded): Promise<void> {
    if (!Features.VULNERABILITY_FEED_ENABLED) return;
    const [row]: Array<{ txid: string }> = await event.manager.query(`SELECT txid_current()::text AS txid`);
    // The database answers: a queue that waits after a failure goes on now.
    this.nextReadAt = 0;
    const same = this.afterCommit.find((item) => item.txid === row.txid && item.tenantId === event.tenantId && item.technologyId === event.technologyId);
    if (same) same.products = Array.from(new Set([...same.products, ...event.products]));
    else this.afterCommit.push({ tenantId: event.tenantId, technologyId: event.technologyId, products: [...event.products], txid: row.txid, queuedAt: Date.now() });
    void this.drain();
  }

  /**
   * Technology ids of this tenant whose match is queued or running. The record's vulnerabilities
   * route uses it to say the search is in progress (`VulnerabilityReachService`). Empty almost
   * always: the queue only holds a technology between a change and the match that follows it. One
   * whose match failed three times is tried again, and no longer said to be in progress.
   */
  pendingTechnologyIds(tenantId: string): string[] {
    return this.pending(tenantId).filter((id) => id !== PACKAGES);
  }

  /** The packages of the servers of this tenant wait to be judged, or for the first reading of their distribution. */
  packagesPending(tenantId: string): boolean {
    return this.pending(tenantId).includes(PACKAGES) || this.packagesWaiting.has(tenantId);
  }

  private pending(tenantId: string): string[] {
    const ids = new Set<string>();
    for (const item of this.afterCommit) {
      if (item.tenantId === tenantId) ids.add(item.technologyId);
    }
    for (const item of [...this.due.values(), this.matchingNow]) if (item?.tenantId === tenantId && item.failures < 3) ids.add(item.technologyId);
    return Array.from(ids);
  }

  /**
   * CPE products whose first collection, or the match that follows it, has not finished. The
   * record's vulnerabilities route stays pending for a link that carries one (`VulnerabilityReachService`),
   * including after `last_success_at` is set and before that match commits.
   */
  productsAwaitingCollection(): string[] {
    return Array.from(new Set([...this.demandOpen, ...this.scheduledOpen, ...this.rematchProducts, ...this.rematchActive]));
  }

  private kadratisOn(): Promise<boolean> {
    return feedSwitchNow(this.installationSettings, 'kadratis_feed_enabled');
  }

  private linuxOn(): Promise<boolean> {
    return feedSwitchNow(this.installationSettings, 'linux_packages_feed_enabled');
  }

  /** The Kadratis feed read, or let go while its switch is off, even when it moves during the download. */
  private async readKadratis(): Promise<KadratisSummary | undefined> {
    if (await this.kadratisOn()) {
      const summary = await this.kadratisFeed?.collect();
      if (await this.kadratisOn()) return summary;
    }
    return this.kadratisFeed?.forget();
  }

  /**
   * The switch of the Kadratis feed has moved (on the External feeds page, or found off by a run): the feed
   * is read or let go, and the technologies it speaks of are matched, without waiting for a whole run and
   * without an e-mail. What cannot be matched waits for the next run. One switch after the other.
   */
  @NeverRejects()
  followKadratisSwitch(): Promise<void> {
    this.kadratisSwitch = this.kadratisSwitch.then(async () => {
      if (!this.kadratisFeed || !(await this.feedOn())) return;
      const named = async () => (await this.dataSource.query(`SELECT DISTINCT product FROM vulnerability_vendor_fixes`)).map((row: { product: string }) => row.product);
      const before: string[] = await named();
      await this.readKadratis();
      const products = Array.from(new Set([...before, ...await named()]));
      if (products.length === 0) return;
      for (const tenantId of await this.tenantIds()) {
        const technologies: Array<{ id: string }> = await withTenant(this.dataSource, tenantId, (mg) => mg.query(
          `SELECT id FROM technologies WHERE tenant_id = $1 AND catalog_key = ANY($2::text[])${everyKind('the feed follows all that is tracked')}`,
          [tenantId, products],
        ));
        await this.matchQuietly(tenantId, technologies.map(({ id }) => id));
      }
    }).catch((error: any) => this.logger.warn(`[${NVD_FEED_TASK_NAME}] the switch of the Kadratis feed waits for the next run: ${String(error?.message ?? error).slice(0, 300)}`));
    return this.kadratisSwitch;
  }

  /** What a switch changes in these technologies, without an e-mail. One that cannot be matched waits for the next run. */
  private async matchQuietly(tenantId: string, technologyIds: string[]): Promise<void> {
    for (const id of technologyIds) {
      try {
        await withTenant(this.dataSource, tenantId, (mg) => this.matcher.matchTenant(mg, tenantId, id, { silent: true }));
      } catch (error: any) {
        this.logger.warn(`[${NVD_FEED_TASK_NAME}] matching of technology ${id} after the switch of a source: ${String(error?.message ?? error).slice(0, 300)}`);
      }
    }
  }

  /**
   * The switch of the Linux packages has moved, as that of the Kadratis feed above: every server and container is judged
   * by its packages again, or no more. Turned on, what was read before answers at once, then what the distributions
   * publish is read, which may take minutes: turned off meanwhile, that is followed without waiting for it.
   */
  @NeverRejects()
  async followLinuxSwitch(): Promise<void> {
    if (!this.linuxPackages || !(await this.feedOn())) return;
    const waiting = await this.judgeQuietly();
    if (!(await this.linuxOn())) return this.packagesWaiting.clear();
    for (const tenantId of waiting) this.packagesWaiting.add(tenantId);
    try {
      const read = await this.linuxPackages.collect(() => this.tenantIds());
      if (read.some(({ status }) => status === 'updated')) await this.judgeQuietly();
    } finally {
      for (const tenantId of waiting) this.packagesWaiting.delete(tenantId);
    }
  }

  /** Judges the packages of every workspace, and matches what changed of judge without an e-mail. The workspaces that wait for a first reading. It never rejects. */
  private judgeQuietly(): Promise<string[]> {
    const judged = this.linuxSwitch.then(async () => {
      const waiting: string[] = [];
      const updated: string[] = [];
      for (const tenantId of await this.tenantIds()) {
        try {
          const { technologies, updates, waiting: waits } = await withTenant(this.dataSource, tenantId, (mg) => this.linuxPackages!.judge(mg, tenantId));
          if (waits) waiting.push(tenantId);
          if (updates > 0) updated.push(tenantId);
          await this.matchQuietly(tenantId, technologies);
        } catch (error: any) {
          this.logger.warn(`[${NVD_FEED_TASK_NAME}] packages of tenant ${tenantId} after their switch: ${String(error?.message ?? error).slice(0, 300)}`);
        }
      }
      if (updated.length > 0) {
        await this.applyKnownSignals();
        await this.recountPackages(updated);
      }
      return waiting;
    }).catch((error: any): string[] => {
      this.logger.warn(`[${NVD_FEED_TASK_NAME}] the switch of the Linux packages waits for the next run: ${String(error?.message ?? error).slice(0, 300)}`);
      return [];
    });
    this.linuxSwitch = judged;
    return judged;
  }

  /** Resolves once the after-commit queue and the collections it started are finished (for the specs). */
  async whenIdle(timeoutMs = 15_000): Promise<void> {
    const until = Date.now() + timeoutMs;
    while ((this.draining || this.afterCommit.length > 0 || this.due.size > 0 || this.demandPending > 0 || this.packagesWaiting.size > 0) && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  /**
   * Works through the queue: the changes whose transaction has committed (10 minutes of waiting at
   * most) join `due`, and each technology is matched in its turn. What fails stays in the queue and
   * is tried again later (`wake`): a stop of the server waits for the work in hand, not for that.
   */
  @NeverRejects()
  async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    clearTimeout(this.wake);
    let wait = 0;
    try {
      while (this.afterCommit.length > 0 || this.due.size > 0) {
        await this.readCommits();
        const [next] = Array.from(this.due.values()).sort((a, b) => a.at - b.at);
        if (next && next.at <= Date.now()) {
          await this.matchDue(next);
          continue;
        }
        const read = Math.max(this.nextReadAt - Date.now(), this.drainDelayMs);
        wait = Math.min(next ? next.at - Date.now() : Infinity, this.afterCommit.length > 0 ? read : Infinity);
        if (wait > this.quietMs) break;
        await new Promise((r) => setTimeout(r, Math.min(Math.max(wait, 1), this.drainDelayMs)));
      }
    } finally {
      this.draining = false;
    }
    if (this.afterCommit.length === 0 && this.due.size === 0) return;
    this.wake = setTimeout(() => void this.drain(), wait);
    this.wake.unref();
  }

  /** Moves the changes whose transaction has committed to `due`. A failed read keeps them all. */
  private async readCommits(): Promise<void> {
    if (this.afterCommit.length === 0 || Date.now() < this.nextReadAt) return;
    const txids = Array.from(new Set(this.afterCommit.map((item) => item.txid)));
    let status: Map<string, string | null>;
    try {
      const rows: Array<{ txid: string; status: string | null }> = await this.dataSource.query(
        `SELECT t AS txid, txid_status(t::bigint) AS status FROM unnest($1::text[]) AS t`,
        [txids],
      );
      status = new Map(rows.map((r) => [r.txid, r.status]));
      this.failedReads = 0;
    } catch (error: any) {
      this.failedReads += 1;
      this.nextReadAt = Date.now() + this.retryDelay(this.failedReads);
      this.logger.warn(`[${NVD_FEED_TASK_NAME}] the changes of the technologies wait: ${String(error?.message ?? error).slice(0, 300)}`);
      return;
    }
    // Only the items whose status was read: one queued during the read waits for the next turn.
    const asked = new Set(txids);
    for (const item of this.afterCommit) {
      if (status.get(item.txid) === 'committed') this.addDue(item, Date.now() + this.quietMs);
    }
    this.afterCommit = this.afterCommit.filter((item) => !asked.has(item.txid)
      || (status.get(item.txid) === 'in progress' && Date.now() - item.queuedAt < 10 * 60_000));
  }

  /** Adds a change to the matching of its technology, at `at`, or `longestWaitMs` after the first change waiting. */
  private addDue(change: { tenantId: string; technologyId: string; products: string[] }, at: number, failures = 0): void {
    const key = `${change.tenantId}|${change.technologyId}`;
    const waiting = this.due.get(key);
    const since = failures > 0 ? at : waiting?.since ?? Date.now();
    this.due.set(key, {
      tenantId: change.tenantId,
      technologyId: change.technologyId,
      // A change that names no product stands for all those of the technology (`matchDue`).
      products: waiting && (waiting.products.length === 0 || change.products.length === 0)
        ? []
        : Array.from(new Set([...(waiting?.products ?? []), ...change.products])),
      since,
      at: Math.min(at, since + this.longestWaitMs),
      failures: Math.max(failures, waiting?.failures ?? 0),
    });
  }

  private retryDelay(failures: number): number {
    return Math.min(this.retryMs * 2 ** (failures - 1), 10 * 60_000);
  }

  /** Matches one technology from the committed state. A failure puts it back in the queue. */
  private async matchDue(item: DueMatch): Promise<void> {
    this.matchingNow = item;
    this.due.delete(`${item.tenantId}|${item.technologyId}`);
    try {
      if (item.technologyId === PACKAGES) return await this.judgePackages(item.tenantId);
      // A link or a version change names no product. The technology's own products still
      // need their first collection: the match above ran against a cache that does not have
      // them yet, and the record stays pending until that collection and its match finish.
      let products = item.products;
      await withTenant(this.dataSource, item.tenantId, async (mg) => {
        await this.matcher.matchTenant(mg, item.tenantId, item.technologyId);
        if (products.length === 0) {
          const [row]: Array<{ cpe_products: string[] | null }> = await mg.query(
            `SELECT cpe_products FROM technologies WHERE tenant_id = $1 AND id = $2${everyKind('the software just matched')}`,
            [item.tenantId, item.technologyId],
          );
          products = Array.isArray(row?.cpe_products) ? row.cpe_products : [];
        }
      });
      const fresh = await this.neverCollected(products);
      if (fresh.length > 0) void this.collectNew(item.tenantId, fresh);
    } catch (error: any) {
      const failures = item.failures + 1;
      this.logger.warn(`[${NVD_FEED_TASK_NAME}] matching of technology ${item.technologyId} after a change, failure ${failures}: ${String(error?.message ?? error).slice(0, 300)}`);
      this.addDue(item, Date.now() + this.retryDelay(failures), failures);
    } finally {
      this.matchingNow = null;
    }
  }

  /**
   * Judges the packages of a workspace, then matches the technologies whose links changed of judge. A
   * server of a distribution nobody had until now waits for its first reading, made in the background; a
   * reading that fails is tried again by the scheduled run.
   */
  private async judgePackages(tenantId: string): Promise<void> {
    const judged = await withTenant(this.dataSource, tenantId, async (mg) => this.linuxPackages?.judge(mg, tenantId));
    if (!judged) return;
    if (!judged.on) return this.matchQuietly(tenantId, judged.technologies);
    for (const technologyId of judged.technologies) this.addDue({ tenantId, technologyId, products: [] }, Date.now());
    if (judged.updates > 0) {
      await this.applyKnownSignals();
      await this.recountPackages([tenantId]);
    }
    if (judged.waiting && !this.packagesWaiting.has(tenantId)) void this.readDistributions(tenantId);
  }

  /** What the packages count was added up when they were judged: their exploited flaws are known since. */
  private async recountPackages(tenantIds: string[]): Promise<void> {
    if (!this.linuxPackages) return;
    for (const tenantId of tenantIds) {
      try {
        await withTenant(this.dataSource, tenantId, (mg) => this.linuxPackages!.writeCounts(mg, tenantId));
      } catch (error: any) {
        this.logger.warn(`[${NVD_FEED_TASK_NAME}] packages of tenant ${tenantId}: ${String(error?.message ?? error).slice(0, 300)}`);
      }
    }
  }

  @NeverRejects()
  private async readDistributions(tenantId: string): Promise<void> {
    this.packagesWaiting.add(tenantId);
    try {
      // The judgement takes its time: the feed may have been turned off since it began.
      if (!(await this.feedOn())) return;
      const read = await this.linuxPackages!.collect(() => this.tenantIds());
      if (read.some(({ status }) => status === 'updated')) this.addDue({ tenantId, technologyId: PACKAGES, products: [] }, Date.now());
    } finally {
      this.packagesWaiting.delete(tenantId);
    }
    void this.drain();
  }

  /** Of `products`, those the feed never collected (no success yet), in lower case. */
  async neverCollected(products: string[]): Promise<string[]> {
    const wanted = Array.from(new Set(products.map((p) => String(p).trim().toLowerCase()).filter(Boolean)));
    if (wanted.length === 0) return [];
    const done: Array<{ product: string }> = await this.dataSource.query(
      `SELECT product FROM vulnerability_feed_products WHERE product = ANY($1::text[]) AND last_success_at IS NOT NULL`,
      [wanted],
    );
    const collected = new Set(done.map((r) => r.product));
    return wanted.filter((p) => !collected.has(p));
  }

  /**
   * Collects products never collected, now, in the background (lot T6b): the same collection as the
   * scheduled run (cadence, first pass by pages), one request at a time in this process. It never
   * takes the scheduled task's lock: each product is collected under its own lock
   * (`vulnerability-feed:product:<product>`, which the run takes too), so a run is never skipped
   * and two requests for one product collect it once. A request is tried once, and the first failure
   * of the service stops the collection (the products left wait for the run); a tenant collects
   * `onDemandPerHour` new products an hour at most in this process, the run takes the others.
   * When the queue is idle, every workspace that carries a product just collected for the first time
   * is matched (`flushRematch`). Never rejects, and sends no email.
   */
  @NeverRejects()
  async collectNew(tenantId: string, products: string[], runtime: FeedRuntime = defaultRuntime()): Promise<void> {
    if (!Features.VULNERABILITY_FEED_ENABLED) return;
    this.demandPending += 1;
    try {
      const job = this.onDemand.then(() => this.collectNewNow(tenantId, products, { ...runtime, attempts: runtime.attempts ?? 1 }));
      // The last call of the queue matches. One chained behind this one sees a different `onDemand`.
      let settled: Promise<void> = Promise.resolve();
      const tail = job.catch(() => undefined).then(() => {
        if (this.onDemand === settled) return this.flushRematch();
      });
      settled = tail.catch(() => undefined);
      this.onDemand = settled;
      await tail;
    } finally {
      this.demandPending -= 1;
    }
  }

  /** New products a tenant may have collected on demand per hour, in this process. */
  onDemandPerHour = 20;
  private readonly onDemandUse = new Map<string, number[]>();

  /** How many of `wanted` new products the tenant may still collect this hour (and counts them). */
  private takeOnDemandQuota(tenantId: string, wanted: number): number {
    const hourAgo = Date.now() - 60 * 60_000;
    const used = (this.onDemandUse.get(tenantId) ?? []).filter((at) => at > hourAgo);
    const allowed = Math.max(Math.min(wanted, this.onDemandPerHour - used.length), 0);
    for (let i = 0; i < allowed; i += 1) used.push(Date.now());
    this.onDemandUse.set(tenantId, used);
    return allowed;
  }

  /** Runs `fn` under the product's own lock; `wait` false gives up (returns false) when another holds it. */
  private async withProductLock(product: string, wait: boolean, fn: () => Promise<void>): Promise<boolean> {
    const key = `${NVD_FEED_TASK_NAME}:product:${product}`;
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      if (wait) await runner.query(`SELECT pg_advisory_lock(hashtext($1))`, [key]);
      else {
        const [{ locked }] = await runner.query(`SELECT pg_try_advisory_lock(hashtext($1)) AS locked`, [key]);
        if (!locked) return false;
      }
      try {
        await fn();
      } finally {
        await runner.query(`SELECT pg_advisory_unlock(hashtext($1))`, [key]).catch(() => undefined);
      }
      return true;
    } finally {
      await runner.release();
    }
  }

  private async collectNewNow(tenantId: string, products: string[], runtime: FeedRuntime): Promise<void> {
    const wanted = await this.neverCollected(products);
    // Already collected, by the call ahead in this queue or by an earlier one. The workspace is
    // still matched: it may have gained the product after that collection's match.
    if (wanted.length === 0) {
      this.noteRematch(tenantId, products);
      return;
    }
    const allowed = wanted.slice(0, this.takeOnDemandQuota(tenantId, wanted.length));
    const summary: FeedSummary = { products: allowed.length, requests: 0, cves: 0, failed_products: [], errors: [], tenants_matched: 0, rows_added: 0, rows_removed: 0 };
    const collected: string[] = [];
    // Open before the first request: a record read during the collection says the search is running,
    // and a throw cannot leave a product open (the finally drops the ones this call started).
    for (const product of allowed) this.demandOpen.add(product);
    try {
      for (const product of allowed) {
        // A feed turned off meanwhile asks the NVD nothing more; the products left stay never collected.
        if (!(await this.feedOn())) break;
        let serviceDown = false;
        let done = false;
        let failed = false;
        try {
          await this.withProductLock(product, true, async () => {
            // Collected by a run or by another request while this one waited.
            if ((await this.neverCollected([product])).length === 0) {
              done = true;
              return;
            }
            try {
              await this.collectProduct(product, runtime, summary);
              done = true;
            } catch (error: any) {
              failed = true;
              await this.recordFailure(product, error);
              serviceDown = serviceFailure(error);
              this.logger.warn(`[${NVD_FEED_TASK_NAME}] ${product} on demand: ${String(error?.message ?? error).slice(0, 300)}`);
            }
          });
        } catch (error: any) {
          failed = true;
          this.logger.warn(`[${NVD_FEED_TASK_NAME}] ${product} on demand: ${String(error?.message ?? error).slice(0, 300)}`);
        }
        // A failure is no longer "in progress": the record says the search could not be completed.
        // A success stays open until `noteRematch` (below) hands it to the follow-up match.
        if (failed || !done) this.demandOpen.delete(product);
        if (done) collected.push(product);
        if (serviceDown) break;
      }
      // The CVE just cached take the signals already downloaded before the rematch reads them.
      await this.applyKnownSignals();
      this.noteRematch(tenantId, collected);
    } finally {
      for (const product of allowed) this.demandOpen.delete(product);
    }
  }

  /** Remembers a workspace, and products whose first collection succeeded, for `flushRematch`. */
  private noteRematch(tenantId: string, products: string[]): void {
    const wanted = Array.from(new Set(products.map((p) => String(p).trim().toLowerCase()).filter(Boolean)));
    if (wanted.length === 0) return;
    this.rematchTenants.add(tenantId);
    for (const product of wanted) this.rematchProducts.add(product);
  }

  /**
   * Matches every workspace that asked for the products just collected, and every workspace that
   * carries one of them, each under its own context. One match for the whole queue: the products
   * collected one after another are all in the cache. No email (the rows are there before the next
   * scheduled run, and a product just added is a silent baseline anyway).
   */
  private async flushRematch(): Promise<void> {
    const products = Array.from(this.rematchProducts);
    const requesters = Array.from(this.rematchTenants);
    this.rematchProducts.clear();
    this.rematchTenants.clear();
    // Moved before the first await: a record read during the match still sees the products.
    for (const product of products) this.rematchActive.add(product);
    try {
      if (products.length === 0) return;
      let carriers: string[] = [];
      try {
        carriers = await this.tenantsCarrying(products);
      } catch (error: any) {
        this.logger.warn(`[${NVD_FEED_TASK_NAME}] workspaces carrying a product just collected: ${String(error?.message ?? error).slice(0, 300)}`);
      }
      const tenants = Array.from(new Set([...requesters, ...carriers])).sort();
      for (const tenantId of tenants) {
        try {
          await withTenant(this.dataSource, tenantId, (mg) => this.matcher.matchTenant(mg, tenantId));
        } catch (error: any) {
          this.logger.warn(`[${NVD_FEED_TASK_NAME}] matching of tenant ${tenantId} after a first collection: ${String(error?.message ?? error).slice(0, 300)}`);
        }
      }
    } finally {
      for (const product of products) this.rematchActive.delete(product);
    }
  }

  /** The workspaces in use that carry one of `products` (retired technologies included: their rows are revised). */
  private async tenantsCarrying(products: string[]): Promise<string[]> {
    const wanted = Array.from(new Set(products.map((p) => String(p).trim().toLowerCase()).filter(Boolean)));
    if (wanted.length === 0) return [];
    const carriers: string[] = [];
    for (const tenantId of await this.tenantIds()) {
      const rows: Array<{ ok: number }> = await withTenant(this.dataSource, tenantId, (mg) => mg.query(
        `SELECT 1 AS ok FROM technologies
          WHERE tenant_id = $1 AND EXISTS (SELECT 1 FROM unnest(cpe_products) AS p WHERE lower(p) = ANY($2::text[]))${everyKind('the feed follows all that is tracked')}
          LIMIT 1`,
        [tenantId, wanted],
      ));
      if (rows.length > 0) carriers.push(tenantId);
    }
    return carriers;
  }

  /**
   * The CVE just cached take the signals already downloaded, without a second fetch. The scheduled
   * run calls this after matching every tenant and before the mails, so a CVE only CVE.org put in
   * the cache is flagged before it is announced. A collection on demand still calls it before the
   * rematch. A failure does not fail the collection: the next signals run stamps them.
   */
  private async applyKnownSignals(): Promise<void> {
    try {
      await this.signals?.applyKnown();
    } catch (error: any) {
      this.logger.warn(`[${NVD_FEED_TASK_NAME}] known signals: ${String(error?.message ?? error).slice(0, 300)}`);
    }
  }

  /**
   * CVE already cached that entered the CISA KEV or the EU KEV (told by the signals task after its
   * run): their rows still to review and in the alerts are announced to the IT owners as "now
   * known to be exploited", once, in a vulnerability email (lead decision, lot K2a). The same
   * tenants as a run: active ones, email on. Returns the number of digests claimed.
   */
  async announceExploited(cveIds: string[]): Promise<number> {
    if (cveIds.length === 0) return 0;
    await this.recountPackages(await this.tenantIds());
    const notified = await this.notifiedTenantIds();
    let claimed = 0;
    for (const tenantId of await this.tenantIds()) {
      if (!notified.has(tenantId)) continue;
      try {
        const digests = await withTenant(this.dataSource, tenantId, (mg) => this.notifier.claimNowExploited(mg, tenantId, cveIds));
        claimed += digests.length;
        void this.notifier.send(tenantId, digests);
      } catch (error: any) {
        this.logger.warn(`[${NVD_FEED_TASK_NAME}] exploited CVE of tenant ${tenantId}: ${String(error?.message ?? error).slice(0, 300)}`);
      }
    }
    return claimed;
  }

  /** A product's failure, kept for the next run and for the technology's section. */
  private async recordFailure(product: string, error: any): Promise<void> {
    const message = String(error?.message ?? error).slice(0, 500);
    await this.dataSource.query(
      `INSERT INTO vulnerability_feed_products (product, last_attempt_at, last_error) VALUES ($1, now(), $2)
       ON CONFLICT (product) DO UPDATE SET last_attempt_at = now(), last_error = EXCLUDED.last_error`,
      [product, message],
    ).catch(() => undefined);
  }

  /** Fills the cache for every followed product; a product that fails is retried at the next run. */
  async collect(runtime: FeedRuntime = defaultRuntime()): Promise<FeedSummary> {
    const summary: FeedSummary = { products: 0, requests: 0, cves: 0, failed_products: [], errors: [], tenants_matched: 0, rows_added: 0, rows_removed: 0 };
    const followed = await this.followedProducts();
    // The products tried longest ago first, never tried first of all: a product that fails does not
    // keep the head of the list, and every product gets its turn when a run stops early.
    const attempts: Array<{ product: string; last_attempt_at: Date | null }> = followed.length
      ? await this.dataSource.query(`SELECT product, last_attempt_at FROM vulnerability_feed_products WHERE product = ANY($1::text[])`, [followed])
      : [];
    const lastAttempt = new Map(attempts.map((a) => [a.product, a.last_attempt_at ? new Date(a.last_attempt_at).getTime() : null]));
    const products = [...followed].sort((a, b) => {
      const x = lastAttempt.get(a) ?? null;
      const y = lastAttempt.get(b) ?? null;
      if (x !== y) return x === null ? -1 : y === null ? 1 : x - y;
      return a.localeCompare(b);
    });
    summary.products = products.length;
    // Never tried: in progress until its turn, whatever the previous run left.
    for (const product of products) if (!lastAttempt.has(product)) this.scheduledOpen.add(product);
    let failedInARow = 0;
    for (const product of products) {
      if (failedInARow >= 2) {
        // The NVD (or the mirror) is down: the remaining products wait for the next run instead of
        // spending their retries one after the other. Only failures of the service count here.
        summary.failed_products.push(product);
        this.scheduledOpen.delete(product);
        continue;
      }
      // Read before each product: a feed turned off during the pass asks the NVD nothing more.
      if (!(await this.feedOn())) {
        summary.turned_off = true;
        break;
      }
      try {
        // Open for the attempt: a product whose previous attempt failed stays "searching" while
        // this one runs, instead of the record saying the search could not be completed.
        this.scheduledOpen.add(product);
        // Under the product's lock: a collection on demand of the same product is not run twice.
        const done = await this.withProductLock(product, false, () => this.collectProduct(product, runtime, summary));
        if (!done) {
          this.scheduledOpen.delete(product); // being collected on demand right now
          continue;
        }
        failedInARow = 0;
      } catch (error: any) {
        this.scheduledOpen.delete(product);
        failedInARow = serviceFailure(error) ? failedInARow + 1 : 0;
        const message = String(error?.message ?? error).slice(0, 500);
        summary.failed_products.push(product);
        summary.errors.push(`${product}: ${message}`);
        await this.recordFailure(product, error);
      }
    }
    const skipped = summary.failed_products.length - summary.errors.length;
    if (skipped > 0) summary.errors.push(`Stopped after two products failed in a row: ${skipped} product(s) left for the next run`);
    return summary;
  }

  private async collectProduct(product: string, runtime: FeedRuntime, summary: FeedSummary): Promise<void> {
    const [state]: Array<{ last_success_at: Date | null }> = await this.dataSource.query(
      `SELECT last_success_at FROM vulnerability_feed_products WHERE product = $1`,
      [product],
    );
    const end = runtime.now();
    const markSuccess = (at: number) => this.dataSource.query(
      `INSERT INTO vulnerability_feed_products (product, last_success_at, last_attempt_at, last_error) VALUES ($1, $2, now(), NULL)
       ON CONFLICT (product) DO UPDATE SET last_success_at = EXCLUDED.last_success_at, last_attempt_at = now(), last_error = NULL`,
      [product, new Date(at)],
    );
    if (!state?.last_success_at) {
      // First pass of a product: all its CVE, whatever their age, by pages only.
      await this.collectWindow(product, null, null, runtime, summary);
      await this.markFirstRead(product);
      await markSuccess(end);
      return;
    }
    let start = Math.max(new Date(state.last_success_at).getTime() - OVERLAP_MS, end - 10 * 365 * DAY_MS);
    while (start < end) {
      const windowEnd = Math.min(start + NVD_MAX_WINDOW_MS, end);
      await this.collectWindow(product, new Date(start), new Date(windowEnd), runtime, summary);
      await markSuccess(windowEnd);
      start = windowEnd;
    }
  }

  /** The CVE of the product modified between `from` and `to`, or all of them (`null`), page by page. */
  private async collectWindow(product: string, from: Date | null, to: Date | null, runtime: FeedRuntime, summary: FeedSummary): Promise<void> {
    let startIndex = 0;
    for (;;) {
      const url = new URL(runtime.baseUrl);
      url.searchParams.set('virtualMatchString', `cpe:2.3:${product}:*:*:*:*:*:*:*:*`);
      if (from && to) {
        url.searchParams.set('lastModStartDate', from.toISOString());
        url.searchParams.set('lastModEndDate', to.toISOString());
      }
      url.searchParams.set('resultsPerPage', String(NVD_PAGE_SIZE));
      url.searchParams.set('startIndex', String(startIndex));
      const page = await this.request(url, runtime, summary);
      const items: any[] = Array.isArray(page?.vulnerabilities) ? page.vulnerabilities : [];
      const parsed = items.map((item) => parseNvdCve(item?.cve)).filter((c): c is ParsedCve => !!c);
      if (parsed.length > 0) {
        const raised = await this.dataSource.transaction((mg) => this.store(mg, parsed));
        this.keepRaised(raised);
        summary.cves += parsed.length;
      }
      const total = Number(page?.totalResults ?? 0);
      startIndex += items.length;
      if (items.length === 0 || !Number.isFinite(total) || startIndex >= total) return;
    }
  }

  /** One request, at the cadence, tried `ATTEMPTS` times on a network error, a refusal (403, 429) or a server error. */
  private async request(url: URL, runtime: FeedRuntime, summary: FeedSummary): Promise<any> {
    let lastError: unknown = null;
    const attempts = runtime.attempts ?? ATTEMPTS;
    // The key travels in a header that a followed redirect would carry to another origin.
    const fetchOnce = sameOriginRedirectFetch(runtime.fetch);
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const wait = this.lastRequestAt + runtime.spacingMs - runtime.now();
      if (wait > 0) await runtime.sleep(wait);
      this.lastRequestAt = runtime.now();
      summary.requests += 1;
      try {
        const response = await fetchOnce(url.toString(), {
          headers: { Accept: 'application/json', ...(runtime.apiKey ? { apiKey: runtime.apiKey } : {}) },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (isRedirectStatus(response.status)) {
          throw new HttpError(
            response.status,
            `NVD answered with a redirect (HTTP ${response.status}), which is not followed. `
              + 'Set NVD_API_BASE_URL to the address the NVD API is actually served on.',
          );
        }
        if (!response.ok) throw new HttpError(response.status);
        return await response.json();
      } catch (error) {
        lastError = error;
        if (!serviceFailure(error) || attempt === attempts) break;
        await runtime.sleep(runtime.retryDelayMs * attempt);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /**
   * Upserts the CVE of one page and replaces their criteria, in one transaction. Returns the CVE
   * already in the cache whose severity rose, with the severity before it: each workspace is told
   * of those that reach its own severity (lot T6b: announced once).
   * A row CVE.org wrote (`nvd_status` null) counts only when the CVE was published within
   * `ANNOUNCED_WITHIN_DAYS`. A row the NVD already wrote keeps the rule at any age.
   */
  async store(mg: EntityManager, cves: ParsedCve[]): Promise<RaisedCve[]> {
    // In cve_id order: the upsert locks its rows in the order the signals task locks them
    // (vulnerability-signals.service.ts, writeOrdered), so the two never deadlock.
    const unique = Array.from(new Map(cves.map((c) => [c.cve_id, c])).values())
      .sort((a, b) => (a.cve_id < b.cve_id ? -1 : a.cve_id > b.cve_id ? 1 : 0));
    // Every step of the statement reads the same snapshot: `old` holds the severities before the upsert.
    const raised: Array<{ cve_id: string; before: string | null }> = await mg.query(
      `WITH old AS (
         SELECT cve_id, severity, nvd_status, published_at FROM vulnerability_cves
          WHERE cve_id IN (SELECT i.cve_id FROM jsonb_to_recordset($1::jsonb) AS i(cve_id text))
       ), up AS (
       INSERT INTO vulnerability_cves AS c (cve_id, summary, cvss_score, severity, cvss_version, cvss_vector, published_at, last_modified_at, nvd_status, reference_urls, fetched_at)
       -- Signal columns (cisa_kev, eu_kev, epss, euvd_id and the rest) are omitted on purpose:
       -- a re-read from the NVD must keep what the signals task stored.
       SELECT i.cve_id, i.summary, i.cvss_score, i.severity, i.cvss_version, i.cvss_vector, i.published_at, i.last_modified_at, i.nvd_status,
              COALESCE(ARRAY(SELECT jsonb_array_elements_text(i.reference_urls)), '{}'), now()
         FROM jsonb_to_recordset($1::jsonb) AS i(
           cve_id text, summary text, cvss_score numeric, severity text, cvss_version text, cvss_vector text,
           published_at timestamptz, last_modified_at timestamptz, nvd_status text, reference_urls jsonb)
        ORDER BY i.cve_id
       ON CONFLICT (cve_id) DO UPDATE SET
         summary = EXCLUDED.summary, cvss_score = EXCLUDED.cvss_score, severity = EXCLUDED.severity,
         cvss_version = EXCLUDED.cvss_version, cvss_vector = EXCLUDED.cvss_vector, published_at = EXCLUDED.published_at,
         last_modified_at = EXCLUDED.last_modified_at, nvd_status = EXCLUDED.nvd_status,
         reference_urls = EXCLUDED.reference_urls, fetched_at = now()
       RETURNING c.cve_id, c.severity, c.published_at
       )
       SELECT up.cve_id, old.severity AS before FROM up JOIN old ON old.cve_id = up.cve_id
        WHERE ${severityRankSql('up.severity')} > ${severityRankSql('old.severity')}
          AND (old.nvd_status IS NOT NULL
               OR COALESCE(up.published_at, old.published_at) >= now() - make_interval(days => $2::int))`,
      [JSON.stringify(unique.map(({ matches: _matches, ...cve }) => ({
        ...cve,
        published_at: utc(cve.published_at),
        last_modified_at: utc(cve.last_modified_at),
      }))), ANNOUNCED_WITHIN_DAYS],
    );
    await mg.query(`DELETE FROM vulnerability_cve_matches WHERE cve_id = ANY($1::text[])`, [unique.map((c) => c.cve_id)]);
    const matches = unique.flatMap((c) => c.matches.map((m) => ({ cve_id: c.cve_id, ...m })));
    if (matches.length > 0) {
      await mg.query(
        `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, version_exact, version_start, start_including, version_end, end_including, vulnerable)
         SELECT cve_id, product, criteria, version_exact, version_start, start_including, version_end, end_including, vulnerable
           FROM jsonb_to_recordset($1::jsonb) AS m(
             cve_id text, product text, criteria text, version_exact text, version_start text, start_including boolean,
             version_end text, end_including boolean, vulnerable boolean)`,
        [JSON.stringify(matches)],
      );
    }
    return raised.map((r) => ({ cveId: r.cve_id, before: r.before }));
  }
}
