import { FreezeService } from '../freeze.service';
import { assert, assertSucceeded, progress, Race, runRaceSpecs, settle, withRace } from '../../spend/__tests__/race-harness';

// Two freezes, or two unfreezes, of the same state at the same time make one change: one audit
// entry. The second one waits for the first one's write, then finds the state already changed and
// writes nothing (`freeze.service.ts`, the conditional write before the audit).

const YEAR = 2033;

/** The freeze service with its outside services stubbed: no exchange rates to pin. */
function freezeService() {
  return new FreezeService(
    undefined as any,
    { refreshTenant: async () => undefined } as any,
    { getLatestRateSet: async () => null } as any,
    { getSettings: async () => ({ reportingCurrency: 'EUR' }) } as any,
  );
}

const TARGET = [{ scope: 'opex' as const, columns: ['revision' as const] }];
const freeze = (manager: any) => freezeService().freeze(YEAR, TARGET, null, { manager });
const unfreeze = (manager: any) => freezeService().unfreeze(YEAR, TARGET, null, { manager });

/** The write after which the first party pauses, holding the row: the update of a stored state, the insert of a new one. */
const updatesFreezeState = (text: string) => /\bUPDATE\s+"?freeze_states"?\s/i.test(text);
const insertsFreezeState = (text: string) => /\bINSERT\s+INTO\s+"?freeze_states"?[\s(]/i.test(text);

async function seedState(race: Race, frozen: boolean) {
  await race.seedWith((runner) => runner.query(
    `INSERT INTO freeze_states (tenant_id, budget_year, scope, column_key, is_frozen, frozen_at)
     VALUES ($1, $2, 'opex', 'revision', $3, now() - interval '1 day')`,
    [race.tenantId, YEAR, frozen],
  ));
}

async function auditEntries(race: Race): Promise<number> {
  const [row] = await race.read(
    `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'freeze_states'`,
    [race.tenantId],
  );
  return Number(row.n);
}

/** The first party writes and pauses; the second one starts; the first commits; both succeed. */
async function twoAtOnce(race: Race, work: (manager: any) => Promise<unknown>, label: string, writes = updatesFreezeState) {
  const first = await race.open(`first ${label}`);
  const second = await race.open(`second ${label}`);
  const firstHolds = race.gate(first, { label: 'write the freeze state', when: 'after', match: writes });
  const firstWork = race.start(first, work);
  assert.equal(await progress(firstWork, { party: first, gate: firstHolds }), 'gated', 'harness: the first party must pause after its write');
  const secondWork = race.start(second, work);
  assert.equal(await progress(secondWork, { party: second }), 'blocked', `the second ${label} waits for the first one's write`);
  firstHolds.release();
  const [firstDone, secondDone] = await Promise.all([settle(firstWork), settle(secondWork)]);
  assertSucceeded(firstDone, `the first ${label}`);
  assertSucceeded(secondDone, `the second ${label}`);
}

async function twoFreezesOfAnOpenState() {
  await withRace('freeze-audit-open', async (race) => {
    await seedState(race, false);
    await twoAtOnce(race, freeze, 'freeze');
    assert.equal(await auditEntries(race), 1, 'two freezes of the same open state write one entry');
  });
}

async function twoFreezesOfAStateNeverStored() {
  await withRace('freeze-audit-new', async (race) => {
    await twoAtOnce(race, freeze, 'freeze', insertsFreezeState);
    assert.equal(await auditEntries(race), 1, 'two freezes of a state never stored write one entry');
    const rows = await race.read(`SELECT is_frozen FROM freeze_states WHERE tenant_id = $1`, [race.tenantId]);
    assert.deepEqual(rows.map((row: any) => row.is_frozen), [true], 'one frozen state');
  });
}

async function twoUnfreezesOfAFrozenState() {
  await withRace('freeze-audit-unfreeze', async (race) => {
    await seedState(race, true);
    await twoAtOnce(race, unfreeze, 'unfreeze');
    assert.equal(await auditEntries(race), 1, 'two unfreezes of the same frozen state write one entry');
  });
}

void runRaceSpecs('Two freezes or unfreezes of the same state at once', [
  ['two freezes of an open state write one audit entry', twoFreezesOfAnOpenState],
  ['two freezes of a state never stored both succeed and write one audit entry', twoFreezesOfAStateNeverStored],
  ['two unfreezes of a frozen state write one audit entry', twoUnfreezesOfAFrozenState],
]);
