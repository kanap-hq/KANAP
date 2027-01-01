import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import type { CsvImportParams, CsvImportResult } from '../../common/csv/csv-field.types';
import { TasksCsvService } from '../tasks-csv.service';
import { inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Two projects may each have a task of one title. A row without an id names its task by the title and the
// object it is linked to. Without an object column, the title alone names it, and a title of several tasks is
// refused; with blank object cells too, once no standalone task has the title. With the id, a row may move the
// task. Each test runs in a transaction rolled back.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const resolver = new CsvResolverService();
const service = new TasksCsvService(null as any, new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()));

const HEADER = 'title;related_object_type;related_object_name;labels';
const problems = (result: CsvImportResult) => result.errors.map(({ row, column, code }) => [row, column, code]);
const counts = (result: CsvImportResult) => [result.ok, result.inserted, result.updated, result.unchanged];

async function seed(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'task-csv-title');
  const projects: Record<string, string> = {};
  for (const [i, name] of ['Alpha', 'Beta'].entries()) {
    [{ id: projects[name] }] = await runner.query(
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, $2, $3, 'in_progress') RETURNING id`, [tenantId, 900 + i, name],
    );
  }
  let number = 900;
  const task = async (title: string, project: string | null): Promise<string> => (await runner.query(
    `INSERT INTO tasks (tenant_id, item_number, title, status, related_object_type, related_object_id) VALUES ($1, $2, $3, 'open', $4, $5) RETURNING id`,
    [tenantId, ++number, title, project && 'project', project && projects[project]],
  ))[0].id;
  const load = (lines: string[], params: Partial<CsvImportParams> = {}): Promise<CsvImportResult> => service.import(
    { buffer: Buffer.from(lines.join('\n'), 'utf8'), originalname: 'tasks.csv' } as Express.Multer.File,
    { dryRun: false, operation: 'upsert', ...params },
    { manager: runner.manager, tenantId, userId: null, isAdmin: true },
  );
  /** Every task of the workspace: its title, its project, its labels. */
  const stored = async (): Promise<string[]> => (await runner.query(
    `SELECT concat_ws(' / ', t.title, coalesce(p.name, 'standalone'), t.labels->>0) AS task
       FROM tasks t LEFT JOIN portfolio_projects p ON p.id = t.related_object_id WHERE t.tenant_id = $1 ORDER BY 1`, [tenantId],
  )).map((row: { task: string }) => row.task);
  return { tenantId, projects, task, load, stored };
}

/** The title of a task of another project: a new task, and the stored one stays where it is. */
async function testTitleOfAnotherProject() {
  await inRolledBackTransaction(async (runner) => {
    const { projects, task, load, stored } = await seed(runner);
    await task('Kickoff', 'Alpha');
    for (const dryRun of [true, false]) {
      const result = await load([HEADER, 'Kickoff;project;Beta;new'], { dryRun });
      assert.deepEqual([problems(result), counts(result)], [[], [true, 1, 0, 0]]);
    }
    assert.deepEqual(await stored(), ['Kickoff / Alpha', 'Kickoff / Beta / new']);
    // Each row then finds its own, by the object's name, or by its id alone.
    const both = await load([HEADER, 'kickoff;project;alpha;one', 'Kickoff;project;BETA;two']);
    assert.deepEqual([problems(both), counts(both)], [[], [true, 0, 2, 0]]);
    const byId = await load(['title;related_object_id;labels', `Kickoff;${projects.Beta.toUpperCase()};three`]);
    assert.deepEqual([problems(byId), counts(byId)], [[], [true, 0, 1, 0]]);
    assert.deepEqual(await stored(), ['Kickoff / Alpha / one', 'Kickoff / Beta / three']);
  });
}

/** Two new tasks of one title in two projects, and a standalone one: three tasks. The same object twice is a repeat. */
async function testSameTitleInOneFile() {
  await inRolledBackTransaction(async (runner) => {
    const { load, stored } = await seed(runner);
    const file = [HEADER, 'Kickoff;project;Alpha;one', 'Kickoff;project;Beta;two', 'Kickoff;;;three'];
    for (const dryRun of [true, false]) {
      const result = await load(file, { dryRun });
      assert.deepEqual([problems(result), counts(result)], [[], [true, 3, 0, 0]]);
    }
    assert.deepEqual(await stored(), ['Kickoff / Alpha / one', 'Kickoff / Beta / two', 'Kickoff / standalone / three']);
    assert.deepEqual(counts(await load(file)), [true, 0, 0, 3]);
    for (const repeated of [['Kickoff;project;Alpha;one', 'kickoff ;project;ALPHA;two'], ['Kickoff;;;one', 'Kickoff;;;two'], ['New;project;Beta;one', 'New;project;Beta;two']]) {
      assert.deepEqual((await load([HEADER, ...repeated], { dryRun: true })).errors.map(({ row, code }) => [row, code]), [[3, 'CSV_DUPLICATE_KEY']]);
    }
  });
}

/** A blank object says nothing of it: the standalone task of the title, else the only task that has it, which keeps its object. */
async function testBlankObject() {
  await inRolledBackTransaction(async (runner) => {
    const { task, load, stored } = await seed(runner);
    for (const [title, project] of [['Kickoff', 'Alpha'], ['Kickoff', null], ['Review', 'Alpha'], ['Closing', 'Alpha'], ['Closing', 'Beta']] as const) await task(title, project);
    const file = [HEADER, 'Kickoff;;;found', 'Review;;;kept', 'New;;;added'];
    for (const dryRun of [true, false]) {
      const result = await load(file, { dryRun });
      assert.deepEqual([problems(result), counts(result)], [[], [true, 1, 2, 0]]);
      const several = await load([HEADER, 'Closing;;;x'], { dryRun });
      assert.deepEqual(problems(several), [[2, 'title', 'CSV_UPDATE_TARGET_SHARED']]);
      assert.deepEqual(String(several.errors[0].params?.names).split(', ').sort(), ['T-904', 'T-905']);
    }
    assert.deepEqual(await stored(), ['Closing / Alpha', 'Closing / Beta', 'Kickoff / Alpha', 'Kickoff / standalone / found', 'New / standalone / added', 'Review / Alpha / kept']);
  });
}

/** A file that names the task of the project on another row, by its object or its id: the blank one is a standalone task of its own. */
async function testBlankBesideTheProjectsTask() {
  await inRolledBackTransaction(async (runner) => {
    const { task, load, stored } = await seed(runner);
    await task('Kickoff', 'Alpha');
    const id = await task('Review', 'Beta');
    const file = [`id;${HEADER}`, ';Kickoff;;;own', ';Kickoff;project;Alpha;one', `${id};Review;project;Beta;two`, ';Review;;;own'];
    for (const dryRun of [true, false]) {
      const result = await load(file, { dryRun });
      assert.deepEqual([problems(result), counts(result)], [[], [true, 2, 2, 0]]);
    }
    assert.deepEqual(await stored(), ['Kickoff / Alpha / one', 'Kickoff / standalone / own', 'Review / Beta / two', 'Review / standalone / own']);
    assert.deepEqual(counts(await load(file)), [true, 0, 0, 4]);
  });
}

/** No object column: the title alone, refused when several tasks have it. */
async function testTitleAlone() {
  await inRolledBackTransaction(async (runner) => {
    const { task, load, stored } = await seed(runner);
    await task('Kickoff', 'Alpha');
    await task('Review', 'Alpha');
    await task('Review', 'Beta');
    assert.deepEqual(counts(await load(['title;labels', 'Kickoff;found'])), [true, 0, 1, 0]);
    const several = await load(['title;labels', 'Review;found'], { dryRun: true });
    assert.deepEqual(problems(several), [[2, 'title', 'CSV_UPDATE_TARGET_SHARED']]);
    assert.deepEqual(String(several.errors[0].params?.names).split(', ').sort(), ['T-902', 'T-903']);
    assert.deepEqual(problems(await load(['title;labels', 'New;one', 'New;two'], { dryRun: true })).map(([row, , code]) => [row, code]), [[3, 'CSV_DUPLICATE_KEY']]);
    assert.deepEqual(await stored(), ['Kickoff / Alpha / found', 'Review / Alpha', 'Review / Beta']);
  });
}

/** With its id, a row moves its task; a second row may not take the same task by its former object. */
async function testIdMoves() {
  await inRolledBackTransaction(async (runner) => {
    const { task, load, stored } = await seed(runner);
    const id = await task('Kickoff', 'Alpha');
    const twice = await load([`id;${HEADER}`, `${id};Kickoff;project;Beta;one`, ';Kickoff;project;Alpha;two'], { dryRun: true });
    assert.deepEqual(twice.errors.map(({ row, code }) => [row, code]), [[3, 'CSV_DUPLICATE_KEY']]);
    for (const dryRun of [true, false]) {
      assert.deepEqual(counts(await load([`id;${HEADER}`, `${id};Kickoff;project;Beta;moved`], { dryRun })), [true, 0, 1, 0]);
    }
    assert.deepEqual(await stored(), ['Kickoff / Beta / moved']);
  });
}

/** `-` detaches the task its title names, as long as it is the only one. */
async function testDashByTitle() {
  await inRolledBackTransaction(async (runner) => {
    const { task, load, stored } = await seed(runner);
    await task('Kickoff', 'Alpha');
    await task('Review', 'Alpha');
    await task('Review', 'Beta');
    assert.deepEqual(problems(await load([HEADER, 'Review;-;-;x'], { dryRun: true })), [[2, 'title', 'CSV_UPDATE_TARGET_SHARED']]);
    assert.deepEqual(counts(await load([HEADER, 'Kickoff;-;-;free'])), [true, 0, 1, 0]);
    assert.deepEqual(await stored(), ['Kickoff / standalone / free', 'Review / Alpha', 'Review / Beta']);
  });
}

void runSpecs('task-csv-same-title.integration.spec', [
  ['the title of a task of another project', testTitleOfAnotherProject],
  ['one title in several projects of one file', testSameTitleInOneFile],
  ['a blank object', testBlankObject],
  ['a blank object beside the task of a project', testBlankBesideTheProjectsTask],
  ['the title alone without an object column', testTitleAlone],
  ['a row with the id moves its task', testIdMoves],
  ['a dash detaches the only task of the title', testDashByTitle],
]);
