// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { RecordHistoryService } from '../../audit/record-history.service';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { InterfaceChangesService, IsolatedInterfaceEditor } from '../../interface-changes/interface-changes.service';
import { InterfaceFileExportService } from '../../interface-files/interface-file-export';
import { readInterfaceFileState } from '../../interface-files/interface-file-import';
import { readSeriesModel } from '../../interface-series/series-proposals';
import { editorFixture } from '../../interfaces/__tests__/interface-editor.fixtures';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { reference } from '../../interfaces/__tests__/interface-usage-reference';
import { readInterfaceExchanges } from '../../interfaces/interface-exchange-read';
import { InterfaceBindingSettings1856700000000 } from '../../migrations/1856700000000-interface-binding-settings';
import { InterfaceInstanceExclusions1856680000000 } from '../../migrations/1856680000000-interface-instance-exclusions';
import { reject, setTenant } from '../../migrations/__tests__/interface-instances.fixtures';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceInstanceCommandsService, type InterfaceInstanceChangePreview } from '../interface-instance-commands.service';
import { interfaceInstanceCompaniesSql } from '../interface-instance-companies';

async function exercise(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'instance scope');
  const { actor, interface_id, badge, people, step, course, direct, accounts } = await editorFixture(runner);
  const { tenantId, userId } = actor;
  const manager = runner.manager;
  const { settings, crud } = services(manager);
  const commands = new InterfaceInstanceCommandsService(settings);
  const api = (isolated: boolean) => new InterfaceChangesService(commands, null!, null!, null!, null!,
    isolated ? new IsolatedInterfaceEditor(settings) : undefined);
  const editor = api(true);
  const read = async () => (await readInterfaceExchanges(manager, actor, [interface_id], settings))[0];
  const [prod] = (await read()).instances;
  const fields = prod.usages.filter(u => u.interface_leg_id !== course).map(u => ({
    interface_leg_id: u.interface_leg_id, source_instance_id: u.source_instance_id, target_instance_id: u.target_instance_id,
  }));
  const create = (name: string) => ({
    operation: 'create_instance', interface_id, name, environment: 'prod', lifecycle: 'active',
    bindings: fields.map(row => ({ ...row, env_job_name: name })),
  });
  const scope = [{ leg_id: course, excluded: true }];
  const cmd = (change: object, choices = scope) => ({ command: { operation: 'edit_instance', change, scope: choices } });
  const preview = (body: object) => editor.preview(body, actor, { manager }) as Promise<InterfaceInstanceChangePreview>;
  const south = (await commands.apply(create('South'), actor, { manager, treatments: true }))!;
  const migration = new InterfaceInstanceExclusions1856680000000();
  await runner.query('DROP TABLE interface_instance_exclusions');
  await migration.up(runner);
  const instance = async (id: string) => (await read()).instances.find(p => p.id === id)!;
  assert.equal((await instance(south.id)).continuity, 'incomplete');
  assert.equal((await instance(south.id)).excluded_leg_ids, undefined);
  const original = await instance(prod.id);
  // A different local scope distinguishes two otherwise identical sets of bindings.
  const collision = async (name: string) => (await preview(cmd(create(name)))).blockers.some(b => b.code === 'INTERFACE_INSTANCE_DUPLICATE_PATH');
  assert.equal(await collision('South'), false);
  const body = cmd(create('North'));
  for (const action of ['preview', 'apply'] as const) {
    await assert.rejects(api(false)[action](body, actor, { manager }), { status: 403 });
  }
  await assert.rejects(preview(cmd(create('North'), [...scope, ...scope])), { status: 400 });
  for (const leg_id of [randomUUID(), badge, step]) {
    await assert.rejects(preview(cmd(create('North'), [{ leg_id, excluded: true }])), { status: 400 });
  }
  const plan = await preview(body);
  assert.deepEqual(plan.scope, scope);
  assert.ok(plan.requires_confirmation);
  assert.ok(!plan.signals.some(s => s.code === 'INTERFACE_PATH_INCOMPLETE'));
  assert.ok(!plan.branches?.some(b => b.output_leg_id === course));
  assert.equal((await read()).instances.length, 2);
  const apply = { ...body, fingerprint: plan.fingerprint };
  await assert.rejects(preview(cmd({ operation: 'update_instance', interface_instance_id: prod.id })), { status: 400 });
  await assert.rejects(commands.preview(body.command.change, {
    ...actor, covers: target => !target.interface_leg_ids.includes(course),
  }, { manager, treatments: true, occurrences: { scope, sources: [] } }), { status: 403 });
  await assert.rejects(editor.apply(apply, { ...actor, permissions: { applications: 'reader' } }, { manager }), { status: 403 });
  await runner.query("UPDATE users SET status = 'disabled' WHERE tenant_id = $1 AND id = $2", [tenantId, userId]);
  await assert.rejects(editor.apply(apply, actor, { manager }), { status: 403 });
  await runner.query("UPDATE users SET status = 'enabled' WHERE tenant_id = $1 AND id = $2", [tenantId, userId]);
  await runner.query('ALTER TABLE interface_instance_exclusions ADD CONSTRAINT spec_fail CHECK (false) NOT VALID');
  await assert.rejects(underSavepoint(runner, () => editor.apply(apply, actor, { manager })), { code: '23514' });
  assert.equal((await read()).instances.length, 2);
  await runner.query('ALTER TABLE interface_instance_exclusions DROP CONSTRAINT spec_fail');
  const sourceRef = randomUUID();
  const north = await editor.apply(apply, actor, { manager, audit: { sourceRef } }) as { id: string };
  await migration.up(runner);
  const saved = await instance(north.id);
  assert.equal(await collision('North'), true);
  assert.equal(saved.continuity, 'continuous');
  assert.equal(saved.computed_lifecycle, 'active');
  assert.equal(saved.usages.length, fields.length);
  assert.deepEqual(saved.excluded_leg_ids, [course]);
  assert.ok(saved.branches.some(b => b.output_leg_id === badge && b.input_leg_id === people && b.input_binding_id));
  assert.ok(!saved.delivery_coverage?.some(c => c.output_leg_id === course));
  assert.ok((await instance(south.id)).delivery_coverage?.some(c => c.output_leg_id === course && c.provisional));
  assert.deepEqual(await instance(prod.id), original);
  const rows = await manager.query(interfaceInstanceCompaniesSql('$1', '$2'), [tenantId, [interface_id]]);
  assert.deepEqual(rows.find((r: any) => r.interface_instance_id === north.id).effective_company_ids, saved.effective_company_ids);
  const inputOnly = create('Input only');
  const standalone = cmd({ ...inputOnly, bindings: inputOnly.bindings.filter(b => b.interface_leg_id === people) },
    [...scope, ...[badge, direct, accounts].map(leg_id => ({ leg_id, excluded: true }))]);
  const input = await editor.apply({ ...standalone, fingerprint: (await preview(standalone)).fingerprint }, actor, { manager }) as { id: string };
  const entry = await instance(input.id);
  assert.deepEqual(entry.branches, []);
  assert.deepEqual(entry.delivery_coverage, []);
  assert.deepEqual(entry.effective_company_ids, []);
  const coverage = await manager.query(interfaceInstanceCompaniesSql('$1', '$2'), [tenantId, [interface_id]]);
  const empty = coverage.find((r: any) => r.interface_instance_id === input.id);
  assert.deepEqual(empty.effective_company_ids, []);
  assert.equal(empty.out_of_rule, false);
  const article = await crud.get(interface_id, { include: 'instances' }, { manager, usageReader: actor });
  assert.deepEqual(article.instances.find((p: any) => p.id === north.id).excluded_leg_ids, [course]);
  const history = await manager.query(`SELECT record_id, after_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2`, [tenantId, sourceRef]);
  assert.equal(history.length, 1 + fields.length);
  assert.deepEqual(history.find((h: any) => h.record_id === north.id).after_json.excluded_leg_ids, [course]);
  const files = new InterfaceFileExportService({ listIds: async () => ({ ids: [interface_id], total: 1 }) } as any);
  await assert.rejects(files.exportInterfaceFile(manager, actor, {}, 'en', 'csv'), { status: 409 });
  await assert.rejects(readInterfaceFileState(manager, actor, [{
    line: 2, cells: { instance: north.id, row_type: 'usage' }, dates: {}, amounts: {}, errors: [],
  }]), { status: 409 });
  await assert.rejects(crud.duplicate(interface_id, tenantId, userId, { manager }), { status: 409 });
  await assert.rejects(readSeriesModel(manager, tenantId, interface_id), { status: 409 });
  await assert.rejects(commands.apply({ operation: 'delete_instance', interface_instance_id: north.id }, actor, { manager }), { status: 409 });
  const other = (await reference(runner, 'foreign')).tenantId;
  assert.deepEqual(await manager.query('SELECT * FROM interface_instance_exclusions WHERE tenant_id = $1', [tenantId]), []);
  const insert = 'INSERT INTO interface_instance_exclusions (tenant_id,interface_id,interface_instance_id,interface_leg_id) VALUES ($1,$2,$3,$4)';
  await reject(runner, insert, [tenantId, interface_id, south.id, course], '42501');
  await setTenant(runner, tenantId);
  await reject(runner, insert, [tenantId, randomUUID(), south.id, course]);
  await reject(runner, 'UPDATE interface_instance_exclusions SET tenant_id = $2 WHERE tenant_id = $1', [tenantId, other], '42501');
  assert.deepEqual(await instance(north.id), saved);
  const update = { operation: 'update_instance', interface_instance_id: north.id };
  const restore = cmd(update, [{ leg_id: course, excluded: false }]);
  const stale = await preview(restore);
  await commands.apply({ ...update, name: 'West' }, actor, { manager, treatments: true });
  await assert.rejects(editor.apply({ ...restore, fingerprint: stale.fingerprint }, actor, { manager }), { status: 409 });
  const save = async (body: object) => editor.apply({ ...body, fingerprint: (await preview(body)).fingerprint }, actor, { manager });
  await save(restore);
  assert.equal((await instance(north.id)).continuity, 'incomplete');
  const page = await new RecordHistoryService().list({ ...actor, manager }, 'interfaces', interface_id, { limit: 100 });
  const changes = page.items.filter(i => i.action === 'update').flatMap(i => i.changes).filter(c => c.field === 'excluded_leg_ids');
  assert.deepEqual(changes, [{ field: 'excluded_leg_ids', text: 'instanceScopeChanged' }]);
  await save(cmd(update));
  assert.deepEqual((await instance(north.id)).excluded_leg_ids, [course]);
  assert.equal((await instance(south.id)).continuity, 'incomplete');
}

