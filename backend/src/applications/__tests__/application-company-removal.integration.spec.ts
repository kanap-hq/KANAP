import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfacesCrudService } from '../../interfaces/services/interfaces-crud.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../application.entity';
import type { InterfaceDeletionContents } from '../application-company-removal';
import { ApplicationsCrudService } from '../services/applications-crud.service';
import { ApplicationsListService } from '../services/applications-list.service';
import { ApplicationsOwnersService } from '../services/applications-owners.service';
import { ApplicationsService } from '../services/applications.service';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';

/**
 * The guided removal of a company from an application (`application-company-removal.ts`): the thread
 * (the interfaces whose restriction loses the company, or that are deleted when it was their only
 * one), its fingerprint, the rights it needs, its run under the locks, and the refusal of every path
 * that never runs it (a body without the fingerprint, the former route, the change in bulk, the
 * import's check).
 */

type Ctx = {
  runner: QueryRunner;
  tenantId: string;
  owners: ApplicationsOwnersService;
  svc: ApplicationsService;
  A: string;
  B: string;
  X: string;
  Y: string;
  Z: string;
  admin: string;
  member: string;
  intf: (name: string, source: string, target: string, restriction: string[]) => Promise<string>;
};

async function inTenant(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'co-removal');
    const manager = runner.manager;
    const audit = new AuditService(manager.getRepository(AuditLog));
    const repo = manager.getRepository(Application);
    const interfacesCrud = new InterfacesCrudService(
      manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg), manager.getRepository(InterfaceMiddlewareApplication),
      repo, manager.getRepository(InterfaceBinding), {} as any, audit, { deleteForEntity: async () => {} } as any, {} as any, {} as any,
    );
    const owners = new ApplicationsOwnersService(repo, audit, interfacesCrud as any);
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const crud = new ApplicationsCrudService(repo, audit, null as any, settings, null as any);
    const svc = new ApplicationsService(new ApplicationsListService(repo), crud, owners, null as any, null as any, null as any, null as any);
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
    const Y = await app('Yole', [A]);
    const Z = await app('Zephyr', [B]);
    const user = async (role: string, level: string | null) => {
      const roleId = await one(
        `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at) VALUES ($1, $2, $2, false, false, now(), now()) RETURNING id`,
        [tenantId, role],
      );
      if (level) await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'applications', $3)`, [tenantId, roleId, level]);
      return one(
        `INSERT INTO users (tenant_id, first_name, last_name, email, role_id, mfa_enabled, status, created_at, updated_at)
         VALUES ($1, $2, 'Test', $3, $4, false, 'enabled', now(), now()) RETURNING id`,
        [tenantId, role, `${role.toLowerCase().replace(/\W/g, '')}-${tenantId.slice(0, 8)}@example.com`, roleId],
      );
    };
    const admin = await user('Administrator', null);
    const member = await user('Apps member', 'member');
    let n = 0;
    const intf = async (name: string, source: string, target: string, restriction: string[]) => {
      n += 1;
      const id = await one(
        `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
         VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active') RETURNING id`,
        [tenantId, `${name} ${n}`, source, target],
      );
      for (const companyId of restriction) await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
      return id;
    };
    await fn({ runner, tenantId, owners, svc, A, B, X, Y, Z, admin, member, intf });
  });
}

const m = (ctx: Ctx) => ({ manager: ctx.runner.manager });
const codeOf = (error: any) => error?.getResponse?.()?.code;
const restrictionOf = async (ctx: Ctx, id: string) =>
  (await ctx.runner.query(`SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2 ORDER BY 1`, [ctx.tenantId, id]))
    .map((row: { id: string }) => row.id);
