import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import dataSource from '../../data-source';
import { ensureCapexDimensions } from '../../analytics/capex-dimensions.seed';
import { ensureRecommendedDimensions } from '../../analytics/recommended-dimensions.seed';
import { accessTokenVerifyKey } from '../../auth/jwt-key';
import { waitForBackgroundWork } from '../../common/background-work';
import { allocateItemNumbers } from '../../common/item-number.service';
import { TENANT_SCOPED_TABLES } from '../../common/tenant-isolation.inventory';
import { Features } from '../../config/features';
import {
  ActivatedTenant,
  addRealUser,
  buildServices,
  cleanupTenants,
  countDifferences,
  countTenantRows,
  createActivatedTenant,
  inTenant,
  loadDemoSet,
  refusal,
  runSpecs,
  Services,
} from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { ensureStartingPortfolioClassification } from '../../portfolio/starting-classification.seed';
import {
  DEMO_LOAD_EMPTY_TABLES,
  DEMO_SCRIPT_RELATIVE_PATH,
  DemoDataService,
  countTenantContent,
  demoLoadTimeoutMs,
  findDemoScript,
  findTenantContent,
  readDemoLoaderConfig,
  readDemoState,
} from '../demo-data.service';

// DemoDataService against a real database (non-superuser role, RLS), with the real tenant reset
// and a double of the loader process: the state machine in tenants.metadata.demo (claims, double
// click, global cap, run ownership), the loader's process (arguments, minimal environment, the
// token only there and never logged), the automatic reset after a failure once the process has
// ended, the time limit, the stop of the API, the reconciliation of a load or a reset left by a
// stopped API process (and a live one left alone), the refusals, and the manual reset.

/** A loader process double, driven by the spec. */
class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid = 4242;
  readonly signals: string[] = [];
  done = false;
  /** Set when `close` is emitted: the process has exited and its output streams are closed. */
  closed = false;

  kill(signal: string) {
    this.signals.push(signal);
    this.finish(null, signal);
    return true;
  }

  finish(code: number | null, signal: string | null = null) {
    if (this.done) return;
    this.done = true;
    this.stdout.end();
    this.stderr.end();
    // As a real process: `exit` first, `close` once its output streams have closed.
    setTimeout(() => this.emit('exit', code, signal), 20);
    setTimeout(() => {
      this.closed = true;
      this.emit('close', code, signal);
    }, 250);
  }
}

type SpawnCall = { command: string; args: string[]; options: any; child: FakeChild };

type Harness = {
  service: DemoDataService;
  /** Ends every loader double still running and waits for the runs (a failed check leaves none behind). */
  finishAll: () => Promise<void>;
  spawns: SpawnCall[];
  logs: string[];
  /** Each reset: the status stored at that moment, and whether the last loader had closed. */
  resetCalls: Array<{ tenantId: string; actorId: string | null; status: string; childClosed: boolean | null }>;
  /** The reset e-mails asked for (NotificationsService double). */
  emails: Array<{ tenantId: string; actorId: string }>;
};

/** The service on the spec database, its loader spawned as a double, its log recorded. */
function harness(svc: Services, opts: { stripeConfigured?: boolean; failReset?: boolean; holdRowMs?: number } = {}): Harness {
  const spawns: SpawnCall[] = [];
  const logs: string[] = [];
  const resetCalls: Harness['resetCalls'] = [];
  const emails: Harness['emails'] = [];
  const realReset = svc.reset;
  const reset = {
    async reset(tenantId: string, actorId: string | null) {
      const [row] = await dataSource.query(`SELECT metadata->'demo'->>'status' AS status FROM tenants WHERE id = $1`, [tenantId]);
      const last = spawns.filter((call) => call.child).at(-1);
      resetCalls.push({ tenantId, actorId, status: row?.status, childClosed: last ? last.child.closed : null });
      if (opts.failReset) throw new Error('injected reset failure');
      if (opts.holdRowMs) {
        // A slow reset: the tenant row stays locked a while, as the reset's transaction does.
        await dataSource.transaction(async (manager) => {
          await manager.query(`SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE`, [tenantId]);
          await new Promise((resolve) => setTimeout(resolve, opts.holdRowMs));
        });
      }
      return realReset.reset(tenantId, actorId);
    },
  };
  const service = new DemoDataService(
    dataSource,
    reset as any,
    svc.baseline,
    svc.auth,
    { isConfigured: () => !!opts.stripeConfigured } as any,
    { async notifyWorkspaceReset(params: { tenantId: string; actorId: string }) { emails.push({ tenantId: params.tenantId, actorId: params.actorId }); } } as any,
  );
  service.config.scriptPath = __filename;
  service.config.apiUrl = 'http://127.0.0.1:65530';
  service.config.spawn = ((command: string, args: string[], options: any) => {
    const child = new FakeChild();
    spawns.push({ command, args, options, child });
    return child;
  }) as any;
  const record = (level: string) => (message: unknown) => { logs.push(`${level} ${String(message)}`); };
  (service as any).logger = { log: record('log'), warn: record('warn'), error: record('error') };
  const finishAll = async () => {
    for (const call of spawns) call.child.finish(0);
    await waitForBackgroundWork(Date.now() + 60_000);
  };
  return { service, spawns, logs, resetCalls, emails, finishAll };
}

const hostOf = (tenant: ActivatedTenant) => `${tenant.slug}.lvh.me`;

async function demoOf(tenantId: string) {
  const [row] = await dataSource.query(`SELECT metadata->'demo' AS demo FROM tenants WHERE id = $1`, [tenantId]);
  return readDemoState(row?.demo);
}

async function setDemo(tenantId: string, demo: Record<string, unknown>) {
  await dataSource.query(
    `UPDATE tenants SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('demo', $2::jsonb) WHERE id = $1`,
    [tenantId, JSON.stringify(demo)],
  );
}

async function settle() {
  const left = await waitForBackgroundWork(Date.now() + 60_000);
  assert.equal(left, 0, 'the background work of the loads ended');
}

