// @database-spec
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { SoftwareInventory1856860000000 as Migration } from '../../migrations/1856860000000-software-inventory';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Migration 1856860000000 (the software inventory), in transactions rolled back at the end: as
// migrated and played again, the values stay; undone, the machines of the inventories leave with
// their tables, those of Netbox and the links on the servers stay; played after, the same schema.

const migration = new Migration();
const TABLES = ['inventory_software', 'inventory_installations'];

async function shape(runner: QueryRunner) {
  const columns = await runner.query(
    `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = current_schema() AND (table_name = ANY($1) OR (table_name = 'asset_external_links' AND column_name IN ('observed', 'proposal'))) ORDER BY 1, 2`, [TABLES]);
  const constraints = await runner.query(
    `SELECT conrelid::regclass::text AS table, conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid::regclass::text = ANY($1) ORDER BY 1, 2`, [TABLES]);
  const indexes = await runner.query(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = ANY($1) ORDER BY 1`, [TABLES]);
  const policies = await runner.query(
    `SELECT c.relname, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced, p.policyname, p.qual, p.with_check
       FROM pg_class c JOIN pg_policies p ON p.tablename = c.relname AND p.schemaname = current_schema() WHERE c.relname = ANY($1) ORDER BY 1`, [[...TABLES, 'asset_external_links']]);
  return { columns, constraints, indexes, policies };
}

async function machine(runner: QueryRunner, tenantId: string, name: string) {
  const [{ id: asset }] = await runner.query(`INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, $2, 'virtual_machine', 'prod') RETURNING id`, [tenantId, name]);
  await runner.query(`INSERT INTO asset_external_links (tenant_id, source, external_type, external_id, external_name, state, asset_id) VALUES ($1, 'netbox', 'virtual_machine', $2, $2, 'linked', $3)`, [tenantId, name, asset]);
  const [{ id: host }] = await runner.query(
    `INSERT INTO asset_external_links (tenant_id, source, external_type, external_id, external_name, state, asset_id, observed, proposal)
     VALUES ($1, 'file', 'computer', $2, $2, 'linked', $3, '{"name":"x"}', '{"by":"rule","reason":"name"}') RETURNING id`, [tenantId, name, asset]);
  const [{ id: technology }] = await runner.query(`INSERT INTO technologies (tenant_id, item_number, name, family) VALUES ($1, 1, 'Tool', 'other') RETURNING id`, [tenantId]);
  const [{ id: link }] = await runner.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, source, source_ref) VALUES ($1, $2, $3, 'agent', 'file') RETURNING id`, [tenantId, asset, technology]);
  const [{ id: software }] = await runner.query(
    `INSERT INTO inventory_software (tenant_id, software_key, name, state, reason, target_kind, target, technology_id) VALUES ($1, 'x|tool', 'Tool', 'ready', 'person', 'technology', '{}', $2) RETURNING id`, [tenantId, technology]);
  await runner.query(`INSERT INTO inventory_installations (tenant_id, host_id, software_id, version, link_id, applied_version) VALUES ($1, $2, $3, '1.0', $4, '1.0')`, [tenantId, host, software, link]);
  return { asset, link };
}

const counts = async (runner: QueryRunner, tenantId: string) => {
  await setTenant(runner, tenantId);
  const [row] = await runner.query(
    `SELECT (SELECT count(*)::int FROM asset_external_links WHERE tenant_id = $1) AS machines, (SELECT count(*)::int FROM asset_technologies WHERE tenant_id = $1) AS links`, [tenantId]);
  return [row.machines, row.links];
};

async function testPlayedAgain() {
  await inRolledBackTransaction(async (runner) => {
    const before = await shape(runner);
    assert.ok(before.policies.every((policy: { enabled: boolean; forced: boolean }) => policy.enabled && policy.forced));
    assert.equal(before.policies.length, 3);
    const tenantId = await seedTenant(runner, 'inv-again');
    await machine(runner, tenantId, 'srv-again');
    await migration.up(runner);
    assert.deepEqual(await shape(runner), before);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM inventory_installations WHERE tenant_id = $1`, [tenantId]))[0].n, 1);
  });
}

async function testUndone() {
  await inRolledBackTransaction(async (runner) => {
    const before = await shape(runner);
    const [a, b] = [await seedTenant(runner, 'inv-a'), await seedTenant(runner, 'inv-b')];
    for (const tenantId of [a, b]) {
      await setTenant(runner, tenantId);
      await machine(runner, tenantId, `srv-${tenantId.slice(0, 4)}`);
    }
    await migration.down(runner);
    assert.deepEqual((await shape(runner)).columns, []);
    for (const tenantId of [a, b]) assert.deepEqual(await counts(runner, tenantId), [1, 1], 'the machine of Netbox and the link stay');
    await migration.down(runner);
    await migration.up(runner);
    assert.deepEqual(await shape(runner), before);
  });
}

/** What the database does when a record goes: the inventory keeps its rows, and knows what is gone. */
async function testDeletes() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'inv-delete');
    const { asset, link } = await machine(runner, tenantId, 'srv-delete');
    await runner.query(`DELETE FROM asset_technologies WHERE id = $1`, [link]);
    assert.deepEqual((await runner.query(`SELECT link_id, applied_version FROM inventory_installations WHERE tenant_id = $1`, [tenantId])), [{ link_id: null, applied_version: '1.0' }]);
    await runner.query(`DELETE FROM technologies WHERE tenant_id = $1`, [tenantId]);
    assert.deepEqual((await runner.query(`SELECT state, technology_id FROM inventory_software WHERE tenant_id = $1`, [tenantId])), [{ state: 'ready', technology_id: null }]);
    await runner.query(`DELETE FROM assets WHERE id = $1`, [asset]);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM inventory_installations WHERE tenant_id = $1`, [tenantId]))[0].n, 1);
  });
}

void runSpecs('Software inventory migration', [['as migrated, played again', testPlayedAgain], ['undone, then played', testUndone], ['deletes', testDeletes]]);
