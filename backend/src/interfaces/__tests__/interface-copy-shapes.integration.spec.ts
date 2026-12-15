// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { Features } from '../../config/features';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesService } from '../services';
import { seedRoute, services } from './interface-instance.fixtures';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';
import { withMultipleProductions } from './interface-usage-reference';

/**
 * Duplicating an interface, with or without a company, on the shapes the flow and sharing commands
 * write: a shared leg and binding, two flows of one attachment, a flow restricted to a company, a
 * binding across environments. The copy is private and carries the effective values.
 */

async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const manager = runner.manager;
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), new AuditService(manager.getRepository(AuditLog)));
  const sharing = new InterfaceSharingCommandsService(settings);
  const instances = new InterfaceInstanceCommandsService(settings);
  const { crud } = services(manager);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'member', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const opts = { manager };
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
  const A = await company('Armor'), B = await company('Bretagne');
  const app = async (name: string) => {
    const id = await one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]);
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, $2, unnest($3::uuid[])', [tenantId, id, [A, B]]);
    return id;
  };
  const serve = async (application: string, deployment: string, companies: string[]) => {
    await runner.query('DELETE FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2', [tenantId, deployment]);
    await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id)
      SELECT $1, $2, $3, unnest($4::uuid[])`, [tenantId, application, deployment, companies]);
  };
  const deploy = async (application: string, environment = 'prod', companies: string[] = []) => {
    const id = await one('INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, application, environment]);
    if (companies.length) await serve(application, id, companies);
    return id;
  };
  const intf = async (name: string, source: string, target: string, hub?: string) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) VALUES ($1, $2, $2, $3, $4, 'operational', $5, 'active') RETURNING id`, [tenantId, name, source, target, hub ? 'via_middleware' : 'direct']);
    if (!hub) {
      const direct = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
        VALUES ($1, $2, 'direct', 'source', 'target', 'scheduled', 'etl_batch', 'json', 0) RETURNING id`, [tenantId, id]);
      return { id, direct, extract: '', load: '' };
    }
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, id, hub]);
    const legs: Array<{ id: string; leg_type: string }> = await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 0),
              ($1, $2, 'load', 'middleware', 'target', 'scheduled', 'etl_batch', 'json', 1) RETURNING id, leg_type`, [tenantId, id]);
    const leg = (type: string) => legs.find((row) => row.leg_type === type)!.id;
    return { id, direct: '', extract: leg('extract'), load: leg('load') };
  };
  /** A flow through the command, confirmed on its preview; each binding is `[leg, source, target, values]`. */
  const flow = async (interfaceId: string, environment: string, bindings: Array<[string, string, string, object?]>, extra: object = {}) => {
    const command = { operation: 'create_instance', interface_id: interfaceId, environment, ...extra,
      bindings: bindings.map(([interface_leg_id, source_instance_id, target_instance_id, values]) => ({ interface_leg_id, source_instance_id, target_instance_id, status: 'active', ...values })) };
    const path = await instances.apply(command, actor, { ...opts, fingerprint: (await instances.preview(command, actor, opts)).fingerprint });
    return { id: path!.id, bindings: path!.usages.map((usage) => usage.id) };
  };
  const share = async (command: object) => sharing.apply(command, actor, { ...opts, fingerprint: (await sharing.preview(command, actor, opts)).fingerprint });
  /** The flows of an interface: name, attachment, lifecycle, restriction, and their bindings `[leg type, source, target, environment]`. */
  const flowsOf = async (interfaceId: string) => runner.query(
    `SELECT p.name, p.environment, p.lifecycle,
            ARRAY(SELECT c.company_id::text FROM interface_instance_companies c WHERE c.tenant_id = p.tenant_id AND c.interface_instance_id = p.id ORDER BY 1) AS companies,
            ARRAY(SELECT concat_ws('|', l.leg_type, b.source_instance_id, b.target_instance_id, b.environment)
                    FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
                   WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id ORDER BY l.order_index) AS bindings
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = $2 ORDER BY p.name NULLS FIRST, p.environment`,
    [tenantId, interfaceId],
  );
  const bindingRows = (interfaceId: string) => runner.query(
    'SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [tenantId, interfaceId],
  );
  return { tenantId, manager, crud, opts, A, B, app, deploy, serve, intf, flow, share, flowsOf, bindingRows, one };
}

const cell = (leg: string, source: string, target: string, environment: string) => [leg, source, target, environment].join('|');

/** A shared leg and binding become private in the copy, with the definition's and the configuration's values; nothing shared is written. */
async function sharedBecomesPrivate() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-shared');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub'), broker = await s.app('Broker');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub), target = await s.deploy(lab);
    const prod = await s.flow(a.id, 'prod', [[a.extract, source, relay, { integration_tool_application_id: broker, source_endpoint: 'sftp://north' }], [a.load, relay, target]]);
    const promoted = await s.share({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [prod.bindings[0]] });
    const definition = promoted.creates.find((item) => item.table === 'interface_shared_legs')!.id;
    await s.share({ operation: 'update_shared_leg', shared_leg_id: definition, job_name: 'Nightly' });
    const shared = `SELECT (SELECT count(*) FROM interface_shared_legs WHERE tenant_id = $1)::int AS definitions,
      (SELECT count(*) FROM interface_shared_configs WHERE tenant_id = $1)::int AS configurations,
      (SELECT count(*) FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id IS NOT NULL)::int AS legs,
      (SELECT count(*) FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id IS NOT NULL)::int AS bindings`;
    const [sharedBefore] = await runner.query(shared, [s.tenantId]);
    assert.deepEqual(sharedBefore, { definitions: 1, configurations: 1, legs: 1, bindings: 1 });
    const sourceBefore = await s.bindingRows(a.id);
    const historyBefore = await runner.query('SELECT id FROM audit_log WHERE tenant_id = $1', [s.tenantId]);

    const copy = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true });
    assert.deepEqual(await runner.query(
      `SELECT leg_type, shared_leg_id, trigger_type, integration_pattern, data_format, job_name
         FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index`, [s.tenantId, copy.id],
    ), [
      { leg_type: 'extract', shared_leg_id: null, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json', job_name: 'Nightly' },
      { leg_type: 'load', shared_leg_id: null, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json', job_name: null },
    ], 'the definition\'s values, in a private leg');
    assert.deepEqual(await runner.query(
      `SELECT l.leg_type, b.shared_config_id, b.shared_leg_id, b.is_private, b.status, b.source_endpoint, b.integration_tool_application_id::text AS tool
         FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
        WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY l.order_index`, [s.tenantId, copy.id],
    ), [
      { leg_type: 'extract', shared_config_id: null, shared_leg_id: null, is_private: true, status: 'proposed', source_endpoint: null, tool: broker },
      { leg_type: 'load', shared_config_id: null, shared_leg_id: null, is_private: true, status: 'proposed', source_endpoint: null, tool: null },
    ], 'the configuration\'s tool in a private binding, environment-specific fields empty');
    assert.deepEqual(await s.flowsOf(copy.id), [{ name: null, environment: 'prod', lifecycle: 'active', companies: [],
      bindings: [cell('extract', source, relay, 'prod'), cell('load', relay, target, 'prod')] }]);
    assert.deepEqual((await runner.query(shared, [s.tenantId]))[0], sharedBefore, 'no shared row created or used');
    assert.deepEqual(await s.bindingRows(a.id), sourceBefore, 'the source keeps its usages');
    const history = await runner.query(
      'SELECT table_name, action, record_id::text AS record_id FROM audit_log WHERE tenant_id = $1 AND NOT (id = ANY($2::uuid[]))',
      [s.tenantId, historyBefore.map((row: { id: string }) => row.id)],
    );
    assert.deepEqual(history, [{ table_name: 'interfaces', action: 'create', record_id: copy.id }], 'the history of a duplicate is unchanged');

    // Another workspace neither reads nor receives anything.
    const interfaces = (tenantId: string) => runner.query('SELECT id FROM interfaces WHERE tenant_id = $1 ORDER BY id', [tenantId]);
    const held = await interfaces(s.tenantId);
    const other = await seedTenant(runner, 'copy-shared-other');
    await assert.rejects(() => s.crud.duplicate(a.id, other, null, { manager: s.manager, copyBindings: true }), (error: any) => error.getStatus() === 404);
    assert.deepEqual(await runner.query('SELECT id FROM interfaces WHERE tenant_id = $1', [other]), []);
    // Its context alone hides the source, even to a call that names the source's workspace.
    await assert.rejects(() => s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true }), (error: any) => error.getStatus() === 404);
    await assert.rejects(() => s.crud.previewDuplicate(a.id, { company_id: s.A }, s.opts), (error: any) => error.getStatus() === 404);
    await setCurrentTenant(runner, s.tenantId);
    assert.deepEqual(await interfaces(s.tenantId), held, 'nothing written in the source\'s workspace');
  });
}

