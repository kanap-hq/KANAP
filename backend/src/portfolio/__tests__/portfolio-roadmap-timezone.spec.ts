import { spawnSync } from 'node:child_process';
import * as assert from 'node:assert/strict';
import { PortfolioRoadmapService } from '../services/portfolio-roadmap.service';
import { parseRoadmapGenerate } from '../dto/roadmap.dto';

// The roadmap generator reads the planned and actual dates of its projects out of `date` columns
// and turns them into the weeks of its reservations. The driver hands a `date` column over as a
// Date read at the server's local midnight, so on a server outside UTC every date slips back a
// day and a reservation lands on the week before.
//
// This spec holds no database. Its manager stands in for the driver: the dates come over as text
// where the query asks for `to_char`, as the driver's Date elsewhere, so the weeks the prepared
// data holds are checked under a server timezone the process itself does not run in.

const ZONES = ['Europe/Paris', 'America/New_York'];
const CHILD_FLAG = 'PORTFOLIO_ROADMAP_TZ_CHILD';

const TENANT_ID = '33333333-3333-3333-3333-333333333333';
const PROJECT_ID = '88888888-8888-8888-8888-888888888888';
const CONTRIBUTOR_ID = '99999999-9999-9999-9999-999999999999';
/** The planned start and end of the project: one Monday, the first day the plan starts on. */
const DAY = '2026-06-01';

/**
 * A manager over one dated project: planned and manual effort, one contributor at a hundred
 * percent, no team configuration. The project is not a candidate (it is already scheduled and
 * the generation excludes those), so it is held as a reservation on its planned weeks.
 */
function managerOver() {
  return {
    query: async (sql: string): Promise<any[]> => {
      if (/FROM portfolio_projects p/.test(sql)) {
        // What the driver hands over for a `date` column: text where the query asks for
        // `to_char`, else a Date at the server's local midnight of that day.
        const planned = /to_char\(/.test(sql) ? DAY : new Date(2026, 5, 1);
        return [{
          id: PROJECT_ID,
          item_number: 1,
          name: 'June project',
          status: 'planned',
          scheduling_mode: 'independent',
          category_id: null,
          source_id: null,
          stream_id: null,
          priority_score: null,
          execution_progress: 0,
          estimated_effort_it: 10,
          estimated_effort_business: 0,
          it_effort_allocation_mode: 'manual',
          business_effort_allocation_mode: 'auto',
          it_lead_id: null,
          business_lead_id: null,
          planned_start: planned,
          planned_end: planned,
          actual_start: null,
          actual_end: null,
        }];
      }
      if (/FROM portfolio_project_effort_allocations/.test(sql)) {
        return [{ project_id: PROJECT_ID, user_id: CONTRIBUTOR_ID, effort_type: 'it', allocation_pct: 100 }];
      }
      if (/FROM portfolio_project_team/.test(sql)) return [];
      if (/FROM portfolio_team_member_configs/.test(sql)) return [];
      if (/FROM users/.test(sql)) return [];
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

async function checkZone(): Promise<void> {
  const service = Object.create(PortfolioRoadmapService.prototype) as PortfolioRoadmapService;
  const options = parseRoadmapGenerate({ startDate: DAY, includeAlreadyScheduled: false });
  const prepared: any = await (service as any).prepareData(TENANT_ID, options, managerOver() as any);

  assert.equal(prepared.reservations.length, 1, 'the dated project is held as one reservation');
  const reservation = prepared.reservations[0];
  assert.equal(reservation.reason, 'not_recalculated');
  // The weeks are the Mondays of the planned days, held as Dates at UTC midnight.
  assert.equal(reservation.startWeek.toISOString(), '2026-06-01T00:00:00.000Z', 'the reservation starts on the week of the planned start');
  assert.equal(reservation.endWeek.toISOString(), '2026-06-01T00:00:00.000Z', 'the reservation ends on the week of the planned end');
  assert.equal(reservation.startDate.toISOString(), '2026-06-01T00:00:00.000Z');
  assert.equal(reservation.endDate.toISOString(), '2026-06-01T00:00:00.000Z');
  assert.deepEqual(Array.from(reservation.weeklyLoads.keys()), [DAY], 'the days are loaded on the week of June');
  assert.equal(reservation.weeklyLoads.get(DAY)?.get(CONTRIBUTOR_ID), 10, 'the ten days of the contributor');

  // The dates leave SQL as text: a Date read this way is the server's local midnight, the day
  // before on a server ahead of UTC, and no week may be built from one.
  const row = prepared.projectRowsById.get(PROJECT_ID);
  assert.ok(
    !(row.planned_start instanceof Date) && !(row.planned_end instanceof Date),
    'the planned dates leave SQL as text, never as a Date',
  );
  assert.equal(row.planned_start, DAY);
  assert.equal(row.planned_end, DAY);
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
    assert.equal(run.status, 0, `${zone}: the weeks of the roadmap are wrong\n${run.stdout}${run.stderr}`);
  }
}

main()
  .then(() => console.log('portfolio roadmap: the planned dates hold under Europe/Paris and America/New_York'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });