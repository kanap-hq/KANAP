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
  const actor = await person('Mia', { applications: 'member', infrastructure: 'reader' });
  const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [tenantId, name, ['EAI', 'Bus', 'Second relay'].includes(name)]);
  const deploy = (application: string, environment = 'prod') =>
    one('INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, application, environment]);
  /** An INT through EAI (extract, transform, load) or direct, with catalog values that are not the first ones. */
  const intf = async (name: string, source: string, target: string, middleware?: string, code: string | null = null) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, interface_id, business_purpose, source_application_id, target_application_id,
      interface_type, data_category, integration_route_type, lifecycle) VALUES ($1, $2, $3, 'Results', $4, $5, 'supplier', 'transactional', $6, 'active') RETURNING id`,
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
  return { tenantId, mg, runner, series, actor, person, app, deploy, intf, flow, dpi, labo, pharma, radio, eai, dep, model, modelFlow, modelBinding, preview, apply, confirmed, command };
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
        const paths = (rows: typeof shown.rows) => rows[0].instances[0].bindings.map((b) =>
          [b.leg_type, b.source_application_name, b.target_application_name]).sort();
        assert.deepEqual(paths(shown.rows), [
          ['extract', side === 'targets' ? 'DPI' : 'Radio', 'EAI'],
          ['load', 'EAI', side === 'targets' ? 'Pharma' : 'Labo'],
        ]);
        // The promotion: the model's binding that becomes a configuration, and the model's flows it reaches.
        assert.deepEqual(shown.shared_leg, share
          ? { id: null, promoted: true, model_binding_ids: [w.modelBinding(kept)], interface_instances: [{ id: w.modelFlow.id, environment: 'prod' }], links_moved: [] } : null);
        assert.deepEqual([shown.rows[0].interface, shown.rows[0].instances[0].id, shown.rows[0].shared_leg_change], [{ id: null, interface_reference: null, created: true }, null, null]);
        const keptBinding = (rows: typeof shown.rows) => rows[0].instances[0].bindings.find((binding) => binding.leg_type === kept)!;
        // A configuration the series creates has no id in the preview; the result gives it.
        assert.deepEqual([keptBinding(shown.rows).shared_config_id, keptBinding(shown.rows).shared], [null, share]);
        const result = await w.apply(command, shown.fingerprint);
        assert.deepEqual(paths(result.rows), paths(shown.rows));
        assert.equal(!!keptBinding(result.rows).shared_config_id, share);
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
          `SELECT i.lifecycle, i.integration_route_type, i.interface_type, i.data_category, i.business_purpose,
                  ARRAY(SELECT application_id FROM interface_middleware_applications m WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id)::text[] AS middleware
             FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [w.tenantId, created.id]);
        assert.deepEqual(intf, { lifecycle: 'proposed', integration_route_type: 'via_middleware', interface_type: 'supplier', data_category: 'transactional', business_purpose: 'Results', middleware: [w.eai] });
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
    assert.equal(result.rows[0].shared_leg_change, null, 'a completion without sharing leaves its step private');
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
    // With sharing: the promotion done before the refused row is undone too (no definition, the model's step private).
    const shared = w.command([{ ...command.rows[0], instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: w.modelBinding('extract') }, loadPrivate(w, w.dep.pharma)] }] },
      command.rows[1]], { share_leg: true });
    const promoted = await w.preview(shared);
    assert.deepEqual([promoted.shared_leg?.promoted, promoted.blockers.map((item) => item.params.row)], [true, [1]]);
    await refused(w, () => w.apply(shared, promoted.fingerprint), 400, 'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND');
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

    // A second relay can leave every original binding valid while changing the declared route.
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)',
      [w.tenantId, existing.id, await w.app('Second relay')]);
    const changed = await refused(w, () => w.apply(command, stale.preview.fingerprint), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    assert.deepEqual(changed.preview.blockers.map((b: any) => [b.code, b.params.row]), [['INTERFACE_SERIES_ROUTE_CHANGED', 0]]);
    await refused(w, () => w.apply(command, changed.preview.fingerprint), 400, 'INTERFACE_SERIES_ROUTE_CHANGED');

    const direct = await w.intf('Direct', w.dpi, w.pharma);
    const wrong = await w.preview(w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, interface_id: direct.id }]));
    assert.deepEqual(wrong.blockers.map((b) => b.code), ['INTERFACE_SERIES_ROUTE_CHANGED']);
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


