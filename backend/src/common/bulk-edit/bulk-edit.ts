import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { UUID_RE } from '../relations/relation-target';

/**
 * Changes in bulk from a list: one change applied to the rows the person chose, or to every row
 * of the list's filters less the rows unticked. The contract of the vulnerabilities' bulk state
 * (`vulnerabilities.service.ts`, `bulkState`), shared:
 * - the rows: `ids` (the chosen rows, taken as they are), or `all: true` with `filters` (the
 *   list's parameters) and `exclude_ids`;
 * - `dry_run: true` (a boolean, else a 400) counts without writing and returns `as_of`, the instant of the count; the write
 *   sends it back with `expected_rows`, the rows of the count (both required with `all`): rows that
 *   are more than counted refuse the write whole with a 409 `bulk_list_changed`;
 * - at most `BULK_MAX_ROWS` rows (400 `bulk_too_many`).
 *
 * `runBulkEdit` adds the write of a list whose rows are written one by one through the update of
 * one row (`BulkEditList`). Its dry run also returns `fingerprint`, which names the rows it reached
 * and the change it counted; the write sends it back (required with `all`) and refuses with the same
 * 409 as soon as the rows it reaches are no longer those of the count, a row swapped for another
 * included, or its change is not the one counted. Every row is written
 * in a savepoint of the request's transaction, the refusals of
 * a row counted under a stable code (the screen and Kad word them) and the row left as it is, any
 * other error failing the whole request. The dry run plays the same writes under a savepoint, then
 * rolls them back: its counts are the write's. Each list declares the fields it changes in bulk
 * (`BulkEditField`) and how a row takes them.
 */

/** At most this many rows in one change in bulk. */
export const BULK_MAX_ROWS = 5000;

/** The 400 of a change in bulk over `BULK_MAX_ROWS` rows; `rows`, the rows the filters reach. */
export function bulkTooMany(rows?: number): BadRequestException {
  return new BadRequestException({
    code: 'bulk_too_many',
    message: rows === undefined
      ? `At most ${BULK_MAX_ROWS} rows at once: narrow the filters.`
      : `These filters reach ${rows} rows, more than ${BULK_MAX_ROWS} at once: narrow them.`,
  });
}

/** The message of `bulkListChanged`: Kad's card words it in the person's language (`ai-write-texts.ts`). */
export const BULK_LIST_CHANGED_MESSAGE = 'The list changed since the count: count again.';

/** The 409 of a write that reaches more rows than its dry run counted: nothing is written. */
export function bulkListChanged(): ConflictException {
  return new ConflictException({ code: 'bulk_list_changed', message: BULK_LIST_CHANGED_MESSAGE });
}

export type BulkSelection = {
  all: boolean;
  /** The chosen rows, lower case, without repeats (empty with `all`). */
  ids: string[];
  /** The rows unticked from the filter (with `all` only). */
  excluded: string[];
  /** The list's parameters (with `all`). */
  filters: Record<string, unknown>;
};

/**
 * `dry_run`, when given, is a boolean: a text "true" read as anything but a count would write without
 * one. Checked by both parses, so a route refuses it at its first one, before it reads anything.
 */
function assertDryRunFlag(body: Record<string, unknown>): void {
  if (body.dry_run !== undefined && body.dry_run !== null && typeof body.dry_run !== 'boolean') {
    throw new BadRequestException('dry_run must be true or false.');
  }
}

/** The rows of a change in bulk: `ids`, or `all` with `filters` less `exclude_ids`. */
export function parseBulkSelection(body: Record<string, unknown>): BulkSelection {
  assertDryRunFlag(body);
  const all = body.all === true;
  const rowIds = (name: 'ids' | 'exclude_ids'): string[] => {
    const raw = body[name];
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) throw new BadRequestException(`${name} must be a list of row ids.`);
    const ids = Array.from(new Set(raw.map((v) => String(v ?? '').trim().toLowerCase())));
    if (ids.some((id) => !UUID_RE.test(id))) throw new BadRequestException(`${name} must be row ids.`);
    if (ids.length > BULK_MAX_ROWS) throw bulkTooMany();
    return ids;
  };
  const ids = rowIds('ids');
  const excluded = rowIds('exclude_ids');
  if (all && ids.length > 0) throw new BadRequestException('Send the chosen rows (ids) or every row of the filter (all: true), not both.');
  if (!all && excluded.length > 0) throw new BadRequestException('exclude_ids goes with all: true.');
  if (!all && ids.length === 0) throw new BadRequestException('Choose the rows (ids), or every row of the filter (all: true).');
  const filters = (body.filters && typeof body.filters === 'object' ? body.filters : {}) as Record<string, unknown>;
  return { all, ids, excluded, filters };
}

export type BulkConfirmation = {
  dryRun: boolean;
  /** The instant of the dry run, ISO; null when not sent. */
  asOf: string | null;
  /** The rows the dry run counted; null when not sent. */
  expectedRows: number | null;
  /** The `fingerprint` of the rows the dry run reached (`runBulkEdit`); null when not sent. */
  fingerprint: string | null;
};

/**
 * `dry_run`, and the `as_of`, `expected_rows` and `fingerprint` of the count the write confirms (the
 * first two required with `all`; `runBulkEdit` requires the third with `all`).
 */
export function parseBulkConfirmation(body: Record<string, unknown>, all: boolean): BulkConfirmation {
  assertDryRunFlag(body);
  const dryRun = body.dry_run === true;
  // Every one of the filter: only what the user confirmed, so the count's instant is required.
  if (all && !dryRun && (body.as_of === undefined || body.as_of === null)) {
    throw new BadRequestException('as_of is required with all: send the instant the dry run returned.');
  }
  // The rows the user confirmed (the dry run's `rows`): required with all, checked under the lock.
  let expectedRows: number | null = null;
  if (body.expected_rows !== undefined && body.expected_rows !== null) {
    expectedRows = Number(body.expected_rows);
    if (!Number.isSafeInteger(expectedRows) || expectedRows < 0) throw new BadRequestException('expected_rows must be the rows the dry run counted.');
  } else if (all && !dryRun) {
    throw new BadRequestException('expected_rows is required with all: send the rows the dry run counted.');
  }
  let asOf: string | null = null;
  if (body.as_of !== undefined && body.as_of !== null) {
    const date = new Date(String(body.as_of));
    if (Number.isNaN(date.getTime())) throw new BadRequestException('as_of must be the instant a dry run returned.');
    asOf = date.toISOString();
  }
  let fingerprint: string | null = null;
  if (body.fingerprint !== undefined && body.fingerprint !== null) {
    if (typeof body.fingerprint !== 'string' || !FINGERPRINT_RE.test(body.fingerprint)) {
      throw new BadRequestException('fingerprint must be the one the dry run returned.');
    }
    fingerprint = body.fingerprint;
  }
  return { dryRun, asOf, expectedRows, fingerprint };
}

const FINGERPRINT_RE = /^[0-9a-f]{64}$/;

/** A change as one value: its fields by name, a list of ids sorted, a map of ids by its keys. */
function canonicalChanges(changes: BulkChanges): string {
  return JSON.stringify(Object.keys(changes).sort().map((name) => {
    const value = changes[name];
    if (Array.isArray(value)) return [name, [...value].sort()];
    if (value && typeof value === 'object') return [name, Object.keys(value).sort().map((key) => [key, value[key]])];
    return [name, value];
  }));
}

/**
 * The rows a count reached and the change it counted, as one value: their ids, sorted, and the
 * change (`parseBulkChanges`'s, in a stable order), hashed. A count confirms one change only.
 * `rowChanges`, for a list whose change depends on the row (`BulkEditList.rowChange`): each row's
 * own change, keyed by its id, hashed after the rest; absent, the value is the one it always was.
 */
