import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../auth/AuthContext';
import type { TaskStatus } from '../pages/tasks/task.constants';
import { entityTasksEndpoint } from '../pages/tasks/entityTaskList';
import { buildTaskOriginSearchParams } from '../pages/tasks/taskWorkspaceOrigin';
import { itemAddress } from '../utils/item-ref';

/** A task of a project, a budget line, a contract or an incident, as its owner's route lists it. */
export type EntityTask = {
  id: string;
  item_number?: number | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  due_date: string | null;
  start_date: string | null;
  priority_level: string;
  assignee_user_id: string | null;
  phase_id: string | null;
};

export type EntityType = 'project' | 'spend_item' | 'contract' | 'incident';

/** Statuses of a task that needs no more work: listed apart in the compact section. */
export const CLOSED_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>(['done', 'cancelled']);

/**
 * The tasks of one entity, with the paths that open one or create one from the entity's page
 * (the task's page then offers the way back). Shared by the full tasks panel and the compact
 * section of a workspace overview. `entityId` reads the tasks; `entityAddress` names the entity in
 * the task's address: its reference (`CTR-2`), the id when it has none.
 *
 * A record's tasks ask for the tasks right besides the record's: `canRead` is false without it, and
 * nothing is asked of the server. The record then shows no task section at all.
 */
export function useEntityTasks(entityType: EntityType, entityId: string, entityAddress?: string | null) {
  const navigate = useNavigate();
  const { hasLevel } = useAuth();
  const canRead = hasLevel('tasks', 'reader');
  const location = useLocation();
  const originAddress = entityAddress || entityId;
  const originSearchParams = React.useMemo(
    () => buildTaskOriginSearchParams(entityType, originAddress, { pathname: location.pathname, search: location.search }),
    [entityType, location.pathname, location.search, originAddress],
  );
  // A task's address names it by its reference (`T-4`), by its uuid only when it has no number.
  const taskPath = React.useCallback(
    (task: Pick<EntityTask, 'id' | 'item_number'>) => {
      const qs = originSearchParams.toString();
      return `/portfolio/tasks/${itemAddress('task', task)}${qs ? `?${qs}` : ''}`;
    },
    [originSearchParams],
  );
  const createTask = React.useCallback((phaseId?: string) => {
    const params = new URLSearchParams(originSearchParams);
    if (phaseId && entityType === 'project') params.set('phaseId', phaseId);
    navigate(`/portfolio/tasks/new/overview?${params.toString()}`);
  }, [entityType, navigate, originSearchParams]);

  const query = useQuery({
    queryKey: [`${entityType}-tasks`, entityId],
    queryFn: async () => {
      const res = await api.get<EntityTask[]>(entityTasksEndpoint(entityType, entityId));
      return res.data;
    },
    enabled: canRead && !!entityId,
  });

  return {
    canRead,
    tasks: query.data ?? [],
    isLoading: query.isLoading,
    refetch: query.refetch,
    taskPath,
    openTask: (task: Pick<EntityTask, 'id' | 'item_number'>) => navigate(taskPath(task)),
    createTask,
  };
}
