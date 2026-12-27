// @database-spec
import 'dotenv/config';
import { SuseAdvisories1856890000000 as Migration } from '../../../migrations/1856890000000-suse-advisories';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../../spend/__tests__/round-inputs.fixtures';

// Migration 1856890000000 (the readings of SUSE), against a real database, rolled back at the end: replayed, it
// keeps what was read; down() removes the reading of SUSE and what it brought, and nothing of the others.

const migration = new Migration();

async function testReplayAndRollback() {
  await inRolledBackTransaction(async (runner) => {
    const read = (source: string, release: string) => runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ($1) ON CONFLICT DO NOTHING`, [source])
      .then(() => runner.query(`INSERT INTO distribution_packages (release, origin, source, fixes) VALUES ($1, 'advisories', 'openssl', '[]')`, [release]));
    const kept = async () => [
      (await runner.query(`SELECT source FROM vulnerability_feed_sources WHERE source IN ('suse', 'redhat') ORDER BY 1`)).map((row: any) => row.source),
      (await runner.query(`SELECT release FROM distribution_packages ORDER BY 1`)).map((row: any) => row.release),
    ];
    await runner.query(`DELETE FROM distribution_packages`);
    await read('suse', 'SUSE Linux Enterprise Server 15 SP7');
    await read('redhat', 'Red Hat Enterprise Linux 9');
    await migration.up(runner);
    assert.deepEqual(await kept(), [['redhat', 'suse'], ['Red Hat Enterprise Linux 9', 'SUSE Linux Enterprise Server 15 SP7']], 'a replay keeps everything');
    await migration.down(runner);
    assert.deepEqual(await kept(), [['redhat'], ['Red Hat Enterprise Linux 9']]);
    await assert.rejects(underSavepoint(runner, () => runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('suse')`)), /source_check/);
    await migration.up(runner);
    await read('suse', 'SUSE Linux Enterprise Server 15 SP6');
    await assert.rejects(underSavepoint(runner, () => runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('other')`)), /source_check/);
  });
}

void runSpecs('SUSE advisories migration', [['the readings of SUSE replay, roll back and come back', testReplayAndRollback]]);
