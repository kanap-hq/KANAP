import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.AI_MCP_ENABLED = 'true';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9000';
process.env.S3_BUCKET ||= 'test-bucket';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

export const TOOL = 'create_interface_series';
export const STALE = 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.';

type Role = 'member' | 'reader' | 'contributor' | 'bare';
export type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; operation: any; changes: any; features: { INTERFACE_TARGET_MODEL: boolean } };
export type Seed = {
  tenantId: string; t: string; users: Record<Role, string>; roles: Record<Role, string>; apps: Record<string, string>; appIds: Record<string, string>;
  refs: Record<string, string>; deployments: Record<string, string>; model: { id: string; ref: string; label: string }; companies: Record<'acme' | 'beta', string>;
};

const tag = () => randomUUID().replace(/-/g, '').slice(0, 8);
export const one = async (runner: QueryRunner, sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);

async function seedTenant(runner: QueryRunner, slug: string): Promise<string> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{"reporting_currency":"EUR","default_spend_currency":"EUR","default_capex_currency":"EUR"}'::jsonb,
             '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`, [tenantId, slug, slug]);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return tenantId;
}

async function seedAssistant(runner: QueryRunner, tenantId: string) {
  const model = await one(runner,
    `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
     VALUES ($1, 'm', 'custom', 'm', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`, [tenantId]);
  await runner.query(
    `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
     VALUES ($1, true, true, false, false, $2, now(), now())`, [tenantId, model]);
  await require('../../knowledge/integrated-document-seed').seedManagedDocsKnowledgeAssets(runner.manager, tenantId);
}

async function seedRole(runner: QueryRunner, tenantId: string, permissions: Record<string, string>, name = `Role ${tag()}`) {
  const roleId = await one(runner, `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
     VALUES ($1, $2, $3, 'r', false, false, now(), now()) RETURNING id`, [randomUUID(), tenantId, name]);
  for (const [resource, level] of Object.entries(permissions)) {
    await runner.query(`INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())`,
      [randomUUID(), tenantId, roleId, resource, level]);
  }
  return roleId;
}

/**
 * The model "Movements": ERP → Warehouse through Hub (extract, transform, load), a Prod instance and a QA instance "North", each
 * with its extract and load bindings. CRM, Shop and Store have a Prod and a QA deployment; Lab has two Prod deployments, "A"
 * serving Acme and "B" serving Beta, and none in QA. ERP and Hub also have a Test deployment. `rows`: as many more applications
 * "Row n", each with a Prod and a QA deployment.
 */
