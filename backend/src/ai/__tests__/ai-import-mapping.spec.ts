import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { REQUIRE_LEVEL_KEY, RequireLevelMeta } from '../../auth/require-level.decorator';
import { RESERVED_TO_UNSCOPED_DATA_ACCESS_KEY } from '../../data-access/reserved-operations';
import { Features } from '../../config/features';
import { Tenant, TenantStatus } from '../../tenants/tenant.entity';
import { UserRole } from '../../users/user-role.entity';
import { Subscription } from '../../billing/subscription.entity';
import { CsvEntityConfig } from '../../common/csv/csv-field.types';
import { assertLocaleLabels } from '../../common/report-export/__tests__/locale-labels';
import { applicationCsvConfig } from '../../applications/application-csv.config';
import { assetCsvConfig } from '../../assets/asset-csv.config';
import { ASSET_ENVIRONMENT_LABELS } from '../../assets/asset-environments';
import { portfolioProjectCsvConfig } from '../../portfolio/portfolio-project-csv.config';
import { portfolioRequestCsvConfig } from '../../portfolio/portfolio-request-csv.config';
import { taskCsvConfig } from '../../tasks/task-csv.config';
import { incidentCsvConfig } from '../../incidents/incident-csv.config';
import { SUPPLIER_FILE_COLUMNS } from '../../suppliers/supplier-csv-headers';
import { CONTRACT_CSV_COLUMNS } from '../../contracts/contract-csv-headers';
import { COST_CENTER_CSV_HEADERS } from '../../cost-centers/cost-centers-csv.service';
import { ANALYTICS_VALUE_CSV_HEADERS } from '../../analytics/analytics-categories-csv.service';
import { WORKING_DAY_PROFILE_CSV_HEADERS } from '../../working-day-profiles/working-day-profiles-csv.service';
import { APPLICATION_LINK_CSV_HEADERS, ASSET_LINK_CSV_HEADERS } from '../../technologies/technology-links-csv.service';
import { CompaniesService } from '../../companies/companies.service';
import { ContactsService } from '../../contacts/contacts.service';
import { DepartmentsService } from '../../departments/departments.service';
import { AccountsService } from '../../accounts/accounts.service';
import { BusinessProcessesService } from '../../business-processes/business-processes.service';
import { detailColumns } from '../../spend/budget-file/columns';
import { AiPolicyService } from '../ai-policy.service';
import { AiMutationPreviewService } from '../ai-mutation-preview.service';
import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { AiMutationPlan } from '../ai-mutation-plan.entity';
import { AiMutationPlanStep } from '../ai-mutation-plan-step.entity';
import { AiEvidenceService } from '../control-plane/evidence/ai-evidence.service';
import { MODEL_HIDDEN_OUTPUT_FIELDS } from '../control-plane/capability/ai-capability.registry';
import { isReservedAiMutation } from '../mutation/ai-mutation-reserved';
import { aiRelationTargetRequirement, aiWriteLevel, aiWriteRequirements } from '../mutation/ai-write-levels';
import { PrepareImportMappingAiMutationOperation } from '../mutation/operations/prepare-import-mapping.ai-mutation-operation';
import { AI_IMPORT_ACCESS, AI_IMPORT_KEYS, AI_IMPORT_RESOURCES, AiImportKey } from '../import/ai-import-access';
import { AI_IMPORT_CODE_LISTS, BUDGET_NATURE_LABELS, LINE_USAGE_LABELS, RUN_BUILD_LABELS } from '../import/ai-import-code-labels';
import { AI_IMPORT_MATCHED_COLUMNS, AI_IMPORT_TARGETS, STATUS_LABELS, importColumnTitle, parseImportChoices } from '../import/ai-import-targets';
import { buildImportMapping } from '../import/ai-import-mapping';
import { columnReader } from '../import/ai-import-convert';
import { AiImportMappingService } from '../import/ai-import-mapping.service';
import { AiImportRunnerService, budgetBilan, builtLineChoices, personLine, rowsBilan } from '../import/ai-import-runner.service';
import { AiChatOrchestratorService } from '../ai-chat-orchestrator.service';
import { readTableAttachment } from '../attachments/table-attachment';
import { AuditLog } from '../../audit/audit.entity';
import type { AiImportRunDto } from '../ai.types';
import { selectAiContextProfile } from '../ai-context-profile';
import { AI_IMPORT_ROUTES } from './ai-import-routes';

/**
 * Lots I2 and I3 of the Plaid import: the column mapping of an attached spreadsheet onto an
 * import's template, and the import's check and load of the file it builds. Rights of every import
 * as its route, the template as the import reads it, the cell conversions, three files (clean,
 * messy, unknown columns), the rights on the preview path (contributor, reader refused, limited
 * person), the approval that runs the import, and what the model receives. The imports themselves
 * are stubbed here: ai-import-run.integration.spec.ts runs them on the database.
 */

const TENANT = 'tenant-1';
const USER = 'user-1';
const FILE = '11111111-1111-4111-8111-111111111111';

// --- Rights of each import, as its route -----------------------------------------------------

function testAccessMatchesTheImportRoutes() {
  for (const key of AI_IMPORT_KEYS) {
    const [controller, method] = AI_IMPORT_ROUTES[key];
    const handler = (controller.prototype as Record<string, unknown>)[method];
    assert.equal(typeof handler, 'function', `${controller.name}.${method} exists`);
    const guard = Reflect.getMetadata(REQUIRE_LEVEL_KEY, handler as object) as RequireLevelMeta;
    const access = AI_IMPORT_ACCESS[key];
    assert.deepEqual(guard, { resource: access.resource, level: access.level }, `${key}: the level of ${controller.name}.${method}`);
    const reserved = Reflect.getMetadata(RESERVED_TO_UNSCOPED_DATA_ACCESS_KEY, handler as object) === true;
    assert.equal(access.reservedToUnscoped, reserved, `${key}: reserved as its route`);
    assert.equal(isReservedAiMutation('prepare_import_mapping', key), reserved, `${key}: reserved for Plaid`);
    assert.equal(aiWriteLevel('prepare_import_mapping', key), access.level, `${key}: Plaid level`);
  }
  // The application links read the applications they name; no other import reads another module.
  assert.deepEqual(aiRelationTargetRequirement('prepare_import_mapping', 'technology_application_links', undefined), { resource: 'applications', level: 'reader' });
  assert.equal(aiRelationTargetRequirement('prepare_import_mapping', 'technology_asset_links', undefined), null);
  assert.equal(aiWriteLevel('prepare_import_mapping', 'users'), 'admin');
  // Offered to anyone who prepares changes. The call still checks the import's own level.
  assert.deepEqual(aiWriteRequirements('prepare_import_mapping', AI_IMPORT_RESOURCES), [
    { resource: 'ai_chat', level: 'member' },
  ]);
  console.log(`  ${AI_IMPORT_KEYS.length} imports: rights as their routes: OK`);
}

// --- The template, as the import reads it ----------------------------------------------------

function importableColumns(config: CsvEntityConfig): string[] {
  return config.fields.filter((field) => field.importable !== false).map((field) => field.csvColumn);
}

const privateHeaders = (service: { prototype: object }, ...args: unknown[]): string[] =>
  (Object.create(service.prototype) as { csvHeaders(...a: unknown[]): string[] }).csvHeaders(...args);

async function testTemplatesAreTheColumnsTheImportsRead() {
  const year = new Date().getFullYear();
  const read: Record<AiImportKey, readonly string[]> = {
    applications: importableColumns(applicationCsvConfig),
    assets: importableColumns(assetCsvConfig),
    portfolio_projects: importableColumns(portfolioProjectCsvConfig),
    portfolio_requests: importableColumns(portfolioRequestCsvConfig),
    tasks: importableColumns(taskCsvConfig),
    incidents: importableColumns(incidentCsvConfig),
    budget_lines: [
      ...detailColumns(['it_tower']),
      ...[year - 1, year, year + 1].flatMap((y) => ['budget', 'revision', 'forecast', 'actual', 'landing'].map((m) => `${m}_${y}`)),
    ],
    contracts: CONTRACT_CSV_COLUMNS,
    suppliers: SUPPLIER_FILE_COLUMNS,
    contacts: privateHeaders(ContactsService),
    companies: privateHeaders(CompaniesService, year),
    departments: privateHeaders(DepartmentsService),
    cost_centers: COST_CENTER_CSV_HEADERS,
    accounts: privateHeaders(AccountsService, true),
    analytics_categories: ANALYTICS_VALUE_CSV_HEADERS,
    business_processes: privateHeaders(BusinessProcessesService),
    working_day_calendars: WORKING_DAY_PROFILE_CSV_HEADERS,
    technology_asset_links: ASSET_LINK_CSV_HEADERS,
    technology_application_links: APPLICATION_LINK_CSV_HEADERS,
  };
  const ctx = { manager: { query: async () => [{ id: 'a', code: 'it_tower', name: 'IT tower', status: 'enabled', applies_to: null, required: false, open_values: false, disabled_at: null, sort_order: 1 }] } as any, tenantId: TENANT };
  for (const key of AI_IMPORT_KEYS) {
    const columns = await AI_IMPORT_TARGETS[key].columns(ctx);
    assert.ok(columns.length > 0, `${key}: columns`);
    const names = columns.map((column) => column.column);
    assert.equal(new Set(names).size, names.length, `${key}: each column once`);
    for (const name of names) assert.ok(read[key].includes(name), `${key}: ${name} is a column its import reads`);
    for (const column of columns) {
      if (column.kind === 'codes') assert.ok(column.codes?.length, `${key}.${column.column}: its codes`);
      if (column.kind === 'catalog') assert.ok(column.catalog, `${key}.${column.column}: its catalog`);
    }
    // A title in every language, for the card: the list's name, and each column's own title.
    for (const name of AI_IMPORT_TARGETS[key].names ? Object.values(AI_IMPORT_TARGETS[key].names) : []) assert.ok(name);
    for (const column of columns) {
      for (const language of ['en', 'fr', 'de', 'es'] as const) {
        assert.notEqual(importColumnTitle(column, language), column.column, `${key}.${column.column}: a title in ${language}`);
      }
    }
  }
  const budget = await AI_IMPORT_TARGETS.budget_lines.columns(ctx);
  assert.equal(importColumnTitle(budget.find((column) => column.column === 'analytics:it_tower')!, 'fr'), 'IT tower');
  assert.equal(importColumnTitle(budget.find((column) => column.column === `landing_${year}`)!, 'fr'), `Atterrissage prévu ${year}`);
  const tasks = await AI_IMPORT_TARGETS.tasks.columns(ctx);
  // A task's columns are named as its import screen names them (lot I3 of 26.11.9, correctifs G).
  assert.equal(importColumnTitle(tasks.find((column) => column.column === 'viewer_email_2')!, 'de'), 'E-Mail Beobachter/in 2');
  assert.equal(importColumnTitle(tasks.find((column) => column.column === 'related_object_name')!, 'fr'), 'Nom de l’objet lié');
  const calendars = await AI_IMPORT_TARGETS.working_day_calendars.columns(ctx);
  assert.equal(importColumnTitle(calendars.find((column) => column.column === 'aug')!, 'fr'), 'Août');
  // The identity columns stay out: an application's reference is export-only. The companies and the
  // departments read theirs as their key, with its prefix (lot R2 of 26.11.9), and the contracts (R4).
  const applications = (await AI_IMPORT_TARGETS.applications.columns(ctx)).map((column) => column.column);
  assert.ok(!applications.includes('id') && !applications.includes('reference'));
  for (const [key, prefix] of [['companies', 'COMP'], ['departments', 'DEPT'], ['contracts', 'CTR']] as const) {
    const [first] = await AI_IMPORT_TARGETS[key].columns(ctx);
    assert.deepEqual([first.column, first.kind, first.prefix], ['reference', 'reference', prefix], key);
  }
  console.log('  templates are the columns the imports read: OK');
}

