// @database-spec
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { AiRelationMutationSupportService } from '../../ai/mutation/ai-relation-mutation-support.service';
import { AppAssetAssignmentsService } from '../../app-asset-assignments/app-asset-assignments.service';
import { runCompanyRemoval } from '../../applications/application-company-removal';
import { ApplicationsDeleteService } from '../../applications/applications-delete.service';
import { ApplicationSoftwareService } from '../../applications/services/application-software.service';
import { assetCsvConfig } from '../../assets/asset-csv.config';
import { AssetsCrudService } from '../../assets/services/assets-crud.service';
import { AuditService } from '../../audit/audit.service';
import { Features } from '../../config/features';
import { SoftwareKinds1856910000000 } from '../../migrations/1856910000000-software-kinds';
import { stepEvidence } from '../../onboarding/onboarding-step-evidence';
import { VulnerabilitiesService } from '../../vulnerabilities/vulnerabilities.service';
import { VulnerabilityReachService } from '../../vulnerabilities/vulnerability-reach.service';
import { SoftwareTypeChangeService } from '../software-type-change.service';
import { TechnologyLinksService } from '../technology-links.service';
import { application, deploy, install, one, runOn, server, software, track, version, vulnerability, type Harness, type Space } from './software-types.fixtures';

// One software for several applications (26.12.5): it is on the servers where one of them is deployed and on no
// other, a server names those it runs, and they change type together or alone.

Features.VULNERABILITY_FEED_ENABLED = true;
const optsOf = (runner: QueryRunner, { tenantId, userId }: Space) => ({ manager: runner.manager, tenantId, userId });
const namesOf = (rows: Array<{ name: string }> | undefined) => (rows ?? []).map(({ name }) => name);

/** WordPress, followed by a public site on WEB-1 and an intranet on WEB-2. */
async function wordpress(runner: QueryRunner, tenantId: string) {
  const id = await software(runner, tenantId, 'WordPress', { kind: 'application' });
  const label = await version(runner, tenantId, id, '6.5');
  const place = async (name: string, reference: string, serverName: string) => {
    const app = await application(runner, tenantId, name, { sequential_id: reference });
    const asset = await server(runner, tenantId, serverName);
    const instance = await deploy(runner, tenantId, app, 'prod', [asset]);
    await install(runner, tenantId, asset, id, label, '6.5.2');
    await track(runner, tenantId, app, id);
    return { app, asset, instance };
  };
  return { id, label, site: await place('Public site', 'APP-901', 'WEB-1'), intranet: await place('Intranet', 'APP-902', 'WEB-2') };
}
const serversOf = async (runner: QueryRunner, tenantId: string, id: string) => namesOf(await runner.query(
  `SELECT a.name FROM asset_technologies l JOIN assets a ON a.id = l.asset_id WHERE l.tenant_id = $1 AND l.technology_id = $2 ORDER BY 1`, [tenantId, id]));

async function testNamesOfTheServer(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const opts = optsOf(runner, space);
    const { id, label, site, intranet } = await wordpress(runner, space.tenantId);
    await vulnerability(runner, space.tenantId, id, label, 'CVE-2099-30001');
    const reach = harness.get(VulnerabilityReachService);
    for (const [asset, name] of [[site.asset, 'Public site'], [intranet.asset, 'Intranet']]) {
      const { items } = await harness.get(TechnologyLinksService).technologiesOfAsset(asset, opts, {});
      assert.deepEqual(items.map((item: any) => namesOf(item.software_of)), [[name]], 'the software of the server');
      assert.deepEqual((await reach.ofAsset(asset, opts, {})).rows.map((row: any) => namesOf(row.software_of)), [[name]], 'its vulnerabilities');
    }
    assert.deepEqual((await reach.ofApplication(site.app, opts, {})).rows.map((row: any) => namesOf(row.software_of)), [['Public site']]);
    const list = await harness.get(VulnerabilitiesService).list({}, opts, {});
    assert.deepEqual(list.items.map((row: any) => namesOf(row.software_of)), [['Intranet', 'Public site']], 'the list is about both');
  });
}

