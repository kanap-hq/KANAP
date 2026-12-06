import { spawnSync } from 'node:child_process';
import * as assert from 'node:assert/strict';
import { TeamMemberConfigService } from '../team-member-config.service';

// The month of the time logged comes out of a `date` column, and the month bounds go back to a
// `date` column. Neither may travel as a `Date`: the driver hands a `date` column over as a Date
// read at the server's local midnight, and serializes a Date parameter with the local offset, so
// on a server outside UTC either side lands on the day before and the month comes out at zero.
//
// This spec holds no database. Its manager stands in for the driver and does what the driver was
// measured to do (the two conversions below), so the month keys the service computes and matches
// are checked under a server timezone the process itself does not run in.

const ZONES = ['Europe/Paris', 'America/New_York'];
const CHILD_FLAG = 'TEAM_MEMBER_TIME_STATS_TZ_CHILD';

const CONFIG_ID = '11111111-1111-1111-1111-111111111111';
const TENANT_ID = '33333333-3333-3333-3333-333333333333';

const pad = (value: number) => String(value).padStart(2, '0');

/** The month key of a Date, on its UTC calendar (the way the service builds its months). */
function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-01`;
}

/** The month key `months` months after `key`, both sides `YYYY-MM-DD`. */
function shiftMonth(key: string, months: number): string {
  const [year, month] = key.split('-').map(Number);
  return monthKey(new Date(Date.UTC(year, month - 1 + months, 1)));
}

/** The calendar day of a Date on the machine's own clock. */
function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type Seed = { month: string; project: number; other: number };

/**
 * The aggregates the base holds: the current month, five and six months back (the six-month
 * average keeps the first, drops the second) and eleven months back (the twelve-month window
 * keeps it, the average drops it). Hours are multiples of eight, a day.
 */
function seededMonths(): Seed[] {
  const current = monthKey(new Date());
  return [
    { month: current, project: 40, other: 0 },
    { month: shiftMonth(current, -5), project: 24, other: 0 },
    { month: shiftMonth(current, -6), project: 16, other: 0 },
    { month: shiftMonth(current, -11), project: 80, other: 0 },
  ];
}

/** A manager over those aggregates, keeping every parameter the service handed over. */
function managerOver(rows: Seed[]) {
  const sent: unknown[][] = [];

  /** The day the base keeps for a bound it is given: text as written, a Date on its local day. */
  const boundInBase = (value: unknown): string => (
    typeof value === 'string' ? value : localDay(value as Date)
  );
  /** What the driver hands over for `year_month`: text where the query asks for text. */
  const yearMonthOf = (sql: string, month: string): unknown => {
    if (/to_char\(\s*year_month/.test(sql)) return month;
    const [year, m] = month.split('-').map(Number);
    return new Date(year, m - 1, 1);
  };
  const averageOf = (inRange: Seed[]): number | null => (inRange.length
    ? inRange.reduce((total, row) => total + row.project, 0) / inRange.length
    : null);

  return {
    sent,
    query: async (sql: string, params: unknown[] = []): Promise<any[]> => {
      sent.push(params);
      // The bounds sit at $2 and $3 for a person, at $1 and $2 for the whole tenant.
      const wholeTenant = sql.includes('portfolio_team_member_configs');
      const [from, to] = wholeTenant
        ? [boundInBase(params[0]), boundInBase(params[1])]
        : [boundInBase(params[1]), boundInBase(params[2])];
      const inRange = rows.filter((row) => row.month >= from && row.month <= to);
      const average = averageOf(inRange);
      if (wholeTenant) {
        return [{ config_id: CONFIG_ID, avg_project_hours: average, avg_total_hours: average }];
      }
      if (sql.includes('AVG(')) return [{ avg_project_hours: average }];
      return inRange.map((row) => ({
        year_month: yearMonthOf(sql, row.month),
        project_hours: row.project,
        other_hours: row.other,
        total_hours: row.project + row.other,
      }));
    },
  };
}

function serviceOver(rows: Seed[]) {
  const fake = managerOver(rows);
  // Only `query` and `getRepository` are reached; the rest of an EntityManager is not.
  const manager = { ...fake, getRepository: () => ({ findOne: async () => ({ id: CONFIG_ID, tenant_id: TENANT_ID }) }) } as any;
  const service = new TeamMemberConfigService(
    { manager } as any, undefined as any, undefined as any, undefined as any,
  );
  return { service, manager, sent: fake.sent };
}

async function checkZone(): Promise<void> {
  const current = monthKey(new Date());
  const { service, manager, sent } = serviceOver(seededMonths());
  const opts = { manager };

  const stats: any = await service.getTimeStats(CONFIG_ID, opts as any);

  assert.equal(stats.monthly.length, 12, 'twelve months');
  assert.equal(stats.monthly[0].yearMonth, shiftMonth(current, -11));
  assert.equal(stats.monthly[11].yearMonth, current);
  assert.equal(stats.monthly[11].totalDays, 5, 'the current month is counted');
  assert.equal(stats.monthly[6].totalDays, 3, 'five months back is counted');
  assert.equal(stats.monthly[5].totalDays, 2, 'six months back is counted, and left out of the average');
  assert.equal(stats.monthly[0].totalDays, 10, 'eleven months back is counted');
  assert.equal(stats.averageProjectDays, 4, 'the average reads the six-month window');

  const all: any = await service.getAllTimeStats(TENANT_ID, opts as any);
  assert.equal(all.stats[CONFIG_ID].avgProjectDays, 4, 'the capacity card reads the same window');

  // No month leaves the service as a Date either way: the bounds travel as `YYYY-MM-DD` text.
  for (const params of sent) {
    for (const value of params) {
      assert.ok(!(value instanceof Date), `a month leaves the service as a Date: ${String(value)}`);
    }
  }
}

async function main(): Promise<void> {
  if (process.env[CHILD_FLAG] === '1') {
    await checkZone();
    return;
  }
  // This file again, from the start: the source under ts-node, the compiled file under the CI
  // runner, which is why the child gets the TypeScript loader only for the source.
  const entry = __filename;
  const loader = entry.endsWith('.ts') ? ['-r', require.resolve('ts-node/register')] : [];
  for (const zone of ZONES) {
    const run = spawnSync(process.execPath, [...loader, entry], {
      env: { ...process.env, TZ: zone, [CHILD_FLAG]: '1' },
      encoding: 'utf8',
      timeout: 120_000,
    });
    assert.equal(run.status, 0, `${zone}: the month keys are wrong\n${run.stdout}${run.stderr}`);
  }
}

main()
  .then(() => console.log('team-member time stats: month keys ok under Europe/Paris and America/New_York'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });