import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { Application } from '../../applications/application.entity';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { reject } from '../../migrations/__tests__/interface-instances.fixtures';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import {
  assertBindingInRule, bindingBreaks, bindingDeploymentChoices, cloneWorld, readInterfaceInstanceCompanies, readRuleWorld,
  type BindingRulePath,
} from '../binding-rule';
import { InterfaceBinding } from '../interface-binding.entity';
import { InterfaceBindingsService } from '../interface-bindings.service';

/**
 * Rule I3 at the write of a binding, read by side (`binding-rule.ts`): the source side, the target
 * side, a side whose application holds none of the interface's companies, the middleware's
 * deployments; one binding per leg and environment; the deployments offered to a binding; the flag of
 * a binding stored out of rule.
 *
 * Companies Armor (A), Breizh (B), Cornouaille (C). Source application Sirius (A, B): Production A,
 * Production B and a shared Production "Group". Target Talos (A): one shared Production. Middleware
 * Mercure (C): one Production of C. The interface Sirius → Talos is restricted to B.
 */

type W = {
  runner: QueryRunner;
  tenantId: string;
  svc: InterfaceBindingsService;
  A: string; B: string; C: string;
  S: string; T: string; M: string;
  prodA: string; prodB: string; prodGroup: string; prodT: string; prodM: string;
  app: (name: string, companies: string[]) => Promise<string>;
  deployment: (appId: string, companies: string[], name?: string | null, environment?: string) => Promise<string>;
  intf: (source: string, target: string, restriction: string[], route?: 'direct' | 'via_middleware') => Promise<{ id: string; legs: string[] }>;
};

