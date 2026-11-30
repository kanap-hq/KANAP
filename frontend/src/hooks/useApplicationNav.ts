import { APPLICATION_SET_COLUMNS_ONCE_TEXT, useRestoredNavParams } from '../components/setColumnModels';
import { useModuleItemNav, ModuleItemNavParams, ModuleItemNavResult } from './useModuleItemNav';

export type ApplicationNavParams = ModuleItemNavParams;

/**
 * Application item navigation hook.
 * Thin wrapper around useModuleItemNav for backward compatibility; the list's filters read as the
 * applications list reads them when it opens.
 */
export function useApplicationNav(params: ApplicationNavParams): ModuleItemNavResult {
  const restored = useRestoredNavParams(params, '/applications', APPLICATION_SET_COLUMNS_ONCE_TEXT, '/applications/filter-values');
  return useModuleItemNav(restored, {
    endpoint: '/applications/ids',
    queryKey: 'applications-ids',
    defaultSort: 'name:ASC',
  });
}
