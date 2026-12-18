import { MigrationInterface, QueryRunner } from 'typeorm';
import { reconcileInterfaceInstances } from '../common/interface-instance-backfill';
import { withRlsDisabled } from '../common/migration-rls';

// The tables of the first interface instances migration, locked and read the same way.
const tables = [
  'companies', 'applications', 'application_companies', 'app_instances', 'app_instance_companies', 'connections',
  'interfaces', 'interface_companies', 'interface_middleware_applications', 'interface_legs',
  'interface_bindings', 'interface_connection_links', 'interface_mapping_sets', 'interface_mapping_groups',
  'interface_mapping_rules',
  'interface_instances', 'interface_instance_companies', 'interface_shared_legs', 'interface_shared_configs',
];
const analyzed = [
  'interface_instances', 'interface_instance_companies', 'interface_shared_legs', 'interface_shared_configs',
  'interface_legs', 'interface_bindings', 'interface_connection_links',
];
const prefix = '[InterfaceInstancesRequired]';

/**
 * The final cutover: every binding belongs to an interface instance. Replays the reconciliation
 * under the former leg/environment key, repairs what it leaves, then requires the parent, removes
 * the compatibility trigger and retires the former key. Counts are logged per tenant, no content.
 */
export class InterfaceInstancesRequired1856610000000 implements MigrationInterface {
  name = 'InterfaceInstancesRequired1856610000000';

  async up(runner: QueryRunner): Promise<void> {
    if (!runner.isTransactionActive) throw new Error('Interface instances require a transaction');
    await runner.query(`LOCK TABLE ${tables.join(', ')} IN ACCESS EXCLUSIVE MODE`);
    await withRlsDisabled(runner, tables, async () => {
      await reconcileInterfaceInstances(runner);
      const tenantIds: Array<{ tenant_id: string }> = await runner.query(`
        SELECT tenant_id FROM interface_bindings WHERE interface_instance_id IS NULL
        UNION
        SELECT p.tenant_id FROM interface_instances p WHERE NOT EXISTS (
          SELECT 1 FROM interface_bindings b WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)
        ORDER BY 1`);
      for (const { tenant_id } of tenantIds) await repairTenant(runner, tenant_id);
      await assertParents(runner);
      await runner.query(`
        DROP TRIGGER IF EXISTS interface_bindings_legacy_environment ON interface_bindings;
        DROP FUNCTION IF EXISTS detach_legacy_interface_binding();
        ALTER TABLE interface_bindings ALTER COLUMN interface_instance_id SET NOT NULL`);
      const [cell] = await runner.query(`SELECT 1 FROM pg_constraint WHERE conrelid = 'interface_bindings'::regclass
        AND conname = 'uq_interface_binding_cell' AND contype = 'u'`);
      if (!cell) {
        await runner.query(`ALTER TABLE interface_bindings
          ADD CONSTRAINT uq_interface_binding_cell UNIQUE (tenant_id, interface_instance_id, interface_leg_id)`);
      }
      await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS uq_interface_binding_env_leg');
      await validateKeys(runner);
    });
    for (const table of analyzed) await runner.query(`ANALYZE ${table}`);
  }

  async down(): Promise<never> {
    throw new Error('Interface instances cannot be made optional again safely. Restore the pre-upgrade backup.');
  }
}

/**
 * The rows the reconciliation leaves. A binding of a missing tenant, or whose interface is not in its
 * tenant, can have no parent: it is deleted with its network links. Any other binding joins the oldest
 * parent of its attachment (`created_at, id`) whose cell is free, else a parent created for it. A
 * parent without bindings is removed unless someone named or restricted it.
 */
