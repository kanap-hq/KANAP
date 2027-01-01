import { AccountsByAddress } from '../users/account-address';
import { refuseWrongDateOrder, TASK_DATES } from '../common/date-order';
import {
  ArrayStrategy,
  CsvEntityConfig,
  CsvFieldDefinition,
  CsvExportContext,
  CsvFieldType,
  CsvImportContext,
  CsvImportRow,
  importCell,
  noteChange,
  noteCleared,
  numberedColumns,
  removedEntries,
} from '../common/csv';
import { allocateItemNumbers } from '../common/item-number.service';
import { richTextCell } from '../common/csv/rich-text-cell';
import { sameStoredValue, sameStoredValues } from '../common/csv-sheet/unchanged';
import { incidentViewerForSql, incidentVisibilitySql, taskIncidentVisibilitySql, type IncidentViewer } from '../incidents/incident-visibility';
import { contractReference, contractReferenceNumber } from '../contracts/contract-reference';
import type { CsvLanguage } from '../common/csv-sheet';
import type { CsvCallerAccess, CsvImportParams } from '../common/csv';
import { hasLevel } from '../common/relations/relations-access';
import { rowsWithKey } from '../common/list-index';
import { findRecordByName, foldKey, namedSql, noteNameMatch, noteRefusedProposal, proposalFor, rowsDesignated, takeProposal, undoneMatch, type MatchHow } from '../common/name-matching';
import { budgetLineReference } from '../spend/budget-nature';
import { numberedReference } from '../common/csv-sheet/master-data';
import { shownTaskClassification } from './task-shown-classification';

/** The label of a contract outside the person's access, as the tasks list writes it (`ops:contracts.outsideYourAccess`). */
export const CONTRACT_OUTSIDE_ACCESS: Record<CsvLanguage, string> = {
  en: 'Contract outside your access',
  fr: 'Contrat hors de votre accès',
  de: 'Vertrag außerhalb Ihres Zugriffs',
  es: 'Contrato fuera de su acceso',
};

export const TASK_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Status label to code mapping
const statusLookup = new Map<string, string>([
  // Codes map to themselves
  ['open', 'open'],
  ['in_progress', 'in_progress'],
  ['pending', 'pending'],
  ['in_testing', 'in_testing'],
  ['done', 'done'],
  ['cancelled', 'cancelled'],
  // Common labels
  ['in progress', 'in_progress'],
  ['active', 'in_progress'],
  ['working', 'in_progress'],
  ['in testing', 'in_testing'],
  ['testing', 'in_testing'],
  ['completed', 'done'],
  ['complete', 'done'],
  ['finished', 'done'],
  ['closed', 'done'],
  ['canceled', 'cancelled'],
  ['cancelled', 'cancelled'],
]);

// Priority level label to code mapping
const priorityLookup = new Map<string, string>([
  // Codes map to themselves
  ['blocker', 'blocker'],
  ['high', 'high'],
  ['normal', 'normal'],
  ['low', 'low'],
  ['optional', 'optional'],
  // Common labels
  ['critical', 'blocker'],
  ['urgent', 'blocker'],
  ['medium', 'normal'],
  ['default', 'normal'],
  ['nice to have', 'optional'],
  ['nice-to-have', 'optional'],
]);

// Related object type label to code mapping
const objectTypeLookup = new Map<string, string>([
  // Codes map to themselves
  ['spend_item', 'spend_item'],
  ['contract', 'contract'],
  ['project', 'project'],
  ['incident', 'incident'],
  // Common labels
  ['spend item', 'spend_item'],
  ['spend', 'spend_item'],
]);

/**
 * Status, priority and related object type accept a code or a common label. The label reads the way
 * the common rule of the imports folds a name (`foldKey`, lot N2): outer spaces trimmed, a run of
 * inner spaces one, lower case, so `Spend  item` is the label `Spend item`. The three tables are read
 * the same way wherever the file's cell reaches them (`objectTypeOf`, `keepObjectsOutsideAccess`).
 */
function normalizeTaskCodes(entity: any): void {
  for (const [key, lookup] of [['status', statusLookup], ['priority_level', priorityLookup], ['related_object_type', objectTypeLookup]] as const) {
    if (!entity[key]) continue;
    const resolved = lookup.get(foldKey(String(entity[key])));
    if (resolved) entity[key] = resolved;
  }
}

/** The code of a related object type cell, or the cell folded when no label of the table holds it. */
function objectTypeOf(value: unknown): string {
  const key = foldKey(String(value ?? ''));
  return objectTypeLookup.get(key) ?? key;
}

/** The addresses a row's numbered email columns give, in order, in every one the file holds (a `-` among them adds nothing). */
function csvEmails(raw: Record<string, string>, prefix: string): string[] {
  return numberedColumns(raw, prefix).flatMap((column) => {
    const cell = importCell(raw, column);
    return cell.kind === 'value' ? [cell.text] : [];
  });
}

/** Whether a row's numbered email columns clear the list: a `-`, and no address. */
function clearsPeople(raw: Record<string, string>, prefix: string): boolean {
  return csvEmails(raw, prefix).length === 0 && numberedColumns(raw, prefix).some((column) => importCell(raw, column).kind === 'clear');
}

/** A cell's text, by the clearing rule: '' for a blank cell, a `-` or a column the file leaves out. */
function cellText(row: CsvImportRow, column: string): string {
  const cell = importCell(row.raw, column);
  return cell.kind === 'value' ? cell.text : '';
}

/** The columns of a task's related object: `-` on them makes the task standalone (`detachTasks`). */
const RELATED_OBJECT_COLUMNS = ['related_object_type', 'related_object_id', 'related_object_name'] as const;

/**
 * `-` on the related object of a stored task makes it standalone, as "Make standalone" on the screen
 * (`PATCH /tasks/:id/move`): its type and id are cleared, its phase goes with them
 * (`followTaskObjects`), its classification stays. The shared import clears and counts a `-` cell of
 * the type or the id; a stored type or id no `-` cell names (a blank cell, or no column) is counted
 * here. A `-` beside an object column that holds a value is a row error naming both columns
 * (`CSV_TASK_DETACH_CONFLICT`). A standalone task is left as it is; a new task reads `-` as blank; a
 * matched row an insert-only import skips is not checked. The import is reserved to people with access
 * to all data, on the screen as by Kad: every task is one they may modify.
 */
function detachTasks(rows: CsvImportRow[], operation: string): void {
  for (const row of rows) {
    if (row.isInsert || skippedByOperation(row, operation)) continue;
    const cells = RELATED_OBJECT_COLUMNS.map((column) => ({ column, cell: importCell(row.raw, column) }));
    const dash = cells.find(({ cell }) => cell.kind === 'clear');
    if (!dash) continue;
    const named = cells.find(({ cell }) => cell.kind === 'value');
    if (named) {
      row.errors.push({
        row: row.rowNumber,
        column: dash.column,
        message: `"-" in ${dash.column} makes the task standalone, while ${named.column} names its object.`,
        code: 'CSV_TASK_DETACH_CONFLICT',
        params: { column: dash.column, other: named.column },
      });
      continue;
    }
    for (const key of ['related_object_type', 'related_object_id'] as const) {
      if (importCell(row.raw, key).kind !== 'clear' && row.existingEntity?.[key] != null) noteCleared(row, 1);
      row.parsed[key] = null;
    }
    delete row.parsed._related_object_name;
  }
}

/** The numbered e-mail columns of a task's people lists, and the stored list each one writes. */
const PEOPLE_LISTS = [{ prefix: 'viewer_email', key: 'viewer_ids' }, { prefix: 'owner_email', key: 'owner_ids' }] as const;

/** The e-mails of a task's stored list of people, in order ('' for a person the export did not load). */
function peopleEmails(ids: unknown, context: CsvExportContext): string[] {
  if (!Array.isArray(ids)) return [];
  const lookup = context.resolverCache.get('users');
  const emailById = new Map<string, string>();
  for (const [, user] of lookup?.entries() ?? []) emailById.set(user.id, user._originalLookupValue ?? '');
  return ids.map((id) => (id ? emailById.get(id) ?? '' : ''));
}

const hasColumns = (raw: Record<string, string>, prefix: string) => numberedColumns(raw, prefix).length > 0;

/**
 * The classification a task of a project takes from its project when it has none of its own: the
 * task list shows it (`TasksService.listAllTasks`), and so does the export. The project's stream
 * goes only with the project's category (`task-shown-classification.ts`).
 */
export const TASK_INHERITED_CLASSIFICATION = ['source_id', 'category_id', 'stream_id', 'company_id'] as const;

type ProjectClassification = Record<(typeof TASK_INHERITED_CLASSIFICATION)[number], string | null>;