/** Two flows of one attachment stay two; a flow's restriction follows only a copy that keeps the interface's companies; a selection limits a copy for a company. */
async function twoFlowsOfOneAttachment() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-flows');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub), target = await s.deploy(lab);
    await withMultipleProductions(runner, async () => {
      const north = await s.flow(a.id, 'prod', [[a.extract, source, relay], [a.load, relay, target]], { name: 'North', company_ids: [s.A] });
      const south = await s.flow(a.id, 'prod', [[a.extract, source, relay]], { name: 'South' });
      const both = [cell('extract', source, relay, 'prod'), cell('load', relay, target, 'prod')];

      const copy = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true });
      assert.deepEqual(await s.flowsOf(copy.id), [
        { name: 'North', environment: 'prod', lifecycle: 'active', companies: [s.A], bindings: both },
        { name: 'South', environment: 'prod', lifecycle: 'active', companies: [], bindings: [cell('extract', source, relay, 'prod')] },
      ], 'one copied flow per flow, cells distinct, the restriction kept');

      const plan = await s.crud.previewDuplicate(a.id, { company_id: s.A }, { manager: s.manager });
      assert.deepEqual(plan.interface_instances.map((p) => [p.id, p.name, p.selected, p.copied]), [[north.id, 'North', true, true], [south.id, 'South', true, true]]);
      const forA = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId: s.A });
      assert.deepEqual(await s.flowsOf(forA.id), [
        { name: 'North', environment: 'prod', lifecycle: 'active', companies: [], bindings: both },
        { name: 'South', environment: 'prod', lifecycle: 'active', companies: [], bindings: [cell('extract', source, relay, 'prod')] },
      ], 'a copy for a company drops the restriction of its flows');

      const selection = { company_id: s.A, interface_instance_ids: [south.id.toUpperCase()] };
      const limited = await s.crud.previewDuplicate(a.id, selection, { manager: s.manager });
      assert.deepEqual(limited.interface_instances.map((p) => [p.name, p.selected, p.copied]), [['North', false, false], ['South', true, true]]);
      assert.deepEqual(limited.bindings.filter((b) => b.interface_instance_id === north.id).map((b) => [b.copied, b.reason]), [[false, 'not_selected'], [false, 'not_selected']]);
      const southOnly = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId: s.A, interfaceInstanceIds: [south.id] });
      assert.deepEqual((await s.flowsOf(southOnly.id)).map((p: any) => p.name), ['South']);

      const count = async () => (await runner.query('SELECT count(*)::int AS n FROM interfaces WHERE tenant_id = $1', [s.tenantId]))[0].n;
      const before = await count();
      for (const wrong of [[], ['x'], 'nope', [a.id]]) {
        await assert.rejects(() => s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId: s.A, interfaceInstanceIds: wrong }),
          (error: any) => error.getResponse().code === 'INTERFACE_INSTANCE_SELECTION_INVALID');
      }
      assert.equal(await count(), before, 'nothing written on a refused selection');
    });
  });
}

