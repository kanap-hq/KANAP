import { spawnSync } from 'node:child_process';
import * as assert from 'node:assert/strict';
import { ContractsService } from '../contracts.service';

// The contract detail carries the due date of its latest task, read out of a `date` column. The
// driver hands a `date` column over as a Date read at the server's local midnight, so on a server
// outside UTC the page renders the day before (and the UTC instant of that Date drifts with the
// offset). The due date may not travel between the base and the response as such a Date.
//
// This spec holds no database. Its manager stands in for the driver: the due date comes over as
// text where the query asks for `to_char`, as the driver's Date elsewhere, so the date the detail
// carries is checked under a server timezone the process itself does not run in.

const ZONES = ['Europe/Paris', 'America/New_York'];
const CHILD_FLAG = 'CONTRACTS_LATEST_TASK_TZ_CHILD';

const TENANT_ID = '33333333-3333-3333-3333-333333333333';
const CONTRACT_ID = '66666666-6666-6666-6666-666666666666';
const TASK_ID = '77777777-7777-7777-7777-777777777777';
/** The due date the task carries, as the base holds it. */
const DUE = '2026-06-01';

/** The contract as the base holds it: a full term, no linked line, no restricted access. */
const CONTRACT = {
  id: CONTRACT_ID,
  tenant_id: TENANT_ID,
  start_date: '2026-01-01',
  duration_months: 12,
  notice_period_months: null,
  auto_renewal: false,
  disabled_at: null,
  supplier_id: null,
  company_id: null,
  cost_center_id: null,
  owner_user_id: null,
};

/** A manager over that contract and its one task. Only the queries `get` makes are answered. */
function managerOver() {
  return {
    query: async (sql: string): Promise<any[]> => {
      if (/FROM tenants/.test(sql)) return [{ value: null }];
      if (/FROM audit_log/.test(sql)) return [];
      if (/current_setting\('app\.da_mode'/.test(sql)) return [{ limited: false }];
      if (/FROM tasks/.test(sql)) {
        return [{
          id: TASK_ID,
          title: 'Relance',
          description: null,
          status: 'open',
          created_at: new Date('2026-05-01T00:00:00.000Z'),
          // What the driver hands over for a `date` column: text where the query asks for
          // `to_char`, else a Date at the server's local midnight of that day.
          due_date: /to_char\(/.test(sql) ? DUE : new Date(2026, 5, 1),
          assignee_user_id: null,
        }];
      }
      if (/FROM contracts c/.test(sql)) {
        return [{
          supplier_name: null, company_name: null, cost_center_name: null, owner_name: null,
          supplier_option: null, company_option: null,
        }];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
    getRepository: () => ({ findOne: async () => CONTRACT, find: async () => [] }),
  };
}

async function checkZone(): Promise<void> {
  const manager = managerOver() as any;
  const service = Object.create(ContractsService.prototype) as ContractsService;

  const response: any = await service.get(CONTRACT_ID, { manager, tasks: {} });

  const latest = response.latest_task;
  assert.ok(latest, 'the detail carries the latest task');
  assert.equal(latest.id, TASK_ID);
  const due = latest.due_date as unknown as Date;
  assert.ok(due instanceof Date, 'the due date stays the Date the response has always carried');
  // The wire format of a Date is its UTC instant: midnight UTC of the due day, the day itself.
  assert.equal(due.toISOString(), '2026-06-01T00:00:00.000Z');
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
    assert.equal(run.status, 0, `${zone}: the due date of the latest task is wrong\n${run.stdout}${run.stderr}`);
  }
}

main()
  .then(() => console.log('contract detail: the due date of the latest task holds under Europe/Paris and America/New_York'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });