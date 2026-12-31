import 'dotenv/config';
import type { QueryRunner } from 'typeorm';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import type { CsvImportParams, CsvImportResult } from '../../common/csv';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../application.entity';
import { ApplicationsCsvService } from '../applications-csv.service';
import { ApplicationsCrudService } from '../services/applications-crud.service';
import { ApplicationsListService } from '../services/applications-list.service';
import { ApplicationsOwnersService } from '../services/applications-owners.service';
import { ImportExamplesService } from '../../import-examples/import-examples.service';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';

// The Deployments column of the applications file (`application-deployments-csv.ts`). The export
// writes each deployment `environment[/name][:Company|Company]`; imported back as it is, it changes
// nothing. The import creates the deployments missing and gives a deployment the companies its entry
// names, through `AppInstancesService`, and deletes none; a value it cannot read, a company outside
// the application, an ambiguous entry, an entry without companies that would make a named deployment
// shared, or a change with a thread (bindings it would delete) is an error of its row, the other rows
// read on. A name holding the cell's reserved characters is escaped by the export and read back.

type Ctx = {
  runner: QueryRunner;
  tenantId: string;
  csv: ApplicationsCsvService;
  apps: Record<'alpha' | 'beta' | 'gamma' | 'delta' | 'iota', string>;
};

async function inTenant(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'app-csv-deployments');
    const manager = runner.manager;
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const audit = new AuditService(manager.getRepository(AuditLog));
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const resolver = new CsvResolverService();
    const repo = manager.getRepository(Application);
    const csv = new ApplicationsCsvService(
      repo, null as any, null as any,
      new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()), resolver, audit,
      new ApplicationsListService(repo), settings,
    );
    const crud = new ApplicationsCrudService(repo, audit, null as any, settings, null as any);
    const owners = new ApplicationsOwnersService(repo, audit);
    const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
    const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Quimper') RETURNING id`, [tenantId, name]);
    const north = await company('North');
    const south = await company('South');
    await company('West');
    const app = async (name: string, companyIds: string[]) => {
      const created = await crud.create({ name } as any, null, { manager });
      if (companyIds.length > 0) await owners.replaceCompaniesAndDepartments(created.id, { company_ids: companyIds, department_ids: [] }, null, { manager });
      return String(created.id);
    };
    const deployment = async (appId: string, environment: string, companyIds: string[], name: string | null = null) => {
      const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, appId, environment, name]);
      for (const companyId of companyIds) {
        await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, appId, id, companyId]);
      }
      return id;
    };
    const apps = {
      alpha: await app('Alpha', [north, south]),
      beta: await app('Beta', [north, south]),
      gamma: await app('Gamma', [south]),
      delta: await app('Delta', [north]),
      iota: await app('Iota', [north, south]),
    };
    await deployment(apps.alpha, 'prod', [north]);
    await deployment(apps.alpha, 'prod', [south]);
    await deployment(apps.alpha, 'prod', [], 'Group');
    await deployment(apps.alpha, 'qa', []);
    const betaProd = await deployment(apps.beta, 'prod', [north, south]);
    const gammaProd = await deployment(apps.gamma, 'prod', []);
    await deployment(apps.iota, 'prod', [north]);
    await deployment(apps.iota, 'prod', [south]);
    // Beta → Gamma: its companies are South (common to both), so Beta's production must keep South.
    const intf = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Beta to Gamma', 'Purpose', $2, $3, 'master_data', 'direct', 'active') RETURNING id`,
      [tenantId, apps.beta, apps.gamma],
    );
    const leg = await one(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`,
      [tenantId, intf],
    );
    await runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $5, $6)`,
      [tenantId, intf, leg, betaProd, gammaProd, await interfaceInstanceOf(runner, tenantId, intf, 'prod')],
    );
    await fn({ runner, tenantId, csv, apps });
  });
}

function importCsv(ctx: Ctx, content: string, params: Partial<CsvImportParams> = {}): Promise<CsvImportResult> {
  return ctx.csv.import(
    { buffer: Buffer.from(content), originalname: 'apps.csv' } as Express.Multer.File,
    { dryRun: false, operation: 'upsert', ...params },
    { manager: ctx.runner.manager, tenantId: ctx.tenantId, access: { isAdmin: true, permissions: {} } },
  );
}

