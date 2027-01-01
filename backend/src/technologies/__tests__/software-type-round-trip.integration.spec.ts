// @database-spec
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { seedItem } from '../../spend/__tests__/round-inputs.fixtures';
import { ApplicationsService } from '../../applications/services/applications.service';
import { SoftwareTypeChangeService } from '../software-type-change.service';
import { readSoftware } from '../technology-rows';
import { application, deploy, install, one, runOn, server, software, track, version, vulnerability, type Harness, type Space } from './software-types.fixtures';

// What a software is may change, and change back: the row stays the same one. A technology made an
// application by mistake comes back whole, a utility hides without erasing, an application's own
// software becomes the record, and a refused record does not stop the others.

const TABLES = ['technology_owners', 'technology_support_contacts', 'technology_contracts', 'technology_spend_items', 'technology_projects', 'technology_links',
  'incident_technologies', 'asset_technologies', 'technology_versions', 'technology_vulnerabilities', 'application_technologies'] as const;

/** Everything the record holds, without what a move rewrites by nature: ids and dates of links, the address it had. */
async function whole(runner: QueryRunner, tenantId: string, id: string) {
  const [row] = await runner.query(`SELECT to_jsonb(t) - 'updated_at' - 'former_reference' AS row FROM technologies t WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
  const children: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    const keepsId = ['asset_technologies', 'technology_versions', 'technology_vulnerabilities'].includes(table);
    const rows = await runner.query(
      `SELECT to_jsonb(l) - 'created_at' - 'updated_at' ${keepsId ? '' : `- 'id'`} AS row FROM ${table} l WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, id]);
    children[table] = rows.map((item: any) => JSON.stringify(item.row)).sort();
  }
  children.technology_attachments = (await runner.query(`SELECT original_filename FROM technology_attachments WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, id])).map((item: any) => item.original_filename);
  return { row: row?.row, ...children };
}

/** A technology with all a record may hold, on a cluster of two, a test server and a retired one. */
async function fullTechnology(harness: Harness, runner: QueryRunner, { tenantId, userId }: Space, values: Record<string, unknown> = {}) {
  const id = await software(runner, tenantId, 'PostgreSQL', {
    family: 'database', editor: 'PGDG', hosting_type: 'colocation', description: 'The database of the plant.', notes: 'Upgraded each spring.', support_notes: 'Ask the team first.',
    recovery_wave: null, rto_minutes: 240, rpo_minutes: 60, admin_zone: null, cpe_products: ['a:postgresql:postgresql'], ...values,
  });
  const cluster = await server(runner, tenantId, 'PG-CL', 'prod', true);
  const nodes = [await server(runner, tenantId, 'PG-01'), await server(runner, tenantId, 'PG-02')];
  for (const node of nodes) await runner.query(`INSERT INTO asset_cluster_members (tenant_id, cluster_id, asset_id) VALUES ($1, $2, $3)`, [tenantId, cluster, node]);
  const test = await server(runner, tenantId, 'PG-TEST', 'test');
  const retired = await server(runner, tenantId, 'PG-OLD');
  await runner.query(`UPDATE assets SET status = 'retired' WHERE tenant_id = $1 AND id = $2`, [tenantId, retired]);
  const [v16, v15] = [await version(runner, tenantId, id, '16', '2028-11-09'), await version(runner, tenantId, id, '15', '2027-11-11')];
  await install(runner, tenantId, cluster, id, v16);
  for (const node of nodes) await install(runner, tenantId, node, id, v16, '16.4');
  await install(runner, tenantId, test, id, v15);
  await install(runner, tenantId, retired, id, null);
  await vulnerability(runner, tenantId, id, v16, 'CVE-2099-10001');
  await vulnerability(runner, tenantId, id, v15, 'CVE-2099-10002', 'not_affected');
  await runner.query(`INSERT INTO technology_owners (tenant_id, technology_id, user_id, owner_type) VALUES ($1, $2, $3, 'it'), ($1, $2, $3, 'business')`, [tenantId, id, userId]);
  const contact = await one(runner, `INSERT INTO contacts (tenant_id, email) VALUES ($1, 'support@example.invalid') RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO technology_support_contacts (tenant_id, technology_id, contact_id, role) VALUES ($1, $2, $3, 'Escalation')`, [tenantId, id, contact]);
  const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Co', 'FR', 'Lyon') RETURNING id`, [tenantId]);
  const supplier = await one(runner, `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'EDB') RETURNING id`, [tenantId]);
  const contract = await one(runner, `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date) VALUES ($1, 'Support', $2, $3, DATE '2026-01-01') RETURNING id`, [tenantId, company, supplier]);
  await runner.query(`INSERT INTO technology_contracts (tenant_id, technology_id, contract_id) VALUES ($1, $2, $3)`, [tenantId, id, contract]);
  for (const line of [await seedItem(runner, 'opex', tenantId, 1, 'Support'), await seedItem(runner, 'capex', tenantId, 2, 'Migration')]) {
    await runner.query(`INSERT INTO technology_spend_items (tenant_id, technology_id, spend_item_id) VALUES ($1, $2, $3)`, [tenantId, id, line]);
  }
  const project = await one(runner, `INSERT INTO portfolio_projects (tenant_id, name, item_number) VALUES ($1, 'Upgrade', 1) RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO technology_projects (tenant_id, technology_id, project_id) VALUES ($1, $2, $3)`, [tenantId, id, project]);
  await runner.query(`INSERT INTO technology_links (tenant_id, technology_id, description, url) VALUES ($1, $2, 'Runbook', 'https://wiki.example/pg')`, [tenantId, id]);
  const incident = await one(runner, `INSERT INTO incidents (tenant_id, item_number, title, severity, confidential, status) VALUES ($1, 1, 'Outage', 'low', false, 'open') RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO incident_technologies (tenant_id, incident_id, technology_id) VALUES ($1, $2, $3)`, [tenantId, incident, id]);
  const key = `files/${tenantId}/technologies/${id}/plan.txt`;
  harness.objects.set(key, Buffer.from('plan'));
  await runner.query(`INSERT INTO technology_attachments (tenant_id, technology_id, original_filename, stored_filename, storage_path, size) VALUES ($1, $2, 'plan.txt', 'plan.txt', $3, 4)`, [tenantId, id, key]);
  const [{ item_number }] = await runner.query(`SELECT item_number FROM technologies WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
  return { id, reference: `TEC-${item_number}`, number: Number(item_number), cluster, nodes, test };
}

const movedTo = async (read: Promise<unknown>) => {
  try {
    await read;
  } catch (error: any) {
    const { code, moved_to } = error.getResponse?.() ?? {};
    return code === 'SOFTWARE_TYPE_CHANGED' ? moved_to : error.message;
  }
  return 'found';
};

/** The technology becomes an application, then the undo of the notification gives the same technology back. */
async function testTechnologyToApplicationAndBack(harness: Harness) {
  for (const chosen of [false, true]) {
    await harness.inSpace(async (runner, space) => {
      const svc = harness.get(SoftwareTypeChangeService);
      const opts = { manager: runner.manager, tenantId: space.tenantId, userId: space.userId };
      const tech = await fullTechnology(harness, runner, space, chosen ? { vulnerability_alerts: false, vulnerability_alerts_chosen: true } : {});
      const before = await whole(runner, space.tenantId, tech.id);
      // The templates of a new workspace are documents too.
      const others = () => runner.query(`SELECT (SELECT count(*)::int FROM applications WHERE tenant_id = $1) AS applications, (SELECT count(*)::int FROM documents WHERE tenant_id = $1) AS documents`, [space.tenantId]);
      const started = await others();

      const { items: [preview] } = await svc.preview({ to: 'application', items: [{ kind: 'technology', id: tech.reference }] }, opts);
      assert.deepEqual(preview.refusals, []);
      assert.deepEqual(preview.moved, { owners: 2, support_contacts: 1, contracts: 1, budget_lines: 2, projects: 1, links: 1, attachments: 1, incidents: 1 });
      assert.deepEqual([preview.kept.versions, preview.kept.servers, preview.deployments, preview.to_complete, preview.undoable], [2, 5, 2, ['criticality', 'companies'], true]);
      assert.deepEqual(await whole(runner, space.tenantId, tech.id), before, 'a preview writes nothing');

      const { changed: [app], refused, undo, files } = await svc.change({ to: 'application', items: [{ kind: 'technology', id: tech.id }] }, opts);
      assert.deepEqual(refused, []);
      assert.equal(app.kind, 'application');
      assert.match(app.reference, /^APP-\d+$/);
      assert.deepEqual(undo, [{ to: 'technology', items: [{ kind: 'application', id: app.id }] }]);
      await svc.settleFiles(files, true);
      const between = await whole(runner, space.tenantId, tech.id) as any;
      assert.equal(between.row.kind, 'application');
      assert.equal(between.row.vulnerability_alerts, !chosen);
      for (const table of ['asset_technologies', 'technology_versions', 'technology_vulnerabilities'] as const) assert.deepEqual(between[table], (before as any)[table], `${table} stays on the software`);
      assert.deepEqual([between.technology_owners, between.technology_contracts, between.technology_attachments, between.incident_technologies], [[], [], [], []], 'the rest moved');
      const [record] = await runner.query(`SELECT name, editor, notes, support_notes, rto_minutes, rpo_minutes FROM applications WHERE tenant_id = $1 AND id = $2`, [space.tenantId, app.id]);
      assert.deepEqual(record, { name: 'PostgreSQL', editor: 'PGDG', notes: 'Upgraded each spring.', support_notes: 'Ask the team first.', rto_minutes: 240, rpo_minutes: 60 });
      const placed = await runner.query(
        `SELECT i.environment, array_agg(a.name ORDER BY a.name) AS servers FROM app_instances i JOIN app_asset_assignments x ON x.tenant_id = i.tenant_id AND x.app_instance_id = i.id
           JOIN assets a ON a.id = x.asset_id WHERE i.tenant_id = $1 AND i.application_id = $2 GROUP BY i.environment ORDER BY i.environment`, [space.tenantId, app.id]);
      assert.deepEqual(placed, [{ environment: 'prod', servers: ['PG-CL'] }, { environment: 'test', servers: ['PG-TEST'] }], 'one deployment per environment; the cluster brings its members, the retired server is left out');
      assert.deepEqual(await movedTo(readSoftware(runner.manager, space.tenantId, tech.reference, ['technology'])), { kind: 'application', reference: app.reference }, 'the old address leads to the application');

      const back = await svc.change(undo[0], opts);
      assert.deepEqual(back.refused, []);
      assert.deepEqual([back.changed[0].id, back.changed[0].reference, back.undo], [tech.id, tech.reference, []]);
      await svc.settleFiles(back.files, true);
      assert.deepEqual(await whole(runner, space.tenantId, tech.id), before, 'the same technology');
      assert.equal(harness.objects.size, 1, 'one copy of its file');
      assert.deepEqual(await movedTo(harness.get(ApplicationsService).get(app.reference, { manager: runner.manager })), { kind: 'technology', reference: tech.reference });
      assert.deepEqual(await others(), started, 'neither the application nor a copy of its description stays');
      const audited = await runner.query(
        `SELECT table_name, before_json->>'reference' AS was, after_json->>'reference' AS is_now FROM audit_log
          WHERE tenant_id = $1 AND action = 'update' AND before_json->>'kind' IS DISTINCT FROM after_json->>'kind' AND after_json->>'kind' IS NOT NULL ORDER BY table_name, was NULLS FIRST`, [space.tenantId]);
      assert.deepEqual(audited, [
        { table_name: 'applications', was: app.reference, is_now: tech.reference }, { table_name: 'applications', was: tech.reference, is_now: app.reference },
        { table_name: 'technologies', was: null, is_now: tech.reference }, { table_name: 'technologies', was: tech.reference, is_now: null },
      ], 'one row on each record, each way');
    });
  }
}

/** A utility hides what it does not show and erases nothing. */
async function testTechnologyToUtilityAndBack(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = { manager: runner.manager, tenantId: space.tenantId, userId: space.userId, mayDeleteApplications: false };
    const tech = await fullTechnology(harness, runner, space);
    const before = await whole(runner, space.tenantId, tech.id) as any;
    const { items: [preview] } = await svc.preview({ to: 'utility', items: [{ kind: 'technology', id: tech.id }] }, opts);
    assert.deepEqual([preview.hidden.owners, preview.hidden.contracts, preview.hidden.family, preview.lost, preview.new_reference, preview.undoable], [2, 1, 1, {}, `UTI-${tech.number}`, true]);
    const { changed: [utility], undo } = await svc.change({ to: 'utility', items: [{ kind: 'technology', id: tech.id }] }, opts);
    assert.equal(utility.reference, `UTI-${tech.number}`);
    const hidden = await whole(runner, space.tenantId, tech.id) as any;
    assert.deepEqual({ ...hidden, row: { ...hidden.row, kind: 'technology', vulnerability_alerts: true } }, before, 'only the type and the alerts change');
    assert.equal(hidden.row.vulnerability_alerts, false, 'a utility starts out of the alerts');
    assert.deepEqual(await movedTo(readSoftware(runner.manager, space.tenantId, tech.reference, ['technology'])), { kind: 'utility', reference: utility.reference });
    await svc.change(undo[0], opts);
    assert.deepEqual(await whole(runner, space.tenantId, tech.id), before);

    // The utility becomes an application: what it hid goes with it.
    await svc.change({ to: 'utility', items: [{ kind: 'technology', id: tech.id }] }, opts);
    const made = await svc.change({ to: 'application', items: [{ kind: 'utility', id: utility.reference }] }, opts);
    assert.deepEqual(made.undo, [], 'who may not delete an application is not offered to undo');
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM application_owners WHERE tenant_id = $1 AND application_id = $2`, [space.tenantId, made.changed[0].id]))[0].n, 2);
    assert.deepEqual(await movedTo(readSoftware(runner.manager, space.tenantId, utility.reference, ['utility'])), { kind: 'application', reference: made.changed[0].reference });
  });
}