/** The classification of the projects named, by lower-case id; ids that are not uuids are left out. */
export async function taskProjectClassifications(
  manager: { query: (sql: string, params: unknown[]) => Promise<any> },
  tenantId: string,
  projectIds: string[],
): Promise<Map<string, ProjectClassification>> {
  const ids = [...new Set(projectIds.map((id) => String(id).trim().toLowerCase()).filter((id) => TASK_UUID_RE.test(id)))];
  if (ids.length === 0) return new Map();
  const rows: Array<ProjectClassification & { id: string }> = await manager.query(
    `SELECT id::text AS id, source_id::text AS source_id, category_id::text AS category_id,
            stream_id::text AS stream_id, company_id::text AS company_id
       FROM portfolio_projects
      WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * The tables a task's related object is named in (a `spend_item`: a budget line of either nature,
 * `spend/budget-nature.ts`). `module` and `ref`: a family named by its name, found accents aside
 * for a person who reads that module (lot I3 of 26.11.9), and its business reference. `reader`: the
 * module a person reads to have Kad's proposal for the type taken, when it is not `module`: an
 * incident is named by its reference (`INC-n`), which keeps its reading, so Kad's `INC-n` is judged
 * as the cell would be, for a reader of the incidents (T-I3i).
 */
const RELATED_OBJECT_TABLES: Record<string, { table: string; nameColumn: string; module?: string; reader?: string; ref?: (itemNumber: unknown) => string | null }> = {
  project: { table: 'portfolio_projects', nameColumn: 'name', module: 'portfolio_projects', ref: (n) => (n == null ? null : `PRJ-${n}`) },
  // A budget line of either nature.
  spend_item: { table: 'spend_items', nameColumn: 'product_name', module: 'budget', ref: (n) => budgetLineReference(n as number | null) },
  contract: { table: 'contracts', nameColumn: 'name', module: 'contracts', ref: (n) => contractReference(n as number | null) },
  incident: { table: 'incidents', nameColumn: "'INC-' || item_number::text", reader: 'incidents' },
};

/** What a name of a related object finds: nothing, several records (named), or one record and how. */
export type RelatedObjectLookup =
  | { kind: 'none' }
  | { kind: 'many'; names: string[] }
  | { kind: 'one'; id: string; how: MatchHow; target: string; ref: string | null };

/**
 * The record each name of a related object of one type finds: a contract is also named by its
 * reference (`CTR-12`), as the task list shows it, and the reference wins over a contract that
 * would carry it as its name. Else by its name: written exactly so, else the only one of that name case and spaces aside,
 * then accents aside when `beyondCase` says so for that name (a family named by its name: not an
 * incident's `INC-n`); several names there are an ambiguity. The rows are read in the person's
 * transaction: for a person limited by data access, a contract or a line outside their access is no
 * row, so it is neither found nor named. A restricted incident the `viewer` does not see (neither
 * incidents:admin, its reporter nor its owner) is no row either, as on the incidents screen; without a
 * viewer, none is seen. Null for a type that has no names.
 */
export async function relatedObjectsByName(
  manager: { query: (sql: string, params: unknown[]) => Promise<any> },
  tenantId: string,
  type: string,
  names: string[],
  options: { beyondCase?: (name: string) => boolean; viewer?: IncidentViewer | null } = {},
): Promise<((name: string) => RelatedObjectLookup) | null> {
  const mapping = RELATED_OBJECT_TABLES[type];
  if (!mapping) return null;
  const { table, nameColumn } = mapping;
  const beyondCase = (name: string) => !!mapping.module && options.beyondCase?.(name) === true;
  const itemNumber = mapping.ref ? ', item_number' : '';
  // Beyond case, every name of the family is a candidate; else only the names of the file, case aside.
  // A name is compared the way the common rule folds it (lot N2): a run of inner spaces is one space
  // on both sides of the comparison, or a stored `Serveur  Compta` would never come back to meet the
  // cell `Serveur Compta`. An incident is named by its reference (`INC-4`), an expression that holds
  // no space: it stays a plain `LOWER`.
  const params: unknown[] = [tenantId];
  const byName = names.some(beyondCase)
    ? ''
    : type === 'incident'
      ? ` AND LOWER(${nameColumn}) = ANY($${params.push(names.map((name) => name.toLowerCase()))})`
      : ` AND ${namedSql(nameColumn, `$${params.push(names)}`)}`;
  const visible = type === 'incident' ? incidentVisibilitySql(table, incidentViewerForSql(options.viewer), params) : '';
  const read: Array<{ id: string; name: string | null; item_number?: unknown }> = await manager.query(
    `SELECT id, ${nameColumn} AS name${itemNumber} FROM ${table} WHERE tenant_id = $1${byName}${visible}`,
    params,
  );
  const rows = read.filter((row): row is { id: string; name: string; item_number?: unknown } => typeof row.name === 'string' && row.name.trim() !== '');
  const refOf = (row: { item_number?: unknown }) => mapping.ref?.(row.item_number ?? null) ?? null;
  const idByNumber = new Map<number, string>();
  if (type === 'contract') {
    const numbers = names.map((name) => contractReferenceNumber(name)).filter((n): n is number => n !== null);
    if (numbers.length > 0) {
      const byNumber: Array<{ id: string; item_number: number }> = await manager.query(
        `SELECT id, item_number FROM contracts WHERE tenant_id = $1 AND item_number = ANY($2::int[])`,
        [tenantId, numbers],
      );
      for (const row of byNumber) idByNumber.set(Number(row.item_number), row.id);
    }
  }
  return (name: string): RelatedObjectLookup => {
    const reference = type === 'contract' ? contractReferenceNumber(name) : null;
    const byReference = reference !== null ? idByNumber.get(reference) : undefined;
    if (byReference) return { kind: 'one', id: byReference, how: 'exact', target: name, ref: contractReference(reference) };
    const found = findRecordByName(rows, name, { beyondCase: beyondCase(name), label: refOf });
    if (found.kind === 'one') return { kind: 'one', id: found.row.id, how: found.how, target: found.row.name, ref: refOf(found.row) };
    return found.kind === 'many' ? { kind: 'many', names: found.names } : { kind: 'none' };
  };
}

/** The id each name of a related object of one type finds (`relatedObjectsByName`); undefined for none or several. */
export async function relatedObjectIdsByName(
  manager: { query: (sql: string, params: unknown[]) => Promise<any> },
  tenantId: string,
  type: string,
  names: string[],
  options: { beyondCase?: (name: string) => boolean; viewer?: IncidentViewer | null } = {},
): Promise<((name: string) => string | undefined) | null> {
  const lookup = await relatedObjectsByName(manager, tenantId, type, names, options);
  if (!lookup) return null;
  return (name: string) => {
    const found = lookup(name);
    return found.kind === 'one' ? found.id : undefined;
  };
}

/**
 * Whether a name of a related object of `type` (or of a phase, `portfolio_projects`) is found accents
 * aside: the person reads the family's module and has not undone that match.
 */
export function relatedObjectBeyondCase(
  access: CsvCallerAccess | null | undefined,
  unmatched: CsvImportParams['unmatched'],
  column: string,
  module: string | undefined,
): (name: string) => boolean {
  const reads = !!module && !!access && hasLevel(access, module, 'reader');
  return (name: string) => reads && !undoneMatch(unmatched, column, name);
}

/**
 * The hidden contract's label in any of the export's languages, as the common rule of the imports
 * folds it (`foldKey`, lot N2): a run of inner spaces is one space, so a cell written
 * `Contract  outside your access` is the label the export writes.
 */
const CONTRACT_OUTSIDE_ACCESS_LABELS = new Set(Object.values(CONTRACT_OUTSIDE_ACCESS).map((label) => foldKey(label)));

/** Whether a related object name is the label of a contract outside the exporting person's access. */
export function isContractOutsideAccessLabel(name: unknown): boolean {
  return CONTRACT_OUTSIDE_ACCESS_LABELS.has(foldKey(String(name ?? '')));
}

/**
 * A limited person's tasks export leaves out the object they cannot read (`TasksCsvService.export`):
 * a contract by the list's label and an empty id, a budget line by an empty id and name. Read back
 * on a task of that type, the row keeps the task's stored object, in all cases.
 * The label never names a contract: a labelled row without a stored contract to keep is refused.
 */
function keepObjectsOutsideAccess(rows: CsvImportRow[], operation: string): void {
  for (const row of rows) {
    if (row.errors.length > 0 || cellText(row, 'related_object_id')) continue;
    const type = objectTypeOf(cellText(row, 'related_object_type'));
    const name = cellText(row, 'related_object_name');
    const labelled = type === 'contract' && isContractOutsideAccessLabel(name);
    const hiddenLine = type === 'spend_item' && !name;
    if (!labelled && !hiddenLine) continue;
    const stored = row.existingEntity;
    if (stored?.related_object_id && stored.related_object_type === type) {
      row.parsed.related_object_id = stored.related_object_id;
      delete row.parsed._related_object_name;
      continue;
    }
    // Rows the operation skips are not checked.
    if (!labelled || (row.isInsert ? operation === 'update_only' : operation === 'insert_only')) continue;
    row.errors.push({
      row: row.rowNumber,
      column: 'related_object_name',
      message: `"${name}" was not found.`,
      code: 'CSV_REFERENCE_NOT_FOUND',
      params: { value: name },
    });
  }
}

/** A row the operation skips (an insert in update-only, an update in insert-only): not checked. */
function skippedByOperation(row: CsvImportRow, operation: string): boolean {
  return row.isInsert ? operation === 'update_only' : operation === 'insert_only';
}

/** A value of the row once imported: the file's, else the stored one (none for a new task). */
function importedValue(row: CsvImportRow, key: string): any {
  return Object.prototype.hasOwnProperty.call(row.parsed, key) ? row.parsed[key] : row.existingEntity?.[key];
}

/** Whether the row's own cell gives the related object's id (a blank cell keeps the stored id in `parsed`). */
function givesRelatedObjectId(row: CsvImportRow): boolean {
  return cellText(row, 'related_object_id') !== '';
}

/** The ids among `ids` of records of one type the person sees here, in one read: a restricted incident they do not see is none. */
async function knownObjectIds(type: string, ids: string[], context: CsvImportContext): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id) => TASK_UUID_RE.test(id)))];
  if (wanted.length === 0) return new Set();
  const params: unknown[] = [context.tenantId, wanted];
  const visible = type === 'incident' ? incidentVisibilitySql('o', incidentViewerForSql(context.viewer), params) : '';
  const read: Array<{ id: string }> = await context.manager.query(
    `SELECT o.id::text AS id FROM ${RELATED_OBJECT_TABLES[type].table} o WHERE o.tenant_id = $1 AND o.id = ANY($2::uuid[])${visible}`, params,
  );
  return new Set(read.map(({ id }) => id));
}

/** The id a row's own cell gives its related object, in lower case; '' for none. */
const givenObjectId = (row: CsvImportRow) => cellText(row, 'related_object_id').toLowerCase();

/** Whether the row's id is the one its task already has: that link stays, whatever became of the record. */
function keepsStoredObject(row: CsvImportRow): boolean {
  return givenObjectId(row) === String(row.existingEntity?.related_object_id ?? '').toLowerCase()
    && importedObjectType(row) === row.existingEntity?.related_object_type;
}

/**
 * An id that names no object the person sees here (a file of another workspace), beside a name: the row is
 * read by its name, as with a blank id. The id a stored task has stays its own.
 */
async function nameObjectsOfUnknownIds(rows: CsvImportRow[], context: CsvImportContext): Promise<void> {
  const giving = rows.filter((row) => row.errors.length === 0 && !skippedByOperation(row, context.params.operation)
    && givesRelatedObjectId(row) && cellText(row, 'related_object_name')
    && givenObjectId(row) !== String(row.existingEntity?.related_object_id ?? '').toLowerCase());
  for (const type of Object.keys(RELATED_OBJECT_TABLES)) {
    const typed = giving.filter((row) => importedObjectType(row) === type);
    const known = await knownObjectIds(type, typed.map(givenObjectId), context);
    for (const row of typed) {
      if (known.has(givenObjectId(row))) continue;
      row.raw = { ...row.raw, related_object_id: '' };
      row.parsed.related_object_id = row.existingEntity?.related_object_id ?? null;
    }
  }
}

type ObjectsRead = { names: Set<string>; lookup: Awaited<ReturnType<typeof relatedObjectsByName>> };
const objectsRead = new WeakMap<object, Map<string, ObjectsRead>>();

/** `relatedObjectsByName`, read once by an import: the object that finds a row's task (`objectsOfRows`) is the one the row links it to. */
async function objectsReadOnce(context: CsvImportContext, type: string, names: string[], beyondCase?: (name: string) => boolean): Promise<ObjectsRead['lookup']> {
  const reads = objectsRead.get(context.resolverCache) ?? new Map<string, ObjectsRead>();
  objectsRead.set(context.resolverCache, reads);
  const key = `${type}:${beyondCase ? 'names' : 'proposals'}`;
  const known = reads.get(key);
  if (known && names.every((name) => known.names.has(name))) return known.lookup;
  const lookup = await relatedObjectsByName(context.manager, context.tenantId, type, names, { beyondCase, viewer: context.viewer });
  reads.set(key, { names: new Set(names), lookup });
  return lookup;
}

/**
 * The related object a row names by its name (lot I3 of 26.11.9), found at the check as at the load,
 * as `relatedObjectsByName` finds it: case aside, then accents aside for a person who reads its
 * family. A match beyond case is listed; a name nothing finds, or several, refuses the row. A row
 * that gives the object's id is left as it is: the id wins. A row of an existing task that names its
 * object without its id (a blank cell, or no column) has the name read as for a new task, whatever
 * object the task has: the stored one leaves the row unchanged, another one moves the task (fixes C).
 * The label of an object outside the person's access was settled before (`keepObjectsOutsideAccess`).
 * The commit resolves nothing more.
 * Kad's proposal for a name comes first: the record it names, exactly or case aside (a contract also
 * by its reference, an incident by its `INC-n`), in a family the person reads, is a match of origin
 * model; otherwise the proposal is listed as refused and the name is found by its own rule.
 */
async function resolveRelatedObjects(rows: CsvImportRow[], context: CsvImportContext): Promise<void> {
  const byType = new Map<string, CsvImportRow[]>();
  for (const row of rows) {
    if (row.errors.length > 0 || skippedByOperation(row, context.params.operation)) continue;
    const name = String(row.parsed._related_object_name ?? '').trim();
    if (!name || givesRelatedObjectId(row)) continue;
    const type = objectTypeOf(importedValue(row, 'related_object_type'));
    if (!type || (type === 'contract' && isContractOutsideAccessLabel(name))) continue;
    byType.set(type, [...(byType.get(type) ?? []), row]);
  }
  for (const [type, typeRows] of byType) {
    const beyondCase = relatedObjectBeyondCase(context.access, context.params.unmatched, 'related_object_name', RELATED_OBJECT_TABLES[type]?.module);
    const names = typeRows.map((row) => String(row.parsed._related_object_name).trim());
    const lookup = await objectsReadOnce(context, type, names, beyondCase);
    if (!lookup) continue;
    const proposalOf = (name: string) => (undoneMatch(context.params.unmatched, 'related_object_name', name)
      ? undefined
      : proposalFor(context.params.proposals, 'related_object_name', name));
    const proposals = [...new Set(names.map(proposalOf).filter((proposal): proposal is string => proposal !== undefined))];
    const module = RELATED_OBJECT_TABLES[type]?.module ?? RELATED_OBJECT_TABLES[type]?.reader;
    const reads = !!module && !!context.access && hasLevel(context.access, module, 'reader');
    const proposed = proposals.length > 0 && reads ? await objectsReadOnce(context, type, proposals) : null;
    for (const row of typeRows) {
      const name = String(row.parsed._related_object_name).trim();
      const proposal = proposalOf(name);
      if (proposal !== undefined) {
        const target = proposed?.(proposal);
        // The server's own match first (lot I6b of 26.12.1): Kad naming the record the name finds alone
        // is no proposal to list, taken or refused; the name follows its own rule below.
        const own = target?.kind === 'one' ? lookup(name) : null;
        const same = target?.kind === 'one' && own?.kind === 'one' && own.id === target.id;
        if (target?.kind === 'one' && !same) {
          row.parsed.related_object_id = target.id;
          delete row.parsed._related_object_name;
          if (context.nameMatches) {
            noteNameMatch(context.nameMatches, {
              column: 'related_object_name', name: null, value: name, target: target.target, ref: target.ref,
              origin: 'model', reason: 'model', undoable: true,
            }, row.rowNumber);
          }
          continue;
        }
        if (!same && context.refusedProposals) {
          noteRefusedProposal(context.refusedProposals, { column: 'related_object_name', name: null, value: name, target: proposal, reason: 'missing' }, row.rowNumber);
        }
      }
      const found = lookup(name);
      if (found.kind === 'one') {
        row.parsed.related_object_id = found.id;
        delete row.parsed._related_object_name;
        if (found.how === 'accents' && context.nameMatches) {
          noteNameMatch(context.nameMatches, {
            column: 'related_object_name', name: null, value: name, target: found.target, ref: found.ref,
            origin: 'server', reason: 'accents', undoable: true,
          }, row.rowNumber);
        }
        continue;
      }
      const names = found.kind === 'many' ? found.names.join(', ') : '';
      // The records of a family the person does not read are not named.
      const hidden = !!module && !!context.access && !reads;
      row.errors.push(found.kind === 'many' && hidden
        ? { row: row.rowNumber, column: 'related_object_name', message: `"${name}" may designate several records`, code: 'CSV_NAME_AMBIGUOUS', params: { value: name } }
        : found.kind === 'many'
        ? { row: row.rowNumber, column: 'related_object_name', message: `"${name}" may designate several records: ${names}`, code: 'CSV_NAME_AMBIGUOUS_AMONG', params: { value: name, names } }
        : { row: row.rowNumber, column: 'related_object_name', message: `"${name}" was not found.`, code: 'CSV_REFERENCE_NOT_FOUND', params: { value: name } });
    }
  }
}

/**
 * The object each row names, by its id ('' when its cells are blank), found before the row's task as the check
 * finds it after (`resolveRelatedObjects`, the matches and refusals noted there alone). Null when the title
 * alone names the task: no object column in the file, a `-` (it detaches the task), or an object the row
 * does not name (a type alone, a name nothing finds, the label of a hidden contract).
 */
async function objectsOfRows(rows: Array<{ raw: Record<string, string>; rowNumber: number }>, context: CsvImportContext): Promise<Array<string | null>> {
  if (!rows.some(({ raw }) => RELATED_OBJECT_COLUMNS.some((column) => column in raw))) return rows.map(() => null);
  const named = rows.map(({ raw, rowNumber }): CsvImportRow => {
    const row: CsvImportRow = { rowNumber, raw, parsed: {}, isInsert: true, errors: [], warnings: [] };
    row.parsed = {
      related_object_type: cellText(row, 'related_object_type'),
      related_object_id: cellText(row, 'related_object_id'),
      _related_object_name: cellText(row, 'related_object_name'),
    };
    return row;
  });
  const quiet: CsvImportContext = { ...context, params: { ...context.params, operation: 'upsert' }, nameMatches: undefined, refusedProposals: undefined };
  await nameObjectsOfUnknownIds(named, quiet);
  await resolveRelatedObjects(named, quiet);
  return named.map((row, i) => {
    if (RELATED_OBJECT_COLUMNS.every((column) => importCell(rows[i].raw, column).kind === 'blank')) return '';
    return String(row.parsed.related_object_id ?? '').toLowerCase() || null;
  });
}

/** The related object type a row's task has once imported, as a code (`incident`, `project`...); '' for none. */
function importedObjectType(row: CsvImportRow): string {
  return objectTypeOf(importedValue(row, 'related_object_type'));
}

/**
 * A row whose task would keep a related object type and no object is refused on its own row.
 * Names are already resolved (`resolveRelatedObjects`): a name nothing finds has its own error.
 * A blank id and a blank name on an existing task keep the stored object (`importedValue`).
 * A row the operation skips is not checked. The commit still refuses the same case.
 */
function requireRelatedObject(rows: CsvImportRow[], operation: string): void {
  for (const row of rows) {
    if (row.errors.length > 0 || skippedByOperation(row, operation)) continue;
    if (!importedObjectType(row)) continue;
    const id = importedValue(row, 'related_object_id');
    if (id != null && String(id).trim() !== '') continue;
    row.errors.push({
      row: row.rowNumber,
      column: 'related_object_type',
      message: 'Give related_object_id or related_object_name to link the task.',
      code: 'CSV_TASK_OBJECT_REQUIRED',
    });
  }
}

/** A record named by its id or its name, on a task that would have no type of record: the link would be lost in silence. */
function requireObjectType(rows: CsvImportRow[], operation: string): void {
  for (const row of rows) {
    if (row.errors.length > 0 || skippedByOperation(row, operation) || importedObjectType(row)) continue;
    if (!givesRelatedObjectId(row) && !cellText(row, 'related_object_name')) continue;
    row.errors.push({
      row: row.rowNumber,
      column: 'related_object_type',
      message: 'Give related_object_type: the type of the record the task is linked to.',
      code: 'CSV_TASK_OBJECT_TYPE_REQUIRED',
    });
  }
}

/**
 * A row that gives its task another related object, of a module the person does not read, is refused
 * by the same words whether that object exists or not. A row that names the object the task has, by
 * its id or its name, keeps it: an export reads back. Without `access` (a call that is not a
 * person's import), nothing is refused.
 */
async function refuseUnreadObjects(rows: CsvImportRow[], context: CsvImportContext): Promise<void> {
  for (const row of rows) {
    if (!context.access || row.errors.length > 0 || skippedByOperation(row, context.params.operation)) continue;
    const type = importedObjectType(row);
    const module = RELATED_OBJECT_TABLES[type]?.module ?? RELATED_OBJECT_TABLES[type]?.reader;
    if (!module || hasLevel(context.access, module, 'reader')) continue;
    const name = String(row.parsed._related_object_name ?? '').trim();
    const byId = givesRelatedObjectId(row);
    const stored = row.existingEntity;
    if (stored?.related_object_id && stored.related_object_type === type) {
      if (!byId && !name) continue;
      const given = byId
        ? cellText(row, 'related_object_id')
        : (await relatedObjectIdsByName(context.manager, context.tenantId, type, [name], { viewer: context.viewer }))?.(name);
      if (given?.toLowerCase() === String(stored.related_object_id).toLowerCase()) continue;
    }
    row.errors.push({
      row: row.rowNumber,
      column: byId ? 'related_object_id' : name ? 'related_object_name' : 'related_object_type',
      message: 'Your role does not give access to this type of record: the task cannot be linked to it.',
      code: 'CSV_TASK_OBJECT_NOT_READABLE',
    });
  }
}

/**
 * A row that gives its task's object by its id: the record must be one the person sees, of the type the
 * row names. An id of no record here is refused as not found, and so is a restricted incident the
 * `viewer` does not see. A row that gives the object its task has keeps it (`keepsStoredObject`): an
 * export reads back.
 */
async function checkObjectIds(rows: CsvImportRow[], context: CsvImportContext): Promise<void> {
  const giving = rows.filter((row) => row.errors.length === 0 && !skippedByOperation(row, context.params.operation)
    && givesRelatedObjectId(row) && !keepsStoredObject(row));
  for (const type of Object.keys(RELATED_OBJECT_TABLES)) {
    const typed = giving.filter((row) => importedObjectType(row) === type);
    const known = await knownObjectIds(type, typed.map(givenObjectId), context);
    for (const row of typed) {
      if (known.has(givenObjectId(row))) continue;
      const id = cellText(row, 'related_object_id');
      row.errors.push({ row: row.rowNumber, column: 'related_object_id', message: `"${id}" was not found.`, code: 'CSV_REFERENCE_NOT_FOUND', params: { value: id } });
    }
  }
}

/**
 * The phase of a project task is its project's (lot I3 of 26.11.9). The shared lookup finds the
 * file's phase name anywhere in the workspace, case aside only (`nameMatchedByConfig`); here, in the
 * task's project, at the check as at the load: Kad's proposal first, for a person who reads the
 * projects (a match of origin model; otherwise refused); then the name as the lookup found it when
 * that phase is the project's; else the project's phase of that name case aside, then accents aside
 * for a person who reads the projects and has not undone that match (a match, listed). Several: the
 * row is refused. None: refused when the workspace has the name elsewhere; otherwise the lookup's
 * warning stands (the phase is kept on an update, cleared on a new task), as before. A phase on a
 * task outside a project is not imported (`followTaskObjects`), and Kad's proposal for it is refused.
 * A `-` names no phase: the shared import clears it.
 */
async function anchorPhases(rows: CsvImportRow[], context: CsvImportContext): Promise<void> {
  const { params } = context;
  const state = { matches: context.nameMatches ?? new Map(), refused: context.refusedProposals ?? new Map() };
  const reads = !!context.access && hasLevel(context.access, 'portfolio_projects', 'reader');
  const naming = rows
    .filter((row) => row.errors.length === 0 && !skippedByOperation(row, params.operation))
    .filter((row) => cellText(row, 'phase_name'))
    .map((row) => {
      const type = objectTypeOf(importedValue(row, 'related_object_type'));
      const id = importedValue(row, 'related_object_id');
      const projectId = type === 'project' && id ? String(id).trim().toLowerCase() : null;
      return { row, projectId: projectId && TASK_UUID_RE.test(projectId) ? projectId : null };
    });
  for (const { row, projectId } of naming) {
    if (projectId) continue;
    const cell = cellText(row, 'phase_name');
    const proposal = undoneMatch(params.unmatched, 'phase_name', cell) ? undefined : proposalFor(params.proposals, 'phase_name', cell);
    if (proposal !== undefined) noteRefusedProposal(state.refused, { column: 'phase_name', name: null, value: cell, target: proposal, reason: 'missing' }, row.rowNumber);
  }
  const candidates = naming.filter((entry): entry is { row: CsvImportRow; projectId: string } => !!entry.projectId);
  if (candidates.length === 0) return;
  const parsedIds = candidates.map((entry) => String(entry.row.parsed.phase_id ?? '')).filter((id) => TASK_UUID_RE.test(id));
  const phases: Array<{ id: string; name: string; project_id: string }> = await context.manager.query(
    `SELECT id::text AS id, name, project_id::text AS project_id FROM portfolio_project_phases
      WHERE tenant_id = $1 AND (project_id = ANY($2::uuid[]) OR id = ANY($3::uuid[]))`,
    [context.tenantId, [...new Set(candidates.map((entry) => entry.projectId))], [...new Set(parsedIds)]],
  );
  const phaseById = new Map(phases.map((phase) => [phase.id.toLowerCase(), phase]));
  const phasesOf = new Map<string, typeof phases>();
  for (const phase of phases) {
    const project = phase.project_id.toLowerCase();
    const known = phasesOf.get(project);
    if (known) known.push(phase);
    else phasesOf.set(project, [phase]);
  }
  const MISSING = new Set(['CSV_REFERENCE_NOT_FOUND_CLEARED', 'CSV_REFERENCE_NOT_FOUND_KEPT']);
  for (const { row, projectId } of candidates) {
    const cell = cellText(row, 'phase_name');
    const own = phasesOf.get(projectId) ?? [];
    const missing = row.warnings.find((warning) => warning.column === 'phase_name' && MISSING.has(String(warning.code)));
    const take = (phase: { id: string }) => {
      row.parsed.phase_id = phase.id;
      if (missing) row.warnings.splice(row.warnings.indexOf(missing), 1);
    };
    const proposed = takeProposal(state, {
      proposals: params.proposals, unmatched: params.unmatched, column: 'phase_name', value: cell, line: row.rowNumber, rows: own, reads,
    });
    if (proposed) {
      take(proposed);
      continue;
    }
    const beyondCase = relatedObjectBeyondCase(context.access, params.unmatched, 'phase_name', 'portfolio_projects')(cell);
    // The phase the task has, when the cell names it, whatever others of its name the project has.
    const stored = rowsDesignated(own, cell)
      .find((phase) => phase.id.toLowerCase() === String(row.existingEntity?.phase_id ?? '').toLowerCase());
    const found = stored ? { kind: 'one' as const, row: stored, how: 'exact' as const } : findRecordByName(own, cell, { beyondCase });
    if (found.kind === 'one') {
      take(found.row);
      if (found.how === 'accents') {
        noteNameMatch(state.matches, {
          column: 'phase_name', name: null, value: cell, target: found.row.name, ref: null,
          origin: 'server', reason: 'accents', undoable: true,
        }, row.rowNumber);
      }
      continue;
    }
    // Nothing anywhere in the workspace: the lookup's warning stands, as before.
    if (missing && found.kind === 'none') continue;
    const names = found.kind === 'many' ? found.names.join(', ') : '';
    row.errors.push(found.kind === 'many'
      ? { row: row.rowNumber, column: 'phase_name', message: `"${cell}" may designate several phases of the project: ${names}`, code: 'CSV_NAME_AMBIGUOUS_AMONG', params: { value: cell, names } }
      : { row: row.rowNumber, column: 'phase_name', message: `Phase "${cell}" does not exist in the task's project.`, code: 'CSV_REFERENCE_NOT_FOUND', params: { value: cell } });
  }
}

