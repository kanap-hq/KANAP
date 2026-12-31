// @database-spec: run-ci-tests.js runs this file on a database lane.
import * as assert from 'node:assert/strict';
import { ConflictException } from '@nestjs/common';
import {
  inHouse, apply, asset, createHere, decide, decideServer, host, linksOf, names, PROD, read, refused, rowsOf, runInventorySpec, serverNamed, software, softwareNamed, type World, unplaced,
} from './inventory.fixtures';

// A row whose record refuses it never holds the workspace back: it is a question again, with its name and
// the reason, and all the rest is written. What can be refused when a person decides is refused then.

const MARIADB = software('Ubuntu', 'mariadb-server', '1:10.11.14-0ubuntu0.24.04.1');
const APACHE = software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21');
const applied = async (world: World, name: string) => (await linksOf(world, (await serverNamed(world, name)).asset.id)).map(({ technology }) => technology);

/** Replaces a method of a service while `run` lasts. */
async function during<T>(service: any, method: string, replace: (original: (...args: any[]) => any) => (...args: any[]) => any, run: () => Promise<T>): Promise<T> {
  service[method] = replace(service[method].bind(service));
  try { return await run(); } finally { delete service[method]; }
}

/** The place chosen for a server is gone when it is written. */
async function testServerRefused(world: World) {
  await asset(world, 'guer-1');
  const hosts = [host('guer-1', [MARIADB]), host('guer-2', [APACHE], { kind: 'QEMU' }), host('guer-3', [APACHE], { kind: 'QEMU' })];
  await read(world, hosts);
  await decideServer(world, 'guer-2', createHere(world));
  const [{ id: elsewhere }] = await world.mg.query(`INSERT INTO locations (tenant_id, name, hosting_type, location_reference) VALUES ($1, 'Vannes', 'on_prem', $2) RETURNING id`, [world.tenantId, `LOC-V-${world.tenantId.slice(0, 8)}`]);
  await decideServer(world, 'guer-3', { action: 'create', asset: { ...PROD, location_id: elsewhere } });
  await world.mg.query(`DELETE FROM locations WHERE id = $1`, [elsewhere]);

  const report = await apply(world);
  assert.deepEqual([report.refused.total, report.refused.items.map(({ kind, name }) => [kind, name])], [1, [['server', 'guer-3']]]);
  assert.ok(report.id && report.refused.items[0].message);
  assert.deepEqual([report.servers.created, report.servers.linked, report.links.created], [1, 1, 2]);
  assert.deepEqual([await applied(world, 'guer-1'), await applied(world, 'guer-2')], [['MariaDB'], ['Apache HTTP Server']]);
  const row = await serverNamed(world, 'guer-3');
  assert.deepEqual([row.state, row.reason, row.decision_note, row.for_person, row.asset], ['to_decide', 'refused', report.refused.items[0].message, true, null]);
  assert.deepEqual((await world.h.controller.serverDetail(row.id, {}, world.ctx)).history[0].after!.state, 'to_decide');
  assert.equal((await world.h.controller.reports({ kind: 'apply' }, world.ctx)).items[0].counts.refused, 1);

  // It stays the same question, and is written once answered.
  assert.equal((await apply(world)).id, null);
  const settled = await rowsOf(world);
  await read(world, hosts);
  assert.deepEqual(await rowsOf(world), settled);
  await decideServer(world, 'guer-3', createHere(world));
  assert.deepEqual([(await apply(world)).refused.total, await applied(world, 'guer-3')], [0, ['Apache HTTP Server']]);
}