/** A QA flow reading a production source: the source is looked for in production, the target in QA; a tie or an absence is shown, the binding left out, no empty flow. */
async function acrossEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-cross');
    const records = await s.app('Records'), lab = await s.app('Laboratory');
    const a = await s.intf('Results', records, lab);
    const sourceProd = await s.deploy(records, 'prod', [s.A]), targetQa = await s.deploy(lab, 'qa');
    await s.deploy(records, 'qa', [s.A]);
    await s.deploy(lab, 'prod', [s.A]);
    const qa = await s.flow(a.id, 'qa', [[a.direct, sourceProd, targetQa]]);
    const sourceBefore = await s.bindingRows(a.id);
    const crossed = [cell('direct', sourceProd, targetQa, 'qa')];

    const plain = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true });
    assert.deepEqual((await s.flowsOf(plain.id)).map((p: any) => p.bindings), [crossed], 'still across environments');
    const plan = await s.crud.previewDuplicate(a.id, { company_id: s.A }, { manager: s.manager });
    assert.deepEqual(plan.bindings.map((b) => [b.interface_instance_id, b.copied, b.source?.id, b.target?.id]), [[qa.id, true, sourceProd, targetQa]],
      'the source in production, the target in QA');
    const forA = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId: s.A });
    assert.notEqual(forA.id, a.id);
    assert.deepEqual((await s.flowsOf(forA.id)).map((p: any) => p.bindings), [crossed]);

    const twin = await s.deploy(records, 'prod', [s.A]);
    const tie = await s.crud.previewDuplicate(a.id, { company_id: s.A }, { manager: s.manager });
    assert.deepEqual(tie.bindings.map((b) => [b.copied, b.reason, b.side, b.candidates.map((d) => d.id).sort()]),
      [[false, 'tie', 'source', [sourceProd, twin].sort()]], 'the production candidates, never the QA deployment');
    assert.deepEqual(tie.interface_instances.map((p) => [p.id, p.copied]), [[qa.id, false]]);
    const tied = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId: s.A });
    assert.deepEqual(await s.flowsOf(tied.id), [], 'no empty flow');

    await s.serve(records, sourceProd, [s.B]);
    await s.serve(records, twin, [s.B]);
    const none = await s.crud.previewDuplicate(a.id, { company_id: s.A }, { manager: s.manager });
    assert.deepEqual(none.bindings.map((b) => [b.copied, b.reason, b.side, b.candidates]), [[false, 'no_deployment', 'source', []]],
      'no substitution by the QA deployment of the company');
    const absent = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId: s.A });
    assert.deepEqual(await s.flowsOf(absent.id), []);
    assert.deepEqual(await s.bindingRows(a.id), sourceBefore, 'no usage of the source moves to a copy');
  });
}

/** The statements of a duplicate do not grow with the number of flows. */
async function statementsPerFlow() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-count');
    const records = await s.app('Records'), lab = await s.app('Laboratory');
    const source = await s.deploy(records), target = await s.deploy(lab);
    await withMultipleProductions(runner, async () => {
      const statements = async (flows: number) => {
        const a = await s.intf(`Results ${flows}`, records, lab);
        for (let i = 0; i < flows; i++) await s.flow(a.id, 'prod', [[a.direct, source, target]], { name: `Flow ${i}` });
        const original = runner.query.bind(runner);
        let n = 0;
        const counted: Array<[string, (opts: object) => Promise<unknown>]> = [
          ['copy', (opts) => s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, ...opts })],
          ['for a company', (opts) => s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId: s.A, ...opts })],
        ];
        const out: Record<string, number> = {};
        for (const [name, run] of counted) {
          n = 0;
          runner.query = ((...args: Parameters<QueryRunner['query']>) => { n++; return original(...args); }) as QueryRunner['query'];
          try { await run({}); } finally { runner.query = original; }
          assert.ok(n > 10, 'the statements are counted');
          out[name] = n;
        }
        const [{ copies }] = await runner.query(
          `SELECT count(*)::int AS copies FROM interface_instances p JOIN interfaces i ON i.tenant_id = p.tenant_id AND i.id = p.interface_id
            WHERE p.tenant_id = $1 AND i.name LIKE $2`, [s.tenantId, `Results ${flows} - %`],
        );
        assert.equal(copies, 2 * flows);
        return out;
      };
      assert.deepEqual(await statements(30), await statements(1));
    });
  });
}