/** The fields of a task its object rules (`TasksUnifiedService`), and the table their stored names are read in. */
const TASK_OBJECT_FIELDS = [
  { key: 'phase_id', column: 'phase_name', table: 'portfolio_project_phases' },
  { key: 'source_id', column: 'source_name', table: 'portfolio_sources' },
  { key: 'category_id', column: 'category_name', table: 'portfolio_categories' },
  { key: 'stream_id', column: 'stream_name', table: 'portfolio_streams' },
  { key: 'company_id', column: 'company_name', table: 'companies' },
] as const;

/** What the shared lookup said of a reference cell nothing found. */
const LOOKUP_MISSES = new Set(['CSV_REFERENCE_NOT_FOUND_CLEARED', 'CSV_REFERENCE_NOT_FOUND_KEPT']);

/**
 * A task's object rules its phase and its classification, as on the task screen (lot I3 of 26.11.9,
 * fixes C, E and F): only a project task has a phase; a task of a budget line, a contract or an
 * incident has no source, category, stream or company. A row whose task cannot have a field it fills
 * has that cell left out, and said on it (`CSV_TASK_PHASE_OUTSIDE_PROJECT`,
 * `CSV_TASK_CLASSIFICATION_NOT_ALLOWED`); the row is not refused. A task the row moves to another
 * object without that cell (a blank cell, or no column) loses what its new object does
 * not allow, cleared and said removed by the stored name (`CSV_TASK_PHASE_CLEARED_OUTSIDE_PROJECT`,
 * `CSV_TASK_CLASSIFICATION_CLEARED`; correctifs G); a task that keeps its object keeps what it has, as
 * on the screen. Moved to another project, the phase of the same name there, case aside, is taken, as
 * the commit always did; otherwise it is cleared and said not found in that project
 * (`CSV_REFERENCE_NOT_FOUND_CLEARED`, the rule of `clearKeptReferencesOfChangedOwners`). The load no
 * longer fails on it. Each stored value a move clears is counted (`noteCleared`); a `-` cell is the
 * shared import's clear, never a value given. Several phases of that name there refuse the row.
 */