export function bulkFingerprint(ids: readonly string[], changes: BulkChanges, rowChanges?: ReadonlyMap<string, string>): string {
  const hash = createHash('sha256')
    .update([...ids].map((id) => id.toLowerCase()).sort().join(','))
    .update('\n')
    .update(canonicalChanges(changes));
  if (rowChanges) {
    const keyed = Array.from(rowChanges, ([id, change]) => [id.toLowerCase(), change] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    hash.update('\n').update(JSON.stringify(keyed));
  }
  return hash.digest('hex');
}

/**
 * A field a list changes in bulk: `id`, a row id of the tenant (the list's update of one row
 * resolves it); `enum`, one of `values`; `id_map`, an object from ids to ids (a dimension to its
 * value), each entry changed alone; `id_list`, a list of ids that replaces the row's (the people of
 * a role), without repeats. `optional`: null, or an empty list, (the field emptied) is a value; an
 * `id_map` entry may always be null, the row's update says whether its dimension may be emptied.
 */
export type BulkEditField = {
  name: string;
  value: 'id' | 'enum' | 'id_map' | 'id_list';
  values?: readonly string[];
  optional: boolean;
};

export type BulkChanges = Record<string, string | null | string[] | Record<string, string | null>>;

/** `changes`: at least one declared field, each value of its type; ids in lower case. */
export function parseBulkChanges(raw: unknown, fields: readonly BulkEditField[]): BulkChanges {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('changes must name at least one field.');
  const byName = new Map(fields.map((field) => [field.name, field]));
  const id = (value: unknown, name: string): string | null => {
    if (value === null) return null;
    const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!UUID_RE.test(text)) throw new BadRequestException(`${name} must be an id or null.`);
    return text;
  };
  const changes: BulkChanges = {};
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined) continue;
    const field = byName.get(name);
    if (!field) throw new BadRequestException(`${name} cannot be changed in bulk.`);
    if (value === null && field.value !== 'id_map') {
      if (!field.optional) throw new BadRequestException(`${name} cannot be emptied.`);
      changes[name] = null;
    } else if (field.value === 'id') {
      changes[name] = id(value, name);
    } else if (field.value === 'enum') {
      if (typeof value !== 'string' || !(field.values ?? []).includes(value)) {
        throw new BadRequestException(`${name} must be one of ${(field.values ?? []).join(', ')}${field.optional ? ' or null' : ''}.`);
      }
      changes[name] = value;
    } else if (field.value === 'id_list') {
      if (!Array.isArray(value)) throw new BadRequestException(`${name} must be a list of ids, or null.`);
      const list = Array.from(new Set(value.map((entry) => {
        if (entry === null) throw new BadRequestException(`${name} must be a list of ids, or null.`);
        return id(entry, name)!;
      })));
      if (list.length === 0 && !field.optional) throw new BadRequestException(`${name} cannot be emptied.`);
      changes[name] = list;
    } else {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException(`${name} must map ids to ids or null.`);
      const entries: Record<string, string | null> = {};
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (entry === undefined) continue;
        entries[id(key, name)!] = id(entry, name);
      }
      if (Object.keys(entries).length === 0) continue;
      changes[name] = entries;
    }
  }
  if (Object.keys(changes).length === 0) throw new BadRequestException('changes must name at least one field.');
  return changes;
}

/** The code of a chosen row that the person cannot read or that is gone: the same for both, so nothing leaks. */
export const BULK_REFUSAL_NOT_FOUND = 'not_found';

export type BulkEditOutcome = 'changed' | 'unchanged';

/**
 * A list that changes its rows in bulk. `reach` returns the rows the selection reaches that the
 * person can read, in the order they are written (the lock order of the list: by id); for chosen
 * rows, those it does not return are counted `not_found`. `apply` writes the changes on one row
 * through the list's update of one row (`unchanged` when the row already holds them: nothing
 * written). `refusal` gives the stable code of an error of `apply` that refuses this row, or null:
 * the whole request then fails with the error.
 */
export type BulkEditList<Row extends { id: string }> = {
  reach(selection: BulkSelection, asOf: string | null): Promise<Row[]>;
  apply(row: Row): Promise<BulkEditOutcome>;
  refusal(error: unknown, row: Row): string | null;
  /**
   * Optional, for a list whose change depends on the row (the alignment of budget lines on their
   * linked values, `budget-line-linked-align.ts`): what `apply` will write on this row, as a stable
   * text. The fingerprint then holds each row's change too, so a write whose rows would take another
   * change than the one counted is refused (409), as a change of the rows is.
   */
  rowChange?(row: Row): string;
  /**
   * Optional: the rows written that the list's data checks flag, read after the last write, in the
   * same transaction (the dry run's before it is rolled back, so the count is the write's). Only the
   * budget lines declare it (their "To check" column); a list without it answers no `to_check`,
   * nor does a count that fails or runs past its limit (`countToCheck`): it never fails the write.
   */
  toCheck?(changedIds: string[]): Promise<BulkToCheck>;
};

