import { EntityManager } from 'typeorm';
import { Features } from '../config/features';
import { cveListEnabled } from '../vulnerabilities/cve-list-feed.service';
import { distributionReadings, linuxPackagesOn, type DistributionReading } from '../vulnerabilities/linux-packages/linux-advisories-feed.service';
import { sourceWarning } from '../vulnerabilities/vulnerability-source-state';
import { KADRATIS_SOURCE, kadratisFeedOn, kadratisFeedShipped, kadratisGeneratedAt } from '../vulnerabilities/vendor-fixes';

/** The task of each feed in Scheduled tasks. The CVE.org list has none of its own: it runs in the vulnerability feed's. */
export const FEED_TASKS = { vulnerabilities: 'vulnerability-feed', technology_catalog: 'technology-catalog' } as const;

/**
 * The state of one feed's reading, as the External feeds page shows it beside its switch: the last
 * read that succeeded, the last one that failed when it is newer, with its cause, whether a run is
 * going on, and whether its scheduled task is enabled (disabled, only the reads on demand run).
 */
export type FeedReadState = {
  last_success_at: Date | null;
  last_failure_at: Date | null;
  last_error: string | null;
  running: boolean;
  task_enabled: boolean;
  /** A vulnerability source that is on and whose data is too old, by the rule of the vulnerabilities page (`sourceWarning`). */
  stale?: boolean;
};

/** The Kadratis advisories feed: the date its file was written. The reads can succeed on an old file, when what writes it has stopped. */
export type KadratisReadState = FeedReadState & { generated_at: string | null };

export type FeedReadStates = {
  vulnerabilities: FeedReadState;
  cve_list: FeedReadState;
  /** Absent while this version ships no key to check the feed: the source does not exist then. */
  kadratis?: KadratisReadState;
  /** The Linux distributions whose advisories were read: those of at least one server whose packages are known. None while they are turned off. */
  distributions: Array<Pick<FeedReadState, 'last_success_at' | 'last_failure_at' | 'last_error' | 'stale'> & Pick<DistributionReading, 'source' | 'undated'>>;
  technology_catalog: FeedReadState;
};

type Attempt = { last_success_at: Date | null; last_attempt_at: Date | null; last_error: string | null; cursor?: unknown };

/** A failure kept from an attempt newer than the last success (none yet counts as newer). */
function failure(row: Attempt | undefined): Pick<FeedReadState, 'last_failure_at' | 'last_error'> {
  if (!row?.last_error || !row.last_attempt_at) return { last_failure_at: null, last_error: null };
  if (row.last_success_at && new Date(row.last_attempt_at).getTime() <= new Date(row.last_success_at).getTime()) {
    return { last_failure_at: null, last_error: null };
  }
  return { last_failure_at: row.last_attempt_at, last_error: row.last_error };
}

/**
 * Reads the state of the feeds from the platform tables (no tenant data): the NVD, CVE.org and Kadratis
 * passes (`vulnerability_feed_sources`), the products of the living catalog
 * (`technology_catalog_products`: the latest success of any product, and the latest product whose
 * last attempt failed), and the scheduled tasks (`scheduled_tasks`). A task whose run started over an hour
 * ago no longer counts as running (the scheduler marks such a run failed).
 */
export async function feedReadStates(manager: Pick<EntityManager, 'query'>): Promise<FeedReadStates> {
  const sources: Array<Attempt & { source: string }> = await manager.query(
    `SELECT source, last_success_at, last_attempt_at, last_error, cursor FROM vulnerability_feed_sources WHERE source = ANY($1::text[])`,
    [['nvd', 'cve_org', KADRATIS_SOURCE]],
  );
  const [catalog]: Array<{ last_success_at: Date | null }> = await manager.query(
    `SELECT max(last_success_at) AS last_success_at FROM technology_catalog_products`,
  );
  const [catalogFailure]: Array<Attempt & { catalog_key: string }> = await manager.query(
    `SELECT catalog_key, last_success_at, last_attempt_at, last_error FROM technology_catalog_products
      WHERE last_error IS NOT NULL ORDER BY last_attempt_at DESC NULLS LAST, catalog_key LIMIT 1`,
  );
  const tasks: Array<{ name: string; enabled: boolean; running: boolean }> = await manager.query(
    `SELECT name, enabled, (last_status = 'running' AND last_run_at > now() - interval '1 hour') AS running
       FROM scheduled_tasks WHERE name = ANY($1::text[])`,
    [Object.values(FEED_TASKS)],
  );
  const task = (name: string) => tasks.find((row) => row.name === name);
  // A task without a row yet (the API has not registered it) counts as enabled: that is its default.
  const taskState = (name: string) => ({ running: task(name)?.running === true, task_enabled: task(name)?.enabled !== false });
  const generatedAt = kadratisGeneratedAt(sources.find((row) => row.source === KADRATIS_SOURCE)?.cursor);
  const staleOf = (name: string, last_success_at: Date | null) => ({
    stale: sourceWarning({
      source: name, last_success_at,
      enabled: name === 'cve_org' ? cveListEnabled() : name === KADRATIS_SOURCE ? kadratisFeedOn() : Features.VULNERABILITY_FEED_ENABLED,
      ...(name === KADRATIS_SOURCE ? { generated_at: generatedAt } : {}),
    })?.state === 'stale',
  });
  const source = (name: string): FeedReadState => {
    const row = sources.find((r) => r.source === name);
    const last_success_at = row?.last_success_at ?? null;
    return { last_success_at, ...failure(row), ...taskState(FEED_TASKS.vulnerabilities), ...staleOf(name, last_success_at) };
  };
  const catalogSuccess = catalog?.last_success_at ?? null;
  // A product keeps its error until it is read again: the latest of them is the catalog's last failure.
  const catalogFailed = failure(catalogFailure);
  return {
    vulnerabilities: source('nvd'),
    cve_list: source('cve_org'),
    ...(kadratisFeedShipped() ? { kadratis: { ...source(KADRATIS_SOURCE), generated_at: generatedAt } } : {}),
    distributions: (linuxPackagesOn() ? await distributionReadings(manager) : []).map((row) => ({ source: row.source, last_success_at: row.last_success_at, undated: row.undated, ...failure(row), ...staleOf(row.source, row.last_success_at) })),
    technology_catalog: {
      last_success_at: catalogSuccess,
      ...catalogFailed,
      ...(catalogFailed.last_error ? { last_error: `${catalogFailure!.catalog_key}: ${catalogFailed.last_error}` } : {}),
      ...taskState(FEED_TASKS.technology_catalog),
    },
  };
}