/** A row that completes an existing INT while the series shares its kept step. */
async function testCompletionWithSharing() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'complete-shared');
    const existing = await w.intf('DPI → Pharma', w.dpi, w.pharma, w.eai);
    await runner.query("UPDATE interface_legs SET job_name = 'nightly' WHERE tenant_id = $1 AND id = $2", [w.tenantId, existing.leg('extract')]);
    const half = await w.flow(existing.id, 'prod', [{ interface_leg_id: existing.leg('extract'), source_instance_id: w.dep.dpi, target_instance_id: w.dep.eai }]);
    // A second relay deployment: the new flow's extraction and loading meet two relays without a transformation.
    const relay = await w.deploy(w.eai);
    const command = w.command([
      { source_application_id: w.dpi, target_application_id: w.pharma, interface_id: existing.id,
        instances: [{ interface_instance_id: half.id, bindings: [loadPrivate(w, w.dep.pharma)] }] },
      { source_application_id: w.dpi, target_application_id: w.radio, name: 'DPI → Radio',
        instances: [{ environment: 'prod', bindings: [extractPrivate(w, w.dep.dpi), { leg_type: 'load', source_instance_id: relay, target_instance_id: w.dep.radio }] }] },
    ], { share_leg: true });
    const shown = await w.preview(command);
    assert.deepEqual(shown.blockers, []);
    const change = { differences: [{ field: 'job_name', before: 'nightly', after: null }], interface_instances: [{ id: half.id, environment: 'prod' }] };
    assert.deepEqual(shown.rows[0].shared_leg_change, change, 'the values the completed INT takes, and its flows');
    assert.deepEqual([shown.rows[1].shared_leg_change, shown.rows[1].instances[0].signals], [null, ['INTERFACE_PATH_MISSING_RELAY']]);
    const result = await w.apply(command, shown.fingerprint);
    assert.deepEqual(result.rows[0].shared_leg_change, change);
    const [leg] = await runner.query('SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND id = $2', [w.tenantId, existing.leg('extract')]);
    assert.equal(leg.shared_leg_id, result.shared_leg_id, 'the confirmation applies it');
  });
  await inRolledBackTransaction(async (runner) => {
    // An effect of a composed command the series does not show blocks its row.
    const w = await setup(runner, 'complete-hidden');
    const existing = await w.intf('DPI → Pharma', w.dpi, w.pharma, w.eai);
    const sharing = (w.series as any).sharing;
    const original = sharing.preview.bind(sharing);
    let hiddenOn = 'attach_leg';
    sharing.preview = async (body: any, ...rest: unknown[]) => {
      const preview = await original(body, ...rest);
      return body.operation === hiddenOn ? { ...preview, losses: [{ interface_binding_id: randomUUID(), fields: ['endpoint'], connection_ids: null, connection_count: 0 }] } : preview;
    };
    const command = w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, interface_id: existing.id }], { share_leg: true });
    const shown = await w.preview(command);
    assert.deepEqual(shown.blockers.map((item) => [item.code, item.params]),
      [['INTERFACE_SERIES_STEP_NEEDS_REVIEW', { operation: 'attach_leg', effects: ['losses'], row: 0 }]]);
    await refused(w, () => w.apply(command, shown.fingerprint), 400, 'INTERFACE_SERIES_STEP_NEEDS_REVIEW');
    // A promotion that blocks: the series still shows each row's INT, without flows.
    hiddenOn = 'promote_leg';
    const both = w.command([{ source_application_id: w.dpi, target_application_id: w.radio, name: 'New' }, command.rows[0]], { share_leg: true });
    const stopped = await w.preview(both);
    assert.deepEqual(stopped.blockers.map((item) => [item.code, item.params]), [['INTERFACE_SERIES_STEP_NEEDS_REVIEW', { operation: 'promote_leg', effects: ['losses'] }]]);
    assert.deepEqual(stopped.rows.map((row) => [row.interface.created, row.interface.id, row.instances]), [[true, null, []], [false, existing.id, []]]);
    assert.deepEqual([stopped.shared_leg?.id, stopped.shared_leg?.promoted], [null, true]);
  });
}

