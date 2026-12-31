import { BadRequestException } from '@nestjs/common';
import { paged } from '../../common/list-rows';
import { DEADLINE_FIELDS, deadlineRows, GAP_FIELDS, gapRows, readFilters, unreadFields, type RowsQuery } from '../../technologies/reports/end-of-support-rows';
import {
  DEFAULT_HORIZON,
  EndOfSupportService,
  HORIZONS,
  shownEndDate,
  type DeadlineRow,
  type GapRow,
  type ReportOpts,
} from '../../technologies/reports/end-of-support.service';
import { ACTION_TYPES, type ActionReach, type ActionType } from '../../technologies/reports/deadline-actions';
import type { AiApplicationsReach } from './ai-technologies.query';

export { dateMatch, numberMatch, paged, setMatch, textMatch } from '../../common/list-rows';

/**
 * A person KANAP names by an email only, because they have no first or last name, as the assistant
 * and the MCP server name them: never the email (AGENTS.md, names only), never null, which would
 * read as nobody (the budget holder of a cost center, a person in a record's history).
 */
export const AI_PERSON_WITHOUT_NAME = '(person without a name)';

/**
 * The two lists of the End of support report (`technologies/reports/end-of-support.service.ts`),
 * as the assistant and the MCP server read them: `support_gaps` (one row per record to complete)
 * and `support_deadlines` (one row per deadline inside a horizon). Both are read through the
 * screen's service, never a second formula, with the report's rights and the Business
 * Contributor's application scope (`resolveAiApplicationsReach`). The service returns complete,
 * small lists; the screen's filters and sorts apply to them (`technologies/reports/end-of-support-rows.ts`),
 * and they are grouped in memory, here.
 *
 * A row never carries a raw identifier: `subject` is the business reference of the record
 * (`APP-n`, `AST-n`, `TEC-n`) where the record has one, and its name otherwise. Identifiers stay in
 * the item's `id` only.
 */

export type SupportEntityType = 'support_gaps' | 'support_deadlines';
export type SupportRow = GapRow | DeadlineRow;

/**
 * The sentence a result and its two registries share when the caller does not read applications:
 * the report leaves those rows out and its application counts are null, which is not "none".
 */
export const APPLICATIONS_UNREAD_NOTE =
  'Application rows are left out and application counts are null because you do not read applications: this is not "none". A filter on application counts or names is left out.';

/**
 * The sentence a deadlines result and its registry share when the caller reads neither every
 * project, nor every request, nor every task: the action fields are null, which is not "none".
 */
export const ACTIONS_UNREAD_NOTE =
  'Action fields (action_state, actions, action_count, hidden_action_count, other_actions, uncovered_servers, uncovered_server_count) are null because you read neither every project, nor every request, nor every task: this is not "none". A filter on them is left out, as on the screen, and a group on them tells nothing about the deadlines that nothing deals with.';

/** What a deadlines result says of the families of actions the caller does not read whole; null when they read the three. */
export function actionsUnreadNote(read: readonly ActionType[]): string | null {
  const unread = ACTION_TYPES.filter((type) => !read.includes(type));
  if (unread.length === 0) return null;
  if (read.length === 0) return ACTIONS_UNREAD_NOTE;
  return `You do not read every ${unread.join(' nor every ')}: those attached to a deadline are only counted (hidden_action_count), action_state leaves them out ("hidden" when nothing else is attached), and other_actions names none of them. Say so: this is not "none".`;
}

/** The sorts the in-memory lists apply, and the fields they filter on (compared with the registries). */
const sortsOf = (fields: Record<string, { sort?: unknown }>) => new Set(Object.keys(fields).filter((name) => fields[name].sort));
export const GAP_SORTS = sortsOf(GAP_FIELDS);
export const DEADLINE_SORTS = sortsOf(DEADLINE_FIELDS);
export const GAP_FILTER_FIELDS = Object.keys(GAP_FIELDS);
export const DEADLINE_FILTER_FIELDS = [...Object.keys(DEADLINE_FIELDS), 'horizon_months'];

const isDeadline = (row: SupportRow): row is DeadlineRow => 'type' in row && 'date' in row;
const isGap = (row: SupportRow): row is GapRow => 'gap' in row;

/**
 * The horizon the deadlines are read for: the screen's default, or exactly one of its values. A
 * set of several horizons cannot be read as one list, so it is refused rather than guessed.
 */
export function supportHorizon(filters: Record<string, any> | null | undefined): number {
  const model = filters?.horizon_months;
  if (!model || model.filterType !== 'set' || !Array.isArray(model.values)) return DEFAULT_HORIZON;
  const values = model.values
    .filter((entry: unknown): entry is string => typeof entry === 'string')
    .map((entry: string) => Number(entry))
    .filter((entry: number) => (HORIZONS as readonly number[]).includes(entry));
  if (values.length > 1) throw new BadRequestException('horizon_months takes one value: 6, 12, 24 or 36.');
  return values.length ? values[0] : DEFAULT_HORIZON;
}