async function testTheSoftwareLeavesWithTheDeployment(harness: Harness) {
  const cases: Array<[string, (runner: QueryRunner, space: Space, all: Awaited<ReturnType<typeof wordpress>>) => Promise<unknown>]> = [
    ['a server removed', async (runner, { tenantId, userId }, { site }) => {
      const assignment = await one(runner, `SELECT id FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = $2`, [tenantId, site.instance]);
      await harness.get(AppAssetAssignmentsService).delete(site.instance, assignment, userId, { manager: runner.manager, tenantId });
    }],
    ['a server replaced', async (runner, { tenantId, userId }, { site }) => {
      const assignment = await one(runner, `SELECT id FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = $2`, [tenantId, site.instance]);
      await harness.get(AppAssetAssignmentsService).update(site.instance, assignment, { asset_id: await server(runner, tenantId, 'WEB-3') }, userId, { manager: runner.manager, tenantId });
    }],
    ['the application deleted', (runner, { userId }, { site }) => harness.get(ApplicationsDeleteService).delete(site.app, { manager: runner.manager, userId })],
    ['a company taken off, its deployment with it', (runner, { tenantId, userId }, { site }) => runCompanyRemoval(runner.manager, tenantId,
      { items: [{ type: 'deployment', id: site.instance, action: 'delete', companies: [] }] } as never,
      { audit: harness.get(AuditService), userId, source: {} as never, deleteInterfaces: async () => undefined })],
    ['a server removed by the assistant', (runner, { tenantId, userId }, { site }) => (harness.get(AiRelationMutationSupportService) as any)
      .replaceAppAssetAssignments({ manager: runner.manager, tenantId, userId }, site.app, [], { source: 'ai_chat', sourceRef: null })],
    ['the tracking stopped', (runner, space, { site }) => harness.get(ApplicationSoftwareService).set(site.app, { none: true }, optsOf(runner, space))],
  ];
  for (const [label, leave] of cases) {
    await harness.inSpace(async (runner, space) => {
      const all = await wordpress(runner, space.tenantId);
      await leave(runner, space, all);
      assert.deepEqual(await serversOf(runner, space.tenantId, all.id), ['WEB-2'], label);
      const audited = await runner.query(
        `SELECT 1 FROM audit_log WHERE tenant_id = $1 AND table_name = 'asset_technologies' AND record_id = $2 AND action = 'delete' AND before_json->>'asset_id' = $3`, [space.tenantId, all.id, all.site.asset]);
      assert.equal(audited.length, 1, `${label}: said in the history`);
    });
  }
}

/** The members of a cluster have the software while the cluster does, and another application keeps it there. */
async function testAClusterAndItsMembers(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId, userId } = space;
    const { id, label, site, intranet } = await wordpress(runner, tenantId);
    const cluster = await server(runner, tenantId, 'WEB-CLUSTER', 'prod', true);
    const members = [await server(runner, tenantId, 'NODE-1'), await server(runner, tenantId, 'NODE-2')];
    for (const member of members) {
      await runner.query(`INSERT INTO asset_cluster_members (tenant_id, cluster_id, asset_id) VALUES ($1, $2, $3)`, [tenantId, cluster, member]);
      await install(runner, tenantId, member, id, label);
    }
    const assign = (instance: string, asset: string) => one(runner, `INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app') RETURNING id`, [tenantId, instance, asset]);
    const assignment = await assign(site.instance, cluster);
    await assign(intranet.instance, members[1]);
    const opts = { manager: runner.manager, tenantId };
    const crud = harness.get(AssetsCrudService);
    await harness.get(AppAssetAssignmentsService).delete(site.instance, assignment, userId, opts);
    assert.deepEqual(await serversOf(runner, tenantId, id), ['NODE-2', 'WEB-1', 'WEB-2'], 'NODE-2 has the intranet');
    await assign(site.instance, cluster);
    await install(runner, tenantId, members[0], id, label);
    await crud.replaceClusterMembers(cluster, [members[1]], tenantId, userId, opts);
    assert.deepEqual(await serversOf(runner, tenantId, id), ['NODE-2', 'WEB-1', 'WEB-2'], 'a member taken out leaves with nothing');
    // A file that retires the cluster: it passes no deployment on.
    await crud.replaceClusterMembers(cluster, members, tenantId, userId, opts);
    await install(runner, tenantId, members[0], id, label);
    await runner.query(`UPDATE assets SET status = 'retired' WHERE tenant_id = $1 AND id = $2`, [tenantId, cluster]);
    await assetCsvConfig.afterCommit!([{ id: cluster }], { manager: runner.manager, tenantId, userId, params: {} } as never);
    assert.deepEqual(await serversOf(runner, tenantId, id), ['NODE-2', 'WEB-1', 'WEB-2']);
    // Out of service, a server keeps what it has.
    await runner.query(`UPDATE assets SET status = 'retired' WHERE tenant_id = $1 AND id = $2`, [tenantId, site.asset]);
    await harness.get(ApplicationsDeleteService).delete(site.app, { manager: runner.manager, userId });
    assert.deepEqual(await serversOf(runner, tenantId, id), ['NODE-2', 'WEB-1', 'WEB-2']);
    await crud.update(site.asset, { status: 'active' }, tenantId, userId, opts);
    assert.deepEqual(await serversOf(runner, tenantId, id), ['NODE-2', 'WEB-2'], 'back in service, it has the software of the applications it runs');
  });
}