async function testBoundsAndDuplicates() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'bounds');
    const flow = (k: number, bindings = [loadPrivate(w, w.dep.pharma)]) => ({ environment: 'prod', name: `Flow ${k}`, bindings });
    const row = (instances: object[], extra: object = {}) => ({ source_application_id: w.dpi, target_application_id: w.pharma, name: 'Row', instances, ...extra });
    const flows = (n: number) => Array.from({ length: n }, (_, k) => flow(k));
    const cases: Array<[object[], string, string, Record<string, unknown>]> = [
      [[row(flows(11))], 'INTERFACE_SERIES_TOO_LARGE', 'rows.0.instances', { max: 10 }],
      [Array.from({ length: 11 }, () => row(flows(10))), 'INTERFACE_SERIES_TOO_LARGE', 'instances', { max: 100 }],
      [[row([flow(0, [extractPrivate(w, w.dep.dpi), { leg_type: 'transform', source_instance_id: w.dep.eai, target_instance_id: w.dep.eai },
        loadPrivate(w, w.dep.pharma), { leg_type: 'direct', source_instance_id: w.dep.dpi, target_instance_id: w.dep.pharma }])])],
      'INTERFACE_SERIES_TOO_LARGE', 'rows.0.instances.0.bindings', { max: 3 }],
      [[row([flow(0, [loadPrivate(w, w.dep.pharma), loadPrivate(w, w.dep.labo)])])], 'INTERFACE_COMMAND_INVALID', 'rows.0.instances.0.bindings.1.leg_type', {}],
      // The same INT in two rows, the same flow twice, two new flows of one attachment and one name.
      [[row([], { name: undefined, interface_id: w.model.id, target_application_id: w.labo }), row([], { name: undefined, interface_id: w.model.id, target_application_id: w.labo })],
        'INTERFACE_COMMAND_INVALID', 'rows.1.interface_id', {}],
      [[row([{ interface_instance_id: w.modelFlow.id, bindings: [loadPrivate(w, w.dep.labo)] }, { interface_instance_id: w.modelFlow.id, bindings: [loadPrivate(w, w.dep.labo)] }],
        { name: undefined, interface_id: w.model.id, target_application_id: w.labo })], 'INTERFACE_COMMAND_INVALID', 'rows.0.instances.1.interface_instance_id', {}],
      [[row([{ ...flow(0), name: 'Main' }, { ...flow(1), name: ' main ' }])], 'INTERFACE_COMMAND_INVALID', 'rows.0.instances.1.name', {}],
    ];
    for (const [rows, code, field, params] of cases) {
      const body = await refused(w, () => w.preview(w.command(rows)), 400, code);
      assert.deepEqual(body.params, { field, ...params }, field);
    }
  });
}

