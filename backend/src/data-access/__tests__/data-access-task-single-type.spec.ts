// @database-spec
// @exclusive-db-spec: redefines the data-access functions and policies inside a rolled-back transaction
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import { DataAccessReferences1854800000000 } from '../../migrations/1854800000000-data-access-references';
import { DataAccessEditByCentre1856250000000 } from '../../migrations/1856250000000-data-access-edit-by-centre';
import { TaskBudgetLineSingleType1856480000000 } from '../../migrations/1856480000000-task-budget-line-single-type';
import { APP_URL, LIMITED_ROLE, PgClient, connect, lockOwnTables, roleExists } from './data-access-test-helpers';

/**
 * Migration 1856480000000 (a task of a budget line carries `spend_item` for both natures), on the
 * migrated database, inside a transaction always rolled back, as the application role:
 * - down() puts the database of before back; two tenants then hold tasks of both labels, a task
 *   labelled `spend_item` on a CAPEX line and one labelled `capex_item` on an OPEX line. The bodies
 *   down() writes are those of the previous migrations: 1856250000000 and 1854800000000, run again,
 *   leave five of the nine unchanged (the four others were last written by migrations that cannot
 *   be run again, 1853960000000, 1854500000000, 1855400000000);
 * - the nine bodies up() writes are, byte for byte, those the first version of this migration
 *   produced by replacing text in the bodies of before (`TEXT_PATCHES`, kept here as the oracle);
 * - up(): the tasks of each tenant relabelled under its own context (counts per tenant in the log,
 *   the contradicting labels counted), `updated_at` and the search entries' dates kept, the line's
 *   name indexed for the tasks of CAPEX lines; no function and no policy names `capex_item`;
 *   `data_access_reference('task_nature', ...)` gives the line's nature;
 * - a second up() changes no function, recreates no policy and relabels nothing;
 *
 * The state of before comes from down(): every spec runs on one database migrated to the last
 * migration, and the four functions named above have no other source of their previous body.
 * - up() leaves a check on `tasks` that refuses `capex_item` (23514); down() drops it first;
 * - down() labels `capex_item` again the tasks of CAPEX lines, dates kept; up() again.
 */

const MIGRATION_NAME = 'TaskBudgetLineSingleType1856480000000';
const PAST = '2020-01-02T03:04:05.123456Z';
const NAMES_FORMER = `capex_item(?![s_a-z])`;
/**
 * The first version of this migration replaced text in the deployed bodies. Kept as the oracle of the
 * complete definitions that replaced it: each replacement is expected exactly `count` times.
 */
type Replacement = { from: string; to: string; count: number };
const SCOPED_TYPES: Replacement = { from: `('spend_item', 'capex_item', 'contract')`, to: `('spend_item', 'contract')`, count: 0 };
const LINE_TYPES: Replacement = { from: `('spend_item', 'capex_item')`, to: `('spend_item')`, count: 0 };
const types = (scoped: number, line: number): Replacement[] => [
  ...(scoped > 0 ? [{ ...SCOPED_TYPES, count: scoped }] : []),
  { ...LINE_TYPES, count: line },
];
const REL_CT_JOIN = `LEFT JOIN contracts rel_ct ON rel_ct.id = t.related_object_id AND t.related_object_type = 'contract' AND rel_ct.tenant_id = t.tenant_id`;
const REL_CX_JOIN = `LEFT JOIN spend_items rel_cx ON rel_cx.id = t.related_object_id AND t.related_object_type = 'capex_item' AND rel_cx.tenant_id = t.tenant_id AND rel_cx.nature = 'capex'`;
const TEXT_PATCHES: Record<string, Replacement[]> = {
  'search_index_refresh_tasks(uuid,uuid[])': [
    { from: ` AND rel_si.tenant_id = t.tenant_id AND rel_si.nature = 'opex'`, to: ` AND rel_si.tenant_id = t.tenant_id`, count: 1 },
    { from: `rel_ct.name, rel_cx.product_name, `, to: `rel_ct.name, `, count: 1 },
    { from: `${REL_CT_JOIN}\n     ${REL_CX_JOIN}`, to: REL_CT_JOIN, count: 1 },
  ],
  'data_access_task_visible(uuid)': types(1, 1),
  'data_access_task_modifiable(uuid)': types(1, 1),
  'data_access_searchable_task_ids()': types(1, 1),
  'data_access_can_read(uuid,text,uuid)': types(1, 1),
  'data_access_tasks_placement()': types(0, 1),
  'data_access_reference(text,uuid)': [
    { from: `p_type NOT IN ('task', 'line_predecessor', 'line_successor')`, to: `p_type NOT IN ('task', 'task_nature', 'line_predecessor', 'line_successor')`, count: 1 },
    { from: `IF p_type = 'task' THEN`, to: `IF p_type IN ('task', 'task_nature') THEN`, count: 1 },
    { from: `IF v_type IN ('spend_item', 'capex_item') THEN`, to: `IF v_type = 'spend_item' THEN`, count: 1 },
    {
      from: `SELECT 'BL-' || i.item_number INTO v_reference`,
      to: `SELECT CASE WHEN p_type = 'task_nature' THEN i.nature ELSE 'BL-' || i.item_number END INTO v_reference`,
      count: 1,
    },
  ],
  'data_access_expected_policies()': types(4, 4),
  'data_access_sync_policies()': types(4, 4),
};

