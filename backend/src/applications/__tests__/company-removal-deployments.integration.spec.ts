import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfaceBindingsManagementService } from '../../interfaces/services/interface-bindings.service';
import { InterfacesCrudService } from '../../interfaces/services/interfaces-crud.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../application.entity';
import type { DeploymentDeletionContents } from '../application-company-removal';
import { ApplicationsOwnersService } from '../services/applications-owners.service';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';

/**
 * The deployment and binding branches of the guided removal of a company
 * (`application-company-removal.ts`), one test per entry point: from an application, from a
 * deployment, from the restriction of an interface; the fingerprint gone stale, the blocker of rights.
 *
 * Companies Armor (A) and Breizh (B). Xerus (A, B) runs Production A (on a server), Production "Group"
 * (shared) and QA A+B. Yole (A, B) runs Production A, Production B and a shared QA. Mercure (A) runs a
 * shared Production. Interfaces: I1 Xerus → Yole (Group → Yole A in production, QA A+B → Yole QA),
 * I4 Xerus → Yole (Xerus A → Yole B in production, linked to the network flow CON-1), J Yole → Mercure
 * through Xerus as middleware (Yole A → Xerus A in production).
 */

type Ctx = {
  runner: QueryRunner;
  tenantId: string;
  A: string; B: string;
  X: string; Y: string; M: string;
  xA: string; xGroup: string; xAB: string; yA: string; yB: string; yQa: string; mProd: string;
  I1: string; I4: string; J: string;
  i1Prod: string; i1Qa: string; i4Prod: string; jProd: string;
  connection: string;
  admin: string; member: string;
  owners: ApplicationsOwnersService;
  instances: AppInstancesService;
  restrictions: InterfaceBindingsManagementService;
};

async function inWorld(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'removal-deployments');
    const manager = runner.manager;
    const audit = new AuditService(manager.getRepository(AuditLog));
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const repos = [
      manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg), manager.getRepository(InterfaceMiddlewareApplication),
      manager.getRepository(Application), manager.getRepository(InterfaceBinding), settings,
    ] as const;
    const crud = new InterfacesCrudService(...repos, audit, { deleteForEntity: async () => {} } as any, {} as any, {} as any);
    const owners = new ApplicationsOwnersService(manager.getRepository(Application), audit, crud as any);
    const instances = new AppInstancesService(null as any, null as any, null as any, null as any, audit, settings);
    const restrictions = new InterfaceBindingsManagementService(...repos, audit);
    const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
    const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Quimper') RETURNING id`, [tenantId, name]);
    const A = await company('Armor');
    const B = await company('Breizh');
    const app = async (name: string, companies: string[]) => {
      const id = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
      for (const companyId of companies) await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
      return id;
    };
    const X = await app('Xerus', [A, B]);
    const Y = await app('Yole', [A, B]);
    const M = await app('Mercure', [A]);
    const deployment = async (appId: string, environment: string, companies: string[], name: string | null = null) => {
      const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, appId, environment, name]);
      for (const companyId of companies) {
        await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, appId, id, companyId]);
      }
      return id;
    };
    const xA = await deployment(X, 'prod', [A]);
    const xGroup = await deployment(X, 'prod', [], 'Group');
    const xAB = await deployment(X, 'qa', [A, B]);
    const yA = await deployment(Y, 'prod', [A]);
    const yB = await deployment(Y, 'prod', [B]);
    const yQa = await deployment(Y, 'qa', []);
    const mProd = await deployment(M, 'prod', []);
    const server = await one(
      `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, created_at, updated_at) VALUES ($1, 'srv-x', 'physical_server', 'on_premise', 'prod', 'active', now(), now()) RETURNING id`,
      [tenantId],
    );
    await runner.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')`, [tenantId, xA, server]);
    const intf = async (name: string, source: string, target: string, middleware: string | null = null) => {
      const id = await one(
        `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
         VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', $5, 'active') RETURNING id`,
        [tenantId, name, source, target, middleware ? 'via_middleware' : 'direct'],
      );
      if (middleware) await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)`, [tenantId, id, middleware]);
      const roles = middleware ? [['source', 'middleware'], ['middleware', 'target']] : [['source', 'target']];
      const legs: string[] = [];
      for (const [index, [from, to]] of roles.entries()) {
        legs.push(await one(
          `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
           VALUES ($1, $2, $3, $4, $5, 'schedule', 'batch', 'json', $6) RETURNING id`,
          [tenantId, id, middleware ? (index === 0 ? 'extract' : 'load') : 'direct', from, to, index],
        ));
      }
      return { id, legs };
    };
    const bind = async (intfId: string, leg: string, environment: string, source: string, target: string) => one(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenantId, intfId, leg, environment, source, target, await interfaceInstanceOf(runner, tenantId, intfId, environment)]);
    const I1 = await intf('I1', X, Y);
    const I4 = await intf('I4', X, Y);
    const J = await intf('J', Y, M, X);
    const i1Prod = await bind(I1.id, I1.legs[0], 'prod', xGroup, yA);
    const i1Qa = await bind(I1.id, I1.legs[0], 'qa', xAB, yQa);
    const i4Prod = await bind(I4.id, I4.legs[0], 'prod', xA, yB);
    const jProd = await bind(J.id, J.legs[0], 'prod', yA, xA);
    const connection = await one(`INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-1', 'Flow one', 'server_to_server') RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)`, [tenantId, i4Prod, connection]);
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
    const member = await user('Apps member', [['applications', 'member']]);
    await fn({
      runner, tenantId, A, B, X, Y, M, xA, xGroup, xAB, yA, yB, yQa, mProd, I1: I1.id, I4: I4.id, J: J.id,
      i1Prod, i1Qa, i4Prod, jProd, connection, admin, member, owners, instances, restrictions,
    });
  });
}

