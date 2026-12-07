import { formatItemRef } from '../../utils/item-ref';
import type { RelatedKind } from './taskWorkspaceOrigin';
import type { TaskStatus } from './task.constants';
import { ACTIVE_TASK_STATUSES, TASK_STATUS_OPTIONS } from './task.constants';

/** The tasks of the phase-less part of a project, in the phase filter. */
export const PROJECT_LEVEL_PHASE = 'project-level';

/**
 * The filters of a record's tasks tab, in the address as `taskStatus=open,in_progress` and
 * `taskPhase=<phase id>,project-level`. Nothing ticked: every status, every phase.
 */
export type EntityTaskListFilters = {
  statuses: TaskStatus[];
  /** Phase ids, and `project-level` for the tasks without a phase. */
  phases: string[];
};

export type EntityTaskListItem = {
  id: string;
  item_number?: number | null;
  status: string;
  phase_id?: string | null;
};

export type EntityTaskListNav = {
  index: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  prevId: string | null;
  nextId: string | null;
};

export const ENTITY_TASK_LIST_QUERY_KEYS = ['taskStatus', 'taskPhase'] as const;

export const DEFAULT_ENTITY_TASK_LIST_FILTERS: EntityTaskListFilters = {
  statuses: [],
  phases: [],
};

const TASK_STATUS_VALUES = new Set<string>(TASK_STATUS_OPTIONS.map((option) => option.value));

// A budget line of either nature is read on the neutral route: the OPEX-only route answers 404 for
// a line that has just become CAPEX. The single table of these addresses (reads and creations).
const ENTITY_TASKS_ENDPOINTS: Record<RelatedKind, (id: string) => string> = {
  project: (id) => `/portfolio/projects/${id}/tasks`,
  spend_item: (id) => `/budget-lines/${id}/tasks`,
  capex_item: (id) => `/budget-lines/${id}/tasks`,
  contract: (id) => `/contracts/${id}/tasks`,
  incident: (id) => `/incidents/${id}/tasks`,
};

export function entityTasksQueryKey(kind: RelatedKind, id: string): [string, string] {
  return [`${kind}-tasks`, id];
}

export function entityTasksEndpoint(kind: RelatedKind, id: string): string {
  return ENTITY_TASKS_ENDPOINTS[kind](id);
}

/** The comma separated values of an address parameter, each once; `all` or nothing: none. */
function listParam(value: string | null | undefined): string[] {
  const parts = (value || '').split(',').map((part) => part.trim()).filter((part) => part && part !== 'all');
  return [...new Set(parts)];
}

/**
 * The statuses of `taskStatus`, in the order of the list; `active` (the form of a link made when the
 * filter took one value) stands for the four active statuses, and an unknown value is dropped.
 */
export function sanitizeEntityTaskStatuses(value: string | null | undefined): TaskStatus[] {
  const named = new Set(listParam(value).flatMap((part) => (part === 'active' ? ACTIVE_TASK_STATUSES : [part])));
  return TASK_STATUS_OPTIONS.map((option) => option.value).filter((status) => named.has(status) && TASK_STATUS_VALUES.has(status));
}

export function sanitizeEntityTaskPhases(value: string | null | undefined): string[] {
  return listParam(value);
}

export function parseEntityTaskListFilters(search: URLSearchParams): EntityTaskListFilters {
  return {
    statuses: sanitizeEntityTaskStatuses(search.get('taskStatus')),
    phases: sanitizeEntityTaskPhases(search.get('taskPhase')),
  };
}

function writeEntityTaskListFilters(to: URLSearchParams, filters: EntityTaskListFilters): void {
  if (filters.statuses.length > 0) to.set('taskStatus', filters.statuses.join(','));
  else to.delete('taskStatus');
  if (filters.phases.length > 0) to.set('taskPhase', filters.phases.join(','));
  else to.delete('taskPhase');
}

export function applyEntityTaskListFilters(
  search: URLSearchParams,
  filters: EntityTaskListFilters,
): URLSearchParams {
  const next = new URLSearchParams(search);
  writeEntityTaskListFilters(next, filters);
  return next;
}

export function copyEntityTaskListFilters(from: URLSearchParams, to: URLSearchParams): void {
  writeEntityTaskListFilters(to, parseEntityTaskListFilters(from));
}

export function entityTaskListFiltersSearch(search: URLSearchParams): string {
  const next = new URLSearchParams();
  copyEntityTaskListFilters(search, next);
  return next.toString();
}

export function filterEntityTasks<T extends EntityTaskListItem>(
  tasks: T[],
  filters: EntityTaskListFilters,
): T[] {
  return tasks.filter((task) => {
    if (filters.statuses.length > 0 && !(filters.statuses as string[]).includes(task.status)) return false;
    if (filters.phases.length > 0 && !filters.phases.includes(task.phase_id ?? PROJECT_LEVEL_PHASE)) return false;
    return true;
  });
}

function taskNavId(task: EntityTaskListItem): string {
  if (task.item_number != null) return formatItemRef('task', task.item_number);
  return task.id;
}

const SINGLETON_NAV: EntityTaskListNav = {
  index: 0,
  total: 1,
  hasPrev: false,
  hasNext: false,
  prevId: null,
  nextId: null,
};

export function navFromTaskList(
  currentId: string,
  tasks: EntityTaskListItem[],
  options?: { isLoading?: boolean },
): EntityTaskListNav {
  if (options?.isLoading || !currentId) return SINGLETON_NAV;

  const rawIdx = tasks.findIndex((task) => (
    task.id === currentId
    || (task.item_number != null && formatItemRef('task', task.item_number) === currentId)
  ));
  if (rawIdx < 0) return SINGLETON_NAV;

  return {
    index: rawIdx,
    total: tasks.length,
    hasPrev: rawIdx > 0,
    hasNext: rawIdx < tasks.length - 1,
    prevId: rawIdx > 0 ? taskNavId(tasks[rawIdx - 1]) : null,
    nextId: rawIdx < tasks.length - 1 ? taskNavId(tasks[rawIdx + 1]) : null,
  };
}
