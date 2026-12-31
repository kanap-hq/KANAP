import type { ObjectLiteral, Repository } from 'typeorm';
import { rowError, nameMatchedWarning, type ImportReportError } from './csv-sheet/master-data';
import { AMBIGUOUS_NAMES_SHOWN, foldKey, matchByName } from './name-matching';

/**
 * The stored record a row of an import updates, found by its name: the rule of a reference
 * (`matchByName`, case aside), so a run of inner spaces is one space (`Acme  Corp` updates `Acme Corp`
 * and never creates a second one). Unique indexes compare `lower(name)`: a workspace may hold both
 * spellings, and a row that names them is refused, never given one of the two.
 */

/** Two spellings of a name the unique indexes take for one: case and outer spaces aside, inner spaces kept. */
export function sameSpelling(a: unknown, b: unknown): boolean {
  const spelling = (value: unknown) => String(value ?? '').trim().toLowerCase();
  return spelling(a) === spelling(b);
}

/**
 * The keys to compare `foldedNameSql` with, to read the records of this name: the common key
 * (`foldKey`) and the name's own letters, which SQL does not fold (`®`, `²`).
 */
export function foldedNameKeys(name: string): string[] {
  return [...new Set([foldKey(name), name.trim().toLowerCase().replace(/\s+/g, ' ')])];
}

export type ImportTarget<T> =
  | { kind: 'none' }
  | { kind: 'one'; row: T }
  /** `identical`: records of one spelling, case aside, which no name in a file tells apart. */
  | { kind: 'many'; rows: T[]; identical: boolean };

/** The stored records an import may update, by name, within a scope (`scopeOf`: the company of a department). Indexed once. */
export class ImportTargets<T> {
  private readonly byKey = new Map<string, Array<{ name: string; row: T }>>();

  constructor(rows: Iterable<T>, private readonly nameOf: (row: T) => string, private readonly scopeOf: (row: T) => string = () => '') {
    for (const row of rows) this.add(row);
  }

  add(row: T): void {
    const key = this.keyOf(this.nameOf(row), this.scopeOf(row));
    const named = this.byKey.get(key);
    if (named) named.push({ name: this.nameOf(row), row });
    else this.byKey.set(key, [{ name: this.nameOf(row), row }]);
  }

  /** Every record of this name, spaces and case aside. */
  named(name: string, scope = ''): T[] {
    return (this.byKey.get(this.keyOf(name, scope)) ?? []).map((entry) => entry.row);
  }

  find(name: string, scope = ''): ImportTarget<T> {
    const named = this.byKey.get(this.keyOf(name, scope)) ?? [];
    const found = matchByName(named, name, { beyondCase: false });
    if (found.kind === 'one') return { kind: 'one', row: found.row.row };
    if (found.kind === 'none') return found;
    return { kind: 'many', rows: named.map((entry) => entry.row), identical: named.every((entry) => sameSpelling(entry.name, named[0].name)) };
  }

  /** The other record that holds the name a row gives the record it names by its reference; none while that name stays the record's own. */
  takenBy(name: string, own: T, scope = ''): T | undefined {
    if (sameSpelling(name, this.nameOf(own)) && scope === this.scopeOf(own)) return undefined;
    const keyOwn = (row: T) => (row as { id?: unknown }).id;
    return this.named(name, scope).find((row) => keyOwn(row) !== keyOwn(own));
  }

  private keyOf(name: string, scope: string): string {
    return `${scope}\u0000${foldKey(name)}`;
  }
}

/**
 * The names a file writes, with their lines: a second row of a name, spaces and case aside, repeats
 * the first one. Two rows that each name their own record (`own`: by its reference) may differ by
 * their spaces alone: the export of a workspace that holds both names reads back.
 */
export class FiledNames {
  private readonly byKey = new Map<string, Array<{ name: string; line: number; own: boolean }>>();

  /** The line of the earlier row this one repeats; undefined when there is none: the row is then noted. */
  repeats(name: string, line: number, own: boolean, scope = ''): number | undefined {
    const key = `${scope}\u0000${foldKey(name)}`;
    const filed = this.byKey.get(key) ?? [];
    const first = filed.find((other) => !(own && other.own) || sameSpelling(name, other.name));
    if (first) return first.line;
    this.byKey.set(key, [...filed, { name, line, own }]);
    return undefined;
  }

  /** Another row of this name, for a row that gives it to its record. */
  otherLine(name: string, line: number, scope = ''): number | undefined {
    return this.byKey.get(`${scope}\u0000${foldKey(name)}`)?.find((other) => other.line !== line)?.line;
  }
}

/** The whole records of `ids`, by id, read at once: those the rows of a file update. */
export async function recordsById<T extends ObjectLiteral & { id: string }>(repo: Repository<T>, ids: readonly string[]): Promise<Map<string, T>> {
  if (ids.length === 0) return new Map();
  const found = await repo.createQueryBuilder('r')
    .where('r.tenant_id = app_current_tenant() AND r.id = ANY(:ids)', { ids: [...new Set(ids)] })
    .getMany();
  return new Map(found.map((record) => [record.id, record]));
}

/** The refusal of a row whose name several records share: `CSV_UPDATE_TARGET_SHARED`, or its `_UNNUMBERED` form for records without a reference. */
export function isSharedTargetError(error: { code?: string }): boolean {
  return error.code === 'CSV_UPDATE_TARGET_SHARED' || error.code === 'CSV_UPDATE_TARGET_SHARED_UNNUMBERED';
}

/** The row error for a name several stored records share: it names them by their references and says what to do. */
export function sharedTargetError(line: number, column: string, value: string, refs: ReadonlyArray<string | null>): ImportReportError {
  const named = refs.filter((ref): ref is string => !!ref);
  if (named.length < refs.length) {
    return rowError(line, column, 'CSV_UPDATE_TARGET_SHARED_UNNUMBERED',
      `${refs.length} records are named "${value}", spaces and case aside. Rename the extra ones, then import again.`, { value, total: refs.length });
  }
  const names = named.slice(0, AMBIGUOUS_NAMES_SHOWN).join(', ');
  return rowError(line, column, 'CSV_UPDATE_TARGET_SHARED',
    `Several records are named "${value}", spaces and case aside: ${names}. Fill in the id or reference column to choose one, or rename the others.`, { value, names });
}

/** The warning of a row that updates a record whose name is written otherwise: in another case, or with other spaces. The stored name stays. */
export function matchedNameWarning(line: number, column: string, fileName: string, storedName: string): ImportReportError | null {
  if (sameSpelling(fileName, storedName)) return nameMatchedWarning(line, column, fileName, storedName);
  return {
    row: line, column, code: 'CSV_NAME_MATCHED_SPACES', params: { stored: storedName },
    message: `This row updates "${storedName}": the file writes its name with other spaces.`,
  };
}
