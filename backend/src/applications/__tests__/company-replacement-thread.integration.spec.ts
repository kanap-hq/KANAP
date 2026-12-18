import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { bindingsOutOfRule, readRuleWorld } from '../../interface-bindings/binding-rule';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../application.entity';
import { ApplicationsOwnersService } from '../services/applications-owners.service';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';

// The guided removal of a company from an application is measured on the set the gesture leaves: a
// company replaced by another in one write (Breizh becoming Cornouaille) narrows the computed
// companies of an interface, and the binding it would put out of rule I3 is in the thread, previewed
// and run with its fingerprint. A write that only adds a company has no thread: a binding the
// addition puts out of rule is left and flagged out of rule.

async function world(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const m = runner.manager;
  const audit = new AuditService(m.getRepository(AuditLog));
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
  const app = async (name: string, companies: string[]) => {
    const id = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
    for (const c of companies) await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, c]);
    return id;
  };
  const deployment = async (appId: string, companies: string[]) => {
    const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [tenantId, appId]);
    for (const c of companies) await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, appId, id, c]);
    return id;
  };
  const directBinding = async (source: string, target: string, sourceDeployment: string, targetDeployment: string) => {
    const intf = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Flow', 'Purpose', $2, $3, 'master_data', 'direct', 'active') RETURNING id`, [tenantId, source, target]);
    const leg = await one(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [tenantId, intf]);
    const binding = await one(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $5, $6) RETURNING id`,
      [tenantId, intf, leg, sourceDeployment, targetDeployment, await interfaceInstanceOf(runner, tenantId, intf, 'prod')]);
    return { intf, binding };
  };
  const outOfRule = async (intf: string) => [...bindingsOutOfRule(await readRuleWorld(m, tenantId, [intf])).values()].flat().map((side) => side.side);
  const owners = new ApplicationsOwnersService(m.getRepository(Application), audit);
  return { tenantId, m, company, app, deployment, directBinding, outOfRule, owners };
}

const codeOf = (error: any) => error?.getResponse?.()?.code;

/**
 * Sirius {Armor, Breizh} → Talos {Breizh, Cornouaille}, no restriction (computed companies {Breizh}):
 * Sirius's shared production is bound to Talos's production of Breizh. Breizh replaced by Cornouaille
 * in Sirius makes the computed companies {Cornouaille}: the binding goes with the thread.
 */
async function testReplacementCarriesItsThread() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'replace-thread');
    const A = await w.company('Armor SA');
    const B = await w.company('Breizh SAS');
    const C = await w.company('Cornouaille SARL');
    const S = await w.app('Sirius', [A, B]);
    const T = await w.app('Talos', [B, C]);
    const { intf, binding } = await w.directBinding(S, T, await w.deployment(S, []), await w.deployment(T, [B]));
    assert.deepEqual(await w.outOfRule(intf), [], 'in rule before');

    const body = { company_ids: [A, C] };
    const { removal } = await w.owners.previewCompaniesAndDepartments(S, body, null, { manager: w.m });
    assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id, item.binding?.side]), [['binding', 'delete', binding, 'target']]);
    assert.deepEqual(removal.items[0].companies.map((company) => company.name), ['Cornouaille SARL'], 'the company the deployment would serve none of, by name');
    assert.ok(removal.fingerprint, 'the thread has a fingerprint');

    let caught: unknown = null;
    try {
      await underSavepoint(runner, () => w.owners.replaceCompaniesAndDepartments(S, body, null, { manager: w.m }));
    } catch (error) {
      caught = error;
    }
    assert.equal(codeOf(caught), 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', 'without its fingerprint the write is refused');
    await w.owners.replaceCompaniesAndDepartments(S, { ...body, removal_fingerprint: removal.fingerprint } as any, null, { manager: w.m });
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, binding]);
    assert.equal(n, 0, 'the binding went with the thread');
    assert.deepEqual(await w.outOfRule(intf), [], 'nothing left out of rule');
  });
}

/**
 * Sirius {Armor} → Talos {Cornouaille}, no company in common (computed companies: both). Adding
 * Cornouaille to Sirius narrows them to {Cornouaille}: Sirius's production of Armor falls out of rule.
 * An addition has no thread: the write passes and the binding is left, flagged out of rule.
 */
async function testAdditionLeavesTheBindingFlagged() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'add-no-thread');
    const A = await w.company('Armor SA');
    const C = await w.company('Cornouaille SARL');
    const S = await w.app('Sirius', [A]);
    const T = await w.app('Talos', [C]);
    const { intf } = await w.directBinding(S, T, await w.deployment(S, [A]), await w.deployment(T, [C]));
    assert.deepEqual(await w.outOfRule(intf), [], 'in rule before');
    const { removal } = await w.owners.previewCompaniesAndDepartments(S, { company_ids: [A, C] }, null, { manager: w.m });
    assert.deepEqual([removal.items.length, removal.fingerprint], [0, null], 'no thread for an addition');
    await w.owners.replaceCompaniesAndDepartments(S, { company_ids: [A, C] }, null, { manager: w.m });
    assert.deepEqual(await w.outOfRule(intf), ['source'], 'the binding stays, flagged out of rule');
  });
}

runSpecs('company-replacement-thread.integration.spec', [
  ['a replacement carries its thread', testReplacementCarriesItsThread],
  ['an addition leaves the binding flagged', testAdditionLeavesTheBindingFlagged],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
