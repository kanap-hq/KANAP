import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { INSTALLATION_DOMAINS } from '../../installation/installation-domains';
import { builderWriteSites, isEntryBuilder, parseWriterAnchor, serverFiles, sourceOf, withoutAuditCalls, writerProblem, writingPieces } from './audit-writer-anchors';

/**
 * Each writer the web app's audit detail fixtures name (`audit-object-payloads.json`, and the
 * workspace settings writers of `settings-audit-writers.json`) is the function that writes the
 * entry: it exists in its file and writes an audit entry of the case's table (`audit-writer-anchors.ts`).
 * A writer renamed, moved or gone fails here; a change elsewhere in its file does not. The screen's
 * tests read none of the server's files: this spec holds the link.
 */

const FIXTURES = backendPath('..', 'frontend', 'src', 'lib', 'audit', '__fixtures__');

/** Writers that take their table from a registry: the tables the registry declares. */
const REGISTRY_TABLES: Readonly<Record<string, readonly string[]>> = {
  'installation/installation-settings.service.ts#InstallationSettingsService.update': INSTALLATION_DOMAINS.map((domain) => domain.table),
};

/**
 * The writers whose audit call sits in a helper of their own class or file, which the probe keeps:
 * without their own audit calls they still call it, and the helper names the table.
 */
const WRITES_THROUGH_A_HELPER: Readonly<Record<string, string>> = {
  'ai/control-plane/providers/ai-monitoring-integrations.service.ts#AiMonitoringIntegrationsService.savePrtgIntegration':
    'AiMonitoringIntegrationsService.removePrtgConnection: a save without a server clears the connection, which writes its own entry',
  'app-asset-assignments/app-asset-assignments.service.ts#AppAssetAssignmentsService.create':
    'AppAssetAssignmentsService.applyClusterRules: an assignment to a cluster absorbs its members\' assignments, each with its entry',
  'billing/billing.service.ts#BillingService.changePlan':
    'BillingService.releaseScheduledChange: going back to the current plan releases the scheduled change, which writes its entry',
  'netbox/netbox-config.service.ts#NetboxConfigService.save':
    'NetboxConfigService.removeConnection: a save without a server removes the connection, which writes its own entry',
  'technologies/operating-system.service.ts#OperatingSystemService.setOperatingSystem':
    'OperatingSystemService.markLink, OperatingSystemService.deleteLink: the operating system is a link of the asset, marked or removed with its entries',
  'billing/stripe-webhook.service.ts#StripeWebhookService.applyEventToTenant':
    'StripeWebhookService.applyPaymentIntentFailure: a failed payment event marks the subscription past due, which writes its own entry',
  'installation/installation-settings.service.ts#InstallationSettingsService.update':
    'InstallationSettingsService.updateFrom: the write, which also gives the state it started from, writes the entry of the domain table',
};

/**
 * The entry builders the fixtures name (`): AuditEntry`, written by their caller), with the
 * functions that write what they build: without those writes, a builder is no writer.
 */
const BUILDER_WRITE_SITES: Readonly<Record<string, readonly string[]>> = {
  'audit/security-events.ts#authEventEntry': ['audit/security-events.service.ts#SecurityEventsService.recordAuthEvent'],
  'audit/security-events.ts#exportEventEntry': ['audit/export-events.interceptor.ts#ExportEventsInterceptor.intercept'],
  'audit/security-events.ts#importEventEntry': ['audit/security-events.ts#writeImportEvent'],
};

/**
 * Writers that wrap the audit of other writers and pass their entries through: the tables are those
 * of the writers they wrap (a "Copy budget columns" run tags the entries of the column and
 * allocation copies it runs).
 */
const PASS_THROUGH: Readonly<Record<string, readonly string[]>> = {
  'spend/budget-copy.ts#copyAudit': ['spend/budget-column-operations.ts#writeColumnCopyRun', 'spend/budget-allocation-operations.ts#runAllocationCopy'],
};