/** An application's deployments as `environment/name:Company|Company`, sorted. */
async function deploymentsOf(ctx: Ctx, appName: string): Promise<string[]> {
  const rows: Array<{ environment: string; name: string | null; companies: string[] | null }> = await ctx.runner.query(
    `SELECT d.environment, d.name,
            (SELECT array_agg(c.name ORDER BY c.name) FROM app_instance_companies l JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
              WHERE l.tenant_id = d.tenant_id AND l.app_instance_id = d.id) AS companies
       FROM app_instances d JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id
      WHERE d.tenant_id = $1 AND a.name = $2`,
    [ctx.tenantId, appName],
  );
  return rows.map((row) => `${row.environment}/${row.name ?? ''}:${(row.companies ?? []).join('|')}`).sort();
}

/** The Deployments cell of each application in an English export, by name. */
async function exportedCells(ctx: Ctx): Promise<{ content: string; cells: Map<string, string> }> {
  const exported = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language: 'en', scope: 'data', fields: ['name', 'companies', 'deployments'] });
  const lines = String(exported.content).replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const cells = new Map<string, string>();
  for (const line of lines.slice(1)) {
    const match = line.match(/^"?([^",]*)"?,(?:"[^"]*"|[^,]*),"?([^"]*)"?$/);
    if (match) cells.set(match[1], match[2]);
  }
  return { content: String(exported.content), cells };
}

async function testExportImportsBackUnchanged() {
  await inTenant(async (ctx) => {
    const { content, cells } = await exportedCells(ctx);
    const alpha = cells.get('Alpha') ?? '';
    assert.deepEqual(alpha.split('; ').sort(), ['prod/Group', 'prod:North', 'prod:South', 'qa'], `each deployment of Alpha (${alpha})`);
    assert.ok(alpha.endsWith('; qa'), `production first (${alpha})`);
    assert.equal(cells.get('Beta'), 'prod:North|South', 'its companies separated by |');
    assert.equal(cells.get('Gamma'), 'prod', 'a shared deployment, its environment alone');
    assert.equal(cells.get('Delta'), '', 'none');
    const before = await Promise.all(['Alpha', 'Beta', 'Gamma', 'Delta', 'Iota'].map((name) => deploymentsOf(ctx, name)));

    const check = await importCsv(ctx, content, { dryRun: true });
    assert.deepEqual(check.errors, [], 'the export imports back without an error');
    assert.deepEqual([check.inserted, check.updated, check.unchanged], [0, 0, 5], 'nothing changes');
    const load = await importCsv(ctx, content);
    assert.equal(load.ok, true, JSON.stringify(load.errors));
    assert.deepEqual(await Promise.all(['Alpha', 'Beta', 'Gamma', 'Delta', 'Iota'].map((name) => deploymentsOf(ctx, name))), before, 'the deployments stay');
  });
}

async function testImportCreatesAndRefusesRowByRow() {
  await inTenant(async (ctx) => {
    const refused = [
      'name,companies,deployments',
      'Alpha,,prod:West',
      'Beta,,prod:North',
      'Gamma,,"prod:South; prod:South"',
      'Iota,,prod',
      'Epsilon,North,staging',
      'Delta,,-',
      'Zeta,North,prod:Nowhere',
    ];
    const check = await importCsv(ctx, refused.join('\n') + '\n', { dryRun: true });
    assert.equal(check.ok, false);
    assert.deepEqual(check.errors.map((error) => `${error.row} ${error.column} ${error.code}`).sort(), [
      '2 deployments APPLICATION_DEPLOYMENT_COMPANY_OUTSIDE',
      '3 deployments DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS',
      '4 deployments APPLICATION_DEPLOYMENTS_CELL_INVALID',
      '5 deployments APPLICATION_DEPLOYMENT_NOT_SHARED',
      '6 deployments APPLICATION_DEPLOYMENT_ENVIRONMENT_INVALID',
      '7 deployments CSV_VALUE_CANNOT_BE_CLEARED',
      '8 deployments APPLICATION_DEPLOYMENT_COMPANY_NOT_FOUND',
    ], 'each refusal for its row, the other rows read on');
    assert.equal(check.errors.find((error) => error.row === 2)?.params?.name, 'West', 'the refusal names the company');
    assert.equal(check.errors.find((error) => error.row === 3)?.params?.name, 'South', 'the company whose removal has a thread');
    assert.equal(check.errors.find((error) => error.row === 5)?.params?.value, 'prod', 'an entry without companies never makes a named deployment shared');

    const good = [
      'name,companies,deployments',
      'Delta,,prod:North; qa',
      'Alpha,,"prod/Group:North|South; qa:North; prod:South"',
      'Zeta,North; South,"prod; prod:South; dev/Lab:North"',
      'Iota,,prod:North; prod:South; prod',
    ].join('\n') + '\n';
    const dry = await importCsv(ctx, good, { dryRun: true });
    assert.deepEqual(dry.errors, []);
    assert.deepEqual(await deploymentsOf(ctx, 'Delta'), [], 'a check writes nothing');
    const load = await importCsv(ctx, good);
    assert.equal(load.ok, true, JSON.stringify(load.errors));
    assert.deepEqual(await deploymentsOf(ctx, 'Delta'), ['prod/:North', 'qa/:'], 'created, with its companies; none: shared');
    assert.deepEqual(await deploymentsOf(ctx, 'Alpha'), ['prod/:North', 'prod/:South', 'prod/Group:North|South', 'qa/:North'],
      'the one deployment of an environment and name takes the entry\'s companies; none deleted');
    assert.deepEqual(await deploymentsOf(ctx, 'Zeta'), ['dev/Lab:North', 'prod/:', 'prod/:South'], 'a new application with its deployments');
    assert.deepEqual(await deploymentsOf(ctx, 'Iota'), ['prod/:', 'prod/:North', 'prod/:South'], 'a shared production beside the two named');
    const audit = await ctx.runner.query(
      `SELECT count(*)::int AS n FROM audit_log l JOIN app_instances d ON d.id = l.record_id
        WHERE l.tenant_id = $1 AND l.table_name = 'app_instances' AND l.action = 'create' AND d.application_id = $2`,
      [ctx.tenantId, ctx.apps.delta],
    );
    assert.equal(audit[0].n, 2, 'the service\'s audit rows, for the History');
  });
}