async function waitFor<T>(label: string, read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 10_000): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > until) assert.fail(`${label}: still ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function codeOf(error: any): string | undefined {
  return error?.getResponse?.()?.code;
}

// The loader runs as `node <script> --server-mode` without a shell, with PATH, NODE_ENV and its
// six inputs only; the token is a valid access token of the administrator, never in the
// arguments, never in the log (not even when the loader prints it). Steps reach the state; exit
// 0 makes the status `loaded`.
async function testLoadRunsTheLoader() {
  const svc = buildServices();
  const h = harness(svc);
  let t: ActivatedTenant | undefined;
  const savedNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env.KANAP_SPEC_SECRET = 'must-not-reach-the-loader';
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-ok', orgName: 'Loader Org', signup: true });
    assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t!.tenantId)), [], 'an activated tenant is in its starting state');

    const state = await h.service.load({ tenantId: t.tenantId, actorId: t.ownerId, host: `${hostOf(t).toUpperCase()}:8080` });
    assert.equal(state.status, 'loading');
    assert.equal(state.loaded_by, t.ownerId);
    assert.ok(!('run_id' in state), 'the run id stays internal');
    assert.equal(h.spawns.length, 1);
    const [call] = h.spawns;
    assert.equal(call.command, process.execPath);
    assert.deepEqual(call.args, [__filename, '--server-mode']);
    assert.equal(call.options.shell, false);
    assert.deepEqual(call.options.stdio, ['ignore', 'pipe', 'pipe']);
    const env = call.options.env as Record<string, string>;
    assert.deepEqual(Object.keys(env).sort(), [
      'KANAP_DEMO_API_URL', 'KANAP_DEMO_HOST', 'KANAP_DEMO_LANGUAGE', 'KANAP_DEMO_STARTING_COMPANY', 'KANAP_DEMO_TOKEN', 'KANAP_DEMO_YEAR',
      'NODE_ENV', 'PATH',
    ]);
    assert.equal(env.PATH, process.env.PATH);
    assert.equal(env.NODE_ENV, 'production');
    assert.equal(env.KANAP_DEMO_API_URL, 'http://127.0.0.1:65530');
    assert.equal(env.KANAP_DEMO_HOST, hostOf(t), 'the host without port, lower case');
    assert.equal(env.KANAP_DEMO_STARTING_COMPANY, 'Loader Org');
    assert.equal(env.KANAP_DEMO_YEAR, String(new Date().getFullYear()));
    assert.equal(env.KANAP_DEMO_LANGUAGE, 'en', "the tenant's seed language");
    const token = env.KANAP_DEMO_TOKEN;
    const payload = jwt.verify(token, accessTokenVerifyKey()) as Record<string, any>;
    assert.equal(payload.sub, t.ownerId);
    assert.equal(payload.tenant_id, t.tenantId);
    assert.equal(payload.purpose, 'access');
    assert.ok(!call.args.some((arg) => arg.includes(token)), 'the token is not an argument');

    call.child.stdout.write('KANAP_DEMO_STEP settings\n');
    await waitFor('step', () => demoOf(t!.tenantId), (demo) => demo.step === 'settings');
    call.child.stdout.write('KANAP_DEMO_STEP companies\nnot a step line\n');
    call.child.stderr.write(`[INFO] Importing 01-companies.csv\n[INFO] Authorization: Bearer ${token}\n`);
    await waitFor('step', () => demoOf(t!.tenantId), (demo) => demo.step === 'companies');
    assert.equal((await h.service.getStatus(t.tenantId)).status, 'loading');

    call.child.finish(0);
    await settle();
    const loaded = await demoOf(t.tenantId);
    assert.equal(loaded.status, 'loaded');
    assert.ok(loaded.loaded_at);
    assert.equal(loaded.step, null);
    assert.equal(loaded.error_code, null);
    assert.equal(h.resetCalls.length, 0, 'no reset after a successful load');
    assert.ok(h.logs.some((line) => /Sample data loaded into tenant/.test(line)));
    assert.ok(h.logs.every((line) => !line.includes(token)), 'the token is never logged');
  } finally {
    await h.finishAll();
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
    delete process.env.KANAP_SPEC_SECRET;
    await cleanupTenants([t?.tenantId]);
  }
}

// A load that fails half-way: once the process has exited, the status is `resetting`, the
// tenant is reset (the rows the load wrote are gone), then `failed` with a readable code. The
// last output lines go to the server log, the token masked.
async function testFailedLoadIsReset() {
  const svc = buildServices();
  const h = harness(svc);
  let t: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-fail', orgName: 'Failing Org', signup: true });
    const initial = await countTenantRows(t.tenantId);
    await h.service.load({ tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) });
    const [call] = h.spawns;
    const token = call.options.env.KANAP_DEMO_TOKEN as string;

    // The rows the loader wrote before it failed.
    await loadDemoSet(t.tenantId);
    assert.ok(countDifferences(initial, await countTenantRows(t.tenantId)).length > 10);
    call.child.stdout.write('KANAP_DEMO_STEP contracts\n');
    call.child.stderr.write(`[ERR]  POST /contracts/import failed (500)\nleaked ${token}\n`);
    call.child.finish(1);
    await settle();

    assert.equal(h.resetCalls.length, 1);
    assert.deepEqual(h.resetCalls[0], { tenantId: t.tenantId, actorId: t.ownerId, status: 'resetting', childClosed: true });
    const failed = await demoOf(t.tenantId);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error_code, 'load_failed');
    assert.ok(failed.failed_at);
    assert.equal(failed.heartbeat_at, null);
    assert.deepEqual(countDifferences(initial, await countTenantRows(t.tenantId), ['audit_log']), [], 'back to the starting state');

    const report = h.logs.find((line) => /load of tenant .* failed \(load_failed, exit code 1\)/.test(line));
    assert.ok(report, 'the failure is logged');
    assert.match(report!, /POST \/contracts\/import failed \(500\)/);
    assert.match(report!, /leaked \[token\]/);
    assert.ok(h.logs.every((line) => !line.includes(token)), 'the token is never logged');

    // A failed load can be loaded again.
    await h.service.load({ tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) });
    assert.equal(h.spawns.length, 2);
    h.spawns[1].child.finish(0);
    await settle();
    assert.equal((await demoOf(t.tenantId)).status, 'loaded');
  } finally {
    await h.finishAll();
    await cleanupTenants([t?.tenantId]);
  }
}

// Two clicks at once: one claim, one loader; the other click is refused. A load is refused while
// one runs and once loaded.
async function testDoubleClick() {
  const svc = buildServices();
  const h = harness(svc);
  let t: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-dbl', orgName: 'Double Org' });
    const params = { tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) };
    const outcomes = await Promise.allSettled([h.service.load(params), h.service.load(params), h.service.load(params)]);
    assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1, 'one claim');
    for (const outcome of outcomes.filter((o): o is PromiseRejectedResult => o.status === 'rejected')) {
      assert.ok(outcome.reason instanceof ConflictException, String(outcome.reason));
      assert.equal(codeOf(outcome.reason), 'demo_status_conflict');
    }
    assert.equal(h.spawns.length, 1, 'one loader');

    const running = await refusal(() => h.service.load(params));
    assert.equal(codeOf(running), 'demo_status_conflict');
    h.spawns[0].child.finish(0);
    await settle();
    const loaded = await refusal(() => h.service.load(params));
    assert.ok(loaded instanceof ConflictException);
    assert.equal((loaded.getResponse() as any).status, 'loaded');
    assert.equal(h.spawns.length, 1);
  } finally {
    await h.finishAll();
    await cleanupTenants([t?.tenantId]);
  }
}

// The global cap counts the live loads of every tenant: a third load waits for a free slot; a
// load whose heartbeat is stale does not count; two tenants racing for the last slot get one.
async function testGlobalCap() {
  const svc = buildServices();
  const h = harness(svc);
  const tenants: ActivatedTenant[] = [];
  try {
    for (const tag of ['cap-a', 'cap-b', 'cap-c', 'cap-d', 'cap-e']) {
      tenants.push(await createActivatedTenant(svc, { tag: `dd-${tag}`, orgName: `Cap ${tag}` }));
    }
    const [a, b, c, d, e] = tenants;
    const params = (t: ActivatedTenant) => ({ tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) });
    assert.equal(h.service.config.maxConcurrent, 2, 'two loads at once by default');

    // A dead load elsewhere (stale heartbeat) does not hold a slot.
    await setDemo(d.tenantId, { status: 'loading', run_id: randomUUID(), heartbeat_at: minutesAgo(30) });
    await h.service.load(params(a));
    await h.service.load(params(b));
    const full = await refusal(() => h.service.load(params(c)));
    assert.ok(full instanceof ConflictException);
    assert.equal(codeOf(full), 'demo_load_capacity');
    assert.equal((await demoOf(c.tenantId)).status, 'idle', 'the refused tenant is left as it was');

    h.spawns[0].child.finish(0);
    await waitFor('a loaded', () => demoOf(a.tenantId), (demo) => demo.status === 'loaded');
    await h.service.load(params(c));
    assert.equal(h.spawns.length, 3);
    h.spawns[1].child.finish(0);
    h.spawns[2].child.finish(0);
    await settle();

    // One slot, two tenants claim it at once: one wins.
    h.service.config.maxConcurrent = 1;
    await setDemo(d.tenantId, { status: 'idle', run_id: null, heartbeat_at: null });
    const both = await Promise.allSettled([h.service.load(params(d)), h.service.load(params(e))]);
    assert.equal(both.filter((o) => o.status === 'fulfilled').length, 1, 'one of two claims for the last slot');
    const lost = both.find((o): o is PromiseRejectedResult => o.status === 'rejected')!;
    assert.equal(codeOf(lost.reason), 'demo_load_capacity');
    for (const call of h.spawns) call.child.finish(0);
    await settle();
  } finally {
    await h.finishAll();
    await cleanupTenants(tenants.map((t) => t.tenantId));
  }
}

// A load whose heartbeat is stale was left by a stopped API process: getStatus takes it over,
// resets the tenant, and ends `failed` / load_interrupted. A load with a fresh heartbeat (another
// API process runs it) is never touched. A reset left half-way is done again: `failed` after a
// failed load, `idle` after a reset an administrator asked for. The start-up pass does the same.
async function testReconciliation() {
  const svc = buildServices();
  const h = harness(svc);
  const tenants: ActivatedTenant[] = [];
  try {
    const dead = await createActivatedTenant(svc, { tag: 'dd-dead', orgName: 'Dead Org' });
    const live = await createActivatedTenant(svc, { tag: 'dd-live', orgName: 'Live Org' });
    const manual = await createActivatedTenant(svc, { tag: 'dd-man', orgName: 'Manual Org' });
    const auto = await createActivatedTenant(svc, { tag: 'dd-auto', orgName: 'Auto Org' });
    const boot = await createActivatedTenant(svc, { tag: 'dd-boot', orgName: 'Boot Org' });
    tenants.push(dead, live, manual, auto, boot);
    const initial = new Map<string, Record<string, number>>();
    for (const t of tenants) {
      initial.set(t.tenantId, await countTenantRows(t.tenantId));
      await loadDemoSet(t.tenantId);
    }

    await setDemo(dead.tenantId, { status: 'loading', run_id: randomUUID(), heartbeat_at: minutesAgo(3), loaded_by: dead.ownerId, dismissed_at: '2026-10-01T00:00:00.000Z' });
    await setDemo(live.tenantId, { status: 'loading', run_id: randomUUID(), heartbeat_at: new Date(Date.now() - 10_000).toISOString(), loaded_by: live.ownerId });
    await setDemo(manual.tenantId, { status: 'resetting', run_id: randomUUID(), heartbeat_at: minutesAgo(5), error_code: null, reset_by: manual.ownerId });
    await setDemo(auto.tenantId, { status: 'resetting', run_id: randomUUID(), heartbeat_at: minutesAgo(5), error_code: 'load_timeout' });

    const taken = await h.service.getStatus(dead.tenantId);
    assert.equal(taken.status, 'resetting', 'getStatus takes the dead load over');
    assert.equal(taken.error_code, 'load_interrupted');
    const again = await h.service.getStatus(dead.tenantId);
    assert.equal(again.status, 'resetting');
    assert.equal((await h.service.getStatus(live.tenantId)).status, 'loading', 'a live load is left alone');
    await h.service.getStatus(manual.tenantId);
    await h.service.getStatus(auto.tenantId);
    await settle();

    assert.equal(h.resetCalls.filter((call) => call.tenantId === dead.tenantId).length, 1, 'one reset for two reads');
    const deadState = await demoOf(dead.tenantId);
    assert.equal(deadState.status, 'failed');
    assert.equal(deadState.error_code, 'load_interrupted');
    assert.equal(deadState.dismissed_at, '2026-10-01T00:00:00.000Z', 'the banner choice is kept');
    assert.equal(h.resetCalls.find((call) => call.tenantId === dead.tenantId)!.actorId, dead.ownerId);
    assert.equal((await demoOf(manual.tenantId)).status, 'idle');
    // The reset an administrator asked for is finished for them, and e-mailed; the reset after a
    // failed load is not.
    assert.equal(h.resetCalls.find((call) => call.tenantId === manual.tenantId)!.actorId, manual.ownerId);
    assert.deepEqual(h.emails, [{ tenantId: manual.tenantId, actorId: manual.ownerId }]);
    const autoState = await demoOf(auto.tenantId);
    assert.equal(autoState.status, 'failed');
    assert.equal(autoState.error_code, 'load_timeout');
    for (const t of [dead, manual, auto]) {
      assert.deepEqual(countDifferences(initial.get(t.tenantId)!, await countTenantRows(t.tenantId), ['audit_log']), [], `${t.slug} reset`);
    }
    const liveState = await demoOf(live.tenantId);
    assert.equal(liveState.status, 'loading');
    assert.ok(countDifferences(initial.get(live.tenantId)!, await countTenantRows(live.tenantId)).length > 10, 'the live load keeps its rows');
    assert.ok(!h.resetCalls.some((call) => call.tenantId === live.tenantId));

    // The start-up pass: the stale one is taken over, the live one is not.
    await setDemo(boot.tenantId, { status: 'loading', run_id: randomUUID(), heartbeat_at: minutesAgo(10) });
    await h.service.reconcileOnStartup();
    await settle();
    assert.equal((await demoOf(boot.tenantId)).status, 'failed');
    assert.deepEqual(countDifferences(initial.get(boot.tenantId)!, await countTenantRows(boot.tenantId), ['audit_log']), []);
    assert.equal((await demoOf(live.tenantId)).status, 'loading', 'still left alone at start-up');
  } finally {
    h.service.stop();
    await h.finishAll();
    await cleanupTenants(tenants.map((t) => t.tenantId));
  }
}

// The time limit: the loader is killed, then the tenant is reset and the load is `failed` /
// load_timeout. A stop of the API kills the loader and leaves `loading` for the next start.
async function testTimeoutAndStop() {
  const svc = buildServices();
  const h = harness(svc);
  let t: ActivatedTenant | undefined;
  let s: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-slow', orgName: 'Slow Org' });
    const initial = await countTenantRows(t.tenantId);
    h.service.config.timeoutMs = 300;
    await h.service.load({ tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) });
    await settle();
    assert.deepEqual(h.spawns[0].child.signals, ['SIGKILL']);
    const timedOut = await demoOf(t.tenantId);
    assert.equal(timedOut.status, 'failed');
    assert.equal(timedOut.error_code, 'load_timeout');
    assert.deepEqual(h.resetCalls.map((call) => [call.status, call.childClosed]), [['resetting', true]]);
    assert.deepEqual(countDifferences(initial, await countTenantRows(t.tenantId), ['audit_log']), []);

    h.service.config.timeoutMs = 60_000;
    s = await createActivatedTenant(svc, { tag: 'dd-stop', orgName: 'Stop Org' });
    await h.service.load({ tenantId: s.tenantId, actorId: s.ownerId, host: hostOf(s) });
    h.service.stop();
    await settle();
    assert.deepEqual(h.spawns[1].child.signals, ['SIGKILL']);
    assert.equal((await demoOf(s.tenantId)).status, 'loading', 'left for the next start');
    assert.equal(h.resetCalls.length, 1, 'no reset while the API stops');
    const stopped = await refusal(() => h.service.load({ tenantId: t!.tenantId, actorId: t!.ownerId, host: hostOf(t!) }));
    assert.equal(codeOf(stopped), 'demo_data_unavailable');
  } finally {
    await h.finishAll();
    await cleanupTenants([t?.tenantId, s?.tenantId]);
  }
}

// The refusals, each with nothing written and no loader started: single-tenant installation,
// system tenant, frozen subscription and expired trial (the reset stays allowed), a user who is
// not an administrator of the tenant, a host of another tenant, a workspace with data, a reset
// with nothing to reset.
async function testRefusals() {
  const svc = buildServices();
  const h = harness(svc, { stripeConfigured: true });
  const tenants: ActivatedTenant[] = [];
  try {
    const t = await createActivatedTenant(svc, { tag: 'dd-ref', orgName: 'Refusal Org' });
    const other = await createActivatedTenant(svc, { tag: 'dd-oth', orgName: 'Other Org' });
    tenants.push(t, other);
    const params = { tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) };

    // Every main business table is in the list's reach, and the list is made of tenant tables.
    for (const table of DEMO_LOAD_EMPTY_TABLES) assert.ok((TENANT_SCOPED_TABLES as readonly string[]).includes(table), table);

    const saved = Features.SINGLE_TENANT;
    (Features as any).SINGLE_TENANT = true;
    try {
      for (const call of [() => h.service.load(params), () => h.service.getStatus(t.tenantId), () => h.service.reset(params)]) {
        assert.ok((await refusal(call)) instanceof NotFoundException);
      }
      await h.service.reconcileOnStartup();
    } finally {
      (Features as any).SINGLE_TENANT = saved;
    }

    const member = await addRealUser(svc, t.tenantId);
    for (const actorId of [member, other.ownerId, randomUUID(), 'not-a-uuid']) {
      const error = await refusal(() => h.service.load({ ...params, actorId }));
      assert.ok(error instanceof ForbiddenException, String(error));
      assert.equal(codeOf(error), 'administrator_required');
    }
    await inTenant(t.tenantId, (m) => m.query(`UPDATE users SET status = 'disabled' WHERE id = $1`, [t.ownerId]));
    assert.equal(codeOf(await refusal(() => h.service.load(params))), 'administrator_required', 'a disabled administrator');
    await inTenant(t.tenantId, (m) => m.query(`UPDATE users SET status = 'enabled' WHERE id = $1`, [t.ownerId]));

    for (const host of [hostOf(other), 'lvh.me', `${t.slug}.example.com`, '', 'a b.lvh.me', `${t.slug}.lvh.me/x`]) {
      const error = await refusal(() => h.service.load({ ...params, host }));
      assert.ok(error instanceof BadRequestException, `${host}: ${String(error)}`);
      assert.equal(codeOf(error), 'host_mismatch');
    }

    await inTenant(t.tenantId, (m) => m.query(`UPDATE subscriptions SET trial_end = now() - interval '1 day' WHERE tenant_id = $1`, [t.tenantId]));
    const expired = await refusal(() => h.service.load(params));
    assert.ok(expired instanceof ForbiddenException);
    assert.equal(codeOf(expired), 'TRIAL_EXPIRED');
    await inTenant(t.tenantId, (m) => m.query(
      `UPDATE subscriptions SET status = 'past_due', current_period_end = now() - interval '90 days' WHERE tenant_id = $1`, [t.tenantId]));
    const frozen = await refusal(() => h.service.load(params));
    assert.equal(codeOf(frozen), 'SUBSCRIPTION_FROZEN');

    // Frozen: the reset of a load stays allowed.
    await setDemo(t.tenantId, { status: 'failed', run_id: randomUUID(), error_code: 'load_failed' });
    assert.equal((await h.service.reset(params)).status, 'idle');
    await inTenant(t.tenantId, (m) => m.query(
      `UPDATE subscriptions SET status = 'trialing', trial_end = now() + interval '10 days' WHERE tenant_id = $1`, [t.tenantId]));

    // A workspace with data of its own, or with configuration a failed load's reset would erase:
    // each case alone is refused and named, then removed.
    const defaultChart = `(SELECT c.id FROM chart_of_accounts c JOIN coa_templates tpl ON tpl.template_code = c.code
                            AND tpl.is_global AND tpl.loaded_by_default WHERE c.tenant_id = $1)`;
    const cases: Array<[string[], string, string]> = [
      [['suppliers'], `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Real supplier')`,
        `DELETE FROM suppliers WHERE tenant_id = $1`],
      [['companies'], `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Second company', 'FR', 'Lyon')`,
        `DELETE FROM companies WHERE tenant_id = $1 AND name = 'Second company'`],
      [['documents'], `INSERT INTO documents (tenant_id, item_number, title, content_markdown, library_id)
                       SELECT $1, 9001, 'Real document', '', id FROM document_libraries WHERE tenant_id = $1 AND slug = 'documents'`,
        `DELETE FROM documents WHERE tenant_id = $1 AND title = 'Real document'`],
      [['chart_of_accounts'], `INSERT INTO chart_of_accounts (tenant_id, code, name, scope) VALUES ($1, 'OWN', 'Own chart', 'GLOBAL')`,
        `DELETE FROM chart_of_accounts WHERE tenant_id = $1 AND code = 'OWN'`],
      [['accounts'], `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name) SELECT $1, ${defaultChart}, 987654, 'Own account'`,
        `DELETE FROM accounts WHERE tenant_id = $1 AND account_number = 987654`],
      [['working_day_profiles'], `INSERT INTO working_day_profiles (tenant_id, code, name, days_by_year) VALUES ($1, 'SITE', 'Site calendar', '{}'::jsonb)`,
        `DELETE FROM working_day_profiles WHERE tenant_id = $1 AND code = 'SITE'`],
      // A dimension value of the administrator's own (the seeded values of the CAPEX dimensions do not count).
      [['analytics_categories'], `INSERT INTO analytics_categories (tenant_id, axis_id, name)
                                  SELECT $1, id, 'Own value' FROM analytics_axes WHERE tenant_id = $1 AND code = 'cost_pool'`,
        `DELETE FROM analytics_categories WHERE tenant_id = $1 AND name = 'Own value'`],
      [['analytics_categories'], `INSERT INTO analytics_categories (tenant_id, axis_id, name)
                                  SELECT $1, id, 'Critical' FROM analytics_axes WHERE tenant_id = $1 AND code = 'priority'`,
        `DELETE FROM analytics_categories WHERE tenant_id = $1 AND name = 'Critical'`],
      [['portfolio_sources'], `INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Own source')`,
        `DELETE FROM portfolio_sources WHERE tenant_id = $1`],
      [['portfolio_categories', 'portfolio_streams'], `WITH c AS (INSERT INTO portfolio_categories (tenant_id, name) VALUES ($1, 'Own category') RETURNING id)
                       INSERT INTO portfolio_streams (tenant_id, category_id, name) SELECT $1, id, 'Own stream' FROM c`,
        `DELETE FROM portfolio_streams WHERE tenant_id = $1; DELETE FROM portfolio_categories WHERE tenant_id = $1`],
      [['ai_adapter_configs'], `INSERT INTO ai_adapter_configs (tenant_id, provider_kind, provider_key, implementation, environment)
                                VALUES ($1, 'monitoring', 'prtg', 'prtg', 'production')`,
        `DELETE FROM ai_adapter_configs WHERE tenant_id = $1`],
      [['ai_agent_definitions'], `INSERT INTO ai_agent_definitions (tenant_id, agent_key, name, agent_type, status, environment, max_autonomy_level, default_approval_requirement)
                                  VALUES ($1, 'triage', 'Triage', 'helpdesk', 'draft', 'production', 'A0', 'human')`,
        `DELETE FROM ai_agent_definitions WHERE tenant_id = $1`],
    ];
    // Every workspace starts with the 30 values of the four recommended dimensions (lot D): they leave it loadable.
    const [seeded] = await inTenant(t.tenantId, (m) => m.query(`SELECT count(*)::int AS n FROM analytics_categories WHERE tenant_id = $1`, [t.tenantId]));
    assert.equal(seeded.n, 30, 'the values of the recommended dimensions');
    assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t.tenantId)), [], 'the seeded values: still loadable');
    // So do the starting sources and categories of the portfolio, in any seed language.
    await inTenant(t.tenantId, (m) => ensureStartingPortfolioClassification(m, t.tenantId, 'fr'));
    const [classified] = await inTenant(t.tenantId, (m) => m.query(
      `SELECT (SELECT count(*) FROM portfolio_sources WHERE tenant_id = $1)::int AS sources,
              (SELECT count(*) FROM portfolio_categories WHERE tenant_id = $1)::int AS categories`, [t.tenantId]));
    assert.deepEqual(classified, { sources: 6, categories: 10 }, 'English and French starting values');
    assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t.tenantId)), [], 'the starting classification: still loadable');
    // An older workspace also holds the 13 values of the three CAPEX dimensions (lot C1), and an
    // administrator may have added the optional pack in French: still loadable.
    await inTenant(t.tenantId, async (m) => {
      await ensureCapexDimensions(m, t.tenantId);
      await ensureRecommendedDimensions(m, t.tenantId, 'fr', ['recurrence']);
    });
    assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t.tenantId)), [], 'the CAPEX values and the pack: still loadable');
    await inTenant(t.tenantId, async (m) => {
      await m.query(
        `DELETE FROM analytics_categories c USING analytics_axes a
          WHERE c.tenant_id = $1 AND a.id = c.axis_id AND a.code IN ('ppe_type', 'investment_type', 'recurrence')`,
        [t.tenantId],
      );
      await m.query(`DELETE FROM analytics_axes WHERE tenant_id = $1 AND code IN ('ppe_type', 'investment_type', 'recurrence')`, [t.tenantId]);
    });
    // The recommended priority has the CAPEX priority's English values already: nothing was added to it.
    const [after] = await inTenant(t.tenantId, (m) => m.query(`SELECT count(*)::int AS n FROM analytics_categories WHERE tenant_id = $1`, [t.tenantId]));
    assert.equal(after.n, 30, 'back to the recommended values');
    // A document bound to a record belongs to that record (its page creates the document the
    // first time it opens). Alone, it does not block. Beside a document of the Documents
    // library, only that one is counted.
    await inTenant(t.tenantId, async (m) => {
      const [bound] = await m.query(
        `INSERT INTO documents (tenant_id, item_number, title, content_markdown, library_id)
         SELECT $1, 9002, 'Bound document', '', id FROM document_libraries WHERE tenant_id = $1 AND slug = 'documents'
         RETURNING id`,
        [t.tenantId],
      );
      await m.query(
        `INSERT INTO integrated_document_bindings
           (tenant_id, source_entity_type, source_entity_id, slot_key, document_id)
         VALUES ($1, 'applications', gen_random_uuid(), 'overview', $2)`,
        [t.tenantId, bound.id],
      );
    });
    assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t.tenantId)), [], 'a bound document alone does not block');
    await inTenant(t.tenantId, (m) => m.query(
      `INSERT INTO documents (tenant_id, item_number, title, content_markdown, library_id)
       SELECT $1, 9001, 'Real document', '', id FROM document_libraries WHERE tenant_id = $1 AND slug = 'documents'`,
      [t.tenantId],
    ));
    const withBoth = await inTenant(t.tenantId, (m) => countTenantContent(m, t.tenantId));
    assert.deepEqual(
      withBoth.map((row) => `${row.table}:${row.count}`),
      ['documents:1'],
      'an ordinary document still counts, the bound one does not',
    );
    await inTenant(t.tenantId, async (m) => {
      await m.query(`DELETE FROM integrated_document_bindings WHERE tenant_id = $1`, [t.tenantId]);
      await m.query(`DELETE FROM documents WHERE tenant_id = $1 AND title IN ('Bound document', 'Real document')`, [t.tenantId]);
    });
    assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t.tenantId)), [], 'the bound document: removed');
    for (const [tables, insert, remove] of cases) {
      await inTenant(t.tenantId, (m) => m.query(insert, [t.tenantId]));
      const error = await refusal(() => h.service.load(params));
      assert.ok(error instanceof ConflictException, `${tables}: ${String(error)}`);
      assert.equal(codeOf(error), 'tenant_not_empty');
      assert.deepEqual([...(error.getResponse() as any).tables].sort(), tables, tables.join(', '));
      const counted = await inTenant(t.tenantId, (m) => countTenantContent(m, t.tenantId));
      assert.deepEqual(
        counted.map((row) => `${row.table}:${row.count}`).sort(),
        [...tables].map((table) => `${table}:1`).sort(),
        `${tables}: one row outside the starting state`,
      );
      for (const statement of remove.split('; ')) await inTenant(t.tenantId, (m) => m.query(statement, [t.tenantId]));
      assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t.tenantId)), [], `${tables}: removed`);
    }
    await loadDemoSet(t.tenantId);
    const full = await refusal(() => h.service.load(params));
    assert.deepEqual([...full.getResponse().tables].sort(), [
      'app_instances', 'applications', 'companies', 'connections', 'contracts', 'departments', 'documents', 'interfaces',
      'portfolio_projects', 'spend_items', 'suppliers', 'tasks', 'users',
    ]);

    // The system tenant; nothing to reset.
    await dataSource.query(`UPDATE tenants SET is_system_tenant = true WHERE id = $1`, [other.tenantId]);
    const system = await refusal(() => h.service.load({ tenantId: other.tenantId, actorId: other.ownerId, host: hostOf(other) }));
    assert.ok(system instanceof BadRequestException);
    assert.ok((await refusal(() => h.service.getStatus(other.tenantId))) instanceof BadRequestException);
    await dataSource.query(`UPDATE tenants SET is_system_tenant = false WHERE id = $1`, [other.tenantId]);
    const nothing = await refusal(() => h.service.reset({ tenantId: other.tenantId, actorId: other.ownerId }));
    assert.equal(codeOf(nothing), 'demo_status_conflict');
    assert.equal(nothing.getResponse().status, 'idle');
    assert.equal(codeOf(await refusal(() => h.service.reset({ tenantId: other.tenantId, actorId: randomUUID() }))), 'administrator_required');

    assert.equal(h.spawns.length, 0, 'no loader started');
    assert.equal((await demoOf(other.tenantId)).status, 'idle');
  } finally {
    await h.finishAll();
    await cleanupTenants(tenants.map((t) => t.tenantId));
  }
}

