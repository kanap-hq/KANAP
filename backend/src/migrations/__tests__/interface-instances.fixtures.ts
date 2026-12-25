import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { InterfaceInstances1856600000000 } from '../1856600000000-interface-instances';
import { InterfaceUsageStatus1856630000000 } from '../1856630000000-interface-usage-status';
import { InterfaceTreatmentOwners1856660000000 } from '../1856660000000-interface-treatment-owners';
import { InterfaceJobRunnerServer1856730000000 } from '../1856730000000-interface-job-runner-server';

export async function setTenant(runner: QueryRunner, tenantId: string) {
  await runner.query("SELECT set_config('app.current_tenant', $1, true)", [tenantId]);
}

/**
 * The schema as it stood before `1856770000000` gave the technical values of a flow to its jobs.
 * Before any seed, in a transaction that is rolled back. Without effect where the columns are still there.
 */
export async function restoreFlowValues(runner: QueryRunner) {
  await runner.query(`DROP TABLE IF EXISTS interface_job_messages, interface_binding_jobs, interface_jobs;
    DROP FUNCTION IF EXISTS interface_jobs_released();
    DROP INDEX IF EXISTS uq_interface_bindings_interface;
    ALTER TABLE interface_bindings ADD COLUMN IF NOT EXISTS source_endpoint text, ADD COLUMN IF NOT EXISTS target_endpoint text,
      ADD COLUMN IF NOT EXISTS trigger_details text, ADD COLUMN IF NOT EXISTS env_job_name text, ADD COLUMN IF NOT EXISTS authentication_mode text,
      ADD COLUMN IF NOT EXISTS monitoring_url text, ADD COLUMN IF NOT EXISTS env_notes text, ADD COLUMN IF NOT EXISTS integration_tool_application_id uuid,
      ADD COLUMN IF NOT EXISTS produced_format text, ADD COLUMN IF NOT EXISTS result_name text, ADD COLUMN IF NOT EXISTS job_runner_instance_id uuid,
      ADD COLUMN IF NOT EXISTS job_runner_asset_id uuid, ADD COLUMN IF NOT EXISTS trigger_type text, ADD COLUMN IF NOT EXISTS integration_pattern text;
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_runner ON interface_bindings (tenant_id, job_runner_instance_id);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_runner_asset ON interface_bindings (tenant_id, job_runner_asset_id);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_tool ON interface_bindings (tenant_id, integration_tool_application_id);
    CREATE INDEX IF NOT EXISTS ix_fk_interface_bindings_integration_tool_application_id ON interface_bindings (integration_tool_application_id);
    ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS ck_interface_bindings_runner, DROP CONSTRAINT IF EXISTS fk_interface_bindings_runner,
      DROP CONSTRAINT IF EXISTS fk_interface_bindings_runner_asset, DROP CONSTRAINT IF EXISTS fk_interface_bindings_tool,
      ADD CONSTRAINT ck_interface_bindings_runner CHECK (job_runner_instance_id IS NULL OR job_runner_asset_id IS NULL),
      ADD CONSTRAINT fk_interface_bindings_runner FOREIGN KEY (tenant_id, job_runner_instance_id) REFERENCES app_instances (tenant_id, id) ON DELETE RESTRICT,
      ADD CONSTRAINT fk_interface_bindings_runner_asset FOREIGN KEY (tenant_id, job_runner_asset_id) REFERENCES assets (tenant_id, id) ON DELETE RESTRICT,
      ADD CONSTRAINT fk_interface_bindings_tool FOREIGN KEY (tenant_id, integration_tool_application_id) REFERENCES applications (tenant_id, id)
        ON DELETE SET NULL (integration_tool_application_id)`);
}

/**
 * The schema as it stood before `1856760000000` removed the shared definitions: the migrations that built it
 * run again, each being rerun-safe. Before any seed, in a transaction that is rolled back.
 */
export async function restoreSharedDefinitions(runner: QueryRunner) {
  await restoreFlowValues(runner);
  await runner.query(`ALTER TABLE interface_connection_links DROP CONSTRAINT IF EXISTS fk_interface_connection_links_binding;
    DROP INDEX IF EXISTS uq_interface_bindings_tenant_id`);
  for (const migration of [new InterfaceInstances1856600000000(), new InterfaceUsageStatus1856630000000(),
    new InterfaceTreatmentOwners1856660000000(), new InterfaceJobRunnerServer1856730000000()]) await migration.up(runner);
  // The cutover in between retired this key.
  await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS uq_interface_binding_cell');
}

export async function insert(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(`${sql} RETURNING id`, params);
  return row.id;
}

export async function reject(runner: QueryRunner, sql: string, params: unknown[], code = '23503') {
  await runner.query('SAVEPOINT rejected');
  try {
    await assert.rejects(() => runner.query(sql, params), (error: { code?: string }) =>
      error.code === code || (code === '23503' && error.code === '23001'), sql);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT rejected');
    await runner.query('RELEASE SAVEPOINT rejected');
  }
}

/**
 * Empty, direct and incomplete middleware interfaces, one instance per attachment. `legacy`: the raw
 * inserts of an earlier writer, without instances, for a schema before the final cutover.
 */
