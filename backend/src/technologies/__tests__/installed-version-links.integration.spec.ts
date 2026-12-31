// @database-spec
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { mergeTechnologies } from '../../applications/services/applications-relations.service';
import { recordHistoryEntry } from '../../audit/record-history.inventory';
import { presentItem, type AuditRow, type PageContext } from '../../audit/record-history/presenters';
import { DEFAULT_HOSTING_TYPES, DEFAULT_TECHNOLOGY_FAMILIES } from '../../it-ops-settings/it-ops-settings.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { TechnologyCatalogService } from '../catalog/technology-catalog.service';
import { TechnologyCpeEvents } from '../technology-cpe-events';
import { operatingSystemNumbersOf } from '../installed-version';
import { OperatingSystemService } from '../operating-system.service';
import { TechnologyLinksCsvService, type TechnologyLinksCsvContext } from '../technology-links-csv.service';
import { TechnologyLinksService } from '../technology-links.service';
import { TechnologiesService } from '../technologies.service';
import { TechnologyReachService } from '../technology-reach.service';
import { application, asset, assign, installed, member, technology, version, type AuditEntry } from './technologies.fixtures';

// The exact number of a link (lot V4a of 26.12.5): the version is a branch (13.2), the number says
// what is installed (13.2.9). Every write path takes it (a server, an application and its servers,
// several applications, the operating system, the link files), a change of branch clears a number of
// another branch, every read gives it, the files carry it both ways, and a tenant reads its own only.

function wiring() {
  const audit: AuditEntry[] = [];
  const events: string[] = [];
  const auditLog = { log: async (entry: AuditEntry) => void audit.push(entry) };
  const settings = {
    technologyFamilies: DEFAULT_TECHNOLOGY_FAMILIES, hostingTypes: DEFAULT_HOSTING_TYPES, lifecycleStates: [{ code: 'active' }, { code: 'retired' }],
    cyberCriticalityLevels: [{ code: 'high' }], recoveryWaves: [{ code: 'wave_1' }],
  };
  const itOps = { getSettings: async () => settings };
  const cpeEvents = new TechnologyCpeEvents();
  cpeEvents.subscribe(async ({ technologyId }) => void events.push(technologyId));
  const links = new TechnologyLinksService(auditLog as any, new TechnologyReachService(), itOps as any, cpeEvents);
  const os = new OperatingSystemService(auditLog as any, itOps as any, new TechnologyCatalogService(auditLog as any, itOps as any), cpeEvents);
  return { audit, events, links, os, csv: new TechnologyLinksCsvService(links, os) };
}

const optsOf = (runner: QueryRunner, tenantId: string) => ({ manager: runner.manager, tenantId, userId: null });

async function linkRow(runner: QueryRunner, table: 'asset_technologies' | 'application_technologies', where: string, params: unknown[]) {
  const rows: Array<{ label: string | null; installed_version: string | null; source: string }> = await runner.query(
    `SELECT v.label, l.installed_version, l.source FROM ${table} l LEFT JOIN technology_versions v ON v.id = l.technology_version_id WHERE ${where}`, params);
  assert.equal(rows.length, 1, `one link: ${JSON.stringify(rows)}`);
  return [rows[0].label, rows[0].installed_version, rows[0].source];
}

async function seedPostgres(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const pg = await technology(runner, tenantId, 1, 'PostgreSQL', 'database');
  const v132 = await version(runner, tenantId, pg, '13.2');
  const v14 = await version(runner, tenantId, pg, '14');
  const srv = await asset(runner, tenantId, `srv ${tag}`);
  return { tenantId, pg, v132, v14, srv, opts: optsOf(runner, tenantId) };
}

