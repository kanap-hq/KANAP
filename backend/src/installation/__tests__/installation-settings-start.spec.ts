import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { INSTALLATION_DOMAINS } from '../installation-domains';
import {
  INSTALLATION_SETTINGS_START_ATTEMPTS,
  INSTALLATION_SETTINGS_START_RETRY_MS,
  InstallationSettingsService,
} from '../installation-settings.service';
import { InstallationSettingsSnapshot } from '../installation-settings.snapshot';
import { SECURITY_INSTALLATION_DOMAIN } from '../security-installation-settings.domain';

// The first load of the installation settings, before the API listens: a read that fails is tried
// again, three times a second apart, for every domain (AI, e-mail, security). Without it, the
// process served the defaults until the next refresh: a session renewed meanwhile took 4 hours
// where 15 minutes were set. A load that fails every time still lets the API start, with a warning.

/** A database whose reads fail `failures` times, then answer the security row (15 minutes) and no other. */
function flakyDatabase(failures: number) {
  const calls = { failed: 0, rounds: 0 };
  const dataSource = {
    manager: {
      async query(sql: string): Promise<unknown[]> {
        if (calls.failed < failures) {
          calls.failed += 1;
          throw new Error('the database is not ready');
        }
        if (sql.includes(`FROM ${INSTALLATION_DOMAINS[0].table} `)) calls.rounds += 1;
        return sql.includes(`FROM ${SECURITY_INSTALLATION_DOMAIN.table} `) ? [{ id: 'row', session_idle_seconds: 900 }] : [];
      },
    },
  };
  return { dataSource, calls };
}

async function startWith(failures: number) {
  const { dataSource, calls } = flakyDatabase(failures);
  const snapshot = new InstallationSettingsSnapshot();
  const service = new InstallationSettingsService(dataSource as any, {} as any, new AiSecretCipherService(), snapshot);
  const started = Date.now();
  await service.start({ warn: false });
  service.stop();
  return { snapshot, calls, elapsed: Date.now() - started };
}

async function testFirstLoadIsTriedAgain() {
  assert.equal(INSTALLATION_SETTINGS_START_ATTEMPTS, 3);
  assert.equal(INSTALLATION_SETTINGS_START_RETRY_MS, 1000);
  const { snapshot, calls, elapsed } = await startWith(2);
  assert.equal(calls.failed, 2);
  assert.equal(calls.rounds, 1, 'the third attempt loads every domain');
  assert.equal(snapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds'), 900, 'the inactivity set applies from the start');
  assert.ok(elapsed >= 2 * INSTALLATION_SETTINGS_START_RETRY_MS - 50, `a second between attempts (${elapsed} ms)`);
}

async function testStartGoesOnAfterThreeFailures() {
  const { snapshot, calls } = await startWith(Number.POSITIVE_INFINITY);
  assert.equal(calls.failed, INSTALLATION_SETTINGS_START_ATTEMPTS, 'three attempts, no more');
  assert.equal(snapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds'), 14_400, 'the default, until a refresh succeeds');
}

async function testNoRetryWhenTheFirstLoadSucceeds() {
  const { calls, elapsed } = await startWith(0);
  assert.equal(calls.failed, 0);
  assert.equal(calls.rounds, 1);
  assert.ok(elapsed < INSTALLATION_SETTINGS_START_RETRY_MS, `no wait (${elapsed} ms)`);
}

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['a failed first load is tried again, a second apart', testFirstLoadIsTriedAgain],
    ['after three failures the API starts on the file and the defaults', testStartGoesOnAfterThreeFailures],
    ['a first load that succeeds waits for nothing', testNoRetryWhenTheFirstLoadSucceeds],
  ];
  for (const [name, test] of tests) {
    try {
      await test();
    } catch (error) {
      console.error(`installation-settings-start.spec: ${name}: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  }
  console.log('installation-settings-start.spec: ok');
}

void main();
