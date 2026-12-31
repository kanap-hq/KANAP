// @database-spec
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { TechnologyCatalogService } from '../../technologies/catalog/technology-catalog.service';
import { SoftwareTypeChangeService } from '../../technologies/software-type-change.service';
import { application, deploy, install, runOn, server, software, track, version, vulnerability, type Harness, type Space } from '../../technologies/__tests__/software-types.fixtures';
import { vulnerabilityCountsEnabled } from '../../vulnerabilities/vulnerability-reach-counts';
import { ApplicationsCsvService } from '../applications-csv.service';
import { ApplicationsDeleteService } from '../applications-delete.service';
import { ApplicationSoftwareService } from '../services/application-software.service';
import { ApplicationsService } from '../services/applications.service';

// The software an application is: one at most, shared or not, its versions on the servers of the
// application. The version an application shows follows it everywhere, and what was typed is kept.

const optsOf = (runner: QueryRunner, { tenantId, userId }: Space) => ({ manager: runner.manager, tenantId, userId });
/** What the versions count: nothing where the vulnerability feed is off (on premises, by default). */
const counted = (n: number) => (vulnerabilityCountsEnabled() ? { open: n, severe: n, may_be_fixed: 0 } : null);
const refused = (message: RegExp) => (error: any) => message.test(error?.message ?? '');
const rowsOf = async (runner: QueryRunner, tenantId: string) =>
  (await runner.query(`SELECT name FROM technologies WHERE tenant_id = $1 AND kind = 'application' ORDER BY name`, [tenantId])).map((row: any) => row.name);

