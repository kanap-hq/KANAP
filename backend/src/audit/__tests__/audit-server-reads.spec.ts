// @database-spec: reads the columns of the migrated schema (no tenant row).
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import dataSource from '../../data-source';
import { auditTableOf } from '../../spend/budget-nature';
import { auditServerNamedFields } from '../audit-references';
import { RECORD_HISTORY, type RecordHistoryRecord } from '../record-history.inventory';
import { HISTORY_FIELDS } from '../record-history/fields';

/**
 * What the server reads of an audit entry, as the web app's coverage test of the audit log detail
 * needs it (`frontend/src/lib/audit/auditDetailCoverage.test.ts`): the labels the record history
 * presents, the fields each label declares with the family a field names, the kind of each field
 * as its column stores it, and the fields outside the history whose ids the server names. The file
 * is written here from the evaluated declarations (spreads, shared constants and all) and from the
 * migrated schema, never from the sources' text. A change of either fails here until the file is
 * written again: `WRITE_AUDIT_SERVER_READS=1 npx ts-node src/audit/__tests__/audit-server-reads.spec.ts`.
 *
 * A field's kind: `reference` (an id of the declared family, or a list of them: `references`),
 * `id` (an id no family names), `boolean`, `date`, `integer`, `decimal` (a numeric column, stored as
 * a decimal string), `code` (a text column whose values a check or an enumerated type lists, with
 * those values), `text`, `json`, or `payload` (a key the writers add beside the columns: no column
 * gives its form, so only a real writer does).
 */

const FILE = backendPath('..', 'frontend', 'src', 'lib', 'audit', '__fixtures__', 'audit-server-reads.json');

type Column = { table: string; column: string; data_type: string; udt_name: string };
type FieldKind = { kind: string; family?: string; values?: string[] };

function sorted<T>(entries: Array<[string, T]>): Record<string, T> {
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** The values a check lists for a column (`col = ANY (ARRAY['a'::text, ...])`, `col IN (...)`). */
function checkedValues(definition: string): { column: string; values: string[] } | null {
  const match = /^CHECK \(\(\(?(\w+)\)?(?:::text)? = ANY \(\(?ARRAY\[(.*)\]\)?(?:::text\[\])?\)\)\)$/.exec(definition.trim());
  if (!match) return null;
  const values = [...match[2].matchAll(/'((?:[^']|'')*)'::(?:text|character varying)/g)].map((value) => value[1].replace(/''/g, "'"));
  return values.length > 0 ? { column: match[1], values } : null;
}

/** The physical table of an audit label: its own, or the budget table whose CAPEX label it is. */
function physicalTable(label: string, tables: Set<string>): string | null {
  if (!label.startsWith('capex_')) return tables.has(label) ? label : null;
  for (const table of tables) {
    try {
      if (auditTableOf('capex', table) === label) return table;
    } catch {
      // Not a table with a CAPEX label.
    }
  }
  return null;
}

function kindOf(column: Column | undefined, family: string | null, codes: Map<string, string[]> | undefined, enums: Map<string, string[]>): FieldKind {
  if (!column) return { kind: 'payload', ...(family ? { family } : {}) };
  const values = codes?.get(column.column) ?? enums.get(column.udt_name);
  if (column.data_type === 'uuid') return family ? { kind: 'reference', family } : { kind: 'id' };
  if (column.udt_name === '_uuid') return family ? { kind: 'references', family } : { kind: 'ids' };
  if (column.data_type === 'boolean') return { kind: 'boolean' };
  if (column.data_type === 'date' || column.data_type.startsWith('timestamp')) return { kind: 'date' };
  if (['integer', 'bigint', 'smallint'].includes(column.data_type)) return { kind: 'integer' };
  if (['numeric', 'double precision', 'real'].includes(column.data_type)) return { kind: 'decimal' };
  if (values) return { kind: 'code', values: [...values].sort() };
  if (['text', 'character varying', 'character'].includes(column.data_type)) return { kind: 'text' };
  if (column.data_type === 'jsonb' || column.data_type === 'json') return { kind: 'json' };
  return { kind: column.udt_name };
}

