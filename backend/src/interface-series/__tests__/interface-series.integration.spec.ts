// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { managedDocumentServices } from '../../common/creation/__tests__/creation-cancel.fixtures';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { InterfacesService } from '../../interfaces/services/interfaces.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { seedManagedDocsKnowledgeAssets } from '../../knowledge/integrated-document-seed';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceSeriesService } from '../interface-series.service';

// A series of interfaces from a model INT, by the service, in rolled-back transactions: the Y in both
// directions with and without sharing, flows across environments, rows that complete an INT, an INT
// without flow, business codes, a preview that leaves nothing, a refused row that undoes the series,
// the idempotency key, a stale preview, 30 targets (time and statements), rights and workspaces.

const COUNTS: Record<string, string> = {
  interfaces: 'SELECT count(*) FROM interfaces WHERE tenant_id = $1',
  instances: 'SELECT count(*) FROM interface_instances WHERE tenant_id = $1',
  bindings: 'SELECT count(*) FROM interface_bindings WHERE tenant_id = $1',
  configurations: `SELECT (SELECT count(*) FROM interface_shared_configs WHERE tenant_id = $1)
                        + (SELECT count(*) FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id IS NULL)`,
  definitions: 'SELECT count(*) FROM interface_shared_legs WHERE tenant_id = $1',
  shared_legs: 'SELECT count(*) FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id IS NOT NULL',
  history: 'SELECT count(*) FROM audit_log WHERE tenant_id = $1',
  documents: 'SELECT count(*) FROM integrated_document_bindings WHERE tenant_id = $1',
  numbers: `SELECT COALESCE((SELECT next_val FROM item_sequences WHERE tenant_id = $1 AND entity_type = 'interface'), 0)`,
};
async function counts(runner: QueryRunner, tenantId: string): Promise<Record<string, number>> {
  const [row] = await runner.query(`SELECT ${Object.entries(COUNTS).map(([key, sql]) => `(${sql})::int AS ${key}`).join(', ')}`, [tenantId]);
  return row;
}

type Actor = { tenantId: string; userId: string; permissions: Record<string, string>; isAdmin: boolean };

