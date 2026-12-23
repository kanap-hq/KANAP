import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A set is the message. Each output carries a list, optionally replaced for one
 * instance. A null set is the explicit empty list, distinct from inheritance. */
export class InterfaceMessages1856710000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Message links require a transaction');
    const [{ install }] = await runner.query("SELECT to_regclass('interface_message_links') IS NULL AS install");
    await runner.query(`
      CREATE TABLE IF NOT EXISTS interface_message_links (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
        interface_id uuid NOT NULL,
        output_leg_id uuid NOT NULL,
        output_type text NOT NULL CHECK (output_type IN ('load','direct')),
        interface_instance_id uuid,
        mapping_set_id uuid,
        CHECK (mapping_set_id IS NOT NULL OR interface_instance_id IS NOT NULL),
        UNIQUE NULLS NOT DISTINCT (tenant_id, interface_id, output_leg_id, output_type, interface_instance_id, mapping_set_id),
        FOREIGN KEY (tenant_id, interface_id) REFERENCES interfaces (tenant_id, id) ON DELETE CASCADE,
        FOREIGN KEY (tenant_id, interface_id, output_leg_id, output_type)
          REFERENCES interface_legs (tenant_id, interface_id, id, leg_type) ON UPDATE CASCADE ON DELETE CASCADE,
        FOREIGN KEY (tenant_id, interface_instance_id, interface_id)
          REFERENCES interface_instances (tenant_id, id, interface_id) ON DELETE CASCADE,
        FOREIGN KEY (tenant_id, mapping_set_id, interface_id)
          REFERENCES interface_mapping_sets (tenant_id, id, interface_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS ix_message_set ON interface_message_links (tenant_id, mapping_set_id, interface_id);
      CREATE INDEX IF NOT EXISTS ix_message_instance ON interface_message_links (tenant_id, interface_instance_id, interface_id);
      DROP POLICY IF EXISTS interface_message_links_tenant_isolation ON interface_message_links;
      CREATE POLICY interface_message_links_tenant_isolation ON interface_message_links
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
      ALTER TABLE interface_message_links ENABLE ROW LEVEL SECURITY;
      ALTER TABLE interface_message_links FORCE ROW LEVEL SECURITY;
    `);
    // Only on first installation. Re-running must never reattach a detached message.
    if (install) {
      await runner.query('LOCK TABLE interface_mapping_sets, interface_mapping_rules, interface_mapping_groups, interface_mapping_fields, interface_legs IN SHARE MODE');
      const [old] = await runner.query("SELECT current_setting('app.current_tenant', true) AS value");
      let total = 0;
      for (const { id } of await runner.query('SELECT id FROM tenants ORDER BY id')) {
        await runner.query("SELECT set_config('app.current_tenant', $1, true)", [id]);
        const [row] = await runner.query(`WITH added AS (
          INSERT INTO interface_message_links(tenant_id, interface_id, output_leg_id, output_type, mapping_set_id)
          SELECT DISTINCT f.tenant_id, f.interface_id, f.leg_id, f.leg_type, r.mapping_set_id
            FROM interface_mapping_fields f JOIN interface_mapping_rules r
              ON r.tenant_id = f.tenant_id AND r.interface_id = f.interface_id AND r.id = f.rule_id
           WHERE f.tenant_id = $1 AND f.side = 'target'
          ON CONFLICT DO NOTHING RETURNING 1
        ) SELECT count(*)::int AS n FROM added`, [id]);
        total += row.n;
        // An interface that has a single output (every route written before this release) carries
        // each of its messages there. The empty technical set is not a message.
        const [single] = await runner.query(`WITH added AS (
          INSERT INTO interface_message_links(tenant_id, interface_id, output_leg_id, output_type, mapping_set_id)
          SELECT s.tenant_id, s.interface_id, o.id, o.leg_type, s.id
            FROM interface_mapping_sets s
            JOIN interface_legs o ON o.tenant_id = s.tenant_id AND o.interface_id = s.interface_id
             AND o.leg_type IN ('load','direct')
           WHERE s.tenant_id = $1
             AND (SELECT count(*) FROM interface_legs l WHERE l.tenant_id = s.tenant_id
                   AND l.interface_id = s.interface_id AND l.leg_type IN ('load','direct')) = 1
             AND (NOT (s.is_default AND s.name = 'Default')
               OR EXISTS (SELECT 1 FROM interface_mapping_rules r WHERE r.tenant_id = s.tenant_id AND r.mapping_set_id = s.id)
               OR EXISTS (SELECT 1 FROM interface_mapping_groups g WHERE g.tenant_id = s.tenant_id
                    AND g.mapping_set_id = s.id AND g.title NOT IN ('Head','Item')))
             AND NOT EXISTS (SELECT 1 FROM interface_message_links a WHERE a.tenant_id = s.tenant_id AND a.mapping_set_id = s.id)
          ON CONFLICT DO NOTHING RETURNING 1
        ) SELECT count(*)::int AS n FROM added`, [id]);
        total += single.n;
      }
      await runner.query("SELECT set_config('app.current_tenant', $1, true)", [old.value ?? '']);
      console.log('[Migration] Interface message links created:', total);
    }
    // Same coverage calculation as 185667, restricted to messages selected on this route.
    await runner.query(`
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
           JOIN interface_mapping_rules r ON r.tenant_id = t AND r.interface_id = m.interface_id AND r.id = m.rule_id
            JOIN interface_message_links a ON a.tenant_id = t AND a.interface_id = m.interface_id
              AND a.output_leg_id = m.output_leg_id AND a.mapping_set_id = r.mapping_set_id
           WHERE (a.interface_instance_id = p.id OR (a.interface_instance_id IS NULL AND (p.id IS NULL OR NOT EXISTS (
                 SELECT 1 FROM interface_message_links x WHERE x.tenant_id = t AND x.interface_id = m.interface_id
                   AND x.output_leg_id = m.output_leg_id AND x.interface_instance_id = p.id))))
             AND (NOT by_instance OR ((m.environment_scope IS NULL OR p.environment = ANY(m.environment_scope))
             AND (m.applies_to_leg_id IS NULL OR EXISTS (SELECT 1 FROM interface_bindings b
               WHERE b.tenant_id = t AND b.interface_instance_id = p.id AND b.interface_leg_id = m.applies_to_leg_id))))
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
    `);
  }

  async down(): Promise<never> {
    throw new Error('Removing message links would lose instance selections. Restore the pre-upgrade backup.');
  }
}
