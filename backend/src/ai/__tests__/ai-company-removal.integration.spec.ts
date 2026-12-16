import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../../applications/application.entity';
import { ApplicationsOwnersService } from '../../applications/services/applications-owners.service';
import { INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE, INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE } from '../../applications/application-company-removal';
import { Features } from '../../config/features';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfacesCrudService } from '../../interfaces/services/interfaces-crud.service';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';
import { InterfaceBindingsManagementService } from '../../interfaces/services/interface-bindings.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { AiRelationMutationSupportService } from '../mutation/ai-relation-mutation-support.service';
import { AiTaskMutationSupportService } from '../mutation/ai-task-mutation-support.service';
import { AiBusinessRecordMutationSupportService } from '../mutation/ai-business-record-mutation-support.service';
import { ApplicationsService } from '../../applications/services/applications.service';
import { ApplicationsListService } from '../../applications/services/applications-list.service';
import { ApplicationsCrudService } from '../../applications/services/applications-crud.service';

/**
 * Kad's cards on the companies of applications and interfaces: removing a company of an application
 * shows its thread (`application-company-removal.ts`) and the approval runs it whole; a thread
 * beyond the person's rights refuses the card; the restriction of an interface is written by its
 * service, rule I2 refused at the preview.
 */

type Env = {
  m: EntityManager;
  tenantId: string;
  kad: AiRelationMutationSupportService;
  owners: ApplicationsOwnersService;
  records: AiBusinessRecordMutationSupportService;
  company: (name: string) => Promise<string>;
  app: (name: string, companies: string[]) => Promise<string>;
  intf: (name: string, source: string, target: string, restriction: string[]) => Promise<string>;
  user: (role: string, level: string | null) => Promise<string>;
};