// The reset an administrator asks for: `resetting` while the reset runs, then `idle` with the
// tenant back to its starting state, the banner choice and the past load kept, and an e-mail to
// the administrators. A failed reset changes nothing, puts the status back with the failure
// noted, and e-mails nobody; the next successful reset clears the note. The next load comes in
// the tenant's seed language, as the first one did.
async function testManualReset() {
  const svc = buildServices();
  const h = harness(svc);
  const failing = harness(svc, { failReset: true });
  let t: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-reset', orgName: 'Reset Org', language: 'de' });
    const initial = await countTenantRows(t.tenantId);
    await loadDemoSet(t.tenantId);
    const loadedState = {
      status: 'loaded', run_id: randomUUID(), loaded_at: '2026-10-07T10:00:00.000Z', loaded_by: t.ownerId,
      dismissed_at: '2026-10-07T11:00:00.000Z', ever_loaded_at: '2026-10-07T10:00:00.000Z',
    };
    await setDemo(t.tenantId, loadedState);

    const error = await refusal(() => failing.service.reset({ tenantId: t!.tenantId, actorId: t!.ownerId }));
    assert.match(String(error?.message), /injected reset failure/);
    assert.deepEqual(failing.resetCalls.map((call) => call.status), ['resetting']);
    const restored = await demoOf(t.tenantId);
    assert.equal(restored.status, 'loaded', 'the status is put back');
    assert.equal(restored.run_id, loadedState.run_id);
    assert.equal(restored.loaded_at, loadedState.loaded_at);
    assert.ok(restored.reset_failed_at, 'the failure is noted for the page');
    assert.equal(restored.reset_by, null);
    assert.deepEqual(failing.emails, [], 'no e-mail after a failed reset');

    const done = await h.service.reset({ tenantId: t.tenantId, actorId: t.ownerId });
    assert.equal(done.status, 'idle');
    assert.deepEqual(h.resetCalls.map((call) => call.status), ['resetting']);
    const idle = await demoOf(t.tenantId);
    assert.deepEqual({ ...idle }, {
      status: 'idle', step: null, started_at: null, heartbeat_at: null, loaded_at: null, loaded_by: null,
      failed_at: null, error_code: null, dismissed_at: '2026-10-07T11:00:00.000Z', run_id: null,
      ever_loaded_at: '2026-10-07T10:00:00.000Z', reset_failed_at: null, reset_by: null,
      cancel_requested_at: null, cancel_requested_by: null, reset_notify: null,
    });
    await settle();
    assert.deepEqual(h.emails, [{ tenantId: t.tenantId, actorId: t.ownerId }], 'the administrators are e-mailed');
    assert.deepEqual(countDifferences(initial, await countTenantRows(t.tenantId), ['audit_log']), []);
    // Ready for a new load, in the tenant's language again.
    await h.service.load({ tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) });
    assert.equal((h.spawns[0].options.env as Record<string, string>).KANAP_DEMO_LANGUAGE, 'de', 'the German set again');
    h.spawns[0].child.finish(0);
    await settle();
    const reloaded = await demoOf(t.tenantId);
    assert.equal(reloaded.status, 'loaded');
    assert.equal(reloaded.language, 'de', 'the state records the language');
    assert.ok(reloaded.ever_loaded_at && reloaded.ever_loaded_at > loadedState.ever_loaded_at, 'a full load is recorded');
  } finally {
    await h.finishAll();
    await failing.finishAll();
    await cleanupTenants([t?.tenantId]);
  }
}