export function compareText(a: string | null, b: string | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a.localeCompare(b, 'en', { sensitivity: 'base' });
}

export async function listAiSupportGaps(
  service: EndOfSupportService,
  opts: ReportOpts,
  applications: AiApplicationsReach,
  query: RowsQuery & Record<string, any>,
  readAll = false,
): Promise<{ items: GapRow[]; total: number; page: number; limit: number; applications_visible: boolean }> {
  const report = await service.gaps(opts, applications);
  return { ...paged(gapRows(report.items, query), query, readAll), applications_visible: report.applications_visible };
}

export async function listAiSupportDeadlines(
  service: EndOfSupportService,
  opts: ReportOpts,
  applications: AiApplicationsReach,
  reach: ActionReach,
  query: RowsQuery & Record<string, any>,
  readAll = false,
): Promise<{ items: DeadlineRow[]; total: number; page: number; limit: number; applications_visible: boolean; action_types: ActionType[]; unread_filters: string[] }> {
  const report = await service.deadlines({ horizon_months: supportHorizon(query.filters) }, opts, applications, reach);
  // As on the screen, a filter on what the caller does not read is left out: the result says which, with its notes.
  const unread = unreadFields(report);
  const rows = deadlineRows(report.items, { ...query, filters: readFilters(query.filters, unread) });
  return {
    ...paged(rows, query, readAll), applications_visible: report.applications_visible, action_types: report.action_types,
    unread_filters: unread.filter((name) => query.filters?.[name]),
  };
}

/** The filters a result applied and those it left out, the unread ones (`unread_filters`) among the second. */
export function supportFilters(applied: string[], ignored: string[], { unread_filters: unread = [] }: { applications_visible: boolean; unread_filters?: string[] }) {
  return { filters_applied: applied.filter((name) => !unread.includes(name)), filters_ignored: [...ignored, ...unread] };
}

/** The group key of a support row, for the in-memory aggregate. */
export function supportGroupValue(entityType: SupportEntityType, row: SupportRow, groupBy: string): string | null {
  if (isGap(row)) {
    if (groupBy === 'gap') return row.gap;
    if (groupBy === 'subject_type') return row.subject_type;
    return null;
  }
  if (groupBy === 'subject_type') return row.type;
  if (groupBy === 'state') return row.state;
  if (groupBy === 'end_of_support_year') return shownEndDate(row).slice(0, 4);
  if (groupBy === 'action_state') return row.action_state;
  return null;
}

/** What a deadlines result says of the actions: the families read whole, and the sentence when one is not. The gaps name none. */
export function actionsVisibility(result: { applications_visible: boolean; action_types?: ActionType[] }): { action_types_read?: ActionType[]; action_types_note?: string } {
  if (result.action_types === undefined) return {};
  const note = actionsUnreadNote(result.action_types);
  return { action_types_read: result.action_types, ...(note ? { action_types_note: note } : {}) };
}

export type SupportAggregateGroup =
  | { key: string | null; count: number }
  | { key: string | null; value: number | string | null };

/**
 * count, or min/max of the deadline date, per group of the filtered rows (the lists are small:
 * the aggregate is in memory, as the list is).
 */
export function aggregateSupportRows(
  entityType: SupportEntityType,
  rows: SupportRow[],
  groupBy: string,
  fn: 'count' | 'sum' | 'avg' | 'min' | 'max',
  metric: string | null,
): SupportAggregateGroup[] {
  const groups = new Map<string | null, SupportRow[]>();
  for (const row of rows) {
    const key = supportGroupValue(entityType, row, groupBy);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  if (fn === 'count' || !metric) {
    return [...groups.entries()]
      .map(([key, entries]) => ({ key, count: entries.length }))
      .sort((a, b) => b.count - a.count || (a.key == null ? 1 : b.key == null ? -1 : a.key.localeCompare(b.key)));
  }
  const values = [...groups.entries()].map(([key, entries]) => {
    const dates = entries
      .filter((row): row is DeadlineRow => isDeadline(row))
      .map(shownEndDate)
      .filter((date): date is string => !!date)
      .sort();
    const value = dates.length === 0 ? null : fn === 'min' ? dates[0] : dates[dates.length - 1];
    return { key, value };
  });
  return values.sort((a, b) => {
    if (a.value == null || b.value == null) {
      if (a.value != null) return -1;
      if (b.value != null) return 1;
    } else if (a.value !== b.value) {
      return fn === 'min' ? String(a.value).localeCompare(String(b.value)) : String(b.value).localeCompare(String(a.value));
    }
    if (a.key == null) return b.key == null ? 0 : 1;
    if (b.key == null) return -1;
    return a.key.localeCompare(b.key);
  });
}
