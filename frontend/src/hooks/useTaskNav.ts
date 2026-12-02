import { TASK_SET_COLUMNS_ONCE_TEXT, useRestoredNavParams } from '../components/setColumnModels';
import { useModuleItemNav, ModuleItemNavParams, ModuleItemNavResult } from './useModuleItemNav';

export type TaskNavParams = ModuleItemNavParams;

/**
 * Task item navigation hook.
 * Thin wrapper around useModuleItemNav for backward compatibility; the list's filters read as the
 * task list reads them when it opens.
 */
export function useTaskNav(params: TaskNavParams): ModuleItemNavResult {
  const restored = useRestoredNavParams(params, '/tasks', TASK_SET_COLUMNS_ONCE_TEXT, '/tasks/filter-values');
  return useModuleItemNav(restored, {
    endpoint: '/tasks/ids',
    queryKey: 'tasks-ids',
    defaultSort: 'created_at:DESC',
  });
}