/** The rows written that are to check: how many, and how many fail each check (a row may fail several). */
export type BulkToCheck = { rows: number; checks: Record<string, number> };

/**
 * The answer: `rows`, the rows reached (`changes` or `changed`, plus `unchanged`, plus every refused
 * row); `refused`, the refused rows per code (a code with no row is absent). The dry run answers
 * `changes` and `as_of`, the write `changed`.
 */
export type BulkEditResult<Row extends { id: string } = { id: string }> = {
  dry_run: boolean;
  rows: number;
  changes?: number;
  changed?: number;
  unchanged: number;
  refused: Record<string, number>;
  as_of?: string;
  /** The dry run's: the rows it reached and the change it counted (`bulkFingerprint`), sent back by the write. */
  fingerprint?: string;
  /**
   * With `changedIds` only: the rows that would change (the dry run) or that changed (the write), in
   * the write order. Kad names them on its card; the routes of the screens never ask for them.
   */
  changed_ids?: string[];
  /**
   * With `changedRows` only: the same rows as `reach` read them, their values before the change
   * included (no query more). Kad lists them on its card, each with its value before.
   */
  changed_rows?: Row[];
  /** With a list that declares `toCheck` only: the rows that would change, or that changed, and are to check. */
  to_check?: BulkToCheck;
};

export type BulkEditOptions = {
  /** The answer also gives the ids of the rows that would change, or that changed (`changed_ids`). */
  changedIds?: boolean;
  /** The answer also gives those rows as `reach` read them (`changed_rows`). */
  changedRows?: boolean;
};

const DRY_RUN_SAVEPOINT = 'bulk_edit_dry_run';
const ROW_SAVEPOINT = 'bulk_edit_row';
const TO_CHECK_SAVEPOINT = 'bulk_edit_to_check';

/** The longest the optional count of the rows to check may take (`countToCheckWithin`); a spec shortens it. */
export const BULK_TO_CHECK_LIMITS = { statementTimeout: '5s' };

const logger = new Logger('BulkEdit');

/**
 * An optional count of the rows written that are to check (`count`), which never fails the write: in a
 * savepoint of its own, under a short statement timeout (the shorter of it and the transaction's),
 * the transaction's own put back after it (a `SET LOCAL` outlives the savepoint's release; a rollback
 * to the savepoint undoes it). On any error the write goes on without it, and a log line says so
 * (`what`: the write). The change in bulk, and the copy of budget columns (`budget-copy.ts`).
 */
export async function countToCheckWithin(
  manager: EntityManager,
  what: string,
  written: readonly string[],
  count: (ids: string[]) => Promise<BulkToCheck>,
): Promise<BulkToCheck | undefined> {
  const before: string = (await manager.query(`SELECT current_setting('statement_timeout') AS s`))[0]?.s ?? '0';
  await manager.query(`SAVEPOINT ${TO_CHECK_SAVEPOINT}`);
  try {
    await manager.query(
      // Each parameter is typed text where it first appears (a later `::interval` would type it so).
      `SELECT set_config('statement_timeout',
         CASE WHEN $1::text = '0' OR ($1::text)::interval > ($2::text)::interval THEN $2::text ELSE $1::text END, true)`,
      [before, BULK_TO_CHECK_LIMITS.statementTimeout],
    );
    const counted = await count([...written]);
    await manager.query(`SELECT set_config('statement_timeout', $1, true)`, [before]);
    await manager.query(`RELEASE SAVEPOINT ${TO_CHECK_SAVEPOINT}`);
    return counted;
  } catch (error) {
    await manager.query(`ROLLBACK TO SAVEPOINT ${TO_CHECK_SAVEPOINT}`);
    await manager.query(`RELEASE SAVEPOINT ${TO_CHECK_SAVEPOINT}`);
    logger.warn(`The count of the rows to check of ${what} (${written.length} rows) did not finish: answered without it (${(error as Error)?.message ?? error})`);
    return undefined;
  }
}

