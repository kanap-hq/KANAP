import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';

/**
 * The form of the audit entries a writer writes, compared with the cases of the web app's audit
 * detail fixture (`frontend/src/lib/audit/__fixtures__/audit-object-payloads.json`), which its
 * coverage test reads. Shared by `audit-fixture-shapes.integration.spec.ts` and by the specs that
 * run a route's service on a harness of their own (not a spec itself).
 */

export const AUDIT_PAYLOADS_FIXTURE = backendPath('..', 'frontend', 'src', 'lib', 'audit', '__fixtures__', 'audit-object-payloads.json');

export type FixtureCase = { writer: string; action: string; before: unknown; after: unknown };
/** An entry a writer wrote, as the audit service receives it. */
type Written = { action?: unknown; before?: unknown; after?: unknown };

/** The form of a value: its type, an object's keys and their forms, a list's distinct element forms. */
const ID_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function form(value: unknown): unknown {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return { list: [...new Set(value.map((item) => JSON.stringify(form(item))))].sort() };
  if (typeof value === 'object') {
    // An object keyed by ids (a line's dimensions): its form is its values', whatever the ids.
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 0 && entries.every(([key]) => ID_KEY.test(key))) return { byId: [...new Set(entries.map(([, item]) => JSON.stringify(form(item))))].sort() };
    return Object.fromEntries(entries.map(([key]) => key).sort().map((key) => [key, form((value as Record<string, unknown>)[key])]));
  }
  return typeof value;
}

/** Whether each list of elements with an id that both sides hold keeps any of its ids. */
export function keptIds(before: unknown, after: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return out;
  for (const [key, list] of Object.entries(before as Record<string, unknown>)) {
    const next = (after as Record<string, unknown>)[key];
    if (!Array.isArray(list) || !Array.isArray(next) || list.length === 0 || next.length === 0) continue;
    const ids = new Set(list.map((item) => (item as { id?: unknown })?.id).filter(Boolean));
    if (ids.size === 0) continue;
    out[key] = next.some((item) => ids.has((item as { id?: unknown })?.id));
  }
  return out;
}

export function caseForm(item: FixtureCase): string {
  return JSON.stringify({ writer: item.writer, action: item.action, before: form(item.before), after: form(item.after), keptIds: keptIds(item.before, item.after) });
}

/** An entry as the log stores it (through JSON), named by its writer. */
export function storedCase(writer: string, entry: Written): FixtureCase {
  const [before, after] = [entry.before ?? null, entry.after ?? null].map((side) => JSON.parse(JSON.stringify(side)));
  return { writer, action: String(entry.action), before, after };
}

const UUID_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const DATE_TIME_TEXT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g;

/**
 * A written case as the fixture keeps it, the same from one run to the next: its ids numbered in
 * the order they appear (one id keeps one number across both sides, so a kept id stays kept), its
 * dates and times set to one instant. Its forms do not change.
 */
export function normalizedCase(item: FixtureCase): FixtureCase {
  const numbers = new Map<string, string>();
  const id = (found: string) => {
    const key = found.toLowerCase();
    if (!numbers.has(key)) numbers.set(key, `00000000-0000-4000-8000-${String(numbers.size + 1).padStart(12, '0')}`);
    return numbers.get(key)!;
  };
  const text = (value: string) => value.replace(UUID_TEXT, id).replace(DATE_TIME_TEXT, '2026-01-01T00:00:00.000Z');
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return text(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [text(key), walk(inner)]));
    return value;
  };
  return { ...item, before: walk(item.before), after: walk(item.after) };
}

/** One case per form, in the order written, as the fixture keeps it (`normalizedCase`). */
export function distinctCases(cases: FixtureCase[]): FixtureCase[] {
  const seen = new Set<string>();
  return cases.map(normalizedCase).filter((item) => {
    const key = caseForm(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The fixture's text, as it is kept: two spaces, non-ASCII characters escaped. */
export function fixtureText(fixture: Record<string, FixtureCase[]>): string {
  const text = JSON.stringify(fixture, null, 2).replace(/[\u007f-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `${text}\n`;
}

export function readAuditFixture(): Record<string, FixtureCase[]> {
  return JSON.parse(fs.readFileSync(AUDIT_PAYLOADS_FIXTURE, 'utf8')) as Record<string, FixtureCase[]>;
}

/**
 * The fixture's cases of `writer` on `table` have the forms of the entries it wrote, no more, no
 * less. `WRITE_AUDIT_FIXTURE_SHAPES=1` first puts the written entries in their place (one case per
 * form).
 */
export function assertWriterCases(table: string, writer: string, entries: Written[]): void {
  assert.ok(entries.length > 0, `${table} ${writer}: the writer wrote an entry`);
  const written = entries.map((entry) => storedCase(writer, entry));
  const fixture = readAuditFixture();
  if (process.env.WRITE_AUDIT_FIXTURE_SHAPES === '1') {
    const cases = fixture[table] ?? [];
    const at = cases.findIndex((item) => item.writer === writer);
    const kept = cases.filter((item) => item.writer !== writer);
    kept.splice(at < 0 ? kept.length : at, 0, ...distinctCases(written));
    fixture[table] = kept;
    fs.writeFileSync(AUDIT_PAYLOADS_FIXTURE, fixtureText(fixture));
  }
  const writes = new Set(written.map(caseForm));
  const held = new Set((fixture[table] ?? []).filter((item) => item.writer === writer).map(caseForm));
  assert.deepEqual([...held].filter((item) => !writes.has(item)), [], `${table} ${writer}: fixture cases of a form the writer does not write`);
  assert.deepEqual([...writes].filter((item) => !held.has(item)), [], `${table} ${writer}: forms the writer writes that the fixture lacks`);
}