async function inTenant(fn: (env: Env) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const m = runner.manager;
    const tenantId = await seedTenant(runner, 'kad-co-removal');
    const audit = new AuditService(m.getRepository(AuditLog));
    const settings = new ItOpsSettingsService(m.getRepository(Tenant), m.getRepository(Location), audit);
    const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication),
      m.getRepository(Application), m.getRepository(InterfaceBinding), settings] as const;
    const interfacesCrud = new InterfacesCrudService(...repos, audit, { deleteForEntity: async () => {} } as any, {} as any, {} as any);
    const bindings = new InterfaceBindingsManagementService(...repos, audit);
    const interfaces = { deleteForCompanyRemoval: interfacesCrud.deleteForCompanyRemoval.bind(interfacesCrud), bulkReplaceCompanies: bindings.bulkReplaceCompanies.bind(bindings), previewCompanies: bindings.previewCompanies.bind(bindings) };
    const owners = new ApplicationsOwnersService(m.getRepository(Application), audit, interfaces as any);
    const kad = new AiRelationMutationSupportService(audit, undefined as any, new AiTaskMutationSupportService(), settings,
      undefined, undefined, undefined, undefined, owners, interfaces as any);
    const repo = m.getRepository(Application);
    const applications = new ApplicationsService(new ApplicationsListService(repo), new ApplicationsCrudService(repo, audit, null as any, settings, null as any), owners,
      null as any, null as any, null as any, null as any);
    const records = new AiBusinessRecordMutationSupportService(applications, {} as any, {} as any, {} as any, {} as any, {} as any, settings,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const one = async (sql: string, params: unknown[]) => String((await m.query(sql, params))[0].id);
    const company: Env['company'] = (name) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
    const app: Env['app'] = async (name, companies) => {
      const id = await one(`INSERT INTO applications (tenant_id, name, sequential_id) VALUES ($1, $2, $3) RETURNING id`, [tenantId, name, `APP-${name.length}${name.charCodeAt(0)}`]);
      for (const companyId of companies) await m.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
      return id;
    };
    const intf: Env['intf'] = async (name, source, target, restriction) => {
      const id = await one(
        `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
         VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active') RETURNING id`,
        [tenantId, name, source, target],
      );
      for (const companyId of restriction) await m.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
      return id;
    };
    const user: Env['user'] = async (role, level) => {
      const roleId = await one(
        `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at) VALUES ($1, $2, $2, false, false, now(), now()) RETURNING id`,
        [tenantId, role],
      );
      if (level) await m.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'applications', $3)`, [tenantId, roleId, level]);
      return one(
        `INSERT INTO users (tenant_id, first_name, last_name, email, role_id, mfa_enabled, status, created_at, updated_at)
         VALUES ($1, $2, 'Test', $3, $4, false, 'enabled', now(), now()) RETURNING id`,
        [tenantId, role, `${randomUUID().slice(0, 8)}@example.com`, roleId],
      );
    };
    await fn({ m, tenantId, kad, owners, records, company, app, intf, user });
  });
}

const preview = (prepared: any) => ({
  id: randomUUID(), status: 'pending', target_entity_type: prepared.targetEntityType, target_entity_id: prepared.targetEntityId,
  mutation_input: prepared.mutationInput, current_values: prepared.currentValues,
}) as any;

async function testApplicationCompanyRemoval() {
  await inTenant(async (env) => {
    const A = await env.company('Armor');
    const B = await env.company('Breizh');
    const X = await env.app('Xerus', [A, B]);
    const Z = await env.app('Zephyr', [B]);
    const gone = await env.intf('Armor feed', X, Z, [A]);
    const narrowed = await env.intf('Both feed', X, Z, [A, B]);
    const member = await env.user('Apps member', 'member');
    const admin = await env.user('Administrator', null);
    const ask = { entity_type: 'applications' as const, ref: X, relation: 'companies', remove: [A] };

    await assert.rejects(() => env.kad.prepareUpdatePreview({ manager: env.m, tenantId: env.tenantId, userId: member } as any, ask),
      (error: any) => error.getStatus() === 403 && /deletes the interfaces/.test(error.message), 'a deletion beyond the person\'s rights refuses the card');

    await env.m.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0)`, [env.tenantId, gone]);
    const context = { manager: env.m, tenantId: env.tenantId, userId: admin } as any;
    const prepared = await env.kad.prepareUpdatePreview(context, ask);
    const card = env.kad.presentPreview(preview(prepared));
    assert.match(String(card.changes.interfaces_deleted?.from), /Armor feed \(1 leg\)/, 'the card names the interface deleted, for the model in English');
    // The card words the contents in the person's language: the item keeps the name alone and the counts apart.
    const deletedItem = card.changes.interfaces_deleted?.relation_items?.from[0];
    assert.match(String(deletedItem?.name), /Armor feed$/, 'the name alone');
    assert.deepEqual(deletedItem?.contents, { legs: 1 }, 'the counts above zero');
    assert.match(String(card.changes.interfaces_restricted?.from), /Both feed \(Armor\)/, 'and the one that loses the company');

    await env.kad.executePreview(context, preview(prepared));
    assert.equal((await env.m.query(`SELECT 1 FROM interfaces WHERE tenant_id = $1 AND id = $2`, [env.tenantId, gone])).length, 0, 'deleted');
    assert.deepEqual((await env.m.query(`SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2`, [env.tenantId, narrowed])).map((r: any) => r.id), [B]);
    const sources: Array<{ source: string }> = await env.m.query(
      `SELECT DISTINCT source FROM audit_log WHERE tenant_id = $1 AND record_id = ANY($2::uuid[])`, [env.tenantId, [X, gone, narrowed]]);
    assert.deepEqual(sources.map((row) => row.source), ['ai_chat'], 'every change under the card\'s source');

    // Giving the company back would not bring the interfaces back: the card is not undone.
    await assert.rejects(() => env.kad.prepareReversePreview(context, { ...preview(prepared), status: 'executed' }),
      (error: any) => error.getStatus() === 400 && /cannot be undone/.test(error.message), 'a card that ran its thread is not undone');
    // A card of the same relation without a thread still is.
    const added = await env.kad.prepareUpdatePreview(context, { ...ask, remove: [], add: [A] });
    await env.kad.executePreview(context, preview(added));
    const reverse = await env.kad.prepareReversePreview(context, { ...preview(added), status: 'executed' });
    assert.deepEqual((reverse.mutationInput.next_items as any[]).map((item) => item.payload.company_id), [B], 'the other cards are undone');
  });
}