async function testTogetherOrAlone(harness: Harness) {
  const changes = harness.get(SoftwareTypeChangeService);
  for (const to of ['technology', 'utility'] as const) {
    const prefix = to === 'utility' ? 'UTI' : 'TEC';
    await harness.inSpace(async (runner, space) => {
      const { tenantId } = space;
      const { id, site, intranet } = await wordpress(runner, tenantId);
      await runner.query(`UPDATE applications SET notes = 'Kept by the web team' WHERE id = $1`, [site.app]);
      await runner.query(`UPDATE applications SET notes = 'Behind the VPN' WHERE id = $1`, [intranet.app]);
      const [{ item_number: number }] = await runner.query(`SELECT item_number FROM technologies WHERE id = $1`, [id]);
      const body = { to, family: 'web_server', items: [{ kind: 'application', id: site.app }, { kind: 'application', id: intranet.app }] };
      const { items } = await changes.preview(body, optsOf(runner, space));
      assert.deepEqual(items.map((item: any) => [item.new_reference, item.new_name, namesOf(item.joined_with), item.kept.applications, item.refusals]),
        [[`${prefix}-${number}`, 'WordPress', ['Intranet'], 0, []], [`${prefix}-${number}`, 'WordPress', ['Public site'], 0, []]]);
      const result = await changes.change(body, optsOf(runner, space));
      assert.deepEqual([result.refused, result.changed.map((row: any) => [row.id, row.reference])], [[], [[id, `${prefix}-${number}`], [id, `${prefix}-${number}`]]]);
      const records = await runner.query(`SELECT kind, name, notes FROM technologies WHERE tenant_id = $1`, [tenantId]);
      assert.deepEqual(records, [{ kind: to, name: 'WordPress', notes: 'Kept by the web team\n\nBehind the VPN' }], 'one record, which says what both said');
      assert.deepEqual(await serversOf(runner, tenantId, id), ['WEB-1', 'WEB-2']);
      assert.equal((await runner.query(`SELECT 1 FROM applications WHERE tenant_id = $1`, [tenantId])).length, 0);
    });
  }
  await harness.inSpace(async (runner, space) => {
    const { id, site, intranet } = await wordpress(runner, space.tenantId);
    const body = { to: 'technology', family: 'web_server', items: [{ kind: 'application', id: site.app }] };
    const { items: [item] } = await changes.preview(body, optsOf(runner, space));
    assert.deepEqual([item.joined_with, item.kept.applications], [[], 1], 'the other one is said');
    assert.deepEqual((await changes.change(body, optsOf(runner, space))).refused, []);
    assert.deepEqual(await runner.query(`SELECT application_id, technology_id FROM application_technologies WHERE tenant_id = $1`, [space.tenantId]), [{ application_id: intranet.app, technology_id: id }], 'and declares it');
  });
}

async function testATypedVersion(harness: Harness) {
  const changes = harness.get(SoftwareTypeChangeService);
  for (const known of [false, true]) {
    await harness.inSpace(async (runner, space) => {
      const { tenantId } = space;
      const app = await application(runner, tenantId, 'AnyDesk', { version: '8.0.9' });
      const id = await software(runner, tenantId, 'AnyDesk', { kind: 'application' });
      const asset = await server(runner, tenantId, 'SRV-A');
      await deploy(runner, tenantId, app, 'prod', [asset]);
      await install(runner, tenantId, asset, id, known ? await version(runner, tenantId, id, '9.0') : null);
      await track(runner, tenantId, app, id);
      const body = { to: 'utility', items: [{ kind: 'application', id: app }] };
      const { items: [item] } = await changes.preview(body, optsOf(runner, space));
      assert.deepEqual([item.kept.versions, item.new_name], [1, null]);
      await changes.change(body, optsOf(runner, space));
      const links = await runner.query(`SELECT v.label FROM asset_technologies l LEFT JOIN technology_versions v ON v.id = l.technology_version_id WHERE l.tenant_id = $1`, [tenantId]);
      assert.deepEqual(links, [{ label: known ? '9.0' : '8.0.9' }], known ? 'the version of the software wins' : 'the only version known is kept');
    });
  }
}

