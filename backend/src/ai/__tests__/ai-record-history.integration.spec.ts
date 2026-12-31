// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { RecordHistoryService } from '../../audit/record-history.service';
import { audit, seedHistoryData, seedPerson, type HistorySeed, type Person } from '../../audit/__tests__/record-history.fixtures';
import { resolveBudgetLine } from '../../common/resolve-item-id';
import { PermissionsService } from '../../permissions/permissions.service';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { User } from '../../users/user.entity';
import { AiPolicyService } from '../ai-policy.service';
import { AI_RECORD_HISTORY_TABLES, AiRecordHistoryService, type GetRecordHistoryInput } from '../ai-record-history.service';
import { AiQueryExecutor } from '../query/ai-query.executor';
import { AI_QUERY_ENTITY_TYPES } from '../ai.types';
import type { AiExecutionContextWithManager } from '../ai.types';
import { PRODUCT_NAME } from '../../config/product';

// get_record_history against a real database (Plaid L7, lot C): the entries of a record's History
// tab, read by RecordHistoryService under the person's own transaction. The policy is the real one
// (rights read from the person's roles); only the surface check is stubbed. A record is named by
// its reference (TEC-n, OPEX-n, OPX-n, BL-n); a family without a History tab is refused in words;
// a missing right is the usual refusal; a line outside a limited person's data access and a record
// of another tenant are "not found", never a partial history.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

type Seeded = {
  data: HistorySeed;
  successor: string;
  reader: Person;
  budgetOnly: Person;
  limited: Person;
  otherTenantTechnology: string;
  costCenter: string;
  /** A person with no first or last name, and the one they replaced as owner (Plaid L9, lot F, M2). */
  nameless: Person;
  named: Person;
  /** A person who reads the screens in French (Plaid L7: the states in their words). */
  francophone: Person;
  /** Administrators of the users, with all data and limited; a users reader; a role with history. */
  usersAdmin: Person;
  limitedUsersAdmin: Person;
  usersReader: Person;
  /** An Administrator: every right, all data. */
  administrator: Person;
  role: string;
};

const SECOND_TENANT_NAME = 'Other tenant Postgres';