/** The route of `seedRoute` (Source → Hub → Target) in the workspace of `s`, its bindings written by today's binding route. */
async function todayRoute(runner: QueryRunner, s: Awaited<ReturnType<typeof setup>>) {
  const route = await seedRoute(runner, s.tenantId);
  const { bindings } = services(s.manager);
  const [apps] = await runner.query(
    `SELECT i.source_application_id::text AS source, d.application_id::text AS hub
       FROM interfaces i JOIN app_instances d ON d.tenant_id = i.tenant_id AND d.id = $3 WHERE i.tenant_id = $1 AND i.id = $2`,
    [s.tenantId, route.id, route.load.source_instance_id]);
  const legacy = (ends: object, values: object = {}) =>
    bindings.create(route.id, { ...ends, ...values }, s.tenantId, null, { manager: s.manager });
  /** Armor becomes a company of the source application, for a copy for Armor. */
  const holdA = () => runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [s.tenantId, apps.source, s.A]);
  return { route, hub: apps.hub as string, legacy, holdA };
}

/** Today's shape (one flow per attachment, nothing shared): the legs, flows and bindings a duplicate wrote before, column by column, with or without a company. */
async function todayShape() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-today');
    const { route, hub, legacy, holdA } = await todayRoute(runner, s);
    await legacy(route.extract, { env_notes: 'Prod notes', integration_tool_application_id: hub, source_endpoint: 'sftp://north' });
    await legacy(route.load, { monitoring_url: 'https://watch' });
    await legacy(route.qaLoad);
    await holdA();
    const legs = (id: string) => runner.query(
      `SELECT leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, job_name, order_index, shared_leg_id
         FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index`, [s.tenantId, id]);
    const rows = async (id: string) => (await runner.query(
      `SELECT b.*, l.leg_type, p.name AS flow_name, p.environment AS flow_environment, p.lifecycle AS flow_lifecycle,
              (SELECT count(*) FROM interface_instance_companies c WHERE c.tenant_id = p.tenant_id AND c.interface_instance_id = p.id)::int AS flow_companies
         FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
         JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
        WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY b.environment, l.order_index`, [s.tenantId, id],
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    )).map(({ id: _id, interface_id: _i, interface_instance_id: _p, interface_leg_id: _l, created_at: _c, updated_at: _u, ...row }: any) => row);
    const flowCount = async (id: string) => (await runner.query(
      'SELECT count(*)::int AS n FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2', [s.tenantId, id]))[0].n;
    // What the duplicate wrote before: the source's bindings, proposed, environment-specific fields empty, one flow per attachment.
    const expected = (await rows(route.id)).map((row: object) => ({
      ...row, status: 'proposed', source_endpoint: null, target_endpoint: null, trigger_details: null, env_job_name: null,
      authentication_mode: null, monitoring_url: null, env_notes: null, flow_name: null, flow_lifecycle: 'deprecated', flow_companies: 0,
    }));
    for (const companyId of [undefined, s.A]) {
      const label = companyId ? 'for a company' : 'plain';
      const before = await runner.query('SELECT id FROM audit_log WHERE tenant_id = $1', [s.tenantId]);
      const copy = await s.crud.duplicate(route.id, s.tenantId, null, { manager: s.manager, copyBindings: true, companyId });
      assert.deepEqual(await legs(copy.id), await legs(route.id), label);
      assert.deepEqual(await rows(copy.id), expected, label);
      assert.equal(await flowCount(copy.id), 2, label);
      assert.deepEqual(await runner.query(
        'SELECT table_name, action, record_id::text AS record_id FROM audit_log WHERE tenant_id = $1 AND NOT (id = ANY($2::uuid[]))',
        [s.tenantId, before.map((row: { id: string }) => row.id)],
      ), [{ table_name: 'interfaces', action: 'create', record_id: copy.id }], label);
    }
  });
}

