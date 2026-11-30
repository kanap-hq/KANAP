import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { INSTALLATION_DOMAINS } from '../../installation/installation-domains';
import { parseWriterAnchor, sourceOf, writerProblem } from './audit-writer-anchors';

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
    const problem = registry
      ? (writerProblem(writer, null) ?? (registry.includes(table) ? null : `${writer}: its registry holds no ${table}`))
      : writerProblem(writer, table);
    if (problem) problems.add(`${table}: ${problem}`);
  }
  assert.deepEqual([...problems], []);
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
  assert.equal(writerProblem('x/run.ts#tagged', 'spend_items', load), null, 'through a function imported from another file');
  assert.equal(writerProblem('x/writer.ts:4', 'suppliers', load), null, 'a line anchor reads six lines around it');
  assert.match(writerProblem('x/other.ts#A.b', 'suppliers', load) ?? '', /no such file/);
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
