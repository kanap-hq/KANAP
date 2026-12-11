import { MigrationInterface, QueryRunner } from 'typeorm';
import { syncUpdatedAtTrigger } from '../common/updated-at-trigger';

const LOG = '[Migration] ApplicationCompaniesAndDepartments:';

/** The tables the backfill reads or writes, whose RLS it lifts: migrations run without a tenant. */
const BACKFILL_TABLES = ['application_companies', 'application_departments', 'departments'] as const;

/**
 * The companies of an application hold every company chosen, the departments those chosen
 * (`ApplicationsOwnersService.replaceCompaniesAndDepartments`): a company without a chosen
 * department counts whole, one with chosen departments counts by them, and the company of each
 * chosen department is among the application's companies.
 *
 * - Backfill: the company of each chosen department missing from `application_companies` is added,
 *   in one statement, the count logged. Rerun, it adds nothing. No department is removed.
 * - "The whole group": `applications.all_companies`. The service then keeps one row per company of
 *   the tenant, and a trigger on `companies` adds the row of each new company to every application
 *   of the same tenant that has it.
 *
 * down() does nothing: the rows added are true links, and the column and trigger are harmless.
 */
export class ApplicationCompaniesAndDepartments1856550000000 implements MigrationInterface {
  name = 'ApplicationCompaniesAndDepartments1856550000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of BACKFILL_TABLES) await queryRunner.query(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
    try {
      const [{ added }] = await queryRunner.query(
        `WITH added AS (
           INSERT INTO application_companies (tenant_id, application_id, company_id)
           SELECT DISTINCT l.tenant_id, l.application_id, d.company_id
             FROM application_departments l
             JOIN departments d ON d.tenant_id = l.tenant_id AND d.id = l.department_id
           ON CONFLICT DO NOTHING
           RETURNING 1
         )
         SELECT count(*)::int AS added FROM added`,
      );
      if (added > 0) console.log(`${LOG} ${added} company link(s) added from the chosen departments`);
    } finally {
      for (const table of BACKFILL_TABLES) {
        await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
        await queryRunner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      }
    }

    await queryRunner.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS all_companies boolean NOT NULL DEFAULT false`);
    await syncUpdatedAtTrigger(queryRunner, 'applications');

    // A new company joins every application of its tenant used by the whole group. The insert runs
    // under the policies of the caller's session: it never reaches another tenant's applications.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION application_companies_whole_group() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO application_companies (tenant_id, application_id, company_id)
        SELECT a.tenant_id, a.id, NEW.id
          FROM applications a
         WHERE a.tenant_id = NEW.tenant_id AND a.all_companies
        ON CONFLICT DO NOTHING;
        RETURN NEW;
      END
      $$`);
    await queryRunner.query(`
      CREATE OR REPLACE TRIGGER trg_companies_whole_group_applications
        AFTER INSERT ON companies
        FOR EACH ROW EXECUTE FUNCTION application_companies_whole_group()`);
  }

  public async down(): Promise<void> {
    // Nothing to undo: see the class comment.
  }
}
