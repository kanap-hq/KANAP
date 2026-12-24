import type { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';

const LOG = '[Migration] InterfaceJobs:';
const JOBS = ['interface_jobs', 'interface_binding_jobs', 'interface_job_messages'] as const;
const FLOWS = ['interface_bindings', 'interface_legs'] as const;
/** Read for the flow's own name, for the tool written in the notes, and to name the flows of a refusal. */
const NAMES = ['interfaces', 'app_instances', 'applications'] as const;
/** What the keys of the new tables point at, with the tables above. */
const TARGETS = ['assets', 'interface_mapping_sets', 'tenants'] as const;

/** The columns of a flow that its jobs take over. */
const MOVED = ['source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name', 'authentication_mode', 'monitoring_url', 'env_notes',
  'integration_tool_application_id', 'produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_asset_id', 'trigger_type',
  'integration_pattern'] as const;

/** What two flows with the same job must agree on. Their addresses are put together instead. */
const SAME = ['name', 'trigger_type', 'trigger_details', 'integration_pattern', 'data_format', 'authentication_mode', 'monitoring_url', 'notes'] as const;

const list = (fields: readonly string[], of: (field: string) => string) => fields.map(of).join(', ');
/** A blank shows nothing: it is a missing value. */
const given = (value: string) => `nullif(btrim(${value}, E' \\t\\r\\n'), '')`;
/** The addresses of a text, one per line, without blank lines nor duplicates, in their order. */
const lines = (value: string) => `ARRAY(SELECT x.line FROM (SELECT btrim(p.line, E' \\t\\r') AS line, min(p.place) AS place
  FROM regexp_split_to_table(coalesce(${value}, ''), E'\\n') WITH ORDINALITY p(line, place) GROUP BY 1) x WHERE x.line <> '' ORDER BY x.place)`;

/**
 * What the screens show of each flow before the upgrade. A flow without a format of its own shows the job and
 * the format of its leg; one without a trigger or a pattern of its own shows its leg's. `flow_name`: its
 * label, else its two applications, else its interface. `tool`: an integration tool that is at neither end of the flow.
 */
const BEFORE = `
  CREATE TEMP TABLE interface_flows_before ON COMMIT DROP AS
  SELECT f.*, (f.job_name IS NOT NULL OR f.runner_instance_id IS NOT NULL OR f.runner_asset_id IS NOT NULL OR cardinality(f.sources) > 0
      OR cardinality(f.targets) > 0 OR f.trigger_details IS NOT NULL OR f.authentication_mode IS NOT NULL OR f.monitoring_url IS NOT NULL
      OR f.notes IS NOT NULL OR f.tool IS NOT NULL OR f.own_values) AS has_job
    FROM (
      SELECT b.tenant_id, b.id, b.interface_id, i.interface_reference, b.created_at, b.updated_at, l.leg_type,
        jsonb_build_object('interface', b.interface_id, 'instance', b.interface_instance_id, 'leg', b.interface_leg_id, 'environment', b.environment,
          'source', b.source_instance_id, 'target', b.target_instance_id, 'status', b.status, 'created', b.created_at, 'updated', b.updated_at) AS flow,
        coalesce(${given('l.flow_label')}, ${given("concat_ws(' → ', sa.name, ta.name)")}, ${given('i.name')}, i.interface_reference, 'Job') AS flow_name,
        coalesce(${given('b.env_job_name')}, CASE WHEN b.produced_format IS NULL THEN ${given('l.job_name')} END) AS job_name,
        b.job_runner_instance_id AS runner_instance_id, b.job_runner_asset_id AS runner_asset_id,
        coalesce(${given('b.trigger_type')}, ${given('l.trigger_type')}) AS trigger_type, ${given('b.trigger_details')} AS trigger_details,
        coalesce(${given('b.integration_pattern')}, ${given('l.integration_pattern')}) AS integration_pattern,
        coalesce(${given('b.produced_format')}, ${given('l.data_format')}) AS data_format,
        ${given('b.authentication_mode')} AS authentication_mode, ${given('b.monitoring_url')} AS monitoring_url, ${given('b.env_notes')} AS notes,
        ${given('b.result_name')} AS result_name, ${lines('b.source_endpoint')} AS sources, ${lines('b.target_endpoint')} AS targets,
        CASE WHEN tool.id IS DISTINCT FROM sa.id AND tool.id IS DISTINCT FROM ta.id THEN tool.name END AS tool,
        (${given('b.produced_format')} IS NOT NULL AND (${given('b.produced_format')} IS DISTINCT FROM ${given('l.data_format')} OR ${given('l.job_name')} IS NOT NULL)
          OR coalesce(${given('b.trigger_type')}, ${given('l.trigger_type')}) IS DISTINCT FROM ${given('l.trigger_type')}
          OR coalesce(${given('b.integration_pattern')}, ${given('l.integration_pattern')}) IS DISTINCT FROM ${given('l.integration_pattern')}) AS own_values
        FROM interface_bindings b
        JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
        LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
        LEFT JOIN app_instances si ON si.tenant_id = b.tenant_id AND si.id = b.source_instance_id
        LEFT JOIN applications sa ON sa.tenant_id = si.tenant_id AND sa.id = si.application_id
        LEFT JOIN app_instances ti ON ti.tenant_id = b.tenant_id AND ti.id = b.target_instance_id
        LEFT JOIN applications ta ON ta.tenant_id = ti.tenant_id AND ta.id = ti.application_id
        LEFT JOIN applications tool ON tool.tenant_id = b.tenant_id AND tool.id = b.integration_tool_application_id) f`;

/** The job each flow asks for: flows with the same name at the same place share one, any other has its own. */
const WANTED = `
  CREATE TEMP TABLE interface_flow_jobs ON COMMIT DROP AS
  SELECT w.*, first_value(w.binding_id) OVER (PARTITION BY w.tenant_id, w.job_key ORDER BY w.created_at, w.binding_id) AS owner_id
    FROM (
      SELECT f.tenant_id, f.id AS binding_id, f.interface_id, f.interface_reference, f.flow, f.created_at, f.updated_at,
             coalesce(f.job_name, f.flow_name) AS name, f.runner_instance_id, f.runner_asset_id,
             CASE WHEN f.leg_type IN ('extract', 'transform', 'load') THEN f.leg_type END AS role,
             f.trigger_type, f.trigger_details, f.integration_pattern, f.data_format, f.authentication_mode, f.monitoring_url, f.sources, f.targets,
             nullif(concat_ws(E'\\n', f.notes, 'Integration tool: ' || f.tool), '') AS notes,
             CASE WHEN f.runner_instance_id IS NULL AND f.runner_asset_id IS NULL THEN f.id::text
               ELSE coalesce(f.runner_instance_id, f.runner_asset_id)::text || ' ' || lower(f.job_name) END AS job_key
        FROM interface_flows_before f WHERE f.has_job) w`;

/** The addresses of every flow of a job, each once, in the order of the flows. */
const united = (column: 'sources' | 'targets') => `(
  SELECT string_agg(a.line, E'\\n' ORDER BY a.place) FROM (
    SELECT o.line, min(o.place) AS place FROM (
      SELECT u.line, row_number() OVER (ORDER BY m.created_at, m.binding_id, u.place) AS place
        FROM interface_flow_jobs m CROSS JOIN LATERAL unnest(m.${column}) WITH ORDINALITY u(line, place)
       WHERE m.tenant_id = w.tenant_id AND m.job_key = w.job_key) o GROUP BY o.line) a)`;

/**
 * The technical values of a flow go to its jobs (`interface_jobs`): a job has a name and a place, belongs to
 * any number of flows, and a flow carries any number of jobs in their order (`interface_binding_jobs`).
 * `interface_job_messages` says which messages of an interface a job carries: nobody chose any yet, none is written.
 *
 * 1. Reads what each flow shows, its leg's values included where it has none of its own.
 * 2. Gives one job to each flow that shows a name, an address, a detail of its trigger, an authentication, a
 *    monitoring address, notes, or an integration tool that is at neither of its ends (written in the notes).
 *    A flow without a job name lends its own. The trigger, the pattern and the format alone do not count
 *    while they are its leg's. Flows with the same job name at the same place share the job: their addresses
 *    are put together; any other difference between them stops the upgrade and the log names the flows. No released version
 *    ever recorded a place: there each flow has a job of its own.
 * 3. Reads each flow again through its job: one difference and nothing is changed. The dates do not move.
 * 4. Drops the columns, never with `CASCADE`: an object it missed makes it fail.
 *
 * Rerun-safe. down() refuses: a flow with several jobs has no room left in the old columns.
 */
export class InterfaceJobs1856770000000 implements MigrationInterface {
  name = 'InterfaceJobs1856770000000';

  public async up(runner: QueryRunner): Promise<void> {
    if (!runner.isTransactionActive) throw new Error('Moving the technical values of the flows to their jobs requires a transaction');
    const [{ tables, columns }] = await runner.query(`
      SELECT (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1::text[])) AS tables,
             (SELECT count(*)::int FROM pg_attribute WHERE attrelid = 'interface_bindings'::regclass AND NOT attisdropped AND attname = ANY($2::text[])) AS columns`,
    [JOBS, MOVED]);
    if (tables === JOBS.length && columns === 0) {
      console.log(`${LOG} already done`);
      return;
    }
    // Everything goes in one transaction: a part of it alone is a database nobody described.
    if (tables !== 0 || columns !== MOVED.length) {
      throw new Error('The jobs of the interface flows are only partly there. Restore the backup taken before the upgrade.');
    }
    // Every table at once, those whose protection is lifted below included: a lock taken later could cross another session's.
    await runner.query(`LOCK TABLE ${[...FLOWS, ...NAMES, ...TARGETS].join(', ')} IN ACCESS EXCLUSIVE MODE`);
    await this.create(runner);
    await withRlsDisabled(runner, [...FLOWS, ...NAMES], async () => {
      await runner.query(BEFORE);
      await runner.query(WANTED);
      await this.refuse(runner);
      await this.copy(runner);
      await this.compare(runner);
      await this.dropColumns(runner);
    });
    await runner.query('DROP TABLE interface_flow_jobs, interface_flows_before');
    await this.protect(runner);
  }

  public async down(): Promise<never> {
    throw new Error('InterfaceJobs1856770000000 cannot be reverted: restore the backup taken before the upgrade.');
  }

  private async create(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_bindings_interface ON interface_bindings (tenant_id, id, interface_id);
      CREATE TABLE interface_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants (id) ON DELETE CASCADE,
        name text NOT NULL,
        runner_instance_id uuid,
        runner_asset_id uuid,
        roles text[] NOT NULL DEFAULT '{}',
        trigger_type text,
        trigger_details text,
        integration_pattern text,
        data_format text,
        authentication_mode text,
        monitoring_url text,
        source_addresses text,
        target_addresses text,
        notes text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_interface_jobs_tenant_id UNIQUE (tenant_id, id),
        CONSTRAINT ck_interface_jobs_name CHECK (btrim(name) <> '' AND name = btrim(name)),
        CONSTRAINT ck_interface_jobs_runner CHECK (runner_instance_id IS NULL OR runner_asset_id IS NULL),
        CONSTRAINT ck_interface_jobs_roles CHECK (roles <@ ARRAY['extract', 'transform', 'load']),
        CONSTRAINT fk_interface_jobs_runner FOREIGN KEY (tenant_id, runner_instance_id) REFERENCES app_instances (tenant_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_interface_jobs_runner_asset FOREIGN KEY (tenant_id, runner_asset_id) REFERENCES assets (tenant_id, id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX uq_interface_jobs_instance ON interface_jobs (tenant_id, runner_instance_id, lower(name)) WHERE runner_instance_id IS NOT NULL;
      CREATE UNIQUE INDEX uq_interface_jobs_asset ON interface_jobs (tenant_id, runner_asset_id, lower(name)) WHERE runner_asset_id IS NOT NULL;
      CREATE TABLE interface_binding_jobs (
        tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
        interface_id uuid NOT NULL,
        binding_id uuid NOT NULL,
        job_id uuid NOT NULL,
        position integer NOT NULL,
        PRIMARY KEY (tenant_id, binding_id, job_id),
        CONSTRAINT fk_interface_binding_jobs_binding FOREIGN KEY (tenant_id, binding_id, interface_id)
          REFERENCES interface_bindings (tenant_id, id, interface_id) ON DELETE CASCADE,
        CONSTRAINT fk_interface_binding_jobs_job FOREIGN KEY (tenant_id, job_id) REFERENCES interface_jobs (tenant_id, id) ON DELETE RESTRICT
      );
      CREATE INDEX ix_interface_binding_jobs_job ON interface_binding_jobs (tenant_id, job_id, interface_id);
      CREATE INDEX ix_interface_binding_jobs_interface ON interface_binding_jobs (tenant_id, interface_id, binding_id);
      CREATE TABLE interface_job_messages (
        tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
        interface_id uuid NOT NULL,
        job_id uuid NOT NULL,
        mapping_set_id uuid NOT NULL,
        PRIMARY KEY (tenant_id, job_id, mapping_set_id),
        CONSTRAINT fk_interface_job_messages_job FOREIGN KEY (tenant_id, job_id) REFERENCES interface_jobs (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_interface_job_messages_set FOREIGN KEY (tenant_id, mapping_set_id, interface_id)
          REFERENCES interface_mapping_sets (tenant_id, id, interface_id) ON DELETE CASCADE
      );
      CREATE INDEX ix_interface_job_messages_set ON interface_job_messages (tenant_id, mapping_set_id, interface_id);
      CREATE INDEX ix_interface_job_messages_interface ON interface_job_messages (tenant_id, interface_id, job_id)`);
  }

  /** What no job could hold without a choice nobody made. Only an unreleased version could write any of it. */
  private async refuse(runner: QueryRunner): Promise<void> {
    const shown = (alias: string) => `${alias}.interface_reference || ' ' || ${alias}.id`;
    const rows: Array<{ tenant_id: string; what: string; flows: string[] }> = await runner.query(`
      SELECT f.tenant_id, 'a result name has no place any more' AS what, array_agg(${shown('f')} ORDER BY f.id) AS flows
        FROM interface_flows_before f WHERE f.result_name IS NOT NULL GROUP BY f.tenant_id
      UNION ALL
      SELECT f.tenant_id, 'a job without a name has a place', array_agg(${shown('f')} ORDER BY f.id)
        FROM interface_flows_before f WHERE f.job_name IS NULL AND (f.runner_instance_id IS NOT NULL OR f.runner_asset_id IS NOT NULL) GROUP BY f.tenant_id
      UNION ALL
      SELECT w.tenant_id, 'the job "' || min(w.name) || '" has different values (' || concat_ws(', ',
          ${list(SAME, (field) => `CASE WHEN count(DISTINCT coalesce(w.${field}, '')) > 1 THEN '${field}' END`)}) || ')',
          array_agg(w.interface_reference || ' ' || w.binding_id ORDER BY w.binding_id)
        FROM interface_flow_jobs w GROUP BY w.tenant_id, w.job_key
      HAVING ${SAME.map((field) => `count(DISTINCT coalesce(w.${field}, '')) > 1`).join(' OR ')}`);
    if (!rows.length) return;
    for (const row of rows) console.error(`${LOG} tenant ${row.tenant_id}: ${row.what}, flows ${row.flows.join(', ')}`);
    throw new Error(`${rows.length} job(s) of the interface flows cannot be moved without losing a value: the log names the flows. Nothing was changed.`);
  }

  private async copy(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE interface_flow_jobs ADD COLUMN job_id uuid');
    // Each job reads its flows below: without them, the time grows with the square of the flows.
    await runner.query('CREATE INDEX ON interface_flow_jobs (tenant_id, job_key)');
    await runner.query('ANALYZE interface_flow_jobs');
    // The id is drawn once per job, then each of its flows takes it.
    await runner.query(`WITH drawn AS MATERIALIZED (SELECT tenant_id, job_key, gen_random_uuid() AS id FROM interface_flow_jobs GROUP BY tenant_id, job_key)
      UPDATE interface_flow_jobs w SET job_id = d.id FROM drawn d WHERE d.tenant_id = w.tenant_id AND d.job_key = w.job_key`);
    const count = async (sql: string) => (await runner.query(`WITH changed AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM changed`))[0].n as number;
    const values = ['name', 'runner_instance_id', 'runner_asset_id', 'trigger_type', 'trigger_details', 'integration_pattern', 'data_format',
      'authentication_mode', 'monitoring_url', 'notes'];
    const jobs = await count(`
      INSERT INTO interface_jobs (id, tenant_id, ${values.join(', ')}, roles, source_addresses, target_addresses, created_at, updated_at)
      SELECT w.job_id, w.tenant_id, ${list(values, (field) => `w.${field}`)},
             ARRAY(SELECT r FROM unnest(ARRAY['extract', 'transform', 'load']) WITH ORDINALITY o(r, place) WHERE EXISTS (
               SELECT 1 FROM interface_flow_jobs m WHERE m.tenant_id = w.tenant_id AND m.job_key = w.job_key AND m.role = o.r) ORDER BY o.place),
             ${united('sources')}, ${united('targets')},
             (SELECT min(m.created_at) FROM interface_flow_jobs m WHERE m.tenant_id = w.tenant_id AND m.job_key = w.job_key),
             (SELECT max(m.updated_at) FROM interface_flow_jobs m WHERE m.tenant_id = w.tenant_id AND m.job_key = w.job_key)
        FROM interface_flow_jobs w WHERE w.binding_id = w.owner_id`);
    const links = await count(`
      INSERT INTO interface_binding_jobs (tenant_id, interface_id, binding_id, job_id, position)
      SELECT tenant_id, interface_id, binding_id, job_id, 0 FROM interface_flow_jobs`);
    console.log(`${LOG} ${jobs} job(s) created for ${links} flow(s)`);
    const shared: Array<{ tenant_id: string; name: string; flows: number }> = await runner.query(`
      SELECT tenant_id, min(name) AS name, count(*)::int AS flows FROM interface_flow_jobs GROUP BY tenant_id, job_key HAVING count(*) > 1 ORDER BY 1, 2`);
    for (const row of shared) console.log(`${LOG} tenant ${row.tenant_id}: "${row.name}" is one job for ${row.flows} flows`);
  }

  /** Reads each flow through the new tables only, and what it showed from the first reading only. */
  private async compare(runner: QueryRunner): Promise<void> {
    const same: Array<[string, string, string]> = [
      ['flow', 'f.flow', `jsonb_build_object('interface', b.interface_id, 'instance', b.interface_instance_id, 'leg', b.interface_leg_id, 'environment', b.environment,
        'source', b.source_instance_id, 'target', b.target_instance_id, 'status', b.status, 'created', b.created_at, 'updated', b.updated_at)`],
      ['jobs', 'f.has_job::int', '(SELECT count(*)::int FROM interface_binding_jobs c WHERE c.tenant_id = f.tenant_id AND c.binding_id = f.id)'],
      ['name', 'CASE WHEN f.has_job THEN coalesce(f.job_name, f.flow_name) END', 'j.name'],
      ['place', 'coalesce(f.runner_instance_id, f.runner_asset_id)', 'coalesce(j.runner_instance_id, j.runner_asset_id)'],
      ['trigger', 'f.trigger_type', `CASE WHEN j.id IS NULL THEN ${given('l.trigger_type')} ELSE j.trigger_type END`],
      ['trigger details', 'f.trigger_details', 'j.trigger_details'],
      ['pattern', 'f.integration_pattern', `CASE WHEN j.id IS NULL THEN ${given('l.integration_pattern')} ELSE j.integration_pattern END`],
      ['format', 'f.data_format', `CASE WHEN j.id IS NULL THEN ${given('l.data_format')} ELSE j.data_format END`],
      ['authentication', 'f.authentication_mode', 'j.authentication_mode'],
      ['monitoring', 'f.monitoring_url', 'j.monitoring_url'],
      ['notes', "nullif(concat_ws(E'\\n', f.notes, 'Integration tool: ' || f.tool), '')", 'j.notes'],
    ];
    // Addresses may only be added, by another flow of the same job.
    const kept = (before: string, after: string) => `(${before} <@ ${lines(after)} AND (cardinality(${before}) = cardinality(${lines(after)})
      OR (SELECT count(*) FROM interface_binding_jobs c WHERE c.tenant_id = j.tenant_id AND c.job_id = j.id) > 1))`;
    const differences: Array<{ tenant_id: string; id: string; fields: string }> = await runner.query(`
      SELECT * FROM (SELECT f.tenant_id, f.id, concat_ws(', ',
          ${same.map(([name, before, after]) => `CASE WHEN ${before} IS DISTINCT FROM ${after} THEN '${name}' END`).join(',\n          ')},
          CASE WHEN NOT ${kept('f.sources', 'j.source_addresses')} THEN 'source addresses' END,
          CASE WHEN NOT ${kept('f.targets', 'j.target_addresses')} THEN 'target addresses' END,
          CASE WHEN f.leg_type IN ('extract', 'transform', 'load') AND f.has_job AND NOT coalesce(f.leg_type = ANY(j.roles), false) THEN 'role' END) AS fields
        FROM interface_flows_before f
        LEFT JOIN interface_bindings b ON b.tenant_id = f.tenant_id AND b.id = f.id
        LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
        LEFT JOIN interface_binding_jobs c ON c.tenant_id = f.tenant_id AND c.binding_id = f.id
        LEFT JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id) d
       WHERE d.fields <> '' ORDER BY d.tenant_id, d.id`);
    const [{ before, after, unused }] = await runner.query(`SELECT (SELECT count(*)::int FROM interface_flows_before) AS before,
      (SELECT count(*)::int FROM interface_bindings) AS after,
      (SELECT count(*)::int FROM interface_jobs j WHERE NOT EXISTS (SELECT 1 FROM interface_binding_jobs c WHERE c.tenant_id = j.tenant_id AND c.job_id = j.id)) AS unused`);
    if (differences.length || before !== after || unused) {
      for (const row of differences.slice(0, 20)) console.error(`${LOG} tenant ${row.tenant_id}: flow ${row.id} would change (${row.fields})`);
      throw new Error(`${differences.length} flow(s) would not keep the values they show. Nothing was changed.`);
    }
    console.log(`${LOG} ${after} flow(s) compared, all identical`);
  }

  private async dropColumns(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS ck_interface_bindings_runner, DROP CONSTRAINT IF EXISTS fk_interface_bindings_runner,
        DROP CONSTRAINT IF EXISTS fk_interface_bindings_runner_asset, DROP CONSTRAINT IF EXISTS fk_interface_bindings_tool;
      DROP INDEX IF EXISTS ix_interface_bindings_runner, ix_interface_bindings_runner_asset, ix_interface_bindings_tool,
        ix_fk_interface_bindings_integration_tool_application_id;
      ALTER TABLE interface_bindings ${list(MOVED, (field) => `DROP COLUMN ${field}`)}`);
  }

  /**
   * A job lives as long as one flow carries it, and an interface links its messages to a job as long as one of
   * its flows does. The job is locked before its flows are counted: a flow that takes it at the same moment
   * either is seen, or finds the job gone. A writer that replaces a list adds the new lines before it removes the old ones.
   */
  private async protect(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE OR REPLACE FUNCTION interface_jobs_released() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      BEGIN
        PERFORM 1 FROM interface_jobs j WHERE j.tenant_id = OLD.tenant_id AND j.id = OLD.job_id FOR UPDATE;
        DELETE FROM interface_jobs j WHERE j.tenant_id = OLD.tenant_id AND j.id = OLD.job_id
          AND NOT EXISTS (SELECT 1 FROM interface_binding_jobs c WHERE c.tenant_id = OLD.tenant_id AND c.job_id = OLD.job_id);
        DELETE FROM interface_job_messages m WHERE m.tenant_id = OLD.tenant_id AND m.job_id = OLD.job_id AND m.interface_id = OLD.interface_id
          AND NOT EXISTS (SELECT 1 FROM interface_binding_jobs c WHERE c.tenant_id = OLD.tenant_id AND c.job_id = OLD.job_id AND c.interface_id = OLD.interface_id);
        RETURN NULL;
      END $$;
      -- Deferrable: a file that moves a job from one flow to another leaves it without a flow for a moment.
      CREATE CONSTRAINT TRIGGER interface_jobs_released AFTER DELETE ON interface_binding_jobs
        DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION interface_jobs_released()`);
    for (const table of JOBS) {
      await runner.query(`
        CREATE POLICY ${table}_tenant_isolation ON ${table} USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
        ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    }
  }
}
