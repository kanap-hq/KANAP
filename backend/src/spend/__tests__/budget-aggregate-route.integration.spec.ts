import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ExecutionContext, HttpException } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PermissionGuard } from '../../auth/permission.guard';
import { READ_ONLY_ROUTE_KEY, REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { UsersService } from '../../users/users.service';
import { User } from '../../users/user.entity';
import { ListContextsService } from '../../common/list-context/list-contexts.service';
import { AGGREGATE_LIMITS } from '../../common/list-engine/list-aggregate';
import { SpendItemsController } from '../spend-items.controller';
import { SpendItemsService } from '../spend-items.service';
import { CapexItemsService } from '../spend-items.service';
import { BudgetLinesController } from '../budget-lines.controller';
import { BudgetLinesService } from '../budget-lines.service';
import { SUMMARY_SCOPES, SummaryScopeConfig } from '../spend-summary.builder';
import { realSummaryDeps } from './oracle/oracle-deps';
import { seedListFixture } from './oracle/budget-list.fixture';

// `POST /spend-items/summary/aggregate` and `POST /budget-lines/summary/aggregate` with `nature: 'capex'`
// (lot 2D, PR E): the reports' and the dashboard's server aggregates. The real
// PermissionGuard runs against roles stored in the database, then the real
// handler with its @Tenant() argument:
// - the list's read level (`budget:reader` reads both lists, each its own lines), as
//   the GET summary routes;
// - a read: a frozen tenant keeps it (`@ReadOnlyRoute()`), while a POST that
//   writes is still refused by the freeze;
// - the spec limits, including the lower measure cap of a per-line spec (`id`
//   or `item_number` among the keys);
// - the tenant: the statement reads the session's tenant only;
// - `ctx`, a saved list context, merged like the GET routes merge it.
// The fixture of the list differential (`oracle/budget-list.fixture.ts`), in a rolled-back transaction.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file in its serial database lane.

type Level = 'reader' | 'contributor' | 'member' | 'admin';
type Route = { name: string; controller: any; handler: string; svc: any; method: 'POST' | 'GET'; nature?: 'capex' };
type Answer = { status: number; body?: any };

function itemService(scope: SummaryScopeConfig): any {
  const deps = realSummaryDeps(scope);
  // One constructor for both natures since lot Z1: the CAPEX service is the OPEX one's subclass.
  const args: any[] = Array.from({ length: 11 }, () => undefined);
  args[4] = deps.allocationCalculator;
  args[6] = deps.fxRates;
  return scope.scope === 'opex' ? new (SpendItemsService as any)(...args) : new (CapexItemsService as any)(...args);
}

function buildGuard(stripeConfigured: boolean): PermissionGuard {
  return new PermissionGuard(
    new Reflector(),
    new (UsersService as any)(dataSource.getRepository(User)),
    new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)),
    dataSource,
    { isConfigured: () => stripeConfigured } as any,
  );
}

function executionContext(route: Route, req: any): ExecutionContext {
  const http = { getRequest: () => req, getResponse: () => ({}), getNext: () => undefined };
  return {
    getHandler: () => route.controller.prototype[route.handler],
    getClass: () => route.controller,
    switchToHttp: () => http,
    getType: () => 'http',
    getArgs: () => [req, {}, undefined],
    getArgByIndex: (i: number) => [req, {}, undefined][i],
    switchToRpc: () => { throw new Error('http only'); },
    switchToWs: () => { throw new Error('http only'); },
  } as unknown as ExecutionContext;
}

/** The handler's @Tenant() argument, built by the decorator the route declares. */
function tenantArgument(route: Route, context: ExecutionContext) {
  const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, route.controller, route.handler) as Record<string, { factory?: Function; data?: unknown }>;
  const custom = Object.values(args).find((arg) => typeof arg.factory === 'function');
  assert.ok(custom, `${route.name}: @Tenant() argument`);
  return custom!.factory!(custom!.data, context);
}

async function call(guard: PermissionGuard, runner: QueryRunner, tenantId: string, userId: string, route: Route, body: unknown): Promise<Answer> {
  const req: any = { method: route.method, user: { sub: userId }, tenant: { id: tenantId }, queryRunner: runner };
  const context = executionContext(route, req);
  await runner.query('SAVEPOINT route_call');
  try {
    if (!(await guard.canActivate(context))) {
      await runner.query('RELEASE SAVEPOINT route_call');
      return { status: 403 };
    }
    const named = route.nature && body && typeof body === 'object' ? { ...body, nature: route.nature } : body;
    const result = await route.controller.prototype[route.handler].call({ svc: route.svc }, named, tenantArgument(route, context));
    await runner.query('RELEASE SAVEPOINT route_call');
    return { status: 200, body: result };
  } catch (error) {
    await runner.query('ROLLBACK TO SAVEPOINT route_call');
    if (error instanceof HttpException) return { status: error.getStatus(), body: error.getResponse() };
    throw error;
  }
}

