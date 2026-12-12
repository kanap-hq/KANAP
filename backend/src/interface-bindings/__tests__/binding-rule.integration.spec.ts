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
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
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
    const deployment = async (appId: string, companies: string[], name: string | null = null) => {
      const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', $3) RETURNING id`, [tenantId, appId, name]);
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
    await fn({ runner, tenantId, svc, A, B, C, S, T, M, prodA, prodB, prodGroup, prodT, prodM, intf });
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
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $5) RETURNING id::text AS id`, [w.tenantId, intf.id, intf.legs[0], w.prodA, w.prodM]);
    const listed = (await w.svc.list(intf.id, { manager: w.runner.manager })).items;
    assert.deepEqual(listed.map((row) => [row.out_of_rule, row.out_of_rule_sides]), [[true, ['source']]]);
    assert.deepEqual([listed[0].source_deployment?.companies.map((c) => c.id), listed[0].source_deployment?.alone], [[w.A], false], 'its deployment named');
    await w.svc.update(legacy.id, { env_notes: 'kept' }, w.tenantId, null, { manager: w.runner.manager });
  });
}

void runSpecs('binding-rule', [
  ['the source side', testSourceSide],
  ['the target side', testTargetSide],
  ['computed companies and the middleware', testComputedCompaniesAndMiddleware],
  ['deployments offered and the flag out of rule', testChoicesAndFlag],
]);