const exists = async (ctx: Ctx, id: string) =>
  (await ctx.runner.query(`SELECT 1 FROM interfaces WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, id])).length > 0;

async function testThreadAndRun() {
  await inTenant(async (ctx) => {
    const kept = await ctx.intf('Kept, Yole holds Armor', ctx.X, ctx.Y, [ctx.A]);
    const deleted = await ctx.intf('Deleted, Armor only', ctx.X, ctx.Z, [ctx.A]);
    const alsoDeleted = await ctx.intf('Return, Armor only', ctx.Z, ctx.X, [ctx.A]);
    const narrowed = await ctx.intf('Narrowed', ctx.Z, ctx.X, [ctx.A, ctx.B]);
    const free = await ctx.intf('Without restriction', ctx.X, ctx.Z, []);
    await ctx.runner.query(`INSERT INTO interface_links (tenant_id, interface_id, kind, url) VALUES ($1, $2, 'doc', 'https://example.com/spec')`, [ctx.tenantId, deleted]);

    const body = { company_ids: [ctx.B] };
    const { removal } = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    const items = removal.items.map((item) => [item.id, item.action, item.companies.map((c) => c.name)]);
    assert.deepEqual(items.sort(), [[deleted, 'delete', ['Armor']], [alsoDeleted, 'delete', ['Armor']], [narrowed, 'remove_companies', ['Armor']]].sort(), 'the thread');
    assert.equal((removal.items.find((item) => item.id === deleted)?.contents as InterfaceDeletionContents | undefined)?.links, 1, 'a deletion counts what goes with it');
    assert.deepEqual(removal.companies.map((c) => c.name), ['Armor']);
    assert.deepEqual(removal.blockers, [], 'an Administrator may delete interfaces');
    assert.ok(removal.fingerprint);

    await assert.rejects(() => ctx.owners.replaceCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx)),
      (error: any) => error.getStatus() === 409 && codeOf(error) === 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS' && error.getResponse().removal.items.length === 3,
      'without the fingerprint: 409 with the thread');
    await assert.rejects(() => ctx.owners.bulkReplaceCompanies(ctx.X, [ctx.B], ctx.admin, m(ctx)),
      (error: any) => error.getStatus() === 409 && codeOf(error) === 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', 'the former route never runs it');
    await assert.rejects(() => ctx.owners.checkCompaniesAndDepartments(ctx.X, body, { ...m(ctx), tenantId: ctx.tenantId }),
      (error: any) => codeOf(error) === 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', 'the import refuses the row');

    await ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: removal.fingerprint }, ctx.admin, m(ctx));
    assert.equal(await exists(ctx, deleted), false, 'its only company removed: the interface is deleted');
    assert.equal(await exists(ctx, alsoDeleted), false);
    assert.deepEqual(await restrictionOf(ctx, narrowed), [ctx.B], 'Armor leaves the restriction');
    assert.deepEqual(await restrictionOf(ctx, kept), [ctx.A], 'Yole holds Armor: kept');
    assert.ok(await exists(ctx, free));
    const companies = (await ctx.runner.query(`SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2`, [ctx.tenantId, ctx.X]))
      .map((row: { id: string }) => row.id);
    assert.deepEqual(companies, [ctx.B]);
    const audit: Array<{ table_name: string; action: string; source: string; source_ref: string }> = await ctx.runner.query(
      `SELECT table_name, action, source, source_ref FROM audit_log WHERE tenant_id = $1 AND record_id = ANY($2::uuid[]) ORDER BY table_name`,
      [ctx.tenantId, [ctx.X, deleted, alsoDeleted, narrowed]],
    );
    assert.deepEqual(audit.map((row) => [row.table_name, row.action]),
      [['application_companies', 'update'], ['interface_companies', 'update'], ['interfaces', 'delete'], ['interfaces', 'delete']], 'one entry per change');
    assert.ok(audit.every((row) => row.source === 'company_removal' && row.source_ref === audit[0].source_ref && !!row.source_ref), 'one common cause');
  });
}

async function testFingerprintAndRights() {
  await inTenant(async (ctx) => {
    await ctx.intf('Narrowed', ctx.X, ctx.Z, [ctx.A, ctx.B]);
    const body = { company_ids: [ctx.B] };
    const { removal } = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.member, m(ctx));
    assert.deepEqual(removal.blockers, [], 'losing a company needs the member level only');
    const late = await ctx.intf('Created after the preview', ctx.X, ctx.Z, [ctx.A]);
    await assert.rejects(() => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: removal.fingerprint }, ctx.member, m(ctx)),
      (error: any) => error.getStatus() === 409 && codeOf(error) === 'APPLICATION_COMPANY_REMOVAL_CHANGED' && error.getResponse().removal.items.length === 2,
      'the thread changed since the preview');
    const again = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.member, m(ctx));
    assert.deepEqual(again.removal.blockers.map((blocker) => [blocker.code, blocker.item_ids]), [['INTERFACE_DELETE_ADMIN_REQUIRED', [late]]], 'a deletion beyond the member level');
    await assert.rejects(() => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: again.removal.fingerprint }, ctx.member, m(ctx)),
      (error: any) => error.getStatus() === 403 && codeOf(error) === 'APPLICATION_COMPANY_REMOVAL_FORBIDDEN', 'refused');
    assert.equal(await exists(ctx, late), true, 'nothing was written');
  });
}

async function testBulkRefuses() {
  await inTenant(async (ctx) => {
    await ctx.intf('Deleted, Armor only', ctx.X, ctx.Z, [ctx.A]);
    const count = await ctx.svc.bulkUpdate({ ids: [ctx.X, ctx.Y], changes: { companies: [ctx.B] }, dry_run: true }, null, { manager: ctx.runner.manager, tenantId: ctx.tenantId } as any);
    assert.deepEqual({ changes: count.changes, refused: count.refused }, { changes: 1, refused: { company_removal_has_effects: 1 } },
      'Xerus is refused, Yole (no interface) changes');
  });
}

/** A deletion counts the links of its bindings to network flows, which go with the bindings. */
async function testConnectionLinks() {
  await inTenant(async (ctx) => {
    const deleted = await ctx.intf('Deleted, Armor only', ctx.X, ctx.Z, [ctx.A]);
    const q = (text: string, params: unknown[]) => ctx.runner.query(text, params);
    const instance = async (appId: string) => (await q(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [ctx.tenantId, appId]))[0].id;
    const [leg] = await q(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [ctx.tenantId, deleted]);
    const [binding] = await q(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $5, $6) RETURNING id`, [ctx.tenantId, deleted, leg.id, await instance(ctx.X), await instance(ctx.Z),
        await interfaceInstanceOf(ctx.runner, ctx.tenantId, deleted, 'prod')]);
    const flow = async (reference: string) => {
      const [connection] = await q(`INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, $2, $2, 'server_to_server') RETURNING id`, [ctx.tenantId, reference]);
      await q(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)`, [ctx.tenantId, binding.id, connection.id]);
    };
    await flow('CON-1');
    const body = { company_ids: [ctx.B] };
    const { removal } = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    assert.deepEqual([(removal.items[0]?.contents as InterfaceDeletionContents | undefined)?.bindings, removal.items[0]?.contents?.connection_links], [1, 1], 'the binding and its network flow');
    await flow('CON-2');
    await assert.rejects(() => ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: removal.fingerprint }, ctx.admin, m(ctx)),
      (error: any) => codeOf(error) === 'APPLICATION_COMPANY_REMOVAL_CHANGED', 'a network flow linked since the preview changes the thread');
  });
}

/** A restriction left with links out of rule only counts as emptied: the interface is deleted. */
async function testOutOfRuleLinksOnly() {
  await inTenant(async (ctx) => {
    const [other] = await ctx.runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Cornouaille', 'FR', 'Quimper') RETURNING id::text AS id`, [ctx.tenantId]);
    const legacy = await ctx.intf('Armor and a link out of rule', ctx.X, ctx.Z, [ctx.A, other.id]);
    const body = { company_ids: [ctx.B] };
    const { removal } = await ctx.owners.previewCompaniesAndDepartments(ctx.X, body, ctx.admin, m(ctx));
    assert.deepEqual(removal.items.map((item) => [item.id, item.action]), [[legacy, 'delete']], 'the preview shows the deletion');
    await ctx.owners.replaceCompaniesAndDepartments(ctx.X, { ...body, removal_fingerprint: removal.fingerprint }, ctx.admin, m(ctx));
    assert.equal(await exists(ctx, legacy), false, 'never left restricted to a company of neither application');
  });
}

void runSpecs('application-company-removal', [
  ['thread, run and refusals', testThreadAndRun],
  ['fingerprint and rights', testFingerprintAndRights],
  ['change in bulk', testBulkRefuses],
  ['network flows of a deletion', testConnectionLinks],
  ['restriction left with links out of rule only', testOutOfRuleLinksOnly],
]);