/** A shared deployment given companies that a binding then leaves out of rule: the row is refused; without effect, it is written. */
async function testSharedDeploymentGivenCompanies() {
  await inTenant(async (ctx) => {
    const one = async (sql: string, params: unknown[]) => String((await ctx.runner.query(sql, params))[0].id);
    const [north] = await ctx.runner.query(`SELECT id::text AS id FROM companies WHERE tenant_id = $1 AND name = 'North'`, [ctx.tenantId]);
    const [betaProd] = await ctx.runner.query(`SELECT id::text AS id FROM app_instances WHERE tenant_id = $1 AND application_id = $2`, [ctx.tenantId, ctx.apps.beta]);
    const [group] = await ctx.runner.query(`SELECT id::text AS id FROM app_instances WHERE tenant_id = $1 AND application_id = $2 AND name = 'Group'`, [ctx.tenantId, ctx.apps.alpha]);
    // Beta → Alpha restricted to North, bound to Alpha's shared Group production.
    const intf = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Beta to Alpha', 'Purpose', $2, $3, 'master_data', 'direct', 'active') RETURNING id`,
      [ctx.tenantId, ctx.apps.beta, ctx.apps.alpha],
    );
    await ctx.runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [ctx.tenantId, intf, north.id]);
    const leg = await one(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`,
      [ctx.tenantId, intf],
    );
    await ctx.runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $5, $6)`,
      [ctx.tenantId, intf, leg, betaProd.id, group.id, await interfaceInstanceOf(ctx.runner, ctx.tenantId, intf, 'prod')],
    );
    const before = await deploymentsOf(ctx, 'Alpha');
    for (const dryRun of [true, false]) {
      const result = await importCsv(ctx, 'name,companies,deployments\nAlpha,,prod/Group:South\n', { dryRun });
      assert.deepEqual(result.errors.map((error) => `${error.row} ${error.column} ${error.code} ${error.params?.name}`),
        ['2 deployments DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS North'], `Group would no longer serve North (dry run: ${dryRun})`);
    }
    assert.deepEqual(await deploymentsOf(ctx, 'Alpha'), before, 'nothing written');
    const quiet = await importCsv(ctx, 'name,companies,deployments\nAlpha,,prod/Group:North\n');
    assert.equal(quiet.ok, true, JSON.stringify(quiet.errors));
    assert.ok((await deploymentsOf(ctx, 'Alpha')).includes('prod/Group:North'), 'still serving North: written');
  });
}

/** Names holding `:`, `;`, `/`, `|` and `\\`: escaped by the export, imported back unchanged. */
async function testReservedCharactersInNames() {
  await inTenant(async (ctx) => {
    const one = async (sql: string, params: unknown[]) => String((await ctx.runner.query(sql, params))[0].id);
    const odd = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Est: Nord|Sud \\ SA', 'FR', 'Quimper') RETURNING id`, [ctx.tenantId]);
    await ctx.runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [ctx.tenantId, ctx.apps.delta, odd]);
    const named = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'EU:West;1/a|b\\c') RETURNING id`, [ctx.tenantId, ctx.apps.delta]);
    await ctx.runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [ctx.tenantId, ctx.apps.delta, named, odd]);
    await ctx.runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'qa', 'Lab;2')`, [ctx.tenantId, ctx.apps.delta]);
    const { content, cells } = await exportedCells(ctx);
    assert.equal(cells.get('Delta'), 'prod/EU\\:West\\;1\\/a\\|b\\\\c:Est\\: Nord\\|Sud \\\\ SA; qa/Lab\\;2', 'each reserved character escaped');
    const copy = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language: 'fr', preset: 'reading' });
    assert.ok(copy.content.includes('Prod (EU:West;1/a|b\\c) · Est: Nord|Sud \\ SA; QA (Lab;2)'), 'the reading copy keeps literal punctuation');
    assert.ok(copy.content.includes('Prod · North, South'), 'a deployment names its companies');
    const before = await deploymentsOf(ctx, 'Delta');
    const french = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language: 'fr', preset: 'enrichment' });
    const roundTrip = await importCsv(ctx, french.content, { dryRun: true });
    assert.deepEqual(roundTrip.errors, [], 'French enrichment file with escaped names');
    assert.equal(roundTrip.unchanged, 5);
    const check = await importCsv(ctx, content, { dryRun: true });
    assert.deepEqual(check.errors, [], 'the export imports back without an error');
    assert.deepEqual([check.inserted, check.updated, check.unchanged], [0, 0, 5], 'nothing changes');
    const load = await importCsv(ctx, content);
    assert.equal(load.ok, true, JSON.stringify(load.errors));
    assert.deepEqual(await deploymentsOf(ctx, 'Delta'), before, 'the deployments stay');
    // Written by hand: a new escaped name creates its deployment.
    const typed = await importCsv(ctx, 'name,companies,deployments\nDelta,,dev/R\\&D\\: Lab\n');
    assert.equal(typed.ok, true, JSON.stringify(typed.errors));
    assert.ok((await deploymentsOf(ctx, 'Delta')).includes('dev/R&D: Lab:'), JSON.stringify(await deploymentsOf(ctx, 'Delta')));
  });
}

/** The example file of the import, as downloaded, loads without an error in each language. */
async function testExampleImportsAsItIs() {
  for (const language of ['en', 'fr', 'de', 'es'] as const) {
    await inTenant(async (ctx) => {
      const manager = ctx.runner.manager;
      const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), new AuditService(manager.getRepository(AuditLog)));
      const file = await new ImportExamplesService(settings).build('applications', language, { manager, tenantId: ctx.tenantId });
      const load = await ctx.csv.import(
        { buffer: file.content, originalname: file.filename } as Express.Multer.File,
        { dryRun: false, operation: 'upsert' },
        { manager, tenantId: ctx.tenantId, access: { isAdmin: true, permissions: {} } },
      );
      assert.deepEqual([load.errors, load.inserted], [[], 3], language);
      assert.deepEqual(await deploymentsOf(ctx, 'AffinOps'), ['prod/:', 'qa/:'], language);
      assert.deepEqual(await deploymentsOf(ctx, 'LabTrack LIMS'), ['prod/:North', 'prod/:South', 'test/:'], language);
      assert.deepEqual(await deploymentsOf(ctx, 'Expense Snap'), ['dev/:'], language);
      const companies = await ctx.runner.query(`SELECT a.name, a.all_companies, array_agg(c.name ORDER BY c.name) AS companies
          FROM applications a JOIN application_companies ac ON ac.tenant_id = a.tenant_id AND ac.application_id = a.id
          JOIN companies c ON c.tenant_id = ac.tenant_id AND c.id = ac.company_id
         WHERE a.tenant_id = $1 AND a.name IN ('AffinOps', 'LabTrack LIMS') GROUP BY 1, 2 ORDER BY 1`, [ctx.tenantId]);
      assert.deepEqual(companies, [{ name: 'AffinOps', all_companies: false, companies: ['North'] },
        { name: 'LabTrack LIMS', all_companies: false, companies: ['North', 'South'] }], language);
    });
  }
}

runSpecs('application-csv-deployments.integration.spec', [
  ['the example file imports as it is', testExampleImportsAsItIs],
  ['reserved characters in names', testReservedCharactersInNames],
  ['export imports back unchanged', testExportImportsBackUnchanged],
  ['import creates and refuses row by row', testImportCreatesAndRefusesRowByRow],
  ['a shared deployment given companies', testSharedDeploymentGivenCompanies],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