/** « Oui, le suivre »: the product is recognised, and the typed version goes on the servers in service. */
async function testSuggestionConfirmed(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const svc = harness.get(ApplicationSoftwareService) as ApplicationSoftwareService;
    const opts = optsOf(runner, space);
    const branch = harness.get(TechnologyCatalogService).shippedProduct('gitlab').versions[0].label;
    const app = await application(runner, tenantId, 'GitLab', { editor: 'GitLab', version: `${branch}.1` });
    const [one, two, off, retired] = [await server(runner, tenantId, 'GIT-1'), await server(runner, tenantId, 'GIT-2'), await server(runner, tenantId, 'GIT-OFF'), await server(runner, tenantId, 'GIT-OLD')];
    await deploy(runner, tenantId, app, 'prod', [one, two, retired]);
    await runner.query(`UPDATE assets SET status = 'retired' WHERE tenant_id = $1 AND id = $2`, [tenantId, retired]);
    await runner.query(`UPDATE app_instances SET status = 'disabled' WHERE tenant_id = $1 AND id = $2`, [tenantId, await deploy(runner, tenantId, app, 'test', [off])]);
    // The workspace has it as a technology too: this application is the same product, apart.
    await software(runner, tenantId, 'GitLab', { catalog_key: 'gitlab' });

    const asked = await svc.get(app, opts);
    assert.equal(asked.state, 'suggested');
    assert.deepEqual(asked.suggestion?.target, { kind: 'catalog', key: 'gitlab' });

    // Called by its short name, unless its publisher is another one.
    assert.deepEqual((await svc.get(await application(runner, tenantId, 'SharePoint'), opts)).suggestion?.target, { kind: 'catalog', key: 'sharepoint' });
    assert.equal((await svc.get(await application(runner, tenantId, 'Nexus', { editor: 'Example Corp' }), opts)).suggestion, null);

    const followed = await svc.set(app, { target: asked.suggestion!.target }, opts);
    assert.deepEqual([followed.state, followed.software?.catalog_key, followed.suggestion], ['tracked', 'gitlab', null]);
    assert.deepEqual(followed.versions.map((row) => [row.asset?.name, row.label, row.installed_version]).sort(), [['GIT-1', branch, `${branch}.1`], ['GIT-2', branch, `${branch}.1`]]);
    assert.ok(followed.versions.every((row) => row.standard_support_end), 'the catalog gives the end of support');
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM application_technologies WHERE tenant_id = $1 AND application_id = $2`, [tenantId, app]);
    assert.equal(n, 1);

    // The same again changes nothing; without a server the version is on the application itself.
    assert.deepEqual((await svc.set(app, { target: { kind: 'catalog', key: 'gitlab' } }, opts)).versions, followed.versions);
    const alone = await application(runner, tenantId, 'Forge', { version: '16.11.0' });
    const other = await svc.set(alone, { target: { kind: 'software', id: followed.software!.id } }, opts);
    assert.deepEqual(other.versions.map((row) => [row.asset, row.label, row.installed_version]), [[null, '16.11', '16.11.0']]);
    assert.deepEqual(other.software?.shared_with.map((row) => row.name), ['GitLab']);
  });
}

/** Another software, developed in-house, or none: what nobody follows goes, what another application follows stays. */
async function testOneAtMost(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const svc = harness.get(ApplicationSoftwareService) as ApplicationSoftwareService;
    const opts = optsOf(runner, space);
    const [site, intranet] = [await application(runner, tenantId, 'Site', { version: '6.5' }), await application(runner, tenantId, 'Intranet')];
    const [web, shared] = [await server(runner, tenantId, 'WEB'), await server(runner, tenantId, 'SHARED')];
    await deploy(runner, tenantId, site, 'prod', [web, shared]);
    await deploy(runner, tenantId, intranet, 'prod', [shared]);
    const first = await svc.set(site, { target: { kind: 'new', name: 'WordPress' } }, opts);
    // The same name is the same software: the two applications share it.
    assert.equal((await svc.set(intranet, { target: { kind: 'new', name: 'wordpress' } }, opts)).software?.id, first.software?.id);
    assert.equal((await svc.get(intranet, opts)).versions.length, 1);

    const second = await svc.set(site, { target: { kind: 'new', name: 'Drupal' } }, opts);
    assert.equal(second.software?.name, 'Drupal');
    assert.deepEqual(await rowsOf(runner, tenantId), ['Drupal', 'WordPress']);
    const where = await runner.query(
      `SELECT t.name, a.name AS server FROM asset_technologies l JOIN technologies t ON t.id = l.technology_id JOIN assets a ON a.id = l.asset_id WHERE l.tenant_id = $1 ORDER BY 1, 2`, [tenantId]);
    assert.deepEqual(where, [{ name: 'Drupal', server: 'SHARED' }, { name: 'Drupal', server: 'WEB' }, { name: 'WordPress', server: 'SHARED' }], 'the former one leaves the servers only this application had it on');

    assert.equal((await svc.set(site, { in_house: true }, opts)).state, 'in_house');
    assert.deepEqual(await rowsOf(runner, tenantId), ['WordPress']);
    assert.equal((await svc.set(site, { none: true }, opts)).state, 'untracked');
    await harness.get(ApplicationsDeleteService).delete(intranet, { manager: runner.manager, userId: space.userId });
    assert.deepEqual(await rowsOf(runner, tenantId), [], 'the last application takes it with it');

    await assert.rejects(svc.set(site, {}, opts), refused(/Give a target/));
    await assert.rejects(svc.set(site, { target: { kind: 'catalog', key: 'debian' } }, opts), refused(/operating system/));
    // A technology is not the software of an application.
    await assert.rejects(svc.set(site, { target: { kind: 'software', id: await software(runner, tenantId, 'Redis') } }, opts), (error: any) => error.getStatus?.() === 404);
  });
}

async function testVersions(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const svc = harness.get(ApplicationSoftwareService) as ApplicationSoftwareService;
    const opts = optsOf(runner, space);
    const app = await application(runner, tenantId, 'ERP');
    const [mine, foreign] = [await server(runner, tenantId, 'ERP-1'), await server(runner, tenantId, 'OTHER')];
    await deploy(runner, tenantId, app, 'prod', [mine]);
    const id = await software(runner, tenantId, 'Odoo', { kind: 'application' });
    const v17 = await version(runner, tenantId, id, '17.0');
    await track(runner, tenantId, app, id);
    await vulnerability(runner, tenantId, id, v17, 'CVE-2099-20001');

    const added = await svc.addVersion(app, { asset_id: mine, version: '17.0.3' }, opts);
    assert.deepEqual(added.versions.map((row) => [row.asset?.name, row.technology_version_id, row.installed_version, row.vulnerabilities]), [['ERP-1', v17, '17.0.3', counted(1)]]);
    assert.deepEqual(added.servers.map(({ id, name }) => [id, name]), [[mine, 'ERP-1']]);
    const [link] = added.versions;
    const updated = await svc.updateVersion(app, link.link_id, { version: '18.0' }, opts);
    assert.deepEqual(updated.versions.map((row) => [row.label, row.installed_version, row.vulnerabilities]), [['18.0', null, counted(0)]]);
    await assert.rejects(svc.addVersion(app, { asset_id: foreign, version: '17.0' }, opts), refused(/not a deployment server/));
    const elsewhere = await install(runner, tenantId, foreign, id, v17);
    await assert.rejects(svc.removeVersion(app, elsewhere, opts), (error: any) => error.getStatus?.() === 404, 'a server the application is not on');
    await assert.rejects(svc.updateVersion(app, link.link_id, { version: ' ' }, opts), refused(/Give a version/));

    assert.deepEqual((await svc.removeVersion(app, link.link_id, opts)).versions, []);
    const own = await svc.addVersion(app, { version: '16.0' }, opts);
    assert.deepEqual([own.versions.length, own.versions[0].asset], [1, null]);
    const left = await svc.removeVersion(app, own.versions[0].link_id, opts);
    assert.deepEqual([left.state, left.versions], ['tracked', []], 'the application stays that software');

    const quiet = await svc.setAlerts(app, false, opts);
    assert.equal(quiet.software?.vulnerability_alerts, false);
  });
}

/** What its vulnerabilities are searched on is set from the application, for every application that is this software; its known versions are offered. */
async function testIdentifiersAndKnownVersions(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const svc = harness.get(ApplicationSoftwareService) as ApplicationSoftwareService;
    const opts = optsOf(runner, space);
    const [app, other] = [await application(runner, tenantId, 'Supervision'), await application(runner, tenantId, 'Untracked')];
    const { software: followed } = await svc.set(app, { target: { kind: 'new', name: 'Kanapspec monitor' } }, opts);
    await version(runner, tenantId, followed!.id, '23.4');
    for (const [cve, exact] of [['CVE-2097-31001', '23.4.88'], ['CVE-2097-31002', '24.1.92']]) {
      await runner.query(`INSERT INTO vulnerability_cves (cve_id) VALUES ($1) ON CONFLICT DO NOTHING`, [cve]);
      await runner.query(
        `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, version_exact, vulnerable) VALUES ($1, 'a:kanapspec:monitor', 'cpe:2.3:a:kanapspec:monitor:' || $2, $2, true)`, [cve, exact]);
    }
    assert.deepEqual((await svc.knownVersions(app, opts)).versions, [{ label: '23.4' }]);

    // Nothing identifies it: the products it may be are proposed, and no more once one is chosen.
    const asked = (await svc.get(app, opts)).close_products;
    assert.deepEqual(asked.map(({ name, cpe_products, vulnerabilities, record }) => [name, cpe_products, vulnerabilities, record]), [['Kanapspec monitor', ['a:kanapspec:monitor'], 2, null]]);
    const named = await svc.setIdentifiers(app, { cpe_products: ['a:kanapspec:monitor'] }, opts);
    assert.deepEqual(named.close_products, []);
    assert.deepEqual([named.software?.cpe_products, named.software?.cve_names], [['a:kanapspec:monitor'], []]);
    // The version already there is said once, the one the vulnerabilities cite beside it, newest first.
    assert.deepEqual((await svc.knownVersions(app, opts)).versions, [{ label: '24.1' }, { label: '23.4' }]);
    // One list leaves the other as it is.
    const both = await svc.setIdentifiers(app, { cve_names: [{ vendor: 'Kanapspec', product: 'Monitor', version: null }] }, opts);
    assert.deepEqual([both.software?.cpe_products, both.software?.cve_names], [['a:kanapspec:monitor'], [{ vendor: 'Kanapspec', product: 'Monitor', version: null }]]);
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'technologies' AND record_id = $2 AND action = 'update'`, [tenantId, followed!.id]);
    assert.equal(n, 2);

    await assert.rejects(svc.setIdentifiers(app, {}, opts), refused(/Give cpe_products or cve_names/));
    await assert.rejects(svc.setIdentifiers(app, { cpe_products: ['monitor'] }, opts), (error: any) => error.getStatus?.() === 400);
    await assert.rejects(svc.setIdentifiers(other, { cpe_products: [] }, opts), refused(/follows no software/));
    await assert.rejects(svc.knownVersions(other, opts), refused(/follows no software/));
  });
}

