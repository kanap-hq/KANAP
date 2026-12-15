import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { withMultipleProductions } from '../../interfaces/__tests__/interface-usage-reference';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfaceBindingsManagementService } from '../../interfaces/services/interface-bindings.service';
import { InterfacesCrudService } from '../../interfaces/services/interfaces-crud.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../application.entity';
import {
  INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE,
  INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE,
  type DeploymentDeletionContents,
} from '../application-company-removal';
import { ApplicationsOwnersService } from '../services/applications-owners.service';

/**
 * The guided removal of a company and the restrictions of interface instances
 * (`application-company-removal.ts`): a company that leaves an interface's companies leaves the
 * restriction of its instances (never emptied, never widened), rule I3 is measured on what each
 * restriction keeps, an instance goes only when its last binding goes, a binding on a shared
 * configuration is detached as a private one, and the links of the bindings deleted are recorded with
 * their connections' risk mode. Companies Armor (A) and Breizh (B).
 */

type World = Awaited<ReturnType<typeof seedWorld>>;

async function seedWorld(runner: QueryRunner, tenantId: string) {
  const manager = runner.manager;
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const repos = [
    manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg), manager.getRepository(InterfaceMiddlewareApplication),
    manager.getRepository(Application), manager.getRepository(InterfaceBinding), settings,
  ] as const;
  const crud = new InterfacesCrudService(...repos, audit, { deleteForEntity: async () => {} } as any, {} as any, {} as any);
  const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
  const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Quimper') RETURNING id`, [tenantId, name]);
  const A = await company('Armor');
  const B = await company('Breizh');
  const app = async (name: string, companies: string[]) => {
    const id = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
    for (const companyId of companies) await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
    return id;
  };
  const deployment = async (appId: string, companies: string[], name: string | null = null, environment = 'prod') => {
    const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, appId, environment, name]);
    for (const companyId of companies) {
      await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, appId, id, companyId]);
    }
    return id;
  };
  const intf = async (name: string, source: string, target: string, restriction: string[] = []) => {
    const id = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active') RETURNING id`,
      [tenantId, name, source, target],
    );
    for (const companyId of restriction) await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
    const leg = await one(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [tenantId, id]);
    return { id, leg };
  };
  /** An instance of `on` with its restriction and one binding `source` → `target` on its leg. */
  const flow = async (on: { id: string; leg: string }, restriction: string[], source: string, target: string, name: string | null = null, environment = 'prod') => {
    const id = await one(`INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [tenantId, on.id, environment, name]);
    for (const companyId of restriction) await runner.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
    const binding = await one(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [tenantId, on.id, id, on.leg, environment, source, target]);
    return { id, binding };
  };
  const connection = (reference: string, riskMode: string, bindings: string[]) => one(
    `WITH c AS (INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode) VALUES ($1, $2, $2, 'server_to_server', $3) RETURNING id),
          l AS (INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) SELECT $1, unnest($4::uuid[]), id FROM c)
     SELECT id FROM c`, [tenantId, reference, riskMode, bindings]);
  const user = async (role: string, levels: Array<[string, string]>) => {
    const roleId = await one(
      `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at) VALUES ($1, $2, $2, false, false, now(), now()) RETURNING id`,
      [tenantId, role],
    );
    for (const [resource, level] of levels) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
    }
    return one(
      `INSERT INTO users (tenant_id, first_name, last_name, email, role_id, mfa_enabled, status, created_at, updated_at)
       VALUES ($1, $2, 'Test', $3, $4, false, 'enabled', now(), now()) RETURNING id`,
      [tenantId, role, `${role.toLowerCase().replace(/\W/g, '')}-${tenantId.slice(0, 8)}@example.com`, roleId],
    );
  };
  const admin = await user('Administrator', []);
  return {
    runner, tenantId, A, B, admin, app, deployment, intf, flow, connection, user, one,
    owners: new ApplicationsOwnersService(manager.getRepository(Application), audit, crud as any),
    instances: new AppInstancesService(null as any, null as any, null as any, null as any, audit, settings),
    restrictions: new InterfaceBindingsManagementService(...repos, audit),
    commands: new InterfaceInstanceCommandsService(settings),
  };
}

async function inWorld(fn: (w: World) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => fn(await seedWorld(runner, await seedTenant(runner, 'removal-instances'))));
}

const m = (w: World) => ({ manager: w.runner.manager });
const opts = (w: World) => ({ manager: w.runner.manager, tenantId: w.tenantId });
const codeOf = (error: any) => error?.getResponse?.()?.code;
const refused = (w: World, work: () => Promise<unknown>, status: number, code: string, message: string) =>
  assert.rejects(() => underSavepoint(w.runner, work), (error: any) => error?.getStatus?.() === status && codeOf(error) === code, message);
/** A refusal with its status, code and message (and its `params` when given); nothing kept of the attempt. */
const refusedWith = (w: World, work: () => Promise<unknown>, status: number, code: string, message: string, params?: unknown) =>
  assert.rejects(() => underSavepoint(w.runner, work), (error: any) => {
    const body = error?.getResponse?.();
    assert.deepEqual([error?.getStatus?.(), body?.code, body?.message], [status, code, message]);
    if (params) assert.deepEqual(body.params, params);
    return true;
  });
/** The administrator as the commands of an interface instance read their author. */
const actor = (w: World) => ({ tenantId: w.tenantId, userId: w.admin, permissions: { applications: 'admin' as const }, isAdmin: true });
const ids = async (w: World, sql: string, params: unknown[] = []) => (await w.runner.query(sql, [w.tenantId, ...params])).map((row: { id: string }) => row.id).sort();
const restrictionOf = (w: World, instance: string) =>
  ids(w, `SELECT company_id::text AS id FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2`, [instance]);
const interfaceRestrictionOf = (w: World, intf: string) =>
  ids(w, `SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2`, [intf]);
const instancesOf = (w: World, intf: string) => ids(w, `SELECT id::text AS id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2`, [intf]);
const bindingsOf = (w: World, intf: string) => ids(w, `SELECT id::text AS id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2`, [intf]);
const auditOf = async (w: World) => (await w.runner.query(
  `SELECT table_name, action, record_id::text AS record_id, before_json, after_json, source, source_ref FROM audit_log WHERE tenant_id = $1 ORDER BY table_name, action, record_id`,
  [w.tenantId])) as Array<{ table_name: string; action: string; record_id: string; before_json: any; after_json: any; source: string; source_ref: string }>;

/**
 * The five rows of the rule for each instance, with a restriction narrowed from A and B to A by the
 * restriction of its interface: A → B breaks on the target (row 3, its instance goes with its last
 * binding), A → shared stays (row 2), source at A and target at B stays (row 5); a restriction that
 * keeps a company loses the other one, recorded on the instance.
 */
async function testFiveRowsWithAnInstanceRestriction() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const Z = await w.app('Zephyr', [w.A]);
    const V = await w.app('Vannes', [w.B]);
    const xA = await w.deployment(X, [w.A]);
    const yB = await w.deployment(Y, [w.B]);
    const yShared = await w.deployment(Y, [], 'Group');
    const zA = await w.deployment(Z, [w.A]);
    const vB = await w.deployment(V, [w.B]);
    const I1 = await w.intf('Both at A and B', X, Y);
    const I2 = await w.intf('Source A, target B', Z, V);
    await withMultipleProductions(w.runner, async () => {
      const toB = await w.flow(I1, [w.A, w.B], xA, yB, 'To B');
      const toGroup = await w.flow(I1, [w.A, w.B], xA, yShared, 'To group');
      const crossing = await w.flow(I2, [w.A, w.B], zA, vB);

      const { removal } = await w.restrictions.previewCompanies(I1.id, [w.A], w.admin, m(w));
      assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id, item.binding?.side, item.companies.map((c) => c.name)]), [
        ['binding', 'delete', toB.binding, 'target', ['Armor']],
        ['interface_instance', 'remove_companies', toGroup.id, undefined, ['Breizh']],
      ], 'A → B breaks on the target; A → shared keeps its binding and loses Breizh; the instance left without binding is no item');
      assert.deepEqual(removal.items[1].interface_instance, { interface_id: I1.id, environment: 'prod', name: 'To group', kept: [{ id: w.A, name: 'Armor' }] },
        'named by its interface, its attachment and its own name, with what its restriction keeps');
      assert.deepEqual(removal.effects.unbound_steps, [], 'the step stays bound in production by the other instance');
      assert.deepEqual(removal.blockers, []);
      await refused(w, () => w.restrictions.bulkReplaceCompanies(I1.id, [w.A], w.admin, m(w)), 409, 'INTERFACE_COMPANY_REMOVAL_HAS_EFFECTS', 'without the preview');
      await w.restrictions.bulkReplaceCompanies(I1.id, [w.A], w.admin, { ...m(w), removalFingerprint: removal.fingerprint });
      assert.deepEqual(await instancesOf(w, I1.id), [toGroup.id], 'only the instance left without binding goes');
      assert.deepEqual(await bindingsOf(w, I1.id), [toGroup.binding]);
      assert.deepEqual(await restrictionOf(w, toGroup.id), [w.A], 'narrowed, never emptied');

      const crossed = await w.restrictions.previewCompanies(I2.id, [w.A], w.admin, m(w));
      assert.deepEqual(crossed.removal.items.map((item) => [item.type, item.id, item.companies.map((c) => c.name)]), [['interface_instance', crossing.id, ['Breizh']]],
        'Vannes holds no company of A: its side is free, the binding stays');
      assert.deepEqual(crossed.removal.items[0].interface_instance, { interface_id: I2.id, environment: 'prod', name: null, kept: [{ id: w.A, name: 'Armor' }] }, 'an instance without a name');
      await w.restrictions.bulkReplaceCompanies(I2.id, [w.A], w.admin, { ...m(w), removalFingerprint: crossed.removal.fingerprint });
      assert.deepEqual([await bindingsOf(w, I2.id), await restrictionOf(w, crossing.id)], [[crossing.binding], [w.A]]);

      const audit = await auditOf(w);
      const instances = audit.filter((row) => row.table_name === 'interface_instances');
      assert.deepEqual(instances.map((row) => [row.action, row.record_id]).sort(),
        [['delete', toB.id], ['update', crossing.id], ['update', toGroup.id]].sort(), 'one entry per instance');
      const update = instances.find((row) => row.record_id === toGroup.id)!;
      assert.deepEqual([update.before_json.company_ids, update.after_json.company_ids, update.after_json.name], [[w.A, w.B].sort(), [w.A], 'To group']);
      assert.ok(audit.every((row) => row.source === 'company_removal'), 'under the removal');
      const first = audit.filter((row) => [I1.id, toB.id, toB.binding, toGroup.id].includes(row.record_id));
      assert.deepEqual([first.length, new Set(first.map((row) => row.source_ref)).size], [4, 1], 'one reference for the first removal');
    });
  });
}

/** A restriction that would lose its last company blocks the removal: nothing written, nothing widened. */
async function testLastCompanyBlocks() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const I = await w.intf('Feed', X, Y);
    const atB = await w.flow(I, [w.B], await w.deployment(X, []), await w.deployment(Y, []));
    const body = { company_ids: [w.A] };
    const { removal } = await w.owners.previewCompaniesAndDepartments(Y, body, w.admin, m(w));
    assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id]), [['interface_instance', 'remove_companies', atB.id]]);
    assert.deepEqual(removal.items[0].interface_instance?.kept, [], 'it would keep none of its interface\'s companies');
    assert.deepEqual(removal.blockers, [{ code: 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED', resource: null, level: null, item_ids: [atB.id] }],
      'named by the instance alone');
    await refused(w, () => w.owners.replaceCompaniesAndDepartments(Y, body, w.admin, m(w)), 409, 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', 'without the preview');
    await refused(w, () => w.owners.replaceCompaniesAndDepartments(Y, { ...body, removal_fingerprint: removal.fingerprint }, w.admin, m(w)),
      409, 'APPLICATION_COMPANY_REMOVAL_BLOCKED', 'with it');
    assert.deepEqual(await restrictionOf(w, atB.id), [w.B], 'not widened');
    assert.deepEqual(await ids(w, `SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2`, [Y]), [w.A, w.B].sort());
    assert.deepEqual(await auditOf(w), [], 'nothing written');
  });
}

/**
 * Two instances of the same attachment: the removal deletes the deployment of one of them, which goes
 * with its last binding; the other one, its restriction and the connection both use stay.
 */
async function testOnlyTheEmptiedInstanceGoes() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const xA = await w.deployment(X, [w.A]);
    const xB = await w.deployment(X, [w.B]);
    const yShared = await w.deployment(Y, []);
    const I = await w.intf('Feed', X, Y);
    await withMultipleProductions(w.runner, async () => {
      const north = await w.flow(I, [w.A], xA, yShared, 'North');
      const south = await w.flow(I, [], xB, yShared, 'South');
      const shared = await w.connection('CON-1', 'derived', [north.binding, south.binding]);
      const own = await w.connection('CON-2', 'derived', [south.binding]);
      const body = { company_ids: [w.A] };
      const { removal } = await w.owners.previewCompaniesAndDepartments(X, body, w.admin, m(w));
      assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id]), [['deployment', 'delete', xB]]);
      assert.deepEqual(removal.items[0].contents as DeploymentDeletionContents, { server_assignments: 0, bindings: 1, connection_links: 2 });
      assert.deepEqual(removal.effects.unbound_steps, [], 'production keeps the step through North');
      assert.deepEqual(removal.effects.unlinked_connections.map((c) => c.reference), ['CON-2'], 'the connection that loses its last usage');
      assert.deepEqual(removal.blockers, []);
      await w.owners.replaceCompaniesAndDepartments(X, { ...body, removal_fingerprint: removal.fingerprint }, w.admin, m(w));

      assert.deepEqual([await instancesOf(w, I.id), await bindingsOf(w, I.id), await restrictionOf(w, north.id)], [[north.id], [north.binding], [w.A]]);
      const modes = await w.runner.query(`SELECT id::text AS id, risk_mode FROM connections WHERE tenant_id = $1 ORDER BY connection_reference`, [w.tenantId]);
      assert.deepEqual(modes.map((row: { id: string; risk_mode: string }) => [row.id, row.risk_mode]), [[shared, 'derived'], [own, 'manual']],
        'the connection still used keeps its mode; the other one is manual again');
      const audit = await auditOf(w);
      assert.deepEqual(audit.map((row) => `${row.table_name}:${row.action}`), [
        'app_instances:delete', 'application_companies:update', 'connections:update',
        'interface_bindings:delete', 'interface_connection_links:delete', 'interface_connection_links:delete', 'interface_instances:delete',
      ], 'the instance removed once, each link and the connection changed recorded');
      assert.equal(audit.find((row) => row.table_name === 'interface_instances')?.record_id, south.id);
      assert.ok(audit.every((row) => row.source === 'company_removal' && row.source_ref === audit[0].source_ref), 'one operation');
    });
  });
}

/** The statement that names the instances of a thread, spied on: its calls and their parameters. */
const NAMES_SQL = 'FROM interface_instances WHERE tenant_id = $1 AND id = ANY';
async function spyNames<T>(w: World, work: () => Promise<T>): Promise<{ result: T; calls: unknown[][] }> {
  const runner = w.runner as any;
  const original = runner.query.bind(runner);
  const calls: unknown[][] = [];
  runner.query = (sql: string, params: unknown[], ...rest: unknown[]) => {
    if (typeof sql === 'string' && sql.includes(NAMES_SQL)) calls.push(params);
    return original(sql, params, ...rest);
  };
  try {
    return { result: await work(), calls };
  } finally {
    runner.query = original;
  }
}

/**
 * Three instances of the same attachment lose their binding with the deployment xB: each leaves its
 * step, named by the instance (the one without a name by the deployments at the ends of its route), in
 * the same order from the three entry points; the step of an interface with one instance there is not
 * named. The names are read in the plan's tenant only, another tenant holding an instance as well.
 */
async function testStepsNamedByTheirInstance() {
  await inRolledBackTransaction(async (runner) => {
    const other = await seedWorld(runner, await seedTenant(runner, 'removal-instances-other'));
    const [otherX, otherY] = [await other.app('Xerus', [other.A, other.B]), await other.app('Yole', [other.A, other.B])];
    await other.flow(await other.intf('Feed', otherX, otherY), [], await other.deployment(otherX, []), await other.deployment(otherY, []), 'North');
    const w = await seedWorld(runner, await seedTenant(runner, 'removal-instances'));
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const xB = await w.deployment(X, [w.B]);
    const yShared = await w.deployment(Y, []);
    const yLab = await w.deployment(Y, [], 'Lab');
    const I = await w.intf('Feed', X, Y);
    const J = await w.intf('Return', X, Y);
    await withMultipleProductions(w.runner, async () => {
      const north = await w.flow(I, [], xB, yShared, 'North');
      const south = await w.flow(I, [], xB, yShared, 'South');
      const unnamed = await w.flow(I, [], xB, yLab);
      const alone = await w.flow(J, [], xB, yShared, 'Alone');
      const stepsOf = (removal: { effects: { unbound_steps: Array<Record<string, any>> } }) => removal.effects.unbound_steps.map((step) => [
        step.name, step.interface_instance_id, 'interface_instance_name' in step ? step.interface_instance_name : '-',
        step.interface_instance_path ? `${step.interface_instance_path.source.id} > ${step.interface_instance_path.target.id}` : '-',
      ]);
      const feed = [['Feed', unnamed.id, null, `${xB} > ${yLab}`], ['Feed', north.id, 'North', '-'], ['Feed', south.id, 'South', '-']];
      const body = { company_ids: [w.A] };
      const fromApplication = await spyNames(w, () => w.owners.previewCompaniesAndDepartments(X, body, w.admin, m(w)));
      const fromDeployment = await spyNames(w, () => w.instances.previewUpdate(xB, { company_ids: [] }, w.admin, opts(w)));
      const fromRestriction = await spyNames(w, () => w.restrictions.previewCompanies(I.id, [w.A], w.admin, m(w)));
      assert.deepEqual(stepsOf(fromApplication.result.removal), [...feed, ['Return', alone.id, '-', '-']], 'from the application: in a stable order');
      assert.deepEqual(stepsOf(fromDeployment.result.removal), [...feed, ['Return', alone.id, '-', '-']], 'from the deployment');
      assert.deepEqual(stepsOf(fromRestriction.result.removal), feed, 'from the restriction of the interface');
      for (const { calls } of [fromApplication, fromDeployment, fromRestriction]) {
        assert.deepEqual(calls.map((params) => [params[0], [...(params[1] as string[])].sort()]), [[w.tenantId, [north.id, south.id, unnamed.id].sort()]],
          'one statement, in the plan\'s tenant, for the instances of the attachment with several');
      }
      const { removal } = fromApplication.result;
      await w.owners.replaceCompaniesAndDepartments(X, { ...body, removal_fingerprint: removal.fingerprint }, w.admin, m(w));
      assert.deepEqual(await bindingsOf(w, I.id), [], 'the thread ran with its fingerprint');
    });
  });
}

/** A plan of today (one instance per attachment, no restriction): its steps name no instance, and the names are never read. */
async function testTodayNamesNothing() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const xB = await w.deployment(X, [w.B]);
    const feed = await w.flow(await w.intf('Feed', X, Y), [], xB, await w.deployment(Y, []), 'North');
    const { result, calls } = await spyNames(w, () => w.owners.previewCompaniesAndDepartments(X, { company_ids: [w.A] }, w.admin, m(w)));
    assert.deepEqual(result.removal.effects.unbound_steps.map((step) => [step.interface_instance_id, Object.keys(step).sort().join()]),
      [[feed.id, 'environment,interface_id,interface_instance_id,leg_type,name,order_index,reference']]);
    assert.deepEqual(calls, [], 'no statement names an instance');
  });
}

/** Two instances without a name in one attachment, both narrowed: each item names the deployments at the ends of its route. */
async function testUnnamedInstancesByTheirRoute() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const xS = await w.deployment(X, []);
    const [yS, yLab] = [await w.deployment(Y, []), await w.deployment(Y, [], 'Lab')];
    const I = await w.intf('Feed', X, Y);
    await withMultipleProductions(w.runner, async () => {
      const toGroup = await w.flow(I, [w.A, w.B], xS, yS);
      const toLab = await w.flow(I, [w.A, w.B], xS, yLab);
      const { removal } = await w.restrictions.previewCompanies(I.id, [w.A], w.admin, m(w));
      const routes = Object.fromEntries(removal.items.map((item) => [item.id, [
        item.interface_instance?.name, `${item.interface_instance?.path?.source.id} > ${item.interface_instance?.path?.target.id}`,
        item.interface_instance?.path?.target.name,
      ]]));
      assert.deepEqual(routes, { [toGroup.id]: [null, `${xS} > ${yS}`, null], [toLab.id]: [null, `${xS} > ${yLab}`, 'Lab'] });
    });
  });
}

/**
 * A binding on a shared configuration that the change of a deployment's companies leaves out of rule
 * is detached like a private one: the configuration, its definition and its link stay. A deployment a
 * configuration names cannot be deleted (unchanged).
 */
async function testSharedUsageDetached() {
  await inWorld(async (w) => {
    const R = await w.app('Records', [w.A, w.B]);
    const H = await w.app('Hub', []);
    const L = await w.app('Laboratory', [w.A, w.B]);
    const rA = await w.deployment(R, [w.A]);
    const hub = await w.deployment(H, []);
    const lab = await w.deployment(L, []);
    const { tenantId } = w;
    const definition = await w.one(
      `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
       VALUES ($1, 'Movements', 'extract', $2, $3, 'schedule', 'batch', 'csv') RETURNING id`, [tenantId, R, H]);
    const config = await w.one(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [tenantId, definition, rA, hub]);
    const configLink = await w.one(
      `WITH c AS (INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-9', 'Extract', 'server_to_server') RETURNING id)
       INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id) SELECT $1, $2, id FROM c RETURNING id`, [tenantId, config]);
    const intf = await w.one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Lab movements', 'Purpose', $2, $3, 'master_data', 'via_middleware', 'active') RETURNING id`, [tenantId, R, L]);
    await w.runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)`, [tenantId, intf, H]);
    const extract = await w.one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, shared_leg_id)
      VALUES ($1, $2, 'extract', 'source', 'middleware', 0, $3) RETURNING id`, [tenantId, intf, definition]);
    const load = await w.one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      VALUES ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 1) RETURNING id`, [tenantId, intf]);
    const path = await w.one(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, [tenantId, intf]);
    await w.runner.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3)`, [tenantId, path, w.A]);
    const usage = await w.one(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status)
      VALUES ($1, $2, $3, $4, 'prod', $5, $6, $7, $8, NULL) RETURNING id`, [tenantId, intf, path, extract, rA, hub, config, definition]);
    const own = await w.one(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
      VALUES ($1, $2, $3, $4, 'prod', $5, $6) RETURNING id`, [tenantId, intf, path, load, hub, lab]);

    const body = { company_ids: [w.B] };
    const { removal } = await w.instances.previewUpdate(rA, body, w.admin, opts(w));
    assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id, item.binding?.side, item.companies.map((c) => c.name)]),
      [['binding', 'delete', usage, 'source', ['Armor']]], 'the flow restricted to Armor: its use of the configuration is to detach');
    assert.deepEqual(removal.effects.unbound_steps.map((step) => [step.interface_instance_id, step.leg_type]), [[path, 'extract']]);
    await refused(w, () => w.instances.update(rA, body, w.admin, opts(w)), 409, 'DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS', 'without the preview');
    await w.instances.update(rA, { ...body, removal_fingerprint: removal.fingerprint }, w.admin, opts(w));
    assert.deepEqual(await bindingsOf(w, intf), [own], 'the use is detached, the flow keeps its own binding');
    assert.deepEqual(await ids(w, `SELECT id::text AS id FROM interface_shared_configs WHERE tenant_id = $1
      UNION ALL SELECT id::text FROM interface_shared_legs WHERE tenant_id = $1 UNION ALL SELECT id::text FROM interface_connection_links WHERE tenant_id = $1`),
    [config, definition, configLink].sort(), 'the configuration, its definition and its link stay');

    // Its last company: the deployment would go, and a configuration names it.
    await assert.rejects(() => underSavepoint(w.runner, () => w.instances.previewUpdate(rA, { company_ids: [] }, w.admin, opts(w))),
      (error: any) => error?.getStatus?.() === 409 && error.code === 'DEPLOYMENT_IN_USE', 'the configuration it serves is invalidated: refused');
  });
}