function policy(): AiPolicyService {
  const users = {
    findById: (id: string, opts: { manager: EntityManager }) =>
      opts.manager.getRepository(User).findOne({ where: { id }, relations: ['role'] }),
  };
  const service = new AiPolicyService(
    users as any,
    new PermissionsService({} as any, {} as any),
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  (service as any).assertSurfaceAccess = async () => undefined;
  return service;
}

function historyTool(): AiRecordHistoryService {
  // A reference with a pattern (TEC-n, AST-n) or a uuid resolves without the list executor.
  return new AiRecordHistoryService(policy(), Object.create(AiQueryExecutor.prototype), new RecordHistoryService());
}

async function inTransaction<T>(
  tenantId: string,
  person: Person,
  options: { limited?: boolean; surface?: 'chat' | 'mcp' },
  fn: (context: AiExecutionContextWithManager) => Promise<T>,
): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    if (options.limited) {
      const rows: Array<{ mode: string }> = await runner.query(`SELECT data_access_apply($1) AS mode`, [person.id]);
      assert.equal(rows[0]?.mode, 'limited', 'the transaction takes the limited role');
    }
    return await fn({
      tenantId,
      userId: person.id,
      isPlatformHost: false,
      surface: options.surface ?? 'chat',
      authMethod: options.surface === 'mcp' ? 'api_key' : 'jwt',
      manager: runner.manager,
    } as AiExecutionContextWithManager);
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

function read(
  tenantId: string,
  person: Person,
  input: Omit<GetRecordHistoryInput, 'limit'> & { limit?: number },
  limited = false,
  surface: 'chat' | 'mcp' = 'chat',
) {
  return inTransaction(tenantId, person, { limited, surface }, (context) =>
    historyTool().getRecordHistory(context, { limit: 50, ...input }));
}

async function storedRow(runner: QueryRunner, table: 'technologies' | 'spend_items', id: string): Promise<Record<string, unknown>> {
  const [row] = await runner.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.id = $1`, [id]);
  return row.row as Record<string, unknown>;
}

async function testTechnologyByReference(seeded: Seeded) {
  const page = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'technologies', entity_id: 'TEC-9' });
  assert.deepEqual(page.items.map((item) => item.action).sort(), ['create', 'update', 'update']);
  assert.deepEqual(page.items.map((item) => item.at), [...page.items.map((item) => item.at)].sort().reverse(), 'newest first');
  assert.equal(page.next_cursor, null);
  assert.equal(page.complete, true);
  assert.match(page.note, /History tab/);
  const rename = page.items.find((item) => item.changes.some((change: any) => change.field === 'name'));
  assert.ok(rename, 'the rename is an entry');
  assert.deepEqual(rename!.changes.find((change: any) => change.field === 'name'), { field: 'name', before: 'Postgres', after: 'PostgreSQL' });
  assert.equal(rename!.actor.name, 'Una Unlimited', 'the author is named');

  const successor = page.items.flatMap((item) => item.changes).find((change: any) => change.field === 'replaced_by_id') as any;
  assert.equal(successor?.after?.reference, 'TEC-10', 'a reference reads as its business reference');
  const serialized = JSON.stringify(page);
  assert.ok(!serialized.includes(seeded.successor), 'no raw uuid where a business reference exists');
  for (const item of page.items) assert.equal((item as any).id, undefined, 'the audit row id stays out');
  console.log('  a technology by TEC-n: its entries, the author, the successor by TEC-10: OK');
}

async function testPagination(seeded: Seeded) {
  const first = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'technologies', entity_id: 'TEC-9', limit: 2 });
  assert.equal(first.returned, 2);
  assert.equal(first.truncated, true);
  assert.equal(first.complete, false);
  assert.ok(first.next_cursor);
  const second = await read(seeded.data.tenantId, seeded.reader, {
    entity_type: 'technologies', entity_id: 'TEC-9', limit: 2, cursor: first.next_cursor!,
  });
  assert.equal(second.returned, 1);
  assert.equal(second.next_cursor, null);
  assert.equal(second.complete, false, 'a later page is not the whole history');
  const all = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'technologies', entity_id: 'TEC-9' });
  assert.deepEqual([...first.items, ...second.items], all.items, 'the two pages are the history, in order');
  await assert.rejects(
    read(seeded.data.tenantId, seeded.reader, { entity_type: 'technologies', entity_id: 'TEC-9', cursor: 'not-a-cursor' }),
    /Invalid cursor/,
  );
  console.log('  the cursor reads the older entries, a forged cursor is refused: OK');
}

async function testBudgetLineByEveryReference(seeded: Seeded) {
  const byOpex = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: 'OPEX-1' });
  assert.deepEqual(byOpex.items.map((item) => item.action).sort(), ['create', 'update']);
  const update = byOpex.items.find((item) => item.action === 'update');
  assert.deepEqual(update?.changes, [{ field: 'description', before: 'Main line description', after: 'Renewed description' }]);
  for (const ref of ['OPX-1', 'opx-1', 'BL-1', seeded.data.opexLine]) {
    const page = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: ref });
    assert.deepEqual(page.items, byOpex.items, `${ref} names the same line`);
  }
  const capex = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: 'BL-2' });
  assert.deepEqual(capex.items.map((item) => item.action), ['create'], 'a CAPEX line, by its BL reference');
  await assert.rejects(
    read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: 'OPEX-999' }),
    /No budget_lines record matches "OPEX-999"/,
  );
  console.log('  a budget line by OPEX-n, OPX-n, BL-n or its uuid, both natures: OK');
}

async function testFamilyWithoutHistory(seeded: Seeded) {
  await assert.rejects(
    read(seeded.data.tenantId, seeded.reader, { entity_type: 'vulnerabilities', entity_id: randomUUID() }),
    (error: any) => {
      assert.equal(error.status, 400);
      assert.match(error.message, new RegExp(`^This record has no history in ${PRODUCT_NAME}: vulnerabilities have no History tab\\.`));
      // A person and a role have theirs (the user dialog, the role's card).
      assert.match(error.message, /\busers\b/);
      assert.match(error.message, /\broles\b/);
      assert.match(error.message, /budget lines/);
      assert.match(error.message, /technologies/);
      // Cost centers, working-day calendars and analytics dimensions have their History tab (Plaid L9).
      assert.match(error.message, /cost centers/);
      assert.match(error.message, /working-day calendars/);
      assert.match(error.message, /analytics axes/);
      console.log(`  refusal: ${error.message}`);
      return true;
    },
  );
  assert.equal(AI_RECORD_HISTORY_TABLES.get('users'), 'users');
  assert.equal(AI_RECORD_HISTORY_TABLES.get('roles'), 'roles');
  // A project and a request read their History tab under their own family names.
  assert.equal(AI_RECORD_HISTORY_TABLES.get('projects'), 'portfolio_projects');
  assert.equal(AI_RECORD_HISTORY_TABLES.get('requests'), 'portfolio_requests');
  for (const entityType of ['contracts', 'applications', 'tasks', 'incidents'] as const) {
    assert.equal(AI_RECORD_HISTORY_TABLES.get(entityType), entityType, `${entityType} has a history`);
  }
  // A working-day calendar reads the table of its page, a dimension its own name.
  assert.equal(AI_RECORD_HISTORY_TABLES.get('working_day_calendars'), 'working_day_profiles');
  assert.equal(AI_RECORD_HISTORY_TABLES.get('analytics_axes'), 'analytics_axes');
  console.log('  a family without a History tab is refused in words, the six linked records have one: OK');
}

/** Plaid L9, lot A: a cost center's History tab, read under the family's name, with the right of its page. */
async function testCostCenter(seeded: Seeded) {
  assert.equal(AI_RECORD_HISTORY_TABLES.get('cost_centers'), 'cost_centers');
  const page = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'cost_centers', entity_id: seeded.costCenter });
  assert.deepEqual(page.items.map((item) => item.action), ['update', 'create']);
  assert.equal(page.items[1].actor.name, 'Una Unlimited');
  await assert.rejects(
    read(seeded.data.tenantId, seeded.budgetOnly, { entity_type: 'cost_centers', entity_id: seeded.costCenter }),
    (error: any) => {
      assert.equal(error.status, 403);
      assert.match(error.message, /^You need the right to read cost centers \(the right the en: Master data › Cost centers; fr: Référentiel › Centres de coûts; .* screen asks for\)/);
      return true;
    },
  );
  console.log('  a cost center: its entries with the cost centers right, refused in words without it: OK');
}

/**
 * A person is given by their name only, never their id or their email, the one the History tab
 * falls back to for a person without a name (Plaid L9, lot F, M2): the budget holder of a cost
 * center and the owner of a contract, and the author of the change, by the chat and by MCP.
 */
async function testPeopleByTheirNameOnly(seeded: Seeded) {
  for (const surface of ['chat', 'mcp'] as const) {
    for (const [entityType, entityId] of [['cost_centers', seeded.costCenter], ['contracts', seeded.data.contractA]] as const) {
      const page = await read(seeded.data.tenantId, seeded.reader, { entity_type: entityType, entity_id: entityId }, false, surface);
      const change = page.items.flatMap((item) => item.changes).find((entry: any) => entry.field === 'owner_user_id') as any;
      assert.ok(change, `${entityType} (${surface}): the change of owner is an entry: ${JSON.stringify(page.items)}`);
      assert.deepEqual(change.before, { kind: 'user', label: 'Olivier Owner' }, `${entityType} (${surface})`);
      assert.deepEqual(change.after, { kind: 'user', label: '(person without a name)' }, `${entityType} (${surface})`);
      const author = page.items.find((item) => item.changes.includes(change))!.actor;
      assert.deepEqual(author, { kind: 'user', name: '(person without a name)' }, 'the author without a name');
      const serialized = JSON.stringify(page);
      for (const value of [seeded.nameless.id, seeded.named.id, seeded.nameless.email, seeded.named.email]) {
        assert.ok(!serialized.includes(value), `${entityType} (${surface}): no person id or email (${value})`);
      }
      assert.doesNotMatch(serialized, /@example\.invalid/);
    }
  }
  console.log('  a person by their name only, a person without a name said so, by the chat and MCP: OK');
}

/**
 * A person's and a role's history, for an administrator of the users with access to all data, by
 * the chat and MCP: the entries of the History tab, never the Microsoft identifier, a sign-in or
 * the author's email. A users reader is refused with the right it needs, a limited administrator
 * with the reserved message.
 */
async function testPersonAndRole(seeded: Seeded) {
  for (const surface of ['chat', 'mcp'] as const) {
    const person = await read(seeded.data.tenantId, seeded.usersAdmin, { entity_type: 'users', entity_id: seeded.named.id }, false, surface);
    const changes = person.items.flatMap((item) => item.changes) as any[];
    assert.ok(changes.some((change) => change.field === 'job_title' && change.after === 'Controller'), `${surface}: the job title`);
    assert.ok(changes.some((change) => change.field === 'role' && change.event === 'added' && change.after === 'Budget Administrator'), `${surface}: the role added`);
    const provider = changes.find((change) => change.field === 'external_auth_provider');
    assert.deepEqual(provider, {
      field: 'external_auth_provider', before: null, after: 'entra', before_label: 'Local', after_label: 'Microsoft Entra',
    }, `${surface}: the account type in the person's words`);
    // The main role, by the role the person's record names, as the History tab names it.
    const mainRole = changes.find((change) => change.field === 'primary_role');
    assert.match(String(mainRole?.before?.label), /^Olivier role/, `${surface}: the main role before`);
    assert.equal(mainRole?.after?.label, 'Kad history role', `${surface}: the main role after`);
    assert.ok(!changes.some((change) => change.field === 'role_id'), `${surface}: never the raw field of the main role`);
    const status = changes.find((change) => change.field === 'status');
    assert.equal(status?.after_label, 'Disabled', `${surface}: the status in the person's words`);
    const serialized = JSON.stringify(person);
    for (const absent of ['oid-kad-7781', 'external_subject', '198.51.100.20', seeded.nameless.email, '"login"']) {
      assert.ok(!serialized.includes(absent), `${surface}: never in a person's history: ${absent}`);
    }
    const author = person.items.find((item) => item.changes.some((change: any) => change.field === 'job_title'))!.actor;
    assert.deepEqual(author, { kind: 'user', name: '(person without a name)' }, `${surface}: the author without a name, never by their email`);

    const role = await read(seeded.data.tenantId, seeded.usersAdmin, { entity_type: 'roles', entity_id: seeded.role }, false, surface);
    const right = role.items.flatMap((item) => item.changes).find((change: any) => change.field === 'permission') as any;
    assert.deepEqual(right, {
      field: 'permission', resource: 'budget', before: 'reader', after: 'member', resource_label: 'Budget', before_label: 'Reader', after_label: 'Member',
    }, `${surface}: a right and its level in the person's words`);
  }
  await assert.rejects(
    read(seeded.data.tenantId, seeded.usersReader, { entity_type: 'users', entity_id: seeded.named.id }),
    (error: any) => {
      assert.equal(error.status, 403);
      assert.match(error.message, /^You need the right to /);
      assert.match(error.message, /users/);
      return true;
    },
  );
  await assert.rejects(
    read(seeded.data.tenantId, seeded.usersReader, { entity_type: 'roles', entity_id: seeded.role }),
    (error: any) => error.status === 403,
  );
  // A limited administrator of the users is refused by the chat and by MCP alike.
  for (const surface of ['chat', 'mcp'] as const) for (const [entityType, entityId] of [['users', seeded.named.id], ['roles', seeded.role]] as const) {
    await assert.rejects(
      read(seeded.data.tenantId, seeded.limitedUsersAdmin, { entity_type: entityType, entity_id: entityId }, true, surface),
      (error: any) => {
        assert.equal(error.status, 403, `${surface} ${entityType}`);
        assert.equal(error.getResponse?.().code, 'DATA_ACCESS_LIMITED', `${surface} ${entityType}`);
        assert.match(error.message, /reserved to people with access to all data/);
        return true;
      },
    );
  }
  // The offer of the tool (`ai-tool.registry.ts`) asks the same requirement as the page: users at
  // admin level and access to all data.
  const requirement = [{ entityType: 'users' as const, level: 'admin' as const, unscopedOnly: true }];
  const meets = (person: Person, limited = false) => inTransaction(seeded.data.tenantId, person, { limited }, async (context) =>
    (await policy().listReadableFamilies(context, ['users'], context.manager, requirement)).meeting.has('users'));
  assert.equal(await meets(seeded.usersAdmin), true, 'an administrator of the users with all data');
  assert.equal(await meets(seeded.usersReader), false, 'a users reader');
  assert.equal(await meets(seeded.limitedUsersAdmin, true), false, 'an administrator of the users in limited access');
  console.log('  a person and a role: their entries, no identifier, sign-in or email; reader and limited refused: OK');
}

/** The statements `fn` sends through the transaction of `person`. */
function statementsOf(seeded: Seeded, person: Person, fn: (context: AiExecutionContextWithManager) => Promise<unknown>): Promise<number> {
  return inTransaction(seeded.data.tenantId, person, {}, async (context) => {
    const runner = context.manager.queryRunner!;
    const query = runner.query.bind(runner);
    let count = 0;
    runner.query = (async (...args: Parameters<QueryRunner['query']>) => { count += 1; return query(...args); }) as QueryRunner['query'];
    try {
      await fn(context);
    } finally {
      runner.query = query;
    }
    return count;
  });
}

/** The offer of the history reads nothing more than the families' read already did. */
async function testHistoryOfferReadsNothingMore(seeded: Seeded) {
  const families = [...AI_QUERY_ENTITY_TYPES];
  const stricter = (['roles', 'users'] as const).map((entityType) => ({ entityType, level: 'admin' as const, unscopedOnly: true }));
  for (const [who, person] of [['an Administrator', seeded.administrator], ['an administrator of the users', seeded.usersAdmin]] as const) {
    const alone = await statementsOf(seeded, person, (context) => policy().listReadableEntityTypes(context, families, context.manager));
    const withHistory = await statementsOf(seeded, person, async (context) => {
      const { meeting } = await policy().listReadableFamilies(context, families, context.manager, stricter);
      assert.deepEqual(Array.from(meeting).sort(), ['roles', 'users'], `${who} meets the requirement of both histories`);
    });
    console.log(`  ${who}: ${alone} statement(s) for the families, ${withHistory} with the history`);
    assert.equal(withHistory - alone, 0, `${who}: the offer of the history reads nothing more`);
  }
}

