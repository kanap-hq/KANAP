import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { FreezeService } from '../freeze.service';
import { seedUser } from '../../spend/__tests__/cost-center.fixtures';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Every freeze or unfreeze that changes a state writes one audit entry, in the transaction of the
// write: who, which row, its year, scope and column, frozen before and after. A freeze of a state
// already frozen, or an unfreeze of an open one, writes none.

const YEAR = 2032;

function freezeService() {
  return new FreezeService(
    undefined as any,
    { refreshTenant: async () => undefined } as any,
    { getLatestRateSet: async () => null } as any,
    { getSettings: async () => ({ reportingCurrency: 'EUR' }) } as any,
  );
}

type Entry = { action: string; record_id: string; before_json: any; after_json: any; user_id: string | null; tenant_id: string };

/** The freeze entries of the tenant, oldest first. */
async function entries(runner: QueryRunner, tenantId: string): Promise<Entry[]> {
  return runner.query(
    `SELECT action, record_id, before_json, after_json, user_id, tenant_id
       FROM audit_log
      WHERE tenant_id = $1 AND table_name = 'freeze_states'
      ORDER BY created_at, id`,
    [tenantId],
  );
}

async function stateId(runner: QueryRunner, tenantId: string, scope: string, column: string): Promise<string> {
  const [row] = await runner.query(
    `SELECT id FROM freeze_states WHERE tenant_id = $1 AND budget_year = $2 AND scope = $3 AND column_key = $4`,
    [tenantId, YEAR, scope, column],
  );
  return row.id;
}

async function testFreezeAndUnfreezeEachWriteOneEntry() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'freeze-audit');
    const USER = await seedUser(runner, tenantId, 'freeze-audit@example.test');
    const freeze = freezeService();
    const opts = { manager: runner.manager };

    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], USER, opts);
    let log = await entries(runner, tenantId);
    assert.equal(log.length, 1, 'a freeze writes one entry');
    const id = await stateId(runner, tenantId, 'opex', 'revision');
    assert.equal(log[0].record_id, id, 'the entry names the freeze state');
    assert.equal(log[0].action, 'create');
    assert.equal(log[0].before_json, null);
    assert.deepEqual(log[0].after_json, { budget_year: YEAR, scope: 'opex', column: 'revision', is_frozen: true });
    assert.equal(log[0].user_id, USER, 'the entry names the person');

    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], USER, opts);
    assert.equal((await entries(runner, tenantId)).length, 1, 'freezing a frozen state again writes nothing');

    await freeze.unfreeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], USER, opts);
    log = await entries(runner, tenantId);
    assert.equal(log.length, 2, 'an unfreeze writes one entry');
    assert.equal(log[1].record_id, id);
    assert.equal(log[1].action, 'update');
    assert.deepEqual(log[1].before_json, { budget_year: YEAR, scope: 'opex', column: 'revision', is_frozen: true });
    assert.deepEqual(log[1].after_json, { budget_year: YEAR, scope: 'opex', column: 'revision', is_frozen: false });

    await freeze.unfreeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], USER, opts);
    await freeze.unfreeze(YEAR, [{ scope: 'capex', columns: ['revision'] }], USER, opts);
    assert.equal((await entries(runner, tenantId)).length, 2, 'unfreezing an open state, stored or not, writes nothing');

    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], USER, opts);
    log = await entries(runner, tenantId);
    assert.equal(log.length, 3, 'freezing again after an unfreeze writes one entry');
    assert.equal(log[2].action, 'update');
    assert.deepEqual(log[2].before_json?.is_frozen, false);
    assert.deepEqual(log[2].after_json?.is_frozen, true);
  });
}

