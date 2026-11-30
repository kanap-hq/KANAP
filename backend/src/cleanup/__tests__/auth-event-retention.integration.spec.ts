import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { InstallationSettingsService } from '../../installation/installation-settings.service';
import { installationSettingsSnapshot } from '../../installation/installation-settings.snapshot';
import { signInEventRetentionDays } from '../../installation/security-installation-settings';

const SCHEDULER = { register: () => undefined } as any;

/** The service the route calls, on the spec's data source. */
function settingsService() {
  return new InstallationSettingsService(dataSource, new AuditService(dataSource.getRepository(AuditLog)), new AiSecretCipherService());
}

/** No retention set on this database, in the spec's transaction. */
async function clearSetting(runner: QueryRunner) {
  await runner.query(`UPDATE installation_security_settings SET sign_in_event_retention_days = NULL`);
}
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { AUTH_EVENT_RETENTION_TASK_NAME, AuthEventRetentionService } from '../auth-event-retention.service';

// Retention of the sign-in and session events, on a real database, in a
// rolled-back transaction: the daily task deletes the `auth` rows of the audit
// log older than the retention of the installation (365 days by default, else
// the days set on the Security page), in every tenant, and keeps the younger ones
// and every other row of the audit log whatever its age (data changes, exports,
// the entries of the installation settings, the change of the retention itself).
// The task reads the retention from the database, never from the snapshot, and
// deletes nothing when that read fails.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

async function insertRow(runner: QueryRunner, tenantId: string, table: string, label: string, days: number) {
  await setTenant(runner, tenantId);
  await runner.query(
    `INSERT INTO audit_log (tenant_id, table_name, action, after_json, source, source_ref, created_at)
     VALUES ($1, $2, 'login', '{}'::jsonb, 'user', $3, now() - make_interval(days => $4::int))`,
    [tenantId, table, label, days],
  );
}

async function labels(runner: QueryRunner, tenantId: string): Promise<string[]> {
  await setTenant(runner, tenantId);
  const rows: Array<{ source_ref: string }> = await runner.query(
    `SELECT source_ref FROM audit_log WHERE tenant_id = $1 ORDER BY source_ref`,
    [tenantId],
  );
  return rows.map((row) => row.source_ref);
}

async function testRetentionDeletesOldSignInEventsOnly() {
  installationSettingsSnapshot.setRow('security', null);
  assert.equal(signInEventRetentionDays(), 365, 'an empty database: 365 days');
  await inRolledBackTransaction(async (runner) => {
    await clearSetting(runner);
    const a = await seedTenant(runner, 'auth-retention-a');
    const b = await seedTenant(runner, 'auth-retention-b');
    const seeds: Array<[string, string, string, number]> = [
      [a, 'auth', 'a-auth-366', 366],
      [a, 'auth', 'a-auth-364', 364],
      [a, 'auth', 'a-auth-today', 0],
      [a, 'users', 'a-users-800', 800],
      [a, 'export', 'a-export-400', 400],
      [a, 'roles', 'a-roles-366', 366],
      [b, 'auth', 'b-auth-500', 500],
      [b, 'auth', 'b-auth-10', 10],
      [b, 'tenants', 'b-tenants-900', 900],
    ];
    for (const [tenantId, table, label, days] of seeds) await insertRow(runner, tenantId, table, label, days);

    const registered: any[] = [];
    const task = new AuthEventRetentionService(dataSource, { register: (reg: any) => registered.push(reg) } as any, settingsService());
    task.onModuleInit();
    assert.equal(registered.length, 1);
    assert.equal(registered[0].name, AUTH_EVENT_RETENTION_TASK_NAME);
    assert.match(registered[0].description, /retention set for the installation/);
    assert.doesNotMatch(registered[0].description, /\d/, 'the description names no number of days');

    const summary = await task.run({ manager: runner.manager });
    assert.deepEqual(summary.errors, []);
    assert.ok(summary.tenantsProcessed >= 2);
    assert.ok(summary.purged >= 2, `purged ${summary.purged}`);
    assert.deepEqual(await labels(runner, a), ['a-auth-364', 'a-auth-today', 'a-export-400', 'a-roles-366', 'a-users-800']);
    assert.deepEqual(await labels(runner, b), ['b-auth-10', 'b-tenants-900']);
  });
}

/**
 * The retention set on the Security page (through the service the route calls, in the
 * transaction): the task deletes at that many days, per tenant, and no more; the audit entry of
 * the change and an old entry of the installation settings stay.
 */
