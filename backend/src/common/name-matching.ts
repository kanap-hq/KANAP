import { rowsWithKey } from './list-index';

/**
 * How an import finds an existing record by the name a file gives it (lots I1 and I3 of 26.11.9,
 * "match before create"). One rule for every import, the budget file's and the others:
 * - the same name, case aside: the same record;
 * - the same name once accents are set aside (`Societe X` for `Société X`): a match the server makes,
 *   listed so the person may undo it;
 * - a name in another of the four languages, for the lists the server translates: a match too.
 * Accents are set aside in JavaScript, never with SQL's `unaccent` (which also folds œ, ß and ø).
 * A run of inner spaces is one space at every step (`Acme  Corp` is the name `Acme Corp`), as the
 * catalogs fold it (`it-ops-settings/catalog-codes.ts`, `normalizeAlias`).
 */

/**
 * A name as the file and the list are compared: case and spaces aside (outer ones, runs, a
 * non-breaking space), and nothing else: `CO²` is not `CO2`. In SQL: `foldedNameSql`, `namedSql`.
 */
export function foldKey(value: string): string {
  return spacedKey(value).toLowerCase();
}

/** A value with its outer spaces trimmed and its inner runs folded to one, its case kept: the first step of `matchByName`. */
function spacedKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** A value set apart from its accents, the way exports often write capitals (`Elevee` for `Élevée`). */
export function accentFreeKey(value: string): string {
  return foldKey(value.normalize('NFKC')).normalize('NFD').replace(/\p{M}/gu, '');
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A name column as SQL writes the key `foldKey` gives: outer spaces trimmed, every run of inner
 * spaces one, lower case. For the import that compares a name in SQL instead of reading its list
 * (lot N2): such a query is bounded to the tenant and to the names of the file, and no index covers
 * the name, so folding costs it nothing, and a stored name written with a run of spaces comes back
 * to meet the cell. `column` is a column name, never an expression; `alias` qualifies it (`a`).
 */
export function foldedNameSql(column: string, alias?: string): string {
  if (!IDENTIFIER.test(column) || (alias !== undefined && !IDENTIFIER.test(alias))) throw new Error(`Unsafe name column: ${column}`);
  const whole = alias === undefined ? column : `${alias}.${column}`;
  return foldSql(whole);
}

/** The spaces of JavaScript's `\s`, spelled out: PostgreSQL's `\s` leaves the non-breaking ones. */
const SPACES = '[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+';
const foldSql = (text: string) => `btrim(regexp_replace(lower(${text}), '${SPACES}', ' ', 'g'))`;

/** The rows whose name (`foldedNameSql`) is one of the texts of the `param` array (`$2`), both folded by SQL. */
export function namedSql(column: string, param: string, alias?: string): string {
  if (!/^[$:]\w+$/.test(param)) throw new Error(`Unsafe parameter: ${param}`);
  return `${foldedNameSql(column, alias)} IN (SELECT ${foldSql('asked')} FROM unnest(CAST(${param} AS text[])) AS asked)`;
}

/** Of the records of one name (`foldKey`), those written exactly as `cell`, outer spaces aside; all of them when none is. */
export function exactFirst<T>(rows: readonly T[], cell: string, nameOf: (row: T) => string): readonly T[] {
  const text = cell.trim();
  const exact = rows.filter((row) => nameOf(row).trim() === text);
  return exact.length > 0 ? exact : rows;
}

export type MatchHow = 'exact' | 'case' | 'accents' | 'translation';

/** The words of a text, as pg_trgm cuts them: runs of letters and digits, lower case and accents aside. */
export function nameWords(value: string): string[] {
  return accentFreeKey(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** The trigrams of a text, as pg_trgm takes them: per word, lower case and accents aside, padded with two spaces before and one after. */
export function trigrams(value: string): Set<string> {
  const grams = new Set<string>();
  for (const word of nameWords(value)) {
    const padded = `  ${word} `;
    for (let index = 0; index + 3 <= padded.length; index += 1) grams.add(padded.slice(index, index + 3));
  }
  return grams;
}

/** pg_trgm's similarity of two texts: shared trigrams over all trigrams, 0 to 1 (lot I2 of 26.11.9; common since lot I3). */
export function similarity(a: string, b: string): number {
  return trigramSimilarity(trigrams(a), trigrams(b));
}

/** `similarity` of two texts' trigrams (`trigrams`), for a caller that compares one text with many: each text's trigrams taken once. */
export function trigramSimilarity(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return shared / (left.size + right.size - shared);
}

type Named = { name: string };
const writtenName = (row: Named) => row.name.trim();
const foldedName = (row: Named) => foldKey(row.name);
const accentFreeName = (row: Named) => accentFreeKey(row.name);

/** The rows whose name is `cell` case aside (`foldKey`), or accents aside too (`accentFreeKey`), in the order of the list. */
export function rowsNamed<T extends Named>(rows: readonly T[], cell: string, how: 'case' | 'accents' = 'case'): readonly T[] {
  return how === 'case' ? rowsWithKey(rows, foldedName, foldKey(cell)) : rowsWithKey(rows, accentFreeName, accentFreeKey(cell));
}

/** The rows `cell` designates: those written exactly so, outer spaces aside, whatever their variants; else those of its name, case and spaces aside. Several: none is chosen. */
export function rowsDesignated<T extends Named>(rows: readonly T[], cell: string): readonly T[] {
  const exact = rowsWithKey(rows, writtenName, cell.trim());
  return exact.length > 0 ? exact : rowsNamed(rows, cell);
}

export type NameMatch<T> = { kind: 'none' } | { kind: 'many' } | { kind: 'one'; row: T; how: MatchHow };

/**
 * The row of `rows` whose name is `cell`: written exactly so, then case and spaces aside (`foldKey`),
 * then accents aside (`accents`), then, for a dimension the server translates, by the value's name in
 * another language (`translate`). Several rows at the first step that finds any: `many`. `how` is
 * `exact` for a name that differs by its spaces alone, `case` otherwise.
 */
export function matchByName<T extends { name: string }>(
  rows: readonly T[],
  cell: string,
  options: { beyondCase: boolean; translate?: (cell: string, rows: readonly T[]) => T[] } = { beyondCase: true },
): NameMatch<T> {
  const text = cell.trim();
  const pick = (found: readonly T[], how: MatchHow): NameMatch<T> | null => {
    if (found.length === 1) return { kind: 'one', row: found[0], how };
    return found.length > 1 ? { kind: 'many' } : null;
  };
  const same = rowsDesignated(rows, text);
  const named = pick(same, same.some((row) => spacedKey(row.name) === spacedKey(text)) ? 'exact' : 'case');
  if (named) return named;
  if (!options.beyondCase) return { kind: 'none' };
  const accents = pick(rowsNamed(rows, text, 'accents'), 'accents');
  if (accents) return accents;
  if (options.translate) {
    const translated = pick(options.translate(text, rows), 'translation');
    if (translated) return translated;
  }
  return { kind: 'none' };
}

/** Lines of the file a match names: the first ones. */
export const MATCH_LINE_LIMIT = 20;
/** Entries of a list of matches. */
export const MATCH_LIST_LIMIT = 200;

/**
 * A value of the file matched to an existing record beyond case: listed, and the person may undo it.
 * The budget file's matching and the other imports' result (`CsvImportResult.matches`) share it.
 */
export interface ImportNameMatch {
  /** The file column (`supplier_name`, `analytics:<code>`, `company_name`...). */
  column: string;
  /** The dimension's name for an `analytics:` column of the budget file; null otherwise. */
  name: string | null;
  /** The value as the file writes it. */
  value: string;
  /** The name of the existing record it stands for. */
  target: string;
  /**
   * The code of the fixed list's entry it stands for, when `target` is that entry's name (the servers'
   * type, D31 of 26.11.9): the file built for the screen's import writes it, as the rows the column reads.
   */
  code?: string;
  /** The record's business reference (`SUP-3`) when its family has one; null otherwise. Absent in the budget file. */
  ref?: string | null;
  /**
   * `server`: the check found it (accents, another language); `model`: Kad proposed it and the check found the record;
   * `editor`: an application's publisher names the supplier of a row that gives none (lot I3 of 26.11.9, T-I3k).
   */
  origin: 'server' | 'model' | 'editor';
  /**
   * `version`: a version label found by a prefix rule (`22.04` for `22.04 LTS`, `technologies/version-label-match.ts`);
   * `editor`: the publisher's name found the supplier (origin `editor`).
   */
  reason: 'accents' | 'translation' | 'model' | 'version' | 'editor';
  /** The lines of the file the value is on (the first ones), and how many there are. */
  lines: number[];
  count: number;
  /** Whether the person may undo it (the server takes the undone value back as an unknown one). */
  undoable: boolean;
}

/**
 * Notes a match on `line`: one entry per column, value and target, with its lines (the first ones)
 * and their count. The result lists the first `MATCH_LIST_LIMIT` entries and gives their total.
 */
export function noteNameMatch(
  matches: Map<string, ImportNameMatch>,
  entry: Omit<ImportNameMatch, 'lines' | 'count'>,
  line: number,
): void {
  const key = JSON.stringify([entry.column, entry.name, foldKey(entry.value), entry.target, entry.ref ?? null]);
  const found = matches.get(key);
  if (found) {
    found.count += 1;
    if (found.lines.length < MATCH_LINE_LIMIT && !found.lines.includes(line)) found.lines.push(line);
    return;
  }
  matches.set(key, { ...entry, lines: [line], count: 1 });
}

/** The records a refusal for a name of several records names: the first ones. */
export const AMBIGUOUS_NAMES_SHOWN = 5;

/** The values undone in each column, folded: read once per list. */
const UNDONE_KEYS = new WeakMap<object, Map<string, Set<string>>>();

/** Whether the person undid the match of `value` in `column` (an import's `unmatched`): then it is found case aside only. */
export function undoneMatch(
  unmatched: ReadonlyArray<{ column: string; value: string }> | null | undefined,
  column: string,
  value: string,
): boolean {
  if (!unmatched || unmatched.length === 0) return false;
  let undone = UNDONE_KEYS.get(unmatched);
  if (!undone) {
    undone = new Map();
    for (const item of unmatched) undone.set(item.column, (undone.get(item.column) ?? new Set()).add(foldKey(item.value)));
    UNDONE_KEYS.set(unmatched, undone);
  }
  return undone.get(column)?.has(foldKey(value)) === true;
}

/** What a name of a file finds in a list an import reads itself: nothing, several records (named), or one. */
export type RecordNameLookup<T> =
  | { kind: 'none' }
  | { kind: 'many'; level: 'case' | 'accents'; names: string[] }
  | { kind: 'one'; row: T; how: MatchHow };

/**
 * The record of `rows` a name of a file finds, for the imports that read their own lists (contracts,
 * cost centers, business processes, a task's related object and phase), by `matchByName`'s steps: the
 * record written exactly as the cell, else the only one of that name. Two records of the very same
 * name are several (T-I3a), as two records whose names differ only by their case or spaces are.
 * Several records at a step: `many`, named by `label` (a reference, else the name), the first
 * `AMBIGUOUS_NAMES_SHOWN`.
 */
export function findRecordByName<T extends { name: string }>(
  rows: readonly T[],
  cell: string,
  options: { beyondCase: boolean; label?: (row: T) => string | null | undefined },
): RecordNameLookup<T> {
  const found = matchByName(rows, cell, { beyondCase: options.beyondCase });
  if (found.kind !== 'many') return found;
  const sameCase = rowsDesignated(rows, cell);
  const level = sameCase.length > 1 ? 'case' : 'accents';
  const among = level === 'case' ? sameCase : rowsNamed(rows, cell, 'accents');
  return {
    kind: 'many',
    level,
    names: among.slice(0, AMBIGUOUS_NAMES_SHOWN).map((row) => options.label?.(row) || row.name.trim()),
  };
}

/**
 * The matches of a result: every one of Kad's proposals (as many as the request carries: the file
 * prepared from Kad's card writes each of them), then the first `MATCH_LIST_LIMIT` the server made.
 */
export function listedMatchEntries<T extends { origin: 'server' | 'model' | 'editor' }>(all: readonly T[]): T[] {
  let made = 0;
  return all.filter((entry) => entry.origin === 'model' || (made += 1) <= MATCH_LIST_LIMIT);
}

/** The matches an import found, for its result (`listedMatchEntries`) and their total; nothing when none. */
export function listedMatches(matches: ReadonlyMap<string, ImportNameMatch> | undefined): { matches?: ImportNameMatch[]; matchesTotal?: number } {
  const all = [...(matches?.values() ?? [])];
  return all.length > 0 ? { matches: listedMatchEntries(all), matchesTotal: all.length } : {};
}

/**
 * Kad's proposals for an import (lot I3 of 26.11.9, second pass), by file column: a value of the file
 * and the name of the existing record it stands for. The file keeps the person's value; the import
 * accepts a proposal only when that record exists (its name exactly, or case aside) in a family the
 * person reads, and lists it (`origin: 'model'`); otherwise it lists the refusal and the value follows
 * its own rule.
 */
export type ImportProposals = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** A proposal of Kad the import did not accept. */
export interface ImportRefusedProposal {
  column: string;
  /** The dimension's name for an `analytics:` column of the budget file; null otherwise. */
  name: string | null;
  /** The value as the file writes it. */
  value: string;
  /**
   * The name Kad proposed (`missing`), or the record's own name (`disabled`, the budget file only).
   * A family the person does not read is refused as missing: nothing of its list is named.
   */
  target: string;
  /**
   * `missing`: no such record the person reads; `disabled`: the record is disabled (the budget file);
   * `shared`: several records have that name (two streams of two categories), so it names none.
   */
  reason: 'missing' | 'disabled' | 'shared';
  lines: number[];
  count: number;
}

/** The first proposal of each folded value of a column that names another value: read once per column. */
const PROPOSED_NAMES = new WeakMap<object, Map<string, string>>();

/** Kad's proposal for `value` in `column`: none when it names the value itself, case aside (no proposal to check). */
export function proposalFor(proposals: ImportProposals | null | undefined, column: string, value: string): string | undefined {
  const byValue = proposals?.[column];
  if (!byValue) return undefined;
  let targets = PROPOSED_NAMES.get(byValue);
  if (!targets) {
    targets = new Map();
    for (const [from, to] of Object.entries(byValue)) {
      const key = foldKey(from);
      const target = String(to ?? '').trim();
      if (!targets.has(key) && target !== '' && foldKey(target) !== key) targets.set(key, target);
    }
    PROPOSED_NAMES.set(byValue, targets);
  }
  return targets.get(foldKey(value));
}

/** Notes a refused proposal on `line`: one entry per column and value, with its lines (the first ones) and their count. */
export function noteRefusedProposal(
  refused: Map<string, ImportRefusedProposal>,
  entry: Omit<ImportRefusedProposal, 'lines' | 'count'>,
  line: number,
): void {
  const key = JSON.stringify([entry.column, entry.name, foldKey(entry.value)]);
  const found = refused.get(key) ?? { ...entry, lines: [], count: 0 };
  found.count += 1;
  if (found.lines.length < MATCH_LINE_LIMIT && !found.lines.includes(line)) found.lines.push(line);
  refused.set(key, found);
}

/** The proposals an import refused, for its result: all of them (as many as the request carries) and their total; nothing when none. */
export function listedRefusedProposals(refused: ReadonlyMap<string, ImportRefusedProposal> | undefined): {
  refusedProposals?: ImportRefusedProposal[];
  refusedProposalsTotal?: number;
} {
  const all = [...(refused?.values() ?? [])];
  return all.length > 0 ? { refusedProposals: all, refusedProposalsTotal: all.length } : {};
}

/** The matches and refused proposals of an import that reads its own lists. */
export interface ImportMatchState {
  matches: Map<string, ImportNameMatch>;
  refused: Map<string, ImportRefusedProposal>;
}

type ProposalArgs<T> = {
  proposals: ImportProposals | null | undefined;
  unmatched: ReadonlyArray<{ column: string; value: string }> | null | undefined;
  column: string;
  value: string;
  line: number;
  rows: readonly T[];
  reads: boolean;
  ref?: (row: T) => string | null;
  /** How a refusal names a record of several (`ref` when absent). */
  label?: (row: T) => string | null;
};

/**
 * Kad's proposal for a value of the file, for the imports that read their own lists (contracts, cost
 * centers, business processes, a task's related object, the links of the technologies): the record of
 * `rows` it names, exactly or case aside (`findRecordByName`), when the person reads the family
 * (`reads`) and has not undone the match; then listed as a match of origin `model`. A name of several
 * records: `many`, named by `label` (else `ref`), for the row's refusal
 * (`CSV_NAME_AMBIGUOUS_AMONG`), as a name written so. Refused (listed as missing, under Kad's own
 * words) otherwise. Undefined when there is no proposal to take, when it names the record the value
 * finds by itself (exactly, case or accents aside), or when it was refused: the value then follows its
 * own rule.
 */
export function proposedRecord<T extends { name: string }>(
  state: ImportMatchState,
  args: ProposalArgs<T>,
): { kind: 'one'; row: T } | { kind: 'many'; names: string[] } | undefined {
  const proposal = proposalFor(args.proposals, args.column, args.value);
  if (proposal === undefined || undoneMatch(args.unmatched, args.column, args.value)) return undefined;
  const found = args.reads
    ? findRecordByName(args.rows, proposal, { beyondCase: false, label: args.label ?? args.ref })
    : null;
  if (found?.kind === 'one') {
    // The server's own match first (lot I6b of 26.12.1): Kad naming the record the value finds alone
    // is no proposal to list, taken or refused; the value follows its own rule, which finds it.
    const own = findRecordByName(args.rows, args.value, { beyondCase: true });
    if (own.kind === 'one' && own.row === found.row) return undefined;
    noteNameMatch(state.matches, {
      column: args.column, name: null, value: args.value.trim(), target: found.row.name.trim(), ref: args.ref?.(found.row) ?? null,
      origin: 'model', reason: 'model', undoable: true,
    }, args.line);
    return { kind: 'one', row: found.row };
  }
  if (found?.kind === 'many') return { kind: 'many', names: found.names };
  noteRefusedProposal(state.refused, { column: args.column, name: null, value: args.value.trim(), target: proposal, reason: 'missing' }, args.line);
  return undefined;
}

/**
 * `proposedRecord` for an import that refuses a proposal naming several records (`shared`) and lets the
 * value follow its own rule: the record taken, else undefined.
 */
export function takeProposal<T extends { name: string }>(state: ImportMatchState, args: ProposalArgs<T>): T | undefined {
  const taken = proposedRecord(state, args);
  if (taken?.kind === 'one') return taken.row;
  if (taken?.kind === 'many') {
    noteRefusedProposal(state.refused, { column: args.column, name: null, value: args.value.trim(), target: String(proposalFor(args.proposals, args.column, args.value)), reason: 'shared' }, args.line);
  }
  return undefined;
}