/** The definitions of the nine functions, by signature (pg_get_functiondef: body, mode, search path). */
async function definitions(client: PgClient): Promise<Record<string, string>> {
  const rows = (await client.query(
    `SELECT s AS signature, pg_get_functiondef(to_regprocedure(s)) AS body FROM unnest($1::text[]) s ORDER BY 1`,
    [Object.keys(TEXT_PATCHES)],
  )).rows;
  return Object.fromEntries(rows.map((row: any) => [row.signature, row.body]));
}

/** The definitions the text patches give from `bodies` (`reverse`: from the patched ones back). */
function textPatched(bodies: Record<string, string>, reverse: boolean): Record<string, string> {
  return Object.fromEntries(Object.entries(bodies).map(([signature, body]) => {
    let next = body;
    for (const { from, to, count } of TEXT_PATCHES[signature]) {
      const [source, target] = reverse ? [to, from] : [from, to];
      assert.equal(next.split(source).length - 1, count, `oracle: ${signature} holds ${JSON.stringify(source)} ${count} time(s)`);
      next = next.split(source).join(target);
    }
    return [signature, next];
  }));
}

const FUNCTIONS = [
  'search_index_refresh_tasks', 'data_access_can_read', 'data_access_expected_policies', 'data_access_tasks_placement',
  'data_access_sync_policies', 'data_access_task_visible', 'data_access_task_modifiable', 'data_access_searchable_task_ids',
  'data_access_reference',
];

function runnerOf(client: PgClient): QueryRunner {
  return { query: async (sql: string, params?: unknown[]) => (await client.query(sql, params)).rows } as unknown as QueryRunner;
}

/** Runs `fn` and returns the lines it logged. */
async function logged(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    await fn();
  } finally {
    console.log = original;
  }
  return lines;
}

type Tenant = { id: string; slug: string; word: string; tasks: Record<string, string> };