/** The version shown: list, sort, filter, record, export. What was typed is kept, and an import of the export changes nothing. */
async function testShownVersion(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId, userId } = space;
    const apps = harness.get(ApplicationsService) as ApplicationsService;
    const opts = { manager: runner.manager, tenantId };
    const id = await software(runner, tenantId, 'Nextcloud', { kind: 'application' });
    const [v9, v10] = [await version(runner, tenantId, id, '9.0', '2027-01-31'), await version(runner, tenantId, id, '10.0', '2028-06-30')];
    const cloud = await application(runner, tenantId, 'Cloud', { version: 'typed', lifecycle: 'active' });
    const files = await application(runner, tenantId, 'Files', { version: '12', end_of_support_date: '2030-12-31' });
    const plain = await application(runner, tenantId, 'Plain', { version: '3.1', end_of_support_date: '2026-05-05' });
    const [a, b, c] = [await server(runner, tenantId, 'A'), await server(runner, tenantId, 'B'), await server(runner, tenantId, 'C')];
    await deploy(runner, tenantId, cloud, 'prod', [a, b]);
    await deploy(runner, tenantId, files, 'prod', [c]);
    await install(runner, tenantId, a, id, v9, '9.0.4');
    await install(runner, tenantId, b, id, v10);
    for (const app of [cloud, files]) await track(runner, tenantId, app, id);

    const list = async (query: Record<string, unknown>) => ((await apps.list({ limit: 50, ...query }, opts)) as any).items.map((row: any) => [row.name, row.version, row.end_of_support_date && String(row.end_of_support_date).slice(0, 10)]);
    const [shownCloud, shownFiles, shownPlain] = [['Cloud', '10.0, 9.0.4', '2027-01-31'], ['Files', '12', '2030-12-31'], ['Plain', '3.1', '2026-05-05']];
    assert.deepEqual(await list({ sort: 'end_of_support_date:ASC' }), [shownPlain, shownCloud, shownFiles]);
    assert.deepEqual(await list({ sort: 'version:ASC' }), [shownCloud, shownFiles, shownPlain]);
    assert.deepEqual(await list({ sort: 'name:ASC', filters: JSON.stringify({ version: { filterType: 'text', type: 'contains', filter: '9.0.4' } }) }), [shownCloud]);
    assert.deepEqual(await list({ sort: 'name:ASC', filters: JSON.stringify({ end_of_support_year: { filterType: 'set', values: ['2027'] } }) }), [shownCloud]);
    assert.deepEqual((await apps.listFilterValues({ fields: 'version' }, opts) as any).version, ['10.0, 9.0.4', '12', '3.1']);
    const record: any = await apps.get(cloud, opts);
    assert.deepEqual([record.version, record.shown_version, record.end_of_support_date, record.shown_end_of_support_date], ['typed', '10.0, 9.0.4', null, '2027-01-31'], 'the form writes what was typed');

    const csv = harness.get(ApplicationsCsvService) as ApplicationsCsvService;
    const file = await csv.export({ manager: runner.manager, tenantId, language: 'en', fields: ['name', 'version', 'end_of_support_date'] });
    const content = String((file as any).content ?? (file as any).body ?? file);
    assert.match(content, /10\.0, 9\.0\.4/);
    const result: any = await csv.import({ buffer: Buffer.from(content), originalname: 'applications.csv', mimetype: 'text/csv', size: content.length } as any,
      { dryRun: false, operation: 'upsert' }, { manager: runner.manager, tenantId, userId, language: 'en' } as any);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    const typed = await runner.query(`SELECT name, version, end_of_support_date::text AS date FROM applications WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
    assert.deepEqual(typed, [{ name: 'Cloud', version: 'typed', date: null }, { name: 'Files', version: '12', date: '2030-12-31' }, { name: 'Plain', version: '3.1', date: '2026-05-05' }]);
  });
}

/** A copy and a new version are the same software; the next version does not start with the version of the former one. */
async function testCopyAndNewVersion(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId, userId } = space;
    const apps = harness.get(ApplicationsService) as ApplicationsService;
    const svc = harness.get(ApplicationSoftwareService) as ApplicationSoftwareService;
    const opts = optsOf(runner, space);
    const app = await application(runner, tenantId, 'Wiki', { version: '8.9' });
    const tracked = await svc.set(app, { target: { kind: 'new', name: 'Confluence' } }, opts);
    const copy = await apps.copyApplication(app, 'Wiki copy', userId, { manager: runner.manager });
    const next = await apps.createVersion(app, { name: 'Wiki 9', version: '9.0' }, userId, { manager: runner.manager, tenantId });
    const [copied, following] = [await svc.get(copy.id, opts), await svc.get(next.id, opts)];
    assert.deepEqual([copied.software?.id, copied.versions[0]?.label], [tracked.software?.id, tracked.versions[0].label]);
    assert.deepEqual([following.software?.id, following.versions], [tracked.software?.id, []]);
    assert.equal((await apps.get(next.id, { manager: runner.manager }) as any).shown_version, '9.0', 'the version typed for it');
    const home = await application(runner, tenantId, 'Home made');
    await svc.set(home, { in_house: true }, opts);
    assert.equal((await svc.get((await apps.copyApplication(home, 'Home copy', userId, { manager: runner.manager })).id, opts)).state, 'in_house');

    // The application changes type with its software shared: the others go on naming it.
    const type = harness.get(SoftwareTypeChangeService);
    const { changed, refused: none } = await type.change({ to: 'technology', items: [{ kind: 'application', id: copy.id }], family: 'other' }, opts);
    assert.deepEqual([changed.length, none], [1, []]);
    assert.equal((await svc.get(app, opts)).state === 'tracked', false, 'it is a technology now, which the application declares');
  });
}

void runOn('application software', [
  ['the suggestion confirmed', testSuggestionConfirmed],
  ['one software at most', testOneAtMost],
  ['its versions', testVersions],
  ['its identifiers and known versions', testIdentifiersAndKnownVersions],
  ['the version shown', testShownVersion],
  ['a copy and a new version', testCopyAndNewVersion],
]);