async function testReaderWithoutTheRight(seeded: Seeded) {
  await assert.rejects(
    read(seeded.data.tenantId, seeded.budgetOnly, { entity_type: 'technologies', entity_id: 'TEC-9' }),
    (error: any) => {
      assert.equal(error.status, 403);
      assert.match(error.message, /^You need the right to read IT infrastructure \(assets, connections, technologies, utilities\)/);
      return true;
    },
  );
  console.log('  a reader without the right of the record is refused with the right it needs: OK');
}

async function testLimitedPerson(seeded: Seeded) {
  const own = await read(seeded.data.tenantId, seeded.limited, { entity_type: 'budget_lines', entity_id: 'OPX-1' }, true);
  assert.equal(own.items.length, 2, 'a line of the person\'s company reads');
  for (const ref of ['OPX-3', 'BL-3', seeded.data.hiddenLine]) {
    await assert.rejects(
      read(seeded.data.tenantId, seeded.limited, { entity_type: 'budget_lines', entity_id: ref }, true),
      (error: any) => {
        assert.equal(error.status, 404, ref);
        assert.match(error.message, /^No budget_lines record matches/);
        return true;
      },
    );
  }
  const unrestricted = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: 'OPX-3' });
  assert.equal(unrestricted.items.length, 1, 'the same line reads for a person without a limit');
  console.log('  a line outside a limited person\'s data access is not found: OK');
}

