import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import { AssetClusterTextAuthIndexGrantLock1856940000000 } from '../1856940000000-asset-cluster-text-auth-index-grant-lock';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { asset } from '../../technologies/__tests__/technologies.fixtures';

// Migration 1856940000000 against a real database, in a transaction that is rolled back: the cluster
// text left on an asset goes to its notes, tenant by tenant, and the column goes; the purge of the
// sign-in events has its index; the sync of the limited access policies locks the tables of its
// policies, and no other, before its first GRANT; a contract linked to a CAPEX line refreshes its
// entry. The functions keep everything else. Played down, up, up again, down.

const migration = new AssetClusterTextAuthIndexGrantLock1856940000000();

const PAST = '2020-01-01 00:00:00+00';
const FUNCTIONS = ['public.search_index_refresh_assets(uuid,uuid[])', 'public.data_access_sync_policies()', 'public.search_index_sync_link_contract_spend_items()'];

async function definitions(runner: QueryRunner): Promise<string[]> {
  const rows: Array<{ body: string }> = await runner.query(
    `SELECT pg_get_functiondef(to_regprocedure(s)) AS body FROM unnest($1::text[]) WITH ORDINALITY u(s, n) ORDER BY n`, [FUNCTIONS],
  );
  return rows.map((row) => row.body);
}