const AXIS = { id: 'a', code: 'it_tower', name: 'IT tower', status: 'enabled', applies_to: null, required: false, open_values: false, disabled_at: null, sort_order: 1 };

/** The words of every fixed list equal the screen's locale string, and no two codes share a name. */
function testCodeLabelsMatchTheScreens() {
  for (const list of AI_IMPORT_CODE_LISTS) {
    const keys = Object.fromEntries(Object.keys(list.labels.en).map((code) => [code, `${list.path}.${code}`]));
    assertLocaleLabels(list.namespace, keys, list.labels);
    const owner = new Map<string, string>();
    for (const names of Object.values(list.labels)) {
      for (const [code, label] of Object.entries(names)) {
        const key = label.normalize('NFKC').trim().toLowerCase();
        const previous = owner.get(key);
        assert.ok(!previous || previous === code, `${list.path}: "${label}" names ${previous} and ${code}`);
        owner.set(key, code);
      }
    }
  }
  console.log('  fixed list labels match the screens: OK');
}

/** Every codes column of every import shows a screen name for each of its codes. */
async function testEveryFixedListIsNamed() {
  const known = new Set<unknown>([...AI_IMPORT_CODE_LISTS.map((list) => list.labels), STATUS_LABELS, ASSET_ENVIRONMENT_LABELS]);
  const ctx = { manager: { query: async () => [AXIS] } as any, tenantId: TENANT };
  for (const key of AI_IMPORT_KEYS) {
    for (const column of await AI_IMPORT_TARGETS[key].columns(ctx)) {
      if (column.kind !== 'codes') continue;
      assert.ok(known.has(column.labels), `${key}.${column.column}: labels from a screen list`);
      for (const language of ['en', 'fr', 'de', 'es'] as const) {
        for (const code of column.codes ?? []) {
          assert.equal(typeof column.labels?.[language]?.[code], 'string', `${key}.${column.column} ${language} ${code}`);
          assert.notEqual(column.labels?.[language]?.[code], '', `${key}.${column.column} ${language} ${code}`);
        }
      }
    }
  }
  // The same codes name different things: a budget line is OPEX, an account is used for OPEX only.
  const budget = await AI_IMPORT_TARGETS.budget_lines.columns(ctx);
  const accounts = await AI_IMPORT_TARGETS.accounts.columns(ctx);
  const analytics = await AI_IMPORT_TARGETS.analytics_categories.columns(ctx);
  assert.equal(budget.find((column) => column.column === 'nature')!.labels, BUDGET_NATURE_LABELS);
  assert.equal(budget.find((column) => column.column === 'run_build')!.labels, RUN_BUILD_LABELS);
  assert.equal(accounts.find((column) => column.column === 'nature')!.labels, LINE_USAGE_LABELS);
  assert.equal(analytics.find((column) => column.column === 'applies_to')!.labels, LINE_USAGE_LABELS);
  console.log('  every fixed list is named: OK');
}

// --- Cell conversion -------------------------------------------------------------------------

const text = (value: string) => ({ kind: 'text' as const, value });

function read(rule: Parameters<typeof columnReader>[0], values: string[], hints: Parameters<typeof columnReader>[2] = {}, language: 'en' | 'fr' = 'en') {
  const cells = values.map(text);
  const reader = columnReader(rule, cells, hints, language);
  return { reader, results: cells.map((cell) => reader.read(cell)) };
}

function testConversions() {
  // A day after the twelfth settles the order: the whole column reads day first.
  let { reader, results } = read({ kind: 'date' }, ['03/04/2026', '25/12/2025', '2026-01-15', '']);
  assert.deepEqual(reader.settled, { dateOrder: 'day-first' });
  assert.deepEqual(results, [
    { status: 'converted', value: '2026-04-03' },
    { status: 'converted', value: '2025-12-25' },
    { status: 'converted', value: '2026-01-15' },
    { status: 'blank' },
  ]);
  // The order the file shows wins over the one the mapping supposed.
  ({ reader, results } = read({ kind: 'date' }, ['12/25/2025', '01/02/2026'], { dateOrder: 'day-first' }));
  assert.deepEqual(reader.settled, { dateOrder: 'month-first' });
  assert.deepEqual(results[1], { status: 'converted', value: '2026-01-02' });
  // Both orders in one column: no cell reads, and the column says why.
  ({ reader, results } = read({ kind: 'date' }, ['25/12/2025', '12/25/2025']));
  assert.equal(reader.error, 'mixed-date-orders');
  assert.deepEqual(results[0], { status: 'unread', raw: '25/12/2025' });
  // Numbers with a decimal comma, booleans in four languages.
  ({ reader, results } = read({ kind: 'number' }, ['1 234,50', '12,5', 'n/a'], {}, 'fr'));
  assert.deepEqual(reader.settled, { decimalMark: ',' });
  assert.deepEqual(results, [
    { status: 'converted', value: '1234.5' },
    { status: 'converted', value: '12.5' },
    { status: 'unread', raw: 'n/a' },
  ]);
  ({ results } = read({ kind: 'boolean' }, ['Oui', 'nein', 'peut-être']));
  assert.deepEqual(results.map((r) => r.status === 'converted' ? r.value : r.status), ['true', 'false', 'unread']);
  // A fixed list reads its codes, their names in any language, and the mapping's value map.
  const status = { kind: 'codes' as const, codes: ['enabled', 'disabled'], codeLabels: { enabled: ['Enabled', 'Activé'], disabled: ['Disabled', 'Désactivé'] } };
  ({ results } = read(status, ['enabled', 'Désactivé', 'Actif', 'DESACTIVE'], { values: { actif: 'enabled' } }));
  assert.deepEqual(results.map((r) => r.status === 'converted' ? r.value : r.status), ['enabled', 'disabled', 'enabled', 'disabled']);
  // A catalog reads the workspace's names and the shipped names; a name two entries carry is not a guess.
  const lifecycle = {
    kind: 'catalog' as const,
    multi: true,
    options: [
      { code: 'active', label: 'Active', shippedLabels: ['Active', 'Actif', 'Aktiv', 'Activo'] },
      { code: 'retired', label: 'Retired', shippedLabels: ['Retired', 'Retiré'] },
      { code: 'twin_a', label: 'Twin' },
      { code: 'twin_b', label: 'twin' },
      { code: 'high', label: 'Élevée' },
      { code: 'summary_a', label: 'Résumé' },
      { code: 'summary_b', label: 'Resumé' },
    ],
  };
  // A name written without its accents reads as the one entry it can name ("Elevee" is "Élevée"), not two.
  ({ results } = read(lifecycle, ['Actif', 'retiré; Active', 'Twin', 'En prod', 'Elevée', 'RETIRE', 'Resume']));
  assert.deepEqual(results, [
    { status: 'converted', value: 'active' },
    { status: 'converted', value: 'retired, active' },
    { status: 'unread', raw: 'Twin' },
    { status: 'unread', raw: 'En prod' },
    { status: 'converted', value: 'high' },
    { status: 'converted', value: 'retired' },
    { status: 'unread', raw: 'Resume' },
  ]);
  console.log('  conversions: OK');
}

// A column of the family's own references reads a value only with its prefix, in any case; one value
// without it (a column numbering the rows 1 to N) and the column reads no cell (lot R2 of 26.11.9).
function testReferencesNeedTheirPrefix() {
  const rule = { kind: 'reference' as const, prefix: 'COMP' };
  let { reader, results } = read(rule, ['COMP-4', 'comp-12', '']);
  assert.equal(reader.error, null);
  assert.deepEqual(results, [{ status: 'converted', value: 'COMP-4' }, { status: 'converted', value: 'COMP-12' }, { status: 'blank' }]);
  for (const values of [['1', '2', '3'], ['COMP-1', '2'], ['COMP-1', 'DEPT-2'], ['COMP-013']]) {
    ({ reader, results } = read(rule, values));
    assert.equal(reader.error, 'reference-without-prefix', values.join(','));
    assert.ok(results.every((result) => result.status === 'blank'), values.join(','));
  }
  console.log('  a column of references reads only prefixed values: OK');
}

function testConversionsOfRealExports() {
  // The value map reads any column: a name for a reference, a number, an e-mail; "" leaves the cell blank.
  let { results } = read({ kind: 'reference' }, ['Paris DC', 'Lyon'], { values: { 'Paris DC': 'PAR-DC1' } });
  assert.deepEqual(results, [{ status: 'converted', value: 'PAR-DC1' }, { status: 'converted', value: 'Lyon' }]);
  ({ results } = read({ kind: 'number' }, ['3 months', '30 days', '6', 'soon'], { values: { '3 months': '3', '30 days': '1' } }));
  assert.deepEqual(results, [
    { status: 'converted', value: '3' },
    { status: 'converted', value: '1' },
    { status: 'converted', value: '6' },
    { status: 'unread', raw: 'soon' },
  ]);
  ({ results } = read({ kind: 'email' }, ['Mercier Hugo'], { values: { 'mercier hugo': 'hugo.mercier@fromage-co.com' } }));
  assert.deepEqual(results, [{ status: 'converted', value: 'hugo.mercier@fromage-co.com' }]);
  ({ results } = read({ kind: 'codes', codes: ['opex', 'capex'] }, ['OPEX', 'Les deux'], { values: { 'Les deux': '' } }));
  assert.deepEqual(results, [{ status: 'converted', value: 'opex' }, { status: 'blank' }]);
  // A value the map turns into one the column still cannot read is unread as the file writes it.
  ({ results } = read({ kind: 'date' }, ['TBD'], { values: { TBD: 'later' } }));
  assert.deepEqual(results, [{ status: 'unread', raw: 'TBD' }]);

  // Dates with the month's name, as Jira and French exports write them.
  ({ results } = read({ kind: 'date' }, ['15/Nov/26', '3 janvier 2027', 'Nov 5, 2026', '15. Dezember 2026', '28/Oct/26 9:41 AM']));
  assert.deepEqual(results.map((r) => r.status === 'converted' ? r.value : r.status), ['2026-11-15', '2027-01-03', '2026-11-05', '2026-12-15', '2026-10-28']);

  // A date and time keeps its time: GLPI's 02-10-2026 07:48, Jira's 2:10 PM, a time stamp, a day alone.
  ({ results } = read({ kind: 'datetime' }, ['02-10-2026 07:48', '25-12-2026 18:05:30', '4/Nov/26 2:10 PM', '2026-10-06T09:15:00Z', '26-10-2026']));
  assert.deepEqual(results.map((r) => r.status === 'converted' ? r.value : r.status), [
    '2026-10-02 07:48', '2026-12-25 18:05:30', '2026-11-04 14:10', '2026-10-06T09:15:00.000Z', '2026-10-26',
  ]);
  const fromWorkbook = columnReader({ kind: 'datetime' }, [{ kind: 'date', iso: '2026-10-02', time: '07:48:00' }], {}, 'fr');
  assert.deepEqual(fromWorkbook.read({ kind: 'date', iso: '2026-10-02', time: '07:48:00' }), { status: 'converted', value: '2026-10-02 07:48' });

  // A percentage: a cell shown as 45% holds 0.45, the import takes 45. A plain number stays itself.
  const progress = [{ kind: 'number' as const, value: '0.45', percent: true as const }, { kind: 'number' as const, value: '60' }, text('80 %')];
  const percent = columnReader({ kind: 'number', percent: true }, progress, {}, 'fr');
  assert.deepEqual(progress.map((cell) => percent.read(cell)), [
    { status: 'converted', value: '45' },
    { status: 'converted', value: '60' },
    { status: 'converted', value: '80' },
  ]);
  const share = columnReader({ kind: 'number' }, [progress[0]], {}, 'fr');
  assert.deepEqual(share.read(progress[0]), { status: 'converted', value: '0.45' });

  // A country by its code or its name in four languages; a list of them.
  ({ results } = read({ kind: 'country' }, ['France', 'Pays-Bas', 'Niederlande', 'Países Bajos', 'UK', 'de', 'Atlantis']));
  assert.deepEqual(results.map((r) => r.status === 'converted' ? r.value : r.status), ['FR', 'NL', 'NL', 'NL', 'GB', 'DE', 'unread']);
  ({ results } = read({ kind: 'country', multi: true }, ['France; Allemagne', 'EU'], { values: { EU: 'FR, DE, IT' } }));
  assert.deepEqual(results, [{ status: 'converted', value: 'FR, DE' }, { status: 'converted', value: 'FR, DE, IT' }]);
  console.log('  conversions of real exports: OK');
}

// --- The mapping on three files --------------------------------------------------------------

const SETTINGS = {
  lifecycleStates: [
    { code: 'proposed', label: 'Proposed' },
    { code: 'active', label: 'Active' },
    { code: 'deprecated', label: 'Deprecated' },
    { code: 'retired', label: 'Retired' },
  ],
  applicationCategories: [{ code: 'line_of_business', label: 'Line of business' }],
  businessCriticalityLevels: [{ code: 'business_critical', label: 'Critical' }, { code: 'low', label: 'Low' }],
  accessMethods: [{ code: 'web', label: 'Web' }],
};

type StubFile = { csv: string; filename: string; kind?: string; conversationId?: string };

function createManager(options: { limited?: boolean; locale?: string } = {}) {
  const previews: any[] = [];
  const audits: any[] = [];
  const previewRepo = {
    find: async () => previews.filter((preview) => preview.status === 'pending'),
    update: async (criteria: any, values: any) => {
      const ids: string[] = criteria.id?.value ?? [criteria.id];
      for (const preview of previews) {
        if (ids.includes(preview.id) && preview.status === criteria.status) Object.assign(preview, values);
      }
    },
    findOne: async ({ where }: any) => previews.find((preview) => preview.id === where.id) ?? null,
    count: async () => previews.filter((preview) => preview.status === 'pending').length,
    create: (payload: any) => ({ id: `preview-${previews.length + 1}`, ...payload }),
    save: async (record: any) => {
      const index = previews.findIndex((preview) => preview.id === record.id);
      if (index >= 0) previews[index] = record; else previews.push(record);
      return record;
    },
    createQueryBuilder: () => {
      const chain: any = { update: () => chain, set: () => chain, where: () => chain, andWhere: () => chain, execute: async () => ({ affected: 0 }) };
      return chain;
    },
  };
  const manager = {
    previews,
    audits,
    query: async (sql: string) => {
      if (/app\.da_mode|data_access_mode/.test(sql)) return [{ limited: options.limited === true }];
      if (/SELECT locale FROM users/.test(sql)) return [{ locale: options.locale ?? 'en' }];
      return [];
    },
    getRepository(entity: unknown) {
      if (entity === AiMutationPreview) return previewRepo;
      if (entity === AiMutationPlan || entity === AiMutationPlanStep) return { find: async () => [], findOne: async () => null };
      if (entity === UserRole) return { find: async () => [] };
      if (entity === Tenant) return { findOne: async () => ({ id: TENANT, status: TenantStatus.ACTIVE }) };
      if (entity === Subscription) return { findOne: async () => null };
      if (entity === AuditLog) return { insert: async (row: any) => { audits.push(row); return { identifiers: [{ id: `audit-${audits.length}` }] }; } };
      throw new Error(`Unexpected repository request: ${String(entity)}`);
    },
  };
  return manager;
}

function createPolicy(permissions: Record<string, string>) {
  const settings = { tenant_id: TENANT, chat_enabled: true, mcp_enabled: true };
  return new AiPolicyService(
    { findById: async () => ({ id: USER, status: 'enabled', role_id: 'role-1', role: { role_name: 'Member', is_system: false } }) } as any,
    { listForRoles: async () => new Map(Object.entries({ ai_chat: 'member', ...permissions })) } as any,
    {
      get: async () => settings,
      getProviderValidationErrors: async () => [],
      getProviderErrorsWithoutConfirmation: async () => [],
    } as any,
    { validate: () => [] } as any,
    { isConfigured: async () => true } as any,
    { isConfigured: () => false } as any,
  );
}

type ImportRun = { key: string; dryRun: boolean; lines: number[]; language: string; file: Buffer };

/** What a stubbed import answers: every row created, or the answer the test gives. */
function importAnswer(run: ImportRun, rows: number, answer?: (run: ImportRun) => Partial<AiImportRunDto>): AiImportRunDto {
  return {
    ok: true, dry_run: run.dryRun, total: rows, inserted: rows, updated: 0, unchanged: 0, skipped: 0,
    error_count: 0, warning_count: 0, issues: [], report: { kind: 'rows', errors: [], warnings: [] },
    ...(answer ? answer(run) : {}),
  };
}

function createImport(
  files: Record<string, StubFile>,
  permissions: Record<string, string> = { applications: 'admin' },
  options: { limited?: boolean; locale?: string; answer?: (run: ImportRun) => Partial<AiImportRunDto> } = {},
) {
  const attachments = {
    assertAndLoadAttachments: async (ids: string[], ctx: { conversationId: string }) => ids.map((id) => {
      const file = files[id];
      if (!file || (file.conversationId ?? 'conv-1') !== ctx.conversationId) {
        throw new Error('One or more attachments are invalid for this conversation');
      }
      return { id, kind: file.kind ?? 'table', original_filename: file.filename };
    }),
    loadAttachmentBuffer: async (id: string) => ({ attachment: { id }, buffer: Buffer.from(files[id].csv, 'utf8') }),
  };
  const policy = createPolicy(permissions);
  const runs: ImportRun[] = [];
  const runner = {
    run: async (key: string, file: Buffer, call: { dryRun: boolean; language: string; lines: number[] }) => {
      const run = { key, file, ...call };
      runs.push(run);
      return importAnswer(run, call.lines.length, options.answer);
    },
  } as unknown as AiImportRunnerService;
  const mapping = new AiImportMappingService(attachments as any, { getSettings: async () => SETTINGS } as any, policy, runner);
  const operation = new PrepareImportMappingAiMutationOperation(mapping);
  const registry = {
    getOperation: (name: string) => {
      if (name !== operation.toolName) throw new Error(`Unsupported preview type ${name}`);
      return operation;
    },
    getOperationOrNull: (name: string) => (name === operation.toolName ? operation : null),
    isSupportedToolName: (name: string) => name === operation.toolName,
    listOperations: () => [operation],
  };
  const manager = createManager(options);
  const previews = new AiMutationPreviewService({ manager } as any, { manager } as any, { manager } as any, policy, registry as any);
  const context = {
    tenantId: TENANT, userId: USER, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const,
    conversationId: 'conv-1', manager: manager as any,
  };
  return { mapping, operation, previews, context, manager, runs };
}

const CLEAN_CSV = [
  'name,description,lifecycle,go_live_date,criticality,external_facing',
  'CheeseTrack,Tracks the cheese,Active,2024-03-01,Critical,yes',
  'CaveGuard,Cellar sensors,Proposed,2025-11-15,Low,no',
  'Affineur,Ripening planner,Retired,2019-06-30,Low,no',
].join('\n');

