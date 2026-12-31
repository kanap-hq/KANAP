// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, Logger, LoggerService, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { SchedulerRegistry } from '@nestjs/schedule';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { ScheduledTask } from '../../admin/scheduled-tasks/scheduled-task.entity';
import { ScheduledTaskRun } from '../../admin/scheduled-tasks/scheduled-task-run.entity';
import { ScheduledTasksService } from '../../admin/scheduled-tasks/scheduled-tasks.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import { waitUntil } from '../../common/__tests__/wait-until';
import { ConfigController } from '../../config/config.controller';
import { Features } from '../../config/features';
import { EmailService } from '../../email/email.service';
import { InstallationFeedSettings1856410000000 as Migration } from '../../migrations/1856410000000-installation-feed-settings';
import { KadratisFeedSwitch1856920000000 as KadratisSwitch } from '../../migrations/1856920000000-kadratis-feed-switch';
import { LinuxPackagesFeedSwitch1856930000000 as LinuxPackagesSwitch } from '../../migrations/1856930000000-linux-packages-feed-switch';
import { FEED_DISABLED_SUMMARY, NVD_FEED_TASK_NAME, NvdFeedService } from '../../vulnerabilities/nvd-feed.service';
import { VulnerabilityFeedGuard } from '../../vulnerabilities/vulnerabilities.controller';
import { SIGNALS_DISABLED_SUMMARY, VULNERABILITY_SIGNALS_TASK, VulnerabilitySignalsService } from '../../vulnerabilities/vulnerability-signals.service';
import { FEEDS_INSTALLATION_DOMAIN } from '../feeds-installation-settings.domain';
import { InstallationAdminGuard } from '../installation-admin.guard';
import { InstallationSettingsController } from '../installation-settings.controller';
import { InstallationSettingsService } from '../installation-settings.service';
import { installationSettingsSnapshot } from '../installation-settings.snapshot';

// The external feeds of the installation against a real database (a throwaway one: the table is
// shared by the whole installation and the tests commit the request's transaction):
// - the migration: down then up, rerun, the columns, no row level security, one row;
// - a switch written through the route holds at once in the process that answers, before its answer:
//   the routes (403 FEATURE_DISABLED), `GET /config/public`; a switch set in the file is refused;
// - a feed switched on starts its first reading (the vulnerabilities and their signals, the catalog);
//   switched on again, nothing more; the Kadratis feed and the Linux packages are followed each way, unless they move with the vulnerabilities;
// - the NVD key: stored encrypted, never in the answer, the audit entry or the log;
// - "Run now" of the vulnerability task while the feed is off runs it as skipped, a success;
// - the handlers of the vulnerability tasks read the stored switch, not this process's snapshot;
// - two writes at once that switch a feed on start one first reading;
// - the routes and their guards.

const SPEC = 'installation-feed-settings.integration.spec';
const ENV_NAMES = ['VULNERABILITY_FEED_ENABLED', 'CVE_LIST_FEED_ENABLED', 'KADRATIS_FEED_ENABLED', 'LINUX_PACKAGES_FEED_ENABLED', 'TECHNOLOGY_CATALOG_SYNC_ENABLED', 'NVD_API_KEY'];
const KEY = 'nvd-key-for-the-spec-61b0c4d2';

type Seeded = { tenantId: string; userId: string };

const logged: string[] = [];
const captureLogger: LoggerService = {
  log: (message: unknown) => { logged.push(String(message)); },
  warn: (message: unknown) => { logged.push(String(message)); },
  error: (message: unknown) => { logged.push(String(message)); },
  debug: (message: unknown) => { logged.push(String(message)); },
  verbose: (message: unknown) => { logged.push(String(message)); },
};

const begun: QueryRunner[] = [];

async function begin(tenantId: string): Promise<QueryRunner> {
  const runner = dataSource.createQueryRunner();
  begun.push(runner);
  await runner.connect();
  await runner.startTransaction();
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return runner;
}

async function finish(runner: QueryRunner, outcome: 'commit' | 'rollback') {
  if (runner.isReleased) return;
  try {
    if (runner.isTransactionActive) await (outcome === 'commit' ? runner.commitTransaction() : runner.rollbackTransaction());
  } finally {
    await runner.release();
  }
}

