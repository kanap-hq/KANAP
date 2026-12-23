// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { DEFAULT_CLASSIFICATION_CATALOG } from '../../it-ops-settings/classification-catalog';
import { Asset } from '../../assets/asset.entity';
import { Connection } from '../connection.entity';
import { ConnectionServer } from '../connection-server.entity';
import { ConnectionProtocol } from '../connection-protocol.entity';
import { ConnectionLeg } from '../connection-leg.entity';
import { ConnectionsListService } from '../services/connections-list.service';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';

// The environment of the connection map: one end in it is enough, whatever the connection crosses. Ends without
// an environment (entities) leave it to the equipment, and a connection that names no asset is on every map.

const SETTINGS = { lifecycleStates: [{ code: 'active' }], serverRoles: [{ code: 'web', graph_tier: 'top' }], entities: [], connectionTypes: [], hostingTypes: [] };

async function run() {
  await dataSource.initialize();
  const runner: QueryRunner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const mg = runner.manager;
    const service = new ConnectionsListService(
      mg.getRepository(Connection), mg.getRepository(ConnectionServer), mg.getRepository(ConnectionProtocol),
      mg.getRepository(ConnectionLeg), mg.getRepository(Asset),
      { getSettings: async () => SETTINGS, getClassificationCatalog: async () => DEFAULT_CLASSIFICATION_CATALOG } as any,
    );
    const other = await seedTenant(runner, 'map-env-b');
    const seedAsset = async (tenant: string, name: string, environment: string): Promise<string> => (await runner.query(
      `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, is_cluster, created_at, updated_at)
       VALUES ($1, $2, 'physical_server', 'on_premise', $3, 'active', false, now(), now()) RETURNING id`, [tenant, name, environment]))[0].id;
    const connect = async (tenant: string, name: string, ends: { from?: string; to?: string; members?: string[]; through?: Array<string | null> }) => {
      const [row] = await runner.query(
        `INSERT INTO connections (tenant_id, name, topology, source_asset_id, source_entity_code, destination_asset_id, destination_entity_code, lifecycle)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING id`,
        [tenant, name, ends.members ? 'multi_server' : 'server_to_server', ends.from ?? null, ends.members || ends.from ? null : 'users',
          ends.to ?? null, ends.members || ends.to ? null : 'internet']);
      const servers = mg.getRepository(ConnectionServer);
      for (const asset_id of ends.members ?? []) await servers.save(servers.create({ tenant_id: tenant, connection_id: row.id, asset_id }));
      for (const [index, equipment] of (ends.through ?? []).entries()) {
        const legs = mg.getRepository(ConnectionLeg);
        await legs.save(legs.create({ tenant_id: tenant, connection_id: row.id, order_index: index + 1, equipment_asset_id: equipment, equipment_entity_code: equipment ? null : 'wan' } as any));
      }
    };
    await connect(other, 'Other tenant', { from: await seedAsset(other, 'B', 'prod') });

    const tenant = await seedTenant(runner, 'map-env-a');
    const prod = await seedAsset(tenant, 'PROD-1', 'prod');
    const prodToo = await seedAsset(tenant, 'PROD-2', 'prod');
    const qa = await seedAsset(tenant, 'QA-1', 'qa');
    const qaToo = await seedAsset(tenant, 'QA-2', 'qa');
    const firewall = await seedAsset(tenant, 'FW', 'prod');
    await connect(tenant, 'prod to prod', { from: prod, to: prodToo });
    await connect(tenant, 'prod to qa', { from: prod, to: qa });
    await connect(tenant, 'qa through a prod firewall', { from: qa, to: qaToo, through: [firewall] });
    await connect(tenant, 'qa through an entity', { from: qa, to: qaToo, through: [null] });
    await connect(tenant, 'users to qa', { to: qa });
    await connect(tenant, 'mesh', { members: [qa, qaToo, prod] });
    await connect(tenant, 'entities through a prod firewall', { through: [firewall] });
    await connect(tenant, 'entities alone', {});

    // The role of a server counts in the environment shown, in any of them on the whole map.
    const [application] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'App') RETURNING id`, [tenant]);
    const [instance] = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'qa') RETURNING id`, [tenant, application.id]);
    await runner.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'web')`, [tenant, instance.id, qa]);

    await setCurrentTenant(runner, tenant);
    const read = async (environment?: string) => {
      const map = await service.map(tenant, { environment }, { manager: mg });
      return { environment: map.environment, names: map.connections.map((row: any) => row.name).sort(), tier: (map.nodes as any[]).find((node) => node.id === qa)?.graph_tier };
    };
    const inProd = ['entities alone', 'entities through a prod firewall', 'mesh', 'prod to prod', 'prod to qa'];
    assert.deepEqual(await read(), { environment: 'prod', names: inProd, tier: null }, 'prod when nothing is asked for');
    assert.deepEqual(await read('prod'), await read());
    assert.deepEqual(await read('QA'), {
      environment: 'qa',
      names: ['entities alone', 'mesh', 'prod to qa', 'qa through a prod firewall', 'qa through an entity', 'users to qa'],
      tier: 'top',
    });
    assert.deepEqual((await read('dev')).names, ['entities alone']);
    const all = await read('all');
    assert.equal(all.environment, 'all');
    assert.equal(all.names.length, 8);
    assert.ok(!all.names.includes('Other tenant'));
    assert.equal(all.tier, 'top');
    await assert.rejects(read('nowhere'), /Invalid environment/);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

run()
  .then(() => console.log('connection map environment integration tests passed'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