async function inWorld(fn: (w: W) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'binding-rule');
    const manager = runner.manager;
    const audit = new AuditService(manager.getRepository(AuditLog));
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const svc = new InterfaceBindingsService(
      manager.getRepository(InterfaceBinding), manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg),
      manager.getRepository(InterfaceMiddlewareApplication), manager.getRepository(AppInstance), manager.getRepository(Application),
      audit, settings,
    );
    const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
    const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
    const A = await company('Armor');
    const B = await company('Breizh');
    const C = await company('Cornouaille');
    const app = async (name: string, companies: string[]) => {
      const id = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
      for (const companyId of companies) await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
      return id;
    };
    const S = await app('Sirius', [A, B]);
    const T = await app('Talos', [A]);
    const M = await app('Mercure', [C]);
    const deployment = async (appId: string, companies: string[], name: string | null = null, environment = 'prod') => {
      const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, appId, environment, name]);
      for (const companyId of companies) {
        await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, appId, id, companyId]);
      }
      return id;
    };
    const prodA = await deployment(S, [A]);
    const prodB = await deployment(S, [B]);
    const prodGroup = await deployment(S, [], 'Group');
    const prodT = await deployment(T, []);
    const prodM = await deployment(M, [C]);
    let n = 0;
    const intf = async (source: string, target: string, restriction: string[], route: 'direct' | 'via_middleware' = 'direct') => {
      n += 1;
      const id = await one(
        `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
         VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', $5, 'active') RETURNING id`,
        [tenantId, `Flow ${n}`, source, target, route],
      );
      for (const companyId of restriction) await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
      const roles: Array<[string, string]> = route === 'direct' ? [['source', 'target']] : [['source', 'middleware'], ['middleware', 'target']];
      const legs: string[] = [];
      for (const [index, [from, to]] of roles.entries()) {
        legs.push(await one(
          `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
           VALUES ($1, $2, $3, $4, $5, 'schedule', 'batch', 'json', $6) RETURNING id`,
          [tenantId, id, route === 'direct' ? 'direct' : index === 0 ? 'extract' : 'load', from, to, index],
        ));
      }
      if (route === 'via_middleware') await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)`, [tenantId, id, M]);
      return { id, legs };
    };
    await fn({ runner, tenantId, svc, A, B, C, S, T, M, prodA, prodB, prodGroup, prodT, prodM, intf, app, deployment });
  });
}

const codeOf = (error: any) => error?.getResponse?.()?.code;
const refused = (w: W, fn: () => Promise<unknown>, code: string, message: string) => assert.rejects(async () => {
  await w.runner.query('SAVEPOINT refused');
  try { await fn(); } finally { await w.runner.query('ROLLBACK TO SAVEPOINT refused'); }
}, (error: any) => codeOf(error) === code, message);
const create = (w: W, intf: { id: string; legs: string[] }, source: string, target: string, leg = 0) =>
  w.svc.create(intf.id, { interface_leg_id: intf.legs[leg], source_instance_id: source, target_instance_id: target }, w.tenantId, null, { manager: w.runner.manager });

async function testSourceSide() {
  await inWorld(async (w) => {
    const intf = await w.intf(w.S, w.T, [w.B]);
    await assert.rejects(() => create(w, intf, w.prodA, w.prodT), (error: any) => {
      const body = error.getResponse();
      return error.getStatus() === 400 && body.code === 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE' && body.side === 'source'
        && body.deployment.id === w.prodA && body.companies.map((c: any) => c.name).join() === 'Breizh' && body.message.includes('prod · Armor');
    }, 'Production A serves none of the interface (Breizh): refused, the deployment and the companies named');
    const ok = await create(w, intf, w.prodB, w.prodT);
    assert.ok(ok.id, 'Production B serves Breizh; Talos holds no company of the interface: its side is free');
    await refused(w, () => create(w, intf, w.prodGroup, w.prodT), 'INTERFACE_BINDING_TAKEN', 'one binding per leg and environment');
    await refused(w, () => w.svc.update(ok.id, { source_instance_id: w.prodA }, w.tenantId, null, { manager: w.runner.manager }),
      'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', 'a modification is read alike');
    await w.svc.update(ok.id, { source_instance_id: w.prodGroup }, w.tenantId, null, { manager: w.runner.manager });
  });
}

async function testTargetSide() {
  await inWorld(async (w) => {
    const intf = await w.intf(w.T, w.S, [w.B]);
    await refused(w, () => create(w, intf, w.prodT, w.prodA), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', 'the target side');
    await create(w, intf, w.prodT, w.prodB);
  });
}

async function testComputedCompaniesAndMiddleware() {
  await inWorld(async (w) => {
    // Without a restriction: Sirius (A, B) and Talos (A) have Armor in common.
    const direct = await w.intf(w.S, w.T, []);
    await refused(w, () => create(w, direct, w.prodB, w.prodT), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', 'the computed companies count');
    // Via the middleware: Mercure's deployment serves Cornouaille only, and is never constrained.
    const via = await w.intf(w.S, w.T, [], 'via_middleware');
    await create(w, via, w.prodA, w.prodM, 0);
    await create(w, via, w.prodM, w.prodT, 1);
    await refused(w, () => create(w, via, w.prodGroup, w.prodM, 0), 'INTERFACE_BINDING_TAKEN', 'one binding per leg and environment');
  });
}

async function testChoicesAndFlag() {
  await inWorld(async (w) => {
    const intf = await w.intf(w.S, w.T, [w.B], 'via_middleware');
    const { items } = await w.svc.deploymentChoices(intf.id, { manager: w.runner.manager });
    assert.deepEqual(items.map((entry) => entry.environment), ['prod']);
    const [prod] = items;
    assert.deepEqual(prod.source.map((d) => d.id).sort(), [w.prodB, w.prodGroup].sort(), 'Production A is not offered');
    assert.deepEqual(prod.source.find((d) => d.id === w.prodGroup), {
      id: w.prodGroup, application_id: w.S, environment: 'prod', name: 'Group', companies: [], shared: true, alone: false,
    }, 'each with the pieces of its label');
    assert.deepEqual(prod.target.map((d) => d.id), [w.prodT]);
    assert.deepEqual(prod.middleware.map((d) => d.id), [w.prodM], 'the middleware deployments are offered too');

    // A binding stored before the rule: flagged, never changed, and its other fields stay editable.
    const [legacy] = await w.runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
       VALUES ($1, $2, $3, $4, 'prod', $5, $6) RETURNING id::text AS id`, [w.tenantId, intf.id, await addPath(w, intf.id), intf.legs[0], w.prodA, w.prodM]);
    const listed = (await w.svc.list(intf.id, { manager: w.runner.manager })).items;
    assert.deepEqual(listed.map((row) => [row.out_of_rule, row.out_of_rule_sides]), [[true, ['source']]]);
    assert.deepEqual([listed[0].source_deployment?.companies.map((c) => c.id), listed[0].source_deployment?.alone], [[w.A], false], 'its deployment named');
    await w.svc.update(legacy.id, { env_notes: 'kept' }, w.tenantId, null, { manager: w.runner.manager });
  });
}