async function localSettings(runner: QueryRunner) {
  const { actor, interface_id, accounts, badge } = await editorFixture(runner);
  const manager = runner.manager;
  const { settings } = services(manager);
  const commands = new InterfaceInstanceCommandsService(settings);
  const options = { manager, treatments: true, occurrences: { sources: [] } };
  const read = async () => (await readInterfaceExchanges(manager, actor, [interface_id], settings))[0].instances;
  const [prod] = await read();
  const input = prod.usages.find(u => u.interface_leg_id === accounts)!;
  const other = await commands.apply({
    operation: 'create_instance', interface_id, environment: 'prod', name: 'South', bindings: [
      { interface_leg_id: accounts, source_instance_id: input.source_instance_id, target_instance_id: input.target_instance_id,
        env_job_name: 'Separate job' },
    ],
  }, actor, options);
  const change = { operation: 'update_binding', interface_binding_id: input.id, trigger_type: 'event_based',
    integration_pattern: 'rest_api_sync', produced_format: 'xml' };
  await assert.rejects(commands.preview({ ...change, trigger_type: 'invalid' }, actor, options), { status: 400 });
  await assert.rejects(commands.preview({ ...change, integration_pattern: 'invalid' }, actor, options), { status: 400 });
  const preview = await commands.preview(change, actor, options);
  const before = await read();
  await commands.apply(change, actor, { ...options, fingerprint: preview.fingerprint });
  await new InterfaceBindingSettings1856700000000().up(runner);
  const after = await read();
  const same = (rows: typeof after, id: string, key: string) => rows.find(p => p.id === id)!.usages.find(u => u.interface_leg_id === key)!;
  const edited = same(after, prod.id, accounts);
  assert.deepEqual([edited.trigger_type, edited.integration_pattern, edited.data_format], ['event_based', 'rest_api_sync', 'xml']);
  assert.deepEqual(same(after, prod.id, badge), same(before, prod.id, badge));
  assert.deepEqual(same(after, other!.id, accounts), same(before, other!.id, accounts));
  await assert.rejects(commands.apply(change, actor, { ...options, fingerprint: preview.fingerprint }), { status: 409 });
}

assertThrowawayDatabase('instance scope');
void runSpecs('Instance scope', [
  ['each binding keeps its own trigger, pattern and format', () => inRolledBackTransaction(localSettings)],
  ['an eligible destination is optional in one instance only', () => inRolledBackTransaction(exercise)],
]);
