// @database-spec
// @throwaway-db-spec
// @exclusive-db-spec: the operator scripts exercise two temporary copies of the migrated lane.
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { backendPath } from '../../common/__tests__/backend-root';
import { assertThrowawayConnection, assertThrowawayDatabase, databaseName } from '../../common/__tests__/throwaway-database';
import { TENANT_SCOPED_TABLES } from '../../common/tenant-isolation.inventory';
import { copyModel } from '../../interfaces/__tests__/interface-copy.fixtures';
import { seedTenant } from '../../interfaces/__tests__/interface-seed-helpers';

const tables = [...TENANT_SCOPED_TABLES.filter(t => t === 'interfaces' || t.startsWith('interface_')), 'audit_log', 'connections'];
async function snapshot(db: DataSource, tenant: string) {
  return db.query(tables.map(t => `SELECT '${t}' AS name, jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) AS rows
    FROM ${t} x WHERE tenant_id=$1`).join(' UNION ALL ') + ' ORDER BY name', [tenant]);
}

async function transfer() {
  const admin = process.env.DATA_ACCESS_ADMIN_DATABASE_URL;
  if (!admin && !process.env.GITHUB_ACTIONS) {
    console.log('Tenant transfer needs DATA_ACCESS_ADMIN_DATABASE_URL and a dedicated migrated database.');
    return;
  }
  assertThrowawayDatabase('interface transfer');
  const template = databaseName()!;
  assert.match(template, /^[a-zA-Z0-9_]+$/);
  const url = new URL(admin!);
  assert.equal(url.host, new URL(process.env.DATABASE_URL!).host);
  const controlUrl = new URL('/postgres', url);
  controlUrl.search = '';
  const control = await new DataSource({ type: 'postgres', url: controlUrl.href }).initialize();
  const created: string[] = [];
  const connections: DataSource[] = [];
  const clone = async () => {
    const name = 'transfer_' + randomUUID().replace(/-/g, '');
    await control.query(`CREATE DATABASE ${name} TEMPLATE "${template}"`);
    created.push(name);
    const db = await new DataSource({ type: 'postgres', url: new URL('/' + name, controlUrl).href }).initialize();
    await assertThrowawayConnection(db, 'interface transfer');
    connections.push(db);
    const [opened] = await db.query('SELECT current_database() AS name');
    assert.equal(opened.name, name);
    return db;
  };
  const dir = mkdtempSync(join(tmpdir(), 'interfaces-'));
  try {
    const source = await clone(), target = await clone();
    const runner = source.createQueryRunner();
    await runner.startTransaction();
    const { tenantId, id, rule } = await copyModel(runner);
    const user = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Example' }, { applications: 'member' });
    await runner.query("INSERT INTO interface_owners(tenant_id,interface_id,user_id,owner_type) VALUES($1,$2,$3,'it')", [tenantId,id,user.id]);
    await runner.query(`WITH g AS (
        INSERT INTO interface_mapping_groups(tenant_id, interface_id, mapping_set_id, title, order_index)
        SELECT tenant_id,interface_id,mapping_set_id,'Identifiers',1 FROM interface_mapping_rules WHERE tenant_id=$1 AND id=$2 RETURNING id)
      UPDATE interface_mapping_rules SET group_id=g.id, source_bindings=$3, target_bindings=$4
        FROM g WHERE tenant_id=$1 AND interface_mapping_rules.id=$2`, [tenantId,rule,
      JSON.stringify([{ path:'code', leg_id:'vendor', extension:{ cases:[1,null,'é'] } }]),
      JSON.stringify([{ path:'id', more:['a,b','line\nbreak'] }])]);
    await runner.query(`INSERT INTO audit_log(tenant_id,table_name,record_id,action,after_json,user_id)
      SELECT tenant_id,'interface_mapping_rules',id,'create',to_jsonb(r),$3 FROM interface_mapping_rules r
       WHERE tenant_id=$1 AND id=$2`,[tenantId,rule,user.id]);
    const [{ slug }] = await runner.query('SELECT slug FROM tenants WHERE id=$1', [tenantId]);
    const other = await seedTenant(runner, 'outside');
    await runner.commitTransaction();
    await runner.release();
    // The feature is still closed. Only these two disposable copies admit repeated usages.
    await target.query('ALTER TABLE interface_bindings DROP CONSTRAINT uq_interface_binding_cell');
    const before = await snapshot(source, tenantId);
    const run = (script: string, args: string[], input = '') => spawnSync('bash', [backendPath('..','scripts',script), ...args], {
      env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
        PGPASSWORD: decodeURIComponent(url.password) }, input, encoding: 'utf8',
    });
    const load = () => run('tenant-import.sh', [created[1], dir, 'restored'], 'y\nrestored\n');
    assert.equal(run('tenant-export.sh', [created[0], slug, dir, '--include-audit']).status, 0);
    const fields = join(dir, 'interface_mapping_fields.csv');
    const original = readFileSync(fields, 'utf8');
    const bad = original.replace('"source","0"', '"source","8"');
    assert.notEqual(original, bad);
    writeFileSync(fields, bad);
    assert.notEqual(load().status, 0);
    assert.deepEqual(await target.query('SELECT id FROM tenants WHERE id=$1', [tenantId]), []);
    writeFileSync(fields, original);
    assert.equal(load().status, 0);
    assert.deepEqual(await snapshot(target, tenantId), before);
    assert.deepEqual(await target.query('SELECT id FROM tenants WHERE id=$1', [other]), []);
    // Replacement reaches COPY and the reference check. An invalid position
    // must roll back both the removal and the new rows, even with valid counts.
    writeFileSync(fields, bad);
    const failed = load();
    assert.notEqual(failed.status, 0);
    assert.ok((failed.stdout + failed.stderr).includes('Interface mapping field references'));
    assert.deepEqual(await snapshot(target, tenantId), before);
    writeFileSync(fields, original);
    assert.equal(load().status, 0);
    assert.deepEqual(await snapshot(target, tenantId), before);
    const metadata = join(dir, 'export-metadata.json');
    const manifest = readFileSync(metadata, 'utf8');
    for (const name of ['interface_instance_exclusions', 'audit_log']) {
      const truncated = manifest.replace(new RegExp('"' + name + '": *[0-9]+, *'), '');
      assert.notEqual(truncated, manifest);
      writeFileSync(metadata, truncated);
      assert.notEqual(load().status, 0);
    }
    writeFileSync(metadata, manifest);
    const rules = join(dir, 'interface_mapping_rules.csv');
    writeFileSync(rules, readFileSync(rules, 'utf8').replace('source_bindings,', ''));
    assert.notEqual(load().status, 0);
    assert.deepEqual(await snapshot(target, tenantId), before);
    console.log('Tenant transfer: interface rows, history and opaque mapping fields preserved.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    for (const db of connections) await db.destroy();
    for (const name of created) await control.query(`DROP DATABASE ${name}`);
    await control.destroy();
  }
}
void transfer();
