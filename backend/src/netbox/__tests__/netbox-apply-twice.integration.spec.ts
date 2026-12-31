// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import dataSource from '../../data-source';
import { purgeTenantTables } from '../../admin/tenants/tenant-data-purge';
import { TENANT_PURGE_TABLES } from '../../admin/tenants/tenant-purge.inventory';
import { withTenantExecution } from '../../common/tenant-runner';
import { NETBOX_VIRTUAL_MACHINES_SLUG, normalizeNetboxVirtualMachine } from '../netbox-mapper';
import { NetboxConfigService } from '../netbox-config.service';
import { NetboxSyncService } from '../netbox-sync.service';
import { NetboxApiError, NetboxObject } from '../netbox.types';

// "New asset" applied twice for the same Netbox object, against a real database: two people read the
// same review, and the second one applies after the first. The inventory comes from a simulated client
// and an asset is created as a bare row; the plan, the runs and the records are the real code. The seed
// is committed, because a run writes in transactions of its own, and its tenant is purged at the end.

const BASE_URL = 'https://netbox.example.test';

let inventory: NetboxObject[] = [];

const vm = (id: number, name: string): NetboxObject => normalizeNetboxVirtualMachine({
  id, name, status: { value: 'active' }, site: { slug: 'paris', name: 'Paris DC' }, cluster: null,
}, BASE_URL);

function buildService(): NetboxSyncService {
  const assets: any = {
    createLink: async () => undefined,
    upsertHardwareInfo: async () => undefined,
    update: async (id: string, patch: { name?: string }, tenantId: string, _user: unknown, opts: { manager: EntityManager }) => {
      await opts.manager.query(`UPDATE assets SET name = COALESCE($3, name) WHERE tenant_id = $1 AND id = $2`, [tenantId, id, patch.name ?? null]);
    },
    create: async (body: Record<string, unknown>, tenantId: string, _user: unknown, opts: { manager: EntityManager }) => {
      const same = await opts.manager.query(`SELECT 1 FROM assets WHERE tenant_id = $1 AND name = $2`, [tenantId, body.name]);
      if (same.length > 0) throw new BadRequestException('An asset already has this name');
      const rows = await opts.manager.query(
        `INSERT INTO assets (tenant_id, name, kind, environment, location_id, status, hostname)
         VALUES ($1, $2, $3, $4, $5, 'active', $6) RETURNING id`,
        [tenantId, body.name, body.kind, body.environment, body.location_id, body.hostname ?? null],
      );
      return { id: rows[0].id };
    },
  };
  const itOpsSettings: any = {
    getSettings: async () => ({
      serverKinds: [{ code: 'vm', label: 'Virtual machine' }],
      serverProviders: [{ code: 'other', label: 'Other' }],
      lifecycleStates: [{ code: 'active', label: 'Active' }],
      ipAddressTypes: [{ code: 'host', label: 'Host' }],
      domains: [],
      subnets: [],
    }),
  };
  const client: any = {
    listDevices: async () => ({ objects: [], complete: true }),
    listVirtualMachines: async () => ({ objects: inventory, complete: true }),
    listLocations: async () => ({ locations: [], complete: true }),
    getDevice: async () => { throw new NetboxApiError('not_found', 'No such device.'); },
  };
  const config = new NetboxConfigService({ canEncrypt: () => true } as any);
  // The token is never decrypted: the simulated client reads nothing of the connection.
  config.buildConnection = (() => ({ baseUrl: BASE_URL, token: 'test' })) as any;
  return new NetboxSyncService(dataSource, config, client, itOpsSettings, assets, {} as any);
}

type RunResult = { counts: Record<string, number>; warnings: Array<{ code: string; params: Record<string, string> }> };

