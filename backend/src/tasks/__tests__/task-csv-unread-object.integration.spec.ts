import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import type { CsvCallerAccess } from '../../common/csv/csv-field.types';
import { TasksCsvService } from '../tasks-csv.service';
import { inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// A task import links a task to a record of a module the person reads only. A row that gives another
// record is refused by the same words whether that record exists or not, at the check as at the load;
// a row that keeps the record its task has passes, so that an export reads back.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const resolver = new CsvResolverService();
const service = new TasksCsvService(null as any, new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()));

/** The shipped role that imports tasks without reading any other module. */
const TASKS_ONLY: CsvCallerAccess = { isAdmin: false, permissions: { tasks: 'admin' } };
const TASKS_AND_PROJECTS: CsvCallerAccess = { isAdmin: false, permissions: { tasks: 'admin', portfolio_projects: 'reader' } };

async function testUnreadObject() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-csv-unread-object');
    const insert = async (sql: string, params: unknown[]) => (await runner.query(`${sql} RETURNING id`, params))[0].id as string;
    const project = (name: string, number: number) => insert(`INSERT INTO portfolio_projects (tenant_id, name, item_number) VALUES ($1, $2, $3)`, [tenantId, name, number]);
    const alpha = await project('Projet Alpha', 1);
    const beta = await project('Projet Beta', 2);
    const task = (title: string, number: number, projectId: string | null) => insert(
      `INSERT INTO tasks (tenant_id, item_number, title, status, related_object_type, related_object_id, viewer_ids, owner_ids) VALUES ($1, $2, $3, 'open', $4, $5, '[]'::jsonb, '[]'::jsonb)`,
      [tenantId, number, title, projectId ? 'project' : null, projectId]);
    const linked = await task('Linked', 10, alpha);
    const alone = await task('Alone', 11, null);
    const run = async (row: string, access: CsvCallerAccess, dryRun = true) => service.import(
      { buffer: Buffer.from(`id;title;related_object_type;related_object_id;related_object_name\n${row}`, 'utf8'), originalname: 'tasks.csv', mimetype: 'text/csv' } as Express.Multer.File,
      { dryRun, operation: 'upsert' } as any,
      { manager: runner.manager, tenantId, userId: null, isAdmin: false, access },
    );
    const said = async (row: string, dryRun = true) => (await run(row, TASKS_ONLY, dryRun)).errors.map((error) => [error.code, error.message, error.params]);

    const refused = await said(';New;project;;Projet Beta');
    assert.deepEqual(refused.map(([code]) => code), ['CSV_TASK_OBJECT_NOT_READABLE']);
    for (const [label, row] of Object.entries({
      'a new task, a name that does not exist': ';New;project;;Projet Inconnu',
      'a new task, an id': `;New;project;${beta};`,
      'a new task, an id that does not exist': `;New;project;${randomUUID()};`,
      'a task moved by a name': `${linked};Linked;project;;Projet Beta`,
      'a task moved by a name that does not exist': `${linked};Linked;project;;Projet Inconnu`,
      'a task moved by an id': `${linked};Linked;project;${beta};`,
      'a task alone, linked by a name': `${alone};Alone;project;;Projet Beta`,
      'another type': `${linked};Linked;contract;;Contrat Inconnu`,
      'an incident by an id': `;New;incident;${randomUUID()};`,
    })) assert.deepEqual(await said(row), refused, label);
    assert.deepEqual(await said(`${linked};Linked;project;;Projet Beta`, false), refused, 'at the load');
    assert.equal((await runner.query(`SELECT related_object_id FROM tasks WHERE id = $1`, [linked]))[0].related_object_id, alpha);

    for (const [label, row] of Object.entries({
      'the record of the task, by its id': `${linked};Renamed;project;${alpha};`,
      'the record of the task, by its name': `${linked};Renamed;project;;Projet Alpha`,
      'the record of the task, left blank as in an export': `${linked};Renamed;project;;`,
      'a task alone': `${alone};Renamed;;;`,
      'a new task alone': ';New;;;',
    })) {
      const result = await run(row, TASKS_ONLY);
      assert.deepEqual([result.errors, result.updated + result.inserted], [[], 1], label);
    }

    const allowed = await run(`${linked};Linked;project;;Projet Beta`, TASKS_AND_PROJECTS, false);
    assert.deepEqual([allowed.errors, allowed.updated], [[], 1], 'with the read of the projects');
    assert.equal((await runner.query(`SELECT related_object_id FROM tasks WHERE id = $1`, [linked]))[0].related_object_id, beta);
  });
}

void runSpecs('task-csv-unread-object.integration.spec', [['testUnreadObject', testUnreadObject]]);
