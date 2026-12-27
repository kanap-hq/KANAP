import type { MigrationInterface, QueryRunner } from 'typeorm';

const PUBLISHED = 'distribution_packages';
const UPDATES = 'package_updates';
const COUNTS = 'package_update_counts';
const COUNT_COLUMNS = ['open', 'severe', 'critical', 'high', 'medium', 'low', 'none', 'unknown', 'exploited_severe'];
const FEED_SOURCES = ['nvd', 'cve_org', 'cisa_kev', 'eu_kev', 'epss', 'euvd', 'kadratis'];
const DISTRIBUTIONS = ['ubuntu', 'debian', 'redhat', 'almalinux'];

const list = (values: string[]) => values.map((value) => `'${value}'`).join(', ');

async function feedSources(runner: QueryRunner, sources: string[]): Promise<void> {
  await runner.query(`ALTER TABLE vulnerability_feed_sources DROP CONSTRAINT IF EXISTS vulnerability_feed_sources_source_check`);
  await runner.query(`ALTER TABLE vulnerability_feed_sources ADD CONSTRAINT vulnerability_feed_sources_source_check CHECK (source IN (${list(sources)}))`);
}

/**
 * The packages of the Linux servers (lot V7a of 26.12.5), compared with what their distribution publishes.
 *
 * - `distribution_packages`: what is published of each source package of a release, one row per file read
 *   (`origin`): the versions and the packages of the source for a list of packages, its fixes for the
 *   advisories. A platform table like the `vulnerability_*` ones: no `tenant_id`, no row level security,
 *   nothing in it names a tenant.
 * - `package_updates`: one row per package to update, of a workspace: a source package at one version on
 *   the servers that have it, with the version to install and the flaws it closes. `reasons` says why some
 *   are to be confirmed: the same kernel is certain on a server that says what it runs, and not on another.
 *   Written whole by the judgement (`linux-packages/linux-packages.service.ts`); a row that stays keeps `first_seen_at`.
 * - `package_update_counts`: the flaws that the same lines of `package_updates` have, counted together by
 *   severity (`linux-packages/package-counts.ts`), for the lists that add them up per server.
 * - `asset_external_links.package_check`: what the judgement says of one server beyond those rows (the
 *   release, the packages it could not tell, the flaws without a fix), or why its packages were not examined.
 *   `packaged_link_ids`: the links of its record to a technology that its packages answer for.
 * - `vulnerability_feed_sources` takes the readings of the four distributions.
 *
 * Rerun-safe. `down()` removes all of it: the next matching counts the links of these servers again.
 */
export class LinuxPackages1856870000000 implements MigrationInterface {
  name = 'LinuxPackages1856870000000';

  async up(runner: QueryRunner): Promise<void> {
    await feedSources(runner, [...FEED_SOURCES, ...DISTRIBUTIONS]);
    await runner.query(`
      CREATE TABLE IF NOT EXISTS ${PUBLISHED} (
        release text NOT NULL,
        origin text NOT NULL,
        source text NOT NULL,
        kernel boolean NOT NULL DEFAULT false,
        binaries text[] NOT NULL DEFAULT '{}',
        versions text[] NOT NULL DEFAULT '{}',
        other_versions jsonb NULL,
        fixes jsonb NULL,
        PRIMARY KEY (release, origin, source)
      )`);
    await runner.query(`
      CREATE TABLE IF NOT EXISTS ${UPDATES} (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        release text NOT NULL,
        source text NOT NULL,
        installed_version text NOT NULL,
        kernel boolean NOT NULL DEFAULT false,
        packages text[] NOT NULL,
        target_version text NULL,
        reserved_version text NULL,
        cves text[] NOT NULL DEFAULT '{}',
        doubtful_cves text[] NOT NULL DEFAULT '{}',
        reserved_cves text[] NOT NULL DEFAULT '{}',
        reasons text[] NOT NULL DEFAULT '{}',
        asset_ids uuid[] NOT NULL,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ${UPDATES}_cves_check CHECK (cardinality(cves) + cardinality(doubtful_cves) + cardinality(reserved_cves) > 0),
        CONSTRAINT ${UPDATES}_assets_check CHECK (cardinality(asset_ids) > 0)
      )`);
    await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${UPDATES}_key ON ${UPDATES} (tenant_id, release, source, installed_version, reasons)`);
    await runner.query(`
      CREATE TABLE IF NOT EXISTS ${COUNTS} (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        update_ids uuid[] NOT NULL,
        ${COUNT_COLUMNS.map((column) => `"${column}" integer NOT NULL`).join(',\n        ')}
      )`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_${COUNTS}_tenant ON ${COUNTS} (tenant_id)`);
    for (const table of [UPDATES, COUNTS]) {
      await runner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(`DROP POLICY IF EXISTS ${table}_tenant_isolation ON ${table}`);
      await runner.query(`CREATE POLICY ${table}_tenant_isolation ON ${table}
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())`);
    }
    await runner.query(`ALTER TABLE asset_external_links
      ADD COLUMN IF NOT EXISTS package_check jsonb NULL,
      ADD COLUMN IF NOT EXISTS packaged_link_ids uuid[] NULL`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE asset_external_links DROP COLUMN IF EXISTS packaged_link_ids, DROP COLUMN IF EXISTS package_check`);
    await runner.query(`DROP TABLE IF EXISTS ${COUNTS}`);
    await runner.query(`DROP TABLE IF EXISTS ${UPDATES}`);
    await runner.query(`DROP TABLE IF EXISTS ${PUBLISHED}`);
    await runner.query(`DELETE FROM vulnerability_feed_sources WHERE source IN (${list(DISTRIBUTIONS)})`);
    await feedSources(runner, FEED_SOURCES);
  }
}