/**
 * Rights and tenants: the author who may not write an interface instance (a limited Business
 * Contributor) sees the confirmation blocked, nothing named; a second tenant is never read nor written.
 */
async function testRightsAndTwoTenants() {
  await inRolledBackTransaction(async (runner) => {
    const other = await seedWorld(runner, await seedTenant(runner, 'removal-instances-other'));
    const [otherX, otherY] = [await other.app('Xerus', [other.A, other.B]), await other.app('Yole', [other.A, other.B])];
    const otherFlow = await other.flow(await other.intf('Feed', otherX, otherY), [other.A, other.B], await other.deployment(otherX, []), await other.deployment(otherY, []));
    const w = await seedWorld(runner, await seedTenant(runner, 'removal-instances'));
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const both = await w.flow(await w.intf('Feed', X, Y), [w.A, w.B], await w.deployment(X, []), await w.deployment(Y, []));
    const contributor = await w.user('Business Contributor', [['applications', 'member']]);
    const body = { company_ids: [w.A] };

    const { removal } = await w.owners.previewCompaniesAndDepartments(Y, body, contributor, m(w));
    assert.deepEqual(removal.items.map((item) => [item.type, item.id]), [['interface_instance', both.id]], 'this tenant only');
    assert.deepEqual(removal.blockers, [{ code: 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE', resource: 'applications', level: null, item_ids: [both.id] }],
      'no level lets a limited Business Contributor change an instance');
    await refusedWith(w, () => w.owners.replaceCompaniesAndDepartments(Y, { ...body, removal_fingerprint: removal.fingerprint }, contributor, m(w)),
      403, 'APPLICATION_COMPANY_REMOVAL_FORBIDDEN', INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE, { resource: 'applications' });
    assert.deepEqual([await restrictionOf(w, both.id), await auditOf(w)], [[w.A, w.B].sort(), []], 'nothing written');

    const allowed = await w.owners.previewCompaniesAndDepartments(Y, body, w.admin, m(w));
    assert.deepEqual(allowed.removal.blockers, []);
    await w.owners.replaceCompaniesAndDepartments(Y, { ...body, removal_fingerprint: allowed.removal.fingerprint }, w.admin, m(w));
    assert.deepEqual(await restrictionOf(w, both.id), [w.A]);
    await setTenant(runner, other.tenantId);
    assert.deepEqual(await restrictionOf(other, otherFlow.id), [other.A, other.B].sort(), 'the other tenant is untouched');
  });
}

/** A restriction of an instance read by the thread and changed since the preview: 409, nothing written. */
async function testRestrictionChangedSincePreview() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const [xS, yS] = [await w.deployment(X, []), await w.deployment(Y, [])];
    const both = await w.flow(await w.intf('Feed', X, Y), [w.A, w.B], xS, yS);
    const free = await w.flow(await w.intf('Return', Y, X), [], yS, xS);
    const body = { company_ids: [w.A] };
    const { removal } = await w.owners.previewCompaniesAndDepartments(Y, body, w.admin, m(w));
    await w.runner.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3)`, [w.tenantId, free.id, w.A]);
    const again = await w.owners.previewCompaniesAndDepartments(Y, body, w.admin, m(w));
    assert.deepEqual(again.removal.items, removal.items, 'the same items');
    await refused(w, () => w.owners.replaceCompaniesAndDepartments(Y, { ...body, removal_fingerprint: removal.fingerprint }, w.admin, m(w)),
      409, 'APPLICATION_COMPANY_REMOVAL_CHANGED', 'another restriction was read');
    assert.deepEqual([await restrictionOf(w, both.id), await auditOf(w)], [[w.A, w.B].sort(), []]);
  });
}

/**
 * A restriction left with companies outside its interface's companies only. Source at Armor, Target at
 * Breizh and Cornouaille (the interface's companies: all three), an instance restricted to Armor and
 * Breizh; Breizh joins Source (the interface's companies: Breizh; Armor stays in the restriction,
 * outside them), then the interface is restricted to Cornouaille. Losing Breizh leaves the instance
 * none of the interface's companies: blocked, nothing written. With Cornouaille in the instance's
 * restriction too, it loses Breizh alone.
 */
async function testRestrictionLeftOutsideTheInterfaceCompanies() {
  for (const withC of [false, true]) {
    await inWorld(async (w) => {
      const C = await w.one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Cornouaille', 'FR', 'Quimper') RETURNING id`, [w.tenantId]);
      const S = await w.app('Source', [w.A]);
      const T = await w.app('Target', [w.B, C]);
      const I = await w.intf('Feed', S, T);
      const path = await w.flow(I, [], await w.deployment(S, []), await w.deployment(T, []));
      await w.commands.apply({ operation: 'update_instance', interface_instance_id: path.id, company_ids: withC ? [w.A, w.B, C] : [w.A, w.B] }, actor(w), m(w));
      await w.owners.replaceCompaniesAndDepartments(S, { company_ids: [w.A, w.B] }, w.admin, m(w));
      const written = (await auditOf(w)).length;

      const { removal } = await w.restrictions.previewCompanies(I.id, [C], w.admin, m(w));
      assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id, item.companies.map((c) => c.name)]),
        [['interface_instance', 'remove_companies', path.id, ['Breizh']]], `with Cornouaille: ${withC}`);
      if (!withC) {
        assert.deepEqual(removal.blockers, [{ code: 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED', resource: null, level: null, item_ids: [path.id] }],
          'Armor alone would stay, outside the interface\'s companies');
        await refusedWith(w, () => w.restrictions.bulkReplaceCompanies(I.id, [C], w.admin, { ...m(w), removalFingerprint: removal.fingerprint }),
          409, 'INTERFACE_COMPANY_REMOVAL_BLOCKED', INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE);
        assert.deepEqual([await restrictionOf(w, path.id), await interfaceRestrictionOf(w, I.id), (await auditOf(w)).length],
          [[w.A, w.B].sort(), [], written], 'nothing written, nothing widened');
        return;
      }
      assert.deepEqual(removal.blockers, []);
      await w.restrictions.bulkReplaceCompanies(I.id, [C], w.admin, { ...m(w), removalFingerprint: removal.fingerprint });
      assert.deepEqual([await restrictionOf(w, path.id), await interfaceRestrictionOf(w, I.id), await bindingsOf(w, I.id)],
        [[w.A, C].sort(), [C], [path.binding]], 'Breizh leaves the restriction, the binding stays');
    });
  }
}

