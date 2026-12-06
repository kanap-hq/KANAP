// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import { TeamMemberConfig } from '../team-member-config.entity';
import { TeamMemberConfigService } from '../team-member-config.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The time a contributor logged is held by month, and the two readers of it (the month strip of
// their page and the average of the capacity card) name those months by a `YYYY-MM-DD` key. The
// keys and the bounds of the search travel as text, never as a `Date`: on a server outside UTC a
// Date lands on the day before and the month comes out at zero. This spec runs against the base;
// the run has to be made once per timezone for that to mean anything (the sibling spec
// `team-member-time-stats-timezone.spec.ts` holds the same ground without a base, under both).

const pad = (value: number) => String(value).padStart(2, '0');

/** The month key of a Date, on its UTC calendar. */
function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-01`;
}

/** The month key `months` months after `key`, both sides `YYYY-MM-DD`. */
function shiftMonth(key: string, months: number): string {
  const [year, month] = key.split('-').map(Number);
  return monthKey(new Date(Date.UTC(year, month - 1 + months, 1)));
}

async function seedContributor(runner: QueryRunner, tenantId: string) {
  const roleId = (await runner.query(
    `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Member') RETURNING id`,
    [tenantId],
  ))[0].id as string;
  const userId = (await runner.query(
    `INSERT INTO users (tenant_id, email, role_id, first_name, last_name)
     VALUES ($1, $2, $3, 'Ada', 'Martin') RETURNING id`,
    [tenantId, `months-${tenantId.slice(0, 8)}@example.test`, roleId],
  ))[0].id as string;
  const configId = (await runner.query(
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number)
     VALUES ($1, $2, 1) RETURNING id`,
    [tenantId, userId],
  ))[0].id as string;
  return { userId, configId };
}

async function seedMonth(runner: QueryRunner, tenantId: string, userId: string, month: string, hours: number) {
  await runner.query(
    `INSERT INTO user_time_monthly_aggregates
       (tenant_id, user_id, year_month, project_hours, other_hours, total_hours)
     VALUES ($1, $2, $3::date, $4, 0, $4)`,
    [tenantId, userId, month, hours],
  );
}

function service(runner: QueryRunner) {
  return new TeamMemberConfigService(
    runner.manager.getRepository(TeamMemberConfig), undefined as any, undefined as any, undefined as any,
  );
}

/** Two months of time: the one in progress and the one eleven months back, eight hours to a day. */
async function testTheMonthsInTheWindowAreTheOnesLogged() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'time-months');
    const { userId, configId } = await seedContributor(runner, tenantId);
    const current = monthKey(new Date());
    const oldest = shiftMonth(current, -11);
    await seedMonth(runner, tenantId, userId, current, 40);
    await seedMonth(runner, tenantId, userId, oldest, 80);

    const stats: any = await service(runner).getTimeStats(configId, { manager: runner.manager });
    assert.equal(stats.monthly.length, 12);
    assert.deepEqual(
      stats.monthly.map((month: any) => month.yearMonth),
      Array.from({ length: 12 }, (_, index) => shiftMonth(oldest, index)),
      'the twelve months, oldest first, ending on the month in progress',
    );
    assert.equal(stats.monthly[11].totalDays, 5, 'the month in progress is read');
    assert.equal(stats.monthly[0].totalDays, 10, 'eleven months back is read');
    assert.equal(stats.monthly[6].totalDays, 0, 'a month nothing was logged in stays at zero');
    assert.equal(stats.averageProjectDays, 5, 'the average reads the six months up to the one in progress');

    const all: any = await service(runner).getAllTimeStats(tenantId, { manager: runner.manager });
    assert.equal(all.stats[configId].avgProjectDays, 5, 'the capacity card reads the same six months');
  });
}

runSpecs('contributor time stats by month', [
  ['the months of the window are the months logged', testTheMonthsInTheWindowAreTheOnesLogged],
]).catch((err) => {
  console.error(err);
  process.exit(1);
});