/** Bindings an earlier writer left without a flow: preview and copy agree, and a plain duplicate writes the rows of before. */
async function bindingsWithoutFlow() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-no-flow');
    const { route, legacy, holdA } = await todayRoute(runner, s);
    await legacy(route.extract);
    await legacy(route.load);
    await holdA();
    const [{ id: flow }] = await runner.query('SELECT id::text AS id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2', [s.tenantId, route.id]);
    await runner.query('UPDATE interface_bindings SET interface_instance_id = NULL WHERE tenant_id = $1 AND interface_id = $2', [s.tenantId, route.id]);
    const plain = [{ name: null, environment: 'prod', lifecycle: 'deprecated', companies: [], bindings: [
      cell('extract', route.extract.source_instance_id, route.extract.target_instance_id, 'prod'),
      cell('load', route.load.source_instance_id, route.load.target_instance_id, 'prod')] }];
    const copied = async (extra: object) =>
      s.flowsOf((await s.crud.duplicate(route.id, s.tenantId, null, { manager: s.manager, copyBindings: true, ...extra })).id);
    const preview = async (extra: object = {}) => {
      const plan = await s.crud.previewDuplicate(route.id, { company_id: s.A, ...extra }, s.opts);
      return [plan.interface_instances.map((p) => [p.id, p.selected, p.copied]), plan.bindings.map((b) => [b.interface_instance_id, b.copied, b.reason])];
    };

    // The single flow of the attachment, all flows or that one selected.
    for (const selection of [undefined, [flow]]) {
      assert.deepEqual(await preview({ interface_instance_ids: selection }), [[[flow, true, true]], [[flow, true, null], [flow, true, null]]]);
      assert.deepEqual(await copied({ companyId: s.A, interfaceInstanceIds: selection }), plain);
    }
    assert.deepEqual(await copied({}), plain, 'a plain duplicate');

    // An attachment without a flow: the preview names none, the copy writes one for the attachment.
    await runner.query('DELETE FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2', [s.tenantId, route.id]);
    assert.deepEqual(await preview(), [[], [[null, true, null], [null, true, null]]]);
    assert.deepEqual(await copied({ companyId: s.A }), plain);
    assert.deepEqual(await copied({}), plain, 'a plain duplicate');
  });
}

/** A plain duplicate keeps the companies of a flow that the copy keeps; a flow left with none is not copied, nor its bindings. */
async function flowRestrictionNarrowed() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-narrowed');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub), target = await s.deploy(lab);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) SELECT $1, $2, unnest($3::uuid[])', [s.tenantId, a.id, [s.A, s.B]]);
    await withMultipleProductions(runner, async () => {
      await s.flow(a.id, 'prod', [[a.extract, source, relay], [a.load, relay, target]], { name: 'North', company_ids: [s.A, s.B] });
      await s.flow(a.id, 'prod', [[a.extract, source, relay]], { name: 'South', company_ids: [s.B] });
      // Bretagne leaves both applications of the interface: the copy keeps Armor alone.
      await runner.query('DELETE FROM application_companies WHERE tenant_id = $1 AND company_id = $2 AND application_id = ANY($3::uuid[])', [s.tenantId, s.B, [records, lab]]);
      const copy = await s.crud.duplicate(a.id, s.tenantId, null, { manager: s.manager, copyBindings: true });
      assert.deepEqual((await runner.query('SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2',
        [s.tenantId, copy.id])).map((row: { id: string }) => row.id), [s.A]);
      assert.deepEqual(await s.flowsOf(copy.id), [{ name: 'North', environment: 'prod', lifecycle: 'active', companies: [s.A],
        bindings: [cell('extract', source, relay, 'prod'), cell('load', relay, target, 'prod')] }], 'South would serve no company of the copy');
      assert.equal((await s.bindingRows(copy.id)).length, 2, 'nor are its bindings copied');
    });
  });
}

