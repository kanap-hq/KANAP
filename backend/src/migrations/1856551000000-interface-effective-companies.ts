import { MigrationInterface, QueryRunner } from 'typeorm';

const LOG = '[Migration] InterfaceEffectiveCompanies:';

/** The tables the count reads, whose RLS it lifts: migrations run without a tenant. */
const COUNTED_TABLES = ['interface_companies', 'interfaces', 'application_companies'] as const;

/**
 * The companies of an interface (`interfaces/interface-companies.ts`): its restriction
 * (`interface_companies`) when it names any, else the companies common to its source and target
 * applications, else the companies of both. `interface_effective_company_ids` is the one place that
 * computes them, read by the list, its filters, the map and Kad. It reads under the caller's
 * policies: it never sees another tenant's rows.
 *
 * The links already stored become restrictions as they are. A restriction may only name a company
 * of the source or of the target (rule I2, checked by the writers): the stored links outside it are
 * counted in the log, never changed (the interface's page flags them, removing them stays allowed).
 *
 * down() drops the function.
 */
export class InterfaceEffectiveCompanies1856551000000 implements MigrationInterface {
  name = 'InterfaceEffectiveCompanies1856551000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION interface_effective_company_ids(p_tenant_id uuid, p_interface_id uuid) RETURNS uuid[]
      LANGUAGE sql STABLE AS $$
        WITH i AS (
          SELECT source_application_id, target_application_id
            FROM interfaces WHERE tenant_id = p_tenant_id AND id = p_interface_id
        ), r AS (
          SELECT company_id FROM interface_companies WHERE tenant_id = p_tenant_id AND interface_id = p_interface_id
        ), s AS (
          SELECT ac.company_id FROM application_companies ac JOIN i ON ac.application_id = i.source_application_id
           WHERE ac.tenant_id = p_tenant_id
        ), t AS (
          SELECT ac.company_id FROM application_companies ac JOIN i ON ac.application_id = i.target_application_id
           WHERE ac.tenant_id = p_tenant_id
        ), common AS (
          SELECT company_id FROM s INTERSECT SELECT company_id FROM t
        )
        SELECT COALESCE(array_agg(DISTINCT e.company_id ORDER BY e.company_id), '{}'::uuid[])
          FROM (
            SELECT company_id FROM r
            UNION ALL SELECT company_id FROM common WHERE NOT EXISTS (SELECT 1 FROM r)
            UNION ALL SELECT company_id FROM s WHERE NOT EXISTS (SELECT 1 FROM r) AND NOT EXISTS (SELECT 1 FROM common)
            UNION ALL SELECT company_id FROM t WHERE NOT EXISTS (SELECT 1 FROM r) AND NOT EXISTS (SELECT 1 FROM common)
          ) e
      $$`);

    for (const table of COUNTED_TABLES) await queryRunner.query(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
    try {
      const [{ links, interfaces }] = await queryRunner.query(
        `SELECT count(*)::int AS links, count(DISTINCT r.interface_id)::int AS interfaces
           FROM interface_companies r
           JOIN interfaces i ON i.tenant_id = r.tenant_id AND i.id = r.interface_id
          WHERE NOT EXISTS (
            SELECT 1 FROM application_companies ac
             WHERE ac.tenant_id = r.tenant_id AND ac.company_id = r.company_id
               AND ac.application_id IN (i.source_application_id, i.target_application_id)
          )`,
      );
      if (links > 0) {
        console.log(`${LOG} ${links} company link(s) of ${interfaces} interface(s) name a company of neither application (left as they are)`);
      }
    } finally {
      for (const table of COUNTED_TABLES) {
        await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
        await queryRunner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP FUNCTION IF EXISTS interface_effective_company_ids(uuid, uuid)`);
  }
}
