import 'dotenv/config';
import 'reflect-metadata';
import { seed, type World } from '../../app-instances/__tests__/two-productions.fixtures';
import { Application } from '../../applications/application.entity';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfacesCrudService } from '../services/interfaces-crud.service';
import { interfaceInstanceOf } from './interface-seed-helpers';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import type { InterfaceUsageReader } from '../services/interfaces-base.service';

/**
 * Duplicating an interface for a company (`interface-copy-for-company.ts`). Ledger (Armor A, Bretagne
 * B) runs Production A, Production B, a shared Production "Group" and a shared QA; Vault (A, B) runs a
 * Production of A only and a shared QA. The interface Ledger → Vault is bound in production (Group →
 * Vault A) and in QA.
 */

type Ctx = World & { crud: InterfacesCrudService; intf: string; vaultA: string; vaultQa: string; reader: InterfaceUsageReader };

async function inWorld(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'copy-company');
    const q = (text: string, params: unknown[]) => runner.query(text, params);
    const [vault] = await q(`INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, 'Vault', 'APP-2', 'enabled') RETURNING id::text AS id`, [w.tenantId]);
    for (const id of [w.A, w.B]) await q(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [w.tenantId, vault.id, id]);
    const [vaultA] = await q(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id::text AS id`, [w.tenantId, vault.id]);
    await q(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [w.tenantId, vault.id, vaultA.id, w.A]);
    const [vaultQa] = await q(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'qa') RETURNING id::text AS id`, [w.tenantId, vault.id]);
    const [intf] = await q(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Ledger to Vault', 'Purpose', $2, $3, 'master_data', 'direct', 'active') RETURNING id::text AS id`, [w.tenantId, w.app, vault.id]);
    const [leg] = await q(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [w.tenantId, intf.id]);
    const bind = async (environment: string, source: string, target: string) => q(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [w.tenantId, intf.id, leg.id, environment, source, target, await interfaceInstanceOf(runner, w.tenantId, intf.id, environment)]);
    await bind('prod', w.prodGroup, vaultA.id);
    await bind('qa', w.qa, vaultQa.id);
    const m = runner.manager;
    const crud = new InterfacesCrudService(
      m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication), m.getRepository(Application),
      m.getRepository(InterfaceBinding), { lockSettingsForWrite: async () => {} } as any, new AuditService(m.getRepository(AuditLog)),
      { copyInterfaceSpecification: async () => undefined } as any, { cloneInterfaceMappings: async () => undefined } as any, {} as any,
    );
    const permissions = { applications: 'member', infrastructure: 'reader', companies: 'reader' } as const;
    const person = await seedPerson(runner, w.tenantId, { first: 'Ada', last: 'Copy' }, permissions);
    const reader = { tenantId: w.tenantId, userId: person.id, permissions, isAdmin: false };
    await fn({ ...w, crud, intf: intf.id, vaultA: vaultA.id, vaultQa: vaultQa.id, reader });
  });
}

const m = (ctx: Ctx) => ({ manager: ctx.manager, usageReader: ctx.reader });
const bindingsOf = async (ctx: Ctx, id: string) => (await ctx.manager.query(
  `SELECT environment, source_instance_id::text AS source, target_instance_id::text AS target FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY environment`,
  [ctx.tenantId, id],
)).map((row: any) => [row.environment, row.source, row.target]);

async function testCopied() {
  await inWorld(async (ctx) => {
    const coverage = await ctx.crud.get(ctx.intf, { include: 'environment_coverage' }, { manager: ctx.manager });
    assert.deepEqual(coverage.environment_coverage, {
      total_legs: 1, environments: [{ environment: 'prod', linked_legs: 1 }, { environment: 'qa', linked_legs: 1 }],
    });
    const plan = await ctx.crud.previewDuplicate(ctx.intf, { company_id: ctx.A }, m(ctx));
    assert.equal(plan.company.name, 'Armor SA');
    assert.deepEqual(plan.bindings.map((b) => [b.environment, b.copied, b.source?.id, b.target?.id]),
      [['prod', true, ctx.prodA, ctx.vaultA], ['qa', true, ctx.qa, ctx.vaultQa]], 'each binding moves onto the deployment of Armor');
    assert.deepEqual(plan.bindings[0].source?.companies.map((c) => c.id), [ctx.A], 'named with the pieces of its label');
    const [role] = await ctx.manager.query(
      `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Interface owner') RETURNING id`, [ctx.tenantId],
    );
    const [actor] = await ctx.manager.query(
      `INSERT INTO users (tenant_id, role_id, email, first_name, last_name, locale)
       VALUES ($1, $2, 'owner@example.test', 'Anne', 'Dupont', 'fr') RETURNING id`, [ctx.tenantId, role.id],
    );
    const copy = await ctx.crud.duplicate(ctx.intf, ctx.tenantId, actor.id, { ...m(ctx), copyBindings: true, companyId: ctx.A, fingerprint: plan.fingerprint });
    assert.equal(copy.name, 'Ledger to Vault - copie');
    const restriction = (await ctx.manager.query(`SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2`, [ctx.tenantId, copy.id]))
      .map((row: { id: string }) => row.id);
    assert.deepEqual(restriction, [ctx.A], 'the copy is restricted to Armor');
    assert.deepEqual(await bindingsOf(ctx, copy.id), [['prod', ctx.prodA, ctx.vaultA], ['qa', ctx.qa, ctx.vaultQa]]);
  });
}

