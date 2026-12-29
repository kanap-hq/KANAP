// @database-spec
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { DataSource } from 'typeorm';
import { ApplicationsController } from '../../applications/applications.controller';
import { ApplicationSoftwareService } from '../../applications/services/application-software.service';
import { seedManagedDocsKnowledgeAssets } from '../../knowledge/integrated-document-seed';
import { sameProduct } from '../same-product';
import { SoftwareTypeChangeService } from '../software-type-change.service';
import { TechnologyCpeEvents, type CpeProductsAdded } from '../technology-cpe-events';
import { readSoftware } from '../technology-rows';
import { application, deploy, install, one, runOn, seedSpace, server, software, track, version, vulnerability, type Harness, type Space } from './software-types.fixtures';

// A technology that is the product an application follows already: the two become one, on the application. What each
// knew is kept once, and the preview says beforehand what the change then writes.

const NAME = 'PRTG Network Monitor';
const optsOf = (runner: QueryRunner, { tenantId, userId }: Space) => ({ manager: runner.manager, tenantId, userId });
const toApplication = (id: string, more: Record<string, unknown> = {}) => ({ to: 'application', items: [{ kind: 'technology', id }], ...more });
const rows = (runner: QueryRunner, sql: string, params: unknown[]): Promise<string[]> => runner.query(sql, params).then((found: Array<{ said: string }>) => found.map(({ said }) => said));
const linksOn = (runner: QueryRunner, { tenantId }: Space, softwareId: string) => rows(runner,
  `SELECT s.name || ' ' || COALESCE(v.label, '-') || ' ' || COALESCE(l.installed_version, '-') || ' ' || l.source AS said FROM asset_technologies l JOIN assets s ON s.id = l.asset_id
     LEFT JOIN technology_versions v ON v.id = l.technology_version_id WHERE l.tenant_id = $1 AND l.technology_id = $2 ORDER BY 1`, [tenantId, softwareId]);
const findingsOf = (runner: QueryRunner, { tenantId }: Space, softwareId: string) => rows(runner,
  `SELECT v.label || ' ' || f.cve_id || ' ' || f.state || ' ' || COALESCE(f.note, '-') AS said FROM technology_vulnerabilities f JOIN technology_versions v ON v.id = f.technology_version_id
    WHERE f.tenant_id = $1 AND f.technology_id = $2 ORDER BY 1`, [tenantId, softwareId]);
const deployedOn = (runner: QueryRunner, { tenantId }: Space, applicationId: string) => rows(runner,
  `SELECT s.name || ' ' || i.environment AS said FROM app_asset_assignments a JOIN app_instances i ON i.id = a.app_instance_id JOIN assets s ON s.id = a.asset_id
    WHERE a.tenant_id = $1 AND i.application_id = $2 ORDER BY 1`, [tenantId, applicationId]);
const exists = async (runner: QueryRunner, id: string) => (await runner.query(`SELECT 1 FROM technologies WHERE id = $1`, [id])).length === 1;