async function testOtherTenant(seeded: Seeded) {
  await assert.rejects(
    read(seeded.data.tenantId, seeded.reader, { entity_type: 'technologies', entity_id: seeded.otherTenantTechnology }),
    (error: any) => {
      assert.equal(error.status, 404);
      assert.doesNotMatch(error.message, new RegExp(SECOND_TENANT_NAME));
      return true;
    },
  );
  const own = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'technologies', entity_id: 'TEC-9' });
  assert.ok(!JSON.stringify(own).includes(SECOND_TENANT_NAME), 'TEC-9 is the tenant\'s own technology');
  console.log('  a record of another tenant is not found: OK');
}

/**
 * An import names the person who ran it, as the History tab shows it. A reference whose
 * number is another line's legacy number names the same line in the history and in the detail
 * (`resolveBudgetLine`, what `get_entity_detail` loads): the line number first, then the legacy
 * number.
 */
async function testImportAndSharedBudgetReference(seeded: Seeded) {
  await seed(seeded.data.tenantId, (runner) => audit(runner, {
    table: 'spend_items', recordId: seeded.data.opexLine, action: 'update', userId: seeded.reader.id, source: 'budget_file',
    before: { notes: 'before import' }, after: { notes: 'after import' },
  }));
  const importedPage = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: 'BL-1' });
  const imported = importedPage.items.find((item) => item.changes.some((change: any) => change.after === 'after import'));
  assert.deepEqual(imported?.actor, { kind: 'import', name: 'Una Unlimited' }, 'an import names the person who ran it');
  const author = importedPage.items.find((item) => item.actor.kind === 'user');
  assert.equal(author?.actor.name, 'Una Unlimited', 'a person keeps their name');

  const lines = await seed(seeded.data.tenantId, async (runner) => {
    const insert = async (itemNumber: number, nature: 'opex' | 'capex', legacy: string, marker: string) => {
      const [row] = await runner.query(
        `INSERT INTO spend_items (tenant_id, item_number, nature, legacy_number, product_name, currency, effective_start, status, paying_company_id)
         VALUES ($1, $2, $3, $4, $5, 'EUR', '2026-01-01', 'enabled', $6)
         RETURNING id`,
        [seeded.data.tenantId, itemNumber, nature, legacy, `Line ${itemNumber}`, seeded.data.companyA],
      );
      await audit(runner, {
        table: nature === 'capex' ? 'capex_items' : 'spend_items', recordId: row.id, action: 'update', userId: seeded.reader.id,
        before: { description: 'before' }, after: { description: marker },
      });
      return row.id as string;
    };
    return {
      byNumber: await insert(120, 'opex', 'OPX-77', 'by-number-120'),
      byLegacy: await insert(77, 'opex', 'OPX-120', 'by-number-77'),
      capexByNumber: await insert(210, 'capex', 'CPX-88', 'by-number-210'),
      capexByLegacy: await insert(88, 'capex', 'CPX-210', 'by-number-88'),
      fallback: await insert(301, 'opex', 'OPX-401', 'fallback-301'),
    };
  });

  const sameLine = async (ref: string, id: string, marker: string) => {
    const page = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: ref });
    const descriptions = page.items.flatMap((item) => item.changes)
      .filter((change: any) => change.field === 'description')
      .map((change: any) => change.after);
    assert.deepEqual(descriptions, [marker], `${ref} history`);
    // get_entity_detail loads OPX-n and CPX-n through resolveBudgetLine; OPEX-n and CAPEX-n are those references.
    const detailRef = ref.replace(/^OPEX-/i, 'OPX-').replace(/^CAPEX-/i, 'CPX-');
    const resolved = await inTransaction(seeded.data.tenantId, seeded.reader, {}, (context) => resolveBudgetLine(detailRef, context.manager));
    assert.equal(resolved.id, id, `${ref} detail`);
  };
  await sameLine('OPX-120', lines.byNumber, 'by-number-120');
  await sameLine('opx-120', lines.byNumber, 'by-number-120');
  await sameLine('OPEX-120', lines.byNumber, 'by-number-120');
  await sameLine('OPX-77', lines.byLegacy, 'by-number-77');
  await sameLine('CPX-210', lines.capexByNumber, 'by-number-210');
  await sameLine('CPX-88', lines.capexByLegacy, 'by-number-88');
  await sameLine('CAPEX-210', lines.capexByNumber, 'by-number-210');
  await sameLine('OPX-301', lines.fallback, 'fallback-301');
  await sameLine('OPX-401', lines.fallback, 'fallback-301');
  console.log('  an import has no name, and a line number wins over another line\'s legacy number: OK');
}

/**
 * A record whose newest entries are updates with no visible change (left out by the History tab):
 * the first page reads past them to the entry before (Plaid L7, lot E), within five pages.
 */
/**
 * A state comes with the words of the History tab in the person's language: the model quotes
 * "À traiter", never its own translation of `to_review` (Plaid L7 and L8).
 */
