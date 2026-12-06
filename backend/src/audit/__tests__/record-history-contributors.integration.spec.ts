// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { AuditService } from '../audit.service';
import { TeamMemberConfigService } from '../../portfolio/team-member-config.service';
import {
  RecordHistoryService,
  type RecordHistoryContext,
  type RecordHistoryItem,
  type RecordHistoryPage,
} from '../record-history.service';
import { audit, seedPerson, type Person } from './record-history.fixtures';

// A contributor's history (Portfolio › Contributors, its History tab): its creation and its
// changes as the page names them, the team and the contract type by their names (a deleted one
// said deleted), the notes and the skills said changed without their content. Who reads it: whoever reads the page, a reader of the portfolio
// settings for any contributor, and the person on their own page (`/portfolio/contributors/me`)
// with any right of the portfolio; a reader of the portfolio without its settings is refused on
// another person's contributor, a person without any portfolio right on their own.
// A contract type KANAP ships comes with its code while it is built in and keeps its shipped name,
// so the page names it in the reader's language as the contributor's page does; a renamed built-in
// type or a type of the workspace comes by its name alone.
// The modification date: a save through the service that changes nothing keeps it, a change
// takes the transaction's time (the trigger, the service no longer writes it).
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

type Seeded = {
  tenantId: string;
  other: string;
  own: string;
  outsider: string;
  foreign: string;
  settingsReader: Person;
  portfolioReader: Person;
  owner: Person;
  nobody: Person;
};

const SETTINGS_READER = { portfolio_settings: 'reader' } as const;
const TASKS_READER = { tasks: 'reader' } as const;
const BUDGET_READER = { budget: 'reader' } as const;
const OLD = '2020-01-02T03:04:05.000Z';
const DELETED_TEAM = '2f4f0e2c-1f8e-4c0c-9a37-2f8a8f3e6b21';

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return row.id as string;
}

async function inTenant<T>(tenantId: string, fn: (runner: QueryRunner) => Promise<T>): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    return await fn(runner);
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

function readPage(person: Person, tenantId: string, id: string, permissions: Record<string, string>): Promise<RecordHistoryPage> {
  return inTenant(tenantId, (runner) => {
    const ctx: RecordHistoryContext = { tenantId, userId: person.id, isAdmin: false, permissions, manager: runner.manager };
    return new RecordHistoryService().list(ctx, 'portfolio_team_member_configs', id, { limit: '100' });
  });
}

async function refusal(work: Promise<unknown>): Promise<{ status: number; code?: string }> {
  try {
    await work;
  } catch (error: any) {
    const response = typeof error?.getResponse === 'function' ? error.getResponse() : null;
    return { status: typeof error?.getStatus === 'function' ? error.getStatus() : 0, code: response?.code };
  }
  assert.fail('the read was refused');
}

function lines(item: RecordHistoryItem): string[] {
  return item.changes.map((change) => {
    if (change.text) return `${change.field} ${change.text}`;
    const side = (value: unknown) => {
      if (!value || typeof value !== 'object') return String(value);
      const reference = value as { label?: string; deleted?: boolean; kind?: string };
      if (reference.deleted) return `deleted ${reference.kind}`;
      return reference.label ?? JSON.stringify(value);
    };
    const parts = [change.field];
    if ('before' in change && 'after' in change) parts.push(`${side(change.before)} -> ${side(change.after)}`);
    else if ('after' in change) parts.push(side(change.after));
    else if ('before' in change) parts.push(side(change.before));
    return parts.join(' ');
  }).sort();
}