// The heartbeat during a reset waits for the reset's lock on the tenant row: one write at a time,
// never a pile of waiting writes each holding a pool connection.
async function testHeartbeatSingleFlight() {
  const svc = buildServices();
  const h = harness(svc, { holdRowMs: 800 });
  let t: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-beat', orgName: 'Beat Org' });
    await setDemo(t.tenantId, { status: 'loaded', run_id: randomUUID() });
    h.service.config.heartbeatMs = 20;
    const service = h.service as any;
    const beat = service.beat.bind(service);
    let inFlight = 0;
    let maxInFlight = 0;
    let beats = 0;
    service.beat = async (...args: unknown[]) => {
      beats += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        return await beat(...args);
      } finally {
        inFlight -= 1;
      }
    };
    assert.equal((await h.service.reset({ tenantId: t.tenantId, actorId: t.ownerId })).status, 'idle');
    assert.ok(beats >= 1, 'the heartbeat ran during the reset');
    assert.equal(maxInFlight, 1, `one heartbeat write at a time (${maxInFlight} at once)`);
  } finally {
    await h.finishAll();
    await cleanupTenants([t?.tenantId]);
  }
}

// The lead process sweeps again and again (not only at start-up): a load that dies later is
// taken over by a later pass. One tenant that cannot be checked does not stop the pass, and a
// tenant being deleted is left out.
async function testPeriodicSweep() {
  const svc = buildServices();
  const h = harness(svc);
  const tenants: ActivatedTenant[] = [];
  try {
    for (const tag of ['sw-a', 'sw-b', 'sw-c', 'sw-gone']) {
      tenants.push(await createActivatedTenant(svc, { tag: `dd-${tag}`, orgName: `Sweep ${tag}` }));
    }
    const [a, b, c, gone] = tenants;
    for (const t of [a, b, gone]) {
      await setDemo(t.tenantId, { status: 'loading', run_id: randomUUID(), heartbeat_at: minutesAgo(10) });
    }
    await dataSource.query(`UPDATE tenants SET status = 'deleting' WHERE id = $1`, [gone.tenantId]);
    h.service.config.staleMs = 400;
    h.service.config.heartbeatMs = 100;
    const service = h.service as any;
    const reconcile = service.reconcile.bind(service);
    let refused: string | null = null;
    service.reconcile = async (tenantId: string, state: unknown) => {
      if (!refused && (tenantId === a.tenantId || tenantId === b.tenantId)) {
        refused = tenantId;
        throw new Error('injected failure of one tenant');
      }
      return reconcile(tenantId, state);
    };

    await h.service.reconcileOnStartup();
    const other = refused === a.tenantId ? b : a;
    assert.ok(refused, 'one tenant failed in the first pass');
    assert.notEqual((await demoOf(other.tenantId)).status, 'loading', 'the pass went on after the failed tenant');
    assert.equal((await demoOf(refused!)).status, 'loading');

    // A load that dies after the start: a later pass takes it over, and the failed tenant too.
    await setDemo(c.tenantId, { status: 'loading', run_id: randomUUID(), heartbeat_at: minutesAgo(10) });
    for (const t of [a, b, c]) {
      await waitFor(`${t.slug} taken over`, () => demoOf(t.tenantId), (demo) => demo.status === 'failed', 5_000);
    }
    const goneState = await demoOf(gone.tenantId);
    assert.equal(goneState.status, 'loading', 'a tenant being deleted is left out');
    assert.ok(!h.resetCalls.some((call) => call.tenantId === gone.tenantId));
  } finally {
    h.service.stop();
    await h.finishAll();
    await cleanupTenants(tenants.map((t) => t.tenantId));
  }
}