async function seed(): Promise<Seeded> {
  const tenantId = randomUUID();
  await dataSource.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'Installation feeds', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `installation-feeds-${tenantId.slice(0, 8)}`],
  );
  const runner = await begin(tenantId);
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, 'Administrator', 'spec', false, false) RETURNING id`,
    [tenantId],
  );
  const userId = randomUUID();
  await runner.query(
    `INSERT INTO users (id, tenant_id, email, role_id, status, locale) VALUES ($1, $2, $3, $4, 'enabled', 'en')`,
    [userId, tenantId, `operator-${userId.slice(0, 8)}@kadratis.test`, role.id],
  );
  await finish(runner, 'commit');
  return { tenantId, userId };
}

async function remove(seeded: Seeded) {
  const runner = await begin(seeded.tenantId);
  for (const table of ['audit_log', 'users', 'roles']) {
    await runner.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [seeded.tenantId]);
  }
  await finish(runner, 'commit');
  await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [seeded.tenantId]);
}

/** This process's service (the reading sites and `Features` follow its snapshot), and the tasks the route starts. */
function controllerOf() {
  const audit = new AuditService(dataSource.getRepository(AuditLog));
  const service = new InstallationSettingsService(dataSource, audit, new AiSecretCipherService(), installationSettingsSnapshot);
  const started: string[] = [];
  const tasks = { triggerTask: async (name: string) => { started.push(name); } };
  service.onSwitched('kadratis_feed_enabled', async () => { started.push('kadratis'); });
  service.onSwitched('linux_packages_feed_enabled', async () => { started.push('linux'); });
  return { controller: new InstallationSettingsController(service, {} as any, new EmailService(), tasks as any), service, started };
}

/** A write through the route, as Nest calls it: the route commits the request's transaction itself before it answers. */
async function writeThroughTheRoute(seeded: Seeded, body: Record<string, unknown>) {
  const { controller, started } = controllerOf();
  const runner = await begin(seeded.tenantId);
  try {
    const state = await controller.updateFeeds(body, { manager: runner.manager, userId: seeded.userId, tenantId: seeded.tenantId } as any, { queryRunner: runner });
    assert.equal(runner.isReleased, true, 'the request\'s transaction is committed and given back before the answer');
    return { state, started };
  } finally {
    await finish(runner, 'rollback');
  }
}

async function refusal(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof BadRequestException, `a 400, got ${String(error)}`);
    return error.getResponse() as Record<string, unknown>;
  }
  assert.fail('expected a refusal');
}

async function auditEntries(seeded: Seeded) {
  const runner = await begin(seeded.tenantId);
  try {
    return await runner.query(
      `SELECT action, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'installation_feed_settings' ORDER BY created_at, id`,
      [seeded.tenantId],
    );
  } finally {
    await finish(runner, 'rollback');
  }
}

async function clearSettings() {
  await dataSource.query(`DELETE FROM installation_feed_settings`);
  installationSettingsSnapshot.setRow('feeds', null);
  installationSettingsSnapshot.applyFeatures(FEEDS_INSTALLATION_DOMAIN, Features as unknown as Record<string, unknown>);
}

// ---- Migration ---------------------------------------------------------------------------------

async function testMigration() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const migration = new Migration();
    await migration.down(runner);
    const [gone] = await runner.query(`SELECT to_regclass('installation_feed_settings') AS t`);
    assert.equal(gone.t, null, 'down drops the table');
    // A table left by an earlier attempt, with some columns and a row: completed, the row kept.
    await runner.query(`
      CREATE TABLE installation_feed_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton = true),
        updated_at timestamptz NOT NULL DEFAULT now(),
        vulnerability_feed_enabled boolean
      )
    `);
    await runner.query(`INSERT INTO installation_feed_settings (vulnerability_feed_enabled) VALUES (true)`);
    await migration.up(runner);
    await migration.up(runner);
    const kadratis = new KadratisSwitch();
    await kadratis.up(runner);
    await kadratis.up(runner);
    await kadratis.down(runner);
    await kadratis.up(runner);
    const linux = new LinuxPackagesSwitch();
    await linux.up(runner);
    await linux.up(runner);
    await linux.down(runner);
    await linux.up(runner);
    const [row] = await runner.query(`SELECT vulnerability_feed_enabled, cve_list_feed_enabled, kadratis_feed_enabled, linux_packages_feed_enabled, technology_catalog_sync_enabled, nvd_api_key_encrypted FROM installation_feed_settings`);
    assert.deepEqual(row, { vulnerability_feed_enabled: true, cve_list_feed_enabled: null, kadratis_feed_enabled: null, linux_packages_feed_enabled: null, technology_catalog_sync_enabled: null, nvd_api_key_encrypted: null });
    const columns: Array<{ column_name: string; is_nullable: string }> = await runner.query(
      `SELECT column_name, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'installation_feed_settings' ORDER BY column_name`,
    );
    assert.deepEqual(columns.map((c) => `${c.column_name}:${c.is_nullable}`), [
      'cve_list_feed_enabled:YES', 'id:NO', 'kadratis_feed_enabled:YES', 'linux_packages_feed_enabled:YES', 'nvd_api_key_encrypted:YES', 'singleton:NO', 'technology_catalog_sync_enabled:YES', 'updated_at:NO', 'vulnerability_feed_enabled:YES',
    ]);
    const [security] = await runner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'installation_feed_settings'::regclass`);
    assert.deepEqual(security, { relrowsecurity: false, relforcerowsecurity: false }, 'no row level security');
    await runner.query('SAVEPOINT refused');
    await assert.rejects(() => runner.query(`INSERT INTO installation_feed_settings (cve_list_feed_enabled) VALUES (false)`), Error, 'a second row');
    await runner.query('ROLLBACK TO SAVEPOINT refused');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

