import type { ObjectLiteral, Repository } from 'typeorm';
import { rowError, nameMatchedWarning, type ImportReportError } from './csv-sheet/master-data';
import { AMBIGUOUS_NAMES_SHOWN, exactFirst, foldKey } from './name-matching';

/**
 * The stored record a row of an import updates, found by its name, the same rule in every import: the
 * record written exactly as in the file, whatever its variants; else the only one of that name, case
 * and spaces aside (`foldKey`: `Acme  Corp` updates `Acme Corp` and never creates a second one).
 * Several, identical or variants: the row is refused, never given one of them.
 */

/**
 * Serializes the loads of a family (`table`) in the workspace until the end of the transaction, taken
 * before the load reads anything: a second load of the same new records finds those of the first one.
 */
export async function lockImport(manager: { query: (sql: string, params?: unknown[]) => Promise<any> }, table: string): Promise<void> {
  await manager.query(`SELECT pg_advisory_xact_lock(hashtext('imports:' || $1 || ':' || app_current_tenant()::text))`, [table]);
}

/** Two spellings of a name the unique indexes take for one: case and outer spaces aside, inner spaces kept. */
export function sameSpelling(a: unknown, b: unknown): boolean {
  const spelling = (value: unknown) => String(value ?? '').trim().toLowerCase();
  return spelling(a) === spelling(b);
}

export type ImportTarget<T> =
  | { kind: 'none' }
  /** `exact`: the file writes the record's very name. */
  | { kind: 'one'; row: T; exact: boolean }
  | { kind: 'many'; rows: T[] };

/** The stored records an import may update, by name, within a scope (`scopeOf`: the company of a department). Indexed once. */
export class ImportTargets<T> {
  private readonly byKey = new Map<string, T[]>();
  /** What each spelling found: a file may write the name of many records on many rows. */
  private readonly found = new Map<string, ImportTarget<T>>();

  constructor(rows: Iterable<T>, private readonly nameOf: (row: T) => string, private readonly scopeOf: (row: T) => string = () => '') {
    for (const row of rows) {
      const key = this.keyOf(nameOf(row), this.scopeOf(row));
      const named = this.byKey.get(key);
      if (named) named.push(row);
      else this.byKey.set(key, [row]);
    }
  }

  /** Every record of this name, spaces and case aside. */
  named(name: string, scope = ''): readonly T[] {
    return this.byKey.get(this.keyOf(name, scope)) ?? [];
  }

  find(name: string, scope = ''): ImportTarget<T> {
    const spelling = `${scope}\u0000${name}`;
    const known = this.found.get(spelling);
    if (known) return known;
    const rows = exactFirst(this.named(name, scope), name, this.nameOf);
    const target: ImportTarget<T> = rows.length === 0 ? { kind: 'none' }
      : rows.length > 1 ? { kind: 'many', rows: [...rows] }
        : { kind: 'one', row: rows[0], exact: this.nameOf(rows[0]).trim() === name.trim() };
    this.found.set(spelling, target);
    return target;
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
 * the first one. Two rows that each name their own record do not (`own`: its id, for a row that writes
 * its very name, or names it by its reference and leaves its name): the export of a workspace that
 * holds both names reads back.
 */
export class FiledNames {
  /** By name: its first row, then the row of each record that has it. A first row without a record stands alone. */
  private readonly byKey = new Map<string, { line: number; alone: boolean; lines: number[]; byOwn: Map<string, number> }>();

  /** The line of the earlier row this one repeats; undefined when there is none: the row is then noted. */
  repeats(name: string, line: number, own: string | null, scope = ''): number | undefined {
    const key = `${scope}\u0000${foldKey(name)}`;
    const filed = this.byKey.get(key);
    if (!filed) {
      this.byKey.set(key, { line, alone: !own, lines: [line], byOwn: new Map(own ? [[own, line]] : []) });
      return undefined;
    }
    if (!own || filed.alone) return filed.line;
    const same = filed.byOwn.get(own);
    if (same === undefined) {
      filed.byOwn.set(own, line);
      filed.lines.push(line);
    }
    return same;
  }

  /** Another row of this name, for a row that gives it to its record. */
  otherLine(name: string, line: number, scope = ''): number | undefined {
    const filed = this.byKey.get(`${scope}\u0000${foldKey(name)}`);
    return filed && (filed.line !== line ? filed.line : filed.lines[1]);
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

/** The row error for a name several stored records share: it names them by their references and the column this import reads to choose one (`chosenBy`). */
export function sharedTargetError(line: number, column: string, value: string, refs: ReadonlyArray<string | null>, chosenBy?: 'id' | 'reference'): ImportReportError {
  const named = refs.filter((ref): ref is string => !!ref);
  if (!chosenBy || named.length < refs.length) {
    return rowError(line, column, 'CSV_UPDATE_TARGET_SHARED_UNNUMBERED',
      `${refs.length} records are named "${value}", spaces and case aside. Rename the extra ones, then import again.`, { value, total: refs.length });
  }
  const names = named.slice(0, AMBIGUOUS_NAMES_SHOWN).join(', ');
  return rowError(line, column, 'CSV_UPDATE_TARGET_SHARED',
    `Several records are named "${value}", spaces and case aside: ${names}. Fill in the ${chosenBy} column as the export writes it to choose one, or rename the others.`, { value, names, columns: chosenBy });
}

/** The warning of a row that names a record written otherwise: in another case, with other spaces, or both. The stored name stays, whether the row changes the record or not. */
export function matchedNameWarning(line: number, column: string, fileName: string, storedName: string): ImportReportError | null {
  if (sameSpelling(fileName, storedName)) return nameMatchedWarning(line, column, fileName, storedName);
  const spaced = (name: string) => name.trim().replace(/\s+/g, ' ');
  const sameCase = spaced(fileName) === spaced(storedName);
  return {
    row: line, column, code: sameCase ? 'CSV_NAME_MATCHED_SPACES' : 'CSV_NAME_MATCHED_SPACES_CASE', params: { stored: storedName },
    message: `The row matches "${storedName}", which keeps its name: the file writes it with other spaces${sameCase ? '' : ' and in another case'}.`,
  };
}
