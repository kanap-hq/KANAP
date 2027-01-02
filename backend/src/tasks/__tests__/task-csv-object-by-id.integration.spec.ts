import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { TasksCsvService } from '../tasks-csv.service';
import { inRolledBackTransaction, runSpecs, seedItem, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';

// A task import that names its record by `related_object_id`: an id that is no project, contract,
// budget line or incident of the workspace is refused on its row, by the same message, at the check as
// at the load; each type is read once, whatever the number of rows. A row that keeps the record its task
// has passes, even when that record is gone, so that an export reads back. An id or a name without the
// type of the record is refused on its row: the task would lose the link in silence.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const resolver = new CsvResolverService();
const service = new TasksCsvService(null as any, new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()));

async function testObjectById() {
  await inRolledBackTransaction(async (runner) => {
    const insert = async (sql: string, params: unknown[]) => (await runner.query(`${sql} RETURNING id`, params))[0].id as string;
    const project = (tenant: string, name: string, number: number) =>
      insert(`INSERT INTO portfolio_projects (tenant_id, name, item_number) VALUES ($1, $2, $3)`, [tenant, name, number]);
    const elsewhere = await seedTenant(runner, 'task-csv-by-id-other');
    const foreign = await project(elsewhere, 'Elsewhere', 1);
    const tenantId = await seedTenant(runner, 'task-csv-by-id');
    await setTenant(runner, tenantId);
    const company = await insert(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Alpha', 'FR', 'Lyon')`, [tenantId]);
    const supplier = await insert(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Supplier')`, [tenantId]);
    const ids: Record<string, string> = {
      project: await project(tenantId, 'Intranet', 1),
      contract: await insert(
        `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date, duration_months) VALUES ($1, 'Support', $2, $3, '2026-01-01', 12)`,
        [tenantId, company, supplier]),
      spend_item: await seedItem(runner, 'opex', tenantId),
      incident: await insert(`INSERT INTO incidents (tenant_id, item_number, title, severity) VALUES ($1, 1, 'Outage', 'minor')`, [tenantId]),
    };
    const gone = randomUUID();
    const linked = await insert(
      `INSERT INTO tasks (tenant_id, item_number, title, status, related_object_type, related_object_id, viewer_ids, owner_ids) VALUES ($1, 10, 'Linked', 'open', 'project', $2, '[]'::jsonb, '[]'::jsonb)`,
      [tenantId, gone]);

    const reads: string[] = [];
    const manager = new Proxy(runner.manager, {
      get: (target: any, key) => (key === 'query'
        ? (sql: string, params: unknown[]) => { reads.push(sql); return target.query(sql, params); }
        : typeof target[key] === 'function' ? target[key].bind(target) : target[key]),
    });
    const run = (rows: string[], dryRun = true) => service.import(
      { buffer: Buffer.from(`id;title;related_object_type;related_object_id\n${rows.join('\n')}`, 'utf8'), originalname: 'tasks.csv', mimetype: 'text/csv' } as Express.Multer.File,
      { dryRun, operation: 'upsert' } as any,
      { manager, tenantId, userId: null, isAdmin: true, access: { isAdmin: true, permissions: {} } },
    );
    const said = async (rows: string[], dryRun = true) => (await run(rows, dryRun)).errors.map((error) => [error.row, error.column, error.code, error.message]);

    const types = Object.keys(ids);
    for (const type of types) {
      for (const [label, id] of Object.entries({ 'no record': randomUUID(), 'another type': ids[type === 'project' ? 'contract' : 'project'], 'no id': 'PRJ-1' })) {
        const expected = [[2, 'related_object_id', 'CSV_REFERENCE_NOT_FOUND', `"${id}" was not found.`]];
        assert.deepEqual(await said([`;New;${type};${id}`]), expected, `${type}: ${label}`);
        assert.deepEqual(await said([`;New;${type};${id}`], false), expected, `${type}: ${label}, at the load`);
      }
    }
    assert.deepEqual((await said([`;New;project;${foreign}`])).map(([, , code]) => code), ['CSV_REFERENCE_NOT_FOUND'], 'a record of another workspace');

    reads.length = 0;
    assert.deepEqual(await said(types.flatMap((type) => [1, 2, 3].map((n) => `;New ${type} ${n};${type};${ids[type].toUpperCase()}`))), [], 'the records of the workspace');
    for (const table of ['portfolio_projects', 'contracts', 'spend_items', 'incidents']) {
      assert.equal(reads.filter((sql) => sql.includes(`FROM ${table} o WHERE`)).length, 1, `${table}: one read for the file`);
    }

    const untyped = [[2, 'related_object_type', 'CSV_TASK_OBJECT_TYPE_REQUIRED', 'Give related_object_type: the type of the record the task is linked to.']];
    for (const dryRun of [true, false]) {
      assert.deepEqual(await said([`;Untyped;;${ids.project}`], dryRun), untyped, 'an id without a type');
      const byName = await service.import(
        { buffer: Buffer.from('title;related_object_name\nUntyped;Intranet', 'utf8'), originalname: 'tasks.csv', mimetype: 'text/csv' } as Express.Multer.File,
        { dryRun, operation: 'upsert' } as any,
        { manager, tenantId, userId: null, isAdmin: true, access: { isAdmin: true, permissions: {} } },
      );
      assert.deepEqual(byName.errors.map((error) => error.code), ['CSV_TASK_OBJECT_TYPE_REQUIRED'], 'a name without a type');
    }
    assert.deepEqual(await said([`${linked};Renamed;;${gone}`]), [], 'the type the task has');

    const kept = await run([`${linked};Renamed;project;${gone}`], false);
    assert.deepEqual([kept.errors, kept.updated], [[], 1], 'the record the task has, gone since');
    assert.deepEqual((await said([`${linked};Renamed;contract;${gone}`])).map(([, , code]) => code), ['CSV_REFERENCE_NOT_FOUND'], 'its id under another type');
  });
}

void runSpecs('task-csv-object-by-id.integration.spec', [['testObjectById', testObjectById]]);
