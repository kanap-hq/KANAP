// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { purgeTenantTables } from '../../admin/tenants/tenant-data-purge';
import { TENANT_PURGE_TABLES } from '../../admin/tenants/tenant-purge.inventory';
import { withTenantExecution } from '../../common/tenant-runner';
import { normalizeNetboxDevice } from '../netbox-mapper';
import { NetboxConfigService } from '../netbox-config.service';
import { NetboxSyncService } from '../netbox-sync.service';
import { NetboxObject } from '../netbox.types';

// A new primary address from Netbox replaces only the first address of its
// type; a management address typed by hand stays, in its order, and the write
// reads the asset's addresses from the database at write time. The inventory
// comes from a simulated client; plan, preview and run are the real code.
const BASE_URL = 'https://netbox.example.test';

const inventories = new Map<string, NetboxObject[]>();

function device(primaryIp: string): NetboxObject {
  return normalizeNetboxDevice({
    id: 1,
    name: 'par-esx-01.fromage.lan',
    serial: null,
    role: { slug: 'server', name: 'Server' },
    site: { slug: 'paris', name: 'Paris DC' },
    status: { value: 'active', label: 'Active' },
    primary_ip4: { address: primaryIp },
  }, BASE_URL);
}

function buildService(patches: Record<string, unknown>[]): { sync: NetboxSyncService } {
  const assets: any = {
    createLink: async () => undefined,
    upsertHardwareInfo: async () => undefined,
    create: async () => {
      throw new Error('no asset should be created in this spec');
    },
    update: async (_assetId: string, patch: Record<string, unknown>) => {
      patches.push(patch);
    },
  };
  const itOpsSettings: any = {
    getSettings: async () => ({
      serverKinds: [{ code: 'physical_server', label: 'Physical server' }],
      serverProviders: [{ code: 'other', label: 'Other' }],
      lifecycleStates: [{ code: 'active', label: 'Active' }],
      ipAddressTypes: [
        { code: 'host', label: 'Host' },
        { code: 'management', label: 'Management' },
      ],
      domains: [{ code: 'fromage', label: 'Fromage', dns_suffix: 'fromage.lan' }],
      subnets: [{ cidr: '10.10.0.0/16' }],
    }),
  };
  const client: any = {
    listDevices: async (connection: { tenantId: string }) => ({ objects: inventories.get(connection.tenantId) ?? [], complete: true }),
    listVirtualMachines: async () => ({ objects: [], complete: true }),
    listLocations: async () => ({ locations: [], complete: true }),
  };
  const config = new NetboxConfigService({ canEncrypt: () => true } as any);
  config.buildConnection = ((stored: any) => ({ baseUrl: BASE_URL, token: 'test', tenantId: stored.tenant_id })) as any;
  return { sync: new NetboxSyncService(dataSource, config, client, itOpsSettings, assets, {} as any) };
}

async function seedTenant(): Promise<string> {
  const tenantId = randomUUID();
  await dataSource.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `netbox-ip-${tenantId.slice(0, 8)}`, 'Netbox primary IP test'],
  );
  await withTenantExecution(dataSource, tenantId, async (manager) => {
    const [location] = await manager.query(
      `INSERT INTO locations (tenant_id, name, hosting_type, location_reference)
       VALUES ($1, 'Paris DC', 'on_prem', $2) RETURNING id`,
      [tenantId, `LOC-IP-${tenantId.slice(0, 8)}`],
    );
    await manager.query(
      `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, hostname, domain, location_id, ip_addresses)
       VALUES ($1, 'par-esx-01', 'physical_server', 'other', 'prod', 'active', 'par-esx-01', 'fromage', $2, $3::jsonb)`,
      [
        tenantId,
        location.id,
        JSON.stringify([
          { type: 'management', ip: '10.10.9.5', subnet_cidr: '10.10.0.0/16' },
          { type: 'host', ip: '10.10.1.5', subnet_cidr: '10.10.0.0/16' },
        ]),
      ],
    );
    await manager.query(
      `INSERT INTO ai_adapter_configs
         (tenant_id, provider_kind, provider_key, implementation, environment, enabled, base_url,
          credential_ref_json, live_test_safety, metadata_json)
       VALUES ($1, 'inventory', 'netbox', 'netbox', 'production', true, $2, $3::jsonb, 'mock_only', $4::jsonb)`,
      [
        tenantId,
        BASE_URL,
        JSON.stringify({ kind: 'encrypted', ciphertext: 'not-used' }),
        JSON.stringify({ role_map: { server: 'physical_server' }, site_map: { paris: location.id } }),
      ],
    );
  });
  return tenantId;
}

async function preview(sync: NetboxSyncService, tenantId: string) {
  return withTenantExecution(dataSource, tenantId, (manager) => sync.preview(manager, tenantId, {}));
}

async function main() {
  await dataSource.initialize();
  const made: string[] = [];
  try {
    const patches: Record<string, unknown>[] = [];
    const { sync } = buildService(patches);
    const tenantId = await seedTenant();
    made.push(tenantId);
    inventories.set(tenantId, [device('10.10.1.99/24')]);

    // The preview names the host address that is replaced, not the first one.
    const shown = await preview(sync, tenantId);
    assert.deepEqual(shown.rows[0].diffs, [
      { field: 'primary_ip', before: '10.10.1.5', after: '10.10.1.99' },
    ]);
    assert.equal(shown.rows[0].action, 'update');

    // A management address typed by hand after the preview survives the write.
    await withTenantExecution(dataSource, tenantId, (manager) => manager.query(
      `UPDATE assets SET ip_addresses = $2::jsonb WHERE tenant_id = $1`,
      [
        tenantId,
        JSON.stringify([
          { type: 'management', ip: '10.10.9.6', subnet_cidr: '10.10.0.0/16' },
          { type: 'host', ip: '10.10.1.5', subnet_cidr: '10.10.0.0/16' },
        ]),
      ],
    ));

    const reviewed = new Set(shown.rows.map((row) => `${row.external_type}:${row.external_id}`));
    const result = await (sync as any).executeRun(tenantId, [], reviewed) as { counts: Record<string, number> };
    assert.equal(result.counts.update, 1, JSON.stringify(result.counts));
    assert.equal(result.counts.error, 0);
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0].ip_addresses, [
      { type: 'management', ip: '10.10.9.6', subnet_cidr: '10.10.0.0/16' },
      { type: 'host', ip: '10.10.1.99', subnet_cidr: '10.10.0.0/16' },
    ]);
  } finally {
    for (const tenantId of made) {
      await withTenantExecution(dataSource, tenantId, (manager) => purgeTenantTables(manager, TENANT_PURGE_TABLES));
      await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    }
    await dataSource.destroy();
  }
  console.log('netbox primary-ip write: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
