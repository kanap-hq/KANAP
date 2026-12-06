// @database-spec: uses the PostgreSQL transaction harness.
import 'dotenv/config';
import { Module } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import * as jwt from 'jsonwebtoken';
import { StripeConfigService } from '../../billing/stripe/stripe.config';
import { randomUUID } from 'node:crypto';
import { PermissionGuard } from '../../auth/permission.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { REQUIRE_LEVEL_KEY, READ_ONLY_ROUTE_KEY } from '../../auth/require-level.decorator';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { UsersService } from '../../users/users.service';
import { User } from '../../users/user.entity';
import dataSource from '../../data-source';
import { BudgetLinesController } from '../budget-lines.controller';
import { BudgetLinesService } from '../budget-lines.service';
import { BudgetFileService } from '../budget-file/budget-file.service';
import { AllocationCalculatorService } from '../allocation-calculator.service';
import { SpendBudgetOperationsService } from '../spend-budget-operations.service';
import { budgetFileService } from './budget-file.fixtures';
import { assert, captureAudit, inRolledBackTransaction, realFreeze, runSpecs, seedLine, freezeColumn } from './round-inputs.fixtures';
import { budgetService, seedBudgetLines, YEAR } from './budget-lines.fixtures';
import { seedListFixture } from './oracle/budget-list.fixture';
import { getOptionsToken, getStorageToken } from '@nestjs/throttler';
import { StorageService } from '../../common/storage/storage.service';
import { AuditService } from '../../audit/audit.service';
import { FreezeService } from '../../freeze/freeze.service';
import { SpendItemsController } from '../spend-items.controller';
import { CapexItemsService, SpendItemsService } from '../spend-items.service';
import { SpendItemsDeleteService } from '../spend-items-delete.service';
import { SpendItemContactsService } from '../spend-item-contacts.service';
import { BudgetLineTypeChangeService } from '../budget-line-type-change.service';
import { seedCompany } from './cost-center.fixtures';

