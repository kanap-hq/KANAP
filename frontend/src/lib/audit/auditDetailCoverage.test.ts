import { describe, expect, it } from 'vitest';
import AUDIT_TABLES from './__fixtures__/audit-tables.json';
import OBJECT_PAYLOADS from './__fixtures__/audit-object-payloads.json';
import { auditFields, auditHasNonObjectPayload } from './auditLogValues';

// Every table the audit log may name reads in the detail: either the record history declares it
// (a record's own label, `auditLabels`, or a child label, `children`, of
// `audit/record-history/records/*.ts`), and the detail presents a payload it cannot read as fields
// the way the record's History tab does, or its writers store one object per entry, which the field
// table reads without falling back to the raw data (a set of ids under `ids` or `members` is not
// such an object). The fixture holds one such object per table of the second kind. A new audited table with neither fails here: declare it in the record history,
// or add its object payload to the fixture. The table names are swept as `auditTableNames.test.ts`
// sweeps them: its fixture plus the literal names of the backend sources. A checkout without the
// backend checks the fixture only.

type NodeFs = {
  existsSync(path: URL): boolean;
  readFileSync(path: URL, encoding: 'utf8'): string;
  readdirSync(path: URL, options: { recursive: true }): string[];
};

const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): NodeFs } }).process.getBuiltinModule('node:fs');
// Through a variable: Vite rewrites `new URL('…', import.meta.url)` into an asset URL.
const TEST_FILE = import.meta.url;
const BACKEND_SRC = new URL('../../../../backend/src/', TEST_FILE);
const hasBackend = fs.existsSync(new URL('audit/audit.service.ts', BACKEND_SRC));

function backendFiles(): string[] {
  return fs.readdirSync(BACKEND_SRC, { recursive: true })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !/(^|\/)(__tests__|migrations)\//.test(file));
}

/** The table names the backend sources write to the audit log as literals (as `auditTableNames.test.ts` reads them). */
function backendAuditTables(): Set<string> {
  const names = new Set<string>();
  for (const file of backendFiles()) {
    const source = fs.readFileSync(new URL(file, BACKEND_SRC), 'utf8');
    for (const match of source.matchAll(/\btable:\s*'([a-z_]+)'\s*,[^{}]{0,400}?\baction\s*[:,}]/g)) names.add(match[1]);
    for (const match of source.matchAll(/\blinkTable:\s*'([a-z_]+)'/g)) names.add(match[1]);
  }
  const nature = fs.readFileSync(new URL('spend/budget-nature.ts', BACKEND_SRC), 'utf8');
  const capex = nature.slice(nature.indexOf('CAPEX_AUDIT_LABELS'), nature.indexOf('};', nature.indexOf('CAPEX_AUDIT_LABELS')));
  for (const match of capex.matchAll(/^\s*([a-z_]+):\s*'([a-z_]+)'/gm)) {
    names.add(match[1]);
    names.add(match[2]);
  }
  return names;
}

/** The labels the record history presents: each record's own labels and its child labels. */
function historyLabels(): Set<string> {
  const names = new Set<string>();
  for (const file of backendFiles().filter((name) => /^audit\/record-history\/records\//.test(name))) {
    const source = fs.readFileSync(new URL(file, BACKEND_SRC), 'utf8');
    for (const block of source.matchAll(/\bauditLabels:\s*\[([^\]]*)\]/g)) {
      for (const match of block[1].matchAll(/'([a-z_]+)'/g)) names.add(match[1]);
    }
    for (const block of source.matchAll(/\bchildren:\s*\{([^}]*)\}/g)) {
      for (const match of block[1].matchAll(/^\s*([a-z_]+):/gm)) names.add(match[1]);
    }
  }
  return names;
}

const payloads = OBJECT_PAYLOADS as Record<string, Record<string, unknown>>;

/** A set of ids (`{ ids }`, `{ members }`): the server presents it by the record history only (`auditPayloadUnreadable`). */
function isIdSet(payload: unknown): boolean {
  return !!payload && typeof payload === 'object' && !Array.isArray(payload)
    && ['ids', 'members'].some((key) => Array.isArray((payload as Record<string, unknown>)[key]));
}

function readsAsFields(table: string, payload: unknown = payloads[table]): boolean {
  const entry = { action: 'create', table_name: table, before_json: null, after_json: payload };
  return !auditHasNonObjectPayload(entry) && !isIdSet(payload) && auditFields(entry).rows.length > 0;
}

describe('audit log detail coverage', () => {
  it.skipIf(!hasBackend)('reads the record history labels from the backend sources', () => {
    const labels = historyLabels();
    for (const name of ['spend_items', 'capex_items', 'spend_amounts', 'application_owners', 'incident_assets', 'users']) {
      expect(labels.has(name), name).toBe(true);
    }
  });

  it.skipIf(!hasBackend)('reads every audited table as the History tab does or as fields', () => {
    const labels = historyLabels();
    const names = new Set<string>([...AUDIT_TABLES, ...backendAuditTables()]);
    const uncovered = [...names].filter((name) => !labels.has(name) && !Object.prototype.hasOwnProperty.call(payloads, name));
    expect(uncovered, 'audited tables neither in the record history nor in audit-object-payloads.json').toEqual([]);
  });

  it('reads the object payload of each table outside the record history as fields', () => {
    for (const table of Object.keys(payloads)) {
      expect(readsAsFields(table), table).toBe(true);
    }
  });

  it.skipIf(!hasBackend)('keeps the fixture to the tables the record history does not present', () => {
    const labels = historyLabels();
    expect(Object.keys(payloads).filter((name) => labels.has(name))).toEqual([]);
  });

  it('fails a table whose payload is not an object, or a set of ids', () => {
    expect(readsAsFields('some_new_table')).toBe(false);
    expect(readsAsFields('some_new_table', ['11111111-1111-4111-8111-111111111111'])).toBe(false);
    // The server presents a set of ids by the record history only: outside it, raw ids.
    expect(readsAsFields('some_new_table', { ids: ['11111111-1111-4111-8111-111111111111'] })).toBe(false);
    expect(readsAsFields('some_new_table', { members: [] })).toBe(false);
  });
});
