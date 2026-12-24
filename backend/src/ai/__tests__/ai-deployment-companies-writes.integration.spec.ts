// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, EntityManager } from 'typeorm';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';

// Kad writes the companies and the name of an application's deployments, through the Deployments
// tab's service, after a card the person approves:
// - a creation with its companies and name, the card naming the deployment by its label;
// - a deployment designated by its company ("the production of Bretagne SAS"); several answering,
//   the refusal lists their labels; a server attached the same way;
// - a company leaving a deployment (a shared deployment given companies included), or an interface's
//   restriction, takes the bindings it would no longer serve: the card lists them, the approval runs them with its fingerprint, refused when
//   they changed since the card; such a card is not undone;
// - its last company removed, or its deletion asked, a deployment goes with its servers, counted on
//   the card, run with the fingerprint, not undone;
// - a thread beyond the person's rights refuses the card at once; a reader writes nothing, and a
//   person who does not read the companies cannot name them.
// The AI surface checks are not under test: stubbed open.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-deployment-companies-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const WRITER = { applications: 'admin', infrastructure: 'admin', companies: 'reader', ai_chat: 'member' } as const;
const READER = { applications: 'reader', infrastructure: 'admin', companies: 'reader', ai_chat: 'member' } as const;
const NO_COMPANIES = { applications: 'admin', infrastructure: 'admin', ai_chat: 'member' } as const;
const NO_SERVERS = { applications: 'admin', infrastructure: 'reader', companies: 'reader', ai_chat: 'member' } as const;

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-deployment-companies-writes.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { AiPolicyService } = require('../ai-policy.service');
  const { AiMutationPreview } = require('../ai-mutation-preview.entity');
  const { AiRelationMutationSupportService } = require('../mutation/ai-relation-mutation-support.service');
  const { purgeTenantTables } = require('../../admin/tenants/tenant-data-purge');
  const { TENANT_PURGE_TABLES } = require('../../admin/tenants/tenant-purge.inventory');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  const dataSource = app.get(DataSource);
  const previews: any = app.get(AiMutationPreviewService);
  const relations: any = app.get(AiRelationMutationSupportService);
  const tenantId = randomUUID();

  const inTenant = async <T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
      const value = await fn(runner.manager);
      await runner.commitTransaction();
      return value;
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  };
  const id = async (manager: EntityManager, sql: string, params: unknown[]): Promise<string> => String((await manager.query(`${sql} RETURNING id`, params))[0].id);

  try {
    await dataSource.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `ai-dep-companies-${tenantId.slice(0, 8)}`, `ai-dep-companies-${tenantId.slice(0, 8)}`],
    );
    const s = await inTenant(async (m) => {
      const user = async (key: string, permissions: Record<string, string>) => {
        const roleId = await id(m, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2)`, [tenantId, key]);
        for (const [resource, level] of Object.entries(permissions)) {
          await m.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
        }
        const userId = await id(m,
          `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Tester', $4, 'enabled')`,
          [tenantId, `${key.toLowerCase()}-${tenantId.slice(0, 8)}@example.test`, key, roleId]);
        await m.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`, [tenantId, userId, roleId]);
        return userId;
      };
      const company = (name: string) => id(m, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest')`, [tenantId, name]);
      const A = await company('Armor SA');
      const B = await company('Bretagne SAS');
      const C = await company('Cornouaille SARL');
      const application = async (name: string, ref: string, companies: string[]) => {
        const appId = await id(m, `INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, $2, $3, 'enabled')`, [tenantId, name, ref]);
        for (const companyId of companies) await m.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, appId, companyId]);
        return appId;
      };
      const ledger = await application('Ledger', 'APP-1', [A, B, C]);
      const mill = await application('Mill', 'APP-2', [A, B]);
      const deployment = async (appId: string, environment: string, companies: string[], name: string | null = null) => {
        const deploymentId = await id(m, `INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4)`, [tenantId, appId, environment, name]);
        for (const companyId of companies) {
          await m.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, appId, deploymentId, companyId]);
        }
        return deploymentId;
      };
      const prodA = await deployment(ledger, 'prod', [A]);
      const prodB = await deployment(ledger, 'prod', [B]);
      const group = await deployment(ledger, 'prod', [], 'Group');
      await deployment(ledger, 'qa', []);
      const millProd = await deployment(mill, 'prod', []);
      const server = (name: string) => id(m,
        `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, created_at, updated_at) VALUES ($1, $2, 'physical_server', 'on_premise', 'prod', 'active', now(), now())`,
        [tenantId, name]);
      const srvX = await server('srv-x');
      const srvA = await server('srv-a');
      await m.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')`, [tenantId, prodA, srvA]);
      const intf = async (name: string, restriction: string[]) => {
        const intfId = await id(m,
          `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
           VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active')`, [tenantId, name, ledger, mill]);
        for (const companyId of restriction) await m.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, intfId, companyId]);
        const leg = await id(m,
          `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
           VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0)`, [tenantId, intfId]);
        return { id: intfId, leg };
      };
      const bind = async (target: { id: string; leg: string }, source: string) => id(m,
        `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
         VALUES ($1, $2, $3, 'prod', $4, $5, $6)`,
        [tenantId, target.id, target.leg, source, millProd, await interfaceInstanceOf(m, tenantId, target.id, 'prod')]);
      // I1 (computed: Armor SA and Bretagne SAS) bound from Bretagne SAS's production; I2 restricted to both, bound from Armor SA's.
      const I1 = await intf('Orders', []);
      const I2 = await intf('Invoices', [A, B]);
      const I3 = await intf('Payments', []);
      const i1Binding = await bind(I1, prodB);
      const i2Binding = await bind(I2, prodA);
      // I4 restricted to Armor SA, bound from the shared Group production.
      const I4 = await intf('Settlements', [A]);
      const i4Binding = await bind(I4, group);
      return {
        A, B, C, ledger, prodA, prodB, group, srvX, I1, I2, I3, i1Binding, i2Binding, i4Binding, bind,
        writer: await user('Writer', WRITER),
        reader: await user('Reader', READER),
        blind: await user('Blind', NO_COMPANIES),
        noServers: await user('NoServers', NO_SERVERS),
      };
    });
    const ctx = (manager: EntityManager, userId: string = s.writer) => ({
      tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, manager, conversationId: null,
    });
    const card = (input: Record<string, unknown>, userId?: string): Promise<any> =>
      inTenant((m) => previews.createPreview(ctx(m, userId), 'update_entity_relations', { entity_type: 'applications', ref: 'APP-1', ...input }));
    const approve = (preview: any): Promise<any> => inTenant((m) => previews.executePreview(ctx(m), preview.preview_id));
    const stored = (preview: any): Promise<any> => inTenant((m) => m.getRepository(AiMutationPreview).findOne({ where: { id: preview.preview_id } }));
    const refusal = async (fn: () => Promise<unknown>): Promise<any> => {
      const error = await fn().then(() => null, (caught: any) => caught);
      assert.ok(error, 'refused');
      return error;
    };
    const deploymentsOf = (appId: string): Promise<Array<{ id: string; environment: string; name: string | null; companies: string[] }>> => inTenant((m) => m.query(
      `SELECT d.id::text AS id, d.environment, d.name,
              COALESCE((SELECT array_agg(c.name ORDER BY c.name) FROM app_instance_companies l JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
                         WHERE l.tenant_id = d.tenant_id AND l.app_instance_id = d.id), '{}') AS companies
         FROM app_instances d WHERE d.tenant_id = $1 AND d.application_id = $2`, [tenantId, appId]));
    const bindingExists = async (bindingId: string) => (await inTenant((m) => m.query(`SELECT 1 FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [tenantId, bindingId]))).length > 0;
    const changed = (preview: any) => Object.fromEntries(Object.entries(preview.changes).map(([field, change]: [string, any]) => [field, [change.from, change.to]]));

    // A creation with its name and companies: the card names it by its label, its companies whole.
    const create = await card({ relation: 'deployments', add: [{ environment: 'prod', name: 'Europe', companies: ['Armor SA', 'Cornouaille SARL'] }] });
    assert.equal(create.status, 'pending');
    assert.deepEqual(changed(create).companies, [null, 'Armor SA, Cornouaille SARL']);
    assert.deepEqual(changed(create).name, [null, 'Europe']);
    assert.match(create.summary, /Create a deployment of application "APP-1 - Ledger" \(Prod · Europe · Armor SA, Cornouaille SARL\)/);
    const french = relations.presentPreview(await stored(create), 'fr');
    assert.match(french.summary, /Prod · Europe · Armor SA, Cornouaille SARL/, french.summary);
    assert.equal((await approve(create)).status, 'executed');
    const europe = (await deploymentsOf(s.ledger)).find((d) => d.name === 'Europe');
    assert.deepEqual(europe?.companies, ['Armor SA', 'Cornouaille SARL'], 'created with its companies');
    // A shared one, said in plain words on the card, in the person's language.
    const shared = await card({ relation: 'deployments', add: [{ environment: 'dev', name: 'Lab', shared: true }] });
    assert.deepEqual(changed(shared).companies, [null, 'all companies of the application']);
    assert.deepEqual(relations.presentPreview(await stored(shared), 'fr').changes.companies.to, 'toutes les sociétés de l\'application');
    console.log('  creation with companies and name, named by its label: OK');

    // "The production of Bretagne SAS": the deployment of that company; Armor SA's two productions of one company each tie.
    const byCompany = await card({ relation: 'deployments', add: [{ environment: 'prod', company: 'Bretagne SAS', notes: 'Rennes' }] });
    assert.deepEqual(changed(byCompany).notes, [null, 'Rennes']);
    assert.match(byCompany.summary, /Prod · Bretagne SAS/);
    assert.equal((await approve(byCompany)).status, 'executed');
    const asia = await card({ relation: 'deployments', add: [{ environment: 'prod', name: 'Asia', companies: ['Armor SA'] }] });
    assert.equal((await approve(asia)).status, 'executed');
    const tie = await refusal(() => card({ relation: 'deployments', add: [{ environment: 'prod', company: 'Armor SA', notes: 'x' }] }));
    for (const label of ['prod · Armor SA', 'prod · Asia · Armor SA']) assert.ok(String(tie.message).includes(label), `the tie lists ${label}: ${tie.message}`);
    assert.match(String(tie.message), /Ask the person which one/);
    console.log('  designated by company, a tie listing the labels: OK');

    // A server attached to the production of a company.
    const attach = await card({ relation: 'asset_assignments', add: [{ environment: 'prod', company: 'Bretagne SAS', asset_ref: 'srv-x', role: 'app' }] });
    assert.equal((await approve(attach)).status, 'executed');
    const [assignment] = await inTenant((m) => m.query(`SELECT app_instance_id::text AS id FROM app_asset_assignments WHERE tenant_id = $1 AND asset_id = $2`, [tenantId, s.srvX]));
    assert.equal(assignment.id, s.prodB, 'on the production of Bretagne SAS');
    const tied = await refusal(() => card({ relation: 'asset_assignments', add: [{ environment: 'prod', company: 'Armor SA', asset_ref: 'srv-x', role: 'db' }] }));
    assert.match(String(tied.message), /Ask the person which one/);
    console.log('  a server attached by the company of its deployment: OK');

    // A company leaving a deployment: the bindings it would no longer serve are on the card.
    const narrow = await card({ relation: 'deployments', add: [{ deployment_id: s.prodB, companies: ['Cornouaille SARL'] }] });
    assert.deepEqual(changed(narrow).companies, ['Bretagne SAS', 'Cornouaille SARL']);
    assert.match(String(changed(narrow).bindings_deleted?.[0]), /Orders \(Prod · Bretagne SAS\)/, JSON.stringify(narrow.changes));
    assert.ok(await bindingExists(s.i1Binding), 'the card deletes nothing');
    // Another binding it would delete appears before the approval: refused, nothing written.
    const extra = await inTenant(async (m) => m.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       SELECT $1, $2, $3, 'prod', $4, target_instance_id, $6 FROM interface_bindings WHERE id = $5 RETURNING id, interface_instance_id`,
      [tenantId, s.I3.id, s.I3.leg, s.prodB, s.i1Binding, await interfaceInstanceOf(m, tenantId, s.I3.id, 'prod')]));
    const stale = await approve(narrow);
    assert.equal(stale.status, 'failed');
    assert.match(String(stale.error_message), /changed after the preview/);
    assert.ok(await bindingExists(s.i1Binding), 'a refused card deletes nothing');
    await inTenant(async (m) => {
      await m.query(`DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [tenantId, extra[0].id]);
      await m.query(`DELETE FROM interface_instances WHERE tenant_id = $1 AND id = $2`, [tenantId, extra[0].interface_instance_id]);
    });
    const again = await card({ relation: 'deployments', add: [{ deployment_id: s.prodB, companies: ['Cornouaille SARL'] }] });
    assert.equal((await approve(again)).status, 'executed');
    assert.equal(await bindingExists(s.i1Binding), false, 'the binding goes with the approval');
    assert.deepEqual((await deploymentsOf(s.ledger)).find((d) => d.id === s.prodB)?.companies, ['Cornouaille SARL']);
    const sources = await inTenant((m) => m.query(
      `SELECT DISTINCT source, source_ref FROM audit_log WHERE tenant_id = $1 AND table_name IN ('interface_bindings', 'app_instance_companies') AND record_id IN ($2, $3) AND action <> 'create'`,
      [tenantId, s.i1Binding, s.prodB]));
    assert.deepEqual(sources.map((row: any) => [row.source, row.source_ref]), [['ai_chat', again.preview_id]], 'every change by the card');
    const executed = await stored(again);
    const undo = await refusal(() => inTenant((m) => relations.prepareReversePreview(ctx(m), executed)));
    assert.match(String(undo.message), /cannot be undone/);
    console.log('  a company leaving a deployment: its bindings on the card, a stale fingerprint refused, not undone: OK');

    // A shared deployment given a company serves fewer: the binding it no longer serves is on the card.
    const narrowShared = await card({ relation: 'deployments', add: [{ deployment_id: s.group, companies: ['Cornouaille SARL'] }] });
    assert.match(String(changed(narrowShared).bindings_deleted?.[0]), /Settlements \(Prod · Group/, JSON.stringify(narrowShared.changes));
    assert.ok(await bindingExists(s.i4Binding), 'the card deletes nothing');
    assert.ok((await stored(narrowShared)).mutation_input?.thread_removal?.fingerprint, 'the card holds the thread\'s fingerprint');
    assert.equal((await approve(narrowShared)).status, 'executed');
    const sharedRun = await stored(narrowShared);
    assert.equal(await bindingExists(s.i4Binding), false, 'the binding goes with the approval');
    assert.deepEqual((await deploymentsOf(s.ledger)).find((d) => d.id === s.group)?.companies, ['Cornouaille SARL']);
    const sharedUndo = await refusal(() => inTenant((m) => relations.prepareReversePreview(ctx(m), sharedRun)));
    assert.match(String(sharedUndo.message), /cannot be undone/);
    console.log('  a shared deployment given a company: its bindings on the card, not undone: OK');

    // An interface's restriction narrowed: its binding out of the new restriction goes with it.
    const restrict: any = await inTenant((m) => previews.createPreview(ctx(m), 'update_entity_relations', { entity_type: 'interfaces', ref: s.I2.id, relation: 'companies', remove: ['Armor SA'] }));
    assert.match(String(changed(restrict).bindings_deleted?.[0]), /Invoices \(Prod · Armor SA\)/, JSON.stringify(restrict.changes));
    assert.equal((await approve(restrict)).status, 'executed');
    assert.equal(await bindingExists(s.i2Binding), false, 'the binding goes with the restriction');
    console.log('  an interface\'s restriction with its bindings: OK');

    // Its last company removed: the deployment goes with its server, counted on the card; refused
    // at once beyond the person's rights; run with its fingerprint; not undone.
    const emptiedBlocked = await refusal(() => card({ relation: 'deployments', add: [{ deployment_id: s.prodB, companies: [] }] }, s.noServers));
    assert.equal(emptiedBlocked.getStatus?.(), 403, emptiedBlocked.message);
    const emptied = await card({ relation: 'deployments', add: [{ deployment_id: s.prodB, companies: [] }] });
    assert.match(emptied.summary, /^Delete a deployment of application "APP-1 - Ledger"/, emptied.summary);
    assert.deepEqual(emptied.changes.deployments_deleted?.relation_items?.from?.[0]?.contents, { server_assignments: 1 }, JSON.stringify(emptied.changes));
    assert.ok((await stored(emptied)).mutation_input?.thread_removal?.fingerprint, 'the card holds the thread\'s fingerprint');
    assert.ok((await deploymentsOf(s.ledger)).some((d) => d.id === s.prodB), 'the card deletes nothing');
    assert.equal((await approve(emptied)).status, 'executed');
    assert.ok(!(await deploymentsOf(s.ledger)).some((d) => d.id === s.prodB), 'the deployment goes with the approval');
    const [left] = await inTenant((m) => m.query(`SELECT count(*)::int AS n FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = $2`, [tenantId, s.prodB]));
    assert.equal(left.n, 0, 'its server assignment goes with it');
    const emptiedUndo = await refusal(() => inTenant(async (m) => relations.prepareReversePreview(ctx(m), await stored(emptied))));
    assert.match(String(emptiedUndo.message), /cannot be undone: the deployment was deleted/);
    // Its deletion asked directly takes the same way, its server counted.
    const removed = await card({ relation: 'deployments', remove: [{ deployment_id: s.prodA }] });
    // Asked directly, its line does not say its only company was removed.
    assert.equal(removed.changes.deployments_deleted, undefined, JSON.stringify(removed.changes));
    assert.equal(removed.changes.deployments_deleted_direct?.label, 'Deployments deleted, with their interface flows and server assignments');
    assert.deepEqual(removed.changes.deployments_deleted_direct?.relation_items?.from?.[0]?.contents, { server_assignments: 1 }, JSON.stringify(removed.changes));
    // The English text for the model agrees in number.
    assert.match(String(removed.changes.deployments_deleted_direct?.from), /\(1 server assignment\)$/, JSON.stringify(removed.changes));
    assert.equal(emptied.changes.deployments_deleted?.label, 'Deployments deleted, their only company removed, with their interface flows and server assignments');
    // A deletion card shows the deletion and what it takes, no field emptied one by one.
    for (const deletion of [emptied, removed]) {
      const fields = Object.keys(deletion.changes).filter((key) => !/_deleted(_direct)?$/.test(key));
      assert.deepEqual(fields, [], JSON.stringify(deletion.changes));
    }
    assert.ok((await stored(removed)).mutation_input?.thread_removal?.fingerprint, 'the deletion holds the thread\'s fingerprint');
    console.log('  its last company removed, or its deletion asked: the deployment deleted with its server, counted, not undone: OK');

    // A thread beyond the person's rights: removing Armor SA deletes Armor SA's production and its server.
    const blocked = await refusal(() => card({ relation: 'companies', remove: ['Armor SA'] }, s.noServers));
    assert.equal(blocked.getStatus?.(), 403, blocked.message);
    assert.match(String(blocked.message), /member level on infrastructure/);
    // A reader writes nothing; a person who does not read the companies cannot name them.
    const reader = await refusal(() => card({ relation: 'deployments', add: [{ environment: 'test', companies: ['Armor SA'] }] }, s.reader));
    assert.equal(reader.getStatus?.(), 403, reader.message);
    const blind = await refusal(() => card({ relation: 'deployments', add: [{ environment: 'test', companies: ['Armor SA'] }] }, s.blind));
    assert.equal(blind.getStatus?.(), 403, blind.message);
    assert.match(String(blind.message), /right on companies/);
    console.log('  blocker, reader and companies withheld refused at the card: OK');
    console.log('ai-deployment-companies-writes.integration.spec: ok');
  } finally {
    await inTenant((m) => purgeTenantTables(m, TENANT_PURGE_TABLES)).catch((error) => console.error(`could not purge ${tenantId}:`, error));
    await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch((error) => console.error(`could not delete ${tenantId}:`, error));
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