// ---- Switches ----------------------------------------------------------------------------------

function vulnerabilityRoutesOpen(): boolean {
  try {
    return new VulnerabilityFeedGuard().canActivate();
  } catch (error) {
    assert.ok(error instanceof ForbiddenException);
    assert.equal((error.getResponse() as { code: string }).code, 'FEATURE_DISABLED');
    return false;
  }
}

async function testSwitchesHoldAtOnce(seeded: Seeded) {
  await clearSettings();
  const off = await writeThroughTheRoute(seeded, { vulnerability_feed_enabled: false, technology_catalog_sync_enabled: false });
  assert.equal(Features.VULNERABILITY_FEED_ENABLED, false, 'off before the answer');
  assert.equal(vulnerabilityRoutesOpen(), false, 'the routes answer 403 FEATURE_DISABLED');
  assert.deepEqual(
    [new ConfigController().getPublicConfig().features.vulnerabilityFeed, new ConfigController().getPublicConfig().features.cveNames],
    [false, false],
    'the public configuration follows',
  );
  assert.equal((off.state.settings.cve_list_feed_enabled as { value: unknown }).value, false, 'the CVE.org list follows the vulnerabilities');
  assert.deepEqual(off.started, [], 'switched off: nothing starts');

  const on = await writeThroughTheRoute(seeded, { vulnerability_feed_enabled: true });
  assert.equal(Features.VULNERABILITY_FEED_ENABLED, true, 'on before the answer, without a restart');
  assert.equal(Features.CVE_LIST_FEED_ENABLED, true);
  assert.equal(vulnerabilityRoutesOpen(), true);
  assert.equal(new ConfigController().getPublicConfig().features.vulnerabilityFeed, true);
  assert.deepEqual(on.started, [NVD_FEED_TASK_NAME, VULNERABILITY_SIGNALS_TASK], 'the first reading starts at once');
  const again = await writeThroughTheRoute(seeded, { vulnerability_feed_enabled: true });
  assert.deepEqual(again.started, [], 'already on: nothing more');

  const list = await writeThroughTheRoute(seeded, { cve_list_feed_enabled: false });
  assert.equal(Features.CVE_LIST_FEED_ENABLED, false);
  assert.equal(new ConfigController().getPublicConfig().features.cveNames, false);
  assert.deepEqual(list.started, []);

  // The Kadratis feed: read or let go at once, each time it moves, without a run of the task.
  assert.equal(Features.KADRATIS_FEED_ENABLED, true, 'on with the vulnerabilities');
  assert.deepEqual((await writeThroughTheRoute(seeded, { kadratis_feed_enabled: false })).started, ['kadratis']);
  assert.deepEqual([Features.KADRATIS_FEED_ENABLED, Features.VULNERABILITY_FEED_ENABLED], [false, true]);
  assert.deepEqual((await writeThroughTheRoute(seeded, { kadratis_feed_enabled: false })).started, [], 'already off: nothing more');
  assert.deepEqual((await writeThroughTheRoute(seeded, { kadratis_feed_enabled: true })).started, ['kadratis']);
  assert.equal(Features.KADRATIS_FEED_ENABLED, true);

  // The Linux packages: the same, on their own.
  assert.equal(Features.LINUX_PACKAGES_FEED_ENABLED, true, 'on with the vulnerabilities');
  assert.deepEqual((await writeThroughTheRoute(seeded, { linux_packages_feed_enabled: false })).started, ['linux']);
  assert.deepEqual([Features.LINUX_PACKAGES_FEED_ENABLED, Features.KADRATIS_FEED_ENABLED, Features.VULNERABILITY_FEED_ENABLED], [false, true, true]);
  assert.deepEqual((await writeThroughTheRoute(seeded, { linux_packages_feed_enabled: false })).started, [], 'already off: nothing more');
  assert.deepEqual((await writeThroughTheRoute(seeded, { linux_packages_feed_enabled: true })).started, ['linux']);
  assert.equal(Features.LINUX_PACKAGES_FEED_ENABLED, true);

  const catalog = await writeThroughTheRoute(seeded, { technology_catalog_sync_enabled: true });
  assert.equal(Features.TECHNOLOGY_CATALOG_SYNC_ENABLED, true);
  assert.equal(new ConfigController().getPublicConfig().features.technologyCatalogSync, true);
  assert.deepEqual(catalog.started, ['technology-catalog'], 'the catalog reads at once too');

  const entries = await auditEntries(seeded);
  assert.deepEqual(entries.map((e: any) => [e.action, e.before_json, e.after_json]), [
    ['create', null, { vulnerability_feed_enabled: false, technology_catalog_sync_enabled: false }],
    ['update', { vulnerability_feed_enabled: false }, { vulnerability_feed_enabled: true }],
    ['update', { cve_list_feed_enabled: null }, { cve_list_feed_enabled: false }],
    ['update', { kadratis_feed_enabled: null }, { kadratis_feed_enabled: false }],
    ['update', { kadratis_feed_enabled: false }, { kadratis_feed_enabled: true }],
    ['update', { linux_packages_feed_enabled: null }, { linux_packages_feed_enabled: false }],
    ['update', { linux_packages_feed_enabled: false }, { linux_packages_feed_enabled: true }],
    ['update', { technology_catalog_sync_enabled: false }, { technology_catalog_sync_enabled: true }],
  ], 'one entry per change; nothing for a write that changes nothing');
}