async function testServerLink() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, pg, v132, v14, srv, opts } = await seedPostgres(runner, 'number-server');
    const { audit, events, links } = wiring();
    const stored = () => linkRow(runner, 'asset_technologies', 'l.tenant_id = $1 AND l.asset_id = $2', [tenantId, srv]);
    const added = await links.addAssetLink(pg, srv, { technology_version_id: v132, installed_version: ' 13.2.9 ' }, opts);
    assert.deepEqual(await stored(), ['13.2', '13.2.9', 'manual']);
    assert.equal((audit[0].after as any).installed_version, '13.2.9', 'the history has the number');

    // Written again without a number: the link keeps it.
    await links.addAssetLink(pg, srv, { technology_version_id: v132 }, opts);
    assert.deepEqual(await stored(), ['13.2', '13.2.9', 'manual']);

    const link = String(added.link_id);
    events.length = 0;
    await links.updateAssetLink(pg, link, { installed_version: '13.2.10' }, opts);
    assert.deepEqual(await stored(), ['13.2', '13.2.10', 'manual']);
    assert.deepEqual(events, [pg], 'another number: the technology is matched again');
    assert.deepEqual([(audit.at(-1)!.before as any).installed_version, (audit.at(-1)!.after as any).installed_version], ['13.2.9', '13.2.10']);
    await links.updateAssetLink(pg, link, { notes: 'Primary' }, opts);
    assert.deepEqual(await stored(), ['13.2', '13.2.10', 'manual'], 'a note leaves the number');

    // Another branch: the number of the former one goes. A number of the new branch stays.
    await links.updateAssetLink(pg, link, { technology_version_id: v14 }, opts);
    assert.deepEqual(await stored(), ['14', null, 'manual']);
    await links.updateAssetLink(pg, link, { technology_version_id: v132, installed_version: '13.2.9' }, opts);
    assert.deepEqual(await stored(), ['13.2', '13.2.9', 'manual'], 'the number given with the branch');
    await links.updateAssetLink(pg, link, { version_label: '13' }, opts);
    assert.deepEqual(await stored(), ['13', '13.2.9', 'manual'], '13.2.9 is a number of 13');
    await links.updateAssetLink(pg, link, { technology_version_id: null }, opts);
    assert.deepEqual(await stored(), [null, null, 'manual'], 'an unknown version has no number');
    await links.updateAssetLink(pg, link, { technology_version_id: v132, installed_version: '13.2.9' }, opts);
    await links.updateAssetLink(pg, link, { installed_version: '' }, opts);
    assert.deepEqual(await stored(), ['13.2', null, 'manual'], 'an empty number clears it');
    await assert.rejects(() => links.updateAssetLink(pg, link, { installed_version: '1'.repeat(101) }, opts), /Exact version/);
  });
}

async function testApplicationLinks() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, pg, v132, v14, srv, opts } = await seedPostgres(runner, 'number-application');
    const { audit, links } = wiring();
    const crm = await application(runner, tenantId, 'CRM');
    const erp = await application(runner, tenantId, 'ERP');
    await assign(runner, tenantId, crm, srv);

    // Declared from the application, and recorded on its server with the same number.
    const declared = await links.declareApplicationTechnology(crm, pg, { technology_version_id: v132, installed_version: '13.2.9', asset_ids: [srv] }, opts);
    assert.deepEqual(await linkRow(runner, 'application_technologies', 'l.tenant_id = $1 AND l.application_id = $2', [tenantId, crm]), ['13.2', '13.2.9', 'manual']);
    assert.deepEqual(await linkRow(runner, 'asset_technologies', 'l.tenant_id = $1 AND l.asset_id = $2', [tenantId, srv]), ['13.2', '13.2.9', 'manual']);
    assert.ok(audit.every((entry) => (entry.after as any).installed_version === '13.2.9'), JSON.stringify(audit));

    // From the technology, on several applications.
    assert.equal((await links.addApplications(pg, [erp], opts, {}, { technology_version_id: v14, installed_version: '14.1' })).added, 1);
    assert.deepEqual(await linkRow(runner, 'application_technologies', 'l.tenant_id = $1 AND l.application_id = $2', [tenantId, erp]), ['14', '14.1', 'manual']);
    assert.equal((audit.at(-1)!.after as any).installed_version, '14.1');

    // Read from both sides, the declaration and the server that brings it.
    const applications = (await links.applicationsOfTechnology(pg, opts, {})).items!;
    assert.deepEqual(applications.map((row) => [row.application_name, row.kind, row.version_label, row.installed_version]), [
      ['CRM', 'hosted', '13.2', '13.2.9'], ['CRM', 'declared', '13.2', '13.2.9'], ['ERP', 'declared', '14', '14.1'],
    ]);
    const file = String((await links.applicationsCsv(pg, 'en', opts, {})).content);
    assert.match(file, /Version,Exact version,/);
    assert.match(file, /13\.2,13\.2\.9,/);

    await links.updateApplicationLink(pg, String(declared.link_id), { technology_version_id: v14 }, opts);
    const items = (await links.technologiesOfApplication(crm, opts)).items;
    assert.deepEqual(items.map((row) => [row.kind, row.version_label, row.installed_version]).sort(), [['declared', '14', null], ['hosted', '13.2', '13.2.9']]);
    const [merged] = mergeTechnologies(items);
    assert.deepEqual([merged.versions, merged.installed_versions, merged.declarations.map((row) => row.installed_version)], [['13.2', '14'], ['13.2.9'], [null]]);

    // Declared again on the same version, with another number: the declaration takes it. Without one, it keeps its own.
    audit.length = 0;
    const billing = await application(runner, tenantId, 'Billing');
    const again = await links.addApplications(pg, [erp, billing], opts, {}, { technology_version_id: v14, installed_version: '14.2' });
    assert.deepEqual([again.added, again.updated], [1, 1]);
    assert.deepEqual(await linkRow(runner, 'application_technologies', 'l.tenant_id = $1 AND l.application_id = $2', [tenantId, erp]), ['14', '14.2', 'manual']);
    const change = audit.find((entry) => (entry.after as any).application_id === erp)!;
    assert.deepEqual([(change.before as any).installed_version, (change.after as any).installed_version, audit.length], ['14.1', '14.2', 2]);
    assert.deepEqual(await links.addApplications(pg, [erp, billing], opts, {}, { technology_version_id: v14 }), { ok: true, added: 0, updated: 0 });
    assert.deepEqual(await links.addApplications(pg, [erp], opts, {}, { technology_version_id: v14, installed_version: '14.2' }), { ok: true, added: 0, updated: 0 });
    assert.equal(audit.length, 2);

    // A removed declaration comes back with its number, for an undo.
    const removed = await links.removeApplicationDeclaration(pg, erp, { all: true }, opts, {});
    assert.deepEqual(removed.removed.map((row) => row.installed_version), ['14.2']);
  });
}

/** A number typed on "version unknown" stays when the branch is named, unless it is one of another. */
async function testNumberBeforeVersion() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'number-first');
    const windows = await technology(runner, tenantId, 1, 'Windows Server', 'operating_system');
    const v2019 = await version(runner, tenantId, windows, '2019');
    const v2022 = await version(runner, tenantId, windows, '2022');
    await runner.query(`UPDATE technology_versions SET build_prefixes = ARRAY[CASE label WHEN '2019' THEN '10.0.17763' ELSE '10.0.20348' END] WHERE technology_id = $1`, [windows]);
    const sharepoint = await technology(runner, tenantId, 2, 'SharePoint', 'collaboration');
    const sp2016 = await version(runner, tenantId, sharepoint, '2016');
    const srv = await asset(runner, tenantId, 'srv number-first');
    const { links, os } = wiring();
    const opts = optsOf(runner, tenantId);
    const mg = runner.manager;
    const stored = (tech: string) => linkRow(runner, 'asset_technologies', 'l.tenant_id = $1 AND l.technology_id = $2', [tenantId, tech]);
    const system = (body: object) => os.setFromBody(mg, tenantId, srv, { technology_id: windows, ...body }, 'manual', null);

    await system({ installed_version: '10.0.17763.5329' });
    assert.equal(await os.keepsInstalledVersion(mg, tenantId, srv, 'Windows Server 2019'), true);
    assert.equal(await os.keepsInstalledVersion(mg, tenantId, srv, 'Windows Server 2022'), false);
    await system({ technology_version_id: v2019 });
    assert.deepEqual(await stored(windows), ['2019', '10.0.17763.5329', 'manual']);
    await system({ technology_version_id: null, installed_version: '10.0.17763.5329' });
    await system({ technology_version_id: v2022 });
    assert.deepEqual(await stored(windows), ['2022', null, 'manual']);

    // A number whose branch nothing names (16.0 is SharePoint 2016): the person's word stays.
    const { link_id } = await links.addAssetLink(sharepoint, srv, { installed_version: '16.0.5456.1000' }, opts);
    await links.updateAssetLink(sharepoint, String(link_id), { technology_version_id: sp2016 }, opts);
    assert.deepEqual(await stored(sharepoint), ['2016', '16.0.5456.1000', 'manual']);
  });
}

/** A version deleted: its links become "version unknown", and the one merged into such a link leaves it its number. */
async function testVersionDeleted() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, pg, v132, v14, srv, opts } = await seedPostgres(runner, 'number-delete');
    const { links } = wiring();
    const technologies = new TechnologiesService({ log: async () => undefined } as any, {} as any, {} as any, {} as any);
    const numbered = await asset(runner, tenantId, 'srv numbered');
    const alone = await asset(runner, tenantId, 'srv alone');
    const crm = await application(runner, tenantId, 'CRM');
    for (const [id, versionId, number] of [[srv, null, null], [srv, v132, '13.2.9'], [numbered, null, '13.1.4'], [numbered, v132, '13.2.9'], [alone, v132, '13.2.8']]) {
      await links.addAssetLink(pg, id!, { technology_version_id: versionId, installed_version: number }, opts);
    }
    await links.declareApplicationTechnology(crm, pg, { technology_version_id: null }, opts);
    await links.declareApplicationTechnology(crm, pg, { technology_version_id: v132, installed_version: '13.2.7' }, opts);
    assert.equal((await technologies.deleteVersion(pg, v132, opts as any)).merged_links, 3);
    const server = (id: string) => linkRow(runner, 'asset_technologies', 'l.tenant_id = $1 AND l.asset_id = $2', [tenantId, id]);
    assert.deepEqual(await server(srv), [null, '13.2.9', 'manual']);
    assert.deepEqual(await server(numbered), [null, '13.1.4', 'manual'], 'the number of the remaining link stays');
    assert.deepEqual(await server(alone), [null, '13.2.8', 'manual']);
    assert.deepEqual(await linkRow(runner, 'application_technologies', 'l.tenant_id = $1 AND l.application_id = $2', [tenantId, crm]), [null, '13.2.7', 'manual']);
    assert.ok(v14);
  });
}

async function testServerReads() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, pg, v132, srv, opts } = await seedPostgres(runner, 'number-reads');
    const { links } = wiring();
    const node = await asset(runner, tenantId, 'node 2');
    const cluster = await asset(runner, tenantId, 'cluster', true);
    const retired = await asset(runner, tenantId, 'retired');
    await runner.query(`UPDATE assets SET status = 'retired' WHERE id = $1`, [retired]);
    for (const id of [srv, node]) await member(runner, tenantId, cluster, id);
    for (const [id, number] of [[srv, '13.2.9'], [node, '13.2.10'], [retired, '13.2.1']]) {
      await links.addAssetLink(pg, id, { technology_version_id: v132, installed_version: number }, opts);
    }
    const servers = (await links.assetsOfTechnology(pg, opts)).items;
    assert.deepEqual(servers.map((row) => [row.asset_name, row.kind, row.installed_version]), [
      ['node 2', 'installed', '13.2.10'], ['retired', 'installed', '13.2.1'], ['srv number-reads', 'installed', '13.2.9'],
      // A cluster whose members differ shows each number.
      ['cluster', 'carried', '13.2.9, 13.2.10'],
    ]);
    const carried = (await links.technologiesOfAsset(cluster, opts)).items;
    assert.deepEqual(carried.map((row) => [row.kind, row.installed_version?.split(', ').sort()]), [['carried', ['13.2.10', '13.2.9']]]);
    assert.deepEqual((await links.technologiesOfAsset(retired, opts)).items.map((row) => row.installed_version), ['13.2.1']);
  });
}

async function testOperatingSystem() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'number-os');
    const srv = await asset(runner, tenantId, 'srv');
    const suse = await technology(runner, tenantId, 1, 'SUSE Linux', 'operating_system');
    const debian = await technology(runner, tenantId, 2, 'Debian', 'operating_system');
    const sp5 = await version(runner, tenantId, suse, '15 SP5');
    const sp6 = await version(runner, tenantId, suse, '15 SP6');
    await runner.query(`UPDATE technology_versions SET cpe_version = '15', build_prefixes = ARRAY[CASE id WHEN $1 THEN '15.5' ELSE '15.6' END] WHERE technology_id = $2`, [sp5, suse]);
    const { audit, events, os } = wiring();
    const mg = runner.manager;
    const stored = () => linkRow(runner, 'asset_technologies', 'l.tenant_id = $1 AND l.asset_id = $2', [tenantId, srv]);
    const set = (body: Record<string, unknown>, source: 'manual' | 'netbox' | 'import' = 'manual') => os.setFromBody(mg, tenantId, srv, body, source, null);

    await set({ technology_id: suse, technology_version_id: sp5, installed_version: '15.5.2' });
    assert.deepEqual(await stored(), ['15 SP5', '15.5.2', 'manual']);
    assert.equal((audit.at(-1)!.after as any).installed_version, '15.5.2');
    assert.deepEqual(Object.fromEntries(await operatingSystemNumbersOf(mg, tenantId, [srv])), { [srv]: '15.5.2' });

    // The same system again, from an inventory: the number a person typed stays.
    await set({ technology_id: suse, technology_version_id: sp5 }, 'netbox');
    assert.deepEqual(await stored(), ['15 SP5', '15.5.2', 'netbox']);
    assert.equal((audit.at(-1)!.before as any).is_operating_system, true, 'the history does not say it became the system');

    // The number alone, then the same one: a second write changes nothing.
    events.length = 0;
    assert.equal((await os.setInstalledVersion(mg, tenantId, srv, '15.5.3', 'manual')).changed, true);
    assert.deepEqual([await stored(), events], [['15 SP5', '15.5.3', 'manual'], [suse]]);
    assert.equal((await os.setInstalledVersion(mg, tenantId, srv, '15.5.3', 'manual')).changed, false);

    // The next service pack, then another system: neither keeps the number.
    await set({ technology_id: suse, technology_version_id: sp6 });
    assert.deepEqual(await stored(), ['15 SP6', null, 'manual']);
    await set({ technology_id: suse, technology_version_id: sp6, installed_version: '15.6.1' });
    await set({ technology_id: debian });
    assert.deepEqual(await stored(), [null, null, 'manual']);
    // A link without version takes one: the number it holds stays when it is one of that version.
    await os.setInstalledVersion(mg, tenantId, srv, '12.9', 'manual');
    await set({ technology_id: debian, version_label: '12' });
    assert.deepEqual(await stored(), ['12', '12.9', 'manual']);

    await os.setOperatingSystem(mg, tenantId, srv, null, 'manual');
    await assert.rejects(() => os.setInstalledVersion(mg, tenantId, srv, '12.9', 'manual'), /needs an operating system/);
    assert.equal((await os.setInstalledVersion(mg, tenantId, srv, null, 'manual')).changed, false);
  });
}

/** What the history of a record's page tells of one entry, the records at the other end named by `names`. */
function historyOf(entry: AuditEntry, table: 'technologies' | 'assets', recordId: string, names: Record<string, Record<string, string>>) {
  const context: PageContext = {
    entry: recordHistoryEntry(table)!, recordId, users: new Map(), versions: new Map(), deleted: new Map(),
    references: new Map(Object.entries(names).map(([kind, byId]) => [kind, new Map(Object.entries(byId).map(([id, label]) => [id, { label } as any]))])) as any,
    readable: { asset: true, application: true, technology: true } as any, dimensions: new Map(), categories: new Map(), entityLabels: new Map(),
  };
  const item = presentItem({
    id: 'x', table_name: entry.table, record_id: entry.recordId, action: entry.action, before_json: entry.before, after_json: entry.after,
    user_id: null, source: 'user', created_at: '2026-12-26T00:00:00.000Z', created_at_text: '2026-12-26T00:00:00.000Z',
  } as unknown as AuditRow, context.entry, context);
  return item.changes.map((change) => [change.field, change.dimension ?? (change.on as any)?.label, change.before ?? null, change.after ?? null]);
}

/** The history says the version a link leaves and the one it takes, before the number that goes with it. */
async function testVersionInHistory() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, pg, v132, v14, srv, opts } = await seedPostgres(runner, 'number-history');
    const crm = await application(runner, tenantId, 'crm');
    const { audit, links, os } = wiring();
    const names = { asset: { [srv]: 'srv' }, application: { [crm]: 'crm' }, technology: { [pg]: 'PostgreSQL' } };
    const last = (table: 'technologies' | 'assets' = 'technologies') => historyOf(audit.at(-1)!, table, table === 'assets' ? srv : pg, names);

    const server = String((await links.addAssetLink(pg, srv, { technology_version_id: v132, installed_version: '13.2.3' }, opts)).link_id);
    await links.updateAssetLink(pg, server, { technology_version_id: v14 }, opts);
    assert.deepEqual(last(), [['link_version', 'srv', '13.2', '14'], ['installed_version', 'srv', '13.2.3', null]]);
    assert.deepEqual(last('assets'), [['link_version', 'PostgreSQL', '13.2', '14'], ['installed_version', 'PostgreSQL', '13.2.3', null]]);
    await links.updateAssetLink(pg, server, { technology_version_id: null }, opts);
    assert.deepEqual(last(), [['link_version', 'srv', '14', null]], 'the version is no longer known');
    await links.updateAssetLink(pg, server, { notes: 'Primary' }, opts);
    assert.deepEqual(last(), [['notes', undefined, null, 'Primary']], 'a note is no change of version');

    const declared = String((await links.declareApplicationTechnology(crm, pg, { technology_version_id: null }, opts)).link_id);
    await links.updateApplicationLink(pg, declared, { technology_version_id: v14, installed_version: '14.1' }, opts);
    assert.deepEqual(last(), [['link_version', 'crm', null, '14'], ['installed_version', 'crm', null, '14.1']]);

    // The operating system of a server that takes another version: one change, not a link removed and one added.
    const suse = await technology(runner, tenantId, 2, 'SUSE Linux', 'operating_system');
    const [sp5, sp6] = [await version(runner, tenantId, suse, '15 SP5'), await version(runner, tenantId, suse, '15 SP6')];
    const set = (versionId: string | null) => os.setFromBody(runner.manager, tenantId, srv, { technology_id: suse, technology_version_id: versionId }, 'manual', null);
    await set(null);
    for (const [versionId, before, after] of [[sp5, null, '15 SP5'], [sp6, '15 SP5', '15 SP6'], [null, '15 SP6', null]] as const) {
      const entries = audit.length;
      await set(versionId);
      assert.equal(audit.length, entries + 1);
      assert.deepEqual(historyOf(audit.at(-1)!, 'assets', srv, { technology: { [suse]: 'SUSE Linux' } }), [['link_version', 'SUSE Linux', before, after]]);
    }
  });
}

function csvFile(content: string): Express.Multer.File {
  return { buffer: Buffer.from(content, 'utf8'), originalname: 'links.csv' } as Express.Multer.File;
}

async function testLinkFiles() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, pg, v132, srv } = await seedPostgres(runner, 'number-files');
    const crm = await application(runner, tenantId, 'CRM');
    await runner.query(
      `INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id, installed_version) VALUES ($1, $2, $3, $4, '13.2.9')`,
      [tenantId, crm, pg, v132]);
    const link = await installed(runner, tenantId, srv, pg, v132);
    await runner.query(`UPDATE asset_technologies SET installed_version = '13.2.9', notes = 'Primary' WHERE id = $1`, [link]);
    const { audit, csv } = wiring();
    const ctx: TechnologyLinksCsvContext = { manager: runner.manager, tenantId, userId: null };
    const stored = () => linkRow(runner, 'asset_technologies', 'l.id = $1', [link]);

    // There and back: what the export writes, the import finds unchanged.
    const servers = String((await csv.exportAssetLinks('data', ctx)).content);
    assert.match(servers, /version,installed_version,operating_system/);
    const back = await csv.importAssetLinks({ file: csvFile(servers), dryRun: false, language: 'en', mode: 'enrich' }, ctx);
    assert.deepEqual([back.ok, back.unchanged, back.updated], [true, 1, 0], JSON.stringify(back.errors));
    const applications = String((await csv.exportApplicationLinks('data', ctx, {})).content);
    assert.match(applications, /version,installed_version,notes/);
    const appBack = await csv.importApplicationLinks({ file: csvFile(applications), dryRun: false, language: 'en', mode: 'enrich' }, ctx, {});
    assert.deepEqual([appBack.ok, appBack.unchanged, appBack.updated], [true, 1, 0], JSON.stringify(appBack.errors));

    const HEADER = 'asset_name,technology_name,version,installed_version';
    const run = (cell: string, dryRun = false) => csv.importAssetLinks(
      { file: csvFile(`${HEADER}\nsrv number-files,PostgreSQL,13.2,${cell}`), dryRun, language: 'en', mode: 'enrich' }, ctx);
    const check = await run('13.2.10', true);
    assert.deepEqual(check.updates?.[0].changes, [{ column: 'installed_version', before: '13.2.9', after: '13.2.10' }]);
    assert.deepEqual(await stored(), ['13.2', '13.2.9', 'manual'], 'the check writes nothing');
    await run('13.2.10');
    assert.deepEqual(await stored(), ['13.2', '13.2.10', 'manual'], 'a link a person wrote keeps its provenance');
    assert.equal((audit.at(-1)!.after as any).installed_version, '13.2.10');
    assert.equal((await run('')).unchanged, 1);
    assert.deepEqual(await stored(), ['13.2', '13.2.10', 'manual'], 'a blank cell keeps the number');
    // A number of another version is said at the check and at the load, and written.
    const said = (result: typeof check) => result.warnings.map((warning) => [warning.column, warning.code, warning.params]);
    const other = [['installed_version', 'CSV_EXACT_VERSION_OF_ANOTHER', { value: '17.2', version: '13.2' }]];
    assert.deepEqual([said(check), said(await run('17.2', true)), said(await run('17.2'))], [[], other, other]);
    assert.deepEqual(await stored(), ['13.2', '17.2', 'manual']);
    assert.deepEqual(said(await run('17.2')), [], 'the number it holds is not said again');
    const cleared = await run('-');
    assert.deepEqual([cleared.updated, cleared.cleared], [1, 1]);
    assert.deepEqual(await stored(), ['13.2', null, 'manual']);
    const [{ notes }] = await runner.query(`SELECT notes FROM asset_technologies WHERE id = $1`, [link]);
    assert.equal(notes, 'Primary', 'the note stays');
    assert.deepEqual((await run('1'.repeat(101), true)).errors.map((error) => [error.column, error.code]), [['installed_version', 'CSV_VERSION_TOO_LONG']]);

    // On a link an inventory wrote, the number a file gives is the file's: its provenance says so.
    await runner.query(`UPDATE asset_technologies SET source = 'netbox' WHERE id = $1`, [link]);
    await run('');
    assert.deepEqual(await stored(), ['13.2', null, 'netbox']);
    await run('13.2.11');
    assert.deepEqual(await stored(), ['13.2', '13.2.11', 'import']);
  });
}

async function testIsolation() {
  await inRolledBackTransaction(async (runner) => {
    const first = await seedPostgres(runner, 'number-tenant-a');
    const { links, os } = wiring();
    const added = await links.addAssetLink(first.pg, first.srv, { technology_version_id: first.v132, installed_version: '13.2.9' }, first.opts);
    await runner.query(`UPDATE asset_technologies SET is_operating_system = true WHERE id = $1`, [added.link_id]);
    const second = await seedPostgres(runner, 'number-tenant-b');
    await assert.rejects(() => links.updateAssetLink(second.pg, String(added.link_id), { installed_version: '1' }, second.opts), /Link not found/);
    await assert.rejects(() => links.updateAssetLink(first.pg, String(added.link_id), { installed_version: '1' }, second.opts), /not found/i);
    await assert.rejects(() => os.setInstalledVersion(runner.manager, second.tenantId, first.srv, '1', 'manual'), /not found/i);
    assert.equal((await operatingSystemNumbersOf(runner.manager, second.tenantId, [first.srv])).size, 0);
    // A branch of another tenant is no branch: its number is not kept.
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [first.tenantId]);
    assert.deepEqual(await linkRow(runner, 'asset_technologies', 'l.id = $1', [added.link_id]), ['13.2', '13.2.9', 'manual']);
  });
}


runSpecs('installed-version-links.integration', [
  ['a server link takes, keeps and clears its number', testServerLink],
  ['applications, their servers and the bulk declaration', testApplicationLinks],
  ['a number typed before the version', testNumberBeforeVersion],
  ['a deleted version leaves its numbers', testVersionDeleted],
  ['every server read gives the number', testServerReads],
  ['the operating system', testOperatingSystem],
  ['a change of version in the history', testVersionInHistory],
  ['the two link files, there and back', testLinkFiles],
  ['tenant isolation', testIsolation],
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