async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  await seedManagedDocsKnowledgeAssets(runner.manager as any, tenantId);
  const mg = runner.manager;
  const base = services(mg);
  (base.crud as any).integratedDocuments = managedDocumentServices(mg);
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), new AuditService(mg.getRepository(AuditLog)));
  const instances = new InterfaceInstanceCommandsService(settings);
  const series = new InterfaceSeriesService(new InterfacesService({} as any, base.crud, base.management, {} as any), instances,
    new InterfaceSharingCommandsService(settings), settings);
  const person = async (first: string, permissions: Record<string, string>, options = {}) => {
    const row = await seedPerson(runner, tenantId, { first, last: tag }, permissions as any, options);
    return { tenantId, userId: row.id, permissions, isAdmin: false } as Actor;
  };
  const actor = await person('Mia', { applications: 'member' });
  const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]);
  const deploy = (application: string, environment = 'prod') =>
    one('INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, application, environment]);
  /** An INT through EAI (extract, transform, load) or direct, with catalog values that are not the first ones. */
  const intf = async (name: string, source: string, target: string, middleware?: string, code: string | null = null) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, interface_id, business_purpose, source_application_id, target_application_id,
      data_category, integration_route_type, lifecycle) VALUES ($1, $2, $3, 'Results', $4, $5, 'transactional', $6, 'active') RETURNING id`,
    [tenantId, name, code, source, target, middleware ? 'via_middleware' : 'direct']);
    if (middleware) await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, id, middleware]);
    const steps = middleware ? [['extract', 'source', 'middleware'], ['transform', 'middleware', 'middleware'], ['load', 'middleware', 'target']] : [['direct', 'source', 'target']];
    const legs: Array<{ id: string; leg_type: string }> = await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       SELECT $1, $2, t, f, r, 'scheduled', 'etl_batch', 'xml', n FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS x(t, f, r, n)
       RETURNING id, leg_type`, [tenantId, id, ...[0, 1, 2].map((k) => steps.map((step) => step[k]))]);
    return { id, leg: (type: string) => legs.find((row) => row.leg_type === type)!.id };
  };
  const flow = async (interfaceId: string, environment: string, bindings: object[]) => {
    const path = await instances.apply({ operation: 'create_instance', interface_id: interfaceId, environment, bindings }, actor, { manager: mg, fingerprint: undefined });
    return { id: path!.id, bindings: path!.usages };
  };
  const [dpi, labo, pharma, radio, eai] = [await app('DPI'), await app('Labo'), await app('Pharma'), await app('Radio'), await app('EAI')];
  const dep = { dpi: await deploy(dpi), labo: await deploy(labo), pharma: await deploy(pharma), radio: await deploy(radio), eai: await deploy(eai) };
  // The model: DPI → Labo through EAI, one production flow.
  const model = await intf('DPI → Labo', dpi, labo, eai);
  const modelFlow = await flow(model.id, 'prod', [
    { interface_leg_id: model.leg('extract'), source_instance_id: dep.dpi, target_instance_id: dep.eai },
    { interface_leg_id: model.leg('load'), source_instance_id: dep.eai, target_instance_id: dep.labo },
  ]);
  const modelBinding = (legType: string) => modelFlow.bindings.find((usage) => usage.interface_leg_id === model.leg(legType))!.id;

  const opts = (sourceRef = randomUUID()) => ({ manager: mg, audit: { sourceRef } });
  const preview = (command: object, who: Actor = actor) => series.preview(command, who, opts());
  const apply = (command: object, fingerprint: string | null | undefined, key: unknown = randomUUID(), who: Actor = actor) =>
    series.apply(command, who, { ...opts(), fingerprint, idempotencyKey: key });
  const confirmed = async (command: object, key: unknown = randomUUID(), who: Actor = actor) => apply(command, (await preview(command, who)).fingerprint, key, who);
  const command = (rows: object[], extra: object = {}) => ({ operation: 'create_interface_series', interface_id: model.id, side: 'targets', rows, ...extra });
  return { tenantId, mg, runner, series, actor, person, app, deploy, intf, flow, dpi, labo, pharma, radio, eai, dep, model, modelBinding, preview, apply, confirmed, command };
}
type World = Awaited<ReturnType<typeof setup>>;

/** Refused with `status` and `code`, nothing written; returns the error body. */
async function refused(w: World, run: () => Promise<unknown>, status: number, code: string): Promise<any> {
  const before = await counts(w.runner, w.tenantId);
  let body: any = null;
  await assert.rejects(run, (error: any) => {
    body = error.getResponse?.();
    assert.deepEqual([error.getStatus?.(), body?.code], [status, code], JSON.stringify(body));
    return true;
  });
  assert.deepEqual(await counts(w.runner, w.tenantId), before, `${code}: nothing written`);
  return body;
}

const extractPrivate = (w: World, from: string) => ({ leg_type: 'extract', source_instance_id: from, target_instance_id: w.dep.eai });
const loadPrivate = (w: World, to: string) => ({ leg_type: 'load', source_instance_id: w.dep.eai, target_instance_id: to });