/** From the restriction of an interface: a limited Business Contributor is refused (403, its message), nothing written. */
async function testContributorRefusedFromAnInterface() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const I = await w.intf('Feed', X, Y);
    const both = await w.flow(I, [w.A, w.B], await w.deployment(X, []), await w.deployment(Y, []));
    const contributor = await w.user('Business Contributor', [['applications', 'member']]);
    const { removal } = await w.restrictions.previewCompanies(I.id, [w.A], contributor, m(w));
    assert.deepEqual(removal.items.map((item) => [item.type, item.id]), [['interface_instance', both.id]]);
    assert.deepEqual(removal.blockers, [{ code: 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE', resource: 'applications', level: null, item_ids: [both.id] }]);
    await refusedWith(w, () => w.restrictions.bulkReplaceCompanies(I.id, [w.A], contributor, { ...m(w), removalFingerprint: removal.fingerprint }),
      403, 'INTERFACE_COMPANY_REMOVAL_FORBIDDEN', INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE, { resource: 'applications' });
    assert.deepEqual([await restrictionOf(w, both.id), await interfaceRestrictionOf(w, I.id), await auditOf(w)], [[w.A, w.B].sort(), [], []], 'nothing written');
  });
}

/** An interface the thread deletes takes its restricted instance with it: no item nor blocker of the instance, one entry per object. */
async function testDeletedInterfaceTakesItsInstance() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.B]);
    const I = await w.intf('Armor feed', X, Y, [w.A]);
    const path = await w.flow(I, [w.A], await w.deployment(X, []), await w.deployment(Y, []));
    const body = { company_ids: [w.B] };
    const { removal } = await w.owners.previewCompaniesAndDepartments(X, body, w.admin, m(w));
    assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id]), [['interface', 'delete', I.id]]);
    assert.deepEqual(removal.blockers, []);
    await w.owners.replaceCompaniesAndDepartments(X, { ...body, removal_fingerprint: removal.fingerprint }, w.admin, m(w));
    assert.deepEqual([await instancesOf(w, I.id), await restrictionOf(w, path.id)], [[], []], 'the instance and its restriction go with the interface');
    const audit = await auditOf(w);
    const objects = audit.map((row) => `${row.table_name}:${row.record_id}`);
    assert.equal(new Set(objects).size, objects.length, `one entry per object: ${objects.join(', ')}`);
    assert.ok(objects.includes(`interfaces:${I.id}`), 'the interface deleted is recorded');
  });
}

