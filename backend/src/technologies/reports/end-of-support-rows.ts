import { dateMatch, eachCondition, filterRows, numberMatch, setMatch, sortRows, textMatch, type RowField } from '../../common/list-rows';
import { parsePagination } from '../../common/pagination';
import { ACTION_STATES } from './deadline-actions';
import { DEADLINE_STATES, DEADLINE_TYPES, GAP_KINDS, shownEndDate, type DeadlineRow, type GapRow } from './end-of-support.service';

/**
 * The fields of the two lists of the End of support report: what a filter compares and what a sort orders
 * for each. One definition for the screen, its export, the assistant and the MCP server.
 */

/** The reference of a server, application, technology, project, request or task, as the screens and the cards write it. */
const REFERENCE_RE = /^(?:APP|AST|TEC|PRJ|REQ|T)-\d+$/i;
type Named = { reference: string | null; name: string | null };

const isNegative = (one: any) => /^not(?!Blank)/.test(one?.type);

/**
 * A text filter on a record, by its name; a whole reference also finds the record that has it (`APP-1`,
 * never `APP-12`), beside a server whose name reads as one.
 */
function namedMatch({ reference, name }: Named, model: any): boolean {
  return eachCondition(model, (one) => {
    const byName = textMatch(name, one);
    if (/lank$/.test(one?.type) || !REFERENCE_RE.test(String(one?.filter ?? '').trim())) return byName;
    return isNegative(one)
      ? byName && textMatch(reference, { ...one, type: 'notEqual' })
      : byName || textMatch(reference, { ...one, type: 'equals' });
  });
}

/** A text filter on several records: one of them is enough; for "does not contain" and "not equal", none may be the one named. */
function someNamedMatch(records: readonly Named[] | null, model: any): boolean {
  return eachCondition(model, (one) => {
    if (/lank$/.test(one?.type)) return (one.type === 'blank') === !records?.length;
    if (isNegative(one)) return (records ?? []).every((record) => namedMatch(record, one));
    return !String(one?.filter ?? '').trim() || (records ?? []).some((record) => namedMatch(record, one));
  });
}

const rank = (order: readonly string[], value: string | null) => (value === null ? null : order.indexOf(value));
const namesOf = (records: readonly { name: string }[] | null) => (records ?? []).map(({ name }) => name).join(', ');
const text = <T>(value: (row: T) => string | null): RowField<T> => ({ match: (row, model) => textMatch(value(row), model), sort: value });
const number = <T>(value: (row: T) => number | null): RowField<T> => ({ match: (row, model) => numberMatch(value(row), model), sort: value });
const date = <T>(value: (row: T) => string | null): RowField<T> => ({ match: (row, model) => dateMatch(value(row), model), sort: value });
/** One of `order`, sorted in that order. */
const choice = <T>(order: readonly string[], value: (row: T) => string | null): RowField<T> => ({
  match: (row, model) => setMatch(value(row), model),
  sort: (row) => rank(order, value(row)),
});

/** The servers left out of what is planned: with nothing planned, the state says so already. */
const leavesServersOut = (row: DeadlineRow) => row.action_state !== 'none' && !!row.uncovered_servers?.length;

/** The last planned end of what deals with a deadline. */
export const lastActionEnd = (row: DeadlineRow) =>
  (row.actions ?? []).reduce<string | null>((last, { end }) => (end && (!last || end > last) ? end : last), null);

export const DEADLINE_FIELDS: Record<string, RowField<DeadlineRow>> = {
  subject_type: choice(DEADLINE_TYPES, (row) => row.type),
  subject: { match: (row, model) => namedMatch({ reference: row.item_reference, name: row.item_name }, model), sort: (row) => row.item_reference ?? row.item_name },
  subject_name: { match: (row, model) => namedMatch({ reference: row.item_reference, name: row.item_name }, model), sort: (row) => row.item_name },
  version: text((row) => row.version),
  milestone: choice(['end_of_life', 'support_contract'], (row) => row.milestone),
  date: date(shownEndDate),
  end_of_support_year: { match: (row, model) => setMatch(shownEndDate(row).slice(0, 4), model) },
  state: choice(DEADLINE_STATES, (row) => row.state),
  standard_support_end: date((row) => row.standard_support_end),
  extended_support_end: date((row) => row.extended_support_end),
  server_count: number((row) => row.server_count),
  servers: { match: (row, model) => textMatch(namesOf(row.servers), model) },
  application_count: number((row) => row.application_count),
  applications: { match: (row, model) => textMatch(namesOf(row.applications), model) },
  // The states, and "uncovered": what is planned leaves servers out, whatever the state.
  action_state: {
    match: (row, model) => setMatch(leavesServersOut(row) ? [row.action_state, 'uncovered'] : row.action_state, model),
    sort: (row) => rank(ACTION_STATES, row.action_state),
  },
  actions: { match: (row, model) => someNamedMatch(row.actions, model) },
  action_count: number((row) => row.actions?.length ?? null),
  action_end: date(lastActionEnd),
  hidden_action_count: number((row) => row.hidden_actions),
  other_actions: { match: (row, model) => someNamedMatch(row.other_actions, model) },
  uncovered_servers: { match: (row, model) => textMatch(namesOf(row.uncovered_servers), model) },
  uncovered_server_count: number((row) => row.uncovered_servers?.length ?? null),
};