/** The application follows the product on MON-1; the technology is on MON-1 too, on two others, with decisions of its own. */
async function twice(runner: QueryRunner, space: Space) {
  const { tenantId, userId } = space;
  const [first, second, third] = [await server(runner, tenantId, 'MON-1'), await server(runner, tenantId, 'MON-2', 'test'), await server(runner, tenantId, 'MON-3')];
  const own = await software(runner, tenantId, NAME, { kind: 'application', catalog_key: 'prtg', cpe_products: ['a:paessler:prtg'] });
  const app = await application(runner, tenantId, 'Supervision', { sequential_id: 'APP-26' });
  await track(runner, tenantId, app, own);
  await deploy(runner, tenantId, app, 'prod', [first]);
  const tech = await software(runner, tenantId, NAME, {
    catalog_key: 'prtg', cpe_products: ['a:paessler:prtg', 'a:paessler:prtg_network_monitor'], cve_names: JSON.stringify([{ vendor: 'Paessler', product: 'PRTG' }]), family: 'database', description: 'Watches the network.', item_number: 43,
  });
  const ownVersion = await version(runner, tenantId, own, '24.1');
  const [common, newer] = [await version(runner, tenantId, tech, '24.1 ', '2027-01-31'), await version(runner, tenantId, tech, '25.2')];
  const kept = await install(runner, tenantId, first, own, ownVersion);
  const read = await install(runner, tenantId, first, tech, common, '24.1.92');
  await runner.query(`UPDATE asset_technologies SET source = 'agent', source_ref = 'file' WHERE tenant_id = $1 AND id = $2`, [tenantId, read]);
  await install(runner, tenantId, first, tech, null);
  await install(runner, tenantId, second, tech, newer, '25.2.108');
  await install(runner, tenantId, third, tech, null);

  await vulnerability(runner, tenantId, own, ownVersion, 'CVE-2099-1001');
  await vulnerability(runner, tenantId, own, ownVersion, 'CVE-2099-1002', 'not_affected');
  await vulnerability(runner, tenantId, own, ownVersion, 'CVE-2099-1003');
  await vulnerability(runner, tenantId, tech, common, 'CVE-2099-1001', 'handled');
  await vulnerability(runner, tenantId, tech, common, 'CVE-2099-1002', 'handled');
  await vulnerability(runner, tenantId, tech, common, 'CVE-2099-1003');
  await vulnerability(runner, tenantId, tech, common, 'CVE-2099-1004', 'not_affected');
  await vulnerability(runner, tenantId, tech, newer, 'CVE-2099-1005');
  await runner.query(
    `UPDATE technology_vulnerabilities SET note = 'Patched in May', state_changed_by = $3, state_changed_at = '2026-05-04' WHERE tenant_id = $1 AND technology_id = $2 AND state = 'handled'`, [tenantId, tech, userId]);
  await runner.query(`INSERT INTO technology_owners (tenant_id, technology_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [tenantId, tech, userId]);
  const request = await one(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name) VALUES ($1, 1, 'Upgrade PRTG') RETURNING id`, [tenantId]);
  for (const id of [common, newer]) await runner.query(`INSERT INTO end_of_support_actions (tenant_id, request_id, technology_version_id) VALUES ($1, $2, $3)`, [tenantId, request, id]);
  return { app, own, tech, kept, read };
}