async function testNoDeploymentAndTie() {
  await inWorld(async (ctx) => {
    // Vault serves Bretagne in no production: that binding is left out.
    const forB = await ctx.crud.previewDuplicate(ctx.intf, { company_id: ctx.B }, m(ctx));
    assert.deepEqual(forB.bindings.map((b) => [b.environment, b.copied, b.reason, b.side]), [['prod', false, 'no_deployment', 'target'], ['qa', true, null, null]]);
    const copyB = await ctx.crud.duplicate(ctx.intf, ctx.tenantId, null, { ...m(ctx), copyBindings: true, companyId: ctx.B, fingerprint: forB.fingerprint });
    const copiedGroups = await ctx.manager.query(
      `SELECT p.environment, count(b.id)::int AS n FROM interface_instances p
         LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
        WHERE p.tenant_id = $1 AND p.interface_id = $2 GROUP BY p.id`, [ctx.tenantId, copyB.id],
    );
    assert.deepEqual(copiedGroups, [{ environment: 'qa', n: 1 }], 'no empty parent for a skipped binding');
    assert.deepEqual(await bindingsOf(ctx, copyB.id), [['qa', ctx.qa, ctx.vaultQa]], 'only what the preview said is copied');

    // Two productions of Armor alone: a tie, the binding is left out with the candidates.
    const [bis] = await ctx.manager.query(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Bis') RETURNING id::text AS id`, [ctx.tenantId, ctx.app]);
    await ctx.manager.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [ctx.tenantId, ctx.app, bis.id, ctx.A]);
    const forA = await ctx.crud.previewDuplicate(ctx.intf, { company_id: ctx.A }, m(ctx));
    assert.deepEqual([forA.bindings[0].copied, forA.bindings[0].reason, forA.bindings[0].side], [false, 'tie', 'source']);
    assert.deepEqual(forA.bindings[0].candidates.map((d) => d.id).sort(), [ctx.prodA, bis.id].sort());
  });
}

/** Two productions the whole group shares: a company does not tell them apart, the copy stays on the one of the original. */
async function testSharedTwins() {
  await inWorld(async (ctx) => {
    const q = (text: string, ...params: unknown[]) => ctx.manager.query(text, [ctx.tenantId, ...params]);
    const [archive] = await q(`INSERT INTO applications (tenant_id, name, sequential_id, status, all_companies) VALUES ($1, 'Archive', 'APP-3', 'enabled', true) RETURNING id::text AS id`);
    const deploy = async (name: string) => (await q(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', $3) RETURNING id::text AS id`, archive.id, name))[0].id as string;
    const europe = await deploy('Europe'), asia = await deploy('Asia');
    await q(`UPDATE interfaces SET target_application_id = $3 WHERE tenant_id = $1 AND id = $2`, ctx.intf, archive.id);
    await q(`DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND environment = 'qa'`, ctx.intf);
    for (const target of [europe, asia]) {
      await q(`UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND interface_id = $2`, ctx.intf, target);
      const plan = await ctx.crud.previewDuplicate(ctx.intf, { company_id: ctx.A }, m(ctx));
      assert.deepEqual(plan.bindings.map((b) => [b.copied, b.reason, b.source?.id, b.target?.id]), [[true, null, ctx.prodA, target]]);
    }
    // A production of Armor alone comes first.
    const armor = await deploy('Armor');
    await q(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, archive.id, armor, ctx.A);
    const plan = await ctx.crud.previewDuplicate(ctx.intf, { company_id: ctx.A }, m(ctx));
    assert.deepEqual(plan.bindings.map((b) => [b.copied, b.target?.id]), [[true, armor]]);
    const copy = await ctx.crud.duplicate(ctx.intf, ctx.tenantId, null, { ...m(ctx), copyBindings: true, companyId: ctx.A, fingerprint: plan.fingerprint });
    assert.deepEqual(await bindingsOf(ctx, copy.id), [['prod', ctx.prodA, armor]]);
  });
}

async function testCompanyChecked() {
  await inWorld(async (ctx) => {
    const [other] = await ctx.manager.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Cornouaille', 'FR', 'Quimper') RETURNING id::text AS id`, [ctx.tenantId]);
    await assert.rejects(() => ctx.crud.previewDuplicate(ctx.intf, { company_id: other.id }, m(ctx)),
      (error: any) => error.getResponse().code === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS', 'a company of neither application (rule I2)');
    await assert.rejects(() => ctx.crud.previewDuplicate(ctx.intf, { company_id: 'x' }, m(ctx)),
      (error: any) => error.getResponse().code === 'INTERFACE_COMPANY_INVALID');
  });
}

void runSpecs('interface-copy-for-company', [
  ['copied onto the company deployment', testCopied],
  ['no deployment and a tie', testNoDeploymentAndTie],
  ['shared deployments are kept', testSharedTwins],
  ['the company is checked', testCompanyChecked],
]);
