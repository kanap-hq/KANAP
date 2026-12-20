import type { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';

/** The existing status column belongs to the usage. Keep the old configuration value for legacy clients. */
export class InterfaceUsageStatus1856630000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Interface usage status requires a transaction');
    await runner.query(`
      LOCK TABLE interface_shared_configs, interface_bindings IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS ck_interface_bindings_owner;
      ALTER TABLE interface_bindings ADD CONSTRAINT ck_interface_bindings_owner CHECK (
        (shared_config_id IS NULL) = (shared_leg_id IS NULL) AND is_private = (shared_config_id IS NULL)
        AND ((is_private AND status IS NOT NULL)
          OR (NOT is_private AND source_endpoint IS NULL AND target_endpoint IS NULL
              AND trigger_details IS NULL AND env_job_name IS NULL AND authentication_mode IS NULL
              AND monitoring_url IS NULL AND env_notes IS NULL AND integration_tool_application_id IS NULL))
      );
    `);
    // Neither a creation default nor an instance lifecycle is evidence of a past status.
    // Preserve raw codes (including blanks and aliases), dates and unresolved references.
    await withRlsDisabled(runner, ['interface_shared_configs', 'interface_bindings'], async () => {
      const counts = await runner.query(`
        WITH copied AS (
          UPDATE interface_bindings b SET status = c.status
            FROM interface_shared_configs c
           WHERE b.tenant_id = c.tenant_id AND b.shared_config_id = c.id AND b.status IS NULL
          RETURNING b.tenant_id, b.id, b.status
        )
        SELECT b.tenant_id, count(*)::int AS usages, count(x.id)::int AS copied,
               count(*) FILTER (WHERE c.id IS NULL)::int AS missing,
               count(*) FILTER (WHERE b.status IS NULL AND c.id IS NOT NULL
                 AND (x.id IS NULL OR x.status IS DISTINCT FROM c.status))::int AS failed
          FROM interface_bindings b
          LEFT JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
          LEFT JOIN copied x ON x.tenant_id = b.tenant_id AND x.id = b.id
         WHERE b.shared_config_id IS NOT NULL GROUP BY b.tenant_id`);
      for (const row of counts) {
        if (row.failed) throw new Error('Incomplete interface usage status backfill');
        console.log(`[InterfaceUsageStatus] ${row.tenant_id}: ${row.usages} shared, ${row.copied} copied, ${row.missing} missing configurations`);
      }
    });

    // Previous servers write NULL when attaching a configuration and its status when detaching.
    // They also support a confirmed change for ALL usages. Never flatten local exceptions on rollback.
    await runner.query(`
      CREATE OR REPLACE FUNCTION interface_binding_legacy_status() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      BEGIN
        IF TG_OP = 'UPDATE' AND OLD.shared_config_id IS NOT NULL THEN
          IF NEW.shared_config_id IS NULL OR NEW.status IS NULL THEN NEW.status := OLD.status; END IF;
        ELSIF NEW.shared_config_id IS NOT NULL AND NEW.status IS NULL THEN
          SELECT c.status INTO NEW.status FROM interface_shared_configs c
           WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.shared_config_id;
        END IF;
        RETURN NEW;
      END $$;
      CREATE OR REPLACE TRIGGER interface_bindings_legacy_status
        BEFORE INSERT OR UPDATE OF shared_config_id, status ON interface_bindings
        FOR EACH ROW EXECUTE FUNCTION interface_binding_legacy_status();

      CREATE OR REPLACE FUNCTION interface_config_legacy_status() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
      BEGIN
        PERFORM id FROM interface_bindings
         WHERE tenant_id = OLD.tenant_id AND shared_config_id = OLD.id ORDER BY id FOR UPDATE;
        IF EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = OLD.tenant_id
                     AND b.shared_config_id = OLD.id AND b.status IS DISTINCT FROM OLD.status) THEN
          RAISE EXCEPTION 'This configuration has individual usage statuses' USING ERRCODE = '40001';
        END IF;
        UPDATE interface_bindings SET status = NEW.status, updated_at = now()
         WHERE tenant_id = OLD.tenant_id AND shared_config_id = OLD.id;
        RETURN NEW;
      END $$;
      CREATE OR REPLACE TRIGGER interface_shared_configs_legacy_status
        AFTER UPDATE OF status ON interface_shared_configs
        FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
        EXECUTE FUNCTION interface_config_legacy_status();
    `);
  }

  async down(): Promise<never> {
    throw new Error('A shared configuration cannot represent individual usage statuses. Restore the backup.');
  }
}
