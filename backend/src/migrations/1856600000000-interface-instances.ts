import { MigrationInterface, QueryRunner } from 'typeorm';
import { reconcileInterfaceInstances } from '../common/interface-instance-backfill';
import { withRlsDisabled } from '../common/migration-rls';

const newTables = [
  'interface_instances', 'interface_instance_companies', 'interface_shared_legs', 'interface_shared_configs',
];
const existingTables = [
  'companies', 'applications', 'application_companies', 'app_instances', 'app_instance_companies', 'connections',
  'interfaces', 'interface_companies', 'interface_middleware_applications', 'interface_legs',
  'interface_bindings', 'interface_connection_links', 'interface_mapping_sets', 'interface_mapping_groups',
  'interface_mapping_rules',
];

/**
 * An additive upgrade. Keep the unique leg/environment and the private defaults while older
 * writers can still run. The later cutover reconciles the remaining unassigned rows before
 * requiring a parent, removing the compatibility trigger and retiring the former unique key.
 */
export class InterfaceInstances1856600000000 implements MigrationInterface {
  name = 'InterfaceInstances1856600000000';

  async up(runner: QueryRunner): Promise<void> {
    if (!runner.isTransactionActive) throw new Error('Interface instances require a transaction');
    await runner.query(`LOCK TABLE ${existingTables.join(', ')} IN ACCESS EXCLUSIVE MODE`);
    await createTables(runner);
    for (const table of newTables) {
      await runner.query(`
        ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS ${table}_tenant_isolation ON ${table};
        CREATE POLICY ${table}_tenant_isolation ON ${table}
          USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())`);
    }

    await runner.query(`
      ALTER TABLE interface_legs
        ADD COLUMN IF NOT EXISTS shared_leg_id uuid,
        ALTER COLUMN trigger_type DROP NOT NULL,
        ALTER COLUMN integration_pattern DROP NOT NULL,
        ALTER COLUMN data_format DROP NOT NULL;
      ALTER TABLE interface_bindings
        ADD COLUMN IF NOT EXISTS interface_instance_id uuid,
        ADD COLUMN IF NOT EXISTS shared_leg_id uuid,
        ADD COLUMN IF NOT EXISTS shared_config_id uuid,
        ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT true,
        ALTER COLUMN status DROP NOT NULL;
      ALTER TABLE interface_connection_links
        ADD COLUMN IF NOT EXISTS shared_config_id uuid,
        ADD COLUMN IF NOT EXISTS private_binding boolean NOT NULL DEFAULT true,
        ALTER COLUMN interface_binding_id DROP NOT NULL`);

    await withRlsDisabled(runner, [...existingTables, ...newTables], async () => {
      await reconcileInterfaceInstances(runner);
      await addOwnershipChecks(runner);
      await addScopedReferences(runner);
    });
    await installTriggers(runner);
  }

  async down(): Promise<never> {
    throw new Error('Interface instances and their settings cannot be removed safely. Restore the pre-upgrade backup.');
  }
}