function testFixtureWritersWriteTheirTables() {
  const payloads = JSON.parse(fs.readFileSync(`${FIXTURES}/audit-object-payloads.json`, 'utf8')) as Record<string, Array<{ writer: string; legacy?: string }>>;
  const settings = JSON.parse(fs.readFileSync(`${FIXTURES}/settings-audit-writers.json`, 'utf8')) as Record<string, string>;
  const cases = [
    ...Object.entries(payloads).flatMap(([table, list]) => list.filter((item) => !item.legacy).map((item) => ({ table, writer: item.writer }))),
    ...Object.values(settings).map((writer) => ({ table: 'tenants', writer })),
  ];
  assert.ok(cases.length > 80, 'the fixtures name their writers');
  const problems = new Set<string>();
  for (const { table, writer } of cases) {
    const registry = REGISTRY_TABLES[writer];
    const wrapped = PASS_THROUGH[writer];
    const problem = registry
      ? (writerProblem(writer, null) ?? (registry.includes(table) ? null : `${writer}: its registry holds no ${table}`))
      : wrapped
        ? (writerProblem(writer, null) ?? (wrapped.some((inner) => writerProblem(inner, table) === null) ? null : `${writer}: none of the writers it wraps writes ${table}`))
        : writerProblem(writer, table);
    if (problem) problems.add(`${table}: ${problem}`);
  }
  assert.deepEqual([...problems], []);
  // The mutation probe: each writer without its audit calls is no writer any more; an entry
  // builder, without the writes of what it builds.
  const read = (file: string) => (fs.existsSync(backendPath('src', file)) ? sourceOf(file, fs.readFileSync(backendPath('src', file), 'utf8')) : null);
  const stillWriting = new Map<string, string>();
  const builders: Record<string, string[]> = {};
  for (const { table, writer } of [...new Map(cases.map((item) => [`${item.writer} ${item.table}`, item])).values()]) {
    const anchor = parseWriterAnchor(writer);
    if (!anchor || !('name' in anchor)) continue;
    const own = read(anchor.file)!;
    const targets = [{ file: anchor.file, name: anchor.name }];
    if (isEntryBuilder(own, anchor.name)) {
      const sites = builderWriteSites(anchor.file, anchor.name);
      builders[writer] = sites.map((site) => `${site.file}#${site.name}`).sort();
      targets.push(...sites);
    }
    const mutated = new Map<string, ReturnType<typeof sourceOf>>();
    for (const target of targets) {
      const base = mutated.get(target.file) ?? read(target.file)!;
      mutated.set(target.file, withoutAuditCalls(base, target.name) ?? base);
    }
    const load = (file: string) => mutated.get(file) ?? read(file);
    const kept = writingPieces(writer, REGISTRY_TABLES[writer] || PASS_THROUGH[writer] ? null : table, load, serverFiles());
    if (typeof kept !== 'string') stillWriting.set(writer, kept.join(', '));
  }
  assert.deepEqual(builders, BUILDER_WRITE_SITES, 'each entry builder of the fixtures is written by the functions declared for it');
  // Each one only through the helper declared for it, the helper being another function.
  assert.deepEqual(Object.fromEntries([...stillWriting].sort()), Object.fromEntries(Object.entries(WRITES_THROUGH_A_HELPER).map(([writer, why]) => [writer, why.split(':')[0]]).sort()),
    'a writer stays a writer without its audit calls only through the helper declared for it');
  // Every writer points to its function: none needs the window of lines.
  assert.deepEqual(cases.filter(({ writer }) => !('name' in (parseWriterAnchor(writer) ?? { name: '' }))).map(({ writer }) => writer), []);
}