async function testCleanFile() {
  const { previews, context, runs } = createImport({ [FILE]: { csv: CLEAN_CSV, filename: 'apps.csv' } });
  const dto = await previews.createPreview(context, 'prepare_import_mapping', {
    attachment_id: FILE,
    entity_type: 'applications',
    columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'description', source: 2, confidence: 'high' },
      { column: 'lifecycle', source: 3, confidence: 'high' },
      { column: 'go_live_date', source: 4, confidence: 'high' },
      { column: 'criticality', source: 5, confidence: 'high' },
      { column: 'external_facing', source: 6, confidence: 'high' },
    ],
  });
  const mapping = dto.import_mapping!;
  assert.equal(dto.status, 'pending');
  assert.equal(dto.target.title, 'Applications · apps.csv');
  assert.deepEqual(dto.changes, {});
  assert.equal(mapping.row_count, 3);
  assert.ok(mapping.columns.every((column) => column.filled === 3 && column.unread === 0), 'every value read');
  assert.deepEqual(mapping.unplaced, []);
  assert.deepEqual(mapping.missing_required, []);
  assert.equal(mapping.rows_missing_required, 0);
  // The first rows as the template holds them, catalog values by their name.
  const index = (column: string) => mapping.sample.columns.indexOf(column);
  assert.equal(mapping.sample.rows[0][index('lifecycle')], 'Active');
  assert.equal(mapping.sample.rows[0][index('go_live_date')], '2024-03-01');
  assert.equal(mapping.sample.rows[1][index('external_facing')], 'false');
  assert.equal(dto.summary, 'Import "apps.csv" into the Applications list.');
  // The import checked the file built in its template's format: technical headers, one row per row
  // of the person's file, a date as a date, a catalog value by its code.
  assert.equal(runs.length, 1);
  assert.deepEqual({ key: runs[0].key, dryRun: runs[0].dryRun, lines: runs[0].lines }, { key: 'applications', dryRun: true, lines: [2, 3, 4] });
  const built = await readTableAttachment(runs[0].file);
  assert.equal(built.format, 'xlsx');
  const firstRow = Object.fromEntries(built.header.map((cell, at) => [(cell as { value: string }).value, built.rows[0][at]]));
  assert.deepEqual(firstRow, {
    name: text('CheeseTrack'), description: text('Tracks the cheese'), lifecycle: text('active'),
    go_live_date: { kind: 'date', iso: '2024-03-01' }, criticality: text('business_critical'), external_facing: text('true'),
  });
  assert.equal(mapping.validation?.ok, true);
  assert.equal(mapping.validation?.dry_run, true);
  console.log('  clean file: OK');
}

const MESSY_CSV = [
  'Appli;Etat;Mise en service;Commentaire interne;',
  'CheeseTrack;Actif;03/04/2024;à revoir;',
  ';;;;',
  'CaveGuard;En prod;25/11/2025;;',
  ';Retiré;30/06/2019;sans nom;',
].join('\n');

const LONG_NOTE = 'Etat lu comme cycle de vie : En prod et Actif valent Actif, Retiré vaut Retiré, le reste reste à confirmer.';
const LONG_ASSUMPTION = "Une ligne par application, rapprochée par son nom : une application du même nom est mise à jour au lieu d'être créée.";

const OTHER_FILE = '22222222-2222-4222-8222-222222222222';

async function testMessyFile() {
  const { previews, context, manager } = createImport({
    [FILE]: { csv: MESSY_CSV, filename: 'export appli.csv' },
    [OTHER_FILE]: { csv: CLEAN_CSV, filename: 'apps.csv' },
  }, { applications: 'admin' }, { locale: 'fr' });
  const columns = [
    { column: 'name', source: 1, confidence: 'high' as const },
    { column: 'lifecycle', source: 2, confidence: 'medium' as const, note: LONG_NOTE },
    { column: 'go_live_date', source: 3, confidence: 'medium' as const },
    { column: 'category', value: 'Line of business', confidence: 'low' as const },
  ];
  let dto = await previews.createPreview(context, 'prepare_import_mapping', {
    attachment_id: FILE, entity_type: 'applications', columns, assumptions: [LONG_ASSUMPTION],
  });
  let mapping = dto.import_mapping!;
  const lifecycle = mapping.columns.find((column) => column.column === 'lifecycle')!;
  // The blank row is no row; "En prod" names no lifecycle: shown on the card, not read.
  assert.equal(mapping.row_count, 3);
  assert.equal(lifecycle.filled, 3);
  assert.equal(lifecycle.unread, 1);
  assert.deepEqual(mapping.unread_values.lifecycle, ['En prod']);
  // The model's own words reach the card whole (the input schema bounds them), unlike file cells.
  assert.equal(lifecycle.note, LONG_NOTE);
  const goLive = mapping.columns.find((column) => column.column === 'go_live_date')!;
  assert.equal(goLive.read_as, 'day-first');
  assert.equal(goLive.unread, 0);
  // A value for every row, converted to its code and shown by its name.
  const category = mapping.columns.find((column) => column.column === 'category')!;
  assert.equal(category.source, null);
  assert.equal(category.value, 'Line of business');
  assert.equal(category.filled, 3);
  // The file's unused column, and the row without a name.
  assert.deepEqual(mapping.unplaced, [{ position: 4, header: 'Commentaire interne' }]);
  assert.equal(mapping.rows_missing_required, 1);
  assert.deepEqual(mapping.assumptions, [LONG_ASSUMPTION]);
  assert.equal(dto.summary, 'Import de « export appli.csv » dans la liste Applications.');
  // The person says what "En prod" stands for: the corrected mapping reads every value.
  dto = await previews.createPreview(context, 'prepare_import_mapping', {
    attachment_id: FILE,
    entity_type: 'applications',
    columns: columns.map((column) => (column.column === 'lifecycle' ? { ...column, values: { 'En prod': 'Active' } } : column)),
  });
  mapping = dto.import_mapping!;
  assert.equal(mapping.columns.find((column) => column.column === 'lifecycle')!.unread, 0);
  assert.equal(mapping.unread_values.lifecycle, undefined);
  assert.equal(manager.previews.length, 2, 'the correction is a new card');
  // It replaces the pending card of the same file: the person has one card to approve.
  assert.deepEqual(manager.previews.map((preview) => preview.status), ['expired', 'pending']);
  // The mapping of another file leaves it pending.
  await previews.createPreview(context, 'prepare_import_mapping', {
    attachment_id: OTHER_FILE, entity_type: 'applications', columns: [{ column: 'name', source: 1, confidence: 'high' }],
  });
  assert.deepEqual(manager.previews.map((preview) => preview.status), ['expired', 'pending', 'pending']);
  console.log('  messy file: OK');
}

const TASKS_CSV = [
  'Titre;Statut;Priorité',
  'Relire le cahier;En cours;Bloquant',
  'Contrôler la cave;In Bearbeitung;Blocker',
].join('\n');

/** A French task file: the screen's names are read as the codes and shown in the person's language. */
async function testAFrenchTaskFileShowsLabels() {
  const { previews, context } = createImport(
    { [FILE]: { csv: TASKS_CSV, filename: 'taches.csv' } },
    { tasks: 'admin' },
    { locale: 'fr' },
  );
  const dto = await previews.createPreview(context, 'prepare_import_mapping', {
    attachment_id: FILE,
    entity_type: 'tasks',
    columns: [
      { column: 'title', source: 1, confidence: 'high' },
      { column: 'status', source: 2, confidence: 'high' },
      { column: 'priority_level', source: 3, confidence: 'high' },
    ],
  });
  const mapping = dto.import_mapping!;
  const status = mapping.columns.find((column) => column.column === 'status')!;
  const priority = mapping.columns.find((column) => column.column === 'priority_level')!;
  assert.equal(status.unread, 0, 'En cours and In Bearbeitung read as a status');
  assert.equal(priority.unread, 0, 'Bloquant and Blocker read as a priority');
  assert.equal(mapping.unread_values.status, undefined);
  assert.equal(mapping.unread_values.priority_level, undefined);
  const index = (column: string) => mapping.sample.columns.indexOf(column);
  // The German name is stored as the code and shown in French, so the sample is not the cell echoed.
  assert.equal(mapping.sample.rows[0][index('status')], 'En cours');
  assert.equal(mapping.sample.rows[0][index('priority_level')], 'Bloquant');
  assert.equal(mapping.sample.rows[1][index('status')], 'En cours');
  assert.equal(mapping.sample.rows[1][index('priority_level')], 'Bloquant');
  console.log('  a French task file: En cours, Bloquant: OK');
}

/**
 * An e-mail column of the template whose file column holds people's names: the card says so once for
 * the column, and Kad is told to ask for the addresses or leave the column empty. Every import.
 */