async function testInterfaceRestriction() {
  await inTenant(async (env) => {
    const A = await env.company('Armor');
    const B = await env.company('Breizh');
    const C = await env.company('Cornouaille');
    const X = await env.app('Xerus', [A, B]);
    const Z = await env.app('Zephyr', [B]);
    const id = await env.intf('Feed', X, Z, []);
    const context = { manager: env.m, tenantId: env.tenantId, userId: await env.user('Administrator', null) } as any;
    await assert.rejects(() => env.kad.prepareUpdatePreview(context, { entity_type: 'interfaces', ref: 'Feed', relation: 'companies', add: [C] }),
      (error: any) => error.getResponse?.()?.code === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS', 'rule I2 refused at the preview');
    const prepared = await env.kad.prepareUpdatePreview(context, { entity_type: 'interfaces', ref: 'Feed', relation: 'companies', add: [A] });
    await env.kad.executePreview(context, preview(prepared));
    assert.deepEqual((await env.m.query(`SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2`, [env.tenantId, id])).map((r: any) => r.id), [A]);
    const [row] = await env.m.query(`SELECT source FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND table_name = 'interface_companies'`, [env.tenantId, id]);
    assert.equal(row?.source, 'ai_chat', 'written by its service under the card\'s source');
  });
}

async function testWholeGroup() {
  await inTenant(async (env) => {
    const A = await env.company('Armor');
    const B = await env.company('Breizh');
    const X = await env.app('Xerus', [A]);
    const Z = await env.app('Zephyr', [B]);
    const context = { manager: env.m, tenantId: env.tenantId, userId: await env.user('Administrator', null) } as any;
    const companiesOf = async () => (await env.m.query(`SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2 ORDER BY 1`, [env.tenantId, X]))
      .map((r: any) => r.id);
    const set = await env.records.prepareUpdatePreview(context, { entity_type: 'applications', ref: X, fields: { all_companies: true } } as any);
    await env.records.executePreview(context, preview(set));
    const [{ all_companies: on }] = await env.m.query(`SELECT all_companies FROM applications WHERE id = $1`, [X]);
    assert.equal(on, true, 'the whole group set');
    assert.deepEqual(await companiesOf(), [A, B].sort(), 'with every company');

    // Cleared, as the page's "Whole group" unticked: no company nor department stays, and the card says what goes.
    const [{ id: finance }] = await env.m.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Finance') RETURNING id`, [env.tenantId, A]);
    await env.m.query(`INSERT INTO application_departments (tenant_id, application_id, department_id) VALUES ($1, $2, $3)`, [env.tenantId, X, finance]);
    const feed = await env.intf('Armor feed', X, Z, [A]);
    const cleared = await env.records.prepareUpdatePreview(context, { entity_type: 'applications', ref: X, fields: { all_companies: false } } as any);
    const card = env.records.presentPreview(preview(cleared));
    assert.equal(card.changes.companies_removed?.from, 'Armor, Breizh', 'the card lists the companies removed');
    assert.equal(card.changes.departments_removed?.from, 'Finance', 'and the departments');
    assert.match(String(card.changes.interfaces_deleted?.from), /Armor feed/, 'and the interface its thread deletes');
    await env.records.executePreview(context, preview(cleared));
    const [{ all_companies: off }] = await env.m.query(`SELECT all_companies FROM applications WHERE id = $1`, [X]);
    assert.equal(off, false, 'cleared');
    assert.deepEqual(await companiesOf(), [], 'no company stays');
    assert.equal((await env.m.query(`SELECT 1 FROM application_departments WHERE tenant_id = $1 AND application_id = $2`, [env.tenantId, X])).length, 0, 'nor any department');
    assert.equal((await env.m.query(`SELECT 1 FROM interfaces WHERE tenant_id = $1 AND id = $2`, [env.tenantId, feed])).length, 0, 'the thread ran');
    await assert.rejects(() => env.records.prepareReverseUpdatePreview(context, { ...preview(cleared), status: 'executed' }),
      (error: any) => error.getStatus() === 400 && /cannot be undone/.test(error.message), 'a clearing that took departments or interfaces is not undone');
  });
}

async function linkAfterApprovalCheck() {
  await inTenant(async (env) => {
    const { m: manager, tenantId, owners, kad } = env;
    const company = await env.company('Armor');
    const keep = await env.company('Breizh');
    const source = await env.app('Xerus', [company, keep]);
    const target = await env.app('Zephyr', [keep]);
    const feed = await env.intf('Armor feed', source, target, [company]);
    const one = async (sql: string, ...args: string[]) => String((await manager.query(sql + ' RETURNING id', [tenantId, ...args]))[0].id);
    const deployment = (id: string) => one("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1,$2,'prod')", id);
    const leg = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
      integration_pattern, data_format, order_index) VALUES ($1,$2,'direct','source','target','schedule','batch','json',0)`, feed);
    const binding = await one(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id,
      target_instance_id, interface_instance_id) VALUES ($1,$2,$3,'prod',$4,$5,$6)`, feed, leg, await deployment(source), await deployment(target),
    await interfaceInstanceOf(manager, tenantId, feed, 'prod'));
    const connection = await one("INSERT INTO connections (tenant_id, name, topology) VALUES ($1,'Network','server_to_server')");
    const context = { manager, tenantId, userId: await env.user('Administrator', null) } as any;
    const prepared = await kad.prepareUpdatePreview(context, { entity_type: 'applications', ref: source, relation: 'companies', remove: [company] });
    // A connection writer can insert after Kad has read its comparison, before the removal locks the binding.
    const read = owners.previewCompanyRemoval.bind(owners);
    owners.previewCompanyRemoval = async (...args) => {
      owners.previewCompanyRemoval = read;
      const compared = await read(...args);
      await one('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1,$2,$3)', binding, connection);
      return compared;
    };
    await assert.rejects(kad.executePreview(context, preview(prepared)),
      (error: any) => error.getResponse?.()?.code === 'APPLICATION_COMPANY_REMOVAL_CHANGED');
    assert.deepEqual(await manager.query('SELECT connection_id FROM interface_connection_links WHERE tenant_id = $1', [tenantId]),
      [{ connection_id: connection }]);
  });
}

