// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { audit, seedHistoryData, seedPerson, seedRole, seedSharedLeg, type HistorySeed, type Person } from './record-history.fixtures';
import { findChange, findChild, findItem, readPage } from './record-history-family-c.fixtures';

// The history of a shared leg: its own rows, its shared configurations and their network links,
// written with the shared leg as an explicit parent, read by the common record history. The network
// links of a private binding go to the interface. A reader without applications is refused, and
// another tenant's shared leg is not found.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

type Seeded = { data: HistorySeed; sharedLeg: string; config: string; reader: Person; contributor: Person; limitedNetwork: Person };

const APPLICATIONS = { applications: 'reader' };
const WITH_NETWORK = { applications: 'reader', infrastructure: 'reader' };

async function seedTenant(tenantId: string, name: string): Promise<Seeded> {
  return seed(tenantId, async (runner) => {
    const data = await seedHistoryData(runner, tenantId);
    const sharedLeg = await seedSharedLeg(runner, tenantId, data.application, name);
    const [row] = await runner.query('SELECT to_jsonb(t) AS row FROM interface_shared_legs t WHERE t.id = $1', [sharedLeg]);
    const reader = await seedPerson(runner, tenantId, { first: 'Sia', last: 'Shared' }, { applications: 'reader' });
    const contributor = await seedPerson(runner, tenantId, { first: 'Bo', last: 'Contributor' }, { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
    const limitedNetwork = await seedPerson(runner, tenantId, { first: 'Li', last: 'Limited' }, { infrastructure: 'reader' },
      { exactRoleName: 'Business Contributor ' });
    const applications = await seedRole(runner, tenantId, 'Applications', { applications: 'reader' });
    await runner.query('INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, false)',
      [tenantId, limitedNetwork.id, applications]);
    const by = { userId: reader.id };
    const toLeg = { table: 'interface_shared_legs' as const, id: sharedLeg };
    await audit(runner, { ...by, table: 'interface_shared_legs', recordId: sharedLeg, action: 'create', before: null, after: row.row });
    await audit(runner, { ...by, table: 'interface_shared_legs', recordId: sharedLeg, action: 'update', before: row.row, after: { ...row.row, name: `${name} v2` } });
    const config = randomUUID();
    const configRow = {
      id: config, tenant_id: tenantId, shared_leg_id: sharedLeg, source_instance_id: randomUUID(), target_instance_id: randomUUID(),
      status: 'proposed', source_endpoint: 'sftp://orders', target_endpoint: null, integration_tool_application_id: null,
    };
    await audit(runner, { ...by, table: 'interface_shared_configs', recordId: config, action: 'create', before: null, after: configRow, parent: toLeg });
    await audit(runner, { ...by, table: 'interface_shared_configs', recordId: config, action: 'update', before: configRow, after: { ...configRow, status: 'active' }, parent: toLeg });
    const link = { id: randomUUID(), tenant_id: tenantId, connection_id: data.connection, notes: null, private_binding: false };
    await audit(runner, { ...by, table: 'interface_connection_links', recordId: link.id, action: 'create', before: null, after: { ...link, shared_config_id: config, interface_binding_id: null }, parent: toLeg });
    // A private binding's network link: the interface is its record.
    const privateLink = { ...link, id: randomUUID(), private_binding: true, shared_config_id: null, interface_binding_id: randomUUID() };
    await audit(runner, { ...by, table: 'interface_connection_links', recordId: privateLink.id, action: 'delete', before: privateLink, after: null, parent: { table: 'interfaces', id: data.interfaceRecord } });
    const shared = { ...link, shared_config_id: config, interface_binding_id: null };
    for (const [before, parent] of [[privateLink, { table: 'interfaces', id: data.interfaceRecord }], [shared, toLeg]] as const) {
      await audit(runner, { ...by, table: 'interface_connection_links', recordId: before.id, action: 'update',
        before: { ...before, notes: 'Previous network data' }, after: { ...before, notes: 'New network data' }, parent });
    }
    return { data, sharedLeg, config, reader, contributor, limitedNetwork };
  });
}

async function testSharedLegPage(home: Seeded) {
  const page = await readPage(home.reader, home.data.tenantId, 'interface_shared_legs', home.sharedLeg, WITH_NETWORK);
  assert.equal(page.items.length, 6, 'the shared leg, its configuration and its link, the private link elsewhere');
  findItem(page, 'create');
  assert.equal(findChange(findItem(page, 'update'), 'name').after, 'Orders extract v2', 'its own change reads in words');
  findChild(page, 'shared_config', 'create');
  assert.equal(findChange(findChild(page, 'shared_config', 'update'), 'status').after, 'active', 'the configuration change reads');
  const added = findChange(findChild(page, 'link', 'create'), 'link');
  assert.equal(added.event, 'added');
  assert.equal((added.after as { label?: string }).label, 'Core link', 'the link names its connection');
  assert.ok(!JSON.stringify(page).includes(home.config), 'the configuration id never comes out');

  const withoutNetwork = await readPage(home.reader, home.data.tenantId, 'interface_shared_legs', home.sharedLeg, APPLICATIONS);
  assert.deepEqual(findChange(findChild(withoutNetwork, 'link', 'create'), 'link').after, { hidden: true, kind: 'connection' }, 'a connection outside the reader\'s modules is withheld');
  console.log('  the shared leg, its configuration and its link read through the common history: OK');
}

async function testInterfacePage(home: Seeded) {
  const page = await readPage(home.reader, home.data.tenantId, 'interfaces', home.data.interfaceRecord, WITH_NETWORK);
  const removed = findChange(findChild(page, 'link', 'delete'), 'link');
  assert.equal(removed.event, 'removed');
  assert.equal((removed.before as { label?: string }).label, 'Core link', 'the private link names its connection');
  assert.equal(page.items.filter((item) => item.subject.kind === 'link').length, 2, 'the configuration link stays with the shared leg');
  console.log('  a private binding\'s network link reads on the interface: OK');
}

async function testAccess(home: Seeded, away: Seeded) {
  for (const [table, id] of [['interfaces', home.data.interfaceRecord], ['interface_shared_legs', home.sharedLeg]]) {
    const full = await readPage(home.reader, home.data.tenantId, table, id, WITH_NETWORK);
    assert.equal(findChange(findChild(full, 'link', 'update'), 'notes').after, 'New network data');
    for (const [person, rights] of [[home.reader, APPLICATIONS], [home.limitedNetwork, WITH_NETWORK]] as const) {
      const narrow = await readPage(person, home.data.tenantId, table, id, rights);
      assert.deepEqual(findChange(findChild(narrow, 'link', 'update'), 'notes'), { field: 'notes', after: { hidden: true, kind: 'connection' } });
      assert.doesNotMatch(JSON.stringify(narrow), /network data|Core link/);
    }
  }
  await assert.rejects(
    () => readPage(home.reader, home.data.tenantId, 'interface_shared_legs', home.sharedLeg, { infrastructure: 'reader' }),
    (error: any) => error?.status === 403 && error?.response?.code === 'MODULE_RIGHT_REQUIRED',
    'a reader without applications gets 403',
  );
  await assert.rejects(
    () => readPage(home.contributor, home.data.tenantId, 'interface_shared_legs', home.sharedLeg, APPLICATIONS),
    (error: any) => error?.status === 404,
    'a Business Contributor with a limited applications access gets 404, as an interface',
  );
  await assert.rejects(
    () => readPage(home.reader, home.data.tenantId, 'interface_shared_legs', away.sharedLeg, APPLICATIONS),
    (error: any) => error?.status === 404,
    'another tenant\'s shared leg is not found',
  );
  const awayPage = await readPage(away.reader, away.data.tenantId, 'interface_shared_legs', away.sharedLeg, APPLICATIONS);
  assert.equal(awayPage.items.length, 6, 'each tenant reads its own rows only');
  console.log('  403 without applications, 404 for a limited contributor and another tenant: OK');
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('record-history-shared-legs');
  const foreignTenantId = await createRaceTenant('record-history-shared-legs-foreign');
  try {
    const home = await seedTenant(tenantId, 'Orders extract');
    const away = await seedTenant(foreignTenantId, 'Foreign extract');
    await testSharedLegPage(home);
    await testInterfacePage(home);
    await testAccess(home, away);
    console.log('record-history-interface-shared-legs.integration.spec: ok');
  } finally {
    await dropRaceTenant(tenantId);
    await dropRaceTenant(foreignTenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
