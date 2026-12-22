import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';

// Shared by the interface and connection list integration specs (not a spec itself:
// the runner only picks up *.spec.ts files). Rows are written directly, in the
// transaction of the caller, which rolls everything back.

export async function setCurrentTenant(runner: QueryRunner, tenantId: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
}

/**
 * The instance a binding of `interfaceId` in `environment` belongs to: the oldest one, created with the
 * interface's lifecycle when there is none yet.
 */
export async function interfaceInstanceOf(
  db: { query: (sql: string, params?: unknown[]) => Promise<any> }, tenantId: string, interfaceId: string, environment: string,
): Promise<string> {
  const [found] = await db.query(`SELECT id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2
    AND environment = $3 ORDER BY created_at, id LIMIT 1`, [tenantId, interfaceId, environment]);
  if (found) return found.id;
  const [created] = await db.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    SELECT tenant_id, id, $3, lifecycle FROM interfaces WHERE tenant_id = $1 AND id = $2 RETURNING id`,
  [tenantId, interfaceId, environment]);
  return created.id;
}

/** A tenant, made the current one. */
export async function seedTenant(runner: QueryRunner, tag: string): Promise<string> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `it-list-${tag}-${tenantId.slice(0, 8)}`, `IT lists test ${tag}`],
  );
  await setCurrentTenant(runner, tenantId);
  return tenantId;
}

export type SeedApps = { source: string; target: string; sourceInstance: string; targetInstance: string };

/** Two applications with a production instance each, to put interfaces between. */
export async function seedApps(runner: QueryRunner, tenantId: string): Promise<SeedApps> {
  const ids: string[] = [];
  const instances: string[] = [];
  for (const name of ['Source app', 'Target app']) {
    const [app] = await runner.query(
      `INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`,
      [tenantId, `${name} ${randomUUID().slice(0, 6)}`],
    );
    const [instance] = await runner.query(
      `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`,
      [tenantId, app.id],
    );
    ids.push(app.id);
    instances.push(instance.id);
  }
  return { source: ids[0], target: ids[1], sourceInstance: instances[0], targetInstance: instances[1] };
}

export type SeedInterface = {
  name: string;
  lifecycle?: string;
  criticality?: string | null;
  data_class?: string | null;
  interface_type?: string | null;
  data_category?: string | null;
  contains_pii?: boolean;
  business_process_id?: string | null;
};

/** An interface with one leg and a production binding; returns the interface and binding ids. */
export async function seedInterface(
  runner: QueryRunner,
  tenantId: string,
  apps: SeedApps,
  spec: SeedInterface,
): Promise<{ id: string; bindingId: string }> {
  const [row] = await runner.query(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
                             data_category, integration_route_type, lifecycle, criticality, data_class, contains_pii,
                             business_process_id, interface_type)
     VALUES ($1, $2, 'Test purpose', $3, $4, $5, 'direct', $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      tenantId,
      spec.name,
      apps.source,
      apps.target,
      spec.data_category === undefined ? 'master_data' : spec.data_category,
      spec.lifecycle ?? 'active',
      spec.criticality ?? null,
      spec.data_class ?? null,
      spec.contains_pii ?? false,
      spec.business_process_id ?? null,
      spec.interface_type ?? null,
    ],
  );
  const [leg] = await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
                                 integration_pattern, data_format, order_index)
     VALUES ($1, $2, 'direct', 'source', 'target', 'event_based', 'rest_api_sync', 'json', 0) RETURNING id`,
    [tenantId, row.id],
  );
  const [binding] = await runner.query(
    `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
     VALUES ($1, $2, $3, $4, 'prod', $5, $6) RETURNING id`,
    [tenantId, row.id, await interfaceInstanceOf(runner, tenantId, row.id, 'prod'), leg.id, apps.sourceInstance, apps.targetInstance],
  );
  return { id: row.id, bindingId: binding.id };
}

/** A connection, derived from its interfaces unless told otherwise. */
export async function seedConnection(
  runner: QueryRunner,
  tenantId: string,
  name: string,
  values: { risk_mode?: 'manual' | 'derived'; criticality?: string | null; data_class?: string | null; contains_pii?: boolean } = {},
): Promise<string> {
  const [row] = await runner.query(
    `INSERT INTO connections (tenant_id, name, topology, risk_mode, criticality, data_class, contains_pii)
     VALUES ($1, $2, 'server_to_server', $3, $4, $5, $6) RETURNING id`,
    [tenantId, name, values.risk_mode ?? 'derived', values.criticality ?? null, values.data_class ?? null, values.contains_pii ?? false],
  );
  return row.id;
}

/** A physical link from a connection to its one owner: a private binding or a shared configuration. */
export async function seedConnectionLink(
  runner: QueryRunner,
  tenantId: string,
  connectionId: string,
  owner: { interface_binding_id: string } | { shared_config_id: string },
  notes: string | null = null,
): Promise<string> {
  const [binding, config] = 'interface_binding_id' in owner ? [owner.interface_binding_id, null] : [null, owner.shared_config_id];
  const [row] = await runner.query(
    `INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id, shared_config_id, notes)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [tenantId, connectionId, binding, config, notes],
  );
  return row.id;
}
