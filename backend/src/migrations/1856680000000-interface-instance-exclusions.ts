import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Absence alone is ambiguous. Only an explicit choice creates a row. */
export class InterfaceInstanceExclusions1856680000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Instance exclusions require a transaction');
    await runner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_instances_parent
        ON interface_instances (tenant_id, id, interface_id);
      CREATE TABLE IF NOT EXISTS interface_instance_exclusions (
        tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
        interface_id uuid NOT NULL,
        interface_instance_id uuid NOT NULL,
        interface_leg_id uuid NOT NULL,
        PRIMARY KEY (tenant_id, interface_id, interface_instance_id, interface_leg_id),
        FOREIGN KEY (tenant_id, interface_instance_id, interface_id)
          REFERENCES interface_instances (tenant_id, id, interface_id) ON DELETE CASCADE,
        FOREIGN KEY (tenant_id, interface_leg_id, interface_id)
          REFERENCES interface_legs (tenant_id, id, interface_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS ix_instance_exclusions_leg
        ON interface_instance_exclusions (tenant_id, interface_leg_id, interface_id);
      ALTER TABLE interface_instance_exclusions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE interface_instance_exclusions FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS interface_instance_exclusions_tenant_isolation ON interface_instance_exclusions;
      CREATE POLICY interface_instance_exclusions_tenant_isolation ON interface_instance_exclusions
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
    `);
  }

  async down(): Promise<never> {
    throw new Error('Removing exclusions would change instance scope. Restore the pre-upgrade backup.');
  }
}