async function testStatesInThePersonsWords(seeded: Seeded) {
  const technology = await read(seeded.data.tenantId, seeded.francophone, { entity_type: 'technologies', entity_id: 'TEC-10' });
  const state = technology.items.flatMap((item) => item.changes).find((change: any) => change.field === 'vulnerability_state');
  assert.deepEqual(state, {
    field: 'vulnerability_state', before: 'to_review', after: 'handled', before_label: 'À traiter', after_label: 'Traitée',
  });
  const task = await read(seeded.data.tenantId, seeded.francophone, { entity_type: 'tasks', entity_id: seeded.data.task });
  const status = task.items.flatMap((item) => item.changes).find((change: any) => change.field === 'status');
  assert.deepEqual(status, { field: 'status', before: 'open', after: 'in_progress', before_label: 'Ouvert', after_label: 'En cours' });
  // In English for an English reader: the same words as the screen.
  const english = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'technologies', entity_id: 'TEC-10' });
  const englishState = english.items.flatMap((item) => item.changes).find((change: any) => change.field === 'vulnerability_state') as any;
  assert.equal(englishState?.after_label, 'Handled');
  console.log('  a state in the person\'s words, as the History tab names it: OK');
}

async function testEmptyPagesAreReadPast(seeded: Seeded) {
  const line = await seed(seeded.data.tenantId, (runner) => storedRow(runner, 'spend_items', seeded.data.capexLine));
  // A real write the History tab does not show: only a write marker differs (an update whose sides
  // are equal is not written at all, `audit.service.ts`).
  const invisible = () => seed(seeded.data.tenantId, (runner) => audit(runner, {
    table: 'spend_items', recordId: seeded.data.capexLine, action: 'update', before: line, after: { ...line, operation: 'allocation_copy' }, userId: seeded.reader.id,
  }));
  await invisible();
  const page = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: seeded.data.capexLine, limit: 1 });
  assert.deepEqual(page.items.map((item) => item.action), ['create'], 'the entry before the update with no visible change');
  assert.equal(page.returned, 1);

  for (let i = 0; i < 5; i += 1) await invisible();
  const capped = await read(seeded.data.tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: seeded.data.capexLine, limit: 1 });
  assert.deepEqual([capped.returned, capped.truncated], [0, true], 'five empty pages at most, then the cursor');
  const next = await read(seeded.data.tenantId, seeded.reader, {
    entity_type: 'budget_lines', entity_id: seeded.data.capexLine, limit: 1, cursor: capped.next_cursor!,
  });
  assert.deepEqual(next.items.map((item) => item.action), ['create'], 'the cursor reads on');
  console.log('  an empty page is read past, five pages at most: OK');
}

/**
 * H1 (26.12.1): "what changed on BL-2?" A CAPEX line's budget input, written as the writer writes
 * it (the lines on both sides of the row), and the lines used again after a calendar edit (the
 * calculation alone): Plaid and the MCP server read the causes the History tab shows.
 */
async function testCostedLineCauses(seeded: Seeded) {
  const { tenantId, capexVersion } = seeded.data;
  const roundId = randomUUID();
  const stored = {
    id: roundId, tenant_id: tenantId, version_id: capexVersion, measure: 'planned', period_start: '2026-02-01', period_end: '2026-10-31',
    method: 'computed', spread_profile_name: null, fte: '0.75', updated_by: seeded.reader.id,
  };
  const line = {
    id: randomUUID(), sort: 1, label: 'Consultant', quantity_unit: 'people', quantity: '1', unit_price: '400', price_basis: 'per_day',
    frequency: 'per_month', days_per_month: null, period_start: '2026-02-01', period_end: '2026-10-30',
    working_day_profile_id: randomUUID(), working_day_profile_code: 'FR', working_day_profile_name: 'France',
  };
  const germany = { ...line, id: randomUUID(), working_day_profile_id: randomUUID(), working_day_profile_code: 'DE', working_day_profile_name: 'Germany' };
  const calculation = (julyDays: string) => ({
    kind: 'computed', total: '60000.00',
    lines: [{ ...germany, day_counts: ['20', '20', '21', '20', '19', '21', julyDays, '21', '22', '21', '20', '20'] }],
  });
  await seed(tenantId, (runner) => audit(runner, {
    table: 'capex_round_inputs', recordId: roundId, action: 'update', userId: seeded.reader.id,
    before: { ...stored, last_calculation: null, lines: [line] }, after: { ...stored, last_calculation: calculation('23'), lines: [germany] },
  }));
  await seed(tenantId, (runner) => audit(runner, {
    table: 'capex_round_inputs', recordId: roundId, action: 'update', userId: seeded.reader.id,
    before: { ...stored, last_calculation: calculation('23') }, after: { ...stored, last_calculation: calculation('22') },
  }));
  for (const surface of ['chat', 'mcp'] as const) {
    const page = await read(tenantId, seeded.reader, { entity_type: 'budget_lines', entity_id: 'BL-2' }, false, surface);
    const inputs = page.items.filter((item) => item.subject.kind === 'round_input');
    assert.equal(inputs.length, 2, `${surface}: both budget input entries are given`);
    assert.deepEqual(inputs[0].changes, [
      { field: 'calendar_days', calendar: 'Germany', year: 2026, before: '248', after: '247' },
    ], `${surface}: the lines used again give the calendar's days of the year`);
    assert.deepEqual(inputs[1].changes, [
      { field: 'line_calendar', line: 'Consultant', lineNumber: 1, before: 'France', after: 'Germany' },
    ], `${surface}: the calendar change names the line and both calendars`);
  }
  console.log('  a costed line\'s causes reach Plaid and the MCP server: OK');
}

