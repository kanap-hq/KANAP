// @database-spec
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import { RecordDatesFromHistory1856277000000 as Migration } from '../1856277000000-record-dates-from-history';
import { RecordDatesRequestLinks1856290000000 } from '../1856290000000-record-dates-request-links';
import { RecordDatesPeopleAndRoles1856360000000 as PeopleAndRoles } from '../1856360000000-record-dates-people-and-roles';
import { ContributorUpdatedAt1856460000000 as Contributors } from '../1856460000000-contributor-updated-at';
import { historyShowsRow, recordsToDate } from '../../audit/record-dating';
import { RECORD_HISTORY, type RecordHistoryRecord } from '../../audit/record-history.inventory';
import { UPDATED_AT_TABLES } from '../../common/updated-at.inventory';
import { assert, inRolledBackTransaction, runSpecs, seedItem, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Migration 1856277000000 (the records that existed before their history dated them take the date
// of their latest history entry), against a real database, in a transaction rolled back at the end:
// - correspondence: the copy frozen in the migration is the dating code's (`audit/record-dating.ts`),
//   with applications and assets from 1856290000000, which widened them, and the people
//   and the roles from 1856360000000, which dates them once they have a history;
// - a dirty database of two tenants: an entry later than the date moves it to that exact instant,
//   a date later than every entry stays, a record without an entry stays, an entry in the future
//   is capped at now(), a child entry (a contact added to a contract, an amount of a budget line)
//   dates its parent, a payload key dates the record it names, an update shown as no change and an
//   export event date nothing, a row naming a deleted record raises nothing, a tenant's rows never
//   date another tenant's record;
// - the search entry of a dated record carries the new date, and nothing else of the index moves;
// - a second run changes nothing;
// - 1856360000000 on a dirty database of two tenants: a person's roles and data access date the
//   person, a role's own change dates the role, with the same rules (cap, no move back, no entry);
// - 1856460000000 on a dirty database of two tenants: a contributor takes the date of its latest
//   entry, back as well as forward (its former date was the time of its last save), its creation
//   date without one, capped at now(); the search index does not move; the counts are logged and
//   a second run changes nothing.

const migration = new Migration();

/** The same migration with tiny bounds: several batches of records, several reads per record. */
function smallBounds(): Migration {
  const small = new Migration();
  small.batchSize = 2;
  small.perRecord = 2;
  return small;
}

type Dating = { own: string[]; byRecord?: string[]; byParent?: string[]; byPayload?: Record<string, string[]> };

/** The correspondence of the dating code today, in the migration's shape. */
function codeDating(): Record<string, Dating> {
  const out: Record<string, Dating> = {};
  for (const entry of Object.values(RECORD_HISTORY) as RecordHistoryRecord[]) {
    if (!UPDATED_AT_TABLES[entry.table]) continue;
    const reads = Object.entries(entry.childReads ?? {});
    const byRecord = reads.filter(([, mode]) => mode === 'record').map(([label]) => label).sort();
    const byParent = Object.keys(entry.children).sort();
    const byPayload: Record<string, string[]> = {};
    for (const [label, mode] of reads) {
      if (mode === 'record') continue;
      (byPayload[mode.payloadKey] ??= []).push(label);
    }
    const dating: Dating = { own: [...entry.auditLabels].sort() };
    if (byRecord.length) dating.byRecord = byRecord;
    if (byParent.length) dating.byParent = byParent;
    if (Object.keys(byPayload).length) {
      dating.byPayload = Object.fromEntries(Object.keys(byPayload).sort().map((key) => [key, byPayload[key].sort()]));
    }
    out[entry.table] = dating;
  }
  return out;
}

/**
 * Labels the record history inventory declared after the three frozen copies. Their table was born
 * empty afterwards (lot N3: `portfolio_project_business_processes`, created by 1856430000000; the
 * contributors' daily costs: `portfolio_cost_rates`, created by 1856500000000; the shares, covered
 * members and entered costs of a project or a request, labels born with 1856510000000; the photos
 * of a project's budget, created by 1856520000000; the actions on an end of support, created by
 * 1856820000000), so no migration dates its rows and no copy can name it: merged into the copy here, never in a migration.
 */
const COSTS_LABELS = ['portfolio_cost_coverage', 'portfolio_cost_items', 'portfolio_cost_shares'];
const BORN_EMPTY_AFTER_THE_COPIES: Record<string, string[]> = {
  portfolio_projects: ['portfolio_project_business_processes', ...COSTS_LABELS, 'portfolio_project_cost_baselines'],
  portfolio_requests: ['portfolio_cost_items', 'portfolio_cost_shares'],
  portfolio_team_member_configs: ['portfolio_cost_rates'],
  applications: ['end_of_support_actions'],
  assets: ['end_of_support_actions'],
  technologies: ['end_of_support_actions'],
};

/**
 * Child labels read by parent only, with no earlier history. Deployments were shared before
 * 1856580000000 introduced their companies. Migration 1856600000000 backfills interface instances
 * from existing bindings without writing history entries for them. No writer recorded the network
 * links of a binding before the interface commands that hand the interface as their parent. The jobs
 * and their message links were born with 1856770000000, which writes no history entry for them, the
 * actions on an end of support with 1856820000000, and the containers of an application with 1856880000000.
 */
const NEW_PARENT_ONLY_LABELS: Record<string, string[]> = {
  applications: ['app_instance_companies', 'application_sboms'],
  portfolio_projects: ['end_of_support_actions'],
  portfolio_requests: ['end_of_support_actions'],
  tasks: ['end_of_support_actions'],
  interfaces: ['interface_connection_links', 'interface_instances', 'interface_job_messages', 'interface_jobs'],
};

/**
 * The migrations' copy, sorted the same way: 1856277000000's, with the families a later dating
 * migration widened taken from that one (1856290000000: applications and assets), and
 * the families a later one dated first (1856360000000: people and roles).
 */
function migrationDating(): Record<string, Dating> {
  const out: Record<string, Dating> = {};
  const latest = {
    ...migration.dating, ...new RecordDatesRequestLinks1856290000000().dating, ...new PeopleAndRoles().dating, ...new Contributors().dating,
  };
  for (const [table, dating] of Object.entries(latest)) {
    const copy: Dating = { own: [...dating.own].sort() };
    const born = BORN_EMPTY_AFTER_THE_COPIES[table] ?? [];
    const byRecord = [...new Set([...(dating.byRecord ?? []), ...born])].sort();
    const byParent = [...new Set([...(dating.byParent ?? []), ...born, ...(NEW_PARENT_ONLY_LABELS[table] ?? [])])].sort();
    if (byRecord.length) copy.byRecord = byRecord;
    if (byParent.length) copy.byParent = byParent;
    if (dating.byPayload && Object.keys(dating.byPayload).length) {
      copy.byPayload = Object.fromEntries(Object.keys(dating.byPayload).sort().map((key) => [key, [...dating.byPayload![key]].sort()]));
    }
    out[table] = copy;
  }
  return out;
}

async function testCorrespondenceIsTheCode() {
  const code = codeDating();
  const frozen = migrationDating();
  const tables = Array.from(new Set([...Object.keys(code), ...Object.keys(frozen)])).sort();
  const problems = tables
    .filter((table) => JSON.stringify(code[table] ?? null) !== JSON.stringify(frozen[table] ?? null))
    .map((table) => `${table}: code ${JSON.stringify(code[table] ?? null)}, migration ${JSON.stringify(frozen[table] ?? null)}`);
  assert.deepEqual(
    problems,
    [],
    'audit/record-dating.ts and migrations 1856277000000 / 1856290000000 / 1856360000000 / 1856460000000 no longer date the same records. Do not edit them: they '
      + 'have run on installed databases. When the change of the dating is deliberate, decide whether the records that '
      + 'already exist must take the dates of the rows the new correspondence reads; if so, write a new migration that '
      + 'does it with its own frozen copy, as 1856277000000 does, and point this comparison at that migration for its families.',
  );
}

const T0 = '2020-01-01T00:00:00.000000Z';
const T_CHILD = '2024-03-01T10:00:00.123456Z';
const T_OWN = '2024-02-01T09:00:00.654321Z';
const T_LATER_DATE = '2025-01-01T00:00:00.000000Z';
const T_HIDDEN = '2025-06-01T00:00:00.000000Z';
const T_AMOUNT = '2024-05-05T05:05:05.505050Z';
const T_CONTACT = '2023-04-04T04:04:04.404040Z';
const T_B = '2024-07-07T07:07:07.707070Z';
const T_DAMAGED = '2024-08-08T08:08:08.080808Z';
const T_CROSS = '2025-08-08T08:08:08.808080Z';
/** T_OWN and 300 ms: the date the former service took in the application for the save of T_OWN. */
const T_JITTER = '2024-02-01T09:00:00.954321Z';

type AuditSeed = {
  table: string;
  recordId?: string | null;
  action: string;
  before?: unknown;
  after?: unknown;
  parent?: { table: string; id: string } | null;
  at: string;
};

async function audit(runner: QueryRunner, tenantId: string, row: AuditSeed) {
  await runner.query(
    `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, source, parent_table, parent_id, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 'user', $7, $8, $9::timestamptz)`,
    [
      tenantId, row.table, row.recordId ?? null, row.action,
      row.before === undefined ? null : JSON.stringify(row.before),
      row.after === undefined ? null : JSON.stringify(row.after),
      row.parent?.table ?? null, row.parent?.id ?? null, row.at,
    ],
  );
}

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(`${sql} RETURNING id`, params);
  return row.id;
}

async function setDate(runner: QueryRunner, table: string, id: string, at: string) {
  await runner.query(`UPDATE public.${table} SET updated_at = $2::timestamptz WHERE id = $1`, [id, at]);
}

/** A contract with its company and supplier, dated `at`. */
async function seedContract(runner: QueryRunner, tenantId: string, tag: string, at: string): Promise<string> {
  const company = await insertId(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest')`, [tenantId, `Company ${tag}`]);
  const supplier = await insertId(runner, `INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2)`, [tenantId, `Supplier ${tag}`]);
  const id = await insertId(
    runner,
    `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date) VALUES ($1, $2, $3, $4, '2020-01-01')`,
    [tenantId, `Contract ${tag}`, company, supplier],
  );
  await setDate(runner, 'contracts', id, at);
  return id;
}

async function dateOf(runner: QueryRunner, table: string, id: string): Promise<string> {
  const [row] = await runner.query(`SELECT to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at FROM public.${table} WHERE id = $1`, [id]);
  return row.at;
}

async function nowText(runner: QueryRunner): Promise<string> {
  const [row] = await runner.query(`SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at`);
  return row.at;
}

type IndexRow = { entity_id: string; ctid: string; rest: string; source_updated_at: string | null };

async function searchIndex(runner: QueryRunner, tenantIds: string[]): Promise<Map<string, IndexRow>> {
  const out = new Map<string, IndexRow>();
  for (const tenantId of tenantIds) {
    await setTenant(runner, tenantId);
    const rows: IndexRow[] = await runner.query(
      `SELECT entity_type || ':' || entity_id AS entity_id, ctid::text AS ctid, (to_jsonb(s) - 'source_updated_at')::text AS rest,
              to_char(source_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS source_updated_at
         FROM search_index s WHERE tenant_id = $1`,
      [tenantId],
    );
    for (const row of rows) out.set(row.entity_id, row);
  }
  return out;
}

/** Runs up() as a release does: no tenant set; returns its log lines. */
async function up(runner: QueryRunner, run: Pick<Migration, 'up'> = migration): Promise<string[]> {
  await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
  const lines: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    await run.up(runner);
  } finally {
    console.log = log;
  }
  return lines;
}

async function testDirtyDatabase(run: Migration) {
  await inRolledBackTransaction(async (runner) => {
    const tenantB = await seedTenant(runner, 'dates-b');
    const contractB = await seedContract(runner, tenantB, 'B', T0);
    await audit(runner, tenantB, { table: 'contract_contacts', action: 'create', after: { contract_id: contractB }, parent: { table: 'contracts', id: contractB }, at: T_B });

    const tenantA = await seedTenant(runner, 'dates-a');
    const child = await seedContract(runner, tenantA, 'child', T0);
    const own = await seedContract(runner, tenantA, 'own', T0);
    const later = await seedContract(runner, tenantA, 'later', T_LATER_DATE);
    const none = await seedContract(runner, tenantA, 'none', T0);
    const future = await seedContract(runner, tenantA, 'future', T0);
    const hidden = await seedContract(runner, tenantA, 'hidden', T0);
    const earlier = await seedContract(runner, tenantA, 'earlier', T0);
    const deep = await seedContract(runner, tenantA, 'deep', T0);
    const damagedA = await seedContract(runner, tenantA, 'damaged-a', T0);
    const damagedB = await seedContract(runner, tenantA, 'damaged-b', T0);
    const damagedC = await seedContract(runner, tenantA, 'damaged-c', T0);
    const contact = await insertId(runner, `INSERT INTO contacts (tenant_id, email) VALUES ($1, $2)`, [tenantA, `dates-${tenantA.slice(0, 8)}@example.test`]);
    await setDate(runner, 'contacts', contact, T0);
    const line = await seedItem(runner, 'opex', tenantA, 1, 'Dated line');
    await setDate(runner, 'spend_items', line, T0);

    // A contact added to a contract: the contract (parent) and the contact (payload key) are dated.
    await audit(runner, tenantA, {
      table: 'contract_contacts', recordId: randomUUID(), action: 'create',
      after: { contract_id: child, contact_id: contact.toUpperCase(), role: 'commercial' },
      parent: { table: 'contracts', id: child }, at: T_CHILD,
    });
    await audit(runner, tenantA, { table: 'contract_contacts', action: 'create', after: { contact_id: contact }, parent: { table: 'contracts', id: child }, at: T_CONTACT });
    // An amount of a budget line dates the line.
    await audit(runner, tenantA, { table: 'spend_amounts', recordId: randomUUID(), action: 'create', after: { planned: 1200 }, parent: { table: 'spend_items', id: line }, at: T_AMOUNT });
    // The contract's own change, older than its child's: the latest entry wins.
    await audit(runner, tenantA, { table: 'contracts', recordId: child, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_OWN });
    await audit(runner, tenantA, { table: 'contracts', recordId: own, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_OWN });
    // Its own creation dates nothing.
    await audit(runner, tenantA, { table: 'contracts', recordId: own, action: 'create', after: { name: 'A' }, at: T_HIDDEN });
    // A record whose date is later than its entries.
    await audit(runner, tenantA, { table: 'contracts', recordId: later, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_OWN });
    // An entry in the future.
    await audit(runner, tenantA, { table: 'contracts', recordId: future, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: '2999-01-01T00:00:00Z' });
    // Rows the history does not show: a save that changed nothing, an export.
    await audit(runner, tenantA, { table: 'contracts', recordId: hidden, action: 'update', before: { name: 'Same' }, after: { name: 'Same' }, at: T_HIDDEN });
    await audit(runner, tenantA, { table: 'export', recordId: hidden, action: 'export', after: { format: 'csv' }, at: T_HIDDEN });
    // The latest update shows no change, an earlier one does: the earlier one dates the record.
    await audit(runner, tenantA, { table: 'contracts', recordId: earlier, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_OWN });
    await audit(runner, tenantA, { table: 'contracts', recordId: earlier, action: 'update', before: { name: 'B' }, after: { name: 'B' }, at: T_HIDDEN });
    // Three such updates over the shown one: past the rows a first read takes per record (2 with tiny bounds).
    await audit(runner, tenantA, { table: 'contracts', recordId: deep, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_OWN });
    for (const at of ['2025-06-01T00:00:01Z', '2025-06-01T00:00:02Z', '2025-06-01T00:00:03Z']) {
      await audit(runner, tenantA, { table: 'contracts', recordId: deep, action: 'update', before: { name: 'B' }, after: { name: 'B' }, at });
    }
    // Damaged payloads: not objects, wrong types, null and null, an unknown action, a payload key that
    // is no uuid, an invalid uuid. None raises; the payloads the page cannot read show no change, and
    // a row that is no update (the unknown action) is an entry, as for a new row (`recordsToDate`).
    await audit(runner, tenantA, { table: 'contracts', recordId: damagedA, action: 'update', before: 'text', after: [1, 2, { x: null }], at: T_DAMAGED });
    await audit(runner, tenantA, { table: 'contracts', recordId: damagedB, action: 'update', before: { company_id: 42, start_date: { x: [1] }, name: ['n'] }, after: { company_id: 'zz', start_date: true, name: { deep: { er: 1 } } }, at: T_DAMAGED });
    await audit(runner, tenantA, { table: 'contracts', recordId: damagedC, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_OWN });
    await audit(runner, tenantA, { table: 'contracts', recordId: damagedC, action: 'update', at: T_DAMAGED });
    await audit(runner, tenantA, { table: 'contracts', recordId: damagedC, action: 'mystery', before: {}, after: {}, at: T_HIDDEN });
    await audit(runner, tenantA, { table: 'contract_contacts', action: 'create', after: { contact_id: 12345, contract_id: 'not-a-uuid' }, parent: { table: 'contracts', id: damagedC }, at: T_DAMAGED });
    await audit(runner, tenantA, { table: 'technology_links', action: 'create', after: { technology_id: 'ZZ-not-uuid' }, at: T_DAMAGED });
    await audit(runner, tenantA, { table: 'application_technologies', action: 'create', after: { application_id: '00000000-0000-0000-0000-00000000000G' }, at: T_DAMAGED });
    // Rows naming deleted records, and a row of tenant A naming tenant B's contract.
    await audit(runner, tenantA, { table: 'contracts', recordId: randomUUID(), action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_HIDDEN });
    await audit(runner, tenantA, { table: 'contract_contacts', action: 'delete', before: { contract_id: randomUUID(), contact_id: randomUUID() }, parent: { table: 'contracts', id: randomUUID() }, at: T_HIDDEN });
    await audit(runner, tenantA, { table: 'contract_contacts', action: 'create', after: { contract_id: contractB }, parent: { table: 'contracts', id: contractB }, at: T_CROSS });

    const indexBefore = await searchIndex(runner, [tenantA, tenantB]);
    assert.ok(indexBefore.has(`contracts:${child}`), 'the contract has a search entry to follow its date');

    const first = await up(runner, run);
    const now = await nowText(runner);
    await setTenant(runner, tenantA);
    assert.equal(await dateOf(runner, 'contracts', child), T_CHILD, 'a child entry dates its contract, at its exact instant');
    assert.equal(await dateOf(runner, 'contacts', contact), T_CHILD, 'the payload key dates the contact it names, upper-case or not');
    assert.equal(await dateOf(runner, 'spend_items', line), T_AMOUNT, 'an amount dates its budget line');
    assert.equal(await dateOf(runner, 'contracts', own), T_OWN, 'its own change dates a record; its creation does not');
    assert.equal(await dateOf(runner, 'contracts', later), T_LATER_DATE, 'a date later than every entry stays');
    assert.equal(await dateOf(runner, 'contracts', none), T0, 'a record without an entry keeps its date');
    assert.equal(await dateOf(runner, 'contracts', future), now, 'an entry in the future is capped at now()');
    assert.equal(await dateOf(runner, 'contracts', hidden), T0, 'a save that changed nothing and an export date nothing');
    assert.equal(await dateOf(runner, 'contracts', earlier), T_OWN, 'under a latest update that shows no change, an earlier one dates the record');
    assert.equal(await dateOf(runner, 'contracts', damagedA), T0, 'payloads that are no objects show no change');
    assert.equal(await dateOf(runner, 'contracts', damagedB), T0, 'fields of the wrong type show no change');
    assert.equal(await dateOf(runner, 'contracts', damagedC), T_HIDDEN, 'beside damaged rows, the latest entry dates the record');
    assert.equal(await dateOf(runner, 'contracts', deep), T_OWN, 'under more hidden updates than a first read takes, the shown one dates the record');
    await setTenant(runner, tenantB);
    assert.equal(await dateOf(runner, 'contracts', contractB), T_B, "a tenant's rows never date another tenant's record");

    const dated = new Map<string, string>([
      [`contracts:${child}`, T_CHILD], [`contracts:${own}`, T_OWN], [`contracts:${future}`, now], [`contracts:${earlier}`, T_OWN], [`contracts:${deep}`, T_OWN], [`contracts:${damagedC}`, T_HIDDEN],
      [`contacts:${contact}`, T_CHILD], [`spend_items:${line}`, T_AMOUNT], [`contracts:${contractB}`, T_B],
    ]);
    const indexAfter = await searchIndex(runner, [tenantA, tenantB]);
    assert.deepEqual(Array.from(indexAfter.keys()).sort(), Array.from(indexBefore.keys()).sort(), 'no search entry added or removed');
    for (const [key, before] of indexBefore) {
      const after = indexAfter.get(key)!;
      assert.equal(after.rest, before.rest, `${key}: the search entry keeps everything but its date`);
      if (dated.has(key)) {
        assert.equal(after.source_updated_at, dated.get(key), `${key}: the search entry carries the new date`);
      } else {
        assert.equal(after.ctid, before.ctid, `${key}: an entry of a record not dated is not rewritten`);
      }
    }

    assert.ok(first.some((line) => /contracts: \d+ record\(s\) dated/.test(line)), `the count by table is logged: ${first.join(' | ')}`);
    const second = await up(runner, run);
    assert.ok(second.some((line) => / 0 record\(s\) dated in \d+ tenant\(s\)/.test(line)), `a second run dates nothing: ${second.join(' | ')}`);
    await setTenant(runner, tenantA);
    assert.equal(await dateOf(runner, 'contracts', child), T_CHILD, 'a second run leaves the dates');
  });
}

/** A role of `tenantId`, dated `at`. */
async function seedRole(runner: QueryRunner, tenantId: string, name: string, at: string): Promise<string> {
  const id = await insertId(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2)`, [tenantId, name]);
  await setDate(runner, 'roles', id, at);
  return id;
}

/** A person of `tenantId` holding `roleId`, dated `at`. */
async function seedPerson(runner: QueryRunner, tenantId: string, roleId: string, tag: string, at: string): Promise<string> {
  const id = await insertId(
    runner,
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id) VALUES ($1, $2, 'Person', $3, $4)`,
    [tenantId, `dates-${tag}-${tenantId.slice(0, 8)}@example.test`, tag, roleId],
  );
  await setDate(runner, 'users', id, at);
  return id;
}

