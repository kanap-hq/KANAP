// @database-spec
import 'dotenv/config';
import type { QueryRunner } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { RecordHistoryService } from '../../audit/record-history.service';
import { loadReferences } from '../../audit/record-history/families';
import { runLookup } from '../../common/lookup/reference-lookup';
import { Features } from '../../config/features';
import { listContractTechnologies } from '../../contracts/contract-relations';
import { existingRecentItems } from '../../dashboard/recent-items';
import { IncidentRelationsService } from '../../incidents/services/incident-relations.service';
import { DEFAULT_HOSTING_TYPES } from '../../it-ops-settings/it-ops-settings.service';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../../notifications/notifications.constants';
import { NotificationsService } from '../../notifications/notifications.service';
import { assert, inRolledBackTransaction, runSpecs, seedItem, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { listItemTechnologies } from '../../spend/item-technologies';
import { linksInUseSql } from '../../vulnerabilities/inventory-links';
import { VulnerabilitiesService, type ApplicationsAccess } from '../../vulnerabilities/vulnerabilities.service';
import { VulnerabilityNotificationsService } from '../../vulnerabilities/vulnerability-notifications.service';
import { applicationVulnerabilityCounts, assetVulnerabilityCounts } from '../../vulnerabilities/vulnerability-reach-counts';
import { VulnerabilityReachService } from '../../vulnerabilities/vulnerability-reach.service';
import { VulnerabilityUpdatesService } from '../../vulnerabilities/vulnerability-updates.service';
import { VulnerabilityMatchService } from '../../vulnerabilities/vulnerability-match.service';
import { EndOfSupportService } from '../reports/end-of-support.service';
import type { SoftwareKind } from '../software-kind';
import { TECHNOLOGY_LOOKUP, UTILITY_LOOKUP } from '../technologies.controller';
import { TechnologiesDeleteService } from '../technologies-delete.service';
import { TechnologiesService } from '../technologies.service';
import { TechnologyLinksCsvService } from '../technology-links-csv.service';
import { UtilitiesService } from '../utilities.service';
import { application, asset, assign, installed, one, services, version } from './technologies.fixtures';

// Who reads which kind of software, against a real database, in transactions rolled back at the end.
// Three rows of near names (a technology, a utility, the software of an application) are on the same
// server, on the same contract, budget line and incident, each with its own CVE and an ended version;
// a second application runs on that server too. Every list, export, picker, report, search, counter
// and e-mail is asked what it says of them, in the tenant and from the next one.

const CVE: Record<SoftwareKind, string> = { technology: 'CVE-2094-61001', utility: 'CVE-2094-61002', application: 'CVE-2094-61003' };
const ALL: ApplicationsAccess = { scope: undefined };
const sorted = (values: Array<string | null | undefined>) => values.map(String).sort();

async function software(runner: QueryRunner, tenantId: string, number: number, kind: SoftwareKind, name: string) {
  return one(runner, `INSERT INTO technologies (tenant_id, item_number, kind, name, editor) VALUES ($1, $2, $3, $4, 'Atlas Corp') RETURNING id`, [tenantId, number, kind, name]);
}

async function open(runner: QueryRunner, tenantId: string, technologyId: string, versionId: string | null, cveId: string) {
  await runner.query(
    `INSERT INTO technology_vulnerabilities (tenant_id, technology_id, technology_version_id, cve_id, match_basis, state, detected_at)
     VALUES ($1, $2, $3, $4, $5, 'to_review', now() - interval '1 hour')`,
    [tenantId, technologyId, versionId, cveId, versionId ? 'version_in_range' : 'version_unknown'],
  );
}

async function person(runner: QueryRunner, tenantId: string, name: string) {
  const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, `Role ${name}`]);
  await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'infrastructure', 'reader')`, [tenantId, role]);
  return one(runner,
    `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, $3, 'Spec', $4, 'enabled') RETURNING id`,
    [tenantId, role, name, `${name.toLowerCase()}.${tenantId.slice(0, 8)}@example.invalid`]);
}

async function seed(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  for (const id of Object.values(CVE)) {
    await runner.query(
      `INSERT INTO vulnerability_cves (cve_id, summary, cvss_score, severity, published_at) VALUES ($1, 'Spec flaw', 9.8, 'critical', now() - interval '2 days') ON CONFLICT (cve_id) DO NOTHING`, [id]);
  }
  const ids: Record<SoftwareKind, string> = {
    technology: await software(runner, tenantId, 1, 'technology', 'Atlas Server'),
    utility: await software(runner, tenantId, 2, 'utility', 'Atlas Agent'),
    application: await software(runner, tenantId, 3, 'application', 'Atlas Suite'),
  };
  const versions = {} as Record<SoftwareKind, string>;
  const server = await asset(runner, tenantId, 'SRV-1');
  const app = await application(runner, tenantId, 'Atlas');
  const neighbour = await application(runner, tenantId, 'Borealis');
  await runner.query(`INSERT INTO item_sequences (tenant_id, entity_type, next_val) VALUES ($1, 'technology', 4)`, [tenantId]);
  for (const kind of ['technology', 'utility', 'application'] as const) {
    versions[kind] = await version(runner, tenantId, ids[kind], '1.0', '2020-01-01');
    await installed(runner, tenantId, server, ids[kind], versions[kind]);
    await open(runner, tenantId, ids[kind], versions[kind], CVE[kind]);
  }
  await assign(runner, tenantId, app, server);
  await assign(runner, tenantId, neighbour, server);
  // What makes the third row the software of « Atlas »: a link, here without a version.
  await runner.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id) VALUES ($1, $2, $3)`, [tenantId, app, ids.application]);

  const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Spec Co', 'FR', 'Lyon') RETURNING id`, [tenantId]);
  const supplier = await one(runner, `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Atlas Corp') RETURNING id`, [tenantId]);
  const contract = await one(runner, `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date) VALUES ($1, 'Atlas support', $2, $3, DATE '2026-01-01') RETURNING id`, [tenantId, company, supplier]);
  const incident = await one(runner, `INSERT INTO incidents (tenant_id, item_number, title, severity, confidential, status) VALUES ($1, 1, 'Outage', 'low', false, 'open') RETURNING id`, [tenantId]);
  const line = await seedItem(runner, 'opex', tenantId, 1, 'Atlas licences');
  // The third row has no record: nothing links it, and a row that would is not shown.
  for (const id of Object.values(ids)) {
    await runner.query(`INSERT INTO technology_contracts (tenant_id, technology_id, contract_id) VALUES ($1, $2, $3)`, [tenantId, id, contract]);
    await runner.query(`INSERT INTO incident_technologies (tenant_id, technology_id, incident_id) VALUES ($1, $2, $3)`, [tenantId, id, incident]);
    await runner.query(`INSERT INTO technology_spend_items (tenant_id, technology_id, spend_item_id) VALUES ($1, $2, $3)`, [tenantId, id, line]);
  }
  return { tenantId, ids, versions, server, app, neighbour, contract, incident, line };
}

