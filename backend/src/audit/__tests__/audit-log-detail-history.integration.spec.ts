// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { AuditLog } from '../audit.entity';
import { AuditLogsService } from '../audit-logs.service';
import { loadAuditHistoryItem, loadAuditReferences } from '../audit-references';
import { readableFamilies, type ReferenceReader } from '../record-history/families';
import { loadPageContext } from '../record-history/page-context';
import { presentItem } from '../record-history/presenters';
import { RECORD_HISTORY } from '../record-history.inventory';
import type { RecordHistoryChange, RecordHistoryItem } from '../record-history.service';
import { audit, seedHistoryData, seedPerson, type HistorySeed } from './record-history.fixtures';

// The audit log detail of a child row whose payload the field table cannot read (a list of month
// amounts, a set of owners, a set of linked records): `GET /audit-logs/:id` also answers the row as
// the record's History tab presents it, on the record the detail names as the row's record, with
// the references named under the reader's rights. A reader without the module of a linked record
// reads its kind without its name, never "deleted"; every new read names its tenant.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const YEAR = 2026;

const ALL_MODULES: Record<string, string> = {
  organization: 'reader', budget: 'reader', applications: 'reader', infrastructure: 'reader', incidents: 'reader',
  portfolio_projects: 'reader', portfolio_requests: 'reader', contracts: 'reader',
};
const ORGANIZATION_ONLY: Record<string, string> = { organization: 'reader' };

type Entries = {
  amounts: string;
  owners: string;
  incidentAssets: string;
  projectApplications: string;
  supplier: string;
};

async function withRunner<T>(tenantId: string, fn: (runner: QueryRunner) => Promise<T>): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    return await fn(runner);
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

async function writeEntries(runner: QueryRunner, data: HistorySeed): Promise<Entries> {
  const amounts = await audit(runner, {
    table: 'spend_amounts', recordId: data.opexVersion, action: 'update',
    before: [{ period: `${YEAR}-03-01`, planned: 100 }],
    after: [{ period: `${YEAR}-03-01`, planned: 250 }],
  });
  const owners = await audit(runner, {
    table: 'application_owners', recordId: data.application, action: 'update', before: [], after: [`business:${data.owner}`],
  });
  const incidentAssets = await audit(runner, {
    table: 'incident_assets', recordId: data.incident, action: 'update', before: [], after: [data.asset],
  });
  // Written from the project: the record is the project, the payload the set of applications.
  const projectApplications = await audit(runner, {
    table: 'application_projects', recordId: data.project, action: 'update', before: { ids: [] }, after: { ids: [data.application] },
  });
  const supplier = await audit(runner, {
    table: 'suppliers', recordId: data.supplier, action: 'update', before: { name: 'Before' }, after: { name: 'After' },
  });
  return { amounts, owners, incidentAssets, projectApplications, supplier };
}

function detail(runner: QueryRunner, tenantId: string, id: string, permissions: Record<string, string>) {
  return new AuditLogsService(runner.manager.getRepository(AuditLog)).getById(id, {
    manager: runner.manager,
    tenantId,
    reader: { userId: '00000000-0000-4000-8000-000000000001', isAdmin: false, permissions },
  });
}

function change(item: RecordHistoryItem | undefined, field: string): RecordHistoryChange {
  const found = item?.changes.find((candidate) => candidate.field === field);
  assert.ok(found, `a ${field} change in ${JSON.stringify(item)}`);
  return found!;
}

function named(value: unknown, kind: string, label: string) {
  assert.deepEqual(
    { kind: (value as any)?.kind, label: (value as any)?.label, hidden: (value as any)?.hidden },
    { kind, label, hidden: undefined },
    `${kind} named ${label}: ${JSON.stringify(value)}`,
  );
}

function withheld(value: unknown, kind: string) {
  assert.deepEqual(value, { hidden: true, kind }, `${kind} withheld, never deleted: ${JSON.stringify(value)}`);
}

async function testPresented(tenantId: string, data: HistorySeed, entries: Entries) {
  await withRunner(tenantId, async (runner) => {
    const [names] = await runner.query(
      `SELECT (SELECT name FROM applications WHERE tenant_id = $1 AND id = $2) AS application,
              (SELECT name FROM assets WHERE tenant_id = $1 AND id = $3) AS asset,
              (SELECT concat_ws(' ', first_name, last_name) FROM users WHERE tenant_id = $1 AND id = $4) AS owner`,
      [tenantId, data.application, data.asset, data.owner],
    );

    const amounts = await detail(runner, tenantId, entries.amounts, ALL_MODULES);
    assert.equal(amounts.history?.table, 'spend_items', 'the month amounts read on their budget line');
    assert.equal(amounts.history?.item.subject.kind, 'amounts');
    const planned = change(amounts.history?.item, 'planned');
    assert.deepEqual(
      { before: planned.before, after: planned.after, year: planned.year, column: planned.column, months: planned.months },
      { before: '100.00', after: '250.00', year: YEAR, column: 'planned', months: [`${YEAR}-03`] },
    );

    const owners = await detail(runner, tenantId, entries.owners, ALL_MODULES);
    assert.equal(owners.history?.table, 'applications');
    const owner = change(owners.history?.item, 'owner_business');
    assert.equal(owner.event, 'added');
    named(owner.after, 'user', names.owner);

    const incidentAssets = await detail(runner, tenantId, entries.incidentAssets, ALL_MODULES);
    assert.equal(incidentAssets.history?.table, 'incidents');
    const asset = change(incidentAssets.history?.item, 'asset');
    assert.equal(asset.event, 'added');
    named(asset.after, 'asset', names.asset);

    const projectApplications = await detail(runner, tenantId, entries.projectApplications, ALL_MODULES);
    assert.equal(projectApplications.history?.table, 'portfolio_projects', 'a set written from the project reads on the project');
    const application = change(projectApplications.history?.item, 'application');
    assert.equal(application.event, 'added');
    named(application.after, 'application', names.application);

    const supplier = await detail(runner, tenantId, entries.supplier, ALL_MODULES);
    assert.equal(supplier.history, undefined, 'a record\'s own object payload keeps the field table');
  });
  console.log('  amounts, owners, linked records and a set of ids read as the History tab: OK');
}