async function present(runner: QueryRunner): Promise<{ column: boolean; index: string | null; dated: string | null }> {
  const [row] = await runner.query(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'assets' AND column_name = 'cluster') AS column,
            (SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_audit_log_auth_retention') AS index,
            (SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = 'public.assets'::regclass AND tgname = 'assets_updated_at' AND tgenabled = 'O') AS dated`,
  );
  return row;
}

/** Plays a step, and returns the lines it logs. */
async function play(runner: QueryRunner, step: 'up' | 'down'): Promise<string[]> {
  await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    await migration[step](runner);
  } finally {
    console.log = original;
  }
  const [setting] = await runner.query(`SELECT current_setting('app.current_tenant', true) AS value`);
  assert.equal(setting.value, '', `${step}(): the tenant setting is put back`);
  return lines;
}

async function notesOf(runner: QueryRunner, tenantId: string): Promise<Record<string, string | null>> {
  await setTenant(runner, tenantId);
  const rows: Array<{ name: string; notes: string | null }> = await runner.query(`SELECT name, notes FROM assets WHERE tenant_id = $1`, [tenantId]);
  return Object.fromEntries(rows.map((row) => [row.name, row.notes]));
}

/** The assets of the tenant whose search entry holds the word. */
async function found(runner: QueryRunner, tenantId: string, word: string): Promise<string[]> {
  await setTenant(runner, tenantId);
  const rows: Array<{ label: string }> = await runner.query(
    `SELECT label FROM search_index
      WHERE tenant_id = $1 AND entity_type = 'assets' AND search_vector @@ (plainto_tsquery('kanap_fr', $2) || plainto_tsquery('kanap_en', $2))
      ORDER BY label`,
    [tenantId, word],
  );
  return rows.map((row) => row.label);
}

async function testMigration() {
  await inRolledBackTransaction(async (runner) => {
    const migrated = { state: await present(runner), functions: await definitions(runner) };
    assert.equal(migrated.state.column, false);
    assert.match(String(migrated.state.index), /ON public\.audit_log USING btree \(tenant_id, created_at\) WHERE \(table_name = 'auth'::text\)$/);
    assert.ok(migrated.state.dated && !/\bold\.cluster\b/i.test(migrated.state.dated), 'the date trigger no longer compares the column');

    // The database of before.
    await play(runner, 'down');
    const before = { state: await present(runner), functions: await definitions(runner) };
    assert.equal(before.state.column, true);
    assert.equal(before.state.index, null);
    assert.match(String(before.state.dated), /\bold\.cluster\b/i);

    const first = await seedTenant(runner, 'act-a');
    const second = await seedTenant(runner, 'act-b');
    const seed = async (tenantId: string, name: string, cluster: string | null, notes: string | null) => {
      await setTenant(runner, tenantId);
      const id = await asset(runner, tenantId, name);
      await runner.query(`UPDATE assets SET cluster = $3, notes = $4 WHERE tenant_id = $1 AND id = $2`, [tenantId, id, cluster, notes]);
      await runner.query(`UPDATE assets SET updated_at = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, id, PAST]);
    };
    await seed(first, 'with-notes', ' ESXLYON, dup ', 'Rack 4\n');
    await seed(first, 'without-notes', 'ESXLYON', null);
    await seed(first, 'separators', ' , ', 'Kept as it is\n');
    await seed(first, 'no-text', null, 'Untouched');
    await seed(second, 'elsewhere', 'ESXPARIS', '  ');
    assert.deepEqual(await found(runner, first, 'ESXLYON'), ['with-notes', 'without-notes'], 'before: found by the text');

    const lines = await play(runner, 'up');
    assert.ok(lines.some((line) => line.includes(first) && line.includes(': 2 cluster text(s)')), lines.join('\n'));
    assert.ok(lines.some((line) => line.includes(second) && line.includes(': 1 cluster text(s)')), lines.join('\n'));
    assert.deepEqual(await notesOf(runner, first), {
      'with-notes': 'Rack 4\n\nCluster: ESXLYON, dup',
      'without-notes': 'Cluster: ESXLYON',
      separators: 'Kept as it is\n',
      'no-text': 'Untouched',
    });
    assert.deepEqual(await notesOf(runner, second), { elsewhere: 'Cluster: ESXPARIS' });
    assert.deepEqual(await found(runner, first, 'ESXLYON'), ['with-notes', 'without-notes'], 'after: still found by the text');
    assert.deepEqual(await found(runner, second, 'ESXPARIS'), ['elsewhere']);
    for (const tenantId of [first, second]) {
      await setTenant(runner, tenantId);
      const [{ moved }] = await runner.query(
        `SELECT (SELECT count(*) FROM assets WHERE tenant_id = $1 AND updated_at <> $2)::int
              + (SELECT count(*) FROM search_index WHERE tenant_id = $1 AND entity_type = 'assets' AND source_updated_at <> $2)::int AS moved`,
        [tenantId, PAST],
      );
      assert.equal(moved, 0, 'no asset changes date');
    }
    const [security] = await runner.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = 'public.assets'::regclass`);
    assert.deepEqual(security, { enabled: true, forced: true });
    assert.deepEqual(await present(runner), migrated.state);
    assert.deepEqual(await definitions(runner), migrated.functions, 'the functions of the migrated database, byte for byte');

    // A second run changes nothing; a change of an asset still dates it.
    assert.deepEqual(await play(runner, 'up'), []);
    assert.deepEqual(await present(runner), migrated.state);
    assert.deepEqual(await definitions(runner), migrated.functions);
    await setTenant(runner, first);
    await runner.query(`UPDATE assets SET notes = 'Changed' WHERE tenant_id = $1 AND name = 'no-text'`, [first]);
    const [dated] = await runner.query(`SELECT updated_at = now() AS now FROM assets WHERE tenant_id = $1 AND name = 'no-text'`, [first]);
    assert.equal(dated.now, true);

    // Undone: the column comes back empty, the notes keep the text.
    await play(runner, 'down');
    assert.deepEqual(await present(runner), before.state);
    assert.deepEqual(await definitions(runner), before.functions);
    assert.equal((await notesOf(runner, first))['without-notes'], 'Cluster: ESXLYON');
  });
}

async function testUnexpectedFunction() {
  await inRolledBackTransaction(async (runner) => {
    await play(runner, 'down');
    const [, sync] = await definitions(runner);
    await runner.query(sync.replace('FOR r IN SELECT t.relname, t.is_sequence FROM', 'FOR r IN SELECT t.is_sequence, t.relname FROM'));
    await assert.rejects(play(runner, 'up'), /data_access_sync_policies\(\) is not the expected one: nothing was changed/);
  });
}

async function testFunctionsOtherwiseUnchanged() {
  await inRolledBackTransaction(async (runner) => {
    const [assets, sync, link] = await definitions(runner);
    await play(runner, 'down');
    const [assetsBefore, syncBefore, linkBefore] = await definitions(runner);
    assert.equal(link, linkBefore.replaceAll('search_index_refresh_spend_items(', `search_index_refresh_budget_lines('opex', `));
    assert.equal(assets, assetsBefore.replace('a.domain, a.cluster, a.region', 'a.domain, a.region'));
    assert.match(assets, /SECURITY DEFINER/);
    assert.match(assets, /SET search_path TO/);
    const added = sync.split('\n').filter((line) => !syncBefore.split('\n').includes(line));
    assert.match(added.join('\n'), /LOCK TABLE public\.%I IN SHARE UPDATE EXCLUSIVE MODE/);
    assert.equal(sync.split('\n').length - syncBefore.split('\n').length, 12, 'the loop of the locks and its comment');
    assert.ok(sync.indexOf('IN SHARE UPDATE EXCLUSIVE MODE') < sync.indexOf('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I'));
  });
}

/** The tables the sync locks: those of the policies, expected or present, and no other. */
async function testLockedTables() {
  await inRolledBackTransaction(async (runner) => {
    const [{ present: installed }] = await runner.query(`SELECT to_regrole('kanap_data_limited') IS NOT NULL AS present`);
    if (!installed) {
      if (process.env.CI) assert.fail('CI installs kanap_data_limited before the migrations');
      console.log('  skip - kanap_data_limited not installed');
      return;
    }
    // A policy of the role that is no longer expected: the sync drops it, so it needs its table.
    await runner.query('CREATE POLICY zz_former ON currencies AS RESTRICTIVE FOR SELECT TO kanap_data_limited USING (true)');
    const expected: Array<{ name: string }> = await runner.query(
      `SELECT DISTINCT table_name::text AS name FROM data_access_expected_policies() UNION SELECT 'currencies' ORDER BY 1`,
    );
    await runner.query('SELECT data_access_sync_policies()');
    const locked: Array<{ name: string }> = await runner.query(
      `SELECT DISTINCT relation::regclass::text AS name FROM pg_locks
        WHERE pid = pg_backend_pid() AND mode = 'ShareUpdateExclusiveLock' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
        ORDER BY 1`,
    );
    assert.deepEqual(locked.map((row) => row.name).sort(), expected.map((row) => row.name).sort());
  });
}

runSpecs('asset-cluster-text-auth-index-grant-lock.integration.spec.ts', [
  ['down, up, up again, down: the text left goes to the notes, the column goes, the index is there', testMigration],
  ['the functions keep everything else', testFunctionsOtherwiseUnchanged],
  ['a function that is not the expected one stops the migration', testUnexpectedFunction],
  ['the sync locks the tables of the policies, no other', testLockedTables],
]);
