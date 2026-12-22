// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { editorFixture } from '../../interfaces/__tests__/interface-editor.fixtures';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceBindingSeveralSources1856740000000 as Migration } from '../1856740000000-interface-binding-several-sources';

const migration = new Migration();
const code = (expected: string) => (error: any) => (error.driverError ?? error).code === expected;

/** One row per leg before, one per upstream usage after. The choices made stay, twice is once, and the way back refuses what it cannot keep. */
async function run(runner: QueryRunner) {
  const { actor: { tenantId }, interface_id, badge, people } = await editorFixture(runner);
  const [first] = await runner.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2', [tenantId, people]);
  const usages = [first.id, ...(await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
      source_instance_id, target_instance_id, status, env_job_name) SELECT $1, $2, $3, 'prod', $4, $5, $6, 'active', 'Job ' || n FROM generate_series(1, 2) n RETURNING id`,
  [tenantId, interface_id, first.interface_instance_id, people, first.source_instance_id, first.target_instance_id])).map((row: any) => row.id)];
  const [{ id: output }] = await runner.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2', [tenantId, badge]);
  const name = (upstream: string | null) => runner.query(`INSERT INTO interface_binding_sources (tenant_id, interface_id, interface_instance_id, output_leg_id,
    output_binding_id, upstream_leg_id, upstream_binding_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
  [tenantId, interface_id, first.interface_instance_id, badge, output, people, upstream]);
  const stored = async () => (await runner.query('SELECT upstream_binding_id AS id FROM interface_binding_sources WHERE tenant_id = $1 ORDER BY 1', [tenantId]))
    .map((row: any) => row.id);
  const shape = async () => {
    const [row] = await runner.query(`SELECT
      (SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'interface_binding_sources'::regclass AND contype = 'p') AS keys,
      (SELECT count(*)::int FROM pg_indexes WHERE tablename = 'interface_binding_sources' AND indexname = 'uq_binding_source') AS indexes,
      (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'interface_binding_sources'::regclass) AS protected`);
    return [row.keys, row.indexes, row.protected];
  };
  const asMigrations = async (way: 'up' | 'down') => {
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    try { await migration[way](runner); } finally { await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]); }
  };

  await asMigrations('down');
  assert.deepEqual(await shape(), [1, 0, true]);
  // An input nobody answered for, under a key of another name.
  await name(null);
  await runner.query('ALTER TABLE interface_binding_sources RENAME CONSTRAINT interface_binding_sources_pkey TO "Former key"');
  await asMigrations('up');
  assert.deepEqual([await shape(), await stored()], [[0, 1, true], []], 'every deployment feeds it from now on');
  // Neither key nor index, and one usage named twice.
  await runner.query('DROP INDEX uq_binding_source');
  await name(usages[0]);
  await name(usages[0]);
  await asMigrations('up');
  assert.deepEqual([await shape(), await stored()], [[0, 1, true], [usages[0]]]);
  await name(null);
  await asMigrations('down');
  assert.deepEqual([await shape(), await stored()], [[1, 0, true], [usages[0]]], 'an emptied row goes with the way back');
  await assert.rejects(underSavepoint(runner, () => name(usages[1])), code('23505'), 'one per leg before');

  await asMigrations('up');
  await asMigrations('up');
  assert.deepEqual(await shape(), [0, 1, true]);
  assert.deepEqual(await stored(), [usages[0]], 'the choice made stays');
  await name(usages[1]);
  await assert.rejects(underSavepoint(runner, () => name(usages[1])), code('23505'), 'the same one twice');
  await assert.rejects(underSavepoint(runner, () => asMigrations('down')), /name several deployments/);
  assert.deepEqual([await shape(), await stored()], [[0, 1, true], usages.slice(0, 2).sort()]);

  // The foreign key empties the rows of deleted usages, two of them in one statement.
  await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, usages.slice(0, 2)]);
  assert.deepEqual(await stored(), [null, null]);
  await runner.query('DELETE FROM interface_binding_sources WHERE tenant_id = $1', [tenantId]);
  await name(usages[2]);
  await asMigrations('down');
  assert.deepEqual([await shape(), await stored()], [[1, 0, true], [usages[2]]]);
  await asMigrations('up');
  assert.deepEqual(await shape(), [0, 1, true]);
}

void runSpecs('Several sources of one output', [
  ['up, up again, down and its refusal', () => inRolledBackTransaction(run)],
]);
