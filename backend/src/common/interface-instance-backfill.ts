import type { QueryRunner } from 'typeorm';

// The defaults at upgrade time. A tenant can replace a list, except for the four permanent lifecycle codes.
type Catalog = Record<string, Array<{ code?: string; value?: string }>>;
function knownCodes(catalog: Catalog | null, field: string, defaults: string[]) {
  const rows = catalog?.[field];
  if (!Array.isArray(rows)) return defaults;
  const codes = rows.map((row) => String(row?.code ?? row?.value ?? '').trim().toLowerCase());
  return field === 'lifecycle_states' ? [...defaults, ...codes] : codes;
}

/**
 * Both migration passes run under the former leg/environment unique key, with the tables locked,
 * RLS suspended and no app.current_tenant. Only the missing parent pointer is written. In particular
 * two existing parents are never merged, even if they have the same environment.
 */
export async function reconcileInterfaceInstances(runner: QueryRunner) {
  const tenants: { id: string; catalog: Catalog | null }[] = await runner.query(
    "SELECT id, metadata->'it_ops' AS catalog FROM tenants ORDER BY id",
  );
  for (const { id, catalog } of tenants) {
    const before = await contents(runner, id);
    const [diagnostics] = await runner.query(DIAGNOSTICS, [
      id, ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'],
      knownCodes(catalog, 'lifecycle_states', ['proposed', 'active', 'deprecated', 'retired']),
      knownCodes(catalog, 'interface_trigger_types', ['event_based', 'scheduled', 'on_demand', 'real_time']),
      knownCodes(catalog, 'interface_patterns', [
        'rest_api_sync', 'rest_api_async', 'soap_webservice', 'file_transfer_batch', 'message_queue', 'pub_sub_topic',
        'etl_batch', 'db_link_view', 'scheduled_job', 'webhook', 'manual_import_export', 'other',
      ]),
      knownCodes(catalog, 'interface_formats', [
        'csv', 'delimited', 'fixed_width', 'xml', 'json', 'txt_plain', 'xlsx', 'pdf', 'sap_idoc', 'edi_edifact', 'binary_custom', 'other',
      ]),
      knownCodes(catalog, 'interface_auth_modes', ['service_account', 'oauth2', 'api_key', 'certificate', 'none']),
    ]);
    const [created] = await runner.query(`
      WITH added AS (
        INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        SELECT DISTINCT b.tenant_id, b.interface_id, b.environment, i.lifecycle
          FROM interface_bindings b
          JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
         WHERE b.tenant_id = $1 AND b.interface_instance_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM interface_instances p
                            WHERE p.tenant_id = b.tenant_id AND p.interface_id = b.interface_id AND p.environment = b.environment)
        RETURNING 1
      ) SELECT count(*)::int AS parents_created FROM added`, [id]);
    const [attached] = await runner.query(`
      WITH parents AS (
        SELECT tenant_id, interface_id, environment, (array_agg(id))[1] AS id
          FROM interface_instances WHERE tenant_id = $1
         GROUP BY tenant_id, interface_id, environment HAVING count(*) = 1
      ), available AS (
        SELECT DISTINCT ON (b.interface_id, b.environment, b.interface_leg_id) b.id, p.id AS parent_id
          FROM interface_bindings b JOIN parents p ON p.tenant_id = b.tenant_id
           AND p.interface_id = b.interface_id AND p.environment = b.environment
         WHERE b.tenant_id = $1 AND b.interface_instance_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM interface_bindings o WHERE o.tenant_id = b.tenant_id
             AND o.interface_instance_id = p.id AND o.interface_leg_id = b.interface_leg_id)
         ORDER BY b.interface_id, b.environment, b.interface_leg_id, b.created_at, b.id
      ), changed AS (
        UPDATE interface_bindings b SET interface_instance_id = a.parent_id FROM available a
         WHERE b.tenant_id = $1 AND b.id = a.id
        RETURNING 1
      ) SELECT count(*)::int AS attached FROM changed`, [id]);
    const after = await contents(runner, id);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      throw new Error(`Interface migration changed a binding, network link or mapping in tenant ${id}`);
    }
    const [checked] = await runner.query(`
      SELECT
        (SELECT count(*)::int FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id IS NULL) AS unassigned,
        (SELECT count(*)::int FROM (
           SELECT interface_instance_id, interface_leg_id FROM interface_bindings
            WHERE tenant_id = $1 AND interface_instance_id IS NOT NULL
            GROUP BY interface_instance_id, interface_leg_id HAVING count(*) > 1
         ) d) AS duplicate_cells,
        (SELECT count(*)::int FROM interface_instances p WHERE p.tenant_id = $1
           AND NOT EXISTS (SELECT 1 FROM interface_bindings b
                            WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)) AS empty_parents`, [id]);
    console.log(`[InterfaceInstances] ${id}: ${JSON.stringify({ ...diagnostics, ...created, ...attached, ...checked })}`);
  }
}