const restrictPath = 'INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1,$2,$3)';
const privateCell = `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
  environment, source_instance_id, target_instance_id) VALUES ($1,$2,$3,$4,'prod',$5,$6) RETURNING id`;

async function addPath(w: W, interfaceId: string, companyId?: string) {
  const [path] = await w.runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    VALUES ($1,$2,'prod','active') RETURNING id`, [w.tenantId, interfaceId]);
  if (companyId) await w.runner.query(restrictPath, [w.tenantId, path.id, companyId]);
  return String(path.id);
}

async function testCompaniesAtBothEnds() {
  await inWorld(async (w) => {
    const target = await w.app('Laboratory', [w.A, w.B]);
    const prodB = await w.deployment(target, [w.B]);
    const group = await w.deployment(target, []);
    const onlyB = await w.app('Dedicated laboratory', [w.B]);
    const dedicated = await w.deployment(onlyB, [w.B]);
    const empty = await w.app('No companies', []);
    const emptyTarget = await w.app('No companies either', []);
    const direct = async (source: string, dest: string, from: string, to: string, companyId?: string) => {
      const intf = await w.intf(source, dest, []);
      const path = await addPath(w, intf.id, companyId);
      const [binding] = await w.runner.query(privateCell, [w.tenantId, intf.id, path, intf.legs[0], from, to]);
      return { intf, path, binding };
    };
    const flows = [
      await direct(w.S, target, w.prodA, prodB),
      await direct(w.S, target, w.prodA, group),
      await direct(w.S, target, w.prodA, prodB, w.A),
      await direct(w.T, onlyB, w.prodT, dedicated),
      await direct(w.T, onlyB, w.prodT, dedicated, w.A),
      await direct(empty, emptyTarget, await w.deployment(empty, []), await w.deployment(emptyTarget, [])),
    ];
    const ids = flows.map(({ intf }) => intf.id);
    const scopes = await readInterfaceInstanceCompanies(w.runner.manager, w.tenantId, ids);
    const both = [w.A, w.B].sort();
    assert.deepEqual(flows.map(({ path }) => scopes.get(path)), [
      { effective_company_ids: both, restriction: [], provisional: false, out_of_rule: false },
      { effective_company_ids: [w.A], restriction: [], provisional: false, out_of_rule: false },
      { effective_company_ids: [w.A], restriction: [w.A], provisional: false, out_of_rule: true },
      { effective_company_ids: both, restriction: [], provisional: false, out_of_rule: false },
      { effective_company_ids: [w.A], restriction: [w.A], provisional: false, out_of_rule: false },
      { effective_company_ids: [], restriction: [], provisional: false, out_of_rule: false },
    ]);
    const world = await readRuleWorld(w.runner.manager, w.tenantId, ids);
    const cell = world.bindings.find((b) => b.id === flows[2].binding.id)!;
    const after = cloneWorld(world);
    after.interfaceInstances.get(flows[2].path)!.restriction.push(w.B);
    assert.deepEqual(bindingBreaks(after, cell), []);
    assert.deepEqual(bindingBreaks(world, cell), [{ side: 'target', deployment_id: prodB, application_id: target, companies: [w.A] }]);
  });
}

async function testProvisionalAndObsolete() {
  await inWorld(async (w) => {
    const via = async (scope: string[], local?: string, leg = 0) => {
      const intf = await w.intf(w.S, w.T, scope, 'via_middleware');
      const path = await addPath(w, intf.id, local);
      const ends = leg === 0 ? [w.prodA, w.prodM] : [w.prodM, w.prodT];
      await w.runner.query(privateCell, [w.tenantId, intf.id, path, intf.legs[leg], ...ends]);
      return { intf, path };
    };
    const flows = [
      await via([w.A, w.B]), await via([w.A, w.B], w.B), await via([w.A], w.B, 1),
      await via([w.C]), await via([w.A, w.B], undefined, 1),
    ];
    const ids = flows.map(({ intf }) => intf.id);
    const read = () => readInterfaceInstanceCompanies(w.runner.manager, w.tenantId, ids);
    const scopes = await read();
    const both = [w.A, w.B].sort();
    assert.deepEqual(flows.map(({ path }) => scopes.get(path)), [
      { effective_company_ids: both, restriction: [], provisional: true, out_of_rule: false },
      { effective_company_ids: [w.B], restriction: [w.B], provisional: true, out_of_rule: true },
      { effective_company_ids: [w.B], restriction: [w.B], provisional: true, out_of_rule: true },
      { effective_company_ids: [w.C], restriction: [], provisional: true, out_of_rule: true },
      { effective_company_ids: both, restriction: [], provisional: true, out_of_rule: false },
    ]);
    const [{ intf, path }] = flows;
    await w.runner.query(privateCell, [w.tenantId, intf.id, path, intf.legs[1], w.prodM, w.prodT]);
    assert.deepEqual((await read()).get(path), {
      effective_company_ids: [w.A], restriction: [], provisional: false, out_of_rule: false,
    }, 'only the business deployments contribute');

    await seedTenant(w.runner, 'foreign-scope');
    assert.equal((await read()).size, 0);
    const [foreign] = await w.runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city)
      VALUES (app_current_tenant(), 'Other', 'FR', 'Brest') RETURNING id`);
    await setTenant(w.runner, w.tenantId);
    await reject(w.runner, restrictPath, [w.tenantId, path, foreign.id]);
    assert.deepEqual((await read()).get(path)?.restriction, []);
  });
}

