import type { MigrationInterface, QueryRunner } from 'typeorm';

const FEED_SOURCES = ['nvd', 'cve_org', 'cisa_kev', 'eu_kev', 'epss', 'euvd', 'kadratis', 'ubuntu', 'debian', 'redhat', 'almalinux', 'alpine'];

async function feedSources(runner: QueryRunner, sources: string[]): Promise<void> {
  await runner.query(`ALTER TABLE vulnerability_feed_sources DROP CONSTRAINT IF EXISTS vulnerability_feed_sources_source_check`);
  await runner.query(`ALTER TABLE vulnerability_feed_sources ADD CONSTRAINT vulnerability_feed_sources_source_check CHECK (source IN (${sources.map((source) => `'${source}'`).join(', ')}))`);
}

/**
 * `vulnerability_feed_sources` takes the readings of SUSE (lot V7 of 26.12.5). What they bring goes to
 * `distribution_packages`, and what they say of a server to `package_updates`, as for the other distributions.
 *
 * Rerun-safe. `down()` removes the reading and what it brought; the next judgement takes its lines away.
 */
export class SuseAdvisories1856890000000 implements MigrationInterface {
  name = 'SuseAdvisories1856890000000';

  async up(runner: QueryRunner): Promise<void> {
    await feedSources(runner, [...FEED_SOURCES, 'suse']);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DELETE FROM distribution_packages WHERE release LIKE 'SUSE %'`);
    await runner.query(`DELETE FROM vulnerability_feed_sources WHERE source = 'suse'`);
    await feedSources(runner, FEED_SOURCES);
  }
}
