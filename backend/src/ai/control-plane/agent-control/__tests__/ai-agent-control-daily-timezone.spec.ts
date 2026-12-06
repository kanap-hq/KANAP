import { spawnSync } from 'node:child_process';
import * as assert from 'node:assert/strict';
import { AiAgentControlService } from '../ai-agent-control.service';

// The helpdesk evaluation trend buckets its rows by day, read out of a day cast of a
// `timestamptz` (`date_trunc('day', created_at AT TIME ZONE 'UTC')::date`). The driver hands a
// `date` column over as a Date read at the server's local midnight, and the day key reads that
// Date's UTC instant, so on a server ahead of UTC the bucket lands on the day before. The day may
// not travel from the base to the trend as such a Date.
//
// This spec holds no database. Its manager stands in for the driver: the day comes over as text
// where the query asks for `to_char`, as the driver's Date elsewhere, so the trend is checked
// under a server timezone the process itself does not run in.

const ZONES = ['Europe/Paris', 'America/New_York'];
const CHILD_FLAG = 'AGENT_CONTROL_DAILY_TZ_CHILD';

const TENANT_ID = '44444444-4444-4444-4444-444444444444';

/** The day as the driver hands a `date` column over: its local midnight. */
function driverDay(ymd: string): Date {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** A manager over two day-bucketed queries: the action requests, then the runs. */
function managerOver(day: string, seenSql: string[]): any {
  return {
    query: async (sql: string): Promise<any[]> => {
      seenSql.push(sql);
      if (/FROM ai_action_requests/.test(sql)) {
        return [{
          // What the driver hands over for a `date` column: text where the query asks for
          // `to_char`, else a Date at the server's local midnight of that day.
          day: /to_char\(/.test(sql) ? day : driverDay(day),
          proposals: 4,
          decided: 2,
          executed: 1,
          dismissed: 1,
        }];
      }
      if (/FROM ai_runs/.test(sql)) {
        return [{
          day: /to_char\(/.test(sql) ? day : driverDay(day),
          tokens: 1234.6,
          cost_eur: 0.123456,
        }];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

async function checkZone(): Promise<void> {
  // The trend covers the days up to today, so the bucket under test is today's.
  const now = new Date();
  const endDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = endDay.toISOString().slice(0, 10);

  const seenSql: string[] = [];
  const manager = managerOver(day, seenSql);
  const service = Object.create(AiAgentControlService.prototype) as AiAgentControlService;

  const result: any = await service.getHelpdeskEvaluationDaily(
    { tenantId: TENANT_ID, manager } as any,
    { days: 3 },
  );

  assert.equal(result.days.length, 3);
  const row = result.days.find((entry: any) => entry.day === day);
  assert.ok(row, `the trend carries the bucket of ${day}`);
  assert.equal(row.proposals, 4, 'the action requests land on their own day');
  assert.equal(row.decided, 2);
  assert.equal(row.executed, 1);
  assert.equal(row.dismissed, 1);
  assert.equal(row.acceptanceRate, 0.5);
  assert.equal(row.tokens, 1235, 'the runs land on their own day');
  assert.equal(row.costEur, 0.123456);

  // The rule: the day leaves the base as text, never as the driver's Date.
  assert.equal(seenSql.length, 2, 'the two day-bucketed queries ran');
  for (const sql of seenSql) {
    assert.ok(
      /to_char\(date_trunc\('day'/.test(sql),
      `the day leaves the base as text\n${sql}`,
    );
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
    assert.equal(run.status, 0, `${zone}: the daily bucket of the evaluation trend is wrong\n${run.stdout}${run.stderr}`);
  }
}

main()
  .then(() => console.log('helpdesk evaluation trend: the daily bucket holds under Europe/Paris and America/New_York'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });