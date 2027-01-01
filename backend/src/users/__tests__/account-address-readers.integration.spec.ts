import 'dotenv/config';
import type { QueryRunner } from 'typeorm';
import { AiTaskMutationSupportService } from '../../ai/mutation/ai-task-mutation-support.service';
import { normalizeTaskPersonFilters } from '../../ai/query/ai-task-read';
import { usersByEmail } from '../../applications/application-csv.config';
import { AuditService } from '../../audit/audit.service';
import { CsvFieldType } from '../../common/csv';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { ContractsService } from '../../contracts/contracts.service';
import { CostCentersCsvService } from '../../cost-centers/cost-centers-csv.service';
import { CostCentersService } from '../../cost-centers/cost-centers.service';
import { incidentCsvConfig } from '../../incidents/incident-csv.config';
import { IncidentJournalImportService } from '../../incidents/services/incident-journal-import.service';
import { seedCompany, seedUser } from '../../spend/__tests__/cost-center.fixtures';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { taskCsvConfig } from '../../tasks/task-csv.config';

// Two accounts of a workspace may have addresses that differ by case alone. Every reader of an address
// follows `accountOfAddress`: the exact address wins, and another spelling names neither of them.

type People = { runner: QueryRunner; tenantId: string; upper: string; lower: string; address: string; typed: Array<[string, string | null]> };

async function withTwins(test: (people: People) => Promise<void>) {
  // Both orders of creation: the answer never depends on the row the database gives first.
  for (const upperFirst of [true, false]) {
    await inRolledBackTransaction(async (runner) => {
      const tenantId = await seedTenant(runner, 'addr');
      const address = `ana-${tenantId.slice(0, 8)}@example.com`;
      const capital = address.replace('ana', 'Ana');
      const ids: Record<string, string> = {};
      for (const email of upperFirst ? [capital, address] : [address, capital]) ids[email] = await seedUser(runner, tenantId, email);
      const [upper, lower] = [ids[capital], ids[address]];
      await runner.query(`UPDATE users SET first_name = 'Upper' WHERE id = $1`, [upper]);
      await runner.query(`UPDATE users SET first_name = 'Lower' WHERE id = $1`, [lower]);
      await test({ runner, tenantId, upper, lower, address, typed: [[capital, upper], [address, lower], [address.replace('ana', 'ANA'), null]] });
    });
  }
}

const file = (lines: string[]) => ({ buffer: Buffer.from(lines.join('\n') + '\n', 'utf8'), originalname: 'i.csv' }) as Express.Multer.File;

async function testMasterDataImports() {
  await withTwins(async ({ runner, tenantId, typed }) => {
    const { manager } = runner;
    const audit = new AuditService(undefined as any);
    await seedCompany(runner, tenantId, 'Fromage Co');
    await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Dell')`, [tenantId]);
    const centers = new CostCentersCsvService(new CostCentersService(audit));
    const args: any[] = Array.from({ length: 9 }, () => undefined);
    args[4] = audit;
    args[7] = { syncFromSupplier: async () => undefined };
    const contracts = new (ContractsService as any)(...args);
    for (const [index, [email, expected]] of typed.entries()) {
      const center: any = await centers.importCsv({ file: file(['code;kind;name;owner_email', `C${index};group;Center ${index};${email}`]), dryRun: false }, { manager, tenantId, userId: null } as any);
      const contract: any = await contracts.importCsv({ file: file(['name;company_name;supplier_name;start_date;owner_email', `Contract ${index};Fromage Co;Dell;2024-01-15;${email}`]), dryRun: false }, { manager });
      if (!expected) {
        for (const result of [center, contract]) assert.deepEqual(result.errors.map((e: any) => [e.column, e.code]), [['owner_email', 'CSV_NAME_AMBIGUOUS']]);
        continue;
      }
      assert.deepEqual([center.errors, contract.errors], [[], []]);
      assert.equal((await runner.query(`SELECT owner_user_id FROM cost_centers WHERE tenant_id = $1 AND code = $2`, [tenantId, `C${index}`]))[0].owner_user_id, expected, 'cost center');
      assert.equal((await runner.query(`SELECT owner_user_id FROM contracts WHERE tenant_id = $1 AND name = $2`, [tenantId, `Contract ${index}`]))[0].owner_user_id, expected, 'contract');
    }
  });
}

async function testFieldEngine() {
  await withTwins(async ({ runner, tenantId, typed, upper, lower, address }) => {
    const { manager } = runner;
    const resolver = new CsvResolverService();
    const cache = await resolver.preloadResolvers(tenantId, [{ csvColumn: 'owner', entityProperty: 'owner_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' } as any], manager);
    const written = resolver.buildReverseLookup('users', cache);
    assert.deepEqual([written.get(upper), written.get(lower)], [address.replace('ana', 'Ana'), address], 'an export writes each address');
    const owners = await usersByEmail(manager, tenantId);
    const reporter = incidentCsvConfig.fields.find((field) => field.csvColumn === 'reporter')!;
    for (const [email, expected] of typed) {
      assert.equal(resolver.resolve('users', email, cache)?.id ?? null, expected, 'resolve');
      const named = resolver.resolveName('users', email, cache, { beyondCase: true });
      assert.equal(named.kind === 'one' ? named.entry.id : null, expected, 'resolveName');
      assert.equal(owners.get(email) ?? null, expected, 'application owners');
      const context: any = { tenantId, manager, resolverCache: cache, params: { dryRun: true, operation: 'upsert' } };
      const read = await (async () => reporter.importTransformFn!(email, {}, context, 2))().catch(() => null);
      assert.equal(read, expected, 'incident reporter');
      const row: any = { rowNumber: 2, raw: { title: 'T', owner_email_1: email }, parsed: { title: 'T' }, existingEntity: null, isInsert: true, errors: [], warnings: [] };
      await taskCsvConfig.afterValidate!([row], context);
      assert.deepEqual(row.parsed.owner_ids ?? [], expected ? [expected] : [], 'task owners');
    }
  });
}

async function testJournalAndKad() {
  await withTwins(async ({ runner, tenantId, typed, upper }) => {
    const { manager } = runner;
    const authors = await (new (IncidentJournalImportService as any)() as any).loadAuthors(manager, tenantId, typed.map(([email]) => email));
    const support: any = new (AiTaskMutationSupportService as any)();
    for (const [email, expected] of typed) {
      assert.equal(authors.find(email)?.id ?? null, expected, 'journal author');
      const { assignee } = (await normalizeTaskPersonFilters({ manager, tenantId } as any, 'tasks', { assignee: [email, null, upper] }))!;
      const name = expected ? (expected === upper ? 'Upper Owner' : 'Lower Owner') : email;
      assert.deepEqual(assignee, [name, null, 'Upper Owner'], 'filter of a task list');
      for (const read of ['resolveAssignee', 'resolveUserReference']) {
        assert.equal(await support[read]({ manager, tenantId }, email).then((found: any) => found.id, () => null), expected, read);
      }
    }
  });
}

void runSpecs('account-address-readers', [
  ['cost centers and contracts', testMasterDataImports],
  ['the field engine: export, import, owners, incidents, tasks', testFieldEngine],
  ['the incident journal and Kad', testJournalAndKad],
]);
