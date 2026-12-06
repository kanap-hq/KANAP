import { spawnSync } from 'node:child_process';
import * as assert from 'node:assert/strict';
import { TasksDeleteService } from '../tasks-delete.service';
import { UserTimeAggregateService } from '../../portfolio/services/user-time-aggregate.service';

// A task delete reads the months of its time entries before the entries go (they cascade with
// the task) and recalculates each of those months after. The month is read out of a `date`
// column and written back into one (`user_time_monthly_aggregates.year_month`): it may not
// travel as a `Date`. The driver hands a `date` column over as a Date read at the server's local
// midnight, and serializes a Date parameter with the local offset, so on a server outside UTC the
// aggregate lands on the month before (ahead of UTC) or on a day of the month before (behind UTC).
//
// This spec holds no database. Its manager stands in for the driver and does what the driver was
// measured to do (the two conversions below), so the month the delete's recalculation writes is
// checked under a server timezone the process itself does not run in.

const ZONES = ['Europe/Paris', 'America/New_York'];
const CHILD_FLAG = 'TASKS_DELETE_TZ_CHILD';

const TENANT_ID = '33333333-3333-3333-3333-333333333333';
const TASK_ID = '11111111-1111-1111-1111-111111111111';
const USER_ID = '22222222-2222-2222-2222-222222222222';
/** The month the task's entries fall in, as the base holds it. */
const MONTH = '2026-06-01';

const pad = (value: number) => String(value).padStart(2, '0');

/** The calendar day of a Date on the machine's own clock. */
function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day the base keeps for a bound it is given: text as written, a Date on its local day. */
function boundInBase(value: unknown): string {
  return typeof value === 'string' ? value : localDay(value as Date);
}

/** The task's time entries: eight project hours on 10 June 2026, a `timestamptz` instant. */
const ENTRIES = [{ logged_at: '2026-06-10T10:00:00.000Z', hours: 8 }];

/** The task as the base holds it: nothing scoped about it, no request started from it. */
const TASK = { id: TASK_ID, tenant_id: TENANT_ID, title: 'Task', related_object_type: null };

/**
 * A manager over those entries. The month read hands over what the driver would: text where the
 * query asks for `to_char`, else a Date at the local midnight of the first of the month. The
 * bounds compare `timestamptz` instants, which the driver preserves either way.
 */
function managerOver() {
  const writes: Array<{ sql: string; params: unknown[] }> = [];
  return {
    writes,
    query: async (sql: string, params: unknown[] = []): Promise<any[]> => {
      if (/DISTINCT user_id/.test(sql)) {
        return [{
          user_id: USER_ID,
          year_month: /to_char\(/.test(sql) ? MONTH : new Date(2026, 5, 1),
        }];
      }
      if (/FROM portfolio_requests/.test(sql)) return [];
      if (/DELETE FROM portfolio_activities/.test(sql)) return [];
      if (/COALESCE\(SUM/.test(sql)) {
        const [, start, end] = params as [unknown, Date, Date];
        const hours = /FROM portfolio_project_time_entries/.test(sql)
          ? ENTRIES.filter((entry) => {
            const at = new Date(entry.logged_at).getTime();
            return at >= start.getTime() && at < end.getTime();
          }).reduce((total, entry) => total + entry.hours, 0)
          : 0;
        return [{ project_hours: String(hours), other_hours: '0' }];
      }
      if (/user_time_monthly_aggregates/.test(sql)) {
        writes.push({ sql, params });
        return [];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

async function checkZone(): Promise<void> {
  const fake = managerOver();
  // The task repository the delete reads and removes; `getRepository` hands it over, as TypeORM does.
  const repo = {
    target: {},
    findOne: async () => TASK,
    delete: async () => undefined,
  };
  const manager = { ...fake, getRepository: () => repo } as any;
  const service = new TasksDeleteService(
    repo as any, { log: async () => undefined } as any, new UserTimeAggregateService(),
  );

  await service.delete(TASK_ID, { manager });

  assert.equal(fake.writes.length, 1, 'the delete recalculates the month once');
  const [write] = fake.writes;
  assert.match(write.sql, /INSERT INTO user_time_monthly_aggregates/, 'the hours of June land in June');
  const [userId, month, projectHours, otherHours, total] = write.params;
  assert.equal(userId, USER_ID);
  assert.equal(Number(projectHours), 8, 'the eight hours are counted');
  assert.equal(Number(otherHours), 0);
  assert.equal(Number(total), 8);
  // The month the base keeps for the row: text as written, a Date on its local day (the driver
  // writes a Date with the local offset, and the `::date` cast keeps that day).
  assert.equal(boundInBase(month), MONTH, 'the aggregate lands on the month the entries fall in');
  assert.equal(typeof month, 'string', 'the month leaves the service as text, never as a Date');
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
    assert.equal(run.status, 0, `${zone}: the month of the aggregate is wrong\n${run.stdout}${run.stderr}`);
  }
}

main()
  .then(() => console.log('task delete: the month of the aggregate recalculation is right under Europe/Paris and America/New_York'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });