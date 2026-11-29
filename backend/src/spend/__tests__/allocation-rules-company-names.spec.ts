import * as assert from 'node:assert/strict';
import { AllocationRulesController } from '../allocation-rules.controller';
import { AllocationRuleResolution } from '../allocation-rules.service';

/**
 * The default allocation names a company only to a person who reads the companies. The read is
 * open to every member: without that right, the turnover warning keeps one item per company left
 * out, without its id or name, and the split by company is left out; the selection keeps one blank
 * item per company, so the screen counts them, and a save of the method without it keeps it.
 */

const TENANT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

function resolution(): AllocationRuleResolution {
  return {
    fiscal_year: 2026,
    mode: 'manual_company',
    method: 'turnover',
    source: 'tenant',
    standard_mode: 'auto',
    standard_method: 'headcount',
    tenant_mode: 'manual_company',
    tenant_method: 'turnover',
    company_ids: ['paris', 'newyork', 'tokyo'],
    shares: [{ company_id: 'paris', allocation_pct: 100 }],
    preview_error: null,
    preview_warning: {
      code: 'turnover_fx_missing',
      reportingCurrency: 'EUR',
      items: [
        { companyId: 'newyork', companyName: 'Fromage & Co Inc.', currency: 'USD', year: 2026 },
        { companyId: 'tokyo', companyName: 'Fromage KK', currency: 'JPY', year: 2026 },
      ],
    },
  };
}

/** The controller, with the person's roles granting `permissions` (or the Administrator role). */
function controller(permissions: Record<string, string>, administrator = false) {
  const saves: unknown[] = [];
  const svc = {
    resolve: async () => resolution(),
    setTenantMethod: async (_tenant: string, _year: number, input: unknown) => { saves.push(input); return resolution(); },
    clearTenantMethod: async () => resolution(),
  };
  const perms = { listForRoles: async () => new Map(Object.entries(permissions)) };
  const manager = {
    query: async () => [{ role_id: 'role-1', role_name: administrator ? 'administrator' : 'budget member' }],
  };
  const req = { user: { sub: USER }, tenant: { id: TENANT }, queryRunner: { manager } };
  return { ctrl: new AllocationRulesController(svc as any, perms as any, undefined as any), req, saves };
}

async function testANonReaderGetsNoCompanyName() {
  const { ctrl, req } = controller({ budget_ops: 'reader' });
  const body = await ctrl.getActive('2026', req);
  const json = JSON.stringify(body);
  assert.ok(!json.includes('Fromage'), `no company name: ${json}`);
  assert.equal(body.preview_warning?.items.length, 2, 'the warning still counts the companies left out');
  assert.equal(body.preview_warning?.companiesWithheld, true);
  assert.deepEqual(body.preview_warning?.items.map((item) => [item.companyId, item.companyName, item.currency]), [['', '', 'USD'], ['', '', 'JPY']]);
  assert.deepEqual(body.shares, [], 'no split by company');
  assert.ok(!json.includes('paris') && !json.includes('newyork') && !json.includes('tokyo'), `no company id: ${json}`);
  assert.deepEqual(body.company_ids, ['', '', ''], 'the selection is counted, without its ids');
}

async function testACompaniesReaderGetsTheNames() {
  const { ctrl, req } = controller({ budget_ops: 'reader', companies: 'reader' });
  const body = await ctrl.getActive('2026', req);
  assert.deepEqual(body.preview_warning?.items.map((item) => item.companyName), ['Fromage & Co Inc.', 'Fromage KK']);
  assert.equal(body.preview_warning?.companiesWithheld, undefined);
  assert.equal(body.shares.length, 1);
  const admin = controller({}, true);
  assert.equal((await admin.ctrl.getActive('2026', admin.req)).preview_warning?.items[0].companyName, 'Fromage & Co Inc.', 'an administrator reads everything');
}

async function testTheWritesFollowTheGuardsPermissions() {
  const { ctrl } = controller({});
  const writer = { user: { sub: USER }, tenant: { id: TENANT }, isAdmin: false, permissions: { budget_ops: 'admin' } };
  const saved = await ctrl.setActive('2026', { mode: 'manual_company', method: 'turnover', company_ids: ['paris'] }, writer);
  assert.ok(!JSON.stringify(saved).includes('Fromage'), 'the answer to a save names no company');
  const cleared = await ctrl.clearActive('2026', writer);
  assert.ok(!JSON.stringify(cleared).includes('Fromage'), 'nor the answer to a reset');
  const reader = { ...writer, permissions: { budget_ops: 'admin', companies: 'reader' } };
  assert.equal((await ctrl.setActive('2026', {}, reader)).preview_warning?.items[0].companyName, 'Fromage & Co Inc.');
}

async function testASaveWithoutTheSelectionKeepsItForWhoDoesNotReadTheCompanies() {
  const { ctrl, saves } = controller({});
  const writer = { user: { sub: USER }, tenant: { id: TENANT }, isAdmin: false, permissions: { budget_ops: 'admin' } };
  await ctrl.setActive('2026', { mode: 'manual_company', method: 'headcount' }, writer);
  assert.deepEqual(saves[0], { mode: 'manual_company', method: 'headcount', company_ids: ['paris', 'newyork', 'tokyo'] }, 'the stored selection is kept');
  // The automatic mode clears the selection, as for anyone.
  await ctrl.setActive('2026', { mode: 'auto', method: 'headcount' }, writer);
  assert.deepEqual(saves[1], { mode: 'auto', method: 'headcount' });
  // A selection sent is the one saved.
  await ctrl.setActive('2026', { mode: 'manual_company', method: 'headcount', company_ids: ['paris'] }, writer);
  assert.deepEqual(saves[2], { mode: 'manual_company', method: 'headcount', company_ids: ['paris'] });
  // Who reads the companies sends the selection: without it, the save goes as sent (and is refused).
  const reader = { ...writer, permissions: { budget_ops: 'admin', companies: 'reader' } };
  await ctrl.setActive('2026', { mode: 'manual_company', method: 'headcount' }, reader);
  assert.deepEqual(saves[3], { mode: 'manual_company', method: 'headcount' });
}

async function main() {
  await testANonReaderGetsNoCompanyName();
  await testACompaniesReaderGetsTheNames();
  await testTheWritesFollowTheGuardsPermissions();
  await testASaveWithoutTheSelectionKeepsItForWhoDoesNotReadTheCompanies();
  console.log('allocation-rules-company-names.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
