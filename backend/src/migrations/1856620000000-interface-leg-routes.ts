import type { MigrationInterface, QueryRunner } from 'typeorm';
import { initializeInterfaceRoutes } from '../common/interface-route-backfill';
import { withRlsDisabled } from '../common/migration-rls';

const links = ['interface_leg_contributions', 'interface_delivery_steps'];
const tables = ['applications', 'interfaces', 'interface_legs', ...links];

export class InterfaceLegRoutes1856620000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!runner.isTransactionActive) throw new Error('Interface routes require a transaction');
    await runner.query(`
      LOCK TABLE applications, interfaces, interface_middleware_applications, interface_legs IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE interface_legs
        ADD COLUMN IF NOT EXISTS flow_label text,
        ADD COLUMN IF NOT EXISTS source_application_id uuid,
        ADD COLUMN IF NOT EXISTS target_application_id uuid,
        ADD COLUMN IF NOT EXISTS from_relay_id uuid,
        ADD COLUMN IF NOT EXISTS to_relay_id uuid,
        ADD COLUMN IF NOT EXISTS sources_confirmed boolean;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_interface_leg_role ON interface_legs (tenant_id, interface_id, id, leg_type);
      CREATE INDEX IF NOT EXISTS ix_leg_source ON interface_legs (tenant_id, source_application_id);
      CREATE INDEX IF NOT EXISTS ix_leg_target ON interface_legs (tenant_id, target_application_id);
    `);
    // Old, malformed roles stay readable. No new local data can be attached to a malformed role.
    const constraints = {
      ck_leg_local_ends: `CHECK (
        (flow_label IS NULL AND source_application_id IS NULL AND target_application_id IS NULL
         AND from_relay_id IS NULL AND to_relay_id IS NULL AND sources_confirmed IS NULL)
        OR ((leg_type, from_role, to_role) IN (('direct','source','target'), ('extract','source','middleware'),
             ('transform','middleware','middleware'), ('load','middleware','target'))
          AND (from_role = 'source') = (source_application_id IS NOT NULL)
          AND (to_role = 'target') = (target_application_id IS NOT NULL)
          AND (from_role = 'middleware' OR from_relay_id IS NULL)
          AND (to_role = 'middleware' OR to_relay_id IS NULL)
          AND (leg_type = 'load') = (sources_confirmed IS NOT NULL)))`,
      fk_leg_source: 'FOREIGN KEY (tenant_id, source_application_id) REFERENCES applications (tenant_id, id)',
      fk_leg_target: 'FOREIGN KEY (tenant_id, target_application_id) REFERENCES applications (tenant_id, id)',
      fk_leg_from_relay: `FOREIGN KEY (tenant_id, interface_id, from_relay_id)
        REFERENCES interface_middleware_applications (tenant_id, interface_id, application_id)`,
      fk_leg_to_relay: `FOREIGN KEY (tenant_id, interface_id, to_relay_id)
        REFERENCES interface_middleware_applications (tenant_id, interface_id, application_id)`,
    };
    for (const [name, definition] of Object.entries(constraints)) {
      const [exists] = await runner.query(`SELECT 1 FROM pg_constraint WHERE conrelid = 'interface_legs'::regclass
        AND conname = $1`, [name]);
      if (!exists) await runner.query(`ALTER TABLE interface_legs ADD CONSTRAINT ${name} ${definition}`);
    }

    // Constant discriminators make each reference enforce the role as well as tenant and parent,
    // including under concurrent changes. Plain columns keep COPY round trips lossless.
    for (const table of links) {
      const pair = table === 'interface_leg_contributions';
      const role = pair ? 'extract' : 'transform';
      const field = pair ? 'input' : 'step';
      await runner.query(`
        CREATE TABLE IF NOT EXISTS ${table} (
          tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
          interface_id uuid NOT NULL,
          output_leg_id uuid NOT NULL,
          output_type text NOT NULL DEFAULT 'load' CHECK (output_type = 'load'),
          ${field}_leg_id uuid NOT NULL,
          ${field}_type text NOT NULL DEFAULT '${role}' CHECK (${field}_type = '${role}'),
          ${pair ? 'historical boolean NOT NULL DEFAULT false' :
            'position integer NOT NULL CHECK (position >= 0), UNIQUE (tenant_id, interface_id, output_leg_id, position)'},
          PRIMARY KEY (tenant_id, interface_id, output_leg_id, ${field}_leg_id),
          FOREIGN KEY (tenant_id, interface_id, output_leg_id, output_type)
            REFERENCES interface_legs (tenant_id, interface_id, id, leg_type) ON DELETE CASCADE,
          FOREIGN KEY (tenant_id, interface_id, ${field}_leg_id, ${field}_type)
            REFERENCES interface_legs (tenant_id, interface_id, id, leg_type) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS ix_${table}_output ON ${table} (tenant_id, interface_id, output_leg_id, output_type);
        CREATE INDEX IF NOT EXISTS ix_${table}_${field} ON ${table} (tenant_id, interface_id, ${field}_leg_id, ${field}_type);
        DROP POLICY IF EXISTS ${table}_tenant_isolation ON ${table};
        CREATE POLICY ${table}_tenant_isolation ON ${table}
          USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
      `);
    }
    await withRlsDisabled(runner, tables, async () => {
      const tenants = await runner.query('SELECT DISTINCT tenant_id FROM interface_legs ORDER BY tenant_id');
      for (const { tenant_id } of tenants) {
        const counts = await initializeInterfaceRoutes(runner.manager, tenant_id, null);
        console.log(`[InterfaceLegRoutes] ${tenant_id}: ${JSON.stringify(counts)}`);
      }
    });
    for (const table of links) {
      await runner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    }
    await installRouteChecks(runner);
  }

  async down(): Promise<never> {
    throw new Error('Removing local interface routes would lose declarations. Restore the pre-upgrade backup.');
  }
}