/** The people and the roles (1856360000000), in two tenants: tenant A's rows also name tenant B's person and role. */
async function testPeopleAndRoles(run: PeopleAndRoles) {
  await inRolledBackTransaction(async (runner) => {
    const tenantB = await seedTenant(runner, 'people-b');
    const roleB = await seedRole(runner, tenantB, 'Role B', T0);
    const personB = await seedPerson(runner, tenantB, roleB, 'b', T0);
    // Tenant B's own entries, older than tenant A's rows naming the same records: its pass reads them.
    await audit(runner, tenantB, { table: 'users', recordId: personB, action: 'update', before: { first_name: 'A' }, after: { first_name: 'B' }, at: T_B });
    await audit(runner, tenantB, { table: 'roles', recordId: roleB, action: 'update', before: { role_name: 'Old' }, after: { role_name: 'Role B' }, at: T_B });

    const tenantA = await seedTenant(runner, 'people-a');
    const role = await seedRole(runner, tenantA, 'Role', T0);
    const renamed = await seedRole(runner, tenantA, 'Renamed', T0);
    const roles = await seedPerson(runner, tenantA, role, 'roles', T0);
    const access = await seedPerson(runner, tenantA, role, 'access', T0);
    const none = await seedPerson(runner, tenantA, role, 'none', T0);
    const future = await seedPerson(runner, tenantA, role, 'future', T0);
    const later = await seedPerson(runner, tenantA, role, 'later', T_LATER_DATE);
    const same = await seedPerson(runner, tenantA, role, 'same', T0);

    // Its own change, then a change of its roles: the later one dates the person.
    await audit(runner, tenantA, { table: 'users', recordId: roles, action: 'update', before: { first_name: 'A' }, after: { first_name: 'B' }, at: T_OWN });
    await audit(runner, tenantA, {
      table: 'user_roles', recordId: roles, action: 'update',
      before: { roles: [{ id: role, name: 'Role' }] }, after: { roles: [{ id: role, name: 'Role' }, { id: renamed, name: 'Renamed' }] }, at: T_CHILD,
    });
    await audit(runner, tenantA, {
      table: 'user_data_access', recordId: access, action: 'update',
      before: { mode: 'all', nodes: [] }, after: { mode: 'limited', nodes: [{ type: 'company', name: 'Company A', access: 'edit' }] }, at: T_AMOUNT,
    });
    // A sign-in names the person and is no change of it; its creation dates nothing either.
    await audit(runner, tenantA, { table: 'auth', recordId: none, action: 'login', after: { ip: '127.0.0.1' }, at: T_HIDDEN });
    await audit(runner, tenantA, { table: 'users', recordId: none, action: 'create', after: { email: 'none@example.test' }, at: T_HIDDEN });
    await audit(runner, tenantA, { table: 'users', recordId: future, action: 'update', before: { last_name: 'A' }, after: { last_name: 'B' }, at: '2999-01-01T00:00:00Z' });
    await audit(runner, tenantA, { table: 'users', recordId: later, action: 'update', before: { last_name: 'A' }, after: { last_name: 'B' }, at: T_OWN });
    // A save that leaves the roles as they were dates nothing.
    await audit(runner, tenantA, {
      table: 'user_roles', recordId: same, action: 'update',
      before: { roles: [{ id: role, name: 'Role' }] }, after: { roles: [{ id: role, name: 'Role' }] }, at: T_HIDDEN,
    });
    await audit(runner, tenantA, { table: 'roles', recordId: renamed, action: 'update', before: { role_name: 'Old' }, after: { role_name: 'Renamed' }, at: T_OWN });
    // A row of tenant A naming tenant B's person and role.
    await audit(runner, tenantA, { table: 'user_roles', recordId: personB, action: 'update', before: { roles: [] }, after: { roles: [{ id: roleB, name: 'Role B' }] }, at: T_CROSS });
    await audit(runner, tenantA, { table: 'roles', recordId: roleB, action: 'update', before: { role_name: 'Old' }, after: { role_name: 'Role B' }, at: T_CROSS });

    const indexBefore = await searchIndex(runner, [tenantA]);
    assert.ok(indexBefore.has(`users:${roles}`), 'the person has a search entry to follow its date');

    const first = await up(runner, run);
    const now = await nowText(runner);
    await setTenant(runner, tenantA);
    assert.equal(await dateOf(runner, 'users', roles), T_CHILD, 'a change of its roles after its own change dates the person');
    assert.equal(await dateOf(runner, 'users', access), T_AMOUNT, 'a change of its data access dates the person');
    assert.equal(await dateOf(runner, 'users', none), T0, 'a person without an entry keeps its date: a sign-in and its creation date nothing');
    assert.equal(await dateOf(runner, 'users', future), now, 'an entry in the future is capped at now()');
    assert.equal(await dateOf(runner, 'users', later), T_LATER_DATE, 'a date later than every entry stays');
    assert.equal(await dateOf(runner, 'users', same), T0, 'a save that leaves the roles as they were dates nothing');
    assert.equal(await dateOf(runner, 'roles', renamed), T_OWN, 'its own change dates a role');
    assert.equal(await dateOf(runner, 'roles', role), T0, 'a role without an entry keeps its date');
    await setTenant(runner, tenantB);
    assert.equal(await dateOf(runner, 'users', personB), T_B, "its own entry dates a person; a tenant's rows never date another tenant's person");
    assert.equal(await dateOf(runner, 'roles', roleB), T_B, "its own entry dates a role; a tenant's rows never date another tenant's role");

    const indexAfter = await searchIndex(runner, [tenantA]);
    assert.equal(indexAfter.get(`users:${roles}`)?.source_updated_at, T_CHILD, 'the search entry of the person carries the new date');
    assert.equal(indexAfter.get(`users:${none}`)?.ctid, indexBefore.get(`users:${none}`)?.ctid, 'the entry of a person not dated is not rewritten');

    assert.ok(first.some((line) => /users: \d+ record\(s\) dated/.test(line)), `the count of people is logged: ${first.join(' | ')}`);
    assert.ok(first.some((line) => /roles: \d+ record\(s\) dated/.test(line)), `the count of roles is logged: ${first.join(' | ')}`);
    const second = await up(runner, run);
    assert.ok(second.some((line) => / 0 record\(s\) dated in \d+ tenant\(s\)/.test(line)), `a second run dates nothing: ${second.join(' | ')}`);
    await setTenant(runner, tenantA);
    assert.equal(await dateOf(runner, 'users', roles), T_CHILD, 'a second run leaves the dates');
  });
}