/** A model binding of another step, or unknown, blocks its row; the promotion takes the others. */
async function testModelBindingsChecked() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'model-bindings');
    const row = (target: string, deployment: string, modelBinding: string) => ({ source_application_id: w.dpi, target_application_id: target, name: `To ${target}`,
      instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: modelBinding }, loadPrivate(w, deployment)] }] });
    const shown = await w.preview(w.command([row(w.pharma, w.dep.pharma, w.modelBinding('extract')), row(w.radio, w.dep.radio, w.modelBinding('load')),
      row(w.labo, w.dep.labo, randomUUID())], { share_leg: true }));
    assert.deepEqual(shown.blockers.map((item) => [item.code, item.params.row]), [['INTERFACE_BINDING_NOT_FOUND', 1], ['INTERFACE_BINDING_NOT_FOUND', 2]]);
    assert.deepEqual(shown.shared_leg?.model_binding_ids, [w.modelBinding('extract')]);
    assert.equal(shown.rows[0].instances.length, 1, 'the valid row keeps its detail');
  });
}

/** An id of another workspace, in each field of a row, answers as an unknown one. */
async function testOtherWorkspaceIds() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'foreign-a');
    const o = await setup(runner, 'foreign-b');
    await o.confirmed(o.command([{ source_application_id: o.dpi, target_application_id: o.pharma, name: 'Shared',
      instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: o.modelBinding('extract') }, loadPrivate(o, o.dep.pharma)] }] }], { share_leg: true }));
    const [{ shared_config_id: foreignConfig }] = await runner.query('SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [o.tenantId, o.modelBinding('extract')]);
    await setCurrentTenant(runner, w.tenantId);
    const fresh = (bindings: object[]) => ({ source_application_id: w.dpi, target_application_id: w.pharma, name: 'New', instances: [{ environment: 'prod', bindings }] });
    const fields: Array<[string, string, (id: string) => object]> = [
      ['application', o.pharma, (id) => ({ source_application_id: w.dpi, target_application_id: id, name: 'New' })],
      ['interface_id', o.model.id, (id) => ({ source_application_id: w.dpi, target_application_id: w.labo, interface_id: id })],
      ['interface_instance_id', o.modelFlow.id, (id) => ({ source_application_id: w.dpi, target_application_id: w.labo, interface_id: w.model.id,
        instances: [{ interface_instance_id: id, bindings: [{ leg_type: 'transform', source_instance_id: w.dep.eai, target_instance_id: w.dep.eai }] }] })],
      ['deployment', o.dep.pharma, (id) => fresh([loadPrivate(w, id)])],
      ['shared_config_id', foreignConfig, (id) => fresh([{ leg_type: 'extract', shared_config_id: id }])],
      ['model_binding_id', o.modelBinding('extract'), (id) => fresh([{ leg_type: 'extract', model_binding_id: id }])],
    ];
    const answer = async (row: object) => {
      const before = await counts(runner, w.tenantId);
      let out: unknown;
      try {
        out = (await w.preview(w.command([row]))).blockers.map((item) => [item.code, item.params.row ?? null]);
      } catch (error: any) {
        out = [error.getStatus?.(), error.getResponse?.().code];
      }
      assert.deepEqual(await counts(runner, w.tenantId), before);
      return out;
    };
    for (const [field, foreign, row] of fields) {
      const unknown = await answer(row(randomUUID()));
      assert.notDeepEqual(unknown, [], `${field}: an unknown id is refused`);
      assert.deepEqual(await answer(row(foreign)), unknown, `${field}: another workspace's id answers as an unknown one`);
    }
  });
}

/** A change of the kept step's definition between the preview and the confirmation, without sharing. */
async function testStaleDefinition() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'stale-definition');
    // The model's step shared with a configuration; the series below names neither the configuration nor sharing.
    await w.confirmed(w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, name: 'Shared',
      instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: w.modelBinding('extract') }, loadPrivate(w, w.dep.pharma)] }] }], { share_leg: true }));
    const [{ shared_config_id: config }] = await runner.query('SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.modelBinding('extract')]);
    const command = w.command([{ source_application_id: w.dpi, target_application_id: w.radio, name: 'Copied' }]);
    const shown = await w.preview(command);
    await runner.query('UPDATE interface_shared_configs SET updated_at = clock_timestamp() WHERE tenant_id = $1 AND id = $2', [w.tenantId, config]);
    await refused(w, () => w.apply(command, shown.fingerprint), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED');
  });
}

