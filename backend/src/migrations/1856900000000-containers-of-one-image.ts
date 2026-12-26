import type { MigrationInterface, QueryRunner } from 'typeorm';

const SBOMS = 'application_sboms';

/**
 * An application holds several containers of one image, under two tags or under one: the person who adds the second
 * chooses. `application_sboms` was unique by image (`1856880000000`); its lists are still read by application.
 *
 * Rerun-safe. `down()` keeps the last file of each image, in every workspace.
 */
export class ContainersOfOneImage1856900000000 implements MigrationInterface {
  name = 'ContainersOfOneImage1856900000000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE ${SBOMS} DROP CONSTRAINT IF EXISTS ${SBOMS}_name_key`);
    await runner.query(`CREATE INDEX IF NOT EXISTS ix_fk_${SBOMS}_application ON ${SBOMS} (tenant_id, application_id)`);
  }

  async down(runner: QueryRunner): Promise<void> {
    // The rows of every workspace: no tenant is set here, and the policy would hide them all.
    await runner.query(`ALTER TABLE ${SBOMS} DISABLE ROW LEVEL SECURITY`);
    await runner.query(`DELETE FROM ${SBOMS} s USING ${SBOMS} o WHERE (o.tenant_id, o.application_id, o.name) = (s.tenant_id, s.application_id, s.name) AND (o.imported_at, o.id) > (s.imported_at, s.id)`);
    await runner.query(`ALTER TABLE ${SBOMS} ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${SBOMS} DROP CONSTRAINT IF EXISTS ${SBOMS}_name_key`);
    await runner.query(`ALTER TABLE ${SBOMS} ADD CONSTRAINT ${SBOMS}_name_key UNIQUE (tenant_id, application_id, name)`);
    await runner.query(`DROP INDEX IF EXISTS ix_fk_${SBOMS}_application`);
  }
}