async function testYInBothDirections() {
  for (const side of ['targets', 'sources'] as const) {
    for (const share of [true, false]) {
      await inRolledBackTransaction(async (runner) => {
        const w = await setup(runner, `y-${side}-${share}`);
        const kept = side === 'targets' ? 'extract' : 'load';
        // Targets: DPI → Pharma beside DPI → Labo; sources: Radio → Labo beside DPI → Labo.
        const [source, target] = side === 'targets' ? [w.dpi, w.pharma] : [w.radio, w.labo];
        const reused = share ? { leg_type: kept, model_binding_id: w.modelBinding(kept) }
          : kept === 'extract' ? extractPrivate(w, w.dep.dpi) : loadPrivate(w, w.dep.labo);
        const other = side === 'targets' ? loadPrivate(w, w.dep.pharma) : extractPrivate(w, w.dep.radio);
        const command = w.command([{ source_application_id: source, target_application_id: target, name: 'Second',
          instances: [{ environment: 'prod', bindings: [reused, other] }] }], { side, share_leg: share });
        const before = await counts(runner, w.tenantId);
        const shown = await w.preview(command);
        assert.deepEqual(shown.blockers, [], `${side} ${share}: no blocker`);
        assert.deepEqual(shown.shared_leg, share ? { id: null, promoted: true } : null);
        assert.deepEqual([shown.rows[0].interface, shown.rows[0].instances[0].id], [{ id: null, interface_reference: null, created: true }, null]);
        const result = await w.apply(command, shown.fingerprint);
        const after = await counts(runner, w.tenantId);
        assert.deepEqual(
          { interfaces: after.interfaces, instances: after.instances, bindings: after.bindings, configurations: after.configurations,
            definitions: after.definitions, shared_legs: after.shared_legs, documents: after.documents - before.documents },
          { interfaces: 2, instances: 2, bindings: 4, configurations: share ? 3 : 4, definitions: share ? 1 : 0, shared_legs: share ? 2 : 0, documents: 1 },
          `${side}, ${share ? 'shared' : 'private'}: exact counts, no implicit attachment`,
        );
        const created = result.rows[0].interface;
        assert.match(String(created.interface_reference), /^INT-\d+$/);
        const [intf] = await runner.query(
          `SELECT i.lifecycle, i.integration_route_type, i.data_category, i.business_purpose,
                  ARRAY(SELECT application_id FROM interface_middleware_applications m WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id)::text[] AS middleware
             FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [w.tenantId, created.id]);
        assert.deepEqual(intf, { lifecycle: 'proposed', integration_route_type: 'via_middleware', data_category: 'transactional', business_purpose: 'Results', middleware: [w.eai] });
        const [leg] = await runner.query('SELECT shared_leg_id, trigger_type, integration_pattern FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = $3',
          [w.tenantId, created.id, kept]);
        // Shared: the definition's values; refused: an independent copy of the model's step.
        assert.equal(!!leg.shared_leg_id, share);
        if (!share) assert.deepEqual([leg.trigger_type, leg.integration_pattern], ['scheduled', 'etl_batch']);
        assert.equal(result.shared_leg_id !== null, share);
        assert.ok(result.rows[0].to_complete.some((item) => item.leg_type === 'transform' && item.interface_instance_id === result.rows[0].instances[0].id));
      });
    }
  }
}

async function testAcrossEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'cross');
    const [erp, store] = [await w.app('ERP'), await w.app('Store')];
    const [erpProd, storeProd, storeDev] = [await w.deploy(erp), await w.deploy(store), await w.deploy(store, 'dev')];
    const model = await w.intf('ERP → Warehouse', erp, await w.app('Warehouse'));
    const direct = (source: string, target: string) => ({ leg_type: 'direct', source_instance_id: source, target_instance_id: target });
    const command = { operation: 'create_interface_series', interface_id: model.id, side: 'targets', rows: [{ source_application_id: erp, target_application_id: store,
      name: 'ERP → Store', instances: [{ environment: 'dev', bindings: [direct(erpProd, storeDev)] }, { environment: 'qa', bindings: [direct(erpProd, storeProd)] }] }] };
    const shown = await w.preview(command);
    assert.deepEqual(shown.blockers, []);
    const flags = (rows: typeof shown.rows) => rows[0].instances.map((flow) => [flow.environment, flow.bindings.map((binding) =>
      [binding.source_environment, binding.target_environment, binding.cross_environment, binding.outside_interface_instance_environment])]);
    const expected = [['dev', [['prod', 'dev', true, true]]], ['qa', [['prod', 'prod', false, true]]]];
    assert.deepEqual(flags(shown.rows), expected, 'the preview shows both real environments and the rows outside their attachment');
    const result = await w.apply(command, shown.fingerprint);
    assert.deepEqual(flags(result.rows), expected, 'the attachments are kept');
    // Sharing needs a step through a middleware.
    const blocked = await w.preview({ ...command, share_leg: true });
    assert.equal(blocked.blockers[0].code, 'INTERFACE_SERIES_SHARE_NEEDS_MIDDLEWARE');
  });
}

async function testCompletionsAndEmptyInterface() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'complete');
    const existing = await w.intf('DPI → Pharma', w.dpi, w.pharma, w.eai);
    const half = await w.flow(existing.id, 'prod', [{ interface_leg_id: existing.leg('extract'), source_instance_id: w.dep.dpi, target_instance_id: w.dep.eai }]);
    const before = await counts(runner, w.tenantId);
    const command = w.command([
      { source_application_id: w.dpi, target_application_id: w.pharma, interface_id: existing.id,
        instances: [{ interface_instance_id: half.id, bindings: [loadPrivate(w, w.dep.pharma)] }] },
      { source_application_id: w.dpi, target_application_id: w.radio, name: 'DPI → Radio' },
    ]);
    const result = await w.confirmed(command);
    const after = await counts(runner, w.tenantId);
    assert.deepEqual([after.interfaces - before.interfaces, after.instances - before.instances, after.bindings - before.bindings], [1, 0, 1]);
    assert.deepEqual(result.rows[0].interface, { id: existing.id, interface_reference: result.rows[0].interface.interface_reference, created: false });
    assert.deepEqual(result.rows[0].instances.map((flow) => [flow.id, flow.created, flow.bindings.length]), [[half.id, false, 2]]);
    assert.deepEqual([result.rows[1].interface.created, result.rows[1].instances], [true, []], 'an INT without flow');
    assert.deepEqual(result.rows[1].to_complete.map((item) => item.leg_type).sort(), ['load', 'transform'], 'its own steps are left to describe');
    // A row joining other applications than its INT, a flow of another INT: blocked, by row.
    const wrong = await w.preview(w.command([{ source_application_id: w.dpi, target_application_id: w.radio, interface_id: existing.id },
      { source_application_id: w.dpi, target_application_id: w.labo, interface_id: w.model.id, instances: [{ interface_instance_id: half.id, bindings: [loadPrivate(w, w.dep.labo)] }] }]));
    assert.deepEqual(wrong.blockers.map((item) => [item.code, item.params.row]), [['INTERFACE_SERIES_PAIR_CHANGED', 0], ['INTERFACE_INSTANCE_NOT_FOUND', 1]]);
  });
}

async function testBusinessCodes() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'codes');
    await w.intf('Held', w.dpi, w.radio, undefined, 'RAD-1');
    const row = (target: string, code: string) => ({ source_application_id: w.dpi, target_application_id: target, name: code, business_code: code });
    const twice = w.command([row(w.pharma, 'PH-1'), row(w.radio, 'PH-1')]);
    const shown = await w.preview(twice);
    assert.deepEqual(shown.blockers.map((item) => [item.code, item.params]), [['INTERFACE_SERIES_CODE_TAKEN', { code: 'PH-1', row: 1 }]]);
    const body = await refused(w, () => w.apply(twice, shown.fingerprint), 400, 'INTERFACE_SERIES_CODE_TAKEN');
    assert.equal(body.params.row, 1, 'the blocker names its row');
    const held = w.command([row(w.radio, 'RAD-1')]);
    await refused(w, async () => w.apply(held, (await w.preview(held)).fingerprint), 400, 'INTERFACE_SERIES_CODE_TAKEN');
  });
}

async function testPreviewLeavesNothing() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'preview');
    const before = await counts(runner, w.tenantId);
    const command = w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, name: 'DPI → Pharma', business_code: 'PH-1',
      instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: w.modelBinding('extract') }, loadPrivate(w, w.dep.pharma)] }] }], { share_leg: true });
    const shown = await w.preview(command);
    assert.deepEqual(shown.blockers, []);
    assert.deepEqual(await counts(runner, w.tenantId), before, 'a preview leaves no row, number, history or document');
    const blocked = await w.preview(w.command([...command.rows, { ...command.rows[0], target_application_id: w.radio }], { share_leg: true }));
    assert.equal(blocked.blockers.length, 1);
    assert.deepEqual(await counts(runner, w.tenantId), before, 'a blocked preview neither');
    // The same preview again: the same fingerprint (nothing it read moved).
    assert.equal((await w.preview(command)).fingerprint, shown.fingerprint);
  });
}

async function testOneRefusedRowUndoesTheSeries() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'atomic');
    const command = w.command([
      { source_application_id: w.dpi, target_application_id: w.pharma, name: 'Fine', instances: [{ environment: 'prod', bindings: [loadPrivate(w, w.dep.pharma)] }] },
      { source_application_id: w.dpi, target_application_id: w.radio, name: 'Broken', instances: [{ environment: 'prod', bindings: [loadPrivate(w, randomUUID())] }] },
    ]);
    const shown = await w.preview(command);
    assert.deepEqual(shown.blockers.map((item) => [item.code, item.params.row]), [['INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND', 1]]);
    assert.deepEqual([shown.rows[0].instances.length, shown.rows[1].interface.created], [1, true], 'the other rows are still shown');
    const body = await refused(w, () => w.apply(command, shown.fingerprint), 400, 'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND');
    assert.equal(body.blockers.length, 1);
  });
}

async function testIdempotencyKey() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'key');
    const command = w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, name: 'DPI → Pharma',
      instances: [{ environment: 'prod', bindings: [loadPrivate(w, w.dep.pharma)] }] }]);
    const key = randomUUID();
    const shown = await w.preview(command);
    const held = (await runner.query('SELECT id FROM audit_log WHERE tenant_id = $1', [w.tenantId])).map((row: { id: string }) => row.id);
    const first = await w.apply(command, shown.fingerprint, key);
    const entries = await runner.query('SELECT record_id, action, user_id, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = $2', [w.tenantId, 'interface_series']);
    assert.deepEqual(entries.map((row: any) => [row.record_id, row.action, row.user_id, row.after_json.result]), [[key, 'create', w.actor.userId, first]]);
    const written = await runner.query('SELECT table_name, source_ref FROM audit_log WHERE tenant_id = $1 AND NOT (id = ANY($2::uuid[]))', [w.tenantId, held]);
    assert.ok(written.length > 3, 'the INT, its document, its flow and the series have their entries');
    assert.equal(new Set(written.map((row: { source_ref: string }) => row.source_ref)).size, 1, 'one history reference for the series');
    const after = await counts(runner, w.tenantId);
    // The same intent again (a lost answer, a double click), even with the old fingerprint: the first result, nothing written.
    assert.deepEqual(await w.apply(command, shown.fingerprint, key.toUpperCase()), first);
    assert.deepEqual(await counts(runner, w.tenantId), after, 'a replay writes nothing');
    const renamed = { ...command, rows: [{ ...command.rows[0], name: 'Other' }] };
    await refused(w, () => w.apply(renamed, shown.fingerprint, key), 409, 'INTERFACE_SERIES_KEY_REUSED');
    const other = await w.person('Lea', { applications: 'member' });
    await refused(w, () => w.apply(command, shown.fingerprint, key, other), 409, 'INTERFACE_SERIES_KEY_REUSED');
    for (const bad of [undefined, null, 'not-a-key', 42]) {
      const body = await refused(w, () => w.series.apply(command, w.actor, { manager: w.mg, fingerprint: shown.fingerprint, idempotencyKey: bad }), 400, 'INTERFACE_COMMAND_INVALID');
      assert.equal(body.params.field, 'idempotency_key');
    }
  });
}

async function testStalePreview() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'stale');
    const existing = await w.intf('DPI → Pharma', w.dpi, w.pharma, w.eai);
    const command = w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, interface_id: existing.id,
      instances: [{ environment: 'prod', bindings: [loadPrivate(w, w.dep.pharma)] }] }]);
    const shown = await w.preview(command);
    const missing = await refused(w, () => w.apply(command, null), 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    assert.equal(missing.preview.fingerprint, shown.fingerprint);
    await runner.query('UPDATE interfaces SET name = $3, updated_at = clock_timestamp() WHERE tenant_id = $1 AND id = $2', [w.tenantId, existing.id, 'Renamed']);
    const stale = await refused(w, () => w.apply(command, shown.fingerprint), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    assert.notEqual(stale.preview.fingerprint, shown.fingerprint);
  });
}

async function testThirtyTargets() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'thirty');
    const rows = [];
    for (let i = 0; i < 30; i += 1) {
      const target = await w.app(`Target ${i}`);
      rows.push({ source_application_id: w.dpi, target_application_id: target, name: `DPI → Target ${i}`,
        instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: w.modelBinding('extract') }, loadPrivate(w, await w.deploy(target))] }] });
    }
    const command = w.command(rows, { share_leg: true });
    const original = runner.query.bind(runner);
    let statements = 0;
    (runner as any).query = (...args: any[]) => { statements += 1; return (original as any)(...args); };
    const measure = async <T>(label: string, run: () => Promise<T>) => {
      statements = 0;
      const started = Date.now();
      const out = await run();
      console.log(`  30 targets, ${label}: ${Date.now() - started} ms, ${statements} statements`);
      return out;
    };
    const key = randomUUID();
    const shown = await measure('preview', () => w.preview(command));
    assert.deepEqual(shown.blockers, []);
    const result = await measure('apply', () => w.apply(command, shown.fingerprint, key));
    const after = await counts(runner, w.tenantId);
    assert.deepEqual([after.interfaces, after.instances, after.bindings, after.definitions, after.configurations], [31, 31, 62, 1, 32]);
    assert.deepEqual(await measure('replay', () => w.apply(command, shown.fingerprint, key)), result);
    assert.deepEqual(await counts(runner, w.tenantId), after, 'the replay creates no duplicate');
    (runner as any).query = original;
  });
}

async function testRightsAndWorkspaces() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'rights');
    const command = w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, name: 'DPI → Pharma' }]);
    const reader = await w.person('Rex', { applications: 'reader' });
    const restricted = await w.person('Bea', { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    for (const who of [reader, restricted]) {
      await refused(w, () => w.preview(command, who), 403, 'MODULE_RIGHT_REQUIRED');
      await refused(w, () => w.apply(command, 'any', randomUUID(), who), 403, 'MODULE_RIGHT_REQUIRED');
    }
    const key = randomUUID();
    await w.confirmed(command, key);
    // Another workspace: the model is not found there, and the key of this one is not seen.
    const other = await setup(runner, 'rights-b');
    await refused(other, () => other.preview({ ...command }), 404, 'INTERFACE_NOT_FOUND');
    const own = other.command([{ source_application_id: other.dpi, target_application_id: other.pharma, name: 'DPI → Pharma' }]);
    const result = await other.confirmed(own, key);
    assert.equal(result.rows[0].interface.created, true, 'the same key in another workspace is another series');
    await setCurrentTenant(runner, w.tenantId);
    const [{ n }] = await runner.query('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = $2', [w.tenantId, 'interface_series']);
    assert.equal(n, 1);
  });
}

void runSpecs('interface-series.integration.spec', [
  ['the Y in both directions, shared or not', testYInBothDirections],
  ['flows across environments', testAcrossEnvironments],
  ['rows that complete an INT, an INT without flow', testCompletionsAndEmptyInterface],
  ['business codes', testBusinessCodes],
  ['a preview leaves nothing', testPreviewLeavesNothing],
  ['a refused row undoes the series', testOneRefusedRowUndoesTheSeries],
  ['the idempotency key', testIdempotencyKey],
  ['a stale preview', testStalePreview],
  ['30 targets', testThirtyTargets],
  ['rights and workspaces', testRightsAndWorkspaces],
]);