// A stop of the API that lands while a load is being claimed: no loader starts, the state is
// left for the next start.
async function testStopDuringClaim() {
  const svc = buildServices();
  const h = harness(svc);
  let t: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-race', orgName: 'Race Org' });
    const service = h.service as any;
    const claim = service.claim.bind(service);
    service.claim = async (...args: unknown[]) => {
      const claimed = await claim(...args);
      h.service.stop();
      return claimed;
    };
    const state = await h.service.load({ tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) });
    assert.equal(state.status, 'loading');
    await settle();
    assert.equal(h.spawns.length, 0, 'no loader started after the stop');
    assert.equal((await demoOf(t.tenantId)).status, 'loading', 'left for the next start');
    assert.equal(h.resetCalls.length, 0);
  } finally {
    await h.finishAll();
    await cleanupTenants([t?.tenantId]);
  }
}

// A database error on the `loaded` update: tried once more, so a finished load is not left
// `loading` (it would be taken for dead and erased).
async function testLoadedIsWrittenAgain() {
  const svc = buildServices();
  const h = harness(svc);
  let t: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-retry', orgName: 'Retry Org' });
    const service = h.service as any;
    const update = service.update.bind(service);
    let failures = 0;
    service.update = async (tenantId: string, condition: unknown, patch: any, executor?: unknown) => {
      if (patch?.status === 'loaded' && failures === 0) {
        failures += 1;
        throw new Error('injected connection error');
      }
      return update(tenantId, condition, patch, executor);
    };
    await h.service.load({ tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) });
    h.spawns[0].child.finish(0);
    await settle();
    assert.equal(failures, 1);
    assert.equal((await demoOf(t.tenantId)).status, 'loaded');
    assert.ok(h.logs.some((line) => /not written, trying again/.test(line)));
  } finally {
    await h.finishAll();
    await cleanupTenants([t?.tenantId]);
  }
}