/** The entry of an instance narrowed by a removal is the one its own command writes for the same change. */
async function testHistoryLikeTheCommand() {
  await inWorld(async (w) => {
    const X = await w.app('Xerus', [w.A, w.B]);
    const Y = await w.app('Yole', [w.A, w.B]);
    const [xS, yS] = [await w.deployment(X, []), await w.deployment(Y, [])];
    const byRemoval = await w.flow(await w.intf('Feed', X, Y), [w.A, w.B], xS, yS);
    const byCommand = await w.flow(await w.intf('Return', X, Y), [w.A, w.B], xS, yS);
    await w.commands.apply({ operation: 'update_instance', interface_instance_id: byCommand.id, company_ids: [w.A] }, actor(w), m(w));
    const body = { company_ids: [w.A] };
    const { removal } = await w.owners.previewCompaniesAndDepartments(Y, body, w.admin, m(w));
    assert.deepEqual(removal.items.map((item) => [item.type, item.id]), [['interface_instance', byRemoval.id]]);
    await w.owners.replaceCompaniesAndDepartments(Y, { ...body, removal_fingerprint: removal.fingerprint }, w.admin, m(w));

    const entries = (await auditOf(w)).filter((row) => row.table_name === 'interface_instances' && row.action === 'update');
    const of = (id: string) => entries.find((row) => row.record_id === id)!;
    const values = (json: Record<string, unknown>) => Object.fromEntries(Object.entries(json)
      .filter(([key]) => !['id', 'interface_id', 'created_at', 'updated_at'].includes(key)));
    const [removed, commanded] = [of(byRemoval.id), of(byCommand.id)];
    assert.deepEqual([Object.keys(removed.before_json).sort(), Object.keys(removed.after_json).sort()],
      [Object.keys(commanded.before_json).sort(), Object.keys(commanded.after_json).sort()], 'the same keys');
    assert.deepEqual([values(removed.before_json), values(removed.after_json)], [values(commanded.before_json), values(commanded.after_json)],
      'the same values, dates and identifiers aside');
  });
}