async function testTwoProductionScopes() {
  await inWorld(async (w) => {
    const intf = await w.intf(w.S, w.T, [w.A, w.B]);
    const a = await addPath(w, intf.id, w.A);
    const b = await addPath(w, intf.id, w.B);
    const cell = (path: string) => [w.tenantId, intf.id, path, intf.legs[0], w.prodGroup, w.prodT];
    await w.runner.query(privateCell, cell(a));
    assert.equal((await readInterfaceInstanceCompanies(w.runner.manager, w.tenantId, [intf.id])).has(b), false,
      'an empty parent contributes no scope');
    {
      await w.runner.query(privateCell, cell(b));
      const scopes = await readInterfaceInstanceCompanies(w.runner.manager, w.tenantId, [intf.id]);
      assert.deepEqual(scopes.get(a)?.effective_company_ids, [w.A]);
      assert.deepEqual(scopes.get(b)?.effective_company_ids, [w.B]);
      const world = await readRuleWorld(w.runner.manager, w.tenantId, [intf.id]);
      const choices = (path: string) => bindingDeploymentChoices(world, world.interfaces.get(intf.id)!, [], {
        interface_instance_id: path, from_role: 'source', to_role: 'target', environment: 'prod',
      });
      assert.deepEqual(choices(a).source.map((d) => d.id).sort(), [w.prodA, w.prodGroup].sort());
      assert.deepEqual(choices(b).source.map((d) => d.id).sort(), [w.prodB, w.prodGroup].sort());
      assert.equal(choices(a).suggested_source_deployment_id, w.prodA);
      assert.equal(choices(b).suggested_source_deployment_id, w.prodB);
    }
    const another = cell(b);
    another[4] = w.prodB;
    await w.runner.query(privateCell, another);
    const multiple = (await readInterfaceInstanceCompanies(w.runner.manager, w.tenantId, [intf.id])).get(b)!;
    assert.deepEqual(multiple.restriction, [w.B]);
    assert.equal(multiple.provisional, true, 'the target does not serve B on either delivery');
  });
}