async function testNamesInAnEmailColumn() {
  const people = 'Titre,Responsable\nPoser la baie,Jean Dupont\nCâbler,"Müller, Eva"\nTester,Anne-Marie Le Goff (DSI)\nRelire,jean@example.com\nLivrer,\n';
  const prepare = async (csv: string, entity_type = 'tasks', column = 'assignee_email', title = 'title') => {
    const { previews, context } = createImport({ [FILE]: { csv, filename: 'taches.csv' } }, { tasks: 'admin', applications: 'admin' });
    return previews.createPreview(context, 'prepare_import_mapping', {
      attachment_id: FILE, entity_type,
      columns: [{ column: title, source: 1, confidence: 'high' }, { column, source: 2, confidence: 'high' }],
    });
  };
  for (const [entity, column, title] of [['tasks', 'assignee_email', 'title'], ['applications', 'business_owner_email_1', 'name']]) {
    const dto = await prepare(people, entity, column, title);
    assert.deepEqual(dto.import_mapping!.read_errors, { [column]: 'names-not-emails' }, entity);
    assert.deepEqual(dto.import_mapping!.unread_values[column], ['Jean Dupont', 'Müller, Eva', 'Anne-Marie Le Goff (DSI)'], 'the names, for the addresses the person gives');
    assert.match(dto.assistant_note!, /holds people's names.*e-mail address.*`values`.*`left_aside`/s, 'what Kad offers');
  }
  // Addresses mistyped, logins and placeholders are no names: read as before.
  const others = await prepare('Titre,Responsable\nA,jean@example\nB,jdupont\nC,N/A\n');
  assert.deepEqual(others.import_mapping!.read_errors, {});
  assert.equal(others.assistant_note, undefined);
  // Good addresses and a placeholder: a column of addresses, whose cell is read as before.
  const placeholder = await prepare(['Titre,Responsable', ...Array.from({ length: 10 }, (_, index) => `T${index},p${index}@example.com`), 'X,À définir'].join('\n'));
  assert.deepEqual(placeholder.import_mapping!.read_errors, {});
  assert.deepEqual(placeholder.import_mapping!.unread_values, { assignee_email: ['À définir'] });
  assert.equal(placeholder.assistant_note, undefined);
  console.log('  names in an e-mail column: said once: OK');
}

/**
 * A list a file spreads over several columns (an issue tracker's `Labels`, once per value): one entry
 * names them all, the values are joined once each in the file's order, a single source keeps working.
 */
async function testAListOverSeveralColumns() {
  const csv = 'Titre,Labels,Labels,Statut,Labels\nPoser la baie,réseau,urgent,En cours,"Réseau, site"\nCâbler,,,En cours,câblage\nTester,,,En cours,\n';
  const { previews, mapping: service, context } = createImport({ [FILE]: { csv, filename: 'taches.csv' } }, { tasks: 'admin', infrastructure: 'admin', applications: 'admin' });
  const base = { attachment_id: FILE, entity_type: 'tasks' };
  const title = { column: 'title', source: 1, confidence: 'high' };
  const dto = await previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [title, { column: 'labels', source: [5, 2, 3], confidence: 'high' }],
  });
  const mapping = dto.import_mapping!;
  const labels = mapping.columns.find((column) => column.column === 'labels')!;
  assert.deepEqual(labels.source, { position: 2, header: 'Labels', more: [{ position: 3, header: 'Labels' }, { position: 5, header: 'Labels' }] });
  assert.equal(labels.filled, 2);
  const cells = mapping.sample.rows.map((row) => row[mapping.sample.columns.indexOf('labels')]);
  assert.deepEqual(cells, ['réseau, urgent, site', 'câblage', '']);
  assert.deepEqual(mapping.unplaced.map((column) => column.position), [4], 'every column of the list is used');

  // The former shape, one source, reads the cell as written.
  const single = await previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [title, { column: 'labels', source: 5, confidence: 'high' }],
  });
  const one = single.import_mapping!;
  assert.deepEqual(one.columns.find((column) => column.column === 'labels')!.source, { position: 5, header: 'Labels' });
  assert.equal(one.sample.rows[0][one.sample.columns.indexOf('labels')], 'Réseau, site');
  // A header read without the mapping naming it: all the columns that carry it.
  const unnamed = await previews.createPreview(context, 'prepare_import_mapping', { ...base, columns: [title] });
  assert.equal(unnamed.import_mapping!.columns.find((column) => column.column === 'labels')!.source!.more!.length, 2);

  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [{ column: 'title', source: [1, 4], confidence: 'high' }],
  }), /The column title takes one value per row: give it a single source column\. Only .*labels.* can read several/, 'a single-value column');
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [title, { column: 'labels', source: [2, 9], confidence: 'high' }],
  }), /column 9; the summary describes columns 1 to 5/, 'a source outside the file');

  // Fixed lists, and the lists an import separates with ";": same rule, one value not read counts its row once.
  const lists = 'name,Accès,Accès,Pays,Pays,Société,Société\nCRM,Web,web,France,Atlantis,Acme;Beta,acme\n';
  const apps = createImport({ [FILE]: { csv: lists, filename: 'apps.csv' } });
  const app = (await apps.previews.createPreview(apps.context, 'prepare_import_mapping', {
    attachment_id: FILE, entity_type: 'applications', columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'access_methods', source: [2, 3], confidence: 'high' },
      { column: 'data_residency', source: [4, 5], confidence: 'high' },
      { column: 'companies', source: [6, 7], confidence: 'high' },
    ],
  })).import_mapping!;
  const cell = (column: string) => app.sample.rows[0][app.sample.columns.indexOf(column)];
  assert.equal(cell('access_methods'), 'Web');
  assert.equal(cell('companies'), 'Acme; Beta');
  assert.equal(cell('data_residency'), 'FR, Atlantis');
  assert.equal(app.columns.find((column) => column.column === 'data_residency')!.unread, 1);
  assert.deepEqual(app.unread_values.data_residency, ['Atlantis']);
  for (const [key, names] of [['tasks', ['labels']], ['assets', ['aliases', 'cluster']]] as const) {
    const template = await service.describeTemplate(context, key, 'en');
    assert.deepEqual(template.columns.filter((column) => column.multi).map((column) => column.column).sort(), names, key);
  }
  console.log('  a list over several columns: joined, one source as before: OK');
}

async function rejects(promise: Promise<unknown>, pattern: RegExp, what: string) {
  await assert.rejects(promise, (error: any) => {
    const message = String(error?.response?.message ?? error?.message ?? error);
    assert.match(message, pattern, what);
    return true;
  });
}

async function testUnknownColumns() {
  const { previews, context } = createImport({
    [FILE]: { csv: CLEAN_CSV, filename: 'apps.csv' },
    '22222222-2222-4222-8222-222222222222': { csv: 'a,b\n1,2', filename: 'photo.png', kind: 'image' },
    '33333333-3333-4333-8333-333333333333': { csv: CLEAN_CSV, filename: 'other.csv', conversationId: 'conv-2' },
  });
  const base = { attachment_id: FILE, entity_type: 'applications' };
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [{ column: 'nom_appli', source: 1, confidence: 'high' }],
  }), /Unknown column for this import: nom_appli\. The template's columns are: .*\bname\b/, 'an unknown template column');
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [{ column: 'name', source: 9, confidence: 'high' }],
  }), /column 9; the summary describes columns 1 to 6/, 'a source outside the file');
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [{ column: 'name', source: 1, confidence: 'high' }, { column: 'name', source: 2, confidence: 'high' }],
  }), /mapped twice/, 'a column mapped twice');
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, columns: [{ column: 'lifecycle', value: 'Bientôt', confidence: 'low' }],
  }), /not one this column takes \(one of Proposed, Active, Deprecated, Retired\)/, 'a value the catalog does not hold');
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, entity_type: 'users', columns: [{ column: 'name', source: 1, confidence: 'high' }],
  }), /Unknown import "users"/, 'an import Plaid does not map');
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, attachment_id: '22222222-2222-4222-8222-222222222222', columns: [{ column: 'name', source: 1, confidence: 'high' }],
  }), /not a spreadsheet/, 'an image');
  await rejects(previews.createPreview(context, 'prepare_import_mapping', {
    ...base, attachment_id: '33333333-3333-4333-8333-333333333333', columns: [{ column: 'name', source: 1, confidence: 'high' }],
  }), /invalid for this conversation/, 'a file of another conversation');
  console.log('  unknown columns and wrong files: refused: OK');
}

// --- Rights on the preview path --------------------------------------------------------------

const INCIDENTS_CSV = 'title,severity\nCellar door open,high\n';

async function testRights() {
  const files = { [FILE]: { csv: INCIDENTS_CSV, filename: 'incidents.csv' } };
  const incidentInput = { attachment_id: FILE, entity_type: 'incidents', columns: [{ column: 'title', source: 1, confidence: 'high' }] };
  // A contributor imports incidents, as the incident import route allows.
  const contributor = createImport(files, { incidents: 'contributor' });
  assert.equal((await contributor.previews.createPreview(contributor.context, 'prepare_import_mapping', incidentInput)).status, 'pending');
  const template = await contributor.mapping.describeTemplate(contributor.context, 'incidents', 'en');
  assert.ok(template.columns.some((column) => column.column === 'title' && column.required));
  // A reader is refused, on the template and on the mapping.
  const reader = createImport(files, { incidents: 'reader', applications: 'reader' });
  await rejects(reader.previews.createPreview(reader.context, 'prepare_import_mapping', incidentInput), /"Contributor" on "Incidents"/, 'a reader maps nothing');
  await rejects(reader.mapping.describeTemplate(reader.context, 'incidents', 'en'), /"Contributor" on "Incidents"/, 'nor reads the template');
  // The applications import needs the administrator level of its route.
  const member = createImport({ [FILE]: { csv: CLEAN_CSV, filename: 'apps.csv' } }, { applications: 'member' });
  await rejects(member.previews.createPreview(member.context, 'prepare_import_mapping', {
    attachment_id: FILE, entity_type: 'applications', columns: [{ column: 'name', source: 1, confidence: 'high' }],
  }), /"Admin" on "Applications"/, 'a member maps no application file');
  // A reserved import is refused to a person whose access is limited; the others follow their rights.
  const supplierInput = { attachment_id: FILE, entity_type: 'suppliers', columns: [{ column: 'name', source: 1, confidence: 'high' }] };
  const limited = createImport({ [FILE]: { csv: 'name\nAcme\n', filename: 's.csv' } }, { suppliers: 'admin', applications: 'admin' }, { limited: true });
  await rejects(limited.previews.createPreview(limited.context, 'prepare_import_mapping', supplierInput), /reserved to people with access to all data/, 'reserved to unscoped persons');
  assert.equal((await limited.previews.createPreview(limited.context, 'prepare_import_mapping', {
    ...supplierInput, entity_type: 'applications',
  })).status, 'pending');
  // The application links read the applications they name.
  const linksInput = { attachment_id: FILE, entity_type: 'technology_application_links', columns: [{ column: 'application_name', source: 1, confidence: 'high' }] };
  const noApplications = createImport({ [FILE]: { csv: 'app\nCheeseTrack\n', filename: 'l.csv' } }, { infrastructure: 'member' });
  await rejects(noApplications.previews.createPreview(noApplications.context, 'prepare_import_mapping', linksInput), /right to read applications/, 'links need the applications read');
  const withApplications = createImport({ [FILE]: { csv: 'app\nCheeseTrack\n', filename: 'l.csv' } }, { infrastructure: 'member', applications: 'reader' });
  assert.equal((await withApplications.previews.createPreview(withApplications.context, 'prepare_import_mapping', linksInput)).status, 'pending');
  console.log('  rights: contributor, reader refused, limited person: OK');
}

/**
 * Issue 1952: the notes and assumptions of the card are free text the model writes. The template
 * names the language to write them in (`write_in`), so a French, German or Spanish profile is not
 * left with English notes. The tool results stay in English; the name is the one `LANGUAGE_NAMES` gives.
 */
async function testTemplateNamesTheLanguageToWriteIn() {
  const { mapping, context } = createImport({}, { incidents: 'contributor' });
  const names = { fr: 'French', de: 'German', es: 'Spanish', en: 'English' } as const;
  for (const language of ['fr', 'de', 'es', 'en'] as const) {
    const template = await mapping.describeTemplate(context, 'incidents', language);
    assert.equal(template.write_in, names[language], language);
    assert.ok(template.columns.some((column) => column.column === 'title'), `${language}: the template is still described`);
  }
  console.log('  the template names the language of the notes and assumptions: OK');
}

// --- Approval and what the model receives ----------------------------------------------------

