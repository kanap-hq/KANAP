import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { backendPath } from '../../common/__tests__/backend-root';
import { everyKind, kindAnd, softwareNumberOf, softwareReference, softwareReferenceSql } from '../software-kind';

// `technologies` holds three kinds of software (`technologies/software-kind.ts`): every SQL text of the
// sources that names the table says which kinds it reads (`kindAnd`, or a condition on `kind`), or that
// it reads them all and why (`everyKind`), once per mention. Otherwise a list of technologies shows the
// utilities, and the software of the applications, without a word.

/** Files whose statements are not read yet. It only ever gets shorter. */
const PENDING = new Set<string>([
  'ai/ai-entity-reference.util.ts',
  'ai/ai-entity.service.ts',
  'ai/mutation/ai-business-record-mutation-support.service.ts',
  'ai/mutation/ai-technology-mutation-support.service.ts',
  'ai/mutation/operations/set-technology-vulnerability-alerts.ai-mutation-operation.ts',
  'ai/query/ai-contract-coverage.ts',
  'ai/query/ai-technologies.query.ts',
  'ai/query/ai-vulnerabilities.query.ts',
  'ai/query/registries/incidents.registry.ts',
  'ai/query/registries/technologies.registry.ts',
  'ai/query/registries/technology-versions.registry.ts',
  'applications/services/applications-relations.service.ts',
  'assets/services/asset-impact.service.ts',
  'audit/audit-linked-records.ts',
  'common/relations/related-objects.ts',
  'common/resolve-item-id.ts',
  'contacts/contact-usages.ts',
  'contracts/contract-relations.ts',
  'incidents/services/incident-relations.service.ts',
  'incidents/services/incidents.service.ts',
  'inventory/inventory-apply.service.ts',
  'inventory/inventory-lists.service.ts',
  'inventory/inventory-names.service.ts',
  'inventory/server-disagreements.ts',
  'spend/item-technologies.ts',
  'spend/item-workspace.util.ts',
  'technologies/application-conversion.service.ts',
  'technologies/catalog/catalog-suggestion.ts',
  'technologies/catalog/technology-catalog-sync.service.ts',
  'technologies/catalog/technology-catalog.service.ts',
  'technologies/operating-system-codes.ts',
  'technologies/operating-system.service.ts',
  'technologies/reports/administration-view.service.ts',
  'technologies/reports/end-of-support.service.ts',
  'technologies/technologies-delete.service.ts',
  'technologies/technologies.service.ts',
  'technologies/technology-links-csv.service.ts',
  'technologies/technology-links.service.ts',
  'technologies/technology-reach.service.ts',
  'vulnerabilities/cve-names.service.ts',
  'vulnerabilities/nvd-feed.service.ts',
  'vulnerabilities/vendor-fixes.ts',
  'vulnerabilities/vulnerabilities.service.ts',
  'vulnerabilities/vulnerability-match.service.ts',
  'vulnerabilities/vulnerability-notifications.service.ts',
  'vulnerabilities/vulnerability-reach-counts.ts',
  'vulnerabilities/vulnerability-reach.service.ts',
  'vulnerabilities/vulnerability-search-state.ts',
  'vulnerabilities/vulnerability-settings.service.ts',
  'vulnerabilities/vulnerability-updates.service.ts',
]);

const MENTION = /\b(?:FROM|JOIN|INTO|UPDATE|USING)\s+(?:ONLY\s+)?technologies\b/g;
/** `kindAnd(…)`, `everyKind(…)`, or the column named by an INSERT. A condition written by hand does not count: other tables have a `kind`. */
const SAID = /\b(?:kindAnd|everyKind)\(|INTO\s+technologies\s*\([^)]*\bkind\b/g;

type Offender = { file: string; line: number; text: string };

function silentStatements(file: string, source: string): Offender[] {
  if (!source.match(MENTION)) return [];
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: Offender[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      const text = node.getText(sf);
      const mentions = text.match(MENTION)?.length ?? 0;
      if (mentions > (text.match(SAID)?.length ?? 0)) {
        found.push({ file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, text: text.replace(/\s+/g, ' ').slice(0, 140) });
      }
      // What a template inserts was counted with it.
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function sources(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'migrations' ? [] : sources(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
  });
}

const checked = (sql: string) => silentStatements('sample.ts', sql).length;
assert.equal(checked('q(`SELECT 1 FROM technologies t WHERE t.tenant_id = $1`)'), 1);
assert.equal(checked('q(`SELECT 1 FROM technologies t WHERE t.tenant_id = $1${kindAnd("t", ["technology"])}`)'), 0);
assert.equal(checked('q(`SELECT 1 FROM technologies t JOIN technologies r ON r.id = t.replaced_by_id WHERE true${kindAnd("t", ["technology"])}`)'), 1);
assert.equal(checked('q(`UPDATE technologies SET name = $1 WHERE id = $2${everyKind("one row, already read")}`)'), 0);
assert.equal(checked('q(`INSERT INTO technologies (tenant_id, name) VALUES ($1, $2)`)'), 1);
assert.equal(checked('q(`INSERT INTO technologies (tenant_id, kind, name) VALUES ($1, $2, $3)`)'), 0);

assert.equal(kindAnd('t', ['technology']), ` AND t.kind = 'technology'`);
assert.equal(kindAnd(null, ['technology', 'utility', 'utility']), ` AND kind IN ('technology', 'utility')`);
assert.equal(kindAnd('t', []), ' AND false');
assert.throws(() => kindAnd('t', [`x' OR true --` as never]));
assert.equal(everyKind('the matching'), '');
assert.throws(() => everyKind(' '));
assert.deepEqual([softwareReference('technology', 3), softwareReference('utility', 3), softwareReference('application', 3), softwareReference('utility', null)], ['TEC-3', 'UTI-3', null, null]);
assert.deepEqual(['TEC-29', 'uti-29', 'APP-29', 'TEC-', '29'].map(softwareNumberOf), ['29', '29', null, null, null]);
assert.match(softwareReferenceSql('t'), /WHEN 'technology' THEN 'TEC-'.*WHEN 'utility' THEN 'UTI-'/);

const root = backendPath('src');
const offenders = sources(root).flatMap((file) => silentStatements(path.relative(root, file), fs.readFileSync(file, 'utf8')));
const files = new Set(offenders.map(({ file }) => file));
if (process.env.LIST_PENDING) console.log(Array.from(files).sort().map((file) => `  '${file}',`).join('\n'));
const said = offenders.filter(({ file }) => !PENDING.has(file)).map(({ file, line, text }) => `${file}:${line}: ${text}`);
assert.deepEqual(said, [], `say which kinds of software these statements read (technologies/software-kind.ts):\n${said.join('\n')}`);
const settled = Array.from(PENDING).filter((file) => !files.has(file));
assert.deepEqual(settled, [], `these files say their kinds now, take them out of PENDING:\n${settled.join('\n')}`);

console.log(`software-kind.guard: ok, ${PENDING.size} files still to read`);