/** A product its catalog no longer lists, a version its technology refuses: the software is asked again, the others are written. */
async function testSoftwareRefused(world: World) {
  await asset(world, 'malestroit');
  const hosts = [host('malestroit', [MARIADB, APACHE, software('Contoso', 'Contoso Billing', '4.2')])];
  await read(world, hosts);
  await decide(world, 'Contoso Billing', { action: 'link', target: { kind: 'new', name: 'Billing', editor: 'Contoso' } });
  await world.mg.query(`UPDATE inventory_software SET target = jsonb_build_object('kind', 'catalog', 'key', 'gone-from-the-catalog', 'name', 'Apache', 'editor', NULL), target_kind = 'catalog', technology_id = NULL WHERE tenant_id = $1 AND name = 'apache2'`, [world.tenantId]);
  const technologies = world.h.get('technologies/technologies.service', 'TechnologiesService');
  const report = await during(technologies, 'createVersion', (original) => async (id, body, opts) => {
    if (body.label === '4.2') throw new ConflictException({ statusCode: 409, code: 'TECHNOLOGY_VERSION_TAKEN', message: 'This version already exists.' });
    return original(id, body, opts);
  }, () => apply(world));
  assert.deepEqual(report.refused.items.map(({ kind, name, code }) => [kind, name, code]).sort((a, b) => (a[1]! < b[1]! ? -1 : 1)), [['software', 'Contoso Billing', 'TECHNOLOGY_VERSION_TAKEN'], ['software', 'apache2', report.refused.items.find(({ name }) => name === 'apache2')!.code]]);
  assert.deepEqual([await applied(world, 'malestroit'), report.links.created, report.technologies.created], [['MariaDB'], 1, 1], 'nothing is left of what was refused, technology included');
  const billing = await softwareNamed(world, 'Contoso Billing');
  assert.deepEqual([billing.state, billing.reason, billing.decision_note, billing.for_person, billing.target], ['to_decide', 'refused', 'This version already exists.', true, null]);
  assert.equal((await world.h.controller.software({ reason: 'refused' }, world.ctx)).total, 2);
  assert.equal((await world.h.lists.questions({}, { manager: world.mg, tenantId: world.tenantId, userId: world.userId }, await world.h.rights(world.ctx))).software.total, 0, 'a person\'s to answer');
  const settled = await rowsOf(world);
  await read(world, hosts);
  assert.deepEqual(await rowsOf(world), settled);
  await decide(world, 'Contoso Billing', { action: 'link', target: { kind: 'new', name: 'Billing', editor: 'Contoso' } });
  assert.equal((await apply(world)).refused.total, 0);
  assert.deepEqual(await applied(world, 'malestroit'), ['Billing', 'MariaDB']);
}

