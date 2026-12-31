import { BadRequestException } from '@nestjs/common';
import type { CsvLanguage } from '../../common/csv-sheet/types';
import { setMatch } from '../../common/list-rows';
import { fillLabel, type ReportCell, type ReportColumn, type ReportExport } from '../../common/report-export';
import { ACTION_STATES } from './deadline-actions';
import { END_OF_SUPPORT_EXPORT_LABELS, type EndOfSupportExportLabels } from './end-of-support-export-labels';
import { deadlineRows, gapRows, lastActionEnd, unreadFields, type RowsQuery } from './end-of-support-rows';
import { DEADLINE_STATES, DEADLINE_TYPES, GAP_KINDS, shownEndDate, type DeadlineRow, type EndOfSupportService, type GapRow } from './end-of-support.service';

/**
 * One of the two lists as a report table export (common/report-export): the rows of the screen, filtered
 * and sorted as there, and the columns shown, in the screen's words. A column of the screen that shows
 * several things of a record (its reference and its name, what deals with a deadline) gives one column each.
 */

/** The columns a list column gives in the file: header, kind and cell. */
type FileColumn<T> = ReportColumn & { cell: (row: T) => ReportCell };
type FileColumns<T> = Record<string, Array<FileColumn<T>>>;

const day = (iso: string | null): ReportCell => (iso ? { kind: 'date', iso } : null);
const count = (value: number | null): ReportCell => (value === null ? null : { kind: 'number', value });
const names = (records: ReadonlyArray<{ name: string }> | null) => (records ?? []).map(({ name }) => name).join(', ');

const deadlineColumns = (labels: EndOfSupportExportLabels): FileColumns<DeadlineRow> => ({
  subject_type: [{ header: labels.type, kind: 'text', cell: (row) => labels[`type_${row.type}`] }],
  subject_name: [
    { header: labels.reference, kind: 'text', cell: (row) => row.item_reference },
    { header: labels.item, kind: 'text', cell: (row) => row.item_name },
  ],
  version: [{ header: labels.version, kind: 'text', cell: (row) => row.version ?? (row.milestone ? labels[`milestone_${row.milestone}`] : null) }],
  date: [{ header: labels.date, kind: 'date', cell: (row) => day(shownEndDate(row)) }],
  state: [{ header: labels.state, kind: 'text', cell: (row) => labels[`state_${row.state}`] }],
  extended_support_end: [{ header: labels.extendedEnd, kind: 'date', cell: (row) => day(row.extended_support_end) }],
  action_state: [
    { header: labels.actionReferences, kind: 'text', cell: (row) => (row.actions ?? []).map(({ reference }) => reference).join(', ') },
    { header: labels.actionNames, kind: 'text', cell: (row) => names(row.actions) },
    { header: labels.action_hidden, kind: 'number', cell: (row) => count(row.hidden_actions || null) },
    { header: labels.actionState, kind: 'text', cell: (row) => (row.action_state ? labels[`action_${row.action_state}`] : null) },
  ],
  action_end: [{ header: labels.latestEnd, kind: 'date', cell: (row) => day(lastActionEnd(row)) }],
  uncovered_servers: [{ header: labels.action_uncovered, kind: 'text', cell: (row) => names(row.uncovered_servers) }],
  server_count: [{ header: labels.servers, kind: 'number', cell: (row) => count(row.server_count) }],
  application_count: [{ header: labels.applications, kind: 'number', cell: (row) => count(row.application_count) }],
  servers: [{ header: labels.serverNames, kind: 'text', cell: (row) => names(row.servers) }],
  applications: [{ header: labels.applicationNames, kind: 'text', cell: (row) => names(row.applications) }],
});

const RECORD_LABELS = { application: 'type_application', asset: 'record_asset', technology: 'type_technology' } as const;

const gapColumns = (labels: EndOfSupportExportLabels): FileColumns<GapRow> => ({
  gap: [{ header: labels.missing, kind: 'text', cell: (row) => labels[`gap_${row.gap}`] }],
  subject_type: [{ header: labels.recordType, kind: 'text', cell: (row) => labels[RECORD_LABELS[row.subject_type]] }],
  subject_name: [
    { header: labels.reference, kind: 'text', cell: (row) => row.subject_reference },
    { header: labels.record, kind: 'text', cell: (row) => row.subject_name },
  ],
  related: [{ header: labels.linkedTo, kind: 'text', cell: (row) => row.related_name }],
  version: [{ header: labels.version, kind: 'text', cell: (row) => row.version }],
});