async function testOrganizationReader(tenantId: string, data: HistorySeed, entries: Entries) {
  await withRunner(tenantId, async (runner) => {
    // A budget line's link set: the line and the technology by their kind, never their name.
    const lineLinks = await audit(runner, {
      table: 'technology_spend_items', recordId: data.technology, action: 'update', before: [], after: [data.opexLine],
    });
    assert.deepEqual(
      (await detail(runner, tenantId, lineLinks, ORGANIZATION_ONLY)).linked_records,
      { [data.opexLine.toLowerCase()]: { hidden: true, kind: 'budget_line' } },
      'a linked budget line reads as its kind without the budget module',
    );
    const named = (await detail(runner, tenantId, lineLinks, ALL_MODULES)).linked_records?.[data.opexLine.toLowerCase()];
    assert.ok(named && 'name' in named && named.name, 'a reader of the budget names the line');

    const amounts = await detail(runner, tenantId, entries.amounts, ORGANIZATION_ONLY);
    const planned = change(amounts.history?.item, 'planned');
    assert.deepEqual({ before: planned.before, after: planned.after, year: planned.year }, { before: '100.00', after: '250.00', year: YEAR });

    const incidentAssets = await detail(runner, tenantId, entries.incidentAssets, ORGANIZATION_ONLY);
    assert.equal(incidentAssets.history?.table, 'incidents');
    withheld(change(incidentAssets.history?.item, 'asset').after, 'asset');

    const projectApplications = await detail(runner, tenantId, entries.projectApplications, ORGANIZATION_ONLY);
    assert.equal(projectApplications.history?.table, 'portfolio_projects', 'the side whose record exists, when none is named');
    withheld(change(projectApplications.history?.item, 'application').after, 'application');
  });
  console.log('  a reader of the organization alone reads the kind, never a name nor "deleted", linked lines included: OK');
}

/** The records of each kind a link set may list, and the table of the record that lists them. */
const LINK_KINDS = {
  application: { table: 'applications', seed: 'application' },
  asset: { table: 'assets', seed: 'asset' },
  contract: { table: 'contracts', seed: 'contractA' },
  project: { table: 'portfolio_projects', seed: 'project' },
  request: { table: 'portfolio_requests', seed: 'request' },
  technology: { table: 'technologies', seed: 'technology' },
} as const;
type LinkKind = keyof typeof LINK_KINDS;

/** The link sets written from either side: the label and its two kinds. */
const LINK_SETS: ReadonlyArray<[string, LinkKind, LinkKind]> = [
  ['application_contracts', 'application', 'contract'],
  ['asset_contracts', 'asset', 'contract'],
  ['application_projects', 'application', 'project'],
  ['asset_projects', 'asset', 'project'],
  ['portfolio_request_applications', 'application', 'request'],
  ['portfolio_request_assets', 'asset', 'request'],
  ['technology_contracts', 'technology', 'contract'],
  ['technology_projects', 'technology', 'project'],
];

/**
 * A link set whose writing record was deleted: the payload lists records of the other kind, so the
 * row reads on the side whose kind the payload lists, never on a record of the first kind in the
 * inventory. With both records gone, nothing is presented.
 */
async function testDeletedRecordSide(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    for (const [label, first, second] of LINK_SETS) {
      for (const [listed, writer] of [[first, second], [second, first]] as const) {
        const listedId = data[LINK_KINDS[listed].seed];
        const entryId = await audit(runner, {
          table: label, recordId: randomUUID(), action: 'update', before: { ids: [] }, after: { ids: [listedId] },
        });
        const read = await detail(runner, tenantId, entryId, ALL_MODULES);
        assert.equal(read.history?.table, LINK_KINDS[writer].table, `${label} written from a deleted ${writer} reads on the ${writer}`);
        const added = change(read.history?.item, listed);
        assert.equal(added.event, 'added', `${label}: the ${listed} is added`);
        const after = added.after as any;
        assert.ok(after?.kind === listed && typeof after.label === 'string' && !after.hidden, `${label}: the ${listed} is named: ${JSON.stringify(after)}`);
      }
      const gone = await audit(runner, {
        table: label, recordId: randomUUID(), action: 'update', before: { ids: [] }, after: { ids: [randomUUID()] },
      });
      assert.equal((await detail(runner, tenantId, gone, ALL_MODULES)).history, undefined, `${label}: both records deleted, nothing presented`);
    }
  });
  console.log('  a link set whose writing record is deleted reads on the side its payload lists: OK');
}

/** The presentation of one entry for one reader, and every statement it sent. */
async function presentWithStatements(
  runner: QueryRunner, tenantId: string, entryId: string, permissions: Record<string, string>,
  userId = '00000000-0000-4000-8000-000000000001',
) {
  const [found] = await runner.query(`SELECT * FROM audit_log WHERE tenant_id = $1 AND id = $2`, [tenantId, entryId]);
  const { manager, statements, params } = capturing(runner);
  const reader: ReferenceReader = { manager, tenantId, userId, isAdmin: false, viewer: { userId, isAdmin: false } };
  const rights = { tenantId, isAdmin: false, permissions };
  const references = await loadAuditReferences(reader, found, readableFamilies(rights));
  const presented = await loadAuditHistoryItem(reader, rights, found, references);
  return { presented, references, statements, params };
}

/** The runner's manager, recording every statement it sends and the values bound to it. */
function capturing(runner: QueryRunner) {
  const statements: string[] = [];
  const params: unknown[] = [];
  const manager = new Proxy(runner.manager, {
    get(target, property, receiver) {
      if (property === 'query') {
        return (sql: string, values?: unknown[]) => {
          statements.push(sql);
          params.push(...(values ?? []).flat());
          return target.query(sql, values);
        };
      }
      return Reflect.get(target, property, receiver);
    },
  }) as EntityManager;
  return { manager, statements, params };
}