// Compare ordered sets, including technical dates, with bounded output to the migration process.
async function contents(runner: QueryRunner, tenantId: string) {
  const [record] = await runner.query(`
    SELECT
      (SELECT md5(string_agg(md5((to_jsonb(b) - 'interface_instance_id')::text), '' ORDER BY b.id))
         FROM interface_bindings b WHERE b.tenant_id = $1) AS bindings,
      (SELECT md5(string_agg(md5(l::text), '' ORDER BY l.id))
         FROM interface_connection_links l WHERE l.tenant_id = $1) AS links,
      (SELECT md5(string_agg(md5(r::text), '' ORDER BY r.id))
         FROM interface_mapping_rules r WHERE r.tenant_id = $1) AS mappings`, [tenantId]);
  return record;
}

const DIAGNOSTICS = `
  WITH paths AS (
    SELECT b.*, i.integration_route_type, i.source_application_id, i.target_application_id,
           l.leg_type, l.from_role, l.to_role, l.interface_id AS leg_interface_id,
           s.application_id AS source_app, t.application_id AS target_app,
           s.environment AS source_env, t.environment AS target_env,
           i.id IS NULL AS missing_interface, l.id IS NULL AS missing_leg,
           s.id IS NULL OR t.id IS NULL AS missing_deployment,
           lag(b.target_instance_id) OVER (PARTITION BY b.interface_id, b.environment ORDER BY l.order_index, b.id) AS previous_target
      FROM interface_bindings b
      LEFT JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
      LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
      LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
     WHERE b.tenant_id = $1
  ), groups AS (
    SELECT interface_id, environment, count(*) > count(DISTINCT interface_leg_id) AS repeated,
           CASE WHEN bool_or(integration_route_type = 'via_middleware')
             THEN count(DISTINCT leg_type) FILTER (WHERE leg_type IN ('extract', 'transform', 'load')) < 3
             ELSE count(*) FILTER (WHERE leg_type = 'direct') = 0 END AS partial
      FROM paths GROUP BY interface_id, environment
  ), ends AS (
    SELECT b.id, b.tenant_id, b.interface_id, e.*,
           CASE e.role WHEN 'source' THEN b.source_application_id WHEN 'target' THEN b.target_application_id END AS expected_app
      FROM paths b CROSS JOIN LATERAL (VALUES
        (b.from_role, b.source_instance_id, b.source_app), (b.to_role, b.target_instance_id, b.target_app)
      ) e(role, deployment_id, app_id)
  ), relevant AS (
    SELECT DISTINCT e.id, e.tenant_id, e.deployment_id, ac.company_id
      FROM ends e JOIN application_companies ac ON ac.tenant_id = e.tenant_id AND ac.application_id = e.expected_app
     WHERE ac.company_id = ANY(interface_effective_company_ids(e.tenant_id, e.interface_id))
  )
  SELECT
    (SELECT count(*)::int FROM interfaces i WHERE i.tenant_id = $1
      AND NOT EXISTS (SELECT 1 FROM paths b WHERE b.interface_id = i.id)) AS unbound_interfaces,
    (SELECT count(*)::int FROM paths) AS bindings,
    (SELECT count(*)::int FROM groups) AS environment_groups,
    (SELECT count(*)::int FROM groups WHERE repeated) AS repeated_legs,
    (SELECT count(*)::int FROM groups WHERE partial) AS partial_paths,
    (SELECT count(*)::int FROM paths WHERE missing_interface) AS missing_interfaces,
    (SELECT count(*)::int FROM paths WHERE missing_leg) AS missing_legs,
    (SELECT count(*)::int FROM paths WHERE missing_deployment) AS missing_deployments,
    (SELECT count(*)::int FROM paths WHERE interface_id <> leg_interface_id) AS wrong_leg_parent,
    (SELECT count(*)::int FROM paths WHERE source_env <> environment OR target_env <> environment) AS physical_mismatch,
    (SELECT count(*)::int FROM paths WHERE source_env <> target_env) AS mixed_deployments,
    (SELECT count(*)::int FROM paths WHERE environment <> ALL($2::text[])) AS unknown_environment,
    (SELECT count(*)::int FROM paths WHERE source_env <> ALL($2) OR target_env <> ALL($2)) AS unknown_physical_environment,
    (SELECT count(*)::int FROM interfaces WHERE tenant_id = $1 AND lifecycle <> ALL($3::text[])) AS unknown_lifecycle,
    (SELECT count(*)::int FROM paths WHERE status <> ALL($3)) AS unknown_status,
    (SELECT count(*)::int FROM interface_legs WHERE tenant_id = $1 AND trigger_type <> ALL($4::text[])) AS unknown_trigger,
    (SELECT count(*)::int FROM interface_legs WHERE tenant_id = $1 AND integration_pattern <> ALL($5::text[])) AS unknown_pattern,
    (SELECT count(*)::int FROM interface_legs WHERE tenant_id = $1 AND data_format <> ALL($6::text[])) AS unknown_format,
    (SELECT count(*)::int FROM paths WHERE authentication_mode <> ALL($7::text[])) AS unknown_authentication,
    (SELECT count(*)::int FROM paths WHERE previous_target <> source_instance_id) AS discontinuities,
    (SELECT count(DISTINCT id)::int FROM ends e WHERE app_id <> expected_app OR
       (role = 'middleware' AND app_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM interface_middleware_applications m WHERE m.tenant_id = e.tenant_id
           AND m.interface_id = e.interface_id AND m.application_id = e.app_id))) AS wrong_application,
    (SELECT count(*)::int FROM (SELECT interface_id FROM interface_middleware_applications
       WHERE tenant_id = $1 GROUP BY interface_id HAVING count(DISTINCT application_id) > 1) m) AS multiple_middleware,
    (SELECT count(*)::int FROM interface_companies c JOIN interfaces i ON i.tenant_id = c.tenant_id AND i.id = c.interface_id
       WHERE c.tenant_id = $1 AND NOT EXISTS (SELECT 1 FROM application_companies ac WHERE ac.tenant_id = c.tenant_id
         AND ac.company_id = c.company_id AND ac.application_id IN (i.source_application_id, i.target_application_id))) AS i2,
    (SELECT count(DISTINCT r.id)::int FROM relevant r
       JOIN app_instance_companies d ON d.tenant_id = r.tenant_id AND d.app_instance_id = r.deployment_id
       WHERE NOT EXISTS (SELECT 1 FROM relevant v JOIN app_instance_companies c
          ON c.tenant_id = v.tenant_id AND c.app_instance_id = v.deployment_id AND c.company_id = v.company_id
         WHERE v.tenant_id = r.tenant_id AND v.id = r.id AND v.deployment_id = r.deployment_id)) AS i3,
    (SELECT count(*)::int FROM interface_connection_links WHERE tenant_id = $1) AS network_links,
    (SELECT count(*)::int FROM interface_connection_links c WHERE c.tenant_id = $1 AND (
       (c.interface_binding_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM paths b
          WHERE b.tenant_id = c.tenant_id AND b.id = c.interface_binding_id))
       OR NOT EXISTS (SELECT 1 FROM connections n WHERE n.tenant_id = c.tenant_id AND n.id = c.connection_id))) AS orphan_links,
    (SELECT count(*)::int FROM interface_mapping_rules r WHERE r.tenant_id = $1 AND r.applies_to_leg_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM interface_legs l WHERE l.tenant_id = r.tenant_id AND l.id = r.applies_to_leg_id
         AND l.interface_id = r.interface_id)) AS orphan_leg_mappings,
    (SELECT count(*)::int FROM interface_mapping_rules WHERE tenant_id = $1 AND applies_to_leg_id IS NOT NULL) AS targeted_mappings`;