type Seed = Awaited<ReturnType<typeof seed>>;

function built() {
  const base = services();
  const vulnerabilities = new VulnerabilitiesService(base.reach, {} as any, { log: async () => undefined } as any);
  return {
    ...base,
    utilities: new UtilitiesService(base.technologies, base.reach),
    deletes: new TechnologiesDeleteService({ log: async () => undefined } as any, { deleteObject: async () => undefined } as any),
    vulnerabilities,
    updates: new VulnerabilityUpdatesService(vulnerabilities, new VulnerabilityMatchService()),
    reachOf: new VulnerabilityReachService(base.reach),
    files: new TechnologyLinksCsvService(base.links, undefined as any),
    incidents: new IncidentRelationsService(undefined as any, { log: async () => undefined } as any),
    report: new EndOfSupportService(base.reach, { getSettings: async () => ({ serverKinds: [], hostingTypes: DEFAULT_HOSTING_TYPES }) } as any),
  };
}

/** Two tenants with the same three rows; the assertions run on the first, the second must never appear. */
function inTenant(fn: (runner: QueryRunner, mine: Seed, other: Seed) => Promise<void>) {
  return inRolledBackTransaction(async (runner) => {
    const previous = (Features as any).VULNERABILITY_FEED_ENABLED;
    (Features as any).VULNERABILITY_FEED_ENABLED = true;
    try {
      const other = await seed(runner, 'kinds-other');
      const mine = await seed(runner, 'kinds-mine');
      await fn(runner, mine, other);
    } finally {
      (Features as any).VULNERABILITY_FEED_ENABLED = previous;
    }
  });
}