/** A tenant with an OPEX and a CAPEX line and tasks of every label; the dates are in the past. */
async function seedTenant(client: PgClient, kinds: Array<[string, 'spend_item' | 'capex_item' | null, 'opex' | 'capex' | null]>): Promise<Tenant> {
  const q = async (sql: string, params?: unknown[]): Promise<any[]> => (await client.query(sql, params)).rows;
  const id = randomUUID();
  const tag = id.slice(0, 8);
  const slug = `single-type-${tag}`;
  const word = `Quokka${tag.replace(/[^a-z]/g, '')}x`;
  await q(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [id, slug, slug],
  );
  await q(`SELECT set_config('app.current_tenant', $1, true)`, [id]);
  const line = async (nature: 'opex' | 'capex', n: number) => (await q(
    `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number)
     VALUES ($1, $2, $3, 'EUR', '2026-01-01', $4) RETURNING id`,
    [nature, id, `${nature} line ${word}`, n],
  ))[0].id as string;
  const lines = { opex: await line('opex', 1), capex: await line('capex', 2) };
  const tasks: Record<string, string> = {};
  let n = 0;
  for (const [label, type, nature] of kinds) {
    n += 1;
    tasks[label] = (await q(
      `INSERT INTO tasks (tenant_id, title, item_number, related_object_type, related_object_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
      [id, `Task ${label}`, n, type, nature ? lines[nature] : null, PAST],
    ))[0].id as string;
  }
  return { id, slug, word, tasks };
}

async function tasksOf(client: PgClient, tenant: Tenant): Promise<Record<string, { type: string | null; updated: string; source: string | null; indexed: boolean }>> {
  await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
  const rows = (await client.query(
    `SELECT t.title, t.related_object_type AS type, to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated,
            to_char(s.source_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS source,
            coalesce(s.search_vector @@ to_tsquery('kanap_en', lower($2)), false) AS indexed
       FROM tasks t
       LEFT JOIN search_index s ON s.tenant_id = t.tenant_id AND s.entity_type = 'tasks' AND s.entity_id = t.id
      WHERE t.tenant_id = $1`,
    [tenant.id, tenant.word],
  )).rows;
  return Object.fromEntries(rows.map((row: any) => [row.title.replace('Task ', ''), { type: row.type, updated: row.updated, source: row.source, indexed: row.indexed }]));
}

async function catalogue(client: PgClient): Promise<{ functions: string[]; policies: string[] }> {
  const functions = (await client.query(
    `SELECT p.proname AS name FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND pg_get_functiondef(p.oid) ~ $1 ORDER BY 1`,
    [NAMES_FORMER],
  )).rows.map((row: any) => row.name);
  const policies = (await client.query(
    `SELECT tablename || '.' || policyname AS name FROM pg_policies
      WHERE schemaname = 'public' AND (coalesce(qual, '') ~ $1 OR coalesce(with_check, '') ~ $1) ORDER BY 1`,
    [NAMES_FORMER],
  )).rows.map((row: any) => row.name);
  return { functions, policies };
}

async function functionState(client: PgClient): Promise<Array<Record<string, unknown>>> {
  return (await client.query(
    `SELECT p.oid::regprocedure::text AS fn, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS definer, p.proconfig AS config, p.proacl::text AS acl, md5(p.prosrc) AS src
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY ($1::text[]) ORDER BY 1`,
    [FUNCTIONS],
  )).rows;
}

const NO_FORMER_LABEL = 'tasks_related_object_type_not_capex_item';

async function refusesFormer(client: PgClient): Promise<boolean> {
  return (await client.query(
    `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'tasks'::regclass AND conname = $1 AND contype = 'c') AS present`,
    [NO_FORMER_LABEL],
  )).rows[0].present;
}

/** 'ok' or the SQLSTATE of a task of `tenant`'s CAPEX line written `capex_item`, rolled back. */
async function writeFormer(client: PgClient, tenant: Tenant, how: 'insert' | 'update'): Promise<string> {
  await client.query('SAVEPOINT single_type_former');
  try {
    await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
    if (how === 'insert') {
      await client.query(
        `INSERT INTO tasks (tenant_id, title, item_number, related_object_type, related_object_id)
         SELECT $1, 'Former label', 99, 'capex_item', related_object_id FROM tasks WHERE id = $2`,
        [tenant.id, tenant.tasks.capex],
      );
    } else {
      await client.query(`UPDATE tasks SET related_object_type = 'capex_item' WHERE id = $1`, [tenant.tasks.capex]);
    }
    return 'ok';
  } catch (error: any) {
    return String(error?.code ?? error);
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT single_type_former');
    await client.query(`SELECT set_config('app.current_tenant', '', true)`);
  }
}

async function policyOids(client: PgClient): Promise<string[]> {
  return (await client.query(
    `SELECT c.relname || '.' || p.polname || ':' || p.oid::text AS oid FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
      WHERE to_regrole($1) = ANY (p.polroles) ORDER BY 1`,
    [LIMITED_ROLE],
  )).rows.map((row: any) => row.oid);
}

async function scenario(client: PgClient): Promise<void> {
  const runner = runnerOf(client);
  const migration = new TaskBudgetLineSingleType1856480000000();
  const migrated = (await client.query(`SELECT count(*)::int AS n FROM migrations WHERE name = $1`, [MIGRATION_NAME])).rows[0].n;
  assert.equal(migrated, 1, 'the database is migrated with 1856480000000');
  const withRole = await roleExists(client);
  const migratedFunctions = await functionState(client);
  const migratedDefinitions = await definitions(client);

  await logged(() => migration.down(runner));
  assert.equal(await refusesFormer(client), false, 'down(): the check is dropped');
  const downDefinitions = await definitions(client);
  assert.deepEqual(downDefinitions, textPatched(migratedDefinitions, true), 'down(): the bodies of before, byte for byte');
  // The previous migrations that can run again write the same five bodies.
  await logged(async () => {
    await new DataAccessEditByCentre1856250000000().up(runner);
    await new DataAccessReferences1854800000000().up(runner);
  });
  assert.deepEqual(await definitions(client), downDefinitions, 'down(): 1856250000000 and 1854800000000 run again change no body');
  const before = await catalogue(client);
  assert.deepEqual(before.functions, [...FUNCTIONS].sort(), 'down(): the nine functions name capex_item again');
  if (withRole) {
    assert.deepEqual(before.policies, ['tasks.tasks_data_access_delete', 'tasks.tasks_data_access_insert', 'tasks.tasks_data_access_select', 'tasks.tasks_data_access_update'],
      'down(): the policies of tasks name capex_item again');
  }

  const a = await seedTenant(client, [
    ['capex', 'capex_item', 'capex'],
    ['opex', 'spend_item', 'opex'],
    ['opexOnCapex', 'spend_item', 'capex'],
    ['capexOnOpex', 'capex_item', 'opex'],
    ['standalone', null, null],
  ]);
  const b = await seedTenant(client, [['capex', 'capex_item', 'capex'], ['opex', 'spend_item', 'opex']]);
  const seededA = await tasksOf(client, a);
  assert.equal(seededA.capex.indexed, true, 'before: a capex_item task indexes its CAPEX line');
  assert.equal(seededA.opexOnCapex.indexed, false, 'before: a spend_item task of a CAPEX line is not linked');
  await client.query(`SELECT set_config('app.current_tenant', '', true)`);

  // up()
  const upLog = await logged(() => migration.up(runner));
  assert.ok(upLog.some((line) => line.includes('9 functions written (one label for the tasks of a line)')), 'up(): the nine functions written');
  assert.deepEqual(await definitions(client), textPatched(downDefinitions, false), 'up(): the bodies of the text patches, byte for byte');
  assert.deepEqual(await definitions(client), migratedDefinitions, 'up(): the bodies of the migrated database');
  assert.ok(upLog.some((line) => line.includes(`tenant ${a.slug} (${a.id}): 2 task(s) relabelled spend_item; label contradicting the line before: 1 spend_item on a CAPEX line, 1 capex_item on an OPEX line`)),
    `up(): tenant A counted on its own (${upLog.join(' | ')})`);
  assert.ok(upLog.some((line) => line.includes(`tenant ${b.slug} (${b.id}): 1 task(s) relabelled spend_item; label contradicting the line before: 0 spend_item on a CAPEX line, 0 capex_item on an OPEX line`)),
    'up(): tenant B counted on its own');
  assert.equal((await client.query(`SELECT current_setting('app.current_tenant', true) AS t`)).rows[0].t, '', 'up(): the tenant context is put back');

  for (const tenant of [a, b]) {
    const after = await tasksOf(client, tenant);
    for (const [label, task] of Object.entries(after)) {
      assert.equal(task.type, label === 'standalone' ? null : 'spend_item', `up(): ${tenant.slug} ${label} labelled spend_item`);
      assert.equal(task.updated, PAST, `up(): ${tenant.slug} ${label} keeps its updated_at`);
      assert.equal(task.source, PAST, `up(): ${tenant.slug} ${label} search entry keeps its date`);
      assert.equal(task.indexed, label !== 'standalone', `up(): ${tenant.slug} ${label} indexes its line's name`);
    }
  }
  assert.deepEqual(await catalogue(client), { functions: [], policies: [] }, 'up(): no function and no policy names capex_item');
  await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [a.id]);
  const natures = (await client.query(
    `SELECT data_access_reference('task_nature', $1) AS capex, data_access_reference('task_nature', $2) AS opex,
            data_access_reference('task_nature', $3) AS standalone, data_access_reference('task', $1) AS reference`,
    [a.tasks.capex, a.tasks.capexOnOpex, a.tasks.standalone],
  )).rows[0];
  assert.deepEqual(natures, { capex: 'capex', opex: 'opex', standalone: null, reference: 'BL-2' }, 'up(): task_nature gives the nature of the line, task its reference');
  await client.query(`SELECT set_config('app.current_tenant', '', true)`);
  const upFunctions = await functionState(client);
  assert.deepEqual(upFunctions.map(({ src, ...rest }) => rest), migratedFunctions.map(({ src, ...rest }) => rest), 'up(): security modes, search paths and grants kept');
  const upPolicies = await policyOids(client);
  assert.equal(await refusesFormer(client), true, 'up(): tasks refuse capex_item');
  assert.ok(upLog.some((line) => line.includes(`tasks refuse the label capex_item from now on (${NO_FORMER_LABEL})`)), 'up(): the check logged');
  assert.equal(await writeFormer(client, a, 'insert'), '23514', 'up(): a task written capex_item is refused');
  assert.equal(await writeFormer(client, a, 'update'), '23514', 'up(): a task moved to capex_item is refused');

  // A second up(): nothing changes.
  const againLog = await logged(() => migration.up(runner));
  assert.ok(againLog.some((line) => line.includes('0 task(s) relabelled in 0 tenant(s)')), 'second up(): nothing relabelled');
  assert.deepEqual(await functionState(client), upFunctions, 'second up(): the functions are unchanged');
  assert.deepEqual(await policyOids(client), upPolicies, 'second up(): no policy recreated');
  assert.ok(!againLog.some((line) => line.includes('tasks refuse the label')), 'second up(): the check already there');

  // down(): the CAPEX lines' tasks labelled capex_item again, dates kept.
  await logged(() => migration.down(runner));
  const downA = await tasksOf(client, a);
  assert.deepEqual(Object.fromEntries(Object.entries(downA).map(([label, task]) => [label, task.type])),
    { capex: 'capex_item', opex: 'spend_item', opexOnCapex: 'capex_item', capexOnOpex: 'spend_item', standalone: null }, 'down(): each task labelled after its line');
  assert.ok(Object.values(downA).every((task) => task.updated === PAST), 'down(): dates kept');
  assert.equal(await refusesFormer(client), false, 'down(): the check is dropped before the tasks are labelled capex_item');
  await client.query(`SELECT set_config('app.current_tenant', '', true)`);
  await logged(() => migration.up(runner));
  assert.deepEqual(await functionState(client), upFunctions, 'down() then up(): the functions of up()');
  assert.deepEqual(await catalogue(client), { functions: [], policies: [] }, 'down() then up(): no capex_item');
  assert.equal(await refusesFormer(client), true, 'down() then up(): the check again');
  console.log(`  ${withRole ? 'with' : 'without'} the limited role: two tenants relabelled, dates kept, rerun and down() checked: OK`);
}

async function run(): Promise<void> {
  const client = await connect(APP_URL);
  try {
    console.log('task budget line single type migration');
    await client.query('BEGIN');
    try {
      await lockOwnTables((sql) => client.query(sql));
      await scenario(client);
    } finally {
      await client.query('ROLLBACK');
    }
  } finally {
    await client.end();
  }
  console.log('task budget line single type migration: all scenarios passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