/** Naming every instance is not the copy without a selection: a binding without an instance is left out. */
async function everyInstanceNamed() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'copy-every-named');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub), target = await s.deploy(lab);
    const qsource = await s.deploy(records, 'qa'), qrelay = await s.deploy(hub, 'qa'), qtarget = await s.deploy(lab, 'qa');
    const north = await s.flow(a.id, 'prod', [[a.extract, source, relay], [a.load, relay, target]], { name: 'North' });
    const qa = await s.flow(a.id, 'qa', [[a.extract, qsource, qrelay], [a.load, qrelay, qtarget]]);
    // The QA bindings as an earlier writer left them: without an instance.
    await runner.query('UPDATE interface_bindings SET interface_instance_id = NULL WHERE tenant_id = $1 AND interface_instance_id = $2', [s.tenantId, qa.id]);
    await runner.query('DELETE FROM interface_instances WHERE tenant_id = $1 AND id = $2', [s.tenantId, qa.id]);
    const outcome = async (extra: object) => (await s.crud.previewDuplicate(a.id, { company_id: s.A, ...extra }, s.opts)).bindings
      .map((entry) => [entry.environment, entry.copied, entry.reason]);
    const written = async (extra: object) => (await s.flowsOf((await s.crud.duplicate(a.id, s.tenantId, null,
      { manager: s.manager, copyBindings: true, companyId: s.A, ...extra })).id)).map((p: any) => [p.environment, p.bindings.length]);
    for (const selection of [undefined, null]) {
      assert.deepEqual(await outcome({ interface_instance_ids: selection }), [['prod', true, null], ['prod', true, null], ['qa', true, null], ['qa', true, null]]);
      assert.deepEqual(await written({ interfaceInstanceIds: selection }), [['qa', 2], ['prod', 2]], 'no selection: every binding');
    }
    assert.deepEqual(await outcome({ interface_instance_ids: [north.id] }),
      [['prod', true, null], ['prod', true, null], ['qa', false, 'not_selected'], ['qa', false, 'not_selected']]);
    assert.deepEqual(await written({ interfaceInstanceIds: [north.id] }), [['prod', 2]], 'every instance named: the bindings without one stay out');
  });
}