const m = (ctx: Ctx) => ({ manager: ctx.runner.manager });
const opts = (ctx: Ctx) => ({ manager: ctx.runner.manager, tenantId: ctx.tenantId });
const codeOf = (error: any) => error?.getResponse?.()?.code;
const ids = async (ctx: Ctx, sql: string, params: unknown[]) => (await ctx.runner.query(sql, params)).map((row: { id: string }) => row.id).sort();
const bindings = (ctx: Ctx) => ids(ctx, `SELECT id::text AS id FROM interface_bindings WHERE tenant_id = $1`, [ctx.tenantId]);
const companiesOf = (ctx: Ctx, instance: string) => ids(ctx, `SELECT company_id::text AS id FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2`, [ctx.tenantId, instance]);
const refused = (ctx: Ctx, work: () => Promise<unknown>, status: number, code: string, message: string) =>
  assert.rejects(() => underSavepoint(ctx.runner, work), (error: any) => error?.getStatus?.() === status && codeOf(error) === code, message);

/** From an application: its deployments that name the company, and the bindings it breaks. */
async function testFromAnApplication() {
  await inWorld(async (ctx) => {
    const body = { company_ids: [ctx.B] };
    const { removal } = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id]), [
      ['binding', 'delete', ctx.i1Prod],
      ...[['deployment', 'delete', ctx.xA], ['deployment', 'remove_companies', ctx.xAB]].sort((a, b) => a[2].localeCompare(b[2])),
    ], 'Xerus A deleted, QA A+B narrowed, the binding of Yole A (Armor only) in I1 deleted');
    const binding = removal.items.find((item) => item.type === 'binding')!;
    assert.deepEqual([binding.binding?.side, binding.deployment?.id, binding.companies.map((c) => c.name)], ['target', ctx.yA, ['Breizh']],
      'I1 keeps Breizh alone: Yole A serves none of it');
    assert.deepEqual(removal.items.find((item) => item.id === ctx.xA)?.contents as DeploymentDeletionContents,
      { server_assignments: 1, bindings: 2, connection_links: 1 }, 'its server, its bindings in I4 and in J (as middleware), the flow link');
    assert.deepEqual(removal.effects.unbound_steps.map((step) => [step.name, step.environment]), [['I1', 'prod'], ['I4', 'prod'], ['J', 'prod']]);
    assert.deepEqual([...new Set(removal.effects.unbound_steps.map((step) => Object.keys(step).sort().join()))],
      ['environment,interface_id,interface_instance_id,leg_type,name,order_index,reference'], 'one instance per attachment: no instance named');
    assert.deepEqual(removal.effects.unlinked_connections.map((c) => c.reference), ['CON-1'], 'the flow loses its only interface');
    assert.deepEqual(removal.blockers, []);

    await refused(ctx, () => ctx.owners.replaceCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx)), 409, 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', 'without the fingerprint');
    await refused(ctx, () => ctx.owners.checkCompaniesAndDepartments(ctx.X, body, opts(ctx)), 409, 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', 'the import refuses the row');
    await ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: removal.fingerprint }, ctx.admin, m(ctx));
    assert.deepEqual(await bindings(ctx), [ctx.i1Qa], 'what was in rule and not taken stays');
    assert.deepEqual(await ids(ctx, `SELECT id::text AS id FROM app_instances WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, ctx.xA]), []);
    assert.deepEqual(await companiesOf(ctx, ctx.xAB), [ctx.B]);
    assert.deepEqual(await ids(ctx, `SELECT id::text AS id FROM app_asset_assignments WHERE tenant_id = $1`, [ctx.tenantId]), []);
    const audit: Array<{ table_name: string; action: string; source: string; source_ref: string }> = await ctx.runner.query(
      `SELECT table_name, action, source, source_ref FROM audit_log WHERE tenant_id = $1 ORDER BY table_name, action`, [ctx.tenantId]);
    assert.deepEqual(audit.map((row) => `${row.table_name}:${row.action}`), [
      'app_asset_assignments:delete', 'app_instance_companies:update', 'app_instances:delete', 'application_companies:update',
      'interface_bindings:delete', 'interface_bindings:delete', 'interface_bindings:delete', 'interface_connection_links:delete',
      'interface_instances:delete', 'interface_instances:delete', 'interface_instances:delete',
    ], 'each change audited, the flow link of a binding deleted and the instances left empty included');
    assert.ok(audit.every((row) => row.source === 'company_removal' && row.source_ref === audit[0].source_ref), 'one common cause');
  });
}

/** From a deployment: the bindings it breaks, and the deployment itself when its last company goes. */
async function testFromADeployment() {
  await inWorld(async (ctx) => {
    // I1 restricted to Breizh: Group → Yole A is out of rule from before, and stays as it is.
    await ctx.runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [ctx.tenantId, ctx.I1, ctx.B]);
    const body = { company_ids: [ctx.A] };
    await refused(ctx, () => ctx.instances.update(ctx.xAB, body, ctx.admin, opts(ctx)), 409, 'DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS', 'QA A+B loses Breizh: its binding breaks');
    const { removal } = await ctx.instances.previewUpdate(ctx.xAB, body, ctx.admin, opts(ctx));
    assert.deepEqual(removal.items.map((item) => [item.type, item.id, item.binding?.side]), [['binding', ctx.i1Qa, 'source']], 'the binding stored out of rule is not in the thread');
    await ctx.instances.update(ctx.xAB, { ...body, removal_fingerprint: removal.fingerprint }, ctx.admin, opts(ctx));
    assert.deepEqual(await companiesOf(ctx, ctx.xAB), [ctx.A]);
    assert.ok(!(await bindings(ctx)).includes(ctx.i1Qa) && (await bindings(ctx)).includes(ctx.i1Prod), 'the binding broken goes, the one out of rule from before stays');

    // Its last company: refused without the preview, deleted with it.
    await refused(ctx, () => ctx.instances.update(ctx.yB, { company_ids: [] }, ctx.admin, opts(ctx)), 409, 'deployment_last_company', 'never shared by accident');
    const last = await ctx.instances.previewUpdate(ctx.yB, { company_ids: [] }, ctx.admin, opts(ctx));
    assert.deepEqual(last.removal.items.map((item) => [item.type, item.action, item.id]), [['deployment', 'delete', ctx.yB]]);
    const answer = await ctx.instances.update(ctx.yB, { company_ids: [], removal_fingerprint: last.removal.fingerprint }, ctx.admin, opts(ctx));
    assert.deepEqual(answer, { id: ctx.yB, deleted: true });
    assert.ok(!(await bindings(ctx)).includes(ctx.i4Prod), 'its binding went with it');
    // Made shared: nothing breaks.
    assert.deepEqual((await ctx.instances.previewUpdate(ctx.yA, { shared: true }, ctx.admin, opts(ctx))).removal.items, []);
  });
}

/**
 * A shared deployment given companies serves fewer: measured on the companies of its application, the
 * bindings it then breaks are its thread; one that breaks nothing is written at once.
 */
async function testFromASharedDeployment() {
  await inWorld(async (ctx) => {
    // Group (shared) given Breizh: I1 (Armor and Breizh) is still served, nothing to show.
    const quiet = await ctx.instances.previewUpdate(ctx.xGroup, { company_ids: [ctx.B] }, ctx.admin, opts(ctx));
    assert.deepEqual([quiet.removal.items, quiet.removal.fingerprint], [[], null], 'no thread');
    await ctx.instances.update(ctx.xGroup, { company_ids: [ctx.B] }, ctx.admin, opts(ctx));
    assert.deepEqual(await companiesOf(ctx, ctx.xGroup), [ctx.B], 'written without a preview');

    // I1 restricted to Armor: Yole's shared QA given Breizh no longer serves it.
    await ctx.runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [ctx.tenantId, ctx.I1, ctx.A]);
    const body = { company_ids: [ctx.B] };
    await refused(ctx, () => ctx.instances.update(ctx.yQa, body, ctx.admin, opts(ctx)), 409, 'DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS', 'its binding breaks');
    const { removal } = await ctx.instances.previewUpdate(ctx.yQa, body, ctx.admin, opts(ctx));
    assert.deepEqual(removal.companies.map((company) => company.name), ['Armor'], 'Armor stops being served');
    assert.deepEqual(removal.items.map((item) => [item.type, item.action, item.id, item.binding?.side]), [['binding', 'delete', ctx.i1Qa, 'target']],
      'the binding it breaks; Group → Yole A, out of rule since Group serves Breizh alone, is not in it');
    await ctx.instances.update(ctx.yQa, { ...body, removal_fingerprint: removal.fingerprint }, ctx.admin, opts(ctx));
    assert.deepEqual(await companiesOf(ctx, ctx.yQa), [ctx.B]);
    assert.ok(!(await bindings(ctx)).includes(ctx.i1Qa) && (await bindings(ctx)).includes(ctx.i1Prod), 'the binding broken goes');
  });
}

/** From the restriction of an interface: the bindings it breaks. */
async function testFromARestriction() {
  await inWorld(async (ctx) => {
    await refused(ctx, () => ctx.restrictions.bulkReplaceCompanies(ctx.I1, [ctx.B], ctx.admin, m(ctx)), 409, 'INTERFACE_COMPANY_REMOVAL_HAS_EFFECTS', 'Yole A serves no Breizh');
    const { removal } = await ctx.restrictions.previewCompanies(ctx.I1, [ctx.B], ctx.admin, m(ctx));
    assert.deepEqual(removal.items.map((item) => [item.type, item.id, item.binding?.side, item.deployment?.id]), [['binding', ctx.i1Prod, 'target', ctx.yA]]);
    assert.deepEqual(removal.effects.unbound_steps.map((step) => step.environment), ['prod']);
    await ctx.restrictions.bulkReplaceCompanies(ctx.I1, [ctx.B], ctx.admin, { ...m(ctx), removalFingerprint: removal.fingerprint });
    assert.deepEqual(await bindings(ctx), [ctx.i1Qa, ctx.i4Prod, ctx.jProd].sort());
    const audit: Array<{ table_name: string; source: string }> = await ctx.runner.query(`SELECT table_name, source FROM audit_log WHERE tenant_id = $1 ORDER BY table_name`, [ctx.tenantId]);
    assert.deepEqual(audit.map((row) => [row.table_name, row.source]), [['interface_bindings', 'company_removal'], ['interface_companies', 'company_removal'],
      ['interface_instances', 'company_removal']], 'the instance left empty goes with the same cause');
  });
}

/** The thread changed since its preview, and a thread beyond the person's rights. */
async function testStaleFingerprintAndRights() {
  await inWorld(async (ctx) => {
    const body = { company_ids: [ctx.B] };
    const { removal } = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.member, m(ctx));
    assert.deepEqual(removal.blockers.map((b) => [b.code, b.resource, b.level, b.item_ids]), [['DEPLOYMENT_SERVERS_MEMBER_REQUIRED', 'infrastructure', 'member', [ctx.xA]]],
      'deleting a deployment with servers needs the member level on infrastructure');
    await refused(ctx, () => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: removal.fingerprint }, ctx.member, m(ctx)),
      403, 'APPLICATION_COMPANY_REMOVAL_FORBIDDEN', 'refused, nothing written');
    const last = await ctx.instances.previewUpdate(ctx.xA, { company_ids: [] }, ctx.member, opts(ctx));
    await refused(ctx, () => ctx.instances.update(ctx.xA, { company_ids: [], removal_fingerprint: last.removal.fingerprint }, ctx.member, opts(ctx)),
      403, 'DEPLOYMENT_COMPANY_REMOVAL_FORBIDDEN', 'the same from the deployment');

    // A network flow linked to a binding of the thread since the preview.
    const admin = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    const [other] = await ctx.runner.query(`INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-2', 'Flow two', 'server_to_server') RETURNING id`, [ctx.tenantId]);
    await ctx.runner.query(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)`, [ctx.tenantId, ctx.i1Prod, other.id]);
    await refused(ctx, () => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: admin.removal.fingerprint }, ctx.admin, m(ctx)),
      409, 'APPLICATION_COMPANY_REMOVAL_CHANGED', 'the thread changed since the preview');
    assert.equal((await bindings(ctx)).length, 4, 'nothing was written');
  });
}

/**
 * The fingerprint covers what the thread does beyond its counts: a network flow left without an
 * interface since the preview (its other link gone), and a server assignment of a deployment it
 * deletes replaced by another (the same count), each make the preview stale.
 */
async function testFingerprintSeesEffectsAndIdentities() {
  await inWorld(async (ctx) => {
    const body = { company_ids: [ctx.B] };
    const [link] = await ctx.runner.query(
      `INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3) RETURNING id::text AS id`,
      [ctx.tenantId, ctx.i1Qa, ctx.connection],
    );
    const kept = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    assert.deepEqual(kept.removal.effects.unlinked_connections, [], 'CON-1 keeps its link to I1 in QA');
    await ctx.runner.query(`DELETE FROM interface_connection_links WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, link.id]);
    await refused(ctx, () => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: kept.removal.fingerprint }, ctx.admin, m(ctx)),
      409, 'APPLICATION_COMPANY_REMOVAL_CHANGED', 'the flow would now be left without an interface');

    const before = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    const [server] = await ctx.runner.query(
      `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, created_at, updated_at) VALUES ($1, 'srv-y', 'physical_server', 'on_premise', 'prod', 'active', now(), now()) RETURNING id`,
      [ctx.tenantId],
    );
    await ctx.runner.query(`DELETE FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = $2`, [ctx.tenantId, ctx.xA]);
    await ctx.runner.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')`, [ctx.tenantId, ctx.xA, server.id]);
    const after = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    assert.deepEqual(after.removal.items.map((item) => item.contents), before.removal.items.map((item) => item.contents), 'the same counts');
    await refused(ctx, () => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: before.removal.fingerprint }, ctx.admin, m(ctx)),
      409, 'APPLICATION_COMPANY_REMOVAL_CHANGED', 'another server would go');
    await ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: after.removal.fingerprint }, ctx.admin, m(ctx));
  });
}