async function testAReplacementThatBecomesAnApplication(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const id = await software(runner, tenantId, 'PostgreSQL', { family: 'database' });
    const old = await software(runner, tenantId, 'Old DB', { family: 'database', replaced_by_id: id });
    const body = { to: 'application', items: [{ kind: 'technology', id }] };
    const changes = harness.get(SoftwareTypeChangeService);
    assert.deepEqual((await changes.preview(body, optsOf(runner, space))).items[0].lost, { replacement_of: 1 });
    await changes.change(body, optsOf(runner, space));
    assert.deepEqual(await runner.query(`SELECT replaced_by_id FROM technologies WHERE id = $1`, [old]), [{ replaced_by_id: null }]);
    const [{ before_json: before }] = await runner.query(`SELECT before_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'technologies' AND record_id = $2`, [tenantId, old]);
    assert.equal(before.replaced_by_id, id);
  });
}

async function testWhoElseTheAlertsAreFor(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId, userId } = space;
    const { site } = await wordpress(runner, tenantId);
    await runner.query(`INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [tenantId, site.app, userId]);
    const seen = async (accessScope?: unknown) => {
      const { software: found } = await harness.get(ApplicationSoftwareService).get(site.app, { ...optsOf(runner, space), accessScope });
      return [namesOf(found.shared_with), found.shared_with_hidden];
    };
    assert.deepEqual(await seen(), [['Intranet'], 0]);
    assert.deepEqual(await seen({ userId }), [[], 1], 'counted, not named');
  });
}

async function testTheFirstSteps(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const app = await application(runner, tenantId, 'Forge');
    const done = async () => (await runner.query(`SELECT ${stepEvidence('own_technologies', 'it' as never)} AS done`, [tenantId]))[0].done;
    await track(runner, tenantId, app, await software(runner, tenantId, 'GitForge', { kind: 'application' }));
    assert.equal(await done(), false, 'the software it is links no technology');
    await track(runner, tenantId, app, await software(runner, tenantId, 'PostgreSQL'));
    assert.equal(await done(), true);
  });
}

async function testTheReferenceAnIncidentIsFoundBy(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId } = space;
    const id = await software(runner, tenantId, 'PuTTY', { family: 'other' });
    const incident = await one(runner, `INSERT INTO incidents (tenant_id, item_number, title, severity, confidential, status) VALUES ($1, 1, 'Outage', 'low', false, 'open') RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO incident_technologies (tenant_id, incident_id, technology_id) VALUES ($1, $2, $3)`, [tenantId, incident, id]);
    const [{ item_number: number }] = await runner.query(`SELECT item_number FROM technologies WHERE id = $1`, [id]);
    const found = async () => Promise.all(['TEC', 'UTI'].map(async (prefix) => (await runner.query(
      `SELECT count(*)::int AS n FROM search_index WHERE tenant_id = $1 AND entity_type = 'incidents' AND search_vector @@ plainto_tsquery('simple', $2)`, [tenantId, `${prefix}-${number}`]))[0].n));
    assert.deepEqual(await found(), [1, 0]);
    await harness.get(SoftwareTypeChangeService).change({ to: 'utility', items: [{ kind: 'technology', id }] }, optsOf(runner, space));
    assert.deepEqual(await found(), [0, 1]);
    await runner.query(`UPDATE technologies SET name = 'PuTTY 2' WHERE id = $1`, [id]);
    assert.deepEqual(await found(), [0, 1], 'after a new name too');

    const migration = new SoftwareKinds1856910000000();
    await migration.down(runner);
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    assert.deepEqual(await found(), [1, 0], 'without the types, a technology again');
    await runner.query(`UPDATE technologies SET name = 'PuTTY 3' WHERE id = $1`, [id]);
    assert.deepEqual(await found(), [1, 0]);
    await migration.up(runner);
    await migration.up(runner);
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    await runner.query(`UPDATE technologies SET kind = 'utility' WHERE id = $1`, [id]);
    assert.deepEqual(await found(), [0, 1]);
  });
}

void runOn('software shared by several applications', [
  ['a server names the applications it runs', testNamesOfTheServer],
  ['the software leaves with the deployment', testTheSoftwareLeavesWithTheDeployment],
  ['a cluster and its members', testAClusterAndItsMembers],
  ['applications that are one software change type together, or alone', testTogetherOrAlone],
  ['a typed version is kept', testATypedVersion],
  ['a replacement that becomes an application', testAReplacementThatBecomesAnApplication],
  ['who else the alerts are for', testWhoElseTheAlertsAreFor],
  ['the first steps', testTheFirstSteps],
  ['the reference an incident is found by', testTheReferenceAnIncidentIsFoundBy],
]);
