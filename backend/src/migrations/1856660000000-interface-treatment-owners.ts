import type { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';

const configs = 'interface_shared_configs';
const bindings = 'interface_bindings';

/** A definition supplies defaults. A shared treatment keeps its own output, even after losing its origin. */
export class InterfaceTreatmentOwners1856660000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Interface treatment upgrade requires a transaction');
    await runner.query(`
      LOCK TABLE interface_shared_legs, interface_legs, interface_shared_configs, interface_bindings IN ACCESS EXCLUSIVE MODE;
      -- A non-null legacy marker still promises the same definition on both sides.
      -- Independent usages leave it null. The mandatory role key below protects both shapes.
      ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS fk_interface_bindings_config_role,
        DROP CONSTRAINT IF EXISTS ck_interface_bindings_owner,
        ADD COLUMN IF NOT EXISTS config_leg_type text;
      ALTER TABLE interface_shared_configs
        DROP CONSTRAINT IF EXISTS interface_shared_configs_tenant_id_shared_leg_id_fkey,
        ALTER COLUMN shared_leg_id DROP NOT NULL, ADD COLUMN IF NOT EXISTS leg_type text;
    `);
    for (const table of [configs, bindings]) {
      await runner.query(`
        ALTER TABLE ${table}
          ADD COLUMN IF NOT EXISTS produced_format text,
          ADD COLUMN IF NOT EXISTS result_name text,
          ADD COLUMN IF NOT EXISTS job_runner_instance_id uuid,
          ADD COLUMN IF NOT EXISTS job_runner_label text;
        CREATE INDEX IF NOT EXISTS ix_${table}_runner ON ${table} (tenant_id, job_runner_instance_id);
        ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS fk_${table}_runner,
          DROP CONSTRAINT IF EXISTS ck_${table}_runner;
        ALTER TABLE ${table} ADD CONSTRAINT fk_${table}_runner
          FOREIGN KEY (tenant_id, job_runner_instance_id) REFERENCES app_instances (tenant_id, id) ON DELETE RESTRICT,
          ADD CONSTRAINT ck_${table}_runner CHECK (job_runner_label IS NULL
            OR (job_runner_instance_id IS NULL AND btrim(job_runner_label) <> ''));
      `);
    }

    // Only the old shape lacks a role. Never re-inherit a deliberately absent job on replay.
    await withRlsDisabled(runner, ['interface_shared_legs', configs, bindings], async () => {
      const counts = await runner.query(`
        WITH copied AS (
          UPDATE interface_shared_configs c SET leg_type = d.leg_type, produced_format = d.data_format,
            env_job_name = coalesce(c.env_job_name, d.job_name)
          FROM interface_shared_legs d WHERE c.tenant_id = d.tenant_id AND c.shared_leg_id = d.id AND c.leg_type IS NULL
          RETURNING c.tenant_id, c.id, c.leg_type, c.produced_format, c.env_job_name
        )
        SELECT c.tenant_id, count(*)::int AS total, count(x.id)::int AS copied,
          count(*) FILTER (WHERE c.leg_type IS NULL AND (x.id IS NULL OR x.leg_type IS DISTINCT FROM d.leg_type
            OR x.produced_format IS DISTINCT FROM d.data_format
            OR x.env_job_name IS DISTINCT FROM coalesce(c.env_job_name, d.job_name)))::int AS failed
        FROM interface_shared_configs c
        LEFT JOIN interface_shared_legs d ON d.tenant_id = c.tenant_id AND d.id = c.shared_leg_id
        LEFT JOIN copied x ON x.tenant_id = c.tenant_id AND x.id = c.id GROUP BY c.tenant_id`);
      for (const row of counts) {
        if (row.failed) throw new Error('Incomplete treatment backfill');
        console.log(`[InterfaceTreatmentOwners] ${row.tenant_id}: ${row.total} configurations, ${row.copied} initialized`);
      }
      const usages = await runner.query(`
        WITH changed AS (
          UPDATE interface_bindings b SET config_leg_type = c.leg_type FROM interface_shared_configs c
          WHERE b.tenant_id = c.tenant_id AND b.shared_config_id = c.id AND b.config_leg_type IS NULL
          RETURNING b.tenant_id, b.id
        ) SELECT tenant_id, count(*)::int AS n FROM changed GROUP BY tenant_id`);
      for (const row of usages) console.log(`[InterfaceTreatmentOwners] ${row.tenant_id}: ${row.n} usage roles initialized`);
    });

    await runner.query(`
      ALTER TABLE interface_shared_configs ALTER COLUMN leg_type SET NOT NULL, ALTER COLUMN produced_format SET NOT NULL,
        DROP CONSTRAINT IF EXISTS ck_interface_config_role;
      ALTER TABLE interface_shared_configs ADD CONSTRAINT ck_interface_config_role CHECK (leg_type IN ('extract','load','transform','direct')),
        ADD CONSTRAINT interface_shared_configs_tenant_id_shared_leg_id_fkey
          FOREIGN KEY (tenant_id, shared_leg_id, leg_type) REFERENCES interface_shared_legs (tenant_id, id, leg_type)
          ON DELETE SET NULL (shared_leg_id);
      CREATE INDEX IF NOT EXISTS ix_interface_config_origin ON interface_shared_configs (tenant_id, shared_leg_id, leg_type);
      CREATE INDEX IF NOT EXISTS ix_interface_binding_role ON interface_bindings (tenant_id, interface_leg_id, interface_id, config_leg_type);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_config_role ON interface_shared_configs
        (tenant_id, id, leg_type, source_instance_id, target_instance_id);
      ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS fk_interface_binding_role;
      ALTER TABLE interface_bindings ADD CONSTRAINT fk_interface_binding_role
          FOREIGN KEY (tenant_id, interface_leg_id, interface_id, config_leg_type)
          REFERENCES interface_legs (tenant_id, id, interface_id, leg_type) ON DELETE CASCADE,
        ADD CONSTRAINT fk_interface_bindings_config_role
          FOREIGN KEY (tenant_id, shared_config_id, config_leg_type, source_instance_id, target_instance_id)
          REFERENCES interface_shared_configs (tenant_id, id, leg_type, source_instance_id, target_instance_id)
          ON UPDATE CASCADE ON DELETE RESTRICT,
        ADD CONSTRAINT ck_interface_bindings_owner CHECK (
          is_private = (shared_config_id IS NULL) AND is_private = (config_leg_type IS NULL)
          AND ((is_private AND shared_leg_id IS NULL AND status IS NOT NULL)
            OR (NOT is_private AND source_endpoint IS NULL AND target_endpoint IS NULL AND trigger_details IS NULL
              AND env_job_name IS NULL AND authentication_mode IS NULL AND monitoring_url IS NULL AND env_notes IS NULL
              AND integration_tool_application_id IS NULL AND produced_format IS NULL AND result_name IS NULL
              AND job_runner_instance_id IS NULL AND job_runner_label IS NULL))
        );

      CREATE OR REPLACE TRIGGER interface_shared_configs_identity BEFORE UPDATE ON interface_shared_configs
        FOR EACH ROW WHEN ((OLD.tenant_id, OLD.id, OLD.leg_type) IS DISTINCT FROM (NEW.tenant_id, NEW.id, NEW.leg_type)
          OR (NEW.shared_leg_id IS NOT NULL AND NEW.shared_leg_id IS DISTINCT FROM OLD.shared_leg_id))
        EXECUTE FUNCTION reject_interface_reparenting();

      -- A previous server supplies only the definition and an optional override at creation.
      CREATE OR REPLACE FUNCTION initialize_interface_treatment() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      BEGIN
        SELECT d.leg_type, d.data_format, coalesce(NEW.env_job_name, d.job_name)
          INTO NEW.leg_type, NEW.produced_format, NEW.env_job_name FROM interface_shared_legs d
          WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.shared_leg_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Missing treatment origin' USING ERRCODE = '23503'; END IF;
        RETURN NEW;
      END $$;
      CREATE OR REPLACE TRIGGER interface_treatment_defaults BEFORE INSERT ON interface_shared_configs
        FOR EACH ROW WHEN (NEW.leg_type IS NULL) EXECUTE FUNCTION initialize_interface_treatment();

      CREATE OR REPLACE FUNCTION mark_interface_binding_private() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      BEGIN
        NEW.is_private := NEW.shared_config_id IS NULL;
        IF NEW.is_private THEN NEW.config_leg_type := NULL;
        ELSIF NEW.config_leg_type IS NULL THEN
          SELECT l.leg_type INTO NEW.config_leg_type FROM interface_legs l
            WHERE l.tenant_id = NEW.tenant_id AND l.interface_id = NEW.interface_id AND l.id = NEW.interface_leg_id;
          IF NOT FOUND THEN RAISE EXCEPTION 'Missing local leg' USING ERRCODE = '23503'; END IF;
        END IF;
        RETURN NEW;
      END $$;
    `);
  }

  async down(): Promise<never> {
    throw new Error('Independent treatments cannot be downgraded. Restore the backup.');
  }
}
