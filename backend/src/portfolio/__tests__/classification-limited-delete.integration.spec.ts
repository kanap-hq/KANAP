// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { INestApplication, Module } from '@nestjs/common';
import { GUARDS_METADATA, PARAMTYPES_METADATA } from '@nestjs/common/constants';
import { HttpAdapterHost, NestFactory, Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import appDataSource from '../../data-source';
import { TenantInitGuard } from '../../common/tenant-init.guard';
import { TenantInterceptor } from '../../common/tenant.interceptor';
import { ReleaseTenantRunnerFilter } from '../../common/filters/release-tenant-runner.filter';
import {
  APP_URL,
  LIMITED_ROLE,
  PgClient,
  connect,
  roleExists,
  seedNodes,
  seedPerson,
  seedRole,
  seedTree,
} from '../../data-access/__tests__/data-access-test-helpers';
import { nextItemNumber } from '../../data-access/__tests__/data-access-line-seed';
import { PortfolioClassificationController } from '../portfolio-classification.controller';
import { PortfolioClassificationService } from '../portfolio-classification.service';

/**
 * The delete of a source, a category, a stream or a task type counts the tasks that name it, and
 * the tasks of budget lines and contracts are filtered by the person's data access: a limited person
 * would count only the tasks they read. So the delete and its check are reserved to people with
 * access to all data, through the real tenant interceptor, controller and service:
 * - a limited person (edit on C1) is refused both (403 `DATA_ACCESS_LIMITED`) for a value a task of
 *   a line paid by C2 names, a task they do not read; the task keeps its values;
 * - an unscoped person gets the counted refusal (`RECORD_USED_BY`, 1 task);
 * - the limited person still creates and renames a value; a stream move counts the hidden task for
 *   both persons, as it reads every task;
 * - a task written while an unscoped person deletes a value: the delete waits for it, counts it and
 *   refuses (the value is locked before the count).
 */

const dataSource = new DataSource({ ...(appDataSource.options as any), poolSize: 2 });
const BASE = 'portfolio/classification';
const KINDS = ['sources', 'categories', 'streams', 'task-types'] as const;
type Kind = typeof KINDS[number];
type Seed = { tenantId: string; limited: string; unscoped: string; task: string; values: Record<Kind, string> };
let seed: Seed;
let client: PgClient;

function stub(): unknown {
  const fn = () => Promise.resolve(undefined);
  return new Proxy({}, { get: (_t, prop) => (prop === 'then' || typeof prop === 'symbol' ? undefined : fn) });
}

/** The real controller and service; authentication and permissions are not under test. */
function testModule(): any {
  const guards = new Set<any>();
  const targets = [PortfolioClassificationController, ...Object.getOwnPropertyNames(PortfolioClassificationController.prototype)
    .map((name) => (PortfolioClassificationController.prototype as any)[name])];
  for (const target of targets) {
    if (typeof target !== 'function') continue;
    for (const guard of Reflect.getMetadata(GUARDS_METADATA, target) ?? []) if (typeof guard === 'function') guards.add(guard);
  }
  const tokens = new Set<unknown>();
  for (const guard of guards) {
    guard.prototype.canActivate = () => true;
    for (const token of Reflect.getMetadata(PARAMTYPES_METADATA, guard) ?? []) if (token !== Reflector) tokens.add(token);
  }
  const service = new PortfolioClassificationService(null as any, null as any, null as any, null as any);
  @Module({
    controllers: [PortfolioClassificationController],
    providers: [
      { provide: PortfolioClassificationService, useValue: service },
      ...[...tokens].map((token) => ({ provide: token as any, useValue: stub() })),
    ],
  })
  class ClassificationLimitedModule {}
  return ClassificationLimitedModule;
}

async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(testModule(), { logger: false });
  const reflector = app.get(Reflector);
  app.use((req: any, _res: any, next: () => void) => {
    req.tenant = { id: seed.tenantId, slug: 'classification-limited', name: 'Classification limited' };
    const user = req.headers['x-test-user'];
    if (typeof user === 'string' && user) req.user = { sub: user };
    next();
  });
  app.useGlobalGuards(new TenantInitGuard(dataSource, reflector));
  app.useGlobalInterceptors(new TenantInterceptor(dataSource, reflector));
  const { httpAdapter } = app.get(HttpAdapterHost);
  app.useGlobalFilters(new ReleaseTenantRunnerFilter(httpAdapter));
  await app.listen(0, '127.0.0.1');
  return app;
}

