// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItemNumberService } from '../../common/item-number.service';
import { closeMarkdownWorkers } from '../../common/markdown-worker';
import {
  inRolledBackTransaction,
  managedDocumentServices,
  seedCreationTenant,
} from '../../common/creation/__tests__/creation-cancel.fixtures';
import { PortfolioProjectsCrudService } from '../services/portfolio-projects-crud.service';
import { PortfolioCostBaselinesService } from '../portfolio-cost-baselines.service';
import { costsService } from './costs.fixtures';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { portfolioProjectCsvConfig } from '../portfolio-project-csv.config';

// The constraints of a project on its schedule, in the service every path writes through (the
// project page, Kad, the conversion of a request):
// - the scheduling mode is one of two values, `collaborative` by default; another value is refused,
//   and a blank or null one keeps the stored mode on an update;
// - a "not before" date after the deadline is refused (equal days are accepted), on the resulting
//   values: at creation, at the conversion of a request, and on an update of one of the two dates
//   compared with the other one stored. The refusal is a 400 coded `not_before_after_deadline`
//   with its two days;
// - a date field (the planned dates, the deadline, the "not before" date) holds a real day or
//   nothing: anything else is a 400 `date_invalid` naming the field, never a database error; a
//   date-time keeps its day, as the database's cast does.
// The projects import writes the projects itself: it reads the three columns (the mode by its code
// or its name in any language) and refuses the same dates on a row's resulting values; the export
// writes them.

function crudFor(runner: QueryRunner) {
  return new PortfolioProjectsCrudService(
    undefined as any,
    undefined as any,
    new AuditService(runner.manager.getRepository(AuditLog)),
    { calculateEffortFromCriteria: async () => ({ estimated_effort_it: null, estimated_effort_business: null }) } as any,
    { getProjectRecipients: async () => [], notifyStatusChange: () => undefined, notifyTeamAdded: () => undefined } as any,
    new ItemNumberService() as any,
    managedDocumentServices(runner.manager),
    new PortfolioCostBaselinesService(costsService(runner)),
  );
}

async function refusedAs(run: () => Promise<unknown>, check: (response: any) => void) {
  await assert.rejects(run, (err: unknown) => {
    assert.ok(err instanceof BadRequestException, `expected 400, got ${err}`);
    check(err.getResponse());
    return true;
  });
}

const refusedDates = (notBefore: string, deadline: string) => (response: any) => {
  assert.equal(response.code, 'not_before_after_deadline');
  assert.deepEqual(response.params, { notBefore, deadline });
};

async function stored(runner: QueryRunner, id: string) {
  const [row] = await runner.query(
    `SELECT scheduling_mode, to_char(deadline, 'YYYY-MM-DD') AS deadline, to_char(not_before, 'YYYY-MM-DD') AS not_before
       FROM portfolio_projects WHERE id = $1`,
    [id],
  );
  return row as { scheduling_mode: string; deadline: string | null; not_before: string | null };
}

async function testSchedulingMode() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, creatorId } = await seedCreationTenant(runner, { portfolio_projects: 'member' });
    const crud = crudFor(runner);
    const opts = { manager: runner.manager };

    const plain: { id: string } = await crud.create({ name: 'Default mode', origin: 'fast_track' } as any, tenantId, creatorId, opts);
    assert.equal((await stored(runner, plain.id)).scheduling_mode, 'collaborative', 'a new project works together by default');
    const blank: { id: string } = await crud.create({ name: 'Blank mode', origin: 'fast_track', scheduling_mode: '' } as any, tenantId, creatorId, opts);
    assert.equal((await stored(runner, blank.id)).scheduling_mode, 'collaborative', 'a blank mode at creation is the default');
    await refusedAs(
      () => crud.create({ name: 'Manual mode', origin: 'fast_track', scheduling_mode: 'manual' } as any, tenantId, creatorId, opts),
      (response) => assert.match(String(response.message), /scheduling mode: manual/),
    );

    await crud.update(plain.id, { scheduling_mode: 'independent' } as any, tenantId, creatorId, opts);
    assert.equal((await stored(runner, plain.id)).scheduling_mode, 'independent');
    for (const value of ['', null]) {
      await crud.update(plain.id, { scheduling_mode: value } as any, tenantId, creatorId, opts);
      assert.equal((await stored(runner, plain.id)).scheduling_mode, 'independent', `${JSON.stringify(value)} keeps the stored mode`);
    }
    await refusedAs(
      () => crud.update(plain.id, { scheduling_mode: 'manual' } as any, tenantId, creatorId, opts),
      (response) => assert.match(String(response.message), /scheduling mode: manual/),
    );
    for (const value of [[], ['collaborative'], { mode: 'collaborative' }, 1]) {
      await refusedAs(
        () => crud.update(plain.id, { scheduling_mode: value } as any, tenantId, creatorId, opts),
        (response) => assert.match(String(response.message), /^Invalid scheduling mode\. Use/),
      );
    }
    assert.equal((await stored(runner, plain.id)).scheduling_mode, 'independent', 'a refused mode writes nothing');
  });
}

