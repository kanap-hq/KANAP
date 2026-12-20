import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Keep uq_interface_binding_cell until every writer can address individual occurrences. */
export class InterfaceBindingSources1856640000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Interface binding sources require a transaction');
    await runner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_binding_occurrence
        ON interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, id);
      CREATE TABLE IF NOT EXISTS interface_binding_sources (
        tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
        interface_id uuid NOT NULL,
        interface_instance_id uuid NOT NULL,
        output_leg_id uuid NOT NULL,
        output_binding_id uuid NOT NULL,
        upstream_leg_id uuid NOT NULL,
        upstream_binding_id uuid,
        CHECK (output_leg_id <> upstream_leg_id),
        PRIMARY KEY (tenant_id, interface_id, interface_instance_id, output_leg_id, output_binding_id, upstream_leg_id),
        FOREIGN KEY (tenant_id, interface_id, interface_instance_id, output_leg_id, output_binding_id)
          REFERENCES interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, id) ON DELETE CASCADE,
        FOREIGN KEY (tenant_id, interface_id, interface_instance_id, upstream_leg_id, upstream_binding_id)
          REFERENCES interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, id)
          ON DELETE SET NULL (upstream_binding_id),
        FOREIGN KEY (tenant_id, upstream_leg_id, interface_id)
          REFERENCES interface_legs (tenant_id, id, interface_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS ix_binding_sources_upstream
        ON interface_binding_sources (tenant_id, interface_id, interface_instance_id, upstream_leg_id, upstream_binding_id);
      CREATE INDEX IF NOT EXISTS ix_binding_sources_leg
        ON interface_binding_sources (tenant_id, upstream_leg_id, interface_id);
      ALTER TABLE interface_binding_sources ENABLE ROW LEVEL SECURITY;
      ALTER TABLE interface_binding_sources FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS interface_binding_sources_tenant_isolation ON interface_binding_sources;
      CREATE POLICY interface_binding_sources_tenant_isolation ON interface_binding_sources
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
    `);
  }

  async down(): Promise<never> {
    throw new Error('Removing usage choices would lose delivery paths. Restore the pre-upgrade backup.');
  }
}