/** The refusals of an interface instance in a thread: a limited Business Contributor (403), a restriction left empty (400); nothing written. */
async function testInterfaceInstanceRefusals() {
  for (const code of ['INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE', 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED'] as const) {
    await inTenant(async (env) => {
      const A = await env.company('Armor');
      const B = await env.company('Breizh');
      const X = await env.app('Xerus', [A, B]);
      const Y = await env.app('Yole', [A, B]);
      const feed = await env.intf('Feed', X, Y, []);
      const one = async (sql: string, ...args: string[]) => String((await env.m.query(sql, [env.tenantId, ...args]))[0].id);
      const leg = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
        VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, feed);
      const path = await one(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, feed);
      const restriction = code === 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED' ? [B] : [A, B];
      await env.m.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) SELECT $1, $2, unnest($3::uuid[])`, [env.tenantId, path, restriction]);
      const deployment = (app: string) => one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, app);
      await env.m.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
        VALUES ($1, $2, $3, $4, 'prod', $5, $6)`, [env.tenantId, feed, path, leg, await deployment(X), await deployment(Y)]);
      const userId = code === 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE' ? await env.user('Business Contributor', 'member') : await env.user('Administrator', null);
      // The contributor finds the application through its participation.
      if (code === 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE') {
        await env.m.query(`INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [env.tenantId, Y, userId]);
      }
      const [{ named }] = await env.m.query(`SELECT COALESCE(NULLIF(interface_reference, ''), name) AS named FROM interfaces WHERE tenant_id = $1 AND id = $2`, [env.tenantId, feed]);
      const context = { manager: env.m, tenantId: env.tenantId, userId } as any;
      const [status, errorCode, message] = code === 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE'
        ? [403, 'BUSINESS_CONTRIBUTOR_SCOPE', INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE]
        : [400, undefined, INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE];
      await assert.rejects(() => env.kad.prepareUpdatePreview(context, { entity_type: 'applications', ref: Y, relation: 'companies', remove: [B] }), (error: any) => {
        assert.deepEqual([error.getStatus(), error.getResponse?.()?.code, error.message], [status, errorCode, `${message} Interfaces: ${named}. Nothing was proposed.`], code);
        return true;
      });
      const restricted = await env.m.query(`SELECT company_id::text AS id FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2 ORDER BY 1`, [env.tenantId, path]);
      const companies = await env.m.query(`SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2 ORDER BY 1`, [env.tenantId, Y]);
      const audit = await env.m.query(`SELECT 1 FROM audit_log WHERE tenant_id = $1`, [env.tenantId]);
      assert.deepEqual([restricted.map((row: any) => row.id), companies.map((row: any) => row.id), audit.length], [[...restriction].sort(), [A, B].sort(), 0], `${code}: nothing written`);
    });
  }
}

/**
 * The interface target model (IF08e): the card names the interface instance that loses the company and
 * the leg the thread leaves without a binding in an interface it keeps; the model off, neither line nor
 * stored step; a thread changed after the card refuses the approval; the approval runs it whole.
 */
async function testInstanceAndUnboundStepLines() {
  await inTenant(async (env) => {
    const A = await env.company('Armor');
    const B = await env.company('Breizh');
    const X = await env.app('Xerus', [A, B]);
    const Y = await env.app('Yole', [A, B]);
    const feed = await env.intf('Feed', X, Y, []);
    const one = async (sql: string, ...args: string[]) => String((await env.m.query(sql, [env.tenantId, ...args]))[0].id);
    const leg = (order: string) => one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', $3::int) RETURNING id`, feed, order);
    const [first, second, third] = [await leg('0'), await leg('1'), await leg('2')];
    const path = await one(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, feed);
    await env.m.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) SELECT $1, $2, unnest($3::uuid[])`, [env.tenantId, path, [A, B]]);
    const deployment = (app: string, name: string) => one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', $3) RETURNING id`, app, name);
    const [xProd, yProd, yBreizh] = [await deployment(X, 'Main'), await deployment(Y, 'Main'), await deployment(Y, 'Breizh only')];
    await env.m.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [env.tenantId, Y, yBreizh, B]);
    const bind = (legId: string, target: string) => one(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
      VALUES ($1, $2, $3, $4, 'prod', $5, $6) RETURNING id`, feed, path, legId, xProd, target);
    await bind(first, yProd);
    await bind(second, yBreizh);
    const context = { manager: env.m, tenantId: env.tenantId, userId: await env.user('Administrator', null) } as any;
    const ask = { entity_type: 'applications' as const, ref: Y, relation: 'companies', remove: [B] };
    const before = Features.INTERFACE_TARGET_MODEL;
    try {
      Features.INTERFACE_TARGET_MODEL = false;
      const off = await env.kad.prepareUpdatePreview(context, ask);
      const offCard = env.kad.presentPreview(preview(off));
      assert.deepEqual([offCard.changes.interface_instances_restricted, offCard.changes.unbound_steps], [undefined, undefined], 'the model off: the card of before');
      assert.ok(!JSON.stringify(off.mutationInput).includes('unbound_steps'), 'and nothing more stored');

      Features.INTERFACE_TARGET_MODEL = true;
      const changed = await env.kad.prepareUpdatePreview(context, ask);
      const card = env.kad.presentPreview(preview(changed));
      assert.match(String(card.changes.interface_instances_restricted?.from), /Feed, Prod \(Breizh\)$/, 'the instance that loses the company');
      assert.match(String(card.changes.unbound_steps?.from), /Feed, Prod \(1 leg\)$/, 'the leg left without a binding');
      assert.match(String(card.changes.deployments_deleted?.from), /Breizh only/, 'with the deployment that goes');
      // A binding added to the deployment that goes, after the card: the thread changed, the approval refused, nothing written.
      const added = await bind(third, yBreizh);
      await assert.rejects(env.kad.executePreview(context, preview(changed)),
        (error: any) => error.getStatus() === 409 && error.message === 'The Companies relation changed after the preview was created.');
      await env.m.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [env.tenantId, added]);

      const prepared = await env.kad.prepareUpdatePreview(context, ask);
      await env.kad.executePreview(context, preview(prepared));
      const kept = await env.m.query(`SELECT company_id::text AS id FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2`, [env.tenantId, path]);
      assert.deepEqual(kept.map((row: any) => row.id), [A], 'the instance keeps Armor');
      const legs = await env.m.query(`SELECT interface_leg_id::text AS id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2`, [env.tenantId, feed]);
      assert.deepEqual(legs.map((row: any) => row.id), [first], 'the second leg is left without a binding');
    } finally {
      Features.INTERFACE_TARGET_MODEL = before;
    }
  });
}

/**
 * Two unnamed instances of one environment (IF08e review): the card titles the one that loses the
 * company "No name n" as its tab does (by id, whatever the creation dates), never by its route; renaming
 * it between the card and the approval refuses the approval, nothing written.
 */
async function testTwoInstancesOfOneEnvironment() {
  await inTenant(async (env) => {
    const A = await env.company('Armor');
    const B = await env.company('Breizh');
    const X = await env.app('Xerus', [A, B]);
    const Y = await env.app('Yole', [A, B]);
    const feed = await env.intf('Feed', X, Y, []);
    const one = async (sql: string, ...args: string[]) => String((await env.m.query(sql, [env.tenantId, ...args]))[0].id);
    const deployment = (app: string) => one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Main') RETURNING id`, app);
    const [xProd, yProd] = [await deployment(X), await deployment(Y)];
    // The larger id created first, and it alone loses Breizh: the tab numbers it 2.
    const [small, large] = [randomUUID(), randomUUID()].sort();
    for (const [path, created, restriction, order] of [[large, '2020-01-01', [A, B], '0'], [small, '2021-01-01', [A], '1']] as const) {
      await env.m.query(`INSERT INTO interface_instances (tenant_id, id, interface_id, environment, lifecycle, created_at) VALUES ($1, $2, $3, 'prod', 'active', $4)`,
        [env.tenantId, path, feed, created]);
      await env.m.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) SELECT $1, $2, unnest($3::uuid[])`, [env.tenantId, path, restriction]);
      const leg = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
        VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', $3::int) RETURNING id`, feed, order);
      await env.m.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
        VALUES ($1, $2, $3, $4, 'prod', $5, $6)`, [env.tenantId, feed, path, leg, xProd, yProd]);
    }
    const context = { manager: env.m, tenantId: env.tenantId, userId: await env.user('Administrator', null) } as any;
    const ask = { entity_type: 'applications' as const, ref: Y, relation: 'companies', remove: [B] };
    const before = Features.INTERFACE_TARGET_MODEL;
    try {
      Features.INTERFACE_TARGET_MODEL = true;
      const prepared = await env.kad.prepareUpdatePreview(context, ask);
      const card = env.kad.presentPreview(preview(prepared), 'fr');
      assert.match(String(card.changes.interface_instances_restricted?.from), /^\S+ - Feed, Prod · Sans nom 2 \(Breizh\)$/, 'the tab\'s title, never the route');
      await env.m.query(`UPDATE interface_instances SET name = 'Renamed' WHERE tenant_id = $1 AND id = $2`, [env.tenantId, large]);
      await assert.rejects(env.kad.executePreview(context, preview(prepared)),
        (error: any) => error.getStatus() === 409 && error.message === 'The Companies relation changed after the preview was created.');
      const kept = await env.m.query(`SELECT company_id::text AS id FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2 ORDER BY 1`, [env.tenantId, large]);
      assert.deepEqual(kept.map((row: any) => row.id), [A, B].sort(), 'nothing written');
    } finally {
      Features.INTERFACE_TARGET_MODEL = before;
    }
  });
}

void runSpecs('ai-company-removal', [
  ['the refusals of an interface instance', testInterfaceInstanceRefusals],
  ['the instance and the leg left without a binding on the card', testInstanceAndUnboundStepLines],
  ['two unnamed instances of one environment on the card', testTwoInstancesOfOneEnvironment],
  ['a link added during approval cannot replace the approved fingerprint', linkAfterApprovalCheck],
  ['an interface\'s restriction written by Kad', testInterfaceRestriction],
  ['the whole group by Kad', testWholeGroup],
  ['an application\'s company removed by Kad', testApplicationCompanyRemoval],
]);