async function testApprovalRunsTheImportAndTheModelSeesNoCell() {
  const { previews, context, manager, runs } = createImport({ [FILE]: { csv: MESSY_CSV, filename: 'export appli.csv' } }, { applications: 'admin' }, {
    locale: 'fr',
    // The check finds one unread lifecycle; the import itself creates two applications and updates one.
    answer: (run) => (run.dryRun
      ? { warning_count: 1, issues: [{ level: 'warning', code: 'unknown_value', column: 'lifecycle', count: 1 }], report: {
        kind: 'rows', errors: [], warnings: [{ row: 4, column: 'lifecycle', message: 'Unknown lifecycle "En prod"', code: 'unknown_value' }],
      } }
      : { inserted: 2, updated: 1 }),
  });
  const dto = await previews.createPreview(context, 'prepare_import_mapping', {
    attachment_id: FILE,
    entity_type: 'applications',
    columns: [{ column: 'name', source: 1, confidence: 'high' }, { column: 'lifecycle', source: 2, confidence: 'high' }],
  });
  // The rows of the person's file: the blank line 3 is no row.
  assert.deepEqual(runs[0].lines, [2, 4, 5]);
  // The unread "En prod" goes to the import as the person wrote it: the import refuses it with its own message.
  const built = await readTableAttachment(runs[0].file);
  assert.deepEqual(built.rows.map((row) => row[1]), [text('active'), text('En prod'), text('retired')]);
  assert.equal(manager.audits.length, 0, 'the check writes nothing');

  const approved = await previews.executePreview(context, dto.preview_id);
  assert.equal(approved.status, 'executed');
  assert.equal(approved.summary, 'Appliqué : import de « export appli.csv » dans la liste Applications. Créées : 2, mises à jour : 1.');
  assert.deepEqual(runs.map((run) => run.dryRun), [true, false], 'the approval loads the same file');
  assert.equal(runs[1].language, 'fr');
  assert.equal(approved.import_mapping!.result!.inserted, 2);
  assert.equal(approved.import_mapping!.validation!.warning_count, 1, 'the card keeps the check');
  // The audit log records the import as made through Plaid, with the card as its reference.
  assert.equal(manager.audits.length, 1);
  assert.deepEqual(
    (({ table_name, action, source, source_ref, user_id, after_json }) => ({ table_name, action, source, source_ref, user_id, after_json }))(manager.audits[0]),
    {
      table_name: 'import', action: 'import', source: 'ai_chat', source_ref: dto.preview_id, user_id: USER,
      after_json: { list: 'applications', filename: 'export appli.csv', rows: 3, inserted: 2, updated: 1, unchanged: 0 },
    },
  );

  // The model reads the values not read and the first rows (lot I1 of 26.11.9: the file's cells
  // reach it, so that it can map them with `values`); the import's report stays the card's: the model
  // reads it as the counts and the issues by code and column.
  const hidden = MODEL_HIDDEN_OUTPUT_FIELDS.prepare_import_mapping;
  assert.deepEqual([...hidden], ['/import_mapping/validation/report', '/import_mapping/result/report']);
  for (const shown of [dto, approved]) {
    const forModel = new AiEvidenceService({} as any).redact(shown, [...hidden]) as any;
    assert.deepEqual(forModel.import_mapping.unread_values, { lifecycle: ['En prod'] });
    assert.deepEqual(forModel.import_mapping.sample, shown.import_mapping!.sample);
    assert.equal(forModel.import_mapping.validation.report, '[REDACTED]');
    assert.equal(forModel.import_mapping.columns.length, dto.import_mapping!.columns.length);
    assert.equal(forModel.import_mapping.columns[1].unread, 1);
    assert.deepEqual(forModel.import_mapping.validation.issues, [{ level: 'warning', code: 'unknown_value', column: 'lifecycle', count: 1 }]);
  }
  const forModel = new AiEvidenceService({} as any).redact(approved, [...hidden]) as any;
  assert.equal(forModel.import_mapping.result.report, '[REDACTED]');
  assert.equal(forModel.import_mapping.result.inserted, 2);
  assert.deepEqual(dto.import_mapping!.unread_values.lifecycle, ['En prod'], 'the card keeps them');
  console.log('  approval runs the import, the model reads the values not read, not the report: OK');
}

async function testARefusedFileIsNotImported() {
  const refusal: Partial<AiImportRunDto> = {
    ok: false, inserted: 0, error_count: 1, issues: [{ level: 'error', code: 'required', column: 'name', count: 1 }],
    report: { kind: 'rows', errors: [{ row: 3, column: 'name', message: 'Name is required', code: 'required' }], warnings: [] },
  };
  // The check refuses the file: the card cannot be approved, and the server refuses it too.
  const refused = createImport({ [FILE]: { csv: CLEAN_CSV, filename: 'apps.csv' } }, { applications: 'admin' }, { answer: () => refusal });
  const dto = await refused.previews.createPreview(refused.context, 'prepare_import_mapping', {
    attachment_id: FILE, entity_type: 'applications', columns: [{ column: 'name', source: 1, confidence: 'high' }],
  });
  assert.equal(dto.status, 'pending');
  assert.equal(dto.import_mapping!.validation!.ok, false);
  const failed = await refused.previews.executePreview(refused.context, dto.preview_id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error_message ?? '', /The check of this file found errors, so nothing was imported/);
  assert.deepEqual(refused.runs.map((run) => run.dryRun), [true], 'no load is tried');
  assert.equal(refused.manager.audits.length, 0);

  // The check passed, but the check of the load finds errors at approval (the data changed meanwhile).
  const changed = createImport({ [FILE]: { csv: CLEAN_CSV, filename: 'apps.csv' } }, { applications: 'admin' }, {
    locale: 'de', answer: (run) => (run.dryRun ? {} : refusal),
  });
  const card = await changed.previews.createPreview(changed.context, 'prepare_import_mapping', {
    attachment_id: FILE, entity_type: 'applications', columns: [{ column: 'name', source: 1, confidence: 'high' }],
  });
  const late = await changed.previews.executePreview(changed.context, card.preview_id);
  assert.equal(late.status, 'failed');
  assert.equal(late.error_message, 'Die Prüfung dieser Datei hat Fehler gefunden, daher wurde nichts importiert. Korrigieren Sie die Zuordnung oder die Datei und bereiten Sie den Import erneut vor.');
  // The refused load stays on the card with the reason of each row (lot I2 of 26.11.9); nothing is imported.
  assert.equal(late.import_mapping!.result?.ok, false, 'the refused load is shown on the card');
  assert.deepEqual(late.import_mapping!.result?.report, refusal.report);
  assert.equal(changed.manager.audits.length, 0);
  console.log('  a refused file is not imported: OK');
}

function testBilanOnThePersonsLines() {
  // The built file: header on line 1, then the person's rows, which sat on lines 3, 5 and 9.
  const lines = [3, 5, 9];
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((row) => personLine(row, lines)), [0, 0, 3, 5, 9, 5]);
  const rows = rowsBilan({
    ok: false, total: 3, inserted: 2,
    errors: [
      { row: 3, column: 'lifecycle', message: 'Unknown lifecycle "En prod"', code: 'lifecycle_invalid' },
      { row: 4, column: 'lifecycle', message: 'Unknown lifecycle "Prod"', code: 'lifecycle_invalid' },
      { row: 0, message: 'Only the first sheet was read.', code: 'XLSX_FIRST_SHEET_ONLY' },
    ],
  }, true, lines);
  assert.equal(rows.ok, false);
  assert.deepEqual(rows.report.kind === 'rows' && rows.report.errors.map((error) => error.row), [5, 9, 0]);
  // The model reads the lines as the card numbers them: the person's file, header counted.
  assert.deepEqual(rows.issues, [
    { level: 'error', code: 'lifecycle_invalid', column: 'lifecycle', count: 2, file_lines: [5, 9] },
    { level: 'error', code: 'XLSX_FIRST_SHEET_ONLY', column: null, count: 1 },
  ]);
  // The budget file: its check as its dialog shows it, on the person's lines, without the snapshot.
  const budget = budgetBilan({
    ok: false,
    snapshot: { secret: true },
    errors: [
      { line: 2, column: 'account_number', message: 'Unknown account 7000' },
      { line: 4, column: 'project', message: 'A value of Project must not exceed 100 characters.', code: 'BUDGET_FILE_DIMENSION_VALUE_TOO_LONG' },
    ],
    errorCount: 2,
    missing: [{ type: 'supplier', count: 2 }],
    changes: { created: 3, updated: 0, unchanged: 0 },
    warnings: { duplicates: [{ line: 4 }] },
  }, true, lines);
  assert.equal(budget.ok, false);
  assert.equal(budget.inserted, 3);
  assert.equal(budget.error_count, 4);
  assert.equal(budget.warning_count, 1);
  assert.deepEqual(budget.issues, [
    { level: 'error', code: null, column: 'account_number', count: 1, file_lines: [3] },
    { level: 'error', code: 'BUDGET_FILE_DIMENSION_VALUE_TOO_LONG', column: 'project', count: 1, file_lines: [9] },
    { level: 'error', code: 'missing_supplier', column: null, count: 2 },
  ]);
  const file = budget.report.kind === 'budget_file' ? budget.report.file as any : null;
  assert.equal(file.snapshot, undefined);
  // The card's line and the model's line are the same number.
  assert.equal(file.errors[0].line, 3);
  assert.equal(file.errors[1].line, budget.issues[1].file_lines![0]);
  assert.equal(file.warnings.duplicates[0].line, 9);
  // Lot I3 of 26.11.9: the matches and Kad's refused proposals of a row import, on the person's lines.
  const named = rowsBilan({
    ok: true, total: 3, inserted: 3,
    matches: [{ column: 'supplier_name', name: null, value: 'CGD', target: 'Cegid', ref: 'SUP-2', origin: 'model', reason: 'model', lines: [2, 4], count: 2, undoable: true }],
    refusedProposals: [{ column: 'supplier_name', name: null, value: 'CGD2', target: 'Cegid SA', reason: 'missing', lines: [3], count: 1 }],
    refusedProposalsTotal: 1,
  }, true, lines);
  assert.deepEqual(named.report.kind === 'rows' && named.report.matches!.map((match) => match.lines), [[3, 9]]);
  assert.deepEqual(named.report.kind === 'rows' && named.report.refusedProposals, [
    { column: 'supplier_name', name: null, value: 'CGD2', target: 'Cegid SA', reason: 'missing', lines: [5], count: 1 },
  ]);
  assert.equal(named.report.kind === 'rows' && named.report.refusedProposalsTotal, 1);
  console.log('  bilan on the person\'s lines, tallied for the model: OK');
}