async function installRouteChecks(runner: QueryRunner) {
  // A declared legacy choice can be ineligible today. Check only a newly fixed relay end.
  // Lock the application against an ETL change until the reference is visible.
  await runner.query(`
    -- An older API can edit the header of an already migrated route during a rolling
    -- deployment or rollback. Follow only the original ends of a simple route.
    CREATE OR REPLACE FUNCTION sync_interface_legacy_ends() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE interface_legs l SET
        source_application_id = CASE WHEN l.from_role = 'source' THEN NEW.source_application_id END,
        target_application_id = CASE WHEN l.to_role = 'target' THEN NEW.target_application_id END
       WHERE l.tenant_id = NEW.tenant_id AND l.interface_id = NEW.id
         AND l.flow_label IS NULL AND l.from_relay_id IS NULL AND l.to_relay_id IS NULL
         AND ((l.leg_type = 'direct' AND l.source_application_id = OLD.source_application_id
                AND l.target_application_id = OLD.target_application_id
                AND NOT EXISTS (SELECT 1 FROM interface_legs x WHERE x.tenant_id = l.tenant_id
                                 AND x.interface_id = l.interface_id AND x.id <> l.id))
           OR ((l.source_application_id = OLD.source_application_id OR l.target_application_id = OLD.target_application_id)
               AND EXISTS (SELECT 1 FROM interface_leg_contributions c WHERE c.tenant_id = l.tenant_id
                             AND c.interface_id = l.interface_id AND c.historical AND l.id IN (c.input_leg_id, c.output_leg_id))));
      RETURN NEW;
    END $$;
    CREATE OR REPLACE TRIGGER sync_interface_legacy_ends AFTER UPDATE OF source_application_id, target_application_id
      ON interfaces FOR EACH ROW WHEN (OLD.integration_route_type = NEW.integration_route_type AND
        (OLD.source_application_id, OLD.target_application_id) IS DISTINCT FROM (NEW.source_application_id, NEW.target_application_id))
      EXECUTE FUNCTION sync_interface_legacy_ends();

    CREATE OR REPLACE FUNCTION check_interface_relay() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_TABLE_NAME = 'applications' THEN
        IF EXISTS (SELECT 1 FROM interface_legs l WHERE l.tenant_id = NEW.tenant_id
                    AND NEW.id IN (l.from_relay_id, l.to_relay_id)) THEN
          RAISE EXCEPTION 'Application used as interface relay' USING ERRCODE = '23514';
        END IF;
      ELSE
        -- Aggregate above LockRows. A WHERE NOT etl_enabled filter would skip the lock
        -- on precisely the eligible applications we need to keep eligible.
        IF NOT (SELECT bool_and(relay.etl_enabled) FROM (
            SELECT etl_enabled FROM applications a
             WHERE a.tenant_id = NEW.tenant_id AND a.id IN (NEW.from_relay_id, NEW.to_relay_id)
             ORDER BY a.id FOR SHARE
          ) relay) THEN
          RAISE EXCEPTION 'Interface relay requires ETL' USING ERRCODE = '23514';
        END IF;
      END IF;
      RETURN NEW;
    END $$;
    CREATE OR REPLACE TRIGGER check_interface_relay BEFORE INSERT OR UPDATE OF from_relay_id, to_relay_id
      ON interface_legs FOR EACH ROW WHEN (NEW.from_relay_id IS NOT NULL OR NEW.to_relay_id IS NOT NULL)
      EXECUTE FUNCTION check_interface_relay();

    CREATE OR REPLACE TRIGGER retain_interface_relay BEFORE UPDATE OF etl_enabled ON applications
      FOR EACH ROW WHEN (OLD.etl_enabled AND NOT NEW.etl_enabled) EXECUTE FUNCTION check_interface_relay();

    CREATE OR REPLACE FUNCTION review_interface_sources() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        UPDATE interface_legs SET sources_confirmed = false
         WHERE tenant_id = OLD.tenant_id AND interface_id = OLD.interface_id
           AND id = OLD.output_leg_id AND sources_confirmed;
        RETURN OLD;
      END IF;
      IF TG_OP = 'UPDATE' AND NEW.to_relay_id IS NOT DISTINCT FROM OLD.to_relay_id
          AND NEW.leg_type = OLD.leg_type THEN RETURN NEW; END IF;
      UPDATE interface_legs o SET sources_confirmed = false
       WHERE o.tenant_id = NEW.tenant_id AND o.interface_id = NEW.interface_id
         AND o.leg_type = 'load' AND o.sources_confirmed
         AND (NEW.to_relay_id IS NULL OR NEW.to_relay_id = coalesce((
           SELECT coalesce(s.from_relay_id, NEW.to_relay_id) FROM interface_delivery_steps p JOIN interface_legs s
             ON s.tenant_id = p.tenant_id AND s.interface_id = p.interface_id AND s.id = p.step_leg_id
            WHERE p.tenant_id = o.tenant_id AND p.interface_id = o.interface_id AND p.output_leg_id = o.id
            ORDER BY p.position LIMIT 1
         ), o.from_relay_id, NEW.to_relay_id));
      RETURN NEW;
    END $$;
    CREATE OR REPLACE TRIGGER review_interface_sources AFTER INSERT OR UPDATE OF leg_type, to_relay_id
      ON interface_legs FOR EACH ROW WHEN (NEW.leg_type = 'extract')
      EXECUTE FUNCTION review_interface_sources();
    CREATE OR REPLACE TRIGGER review_removed_source AFTER DELETE ON interface_leg_contributions
      FOR EACH ROW EXECUTE FUNCTION review_interface_sources();
  `);
}
