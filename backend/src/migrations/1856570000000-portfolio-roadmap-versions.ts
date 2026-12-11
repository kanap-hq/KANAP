import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The versions of a workspace's roadmap (`portfolio-planning-versions.ts`): each validation keeps
 * what it decided, and the roadmap in force is the validated version of the highest number.
 *
 * `portfolio_roadmap_versions` is written by additions only. `number` 0 is the state before the
 * first validation (the starting order and the dates stored then, default settings), written in the
 * transaction of that validation before any date; 1, 2... are the validations. Each version holds
 * its author, its moment, the three settings of the calculation (`max_parallel`, `allow_pause`,
 * `count_business_effort`) and the parts served first, in their order (`served_first`, a jsonb array
 * of `{ projectId, personId }`; no key to the projects: the calculation ignores a project that is
 * gone). `UNIQUE (tenant_id, number)` backs the validation's lock: two versions never share a number.
 *
 * `portfolio_roadmap_version_projects` holds, per version, the rank of each project it keeps and the
 * start and end the version wrote (null for a project not scheduled or not computed, an end null
 * when unknown). Version 0 holds every project read, with its dates then.
 * Its keys are composite with `tenant_id`: deleting a version or a project deletes its rows.
 *
 * The author's key is the one of the onboarding answers and of the cost photos: `users (id) ON
 * DELETE SET NULL`, so deleting a person is never refused by a version, which stays without an
 * author. RLS enabled and forced on both tables, policy `<table>_tenant_isolation` (USING and WITH
 * CHECK). The tables are new: no backfill.
 *
 * down(): the audit rows of the validations (`portfolio_roadmap_versions`), then the detail, then the
 * versions. Each count is logged.
 */
const LOG_PREFIX = '[Migration] PortfolioRoadmapVersions:';
const VERSIONS = 'portfolio_roadmap_versions';
const DETAIL = 'portfolio_roadmap_version_projects';

export class PortfolioRoadmapVersions1856570000000 implements MigrationInterface {
  name = 'PortfolioRoadmapVersions1856570000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const started = Date.now();
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${VERSIONS} (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        number integer NOT NULL,
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        max_parallel smallint NOT NULL,
        allow_pause boolean NOT NULL,
        count_business_effort boolean NOT NULL,
        served_first jsonb NOT NULL DEFAULT '[]'::jsonb,
        CONSTRAINT ${VERSIONS}_number_check CHECK (number >= 0),
        CONSTRAINT ${VERSIONS}_max_parallel_check CHECK (max_parallel BETWEEN 1 AND 3),
        CONSTRAINT ${VERSIONS}_served_first_check CHECK (jsonb_typeof(served_first) = 'array'),
        CONSTRAINT ${VERSIONS}_number_key UNIQUE (tenant_id, number),
        CONSTRAINT ${VERSIONS}_tenant_id_id_key UNIQUE (tenant_id, id)
      )`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ${VERSIONS}_created_by_idx ON ${VERSIONS} (created_by)`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${DETAIL} (
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        version_id uuid NOT NULL,
        project_id uuid NOT NULL,
        rank integer NOT NULL,
        planned_start date NULL,
        planned_end date NULL,
        CONSTRAINT ${DETAIL}_pkey PRIMARY KEY (tenant_id, version_id, project_id),
        CONSTRAINT ${DETAIL}_rank_check CHECK (rank >= 1),
        CONSTRAINT ${DETAIL}_version_fk FOREIGN KEY (tenant_id, version_id)
          REFERENCES ${VERSIONS} (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT ${DETAIL}_project_fk FOREIGN KEY (tenant_id, project_id)
          REFERENCES portfolio_projects (tenant_id, id) ON DELETE CASCADE
      )`);
    // The primary key serves the version's rows; deleting a project needs its own index.
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ${DETAIL}_project_idx ON ${DETAIL} (tenant_id, project_id)`);
    for (const table of [VERSIONS, DETAIL]) {
      await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`DROP POLICY IF EXISTS ${table}_tenant_isolation ON ${table}`);
      await queryRunner.query(`
        CREATE POLICY ${table}_tenant_isolation ON ${table}
          USING (tenant_id = app_current_tenant())
          WITH CHECK (tenant_id = app_current_tenant())
      `);
    }
    console.log(`${LOG_PREFIX} done in ${Date.now() - started} ms: ${VERSIONS} and ${DETAIL} ready`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [audit] = await queryRunner.query(`SELECT relforcerowsecurity AS forced, relrowsecurity AS enabled FROM pg_class WHERE oid = 'audit_log'::regclass`);
    await queryRunner.query(`ALTER TABLE audit_log DISABLE ROW LEVEL SECURITY`);
    const [gone] = await queryRunner.query(
      `WITH gone AS (DELETE FROM audit_log WHERE table_name = $1 RETURNING 1) SELECT count(*)::int AS n FROM gone`,
      [VERSIONS],
    );
    if (audit?.enabled) await queryRunner.query(`ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE audit_log ${audit?.forced ? 'FORCE' : 'NO FORCE'} ROW LEVEL SECURITY`);
    const dropped: Record<string, number> = {};
    for (const table of [DETAIL, VERSIONS]) {
      const [present] = await queryRunner.query(`SELECT to_regclass('${table}') IS NOT NULL AS present`);
      dropped[table] = 0;
      if (present?.present) {
        await queryRunner.query(`ALTER TABLE ${table} NO FORCE ROW LEVEL SECURITY`);
        const [count] = await queryRunner.query(`SELECT count(*)::int AS n FROM ${table}`);
        dropped[table] = Number(count?.n ?? 0);
      }
      await queryRunner.query(`DROP TABLE IF EXISTS ${table}`);
    }
    console.log(`${LOG_PREFIX} down: ${Number(gone?.n ?? 0)} audit row(s) of the validations deleted, ${dropped[DETAIL]} project row(s) and ${dropped[VERSIONS]} version(s) dropped`);
  }
}