// Lot I3 of 26.11.9, second pass: Kad's `values` for a column its import finds by name are proposals
// the import checks, and the file keeps the person's text; a fixed list, a catalog, a code reference
// and the budget file read them as before.
async function testNamesOfRecordsBecomeProposals() {
  const grid = await readTableAttachment(Buffer.from(['Appli;Fournisseur;Etat', 'Atlas;CGD;En prod', 'Hermes;Inconnu;Retiré', 'Zephyr;Cegid;Actif'].join('\n'), 'utf8'));
  const template = [
    { column: 'name', title: 'Name', required: true, kind: 'text' as const },
    { column: 'supplier_name', title: 'Supplier', required: false, kind: 'reference' as const },
    { column: 'lifecycle', title: 'Lifecycle', required: false, kind: 'codes' as const, codes: ['active', 'retired'] },
  ];
  const { file } = buildImportMapping(grid, template, {
    importKey: 'applications', filename: 'apps.csv', assumptions: [], columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'supplier_name', source: 2, confidence: 'high', values: { CGD: 'Cegid', Inconnu: '' } },
      { column: 'lifecycle', source: 3, confidence: 'high', values: { 'En prod': 'active', 'Retiré': 'retired', Actif: 'active' } },
    ],
  }, 'fr');
  assert.deepEqual(file.rows, [['Atlas', 'CGD', 'active'], ['Hermes', '', 'retired'], ['Zephyr', 'Cegid', 'active']], 'the cell keeps the person\'s name; a list reads its values');
  assert.deepEqual(file.proposals, { supplier_name: { CGD: 'Cegid' } });

  // A reference by code (a server's site, LOC-n) reads the model's values as before.
  const sites = await readTableAttachment(Buffer.from(['Serveur;Site', 'srv1;Paris DC'].join('\n'), 'utf8'));
  const asset = buildImportMapping(sites, [
    { column: 'name', title: 'Name', required: true, kind: 'text' },
    { column: 'location_reference', title: 'Site', required: true, kind: 'reference' },
  ], {
    importKey: 'assets', filename: 'srv.csv', assumptions: [], columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'location_reference', source: 2, confidence: 'high', values: { 'Paris DC': 'LOC-1' } },
    ],
  }, 'fr');
  assert.deepEqual(asset.file.rows, [['srv1', 'LOC-1']]);
  assert.equal(asset.file.proposals, undefined);

  // Every column an import matches is a reference column of its template, and no family's own reference;
  // or the servers' type, whose hosting words alone are proposals (D31 of 26.11.9).
  for (const [key, columns] of Object.entries(AI_IMPORT_MATCHED_COLUMNS)) {
    const specs = await AI_IMPORT_TARGETS[key as AiImportKey].columns({} as any);
    for (const column of columns!) {
      const spec = specs.find((entry) => entry.column === column);
      assert.equal(spec?.kind, spec?.keepsHostingWords ? 'catalog' : 'reference', `${key}.${column}`);
      assert.equal(spec?.prefix, undefined, `${key}.${column}`);
    }
  }

  // The card of another import takes matches undone in those columns, and nothing else.
  const undo = [{ kind: 'unmatch', column: 'supplier_name', value: 'Societe Generale' }];
  assert.deepEqual(parseImportChoices('contracts', undo), undo);
  assert.deepEqual(parseImportChoices('contracts', JSON.stringify(undo)), undo);
  for (const refused of [
    [{ kind: 'unmatch', column: 'name', value: 'x' }],
    [{ kind: 'unmatch', column: 'owner_email', value: 'x' }],
    [{ kind: 'create_suppliers', value: false }],
    [{ kind: 'lookalikes', action: 'create' }],
    Array.from({ length: 201 }, (_, index) => ({ kind: 'unmatch', column: 'supplier_name', value: `S${index}` })),
  ]) {
    assert.throws(() => parseImportChoices('contracts', refused), /not valid/, JSON.stringify(refused).slice(0, 80));
  }
  assert.throws(() => parseImportChoices('companies', undo), /not valid/, 'an import without names to match takes no choice');
  assert.deepEqual(parseImportChoices('budget_lines', [{ kind: 'create_suppliers', value: false }]), [{ kind: 'create_suppliers', value: false }]);
  console.log('  names of records become proposals, the other columns read the values; the cards take matches undone: OK');
}

function testLookalikesReachTheModel() {
  // The person's rows sat on lines 3 to 16 of their file; the built file numbers them 2 to 15.
  const lines = Array.from({ length: 14 }, (_, index) => index + 3);
  // Lot I2 of 26.11.9: the rows that look like a stored line are a section of their own, left out
  // unless the person chose otherwise; the rows alike within the file stay a warning.
  const target = (n: number) => ({ item: n, ref: `BL-${n}`, name: `Line ${n}`, state: '0123456789abcdef' });
  const lookalikes = {
    lines: Array.from({ length: 11 }, (_, index) => ({
      line: index + 2, nature: 'opex' as const, name: `Row ${index}`, target: target(index + 101), reason: 'amounts' as const,
      outcome: index === 0 ? 'updated' as const : 'ignored' as const, updatable: true,
    })),
    targets: { 2: { item: 101, state: '0123456789abcdef' }, 3: { item: 102, state: '0123456789abcdef' } },
    count: 29, ignored: 28, created: 0, updated: 1,
  };
  const duplicates = [{ line: 14, message: 'row 14 looks like row 2', code: 'BUDGET_FILE_LOOKS_LIKE_ROW', params: { line: 14, row: 2 } }];
  const matching = {
    matches: [], refusedProposals: [], candidates: [], totals: { matches: 0, refusedProposals: 0, candidates: 0 },
    choices: [
      { kind: 'lookalike' as const, line: 2, action: 'update' as const, item: 101, state: '0123456789abcdef' },
      { kind: 'lookalikes' as const, action: 'ignore' as const, targets: { 3: { item: 102, state: '0123456789abcdef' } } },
    ],
    createSuppliers: { allowed: true, value: true },
  };
  const budget = budgetBilan({
    ok: true,
    changes: { created: 0, updated: 1, unchanged: 0 },
    warnings: { duplicates, duplicatesCount: 1, ignoredColumns: [] },
    lookalikes,
    matching,
  }, true, lines);
  // The model reads how many there are and the first ten: the line of the person's file, the line it
  // looks like, why, and what the check does with it; the rows left out are the skipped ones.
  assert.equal(budget.similar_lines?.count, 30);
  assert.deepEqual([budget.similar_lines?.ignored, budget.similar_lines?.created_anyway, budget.similar_lines?.updated], [28, 0, 1]);
  assert.equal(budget.skipped, 28);
  assert.equal(budget.similar_lines?.first.length, 10);
  assert.deepEqual(budget.similar_lines?.first.slice(0, 2), [
    { file_line: 3, looks_like: 'BL-101', reason: 'amounts', outcome: 'updated' },
    { file_line: 4, looks_like: 'BL-102', reason: 'amounts', outcome: 'ignored' },
  ]);
  assert.match(budget.similar_lines?.note ?? '', /leaves them out unless the person chooses/);
  assert.match(budget.on_approval ?? '', /; 29 rows of the file look like existing lines: 28 left out, 0 created anyway, 1 updating the line they look like\.$/);
  // The card and the model number the rows as the person's file does, the choices included: a new
  // card keeps them on the same line (no drift).
  const file = budget.report.kind === 'budget_file' ? budget.report.file as any : null;
  assert.equal(file.lookalikes.lines[0].line, 3);
  assert.equal(file.matching.choices[0].line, 3);
  // The targets of the rows, by line, on the person's lines too (B1 and B3 of lot I2).
  assert.deepEqual(Object.keys(file.lookalikes.targets), ['3', '4']);
  assert.deepEqual(file.matching.choices[1].targets, { 4: { item: 102, state: '0123456789abcdef' } });
  assert.deepEqual(budget.matching?.choices[1], { kind: 'lookalikes', action: 'ignore', targets: { 4: { item: 102, state: '0123456789abcdef' } } });
  assert.equal(budget.matching?.choices[0].kind === 'lookalike' && budget.matching.choices[0].line, 3);
  assert.deepEqual(file.warnings.duplicates[0].params, { line: 15, row: 3 });
  assert.deepEqual(builtLineChoices(budget.matching!.choices, lines), matching.choices, 'back to the built file\'s line');
  assert.deepEqual(builtLineChoices([{ kind: 'lookalike', line: 40, action: 'create' }, { kind: 'create_suppliers', value: false }], lines),
    [{ kind: 'create_suppliers', value: false }], 'a line the built file does not hold: dropped');
  const onlyRows = budgetBilan({
    ok: true,
    changes: { created: 14, updated: 0, unchanged: 0 },
    warnings: { duplicates, duplicatesCount: 1 },
  }, true, lines);
  assert.deepEqual(onlyRows.similar_lines?.first, [{ file_line: 15, looks_like_file_line: 3 }]);
  // No lookalike: nothing more for the model.
  const none = budgetBilan({ ok: true, changes: { created: 1, updated: 0, unchanged: 0 }, warnings: { duplicates: [] } }, true, lines);
  assert.equal(none.similar_lines, undefined);
  assert.equal(none.skipped, 0);
  // The model receives them with the check; the card's messages stay hidden.
  const forModel = new AiEvidenceService({} as any).redact(
    { import_mapping: { validation: budget } },
    [...MODEL_HIDDEN_OUTPUT_FIELDS.prepare_import_mapping],
  ) as any;
  assert.equal(forModel.import_mapping.validation.report, '[REDACTED]');
  assert.equal(forModel.import_mapping.validation.similar_lines.count, 30);
  console.log('  lookalikes of a budget file reach the model, by line, reference and outcome: OK');
}