async function serverReads() {
  const columns: Column[] = await dataSource.query(
    `SELECT table_name AS table, column_name AS column, data_type, udt_name
       FROM information_schema.columns WHERE table_schema = 'public'`,
  );
  const checks: Array<{ table: string; definition: string }> = await dataSource.query(
    `SELECT t.relname AS table, pg_get_constraintdef(c.oid) AS definition
       FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE c.contype = 'c' AND n.nspname = 'public'`,
  );
  const enumRows: Array<{ name: string; value: string }> = await dataSource.query(
    `SELECT t.typname AS name, e.enumlabel AS value FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid ORDER BY e.enumsortorder`,
  );
  const tables = new Set(columns.map((column) => column.table));
  const byTable = new Map<string, Map<string, Column>>();
  for (const column of columns) byTable.set(column.table, (byTable.get(column.table) ?? new Map()).set(column.column, column));
  const codes = new Map<string, Map<string, string[]>>();
  for (const check of checks) {
    const listed = checkedValues(check.definition);
    if (listed) codes.set(check.table, (codes.get(check.table) ?? new Map()).set(listed.column, listed.values));
  }
  const enums = new Map<string, string[]>();
  for (const row of enumRows) enums.set(row.name, [...(enums.get(row.name) ?? []), row.value]);

  const records = Object.values(RECORD_HISTORY) as RecordHistoryRecord[];
  const labels = [...new Set(records.flatMap((record) => [...record.auditLabels, ...Object.keys(record.children)]))].sort();
  const historyFieldKinds = sorted(Object.entries(HISTORY_FIELDS).map(([label, fields]) => {
    const table = physicalTable(label, tables);
    const tableColumns = table ? byTable.get(table) : undefined;
    return [label, sorted(Object.entries(fields).map(([field, rule]) => [
      field,
      kindOf(tableColumns?.get(field), rule.family ?? null, table ? codes.get(table) : undefined, enums),
    ]))];
  }));
  return {
    reads: {
      historyLabels: labels,
      historyFields: sorted(Object.entries(HISTORY_FIELDS).map(([label, fields]) => [
        label,
        sorted(Object.entries(fields).map(([field, rule]) => [field, rule.family ?? null])),
      ])),
      historyFieldKinds,
      serverNamedFields: auditServerNamedFields(),
    },
    labelsWithoutTable: Object.keys(HISTORY_FIELDS).filter((label) => !physicalTable(label, tables)),
  };
}

async function main() {
  await dataSource.initialize();
  try {
    const { reads } = await serverReads();
    const written = `${JSON.stringify(reads, null, 2)}\n`;
    if (process.env.WRITE_AUDIT_SERVER_READS === '1') fs.writeFileSync(FILE, written);

    // The evaluated declarations hold what a reading of the text missed: the fields a label takes
    // from a shared constant (`...OPERATION_FIELDS`), and the families the server names.
    for (const label of ['spend_items', 'capex_items', 'spend_versions', 'spend_allocations']) {
      assert.ok(reads.historyFields[label] && 'sourceColumn' in reads.historyFields[label], `${label}: the operation fields`);
    }
    assert.equal(reads.historyFields.spend_items.supplier_id, 'supplier');
    for (const field of ['ai_adapter_configs.site_map', 'portfolio_teams.parent_id', 'tasks.related_object_id', 'spend_round_inputs.version_id']) {
      assert.ok(reads.serverNamedFields.includes(field), field);
    }
    // Every label the history declares fields for is one it presents.
    assert.deepEqual(Object.keys(reads.historyFields).filter((label) => !reads.historyLabels.includes(label)), []);
    // The kinds come from the columns: a CAPEX label reads its budget table, a check lists its codes.
    assert.deepEqual(reads.historyFieldKinds.capex_items.supplier_id, { kind: 'reference', family: 'supplier' });
    assert.equal(reads.historyFieldKinds.spend_versions.is_approved.kind, 'boolean');
    assert.deepEqual(reads.historyFieldKinds.spend_item_contacts.origin, { kind: 'code', values: ['manual', 'supplier'] });
    assert.equal(reads.historyFieldKinds.spend_items.operation.kind, 'payload');
    assert.deepEqual(checkedValues("CHECK ((status = ANY (ARRAY['open'::text, 'done'::text])))"), { column: 'status', values: ['open', 'done'] });
    assert.deepEqual(checkedValues("CHECK (((kind)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])))"), { column: 'kind', values: ['a', 'b'] });

    assert.ok(fs.existsSync(FILE), `${FILE} is missing: run this spec with WRITE_AUDIT_SERVER_READS=1`);
    assert.equal(
      fs.readFileSync(FILE, 'utf8'),
      written,
      'audit-server-reads.json is not what the declarations and the schema say: run this spec with WRITE_AUDIT_SERVER_READS=1',
    );
  } finally {
    await dataSource.destroy();
  }
  console.log('audit-server-reads: ok');
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