function testAnchorsSeeWhatTheyMustSee() {
  const files: Record<string, string> = {
    'x/tables.ts': `export const ITEMS_TABLE = 'spend_items';\nexport async function writeRun(audit) { await audit.log({ table: ITEMS_TABLE }); }\n`,
    'x/run.ts': `import { writeRun } from './tables';\nexport async function tagged(deps) { await writeRun(deps.audit); }\n`,
    'x/writer.ts': [
      `import { ITEMS_TABLE } from './tables';`,
      `const OWN = { opex: 'spend_versions' };`,
      `export class Writer {`,
      `  async save() { await this.audit.log({ table: 'suppliers', action: 'update' }); }`,
      `  async copy() { await this.audit.log({ table: ITEMS_TABLE, action: 'update' }); }`,
      `  async version() { await this.audit.log({ table: OWN.opex, action: 'create' }); }`,
      `  async choose() { await this.audit(1, 'choice'); }`,
      `  private async audit(n: number, action: string) { await writeAuditLog(m, { table: 'onboarding', action }); }`,
      `  async read() { return 'contracts'; }`,
      `  async store() { await this.repo.save({}); await repo.save({}); }`,
      `  async save2() { }`,
      `  async split() { await this.tables(); await this.version(); }`,
      `  private async tables() { return 'onboarding'; }`,
      `}`,
    ].join('\n'),
  };
  const load = (file: string) => (files[file] ? sourceOf(file, files[file]) : null);
  assert.equal(writerProblem('x/writer.ts#Writer.save', 'suppliers', load), null);
  assert.equal(writerProblem('x/writer.ts#Writer.copy', 'spend_items', load), null, 'a constant imported from another file');
  assert.equal(writerProblem('x/writer.ts#Writer.copy', 'capex_items', load), null, 'a CAPEX label stands for its base table');
  assert.equal(writerProblem('x/writer.ts#Writer.version', 'spend_versions', load), null, 'a constant of the file');
  assert.equal(writerProblem('x/writer.ts#Writer.choose', 'onboarding', load), null, 'through a function of the same file');
  assert.match(writerProblem('x/writer.ts#Writer.save', 'contracts', load) ?? '', /no entry of contracts/);
  assert.match(writerProblem('x/writer.ts#Writer.read', 'contracts', load) ?? '', /writes no audit entry/);
  assert.match(writerProblem('x/writer.ts#Writer.gone', 'suppliers', load) ?? '', /no function/);
  assert.equal(writerProblem('x/writer.ts#Writer.choose', null, load), null, 'a registry writer: the audit call only');
  assert.match(writerProblem('x/run.ts#tagged', 'spend_items', load) ?? '', /writes no audit entry/, 'a function of another file is not followed');
  assert.match(writerProblem('x/writer.ts#Writer.store', 'suppliers', load) ?? '', /writes no audit entry/, 'a call on another object is not a call of the method of that name');
  assert.match(writerProblem('x/writer.ts#Writer.split', 'onboarding', load) ?? '', /no entry of onboarding/, 'the audit call and the table sit in the same piece');
  assert.equal(writerProblem('x/writer.ts:4', 'suppliers', load), null, 'a line anchor reads six lines around it');
  assert.match(writerProblem('x/other.ts#A.b', 'suppliers', load) ?? '', /no such file/);
  // An entry builder is a writer where what it builds is written, and only there.
  const built: Record<string, string> = {
    'y/entries.ts': `export function builtEntry(): AuditEntry { return { table: 'onboarding', action: 'create' }; }\nexport function unusedEntry(): AuditEntry { return { table: 'onboarding', action: 'create' }; }\n`,
    'y/use.ts': `import { builtEntry, unusedEntry } from './entries';\nexport async function store(m) { const entry = builtEntry(); await writeAuditLog(m, entry); }\nexport function look() { return unusedEntry(); }\n`,
  };
  const loadBuilt = (file: string) => (built[file] ? sourceOf(file, built[file]) : null);
  assert.equal(writerProblem('y/entries.ts#builtEntry', 'onboarding', loadBuilt, Object.keys(built)), null, 'a builder whose entry is written');
  assert.match(writerProblem('y/entries.ts#unusedEntry', 'onboarding', loadBuilt, Object.keys(built)) ?? '', /writes no audit entry/, 'a builder nobody writes');
  assert.deepEqual(builderWriteSites('y/entries.ts', 'builtEntry', loadBuilt, Object.keys(built)), [{ file: 'y/use.ts', name: 'store' }]);
  // The probe keeps a call where the audit call was, so the source still parses.
  const probed = withoutAuditCalls(sourceOf('x/writer.ts', files['x/writer.ts']), 'Writer.save')!;
  assert.match(probed.text, /this\.audit\.removedCall\(\{ table: 'suppliers'/);
  // A source that already has a parse error is probed all the same: only the errors the probe adds fail.
  assert.doesNotThrow(() => withoutAuditCalls(sourceOf('z.ts', `async function f() { await this.audit.log(1); }\nconst broken = ;`), 'f'));
}

async function main() {
  const failures: string[] = [];
  for (const test of [testAnchorsSeeWhatTheyMustSee, testFixtureWritersWriteTheirTables]) {
    try {
      test();
    } catch (error) {
      failures.push(`${test.name}: ${(error as Error).message}`);
    }
  }
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('audit-writer-anchors: ok');
}

void main();