/**
 * Runs a change in bulk in the request's transaction (required: the dry run is rolled back to its
 * savepoint). The dry run takes `as_of` before it reaches the rows, and the list leaves out the rows
 * created after it, the dry run's as the write's. With `expected_rows`, rows reached beyond it
 * refuse the write whole (409); with `fingerprint` (required with `all`), so do rows reached that
 * are not those of the count, and `changes` that are not those it counted.
 */
export async function runBulkEdit<Row extends { id: string }>(
  manager: EntityManager,
  list: BulkEditList<Row>,
  selection: BulkSelection,
  confirmation: BulkConfirmation,
  changes: BulkChanges,
  options: BulkEditOptions = {},
): Promise<BulkEditResult<Row>> {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('A change in bulk runs in the request transaction.');
  if (selection.all && !confirmation.dryRun && confirmation.fingerprint === null) {
    throw new BadRequestException('fingerprint is required with all: send the fingerprint the dry run returned.');
  }
  const asOf = confirmation.dryRun
    ? new Date((await manager.query(`SELECT clock_timestamp() AS now`))[0].now).toISOString()
    : confirmation.asOf;
  // Rolled back after the count; on an error, the request's transaction rolls back with it.
  if (confirmation.dryRun) await manager.query(`SAVEPOINT ${DRY_RUN_SAVEPOINT}`);
  // The dry run reaches as the write will: a row created after `as_of` is out of both.
  const rows = await list.reach(selection, asOf);
  const notFound = selection.all ? 0 : selection.ids.length - rows.length;
  const reached = rows.length + notFound;
  if (reached > BULK_MAX_ROWS) throw bulkTooMany(reached);
  if (confirmation.expectedRows !== null && reached > confirmation.expectedRows) throw bulkListChanged();
  // As many rows as counted is not enough: the same rows (one entering the filter while another
  // leaves it is a change of the list, as is a row that left it), and the same change.
  const fingerprint = bulkFingerprint(
    rows.map((row) => row.id),
    changes,
    list.rowChange ? new Map(rows.map((row) => [row.id, list.rowChange!(row)])) : undefined,
  );
  if (confirmation.fingerprint !== null && confirmation.fingerprint !== fingerprint) throw bulkListChanged();
  const refused: Record<string, number> = notFound > 0 ? { [BULK_REFUSAL_NOT_FOUND]: notFound } : {};
  let changed = 0;
  let unchanged = 0;
  const changedIds: string[] = [];
  const changedRows: Row[] = [];
  const written: string[] = [];
  for (const row of rows) {
    await manager.query(`SAVEPOINT ${ROW_SAVEPOINT}`);
    let outcome: BulkEditOutcome;
    try {
      outcome = await list.apply(row);
    } catch (error) {
      await manager.query(`ROLLBACK TO SAVEPOINT ${ROW_SAVEPOINT}`);
      await manager.query(`RELEASE SAVEPOINT ${ROW_SAVEPOINT}`);
      const code = list.refusal(error, row);
      if (!code) throw error;
      refused[code] = (refused[code] ?? 0) + 1;
      continue;
    }
    await manager.query(`RELEASE SAVEPOINT ${ROW_SAVEPOINT}`);
    if (outcome === 'changed') {
      changed += 1;
      written.push(row.id);
      if (options.changedIds) changedIds.push(row.id);
      if (options.changedRows) changedRows.push(row);
    } else unchanged += 1;
  }
  // Before the dry run's rollback: the rows as the write leaves them.
  const toCheck = list.toCheck ? await countToCheckWithin(manager, 'a change in bulk', written, (ids) => list.toCheck!(ids)) : undefined;
  const listed = {
    ...(options.changedIds ? { changed_ids: changedIds } : {}),
    ...(options.changedRows ? { changed_rows: changedRows } : {}),
    ...(toCheck ? { to_check: toCheck } : {}),
  };
  if (confirmation.dryRun) {
    await manager.query(`ROLLBACK TO SAVEPOINT ${DRY_RUN_SAVEPOINT}`);
    await manager.query(`RELEASE SAVEPOINT ${DRY_RUN_SAVEPOINT}`);
    return {
      dry_run: true, rows: reached, changes: changed, unchanged, refused, as_of: asOf!, fingerprint, ...listed,
    };
  }
  return { dry_run: false, rows: reached, changed, unchanged, refused, ...listed };
}
