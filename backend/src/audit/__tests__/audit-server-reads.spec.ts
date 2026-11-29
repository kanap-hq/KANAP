import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { auditServerNamedFields } from '../audit-references';
import { RECORD_HISTORY, type RecordHistoryRecord } from '../record-history.inventory';
import { HISTORY_FIELDS } from '../record-history/fields';

/**
 * What the server reads of an audit entry, as the web app's coverage test of the audit log detail
 * needs it (`frontend/src/lib/audit/auditDetailCoverage.test.ts`): the labels the record history
 * presents, the fields each label declares with the family a field names, and the fields outside
 * the history whose ids the server names. The test reads them from a file written here from the
 * evaluated declarations (spreads, shared constants and all), never from the sources' text. A
 * change of the declarations fails here until the file is written again:
 * `WRITE_AUDIT_SERVER_READS=1 npx ts-node src/audit/__tests__/audit-server-reads.spec.ts`.
 */

const FILE = backendPath('..', 'frontend', 'src', 'lib', 'audit', '__fixtures__', 'audit-server-reads.json');

function sorted<T>(entries: Array<[string, T]>): Record<string, T> {
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

const records = Object.values(RECORD_HISTORY) as RecordHistoryRecord[];
const labels = [...new Set(records.flatMap((record) => [...record.auditLabels, ...Object.keys(record.children)]))].sort();
const reads = {
  historyLabels: labels,
  historyFields: sorted(Object.entries(HISTORY_FIELDS).map(([label, fields]) => [
    label,
    sorted(Object.entries(fields).map(([field, rule]) => [field, rule.family ?? null])),
  ])),
  serverNamedFields: auditServerNamedFields(),
};
const written = `${JSON.stringify(reads, null, 2)}\n`;

if (process.env.WRITE_AUDIT_SERVER_READS === '1') fs.writeFileSync(FILE, written);

// The evaluated declarations hold what a reading of the text missed: the fields a label takes from a
// shared constant (`...OPERATION_FIELDS`), and the families the server names.
for (const label of ['spend_items', 'capex_items', 'spend_versions', 'spend_allocations']) {
  assert.ok(reads.historyFields[label] && 'sourceColumn' in reads.historyFields[label], `${label}: the operation fields`);
}
assert.equal(reads.historyFields.spend_items.supplier_id, 'supplier');
for (const field of ['ai_adapter_configs.site_map', 'portfolio_teams.parent_id', 'tasks.related_object_id', 'spend_round_inputs.version_id']) {
  assert.ok(reads.serverNamedFields.includes(field), field);
}
// Every label the history declares fields for is one it presents.
assert.deepEqual(Object.keys(reads.historyFields).filter((label) => !labels.includes(label)), []);

assert.ok(fs.existsSync(FILE), `${FILE} is missing: run this spec with WRITE_AUDIT_SERVER_READS=1`);
assert.equal(
  fs.readFileSync(FILE, 'utf8'),
  written,
  'audit-server-reads.json is not what the declarations say: run this spec with WRITE_AUDIT_SERVER_READS=1',
);

console.log('audit-server-reads: ok');
