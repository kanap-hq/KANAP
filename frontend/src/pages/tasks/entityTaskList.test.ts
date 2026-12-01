import { describe, expect, it } from 'vitest';
import {
  applyEntityTaskListFilters,
  filterEntityTasks,
  navFromTaskList,
  parseEntityTaskListFilters,
} from './entityTaskList';

const tasks = [
  { id: 'a', item_number: 10, status: 'open', phase_id: null },
  { id: 'b', item_number: 11, status: 'done', phase_id: 'phase-1' },
  { id: 'c', item_number: 12, status: 'in_progress', phase_id: 'phase-1' },
  { id: 'd', item_number: null, status: 'cancelled', phase_id: 'phase-2' },
];

describe('parse / apply entity task list filters', () => {
  it('defaults to every status and every phase', () => {
    expect(parseEntityTaskListFilters(new URLSearchParams())).toEqual({ statuses: [], phases: [] });
    expect(parseEntityTaskListFilters(new URLSearchParams('taskStatus=nope&taskPhase='))).toEqual({ statuses: [], phases: [] });
    expect(parseEntityTaskListFilters(new URLSearchParams('taskStatus=all&taskPhase=all'))).toEqual({ statuses: [], phases: [] });
  });

  it('opens the one-value addresses made before the filters took several', () => {
    expect(parseEntityTaskListFilters(new URLSearchParams('taskStatus=open&taskPhase=project-level'))).toEqual({
      statuses: ['open'],
      phases: ['project-level'],
    });
    // `active` stands for the four active statuses.
    expect(parseEntityTaskListFilters(new URLSearchParams('taskStatus=active')).statuses)
      .toEqual(['open', 'in_progress', 'pending', 'in_testing']);
  });

  it('reads several values comma separated, each once, the statuses in the order of the list', () => {
    expect(parseEntityTaskListFilters(new URLSearchParams('taskStatus=done,open,nope,open,active&taskPhase=phase-1,project-level,phase-1'))).toEqual({
      statuses: ['open', 'in_progress', 'pending', 'in_testing', 'done'],
      phases: ['phase-1', 'project-level'],
    });
  });

  it('round-trips non-default filters and omits defaults', () => {
    const applied = applyEntityTaskListFilters(new URLSearchParams('sort=name:ASC'), {
      statuses: ['open', 'in_progress'],
      phases: ['phase-1', 'project-level'],
    });
    expect(applied.get('sort')).toBe('name:ASC');
    expect(applied.get('taskStatus')).toBe('open,in_progress');
    expect(applied.get('taskPhase')).toBe('phase-1,project-level');
    expect(parseEntityTaskListFilters(applied)).toEqual({ statuses: ['open', 'in_progress'], phases: ['phase-1', 'project-level'] });

    const cleared = applyEntityTaskListFilters(applied, { statuses: [], phases: [] });
    expect(cleared.get('taskStatus')).toBeNull();
    expect(cleared.get('taskPhase')).toBeNull();
    expect(cleared.get('sort')).toBe('name:ASC');
  });
});

describe('filterEntityTasks', () => {
  const ids = (filters: { statuses: any[]; phases: string[] }) => filterEntityTasks(tasks, filters).map((task) => task.id);

  it('keeps every task when nothing is ticked', () => {
    expect(ids({ statuses: [], phases: [] })).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps the tasks of any status ticked', () => {
    expect(ids({ statuses: ['open'], phases: [] })).toEqual(['a']);
    expect(ids({ statuses: ['open', 'in_progress', 'pending', 'in_testing'], phases: [] })).toEqual(['a', 'c']);
    expect(ids({ statuses: ['open', 'cancelled'], phases: [] })).toEqual(['a', 'd']);
  });

  it('keeps the tasks of any phase ticked, project-level for those without one', () => {
    expect(ids({ statuses: [], phases: ['project-level'] })).toEqual(['a']);
    expect(ids({ statuses: [], phases: ['project-level', 'phase-2'] })).toEqual(['a', 'd']);
  });

  it('filters phases and statuses together', () => {
    expect(ids({ statuses: ['in_progress'], phases: ['phase-1'] })).toEqual(['c']);
    expect(ids({ statuses: ['in_progress', 'cancelled'], phases: ['phase-1', 'phase-2'] })).toEqual(['c', 'd']);
  });
});

describe('navFromTaskList', () => {
  it('walks the filtered array in display order and prefers T-n', () => {
    const visible = filterEntityTasks(tasks, parseEntityTaskListFilters(new URLSearchParams('taskStatus=active')));
    expect(navFromTaskList('a', visible)).toEqual({
      index: 0,
      total: 2,
      hasPrev: false,
      hasNext: true,
      prevId: null,
      nextId: 'T-12',
    });
    expect(navFromTaskList('c', visible).prevId).toBe('T-10');
  });

  it('falls back to the raw id when item_number is missing', () => {
    expect(navFromTaskList('d', [tasks[3]])).toMatchObject({
      index: 0,
      total: 1,
      prevId: null,
      nextId: null,
    });
  });

  it('returns 1 of 1 when the current task is missing or the list is loading', () => {
    expect(navFromTaskList('missing', tasks)).toEqual({
      index: 0,
      total: 1,
      hasPrev: false,
      hasNext: false,
      prevId: null,
      nextId: null,
    });
    expect(navFromTaskList('a', tasks, { isLoading: true }).total).toBe(1);
    expect(navFromTaskList('a', tasks, { isLoading: true }).hasNext).toBe(false);
  });
});