async function repairTenant(runner: QueryRunner, tenantId: string) {
  const orphans: Array<{ id: string; missing_tenant: boolean }> = await runner.query(`
    SELECT b.id, t.id IS NULL AS missing_tenant
      FROM interface_bindings b LEFT JOIN tenants t ON t.id = b.tenant_id
     WHERE b.tenant_id = $1 AND b.interface_instance_id IS NULL
       AND (t.id IS NULL OR NOT EXISTS (SELECT 1 FROM interfaces i WHERE i.tenant_id = b.tenant_id AND i.id = b.interface_id))
     ORDER BY b.id`, [tenantId]);
  const removed = { missing_tenant: 0, missing_interface: 0, network_links: 0, manual_risk: 0 };
  if (orphans.length) {
    const ids = orphans.map((row) => row.id);
    const [links] = await runner.query(`WITH gone AS (
        DELETE FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = ANY($2::uuid[]) RETURNING connection_id
      ) SELECT count(*)::int AS n, array_agg(DISTINCT connection_id) AS connections FROM gone`, [tenantId, ids]);
    if (links.n && !orphans[0].missing_tenant) {
      // The connection update also refreshes this tenant's search index under RLS.
      const [previous] = await runner.query("SELECT current_setting('app.current_tenant', true) AS tenant");
      await runner.query("SELECT set_config('app.current_tenant', $1, true)", [tenantId]);
      const [risk] = await runner.query(`WITH changed AS (
          UPDATE connections c SET risk_mode = 'manual'
           WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[]) AND c.risk_mode = 'derived'
             AND NOT EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = $1 AND l.connection_id = c.id)
          RETURNING 1
        ) SELECT count(*)::int AS n FROM changed`, [tenantId, links.connections]);
      removed.manual_risk = risk.n;
      await runner.query("SELECT set_config('app.current_tenant', $1, true)", [previous.tenant ?? '']);
    }
    const [bindings] = await runner.query(`WITH gone AS (
        DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND interface_instance_id IS NULL RETURNING 1
      ) SELECT count(*)::int AS n FROM gone`, [tenantId, ids]);
    if (bindings.n !== ids.length) throw new Error(`Interface bindings changed during the migration in tenant ${tenantId}`);
    removed.missing_tenant = orphans.filter((row) => row.missing_tenant).length;
    removed.missing_interface = orphans.length - removed.missing_tenant;
    removed.network_links = links.n;
    console.log(`${prefix} ${tenantId}: removed ${JSON.stringify(removed)}`);
  }

  // The n-th unassigned binding of a cell takes the n-th parent of its attachment where that cell is free.
  const [joined] = await runner.query(`
    WITH parents AS (
      SELECT id, interface_id, environment,
             row_number() OVER (PARTITION BY interface_id, environment ORDER BY created_at, id) AS rank
        FROM interface_instances WHERE tenant_id = $1
    ), loose AS (
      SELECT id, interface_id, environment, interface_leg_id,
             row_number() OVER (PARTITION BY interface_id, environment, interface_leg_id ORDER BY created_at, id) AS n
        FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id IS NULL
    ), free AS (
      SELECT g.interface_id, g.environment, g.interface_leg_id, p.id AS parent_id, p.rank,
             row_number() OVER (PARTITION BY g.interface_id, g.environment, g.interface_leg_id ORDER BY p.rank) AS n
        FROM (SELECT DISTINCT interface_id, environment, interface_leg_id FROM loose) g
        JOIN parents p ON p.interface_id = g.interface_id AND p.environment = g.environment
       WHERE NOT EXISTS (SELECT 1 FROM interface_bindings o WHERE o.tenant_id = $1
                          AND o.interface_instance_id = p.id AND o.interface_leg_id = g.interface_leg_id)
    ), changed AS (
      UPDATE interface_bindings b SET interface_instance_id = f.parent_id
        FROM loose l JOIN free f USING (interface_id, environment, interface_leg_id, n)
       WHERE b.tenant_id = $1 AND b.id = l.id
      RETURNING f.rank
    ) SELECT count(*) FILTER (WHERE rank = 1)::int AS joined_oldest,
             count(*) FILTER (WHERE rank > 1)::int AS joined_later FROM changed`, [tenantId]);

  // Group overflow by occurrence so that distinct legs share the same new path.
  const [overflow] = await runner.query(`
    WITH remaining AS (
      SELECT id, interface_id, environment,
             row_number() OVER (PARTITION BY interface_id, environment, interface_leg_id ORDER BY created_at, id) AS n
        FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id IS NULL
    ), paths AS (
      SELECT gen_random_uuid() AS id, interface_id, environment, n FROM remaining GROUP BY interface_id, environment, n
    ), added AS (
      INSERT INTO interface_instances (id, tenant_id, interface_id, environment, lifecycle)
      SELECT p.id, i.tenant_id, i.id, p.environment, i.lifecycle
        FROM paths p JOIN interfaces i ON i.tenant_id = $1 AND i.id = p.interface_id
      RETURNING id
    ), attached AS (
      UPDATE interface_bindings b SET interface_instance_id = p.id
        FROM remaining r JOIN paths p USING (interface_id, environment, n) JOIN added a ON a.id = p.id
       WHERE b.tenant_id = $1 AND b.id = r.id RETURNING 1
    ) SELECT (SELECT count(*)::int FROM added) AS parents_created, count(*)::int AS attached FROM attached`, [tenantId]);

  const [empty] = await runner.query(`
    WITH empty AS (
      SELECT p.id, p.name IS NULL AND NOT EXISTS (SELECT 1 FROM interface_instance_companies c
               WHERE c.tenant_id = p.tenant_id AND c.interface_instance_id = p.id) AS technical
        FROM interface_instances p
       WHERE p.tenant_id = $1 AND NOT EXISTS (SELECT 1 FROM interface_bindings b
               WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)
    ), gone AS (
      DELETE FROM interface_instances p USING empty e WHERE p.tenant_id = $1 AND p.id = e.id AND e.technical RETURNING 1
    ) SELECT (SELECT count(*)::int FROM gone) AS empty_parents_removed,
             (SELECT count(*)::int FROM empty WHERE NOT technical) AS empty_parents_kept`, [tenantId]);
  // Parents someone named or restricted are counted with a repair, and never removed.
  const repaired = { ...joined, parents_created: overflow.parents_created, ...empty };
  if (repaired.joined_oldest + repaired.joined_later + repaired.parents_created + repaired.empty_parents_removed > 0) {
    console.log(`${prefix} ${tenantId}: ${JSON.stringify(repaired)}`);
  }
}

/** Every binding has a parent of its tenant, interface and attachment, and each cell is used once. */
async function assertParents(runner: QueryRunner) {
  const [state] = await runner.query(`
    SELECT
      (SELECT count(*)::int FROM interface_bindings WHERE interface_instance_id IS NULL) AS unassigned,
      (SELECT count(*)::int FROM (SELECT 1 FROM interface_bindings WHERE interface_instance_id IS NOT NULL
         GROUP BY tenant_id, interface_instance_id, interface_leg_id HAVING count(*) > 1) d) AS duplicate_cells,
      (SELECT count(*)::int FROM interface_bindings b WHERE b.interface_instance_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM interface_instances p WHERE p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
           AND p.interface_id = b.interface_id AND p.environment = b.environment)) AS mismatched`);
  if (state.unassigned || state.duplicate_cells || state.mismatched) {
    throw new Error(`Interface bindings without a consistent parent: ${JSON.stringify(state)}`);
  }
}

/** Validate each key still NOT VALID on these tables once clean; otherwise keep it and log its orphans. */
async function validateKeys(runner: QueryRunner) {
  const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const keys: Array<{ name: string; child: string; parent: string; columns: string[]; refs: string[] }> = await runner.query(`
    SELECT k.conname AS name, c.relname AS child, p.relname AS parent,
           array(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY u(attnum, n)
                   JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum ORDER BY u.n) AS columns,
           array(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY u(attnum, n)
                   JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = u.attnum ORDER BY u.n) AS refs
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
     WHERE k.contype = 'f' AND NOT k.convalidated AND c.relnamespace = 'public'::regnamespace AND c.relname = ANY($1)
       AND p.relnamespace = c.relnamespace AND p.relname = ANY($1)
       AND k.conkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = c.oid AND attname = 'tenant_id')
       AND k.confkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = p.oid AND attname = 'tenant_id')
     ORDER BY k.conname`, [tables]);
  for (const key of keys) {
    const filled = key.columns.map((column) => `c.${ident(column)} IS NOT NULL`).join(' AND ');
    const match = key.columns.map((column, i) => `p.${ident(key.refs[i])} = c.${ident(column)}`).join(' AND ');
    const missing: Array<{ tenant_id: string; n: number }> = await runner.query(`
      SELECT c.tenant_id, count(*)::int AS n FROM ${ident(key.child)} c
       WHERE ${filled} AND NOT EXISTS (SELECT 1 FROM ${ident(key.parent)} p WHERE ${match})
       GROUP BY c.tenant_id ORDER BY c.tenant_id`);
    for (const row of missing) {
      console.log(`${prefix} ${row.tenant_id}: ${key.name} NOT VALID, retained ${row.n} orphan reference(s)`);
    }
    if (!missing.length) await runner.query(`ALTER TABLE ${ident(key.child)} VALIDATE CONSTRAINT ${ident(key.name)}`);
  }
}