async function testTheFileIsMaster(seeded: Seeded) {
  await clearSettings();
  const previous = process.env.VULNERABILITY_FEED_ENABLED;
  process.env.VULNERABILITY_FEED_ENABLED = 'false';
  try {
    const locked = await refusal(writeThroughTheRoute(seeded, { vulnerability_feed_enabled: true }));
    assert.deepEqual([locked.code, locked.setting], ['installation_setting_locked', 'vulnerability_feed_enabled']);
    const { controller } = controllerOf();
    const runner = await begin(seeded.tenantId);
    try {
      const state = await controller.getFeeds({ manager: runner.manager } as any);
      assert.deepEqual(state.settings.vulnerability_feed_enabled, { value: false, default: Features.SINGLE_TENANT ? false : true, source: 'file', locked: true, file_unreadable: false });
    } finally {
      await finish(runner, 'rollback');
    }
  } finally {
    if (previous === undefined) delete process.env.VULNERABILITY_FEED_ENABLED;
    else process.env.VULNERABILITY_FEED_ENABLED = previous;
  }
}

// ---- The NVD key -------------------------------------------------------------------------------

async function testTheKey(seeded: Seeded) {
  await clearSettings();
  if (!new AiSecretCipherService().canEncrypt()) {
    const refused = await refusal(writeThroughTheRoute(seeded, { nvd_api_key: KEY }));
    assert.equal(refused.code, 'settings_encryption_unavailable', 'no encryption key: the key is refused');
    return;
  }
  const before = (await auditEntries(seeded)).length;
  logged.length = 0;
  const saved = await writeThroughTheRoute(seeded, { nvd_api_key: `  ${KEY}  ` });
  assert.deepEqual(saved.state.settings.nvd_api_key, { has_value: true, stored_unreadable: false, source: 'database', locked: false, file_unreadable: false, max_length: 256 });
  await writeThroughTheRoute(seeded, { nvd_api_key: `${KEY}-2` });
  await writeThroughTheRoute(seeded, { nvd_api_key: null });
  const [row] = await dataSource.query(`SELECT nvd_api_key_encrypted FROM installation_feed_settings`);
  assert.equal(row.nvd_api_key_encrypted, null, 'cleared');
  const entries = (await auditEntries(seeded)).slice(before);
  assert.deepEqual(entries.map((e: any) => [e.action, e.before_json, e.after_json]), [
    ['create', null, { nvd_api_key_set: true }],
    ['update', { nvd_api_key_set: true }, { nvd_api_key_set: true, nvd_api_key_replaced: true }],
    ['update', { nvd_api_key_set: true }, { nvd_api_key_set: false }],
  ], 'the key as a boolean only');
  assert.doesNotMatch(JSON.stringify([saved.state, entries]), new RegExp(KEY), 'never in the answer or the audit');
  assert.doesNotMatch(logged.join('\n'), new RegExp(KEY), 'never in the log');
  // Stored encrypted: the column never holds the key in clear.
  await writeThroughTheRoute(seeded, { nvd_api_key: KEY });
  const [stored] = await dataSource.query(`SELECT nvd_api_key_encrypted FROM installation_feed_settings`);
  assert.ok(stored.nvd_api_key_encrypted && !String(stored.nvd_api_key_encrypted).includes(KEY), 'encrypted');
}

