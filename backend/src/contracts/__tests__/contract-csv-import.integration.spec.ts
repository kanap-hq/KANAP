import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditService } from '../../audit/audit.service';
import { ContractsService } from '../contracts.service';
import { seedCompany, seedUser } from '../../spend/__tests__/cost-center.fixtures';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The contract CSV import, against a real database, each test in a transaction that is
// rolled back: a row identical to the stored contract (resolved company, supplier and owner
// included) counts as unchanged and writes nothing, in the dry run and the load alike.

const HEADER =
  'name;company_name;supplier_name;start_date;duration_months;auto_renewal;notice_period_months;yearly_amount_at_signature;currency;billing_frequency;status;owner_email;notes';

function contracts(): ContractsService {
  const args: any[] = Array.from({ length: 9 }, () => undefined);
  args[4] = new AuditService(undefined as any);
  args[7] = { syncFromSupplier: async () => undefined };
  return new (ContractsService as any)(...args);
}

function file(lines: string[]): Express.Multer.File {
  return { buffer: Buffer.from(lines.join('\n') + '\n', 'utf8') } as Express.Multer.File;
}

async function seedContract(runner: QueryRunner, values: Record<string, unknown>): Promise<string> {
  const columns = Object.keys(values);
  const [row] = await runner.query(
    `INSERT INTO contracts (${columns.join(', ')}, updated_at) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}, '2020-01-01T00:00:00Z') RETURNING id`,
    Object.values(values),
  );
  return row.id;
}

async function testIdenticalRowsUnchanged() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contract-csv');
    const { companyId } = await seedCompany(runner, tenantId, 'Fromage Co');
    const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Dell') RETURNING id`, [tenantId]);
    const email = `alice-${tenantId.slice(0, 8)}@fromage.co`;
    const ownerId = await seedUser(runner, tenantId, email);
    const common = { tenant_id: tenantId, company_id: companyId, supplier_id: supplier.id, currency: 'EUR', billing_frequency: 'annual' };
    const keptId = await seedContract(runner, {
      ...common, name: 'ESX Support', owner_user_id: ownerId, start_date: '2024-01-15', duration_months: 36,
      auto_renewal: true, notice_period_months: 3, yearly_amount_at_signature: 12000, notes: 'Kept notes',
    });
    const retiredId = await seedContract(runner, {
      ...common, name: 'Old backup', start_date: '2019-03-01', duration_months: 12, auto_renewal: false,
      notice_period_months: 1, yearly_amount_at_signature: 99.5, status: 'disabled', disabled_at: '2021-06-30T00:00:00Z',
    });
    const changedId = await seedContract(runner, {
      ...common, name: 'Laptops', start_date: '2025-02-01', duration_months: 24, auto_renewal: true,
      notice_period_months: 2, yearly_amount_at_signature: 5000,
    });
    const svc = contracts();
    const opts = { manager: runner.manager };
    const upload = file([
      HEADER,
      // The owner's email in another case, the amount without decimals: still the stored values.
      `ESX Support;Fromage Co;Dell;2024-01-15;36;yes;3;12000;eur;annual;enabled;${email.toUpperCase()};Kept notes`,
      'Old backup;Fromage Co;Dell;2019-03-01;12;no;1;99,50;EUR;annual;disabled;;',
      'Laptops;Fromage Co;Dell;2025-02-01;24;yes;2;5500;EUR;annual;enabled;;',
    ]);

    const check: any = await svc.importCsv({ file: upload, dryRun: true }, opts);
    assert.equal(check.ok, true, JSON.stringify(check.errors));
    assert.deepEqual([check.inserted, check.updated, check.unchanged], [0, 1, 2], 'dry run');

    const load: any = await svc.importCsv({ file: upload, dryRun: false }, opts);
    assert.equal(load.ok, true, JSON.stringify(load.errors));
    assert.deepEqual([load.inserted, load.updated, load.unchanged], [0, 1, 2], 'load');

    const audits = await runner.query(
      `SELECT record_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'contracts' ORDER BY record_id`,
      [tenantId],
    );
    assert.deepEqual(audits.map((row: any) => row.record_id), [changedId], 'only the changed contract is written');
    const stamps = await runner.query(
      `SELECT id, updated_at = '2020-01-01T00:00:00Z'::timestamptz AS kept, yearly_amount_at_signature::text AS amount
         FROM contracts WHERE tenant_id = $1 AND id = ANY($2)`,
      [tenantId, [keptId, retiredId, changedId]],
    );
    const byId = new Map(stamps.map((row: any) => [row.id, row]));
    assert.equal((byId.get(keptId) as any).kept, true, 'the identical contract keeps its updated_at');
    assert.equal((byId.get(retiredId) as any).kept, true, 'the identical disabled contract keeps its updated_at');
    assert.equal((byId.get(changedId) as any).amount, '5500.00');
  });
}