const COUNT_ONLY = { groupBy: [], measures: [] };

async function main() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const { tenantId, emptyTenantId } = await seedListFixture(runner, 20261002);
    const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;
    const identity = async (label: string, permissions: Record<string, Level>, roleName = `Aggregate ${label}`) => {
      const roleId = await one(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, roleName]);
      for (const [resource, level] of Object.entries(permissions)) {
        await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
      }
      return one(
        `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, 'Aggregate', $3, $4, 'enabled') RETURNING id`,
        [tenantId, roleId, label, `${label}-${randomUUID()}@example.invalid`],
      );
    };
    const budgetReader = await identity('budget-reader', { budget: 'reader' });
    // A row still named `capex` (a database of before lot R) reads as `budget`.
    const legacyCapexReader = await identity('legacy-capex-reader', { capex: 'reader' });
    const reportingReader = await identity('reporting-reader', { reporting: 'reader', tasks: 'reader' });
    const admin = await identity('admin', {}, 'Administrator');

    const opex: Route = { name: 'POST /spend-items/summary/aggregate', controller: SpendItemsController, handler: 'summaryAggregate', svc: itemService(SUMMARY_SCOPES.opex), method: 'POST' };
    const capexItems = itemService(SUMMARY_SCOPES.capex);
    const deps = realSummaryDeps(SUMMARY_SCOPES.capex);
    const lines = new BudgetLinesService(deps.allocationCalculator as any, deps.fxRates as any, undefined as any, undefined as any, opex.svc, capexItems, undefined as any);
    const capex: Route = { name: "POST /budget-lines/summary/aggregate, nature 'capex'", controller: BudgetLinesController, handler: 'summaryAggregate', svc: lines, method: 'POST', nature: 'capex' };
    const guard = buildGuard(false);
    const m = runner.manager;

    // The routes carry the list's read level and the read-only mark.
    for (const route of [opex, capex]) {
      assert.deepEqual(Reflect.getMetadata(REQUIRE_LEVEL_KEY, route.controller.prototype[route.handler]), { resource: 'budget', level: 'reader' }, `${route.name}: read level`);
      assert.equal(Reflect.getMetadata(READ_ONLY_ROUTE_KEY, route.controller.prototype[route.handler]), true, `${route.name}: read-only`);
    }

    // Permissions: the list's read level, as the GET summary.
    const pageTotal = {
      opex: (await opex.svc.summary({ limit: 1 }, { manager: m })).total as number,
      capex: (await capexItems.summary({ limit: 1 }, { manager: m })).total as number,
    };
    assert.ok(pageTotal.opex > 0 && pageTotal.capex > 0);
    const cases: Array<[string, string, Route, number]> = [
      // One right for both lists (lot R); each answers the lines of its own nature (the counts below).
      ['budget reader', budgetReader, opex, 200], ['budget reader', budgetReader, capex, 200],
      ['leftover capex row', legacyCapexReader, opex, 200], ['leftover capex row', legacyCapexReader, capex, 200],
      ['reporting reader without budget access', reportingReader, opex, 403], ['reporting reader without budget access', reportingReader, capex, 403],
      ['administrator', admin, opex, 200], ['administrator', admin, capex, 200],
    ];
    for (const [who, userId, route, status] of cases) {
      const answer = await call(guard, runner, tenantId, userId, route, { query: {}, spec: COUNT_ONLY });
      assert.equal(answer.status, status, `${who} on ${route.name}`);
      if (status === 200) {
        const scope = route === opex ? 'opex' : 'capex';
        assert.equal(answer.body.total.count, pageTotal[scope], `${who} on ${route.name}: the page's lines (default window)`);
      }
    }
    console.log('ok - the list read level, like the GET summary');

    // A frozen tenant (Stripe configured, no subscription row: frozen) keeps the read; a write is refused.
    const frozenGuard = buildGuard(true);
    const frozenRead = await call(frozenGuard, runner, tenantId, budgetReader, opex, { query: {}, spec: COUNT_ONLY });
    assert.equal(frozenRead.status, 200, `frozen tenant reads: ${JSON.stringify(frozenRead.body)}`);
    const shareRoute: Route = { ...opex, name: 'POST /spend-items/:id/share', handler: 'share' };
    await assert.rejects(
      frozenGuard.canActivate(executionContext(shareRoute, { method: 'POST', user: { sub: budgetReader }, tenant: { id: tenantId }, queryRunner: runner })),
      (error: any) => error instanceof HttpException && error.getStatus() === 403 && (error.getResponse() as any).code === 'SUBSCRIPTION_FROZEN',
      'a POST that writes is still frozen',
    );
    console.log('ok - a frozen tenant keeps the aggregate read; a POST that writes stays frozen');

    // Limits.
    const Y = new Date().getFullYear();
    const sums = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, fn: 'sum', field: 'yBudget' }));
    const refused: Array<[string, unknown]> = [
      ['no body', undefined],
      ['body is a list', []],
      ['query is a string', { query: 'filters=x', spec: COUNT_ONLY }],
      ['no spec', { query: {} }],
      [`id with ${AGGREGATE_LIMITS.groupedMeasures + 1} measures`, { spec: { groupBy: ['id'], measures: sums(AGGREGATE_LIMITS.groupedMeasures + 1) } }],
      [`a name with ${AGGREGATE_LIMITS.groupedMeasures + 1} measures`, { spec: { groupBy: ['product_name'], measures: sums(AGGREGATE_LIMITS.groupedMeasures + 1) } }],
      [`a note and the currency with ${AGGREGATE_LIMITS.groupedMeasures + 1} measures`, { spec: { groupBy: ['notes', 'currency'], measures: sums(AGGREGATE_LIMITS.groupedMeasures + 1) } }],
      [`no key with ${AGGREGATE_LIMITS.measures + 1} measures`, { spec: { groupBy: [], measures: sums(AGGREGATE_LIMITS.measures + 1) } }],
      [`${AGGREGATE_LIMITS.groupBy + 1} keys`, { spec: { groupBy: ['currency', 'status', 'run_build', 'supplier_name', 'account_display', 'cost_center_code', 'notes'], measures: [] } }],
      ['an amount as a key', { spec: { groupBy: ['yBudget'], measures: [] } }],
      ['a limit past the cap', { spec: { groupBy: ['id'], measures: [], limit: AGGREGATE_LIMITS.limit + 1 } }],
      ['a year past the bounds', { spec: { groupBy: [], measures: [{ id: 'a', fn: 'sum', field: `y${Y + 11}Budget` }] } }],
      ['an unknown ctx', { query: { ctx: 'A'.repeat(22) }, spec: COUNT_ONLY }],
    ];
    for (const [label, body] of refused) {
      const answer = await call(guard, runner, tenantId, budgetReader, opex, body);
      assert.equal(answer.status, 400, `${label}: 400 (${JSON.stringify(answer.body)})`);
    }
    for (const groupBy of [['id'], ['item_number', 'product_name']]) {
      const answer = await call(guard, runner, tenantId, budgetReader, opex, { spec: { groupBy, measures: sums(AGGREGATE_LIMITS.groupedMeasures) } });
      assert.equal(answer.status, 200, `${groupBy.join(', ')} with ${AGGREGATE_LIMITS.groupedMeasures} measures`);
      assert.equal(answer.body.groups.length, pageTotal.opex, 'one group per line');
    }
    const single = await call(guard, runner, tenantId, budgetReader, opex, { spec: { groupBy: [], measures: sums(AGGREGATE_LIMITS.measures) } });
    assert.equal(single.status, 200, `a spec without keys keeps the cap of ${AGGREGATE_LIMITS.measures}`);
    console.log(`ok - limits: at most ${AGGREGATE_LIMITS.groupedMeasures} measures with keys, ${AGGREGATE_LIMITS.measures} without; malformed bodies refused`);

    // Filters as an object or as JSON, and the years of the query: the same answer.
    const filters = { currency: { filterType: 'set', values: ['EUR'] } };
    const spec = { groupBy: ['run_build'], measures: [{ id: 'b', fn: 'sum', field: `y${Y - 2}Budget` }], order: [{ by: 'key', index: 0, dir: 'ASC' }] };
    const asObject = await call(guard, runner, tenantId, budgetReader, opex, { query: { filters, years: String(Y - 2) }, spec });
    const asJson = await call(guard, runner, tenantId, budgetReader, opex, { query: { filters: JSON.stringify(filters), years: [Y - 2] }, spec });
    assert.equal(asObject.status, 200);
    assert.deepEqual(asJson.body, asObject.body, 'filters as JSON');
    const window = (await opex.svc.summary({ limit: 1, years: String(Y - 2), filters: JSON.stringify(filters) }, { manager: m })).total;
    assert.equal(asObject.body.total.count, window, 'years: the window from the earliest year, as the page');
    console.log('ok - filters as an object or JSON; years set the window as on the page');

    // ctx: a saved list context gives its filters; an inline filter wins.
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const { id: ctx } = await new ListContextsService().save(m, tenantId, 'opex', { filters });
    const withCtx = await call(guard, runner, tenantId, budgetReader, opex, { query: { ctx, years: String(Y - 2) }, spec });
    assert.equal(withCtx.status, 200, JSON.stringify(withCtx.body));
    assert.deepEqual(withCtx.body, asObject.body, 'ctx: the saved filters');
    const inline = await call(guard, runner, tenantId, budgetReader, opex, { query: { ctx, filters: {}, years: String(Y - 2) }, spec });
    assert.equal(inline.body.total.count, (await opex.svc.summary({ limit: 1, years: String(Y - 2) }, { manager: m })).total, 'inline filters win over ctx');
    console.log('ok - ctx merged like the GET routes');

    // Consolidation lines: only for a caller who reads the accounts page. The fixture's accounts get
    // consolidation numbers and names here (rolled back).
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    await runner.query(
      `UPDATE accounts SET consolidation_account_number = 600 + (account_number % 3), consolidation_account_name = 'Consolidated ' || (account_number % 3) WHERE tenant_id = $1`,
      [tenantId],
    );
    const accountsReader = await identity('budget-accounts-reader', { budget: 'reader', accounts: 'reader' });
    const byConsolidation = { spec: { groupBy: ['account_consolidation_key', 'account_consolidation_label'], measures: [{ id: 'b', fn: 'sum', field: 'yBudget' }] } };
    const keysOf = (answer: Answer) => answer.body.groups.map((g: any) => g.keys[0]);
    const hidden = await call(guard, runner, tenantId, budgetReader, opex, byConsolidation);
    assert.equal(hidden.status, 200);
    assert.deepEqual(hidden.body.groups.map((g: any) => g.keys), [[null, null]], 'without accounts access: one group, no key, no label');
    assert.equal(hidden.body.groups[0].count, pageTotal.opex);
    for (const [who, userId] of [['accounts reader', accountsReader], ['administrator', admin]] as const) {
      const shown = await call(guard, runner, tenantId, userId, opex, byConsolidation);
      assert.ok(keysOf(shown).some((key: string | null) => key && key.startsWith('c_60')), `${who}: consolidation lines`);
      assert.ok(shown.body.groups.every((g: any) => g.keys[0] == null || /^\[60\d\] Consolidated \d$/.test(g.keys[1])), `${who}: labels`);
    }
    // The GET routes too: a filter or a sort on the fields sees no value without accounts access.
    const summaryRoute: Route = { ...opex, name: 'GET /spend-items/summary', handler: 'summary', method: 'GET' };
    const filtered = (userId: string) => call(guard, runner, tenantId, userId, summaryRoute, {
      limit: 5, sort: 'account_consolidation_label:ASC', filters: JSON.stringify({ account_consolidation_key: { filterType: 'set', values: ['c_600'] } }),
    });
    assert.equal((await filtered(budgetReader)).body.total, 0, 'without accounts access: the filter sees no value');
    assert.ok((await filtered(accountsReader)).body.total > 0, 'with accounts access: the filter keeps the lines of c_600');
    console.log('ok - consolidation lines only for a reader of the accounts page (aggregate, GET filter and sort)');

    // Tenant: the statement reads the session's tenant only (explicit predicates besides RLS).
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [emptyTenantId]);
    const otherAdminRole = await one(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Administrator') RETURNING id`, [emptyTenantId]);
    const otherAdmin = await one(
      `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, 'Other', 'Admin', $3, 'enabled') RETURNING id`,
      [emptyTenantId, otherAdminRole, `other-${randomUUID()}@example.invalid`],
    );
    for (const route of [opex, capex]) {
      const answer = await call(guard, runner, emptyTenantId, otherAdmin, route, { spec: { groupBy: ['id'], measures: [{ id: 'b', fn: 'sum', field: 'yBudget' }] } });
      assert.equal(answer.status, 200);
      assert.deepEqual([answer.body.groups.length, answer.body.total.count, answer.body.total.values.b], [0, 0, 0], `${route.name}: another tenant's session reads none of the fixture's lines`);
    }
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    console.log('ok - another tenant reads none of the lines');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('budget-aggregate-route.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