async function testContextualChoices() {
  await inWorld(async (w) => {
    const intf = await w.intf(w.S, w.T, [w.A, w.B]);
    const other = await w.intf(w.S, w.T, []);
    const otherPath = await addPath(w, other.id);
    const qaA = await w.deployment(w.S, [w.A], 'North', 'qa');
    const qaTwin = await w.deployment(w.S, [w.A], 'West', 'qa');
    const devTarget = await w.deployment(w.T, [], 'Trial', 'dev');
    const world = await readRuleWorld(w.runner.manager, w.tenantId, [intf.id, other.id]);
    const direct = { from_role: 'source', to_role: 'target', environment: 'qa' };
    const choose = (overrides: Record<string, string> = {}) =>
      bindingDeploymentChoices(world, world.interfaces.get(intf.id)!, [], { ...direct, ...overrides });
    const qa = choose({ company_id: w.A });
    assert.deepEqual(qa.source.map((d) => d.id), [qaA, qaTwin]);
    assert.equal(qa.suggested_source_deployment_id, null, 'two deployments of the same company');
    assert.deepEqual(qa.target, []);
    const mixed = choose({ source_environment: 'prod', target_environment: 'dev', company_id: w.A });
    assert.deepEqual(mixed.source.map((d) => d.id).sort(), [w.prodA, w.prodB, w.prodGroup].sort());
    assert.equal(mixed.suggested_source_deployment_id, w.prodA);
    assert.equal(mixed.suggested_target_deployment_id, devTarget);
    assert.equal(choose({ source_environment: 'prod' }).suggested_source_deployment_id, null, 'no company preference');
    const all = choose({ company_id: w.A, source_environment: 'all', target_environment: 'all' });
    assert.equal(all.source.length, 5);
    assert.deepEqual(all.target.map((d) => d.id), [w.prodT, devTarget]);
    assert.equal(all.suggested_target_deployment_id, null, 'the environment must be chosen first');
    assert.throws(() => choose({ company_id: w.C }), /company not found/);
    const obsolete = await addPath(w, intf.id, w.C);
    const scoped = await readRuleWorld(w.runner.manager, w.tenantId, [intf.id]);
    const kept = bindingDeploymentChoices(scoped, scoped.interfaces.get(intf.id)!, [],
      { ...direct, environment: 'prod', interface_instance_id: obsolete, company_id: w.C });
    assert.equal(kept.source.length, 3, 'an obsolete local company is still a known company');
    assert.throws(() => choose({ interface_instance_id: otherPath }), /instance not found/);
  });
}

async function testMiddlewareChoicesAndEmptyScope() {
  await inWorld(async (w) => {
    const source = await w.app('No companies', []);
    const target = await w.app('No companies either', []);
    const from = await w.deployment(source, []);
    const via = await w.intf(source, target, [], 'via_middleware');
    const path = await addPath(w, via.id);
    await w.runner.query(privateCell, [w.tenantId, via.id, path, via.legs[0], from, w.prodM]);
    const scopes = await readInterfaceInstanceCompanies(w.runner.manager, w.tenantId, [via.id]);
    assert.deepEqual(scopes.get(path), { effective_company_ids: [], restriction: [], provisional: true, out_of_rule: false });

    const hub = await w.app('Hub', [w.A]);
    const hubProd = await w.deployment(hub, []);
    const hubQa = await w.deployment(hub, [], 'North', 'qa');
    const hubTwin = await w.deployment(hub, [], 'West', 'qa');
    const middleware = [w.M, hub];
    const world = await readRuleWorld(w.runner.manager, w.tenantId, [via.id], middleware);
    const leg = { interface_instance_id: path, from_role: 'middleware', to_role: 'middleware',
      environment: 'prod', source_environment: 'qa', target_environment: 'prod' };
    const choices = bindingDeploymentChoices(world, world.interfaces.get(via.id)!, middleware, leg);
    assert.deepEqual(choices.source.map((d) => d.id), [hubQa, hubTwin]);
    assert.deepEqual(choices.target.map((d) => d.id).sort(), [w.prodM, hubProd].sort());
    assert.equal(choices.suggested_source_deployment_id, null, 'two deployments of one middleware');
    assert.equal(choices.suggested_target_deployment_id, null, 'two middleware applications');
  });
}

