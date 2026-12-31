import { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger } from '../common/updated-at-trigger';

const LOG = '[Migration] AssetClusterTextAuthIndexGrantLock:';

const AUTH_INDEX = 'idx_audit_log_auth_retention';

const REFRESH_ASSETS = 'search_index_refresh_assets(uuid,uuid[])';
const VECTOR_WITH_CLUSTER = 'a.domain, a.cluster, a.region';
const VECTOR_WITHOUT_CLUSTER = 'a.domain, a.region';

const SYNC_POLICIES = 'data_access_sync_policies()';
const GRANT_LOOP = `      FOR r IN SELECT t.relname, t.is_sequence FROM data_access_grant_targets() t LOOP\n`;
const POLICY_LOCKS_THEN_GRANT_LOOP = `      -- An ANALYZE holds its table while it waits for the pg_class row a GRANT has written, and the
      -- policies below wait for that table: the tables of the policies locked before any GRANT, one
      -- of the two waits, never both. The other tables are granted on, never locked.
      FOR r IN
        SELECT c.relname FROM pg_class c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
          AND (c.relname IN (SELECT e.table_name FROM data_access_expected_policies() e)
            OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND v_role = ANY (p.polroles)))
        ORDER BY c.relname
      LOOP
        EXECUTE format('LOCK TABLE public.%I IN SHARE UPDATE EXCLUSIVE MODE', r.relname);
      END LOOP;
${GRANT_LOOP}`;

const LINKED_CONTRACT = 'search_index_sync_link_contract_spend_items()';
/** The refresh of the OPEX entries, and the one of both natures, for the line a link leaves and the one it names. */
const LINE_REFRESHES = ['OLD', 'NEW'].map((row) => ({
  opex: `search_index_refresh_spend_items(${row}.tenant_id,`,
  both: `search_index_refresh_budget_lines('opex', ${row}.tenant_id,`,
}));

/**
 * - `assets.cluster`, the former text of the clusters of an asset, goes: 1855000000000 turned it into
 *   memberships (`asset_cluster_members`), the only thing read since. That migration left the text of
 *   an asset with a name it could not match: such a text goes to the end of the asset's notes, a line
 *   "Cluster: ...", where a person reads it and the search still finds it. The dates of the assets
 *   do not move. A text that could not be kept stops the migration.
 * - The purge of the sign-in events (`cleanup/auth-event-retention.service.ts`) gets its index. Plain
 *   CREATE INDEX, as the pending migrations share one transaction: the audit log takes no write
 *   meanwhile (it is read once, whatever the number of sign-in events).
 * - `data_access_sync_policies()` locks the tables of its policies before its first GRANT: it used
 *   to write a table's `pg_class` row, then wait for the lock an ANALYZE (autovacuum) held while
 *   waiting for that row. The lock is the one ANALYZE takes: it blocks neither the reads nor the
 *   writes. The other tables are not locked: a VACUUM or an index build there does not hold the sync.
 * - A contract linked to a CAPEX line, or unlinked from it, writes the search entry of the line at
 *   once, as for an OPEX line: the trigger refreshed the OPEX entries alone, and the name of the
 *   contract waited for the refresh of the night to come or to go.
 *
 * The functions are read back and patched: nothing else of them changes. Idempotent. down() puts
 * back the column (empty: its last texts stay in the notes), the functions, and drops the index.
 */