async function testDatesAtCreationAndUpdate() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, creatorId } = await seedCreationTenant(runner, { portfolio_projects: 'member' });
    const crud = crudFor(runner);
    const opts = { manager: runner.manager };

    await refusedAs(
      () => crud.create({ name: 'Late start', origin: 'fast_track', not_before: '2027-04-01', deadline: '2027-03-31' } as any, tenantId, creatorId, opts),
      refusedDates('2027-04-01', '2027-03-31'),
    );
    const [{ count }] = await runner.query(`SELECT count(*)::int AS count FROM portfolio_projects WHERE tenant_id = $1 AND name = 'Late start'`, [tenantId]);
    assert.equal(count, 0, 'a refused creation writes nothing');

    const project: { id: string } = await crud.create(
      { name: 'Same day', origin: 'fast_track', not_before: '2027-03-31', deadline: '2027-03-31' } as any, tenantId, creatorId, opts,
    );
    assert.deepEqual(await stored(runner, project.id), { scheduling_mode: 'collaborative', deadline: '2027-03-31', not_before: '2027-03-31' }, 'equal days are accepted');

    // One date sent, compared with the other one stored.
    await refusedAs(
      () => crud.update(project.id, { not_before: '2027-04-15' } as any, tenantId, creatorId, opts),
      refusedDates('2027-04-15', '2027-03-31'),
    );
    await refusedAs(
      () => crud.update(project.id, { deadline: '2027-03-30' } as any, tenantId, creatorId, opts),
      refusedDates('2027-03-31', '2027-03-30'),
    );
    assert.deepEqual(await stored(runner, project.id), { scheduling_mode: 'collaborative', deadline: '2027-03-31', not_before: '2027-03-31' }, 'a refused update writes nothing');

    await crud.update(project.id, { deadline: '2027-06-30' } as any, tenantId, creatorId, opts);
    await crud.update(project.id, { not_before: '2027-06-30' } as any, tenantId, creatorId, opts);
    await crud.update(project.id, { deadline: null } as any, tenantId, creatorId, opts);
    assert.deepEqual(await stored(runner, project.id), { scheduling_mode: 'collaborative', deadline: null, not_before: '2027-06-30' }, 'a later deadline, an equal start, then no deadline');
  });
}

const refusedDay = (field: string, value: string) => (response: any) => {
  assert.equal(response.code, 'date_invalid');
  assert.deepEqual(response.params, { field });
  assert.ok(!String(response.message).includes(value), `the refusal does not quote ${value}`);
};

async function testMalformedDates() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, creatorId } = await seedCreationTenant(runner, { portfolio_projects: 'member', portfolio_requests: 'member' });
    const crud = crudFor(runner);
    const opts = { manager: runner.manager };
    for (const value of ['garbage', '2027-02-30', '2026-13-40', '9999-99-99']) {
      await refusedAs(() => crud.create({ name: `Bad ${value}`, origin: 'fast_track', deadline: value } as any, tenantId, creatorId, opts), refusedDay('deadline', value));
    }
    await refusedAs(() => crud.create({ name: 'Bad number', origin: 'fast_track', planned_start: 20270331 } as any, tenantId, creatorId, opts), refusedDay('planned_start', '20270331'));

    const project: { id: string } = await crud.create(
      { name: 'Day kept', origin: 'fast_track', deadline: '2027-03-31T10:30:00Z', not_before: '2027-01-04' } as any, tenantId, creatorId, opts,
    );
    assert.deepEqual(await stored(runner, project.id), { scheduling_mode: 'collaborative', deadline: '2027-03-31', not_before: '2027-01-04' }, 'a date-time keeps its day');
    // With a stored "not before", a malformed deadline is a malformed date, never a late one.
    await refusedAs(() => crud.update(project.id, { deadline: '2026-13-40' } as any, tenantId, creatorId, opts), refusedDay('deadline', '2026-13-40'));
    for (const field of ['planned_start', 'planned_end', 'not_before']) {
      await refusedAs(() => crud.update(project.id, { [field]: '2027-02-30' } as any, tenantId, creatorId, opts), refusedDay(field, '2027-02-30'));
    }
    assert.deepEqual(await stored(runner, project.id), { scheduling_mode: 'collaborative', deadline: '2027-03-31', not_before: '2027-01-04' }, 'a refused update writes nothing');

    const [request] = await runner.query(
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, current_situation, expected_benefits,
         criteria_values, feasibility_review, priority_override, created_at, updated_at)
       VALUES ($1, 302, 'Approved request', 'approved', 'Situation', 'Benefits', '{}'::jsonb, '{}'::jsonb, false, now(), now())
       RETURNING id`,
      [tenantId],
    );
    await refusedAs(() => crud.convertFromRequest(request.id, { not_before: 'garbage' } as any, tenantId, creatorId, opts), refusedDay('not_before', 'garbage'));
    const [{ count }] = await runner.query(`SELECT count(*)::int AS count FROM portfolio_projects WHERE tenant_id = $1 AND name LIKE 'Bad %'`, [tenantId]);
    assert.equal(count, 0, 'a refused creation writes nothing');
  });
}

async function testDatesAtConversion() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, creatorId } = await seedCreationTenant(runner, { portfolio_projects: 'member', portfolio_requests: 'member' });
    const crud = crudFor(runner);
    const [request] = await runner.query(
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, current_situation, expected_benefits,
         criteria_values, feasibility_review, priority_override, target_delivery_date, created_at, updated_at)
       VALUES ($1, 301, 'Approved request', 'approved', 'Situation', 'Benefits', '{}'::jsonb, '{}'::jsonb, false, '2027-01-31', now(), now())
       RETURNING id`,
      [tenantId],
    );
    await refusedAs(
      () => crud.convertFromRequest(request.id, { not_before: '2027-02-01', deadline: '2027-01-31' } as any, tenantId, creatorId, { manager: runner.manager }),
      refusedDates('2027-02-01', '2027-01-31'),
    );
    const [row] = await runner.query(`SELECT status FROM portfolio_requests WHERE id = $1`, [request.id]);
    assert.equal(row.status, 'approved', 'a refused conversion leaves the request as it was');
  });
}