const movedTo = (kind: SoftwareKind, reference: string | null) => (error: any) => {
  assert.equal(error.getStatus?.(), 404);
  assert.deepEqual({ code: error.getResponse().code, moved_to: error.getResponse().moved_to }, { code: 'SOFTWARE_TYPE_CHANGED', moved_to: { kind, reference } });
  return true;
};

async function testLists() {
  await inTenant(async (runner, mine) => {
    const { technologies, utilities } = built();
    const opts = { manager: runner.manager, tenantId: mine.tenantId };
    const asUtility = { ...opts, kind: 'utility' as const };

    const techs = await technologies.list({ q: 'atlas' }, opts);
    assert.deepEqual([techs.total, techs.items.map((row) => row.reference)], [1, ['TEC-1']]);
    const list = await utilities.list({ q: 'atlas' }, opts);
    assert.equal(list.total, 1);
    const [row] = list.items;
    assert.deepEqual(
      { reference: row.reference, name: row.name, editor: row.editor, versions: row.versions, servers: row.servers, review: row.vulnerabilities_to_review, alerts: row.vulnerability_alerts },
      { reference: 'UTI-2', name: 'Atlas Agent', editor: 'Atlas Corp', versions: [{ id: mine.versions.utility, label: '1.0', servers: 1 }], servers: 1, review: 1, alerts: true },
    );
    assert.equal((await utilities.list({ q: 'TEC-1' }, opts)).total, 0, 'a reference of the other kind finds nothing');
    assert.deepEqual((await technologies.listIds({}, opts)).refs, ['TEC-1']);
    assert.deepEqual((await technologies.listIds({}, asUtility)).refs, ['UTI-2']);
    await runner.query(`UPDATE technologies SET editor = 'Suite Corp' WHERE tenant_id = $1 AND id = $2`, [mine.tenantId, mine.ids.application]);
    assert.deepEqual(await technologies.filterValues('editor', opts), { editor: ['Atlas Corp'] }, 'an editor only an application has is no value of the list');

    const csv = (await utilities.exportList({}, 'en', opts, 'csv')).content;
    assert.match(csv, /UTI-2[;,]Atlas Agent[;,]Atlas Corp[;,]1\.0[;,]1[;,]1[;,]Yes/);
    assert.doesNotMatch(csv, /Atlas Server|Atlas Suite/);
    assert.equal((await utilities.exportList({}, 'en', opts, 'xlsx')).rows, 1);

    // Each record under its own address; the other kinds say where it is.
    assert.equal((await technologies.get('UTI-2', asUtility)).id, mine.ids.utility);
    assert.equal((await technologies.get('TEC-2', asUtility)).id, mine.ids.utility, 'the number names the row whichever its kind');
    await assert.rejects(technologies.get('TEC-2', opts), movedTo('utility', 'UTI-2'));
    await assert.rejects(technologies.get(mine.ids.technology, asUtility), movedTo('technology', 'TEC-1'));
    const [{ ref }] = await runner.query(`SELECT sequential_id AS ref FROM applications WHERE id = $1`, [mine.app]);
    await assert.rejects(technologies.get(mine.ids.application, asUtility), movedTo('application', ref));

    // The pickers offer their own kind; a value already chosen is still named.
    const pick = async (spec: typeof TECHNOLOGY_LOOKUP, request: object) => (await runLookup<{ reference: string | null }>(runner.manager, mine.tenantId, spec, request)).items.map((item) => item.reference);
    assert.deepEqual(await pick(TECHNOLOGY_LOOKUP, { q: 'atlas' }), ['TEC-1']);
    assert.deepEqual(await pick(UTILITY_LOOKUP, { q: 'atlas' }), ['UTI-2']);
    assert.deepEqual(await pick(TECHNOLOGY_LOOKUP, { ids: [mine.ids.utility] }), ['UTI-2']);
  });
}