async function testRetentionFollowsTheSetting() {
  await inRolledBackTransaction(async (runner) => {
    const a = await seedTenant(runner, 'auth-retention-set-a');
    const b = await seedTenant(runner, 'auth-retention-set-b');
    const seeds: Array<[string, string, string, number]> = [
      [a, 'auth', 'a-auth-91', 91],
      [a, 'auth', 'a-auth-89', 89],
      [a, 'installation_security_settings', 'a-settings-1000', 1000],
      [b, 'auth', 'b-auth-120', 120],
      [b, 'auth', 'b-auth-30', 30],
    ];
    for (const [tenantId, table, label, days] of seeds) await insertRow(runner, tenantId, table, label, days);

    await setTenant(runner, a);
    const service = settingsService();
    const state = await service.update('security', { sign_in_event_retention_days: 90 }, { manager: runner.manager, userId: null });
    assert.equal((state.settings.sign_in_event_retention_days as { value: unknown }).value, 90);

    const task = new AuthEventRetentionService(dataSource, SCHEDULER, service);
    const summary = await task.run({ manager: runner.manager });
    assert.deepEqual(summary.errors, []);
    await setTenant(runner, a);
    const changes = await runner.query(
      `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'installation_security_settings' AND source_ref IS NULL`,
      [a],
    );
    assert.equal(changes[0].n, 1, 'the entry of the change stays');
    assert.deepEqual((await labels(runner, a)).filter(Boolean), ['a-auth-89', 'a-settings-1000']);
    assert.deepEqual((await labels(runner, b)).filter(Boolean), ['b-auth-30']);
  });
}

/**
 * The retention lengthened just before the run, while this process's snapshot still holds the
 * shorter one (a refresh up to 30 seconds old, or a failed first load): the task deletes at the
 * retention stored, never at the snapshot's.
 */
async function testRetentionReadsTheDatabaseNotTheSnapshot() {
  await inRolledBackTransaction(async (runner) => {
    const a = await seedTenant(runner, 'auth-retention-fresh-a');
    for (const [label, days] of [['a-auth-100', 100], ['a-auth-130', 130]] as const) await insertRow(runner, a, 'auth', label, days);
    const service = settingsService();
    await service.update('security', { sign_in_event_retention_days: 90 }, { manager: runner.manager, userId: null });
    installationSettingsSnapshot.setRow('security', { sign_in_event_retention_days: 90 });
    await service.update('security', { sign_in_event_retention_days: 120 }, { manager: runner.manager, userId: null });
    assert.equal(signInEventRetentionDays(), 90, 'the snapshot is behind');

    const summary = await new AuthEventRetentionService(dataSource, SCHEDULER, service).run({ manager: runner.manager });
    assert.deepEqual(summary.errors, []);
    assert.deepEqual((await labels(runner, a)).filter(Boolean), ['a-auth-100']);
  });
  installationSettingsSnapshot.setRow('security', null);
}

/** The retention cannot be read: the run deletes nothing, says why, and the next run tries again. */
async function testUnreadableRetentionDeletesNothing() {
  await inRolledBackTransaction(async (runner) => {
    await clearSetting(runner);
    const a = await seedTenant(runner, 'auth-retention-unread-a');
    await insertRow(runner, a, 'auth', 'a-auth-1000', 1000);
    const failing = { currentValue: async () => { throw new Error('connection lost'); } } as unknown as InstallationSettingsService;
    const failed = await new AuthEventRetentionService(dataSource, SCHEDULER, failing).run({ manager: runner.manager });
    assert.equal(failed.purged, 0);
    assert.equal(failed.tenantsProcessed, 0);
    assert.equal(failed.errors.length, 1);
    assert.match(failed.errors[0], /nothing is deleted: connection lost/);
    assert.deepEqual(await labels(runner, a), ['a-auth-1000']);

    const next = await new AuthEventRetentionService(dataSource, SCHEDULER, settingsService()).run({ manager: runner.manager });
    assert.deepEqual(next.errors, []);
    assert.deepEqual(await labels(runner, a), []);
  });
}

runSpecs('auth event retention', [
  ['the retention task deletes sign-in events older than 365 days, per tenant, and nothing else', testRetentionDeletesOldSignInEventsOnly],
  ['the retention task follows the retention set for the installation', testRetentionFollowsTheSetting],
  ['the retention task reads the retention stored, not a snapshot behind it', testRetentionReadsTheDatabaseNotTheSnapshot],
  ['the retention task deletes nothing when the retention cannot be read', testUnreadableRetentionDeletesNothing],
]);