/** § 5.2 with the instance's restriction as the requested scope P, existing or proposed. */
async function testInstanceRestriction() {
  await inWorld(async (w) => {
    const lab = await w.app('Laboratory', [w.A, w.B]);
    const labA = await w.deployment(lab, [w.A]), labB = await w.deployment(lab, [w.B]), labShared = await w.deployment(lab, [], 'Group');
    const onlyA = await w.app('Records A', [w.A]), onlyB = await w.app('Laboratory B', [w.B]);
    const fromA = await w.deployment(onlyA, [w.A]), toB = await w.deployment(onlyB, [w.B]);
    const both = await w.intf(w.S, lab, []);
    const apart = await w.intf(onlyA, onlyB, []);
    const leg = (intf: { legs: string[] }) => ({ id: intf.legs[0], leg_type: 'direct', order_index: 0, from_role: 'source', to_role: 'target' });
    const check = (intf: { id: string; legs: string[] }, from: string, to: string, path?: BindingRulePath) =>
      assertBindingInRule(w.runner.manager, w.tenantId, intf.id, leg(intf), { source_instance_id: from, target_instance_id: to, environment: 'prod' }, path);
    const fails = (run: Promise<void>, code: string, message: string) => assert.rejects(run, (error: any) => codeOf(error) === code, message);
    const scoped = await addPath(w, both.id, w.A);
    const AB = { restriction: [w.A, w.B] }, A = { restriction: [w.A] };
    await check(both, w.prodA, labB, AB);
    await check(both, w.prodA, labShared, AB);
    await fails(check(both, w.prodA, labB, A), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', 'the laboratory of B does not serve A');
    await fails(check(both, w.prodA, labB, { interface_instance_id: scoped }), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', 'the stored restriction');
    await check(both, w.prodA, labA, { interface_instance_id: scoped });
    await check(both, w.prodA, labB);
    await check(both, w.prodA, labB, { restriction: [] });
    await check(apart, fromA, toB, AB);
    await check(apart, fromA, toB, A);
    const body = (run: Promise<void>) => run.then(() => assert.fail('refused'), (error: any) => error.getResponse());
    const outside = { code: 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', message: 'The companies of this flow must be among the companies of its interface.', params: {} };
    assert.deepEqual(await body(check(both, w.prodA, labB, { restriction: [w.C] })), outside, 'outside the interface, no company named');
    const obsolete = await addPath(w, both.id, w.C);
    assert.deepEqual(await body(check(both, w.prodA, labA, { interface_instance_id: obsolete })), outside, 'a stored one alike');
    const qa = assertBindingInRule(w.runner.manager, w.tenantId, both.id, leg(both), { source_instance_id: w.prodA, target_instance_id: labA, environment: 'qa' },
      { interface_instance_id: scoped });
    assert.deepEqual(await body(qa), { code: 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', message: 'The environment does not match the flow.', params: { environment: 'qa' } });
    await assert.rejects(check(apart, fromA, toB, { interface_instance_id: scoped }), /instance not found/, 'an instance of another interface');
  });
}

void runSpecs('binding-rule', [
  ['the source side', testSourceSide],
  ['the target side', testTargetSide],
  ['computed companies and the middleware', testComputedCompaniesAndMiddleware],
  ['deployments offered and the flag out of rule', testChoicesAndFlag],
  ['companies served by both deployments and simulated changes', testCompaniesAtBothEnds],
  ['partial paths, obsolete restrictions, middleware and tenant isolation', testProvisionalAndObsolete],
  ['independent restrictions on two production paths', testTwoProductionScopes],
  ['company preference, ties and independent physical environments', testContextualChoices],
  ['incomplete empty scope and middleware choices', testMiddlewareChoicesAndEmptyScope],
  ['the instance restriction as the requested companies', testInstanceRestriction],
]);