// An incident created and then deleted leaves its counter. The workspace is still empty,
// so a load drops every counter except the document one: template documents already hold
// their numbers, and the incident journal addresses incidents by number. The starting company
// keeps COMP-1 and its counter starts again after it, so the loaded companies follow it and the
// suppliers start at SUP-1. A workspace that still has data of its own keeps its counters, and
// another tenant's counters stay.
async function testLoadResetsItemSequences() {
  const svc = buildServices();
  const h = harness(svc);
  let t: ActivatedTenant | undefined;
  let other: ActivatedTenant | undefined;
  try {
    t = await createActivatedTenant(svc, { tag: 'dd-seq', orgName: 'Sequence Org' });
    other = await createActivatedTenant(svc, { tag: 'dd-seq2', orgName: 'Other Sequence Org' });
    const params = { tenantId: t.tenantId, actorId: t.ownerId, host: hostOf(t) };

    await inTenant(t.tenantId, (m) => m.query(
      `INSERT INTO item_sequences (tenant_id, entity_type, next_val)
       VALUES ($1, 'incident', 8), ($1, 'task', 4), ($1, 'company', 9)
       ON CONFLICT (tenant_id, entity_type) DO UPDATE SET next_val = EXCLUDED.next_val`,
      [t!.tenantId],
    ));
    await inTenant(t.tenantId, (m) => m.query(
      `INSERT INTO item_sequences (tenant_id, entity_type, next_val) VALUES ($1, 'document', 40)
       ON CONFLICT (tenant_id, entity_type) DO UPDATE SET next_val = EXCLUDED.next_val`,
      [t!.tenantId],
    ));
    await inTenant(other.tenantId, (m) => m.query(
      `INSERT INTO item_sequences (tenant_id, entity_type, next_val) VALUES ($1, 'incident', 6)
       ON CONFLICT (tenant_id, entity_type) DO UPDATE SET next_val = EXCLUDED.next_val`,
      [other!.tenantId],
    ));

    // Occupied: the load is refused and the counters stay where they are.
    await inTenant(t.tenantId, (m) => m.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Real supplier')`, [t!.tenantId]));
    const refused = await refusal(() => h.service.load(params));
    assert.equal(codeOf(refused), 'tenant_not_empty');
    assert.equal(h.spawns.length, 0, 'no loader for a workspace that holds data');
    const occupied = await inTenant(t.tenantId, (m) => m.query(
      `SELECT entity_type, next_val FROM item_sequences WHERE tenant_id = $1 AND entity_type = ANY($2::text[]) ORDER BY entity_type`,
      [t!.tenantId, ['document', 'incident', 'task']],
    ));
    assert.deepEqual(occupied.map((row: { entity_type: string; next_val: number }) => [row.entity_type, Number(row.next_val)]), [
      ['document', 40], ['incident', 8], ['task', 4],
    ], 'a refused load leaves the counters');
    await inTenant(t.tenantId, (m) => m.query(`DELETE FROM suppliers WHERE tenant_id = $1`, [t!.tenantId]));
    assert.deepEqual(await inTenant(t.tenantId, (m) => findTenantContent(m, t!.tenantId)), [], 'empty again');

    const state = await h.service.load(params);
    assert.equal(state.status, 'loading');
    assert.equal(h.spawns.length, 1, 'the load started');
    const rows = await inTenant(t.tenantId, (m) => m.query(
      `SELECT entity_type, next_val FROM item_sequences WHERE tenant_id = $1 ORDER BY entity_type`,
      [t!.tenantId],
    ));
    assert.deepEqual(
      rows.map((row: { entity_type: string; next_val: number }) => [row.entity_type, Number(row.next_val)]),
      [['company', 2], ['document', 40], ['technology', 3]],
      'the incident and task counters are gone; the document and technology counters stay; the company one follows the starting company',
    );
    const first = await inTenant(t.tenantId, (m) => allocateItemNumbers('incident', t!.tenantId, 1, m));
    assert.equal(first, 1, 'the next incident is INC-1');
    const [starting] = await inTenant(t.tenantId, (m) => m.query(`SELECT item_number FROM companies WHERE tenant_id = $1`, [t!.tenantId]));
    assert.equal(starting.item_number, 1, 'the starting company is COMP-1');
    const [company] = await inTenant(t.tenantId, (m) => m.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Loaded company', 'FR', 'Lyon') RETURNING item_number`,
      [t!.tenantId],
    ));
    assert.equal(company.item_number, 2, 'the next company is COMP-2');
    const [supplier] = await inTenant(t.tenantId, (m) => m.query(
      `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Loaded supplier') RETURNING item_number`,
      [t!.tenantId],
    ));
    assert.equal(supplier.item_number, 1, 'the next supplier is SUP-1');

    const [untouched] = await inTenant(other.tenantId, (m) => m.query(
      `SELECT next_val FROM item_sequences WHERE tenant_id = $1 AND entity_type = 'incident'`,
      [other!.tenantId],
    ));
    assert.equal(Number(untouched.next_val), 6, 'the other tenant keeps its counter');
  } finally {
    await h.finishAll();
    await cleanupTenants([t?.tenantId, other?.tenantId]);
  }
}