export async function seedGraph(runner: QueryRunner, rows = 0, tenant?: string): Promise<Seed> {
  const t = tag();
  const tenantId = tenant ?? await seedTenant(runner, `series-${t}`);
  await seedAssistant(runner, tenantId);
  const names = ['erp', 'hub', 'wh', 'crm', 'shop', 'store', 'lab'];
  const apps: Record<string, string> = {};
  const appIds: Record<string, string> = {};
  const refs: Record<string, string> = {};
  for (const key of names) {
    apps[key] = `${key === 'wh' ? 'Warehouse' : key.toUpperCase()} ${t}`;
    const [row] = await runner.query('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id, sequential_id', [tenantId, apps[key]]);
    [appIds[key], refs[key]] = [String(row.id), String(row.sequential_id)];
  }
  await runner.query('UPDATE applications SET etl_enabled = true WHERE tenant_id = $1 AND id = $2', [tenantId, appIds.hub]);
  const deployments: Record<string, string> = {};
  const deploy = async (key: string, environment: string, name: string | null = null) => {
    deployments[`${key}:${environment}${name ? `:${name}` : ''}`] = await one(runner,
      'INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id', [tenantId, appIds[key], environment, name]);
  };
  for (const key of names.filter((key) => key !== 'lab')) for (const environment of ['prod', 'qa']) await deploy(key, environment);
  for (const key of ['erp', 'hub']) await deploy(key, 'test');
  await deploy('lab', 'prod', 'A');
  await deploy('lab', 'prod', 'B');
  const companies = {
    acme: await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`, [tenantId, `Acme ${t}`]),
    beta: await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`, [tenantId, `Beta ${t}`]),
  };
  for (const [company, deployment] of [[companies.acme, deployments['lab:prod:A']], [companies.beta, deployments['lab:prod:B']]]) {
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [tenantId, appIds.lab, company]);
    await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [tenantId, appIds.lab, deployment, company]);
  }
  if (rows) {
    const created: Array<{ id: string }> = await runner.query(
      `INSERT INTO applications (tenant_id, name) SELECT $1, 'Row ' || n || ' ' || $2 FROM generate_series(1, $3) n RETURNING id`, [tenantId, t, rows]);
    await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) SELECT $1, a, e FROM unnest($2::uuid[]) a, unnest(ARRAY['prod', 'qa']) e`,
      [tenantId, created.map((row) => row.id)]);
  }
  const roles = {
    member: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member', companies: 'reader' }),
    reader: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'reader' }),
    contributor: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }, 'Business Contributor'),
    bare: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }),
  };
  const users = {} as Record<Role, string>;
  for (const [role, roleId] of Object.entries(roles)) {
    users[role as Role] = await one(runner, `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
      VALUES ($1, $2, 'Ada', 'Tester', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`, [randomUUID(), tenantId, `user-${tag()}@example.test`, roleId]);
  }
  const model = await seedModel(runner, tenantId, `Movements ${t}`, appIds, deployments, [['prod', null], ['qa', 'North']]);
  return { tenantId, t, users, roles, apps, appIds, refs, deployments, model, companies };
}

/** An interface ERP → Warehouse through Hub, with an instance per environment given, each with its extract and load bindings. */
export async function seedModel(runner: QueryRunner, tenantId: string, name: string, appIds: Record<string, string>, deployments: Record<string, string>,
  instances: Array<[string, string | null]>, load = true) {
  const [row] = await runner.query(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
     VALUES ($1, $2, 'Stock', $3, $4, 'transactional', 'via_middleware', 'active') RETURNING id, interface_reference`, [tenantId, name, appIds.erp, appIds.wh]);
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, row.id, appIds.hub]);
  const legs: Array<{ id: string; leg_type: string }> = await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
     VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'xml', 0), ($1, $2, 'transform', 'middleware', 'middleware', 'scheduled', 'etl_batch', 'xml', 1),
            ($1, $2, 'load', 'middleware', 'target', 'scheduled', 'etl_batch', 'xml', 2) RETURNING id, leg_type`, [tenantId, row.id]);
  const leg = (type: string) => legs.find((item) => item.leg_type === type)!.id;
  for (const [environment, instanceName] of instances) {
    const instance = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [tenantId, row.id, environment, instanceName]);
    const ends = [['extract', 'erp', 'hub'], ...(load ? [['load', 'hub', 'wh']] : [])];
    for (const [type, from, to] of ends) {
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')`, [tenantId, row.id, instance, leg(type), environment, deployments[`${from}:${environment}`], deployments[`${to}:${environment}`]]);
    }
  }
  return { id: String(row.id), ref: String(row.interface_reference), label: `${row.interface_reference} - ${name}` };
}

export function context(seed: Pick<Seed, 'tenantId'>, runner: QueryRunner, userId: string) {
  return { tenantId: seed.tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager: runner.manager };
}

export async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-series.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(require('../ai-tool.registry').AiToolRegistry), previews: app.get(require('../ai-mutation-preview.service').AiMutationPreviewService),
    operation: app.get(require('../mutation/operations/create-interface-series.ai-mutation-operation').CreateInterfaceSeriesAiMutationOperation, { strict: false }),
    features: require('../../config/features').Features, changes: app.get(require('../../interface-changes/interface-changes.service').InterfaceChangesService, { strict: false }),
  };
}

export const three = (seed: Seed) => ({
  interface: seed.model.ref, side: 'targets',
  interfaces: [{ application: seed.apps.crm, name: 'CRM link' }, { application: seed.refs.shop, name: 'Shop link', business_code: `SHOP-${seed.t}` },
    { application: seed.apps.store, name: 'Store link' }],
});

/** One target already has Prod. The new interface skips it, so only QA can become a shared configuration. */
export async function mixedSeries(runner: QueryRunner, seed: Seed) {
  const name = `CRM link ${seed.t}`;
  const existing = await seedModel(runner, seed.tenantId, name, { ...seed.appIds, wh: seed.appIds.crm },
    { ...seed.deployments, 'wh:prod': seed.deployments['crm:prod'] }, [['prod', null]]);
  await runner.query("UPDATE interface_legs SET job_name = 'Prior job', data_format = 'json' WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'",
    [seed.tenantId, existing.id]);
  const input = {
    ...three(seed), share_leg: true, interfaces: [{ application: seed.refs.crm, complete_interface: existing.ref },
      { application: seed.apps.shop, name: 'New shop', instances: [{ environment: 'prod', leave_out: true }] }],
  };
  return { name, existing, input };
}