// Review of lot I1: the model counts what the approval creates from the check itself, and is told the
// length of a matching list cut to its first entries.
function testMatchingCountsReachTheModel() {
  const lines = [2, 3];
  const candidate = (index: number) => ({
    column: 'analytics:business_domain', name: 'Domaine', value: `Valeur ${index}`, outcome: 'create' as const, lines: [2], count: 1, candidates: [],
  });
  const matching = {
    matches: [], refusedProposals: [], candidates: Array.from({ length: 70 }, (_, index) => candidate(index)),
    totals: { matches: 0, refusedProposals: 0, candidates: 250 },
    choices: [], createSuppliers: { allowed: true, value: true },
  };
  const budget = budgetBilan({
    ok: true, changes: { created: 2, updated: 0, unchanged: 0 }, creates: { supplierCount: 0, dimensionValueCount: 250 }, matching,
  }, true, lines);
  assert.equal(budget.new_dimension_values, 250);
  assert.equal(budget.matching?.candidates.length, 60);
  assert.deepEqual(budget.matching?.totals, { matches: 0, refused_proposals: 0, candidates: 250 });
  const short = budgetBilan({
    ok: true, changes: { created: 2, updated: 0, unchanged: 0 }, creates: { supplierCount: 0, dimensionValueCount: 1 },
    matching: { ...matching, candidates: [candidate(1)], totals: { matches: 0, refusedProposals: 0, candidates: 1 } },
  }, true, lines);
  assert.equal(short.matching?.totals, undefined, 'no totals when nothing is cut');
  // The facts of the approval, first: what it creates, by name, and what the check matched.
  assert.equal(Object.keys(short)[0], 'on_approval');
  assert.equal(short.on_approval,
    'On approval: 2 lines created, 0 updated; 0 suppliers created; 1 dimension values created: Valeur 1 (Domaine); '
    + '0 values of the file matched to existing ones.');
  const nothing = budgetBilan({
    ok: true, changes: { created: 8, updated: 0, unchanged: 0 }, creates: { supplierCount: 0, dimensionValueCount: 0 },
    matching: {
      ...matching, candidates: [],
      matches: [{ column: 'analytics:business_domain', name: 'Domaine', value: 'Delivery', target: 'Support et exploitation', origin: 'server', reason: 'translation', lines: [2], count: 1, undoable: true }],
      totals: { matches: 1, refusedProposals: 0, candidates: 0 },
    },
  }, true, lines);
  assert.equal(nothing.on_approval,
    'On approval: 8 lines created, 0 updated; 0 suppliers created; 0 dimension values created; '
    + '1 values of the file matched to existing ones: Delivery → Support et exploitation.');
  const refused = budgetBilan({ ok: false, changes: { created: 0, updated: 0, unchanged: 0 }, errors: [], matching }, true, lines);
  assert.match(refused.on_approval!, /^This card cannot be approved/);
  assert.equal(budgetBilan({ ok: true, inserted: 2 }, false, lines).on_approval, undefined, 'the import\'s result has none');
  console.log('  the model reads the values created and the length of a cut list: OK');
}

// Lot I1, fourth fixes: the facts of the approval count the lines by nature, from the check, so the
// model never counts them in the file; a nature at zero is not written, a total at zero has no
// parentheses, and a check without the split keeps its sentence.
function testApprovalFactsByNature() {
  const lines = [2, 3];
  const matching = {
    matches: [], refusedProposals: [], candidates: [], totals: { matches: 0, refusedProposals: 0, candidates: 0 },
    choices: [], createSuppliers: { allowed: true, value: true },
  };
  const facts = (changes: Parameters<typeof budgetBilan>[0]['changes']) => budgetBilan({
    ok: true, changes, creates: { supplierCount: 0, dimensionValueCount: 0 }, matching,
  }, true, lines).on_approval;
  const tail = '0 suppliers created; 0 dimension values created; 0 values of the file matched to existing ones.';
  assert.equal(facts({
    created: 8, updated: 0, unchanged: 0, byNature: { created: { opex: 5, capex: 3 }, updated: { opex: 0, capex: 0 } },
  }), `On approval: 8 lines created (5 OPEX, 3 CAPEX), 0 updated; ${tail}`);
  assert.equal(facts({
    created: 3, updated: 2, unchanged: 1, byNature: { created: { opex: 3, capex: 0 }, updated: { opex: 1, capex: 1 } },
  }), `On approval: 3 lines created (3 OPEX), 2 updated (1 OPEX, 1 CAPEX); ${tail}`);
  assert.equal(facts({
    created: 0, updated: 2, unchanged: 0, byNature: { created: { opex: 0, capex: 0 }, updated: { opex: 0, capex: 2 } },
  }), `On approval: 0 lines created, 2 updated (2 CAPEX); ${tail}`);
  assert.equal(facts({ created: 8, updated: 0, unchanged: 0 }), `On approval: 8 lines created, 0 updated; ${tail}`, 'no split: the sentence of before');
  console.log('  the facts of the approval count the lines by nature: OK');
}

// Lot I1, second fixes: a dimension value to create comes to the model with the enabled values of its
// dimension (the template's list), since a translation is no near name; a supplier, a refused value
// and a value matched carry no list.
function testCreatedDimensionValueCarriesItsList() {
  const lines = [2, 3];
  const values = new Map([['analytics:site', ['Siège', 'Usine de Lyon']], ['analytics:priority', ['Haute']]]);
  const entry = (column: string, value: string, outcome: 'create' | 'refused') => ({ column, name: null, value, outcome, lines: [2], count: 1, candidates: [] });
  const budget = budgetBilan({
    ok: true, changes: { created: 2, updated: 0, unchanged: 0 }, creates: { supplierCount: 1, dimensionValueCount: 1 },
    matching: {
      matches: [], refusedProposals: [],
      candidates: [entry('analytics:site', 'Head office', 'create'), entry('supplier_name', 'Propreté Armor', 'create'), entry('analytics:priority', 'Urgent', 'refused')],
      totals: { matches: 0, refusedProposals: 0, candidates: 3 }, choices: [], createSuppliers: { allowed: true, value: true },
    },
  }, true, lines, values);
  const byColumn = Object.fromEntries(budget.matching!.candidates.map((item) => [item.column, item]));
  assert.deepEqual(byColumn['analytics:site'].dimension_values, ['Siège', 'Usine de Lyon']);
  assert.equal(byColumn.supplier_name.dimension_values, undefined, 'a supplier keeps its near names');
  assert.equal(byColumn['analytics:priority'].dimension_values, undefined, 'a refused value is not created');
  assert.match(budget.matching!.note, /Before you present the card, read each dimension value created against its `dimension_values`/);
  assert.doesNotMatch(budget.matching!.note, /never a name that is not listed/);
  const file = budget.report.kind === 'budget_file' ? budget.report.file as { matching: { candidates: Array<Record<string, unknown>> } } : null;
  assert.ok(file!.matching.candidates.every((item) => !('dimension_values' in item)), 'the card\'s report is the check\'s');
  console.log('  a dimension value to create carries its dimension\'s values for the model: OK');
}

function testAFileImportIsAWrite() {
  for (const message of ['Importe ce fichier dans les applications', 'Import these servers', 'Importiere die Datei', 'Importa este archivo']) {
    const profile = selectAiContextProfile(message);
    assert.equal(profile.promptMode, 'write', message);
    assert.ok(profile.toolNames.includes('prepare_import_mapping'), message);
  }
  // A ticket import keeps its own route; a question on how to import stays a question.
  assert.notEqual(selectAiContextProfile('Importe le ticket GLPI 4512').name, 'write_general');
  assert.equal(selectAiContextProfile('Import ticket 4512 from GLPI').name, 'write_task');
  assert.notEqual(selectAiContextProfile('Comment importer des applications ?').name, 'write_general');
  console.log('  a file import is a write: OK');
}

function testApprovalEndsTheTurn() {
  // An approved import leaves Plaid nothing to prepare: it does not answer again after the approval.
  const orchestrator = Object.create(AiChatOrchestratorService.prototype) as any;
  const continuesAfter = (toolName: string) => orchestrator.shouldContinueAfterPreviewAction({
    action: 'approve',
    history: [{ role: 'user', content: 'Importe ces sociétés puis crée leurs départements' }],
    existingPreviews: [],
    previewResults: [{ tool_name: toolName, status: 'executed' }],
    followUpPreviews: [],
  });
  assert.equal(continuesAfter('prepare_import_mapping'), false);
  // Another approved change of the same request goes on to the next step.
  assert.equal(continuesAfter('create_company'), true);
  console.log('  an approved import ends the turn: OK');
}

// Lot I3 of 26.11.9, correctifs J: a column the import matches that the file does not map (an
// application's supplier found by its publisher) keeps its title, so the card never names it by its key.
async function testMatchedColumnsTheFileDoesNotMapKeepTheirTitle() {
  const grid = await readTableAttachment(Buffer.from(['Nom;Fournisseur;Editeur', 'R9 Nouvelle;;Akeneo'].join('\n'), 'utf8'));
  const specs = await AI_IMPORT_TARGETS.applications.columns({} as any);
  const supplier = specs.find((spec) => spec.column === 'supplier_name')!;
  const template = [
    { column: 'name', title: 'Nom', required: true, kind: 'text' as const },
    { column: 'supplier_name', title: importColumnTitle(supplier, 'fr'), required: false, kind: 'reference' as const },
    { column: 'editor', title: 'Éditeur', required: false, kind: 'text' as const },
  ];
  const { preview } = buildImportMapping(grid, template, {
    importKey: 'applications', filename: 'apps.csv', assumptions: [], columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'editor', source: 3, confidence: 'high' },
    ],
  }, 'fr');
  assert.deepEqual(preview.matched_titles, { supplier_name: 'Fournisseur' });
  // Mapped, the column has its title among the columns: nothing more.
  const mapped = buildImportMapping(grid, template, {
    importKey: 'applications', filename: 'apps.csv', assumptions: [], columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'supplier_name', source: 2, confidence: 'high' },
    ],
  }, 'fr');
  assert.equal(mapped.preview.matched_titles, undefined);
  console.log('  titles of the matched columns the file does not map: OK');
}

async function run() {
  const originalFeature = Features.AI_CHAT_ENABLED;
  Features.AI_CHAT_ENABLED = true;
  try {
    testAccessMatchesTheImportRoutes();
    await testTemplatesAreTheColumnsTheImportsRead();
    testCodeLabelsMatchTheScreens();
    await testEveryFixedListIsNamed();
    testConversions();
    testReferencesNeedTheirPrefix();
    testConversionsOfRealExports();
    await testCleanFile();
    await testMessyFile();
    await testAFrenchTaskFileShowsLabels();
    await testNamesInAnEmailColumn();
    await testAListOverSeveralColumns();
    await testUnknownColumns();
    await testRights();
    await testTemplateNamesTheLanguageToWriteIn();
    await testApprovalRunsTheImportAndTheModelSeesNoCell();
    await testARefusedFileIsNotImported();
    testBilanOnThePersonsLines();
    await testNamesOfRecordsBecomeProposals();
    await testMatchedColumnsTheFileDoesNotMapKeepTheirTitle();
    testLookalikesReachTheModel();
    testMatchingCountsReachTheModel();
    testApprovalFactsByNature();
    testCreatedDimensionValueCarriesItsList();
    testAFileImportIsAWrite();
    testApprovalEndsTheTurn();
  } finally {
    Features.AI_CHAT_ENABLED = originalFeature;
  }
  console.log('ai-import-mapping.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