/** A utility that becomes a technology takes the family of the catalog; without one it is asked, for that record alone, and undoing asks nothing. */
async function testFamilyOfAUtility(harness: Harness) {
  await harness.inSpace(async (runner, { tenantId, userId }) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = { manager: runner.manager, tenantId, userId };
    const known = await software(runner, tenantId, 'PostgreSQL', { kind: 'utility', catalog_key: 'postgresql' });
    const typed = await software(runner, tenantId, 'Shelf Packer', { kind: 'utility' });
    const items = [known, typed].map((id) => ({ kind: 'utility', id }));
    const familyOf = async (id: string) => (await runner.query(`SELECT family FROM technologies WHERE tenant_id = $1 AND id = $2`, [tenantId, id]))[0].family;
    const { items: previews } = await svc.preview({ to: 'technology', items }, opts);
    assert.deepEqual(previews.map(({ family, to_complete }: any) => [family, to_complete]), [['database', []], [null, ['family']]]);
    assert.equal((await svc.change({ to: 'technology', items: [items[1]] }, opts)).refused[0].refusals[0].reason, 'family_required');
    const { refused } = await svc.change({ to: 'technology', items: [items[0], { ...items[1], family: 'other' }] }, opts);
    assert.deepEqual([refused, await familyOf(known), await familyOf(typed)], [[], 'database', 'other']);
    const { undo } = await svc.change({ to: 'utility', items: [{ kind: 'technology', id: typed }] }, opts);
    assert.deepEqual((await svc.change(undo[0], opts)).refused, [], 'the family it had');

    // Taken back to a utility: neither the family chosen nor the one of the catalog stays, and the next change asks again.
    await svc.change({ to: 'utility', items: [known, typed].map((id) => ({ kind: 'technology', id })) }, opts);
    await runner.query(`UPDATE technologies SET family = 'other' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, [known, typed]]);
    const alone = await svc.change({ to: 'technology', items: [items[1]], family: 'monitoring' }, opts);
    assert.equal(await familyOf(typed), 'monitoring');
    assert.deepEqual((await svc.change(alone.undo[0], opts)).refused, []);
    assert.equal(await familyOf(typed), 'other');
    assert.deepEqual((await svc.preview({ to: 'technology', items: [items[1]] }, opts)).items[0].to_complete, ['family']);
    const several = await svc.change({ to: 'technology', items: [items[0], { ...items[1], family: 'monitoring' }] }, opts);
    assert.deepEqual([await familyOf(known), await familyOf(typed)], ['database', 'monitoring']);
    for (const body of several.undo) assert.deepEqual((await svc.change(body, opts)).refused, []);
    assert.deepEqual([await familyOf(known), await familyOf(typed)], ['other', 'other']);
  });
}

/** The software an application follows becomes the record; another application that shares it goes on naming it. */
async function testTrackedApplication(harness: Harness) {
  await harness.inSpace(async (runner, { tenantId, userId }) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = { manager: runner.manager, tenantId, userId };
    const id = await software(runner, tenantId, 'WordPress', { kind: 'application' });
    const v6 = await version(runner, tenantId, id, '6.5');
    const [site, intranet] = [await application(runner, tenantId, 'Public site'), await application(runner, tenantId, 'Intranet')];
    const [web1, web2] = [await server(runner, tenantId, 'WEB-1'), await server(runner, tenantId, 'WEB-2')];
    await deploy(runner, tenantId, site, 'prod', [web1, web2]);
    const link = await install(runner, tenantId, web1, id, v6, '6.5.2');
    await vulnerability(runner, tenantId, id, v6, 'CVE-2099-10003', 'not_affected');
    await track(runner, tenantId, site, id);
    await track(runner, tenantId, intranet, id);
    const ask = (family?: string) => ({ to: 'technology', items: [{ kind: 'application', id: site }], ...(family ? { family } : {}) });
    const { items: [preview] } = await svc.preview(ask(), opts);
    assert.deepEqual([preview.kept, preview.to_complete, preview.undoable], [{ versions: 1, servers: 2, vulnerabilities: preview.kept.vulnerabilities, applications: 1 }, ['family'], false]);
    assert.equal((await svc.change(ask(), opts)).refused[0].refusals[0].reason, 'family_required', 'a software that never was a technology has no family');
    const { changed: [technology], undo } = await svc.change(ask('web_server'), opts);
    assert.deepEqual([technology.id, technology.name, undo], [id, 'WordPress', []]);
    const servers = await runner.query(`SELECT id, asset_id, installed_version FROM asset_technologies WHERE tenant_id = $1 AND technology_id = $2 ORDER BY installed_version NULLS LAST`, [tenantId, id]);
    assert.deepEqual(servers.map((row: any) => [row.asset_id, row.installed_version]), [[web1, '6.5.2'], [web2, null]]);
    assert.equal(servers[0].id, link, 'the link it had stays');
    assert.equal((await runner.query(`SELECT state FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, id]))[0].state, 'not_affected');
    assert.deepEqual((await runner.query(`SELECT application_id FROM application_technologies WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, id])).map((row: any) => row.application_id), [intranet]);
    assert.equal((await svc.preview({ to: 'application', items: [{ kind: 'technology', id }] }, opts)).items[0].refusals[0].reason, 'declared_by');
  });
}

/** An application that follows nothing: its typed version is not lost on the way. */
async function testUntrackedApplicationToUtility(harness: Harness) {
  await harness.inSpace(async (runner, { tenantId, userId }) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = { manager: runner.manager, tenantId, userId };
    const app = await application(runner, tenantId, 'AnyDesk', { version: '8.0.9' });
    await deploy(runner, tenantId, app, 'prod', [await server(runner, tenantId, 'SRV-A')]);
    const { items: [preview] } = await svc.preview({ to: 'utility', items: [{ kind: 'application', id: app }] }, opts);
    assert.deepEqual([preview.kept.versions, preview.kept.servers, preview.to_complete], [1, 1, []]);
    const { changed: [utility] } = await svc.change({ to: 'utility', items: [{ kind: 'application', id: app }] }, opts);
    assert.match(utility.reference, /^UTI-\d+$/);
    const [row] = await runner.query(
      `SELECT t.kind, t.vulnerability_alerts, v.label FROM technologies t JOIN asset_technologies l ON l.technology_id = t.id JOIN technology_versions v ON v.id = l.technology_version_id
        WHERE t.tenant_id = $1 AND t.id = $2`, [tenantId, utility.id]);
    assert.deepEqual(row, { kind: 'utility', vulnerability_alerts: false, label: '8.0.9' });
  });
}

/** One transaction, several records: each answers for itself. */
async function testRefusalsInABatch(harness: Harness) {
  await harness.inSpace(async (runner, { tenantId, userId }) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = { manager: runner.manager, tenantId, userId };
    const ids = {
      fine: await software(runner, tenantId, 'Notepad++'),
      family: await software(runner, tenantId, 'Windows Server', { family: 'operating_system' }),
      key: await software(runner, tenantId, 'Debian', { catalog_key: 'debian' }),
      marked: await software(runner, tenantId, 'Appliance OS'),
      taken: await software(runner, tenantId, 'Grafana', { catalog_key: 'grafana' }),
      entry: await software(runner, tenantId, 'Zabbix server', { catalog_key: 'zabbix' }),
    };
    const machine = await server(runner, tenantId, 'BOX');
    await runner.query(`UPDATE asset_technologies SET is_operating_system = true WHERE tenant_id = $1 AND id = $2`, [tenantId, await install(runner, tenantId, machine, ids.marked, null)]);
    // The software of an application is a namespace apart: Grafana may be there as well.
    await software(runner, tenantId, 'grafana', { kind: 'application' });
    await software(runner, tenantId, 'Zabbix', { kind: 'application', catalog_key: 'zabbix' });
    const items = Object.values(ids).map((id) => ({ kind: 'technology', id }));
    const reasons = (result: any) => Object.fromEntries(result.refused.map((row: any) => [Object.entries(ids).find(([, id]) => id === row.id)![0], row.refusals.map(({ reason }: any) => reason)]));
    const toApplication = await svc.change({ to: 'application', items }, opts);
    assert.deepEqual(toApplication.changed.map(({ name }: any) => name), ['Notepad++']);
    assert.deepEqual(reasons(toApplication), { family: ['operating_system'], key: ['operating_system'], marked: ['operating_system'], taken: ['name_taken'], entry: ['catalog_taken'] });
    const toUtility = await svc.change({ to: 'utility', items: items.slice(1) }, opts);
    assert.deepEqual(toUtility.changed.map(({ name }: any) => name), ['Grafana', 'Zabbix server']);
    assert.equal((await svc.change({ to: 'utility', items: items.slice(1, 2) }, opts)).refused.length, 1);
    // The application of this name follows another product: which of the two is not for this change to say.
    await track(runner, tenantId, await application(runner, tenantId, 'Jira'), await software(runner, tenantId, 'Jira', { kind: 'application', catalog_key: 'jira-software' }));
    const jira = await software(runner, tenantId, 'jira', { catalog_key: 'jira-service-management' });
    assert.deepEqual((await svc.change({ to: 'application', items: [{ kind: 'technology', id: jira }] }, opts)).refused[0].refusals, [{ reason: 'application_follows', count: 1 }]);
    // Two applications of this name: neither is chosen.
    await application(runner, tenantId, 'Mattermost');
    await application(runner, tenantId, 'mattermost ');
    const twice = await software(runner, tenantId, 'Mattermost');
    assert.deepEqual((await svc.preview({ to: 'application', items: [{ kind: 'technology', id: twice }] }, opts)).items[0].refusals, [{ reason: 'name_taken', count: 2 }]);
  });
}

/** The workspace has it twice, as an application and as a technology: the technology becomes the software of that application. */
async function testJoinsTheApplicationOfItsName(harness: Harness) {
  await harness.inSpace(async (runner, space) => {
    const { tenantId, userId } = space;
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = { manager: runner.manager, tenantId, userId };
    const technology = await fullTechnology(harness, runner, space);
    const app = await application(runner, tenantId, 'postgresql');
    await runner.query(`UPDATE applications SET notes = 'Ours.', version = '14', in_house = true WHERE tenant_id = $1 AND id = $2`, [tenantId, app]);
    const [{ reference }] = await runner.query(`SELECT sequential_id AS reference FROM applications WHERE tenant_id = $1 AND id = $2`, [tenantId, app]);
    // It is on one of the nodes already, it declares the technology with two versions, and has one of its links.
    const production = await deploy(runner, tenantId, app, 'prod', [technology.nodes[0]]);
    const versions = (await runner.query(`SELECT id FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, technology.id])).map(({ id }: any) => id);
    for (const id of versions) await runner.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id) VALUES ($1, $2, $3, $4)`, [tenantId, app, technology.id, id]);
    await runner.query(`INSERT INTO application_links (tenant_id, application_id, description, url) VALUES ($1, $2, 'Wiki', 'https://wiki.example/pg')`, [tenantId, app]);

    const body = { to: 'application', items: [{ kind: 'technology', id: technology.id }] };
    const [preview] = (await svc.preview(body, opts)).items;
    assert.deepEqual(preview.refusals, []);
    assert.deepEqual(preview.joins, { id: app, reference, name: 'postgresql' });
    assert.deepEqual([preview.new_reference, preview.undoable, preview.to_complete, preview.kept.applications, preview.deployments], [reference, false, [], 0, 1]);
    assert.deepEqual(Object.keys(preview.hidden).sort(), ['description', 'family', 'hosting_type', 'notes', 'recovery', 'support_notes']);

    const before = await whole(runner, tenantId, technology.id);
    const result = await svc.change(body, opts);
    assert.deepEqual([result.refused, result.undo], [[], []]);
    assert.deepEqual([result.changed[0].id, result.changed[0].reference], [app, reference]);
    assert.equal(Number((await runner.query(`SELECT count(*) AS n FROM applications WHERE tenant_id = $1`, [tenantId]))[0].n), 1);
    const [own] = await runner.query(`SELECT name, notes, in_house FROM applications WHERE tenant_id = $1 AND id = $2`, [tenantId, app]);
    assert.deepEqual(own, { name: 'postgresql', notes: 'Ours.', in_house: false });

    // Its versions, its servers and what was decided stay on it; one line says whose software it is.
    const after = await whole(runner, tenantId, technology.id);
    for (const table of ['asset_technologies', 'technology_versions', 'technology_vulnerabilities'] as const) assert.deepEqual((after as any)[table], (before as any)[table], table);
    assert.equal((after as any).application_technologies.length, 1);
    assert.equal((await readSoftware(runner.manager, tenantId, technology.id, ['application'])).id, technology.id);

    // The cluster joins the deployment that was there, the test server gets one.
    const instances = await runner.query(`SELECT id, environment FROM app_instances WHERE tenant_id = $1 AND application_id = $2 ORDER BY environment`, [tenantId, app]);
    assert.deepEqual(instances.map(({ environment }: any) => environment), ['prod', 'test']);
    assert.equal(instances[0].id, production);
    const placed = await runner.query(`SELECT app_instance_id, asset_id FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = ANY($2::uuid[])`, [tenantId, instances.map(({ id }: any) => id)]);
    // The row of the cluster takes the place of that of its member, as everywhere.
    assert.deepEqual(placed.map(({ asset_id }: any) => asset_id).sort(), [technology.cluster, technology.test].sort());

    const held = async (table: string) => Number((await runner.query(`SELECT count(*) AS n FROM ${table} WHERE tenant_id = $1 AND application_id = $2`, [tenantId, app]))[0].n);
    assert.deepEqual([await held('application_owners'), await held('application_contracts'), await held('application_spend_items'), await held('application_projects'), await held('application_links'), await held('application_attachments'), await held('incident_applications')], [2, 1, 2, 1, 1, 1, 1]);
    await svc.settleFiles(result.files, true);
  });
}

/** Nothing said which version it is, except the application: it says it on the servers. */
async function testJoinedVersion(harness: Harness) {
  await harness.inSpace(async (runner, { tenantId, userId }) => {
    const svc = harness.get(SoftwareTypeChangeService);
    const opts = { manager: runner.manager, tenantId, userId };
    const [placed, alone] = [await software(runner, tenantId, 'Veeam'), await software(runner, tenantId, 'PRTG', { kind: 'utility' })];
    await install(runner, tenantId, await server(runner, tenantId, 'BCK-01'), placed, null);
    const [veeam, prtg] = [await application(runner, tenantId, 'Veeam'), await application(runner, tenantId, 'PRTG')];
    await runner.query(`UPDATE applications SET version = '12.1' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, [veeam, prtg]]);
    const result = await svc.change({ to: 'application', items: [{ kind: 'technology', id: placed }, { kind: 'utility', id: alone }] }, opts);
    assert.deepEqual(result.changed.map(({ id }: any) => id), [veeam, prtg]);
    const said = (table: string, id: string) => runner.query(`SELECT v.label FROM ${table} l JOIN technology_versions v ON v.tenant_id = l.tenant_id AND v.id = l.technology_version_id WHERE l.tenant_id = $1 AND l.technology_id = $2`, [tenantId, id]);
    assert.deepEqual([await said('asset_technologies', placed), await said('application_technologies', placed)], [[{ label: '12.1' }], []]);
    assert.deepEqual([await said('asset_technologies', alone), await said('application_technologies', alone)], [[], [{ label: '12.1' }]]);
  });
}

void runOn('software type round trip', [
  ['a technology joins the application of its name', testJoinsTheApplicationOfItsName],
  ['the version an application joined says', testJoinedVersion],
  ['a technology becomes an application and comes back the same', testTechnologyToApplicationAndBack],
  ['a technology becomes a utility and comes back the same', testTechnologyToUtilityAndBack],
  ['the family of a utility that becomes a technology', testFamilyOfAUtility],
  ['the software of an application becomes the technology', testTrackedApplication],
  ['an application that follows nothing becomes a utility', testUntrackedApplicationToUtility],
  ['the refusals of a batch', testRefusalsInABatch],
]);
