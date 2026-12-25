import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { TasksService } from '../../spend/tasks.service';
import { BusinessProcessesService } from '../../business-processes/business-processes.service';
import { AssetsListService } from '../../assets/services/assets-list.service';
import { IncidentsService } from '../../incidents/services/incidents.service';
import { KnowledgeService } from '../../knowledge/knowledge.service';

// The eight text operators of the lists, against a real database: three rows per list
// (one named `Xray`, one `Plain Xray`, one empty) and the rows each operator keeps,
// on the list and on its ids route, which share the same conditions. A set filter
// with nothing ticked keeps no row, on every list. The empty row is `''`: the
// compiler's rule, so `notContains` and `notEqual` keep it (an empty value holds
// no `Xray`), while `blank` keeps only it.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'list-filter-text-operators-spec';

type Operator = 'contains' | 'notContains' | 'equals' | 'notEqual' | 'startsWith' | 'endsWith' | 'blank' | 'notBlank';
const OPERATORS: Operator[] = ['contains', 'notContains', 'equals', 'notEqual', 'startsWith', 'endsWith', 'blank', 'notBlank'];
const textModel = (type: Operator) => ({ filterType: 'text', type, ...(type === 'blank' || type === 'notBlank' ? {} : { filter: 'Xray' }) });
// The rows `Xray` (A), `Plain Xray` (B) and `''` (C).
const EXPECTED: Record<Operator, string[]> = {
  contains: ['A', 'B'],
  notContains: ['C'],
  equals: ['A'],
  notEqual: ['B', 'C'],
  startsWith: ['A'],
  endsWith: ['A', 'B'],
  blank: ['C'],
  notBlank: ['A', 'B'],
};
// The empty row is NULL on `source_ref`: a NULL matches neither negative operator.
const EXPECTED_NULL: Record<Operator, string[]> = {
  ...EXPECTED,
  notContains: [],
  notEqual: ['B'],
};

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for list-filter-text-operators.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    const slug = `text-ops-${tenantId.slice(0, 8)}`;
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, slug, slug],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const opts = { manager: runner.manager, tenantId };
    const queryWith = (field: string, model: unknown) => ({ limit: 50, filters: JSON.stringify({ [field]: model }) });

    const checkList = async (
      name: string,
      field: string,
      rows: Record<string, string>,
      list: (query: any) => Promise<{ items: Array<{ id: string }> }>,
      listIds: (query: any) => Promise<{ ids: string[] }>,
      expected: Record<Operator, string[]> = EXPECTED,
    ) => {
      for (const type of OPERATORS) {
        const wanted = expected[type].map((key) => rows[key]).sort();
        const kept = (await list(queryWith(field, textModel(type)))).items.map((item) => item.id).sort();
        assert.deepEqual(kept, wanted, `${name} ${field} ${type}: the list keeps ${wanted.length} row(s)`);
        assert.deepEqual((await listIds(queryWith(field, textModel(type)))).ids.sort(), wanted, `${name} ${field} ${type}: the ids route keeps the same rows`);
      }
    };
    const checkEmptySet = async (name: string, field: string, list: (query: any) => Promise<{ items: unknown[] }>) => {
      assert.deepEqual((await list(queryWith(field, { filterType: 'set', values: [] }))).items, [], `${name} ${field}: nothing ticked keeps no row`);
    };

    const tasks = app.get(TasksService);
    const taskRows: Record<string, string> = {};
    for (const [key, title] of [['A', 'Xray'], ['B', 'Plain Xray'], ['C', '']] as const) {
      taskRows[key] = await insertId(runner,
        `INSERT INTO tasks (tenant_id, item_number, title, status) VALUES ($1, $2, $3, 'open')`,
        [tenantId, Object.keys(taskRows).length + 1, title]);
    }
    await checkList('tasks', 'title', taskRows,
      (query) => tasks.listAllTasks(query, opts),
      (query) => tasks.listIds(query, opts));
    await checkEmptySet('tasks', 'status', (query) => tasks.listAllTasks(query, opts));

    const processes = app.get(BusinessProcessesService);
    const processRows: Record<string, string> = {};
    for (const [key, name] of [['A', 'Xray'], ['B', 'Plain Xray'], ['C', '']] as const) {
      processRows[key] = await insertId(runner, `INSERT INTO business_processes (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]);
    }
    await checkList('business processes', 'name', processRows,
      (query) => processes.list(query, opts),
      (query) => processes.listIds(query, opts));
    await checkEmptySet('business processes', 'process_type', (query) => processes.list(query, opts));

    const assets = app.get(AssetsListService);
    const assetRows: Record<string, string> = {};
    for (const [key, name] of [['A', 'Xray'], ['B', 'Plain Xray'], ['C', '']] as const) {
      assetRows[key] = await insertId(runner,
        `INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, $2, 'vm', 'prod')`, [tenantId, name]);
    }
    await checkList('assets', 'name', assetRows,
      (query) => assets.list(query, opts),
      (query) => assets.listIds(query, opts));
    await checkEmptySet('assets', 'kind', (query) => assets.list(query, opts));

    const incidents = app.get(IncidentsService);
    const incidentRows: Record<string, string> = {};
    for (const [key, sourceRef] of [['A', 'Xray'], ['B', 'Plain Xray'], ['C', null]] as const) {
      incidentRows[key] = await insertId(runner,
        `INSERT INTO incidents (tenant_id, item_number, title, severity, source_ref) VALUES ($1, $2, 'Incident', 'minor', $3)`,
        [tenantId, Object.keys(incidentRows).length + 1, sourceRef]);
    }
    await checkList('incidents', 'source_ref', incidentRows,
      (query) => incidents.list(query, opts),
      (query) => incidents.listIds(query, opts),
      EXPECTED_NULL);
    await checkEmptySet('incidents', 'status', (query) => incidents.list(query, opts));

    const knowledge = app.get(KnowledgeService);
    const library = await insertId(runner,
      `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Text operators', $2)`, [tenantId, `text-ops-${tenantId.slice(0, 8)}`]);
    const docIds: string[] = [];
    for (let n = 1; n <= 2; n += 1) {
      docIds.push(await insertId(runner,
        `INSERT INTO documents (tenant_id, item_number, title, library_id, status) VALUES ($1, $2, $3, $4, 'draft')`,
        [tenantId, n, `Document ${n}`, library]));
    }
    const docList = (query: any) => knowledge.list(query, { manager: runner.manager, tenantId, userId: null });
    assert.deepEqual((await docList(queryWith('status', { filterType: 'set', values: [] }))).items, [], 'knowledge status: nothing ticked keeps no document');
    assert.deepEqual((await docList(queryWith('status', { filterType: 'set', values: ['no-such-status'] }))).items, [], 'knowledge status: no known value keeps no document');
    assert.deepEqual((await docList(queryWith('status', { filterType: 'set', values: ['draft'] }))).items.map((item: any) => item.id).sort(), [...docIds].sort(), 'knowledge status: a known value keeps its documents');
    assert.deepEqual((await docList(queryWith('folder_name', { filterType: 'set', values: [] }))).items, [], 'knowledge folder_name: nothing ticked keeps no document');
    assert.deepEqual((await knowledge.listIds(queryWith('status', { filterType: 'set', values: [] }), { manager: runner.manager, tenantId, userId: null })).ids, [], 'knowledge ids: nothing ticked keeps no id');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