async function mergesTheTwo(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId, userId } = space;
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = optsOf(runner, space);
    const { app, own, tech, read } = await twice(runner, space);

    // The application has another name: it is the only one that follows this product.
    const [preview] = (await svc.preview(toApplication(tech), opts)).items;
    assert.deepEqual(preview.refusals, []);
    assert.deepEqual([preview.joins, preview.adds, preview.undoable, preview.new_reference, preview.deployments], [{ id: app, reference: 'APP-26', name: 'Supervision' }, { versions: 1, servers: 2 }, false, 'APP-26', 1]);
    assert.deepEqual([preview.kept.versions, preview.kept.servers, preview.kept.applications], [2, 3, 0]);
    assert.deepEqual(preview.lost, { history: 1, decisions: 1 });
    assert.deepEqual((await svc.preview(toApplication(tech, { application: app }), opts)).items, [preview], '« Réunir » on its page says the same');

    const matched: unknown[] = [];
    harness.get(TechnologyCpeEvents).subscribe(async ({ technologyId, products }: CpeProductsAdded) => { if (technologyId === own) matched.push(products); });
    const result = await svc.change(toApplication(tech, { application: app }), opts);
    assert.deepEqual(matched.at(-1), ['a:paessler:prtg_network_monitor'], 'its vulnerabilities are searched again, with the identifier it lacked');
    assert.deepEqual([result.refused, result.undo, result.changed.map(({ id, reference }: any) => [id, reference])], [[], [], [[app, 'APP-26']]]);
    assert.equal(await exists(runner, tech), false);

    // One link per server and version: the number and the source of the inventory.
    assert.deepEqual(await linksOn(runner, space, own), ['MON-1 24.1 24.1.92 agent', 'MON-2 25.2 25.2.108 manual', 'MON-3 - - manual']);
    assert.equal((await runner.query(`SELECT technology_id FROM asset_technologies WHERE id = $1`, [read]))[0].technology_id, own);
    assert.deepEqual(await deployedOn(runner, space, app), ['MON-1 prod', 'MON-2 test', 'MON-3 prod']);
    assert.deepEqual(await rows(runner, `SELECT label || ' ' || COALESCE(standard_support_end::text, '-') AS said FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2 ORDER BY 1`, [tenantId, own]), ['24.1 2027-01-31', '25.2 -']);

    // The decision of the application stands; one of the record takes the place of nothing decided, as it was taken.
    assert.deepEqual(await findingsOf(runner, space, own), [
      '24.1 CVE-2099-1001 handled Seen by the team · Patched in May', '24.1 CVE-2099-1002 not_affected Seen by the team', '24.1 CVE-2099-1003 to_review Seen by the team',
      '24.1 CVE-2099-1004 not_affected Seen by the team', '25.2 CVE-2099-1005 to_review Seen by the team',
    ]);
    const [decided] = await runner.query(`SELECT state_changed_by, state_changed_at::date::text AS day FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_id = $2 AND cve_id = 'CVE-2099-1001'`, [tenantId, own]);
    assert.deepEqual(decided, { state_changed_by: userId, day: '2026-05-04' });
    if (preview.kept.vulnerabilities !== null) assert.equal(preview.kept.vulnerabilities, 2);

    // Its published names, its address, and what was said of the record.
    const row = await readSoftware(runner.manager, tenantId, own, ['application']);
    assert.deepEqual([row.cpe_products.slice().sort(), row.cve_names, row.item_number, row.family, row.description], [['a:paessler:prtg', 'a:paessler:prtg_network_monitor'], [{ vendor: 'Paessler', product: 'PRTG' }], 43, 'database', 'Watches the network.']);
    await assert.rejects(readSoftware(runner.manager, tenantId, 'TEC-43', ['technology']), (error: any) => {
      assert.deepEqual(error.getResponse().moved_to, { kind: 'application', reference: 'APP-26' });
      return true;
    });
    assert.equal((await runner.query(`SELECT 1 FROM application_owners WHERE tenant_id = $1 AND application_id = $2`, [tenantId, app])).length, 1);
    assert.deepEqual(await rows(runner, `SELECT v.label AS said FROM end_of_support_actions a JOIN technology_versions v ON v.id = a.technology_version_id WHERE a.tenant_id = $1 AND v.technology_id = $2 ORDER BY 1`, [tenantId, own]), ['24.1', '25.2']);
    assert.equal((await runner.query(`SELECT 1 FROM application_technologies WHERE tenant_id = $1`, [tenantId])).length, 1);
    const audited = await rows(runner, `SELECT DISTINCT table_name || ' ' || action AS said FROM audit_log WHERE tenant_id = $1 AND record_id = ANY($2::uuid[]) ORDER BY 1`, [tenantId, [own, tech]]);
    for (const entry of ['technologies delete', 'technologies update', 'technology_versions create', 'technology_versions update', 'asset_technologies create']) assert.ok(audited.includes(entry), entry);

    // Taken out of the applications one day, it is the technology it was, with its reference.
    const back = await svc.change({ to: 'technology', items: [{ kind: 'application', id: app }] }, opts);
    assert.deepEqual([back.refused, back.changed[0]?.reference], [[], 'TEC-43']);
  });
}

/** The address the software has already stays, and the window says what is lost with the other one. */
async function oneAddress(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const { own, tech } = await twice(runner, space);
    await runner.query(`UPDATE technologies SET former_reference = 'TEC-12', item_number = 12 WHERE id = $1`, [own]);
    const [preview] = (await svc.preview(toApplication(tech), optsOf(runner, space))).items;
    assert.deepEqual([preview.lost, preview.hidden], [{ history: 1, decisions: 1, former_reference: 1, description: 1 }, {}]);
    assert.deepEqual((await svc.change(toApplication(tech), optsOf(runner, space))).refused, []);
    const [row] = await runner.query(`SELECT item_number, former_reference FROM technologies WHERE id = $1`, [own]);
    assert.deepEqual(row, { item_number: 12, former_reference: 'TEC-12' });
  });
}