/** A contributor row of `userId`, as the service stores it. */
async function seedContributor(runner: QueryRunner, tenantId: string, userId: string, itemNumber: number): Promise<string> {
  return one(
    runner,
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, notes, updated_at) VALUES ($1, $2, $3, 'Initial', $4) RETURNING id`,
    [tenantId, userId, itemNumber, OLD],
  );
}

async function testEntries(seeded: Seeded) {
  const page = await readPage(seeded.settingsReader, seeded.tenantId, seeded.other, SETTINGS_READER);
  assert.deepEqual(page.items.map((item) => ({ action: item.action, lines: lines(item) })), [
    {
      action: 'update',
      lines: [
        'areas_of_expertise areasOfExpertiseChanged',
        'default_source_id null -> Strategic plan',
        'employment_type_id Employee -> Contractor',
        'manager_user_id null -> Grace Hopper',
        'notes notesChanged',
        'project_availability 5 -> 3',
        'skills skillsChanged',
        'team_id deleted portfolio_team -> Data',
      ],
    },
    { action: 'create', lines: ['project_availability 5'] },
  ]);
  const text = JSON.stringify(page);
  for (const raw of ['manual', 'Confidential note', 'Networks']) {
    assert.ok(!text.includes(raw), `${raw}: never shown`);
  }
  console.log('  creation and changes in the page\'s words, team and contract type by name, notes and skills said changed: OK');
}

async function testWhoReads(seeded: Seeded) {
  assert.ok((await readPage(seeded.settingsReader, seeded.tenantId, seeded.own, SETTINGS_READER)).items.length > 0, 'a reader of the settings reads any contributor');
  assert.ok((await readPage(seeded.owner, seeded.tenantId, seeded.own, TASKS_READER)).items.length > 0, 'the person reads their own contributor with any right of the portfolio');
  assert.deepEqual(
    await refusal(readPage(seeded.portfolioReader, seeded.tenantId, seeded.own, TASKS_READER)),
    { status: 403, code: 'MODULE_RIGHT_REQUIRED' },
    'a reader of the portfolio without its settings does not read another person\'s contributor',
  );
  assert.deepEqual(
    await refusal(readPage(seeded.owner, seeded.tenantId, seeded.other, TASKS_READER)),
    { status: 403, code: 'MODULE_RIGHT_REQUIRED' },
    'nor does the person on a contributor that is not theirs',
  );
  assert.deepEqual(
    await refusal(readPage(seeded.nobody, seeded.tenantId, seeded.outsider, BUDGET_READER)),
    { status: 403, code: 'MODULE_RIGHT_REQUIRED' },
    'a person without any right of the portfolio does not read even their own contributor',
  );
  assert.equal((await refusal(readPage(seeded.settingsReader, seeded.tenantId, seeded.foreign, SETTINGS_READER))).status, 404, 'a contributor of another workspace is not found');
  console.log('  settings reader, own page, portfolio reader 403, no portfolio right 403, other workspace 404: OK');
}

/** The contract types of one entry: a shipped one with its code, the others by their name alone. */
async function testShippedNames(seeded: Seeded) {
  const page = await readPage(seeded.settingsReader, seeded.tenantId, seeded.own, SETTINGS_READER);
  const change = page.items.flatMap((item) => item.changes).filter((entry) => entry.field === 'employment_type_id');
  assert.deepEqual(change.map((entry) => [entry.before, entry.after].map((side) => {
    const { label, code } = side as { label: string; code?: string };
    return code ? `${label} (${code})` : label;
  }).join(' -> ')).sort(), [
    'Internal (internal) -> Salaried',
    'Salaried -> External',
  ]);
  console.log('  a shipped contract type with its code, a renamed or own one by its name alone: OK');
}

/** The date through the service: a save without a change keeps it, a change takes now(). */
async function testDate(seeded: Seeded) {
  const service = new TeamMemberConfigService(null as any, new AuditService(null as any), null as any, null as any);
  const dated = async (runner: QueryRunner) => {
    const [row] = await runner.query(
      `SELECT to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at, updated_at = now() AS now FROM portfolio_team_member_configs WHERE id = $1`,
      [seeded.outsider],
    );
    return row as { at: string; now: boolean };
  };
  await inTenant(seeded.tenantId, async (runner) => {
    const audits = async () => Number((await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND record_id = $2`, [seeded.tenantId, seeded.outsider]))[0].n);
    const before = await audits();
    const unchanged = await service.update(seeded.outsider, { notes: 'Initial' }, seeded.nobody.id, { manager: runner.manager });
    assert.equal((await dated(runner)).at, OLD, 'a save that changes nothing keeps the date');
    assert.equal(await audits(), before, 'and writes no history entry');
    assert.equal(new Date(unchanged.updated_at).toISOString(), OLD, 'the service no longer writes the date');
    await service.update(seeded.outsider, { notes: 'Changed' }, seeded.nobody.id, { manager: runner.manager });
    assert.equal((await dated(runner)).now, true, 'a change takes the time of its transaction');
    assert.equal(await audits(), before + 1, 'with its history entry');
  });
  console.log('  a save without a change keeps the date, a change takes now(): OK');
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('record-history-contributors');
  const foreignTenantId = await createRaceTenant('record-history-contributors-foreign');
  try {
    const foreign = await seed(foreignTenantId, async (runner) => {
      const person = await seedPerson(runner, foreignTenantId, { first: 'Far', last: 'Away' }, SETTINGS_READER);
      return seedContributor(runner, foreignTenantId, person.id, 1);
    });
    const seeded = await seed(tenantId, async (runner): Promise<Seeded> => {
      const settingsReader = await seedPerson(runner, tenantId, { first: 'Sam', last: 'Settings' }, SETTINGS_READER);
      const portfolioReader = await seedPerson(runner, tenantId, { first: 'Pia', last: 'Portfolio' }, TASKS_READER);
      const owner = await seedPerson(runner, tenantId, { first: 'Olga', last: 'Owner' }, TASKS_READER);
      const nobody = await seedPerson(runner, tenantId, { first: 'Nils', last: 'Nobody' }, BUDGET_READER);
      const manager = await seedPerson(runner, tenantId, { first: 'Grace', last: 'Hopper' }, TASKS_READER);
      const sourceId = await one(runner, `INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Strategic plan') RETURNING id`, [tenantId]);
      const teamId = await one(runner, `INSERT INTO portfolio_teams (tenant_id, name) VALUES ($1, 'Data') RETURNING id`, [tenantId]);
      const employeeId = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name) VALUES ($1, 'Employee') RETURNING id`, [tenantId]);
      const contractorId = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name) VALUES ($1, 'Contractor') RETURNING id`, [tenantId]);
      // A shipped type kept as shipped, a shipped type renamed, and a type of the workspace named as a shipped one.
      const internalId = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, is_system) VALUES ($1, 'Internal', true) RETURNING id`, [tenantId]);
      const salariedId = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, is_system) VALUES ($1, 'Salaried', true) RETURNING id`, [tenantId]);
      const externalId = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, is_system) VALUES ($1, 'External', false) RETURNING id`, [tenantId]);
      const other = await seedContributor(runner, tenantId, portfolioReader.id, 1);
      const own = await seedContributor(runner, tenantId, owner.id, 2);
      const outsider = await seedContributor(runner, tenantId, nobody.id, 3);
      // The payloads the service writes: the whole row before and after.
      const row = (overrides: Record<string, unknown>, id: string, userId: string) => ({
        id, tenant_id: tenantId, user_id: userId, item_number: 1, areas_of_expertise: [], skills: [], project_availability: 5,
        notes: null, team_id: null, manager_user_id: null, manager_source: null, employment_type_id: null,
        default_source_id: null, default_category_id: null, default_stream_id: null, default_company_id: null,
        created_at: OLD, updated_at: OLD, ...overrides,
      });
      for (const [id, userId] of [[other, portfolioReader.id], [own, owner.id], [outsider, nobody.id]] as const) {
        await audit(runner, { table: 'portfolio_team_member_configs', recordId: id, action: 'create', before: null, after: row({}, id, userId) });
      }
      await audit(runner, {
        table: 'portfolio_team_member_configs', recordId: other, action: 'update',
        // The team before was deleted since: the entry says so.
        before: row({ team_id: DELETED_TEAM, employment_type_id: employeeId }, other, portfolioReader.id),
        after: row({
          areas_of_expertise: ['Networks'],
          skills: [{ skill_id: '6a0c7a8e-0f53-4a51-9d1c-0d4b4b0e1a11', proficiency: 3 }],
          project_availability: 3,
          notes: 'Confidential note',
          team_id: teamId,
          manager_user_id: manager.id,
          manager_source: 'manual',
          employment_type_id: contractorId,
          default_source_id: sourceId,
          updated_at: '2026-01-01T00:00:00.000Z',
        }, other, portfolioReader.id),
      });
      await audit(runner, {
        table: 'portfolio_team_member_configs', recordId: own, action: 'update',
        before: row({ employment_type_id: internalId }, own, owner.id),
        after: row({ employment_type_id: salariedId }, own, owner.id),
      });
      await audit(runner, {
        table: 'portfolio_team_member_configs', recordId: own, action: 'update',
        before: row({ employment_type_id: salariedId }, own, owner.id),
        after: row({ employment_type_id: externalId }, own, owner.id),
      });
      return { tenantId, other, own, outsider, foreign, settingsReader, portfolioReader, owner, nobody };
    });
    console.log('record history of a contributor');
    await testEntries(seeded);
    await testWhoReads(seeded);
    await testShippedNames(seeded);
    await testDate(seeded);
    console.log('record-history-contributors.integration.spec: ok');
  } finally {
    await dropRaceTenant(tenantId);
    await dropRaceTenant(foreignTenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