function errorsByColumn(result: { errors: Array<{ row?: number; column?: string; code?: string; params?: Record<string, unknown> }> }, row: number) {
  return Object.fromEntries(
    result.errors.filter((error) => error.row === row).map((error) => [error.column, { code: error.code, params: error.params ?? {} }]),
  );
}

// One pass reports every error of a row, in the dry run and the load, and writes nothing.
// A valid row in the same file gets no error of its own and is left as it was.
async function testEveryErrorOfARowIsReportedAndNothingIsWritten() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contract-csv-errors');
    const { companyId } = await seedCompany(runner, tenantId, 'Fromage Co');
    const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Dell') RETURNING id`, [tenantId]);
    const keptId = await seedContract(runner, {
      tenant_id: tenantId, company_id: companyId, supplier_id: supplier.id, currency: 'EUR', billing_frequency: 'annual',
      name: 'Kept Deal', start_date: '2024-01-15', duration_months: 36,
      auto_renewal: true, notice_period_months: 3, yearly_amount_at_signature: 12000,
    });
    const svc = contracts();
    const opts = { manager: runner.manager };
    const upload = file([
      HEADER,
      'New Deal;Ghost Corp;Ghost Supplier;2024-01-01;12;maybe;1;0;EUR;annual;enabled;;',
      'Kept Deal;Fromage Co;Dell;2024-01-15;36;yes;3;12000;EUR;annual;enabled;;',
      'Short;Fromage Co;Dell;2024-01-01;soon;no;1;0;EUR;annual;enabled;;',
    ]);
    for (const dryRun of [true, false]) {
      const result: any = await svc.importCsv({ file: upload, dryRun, mode: 'enrich' }, opts);
      assert.equal(result.ok, false, JSON.stringify(result.errors));
      assert.deepEqual(errorsByColumn(result, 2), {
        auto_renewal: { code: 'CSV_BOOLEAN_INVALID', params: { value: 'maybe' } },
        company_name: { code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Ghost Corp' } },
        supplier_name: { code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Ghost Supplier' } },
      }, dryRun ? 'dry run' : 'load');
      assert.deepEqual(errorsByColumn(result, 3), {}, 'the valid row has no error');
      assert.deepEqual(errorsByColumn(result, 4), {
        duration_months: { code: 'CSV_NUMBER_INVALID', params: { value: 'soon' } },
      });
      assert.deepEqual([result.inserted, result.updated, result.unchanged], [0, 0, 0]);
    }
    const names = await runner.query(`SELECT name FROM contracts WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
    assert.deepEqual(names.map((row: { name: string }) => row.name), ['Kept Deal'], 'the load writes nothing');
    const kept = await runner.query(
      `SELECT updated_at = '2020-01-01T00:00:00Z'::timestamptz AS kept FROM contracts WHERE id = $1`,
      [keptId],
    );
    assert.equal(kept[0].kept, true, 'the valid contract keeps its updated_at');

    // A clean file still loads under the route's rule (D21 of 26.11.9). On a new contract blank
    // month cells take 12 and 1 and a blank renewal is no; a written 0 stays 0. On a stored
    // contract blank cells keep its 36 and 3 months and its renewal.
    const clean = file([
      HEADER,
      'Zero;Fromage Co;Dell;2024-02-01;0;no;0;0;EUR;annual;enabled;;',
      'Blank;Fromage Co;Dell;2024-03-01;;;;0;EUR;annual;enabled;;',
      'Kept Deal;Fromage Co;Dell;2024-01-15;;;;12500;EUR;annual;enabled;;',
    ]);
    const loaded: any = await svc.importCsv({ file: clean, dryRun: false, mode: 'enrich' }, opts);
    assert.equal(loaded.ok, true, JSON.stringify(loaded.errors));
    assert.deepEqual([loaded.inserted, loaded.updated], [2, 1]);
    const stored = await runner.query(
      `SELECT name, duration_months, notice_period_months, auto_renewal
         FROM contracts WHERE tenant_id = $1 AND name = ANY($2) ORDER BY name`,
      [tenantId, ['Blank', 'Kept Deal', 'Zero']],
    );
    assert.deepEqual(stored, [
      { name: 'Blank', duration_months: 12, notice_period_months: 1, auto_renewal: false },
      { name: 'Kept Deal', duration_months: 36, notice_period_months: 3, auto_renewal: true },
      { name: 'Zero', duration_months: 0, notice_period_months: 0, auto_renewal: false },
    ]);
  });
}

async function testChangedOwnerIsUpdate() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contract-csv-owner');
    const { companyId } = await seedCompany(runner, tenantId, 'Fromage Co');
    const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Dell') RETURNING id`, [tenantId]);
    const ownerId = await seedUser(runner, tenantId, `owner-${tenantId.slice(0, 8)}@fromage.co`);
    await seedContract(runner, {
      tenant_id: tenantId, company_id: companyId, supplier_id: supplier.id, currency: 'EUR', billing_frequency: 'annual',
      name: 'ESX Support', owner_user_id: ownerId, start_date: '2024-01-15', duration_months: 36,
      auto_renewal: true, notice_period_months: 3, yearly_amount_at_signature: 12000,
    });
    // Under the route's rule (D21 of 26.11.9) a blank owner keeps the stored one: unchanged. `-`
    // clears it: an update, counted as one cleared value.
    const run = async (owner: string) => contracts().importCsv(
      { file: file([HEADER, `ESX Support;Fromage Co;Dell;2024-01-15;36;yes;3;12000;EUR;annual;enabled;${owner};`]), dryRun: true, mode: 'enrich' },
      { manager: runner.manager },
    ) as any;
    const blank = await run('');
    assert.equal(blank.ok, true, JSON.stringify(blank.errors));
    assert.deepEqual([blank.inserted, blank.updated, blank.unchanged, blank.cleared], [0, 0, 1, 0]);
    const cleared = await run('-');
    assert.equal(cleared.ok, true, JSON.stringify(cleared.errors));
    assert.deepEqual([cleared.inserted, cleared.updated, cleared.unchanged, cleared.cleared], [0, 1, 0, 1]);
  });
}

