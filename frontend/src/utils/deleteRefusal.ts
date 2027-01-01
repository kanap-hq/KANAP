import type { TFunction } from 'i18next';
import { joinNames } from '../pages/working-day-calendars/workingDayCalendarFields';
import { dataAccessSentence, frozenColumnLabel } from './apiErrorMessage';

/**
 * A failed item of a bulk delete. `code`: a refusal the interface translates (`errors:<code>`),
 * with what still uses the item counted per kind (`usages`); `reason` is the English sentence.
 */
export type DeleteFailure = {
  reason?: string;
  /** The server's sentence, on a refusal answered as an error (403 `DATA_ACCESS_LIMITED`). */
  message?: string;
  code?: string;
  usages?: Array<{ type: string; total: number }>;
  /** Values the sentence names besides the counts: a frozen column and its year. */
  params?: Record<string, string | number>;
  /** The applications an asset delete refusal names, in the server's order. */
  applications?: string[];
  /** The connections an asset delete refusal names (reference and name), at most five, in the server's order. */
  connections?: string[];
  /** The interfaces whose jobs run on an asset (reference and name), at most five, in the server's order. */
  interfaces?: string[];
};

/** "2 contracts and 1 application", in the interface language. */
function usageLabels(usages: NonNullable<DeleteFailure['usages']>, t: TFunction): string[] {
  return usages.map(({ type, total }) =>
    t(`common:delete.usages.${type}`, { count: total, defaultValue: `${total} ${type}` }) as string);
}

function usageList(usages: NonNullable<DeleteFailure['usages']>, t: TFunction, language: string): string {
  return joinNames(usageLabels(usages, t), language);
}

/** The names a refusal carries (applications, servers), at most three then "and 2 others". */
const NAMED_USAGES = 3;
/** Connections named on an asset refusal, then "and N more". The server sends at most this many. */
const NAMED_CONNECTIONS = 5;

function cleanNames(names: string[] | undefined): string[] {
  return (names ?? []).map((name) => String(name ?? '')).filter(Boolean);
}

export function firstThreeNames(records: string[] | undefined, t: TFunction, language: string): string | null {
  const names = cleanNames(records);
  if (names.length === 0) return null;
  const shown = names.slice(0, NAMED_USAGES);
  const left = names.length - shown.length;
  return joinNames(
    left > 0 ? [...shown, t('common:delete.usages.others', { count: left }) as string] : shown,
    language,
  );
}

/** Up to five names (connections, a department's applications), then "and N more" for the others. */
function firstFiveNames(records: string[] | undefined, total: number, t: TFunction, language: string): string | null {
  const names = cleanNames(records);
  if (names.length === 0) return null;
  const shown = names.slice(0, NAMED_CONNECTIONS);
  const left = Math.max(total, names.length) - shown.length;
  if (left <= 0) return joinNames(shown, language);
  return `${shown.join(', ')} ${t('common:delete.assetWarning.more', { count: left }) as string}`;
}

function namedUsage(
  usage: { type: string; total: number },
  applications: string[] | undefined,
  connections: string[] | undefined,
  interfaces: string[] | undefined,
  t: TFunction,
  language: string,
): string {
  const label = t(`common:delete.usages.${usage.type}`, { count: usage.total, defaultValue: `${usage.total} ${usage.type}` }) as string;
  const names = usage.type === 'app_assignments'
    ? firstThreeNames(applications, t, language)
    : usage.type === 'connections'
      ? firstFiveNames(connections, usage.total, t, language)
      : usage.type === 'interface_jobs'
        ? firstFiveNames(interfaces, usage.total, t, language)
        : usage.type === 'applications'
          ? firstFiveNames(applications, usage.total, t, language)
          : null;
  return names ? `${label} (${names})` : label;
}

/**
 * What uses a record, counted per kind, with the applications, connections and interfaces named when the
 * server sends them (`ASSET_IN_USE`: "1 connection (CONN-4 · Paris to Gouda)").
 */
export function refusalUsages(
  usages: DeleteFailure['usages'] | null | undefined,
  applications: string[] | undefined,
  t: TFunction,
  language: string,
  connections?: string[],
  interfaces?: string[],
): string {
  return joinNames(
    (usages ?? []).map((usage) => namedUsage(usage, applications, connections, interfaces, t, language)),
    language,
  );
}

/** Refusals whose applications choose the department rather than use it: their sentence says so apart. */
const CHOSEN_BY_APPLICATIONS = new Set(['DEPARTMENT_IN_USE', 'DEPARTMENT_MOVE_IN_USE']);

/**
 * The values a refusal's sentence takes for its counts (`count`, `{{usages}}`). A department's
 * applications are worded apart (`{{applications}}`, "chosen by 3 applications (APP-7 · CRM)"),
 * with the sentence of the context `applications` (nothing else) or `with_applications`.
 */