// A trial load waiting for a free slot: the overview says `queued` while the stored status is
// still `idle`, and also when that status is `failed`. Once the load starts, and once it has
// loaded, `queued` is false. The flag is the in-memory set, not a column.
async function testQueuedWhileWaitingForASlot() {
  const svc = buildServices();
  const h = harness(svc);
  h.service.config.maxConcurrent = 1;
  h.service.config.provisionRetryMs = 2_000;
  h.service.config.provisionRetryMaxMs = 30_000;
  let busy: ActivatedTenant | undefined;
  let waiting: ActivatedTenant | undefined;
  try {
    busy = await createActivatedTenant(svc, { tag: 'dd-qbusy', orgName: 'Queue Busy' });
    waiting = await createActivatedTenant(svc, { tag: 'dd-qwait', orgName: 'Queue Wait' });
    const slot = busy;
    const waiter = waiting;
    if (!slot || !waiter) throw new Error('tenants missing');
    await setDemo(slot.tenantId, {
      status: 'loading',
      run_id: randomUUID(),
      heartbeat_at: new Date().toISOString(),
      started_at: new Date().toISOString(),
    });
    const overviewOf = (view?: 'banner') => h.service.getOverview({
      tenantId: waiter.tenantId,
      actorId: waiter.ownerId,
      ...(view ? { view } : {}),
    });

    const before = await overviewOf('banner');
    assert.equal(before.status, 'idle');
    assert.equal(before.queued, false, 'nothing is waiting yet');
    assert.equal(before.can_load, true, 'the banner would offer Load');

    const run = h.service.provisionTrialSampleData({
      tenantId: waiter.tenantId,
      actorId: waiter.ownerId,
      tenantUrl: `http://${hostOf(waiter)}`,
      language: 'en',
    });
    const queued = await waitFor('queued', () => overviewOf('banner'), (value) => value.queued === true);
    assert.equal(queued.status, 'idle');
    assert.equal(queued.can_load, true, 'a load can still be asked for; the banner must not offer it');
    assert.equal(h.spawns.length, 0, 'no loader while the slot is taken');

    // The same wait with a failed load still queued: the next try has not started.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await setDemo(waiter.tenantId, {
      status: 'failed',
      error_code: 'load_timeout',
      failed_at: new Date().toISOString(),
    });
    const failed = await overviewOf('banner');
    assert.equal(failed.status, 'failed');
    assert.equal(failed.queued, true, 'a failed load waiting for a slot stays queued');
    await setDemo(waiter.tenantId, { status: 'idle' });

    const runningElsewhere = await h.service.getOverview({ tenantId: slot.tenantId, actorId: slot.ownerId });
    assert.equal(runningElsewhere.status, 'loading');
    assert.equal(runningElsewhere.queued, false, 'a load that already runs is not queued');

    await setDemo(slot.tenantId, { status: 'loaded', run_id: null, heartbeat_at: null });
    await waitFor('the waiting load starts', () => demoOf(waiter.tenantId), (demo) => demo.status === 'loading');
    const started = await overviewOf();
    assert.equal(started.status, 'loading');
    assert.equal(started.queued, false);

    await waitFor('the loader starts', async () => h.spawns.length, (count) => count === 1);
    h.spawns[0].child.finish(0);
    await settle();
    await run;
    const loaded = await overviewOf();
    assert.equal(loaded.status, 'loaded');
    assert.equal(loaded.queued, false);
  } finally {
    h.service.stop();
    await h.finishAll();
    await cleanupTenants([busy?.tenantId, waiting?.tenantId]);
  }
}

