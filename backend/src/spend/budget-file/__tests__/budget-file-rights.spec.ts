import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { REQUIRE_LEVEL_KEY } from '../../../auth/require-level.decorator';
import { SpendItemsController } from '../../spend-items.controller';
import { CapexItemsController } from '../../capex-items.controller';
import { BudgetLinesController } from '../../budget-lines.controller';
import { BudgetLineChildrenController } from '../../budget-line-children.controller';

// Who may load a budget file (lot C1b: one file for both natures; lot R: one right for every
// budget line). Each route asks for `budget:admin`; that one right loads the lines of both
// natures from either list, so the controllers hand the service no rights of their own, only
// the caller and the item service of each nature. No database: the budget file service is a
// double here; the load of a mixed file is covered by budget-file.spec and the integration spec.
// The neutral routes (`/budget-lines/budget-file/*`) take the nature of the rows that name none
// as `nature`, which the routes of each nature gave by their path.

function testGuards() {
  for (const [controller, handlers] of [
    [SpendItemsController, ['exportBudgetFile', 'preflightBudgetFile', 'importBudgetFile']],
    [CapexItemsController, ['exportBudgetFile', 'preflightBudgetFile', 'importBudgetFile']],
    [BudgetLinesController, ['exportBudgetFile']],
    [BudgetLineChildrenController, ['preflightBudgetFile', 'importBudgetFile']],
  ] as Array<[any, string[]]>) {
    for (const handler of handlers) {
      assert.deepEqual(
        Reflect.getMetadata(REQUIRE_LEVEL_KEY, (controller.prototype as any)[handler]),
        { resource: 'budget', level: 'admin' },
        `${controller.name}.${handler}: budget:admin`,
      );
    }
  }
}

async function testControllers() {
  const opexSvc = { nature: 'opex' };
  const capexSvc = { nature: 'capex' };
  const audit = { log: async () => undefined };
  const freeze = { assertNotFrozen: async () => undefined };
  // [nature, label, preflight, load]: the routes of each nature, and the neutral routes given `nature`.
  type Load = (budgetFile: unknown, file: unknown, ctx: unknown) => Promise<unknown>;
  const opexItems = (budgetFile: unknown) => new SpendItemsController(opexSvc as any, undefined as any, undefined as any, undefined as any, budgetFile as any, audit as any, freeze as any, capexSvc as any, undefined as any);
  const capexItems = (budgetFile: unknown) => new CapexItemsController(capexSvc as any, undefined as any, undefined as any, undefined as any, budgetFile as any, audit as any, freeze as any, opexSvc as any, undefined as any);
  const neutral = (budgetFile: unknown) => new BudgetLineChildrenController(opexSvc as any, capexSvc as any, undefined as any, undefined as any, undefined as any, undefined as any, budgetFile as any, audit as any, freeze as any);
  const routes: Array<['opex' | 'capex', string, Load, Load]> = [
    ['opex', '/spend-items', (b, file, ctx) => opexItems(b).preflightBudgetFile(file as any, 'en', '', '', 'false', undefined, ctx as any), (b, file, ctx) => opexItems(b).importBudgetFile(file as any, '{"lines":[]}', 'en', '', '', 'false', undefined, ctx as any, {})],
    ['capex', '/capex-items', (b, file, ctx) => capexItems(b).preflightBudgetFile(file as any, 'en', '', '', 'false', undefined, ctx as any), (b, file, ctx) => capexItems(b).importBudgetFile(file as any, '{"lines":[]}', 'en', '', '', 'false', undefined, ctx as any, {})],
    ['opex', '/budget-lines?nature=opex', (b, file, ctx) => neutral(b).preflightBudgetFile(file as any, 'opex', 'en', '', '', 'false', undefined, ctx as any), (b, file, ctx) => neutral(b).importBudgetFile(file as any, '{"lines":[]}', 'opex', 'en', '', '', 'false', undefined, ctx as any, {})],
    ['capex', '/budget-lines?nature=capex', (b, file, ctx) => neutral(b).preflightBudgetFile(file as any, 'capex', 'en', '', '', 'false', undefined, ctx as any), (b, file, ctx) => neutral(b).importBudgetFile(file as any, '{"lines":[]}', 'capex', 'en', '', '', 'false', undefined, ctx as any, {})],
  ];
  for (const [scope, label, preflight, load] of routes) {
    const calls: Array<{ method: string; scope: string; caller: Record<string, unknown>; items?: unknown }> = [];
    const budgetFile = {
      preflight: async (route: string, _file: Buffer, caller: Record<string, unknown>) => {
        calls.push({ method: 'preflight', scope: route, caller });
        return { ok: true };
      },
      importFile: async (route: string, _file: Buffer, _snapshot: unknown, caller: Record<string, unknown>, _options: unknown, deps: { items: unknown }) => {
        calls.push({ method: 'import', scope: route, caller, items: deps.items });
        return { ok: true, dryRun: false, inserted: 0, updated: 0, createdSuppliers: false, createdDimensionValues: false };
      },
    };
    const file = { buffer: Buffer.from('nature,item_number\n') };
    const ctx = { manager: {}, tenantId: 'tenant', userId: 'user', isAdmin: false, permissions: { budget: 'admin' } };
    await preflight(budgetFile, file, ctx);
    await load(budgetFile, file, ctx);
    assert.deepEqual(
      calls.map((call) => [call.method, call.scope, call.caller]),
      [
        ['preflight', scope, { manager: {}, tenantId: 'tenant', userId: 'user' }],
        ['import', scope, { manager: {}, tenantId: 'tenant', userId: 'user' }],
      ],
      `${label}: the nature of the rows that name none, the caller, with no rights by nature`,
    );
    for (const call of calls.filter((entry) => entry.method === 'import')) {
      assert.deepEqual(call.items, { opex: opexSvc, capex: capexSvc }, `${label}: the item service of each nature`);
    }
  }
}

// The neutral routes need the nature of the rows that name none: without it, 400 before the file is read.
async function testNeutralNature() {
  const budgetFile = { preflight: async () => assert.fail('no preflight'), importFile: async () => assert.fail('no load') };
  const controller = new BudgetLineChildrenController(undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, budgetFile as any, undefined as any, undefined as any);
  const file = { buffer: Buffer.from('nature,item_number\n') } as any;
  const ctx = { manager: {}, tenantId: 'tenant', userId: 'user' } as any;
  for (const nature of [undefined, '', 'all', 'OPEX']) {
    assert.throws(() => controller.preflightBudgetFile(file, nature as any, 'en', '', '', 'false', undefined, ctx), BadRequestException, `preflight, nature ${nature}`);
    assert.throws(() => controller.importBudgetFile(file, '{}', nature as any, 'en', '', '', 'false', undefined, ctx, {}), BadRequestException, `load, nature ${nature}`);
  }
}

async function main() {
  testGuards();
  await testControllers();
  await testNeutralNature();
  console.log('budget-file-rights.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