// Lot I3 of 26.11.9: the company, the supplier and the cost center are found by their name exactly,
// case aside, then accents aside (for a person who reads their module), as the other imports. Each
// match beyond case is listed (`matches`) and may be undone (`unmatched`); several names refuse the
// row (`CSV_NAME_AMBIGUOUS_AMONG`); a name nothing finds is refused as before.
async function testNamesBeyondCaseAndAccents() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contract-csv-names');
    const { companyId } = await seedCompany(runner, tenantId, 'Fromage & Co SA');
    const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name, item_number) VALUES ($1, 'Société Générale', 7) RETURNING id`, [tenantId]);
    const center = async (code: string, name: string): Promise<string> => (await runner.query(
      `INSERT INTO cost_centers (tenant_id, code, name, kind, company_id) VALUES ($1, $2, $3, 'cost_center', $4) RETURNING id`,
      [tenantId, code, name, companyId],
    ))[0].id;
    const operations = await center('OPS', 'Exploitation réseau');
    await center('HQ1', 'Siège');
    await center('HQ2', 'siège');
    const header = `${HEADER};cost_center`;
    const row = (name: string, company: string, supplierName: string, place = '') =>
      `${name};${company};${supplierName};2026-01-01;12;no;1;100;EUR;annual;enabled;;;${place}`;
    const svc = contracts();
    const admin = { isAdmin: true };
    const upload = file([
      header,
      row('Exact', 'Fromage & Co SA', 'Société Générale', 'Exploitation réseau'),
      row('Case', 'fromage & co sa', 'SOCIÉTÉ GÉNÉRALE', 'exploitation RÉSEAU'),
      row('Accents', 'Fromage & Co SA', 'Societe Generale', 'Exploitation reseau'),
      row('Accents again', 'Fromage & Co SA', 'societe generale'),
    ]);
    for (const dryRun of [true, false]) {
      const result: any = await svc.importCsv({ file: upload, dryRun, access: admin }, { manager: runner.manager });
      assert.equal(result.ok, true, JSON.stringify(result.errors));
      assert.equal(result.inserted, dryRun ? 4 : 4);
      assert.deepEqual(result.matches, [
        { column: 'supplier_name', name: null, value: 'Societe Generale', target: 'Société Générale', ref: 'SUP-7', origin: 'server', reason: 'accents', lines: [4, 5], count: 2, undoable: true },
        { column: 'cost_center', name: null, value: 'Exploitation reseau', target: 'Exploitation réseau', ref: null, origin: 'server', reason: 'accents', lines: [4], count: 1, undoable: true },
      ], dryRun ? 'the check lists the matches' : 'the load lists the matches');
      assert.equal(result.matchesTotal, 2);
      if (!dryRun) {
        const stored = await runner.query(
          `SELECT name, company_id, supplier_id, cost_center_id FROM contracts WHERE tenant_id = $1 ORDER BY name`,
          [tenantId],
        );
        assert.deepEqual(stored.map((item: any) => [item.name, item.company_id, item.supplier_id, item.cost_center_id]), [
          ['Accents', companyId, supplier.id, operations],
          ['Accents again', companyId, supplier.id, null],
          ['Case', companyId, supplier.id, operations],
          ['Exact', companyId, supplier.id, operations],
        ]);
      }
    }

    const refusals = async (lines: string[], params: Record<string, unknown>) => {
      const result: any = await svc.importCsv({ file: file([header, ...lines]), dryRun: true, ...params }, { manager: runner.manager });
      assert.equal(result.ok, false);
      return result;
    };
    // Undone, the value is a name nothing finds; a value case aside is still found.
    const undone = await refusals([row('Undone', 'Fromage & Co SA', 'Societe Generale'), row('Kept', 'FROMAGE & CO SA', 'Société Générale')], {
      access: admin, unmatched: [{ column: 'supplier_name', value: 'societe generale' }],
    });
    assert.deepEqual(errorsByColumn(undone, 2), { supplier_name: { code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Societe Generale' } } });
    assert.deepEqual(errorsByColumn(undone, 3), {});
    assert.equal(undone.matches, undefined);
    // A person who does not read the suppliers: no name found beyond case.
    const unread = await refusals([row('Unread', 'Fromage & Co SA', 'Societe Generale')], { access: { permissions: { contracts: 'admin', companies: 'reader' } } });
    assert.deepEqual(errorsByColumn(unread, 2), { supplier_name: { code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Societe Generale' } } });
    assert.equal(unread.matches, undefined);
    // Two cost centers of one name case aside, and a name of both accents aside, refuse the row; a name nothing finds too.
    const several = await refusals([
      row('Case twice', 'Fromage & Co SA', 'Société Générale', 'SIÈGE'),
      row('Accents twice', 'Fromage & Co SA', 'Société Générale', 'Siege'),
      row('Exact one', 'Fromage & Co SA', 'Société Générale', 'siège'),
      row('Unknown', 'Fromage & Co SA', 'Ghost', 'Ghost place'),
    ], { access: admin });
    const sorted = (entry: any) => ({ ...entry, params: { ...entry.params, names: String(entry.params.names).split(', ').sort().join(', ') } });
    assert.deepEqual(sorted(errorsByColumn(several, 2).cost_center), { code: 'CSV_NAME_AMBIGUOUS_AMONG', params: { value: 'SIÈGE', names: 'HQ1, HQ2' } });
    assert.deepEqual(sorted(errorsByColumn(several, 3).cost_center), { code: 'CSV_NAME_AMBIGUOUS_AMONG', params: { value: 'Siege', names: 'HQ1, HQ2' } });
    assert.deepEqual(Object.keys(errorsByColumn(several, 2)), ['cost_center']);
    assert.deepEqual(Object.keys(errorsByColumn(several, 3)), ['cost_center']);
    assert.deepEqual(errorsByColumn(several, 4), {});
    assert.deepEqual(errorsByColumn(several, 5), {
      cost_center: { code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Ghost place' } },
      supplier_name: { code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Ghost' } },
    });
  });
}

// An export imported again as it is changes nothing, whatever the contract holds: a disabled cost
// center, company, supplier or owner, and two cost centers of one name, written by their code. The
// center a contract has is always accepted; a disabled one is refused to another contract.
async function testExportImportedAgainIsUnchanged() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contract-csv-again');
    const { companyId } = await seedCompany(runner, tenantId, 'Fromage Co');
    const { companyId: closedCompany } = await seedCompany(runner, tenantId, 'Closed Co');
    const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Dell') RETURNING id`, [tenantId]);
    const [closedSupplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name, status, disabled_at) VALUES ($1, 'Old Dell', 'disabled', '2020-01-01') RETURNING id`, [tenantId]);
    const ownerId = await seedUser(runner, tenantId, `gone-${tenantId.slice(0, 8)}@fromage.co`, 'disabled');
    const center = async (code: string, name: string, disabled = false): Promise<string> => (await runner.query(
      `INSERT INTO cost_centers (tenant_id, code, name, kind, company_id, status, disabled_at) VALUES ($1, $2, $3, 'cost_center', $4, $5, $6) RETURNING id`,
      [tenantId, code, name, companyId, disabled ? 'disabled' : 'enabled', disabled ? '2020-01-01' : null],
    ))[0].id;
    const [ops, closed, hq1, hq2, hq3] = [await center('OPS', 'Operations'), await center('OLD', 'Old center', true),
      await center('HQ1', 'Head office'), await center('HQ2', 'Head office'), await center('HQ3', 'Head Office', true)];
    await runner.query(`UPDATE companies SET status = 'disabled', disabled_at = '2020-01-01' WHERE id = $1`, [closedCompany]);
    const common = { tenant_id: tenantId, company_id: companyId, supplier_id: supplier.id, start_date: '2024-01-15', duration_months: 36, auto_renewal: true };
    const ids: Record<string, string> = {};
    for (const [index, [name, values]] of Object.entries({
      'In operations': { cost_center_id: ops },
      'In a closed center': { cost_center_id: closed },
      'In the first office': { cost_center_id: hq1 },
      'In the second office': { cost_center_id: hq2 },
      'In the closed office': { cost_center_id: hq3 },
      'All closed': { company_id: closedCompany, supplier_id: closedSupplier.id, owner_user_id: ownerId, status: 'disabled', disabled_at: '2025-03-01T12:00:00Z' },
    }).entries()) ids[name] = await seedContract(runner, { ...common, item_number: index + 1, name, ...values });
    const svc = contracts();
    const opts = { manager: runner.manager };
    const access = { isAdmin: true };
    const importCsv = async (content: string, dryRun: boolean): Promise<any> =>
      svc.importCsv({ file: { buffer: Buffer.from(content, 'utf8') } as Express.Multer.File, dryRun, access, mode: 'enrich' }, opts);

    const { content } = await svc.exportCsv('data', opts);
    for (const text of [content, content.replace(/^(\uFEFF?)?CTR-\d+/gm, '')]) {
      for (const dryRun of [true, false]) {
        const result = await importCsv(text, dryRun);
        assert.equal(result.ok, true, JSON.stringify(result.errors));
        assert.deepEqual([result.inserted, result.updated, result.unchanged], [0, 0, 6], 'with and without the references, all unchanged');
      }
    }
    const cells = new Map(content.trim().split(/\r?\n/).slice(1).map((line) => [line.split(',')[1], line.split(',')[4]]));
    assert.deepEqual(
      ['In operations', 'In a closed center', 'In the first office', 'In the second office', 'In the closed office'].map((name) => cells.get(name)),
      ['Operations', 'Old center', 'HQ1', 'HQ2', 'HQ3'],
      'the name, or the code when several centers have it',
    );

    // Another column changed: the row loads, its disabled center kept.
    const renoticed = await importCsv('reference,cost_center,notice_period_months\nCTR-2,Old center,6\n', false);
    assert.equal(renoticed.ok, true, JSON.stringify(renoticed.errors));
    assert.equal(renoticed.updated, 1);
    // Another contract may not take it; an enabled one is found by its code.
    const refused = await importCsv('reference,cost_center\nCTR-1,Old center\nCTR-3,OLD\nCTR-4,Head office\nCTR-5,Head office\n', true);
    assert.deepEqual(refused.errors.map((error: any) => [error.row, error.code]), [
      [2, 'CSV_REFERENCE_DISABLED'], [3, 'CSV_REFERENCE_DISABLED'], [5, 'CSV_NAME_AMBIGUOUS_AMONG'],
    ]);
    const moved = await importCsv('reference,cost_center\nCTR-1,hq2\n', false);
    assert.equal(moved.ok, true, JSON.stringify(moved.errors));
    const stored = await runner.query(`SELECT id, cost_center_id, notice_period_months AS notice FROM contracts WHERE id = ANY($1) ORDER BY item_number`, [[ids['In operations'], ids['In a closed center']]]);
    assert.deepEqual(stored.map((row: any) => [row.cost_center_id, row.notice]), [[hq2, 1], [closed, 6]]);
  });
}

/** The months and the start year have bounds, refused with a code; a stored value past them stays, the other fields still save. */
async function testBoundsOfTheTerms() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contract-bounds');
    const { companyId } = await seedCompany(runner, tenantId, 'Acme');
    const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Dell') RETURNING id, name`, [tenantId]);
    const svc = contracts();
    const opts = { manager: runner.manager };
    const base = { name: 'Bounded', company_id: companyId, supplier_id: supplier.id, start_date: '2026-01-01' };
    const refusal = async (call: Promise<unknown>) => call.then(() => null, (error: any) => error.getResponse().code);
    assert.equal(await refusal(svc.create({ ...base, duration_months: 12_001 }, undefined, opts)), 'CONTRACT_MONTHS_OUT_OF_RANGE');
    assert.equal(await refusal(svc.create({ ...base, notice_period_months: 12_001 }, undefined, opts)), 'CONTRACT_MONTHS_OUT_OF_RANGE');
    assert.equal(await refusal(svc.create({ ...base, start_date: '0026-01-01' }, undefined, opts)), 'YEAR_OUT_OF_RANGE');
    const saved: any = await svc.create({ ...base, duration_months: 12_000, disabled_at: '9999-12-31' }, undefined, opts);
    assert.equal(saved.duration_months, 12_000);

    const id = await seedContract(runner, { ...base, tenant_id: tenantId, item_number: 900, name: 'Older', duration_months: 2147483647, auto_renewal: true });
    const kept: any = await svc.update(id, { notes: 'read again', duration_months: 2147483647 }, undefined, opts);
    assert.equal(kept.duration_months, 2147483647);
    assert.equal(await refusal(svc.update(id, { duration_months: 2147483646 }, undefined, opts)), 'CONTRACT_MONTHS_OUT_OF_RANGE');
    assert.equal((await svc.get(id, opts as any)).name, 'Older', 'the contract opens');

    const again: any = await svc.importCsv({
      file: { buffer: Buffer.from((await svc.exportCsv('data', opts)).content, 'utf8') } as Express.Multer.File, dryRun: true, access: { isAdmin: true }, mode: 'enrich',
    }, opts);
    assert.deepEqual([again.ok, again.unchanged], [true, 2], JSON.stringify(again.errors));

    const file = 'name,company_name,supplier_name,start_date,duration_months,notice_period_months\n'
      + `Too long,Acme,${supplier.name},2026-01-01,99999,1\nToo early,Acme,${supplier.name},0026-01-01,12,1\n`;
    const checked: any = await svc.importCsv({ file: { buffer: Buffer.from(file, 'utf8') } as Express.Multer.File, dryRun: true, access: { isAdmin: true }, mode: 'enrich' }, opts);
    const codes = checked.errors.map((error: any) => `${error.row} ${error.column} ${error.code}`);
    assert.ok(codes.includes('2 duration_months CONTRACT_MONTHS_OUT_OF_RANGE'), codes.join('; '));
    assert.ok(codes.some((code: string) => code.startsWith('3 start_date ')), codes.join('; '));
  });
}