async function call(app: INestApplication, method: 'POST' | 'PATCH' | 'DELETE', path: string, userId: string, body?: unknown) {
  const { port } = app.getHttpServer().address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/${BASE}/${path}`, {
    method,
    headers: { 'x-test-user': userId, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: res.status, text, body: parsed };
}

async function taskValues(): Promise<Record<string, string | null>> {
  await client.query('BEGIN');
  try {
    await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [seed.tenantId]);
    const { rows } = await client.query(
      `SELECT source_id::text, category_id::text, stream_id::text, task_type_id::text FROM tasks WHERE tenant_id = $1 AND id = $2`,
      [seed.tenantId, seed.task],
    );
    return rows[0];
  } finally {
    await client.query('COMMIT');
  }
}

async function testLimitedPersonIsRefused(app: INestApplication) {
  for (const kind of KINDS) {
    const id = seed.values[kind];
    for (const [gesture, res] of [
      ['delete check', await call(app, 'POST', `${kind}/delete-check`, seed.limited, { ids: [id] })],
      ['delete', await call(app, 'DELETE', `${kind}/${id}`, seed.limited)],
    ] as const) {
      assert.equal(res.status, 403, `${kind} ${gesture}, limited: ${res.status} ${res.text}`);
      assert.equal(res.body?.code, 'DATA_ACCESS_LIMITED', `${kind} ${gesture}, limited: the repository's code`);
    }
  }
  assert.deepEqual(await taskValues(), {
    source_id: seed.values.sources,
    category_id: seed.values.categories,
    stream_id: seed.values.streams,
    task_type_id: seed.values['task-types'],
  }, 'the hidden task keeps its values');
  console.log('  limited person: delete check and delete refused (DATA_ACCESS_LIMITED), the hidden task untouched: OK');
}

async function testUnscopedPersonGetsTheCount(app: INestApplication) {
  for (const kind of KINDS) {
    const id = seed.values[kind];
    const check = await call(app, 'POST', `${kind}/delete-check`, seed.unscoped, { ids: [id] });
    assert.ok(check.status < 300, `${kind} delete check, unscoped: ${check.status} ${check.text}`);
    assert.equal(check.body.refused.length, 1, `${kind}: refused`);
    assert.equal(check.body.refused[0].code, 'RECORD_USED_BY');
    assert.deepEqual(check.body.refused[0].usages, [{ type: 'tasks', total: 1 }], `${kind}: the hidden task is counted`);
    const del = await call(app, 'DELETE', `${kind}/${id}`, seed.unscoped);
    assert.equal(del.status, 409, `${kind} delete, unscoped: ${del.status} ${del.text}`);
    assert.equal(del.body?.code, 'RECORD_USED_BY');
  }
  console.log('  unscoped person: the refusal counts the task: OK');
}

async function testLimitedPersonCreatesAndRenames(app: INestApplication) {
  const created = await call(app, 'POST', 'sources', seed.limited, { name: 'Created by a limited person' });
  assert.ok(created.status < 300, `create, limited: ${created.status} ${created.text}`);
  const renamed = await call(app, 'PATCH', `sources/${created.body.id}`, seed.limited, { name: 'Renamed by a limited person' });
  assert.ok(renamed.status < 300, `rename, limited: ${renamed.status} ${renamed.text}`);
  assert.equal(renamed.body.name, 'Renamed by a limited person');
  const renamedType = await call(app, 'PATCH', `task-types/${seed.values['task-types']}`, seed.limited, { name: 'Renamed type' });
  assert.ok(renamedType.status < 300, `rename a task type, limited: ${renamedType.status} ${renamedType.text}`);
  const renamedStream = await call(app, 'PATCH', `streams/${seed.values.streams}`, seed.limited, {
    name: 'Renamed stream', category_id: seed.values.categories,
  });
  assert.ok(renamedStream.status < 300, `rename a stream in its category, limited: ${renamedStream.status} ${renamedStream.text}`);
  console.log('  limited person: create and rename served: OK');
}

/**
 * Moving a stream to another category needs no reservation: its count reads every task, those the
 * person does not read included (`record-membership-moves.ts`, `withFullDataAccess`).
 */