export function refusalSentenceParams(
  code: string | undefined,
  usages: DeleteFailure['usages'] | null | undefined,
  applications: string[] | undefined,
  t: TFunction,
  language: string,
  connections?: string[],
  interfaces?: string[],
): Record<string, unknown> {
  if (!usages || usages.length === 0) return {};
  const chosen = CHOSEN_BY_APPLICATIONS.has(code ?? '') ? usages.find((usage) => usage.type === 'applications') : undefined;
  if (!chosen) return { ...usageTotal(usages), usages: refusalUsages(usages, applications, t, language, connections, interfaces) };
  const others = usages.filter((usage) => usage !== chosen);
  return {
    ...usageTotal(usages),
    usages: refusalUsages(others, applications, t, language, connections, interfaces),
    applications: refusalUsages([chosen], applications, t, language),
    context: others.length > 0 ? 'with_applications' : 'applications',
  };
}

/**
 * How many records hold the item, all kinds together: the count its sentence agrees with
 * ("Move it first" for one, "Move them first" for more). Absent without usages.
 */
export function usageTotal(usages: DeleteFailure['usages'] | null | undefined): { count: number } | Record<string, never> {
  const total = (usages ?? []).reduce((sum, usage) => sum + (Number(usage.total) || 0), 0);
  return total > 0 ? { count: total } : {};
}

/** What makes the delete of an item refused, counted: "2 contracts and 1 application". */
export function refusalCounts(failure: DeleteFailure, t: TFunction, language: string): string {
  return usageList(failure.usages ?? [], t, language);
}

/** What a delete removes, then its links, in one list: "its description, 2 deployments and its links". */
export function removedWithLinks(usages: NonNullable<DeleteFailure['usages']>, links: string, t: TFunction, language: string): string {
  return joinNames([...usageLabels(usages, t), links], language);
}

/** Why an item was not deleted, in the interface language when the server gave a code. */
export function deleteFailureReason(failure: DeleteFailure, t: TFunction, language: string): string {
  const reason = failure.reason ?? '';
  if (!failure.code) return reason;
  // A data access refusal carries its sentence, translated as every refusal of that code is.
  if (failure.code === 'DATA_ACCESS_LIMITED') {
    const sentence = failure.message ?? reason;
    return dataAccessSentence(sentence, t as never) ?? sentence;
  }
  const params: Record<string, unknown> = { ...(failure.params ?? {}) };
  // A frozen column (`BUDGET_LINE_FROZEN`) is named in the screen's language.
  if (typeof params.columnKey === 'string' || typeof params.columnName === 'string') params.column = frozenColumnLabel(t, params);
  return t(`errors:${failure.code}`, {
    ...params,
    usages: refusalUsages(failure.usages, failure.applications, t, language, failure.connections, failure.interfaces),
    ...refusalSentenceParams(failure.code, failure.usages, failure.applications, t, language, failure.connections, failure.interfaces),
    defaultValue: reason,
  }) as string;
}

/**
 * What the delete of an asset would take with it, as the delete check answers it
 * (`POST /assets/delete-check`): the clusters it belongs to, the members it holds as a cluster, the
 * applications it stops hosting through those clusters, and its relations (the first ones named,
 * `relations_total` counts them all). A warning never refuses.
 */
export type AssetDeleteWarning = {
  id: string;
  name: string;
  member_of: Array<{ id: string; name: string }>;
  member_count: number;
  stops_hosting: string[];
  relations: Array<{ id: string; name: string; relation_type: string; direction: string }>;
  relations_total: number;
};

/** The names a warning line lists before "and n more". */
const WARNED_NAMES = 3;

/** One short line per case of an asset's warning: its clusters, the applications it stops hosting, its members, its links. */
export function assetDeleteWarningLines(warning: AssetDeleteWarning, t: TFunction, language: string): string[] {
  const lines: string[] = [];
  if (warning.member_of.length > 0) {
    lines.push(t('common:delete.assetWarning.memberOf', {
      count: warning.member_of.length,
      names: joinNames(warning.member_of.map((cluster) => cluster.name), language),
    }) as string);
  }
  const stopsHosting = warning.stops_hosting ?? [];
  if (stopsHosting.length > 0) {
    const shown = stopsHosting.slice(0, WARNED_NAMES);
    const left = stopsHosting.length - shown.length;
    const names = left > 0
      ? `${shown.join(', ')} ${t('common:delete.assetWarning.more', { count: left }) as string}`
      : joinNames(shown, language);
    lines.push(t('common:delete.assetWarning.stopsHosting', { names }) as string);
  }
  if (warning.member_count > 0) {
    lines.push(t('common:delete.assetWarning.hasMembers', { count: warning.member_count }) as string);
  }
  if (warning.relations_total > 0) {
    const distinct = Array.from(new Set(warning.relations.map((relation) => relation.name)));
    const shown = distinct.slice(0, WARNED_NAMES);
    // The links to the names shown; the others (more names, or links past the ones listed) are counted.
    const shownLinks = warning.relations.filter((relation) => shown.includes(relation.name)).length;
    const left = warning.relations_total - shownLinks;
    const names = left > 0
      ? `${shown.join(', ')} ${t('common:delete.assetWarning.more', { count: left }) as string}`
      : joinNames(shown, language);
    lines.push(t('common:delete.assetWarning.links', { count: warning.relations_total, names }) as string);
  }
  return lines;
}