export const GAP_FIELDS: Record<string, RowField<GapRow>> = {
  gap: choice(GAP_KINDS, (row) => row.gap),
  subject_type: choice(['application', 'asset', 'technology'], (row) => row.subject_type),
  subject: { match: (row, model) => namedMatch({ reference: row.subject_reference, name: row.subject_name }, model), sort: (row) => row.subject_reference ?? row.subject_name },
  subject_name: { match: (row, model) => namedMatch({ reference: row.subject_reference, name: row.subject_name }, model), sort: (row) => row.subject_name },
  related: { match: (row, model) => namedMatch({ reference: row.related_reference, name: row.related_name }, model), sort: (row) => row.related_name },
  related_type: choice(['asset', 'application'], (row) => row.related_type),
  version: text((row) => row.version),
};

/** The fields that say nothing to a caller who does not read the applications, or no family of actions: null, which is not "none". */
export const APPLICATION_FIELDS = ['application_count', 'applications'] as const;
export const ACTION_FIELDS = Object.keys(DEADLINE_FIELDS).filter((name) => /^(?:hidden_|other_)?action|^uncovered_/.test(name));

export const unreadFields = (report: { applications_visible: boolean; action_types?: readonly unknown[] }): string[] =>
  [...(report.applications_visible ? [] : APPLICATION_FIELDS), ...(report.action_types?.length === 0 ? ACTION_FIELDS : [])];

/** The choices that speak of applications: a caller who reads none has no such row, which is not "none". */
const APPLICATION_CHOICES: Record<string, readonly string[]> = {
  subject_type: ['application'], related_type: ['application'], gap: ['application_without_server', 'sso_application_without_identity'],
};

export type Filters = Record<string, any>;

/** The filters without those on fields the caller does not read: they would empty the list, which would read as "none". */
export const readFilters = (filters: Filters | null | undefined, unread: readonly string[]): Filters =>
  Object.fromEntries(Object.entries(filters ?? {}).filter(([name]) => !unread.includes(name)));

export type RowsQuery = { filters?: Filters | null; sort?: unknown; q?: unknown };

/** What the quick search reads: "PostgreSQL 13", as a deadline is named, and the references. */
const searched = (values: ReadonlyArray<string | null>, q: unknown) => {
  const model = { type: 'contains', filter: String(q ?? '') };
  return !model.filter.trim() || values.some((value) => textMatch(value, model));
};

export function deadlineRows(rows: readonly DeadlineRow[], { filters, sort, q }: RowsQuery): DeadlineRow[] {
  const found = rows.filter((row) => searched([`${row.item_name} ${row.version ?? ''}`, row.item_reference], q));
  return sortRows(filterRows(found, DEADLINE_FIELDS, filters), DEADLINE_FIELDS, sort);
}

export function gapRows(rows: readonly GapRow[], { filters, sort, q }: RowsQuery): GapRow[] {
  const found = rows.filter((row) => searched([row.subject_name, row.subject_reference, row.related_reference, row.related_name, row.version], q));
  return sortRows(filterRows(found, GAP_FIELDS, filters), GAP_FIELDS, sort);
}

/**
 * What a request asks of the rows (`filters`, the grid's models as JSON, `sort` and `q`), less what the
 * caller of `report` does not read: the fields (`readFilters`), and the choices about applications, a
 * filter that ticks nothing else being left out.
 */
export function rowsQueryOf(query: Record<string, unknown>, report: { applications_visible: boolean; action_types?: readonly unknown[] }): RowsQuery {
  const { filters, sort, q } = parsePagination(query);
  const read = Object.entries(readFilters(filters, unreadFields(report))).flatMap(([name, model]) => {
    const unread = report.applications_visible ? [] : APPLICATION_CHOICES[name] ?? [];
    if (model?.mode === 'exclude' || !Array.isArray(model?.values) || !model.values.some((value: unknown) => unread.includes(String(value)))) return [[name, model]];
    const values = model.values.filter((value: unknown) => !unread.includes(String(value)));
    return values.length > 0 ? [[name, { ...model, values }]] : [];
  });
  return { sort: `${sort.field}:${sort.direction}`, q, filters: Object.fromEntries(read) };
}