async function seedAll(tenantId: string, otherTenantId: string): Promise<Seeded> {
  const base = await seed(tenantId, async (runner) => {
    const data = await seedHistoryData(runner, tenantId);
    const [successor] = await runner.query(
      `INSERT INTO technologies (tenant_id, item_number, name, family) VALUES ($1, 10, 'Postgres 17', 'database') RETURNING id`,
      [tenantId],
    );
    const reader = await seedPerson(runner, tenantId, { first: 'Una', last: 'Unlimited' }, { infrastructure: 'reader', budget: 'reader', applications: 'reader', cost_centers: 'reader', contracts: 'reader' });
    const named = await seedPerson(runner, tenantId, { first: 'Olivier', last: 'Owner' }, {});
    const francophone = await seedPerson(runner, tenantId, { first: 'Françoise', last: 'Lecteur' }, { infrastructure: 'reader', tasks: 'reader' });
    await runner.query(`UPDATE users SET locale = 'fr' WHERE tenant_id = $1 AND id = $2`, [tenantId, francophone.id]);
    const storedTask = (await runner.query(`SELECT to_jsonb(t) AS row FROM tasks t WHERE t.id = $1`, [data.task]))[0].row;
    const nameless = await seedPerson(runner, tenantId, { first: '', last: '' }, {});
    const budgetOnly = await seedPerson(runner, tenantId, { first: 'Bob', last: 'Budget' }, { budget: 'reader' });
    const limited = await seedPerson(runner, tenantId, { first: 'Lila', last: 'Limited' }, { budget: 'reader' }, { mode: 'limited', nodeCompanyId: data.companyA });
    const usersAdmin = await seedPerson(runner, tenantId, { first: 'Thomas', last: 'Admin' }, { users: 'admin' });
    const limitedUsersAdmin = await seedPerson(runner, tenantId, { first: 'Lise', last: 'Limited' }, { users: 'admin' }, { mode: 'limited', nodeCompanyId: data.companyA });
    const usersReader = await seedPerson(runner, tenantId, { first: 'Rita', last: 'Reader' }, { users: 'reader' });
    const administrator = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Administrator' }, {}, { exactRoleName: 'Administrator' });
    const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Kad history role') RETURNING id`, [tenantId]);
    const budgetAdministrator = { id: randomUUID(), name: 'Budget Administrator' };
    const technology = await storedRow(runner, 'technologies', data.technology);
    await audit(runner, { table: 'technologies', recordId: data.technology, action: 'create', after: technology, userId: reader.id });
    const line = await storedRow(runner, 'spend_items', data.opexLine);
    await audit(runner, { table: 'spend_items', recordId: data.opexLine, action: 'create', after: line, userId: reader.id });
    const capex = await storedRow(runner, 'spend_items', data.capexLine);
    await audit(runner, { table: 'capex_items', recordId: data.capexLine, action: 'create', after: capex, userId: reader.id });
    const hidden = await storedRow(runner, 'spend_items', data.hiddenLine);
    await audit(runner, { table: 'spend_items', recordId: data.hiddenLine, action: 'create', after: hidden, userId: reader.id });
    const [costCenter] = await runner.query(
      `INSERT INTO cost_centers (tenant_id, code, kind, name) VALUES ($1, 'HIST-GRP', 'group', 'History group') RETURNING id`,
      [tenantId],
    );
    const storedCenter = (await runner.query(`SELECT to_jsonb(t) AS row FROM cost_centers t WHERE t.id = $1`, [costCenter.id]))[0].row;
    await audit(runner, { table: 'cost_centers', recordId: costCenter.id, action: 'create', after: storedCenter, userId: reader.id });
    const storedContract = (await runner.query(`SELECT to_jsonb(t) AS row FROM contracts t WHERE t.id = $1`, [data.contractA]))[0].row;
    // The named person's history: a save by the person without a name, the Microsoft link, a role,
    // and a sign-in that never enters it; the role's rights.
    const storedNamed = (await runner.query(`SELECT to_jsonb(u) - 'password_hash' - 'mfa_secret' AS row FROM users u WHERE u.id = $1`, [named.id]))[0].row;
    await audit(runner, {
      table: 'users', recordId: named.id, action: 'update', userId: nameless.id,
      before: storedNamed, after: { ...storedNamed, job_title: 'Controller', status: 'disabled', role_id: role.id },
    });
    await audit(runner, {
      table: 'users', recordId: named.id, action: 'update', userId: named.id, source: 'system',
      before: { external_auth_provider: null, external_subject: null },
      after: { external_auth_provider: 'entra', external_subject: 'oid-kad-7781', email: named.email },
    });
    await audit(runner, { table: 'user_roles', recordId: named.id, action: 'update', userId: nameless.id, before: { roles: [] }, after: { roles: [budgetAdministrator] } });
    await audit(runner, { table: 'auth', recordId: named.id, action: 'login', userId: named.id, after: { ip: '198.51.100.20', user_agent: 'Spec' } });
    await audit(runner, {
      table: 'roles', recordId: role.id, action: 'update', userId: nameless.id,
      before: { role_name: 'Kad history role', role_description: null, permissions: { budget: 'reader' } },
      after: { role_name: 'Kad history role', role_description: null, permissions: { budget: 'member' } },
    });
    return {
      data, successor: successor.id as string, reader, budgetOnly, limited, technology, line, costCenter: costCenter.id as string,
      storedCenter, storedContract, named, nameless, francophone, storedTask, usersAdmin, limitedUsersAdmin, usersReader, administrator, role: role.id as string,
    };
  });
  // The owner changes from a named person to a person without a name, by that person.
  await seed(tenantId, (runner) => audit(runner, {
    table: 'cost_centers', recordId: base.costCenter, action: 'update',
    before: { ...base.storedCenter, owner_user_id: base.named.id }, after: { ...base.storedCenter, owner_user_id: base.nameless.id }, userId: base.nameless.id,
  }));
  await seed(tenantId, (runner) => audit(runner, {
    table: 'contracts', recordId: base.data.contractA, action: 'update',
    before: { ...base.storedContract, owner_user_id: base.named.id }, after: { ...base.storedContract, owner_user_id: base.nameless.id }, userId: base.nameless.id,
  }));
  // One transaction per change: each entry gets its own time, as in the application.
  await seed(tenantId, (runner) => audit(runner, {
    table: 'technologies', recordId: base.data.technology, action: 'update',
    before: base.technology, after: { ...base.technology, name: 'PostgreSQL' }, userId: base.reader.id,
  }));
  await seed(tenantId, (runner) => audit(runner, {
    table: 'technologies', recordId: base.data.technology, action: 'update',
    before: { ...base.technology, name: 'PostgreSQL' }, after: { ...base.technology, name: 'PostgreSQL', replaced_by_id: base.successor }, userId: base.reader.id,
  }));
  // A vulnerability row of the successor technology handled, and the task started.
  await seed(tenantId, (runner) => audit(runner, {
    table: 'technology_vulnerabilities', recordId: randomUUID(), action: 'update',
    before: { technology_id: base.successor, cve_id: 'CVE-2024-3094', state: 'to_review' },
    after: { technology_id: base.successor, cve_id: 'CVE-2024-3094', state: 'handled' },
    userId: base.reader.id,
  }));
  await seed(tenantId, (runner) => audit(runner, {
    table: 'tasks', recordId: base.data.task, action: 'update',
    before: { ...base.storedTask, status: 'open' }, after: { ...base.storedTask, status: 'in_progress' }, userId: base.reader.id,
  }));
  await seed(tenantId, (runner) => audit(runner, {
    table: 'spend_items', recordId: base.data.opexLine, action: 'update',
    before: base.line, after: { ...base.line, description: 'Renewed description' }, userId: base.reader.id,
  }));
  const otherTenantTechnology = await seed(otherTenantId, async (runner) => {
    const [row] = await runner.query(
      `INSERT INTO technologies (tenant_id, item_number, name, family) VALUES ($1, 9, $2, 'database') RETURNING id`,
      [otherTenantId, SECOND_TENANT_NAME],
    );
    const stored = await storedRow(runner, 'technologies', row.id);
    await audit(runner, { table: 'technologies', recordId: row.id, action: 'create', after: stored });
    return row.id as string;
  });
  return {
    data: base.data, successor: base.successor, reader: base.reader, budgetOnly: base.budgetOnly, limited: base.limited, otherTenantTechnology,
    costCenter: base.costCenter, nameless: base.nameless, named: base.named, francophone: base.francophone,
    usersAdmin: base.usersAdmin, limitedUsersAdmin: base.limitedUsersAdmin, usersReader: base.usersReader, administrator: base.administrator, role: base.role,
  };
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('ai-record-history');
  const otherTenantId = await createRaceTenant('ai-record-history-other');
  try {
    const seeded = await seedAll(tenantId, otherTenantId);
    console.log('get_record_history');
    await testTechnologyByReference(seeded);
    await testPagination(seeded);
    await testBudgetLineByEveryReference(seeded);
    await testFamilyWithoutHistory(seeded);
    await testReaderWithoutTheRight(seeded);
    await testPersonAndRole(seeded);
    await testHistoryOfferReadsNothingMore(seeded);
    await testCostCenter(seeded);
    await testPeopleByTheirNameOnly(seeded);
    await testLimitedPerson(seeded);
    await testOtherTenant(seeded);
    await testImportAndSharedBudgetReference(seeded);
    await testEmptyPagesAreReadPast(seeded);
    await testStatesInThePersonsWords(seeded);
    await testCostedLineCauses(seeded);
    console.log('ai-record-history.integration.spec: ok');
  } finally {
    await dropRaceTenant(tenantId);
    await dropRaceTenant(otherTenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