/** A freeze of a frozen state, by someone else, leaves its author and date: those of the first freeze. */
async function testFreezingAgainKeepsTheFirstAuthorAndDate() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'freeze-audit-again');
    const first = await seedUser(runner, tenantId, 'freeze-audit-first@example.test');
    const second = await seedUser(runner, tenantId, 'freeze-audit-second@example.test');
    const freeze = freezeService();
    const opts = { manager: runner.manager };
    const stateOf = async () => {
      const [row] = await runner.query(
        `SELECT frozen_by, frozen_at, unfrozen_by, unfrozen_at FROM freeze_states WHERE tenant_id = $1 AND budget_year = $2 AND scope = 'companies'`,
        [tenantId, YEAR],
      );
      return row;
    };

    await freeze.freeze(YEAR, [{ scope: 'companies' }], first, opts);
    const frozen = await stateOf();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await freeze.freeze(YEAR, [{ scope: 'companies' }], second, opts);
    const again = await stateOf();
    assert.equal(again.frozen_by, first, 'the author stays the first one');
    assert.equal(again.frozen_at.toISOString(), frozen.frozen_at.toISOString(), 'the date stays the first one');
    assert.equal((await entries(runner, tenantId)).length, 1, 'and the log keeps the first entry only');

    await freeze.unfreeze(YEAR, [{ scope: 'companies' }], first, opts);
    const opened = await stateOf();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await freeze.unfreeze(YEAR, [{ scope: 'companies' }], second, opts);
    const openedAgain = await stateOf();
    assert.equal(openedAgain.unfrozen_by, first, 'an unfreeze of an open state keeps the first author');
    assert.equal(openedAgain.unfrozen_at.toISOString(), opened.unfrozen_at.toISOString(), 'and the first date');
    assert.equal((await entries(runner, tenantId)).length, 2);
  });
}

async function testFreezeBothWritesTwoEntries() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'freeze-audit-both');
    const USER = await seedUser(runner, tenantId, 'freeze-audit-both@example.test');
    const freeze = freezeService();
    const opts = { manager: runner.manager };

    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['budget'] }, { scope: 'capex', columns: ['budget'] }], USER, opts);
    const log = await entries(runner, tenantId);
    assert.equal(log.length, 2, 'one entry per state that changes');
    assert.deepEqual(log.map((entry) => entry.after_json.scope).sort(), ['capex', 'opex']);

    await freeze.freeze(YEAR, [{ scope: 'companies' }], USER, opts);
    const [companies] = (await entries(runner, tenantId)).slice(2);
    assert.deepEqual(companies.after_json, { budget_year: YEAR, scope: 'companies', column: null, is_frozen: true }, 'a master data scope has no column');
  });
}

async function testEachTenantKeepsItsOwnEntries() {
  await inRolledBackTransaction(async (runner) => {
    const first = await seedTenant(runner, 'freeze-audit-a');
    const second = await seedTenant(runner, 'freeze-audit-b');
    const freeze = freezeService();
    const opts = { manager: runner.manager };

    await setTenant(runner, first);
    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['actual'] }], await seedUser(runner, first, 'freeze-audit-a@example.test'), opts);
    await setTenant(runner, second);
    await freeze.freeze(YEAR, [{ scope: 'capex', columns: ['actual'] }], await seedUser(runner, second, 'freeze-audit-b@example.test'), opts);

    const secondLog = await entries(runner, second);
    assert.equal(secondLog.length, 1);
    assert.equal(secondLog[0].after_json.scope, 'capex', 'the second tenant reads its own entry');
    assert.equal((await entries(runner, first)).length, 0, 'the first tenant\'s entry stays out of the second tenant\'s session');

    await setTenant(runner, first);
    const firstLog = await entries(runner, first);
    assert.equal(firstLog.length, 1);
    assert.equal(firstLog[0].after_json.scope, 'opex');
    assert.equal(firstLog[0].tenant_id, first);
  });
}

void runSpecs('freeze-audit.integration.spec', [
  ['testFreezeAndUnfreezeEachWriteOneEntry', testFreezeAndUnfreezeEachWriteOneEntry],
  ['testFreezingAgainKeepsTheFirstAuthorAndDate', testFreezingAgainKeepsTheFirstAuthorAndDate],
  ['testFreezeBothWritesTwoEntries', testFreezeBothWritesTwoEntries],
  ['testEachTenantKeepsItsOwnEntries', testEachTenantKeepsItsOwnEntries],
]);

// `dataSource` is imported so the CI runner schedules this spec on the database lane.
void dataSource;
