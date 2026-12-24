import type { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';

const LOG = '[Migration] InterfaceSharedDefinitionsRemoved:';
const SHARED = ['interface_shared_configs', 'interface_shared_legs'] as const;
const FLOWS = ['interface_legs', 'interface_bindings', 'interface_connection_links'] as const;
/** Read to find the middleware of a leg, to name in the log what is lost, and the connections it alone linked. */
const NAMES = ['app_instances', 'applications', 'connections', 'interface_middleware_applications'] as const;

/** What a leg took from its shared definition. */
const LEG_VALUES = ['trigger_type', 'integration_pattern', 'data_format', 'job_name'] as const;
/** What a binding took from its shared configuration. Its status, trigger and pattern were already its own. */
const BINDING_VALUES = ['source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name', 'authentication_mode', 'monitoring_url',
  'env_notes', 'integration_tool_application_id', 'produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_asset_id'] as const;

const list = (fields: readonly string[], of: (field: string) => string) => fields.map(of).join(', ');
const shown = (fields: readonly string[], of: (field: string) => string) => list(fields, (field) => `'${field}', ${of(field)}`);

/** The middleware end of a leg: an extraction arrives there, a loading leaves from there. */
const RELAY = "CASE l.leg_type WHEN 'extract' THEN l.to_relay_id WHEN 'load' THEN l.from_relay_id END";
const declared = (what: string) => `(SELECT ${what} FROM interface_middleware_applications m WHERE m.tenant_id = l.tenant_id AND m.interface_id = l.interface_id)`;

/**
 * What the screens show of each leg and of each binding, as one document per row. `shared`: read through
 * the two tables, as the servers before this version do; otherwise on the rows alone, as this one does.
 * The job and the format of a binding come from its leg only while the binding holds no format of its own.
 * The middleware of a leg is its own, then its definition's, then the only one its interface declares.
 */
function snapshot(name: string, shared: boolean): string {
  const leg = (field: string) => (shared ? `CASE WHEN l.shared_leg_id IS NULL THEN l.${field} ELSE sl.${field} END` : `l.${field}`);
  const own = (field: string) => (shared ? `CASE WHEN b.shared_config_id IS NULL THEN b.${field} ELSE sc.${field} END` : `b.${field}`);
  const definition = shared ? 'LEFT JOIN interface_shared_legs sl ON sl.tenant_id = l.tenant_id AND sl.id = l.shared_leg_id' : '';
  const configuration = shared ? 'LEFT JOIN interface_shared_configs sc ON sc.tenant_id = b.tenant_id AND sc.id = b.shared_config_id' : '';
  const ownsOutput = shared ? '(b.shared_config_id IS NOT NULL OR b.produced_format IS NOT NULL)' : 'b.produced_format IS NOT NULL';
  const inherited = (value: string, field: string) => `coalesce(${value}, CASE WHEN NOT ${ownsOutput} THEN ${leg(field)} END)`;
  return `
    CREATE TEMP TABLE ${name} ON COMMIT DROP AS
    SELECT 'leg' AS kind, l.tenant_id, l.id, jsonb_build_object(${shown(LEG_VALUES, leg)},
        'middleware', CASE WHEN l.leg_type IN ('extract', 'load') THEN coalesce(${RELAY}, ${shared ? 'sl.middleware_application_id, ' : ''}
          ${declared("CASE WHEN count(*) = 1 THEN (array_agg(m.application_id))[1] END")}) END,
        'sources_confirmed', l.sources_confirmed, 'updated_at', l.updated_at) AS shown
      FROM interface_legs l ${definition}
    UNION ALL
    SELECT 'binding', b.tenant_id, b.id, jsonb_build_object(
        'interface', b.interface_id, 'instance', b.interface_instance_id, 'leg', b.interface_leg_id, 'environment', b.environment,
        'source', b.source_instance_id, 'target', b.target_instance_id, 'updated_at', b.updated_at,
        'status', ${shared ? 'coalesce(b.status, sc.status)' : 'b.status'},
        'trigger', coalesce(b.trigger_type, ${leg('trigger_type')}), 'pattern', coalesce(b.integration_pattern, ${leg('integration_pattern')}),
        'job', ${inherited(own('env_job_name'), 'job_name')}, 'format', ${inherited(own('produced_format'), 'data_format')},
        ${shown(BINDING_VALUES, own)},
        'connections', (SELECT jsonb_agg(jsonb_build_array(x.connection_id, x.notes) ORDER BY x.connection_id)
           FROM interface_connection_links x WHERE x.tenant_id = b.tenant_id AND (x.interface_binding_id = b.id
             ${shared ? 'OR x.shared_config_id = b.shared_config_id' : ''})))
      FROM interface_bindings b
      LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      ${definition} ${configuration}`;
}

/**
 * Removes the half-interfaces (`interface_shared_legs`) and the shared configurations
 * (`interface_shared_configs`): every value belongs to its flow again. No released version ever held either.
 *
 * 1. Reads what each leg and each binding shows, network links included.
 * 2. Copies the values of the definitions onto the legs (their middleware too, where the interface declares
 *    several), those of the configurations onto the bindings, and one network link per binding of a
 *    configuration. The dates of legs, bindings and links do not move: nothing changes on the screens.
 * 3. Names in the log the definitions (their names are lost) and the configurations no binding used. A
 *    connection that such a configuration alone linked is `manual` again, as when a last link goes.
 * 4. Reads each leg and each binding again, without the two tables: one difference and nothing is changed. A
 *    leg whose half-interface goes through a middleware its interface does not declare is such a difference:
 *    the log names the leg, and declaring that middleware on the interface lets the upgrade through.
 * 5. Drops the columns, then the tables, never with `CASCADE`: an object it missed makes it fail.
 *
 * Rerun-safe. down() refuses: a shared definition cannot be told from equal values.
 */
export class InterfaceSharedDefinitionsRemoved1856760000000 implements MigrationInterface {
  name = 'InterfaceSharedDefinitionsRemoved1856760000000';

  public async up(runner: QueryRunner): Promise<void> {
    if (!runner.isTransactionActive) throw new Error('Removing the shared interface definitions requires a transaction');
    const [{ present }] = await runner.query(
      `SELECT count(*)::int AS present FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1::text[])`, [SHARED]);
    // The two tables go in one transaction: one of them alone is a database nobody described.
    if (present === 1) throw new Error('Only one of the two shared interface tables is left. Restore the backup taken before the upgrade.');
    if (present === 0) {
      console.log(`${LOG} already removed`);
      return;
    }
    // Every table at once, those whose protection is lifted below included: a lock taken later could cross another session's.
    await runner.query(`LOCK TABLE ${[...SHARED, ...FLOWS, ...NAMES].join(', ')} IN ACCESS EXCLUSIVE MODE`);
    // Before any copy: these checks and triggers forbid a binding that names a configuration to hold its values.
    await runner.query(`
      DROP TRIGGER IF EXISTS interface_bindings_private ON interface_bindings;
      DROP TRIGGER IF EXISTS interface_bindings_legacy_status ON interface_bindings;
      DROP TRIGGER IF EXISTS interface_bindings_legacy_environment ON interface_bindings;
      DROP TRIGGER IF EXISTS interface_shared_configs_identity ON interface_shared_configs;
      DROP TRIGGER IF EXISTS interface_shared_configs_legacy_status ON interface_shared_configs;
      DROP TRIGGER IF EXISTS interface_treatment_defaults ON interface_shared_configs;
      ALTER TABLE interface_legs DROP CONSTRAINT IF EXISTS ck_interface_legs_owner;
      ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS ck_interface_bindings_owner;
      ALTER TABLE interface_connection_links DROP CONSTRAINT IF EXISTS ck_interface_connection_links_owner,
        DROP CONSTRAINT IF EXISTS fk_interface_connection_links_binding`);

    let unlinked: Array<{ tenant_id: string; ids: string[] }> = [];
    await withRlsDisabled(runner, [...SHARED, ...FLOWS, ...NAMES], async () => {
      await runner.query(snapshot('interface_flows_before', true));
      await this.copy(runner);
      await this.logRemoved(runner);
      unlinked = await runner.query(`
        SELECT c.tenant_id, array_agg(c.id) AS ids FROM connections c WHERE c.risk_mode = 'derived'
          AND EXISTS (SELECT 1 FROM interface_connection_links x WHERE x.tenant_id = c.tenant_id AND x.connection_id = c.id)
          AND NOT EXISTS (SELECT 1 FROM interface_connection_links x WHERE x.tenant_id = c.tenant_id AND x.connection_id = c.id AND x.interface_binding_id IS NOT NULL)
        GROUP BY c.tenant_id`);
      await runner.query('DELETE FROM interface_connection_links WHERE shared_config_id IS NOT NULL');
      await runner.query(snapshot('interface_flows_after', false));
      await this.compare(runner);
      await this.dropColumns(runner);
    });
    await runner.query(`
      DROP TABLE interface_flows_before, interface_flows_after;
      DROP TABLE interface_shared_configs;
      DROP TABLE interface_shared_legs;
      DROP FUNCTION IF EXISTS mark_interface_binding_private();
      DROP FUNCTION IF EXISTS interface_binding_legacy_status();
      DROP FUNCTION IF EXISTS interface_config_legacy_status();
      DROP FUNCTION IF EXISTS initialize_interface_treatment();
      DROP FUNCTION IF EXISTS detach_legacy_interface_binding()`);
    // The write refreshes the search index of its tenant, under its row level security.
    for (const { tenant_id, ids } of unlinked) {
      await runner.query("SELECT set_config('app.current_tenant', $1, true)", [tenant_id]);
      await runner.query("UPDATE connections SET risk_mode = 'manual' WHERE tenant_id = $1 AND id = ANY($2::uuid[])", [tenant_id, ids]);
      console.log(`${LOG} tenant ${tenant_id}: ${ids.length} connection(s) without a link left, their risk is set by hand again`);
    }
    await runner.query("SELECT set_config('app.current_tenant', '', true)");
  }

  public async down(): Promise<never> {
    throw new Error('InterfaceSharedDefinitionsRemoved1856760000000 cannot be reverted: restore the backup taken before the upgrade.');
  }

  private async copy(runner: QueryRunner): Promise<void> {
    const count = async (sql: string) => (await runner.query(`WITH changed AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM changed`))[0].n as number;
    const legs = await count(`
      UPDATE interface_legs l SET ${list(LEG_VALUES, (field) => `${field} = sl.${field}`)}
        FROM interface_shared_legs sl WHERE sl.tenant_id = l.tenant_id AND sl.id = l.shared_leg_id`);
    // An interface with several middlewares leaves the choice to its instances once its leg names none: name it.
    // The sources of the outputs do not change, so their review is not asked for again. The application is the
    // one the leg already goes through: it is named even where it is not marked as a middleware any more.
    await runner.query('ALTER TABLE interface_legs DISABLE TRIGGER review_interface_sources, DISABLE TRIGGER check_interface_relay');
    const relays = await count(`
      UPDATE interface_legs l SET to_relay_id = CASE WHEN l.leg_type = 'extract' THEN sl.middleware_application_id ELSE l.to_relay_id END,
             from_relay_id = CASE WHEN l.leg_type = 'load' THEN sl.middleware_application_id ELSE l.from_relay_id END
        FROM interface_shared_legs sl WHERE sl.tenant_id = l.tenant_id AND sl.id = l.shared_leg_id AND l.leg_type IN ('extract', 'load')
         AND ${RELAY} IS NULL AND coalesce(l.source_application_id, l.target_application_id) IS NOT NULL
         AND ${declared('count(*) > 1 AND bool_or(m.application_id = sl.middleware_application_id)')}`);
    await runner.query('ALTER TABLE interface_legs ENABLE TRIGGER review_interface_sources, ENABLE TRIGGER check_interface_relay');
    const bindings = await count(`
      UPDATE interface_bindings b SET status = coalesce(b.status, sc.status), ${list(BINDING_VALUES, (field) => `${field} = sc.${field}`)}
        FROM interface_shared_configs sc WHERE sc.tenant_id = b.tenant_id AND sc.id = b.shared_config_id`);
    const links = await count(`
      INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id, notes, created_at, updated_at)
      SELECT x.tenant_id, b.id, x.connection_id, x.notes, x.created_at, x.updated_at
        FROM interface_connection_links x
        JOIN interface_bindings b ON b.tenant_id = x.tenant_id AND b.shared_config_id = x.shared_config_id`);
    console.log(`${LOG} values copied onto ${legs} leg(s) and ${bindings} binding(s), ${links} network link(s) written, ${relays} leg(s) name their middleware`);
  }

  /** What is lost is named here, without its addresses. */
  private async logRemoved(runner: QueryRunner): Promise<void> {
    const configs: Array<Record<string, string | null>> = await runner.query(`
      SELECT sc.tenant_id, sc.id, sc.leg_type, sc.env_job_name AS job, s.name AS source, t.name AS target,
             (SELECT count(*) FROM interface_connection_links x WHERE x.tenant_id = sc.tenant_id AND x.shared_config_id = sc.id) AS links
        FROM interface_shared_configs sc
        LEFT JOIN app_instances si ON si.tenant_id = sc.tenant_id AND si.id = sc.source_instance_id
        LEFT JOIN applications s ON s.tenant_id = si.tenant_id AND s.id = si.application_id
        LEFT JOIN app_instances ti ON ti.tenant_id = sc.tenant_id AND ti.id = sc.target_instance_id
        LEFT JOIN applications t ON t.tenant_id = ti.tenant_id AND t.id = ti.application_id
       WHERE NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = sc.tenant_id AND b.shared_config_id = sc.id)
       ORDER BY sc.tenant_id, sc.id`);
    for (const row of configs) {
      console.log(`${LOG} tenant ${row.tenant_id}: unused configuration ${row.id} removed (${row.leg_type}, ${row.source ?? '?'} to ${row.target ?? '?'}, `
        + `job ${row.job ?? 'not set'}, ${row.links} network link(s))`);
    }
    const definitions: Array<Record<string, string | number | null>> = await runner.query(`
      SELECT sl.tenant_id, sl.id, sl.name, sl.leg_type, (SELECT count(*)::int FROM interface_legs l WHERE l.tenant_id = sl.tenant_id AND l.shared_leg_id = sl.id) AS legs
        FROM interface_shared_legs sl ORDER BY sl.tenant_id, sl.id`);
    for (const row of definitions) {
      console.log(`${LOG} tenant ${row.tenant_id}: half-interface ${row.id} removed (${row.leg_type}, "${row.name}"), `
        + (row.legs ? `its values are on ${row.legs} leg(s)` : 'no leg used it'));
    }
  }

  private async compare(runner: QueryRunner): Promise<void> {
    const differences: Array<{ kind: string; tenant_id: string; id: string; fields: string[] }> = await runner.query(`
      SELECT kind, tenant_id, id, ARRAY(SELECT coalesce(o.key, n.key) FROM jsonb_each(b.shown) o FULL JOIN jsonb_each(a.shown) n ON n.key = o.key
               WHERE o.value IS DISTINCT FROM n.value ORDER BY 1) AS fields
        FROM interface_flows_before b FULL JOIN interface_flows_after a USING (kind, tenant_id, id)
       WHERE b.shown IS DISTINCT FROM a.shown ORDER BY kind, tenant_id, id`);
    if (differences.length) {
      for (const row of differences.slice(0, 20)) console.error(`${LOG} tenant ${row.tenant_id}: ${row.kind} ${row.id} would change (${row.fields.join(', ')})`);
      throw new Error(`${differences.length} leg(s) or binding(s) would not keep the values they show. Nothing was changed.`);
    }
    const [{ legs, bindings }] = await runner.query(`SELECT count(*) FILTER (WHERE kind = 'leg')::int AS legs,
      count(*) FILTER (WHERE kind = 'binding')::int AS bindings FROM interface_flows_after`);
    console.log(`${LOG} ${legs} leg(s) and ${bindings} binding(s) compared, all identical`);
  }

  private async dropColumns(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE interface_bindings
        DROP CONSTRAINT IF EXISTS fk_interface_binding_role, DROP CONSTRAINT IF EXISTS fk_interface_bindings_definition,
        DROP CONSTRAINT IF EXISTS fk_interface_bindings_config, DROP CONSTRAINT IF EXISTS fk_interface_bindings_config_role;
      ALTER TABLE interface_connection_links DROP CONSTRAINT IF EXISTS fk_interface_connection_links_config;
      ALTER TABLE interface_legs DROP CONSTRAINT IF EXISTS fk_interface_legs_shared;
      DROP INDEX IF EXISTS uq_interface_bindings_owner, ix_interface_binding_role, ix_interface_bindings_config, ix_interface_bindings_definition,
        ix_interface_connection_links_private, uq_interface_legs_definition, ix_interface_legs_shared;
      ALTER TABLE interface_bindings DROP COLUMN IF EXISTS shared_config_id, DROP COLUMN IF EXISTS shared_leg_id,
        DROP COLUMN IF EXISTS is_private, DROP COLUMN IF EXISTS config_leg_type, ALTER COLUMN status SET NOT NULL;
      ALTER TABLE interface_legs DROP COLUMN IF EXISTS shared_leg_id, ALTER COLUMN trigger_type SET NOT NULL,
        ALTER COLUMN integration_pattern SET NOT NULL, ALTER COLUMN data_format SET NOT NULL;
      ALTER TABLE interface_connection_links DROP CONSTRAINT IF EXISTS uq_interface_connection_config,
        DROP COLUMN IF EXISTS shared_config_id, DROP COLUMN IF EXISTS private_binding, ALTER COLUMN interface_binding_id SET NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_bindings_tenant_id ON interface_bindings (tenant_id, id);
      ALTER TABLE interface_connection_links ADD CONSTRAINT fk_interface_connection_links_binding
        FOREIGN KEY (tenant_id, interface_binding_id) REFERENCES interface_bindings (tenant_id, id) ON DELETE CASCADE NOT VALID`);
    // As `1856600000000` left it: an old link of a missing binding stays, and its key checks the new ones.
    const [{ orphans }] = await runner.query(`SELECT count(*)::int AS orphans FROM interface_connection_links x
      WHERE NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = x.tenant_id AND b.id = x.interface_binding_id)`);
    if (orphans) console.log(`${LOG} fk_interface_connection_links_binding NOT VALID, retained ${orphans} orphan reference(s)`);
    else await runner.query('ALTER TABLE interface_connection_links VALIDATE CONSTRAINT fk_interface_connection_links_binding');
  }
}
