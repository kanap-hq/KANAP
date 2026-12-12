import { MigrationInterface, QueryRunner } from 'typeorm';

const LOG = '[Migration] DeploymentsPerCompany:';
/** The longest name of a deployment (`AppInstancesService` refuses a longer one with a code). */
const DEPLOYMENT_NAME_MAX = 200;

/**
 * A deployment names the companies it serves, among those of its application, and an optional name:
 * an application may then run several deployments in one environment (one production per company,
 * two for the same company under two names).
 *
 * - `app_instance_companies (id, tenant_id, application_id, app_instance_id, company_id, created_at)`,
 *   one row per company a deployment serves, `UNIQUE (tenant_id, app_instance_id, company_id)`. Its
 *   company is a company of the deployment's application: key `(tenant_id, application_id, company_id)`
 *   to `application_companies` (`uq_app_company`), without cascade and deferred, so removing from an
 *   application a company a deployment names fails at commit. Its deployment: key
 *   `(app_instance_id, application_id)` to `app_instances (id, application_id)` (a unique key added
 *   here), deleted with it. RLS enabled and forced, policy `app_instance_companies_tenant_isolation`.
 *   No company is a shared deployment: it serves every company of its application.
 * - `app_instances.name` (nullable, at most `DEPLOYMENT_NAME_MAX` characters) and `name_key`, the name
 *   trimmed and in lower case, `''` without a name: a stored generated column, a function of the row
 *   alone that no writer can leave stale.
 * - `app_instances.company_set_key`: the md5 of the ids of its companies, sorted (byte order) and
 *   joined by `,`, `''` for a shared deployment: 32 characters whatever the number of companies, so
 *   that the key below stays within an index entry. Kept by a trigger on `app_instance_companies`
 *   (insert, update and delete), which locks the deployment's row before it reads its companies: two
 *   writers of one deployment's companies compute its key one after the other.
 * - `UNIQUE (tenant_id, application_id, environment, company_set_key, name_key)`, deferred to the
 *   commit (the trigger moves the key one company at a time), instead of `uq_app_instances_env`. Every
 *   row present has both keys `''`: the new key states the former rule on them, and adding it cannot
 *   fail on real data.
 *
 * Rerun, every step finds its object and leaves it. down() undoes all of it, and refuses (before any
 * change) while an application has two deployments in one environment, which the former key forbids;
 * it logs the companies and names of deployments it deletes.
 */
export class DeploymentsPerCompany1856580000000 implements MigrationInterface {
  name = 'DeploymentsPerCompany1856580000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE app_instances ADD COLUMN IF NOT EXISTS name text NULL`);
    await queryRunner.query(
      `ALTER TABLE app_instances ADD COLUMN IF NOT EXISTS name_key text
         GENERATED ALWAYS AS (lower(btrim(COALESCE(name, '')))) STORED NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE app_instances ADD COLUMN IF NOT EXISTS company_set_key text NOT NULL DEFAULT ''`);
    await addConstraint(queryRunner, 'app_instances', 'ck_app_instances_name_length', `CHECK (char_length(name) <= ${DEPLOYMENT_NAME_MAX})`);
    await addConstraint(queryRunner, 'app_instances', 'uq_app_instances_id_application', 'UNIQUE (id, application_id)');
    await addConstraint(
      queryRunner,
      'app_instances',
      'uq_app_instances_env_companies_name',
      'UNIQUE (tenant_id, application_id, environment, company_set_key, name_key) DEFERRABLE INITIALLY DEFERRED',
    );
    await queryRunner.query(`ALTER TABLE app_instances DROP CONSTRAINT IF EXISTS uq_app_instances_env`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS app_instance_companies (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        application_id uuid NOT NULL,
        app_instance_id uuid NOT NULL,
        company_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_app_instance_companies UNIQUE (tenant_id, app_instance_id, company_id),
        CONSTRAINT fk_app_instance_companies_application_company FOREIGN KEY (tenant_id, application_id, company_id)
          REFERENCES application_companies (tenant_id, application_id, company_id) DEFERRABLE INITIALLY DEFERRED,
        CONSTRAINT fk_app_instance_companies_instance FOREIGN KEY (app_instance_id, application_id)
          REFERENCES app_instances (id, application_id) ON DELETE CASCADE
      )`);
    // The key to the deployment deletes rows: its index leads with its columns. The other one serves
    // the check of a company leaving an application.
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ix_app_instance_companies_instance ON app_instance_companies (app_instance_id, application_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ix_app_instance_companies_application_company ON app_instance_companies (tenant_id, application_id, company_id)`);
    await queryRunner.query(`ALTER TABLE app_instance_companies ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE app_instance_companies FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`DROP POLICY IF EXISTS app_instance_companies_tenant_isolation ON app_instance_companies`);
    await queryRunner.query(`
      CREATE POLICY app_instance_companies_tenant_isolation ON app_instance_companies
        USING (tenant_id = app_current_tenant())
        WITH CHECK (tenant_id = app_current_tenant())`);

    // The key of the deployment's companies, computed again from its rows after each insert, update or
    // delete. The deployment's row is locked first (`FOR NO KEY UPDATE`, which the key of a company row,
    // `FOR KEY SHARE`, does not wait for): a second writer of its companies waits for the first one's
    // commit, then reads its rows afresh, and never leaves a stale key. An update that moves a row to
    // another deployment computes both, in id order. It runs under the policies of the writer's
    // session: it never reaches another tenant's deployment.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION app_instance_company_set_key() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        row_tenant uuid;
        instances uuid[];
        instance uuid;
        next_key text;
      BEGIN
        IF TG_OP = 'INSERT' THEN
          row_tenant := NEW.tenant_id;
          instances := ARRAY[NEW.app_instance_id];
        ELSIF TG_OP = 'DELETE' THEN
          row_tenant := OLD.tenant_id;
          instances := ARRAY[OLD.app_instance_id];
        ELSE
          row_tenant := NEW.tenant_id;
          instances := ARRAY(SELECT DISTINCT unnest(ARRAY[OLD.app_instance_id, NEW.app_instance_id]) ORDER BY 1);
        END IF;
        FOREACH instance IN ARRAY instances LOOP
          PERFORM 1 FROM app_instances WHERE tenant_id = row_tenant AND id = instance FOR NO KEY UPDATE;
          SELECT CASE WHEN count(*) = 0 THEN ''
                      ELSE md5(string_agg(l.company_id::text, ',' ORDER BY l.company_id::text COLLATE "C")) END INTO next_key
            FROM app_instance_companies l
           WHERE l.tenant_id = row_tenant AND l.app_instance_id = instance;
          UPDATE app_instances
             SET company_set_key = next_key
           WHERE tenant_id = row_tenant AND id = instance AND company_set_key IS DISTINCT FROM next_key;
        END LOOP;
        RETURN NULL;
      END
      $$`);
    await queryRunner.query(`
      CREATE OR REPLACE TRIGGER trg_app_instance_companies_set_key
        AFTER INSERT OR UPDATE OR DELETE ON app_instance_companies
        FOR EACH ROW EXECUTE FUNCTION app_instance_company_set_key()`);
    console.log(`${LOG} deployment companies and names ready`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The former key first: it fails (row level security does not hide rows from a key's check)
    // while an application has two deployments in one environment, before anything is dropped.
    try {
      await addConstraint(queryRunner, 'app_instances', 'uq_app_instances_env', 'UNIQUE (tenant_id, application_id, environment)');
    } catch (error) {
      throw new Error(`${LOG} down refused: an application has two deployments in one environment. Delete one first. (${(error as Error).message})`);
    }
    // What goes, counted tenant by tenant (a migration runs without a tenant, and FORCE applies to the
    // owner): every deployment that names companies becomes shared, and every name is dropped.
    const [{ present }] = await queryRunner.query(`SELECT to_regclass('app_instance_companies') IS NOT NULL AS present`);
    const [{ named }] = await queryRunner.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'app_instances' AND column_name = 'name') AS named`,
    );
    const [{ previous }] = await queryRunner.query(`SELECT current_setting('app.current_tenant', true) AS previous`);
    const tenants: Array<{ id: string }> = present || named ? await queryRunner.query(`SELECT id::text AS id FROM tenants ORDER BY id`) : [];
    const dropped = { rows: 0, deployments: 0, names: 0, tenants: 0 };
    for (const { id } of tenants) {
      await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [id]);
      const [links] = present
        ? await queryRunner.query(`SELECT count(*)::int AS rows, count(DISTINCT app_instance_id)::int AS deployments FROM app_instance_companies WHERE tenant_id = $1`, [id])
        : [{ rows: 0, deployments: 0 }];
      const [names] = named ? await queryRunner.query(`SELECT count(*)::int AS n FROM app_instances WHERE tenant_id = $1 AND name IS NOT NULL`, [id]) : [{ n: 0 }];
      dropped.rows += links.rows;
      dropped.deployments += links.deployments;
      dropped.names += names.n;
      if (links.rows + names.n > 0) dropped.tenants += 1;
    }
    await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [previous ?? '']);
    console.log(`${LOG} down: ${dropped.deployments} deployment(s) lose their ${dropped.rows} company row(s) and become shared; ${dropped.names} deployment name(s) dropped; ${dropped.tenants} tenant(s) concerned`);
    // The table takes its trigger with it.
    await queryRunner.query(`DROP TABLE IF EXISTS app_instance_companies`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS app_instance_company_set_key()`);
    await queryRunner.query(`ALTER TABLE app_instances DROP CONSTRAINT IF EXISTS uq_app_instances_env_companies_name`);
    await queryRunner.query(`ALTER TABLE app_instances DROP CONSTRAINT IF EXISTS uq_app_instances_id_application`);
    await queryRunner.query(`ALTER TABLE app_instances DROP COLUMN IF EXISTS company_set_key`);
    await queryRunner.query(`ALTER TABLE app_instances DROP COLUMN IF EXISTS name_key`);
    await queryRunner.query(`ALTER TABLE app_instances DROP COLUMN IF EXISTS name`);
    console.log(`${LOG} down: deployment companies and names dropped`);
  }
}

/** Adds the constraint `name` unless the table has it already. */
async function addConstraint(queryRunner: QueryRunner, table: string, name: string, definition: string): Promise<void> {
  const [{ present }] = await queryRunner.query(
    `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2) AS present`,
    [table, name],
  );
  if (!present) await queryRunner.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} ${definition}`);
}