async function testStreamMoveCountsTheHiddenTask(app: INestApplication) {
  const other = await call(app, 'POST', 'categories', seed.unscoped, { name: 'Other category' });
  assert.ok(other.status < 300, other.text);
  for (const [who, id] of [['limited', seed.limited], ['unscoped', seed.unscoped]] as const) {
    const moved = await call(app, 'PATCH', `streams/${seed.values.streams}`, id, { category_id: other.body.id });
    assert.equal(moved.status, 400, `move a stream, ${who}: ${moved.status} ${moved.text}`);
    assert.equal(moved.body?.code, 'STREAM_MOVE_IN_USE');
    assert.deepEqual(moved.body?.usages, [{ type: 'tasks', total: 1 }], `move a stream, ${who}: the hidden task is counted`);
  }
  console.log('  stream move: the hidden task counted for both persons: OK');
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A task written while the delete runs: the delete locks the value before counting, so it waits for
 * the task's transaction, then counts the task and refuses. Without the lock it would count nothing
 * and its foreign key would empty the task's source after the commit.
 */
async function testTaskWrittenDuringTheDelete(app: INestApplication) {
  await client.query('BEGIN');
  await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [seed.tenantId]);
  const source = (await client.query(
    `INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Free source') RETURNING id`, [seed.tenantId],
  )).rows[0].id as string;
  await client.query('COMMIT');

  await client.query('BEGIN');
  let task: string;
  let pending: Promise<Awaited<ReturnType<typeof call>>>;
  try {
    await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [seed.tenantId]);
    task = (await client.query(
      `INSERT INTO tasks (tenant_id, title, item_number, source_id) VALUES ($1, 'Task written meanwhile', $2, $3) RETURNING id`,
      [seed.tenantId, nextItemNumber() + 700000, source],
    )).rows[0].id;
    pending = call(app, 'DELETE', `sources/${source}`, seed.unscoped);
    await pause(700);
  } finally {
    await client.query('COMMIT');
  }
  const res = await pending;
  assert.equal(res.status, 409, `delete while a task is written: ${res.status} ${res.text}`);
  assert.equal(res.body?.code, 'RECORD_USED_BY');
  await client.query('BEGIN');
  try {
    await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [seed.tenantId]);
    const { rows } = await client.query(`SELECT source_id::text FROM tasks WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, task]);
    assert.equal(rows[0].source_id, source, 'the task written meanwhile keeps its source');
  } finally {
    await client.query('COMMIT');
  }
  console.log('  a task written during the delete: the delete waits, counts it and refuses: OK');
}

async function seedTenant(): Promise<Seed> {
  await client.query('BEGIN');
  try {
    const q = async (sql: string, params: unknown[]) => (await client.query(sql, params)).rows;
    const tree = await seedTree(client);
    const tenantId = tree.tenantId;
    const settingsAdmin = await seedRole(client, tenantId, 'Portfolio settings administrator');
    const unscoped = await seedPerson(client, tenantId, 'all', settingsAdmin);
    const limited = await seedPerson(client, tenantId, 'limited', settingsAdmin);
    await seedNodes(client, tenantId, limited, [{ type: 'company', id: tree.companies.c1, access: 'edit' }]);
    const line = (await q(
      `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number, paying_company_id)
       VALUES ('opex', $1, 'Line paid by C2', 'EUR', '2026-01-01', $2, $3) RETURNING id`,
      [tenantId, nextItemNumber() + 700000, tree.companies.c2],
    ))[0].id;
    const one = async (sql: string, params: unknown[]) => (await q(sql, params))[0].id as string;
    const source = await one(`INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Board') RETURNING id`, [tenantId]);
    const category = await one(`INSERT INTO portfolio_categories (tenant_id, name) VALUES ($1, 'Growth') RETURNING id`, [tenantId]);
    const stream = await one(`INSERT INTO portfolio_streams (tenant_id, category_id, name) VALUES ($1, $2, 'Sales') RETURNING id`, [tenantId, category]);
    const taskType = await one(`INSERT INTO portfolio_task_types (tenant_id, name) VALUES ($1, 'Review') RETURNING id`, [tenantId]);
    const task = await one(
      `INSERT INTO tasks (tenant_id, title, item_number, related_object_type, related_object_id, source_id, category_id, stream_id, task_type_id)
       VALUES ($1, 'Task of a line paid by C2', $2, 'spend_item', $3, $4, $5, $6, $7) RETURNING id`,
      [tenantId, nextItemNumber() + 700000, line, source, category, stream, taskType],
    );
    await client.query('COMMIT');
    return {
      tenantId, limited, unscoped, task,
      values: { sources: source, categories: category, streams: stream, 'task-types': taskType },
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function cleanup() {
  if (!seed) return;
  await client.query('BEGIN');
  try {
    await client.query(`SELECT set_config('app.current_tenant', $1, true)`, [seed.tenantId]);
    for (const table of [
      'tasks', 'spend_items', 'portfolio_streams', 'portfolio_categories', 'portfolio_sources', 'portfolio_task_types',
      'audit_log', 'user_data_access_nodes', 'users', 'roles', 'cost_centers', 'companies',
    ]) {
      if (table === 'cost_centers') await client.query(`UPDATE cost_centers SET parent_id = NULL WHERE tenant_id = $1`, [seed.tenantId]);
      await client.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [seed.tenantId]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
  await client.query(`DELETE FROM tenants WHERE id = $1`, [seed.tenantId]);
}

async function run() {
  client = await connect(APP_URL);
  await dataSource.initialize();
  let app: INestApplication | null = null;
  try {
    if (!(await roleExists(client))) {
      if (process.env.CI) assert.fail(`CI installs ${LIMITED_ROLE} before the migrations (infra/scripts/data-access-role.sql)`);
      console.log('classification-limited-delete: role absent, skipped');
      return;
    }
    await client.query(`SELECT data_access_sync_policies()`);
    seed = await seedTenant();
    app = await createApp();
    await testLimitedPersonIsRefused(app);
    await testUnscopedPersonGetsTheCount(app);
    await testLimitedPersonCreatesAndRenames(app);
    await testStreamMoveCountsTheHiddenTask(app);
    await testTaskWrittenDuringTheDelete(app);
    console.log('classification-limited-delete.integration.spec: ok');
  } finally {
    if (app) await app.close();
    try {
      await cleanup();
    } finally {
      await dataSource.destroy();
      await client.end();
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