/** The two copy routes pass `interface_instance_ids` while the model is open and ignore it while it is closed. */
async function routeSelection() {
  await inRolledBackTransaction(async (runner) => {
    // Another workspace with a flow of its own, then this one (made current by its setup).
    const elsewhere = await setup(runner, 'copy-route-other');
    const farApp = await elsewhere.app('Far'), farLab = await elsewhere.app('Far lab');
    const far = await elsewhere.intf('Far', farApp, farLab);
    const farFlow = await elsewhere.flow(far.id, 'prod', [[far.direct, await elsewhere.deploy(farApp), await elsewhere.deploy(farLab)]]);
    const s = await setup(runner, 'copy-route');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const b = await s.intf('Returns', records, lab);
    const source = await s.deploy(records), relay = await s.deploy(hub), target = await s.deploy(lab);
    const ctrl = new InterfacesController(new InterfacesService(null as any, s.crud, null as any, null as any), null as any, null as any, null as any, null as any);
    const ctx = { tenantId: s.tenantId, userId: null, manager: s.manager } as any;
    const model = async <T>(open: boolean, run: () => Promise<T>) => {
      const before = Features.INTERFACE_TARGET_MODEL;
      Features.INTERFACE_TARGET_MODEL = open;
      try { return await run(); } finally { Features.INTERFACE_TARGET_MODEL = before; }
    };
    const count = async () => (await runner.query('SELECT count(*)::int AS n FROM interfaces WHERE tenant_id = $1', [s.tenantId]))[0].n;
    const refused = (field: string | undefined) => (error: any) => error.getResponse().code === 'INTERFACE_INSTANCE_SELECTION_INVALID'
      && error.getResponse().params?.field === field;
    await withMultipleProductions(runner, async () => {
      const north = await s.flow(a.id, 'prod', [[a.extract, source, relay], [a.load, relay, target]], { name: 'North' });
      const south = await s.flow(a.id, 'prod', [[a.extract, source, relay]], { name: 'South' });
      const otherFlow = await s.flow(b.id, 'prod', [[b.direct, source, target]]);
      const selection = { company_id: s.A, interface_instance_ids: [south.id] };

      await model(true, async () => {
        const plan = await ctrl.previewDuplicate(a.id, selection, ctx);
        assert.deepEqual(plan.interface_instances.map((p) => [p.name, p.selected, p.copied]), [['North', false, false], ['South', true, true]]);
        const copy = await ctrl.duplicate(a.id, { copyBindings: true, ...selection }, ctx);
        const shown = plan.bindings.filter((entry) => entry.copied).map((entry) => cell(entry.leg_type, entry.source!.id, entry.target!.id, entry.environment));
        assert.deepEqual((await s.flowsOf(copy.id)).map((p: any) => [p.name, p.bindings]), [['South', shown]], 'the copy writes what its preview showed');
        assert.equal(plan.bindings.find((entry) => entry.copied)?.interface_leg_id, a.extract, 'each binding names its leg');

        const whole = await ctrl.previewDuplicate(a.id, { company_id: s.A }, ctx);
        assert.deepEqual(whole, await s.crud.previewDuplicate(a.id, { company_id: s.A }, s.opts), 'without the field, the plan of before');
        assert.ok(whole.interface_instances.every((p) => p.selected && p.copied));

        const before = await count();
        for (const wrong of [[], [otherFlow.id], [farFlow.id]]) {
          await assert.rejects(() => ctrl.previewDuplicate(a.id, { company_id: s.A, interface_instance_ids: wrong }, ctx), refused('interface_instance_ids'));
          await assert.rejects(() => ctrl.duplicate(a.id, { copyBindings: true, company_id: s.A, interface_instance_ids: wrong }, ctx), refused('interface_instance_ids'));
        }
        for (const body of [{ copyBindings: true, interface_instance_ids: [south.id] }, { copyBindings: false, ...selection }]) {
          await assert.rejects(() => ctrl.duplicate(a.id, body, ctx), refused('interface_instance_ids'), 'a selection only limits a copy of the bindings for a company');
        }
        assert.equal(await count(), before, 'nothing written on a refused selection');
      });

      await model(false, async () => {
        const plan = await ctrl.previewDuplicate(a.id, selection, ctx);
        assert.ok(plan.interface_instances.every((p) => p.selected), 'closed: the selection is ignored');
        const copy = await ctrl.duplicate(a.id, { copyBindings: true, company_id: s.A, interface_instance_ids: [] }, ctx);
        assert.deepEqual((await s.flowsOf(copy.id)).map((p: any) => p.name), ['North', 'South']);
        await ctrl.duplicate(a.id, { copyBindings: true, interface_instance_ids: [north.id] }, ctx);
      });
    });
  });
}

void runSpecs('interface-copy-shapes', [
  ['a shared leg and binding become private', sharedBecomesPrivate],
  ['two flows of one attachment', twoFlowsOfOneAttachment],
  ['a binding across environments', acrossEnvironments],
  ['statements per flow', statementsPerFlow],
  ['today: the rows and values of before', todayShape],
  ['bindings without a flow: preview and copy agree', bindingsWithoutFlow],
  ['a flow restriction follows the companies of the copy', flowRestrictionNarrowed],
  ['the copy routes and the selection of instances', routeSelection],
  ['every instance named is not the copy without a selection', everyInstanceNamed],
]);