// ---- "Run now" with the feed off ---------------------------------------------------------------

async function testRunNowWithTheFeedOff() {
  const saved = Features.VULNERABILITY_FEED_ENABLED;
  const tasks = new ScheduledTasksService(
    dataSource.getRepository(ScheduledTask), dataSource.getRepository(ScheduledTaskRun), dataSource, new SchedulerRegistry(),
  );
  const feed = new NvdFeedService(dataSource, tasks, {} as any, {} as any);
  const startedAt = new Date();
  try {
    (Features as any).VULNERABILITY_FEED_ENABLED = false;
    feed.onModuleInit();
    await tasks.onApplicationBootstrap();
    await tasks.triggerTask(NVD_FEED_TASK_NAME);
    const run = await waitUntil(
      'the run of the vulnerability task to be recorded as ended',
      async () => (await dataSource.query(
        `SELECT status, summary FROM scheduled_task_runs WHERE task_name = $1 AND started_at >= $2 AND status <> 'running' ORDER BY started_at DESC LIMIT 1`,
        [NVD_FEED_TASK_NAME, startedAt],
      ))[0],
      (row) => Boolean(row),
    );
    assert.deepEqual(run, { status: 'success', summary: { ...FEED_DISABLED_SUMMARY } }, 'skipped, recorded as a success with its summary');
  } finally {
    (Features as any).VULNERABILITY_FEED_ENABLED = saved;
    await dataSource.query(`DELETE FROM scheduled_task_runs WHERE task_name = $1 AND started_at >= $2`, [NVD_FEED_TASK_NAME, startedAt]);
  }
}

/**
 * Two processes: another one stored the switch, this one's snapshot has not followed yet. The
 * handlers of both vulnerability tasks read the stored value at their head: stored off, skipped
 * although the snapshot says on; stored on, the run although the snapshot says off.
 */
async function testHandlersReadTheStoredSwitch() {
  await clearSettings();
  const saved = Features.VULNERABILITY_FEED_ENABLED;
  const { service } = controllerOf();
  const registered = new Map<string, () => Promise<unknown>>();
  const tasks = { register: (task: { name: string; handler: () => Promise<unknown> }) => { registered.set(task.name, task.handler); } };
  const feed = new NvdFeedService(dataSource, tasks as any, {} as any, {} as any, undefined, undefined, undefined, service);
  const signals = new VulnerabilitySignalsService(dataSource, tasks as any, service);
  const runs: string[] = [];
  feed.run = async () => { runs.push('feed'); return {} as any; };
  signals.run = async () => { runs.push('signals'); return {} as any; };
  feed.onModuleInit();
  signals.onModuleInit();
  try {
    await dataSource.query(`INSERT INTO installation_feed_settings (singleton, vulnerability_feed_enabled) VALUES (true, false)`);
    (Features as any).VULNERABILITY_FEED_ENABLED = true;
    assert.deepEqual(await registered.get(NVD_FEED_TASK_NAME)!(), FEED_DISABLED_SUMMARY, 'stored off: skipped, whatever the snapshot');
    assert.deepEqual(await registered.get(VULNERABILITY_SIGNALS_TASK)!(), SIGNALS_DISABLED_SUMMARY);
    assert.deepEqual(runs, [], 'no pass starts');

    await dataSource.query(`UPDATE installation_feed_settings SET vulnerability_feed_enabled = true`);
    (Features as any).VULNERABILITY_FEED_ENABLED = false;
    await registered.get(NVD_FEED_TASK_NAME)!();
    await registered.get(VULNERABILITY_SIGNALS_TASK)!();
    assert.deepEqual(runs, ['feed', 'signals'], 'stored on: the runs, whatever the snapshot');
  } finally {
    (Features as any).VULNERABILITY_FEED_ENABLED = saved;
    await clearSettings();
  }
}