/** A deployment left with the companies and name of another of its environment. */
async function testDeploymentSetTaken() {
  await inWorld(async (ctx) => {
    await ctx.runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [ctx.tenantId, ctx.X, ctx.xA, ctx.B]);
    const [xB] = await ctx.runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id::text AS id`, [ctx.tenantId, ctx.X]);
    await ctx.runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [ctx.tenantId, ctx.X, xB.id, ctx.B]);
    const { removal } = await ctx.owners.previewCompaniesAndDepartments(ctx.X, { company_ids: [ctx.B] }, ctx.admin, m(ctx));
    assert.deepEqual(removal.blockers.map((b) => [b.code, b.item_ids]), [['DEPLOYMENT_SET_TAKEN', [ctx.xA]]], 'Production A+B would become a second Production B');
    await refused(ctx, () => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { company_ids: [ctx.B], removal_fingerprint: removal.fingerprint }, ctx.admin, m(ctx)),
      409, 'APPLICATION_COMPANY_REMOVAL_BLOCKED', 'refused before the database key');
  });
}

void runSpecs('company-removal-deployments', [
  ['from an application', testFromAnApplication],
  ['from a deployment', testFromADeployment],
  ['from a shared deployment given companies', testFromASharedDeployment],
  ['from the restriction of an interface', testFromARestriction],
  ['stale fingerprint and rights', testStaleFingerprintAndRights],
  ['a deployment left as another', testDeploymentSetTaken],
  ['the fingerprint sees effects and identities', testFingerprintSeesEffectsAndIdentities],
]);