/** The statements of a removal do not grow with the instances it narrows (1 and 30). */
async function testStatementsPerInstances() {
  const count = async (instances: number) => {
    let statements = 0;
    await inWorld(async (w) => {
      const X = await w.app('Xerus', [w.A, w.B]);
      const Y = await w.app('Yole', [w.A, w.B]);
      const [xS, yS] = [await w.deployment(X, []), await w.deployment(Y, [])];
      const I = await w.intf('Feed', X, Y);
      await withMultipleProductions(w.runner, async () => {
        const flows = [];
        for (let i = 0; i < instances; i += 1) flows.push(await w.flow(I, [w.A, w.B], xS, yS, `Site ${i}`));
        const runner = w.runner as any;
        const original = runner.query.bind(runner);
        runner.query = (...args: unknown[]) => { statements += 1; return original(...args); };
        try {
          const { removal } = await w.owners.previewCompaniesAndDepartments(Y, { company_ids: [w.A] }, w.admin, m(w));
          await w.owners.replaceCompaniesAndDepartments(Y, { company_ids: [w.A], removal_fingerprint: removal.fingerprint }, w.admin, m(w));
        } finally {
          runner.query = original;
        }
        const left = await w.runner.query(`SELECT count(*)::int AS n FROM interface_instance_companies WHERE tenant_id = $1 AND company_id = $2`, [w.tenantId, w.B]);
        assert.equal(left[0].n, 0, 'every restriction narrowed');
        assert.equal((await auditOf(w)).filter((row) => row.table_name === 'interface_instances').length, instances);
      });
    });
    return statements;
  };
  const [many, single] = [await count(30), await count(1)];
  assert.ok(single > 0, 'the statements are counted');
  assert.equal(many, single, 'as many statements for 30 instances as for one');
}

void runSpecs('company-removal-instances', [
  ['the five rows with an instance restriction', testFiveRowsWithAnInstanceRestriction],
  ['the last company of a restriction blocks', testLastCompanyBlocks],
  ['only the emptied instance goes', testOnlyTheEmptiedInstanceGoes],
  ['steps named by their instance', testStepsNamedByTheirInstance],
  ['a plan of today names no instance', testTodayNamesNothing],
  ['instances without a name told apart by their route', testUnnamedInstancesByTheirRoute],
  ['a shared usage is detached', testSharedUsageDetached],
  ['rights and two tenants', testRightsAndTwoTenants],
  ['a restriction changed since the preview', testRestrictionChangedSincePreview],
  ['a restriction left outside the interface\'s companies', testRestrictionLeftOutsideTheInterfaceCompanies],
  ['a limited contributor refused from an interface', testContributorRefusedFromAnInterface],
  ['an interface deleted takes its instance', testDeletedInterfaceTakesItsInstance],
  ['the history of a narrowed instance', testHistoryLikeTheCommand],
  ['statements independent of the instances', testStatementsPerInstances],
]);