async function createTables(runner: QueryRunner) {
  await runner.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_interfaces_tenant_id ON interfaces (tenant_id, id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_app_instances_tenant_id ON app_instances (tenant_id, id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_connections_tenant_id ON connections (tenant_id, id);

    CREATE TABLE IF NOT EXISTS interface_instances (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
      interface_id uuid NOT NULL,
      environment text NOT NULL,
      name text,
      lifecycle text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, id),
      UNIQUE (tenant_id, id, interface_id, environment),
      FOREIGN KEY (tenant_id, interface_id) REFERENCES interfaces (tenant_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS ix_interface_instances_environment ON interface_instances (tenant_id, interface_id, environment);

    CREATE TABLE IF NOT EXISTS interface_instance_companies (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
      interface_instance_id uuid NOT NULL,
      company_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, interface_instance_id, company_id),
      FOREIGN KEY (tenant_id, interface_instance_id) REFERENCES interface_instances (tenant_id, id) ON DELETE CASCADE,
      CONSTRAINT fk_interface_instance_companies_company FOREIGN KEY (tenant_id, company_id)
        REFERENCES companies (tenant_id, id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS ix_interface_instance_companies_company ON interface_instance_companies (tenant_id, company_id);

    CREATE TABLE IF NOT EXISTS interface_shared_legs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
      name text NOT NULL,
      leg_type text NOT NULL CHECK (leg_type IN ('extract', 'load')),
      business_application_id uuid NOT NULL,
      middleware_application_id uuid NOT NULL,
      trigger_type text NOT NULL,
      integration_pattern text NOT NULL,
      data_format text NOT NULL,
      job_name text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, id),
      UNIQUE (tenant_id, id, leg_type),
      FOREIGN KEY (tenant_id, business_application_id) REFERENCES applications (tenant_id, id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id, middleware_application_id) REFERENCES applications (tenant_id, id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS ix_interface_shared_legs_business ON interface_shared_legs (tenant_id, business_application_id);
    CREATE INDEX IF NOT EXISTS ix_interface_shared_legs_middleware ON interface_shared_legs (tenant_id, middleware_application_id);

    CREATE TABLE IF NOT EXISTS interface_shared_configs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
      shared_leg_id uuid NOT NULL,
      source_instance_id uuid NOT NULL,
      target_instance_id uuid NOT NULL,
      source_endpoint text,
      target_endpoint text,
      trigger_details text,
      env_job_name text,
      authentication_mode text,
      monitoring_url text,
      env_notes text,
      status text NOT NULL DEFAULT 'proposed',
      integration_tool_application_id uuid,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, id),
      UNIQUE (tenant_id, id, shared_leg_id, source_instance_id, target_instance_id),
      FOREIGN KEY (tenant_id, shared_leg_id) REFERENCES interface_shared_legs (tenant_id, id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id, source_instance_id) REFERENCES app_instances (tenant_id, id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id, target_instance_id) REFERENCES app_instances (tenant_id, id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id, integration_tool_application_id) REFERENCES applications (tenant_id, id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS ix_interface_shared_configs_leg ON interface_shared_configs (tenant_id, shared_leg_id);
    CREATE INDEX IF NOT EXISTS ix_interface_shared_configs_source ON interface_shared_configs (tenant_id, source_instance_id);
    CREATE INDEX IF NOT EXISTS ix_interface_shared_configs_target ON interface_shared_configs (tenant_id, target_instance_id);
    CREATE INDEX IF NOT EXISTS ix_interface_shared_configs_tool ON interface_shared_configs (tenant_id, integration_tool_application_id)`);
}

async function addConstraint(runner: QueryRunner, table: string, name: string, definition: string) {
  const [present] = await runner.query(
    'SELECT convalidated FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2', [table, name],
  );
  if (!present) await runner.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} ${definition}`);
  return present?.convalidated === true;
}

async function addOwnershipChecks(runner: QueryRunner) {
  await addConstraint(runner, 'interface_legs', 'ck_interface_legs_owner', `CHECK (
    (shared_leg_id IS NULL AND trigger_type IS NOT NULL AND integration_pattern IS NOT NULL AND data_format IS NOT NULL)
    OR (shared_leg_id IS NOT NULL AND trigger_type IS NULL AND integration_pattern IS NULL AND data_format IS NULL AND job_name IS NULL)
  )`);
  await addConstraint(runner, 'interface_bindings', 'ck_interface_bindings_owner', `CHECK (
    (shared_config_id IS NULL) = (shared_leg_id IS NULL) AND is_private = (shared_config_id IS NULL)
    AND ((is_private AND status IS NOT NULL)
      OR (NOT is_private AND status IS NULL AND source_endpoint IS NULL AND target_endpoint IS NULL
          AND trigger_details IS NULL AND env_job_name IS NULL AND authentication_mode IS NULL
          AND monitoring_url IS NULL AND env_notes IS NULL AND integration_tool_application_id IS NULL))
  )`);
  await addConstraint(runner, 'interface_connection_links', 'ck_interface_connection_links_owner',
    'CHECK (private_binding AND (interface_binding_id IS NULL) <> (shared_config_id IS NULL))');
  await addConstraint(runner, 'interface_bindings', 'uq_interface_binding_cell',
    'UNIQUE (tenant_id, interface_instance_id, interface_leg_id)');
  await addConstraint(runner, 'interface_connection_links', 'uq_interface_connection_config',
    'UNIQUE (tenant_id, shared_config_id, connection_id)');

  await runner.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_legs_parent ON interface_legs (tenant_id, id, interface_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_legs_definition ON interface_legs (tenant_id, id, shared_leg_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_bindings_owner ON interface_bindings (tenant_id, id, is_private);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_app_instances_parent ON app_instances (tenant_id, id, application_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_mapping_sets_parent ON interface_mapping_sets (tenant_id, id, interface_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_mapping_groups_parent ON interface_mapping_groups (tenant_id, id, interface_id, mapping_set_id);
    CREATE INDEX IF NOT EXISTS ix_app_instance_companies_parent ON app_instance_companies (tenant_id, app_instance_id, application_id);
    CREATE INDEX IF NOT EXISTS ix_interface_companies_company ON interface_companies (tenant_id, company_id);
    CREATE INDEX IF NOT EXISTS ix_interfaces_target ON interfaces (tenant_id, target_application_id);
    CREATE INDEX IF NOT EXISTS ix_interface_middleware_app ON interface_middleware_applications (tenant_id, application_id);
    CREATE INDEX IF NOT EXISTS ix_interface_legs_shared ON interface_legs (tenant_id, shared_leg_id, leg_type);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_leg ON interface_bindings (tenant_id, interface_leg_id, interface_id);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_definition ON interface_bindings (tenant_id, shared_leg_id, interface_leg_id);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_source ON interface_bindings (tenant_id, source_instance_id);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_target ON interface_bindings (tenant_id, target_instance_id);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_tool ON interface_bindings (tenant_id, integration_tool_application_id);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_parent ON interface_bindings (tenant_id, interface_instance_id, interface_id, environment);
    CREATE INDEX IF NOT EXISTS ix_interface_bindings_config ON interface_bindings (tenant_id, shared_config_id, shared_leg_id, source_instance_id, target_instance_id);
    CREATE INDEX IF NOT EXISTS ix_interface_connection_links_private ON interface_connection_links (tenant_id, interface_binding_id, private_binding);
    CREATE INDEX IF NOT EXISTS ix_interface_mapping_rules_local_leg ON interface_mapping_rules (tenant_id, applies_to_leg_id, interface_id);
    CREATE INDEX IF NOT EXISTS ix_interface_mapping_groups_set ON interface_mapping_groups (tenant_id, mapping_set_id, interface_id);
    CREATE INDEX IF NOT EXISTS ix_interface_mapping_rules_set ON interface_mapping_rules (tenant_id, mapping_set_id, interface_id);
    CREATE INDEX IF NOT EXISTS ix_interface_mapping_rules_group ON interface_mapping_rules (tenant_id, group_id, interface_id, mapping_set_id)`);

  await addConstraint(runner, 'interface_legs', 'fk_interface_legs_shared', `
    FOREIGN KEY (tenant_id, shared_leg_id, leg_type) REFERENCES interface_shared_legs (tenant_id, id, leg_type) ON DELETE RESTRICT`);
  await addConstraint(runner, 'interface_bindings', 'fk_interface_bindings_parent', `
    FOREIGN KEY (tenant_id, interface_instance_id, interface_id, environment)
    REFERENCES interface_instances (tenant_id, id, interface_id, environment) ON UPDATE CASCADE ON DELETE CASCADE`);
  // Both keys to the local leg cascade. A NO ACTION key can run before its sibling deletes the usages.
  await addConstraint(runner, 'interface_bindings', 'fk_interface_bindings_definition', `
    FOREIGN KEY (tenant_id, interface_leg_id, shared_leg_id)
    REFERENCES interface_legs (tenant_id, id, shared_leg_id) ON DELETE CASCADE`);
  await addConstraint(runner, 'interface_bindings', 'fk_interface_bindings_config', `
    FOREIGN KEY (tenant_id, shared_config_id, shared_leg_id, source_instance_id, target_instance_id)
    REFERENCES interface_shared_configs (tenant_id, id, shared_leg_id, source_instance_id, target_instance_id)
    ON UPDATE CASCADE ON DELETE RESTRICT`);
  await addConstraint(runner, 'interface_connection_links', 'fk_interface_connection_links_config', `
    FOREIGN KEY (tenant_id, shared_config_id) REFERENCES interface_shared_configs (tenant_id, id) ON DELETE CASCADE`);
}

/**
 * Replace the unscoped keys, including their delete actions. An old out-of-tenant reference is
 * indistinguishable from a missing one. Keep it and validate the new key on the next clean run.
 * All names below are migration constants. Extra pairs qualify the target of an existing id.
 */
async function addScopedReferences(runner: QueryRunner) {
  async function replace(
    table: string, column: string, parent: string, name: string,
    extra: string[] = [], onDelete = 'CASCADE',
  ) {
    const previous: Array<{ name: string }> = await runner.query(
      `SELECT k.conname AS name FROM pg_constraint k
         JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
        WHERE k.contype = 'f' AND k.conrelid = $1::regclass AND k.confrelid = $2::regclass
          AND a.attname = $3`, [table, parent, column],
    );
    for (const key of previous) {
      await runner.query(`ALTER TABLE ${table} DROP CONSTRAINT "${key.name.replace(/"/g, '""')}"`);
    }
    const childCols = ['tenant_id', column, ...extra];
    const parentCols = ['tenant_id', 'id', ...extra.map((field) => field === 'private_binding' ? 'is_private' : field)];
    const valid = await addConstraint(runner, table, name,
      `FOREIGN KEY (${childCols.join(', ')}) REFERENCES ${parent} (${parentCols.join(', ')}) ON DELETE ${onDelete} NOT VALID`);
    if (valid) return;
    const match = childCols.map((field, i) => `c.${field} = p.${parentCols[i]}`).join(' AND ');
    const missing = await runner.query(
      `SELECT c.tenant_id, count(*)::int AS n FROM ${table} c
        WHERE c.tenant_id IS NOT NULL AND c.${column} IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM ${parent} p WHERE ${match})
        GROUP BY c.tenant_id`,
    );
    for (const row of missing) {
      console.log(`[InterfaceInstances] ${row.tenant_id}: ${name} NOT VALID, retained ${row.n} orphan reference(s)`);
    }
    if (!missing.length) await runner.query(`ALTER TABLE ${table} VALIDATE CONSTRAINT ${name}`);
  }
  await replace('app_instances', 'application_id', 'applications', 'fk_app_instances_application');
  await replace('app_instance_companies', 'app_instance_id', 'app_instances', 'fk_app_instance_companies_instance', ['application_id']);
  await replace('application_companies', 'application_id', 'applications', 'fk_app_companies_app');
  await replace('application_companies', 'company_id', 'companies', 'fk_application_companies_company_id', [], 'RESTRICT');
  await replace('interface_companies', 'interface_id', 'interfaces', 'fk_interface_companies_interface');
  await replace('interface_companies', 'company_id', 'companies', 'fk_interface_companies_company_id', [], 'RESTRICT');
  await replace('interfaces', 'source_application_id', 'applications', 'fk_interfaces_source_application');
  await replace('interfaces', 'target_application_id', 'applications', 'fk_interfaces_target_application');
  await replace('interface_middleware_applications', 'application_id', 'applications', 'fk_interface_middleware_application');
  await replace('interface_middleware_applications', 'interface_id', 'interfaces', 'fk_interface_middleware_interface');
  await replace('interface_legs', 'interface_id', 'interfaces', 'fk_interface_legs_interface');
  await replace('interface_bindings', 'interface_id', 'interfaces', 'fk_interface_bindings_interface');
  await replace('interface_bindings', 'interface_leg_id', 'interface_legs', 'fk_interface_bindings_leg', ['interface_id']);
  await replace('interface_bindings', 'source_instance_id', 'app_instances', 'fk_interface_bindings_source');
  await replace('interface_bindings', 'target_instance_id', 'app_instances', 'fk_interface_bindings_target');
  await replace('interface_bindings', 'integration_tool_application_id', 'applications', 'fk_interface_bindings_tool',
    [], 'SET NULL (integration_tool_application_id)');
  await replace('interface_connection_links', 'interface_binding_id', 'interface_bindings', 'fk_interface_connection_links_binding', ['private_binding']);
  await replace('interface_connection_links', 'connection_id', 'connections', 'fk_interface_connection_links_connection');
  await replace('interface_mapping_sets', 'interface_id', 'interfaces', 'fk_interface_mapping_sets_interface');
  await replace('interface_mapping_groups', 'interface_id', 'interfaces', 'fk_interface_mapping_groups_interface');
  await replace('interface_mapping_groups', 'mapping_set_id', 'interface_mapping_sets', 'fk_interface_mapping_groups_set', ['interface_id']);
  await replace('interface_mapping_rules', 'interface_id', 'interfaces', 'fk_interface_mapping_rules_interface');
  await replace('interface_mapping_rules', 'mapping_set_id', 'interface_mapping_sets', 'fk_interface_mapping_rules_set', ['interface_id']);
  await replace('interface_mapping_rules', 'group_id', 'interface_mapping_groups', 'fk_interface_mapping_rules_group',
    ['interface_id', 'mapping_set_id'], 'SET NULL (group_id)');
  await replace('interface_mapping_rules', 'applies_to_leg_id', 'interface_legs', 'fk_interface_mapping_rules_leg',
    ['interface_id'], 'SET NULL (applies_to_leg_id)');
}

async function installTriggers(runner: QueryRunner) {
  await runner.query(`
    CREATE OR REPLACE FUNCTION reject_interface_reparenting() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'Immutable identity on %', TG_TABLE_NAME USING ERRCODE = '23514';
    END $$;
    CREATE OR REPLACE TRIGGER interface_instances_identity BEFORE UPDATE ON interface_instances
      FOR EACH ROW WHEN ((OLD.tenant_id, OLD.id, OLD.interface_id) IS DISTINCT FROM (NEW.tenant_id, NEW.id, NEW.interface_id))
      EXECUTE FUNCTION reject_interface_reparenting();
    CREATE OR REPLACE TRIGGER interface_shared_configs_identity BEFORE UPDATE ON interface_shared_configs
      FOR EACH ROW WHEN ((OLD.tenant_id, OLD.id, OLD.shared_leg_id) IS DISTINCT FROM (NEW.tenant_id, NEW.id, NEW.shared_leg_id))
      EXECUTE FUNCTION reject_interface_reparenting();

    CREATE OR REPLACE FUNCTION mark_interface_binding_private() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      NEW.is_private := NEW.shared_config_id IS NULL;
      RETURN NEW;
    END $$;
    CREATE OR REPLACE TRIGGER interface_bindings_private BEFORE INSERT OR UPDATE OF shared_config_id ON interface_bindings
      FOR EACH ROW EXECUTE FUNCTION mark_interface_binding_private()`);

  // A replay after the final cutover must not reinstall compatibility with the earlier writer.
  const [{ required }] = await runner.query(`SELECT attnotnull AS required FROM pg_attribute
    WHERE attrelid = 'interface_bindings'::regclass AND attname = 'interface_instance_id'`);
  if (required) return;
  await runner.query(`
    CREATE OR REPLACE FUNCTION detach_legacy_interface_binding() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      -- A parent's ON UPDATE CASCADE already sees the new environment, so keeps its identity.
      IF EXISTS (SELECT 1 FROM interface_instances i
                  WHERE i.tenant_id = OLD.tenant_id AND i.id = OLD.interface_instance_id
                    AND i.interface_id = OLD.interface_id AND i.environment = OLD.environment) THEN
        NEW.interface_instance_id := NULL;
      END IF;
      RETURN NEW;
    END $$;
    CREATE OR REPLACE TRIGGER interface_bindings_legacy_environment BEFORE UPDATE OF environment ON interface_bindings
      FOR EACH ROW WHEN (OLD.environment <> NEW.environment
        AND OLD.shared_config_id IS NULL AND NEW.shared_config_id IS NULL
        AND OLD.tenant_id = NEW.tenant_id AND OLD.id = NEW.id
        AND OLD.interface_id = NEW.interface_id AND OLD.interface_leg_id = NEW.interface_leg_id
        AND OLD.interface_instance_id = NEW.interface_instance_id)
      EXECUTE FUNCTION detach_legacy_interface_binding()`);
}