async function followTaskObjects(rows: CsvImportRow[], context: CsvImportContext): Promise<void> {
  const clears: Array<{ row: CsvImportRow; key: string; column: string; projectId: string | null }> = [];
  for (const row of rows) {
    if (row.errors.length > 0 || skippedByOperation(row, context.params.operation)) continue;
    const type = importedObjectType(row);
    const stored = row.existingEntity;
    const moved = !!stored && String(stored.related_object_id ?? '').toLowerCase() !== String(importedValue(row, 'related_object_id') ?? '').trim().toLowerCase();
    for (const { key, column } of TASK_OBJECT_FIELDS) {
      const allowed = key === 'phase_id' ? type === 'project' : type === '' || type === 'project';
      const given = importCell(row.raw, column);
      const cell = given.kind === 'value' ? given.text : '';
      if (!allowed && cell) {
        row.warnings = row.warnings.filter((warning) => warning.column !== column || !LOOKUP_MISSES.has(String(warning.code)));
        // A name several records share is not looked up either (lot I7a of 26.12.1).
        if (row.pendingNames) row.pendingNames = row.pendingNames.filter((pending) => pending.column !== column);
        row.warnings.push(key === 'phase_id'
          ? { row: row.rowNumber, column, message: `"${cell}" is not imported: only a project task has a phase.`, code: 'CSV_TASK_PHASE_OUTSIDE_PROJECT', params: { value: cell } }
          : { row: row.rowNumber, column, message: `"${cell}" is not imported: only a standalone or project task has a classification.`, code: 'CSV_TASK_CLASSIFICATION_NOT_ALLOWED', params: { value: cell } });
        if (moved) {
          row.parsed[key] = null;
          if (stored[key]) noteCleared(row, 1);
        } else delete row.parsed[key];
        continue;
      }
      if (!moved || !stored[key] || given.kind !== 'blank' || String(importedValue(row, key) ?? '') !== String(stored[key])) continue;
      if (!allowed) clears.push({ row, key, column, projectId: null });
      else if (key === 'phase_id') {
        const projectId = importedProjectId(row);
        if (projectId && TASK_UUID_RE.test(projectId)) clears.push({ row, key, column, projectId });
      }
    }
  }
  if (clears.length === 0) return;
  const ids = [...new Set(clears.map(({ row, key }) => String(row.existingEntity[key])))];
  const projectIds = [...new Set(clears.map((clear) => clear.projectId).filter((id): id is string => !!id))];
  const named: Array<{ id: string; name: string; project_id: string | null }> = await context.manager.query(
    [
      `SELECT id::text AS id, name, project_id::text AS project_id FROM portfolio_project_phases
        WHERE tenant_id = $1 AND (id = ANY($2::uuid[]) OR project_id = ANY($3::uuid[]))`,
      ...TASK_OBJECT_FIELDS.filter((field) => field.key !== 'phase_id')
        .map((field) => `SELECT id::text, name, NULL FROM ${field.table} WHERE tenant_id = $1 AND id = ANY($2::uuid[])`),
    ].join(' UNION ALL '),
    [context.tenantId, ids, projectIds],
  );
  const byId = new Map(named.map((record) => [record.id.toLowerCase(), record]));
  for (const { row, key, column, projectId } of clears) {
    const storedRecord = byId.get(String(row.existingEntity[key]).toLowerCase());
    if (projectId) {
      if (!storedRecord || storedRecord.project_id?.toLowerCase() === projectId) continue;
      const same = rowsDesignated(rowsWithKey(named, projectOfPhase, projectId), storedRecord.name);
      if (same.length === 1) {
        row.parsed[key] = same[0].id;
        continue;
      }
      if (same.length > 1) {
        row.errors.push({ row: row.rowNumber, column, code: 'CSV_NAME_AMBIGUOUS', message: `Several phases of the new project are named "${storedRecord.name}".`, params: { value: storedRecord.name } });
        continue;
      }
    }
    row.parsed[key] = null;
    noteCleared(row, 1);
    if (!storedRecord) continue;
    const value = storedRecord.name;
    row.warnings.push(projectId
      ? { row: row.rowNumber, column, message: `${TASK_OBJECT_FIELDS.find((field) => field.key === key)!.table} not found: "${value}" (set to null)`, code: 'CSV_REFERENCE_NOT_FOUND_CLEARED', params: { value } }
      : key === 'phase_id'
        ? { row: row.rowNumber, column, message: `"${value}" is removed: only a project task has a phase.`, code: 'CSV_TASK_PHASE_CLEARED_OUTSIDE_PROJECT', params: { value } }
        : { row: row.rowNumber, column, message: `"${value}" is removed: only a standalone or project task has a classification.`, code: 'CSV_TASK_CLASSIFICATION_CLEARED', params: { value } });
  }
}


/** The project of a phase, as `followTaskObjects` looks its phases up. */
const projectOfPhase = (phase: { project_id: string | null }): string => phase.project_id?.toLowerCase() ?? '';

/** A task's stored list of people (jsonb) names the same people as the file, in any order. */
function samePeople(stored: unknown, next: string[]): boolean {
  const current = Array.isArray(stored) ? stored.map(String) : [];
  const wanted = new Set(next);
  return current.length === wanted.size && current.every((id) => wanted.has(id));
}

/** Whether a row keeps its stored list of `prefix` (`importPeople` said so on one of its cells). */
function keepsStoredPeople(warnings: ReadonlyArray<{ row: number; column?: string; code?: string }>, row: number, prefix: string): boolean {
  return warnings.some((warning) => warning.row === row && warning.code === 'CSV_REFERENCE_NOT_FOUND_KEPT' && !!warning.column?.startsWith(`${prefix}_`));
}

/**
 * Viewers and owners: the row's lists, written with the task the import writes (lot I3 of 26.11.9,
 * review fixes: the task whose related object the import found, Kad's proposal and an undone match
 * included), by the clearing rule (D21 of 26.11.9, T-I6e): a list the file leaves out (none of its
 * numbered columns) or whose cells are all blank is not touched; `-` with no address empties it; the
 * addresses given are the whole list (a `-` among them adds nothing). A list that names the people the
 * task has, in any order, is left as it is; each person a list loses is counted (`noteCleared`). An
 * e-mail nothing finds is said at the check as at the load: on a row that updates a task, the stored
 * list is kept whole (`CSV_REFERENCE_NOT_FOUND_KEPT`); on a new task the e-mail is skipped
 * (`CSV_REFERENCE_NOT_FOUND_SKIPPED`). An e-mail two accounts have, neither written so, refuses the row.
 * The people are read once, by the file's e-mails.
 */