/** `fields`: the columns shown, in their order; none named, every one the caller may read. */
function shownColumns<T>(columns: FileColumns<T>, asked: unknown, unread: readonly string[]): Array<FileColumn<T>> {
  const wanted = asked ? String(asked).split(',') : Object.keys(columns);
  const unknown = wanted.filter((name) => !Object.hasOwn(columns, name));
  if (unknown.length > 0) throw new BadRequestException(`Unknown column: ${unknown.join(', ')}.`);
  return wanted.filter((name) => !unread.includes(name)).flatMap((name) => columns[name]);
}

/** What was asked of the rows, in the screen's words: the choices of a column, the names of the other columns filtered, the search. */
function filterParameters(labels: EndOfSupportExportLabels, columns: FileColumns<any>, choices: Record<string, Record<string, string>>, { filters, q }: RowsQuery): Array<[string, string]> {
  const filtered = Object.entries(filters ?? {}).filter(([name, model]) => model && Object.hasOwn(columns, name));
  const headerOf = (name: string) => (name === 'action_state' ? labels.actionFilter : columns[name][columns[name].length - 1].header);
  const others = filtered.filter(([name]) => !choices[name]).map(([name]) => headerOf(name));
  return [
    ...filtered.filter(([name]) => choices[name]).map(([name, model]): [string, string] => [
      headerOf(name), Object.entries(choices[name]).filter(([value]) => setMatch(value, model)).map(([, label]) => label).join(', '),
    ]),
    ...(others.length > 0 ? [[labels.otherFilters, others.join(', ')] as [string, string]] : []),
    ...(String(q ?? '').trim() ? [[labels.search, String(q).trim()] as [string, string]] : []),
  ];
}

const table = <T>(key: string, sheet: string, columns: Array<FileColumn<T>>, rows: T[]) => ({
  key, sheet, columns: columns.map(({ header, kind }) => ({ header, kind })), rows: rows.map((row) => columns.map(({ cell }) => cell(row))),
});

export function deadlinesExport(report: Awaited<ReturnType<EndOfSupportService['deadlines']>>, query: RowsQuery & { fields?: unknown }, language: CsvLanguage): ReportExport {
  const labels = END_OF_SUPPORT_EXPORT_LABELS[language];
  const columns = deadlineColumns(labels);
  const choices = {
    subject_type: Object.fromEntries(DEADLINE_TYPES.map((type) => [type, labels[`type_${type}`]])),
    state: Object.fromEntries(DEADLINE_STATES.map((state) => [state, labels[`state_${state}`]])),
    action_state: Object.fromEntries([...ACTION_STATES, 'uncovered' as const].map((state) => [state, labels[`action_${state}`]])),
  };
  const months = fillLabel(report.horizon_months === 1 ? labels.monthsOne : labels.monthsOther, 'count', String(report.horizon_months));
  return {
    fileBase: `end-of-support-${report.horizon_months}-months`,
    limited: false,
    parameters: [[labels.view, labels.deadlinesSheet], [labels.horizon, months], ...filterParameters(labels, columns, choices, query)],
    tables: [table('deadlines', labels.deadlinesSheet, shownColumns(columns, query.fields, unreadFields(report)), deadlineRows(report.items, query))],
  };
}

export function gapsExport(rows: GapRow[], query: RowsQuery & { fields?: unknown }, language: CsvLanguage): ReportExport {
  const labels = END_OF_SUPPORT_EXPORT_LABELS[language];
  const columns = gapColumns(labels);
  const choices = {
    gap: Object.fromEntries(GAP_KINDS.map((gap) => [gap, labels[`gap_${gap}`]])),
    subject_type: Object.fromEntries(Object.entries(RECORD_LABELS).map(([type, key]) => [type, labels[key]])),
  };
  return {
    fileBase: 'end-of-support-gaps',
    limited: false,
    parameters: [[labels.view, labels.gapsSheet], ...filterParameters(labels, columns, choices, query)],
    tables: [table('gaps', labels.gapsSheet, shownColumns(columns, query.fields, []), gapRows(rows, query))],
  };
}