/** A model value the catalog no longer offers: one blocker, without a row. */
async function testModelValueOutOfCatalog() {
  for (const [table, field, value] of [['interfaces', 'data_category', 'gone_category'], ['interface_legs', 'trigger_type', 'gone_trigger']]) {
    await inRolledBackTransaction(async (runner) => {
      const w = await setup(runner, `catalog-${field}`);
      const id = table === 'interfaces' ? w.model.id : w.model.leg('extract');
      await runner.query(`UPDATE ${table} SET ${field} = $3 WHERE tenant_id = $1 AND id = $2`, [w.tenantId, id, value]);
      const shown = await w.preview(w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, name: 'One' },
        { source_application_id: w.dpi, target_application_id: w.radio, name: 'Two' }]));
      assert.deepEqual(shown.blockers.map((item) => [item.code, item.params]), [['INTERFACE_SERIES_MODEL_VALUE_UNKNOWN', { field }]]);
    });
  }
}

/** An error that is not an answer, in the middle of the composition: nothing written, the transaction still usable. */
async function testErrorMidComposition() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'crash');
    const command = w.command([
      { source_application_id: w.dpi, target_application_id: w.pharma, name: 'One', instances: [{ environment: 'prod', bindings: [loadPrivate(w, w.dep.pharma)] }] },
      { source_application_id: w.dpi, target_application_id: w.radio, name: 'Two', instances: [{ environment: 'prod', bindings: [loadPrivate(w, w.dep.radio)] }] },
    ]);
    const instances = (w.series as any).instances;
    const original = instances.apply.bind(instances);
    let calls = 0;
    instances.apply = async (...args: unknown[]) => {
      calls += 1;
      if (calls === 2) throw new Error('lost connection');
      return original(...args);
    };
    const before = await counts(runner, w.tenantId);
    for (const run of [() => w.preview(command), () => w.apply(command, 'any')]) {
      calls = 0;
      await assert.rejects(run, /lost connection/);
      assert.deepEqual(await counts(runner, w.tenantId), before, 'nothing written');
    }
    instances.apply = original;
    assert.deepEqual((await w.preview(command)).blockers, [], 'the transaction is still usable');
  });
}

const sharedRow = (w: World, target: string, deployment: string, name: string) => ({ source_application_id: w.dpi, target_application_id: target, name,
  instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: w.modelBinding('extract') }, loadPrivate(w, deployment)] }] });

/** What chose the locks changed between the first read and the locks (a middleware, a configuration's deployment): 409 `retry`. */
async function testRetryUnderLocks() {
  for (const change of ['middleware', 'configuration'] as const) {
    await inRolledBackTransaction(async (runner) => {
      const w = await setup(runner, `retry-${change}`);
      await w.confirmed(w.command([sharedRow(w, w.pharma, w.dep.pharma, 'First')], { share_leg: true }));
      const [{ shared_config_id: config }] = await runner.query('SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.modelBinding('extract')]);
      const other = change === 'middleware' ? await w.app('Bus') : await w.deploy(w.dpi);
      const settings = (w.series as any).settings;
      const original = settings.lockSettingsForWrite.bind(settings);
      // The settings lock is the series' first lock: the change lands after its first read.
      settings.lockSettingsForWrite = async (...args: unknown[]) => {
        if (change === 'middleware') await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [w.tenantId, w.model.id, other]);
        else await runner.query('UPDATE interface_shared_configs SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2', [w.tenantId, config, other]);
        settings.lockSettingsForWrite = original;
        return original(...args);
      };
      await assert.rejects(() => w.preview(w.command([sharedRow(w, w.radio, w.dep.radio, 'Next')], { share_leg: true })), (error: any) => {
        assert.deepEqual([error.getStatus?.(), error.getResponse?.().code], [409, 'retry'], change);
        return true;
      });
    });
  }
}