async function testWrites() {
  await inTenant(async (runner, mine, other) => {
    const { technologies, links, deletes } = built();
    const opts = { manager: runner.manager, tenantId: mine.tenantId };
    const asUtility = { ...opts, kind: 'utility' as const };

    const created = await technologies.create({ name: 'Notes', editor: 'Spec', family: 'database', lifecycle: 'retired', notes: 'kept' }, asUtility);
    assert.match(String(created.reference), /^UTI-\d+$/);
    assert.deepEqual([created.kind, created.family, created.lifecycle, created.notes], ['utility', 'other', 'active', 'kept'], 'the fields a utility does not have are ignored');
    assert.equal(created.vulnerability_alerts, false, 'a utility is out of the alerts until the setting says otherwise');
    await assert.rejects(technologies.create({ name: 'notes' }, opts), /A utility with this name already exists/);
    await assert.rejects(technologies.create({ name: 'atlas server' }, asUtility), /A technology with this name already exists/);
    assert.equal((await technologies.create({ name: 'Atlas Suite' }, opts)).kind, 'technology', 'the software of an application holds no name of the lists');

    // What tracks a record takes both kinds and never the software of an application; the governance takes technologies alone.
    await technologies.createVersion(mine.ids.utility, { label: '2.0' }, opts);
    await technologies.setVulnerabilityAlerts(mine.ids.utility, false, opts);
    assert.equal((await links.assetsOfTechnology(mine.ids.utility, opts)).items.length, 1);
    await assert.rejects(technologies.createVersion(mine.ids.application, { label: '2.0' }, opts), (error: any) => error.getStatus?.() === 404);
    for (const refused of [
      () => technologies.createLink(mine.ids.utility, { url: 'https://example.invalid' }, opts),
      () => technologies.bulkReplaceOwners(mine.ids.utility, [], opts),
      () => technologies.update(mine.ids.utility, { name: 'Taken over' }, opts),
      () => deletes.delete(mine.ids.utility, opts),
    ]) await assert.rejects(refused, movedTo('utility', 'UTI-2'));
    await assert.rejects(deletes.delete(mine.ids.technology, asUtility), movedTo('technology', 'TEC-1'));

    // The next tenant's utility is not found, by its id as by its number.
    await assert.rejects(technologies.get(other.ids.utility, asUtility), (error: any) => error.getStatus?.() === 404 && !error.getResponse().moved_to);
    const bulk = await deletes.bulkDelete([mine.ids.utility, mine.ids.technology, other.ids.utility], asUtility);
    assert.deepEqual([bulk.deleted, sorted(bulk.failed.map((row) => row.id))], [[mine.ids.utility], sorted([mine.ids.technology, other.ids.utility])]);
    await setTenant(runner, other.tenantId);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM technologies WHERE id = $1`, [other.ids.utility]))[0].n, 1);
  });
}

async function testLinkedRecords() {
  await inTenant(async (runner, mine) => {
    const { links, files, incidents } = built();
    const { tenantId } = mine;
    const opts = { manager: runner.manager, tenantId };
    const linked = [['utility', 'UTI-2'], ['technology', 'TEC-1']];
    const seen = (rows: Array<{ kind?: string; reference?: string | null }>) => rows.map((row) => [row.kind, row.reference]);
    assert.deepEqual(seen((await listContractTechnologies(runner.manager, { id: mine.contract, tenant_id: tenantId } as any)).items), linked);
    assert.deepEqual(seen((await listItemTechnologies(runner.manager, { id: mine.line, tenant_id: tenantId })).items), linked);
    const relations = await incidents.getRelations(mine.incident, { ...opts, technologies: true, viewer: { userId: null, isAdmin: true } } as any);
    assert.deepEqual(seen(relations.technologies!), linked);

    // A server: the three of them, the software of an application under the applications the person reads.
    const [{ ref }] = await runner.query(`SELECT sequential_id AS ref FROM applications WHERE id = $1`, [mine.app]);
    const onServer = async (access: ApplicationsAccess) => (await links.technologiesOfAsset(mine.server, opts, access)).items
      .map((item: any) => [item.technology.kind, item.technology.reference, item.software_of.map((row: any) => row.reference)]);
    assert.deepEqual(sorted((await onServer(ALL)).map((row) => JSON.stringify(row))), sorted([
      JSON.stringify(['technology', 'TEC-1', []]), JSON.stringify(['utility', 'UTI-2', []]), JSON.stringify(['application', null, [ref]]),
    ]));
    assert.deepEqual((await onServer(null)).flatMap(([, , of]) => of), [], 'no application is named to a person who reads none');

    const file = (await files.exportAssetLinks('data', { ...opts } as any)).content;
    assert.match(file, /TEC-1/);
    assert.doesNotMatch(file, /Atlas Agent|Atlas Suite/, 'the file of the technologies of the servers');

    const recent = await existingRecentItems(runner.manager, tenantId, [
      { type: 'technology', id: mine.ids.technology }, { type: 'technology', id: mine.ids.utility },
      { type: 'utility', id: mine.ids.utility }, { type: 'utility', id: mine.ids.application },
    ]);
    assert.deepEqual(sorted(recent.existing.map((item) => `${item.type}:${item.id}`)), sorted([`technology:${mine.ids.technology}`, `utility:${mine.ids.utility}`]));

    await runner.query(`SELECT search_index_refresh_technologies($1::uuid, NULL)`, [tenantId]);
    const indexed = await runner.query(`SELECT entity_type, ref_prefix, label FROM search_index WHERE tenant_id = $1 AND entity_id = ANY($2::uuid[]) ORDER BY label`, [tenantId, Object.values(mine.ids)]);
    assert.deepEqual(indexed, [
      { entity_type: 'utilities', ref_prefix: 'UTI', label: 'Atlas Agent' },
      { entity_type: 'technologies', ref_prefix: 'TEC', label: 'Atlas Server' },
    ]);
  });
}

/** The history of the three is read by the same route, each named by its own reference. */
async function testHistory() {
  await inTenant(async (runner, mine, other) => {
    const { tenantId, ids } = mine;
    const technologies = new TechnologiesService(new AuditService(undefined as any), { getSettings: async () => ({}), getSettingsForWrite: async () => ({}) } as any, built().reach, undefined as any);
    await technologies.update(ids.utility, { notes: 'Spec note' }, { manager: runner.manager, tenantId, kind: 'utility' });
    const ctx = { manager: runner.manager, tenantId, userId: '', isAdmin: true, permissions: new Map(), viewer: { userId: null, isAdmin: true } } as any;
    const history = (id: string) => new RecordHistoryService().list(ctx, 'technologies', id);
    assert.deepEqual((await history(ids.utility)).items.flatMap((item) => item.changes.map((change: any) => [change.field, change.after])), [['notes', 'Spec note']]);
    await assert.rejects(history(other.ids.utility), (error: any) => error.getStatus?.() === 404);
    const named = (await loadReferences(ctx, new Map([['technology', new Set(Object.values(ids))]]), { technology: true } as any)).get('technology')!;
    assert.deepEqual((['technology', 'utility', 'application'] as const).map((kind) => named.get(ids[kind])!.reference), ['TEC-1', 'UTI-2', null]);
  });
}

async function testEndOfSupport() {
  await inTenant(async (runner, mine) => {
    const { report } = built();
    const opts = { manager: runner.manager, tenantId: mine.tenantId } as any;
    const read = async (access: ApplicationsAccess = ALL) => (await report.deadlines({}, opts, access)).items
      .map((row) => [row.type, row.item_name, row.version, row.date]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    assert.deepEqual(await read(), [
      ['application', 'Atlas', '1.0', '2020-01-01'],
      ['technology', 'Atlas Server', '1.0', '2020-01-01'],
    ], 'no utility, and the software of an application under its name');
    assert.deepEqual((await read(null)).map((row) => row[1]), ['Atlas Server'], 'an application is not named to a person who reads none');
    await runner.query(`UPDATE applications SET end_of_support_date = DATE '2021-02-03' WHERE id = $1`, [mine.app]);
    assert.deepEqual((await read())[0].filter((_, at) => at !== 2), ['application', 'Atlas', '2021-02-03'], 'the date typed on the application wins');
    await runner.query(`UPDATE applications SET end_of_support_date = (CURRENT_DATE + interval '20 years')::date WHERE id = $1`, [mine.app]);
    assert.deepEqual((await read()).map((row) => row[1]), ['Atlas Server'], 'also when it puts the application out of the report');
    const gaps = await report.gaps(opts, ALL);
    assert.doesNotMatch(JSON.stringify(gaps), /Atlas Agent|Atlas Suite/);
  });
}

async function testVulnerabilities() {
  await inTenant(async (runner, mine, other) => {
    const { vulnerabilities, updates, reachOf } = built();
    const opts = { manager: runner.manager, tenantId: mine.tenantId };
    const [{ ref }] = await runner.query(`SELECT sequential_id AS ref FROM applications WHERE id = $1`, [mine.app]);
    const only = (kinds: string[]) => ({ filters: JSON.stringify({ kind: { filterType: 'set', values: kinds } }) });
    const list = async (filters: object, access: ApplicationsAccess = ALL) => (await vulnerabilities.list(filters, opts, access)).items
      .filter((item) => Object.values(CVE).includes(item.cve_id)) as any[];
    const rows = await list({});
    const row = (kind: SoftwareKind, from = rows) => from.find((item) => item.cve_id === CVE[kind]);
    assert.equal(rows.length, 3);
    assert.deepEqual(row('technology').technology, { ...row('technology').technology, kind: 'technology', reference: 'TEC-1', name: 'Atlas Server' });
    assert.deepEqual(row('utility').technology, { ...row('utility').technology, kind: 'utility', reference: 'UTI-2', name: 'Atlas Agent' });
    assert.deepEqual(row('application').technology, { ...row('application').technology, kind: 'application', reference: null, name: 'Atlas Suite' });
    assert.deepEqual([row('technology').software_of, row('application').software_of], [[], [{ id: mine.app, reference: ref, name: 'Atlas' }]]);
    assert.deepEqual(row('application', await list({}, null)).software_of, [], 'the row stays, its application is not named');

    assert.deepEqual(sorted((await list(only(['utility', 'application']))).map((item) => item.technology.kind)), ['application', 'utility']);
    assert.deepEqual(await list(only(['nothing'])), []);
    assert.deepEqual((await vulnerabilities.filterValues({ fields: 'kind' } as any, opts, ALL) as any).kind, ['technology', 'utility', 'application']);

    const file = (await vulnerabilities.exportCsv(only(['application']), 'en', opts, ALL)).content;
    assert.match(file, new RegExp(`Application[;,]${ref} Atlas`));
    assert.doesNotMatch(file, /Atlas Server|Atlas Agent/);
    const work = (await updates.list({}, opts, ALL)).items.filter((item) => item.technology && Object.values(mine.ids).includes(item.technology.id));
    assert.deepEqual(sorted(work.map((item) => `${item.technology!.kind}:${item.technology!.reference}`)), sorted(['technology:TEC-1', 'utility:UTI-2', 'application:null']));

    const onServer = await reachOf.ofAsset(mine.server, opts as any, ALL) as any;
    assert.deepEqual(sorted(onServer.rows.map((item: any) => item.technology.kind)), ['application', 'technology', 'utility']);
    // The state of a row is changed whatever its kind, and only in its own tenant.
    await vulnerabilities.update(mine.ids.application, CVE.application, { state: 'handled', technology_version_id: mine.versions.application }, opts);
    await assert.rejects(vulnerabilities.update(other.ids.application, CVE.application, { state: 'handled', technology_version_id: other.versions.application }, opts), (error: any) => error.getStatus?.() === 404);
  });
}

async function testCounters() {
  await inTenant(async (runner, mine) => {
    const { reachOf, vulnerabilities } = built();
    const { tenantId, ids, server, app, neighbour } = mine;
    const opts = { manager: runner.manager, tenantId };
    const open = async () => {
      const [apps, servers] = [await applicationVulnerabilityCounts(runner.manager, tenantId, [app, neighbour]), await assetVulnerabilityCounts(runner.manager, tenantId, [server])];
      return { server: servers.get(server)?.open, app: apps.get(app)?.open, neighbour: apps.get(neighbour)?.open };
    };
    const listed = async (application: string) => (await vulnerabilities.list({ application } as any, opts, ALL)).items.map((item: any) => item.technology.kind).sort();
    const recorded = async (application: string) => sorted((await reachOf.ofApplication(application, opts as any, ALL) as any).rows.map((item: any) => item.technology.kind));

    assert.deepEqual(await open(), { server: 3, app: 2, neighbour: 1 }, 'its own software and its technologies, neither the utilities of its server nor the software of the other application');
    assert.deepEqual([await listed(app), await listed(neighbour)], [['application', 'technology'], ['technology']], 'the list says what the counter says');
    assert.deepEqual([await recorded(app), await recorded(neighbour)], [['application', 'technology'], ['technology']], 'and the record too');

    // A CVE of the row without version: the server names the version, so the link of the application does not add it.
    await runner.query(
      `INSERT INTO technology_vulnerabilities (tenant_id, technology_id, technology_version_id, cve_id, match_basis, state, detected_at)
       VALUES ($1, $2, NULL, $3, 'version_unknown', 'to_review', now())`, [tenantId, ids.application, CVE.utility]);
    assert.equal((await open()).app, 2);
    const matched = async () => (await runner.query(linksInUseSql('$1', '$2::uuid[]'), [tenantId, [ids.application]])).map((link: any) => link.technology_version_id);
    assert.deepEqual(await matched(), [mine.versions.application], 'the matching compares the version of the server alone');
    // The server no longer carries it: the link speaks for the application, with the row without version.
    await runner.query(`UPDATE assets SET status = 'retired' WHERE tenant_id = $1 AND id = $2`, [tenantId, server]);
    assert.deepEqual([(await open()).app, await listed(app)], [1, ['application']]);
    assert.deepEqual(await matched(), [null]);

    // A utility the application declares is one of its own.
    await runner.query(`UPDATE assets SET status = 'active' WHERE tenant_id = $1 AND id = $2`, [tenantId, server]);
    await runner.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id) VALUES ($1, $2, $3, $4)`, [tenantId, neighbour, ids.utility, mine.versions.utility]);
    assert.deepEqual([(await open()).neighbour, await listed(neighbour)], [2, ['technology', 'utility']]);
    // A software two applications share is told to both.
    await runner.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id) VALUES ($1, $2, $3)`, [tenantId, neighbour, ids.application]);
    assert.deepEqual([(await open()).neighbour, await listed(neighbour)], [3, ['application', 'technology', 'utility']]);
  });
}

async function testRecipients() {
  await inTenant(async (runner, mine) => {
    const { tenantId, ids } = mine;
    const [tess, uma, axel, bruno] = [await person(runner, tenantId, 'Tess'), await person(runner, tenantId, 'Uma'), await person(runner, tenantId, 'Axel'), await person(runner, tenantId, 'Bruno')];
    const owner = (technologyId: string, userId: string) => runner.query(`INSERT INTO technology_owners (tenant_id, technology_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [tenantId, technologyId, userId]);
    await owner(ids.technology, tess);
    // It was a technology with an owner once: the utility has none.
    await owner(ids.utility, uma);
    await runner.query(`INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'it'), ($1, $4, $5, 'it')`, [tenantId, mine.app, axel, mine.neighbour, bruno]);
    const notifications = new NotificationsService(undefined as any, undefined as any, undefined as any, { getForUser: async () => ({ ...DEFAULT_NOTIFICATION_PREFERENCES, emails_enabled: true }) } as any);
    // Rows of an earlier run, whose CVE this run collected as critical.
    const [{ t }] = await runner.query(`SELECT now() AS t`);
    const digests = await new VulnerabilityNotificationsService(notifications).claim(runner.manager, tenantId, new Date(t).toISOString(), Object.values(CVE).map((cveId) => ({ cveId, before: 'low' })) as any);
    const told = digests.map((digest) => JSON.stringify(digest));
    const toldOf = (cve: string) => told.filter((digest) => digest.includes(cve));
    assert.equal(digests.length, 2, 'the owner of the technology, the owner of the application');
    assert.ok(toldOf(CVE.technology).every((digest) => digest.includes('tess.')) && toldOf(CVE.technology).length === 1);
    assert.ok(toldOf(CVE.application).every((digest) => digest.includes('axel.')) && toldOf(CVE.application).length === 1);
    assert.deepEqual(toldOf(CVE.utility), [], 'nobody owns a utility');
    assert.doesNotMatch(told.join(), /TEC-3|UTI-3/, 'the software of an application has no reference to show');
  });
}