async function main() {
  await dataSource.initialize();
  const tenantId = randomUUID();
  const query = (sql: string, params: unknown[]): Promise<any[]> =>
    withTenantExecution(dataSource, tenantId, (manager) => manager.query(sql, params));
  try {
    const sync = buildService();
    await dataSource.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Netbox applied twice', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `netbox-twice-${tenantId.slice(0, 8)}`],
    );
    const [{ id: locationId }] = await query(
      `INSERT INTO locations (tenant_id, name, hosting_type, location_reference) VALUES ($1, 'Paris DC', 'on_prem', $2) RETURNING id`,
      [tenantId, `LOC-TW-${tenantId.slice(0, 8)}`],
    );
    await query(
      `INSERT INTO ai_adapter_configs
         (tenant_id, provider_kind, provider_key, implementation, environment, enabled, base_url,
          credential_ref_json, live_test_safety, metadata_json)
       VALUES ($1, 'inventory', 'netbox', 'netbox', 'production', true, $2, $3::jsonb, 'mock_only', $4::jsonb)`,
      [
        tenantId, BASE_URL, JSON.stringify({ kind: 'encrypted', ciphertext: 'not-used' }),
        JSON.stringify({ role_map: { [NETBOX_VIRTUAL_MACHINES_SLUG]: 'vm' }, site_map: { paris: locationId } }),
      ],
    );

    const addAsset = async (name: string): Promise<string> => (await query(
      `INSERT INTO assets (tenant_id, name, kind, environment, location_id, status, hostname)
       VALUES ($1, $2, 'vm', 'prod', $3, 'active', $2) RETURNING id`,
      [tenantId, name, locationId],
    ))[0].id;
    const addRecord = (id: number, name: string, state: string, assetId: string | null = null) => query(
      `INSERT INTO asset_external_links (tenant_id, source, external_type, external_id, external_name, external_url, state, asset_id)
       VALUES ($1, 'netbox', 'vm', $2, $3, $4, $5, $6)`,
      [tenantId, String(id), name, `${BASE_URL}/virtualization/virtual-machines/${id}/`, state, assetId],
    );
    const recordOf = async (id: number) => (await query(
      `SELECT state, asset_id, message_code FROM asset_external_links WHERE tenant_id = $1 AND source = 'netbox' AND external_id = $2`,
      [tenantId, String(id)],
    ))[0];
    const assetsNamed = async (name: string): Promise<string[]> => (await query(
      `SELECT id FROM assets WHERE tenant_id = $1 AND name = $2`, [tenantId, name],
    )).map(({ id }) => id);
    /** "Apply" of a review that listed the whole inventory, with "New asset" chosen for these objects. */
    const apply = (...ids: number[]): Promise<RunResult> => (sync as any).executeRun(
      tenantId,
      ids.map((id) => ({ external_type: 'vm', external_id: String(id), action: 'create' })),
      new Set(inventory.map((object) => `${object.type}:${object.id}`)),
    );
    const settled = ({ warnings }: RunResult) => warnings.map(({ code, params }) => [code, params.value]);

    // --- the same decision applied twice -----------------------------------
    {
      inventory = [vm(1, 'par-app-01')];
      await addRecord(1, 'par-app-01', 'ambiguous');
      const first = await apply(1);
      assert.deepEqual([first.counts.create, first.counts.error, first.warnings], [1, 0, []]);
      const [created] = await assetsNamed('par-app-01');
      assert.deepEqual(await recordOf(1), { state: 'linked', asset_id: created, message_code: null });

      const second = await apply(1);
      assert.deepEqual([second.counts.create, second.counts.unchanged, second.counts.error], [0, 1, 0]);
      assert.deepEqual(settled(second), [['object_settled_meanwhile', 'par-app-01']]);
      assert.deepEqual(await assetsNamed('par-app-01'), [created]);
      assert.deepEqual(await recordOf(1), { state: 'linked', asset_id: created, message_code: null });

      // Renamed in Netbox since: nobody read that change, so the next review lists it.
      inventory = [vm(1, 'par-app-01b')];
      const third = await apply(1);
      assert.deepEqual([third.counts.create, third.counts.update, third.counts.deferred, third.counts.error], [0, 0, 1, 0]);
      assert.deepEqual(settled(third), [['object_settled_meanwhile', 'par-app-01b']]);
      assert.deepEqual(await assetsNamed('par-app-01'), [created]);
      assert.deepEqual(await recordOf(1), { state: 'linked', asset_id: created, message_code: null });
    }

    // --- settled between the plan and the write ----------------------------
    // More of them than the failures in a row that stop a run.
    {
      const ids = Array.from({ length: 11 }, (_, index) => 20 + index);
      inventory = ids.map((id) => vm(id, `par-web-${id}`));
      const made = new Map<number, string>();
      for (const id of ids) {
        await addRecord(id, `par-web-${id}`, 'ambiguous');
      }
      const applyRow = (sync as any).applyRow;
      (sync as any).applyRow = async function (this: unknown, ...args: any[]) {
        const id = Number(args[1].external_id);
        made.set(id, await addAsset(`par-web-${id}`));
        await query(
          `UPDATE asset_external_links SET state = 'linked', asset_id = $3 WHERE tenant_id = $1 AND source = 'netbox' AND external_id = $2`,
          [tenantId, String(id), made.get(id)],
        );
        return applyRow.apply(this, args);
      };
      const run = await apply(...ids).finally(() => { (sync as any).applyRow = applyRow; });
      assert.deepEqual([run.counts.create, run.counts.unchanged, run.counts.error], [0, ids.length, 0]);
      assert.deepEqual(settled(run), ids.map((id) => ['object_settled_meanwhile', `par-web-${id}`]));
      for (const id of ids) {
        assert.deepEqual(await assetsNamed(`par-web-${id}`), [made.get(id)]);
        assert.deepEqual(await recordOf(id), { state: 'linked', asset_id: made.get(id), message_code: null });
      }
    }

    // --- its former asset taken by another object of the same run ----------
    // The run itself removes the old record on the way: nobody settled anything, the asset is created.
    {
      const former = await addAsset('par-db-01');
      await addRecord(41, 'par-db-02', 'missing', former);
      inventory = [vm(40, 'par-db-01'), vm(41, 'par-db-02')];
      const run = await apply(41);
      assert.deepEqual([run.counts.create, run.counts.error, run.warnings], [1, 0, []]);
      assert.equal((await recordOf(40)).asset_id, former);
      const [created] = await assetsNamed('par-db-02');
      assert.deepEqual(await recordOf(41), { state: 'linked', asset_id: created, message_code: null });
    }

    console.log('netbox-apply-twice.integration.spec.ts OK');
  } finally {
    await withTenantExecution(dataSource, tenantId, (manager) => purgeTenantTables(manager, TENANT_PURGE_TABLES))
      .catch((error) => console.error(`could not purge ${tenantId}:`, error));
    await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
