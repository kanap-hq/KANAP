import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Old binding objects are opaque. In particular a vendor's leg_id is not a reference.
 * Only explicit assignments own keys. Nothing to infer or rewrite on upgrade. */
export class InterfaceMappingFields1856670000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Mapping fields require a transaction');
    await runner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_mapping_rule_parent ON interface_mapping_rules (tenant_id, interface_id, id);
      CREATE TABLE IF NOT EXISTS interface_mapping_fields (
        tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
        interface_id uuid NOT NULL,
        rule_id uuid NOT NULL,
        side text NOT NULL,
        position integer NOT NULL CHECK (position >= 0),
        leg_id uuid NOT NULL,
        leg_type text NOT NULL,
        PRIMARY KEY (tenant_id, interface_id, rule_id, side, position),
        FOREIGN KEY (tenant_id, interface_id) REFERENCES interfaces (tenant_id, id) ON DELETE CASCADE,
        CHECK ((side = 'source' AND leg_type IN ('extract','direct'))
            OR (side = 'target' AND leg_type IN ('load','direct'))
            OR (side = 'place' AND position = 0)),
        FOREIGN KEY (tenant_id, interface_id, rule_id)
          REFERENCES interface_mapping_rules (tenant_id, interface_id, id) ON DELETE CASCADE,
        FOREIGN KEY (tenant_id, interface_id, leg_id, leg_type)
          REFERENCES interface_legs (tenant_id, interface_id, id, leg_type)
      );
      CREATE INDEX IF NOT EXISTS ix_mapping_fields_leg ON interface_mapping_fields (tenant_id, interface_id, leg_id, leg_type);
      DROP POLICY IF EXISTS interface_mapping_fields_tenant_isolation ON interface_mapping_fields;
      CREATE POLICY interface_mapping_fields_tenant_isolation ON interface_mapping_fields
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
      ALTER TABLE interface_mapping_fields ENABLE ROW LEVEL SECURITY;
      ALTER TABLE interface_mapping_fields FORCE ROW LEVEL SECURITY;

      -- Same parent key as before. Only an atomic route replacement may defer the check.
      ALTER TABLE interface_mapping_rules DROP CONSTRAINT IF EXISTS fk_interface_mapping_rules_leg;
      ALTER TABLE interface_mapping_rules ADD CONSTRAINT fk_interface_mapping_rules_leg
        FOREIGN KEY (tenant_id, applies_to_leg_id, interface_id) REFERENCES interface_legs (tenant_id, id, interface_id)
        DEFERRABLE INITIALLY IMMEDIATE;

      CREATE OR REPLACE FUNCTION interface_mapping_pairs(t uuid, ids uuid[])
      RETURNS TABLE(interface_id uuid, input_leg_id uuid, output_leg_id uuid, rule_id uuid,
                    applies_to_leg_id uuid, environment_scope text[])
      LANGUAGE sql STABLE AS $$
        WITH fields AS (
          SELECT f.interface_id, f.rule_id,
            array_agg(DISTINCT f.leg_id) FILTER (WHERE f.side = 'source') inputs,
            array_agg(DISTINCT f.leg_id) FILTER (WHERE f.side = 'target') outputs
          FROM interface_mapping_fields f
          WHERE f.tenant_id = t AND f.interface_id = ANY(ids) AND f.leg_type IN ('extract','load')
          GROUP BY f.interface_id, f.rule_id
        )
        SELECT f.interface_id, unnest(f.inputs), f.outputs[1], r.id, r.applies_to_leg_id, r.environment_scope
          FROM fields f JOIN interface_mapping_rules r ON r.tenant_id = t AND r.interface_id = f.interface_id AND r.id = f.rule_id
         WHERE r.lifecycle = 'active' AND cardinality(f.outputs) = 1
      $$;

      CREATE OR REPLACE FUNCTION interface_scoped_delivery_ends(t uuid, ids uuid[], by_instance boolean)
      RETURNS TABLE(instance_id uuid, interface_id uuid, output_id uuid, leg_id uuid, destination boolean,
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
        ), contexts AS (
          SELECT p.id, p.interface_id, p.environment FROM interface_instances p
           WHERE by_instance AND p.tenant_id = t AND p.interface_id = ANY(ids)
          UNION ALL SELECT NULL, i.id, NULL FROM interfaces i
           WHERE NOT by_instance AND i.tenant_id = t AND i.id = ANY(ids)
        ), pairs AS (
          SELECT p.id, c.interface_id, c.output_leg_id, c.input_leg_id
            FROM interface_leg_contributions c JOIN contexts p ON p.interface_id = c.interface_id
           WHERE c.tenant_id = t
          UNION
          SELECT p.id, m.interface_id, m.output_leg_id, m.input_leg_id
            FROM interface_mapping_pairs(t, ids) m JOIN contexts p ON p.interface_id = m.interface_id
           WHERE NOT by_instance OR ((m.environment_scope IS NULL OR p.environment = ANY(m.environment_scope))
             AND (m.applies_to_leg_id IS NULL OR EXISTS (SELECT 1 FROM interface_bindings b
               WHERE b.tenant_id = t AND b.interface_instance_id = p.id AND b.interface_leg_id = m.applies_to_leg_id)))
        )
        SELECT p.id, o.iid, o.oid, e.leg, e.destination, e.app,
               coalesce(o.direct OR o.legacy OR (o.sources_confirmed AND a.id IS NOT NULL), false), o.simple
          FROM outputs o JOIN contexts p ON p.interface_id = o.iid
          LEFT JOIN pairs c ON c.id IS NOT DISTINCT FROM p.id AND c.interface_id = o.iid AND c.output_leg_id = o.oid
          LEFT JOIN legs a ON a.interface_id = o.iid AND a.id = coalesce(c.input_leg_id, CASE WHEN o.legacy THEN o.input END)
          CROSS JOIN LATERAL (VALUES
            (o.oid, true, o.target),
            (CASE WHEN o.direct THEN o.oid ELSE a.id END, false,
             CASE WHEN o.direct OR o.oid IS NULL OR o.legacy THEN o.source ELSE a.source_application_id END)
          ) e(leg,destination,app)
        GROUP BY p.id, o.iid, o.oid, e.leg, e.destination, e.app, 7, o.simple
      $$;

      CREATE OR REPLACE FUNCTION interface_delivery_ends(t uuid, ids uuid[])
      RETURNS TABLE(interface_id uuid, output_id uuid, leg_id uuid, destination boolean,
                    application_id uuid, confirmed boolean, simple boolean)
      LANGUAGE sql STABLE AS $$
        SELECT e.interface_id, e.output_id, e.leg_id, e.destination, e.application_id, e.confirmed, e.simple
          FROM interface_scoped_delivery_ends(t, ids, false) e
      $$;
    `);
  }

  async down(): Promise<never> {
    throw new Error('Dropping field references would lose mapping origins. Restore the pre-upgrade backup.');
  }
}