/** An operating system a record refuses is said, and leaves the software of the server alone; an assignment sends the application back. */
async function testRestRefused(world: World) {
  await asset(world, 'questembert');
  const erp = await inHouse(world, 'Orion ERP');
  await read(world, [host('questembert', [MARIADB, software('Orion', 'Orion Suite', '7.1')], {}, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' })]);
  await decide(world, 'Orion Suite', { action: 'link', target: { kind: 'application', id: erp } });
  const refuse = () => async () => { throw new ConflictException({ statusCode: 409, code: 'no', message: 'Not this one.' }); };
  const report = await during(world.h.get('technologies/operating-system.service', 'OperatingSystemService'), 'setOperatingSystem', refuse, () =>
    during(world.h.get('app-asset-assignments/app-asset-assignments.service', 'AppAssetAssignmentsService'), 'create', refuse, () => apply(world)));
  assert.deepEqual(report.refused.items.map(({ kind, name, code }) => [kind, name, code]), [['operating_system', 'questembert', 'no'], ['software', 'Orion Suite', 'no']]);
  assert.deepEqual([await applied(world, 'questembert'), report.operating_systems.written, report.applications.assigned], [['MariaDB'], 0, 0]);
  assert.equal((await softwareNamed(world, 'Orion Suite')).reason, 'refused');
  assert.deepEqual([(await apply(world)).operating_systems.written, await applied(world, 'questembert')], [1, ['MariaDB', 'Ubuntu']], 'the system is tried again');
}

/** A text of the inventory no record would take is bounded: an operating system of 300 characters. */
async function testLongSystem(world: World) {
  await asset(world, 'elven');
  await read(world, [host('elven', [MARIADB], {}, { name: `Appliance ${'x'.repeat(290)}`, version: '9'.repeat(90) })]);
  const report = await apply(world);
  assert.deepEqual([report.refused.total, report.links.created], [0, 1]);
}

/** What is known to be refused is refused when the person answers. */
async function testRefusedAtOnce(world: World) {
  const { controller } = world.h;
  await asset(world, 'ploermel-1');
  await asset(world, 'ploermel-2', { serial: 'AB12CD34' });
  await read(world, [host('ploermel-1', []), host('ploermel-2', [], { serial: 'ZZ99YY88' }), host('ploermel-3', [], { external_id: 'a' }), host('PLOERMEL-3', [], { external_id: 'b' })]);
  await unplaced(world, 'ploermel-3');
  await apply(world);
  const id = async (name: string) => (await serverNamed(world, name)).id;
  await refused(world, async () => decideServerId(world, [await id('ploermel-1')]), 409, 'already_linked');
  await refused(world, async () => decideServerId(world, [await id('ploermel-2')]), 409, 'asset_name_taken');
  // Several at once: the ones that can be are, the others say why. Two machines of one name are not two records.
  const twins = (await controller.servers({ q: 'ploermel-3' }, world.ctx)).items.map((row) => row.id);
  const several = await decideServerId(world, [await id('ploermel-1'), await id('ploermel-2'), ...twins]);
  assert.deepEqual([several.updated, several.skipped.map(({ reason }) => reason).sort()], [1, ['already_linked', 'asset_name_taken', 'asset_name_taken']]);
  assert.deepEqual([(await apply(world)).servers.created], [1]);
  // Spaces and case aside, as on the server's page: another record has the name.
  await asset(world, 'Ploermel\u00a0 4', { serial: 'QQ11WW22' });
  await read(world, [host('ploermel 4', [], { external_id: 'c', serial: 'ZZ00YY00' })]);
  const spaced = await id('ploermel 4');
  await refused(world, async () => decideServerId(world, [spaced]), 409, 'asset_name_taken');
}

/** One answer for the machines of two inventories: each may take the record both say. */
async function testAcceptTwoSources(world: World) {
  const { controller } = world.h;
  const shared = await asset(world, 'theix', { serial: 'AB12CD34' });
  for (const source of ['file', 'glpi'] as const) await read(world, [host('theix', [], { serial: 'ZZ99YY88' })], true, source);
  const rows = (await controller.servers({}, world.ctx)).items;
  const accepted = await controller.decideServers({ ids: rows.map(({ id }) => id), decision: { action: 'accept' } }, world.ctx);
  assert.deepEqual([rows.length, accepted.updated, accepted.skipped, accepted.items.map((row) => row.asset!.id)], [2, 2, [], [shared, shared]]);
}

/** A cluster that carries the application speaks for its members: nothing more to assign, and nothing refused. */
async function testThroughCluster(world: World) {
  const cluster = await asset(world, 'vitre-cluster', { cluster: true });
  const member = await asset(world, 'vitre-1');
  await world.mg.query(`INSERT INTO asset_cluster_members (tenant_id, cluster_id, asset_id) VALUES ($1, $2, $3)`, [world.tenantId, cluster, member]);
  const erp = await inHouse(world, 'Orion ERP');
  await world.mg.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) SELECT $1, id, $2, 'app' FROM app_instances WHERE application_id = $3`, [world.tenantId, cluster, erp]);
  await read(world, [host('vitre-1', [software('Orion', 'Orion Suite', '7.1')])]);
  await decide(world, 'Orion Suite', { action: 'link', target: { kind: 'application', id: erp } });
  const report = await apply(world);
  assert.deepEqual([report.refused.total, report.applications.assigned, await names(world, 'applied')], [0, 0, ['Orion Suite']]);
}

/** A reading that stops between two batches leaves no question the rules answer. */
async function testInterrupted(world: World) {
  await asset(world, 'carnac');
  await world.h.reading.readHosts('glpi', [host('carnac', [MARIADB, software('Ubuntu', 'libssl3t64', '3.0.13-0ubuntu3.18'), software('Contoso', 'Contoso Billing', '4.2')])], { manager: world.mg, tenantId: world.tenantId, userId: world.userId });
  assert.deepEqual([await names(world, 'to_decide'), await names(world, 'ready'), await names(world, 'set_aside')], [['Contoso Billing'], ['mariadb-server'], ['libssl3t64']]);
}

/** The name a new record takes is a part of what was announced. */
async function testRenamedSince(world: World) {
  const { controller } = world.h;
  const at = (name: string) => [host(name, [], { external_id: '7', kind: 'QEMU' })];
  await read(world, at('pontivy-1'));
  await decideServer(world, 'pontivy-1', createHere(world));
  const preview = await controller.preview({}, world.ctx);
  await read(world, at('pontivy-2'));
  await refused(world, () => controller.apply({ digest: preview.digest }, world.ctx), 409, 'inventory_changed');
}

const decideServerId = (world: World, ids: string[]) => world.h.controller.decideServers({ ids, decision: createHere(world) }, world.ctx);

void runInventorySpec('software inventory refusals', [testServerRefused, testSoftwareRefused, testRestRefused, testLongSystem, testRefusedAtOnce, testAcceptTwoSources, testThroughCluster, testInterrupted, testRenamedSince]);