async function refusals(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = optsOf(runner, space);
    const refused = async (body: any) => (await svc.change(body, opts)).refused.flatMap(({ refusals: found }: any) => found.map(({ reason }: any) => reason));

    // The same name, two entries of the catalog: two products.
    const jira = await application(runner, tenantId, 'Jira');
    await track(runner, tenantId, jira, await software(runner, tenantId, 'Jira', { kind: 'application', catalog_key: 'jira-software' }));
    const other = await software(runner, tenantId, 'jira', { catalog_key: 'jira-service-management' });
    assert.deepEqual([await refused(toApplication(other)), await refused(toApplication(other, { application: jira }))], [['application_follows'], ['application_follows']]);

    // Declared by another application: it stays theirs, and nothing is offered.
    const { app, tech } = await twice(runner, space);
    const same = async () => (await harness.get(ApplicationSoftwareService).get(app, { ...opts, readsInfrastructure: true })).same_product;
    assert.deepEqual(await same(), { kind: 'technology', id: tech, reference: 'TEC-43', name: NAME, servers: 3 });
    const declares = await track(runner, tenantId, await application(runner, tenantId, 'Intranet'), tech);
    assert.deepEqual([await refused(toApplication(tech)), await same()], [['declared_by'], null]);
    await runner.query(`DELETE FROM application_technologies WHERE id = $1`, [declares]);
    // The application itself declares it: that line goes with the record.
    await track(runner, tenantId, app, tech);
    assert.equal((await same())?.id, tech);

    // An application named must follow the product, and be named for one record.
    assert.deepEqual(await refused(toApplication(tech, { application: await application(runner, tenantId, 'Empty') })), ['not_found']);
    await assert.rejects(svc.preview({ to: 'application', application: app, items: [{ kind: 'technology', id: tech }, { kind: 'technology', id: other }] }, opts), /one record/);

    // Two notes that no longer fit are said before anything is written.
    await runner.query(`UPDATE technology_vulnerabilities SET note = repeat('x', 3990) WHERE tenant_id = $1 AND technology_id = $2 AND cve_id = 'CVE-2099-1001'`, [tenantId, tech]);
    const [long] = (await svc.preview(toApplication(tech), opts)).items;
    assert.match(long.refusals[0].message, /CVE-2099-1001/);
    await runner.query(`UPDATE technology_vulnerabilities SET note = NULL WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, tech]);
    assert.deepEqual(await refused(toApplication(tech)), []);
    assert.equal(await same(), null);
  });
}

/** One software for two applications: the window of one of them names it, and a server of the other stays the other's. */
async function sharedSoftware(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const svc = harness.get(SoftwareTypeChangeService);
    const { app, own, tech } = await twice(runner, space);
    const second = await application(runner, tenantId, 'Supervision B');
    await track(runner, tenantId, second, own);
    const [third] = await runner.query(`SELECT id FROM assets WHERE tenant_id = $1 AND name = 'MON-3'`, [tenantId]);
    await deploy(runner, tenantId, second, 'prod', [third.id]);
    const [unsaid] = (await svc.preview(toApplication(tech), optsOf(runner, space))).items;
    assert.deepEqual(unsaid.refusals.map(({ reason }: any) => reason), ['name_taken'], 'which of the two is for the person to say');
    assert.deepEqual((await svc.change(toApplication(tech, { application: app }), optsOf(runner, space))).refused, []);
    assert.deepEqual([await deployedOn(runner, space, app), await deployedOn(runner, space, second)], [['MON-1 prod', 'MON-2 test'], ['MON-3 prod']]);
  });
}

/** Another workspace: neither its record nor its application is seen, and nothing of it moves. */
async function tenantIsolation(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const theirs = await twice(runner, space);
    const other = await seedSpace(runner, seedManagedDocsKnowledgeAssets as never);
    const own = await software(runner, other.tenantId, NAME, { kind: 'application', catalog_key: 'prtg' });
    const app = await application(runner, other.tenantId, 'Watch');
    await track(runner, other.tenantId, app, own);
    const opts = optsOf(runner, other);
    assert.equal((await harness.get(ApplicationSoftwareService).get(app, { ...opts, readsInfrastructure: true })).same_product, null);
    assert.deepEqual((await svc.preview(toApplication(theirs.tech), opts)).items[0].refusals.map(({ reason }: any) => reason), ['not_found']);
    const mine = await software(runner, other.tenantId, NAME, { catalog_key: 'prtg' });
    assert.deepEqual((await svc.preview(toApplication(mine, { application: theirs.app }), opts)).items[0].refusals.map(({ reason }: any) => reason).includes('not_found'), true);
    assert.deepEqual((await svc.change(toApplication(mine), opts)).refused, []);
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [space.tenantId]);
    assert.equal(await exists(runner, theirs.tech), true);
    assert.equal((await linksOn(runner, space, theirs.own)).length, 1);
  });
}

/** Whoever does not read the technologies is not told there is one. */
async function rights(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { app, tech } = await twice(runner, space);
    const seen = async (permissions: Record<string, string>) => (await harness.get(ApplicationsController).getSoftware(app, { manager: runner.manager, tenantId: space.tenantId, userId: space.userId, isAdmin: false, permissions } as never)).same_product?.id ?? null;
    assert.deepEqual([await seen({ applications: 'admin' }), await seen({ applications: 'reader', infrastructure: 'reader' })], [null, tech]);
  });
}

/** The same record merged twice at once: the second waits, then finds it gone. */
async function twoAtOnce(harness: Harness) {
  const dataSource: DataSource = harness.get(DataSource);
  const svc = harness.get(SoftwareTypeChangeService);
  const [setup, first, second] = [0, 1, 2].map(() => dataSource.createQueryRunner());
  let space: Space | null = null;
  const begin = async (runner: QueryRunner) => {
    await runner.startTransaction();
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [space!.tenantId]);
  };
  try {
    await setup.startTransaction();
    space = await seedSpace(setup, seedManagedDocsKnowledgeAssets as never);
    const { app, own, tech } = await twice(setup, space);
    const [byVersion] = await setup.query(`SELECT id FROM technology_versions WHERE technology_id = $1 LIMIT 1`, [tech]);
    await setup.commitTransaction();
    await Promise.all([begin(first), begin(second)]);
    const one = await svc.change(toApplication(tech), optsOf(first, space));
    let done = false;
    const waiting = svc.change(toApplication(tech), optsOf(second, space)).then((result: any) => { done = true; return result; });
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(done, false, 'the second waits for the first');
    await first.commitTransaction();
    const two = await waiting;
    await second.commitTransaction();
    assert.deepEqual([one.refused, two.changed, two.refused[0].refusals.map(({ reason }: any) => reason)], [[], [], ['not_found']]);
    await begin(setup);
    assert.equal((await linksOn(setup, space, own)).length, 3);
    assert.equal((await setup.query(`SELECT 1 FROM technology_versions WHERE id = $1`, [byVersion.id])).length, 0);
    assert.equal((await deployedOn(setup, space, app)).length, 3);
    await setup.rollbackTransaction();
  } finally {
    for (const runner of [first, second, setup]) if (runner.isTransactionActive) await runner.rollbackTransaction();
    if (space) {
      await begin(setup);
      for (const table of ['audit_log', 'technologies', 'app_asset_assignments', 'app_instances', 'applications', 'assets']) await setup.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [space.tenantId]);
      await setup.query(`DELETE FROM tenants WHERE id = $1`, [space.tenantId]);
      await setup.commitTransaction();
    }
    for (const runner of [first, second, setup]) await runner.release();
  }
}

const is = (over: Record<string, unknown> = {}) => ({ name: 'PRTG', catalog_key: null, cpe_products: [], cve_names: [], ...over }) as never;
assert.equal(sameProduct(is({ name: 'A', catalog_key: 'prtg' }), is({ name: 'B', catalog_key: 'prtg' })), true);
assert.equal(sameProduct(is({ catalog_key: 'prtg' }), is({ catalog_key: 'other', cpe_products: ['a:x:y'] })), false, 'two entries are two products, whatever the name');
assert.equal(sameProduct(is({ name: 'A', catalog_key: 'prtg', cpe_products: ['a:x:Y'] }), is({ name: 'B', cpe_products: ['a:x:y'] })), true);
assert.equal(sameProduct(is({ name: 'A', cve_names: [{ vendor: 'Paessler GmbH', product: 'PRTG-Network Monitor' }] }), is({ name: 'B', cve_names: [{ vendor: 'paessler gmbh', product: 'prtg network monitor', version: '1' }] })), true);
assert.equal(sameProduct(is({ name: ' prtg' }), is()), true);
assert.equal(sameProduct(is({ name: 'A' }), is({ name: 'B' })), false);

void runOn('software merge', [
  ['a technology and the software of an application become one', mergesTheTwo],
  ['one former address', oneAddress],
  ['what refuses it, and what is offered', refusals],
  ['a software two applications follow', sharedSoftware],
  ['the workspaces are apart', tenantIsolation],
  ['the rights', rights],
  ['two merges at once', twoAtOnce],
]);