function csvFile(text: string): Express.Multer.File {
  const content = '\ufeff' + text;
  return { buffer: Buffer.from(content, 'utf8'), originalname: 'projects.csv', mimetype: 'text/csv', size: content.length } as Express.Multer.File;
}

async function testImportAndExport() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId } = await seedCreationTenant(runner, { portfolio_projects: 'member' });
    const importer = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
    const ctx = { manager: runner.manager, tenantId, userId: null, isAdmin: true };
    const load = (text: string) => importer.import(portfolioProjectCsvConfig, csvFile(text), { dryRun: false, operation: 'upsert' }, ctx);
    const row = async (name: string) => {
      const [found] = await runner.query(`SELECT id FROM portfolio_projects WHERE tenant_id = $1 AND name = $2`, [tenantId, name]);
      return stored(runner, found.id);
    };

    const created = await load('name;deadline;not_before;scheduling_mode\nCellar A;2027-03-31;2027-01-04;Chacun pour soi\nCellar B;;;');
    assert.equal(created.ok, true, JSON.stringify(created.errors));
    assert.equal(created.inserted, 2);
    assert.deepEqual(await row('Cellar A'), { scheduling_mode: 'independent', deadline: '2027-03-31', not_before: '2027-01-04' }, 'the French word of the mode is read');
    assert.deepEqual(await row('Cellar B'), { scheduling_mode: 'collaborative', deadline: null, not_before: null }, 'a blank mode is the default');

    // One date changed, compared with the other one stored.
    const refused = await load('name;not_before\nCellar A;2027-04-15');
    assert.equal(refused.ok, false);
    assert.deepEqual(refused.errors.map((error: any) => [error.column, error.code]), [['not_before', 'not_before_after_deadline']]);
    assert.deepEqual(await row('Cellar A'), { scheduling_mode: 'independent', deadline: '2027-03-31', not_before: '2027-01-04' }, 'a refused row writes nothing');
    const moved = await load('name;deadline;scheduling_mode\nCellar A;2027-06-30;Together');
    assert.equal(moved.ok, true, JSON.stringify(moved.errors));
    assert.deepEqual(await row('Cellar A'), { scheduling_mode: 'collaborative', deadline: '2027-06-30', not_before: '2027-01-04' }, 'the stored start is kept');

    const entities = await runner.query(`SELECT * FROM portfolio_projects WHERE tenant_id = $1 AND name = 'Cellar A'`, [tenantId]);
    const exported = await new CsvExportService(new CsvResolverService()).export(portfolioProjectCsvConfig, entities, {
      manager: runner.manager, tenantId, language: 'en', fields: ['name', 'deadline', 'not_before', 'scheduling_mode'],
    });
    const lines = String(exported.content).replace(/^\ufeff/, '').trim().split(/\r?\n/);
    assert.deepEqual(lines, ['Name,Deadline,Not before,Scheduling mode', 'Cellar A,2027-06-30,2027-01-04,collaborative']);
  });
}

async function main() {
  await dataSource.initialize();
  try {
    await testSchedulingMode();
    console.log('  ok testSchedulingMode');
    await testDatesAtCreationAndUpdate();
    console.log('  ok testDatesAtCreationAndUpdate');
    await testDatesAtConversion();
    console.log('  ok testDatesAtConversion');
    await testMalformedDates();
    console.log('  ok testMalformedDates');
    await testImportAndExport();
    console.log('  ok testImportAndExport');
  } finally {
    await dataSource.destroy();
    await closeMarkdownWorkers();
  }
  console.log('project-scheduling-constraints.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