export class AssetClusterTextAuthIndexGrantLock1856940000000 implements MigrationInterface {
  name = 'AssetClusterTextAuthIndexGrantLock1856940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await patchFunction(queryRunner, REFRESH_ASSETS, VECTOR_WITH_CLUSTER, VECTOR_WITHOUT_CLUSTER);
    if (await hasClusterText(queryRunner)) {
      await dropUpdatedAtTriggers(queryRunner, ['assets']);
      await keepTextsInNotes(queryRunner);
      await queryRunner.query('ALTER TABLE assets DROP COLUMN cluster');
      await syncUpdatedAtTrigger(queryRunner, 'assets');
    }
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ${AUTH_INDEX} ON audit_log (tenant_id, created_at) WHERE table_name = 'auth'`);
    await patchFunction(queryRunner, SYNC_POLICIES, GRANT_LOOP, POLICY_LOCKS_THEN_GRANT_LOOP);
    for (const { opex, both } of LINE_REFRESHES) await patchFunction(queryRunner, LINKED_CONTRACT, opex, both);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { opex, both } of LINE_REFRESHES) await patchFunction(queryRunner, LINKED_CONTRACT, both, opex);
    await patchFunction(queryRunner, SYNC_POLICIES, POLICY_LOCKS_THEN_GRANT_LOOP, GRANT_LOOP);
    await queryRunner.query(`DROP INDEX IF EXISTS ${AUTH_INDEX}`);
    await queryRunner.query('ALTER TABLE assets ADD COLUMN IF NOT EXISTS cluster text');
    await syncUpdatedAtTrigger(queryRunner, 'assets');
    await patchFunction(queryRunner, REFRESH_ASSETS, VECTOR_WITHOUT_CLUSTER, VECTOR_WITH_CLUSTER);
  }
}

async function hasClusterText(queryRunner: QueryRunner): Promise<boolean> {
  const rows = await queryRunner.query(
    `SELECT 1 FROM pg_attribute WHERE attrelid = 'public.assets'::regclass AND attname = 'cluster' AND NOT attisdropped`,
  );
  return rows.length > 0;
}

/** A text of separators and spaces alone names nothing. */
const NAMES_A_CLUSTER = `cluster ~ '[^,[:space:]]'`;

/** Tenant by tenant: the update writes the asset's search entry, under row level security as well. */
async function keepTextsInNotes(queryRunner: QueryRunner): Promise<void> {
  const tenants: Array<{ id: string; slug: string; texts: number }> = await withRlsDisabled(queryRunner, ['assets'], () => queryRunner.query(
    `SELECT t.id, t.slug::text AS slug, count(*)::int AS texts
       FROM assets a JOIN tenants t ON t.id = a.tenant_id
      WHERE a.${NAMES_A_CLUSTER}
      GROUP BY t.id, t.slug ORDER BY t.id`,
  ));
  if (tenants.length === 0) {
    console.log(`${LOG} no cluster text left on an asset`);
    return;
  }
  const [{ tenant: previous }] = await queryRunner.query(`SELECT current_setting('app.current_tenant', true) AS tenant`);
  for (const tenant of tenants) {
    await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
    const [{ kept }]: Array<{ kept: number }> = await queryRunner.query(
      `WITH kept AS (
         UPDATE assets SET notes = concat_ws(E'\\n\\n', NULLIF(rtrim(notes, E' \\t\\r\\n'), ''), 'Cluster: ' || btrim(cluster)), cluster = NULL
          WHERE tenant_id = $1 AND ${NAMES_A_CLUSTER}
         RETURNING 1
       )
       SELECT count(*)::int AS kept FROM kept`,
      [tenant.id],
    );
    if (kept !== tenant.texts) {
      throw new Error(`${LOG} tenant ${tenant.slug} (${tenant.id}): ${tenant.texts} cluster text(s) to keep, ${kept} written in the notes: nothing was removed`);
    }
    console.log(`${LOG} tenant ${tenant.slug} (${tenant.id}): ${kept} cluster text(s) without a matching cluster moved to the notes of their asset`);
  }
  await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [previous ?? '']);
}

/** Replaces `from` by `to`, found once in the deployed function, whose mode and search path stay. */
async function patchFunction(queryRunner: QueryRunner, signature: string, from: string, to: string): Promise<void> {
  const [{ body }]: Array<{ body: string | null }> = await queryRunner.query(
    `SELECT pg_get_functiondef(to_regprocedure($1)) AS body`,
    [`public.${signature}`],
  );
  if (!body) throw new Error(`${LOG} ${signature} is missing`);
  // The head of the loop is in both of its forms: the longer one says which.
  const done = to.includes(from) ? body.includes(to) : !body.includes(from) && body.includes(to);
  if (done) return;
  if (body.split(from).length !== 2) throw new Error(`${LOG} ${signature} is not the expected one: nothing was changed`);
  await queryRunner.query(body.replace(from, () => to));
}
