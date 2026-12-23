import { MigrationInterface, QueryRunner } from 'typeorm';

const LOG = '[Migration] ApplicationsWholeGroupDefault:';

/** The tables the repair reads or writes, whose RLS it lifts: migrations run without a tenant. */
const REPAIR_TABLES = ['applications', 'application_companies', 'companies'] as const;

/**
 * An application is used by the whole group (`applications.all_companies`) or by one company at
 * least: there is no "nobody has said yet" any more (decision of 2026-12-22).
 *
 * - Repair: the applications without a company become used by the whole group, then every
 *   application of the whole group gets the company rows it misses, one per company of its tenant.
 *   The other applications do not change. The counts are logged. Rerun, it changes nothing. A
 *   tenant without a company keeps the flag alone: the trigger on `companies` adds the rows later.
 *   The triggers of `applications` rest meanwhile: the modification dates and the search index,
 *   which does not hold the flag, stay as they are.
 * - A trigger on `applications` gives a new application of the whole group its company rows, as the
 *   one on `companies` (migration 1856550000000) gives a new company to the applications of the
 *   whole group. A creation only sets the flag.
 * - Both sides take the tenant's row first (FOR NO KEY UPDATE, the lock an application's creation
 *   already takes for the catalogs): an application and a company created at the same time would
 *   not see each other, and the application would miss that company.
 *
 * The column keeps its default (false): a row inserted without the flag must name its companies.
 *
 * down() does nothing: which applications had no company is not kept, and the triggers are harmless.
 */
export class ApplicationsWholeGroupDefault1856750000000 implements MigrationInterface {
  name = 'ApplicationsWholeGroupDefault1856750000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // A migration before this one, in the same transaction, may have left deferred checks: a table waits for them to be altered.
    await queryRunner.query(`SET CONSTRAINTS ALL IMMEDIATE`);
    for (const table of REPAIR_TABLES) await queryRunner.query(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE applications DISABLE TRIGGER USER`);
    const [{ moved }] = await queryRunner.query(
      `WITH moved AS (
         UPDATE applications a SET all_companies = true
          WHERE NOT a.all_companies
            AND NOT EXISTS (SELECT 1 FROM application_companies l WHERE l.tenant_id = a.tenant_id AND l.application_id = a.id)
         RETURNING 1
       )
       SELECT count(*)::int AS moved FROM moved`,
    );
    const [{ added }] = await queryRunner.query(
      `WITH added AS (
         INSERT INTO application_companies (tenant_id, application_id, company_id)
         SELECT a.tenant_id, a.id, c.id
           FROM applications a
           JOIN companies c ON c.tenant_id = a.tenant_id
          WHERE a.all_companies
         ON CONFLICT DO NOTHING
         RETURNING 1
       )
       SELECT count(*)::int AS added FROM added`,
    );
    if (moved > 0) console.log(`${LOG} ${moved} application(s) without a company are now used by the whole group`);
    if (added > 0) console.log(`${LOG} ${added} company link(s) added to the applications of the whole group`);
    // No `finally`: after a failed statement the transaction is aborted and undoes all of it.
    await queryRunner.query(`ALTER TABLE applications ENABLE TRIGGER USER`);
    for (const table of REPAIR_TABLES) {
      await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    }

    // The inserts run under the policies of the caller's session: they never reach another tenant.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION application_companies_whole_group() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM 1 FROM tenants WHERE id = NEW.tenant_id FOR NO KEY UPDATE;
        INSERT INTO application_companies (tenant_id, application_id, company_id)
        SELECT a.tenant_id, a.id, NEW.id
          FROM applications a
         WHERE a.tenant_id = NEW.tenant_id AND a.all_companies
        ON CONFLICT DO NOTHING;
        RETURN NEW;
      END
      $$`);
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION applications_whole_group_companies() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM 1 FROM tenants WHERE id = NEW.tenant_id FOR NO KEY UPDATE;
        INSERT INTO application_companies (tenant_id, application_id, company_id)
        SELECT c.tenant_id, NEW.id, c.id
          FROM companies c
         WHERE c.tenant_id = NEW.tenant_id
        ON CONFLICT DO NOTHING;
        RETURN NEW;
      END
      $$`);
    await queryRunner.query(`
      CREATE OR REPLACE TRIGGER trg_applications_whole_group_companies
        AFTER INSERT ON applications
        FOR EACH ROW WHEN (NEW.all_companies) EXECUTE FUNCTION applications_whole_group_companies()`);
  }

  public async down(): Promise<void> {
    // Nothing to undo: see the class comment.
  }
}