async function importPeople(rows: CsvImportRow[], context: CsvImportContext): Promise<void> {
  const checked = rows.filter((row) => row.errors.length === 0 && !skippedByOperation(row, context.params.operation));
  const cells = checked.flatMap((row) => PEOPLE_LISTS.flatMap(({ prefix }) => numberedColumns(row.raw, prefix)
    .map((column) => ({ row, column, value: cellText(row, column) }))
    .filter((cell) => cell.value)));
  // The people the updated tasks have, to say what the row changes.
  const storedPeople = [...new Set(checked.flatMap((row) => PEOPLE_LISTS.flatMap(({ prefix, key }): string[] => (row.isInsert || !hasColumns(row.raw, prefix) ? [] : row.existingEntity?.[key] ?? [])).filter(Boolean)))];
  const known: Array<{ id: string; email: string }> = cells.length + storedPeople.length === 0 ? [] : await context.manager.query(
    `SELECT id::text AS id, email FROM users WHERE tenant_id = $1 AND (lower(btrim(email)) = ANY($2::text[]) OR id = ANY($3::uuid[]))`,
    [context.tenantId, [...new Set(cells.map((cell) => cell.value.toLowerCase()))], storedPeople],
  );
  const emailOf = new Map(known.map((user) => [user.id, user.email]));
  const accounts = new AccountsByAddress(known);
  for (const { row, column, value } of cells) {
    if (accounts.find(value)) continue;
    if (accounts.isShared(value)) {
      row.errors.push({ row: row.rowNumber, column, code: 'CSV_NAME_AMBIGUOUS', message: `users "${value}" may designate several records`, params: { value } });
      continue;
    }
    const keep = !row.isInsert;
    row.warnings.push({
      row: row.rowNumber,
      column,
      message: `user not found: "${value}" (${keep ? 'kept' : 'skipped'})`,
      code: keep ? 'CSV_REFERENCE_NOT_FOUND_KEPT' : 'CSV_REFERENCE_NOT_FOUND_SKIPPED',
      params: { value },
    });
  }
  for (const row of checked) {
    for (const { prefix, key } of PEOPLE_LISTS) {
      if (!hasColumns(row.raw, prefix) || keepsStoredPeople(row.warnings, row.rowNumber, prefix)) continue;
      const emails = csvEmails(row.raw, prefix);
      if (emails.length === 0 && (row.isInsert || !clearsPeople(row.raw, prefix))) continue;
      const ids = emails.flatMap((email) => {
        const id = accounts.find(email)?.id;
        return id ? [id] : [];
      });
      if (!row.isInsert && samePeople(row.existingEntity?.[key], ids)) continue;
      row.parsed[key] = ids;
      if (!row.isInsert) {
        noteCleared(row, removedEntries(row.existingEntity?.[key], ids));
        const held: string[] = row.existingEntity?.[key] ?? [];
        noteChange(row, `${prefix}_1`, held.flatMap((id) => emailOf.get(id) ?? []).join(', '), emails.join(', '));
      }
    }
  }
}

/** The project a matched row's task belongs to once imported (the file's, else the stored one); null when none. */
function importedProjectId(row: CsvImportRow): string | null {
  const stored = row.existingEntity;
  const pick = (key: string) => (Object.prototype.hasOwnProperty.call(row.parsed, key) ? row.parsed[key] : stored[key]);
  const type = String(pick('related_object_type') ?? '').trim().toLowerCase();
  const id = pick('related_object_id');
  return type === 'project' && id ? String(id).trim().toLowerCase() : null;
}

/**
 * CSV configuration for Tasks entity
 *
 * Column order: id, reference (T-n, export only), title, description, then the TaskWorkspacePage.tsx
 * sidebar top to bottom:
 * - Context: related object, phase
 * - Details: task type, priority, status
 * - Classification: source, category, stream, company
 * - People: requestor, assignee, viewers, then owners (not on the page)
 * - Dates: start_date, due_date
 * - Not on the page: labels
 */
