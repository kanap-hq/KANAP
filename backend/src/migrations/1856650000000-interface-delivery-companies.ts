import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Read under the caller's policies. No repair or rewrite of stored restrictions. */
export class InterfaceDeliveryCompanies1856650000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      CREATE OR REPLACE FUNCTION interface_delivery_ends(t uuid, ids uuid[])
      RETURNS TABLE(interface_id uuid, output_id uuid, leg_id uuid, destination boolean,
                    application_id uuid, confirmed boolean, simple boolean)
      LANGUAGE sql STABLE AS $$
        WITH legs AS MATERIALIZED (
          SELECT l.* FROM interface_legs l WHERE l.tenant_id = t AND l.interface_id = ANY(ids)
        ), routes AS (
          SELECT l.interface_id, count(*) FILTER (WHERE leg_type IN ('load','direct')) AS outputs,
                 count(*) FILTER (WHERE leg_type = 'extract') AS inputs,
                 (array_agg(id) FILTER (WHERE leg_type = 'extract'))[1] AS input,
                 bool_and(source_application_id IS NULL AND target_application_id IS NULL
                   AND from_relay_id IS NULL AND to_relay_id IS NULL AND flow_label IS NULL
                   AND sources_confirmed IS NULL AND (leg_type, from_role, to_role) IN (
                     ('extract','source','middleware'), ('load','middleware','target'), ('transform','middleware','middleware')
                   )) AND count(*) <= 3 AS untouched
            FROM legs l GROUP BY l.interface_id
        ), outputs AS (
          SELECT i.id AS iid, o.id AS oid, o.leg_type = 'direct' AS direct,
                 coalesce(o.target_application_id, i.target_application_id) AS target,
                 coalesce(o.source_application_id, i.source_application_id) AS source,
                 o.sources_confirmed, r.input,
                 coalesce(r.outputs <= 1 AND r.inputs <= 1, true) AS simple,
                 i.integration_route_type = 'via_middleware' AND r.inputs = 1 AND r.outputs = 1 AND r.untouched
                   AND NOT EXISTS (SELECT 1 FROM interface_leg_contributions c WHERE c.tenant_id = t AND c.interface_id = i.id)
                   AND NOT EXISTS (SELECT 1 FROM interface_delivery_steps s WHERE s.tenant_id = t AND s.interface_id = i.id) AS legacy
            FROM interfaces i LEFT JOIN routes r ON r.interface_id = i.id
            LEFT JOIN legs o ON o.interface_id = i.id AND o.leg_type IN ('load','direct')
           WHERE i.tenant_id = t AND i.id = ANY(ids)
        )
        SELECT o.iid, o.oid, e.leg, e.destination, e.app,
               coalesce(o.direct OR o.legacy OR (o.sources_confirmed AND a.id IS NOT NULL), false), o.simple
          FROM outputs o
          LEFT JOIN interface_leg_contributions c ON c.tenant_id = t AND c.interface_id = o.iid AND c.output_leg_id = o.oid
          LEFT JOIN legs a ON a.interface_id = o.iid AND a.id = coalesce(c.input_leg_id, CASE WHEN o.legacy THEN o.input END)
          CROSS JOIN LATERAL (VALUES
            (o.oid, true, o.target),
            (CASE WHEN o.direct THEN o.oid ELSE a.id END, false,
             CASE WHEN o.direct OR o.oid IS NULL OR o.legacy THEN o.source ELSE a.source_application_id END)
          ) e(leg,destination,app)
        GROUP BY o.iid, o.oid, e.leg, e.destination, e.app, 6, o.simple
      $$;

      CREATE OR REPLACE FUNCTION interface_effective_company_ids(p_tenant_id uuid, p_interface_id uuid) RETURNS uuid[]
      LANGUAGE sql STABLE AS $$
        SELECT CASE WHEN cardinality(r.ids) > 0 THEN r.ids ELSE ARRAY(
          WITH ends AS (
            SELECT e.*, count(*) OVER (PARTITION BY output_id) AS needed
              FROM interface_delivery_ends(p_tenant_id, ARRAY[p_interface_id]) e
          ), candidates AS (
            SELECT output_id, ac.company_id, count(*) = needed AS common
              FROM ends JOIN application_companies ac ON ac.tenant_id = p_tenant_id AND ac.application_id = ends.application_id
             GROUP BY output_id, ac.company_id, needed
          )
          SELECT DISTINCT company_id FROM (
            SELECT *, bool_or(common) OVER (PARTITION BY output_id) AS has_common FROM candidates
          ) c WHERE common OR NOT has_common ORDER BY 1
        ) END FROM (SELECT ARRAY(SELECT company_id FROM interface_companies
           WHERE tenant_id = p_tenant_id AND interface_id = p_interface_id ORDER BY company_id) AS ids) r
      $$;
    `);
  }

  async down(): Promise<never> {
    throw new Error('The previous coverage ignores local deliveries. Restore the pre-upgrade backup.');
  }
}