async function testOtherTenant() {
  await inTenant(async (runner, mine, other) => {
    const { technologies, utilities, vulnerabilities, report } = built();
    // Read as a third, empty tenant with the ids of the two others at hand: nothing is found.
    const tenantId = await seedTenant(runner, 'kinds-empty');
    await setTenant(runner, tenantId);
    const opts = { manager: runner.manager, tenantId };
    assert.equal((await technologies.list({}, opts)).total, 0);
    assert.equal((await utilities.list({}, opts)).total, 0);
    assert.equal((await vulnerabilities.list({}, opts, ALL)).total, 0);
    assert.deepEqual((await report.deadlines({}, opts as any, ALL)).items, []);
    assert.deepEqual((await existingRecentItems(runner.manager, tenantId, [{ type: 'utility', id: mine.ids.utility }, { type: 'utility', id: other.ids.utility }])).existing, []);
    assert.equal((await applicationVulnerabilityCounts(runner.manager, tenantId, [mine.app])).get(mine.app)?.open ?? 0, 0);
    await assert.rejects(technologies.get(mine.ids.utility, { ...opts, kind: 'utility' }), (error: any) => error.getStatus?.() === 404 && !error.getResponse().moved_to);
  });
}

void runSpecs('software-kinds-reads.integration.spec', [
  ['lists, exports, pickers and records', testLists],
  ['writes and their refusals', testWrites],
  ['records that link the software', testLinkedRecords],
  ['history', testHistory],
  ['end of support', testEndOfSupport],
  ['vulnerabilities', testVulnerabilities],
  ['counters', testCounters],
  ['recipients', testRecipients],
  ['another tenant', testOtherTenant],
]);