export async function seed(runner: QueryRunner, opts: { legacy?: boolean } = {}) {
  const tenantId = randomUUID();
  await runner.query(`INSERT INTO tenants (id, name, slug, status, metadata, branding)
    VALUES ($1,'Interface migration',$2,'active','{}','{}')`, [tenantId, `if-test-${tenantId.slice(0, 8)}`]);
  await setTenant(runner, tenantId);
  const one = (sql: string, ...args: unknown[]) => insert(runner, sql, [tenantId, ...args]);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2)', name);
  const source = await app('Source');
  const target = await app('Target');
  const hub = await app('Hub');
  const deployment = (appId: string, env: string) => one(
    'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3)', appId, env);
  const sourceDeployment = await deployment(source, 'prod');
  const targetDeployment = await deployment(target, 'prod');
  const hubDeployment = await deployment(hub, 'qa');
  const intf = (name: string, route = 'direct') => one(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
      data_category, integration_route_type, lifecycle, updated_at)
      VALUES ($1,$2,'A transfer',$3,$4,'reporting',$5,'old_lifecycle','2001-01-01')`, name, source, target, route);
  const empty = await intf('Empty');
  const direct = await intf('Direct');
  const via = await intf('Via', 'via_middleware');
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1,$2,$3)',
    [tenantId, via, hub]);
  const leg = (parent: string, kind: string, from: string, to: string, index: number) => one(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
      integration_pattern, data_format, job_name, order_index)
      VALUES ($1,$2,$3,$4,$5,'old_trigger','old_pattern','old_format','Night',$6)`, parent, kind, from, to, index);
  const directLeg = await leg(direct, 'direct', 'source', 'target', 0);
  const extract = await leg(via, 'extract', 'source', 'middleware', 0);
  const transform = await leg(via, 'transform', 'middleware', 'middleware', 1);
  const load = await leg(via, 'load', 'middleware', 'target', 2);
  const path = async (parent: string, env: string) => opts.legacy ? null : one(
    "INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1,$2,$3,'old_lifecycle')", parent, env);
  const directPath = await path(direct, 'old_env');
  const viaPath = await path(via, 'prod');
  // Before 1856770000000 a flow holds its own note.
  const [{ noted }] = await runner.query(`SELECT count(*)::int AS noted FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'interface_bindings' AND column_name = 'env_notes'`);
  const bind = (parent: string, instance: string | null, legId: string, env: string, from: string, to: string) => one(
    `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment,
      source_instance_id, target_instance_id, status, updated_at${noted ? ', env_notes' : ''}${instance ? ', interface_instance_id' : ''})
      VALUES ($1,$2,$3,$4,$5,$6,'old_status','2002-01-01'${noted ? ", 'Private'" : ''}${instance ? ', $7' : ''})`,
    parent, legId, env, from, to, ...instance ? [instance] : []);
  const directBinding = await bind(direct, directPath, directLeg, 'old_env', sourceDeployment, targetDeployment);
  const first = await bind(via, viaPath, extract, 'prod', sourceDeployment, hubDeployment);
  const last = await bind(via, viaPath, load, 'prod', hubDeployment, targetDeployment);
  const connection = (name: string) => one(
    "INSERT INTO connections (tenant_id, name, topology) VALUES ($1,$2,'server_to_server')", name);
  const network = await connection('Network');
  const backup = await connection('Backup');
  await runner.query(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id, notes)
    VALUES ($1,$2,$3,'Primary'), ($1,$2,$4,'Fallback')`, [tenantId, first, network, backup]);
  const mapping = await one("INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1,$2,'Mapping')", via);
  await runner.query(`INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, applies_to_leg_id, environment_scope)
    VALUES ($1,$2,$3,'Rule',$4,'{prod}')`, [tenantId, via, mapping, extract]);
  return { tenantId, source, target, hub, sourceDeployment, targetDeployment, hubDeployment, directPath, viaPath,
    empty, direct, via, directLeg, extract, transform, load, directBinding, first, last, network, backup, mapping };
}

export type World = Awaited<ReturnType<typeof seed>>;

export async function prepareSharing(runner: QueryRunner) {
  const w = await seed(runner);
  const one = (sql: string, ...args: unknown[]) => insert(runner, sql, [w.tenantId, ...args]);
  const prod = w.viaPath!;
  const other = w.directPath!;
  await runner.query("UPDATE interface_instances SET lifecycle = 'active' WHERE tenant_id = $1", [w.tenantId]);
  const qa = await one("INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1,$2,'qa','active')", w.via);
  const definition = (name: string) => one(`INSERT INTO interface_shared_legs
    (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
    VALUES ($1,$2,'extract',$3,$4,'scheduled','etl_batch','json')`, name, w.source, w.hub);
  const leg = await definition('Shared extraction');
  const alternative = await definition('Other extraction');
  const config = (id: string) => one(`INSERT INTO interface_shared_configs
    (tenant_id, shared_leg_id, source_instance_id, target_instance_id) VALUES ($1,$2,$3,$4)`,
    id, w.sourceDeployment, w.hubDeployment);
  const shared = await config(leg);
  const parallel = await config(leg);
  const otherConfig = await config(alternative);
  await runner.query(`UPDATE interface_legs SET shared_leg_id = $3, trigger_type = NULL,
    integration_pattern = NULL, data_format = NULL, job_name = NULL WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.extract, leg]);
  const company = await one("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1,'Site','FR','Quimper')");
  await runner.query('INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1,$2,$3)',
    [w.tenantId, prod, company]);
  return { ...w, prod, qa, other, leg, alternative, shared, parallel, otherConfig, company };
}

export const SHARE = `UPDATE interface_bindings SET status = NULL, env_notes = NULL, shared_leg_id = $3,
  shared_config_id = $4 WHERE tenant_id = $1 AND id = $2`;
export const PRIVATE_LINK = `INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1,$2,$3)`;