/** A promoted model binding with a network link: the link moves to its configuration, and the preview says so. */
async function testPromotionMovesLinks() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'links');
    const [connection] = await runner.query(`INSERT INTO connections (tenant_id, name, topology) VALUES ($1, 'Cable', 'server_to_server') RETURNING id`, [w.tenantId]);
    await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)', [w.tenantId, w.modelBinding('extract'), connection.id]);
    const command = w.command([sharedRow(w, w.pharma, w.dep.pharma, 'Linked')], { share_leg: true });
    const shown = await w.preview(command);
    assert.deepEqual(shown.blockers, []);
    assert.deepEqual(shown.shared_leg?.links_moved, [{ model_binding_id: w.modelBinding('extract'), link_count: 1 }]);
    await w.apply(command, shown.fingerprint);
    const [{ shared_config_id: config }] = await runner.query('SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.modelBinding('extract')]);
    assert.deepEqual(await runner.query('SELECT interface_binding_id, shared_config_id FROM interface_connection_links WHERE tenant_id = $1 AND connection_id = $2', [w.tenantId, connection.id]),
      [{ interface_binding_id: null, shared_config_id: config }], 'the link is on the configuration');
  });
}

/** A completion with sharing when the model's step is already shared: no promotion, the completed INT attached. */
async function testCompletionWhenAlreadyShared() {
  await inRolledBackTransaction(async (runner) => {
    const w = await setup(runner, 'already-shared');
    const first = await w.confirmed(w.command([{ source_application_id: w.dpi, target_application_id: w.radio, name: 'First' }], { share_leg: true }));
    const existing = await w.intf('DPI → Pharma', w.dpi, w.pharma, w.eai);
    const half = await w.flow(existing.id, 'prod', [{ interface_leg_id: existing.leg('extract'), source_instance_id: w.dep.dpi, target_instance_id: w.dep.eai }]);
    const command = w.command([{ source_application_id: w.dpi, target_application_id: w.pharma, interface_id: existing.id }], { share_leg: true });
    const shown = await w.preview(command);
    assert.deepEqual(shown.blockers, []);
    assert.deepEqual(shown.shared_leg, { id: first.shared_leg_id, promoted: false, model_binding_ids: [], interface_instances: [], links_moved: [] });
    assert.deepEqual(shown.rows[0].shared_leg_change, { differences: [], interface_instances: [{ id: half.id, environment: 'prod' }] });
    await w.apply(command, shown.fingerprint);
    const [leg] = await runner.query('SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND id = $2', [w.tenantId, existing.leg('extract')]);
    assert.equal(leg.shared_leg_id, first.shared_leg_id);
  });
}

void runSpecs('interface-series.integration.spec', [
  ['the Y in both directions, shared or not', testYInBothDirections],
  ['flows across environments', testAcrossEnvironments],
  ['rows that complete an INT, an INT without flow', testCompletionsAndEmptyInterface],
  ['a completed INT whose kept step becomes shared', testCompletionWithSharing],
  ['bounds, rows and flows named twice', testBoundsAndDuplicates],
  ['the model bindings a row names', testModelBindingsChecked],
  ['ids of another workspace', testOtherWorkspaceIds],
  ['a stale definition of the kept step', testStaleDefinition],
  ['a change before the locks', testRetryUnderLocks],
  ['a promotion moves network links', testPromotionMovesLinks],
  ['a completion when the model step is shared', testCompletionWhenAlreadyShared],
  ['a model value out of the catalog', testModelValueOutOfCatalog],
  ['an error mid-composition', testErrorMidComposition],
  ['business codes', testBusinessCodes],
  ['a preview leaves nothing', testPreviewLeavesNothing],
  ['a refused row undoes the series', testOneRefusedRowUndoesTheSeries],
  ['the idempotency key', testIdempotencyKey],
  ['a stale preview', testStalePreview],
  ['30 targets', testThirtyTargets],
  ['rights and workspaces', testRightsAndWorkspaces],
]);