/** Two writes at once that both turn the vulnerabilities on: the second sees the first's result, one first reading starts. */
async function testConcurrentWritesStartOneReading(seeded: Seeded) {
  await clearSettings();
  await writeThroughTheRoute(seeded, { vulnerability_feed_enabled: false });
  const writes = await Promise.all([
    writeThroughTheRoute(seeded, { vulnerability_feed_enabled: true }),
    writeThroughTheRoute(seeded, { vulnerability_feed_enabled: true }),
  ]);
  assert.deepEqual(writes.flatMap((write) => write.started), [NVD_FEED_TASK_NAME, VULNERABILITY_SIGNALS_TASK], 'one first reading');
  assert.deepEqual(writes.map((write) => (write.state.settings.vulnerability_feed_enabled as { value: unknown }).value), [true, true]);
}

// ---- Routes and guards ---------------------------------------------------------------------------

function testRoutesAndGuards() {
  for (const [name, path, method] of [
    ['getFeeds', 'feeds', RequestMethod.GET],
    ['getFeedsStatus', 'feeds/status', RequestMethod.GET],
    ['updateFeeds', 'feeds', RequestMethod.PATCH],
    ['testNvdKey', 'feeds/test-nvd-key', RequestMethod.POST],
  ] as const) {
    const route = (InstallationSettingsController.prototype as any)[name];
    assert.deepEqual([Reflect.getMetadata(PATH_METADATA, route), Reflect.getMetadata(METHOD_METADATA, route)], [path, method], name);
  }
  const classGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, InstallationSettingsController) ?? [];
  assert.deepEqual(classGuards, [JwtAuthGuard, InstallationAdminGuard], 'signed in, the operator of the installation only');
}

async function each(tests: Array<[string, () => Promise<void> | void]>) {
  const failures: string[] = [];
  for (const [name, test] of tests) {
    try {
      await test();
      console.log(`ok - ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`not ok - ${name}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    }
    for (const runner of begun.splice(0)) await finish(runner, 'rollback').catch(() => undefined);
  }
  assert.deepEqual(failures, [], 'every test passes');
}

async function run() {
  assertThrowawayDatabase(SPEC);
  const previous = new Map(ENV_NAMES.map((name) => [name, process.env[name]] as const));
  for (const name of ENV_NAMES) delete process.env[name];
  const savedFeatures = {
    VULNERABILITY_FEED_ENABLED: Features.VULNERABILITY_FEED_ENABLED,
    CVE_LIST_FEED_ENABLED: Features.CVE_LIST_FEED_ENABLED,
    KADRATIS_FEED_ENABLED: Features.KADRATIS_FEED_ENABLED,
    LINUX_PACKAGES_FEED_ENABLED: Features.LINUX_PACKAGES_FEED_ENABLED,
    TECHNOLOGY_CATALOG_SYNC_ENABLED: Features.TECHNOLOGY_CATALOG_SYNC_ENABLED,
  };
  Logger.overrideLogger(captureLogger);
  await dataSource.initialize();
  let seeded: Seeded | null = null;
  let original: Record<string, unknown> | null = null;
  try {
    await assertThrowawayConnection(dataSource, SPEC);
    [original] = await dataSource.query(`SELECT * FROM installation_feed_settings`);
    seeded = await seed();
    const s = seeded;
    await each([
      ['the migration', testMigration],
      ['a switch holds at once, the first reading starts', () => testSwitchesHoldAtOnce(s)],
      ['the file is master', () => testTheFileIsMaster(s)],
      ['the NVD key', () => testTheKey(s)],
      ['"Run now" with the feed off', testRunNowWithTheFeedOff],
      ['the task handlers read the stored switch', testHandlersReadTheStoredSwitch],
      ['two writes at once start one first reading', () => testConcurrentWritesStartOneReading(s)],
      ['the routes and their guards', testRoutesAndGuards],
    ]);
  } finally {
    await clearSettings().catch(() => undefined);
    if (original) {
      const columns = Object.keys(original);
      await dataSource.query(
        `INSERT INTO installation_feed_settings (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
        columns.map((column) => original![column]),
      );
    }
    if (seeded) await remove(seeded);
    await dataSource.destroy();
    Object.assign(Features as any, savedFeatures);
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  console.log(`${SPEC}: ok`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