export const taskCsvConfig: CsvEntityConfig = {
  entityName: 'task',
  // The sheet of an xlsx export: the list's title on screen.
  sheetNames: { en: 'Tasks', fr: 'Tâches', de: 'Aufgaben', es: 'Tareas' },
  tableName: 'tasks',
  displayName: 'Tasks',
  // The title and the object the task is linked to; blank object cells: the standalone task, else the title alone.
  upsertKey: ['title'],
  keyWithin: { columns: ['related_object_id'], ofRows: objectsOfRows, ofRecord: (task) => String(task.related_object_id ?? '').toLowerCase() },
  // How the check names a record a row updates (Q1 of 26.11.9).
  recordLabel: (entity) => ({ ref: numberedReference('T', entity.item_number), name: String(entity.title ?? '') }),
  // A task may have more than four viewers or owners: the export writes them all.
  numberedLists: PEOPLE_LISTS.map(({ prefix, key }) => ({ base: prefix, values: (entity: any, context: CsvExportContext) => peopleEmails(entity[key], context) })),
  fields: [
    // === IDENTITY ===
    {
      csvColumn: 'id',
      entityProperty: 'id',
      type: CsvFieldType.STRING,
      isIdentityColumn: true,
      exportable: true,
      importable: true,
      required: false,
      defaultExport: true,
      label: 'ID',
      group: 'Identity',
    },
    {
      // The business reference the list shows (T-n): export only, ignored on import.
      csvColumn: 'reference',
      entityProperty: 'item_number',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: false,
      defaultExport: true,
      label: 'Reference',
      group: 'Identity',
      exportFn: (entity: any) => (entity.item_number ? `T-${entity.item_number}` : ''),
    },
    {
      csvColumn: 'title',
      entityProperty: 'title',
      type: CsvFieldType.STRING,
      required: true,
      defaultExport: true,
      label: 'Title',
      group: 'Basic',
    },

    // === BODY ===
    {
      csvColumn: 'description',
      entityProperty: 'description',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: true,
      label: 'Description',
      group: 'Basic',
      // The description is rich text: same rules as in the task editor.
      importTransformFn: richTextCell('description'),
    },

    // === SIDEBAR: CONTEXT ===
    {
      csvColumn: 'related_object_type',
      entityProperty: 'related_object_type',
      type: CsvFieldType.ENUM,
      enumValues: ['spend_item', 'contract', 'project', 'incident'],
      required: false, // Optional for standalone tasks
      defaultExport: true,
      label: 'Related Object Type',
      group: 'Context',
    },
    {
      csvColumn: 'related_object_id',
      entityProperty: 'related_object_id',
      type: CsvFieldType.STRING,
      required: false, // Not required if related_object_name is provided
      exportable: true,
      importable: true,
      defaultExport: true,
      label: 'Related Object ID',
      group: 'Context',
    },
    {
      csvColumn: 'related_object_name',
      entityProperty: '_related_object_name', // Temporary field for import; pre-loaded for export
      type: CsvFieldType.COMPUTED,
      required: false,
      exportable: true,
      importable: true,
      defaultExport: true,
      label: 'Related Object Name',
      group: 'Context',
      // Export reads pre-loaded _relatedObjectName (set by TasksCsvService.export)
      exportFn: (entity: any) => entity._relatedObjectName ?? '',
    },
    {
      csvColumn: 'phase_name',
      entityProperty: 'phase_id',
      type: CsvFieldType.FK_BY_NAME,
      fkEntity: 'portfolio_project_phases',
      fkLookupColumn: 'name',
      // Found in the task's project, beyond case and with Kad's proposals, by `anchorPhases`.
      nameMatchedByConfig: true,
      keptWith: ['related_object_type', 'related_object_id'],
      fkRequired: false,
      required: false,
      defaultExport: true,
      label: 'Phase',
      group: 'Context',
    },

    // === SIDEBAR: DETAILS ===
    {
      csvColumn: 'task_type_name',
      entityProperty: 'task_type_id',
      type: CsvFieldType.FK_BY_NAME,
      fkEntity: 'portfolio_task_types',
      fkLookupColumn: 'name',
      fkRequired: false,
      required: false,
      defaultExport: true,
      label: 'Task Type',
      group: 'Context',
    },
    {
      csvColumn: 'priority_level',
      entityProperty: 'priority_level',
      type: CsvFieldType.ENUM,
      enumValues: ['blocker', 'high', 'normal', 'low', 'optional'],
      required: false,
      defaultExport: true,
      label: 'Priority Level',
      group: 'Context',
    },
    {
      csvColumn: 'status',
      entityProperty: 'status',
      type: CsvFieldType.ENUM,
      enumValues: ['open', 'in_progress', 'pending', 'in_testing', 'done', 'cancelled'],
      required: false,
      defaultExport: true,
      label: 'Status',
      group: 'Status',
    },

    // === SIDEBAR: CLASSIFICATION (a project task shows its project's when it has none) ===
    {
      csvColumn: 'source_name',
      entityProperty: 'source_id',
      type: CsvFieldType.FK_BY_NAME,
      fkEntity: 'portfolio_sources',
      fkLookupColumn: 'name',
      fkRequired: false,
      required: false,
      defaultExport: false,
      label: 'Source',
      group: 'Context',
    },
    {
      csvColumn: 'category_name',
      entityProperty: 'category_id',
      type: CsvFieldType.FK_BY_NAME,
      fkEntity: 'portfolio_categories',
      fkLookupColumn: 'name',
      fkRequired: false,
      required: false,
      defaultExport: true,
      label: 'Category',
      group: 'Context',
    },
    {
      csvColumn: 'stream_name',
      entityProperty: 'stream_id',
      type: CsvFieldType.FK_BY_NAME,
      fkEntity: 'portfolio_streams',
      fkLookupColumn: 'name',
      keptWith: ['category_id'],
      fkRequired: false,
      required: false,
      defaultExport: true,
      label: 'Stream',
      group: 'Context',
    },
    {
      csvColumn: 'company_name',
      entityProperty: 'company_id',
      type: CsvFieldType.FK_BY_NAME,
      fkEntity: 'companies',
      fkLookupColumn: 'name',
      fkRequired: false,
      required: false,
      defaultExport: false,
      label: 'Company',
      group: 'Context',
    },

    // === SIDEBAR: PEOPLE (owners are not on the page) ===
    {
      csvColumn: 'creator_email',
      entityProperty: 'creator_id',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: false,
      defaultExport: true,
      label: 'Requestor Email',
      group: 'People',
      exportFn: (entity: any, context: CsvExportContext) => {
        if (!entity.creator_id) return '';
        const lookup = context.resolverCache.get('users');
        if (!lookup) return '';
        for (const [, user] of lookup.entries()) {
          if (user.id === entity.creator_id) {
            return user._originalLookupValue ?? '';
          }
        }
        return '';
      },
    },
    {
      csvColumn: 'assignee_email',
      entityProperty: 'assignee_user_id',
      type: CsvFieldType.FK_BY_EMAIL,
      fkEntity: 'users',
      fkLookupColumn: 'email',
      fkRequired: false,
      required: false,
      defaultExport: true,
      label: 'Assignee Email',
      group: 'People',
    },
    // Viewers then owners, four columns each, and further ones for a longer list (`numberedLists`).
    ...PEOPLE_LISTS.flatMap(({ prefix, key }) => [1, 2, 3, 4].map((n): CsvFieldDefinition => ({
      csvColumn: `${prefix}_${n}`,
      entityProperty: prefix === 'viewer_email' ? '_viewer_emails' : '_owner_emails',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: true,
      required: false,
      defaultExport: prefix === 'viewer_email',
      label: `${prefix === 'viewer_email' ? 'Viewer' : 'Owner'} Email ${n}`,
      group: 'People',
      exportFn: (entity: any, context: CsvExportContext) => peopleEmails(entity[key], context)[n - 1] ?? '',
    }))),

    // === SIDEBAR: DATES ===
    {
      csvColumn: 'start_date',
      entityProperty: 'start_date',
      type: CsvFieldType.DATE,
      required: false,
      defaultExport: true,
      label: 'Start Date',
      group: 'Dates',
    },
    {
      csvColumn: 'due_date',
      entityProperty: 'due_date',
      type: CsvFieldType.DATE,
      required: false,
      defaultExport: true,
      label: 'Due Date',
      group: 'Dates',
    },

    // === NOT ON THE PAGE ===
    {
      csvColumn: 'labels',
      entityProperty: 'labels',
      type: CsvFieldType.ARRAY,
      arrayStrategy: ArrayStrategy.COMMA_SEPARATED,
      required: false,
      defaultExport: true,
      label: 'Labels',
      group: 'Other',
    },
  ],

  // Export presets
  exportPresets: [
    {
      name: 'enrichment',
      label: 'Data Enrichment',
      // Every column the import reads, in the order of `fields`; the two the import never reads
      // (reference, creator_email) are the only ones left out.
      fields: [
        'id', 'title', 'description',
        'related_object_type', 'related_object_id', 'related_object_name', 'phase_name', 'task_type_name',
        'priority_level', 'source_name', 'category_name', 'stream_name', 'company_name',
        'status', 'start_date', 'due_date',
        'assignee_email',
        'viewer_email_1', 'viewer_email_2', 'viewer_email_3', 'viewer_email_4',
        'owner_email_1', 'owner_email_2', 'owner_email_3', 'owner_email_4',
        'labels',
      ],
    },
  ],

  /** A task of a restricted incident the importer cannot see is no task: found neither by its name nor by its id, never named. */
  visibleSql: (alias, context, params) => taskIncidentVisibilitySql(alias, context.viewer, params),

  /**
   * `-` on the related object makes the task standalone (`detachTasks`).
   * The object a limited person's export leaves out stays the task's (`keepObjectsOutsideAccess`).
   * The export writes the classification a project task inherits (TASK_INHERITED_CLASSIFICATION). Read
   * back, a cell equal to the project's value on a task that has no value of its own is the inherited
   * value, left as it is: the task keeps following its project. Any other value is the task's own.
   */
  afterValidate: async (rows, context) => {
    detachTasks(rows, context.params.operation);
    requireObjectType(rows, context.params.operation);
    await nameObjectsOfUnknownIds(rows, context);
    keepObjectsOutsideAccess(rows, context.params.operation);
    await refuseUnreadObjects(rows, context);
    await checkObjectIds(rows, context);
    await resolveRelatedObjects(rows, context);
    requireRelatedObject(rows, context.params.operation);
    await anchorPhases(rows, context);
    await followTaskObjects(rows, context);
    await importPeople(rows, context);
    refuseWrongDateOrder(TASK_DATES, rows, context.params.operation);
    const matched = rows
      .filter((row) => row.errors.length === 0 && row.existingEntity)
      .map((row) => ({ row, projectId: importedProjectId(row) }))
      .filter((entry): entry is { row: CsvImportRow; projectId: string } => !!entry.projectId);
    if (matched.length === 0) return;
    const projects = await taskProjectClassifications(context.manager, context.tenantId, matched.map((entry) => entry.projectId));
    for (const { row, projectId } of matched) {
      const project = projects.get(projectId);
      if (!project) continue;
      const shown = shownTaskClassification(row.existingEntity, project);
      for (const key of TASK_INHERITED_CLASSIFICATION) {
        const value = row.parsed[key];
        if (value == null || row.existingEntity[key] != null || shown[key] == null) continue;
        if (String(value).toLowerCase() === shown[key]!.toLowerCase()) delete row.parsed[key];
      }
    }
  },

  /**
   * A task of a project shows its project's category and stream where it has none of its own (the
   * stream only with the project's category, `task-shown-classification.ts`): a stream
   * name several streams share is looked up in that category, and the pair check compares with them
   * (lot I7a of 26.12.1).
   */
  inheritedValues: async (rows, context) => {
    const pick = (row: CsvImportRow, key: string) => (Object.prototype.hasOwnProperty.call(row.parsed, key) ? row.parsed[key] : row.existingEntity?.[key]);
    const projectOf = new Map<CsvImportRow, string>();
    for (const row of rows) {
      if (String(pick(row, 'related_object_type') ?? '').trim().toLowerCase() !== 'project') continue;
      const id = String(pick(row, 'related_object_id') ?? '').trim().toLowerCase();
      if (TASK_UUID_RE.test(id)) projectOf.set(row, id);
    }
    const projects = await taskProjectClassifications(context.manager, context.tenantId, [...projectOf.values()]);
    const inherited = new Map<CsvImportRow, Record<string, string | null>>();
    for (const [row, id] of projectOf) {
      const project = projects.get(id);
      if (!project) continue;
      const shown = shownTaskClassification(row.existingEntity, project);
      inherited.set(row, { category_id: shown.category_id, stream_id: shown.stream_id });
    }
    return inherited;
  },

  /**
   * The row as the commit stores it: codes normalized, the related object named by its id, the
   * phase re-anchored to the task's project, and the viewers and owners `importPeople` set.
   */
  sameAsStored: async (rows, context) => {
    const phaseIds = [...new Set(rows.flatMap((row) => [row.parsed.phase_id, row.existingEntity.phase_id]).filter(Boolean))];
    const phases = rows.length === 0 || phaseIds.length === 0 ? [] : await context.manager.query(
      `SELECT id, name, project_id FROM portfolio_project_phases WHERE tenant_id = $1 AND id = ANY($2)`,
      [context.tenantId, phaseIds],
    );
    const phaseById = new Map<string, any>(phases.map((p: any) => [p.id, p]));

    return rows.map((row) => {
      const stored = row.existingEntity;
      const next: Record<string, any> = { ...row.parsed };
      normalizeTaskCodes(next);
      // A name is read at the check (`resolveRelatedObjects`): a name still there on a row that gives
      // no id was not resolved, and is not proven equal. A row that gives the id keeps it, whatever its name.
      if (next._related_object_name && !givesRelatedObjectId(row)) return false;
      const relatedId = next.related_object_id ?? stored.related_object_id;
      delete next._related_object_name;

      // The phase resolver matches names tenant-wide; the commit moves the phase to the task's
      // project. The stored phase is kept when it is that project's phase of the same name.
      const parsedPhase = phaseById.get(next.phase_id);
      const storedPhase = phaseById.get(stored.phase_id);
      if (parsedPhase && storedPhase && parsedPhase.id !== storedPhase.id
        && next.related_object_type === 'project' && parsedPhase.project_id !== relatedId
        && storedPhase.project_id === relatedId
        && String(storedPhase.name).toLowerCase() === String(parsedPhase.name).toLowerCase()) {
        next.phase_id = storedPhase.id;
      }

      delete next._viewer_emails;
      delete next._owner_emails;
      row.compared = next;
      // The object is named, never by its id.
      if (next.related_object_id !== undefined && !sameStoredValue(stored.related_object_id, next.related_object_id)) noteChange(row, 'related_object_name');
      return sameStoredValues(stored, next);
    });
  },

  /**
   * Hook to normalize status, priority_level, related_object_type values and resolve
   * related_object_name to related_object_id before commit.
   * Accepts both codes and common labels for enum fields.
   */
  beforeCommit: async (entities: any[], context: CsvImportContext) => {
    // First pass: normalize enum values
    for (const entity of entities) normalizeTaskCodes(entity);

    // Second pass: resolve related_object_name to related_object_id
    // Group entities by type to batch queries
    const byType = new Map<string, Array<{ entity: any; name: string }>>();

    for (const entity of entities) {
      // Skip if already has an ID or no name provided
      if (entity.related_object_id) {
        // Clean up temporary field
        delete entity._related_object_name;
        continue;
      }

      const name = entity._related_object_name;
      if (!name || !entity.related_object_type) {
        // Validation will catch missing required fields
        delete entity._related_object_name;
        continue;
      }

      const type = entity.related_object_type;
      if (!byType.has(type)) {
        byType.set(type, []);
      }
      byType.get(type)!.push({ entity, name: String(name).trim() });
    }

    // Resolve names to IDs for each type (`relatedObjectIdsByName`: a spend_item names an OPEX line,
    // a contract is also named by its reference).
    for (const [type, items] of byType.entries()) {
      const idOf = await relatedObjectIdsByName(context.manager, context.tenantId, type, items.map((i) => i.name), { viewer: context.viewer });
      if (!idOf) continue;

      // Resolve each entity
      for (const { entity, name } of items) {
        const id = idOf(name);
        if (id) {
          entity.related_object_id = id;
        } else {
          throw new Error(
            `Related object not found: "${name}" (type: ${type}). ` +
            `Make sure the ${type.replace('_', ' ')} exists before importing tasks.`,
          );
        }
        // Clean up temporary field
        delete entity._related_object_name;
      }
    }

    // Re-scope phase_id: the generic FK resolver matches phase names
    // tenant-wide, so a repeated name ("Design", "Build") can resolve to
    // another project's phase. Re-anchor each phase to the task's project.
    const phaseEntities = entities.filter(
      (e) => e.phase_id && e.related_object_type === 'project' && e.related_object_id,
    );
    if (phaseEntities.length > 0) {
      const phaseIds = [...new Set(phaseEntities.map((e) => e.phase_id))];
      const phaseRows = await context.manager.query(
        `SELECT id, name, project_id FROM portfolio_project_phases WHERE tenant_id = $1 AND id = ANY($2)`,
        [context.tenantId, phaseIds],
      );
      const phaseById = new Map<string, any>(phaseRows.map((p: any) => [p.id, p]));
      const misScoped = phaseEntities.filter((e) => {
        const phase = phaseById.get(e.phase_id);
        return phase && phase.project_id !== e.related_object_id;
      });
      if (misScoped.length > 0) {
        const projectIds = [...new Set(misScoped.map((e) => e.related_object_id))];
        const names = [...new Set(misScoped.map((e) => String(phaseById.get(e.phase_id).name).toLowerCase()))];
        const scopedRows = await context.manager.query(
          `SELECT id, name, project_id FROM portfolio_project_phases WHERE tenant_id = $1 AND project_id = ANY($2) AND LOWER(name) = ANY($3)`,
          [context.tenantId, projectIds, names],
        );
        const scopedByKey = new Map<string, string>(
          scopedRows.map((p: any) => [`${p.project_id}|${String(p.name).toLowerCase()}`, p.id]),
        );
        for (const entity of misScoped) {
          const phaseName = String(phaseById.get(entity.phase_id).name);
          const scopedId = scopedByKey.get(`${entity.related_object_id}|${phaseName.toLowerCase()}`);
          if (scopedId) {
            entity.phase_id = scopedId;
          } else {
            throw new Error(
              `Phase "${phaseName}" does not exist in the project of task "${entity.title}". ` +
              `Create the phase in that project first, or clear the phase_name column.`,
            );
          }
        }
      }
    }

    // Linked tasks require related_object_id. The check refuses this on the row
    // (`requireRelatedObject`); this throw stays as a safeguard.
    // Standalone tasks (no related_object_type) are allowed
    for (const entity of entities) {
      const hasType = !!entity.related_object_type;
      const hasId = !!entity.related_object_id;

      if (hasType && !hasId) {
        // Has type but no ID - error, should have been resolved from name
        throw new Error(
          `Task "${entity.title}" has a related_object_type but no related_object_id. ` +
          `Provide either related_object_id or related_object_name to link the task.`,
        );
      }

      // Standalone tasks are valid - no type and no id
    }

    // The viewers and owners are in viewer_ids and owner_ids (`importPeople`); drop the temp props
    // so they never reach save/audit.
    for (const entity of entities) {
      delete entity._viewer_emails;
      delete entity._owner_emails;
    }

    // Assign item_numbers to new entities
    const newEntities = entities.filter(e => !e.item_number);
    if (newEntities.length > 0) {
      const firstNumber = await allocateItemNumbers(
        'task', context.tenantId, newEntities.length, context.manager,
      );
      newEntities.forEach((e, i) => { e.item_number = firstNumber + i; });
    }
  },
};