// A row links a contract to an active company and supplier (end of validity, not the stored status);
// a contract keeps the ones it already has, found by its reference or by its name and supplier.
async function testDisabledCompanyOrSupplierIsRefused() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contract-csv-disabled');
    const { companyId } = await seedCompany(runner, tenantId, 'Fromage Co');
    const { companyId: closedCompany } = await seedCompany(runner, tenantId, 'Old Dairy');
    const { companyId: closingCompany } = await seedCompany(runner, tenantId, 'Closing Dairy');
    // The stored status lags on purpose: only the end of validity counts.
    await runner.query(`UPDATE companies SET status = 'enabled', disabled_at = '2020-01-01' WHERE id = $1`, [closedCompany]);
    await runner.query(`UPDATE companies SET status = 'disabled', disabled_at = now() + interval '1 year' WHERE id = $1`, [closingCompany]);
    const supplier = async (name: string, status: string, disabledAt: string | null): Promise<string> => (await runner.query(
      `INSERT INTO suppliers (tenant_id, name, status, disabled_at) VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, name, status, disabledAt],
    ))[0].id;
    const dell = await supplier('Dell', 'enabled', null);
    const closedSupplier = await supplier('Old Dell', 'enabled', '2020-01-01');
    await supplier('Closing Dell', 'disabled', new Date(Date.now() + 365 * 86_400_000).toISOString());
    const common = { tenant_id: tenantId, start_date: '2025-01-01', duration_months: 12, currency: 'EUR', billing_frequency: 'annual' };
    await seedContract(runner, { ...common, item_number: 1, name: 'Active', company_id: companyId, supplier_id: dell });
    await seedContract(runner, { ...common, item_number: 2, name: 'Closed', company_id: closedCompany, supplier_id: closedSupplier });
    const svc = contracts();
    const importCsv = async (lines: string[], dryRun: boolean): Promise<any> =>
      svc.importCsv({ file: file(lines), dryRun, mode: 'enrich' }, { manager: runner.manager });
    const stored = () => runner.query(
      `SELECT name, company_id, supplier_id, notice_period_months, updated_at FROM contracts WHERE tenant_id = $1 ORDER BY item_number, name`,
      [tenantId],
    );

    const NEW = 'name;company_name;supplier_name;start_date';
    const company = [2, 'company_name', 'CSV_REFERENCE_DISABLED', 'Old Dairy'];
    const closed = [2, 'supplier_name', 'CSV_REFERENCE_DISABLED', 'Old Dell'];
    const before = await stored();
    for (const [label, lines, expected] of [
      ['new contract, disabled company', [NEW, 'New;Old Dairy;Dell;2026-01-01'], [company]],
      ['new contract, disabled supplier', [NEW, 'New;Fromage Co;Old Dell;2026-01-01'], [closed]],
      ['new contract, both disabled', [NEW, 'New;Old Dairy;Old Dell;2026-01-01'], [company, closed]],
      ['moved to a disabled supplier', ['reference;supplier_name', 'CTR-1;Old Dell'], [closed]],
      ['moved to a disabled company, by reference', ['reference;company_name', 'CTR-1;Old Dairy'], [company]],
      ['moved to a disabled company, by name and supplier', ['name;supplier_name;company_name', 'Active;Dell;Old Dairy'], [company]],
    ] as Array<[string, string[], unknown[]]>) {
      for (const dryRun of [true, false]) {
        const result = await importCsv(lines, dryRun);
        assert.equal(result.ok, false, `${label}, dry run ${dryRun}`);
        assert.deepEqual(result.errors.map((error: any) => [error.row, error.column, error.code, error.params?.value]), expected, `${label}, dry run ${dryRun}`);
      }
    }
    assert.deepEqual(await stored(), before, 'nothing is written');

    // The contract keeps its disabled company and supplier: another column changes.
    for (const [lines, notice] of [
      [['reference;company_name;supplier_name;notice_period_months', 'CTR-2;Old Dairy;Old Dell;4'], 4],
      [['name;company_name;supplier_name;notice_period_months', 'Closed;Old Dairy;Old Dell;5'], 5],
    ] as Array<[string[], number]>) {
      for (const dryRun of [true, false]) {
        const result = await importCsv(lines, dryRun);
        assert.equal(result.ok, true, JSON.stringify(result.errors));
        assert.deepEqual([result.inserted, result.updated], [0, 1]);
      }
      const row = (await stored()).find((contract: any) => contract.name === 'Closed');
      assert.deepEqual([row.company_id, row.supplier_id, row.notice_period_months], [closedCompany, closedSupplier, notice]);
    }

    // An end of validity to come: still active, whatever the stored status.
    for (const dryRun of [true, false]) {
      const result = await importCsv([NEW, 'Closing;Closing Dairy;Closing Dell;2026-01-01'], dryRun);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
      assert.equal(result.inserted, 1);
    }
  });
}

void runSpecs('contract-csv-import.integration.spec', [
  ['testBoundsOfTheTerms', testBoundsOfTheTerms],
  ['testIdenticalRowsUnchanged', testIdenticalRowsUnchanged],
  ['testExportImportedAgainIsUnchanged', testExportImportedAgainIsUnchanged],
  ['testDisabledCompanyOrSupplierIsRefused', testDisabledCompanyOrSupplierIsRefused],
  ['testChangedOwnerIsUpdate', testChangedOwnerIsUpdate],
  ['testEveryErrorOfARowIsReportedAndNothingIsWritten', testEveryErrorOfARowIsReportedAndNothingIsWritten],
  ['testNamesBeyondCaseAndAccents', testNamesBeyondCaseAndAccents],
]);