// The time limit stays 60 s under the lifetime of the loader's token; the loader is looked up
// below the backend directory only.
async function testTimeLimitAndScriptLookup() {
  assert.equal(demoLoadTimeoutMs({}), 12 * 60_000, 'default token lifetime (15 min): 12 min');
  assert.equal(demoLoadTimeoutMs({ JWT_ACCESS_TOKEN_TTL: '1h' }), 12 * 60_000);
  assert.equal(demoLoadTimeoutMs({ JWT_ACCESS_TOKEN_TTL: '10m' }), 9 * 60_000);
  assert.equal(demoLoadTimeoutMs({ JWT_ACCESS_TOKEN_TTL: '300s' }), 4 * 60_000);
  assert.equal(demoLoadTimeoutMs({ JWT_ACCESS_TOKEN_TTL: '1m' }), 30_000, 'never below 30 s');
  assert.equal(readDemoLoaderConfig({ JWT_ACCESS_TOKEN_TTL: '10m' }).timeoutMs, 9 * 60_000);

  const found = findDemoScript();
  assert.ok(found && found.endsWith(DEMO_SCRIPT_RELATIVE_PATH) && fs.existsSync(found), String(found));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-script-'));
  try {
    // A loader above the backend directory is not taken.
    fs.mkdirSync(path.join(tmp, path.dirname(DEMO_SCRIPT_RELATIVE_PATH)), { recursive: true });
    fs.writeFileSync(path.join(tmp, DEMO_SCRIPT_RELATIVE_PATH), '');
    const backend = path.join(tmp, 'backend');
    fs.mkdirSync(path.join(backend, 'dist', 'demo-data'), { recursive: true });
    fs.writeFileSync(path.join(backend, 'package.json'), '{}');
    fs.writeFileSync(path.join(backend, 'tsconfig.json'), '{}');
    assert.equal(findDemoScript(path.join(backend, 'dist', 'demo-data')), null);
    fs.mkdirSync(path.join(backend, path.dirname(DEMO_SCRIPT_RELATIVE_PATH)), { recursive: true });
    fs.writeFileSync(path.join(backend, DEMO_SCRIPT_RELATIVE_PATH), '');
    assert.equal(findDemoScript(path.join(backend, 'dist', 'demo-data')), path.join(backend, DEMO_SCRIPT_RELATIVE_PATH));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

runSpecs('demo-data.service.integration.spec', [
  testLoadRunsTheLoader,
  testFailedLoadIsReset,
  testDoubleClick,
  testGlobalCap,
  testReconciliation,
  testTimeoutAndStop,
  testRefusals,
  testManualReset,
  testHeartbeatSingleFlight,
  testPeriodicSweep,
  testStopDuringClaim,
  testLoadedIsWrittenAgain,
  testLoadResetsItemSequences,
  testQueuedWhileWaitingForASlot,
  testTimeLimitAndScriptLookup,
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