/**
 * A reader bounded by their participation reads none of the own data of a record outside it (an
 * application's deployments), as the record's History tab answers them 404; the record they take
 * part in reads it.
 */
async function testParticipationReader(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    const permissions = { applications: 'reader', infrastructure: 'reader' } as const;
    const contributor = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Contributor' }, permissions, { exactRoleName: 'Business Contributor' });
    const [owned] = await runner.query(
      `INSERT INTO applications (tenant_id, name, sequential_id) VALUES ($1, 'Owned App', 'APP-77') RETURNING id`, [tenantId],
    );
    await runner.query(
      `INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'business')`,
      [tenantId, owned.id, contributor.id],
    );
    for (const [application, expected] of [[data.application, false], [owned.id, true]] as const) {
      const [instance] = await runner.query(
        `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [tenantId, application],
      );
      const entryId = await audit(runner, {
        table: 'app_asset_assignments', recordId: randomUUID(), action: 'update',
        before: { app_instance_id: instance.id, ids: [] }, after: { app_instance_id: instance.id, ids: [data.asset] },
      });
      const { presented, statements, references } = await presentWithStatements(runner, tenantId, entryId, permissions, contributor.id);
      assert.equal(presented?.table, 'applications');
      const deployment = references.records?.[instance.id.toLowerCase()];
      if (expected) assert.match(String((deployment as any)?.name), /Owned App/, 'the deployment of the owned application, by its application');
      else withheld(deployment, 'application');
      assert.equal(
        statements.some((sql) => /\bFROM\s+app_instances\b/i.test(sql)), expected,
        expected ? 'the application the contributor owns reads its deployments' : 'an application outside the participation reads none of its deployments',
      );
    }
  });
  console.log('  a reader bounded by participation reads no own data of a record outside it: OK');
}

/** A record of another tenant listed in a payload is never named, and the record's own data is read only when readable. */
async function testForeignIdAndOwnData(tenantId: string, data: HistorySeed, entries: Entries, foreignAsset: string) {
  await withRunner(tenantId, async (runner) => {
    const entryId = await audit(runner, {
      table: 'incident_assets', recordId: data.incident, action: 'update', before: [], after: [data.asset, foreignAsset],
    });
    const read = await detail(runner, tenantId, entryId, ALL_MODULES);
    assert.equal(read.history?.table, 'incidents');
    const text = JSON.stringify(read);
    assert.ok(!text.includes('Foreign Server') && !text.includes('AST-900'), 'a record of another tenant is never named');
    const foreign = read.referenced_records?.[foreignAsset.toLowerCase()];
    assert.ok(!foreign || !('name' in foreign), `no name for a record of another tenant: ${JSON.stringify(foreign)}`);

    // A link set written from a deleted record that lists only a record of another tenant: no side
    // is retained from it, and nothing is presented.
    const foreignSet = await audit(runner, {
      table: 'asset_projects', recordId: randomUUID(), action: 'update', before: { ids: [] }, after: { ids: [foreignAsset] },
    });
    const { presented, statements } = await presentWithStatements(runner, tenantId, foreignSet, ALL_MODULES);
    assert.equal(presented, null, 'no side retained from the ids of another tenant');
    assert.ok(statements.some((sql) => /UNION ALL|WHERE EXISTS/i.test(sql)), 'the payload\'s kinds were looked up');
    // RLS alone would hide the other workspace's record: each branch of the lookup names its tenant.
    const lookup = statements.find((sql) => /UNION ALL/i.test(sql));
    assert.ok(lookup, 'the kinds of the payload are looked up in one statement');
    assert.equal(
      (lookup!.match(/\bWHERE tenant_id = \$1\b/g) ?? []).length, lookup!.split(/UNION ALL/i).length,
      `every branch of the lookup names its tenant: ${lookup}`,
    );

    // The month amounts of a line: its versions are read for a reader of the budget only.
    const versions = (statements: string[]) => statements.some((sql) => /\bFROM\s+spend_versions\b/i.test(sql));
    assert.equal(versions((await presentWithStatements(runner, tenantId, entries.amounts, ALL_MODULES)).statements), true, 'a reader of the budget reads the versions');
    assert.equal(versions((await presentWithStatements(runner, tenantId, entries.amounts, ORGANIZATION_ONLY)).statements), false, 'no version read without the budget');
  });
  console.log('  a record of another tenant is never named; no own data read without the record: OK');
}

function nameOf(read: { referenced_records?: Record<string, unknown> }, id: string): string | null {
  const record = read.referenced_records?.[id.toLowerCase()] as { name?: string | null } | undefined;
  return record && 'name' in record ? record.name ?? null : null;
}

/**
 * The ids the field table showed as "Identifier": a field the History tab hides but whose family is
 * known, a classification stream's category, and a contributor's team and employment type, each
 * named under the right that reads it.
 */
async function testNamedIdentifiers(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    const [category] = await runner.query(`INSERT INTO portfolio_categories (tenant_id, name) VALUES ($1, 'Growth') RETURNING id`, [tenantId]);
    const [otherCategory] = await runner.query(`INSERT INTO portfolio_categories (tenant_id, name) VALUES ($1, 'Run') RETURNING id`, [tenantId]);
    const [stream] = await runner.query(
      `INSERT INTO portfolio_streams (tenant_id, category_id, name) VALUES ($1, $2, 'Stream') RETURNING id`, [tenantId, category.id],
    );
    const [team] = await runner.query(`INSERT INTO portfolio_teams (tenant_id, name) VALUES ($1, 'Data team') RETURNING id`, [tenantId]);
    const [employment] = await runner.query(`INSERT INTO portfolio_employment_types (tenant_id, name) VALUES ($1, 'Contractor') RETURNING id`, [tenantId]);
    const [names] = await runner.query(
      `SELECT (SELECT name FROM suppliers WHERE tenant_id = $1 AND id = $2) AS supplier,
              (SELECT name FROM analytics_categories WHERE tenant_id = $1 AND id = $3) AS category`,
      [tenantId, data.supplier, data.categoryA],
    );

    const write = (table: string, before: Record<string, unknown>, after: Record<string, unknown>) => audit(runner, {
      table, recordId: randomUUID(), action: 'update', before, after,
    });
    const contact = await write('contacts', { supplier_id: null }, { supplier_id: data.supplier });
    const line = await write('spend_items', { analytics_category_id: null }, { analytics_category_id: data.categoryA });
    const time = await write('portfolio_project_time_entries', { logged_by_id: null, hours: 1 }, { logged_by_id: data.owner, hours: 2 });
    const moved = await write('portfolio_streams', { category_id: otherCategory.id }, { category_id: category.id });
    const member = await write('portfolio_team_member_configs', { team_id: null, employment_type_id: null }, { team_id: team.id, employment_type_id: employment.id });
    void stream;

    const everything = { ...ALL_MODULES, suppliers: 'reader', analytics: 'reader', portfolio_settings: 'reader' };
    assert.equal(nameOf(await detail(runner, tenantId, contact, everything), data.supplier), names.supplier, 'a contact\'s supplier');
    assert.equal(nameOf(await detail(runner, tenantId, line, everything), data.categoryA), names.category, 'a line\'s derived category');
    assert.ok(nameOf(await detail(runner, tenantId, time, everything), data.owner), 'the person who logged the time');
    const movedRead = await detail(runner, tenantId, moved, everything);
    assert.deepEqual([nameOf(movedRead, otherCategory.id), nameOf(movedRead, category.id)], ['Run', 'Growth'], 'a moved stream\'s categories');
    const memberRead = await detail(runner, tenantId, member, everything);
    assert.deepEqual([nameOf(memberRead, team.id), nameOf(memberRead, employment.id)], ['Data team', 'Contractor'], 'a contributor\'s team and type');

    // Without the module that reads them, nothing is named.
    assert.equal(nameOf(await detail(runner, tenantId, contact, ORGANIZATION_ONLY), data.supplier), null);
    assert.equal(nameOf(await detail(runner, tenantId, line, ORGANIZATION_ONLY), data.categoryA), null);
    const memberHidden = await detail(runner, tenantId, member, ORGANIZATION_ONLY);
    assert.deepEqual([nameOf(memberHidden, team.id), nameOf(memberHidden, employment.id)], [null, null], 'no team without the portfolio settings');
    // The person who logged the time is named for a reader of the organization alone.
    const taskTime = await write('task_time_entries', { logged_by_id: null, hours: 1 }, { logged_by_id: data.owner, hours: 2 });
    for (const entry of [time, taskTime]) {
      assert.ok(nameOf(await detail(runner, tenantId, entry, ORGANIZATION_ONLY), data.owner), 'the person who logged the time, organization only');
    }
    // No read of the portfolio settings (a contributor's team and type) without their right; a
    // reader who has it reads them. A classification category names for every reader, as its family
    // carries no module and the History tab of a project names it so.
    const settingsRead = (statements: string[]) => statements.some((sql) => /\bFROM\s+portfolio_(teams|employment_types)\b/i.test(sql));
    assert.equal(settingsRead((await presentWithStatements(runner, tenantId, member, ORGANIZATION_ONLY)).statements), false, 'no portfolio settings read without the right');
    assert.equal(settingsRead((await presentWithStatements(runner, tenantId, member, everything)).statements), true, 'a reader of the portfolio settings reads them');
    const movedOrganization = await detail(runner, tenantId, moved, ORGANIZATION_ONLY);
    assert.deepEqual(
      [nameOf(movedOrganization, otherCategory.id), nameOf(movedOrganization, category.id)], ['Run', 'Growth'],
      'both categories of a moved stream name for every reader',
    );

    // Every new read names its tenant.
    const { statements } = await presentWithStatements(runner, tenantId, member, everything);
    for (const sql of statements.filter((query) => /\bFROM\b/i.test(query))) assert.match(sql, /tenant_id/, `a read without its tenant: ${sql}`);
  });
  console.log('  hidden fields of a known family, a stream\'s category, a contributor\'s team and type are named under their right: OK');
}


/**
 * The ids of labels outside the record history: the Netbox matches (a site into a location, a
 * cluster into an asset), an activity's record, a team's parent, a former task's record. Each is
 * named by its reference for a reader of its family, reads as its kind for the others, says
 * "deleted" when the workspace holds no such record, and never names a record of another workspace;
 * every read names its tenant and takes the ids of a family at once.
 */
async function testOutsideHistoryIds(tenantId: string, data: HistorySeed, foreignAsset: string) {
  await withRunner(tenantId, async (runner) => {
    const [names] = await runner.query(
      `SELECT (SELECT name FROM locations WHERE tenant_id = $1 AND id = $2) AS location,
              (SELECT name FROM assets WHERE tenant_id = $1 AND id = $3) AS asset`,
      [tenantId, data.location, data.asset],
    );
    const gone = randomUUID();
    const write = (table: string, before: Record<string, unknown>, after: Record<string, unknown>) => audit(runner, {
      table, recordId: randomUUID(), action: 'update', before, after,
    });
    const matches = (clusters: Record<string, string>) => write(
      'ai_adapter_configs',
      { role_map: {}, site_map: {}, os_map: {}, cluster_map: {}, cluster_names: {} },
      {
        role_map: { 'web-server': 'physical_server' }, site_map: { 'paris-dc': data.location, 'lyon-dc': gone }, os_map: {},
        cluster_map: clusters, cluster_names: Object.fromEntries(Object.keys(clusters).map((key) => [key, `Cluster ${key}`])),
      },
    );
    const netbox = await matches({ 12: data.asset, 14: foreignAsset });
    const everything = { ...ALL_MODULES, locations: 'reader', tasks: 'reader', portfolio_settings: 'reader' };

    const read = await detail(runner, tenantId, netbox, everything);
    assert.deepEqual([nameOf(read, data.location), nameOf(read, data.asset)], [names.location, names.asset], 'a site and a cluster named by their records');
    assert.deepEqual(read.referenced_records?.[gone], { deleted: true }, 'a site matched to a deleted location');
    const foreign = read.referenced_records?.[foreignAsset.toLowerCase()];
    assert.ok(foreign && !('name' in foreign), `a cluster matched to a record of another workspace is not named: ${JSON.stringify(foreign)}`);
    assert.ok(!JSON.stringify(read).includes('Foreign Server') && !JSON.stringify(read).includes('AST-900'), 'nothing of another workspace');

    const hidden = await detail(runner, tenantId, netbox, ORGANIZATION_ONLY);
    withheld(hidden.referenced_records?.[data.location.toLowerCase()], 'location');
    withheld(hidden.referenced_records?.[data.asset.toLowerCase()], 'asset');
    withheld(hidden.referenced_records?.[gone], 'location');

    // A record of another workspace answers exactly as a deleted record and an unknown id: deleted
    // for a reader of the family, its kind for the others.
    const [removed] = await runner.query(
      `INSERT INTO assets (tenant_id, name, asset_reference, kind, environment) VALUES ($1, 'Removed', 'AST-3', 'server', 'prod') RETURNING id`, [tenantId],
    );
    await runner.query(`DELETE FROM assets WHERE tenant_id = $1 AND id = $2`, [tenantId, removed.id]);
    const unknown = randomUUID();
    const three = await matches({ 12: foreignAsset, 13: removed.id, 14: unknown });
    for (const [permissions, expected] of [[everything, { deleted: true }], [ORGANIZATION_ONLY, { hidden: true, kind: 'asset' }]] as const) {
      const answered = (await detail(runner, tenantId, three, permissions)).referenced_records ?? {};
      assert.deepEqual(
        [foreignAsset, removed.id, unknown].map((id) => answered[id.toLowerCase()]), [expected, expected, expected],
        'another workspace\'s record, a deleted one and an unknown id answer the same',
      );
    }

    // The subnets of the IT settings, a list of objects, by their location.
    const subnets = await audit(runner, {
      table: 'tenants', recordId: tenantId, action: 'update',
      before: { subnets: [] }, after: { subnets: [{ location_id: data.location, cidr: '10.0.0.0/24', vlan_number: 10 }] },
    });
    assert.equal(nameOf(await detail(runner, tenantId, subnets, everything), data.location), names.location, 'a subnet\'s location');
    withheld((await detail(runner, tenantId, subnets, ORGANIZATION_ONLY)).referenced_records?.[data.location.toLowerCase()], 'location');
    // Only its location is an id: a description that reads as one names and announces nothing.
    const described = await audit(runner, {
      table: 'tenants', recordId: tenantId, action: 'update',
      before: { subnets: [] }, after: { subnets: [{ location_id: data.location, cidr: '10.0.2.0/24', description: data.asset }] },
    });
    for (const permissions of [everything, ORGANIZATION_ONLY]) {
      const answered = (await detail(runner, tenantId, described, permissions)).referenced_records ?? {};
      assert.equal(answered[data.asset.toLowerCase()], undefined, `a description is free text: ${JSON.stringify(answered)}`);
      assert.ok(answered[data.location.toLowerCase()], 'the subnet\'s location is still read');
    }

    // One read per family, whatever the number of ids, each scoped by its tenant.
    const familyReads = (statements: string[]) => statements.filter((sql) => /\bFROM\s+(locations|assets)\b/i.test(sql));
    const [second] = await runner.query(
      `INSERT INTO assets (tenant_id, name, asset_reference, kind, environment) VALUES ($1, 'Server Two', 'AST-2', 'server', 'prod') RETURNING id`, [tenantId],
    );
    const reads = async (clusters: Record<string, string>) => familyReads(
      (await presentWithStatements(runner, tenantId, await matches(clusters), everything)).statements,
    );
    const one = await reads({ 12: data.asset });
    const two = await reads({ 12: data.asset, 13: second.id });
    assert.ok(one.length > 0, 'the matched records are read');
    assert.equal(two.length, one.length, 'the ids of a family are read at once');
    for (const sql of [...two, ...familyReads((await presentWithStatements(runner, tenantId, netbox, everything)).statements)]) {
      assert.match(sql, /tenant_id/, `a read without its tenant: ${sql}`);
    }

    // An activity's record, a team's parent, a former task's line.
    const [parentTeam] = await runner.query(`INSERT INTO portfolio_teams (tenant_id, name) VALUES ($1, 'Platform') RETURNING id`, [tenantId]);
    const [names2] = await runner.query(
      `SELECT (SELECT name FROM portfolio_projects WHERE tenant_id = $1 AND id = $2) AS project,
              (SELECT title FROM tasks WHERE tenant_id = $1 AND id = $3) AS task`,
      [tenantId, data.project, data.task],
    );
    const activity = await write('portfolio_activities', {}, { author_id: data.owner, project_id: data.project, task_id: data.task });
    const team = await write('portfolio_teams', { parent_id: null }, { parent_id: parentTeam.id });
    const legacy = await write('spend_tasks', { related_object_id: null }, { related_object_id: data.opexLine, owner_ids: [data.owner] });
    const activityRead = await detail(runner, tenantId, activity, everything);
    assert.deepEqual([nameOf(activityRead, data.project), nameOf(activityRead, data.task)], [names2.project, names2.task], 'an activity\'s project and task');
    assert.ok(nameOf(activityRead, data.owner), 'an activity\'s author');
    assert.equal(nameOf(await detail(runner, tenantId, team, everything), parentTeam.id), 'Platform', 'a team\'s parent');
    assert.ok(nameOf(await detail(runner, tenantId, legacy, everything), data.opexLine), 'a former task\'s line');
    const activityHidden = await detail(runner, tenantId, activity, ORGANIZATION_ONLY);
    withheld(activityHidden.referenced_records?.[data.project.toLowerCase()], 'project');
    withheld(activityHidden.referenced_records?.[data.task.toLowerCase()], 'task');
    withheld((await detail(runner, tenantId, team, ORGANIZATION_ONLY)).referenced_records?.[parentTeam.id.toLowerCase()], 'team');
    withheld((await detail(runner, tenantId, legacy, ORGANIZATION_ONLY)).referenced_records?.[data.opexLine.toLowerCase()], 'budget_line');
  });
  console.log('  the ids of labels outside the history are named under their right, by family, with their tenant: OK');
}

/**
 * The shapes the screens write that the detail named as "Identifier" or read as nothing: a
 * column's version, a contract's renewal task, a task's record, a deployment, a technology version,
 * an asset's relations, and the owners and countries a file import writes as objects.
 */
async function testWrittenShapes(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    const everything = { ...ALL_MODULES, tasks: 'reader' };
    const write = (table: string, recordId: string, before: unknown, after: unknown) => audit(runner, {
      table, recordId, action: before === null ? 'create' : 'update', before, after,
    });
    const [names] = await runner.query(
      `SELECT (SELECT name FROM applications WHERE tenant_id = $1 AND id = $2) AS application,
              (SELECT name FROM technologies WHERE tenant_id = $1 AND id = $3) AS technology,
              (SELECT title FROM tasks WHERE tenant_id = $1 AND id = $4) AS task,
              (SELECT name FROM contracts WHERE tenant_id = $1 AND id = $5) AS contract,
              (SELECT name FROM assets WHERE tenant_id = $1 AND id = $6) AS asset,
              (SELECT version_name FROM spend_versions WHERE tenant_id = $1 AND id = $7) AS version`,
      [tenantId, data.application, data.technology, data.task, data.contractA, data.asset, data.opexVersion],
    );
    const [instance] = await runner.query(
      `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'test') RETURNING id`, [tenantId, data.application],
    );
    const [version] = await runner.query(
      `INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, '16.4') RETURNING id`, [tenantId, data.technology],
    );
    const gone = randomUUID();
    const nameIn = async (entryId: string, id: string, permissions: Record<string, string> = everything) => {
      const record = (await detail(runner, tenantId, entryId, permissions)).referenced_records?.[id.toLowerCase()] as any;
      return record && 'name' in record ? [record.ref, record.name].filter(Boolean).join(' ') : record;
    };

    const column = await write('spend_round_inputs', randomUUID(), null, { version_id: data.opexVersion, measure: 'actual', method: 'manual' });
    assert.match(String(await nameIn(column, data.opexVersion)), new RegExp(`${names.version}$`), 'a column\'s version, by its line and its name');
    withheld((await detail(runner, tenantId, column, ORGANIZATION_ONLY)).referenced_records?.[data.opexVersion.toLowerCase()], 'budget_line');

    const renewal = await write('contracts', data.contractA, { renewal_task: null }, { renewal_task: { task_id: data.task, item_number: 5, term_end: '2027-03-31', deadline: '2026-12-31' } });
    assert.match(String(await nameIn(renewal, data.task)), new RegExp(names.task), 'a contract\'s renewal task');

    const task = await write('tasks', randomUUID(), null, { title: 'Decide', related_object_type: 'contract', related_object_id: data.contractA });
    assert.match(String(await nameIn(task, data.contractA)), new RegExp(names.contract), 'a task\'s record, by its type');

    const deployment = await write('app_asset_assignments', randomUUID(), null, { app_instance_id: instance.id, asset_id: data.asset, role: 'virtualization' });
    assert.match(String(await nameIn(deployment, instance.id)), new RegExp(names.application), 'a deployment, by its application');
    withheld((await detail(runner, tenantId, deployment, ORGANIZATION_ONLY)).referenced_records?.[instance.id.toLowerCase()], 'application');
    const goneDeployment = await write('app_asset_assignments', randomUUID(), null, { app_instance_id: gone, asset_id: data.asset });
    assert.deepEqual(await nameIn(goneDeployment, gone), { deleted: true }, 'a deleted deployment');

    const os = await write('asset_technologies', data.technology, null, { asset_id: data.asset, technology_version_id: version.id, source: 'manual' });
    assert.match(String(await nameIn(os, version.id)), new RegExp(`${names.technology} · 16\\.4$`), 'a technology version, by its technology and its label');

    const relations = await write('asset_relations', randomUUID(), { relations: [] }, { relations: [{ related_asset_id: data.asset, relation_type: 'contains' }] });
    assert.match(String(await nameIn(relations, data.asset)), new RegExp(names.asset), 'an asset\'s related asset');

    // Every read names its tenant.
    const { statements } = await presentWithStatements(runner, tenantId, deployment, everything);
    for (const sql of statements.filter((query) => /\bFROM\b/i.test(query))) assert.match(sql, /tenant_id/, `a read without its tenant: ${sql}`);

    // The owners and countries a file import writes as objects read as the screens' strings do.
    const owners = await write('application_owners', data.application, [], [{ user_id: data.owner, owner_type: 'business' }]);
    const ownersRead = await detail(runner, tenantId, owners, ALL_MODULES);
    named(change(ownersRead.history?.item, 'owner_business').after, 'user', (await runner.query(
      `SELECT trim(concat(first_name, ' ', last_name)) AS name FROM users WHERE tenant_id = $1 AND id = $2`, [tenantId, data.owner],
    ))[0].name);
    const residency = await write('application_data_residency', data.application, [], [{ country_iso: 'DE' }, { country_iso: 'FR' }]);
    const countries = (await detail(runner, tenantId, residency, ALL_MODULES)).history?.item.changes.map((entry) => entry.after);
    assert.deepEqual(countries, ['DE', 'FR'], 'the countries a file import writes');
    const sameCountry = await write('application_data_residency', data.application, [{ country_iso: 'fr' }], [{ country_iso: 'FR' }]);
    assert.deepEqual((await detail(runner, tenantId, sameCountry, ALL_MODULES)).history?.item.changes ?? [], [], 'a country stored in lower case is the same country');
  });
  console.log('  a column\'s version, a renewal task, a task\'s record, a deployment, a version, relations and imported sets are named: OK');
}

/**
 * The hidden fields that declare their family (`hidden(reason, family)`): the record's History tab
 * presents none of them and sends none of their ids to the database; only the audit log detail
 * names them.
 */
async function testHiddenFieldsOnHistoryTab(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    const cases = [
      ['contacts', 'contacts', data.contact, 'supplier_id', data.supplier],
      ['spend_items', 'spend_items', data.opexLine, 'analytics_category_id', data.categoryA],
      ['portfolio_projects', 'portfolio_project_time_entries', data.project, 'logged_by_id', data.owner],
      ['tasks', 'task_time_entries', data.task, 'logged_by_id', data.owner],
    ] as const;
    for (const [table, label, recordId, field, id] of cases) {
      const entryId = await audit(runner, {
        table: label, recordId, action: 'update', before: { [field]: null, notes: 'Before' }, after: { [field]: id, notes: 'After' },
      });
      const [row] = await runner.query(
        `SELECT *, created_at::text AS created_at_text FROM audit_log WHERE tenant_id = $1 AND id = $2`, [tenantId, entryId],
      );
      const { manager, params } = capturing(runner);
      const reader: ReferenceReader = { manager, tenantId, userId: data.owner, isAdmin: true, viewer: { userId: data.owner, isAdmin: true } };
      const rights = { tenantId, isAdmin: true, permissions: {} };
      const entry = RECORD_HISTORY[table as keyof typeof RECORD_HISTORY];
      const item = presentItem(row, entry, await loadPageContext(rights, entry, recordId, [row], reader));
      assert.ok(!item.changes.some((change) => change.field === field), `${label}.${field} is not presented: ${JSON.stringify(item.changes)}`);
      assert.ok(!JSON.stringify(item).includes(id), `${label}.${field}: its id is not in the item`);
      assert.ok(!params.some((value) => String(value).toLowerCase() === id.toLowerCase()), `${label}.${field}: its id is never read`);
    }
  });
  console.log('  the History tab presents no hidden field that declares a family, and reads none of their ids: OK');
}

/**
 * Every read of `spend_items` by the detail names the nature of the lines it reads: the existence
 * of a line written as the record of a link set, and the lines a set lists from a deleted record.
 */
async function testLineNature(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    const fromLine = await audit(runner, {
      table: 'application_spend_items', recordId: data.opexLine, parent: { table: 'spend_items', id: data.opexLine },
      action: 'update', before: [], after: [data.application],
    });
    const fromDeleted = await audit(runner, {
      table: 'application_spend_items', recordId: randomUUID(), parent: { table: 'spend_items', id: randomUUID() },
      action: 'update', before: [], after: [data.opexLine],
    });
    const lines: string[] = [];
    for (const [entryId, table] of [[fromLine, 'spend_items'], [fromDeleted, 'applications']] as const) {
      const { presented, statements } = await presentWithStatements(runner, tenantId, entryId, {});
      assert.equal(presented?.table, table, `the link set reads on ${table}`);
      lines.push(...statements.filter((sql) => /\bFROM\s+spend_items\b/i.test(sql)));
    }
    assert.ok(lines.some((sql) => /^\s*SELECT 1 FROM spend_items/i.test(sql)), 'the existence of the line is read');
    assert.ok(lines.some((sql) => /WHERE EXISTS/i.test(sql)), 'the lines the set lists are looked up');
    for (const sql of lines) assert.match(sql, /\bnature\b/, `a read of the budget lines without their nature: ${sql}`);

    // The contract's Budget tab, as it writes (the contract, the line as parent, a set of ids), read
    // through the detail: from the contract, and from a deleted contract whose lines are looked up.
    const fromContract = await audit(runner, {
      table: 'contract_spend_items', recordId: data.contractA, parent: { table: 'spend_items', id: data.opexLine },
      action: 'update', before: { ids: [] }, after: { ids: [data.opexLine] },
    });
    const fromGoneContract = await audit(runner, {
      table: 'contract_spend_items', recordId: randomUUID(), parent: { table: 'spend_items', id: randomUUID() },
      action: 'update', before: { ids: [] }, after: { ids: [data.opexLine] },
    });
    const viaDetail: string[] = [];
    for (const entryId of [fromContract, fromGoneContract]) {
      const { manager, statements } = capturing(runner);
      await new AuditLogsService(runner.manager.getRepository(AuditLog)).getById(entryId, {
        manager, tenantId, reader: { userId: '00000000-0000-4000-8000-000000000001', isAdmin: false, permissions: { contracts: 'reader' } },
      });
      viaDetail.push(...statements.filter((sql) => /\bFROM\s+spend_items\b/i.test(sql)));
    }
    assert.ok(viaDetail.length > 0, 'the detail of the contract\'s lines reads the lines');
    for (const sql of viaDetail) assert.match(sql, /\bnature\b/, `a read of the budget lines without their nature: ${sql}`);
  });
  console.log('  every read of the budget lines names their nature: OK');
}

/**
 * The record a link set reads on, for a reader with no module: the record that exists, else the
 * side whose kind the payload lists; the listed record reads as its kind, never its name.
 */
async function testSideWithoutModule(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    const fromProject = await audit(runner, {
      table: 'application_projects', recordId: data.project, action: 'update', before: { ids: [] }, after: { ids: [data.application] },
    });
    const fromDeleted = await audit(runner, {
      table: 'application_projects', recordId: randomUUID(), action: 'update', before: { ids: [] }, after: { ids: [data.application] },
    });
    for (const [entryId, message] of [[fromProject, 'the side whose record exists'], [fromDeleted, 'the side whose kind the payload lists']] as const) {
      const read = await detail(runner, tenantId, entryId, {});
      assert.equal(read.history?.table, 'portfolio_projects', message);
      withheld(change(read.history?.item, 'application').after, 'application');
    }
    // An id two families ask for reads as the one that may hold it: the project, for a reader of the
    // applications who does not read the portfolio; for a reader of neither, a record.
    const project = data.project.toLowerCase();
    withheld((await detail(runner, tenantId, fromProject, { organization: 'reader', applications: 'reader' })).referenced_records?.[project], 'project');
    withheld((await detail(runner, tenantId, fromProject, {})).referenced_records?.[project], 'record');
  });
  console.log('  a reader with no module reads a link set on the side that exists or that the payload lists: OK');
}

/**
 * A request's converted project, a task's type and a budget line's dimension: named for a reader of
 * their family, read as their kind by the others, never as an id.
 */
async function testConversionTaskTypeAndDimension(tenantId: string, data: HistorySeed) {
  await withRunner(tenantId, async (runner) => {
    const [type] = await runner.query(`INSERT INTO portfolio_task_types (tenant_id, name, code) VALUES ($1, 'Review', 'review') RETURNING id`, [tenantId]);
    const converted = await audit(runner, {
      table: 'portfolio_requests', recordId: data.request, action: 'update',
      before: { converted_to_project_id: null }, after: { converted_to_project_id: data.project },
    });
    const typed = await audit(runner, {
      table: 'tasks', recordId: data.task, action: 'update', before: { task_type_id: null }, after: { task_type_id: type.id },
    });
    const line = await audit(runner, {
      table: 'spend_items', recordId: data.opexLine, action: 'create', before: null, after: { analytics_values: { [data.axis]: data.categoryA } },
    });
    const everything = { ...ALL_MODULES, tasks: 'reader', analytics: 'reader' };
    const record = async (entryId: string, permissions: Record<string, string>, id: string) =>
      (await detail(runner, tenantId, entryId, permissions)).referenced_records?.[id.toLowerCase()];
    assert.deepEqual(await record(converted, everything, data.project), { ref: 'PRJ-7', name: 'Project Alpha' }, 'the converted project');
    assert.deepEqual(await record(typed, everything, type.id), { ref: null, name: 'Review', code: 'review' }, 'the task type, with its code');
    assert.equal(nameOf({ referenced_records: { [data.axis]: await record(line, everything, data.axis) } }, data.axis), 'Cost pool', 'the dimension');
    withheld(await record(converted, ORGANIZATION_ONLY, data.project), 'project');
    withheld(await record(typed, ORGANIZATION_ONLY, type.id), 'task_type');
    withheld(await record(line, ORGANIZATION_ONLY, data.axis), 'analytics_axis');
    withheld(await record(line, ORGANIZATION_ONLY, data.categoryA), 'analytics_category');
  });
  console.log('  a converted project, a task type and a dimension: named for their reader, their kind for the others: OK');
}

/** Every statement the presentation sends names its tenant. */
async function testTenantPredicate(tenantId: string, entries: Entries) {
  await withRunner(tenantId, async (runner) => {
    for (const [id, permissions] of [
      [entries.amounts, ALL_MODULES], [entries.incidentAssets, ALL_MODULES], [entries.projectApplications, ORGANIZATION_ONLY],
    ] as const) {
      const [found] = await runner.query(`SELECT * FROM audit_log WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
      const statements: string[] = [];
      const manager = new Proxy(runner.manager, {
        get(target, property, receiver) {
          if (property === 'query') {
            return (sql: string, params?: unknown[]) => {
              statements.push(sql);
              return target.query(sql, params);
            };
          }
          return Reflect.get(target, property, receiver);
        },
      }) as EntityManager;
      const reader: ReferenceReader = {
        manager, tenantId, userId: '00000000-0000-4000-8000-000000000001', isAdmin: false,
        viewer: { userId: '00000000-0000-4000-8000-000000000001', isAdmin: false },
      };
      const rights = { tenantId, isAdmin: false, permissions };
      const references = await loadAuditReferences(reader, found, readableFamilies(rights));
      const presented = await loadAuditHistoryItem(reader, rights, found, references);
      assert.ok(presented, `entry ${found.table_name} is presented`);
      const reads = statements.filter((sql) => /\bFROM\b/i.test(sql));
      assert.ok(reads.length > 0, 'the presentation reads');
      for (const sql of reads) assert.match(sql, /tenant_id/, `a read without its tenant: ${sql}`);
    }
  });
  console.log('  every read of the presentation names its tenant: OK');
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('audit-log-detail-history');
  const foreignTenant = await createRaceTenant('audit-log-detail-history-foreign');
  try {
    const foreignAsset = await seed(foreignTenant, async (runner) => (await runner.query(
      `INSERT INTO assets (tenant_id, name, asset_reference, kind, environment) VALUES ($1, 'Foreign Server', 'AST-900', 'server', 'prod') RETURNING id`,
      [foreignTenant],
    ))[0].id as string);
    const { data, entries } = await seed(tenantId, async (runner) => {
      const seeded = await seedHistoryData(runner, tenantId);
      return { data: seeded, entries: await writeEntries(runner, seeded) };
    });
    await testPresented(tenantId, data, entries);
    await testOrganizationReader(tenantId, data, entries);
    await testTenantPredicate(tenantId, entries);
    await testDeletedRecordSide(tenantId, data);
    await testParticipationReader(tenantId, data);
    await testForeignIdAndOwnData(tenantId, data, entries, foreignAsset);
    await testNamedIdentifiers(tenantId, data);
    await testOutsideHistoryIds(tenantId, data, foreignAsset);
    await testWrittenShapes(tenantId, data);
    await testHiddenFieldsOnHistoryTab(tenantId, data);
    await testLineNature(tenantId, data);
    await testSideWithoutModule(tenantId, data);
    await testConversionTaskTypeAndDimension(tenantId, data);
    console.log('audit-log-detail-history.integration.spec: ok');
  } finally {
    await dropRaceTenant(foreignTenant);
    await dropRaceTenant(tenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