/** The people and roles migration with tiny bounds. */
function smallPeopleAndRoles(): PeopleAndRoles {
  const small = new PeopleAndRoles();
  small.batchSize = 2;
  small.perRecord = 2;
  return small;
}

/** A contributor of `tenantId` for a new person, created at T0 and dated `at`. */
async function seedContributor(runner: QueryRunner, tenantId: string, roleId: string, tag: string, at: string): Promise<string> {
  const person = await insertId(runner, `INSERT INTO users (tenant_id, email, role_id) VALUES ($1, $2, $3)`, [tenantId, `mem-${tag}-${tenantId.slice(0, 8)}@example.test`, roleId]);
  const id = await insertId(
    runner,
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, created_at)
     SELECT $1, $2, COALESCE(max(item_number), 0) + 1, $3::timestamptz FROM portfolio_team_member_configs WHERE tenant_id = $1`,
    [tenantId, person, T0],
  );
  await setDate(runner, 'portfolio_team_member_configs', id, at);
  return id;
}

const MEM = 'portfolio_team_member_configs';

/** The contributors (1856460000000), in two tenants: tenant A's rows also name tenant B's contributor. */
async function testContributors(run: Contributors) {
  await inRolledBackTransaction(async (runner) => {
    const tenantB = await seedTenant(runner, 'mem-b');
    const roleB = await seedRole(runner, tenantB, 'Role B', T0);
    const away = await seedContributor(runner, tenantB, roleB, 'away', T_LATER_DATE);
    await audit(runner, tenantB, { table: MEM, recordId: away, action: 'update', before: { notes: 'a' }, after: { notes: 'b' }, at: T_B });

    const tenantA = await seedTenant(runner, 'mem-a');
    const role = await seedRole(runner, tenantA, 'Role', T0);
    // Saved again later with no change: the former service moved its date to that save.
    const back = await seedContributor(runner, tenantA, role, 'back', T_LATER_DATE);
    const forward = await seedContributor(runner, tenantA, role, 'forward', T0);
    const hidden = await seedContributor(runner, tenantA, role, 'hidden', T_LATER_DATE);
    const future = await seedContributor(runner, tenantA, role, 'future', T0);
    // Saved later with no change and no entry since its creation: it takes its creation date back.
    const untouched = await seedContributor(runner, tenantA, role, 'untouched', T_LATER_DATE);
    // Saved by the former service: its date taken in the application, 300 ms after its entry's.
    const jitter = await seedContributor(runner, tenantA, role, 'jitter', T_JITTER);
    // Its latest entry is shown as no change, the one before it is a change: read on the next read.
    const deep = await seedContributor(runner, tenantA, role, 'deep', T_LATER_DATE);
    await audit(runner, tenantA, { table: MEM, recordId: back, action: 'create', after: { notes: null }, at: T0 });
    await audit(runner, tenantA, { table: MEM, recordId: back, action: 'update', before: { notes: 'a' }, after: { notes: 'b' }, at: T_OWN });
    await audit(runner, tenantA, { table: MEM, recordId: forward, action: 'update', before: { project_availability: 5 }, after: { project_availability: 3 }, at: T_CHILD });
    // An update whose only difference is the date the former service wrote shows no change.
    await audit(runner, tenantA, { table: MEM, recordId: hidden, action: 'update', before: { notes: 'a', updated_at: T0 }, after: { notes: 'a', updated_at: T_HIDDEN }, at: T_HIDDEN });
    await audit(runner, tenantA, { table: MEM, recordId: future, action: 'update', before: { notes: 'a' }, after: { notes: 'b' }, at: '2999-01-01T00:00:00Z' });
    await audit(runner, tenantA, { table: MEM, recordId: jitter, action: 'update', before: { notes: 'a' }, after: { notes: 'b' }, at: T_OWN });
    await audit(runner, tenantA, { table: MEM, recordId: deep, action: 'update', before: { notes: 'a' }, after: { notes: 'b' }, at: T_CHILD });
    await audit(runner, tenantA, { table: MEM, recordId: deep, action: 'update', before: { notes: 'b', updated_at: T0 }, after: { notes: 'b', updated_at: T_HIDDEN }, at: T_HIDDEN });
    // A row of tenant A naming tenant B's contributor.
    await audit(runner, tenantA, { table: MEM, recordId: away, action: 'update', before: { notes: 'b' }, after: { notes: 'c' }, at: T_CROSS });

    const indexBefore = await searchIndex(runner, [tenantA, tenantB]);
    const first = await up(runner, run);
    const now = await nowText(runner);
    assert.deepEqual(await searchIndex(runner, [tenantA, tenantB]), indexBefore, "the date writes leave the search index as it was, the people's entries included");
    await setTenant(runner, tenantA);
    assert.equal(await dateOf(runner, MEM, back), T_OWN, 'a date later than its latest entry moves back to it');
    assert.equal(await dateOf(runner, MEM, forward), T_CHILD, 'a date earlier than its latest entry moves to it');
    assert.equal(await dateOf(runner, MEM, hidden), T0, 'an update shown as no change dates nothing: the creation date');
    assert.equal(await dateOf(runner, MEM, future), now, 'an entry in the future is capped at now()');
    assert.equal(await dateOf(runner, MEM, untouched), T0, 'a contributor without an entry takes its creation date');
    assert.equal(await dateOf(runner, MEM, jitter), T_JITTER, 'a date a few milliseconds from its entry\'s is left as it is');
    assert.equal(await dateOf(runner, MEM, deep), T_CHILD, 'past an entry shown as no change, the change before it dates the contributor');
    await setTenant(runner, tenantB);
    assert.equal(await dateOf(runner, MEM, away), T_B, "its own entry dates a contributor; a tenant's rows never date another tenant's contributor");

    assert.ok(first.some((line) => /trigger portfolio_team_member_configs_updated_at: placed/.test(line)), `the trigger is placed: ${first.join(' | ')}`);
    assert.ok(first.some((line) => /portfolio_team_member_configs: \d+ contributor\(s\) dated later, \d+ dated back/.test(line)), `the counts are logged: ${first.join(' | ')}`);
    const second = await up(runner, run);
    assert.ok(second.some((line) => / 0 contributor\(s\) dated later, 0 dated back/.test(line)), `a second run dates nothing: ${second.join(' | ')}`);
    await setTenant(runner, tenantA);
    assert.equal(await dateOf(runner, MEM, back), T_OWN, 'a second run leaves the dates');
  });
}

/** The contributors migration with tiny bounds. */
function smallContributors(): Contributors {
  const small = new Contributors();
  small.batchSize = 2;
  small.firstRows = 1;
  small.perRecord = 1;
  return small;
}

/** An update where only the case of a uuid changed shows no change, so it dates nothing. */
async function testUuidCase() {
  const id = randomUUID();
  const company = randomUUID();
  const row = { table: 'contracts', recordId: id, action: 'update', before: { company_id: company }, after: { company_id: company.toUpperCase() } };
  assert.equal(historyShowsRow('contracts', row, id), false, 'the migration does not take such a row');
  assert.deepEqual(Array.from(recordsToDate([row]).entries()), [], 'a new such row dates nothing');
  const changed = { ...row, after: { company_id: randomUUID().toUpperCase() } };
  assert.equal(historyShowsRow('contracts', changed, id), true, 'another company is a change');
}

/** A statement that fails in the middle of the loop: up() raises that statement's error. */
async function testFailureMidLoop() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'dates-boom');
    const contract = await seedContract(runner, tenantId, 'boom', T0);
    await audit(runner, tenantId, { table: 'contracts', recordId: contract, action: 'update', before: { name: 'A' }, after: { name: 'B' }, at: T_OWN });
    await runner.query(`CREATE FUNCTION pg_temp.dates_boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'dates boom: the real cause'; END $$`);
    await runner.query(`CREATE TRIGGER dates_boom BEFORE UPDATE ON contracts FOR EACH ROW EXECUTE FUNCTION pg_temp.dates_boom()`);
    let message = 'no error';
    try {
      await up(runner);
    } catch (err) {
      message = (err as Error).message;
    }
    assert.match(message, /dates boom: the real cause/, `up() raises the failing statement's own error: ${message}`);
  });
}

async function testDownDoesNothing() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'dates-down');
    const contract = await seedContract(runner, tenantId, 'down', T_LATER_DATE);
    await migration.down();
    assert.equal(await dateOf(runner, 'contracts', contract), T_LATER_DATE);
  });
}

runSpecs('record-dates-from-history migration', [
  ['the frozen correspondence is the dating code', testCorrespondenceIsTheCode],
  ['a dirty database of two tenants', () => testDirtyDatabase(migration)],
  ['the same, by batches of 2 records and 2 rows per record', () => testDirtyDatabase(smallBounds())],
  ['people and roles on a dirty database of two tenants', () => testPeopleAndRoles(new PeopleAndRoles())],
  ['people and roles, by batches of 2 records and 2 rows per record', () => testPeopleAndRoles(smallPeopleAndRoles())],
  ['contributors on a dirty database of two tenants', () => testContributors(new Contributors())],
  ['contributors, by batches of 2 records and 1 row per record', () => testContributors(smallContributors())],
  ['an update where only the case of a uuid changed dates nothing', testUuidCase],
  ['a failure in the middle of the loop raises its own cause', testFailureMidLoop],
  ['down() leaves the dates', testDownDoesNothing],
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