// Real HTTP routing, JWT authentication, @Tenant(), PermissionGuard and database services.
// The request manager is the rolled-back fixture runner; billing configuration is a test double.
runSpecs('budget-lines-routes.integration.spec', [['eleven HTTP routes, permissions, isolation, nature, mixed deletion and export', async () => {
  await inRolledBackTransaction(async (runner) => {
    const world = await seedBudgetLines(runner);
    const { tenantId, lines, foreign } = world;
    const identity = async (label: string, level?: string) => {
      const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, label]);
      for (const [resource, permission] of (level ? [['budget', level]] : [])) {
        await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, role.id, resource, permission]);
      }
      const [user] = await runner.query(`INSERT INTO users (tenant_id, role_id, email, status) VALUES ($1, $2, $3, 'enabled') RETURNING id`, [tenantId, role.id, `${label}-${randomUUID()}@example.invalid`]);
      return user.id as string;
    };
    const users = { none: await identity('no-budget'), reader: await identity('budget-reader', 'reader'), member: await identity('budget-member', 'member'), admin: await identity('budget-admin', 'admin') };
    const usersService = new (UsersService as any)(dataSource.getRepository(User));
    const permissions = new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission));
    const oldSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'budget-lines-test-signing-key';
    const file = budgetFileService();
    const calculator = new AllocationCalculatorService(undefined as any, undefined as any, undefined as any, undefined as any);
    const budgetOps = new SpendBudgetOperationsService(undefined as any, undefined as any, undefined as any, undefined as any, captureAudit() as any, realFreeze(), calculator);
    // The OPEX routes (`/spend-items`) on the same item service as the neutral routes.
    const lineService = budgetService(runner);
    const unused = [SpendItemsDeleteService, StorageService, SpendItemContactsService, AuditService, FreezeService, BudgetLineTypeChangeService];
    @Module({ controllers: [BudgetLinesController, SpendItemsController], providers: [
      { provide: BudgetLinesService, useValue: lineService }, { provide: BudgetFileService, useValue: file },
      { provide: SpendItemsService, useValue: (lineService as any).opexItems }, { provide: CapexItemsService, useValue: (lineService as any).capexItems },
      ...unused.map((provide) => ({ provide, useValue: {} })),
      { provide: getOptionsToken(), useValue: [{ name: 'default', ttl: 60_000, limit: 100 }] },
      { provide: getStorageToken(), useValue: { increment: async () => ({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }) } },
      { provide: SpendBudgetOperationsService, useValue: budgetOps },
      { provide: UsersService, useValue: usersService }, { provide: PermissionsService, useValue: permissions },
      { provide: DataSource, useValue: dataSource }, { provide: StripeConfigService, useValue: { isConfigured: () => false } },
      Reflector, PermissionGuard, JwtAuthGuard,
    ] })
    class RoutesModule {}
    const app = await NestFactory.create(RoutesModule, { logger: false, abortOnError: false });
    app.use((req: any, _res: any, next: () => void) => { req.queryRunner = runner; req.tenant = { id: tenantId }; next(); });
    await app.listen(0, '127.0.0.1');
    const address = await app.getUrl();
    const requestAt = async (prefix: string, path: string, user: string, method = 'GET', body?: unknown) => {
      const response = await fetch(`${address}/${prefix}/${path}`, { method, headers: { Authorization: `Bearer ${jwt.sign({ sub: user, tenant_id: tenantId, purpose: 'access' }, process.env.JWT_SECRET!, { expiresIn: '5m' })}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await response.text();
      return { status: response.status, headers: response.headers, text, body: response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : undefined };
    };
    const request = (path: string, user: string, method = 'GET', body?: unknown) => requestAt('budget-lines', path, user, method, body);
    const aggregate = { query: {}, spec: { groupBy: ['nature'], measures: [{ id: 'budget', fn: 'sum', field: 'yBudget' }] } };
    try {
      const routes = [
        ['summary', 'summary', 'GET'], ['summary/totals', 'summaryTotals', 'GET'],
        ['summary/filter-values?fields=nature', 'summaryFilterValues', 'GET'], ['summary/ids', 'summaryIds', 'GET'],
        [`summary/neighbors?id=BL-${lines[1].number}`, 'summaryNeighbors', 'GET'],
        ['summary/aggregate', 'summaryAggregate', 'POST'], [`resolve/BL-${lines[1].number}`, 'resolve', 'GET'],
        ['bulk', 'bulkDelete', 'DELETE'], ['budget-file/export?language=en', 'exportBudgetFile', 'GET'],
        ['budget-operations/copy', 'copyBudget', 'POST'], ['budget-operations/clear-column', 'clearBudgetColumn', 'POST'],
      ];
      // "Copy budget columns" (a dry run of both parts, both natures) and "Reset a column" (a year without amounts).
      const bodies: Record<string, unknown> = {
        copyBudget: { scope: 'all', sourceYear: YEAR, destinationYear: YEAR + 1, amounts: { sourceColumn: 'budget', destinationColumn: 'budget' }, allocations: true, dryRun: true },
        clearBudgetColumn: { scope: 'all', year: YEAR + 40, column: 'forecast' },
      };
      const adminRoutes = new Set(['bulkDelete', 'exportBudgetFile', 'copyBudget', 'clearBudgetColumn']);
      for (const [path, handler, method] of routes) {
        const required = adminRoutes.has(handler) ? 'admin' : 'reader';
        assert.deepEqual(Reflect.getMetadata(REQUIRE_LEVEL_KEY, (BudgetLinesController.prototype as any)[handler]), { resource: 'budget', level: required });
        const body = bodies[handler] ?? (method === 'POST' ? aggregate : method === 'DELETE' ? { ids: [] } : undefined);
        assert.equal((await request(path, users.none, method, body)).status, 403, `${path}: no budget right`);
        if (required === 'admin') {
          for (const user of [users.reader, users.member]) assert.equal((await request(path, user, method, body)).status, 403, `${path}: lower level`);
        }
        const response = await request(path, required === 'admin' ? users.admin : users.reader, method, body);
        // The budget operations answer 201, as the operation routes of each nature do (Nest's POST default).
        assert.equal(response.status, bodies[handler] ? 201 : 200, `${path}: ${response.text}`);
        assert.ok(!response.text.includes(foreign.itemId) && !response.text.includes('BL-508801'), `${path}: no foreign line`);
      }
      assert.equal(Reflect.getMetadata(READ_ONLY_ROUTE_KEY, BudgetLinesController.prototype.summaryAggregate), true);
      assert.equal(Reflect.getMetadata(READ_ONLY_ROUTE_KEY, BudgetLinesController.prototype.exportBudgetFile), true);
      assert.equal((await request(`resolve/${foreign.itemId}`, users.reader)).status, 404);
      assert.equal((await request(`summary/neighbors?id=${foreign.itemId}`, users.reader)).status, 404);
      assert.equal((await request('resolve/not-a-reference', users.reader)).status, 400);
      const foreignQuery = `filters=${encodeURIComponent(JSON.stringify({ id: { filterType: 'set', values: [foreign.itemId] } }))}`;
      assert.equal((await request(`summary?${foreignQuery}`, users.reader)).body.total, 0);
      assert.equal((await request(`summary/ids?${foreignQuery}`, users.reader)).body.total, 0);
      const foreignAggregate = await request('summary/aggregate', users.reader, 'POST', { ...aggregate, query: { filters: { id: { filterType: 'set', values: [foreign.itemId] } } } });
      assert.equal(foreignAggregate.body.total.count, 0);
      const exported = await request('budget-file/export?language=en', users.admin);
      assert.ok(exported.headers.get('content-disposition')?.includes('budget.csv'));
      for (const line of lines) assert.ok(exported.text.includes(`BL-${line.number}`) && exported.text.includes(`UniqueTitle${line.number}`));
      assert.ok(exported.text.includes('opex') && exported.text.includes('capex'));
      const selected = await request(`budget-file/export?language=en&filters=${encodeURIComponent(JSON.stringify({ nature: { filterType: 'set', values: ['capex'] } }))}`, users.admin);
      assert.ok(selected.text.includes('BL-7102') && !selected.text.includes('BL-7101'));
      console.log('ok - eleven HTTP routes, rights, isolation and filtered mixed budget.csv');

      // The list routes with `nature`, for an unscoped person and for a limited one: with `opex`, the
      // answer of `/spend-items`, body for body; with `capex`, the CAPEX lines of the person's scope
      // only, in the columns of the CAPEX list. Without `nature`, both natures; an unknown nature is a 400.
      await runner.query('SAVEPOINT nature_lists');
      try {
        const { companyId } = await seedCompany(runner, tenantId, 'Nature lists company');
        const extra = await seedLine(runner, 'capex', tenantId, YEAR, { planned: Array(12).fill(5) }, 7104);
        await runner.query(`UPDATE spend_items SET paying_company_id = $2 WHERE tenant_id = $1 AND id = ANY($3::uuid[])`, [tenantId, companyId, [extra.itemId, lines[0].itemId]]);
        const limited = await identity('budget-limited', 'admin');
        await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE tenant_id = $1 AND id = $2`, [tenantId, limited]);
        await runner.query(
          `INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'read')`,
          [tenantId, limited, companyId],
        );
        const asLimited = async <T>(fn: () => Promise<T>): Promise<T> => {
          await runner.query('SAVEPOINT nature_limited');
          try {
            const [{ mode }] = await runner.query(`SELECT data_access_apply($1) AS mode`, [limited]);
            assert.equal(mode, 'limited');
            return await fn();
          } finally {
            await runner.query('ROLLBACK TO SAVEPOINT nature_limited');
            await runner.query('RELEASE SAVEPOINT nature_limited');
          }
        };
        const capexLine = lines.find((line) => line.nature === 'capex')!;
        const sum = { groupBy: [], measures: [{ id: 'budget', fn: 'sum', field: 'yBudget' }] };
        const sameAnswer = (a: { status: number; text: string; headers: Headers }, b: { status: number; text: string; headers: Headers }, label: string) => {
          assert.equal(a.status, 200, `${label}: ${a.text}`);
          assert.equal(a.status, b.status, label);
          assert.equal(a.text, b.text, `${label}: same body`);
          for (const header of ['content-type', 'content-disposition']) assert.equal(a.headers.get(header), b.headers.get(header), `${label}: ${header}`);
        };
        const opexIds = lines.filter((line) => line.nature === 'opex').map((line) => line.itemId);
        for (const [who, user] of [['unscoped', users.admin], ['limited', limited]] as const) {
          const run = <T>(fn: () => Promise<T>) => (who === 'limited' ? asLimited(fn) : fn());
          // OPEX: the answer of `/spend-items`, the line named by its UUID (a line the limited person reads).
          const gets = ['summary', 'summary/filter-values?fields=currency', 'summary/ids', `summary/neighbors?id=${lines[0].itemId}`, 'summary/totals', 'budget-file/export?language=en'];
          for (const path of gets) {
            const join = path.includes('?') ? '&' : '?';
            const [neutral, opex] = await run(async () => [await request(`${path}${join}nature=opex`, user), await requestAt('spend-items', path, user)]);
            sameAnswer(neutral, opex, `${who} opex ${path}`);
          }
          const [neutral, opex] = await run(async () => [
            await request('summary/aggregate', user, 'POST', { query: {}, spec: sum, nature: 'opex' }),
            await requestAt('spend-items', 'summary/aggregate', user, 'POST', { query: {}, spec: sum }),
          ]);
          sameAnswer(neutral, opex, `${who} opex summary/aggregate`);

          // CAPEX: the CAPEX lines the person reads and no OPEX line, on every list route; the CAPEX line
          // named by its CPX number (the limited person by the line they read).
          const capexIds = who === 'limited' ? [extra.itemId] : [capexLine.itemId, extra.itemId];
          const capex = await run(async () => ({
            summary: await request('summary?nature=capex', user),
            ids: await request('summary/ids?nature=capex', user),
            totals: await request('summary/totals?nature=capex', user),
            values: await request('summary/filter-values?fields=currency&nature=capex', user),
            neighbours: await request(`summary/neighbors?id=${who === 'limited' ? extra.itemId : capexLine.legacy}&nature=capex`, user),
            aggregate: await request('summary/aggregate', user, 'POST', { query: {}, spec: sum, nature: 'capex' }),
            exported: await request('budget-file/export?language=en&nature=capex', user),
          }));
          for (const [route, answer] of Object.entries(capex)) {
            assert.equal(answer.status, 200, `${who} capex ${route}: ${answer.text}`);
            for (const id of opexIds) assert.ok(!answer.text.includes(id), `${who} capex ${route}: no OPEX line`);
          }
          const rows: any[] = capex.summary.body.items;
          assert.deepEqual(rows.map((row) => row.id).sort(), [...capexIds].sort(), `${who} capex summary: the CAPEX lines of the scope`);
          assert.deepEqual([...capex.ids.body.ids].sort(), [...capexIds].sort(), `${who} capex ids: the CAPEX lines of the scope`);
          assert.equal(capex.aggregate.body.total.count, capexIds.length, `${who} capex aggregate: the CAPEX lines of the scope`);
          // The columns of the CAPEX list: the title in `description`, the CPX number in `item_number`, the BL reference.
          for (const row of rows) assert.equal('product_name' in row, false, `${who} capex summary: the title in description, no product_name`);
          if (who === 'unscoped') {
            const row = rows.find((candidate) => candidate.id === capexLine.itemId);
            assert.deepEqual(
              [row.description, row.item_number, row.reference],
              [`UniqueTitle${capexLine.number}`, Number(capexLine.legacy.slice('CPX-'.length)), `BL-${capexLine.number}`],
              'the CAPEX line in the CAPEX columns',
            );
          }
          assert.notEqual(capex.neighbours.body.index, null, `${who} capex neighbours: the line is found`);
          for (const neighbour of [capex.neighbours.body.prev, capex.neighbours.body.next]) {
            if (neighbour) assert.ok(capexIds.includes(neighbour.id), `${who} capex neighbours: a CAPEX line of the scope`);
          }
          assert.equal(capex.exported.text.includes(`UniqueTitle${capexLine.number}`), who === 'unscoped', `${who} capex export: the CAPEX line of the scope`);
          for (const line of lines.filter((candidate) => candidate.nature === 'opex')) {
            assert.ok(!capex.exported.text.includes(`UniqueTitle${line.number}`), `${who} capex export: no OPEX line`);
          }
        }
        for (const nature of ['opex', 'capex'] as const) {
          const at = nature === 'capex' ? capexLine.legacy : lines[0].itemId;
          // The person's scope: the line on the company they read, of this nature only.
          const scoped = await asLimited(() => request(`summary/ids?nature=${nature}`, limited));
          assert.deepEqual(scoped.body.ids, [nature === 'capex' ? extra.itemId : lines[0].itemId], `limited ${nature}: their line only`);
          for (const path of ['summary', 'summary/ids', 'summary/totals', 'summary/filter-values?fields=currency', 'summary/neighbors?id=' + at]) {
            const join = path.includes('?') ? '&' : '?';
            assert.equal((await request(`${path}${join}nature=${nature}`, users.none)).status, 403, `${path} ${nature}: no budget right`);
          }
          assert.equal((await request('summary/aggregate', users.none, 'POST', { query: {}, spec: sum, nature })).status, 403);
          for (const user of [users.none, users.reader, users.member]) {
            assert.equal((await request(`budget-file/export?language=en&nature=${nature}`, user)).status, 403, `export ${nature}: below admin`);
          }
        }
        const both = await request('summary/ids', users.reader);
        assert.deepEqual([...both.body.ids].sort(), [...lines.map((line) => line.itemId), extra.itemId].sort(), 'without nature: both natures');
        const capexIds = await request('summary/ids?nature=capex', users.reader);
        assert.deepEqual([...capexIds.body.ids].sort(), [capexLine.itemId, extra.itemId].sort(), 'nature=capex: the CAPEX lines');
        for (const value of ['all', '', 'OPEX']) {
          for (const path of ['summary', 'summary/ids', 'summary/totals', 'summary/filter-values?fields=currency', `summary/neighbors?id=${lines[0].itemId}`]) {
            const join = path.includes('?') ? '&' : '?';
            assert.equal((await request(`${path}${join}nature=${encodeURIComponent(value)}`, users.reader)).status, 400, `${path} nature=${value}`);
          }
          assert.equal((await request(`budget-file/export?language=en&nature=${encodeURIComponent(value)}`, users.admin)).status, 400, `export nature=${value}`);
          assert.equal((await request('summary/aggregate', users.reader, 'POST', { query: {}, spec: sum, nature: value })).status, 400, `aggregate nature=${value}`);
        }
        assert.equal((await request('summary/ids?nature=opex&nature=capex', users.reader)).status, 400, 'two natures');
        assert.equal((await request('summary/aggregate', users.reader, 'POST', { query: {}, spec: sum, nature: null })).status, 400, 'aggregate nature null');
        console.log('ok - the list routes with a nature: OPEX as /spend-items, the CAPEX lines alone, scoped and refused alike; an unknown nature is a 400');
      } finally {
        await runner.query('ROLLBACK TO SAVEPOINT nature_lists');
        await runner.query('RELEASE SAVEPOINT nature_lists');
      }

      // Same mixed ids passed to each legacy export still select that route's nature only.
      const caller = { manager: runner.manager, tenantId, userId: null };
      const options = { language: 'en', amountYears: undefined, columns: undefined, detail: undefined };
      const mixedIds = [...lines.map((line) => line.itemId), foreign.itemId];
      for (const nature of ['opex', 'capex'] as const) {
        const result = await file.exportFile(nature, mixedIds, caller, options);
        const expected = await file.exportFile(nature, lines.filter((line) => line.nature === nature).map((line) => line.itemId), caller, options);
        assert.deepEqual(result, expected, `${nature}: unchanged export on mixed ids`);
        for (const line of lines) assert.equal(result.content.includes(`BL-${line.number}`), line.nature === nature);
      }
      console.log('ok - both existing nature-specific exports unchanged');
      const unknown = randomUUID();
      const deleted = await request('bulk', users.admin, 'DELETE', { ids: [lines[0].itemId, lines[1].itemId, unknown, foreign.itemId] });
      assert.equal(deleted.status, 200, deleted.text);
      assert.deepEqual(deleted.body.deleted, [lines[0].itemId, lines[1].itemId]);
      assert.deepEqual(deleted.body.failed.map((entry: any) => [entry.id, entry.name, entry.reason]), [[unknown, 'Unknown', 'Item not found'], [foreign.itemId, 'Unknown', 'Item not found']]);
      const remaining = await request('summary/ids', users.reader);
      assert.deepEqual(remaining.body.ids, [lines[2].itemId]);
      console.log('ok - mixed deletion and existing unknown/foreign-id reporting');
      const capex = await seedLine(runner, 'capex', tenantId, YEAR, { planned: Array(12).fill(10) }, 7301);
      await freezeColumn(runner, 'opex', tenantId, YEAR, 'budget');
      const partial = await request('bulk', users.admin, 'DELETE', { ids: [lines[2].itemId, capex.itemId] });
      assert.equal(partial.status, 200, partial.text);
      assert.deepEqual(partial.body.deleted, [capex.itemId]);
      assert.equal(partial.body.failed[0].id, lines[2].itemId);
      assert.equal((await request(`resolve/${lines[2].itemId}`, users.reader)).status, 200);
      console.log('ok - a frozen OPEX line is kept while an unfrozen CAPEX line is deleted');

      // Account access is passed by the neutral controller just as on existing lists.
      const fixture = await seedListFixture(runner, 20261003);
      // Read consolidation through the controller under the newly seeded fixture tenant.
      const controller = new BudgetLinesController(budgetService(runner), file, budgetOps);
      const query = { includeDisabled: 'true', spec: undefined };
      await runner.query(`UPDATE accounts SET consolidation_account_number = 600, consolidation_account_name = 'Consolidation' WHERE tenant_id = $1`, [fixture.tenantId]);
      const spec = { groupBy: ['account_consolidation_key'], measures: [] };
      const low = await controller.summaryAggregate({ query, spec }, { tenantId: fixture.tenantId, userId: '', userRoles: [], manager: runner.manager, permissions: { budget: 'reader' } });
      const high = await controller.summaryAggregate({ query, spec }, { tenantId: fixture.tenantId, userId: '', userRoles: [], manager: runner.manager, permissions: { budget: 'reader', accounts: 'reader' } });
      assert.ok(low.groups.every((group) => group.keys[0] === null));
      assert.ok(high.groups.some((group) => group.keys[0] !== null));
      console.log('ok - consolidation fields honor account access');
    } finally {
      await app.close();
      if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
    }
  });
}]]).catch((err) => { console.error(err); process.exit(1); });
