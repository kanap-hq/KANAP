import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Local legs and occurrences already have scoped keys. A summary is available
 * only when all deliveries agree on that dimension. No historical row changes. */
export class InterfaceExchange1856690000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Interface upgrade requires a transaction');
    await runner.query(`
      ALTER TABLE interfaces
        ALTER COLUMN source_application_id DROP NOT NULL,
        ALTER COLUMN target_application_id DROP NOT NULL,
        ALTER COLUMN integration_route_type DROP NOT NULL;
      CREATE INDEX IF NOT EXISTS ix_interface_binding_cell
        ON interface_bindings (tenant_id, interface_instance_id, interface_leg_id);
      ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS uq_interface_binding_cell;

      -- Losing a scalar summary is not a request to clear a historical leg.
      -- Keep the rolling-upgrade trigger for simple applications on both sides.
      CREATE OR REPLACE TRIGGER sync_interface_legacy_ends AFTER UPDATE OF source_application_id, target_application_id
        ON interfaces FOR EACH ROW WHEN (OLD.integration_route_type = NEW.integration_route_type
          AND OLD.source_application_id IS NOT NULL AND NEW.source_application_id IS NOT NULL
          AND OLD.target_application_id IS NOT NULL AND NEW.target_application_id IS NOT NULL
          AND (OLD.source_application_id, OLD.target_application_id) IS DISTINCT FROM (NEW.source_application_id, NEW.target_application_id))
        EXECUTE FUNCTION sync_interface_legacy_ends();
    `);
  }

  async down(): Promise<never> {
    throw new Error('Earlier writers cannot represent multiple routes or usages. Reconcile later writes before restoring a backup.');
  }
}
