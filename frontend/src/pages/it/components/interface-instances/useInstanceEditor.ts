import api from '../../../../api';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import type { DiagramData } from './types';

/** The instances of an interface with its jobs and its messages, as the windows that change them read them. */
export const useInstanceEditor = (interfaceId: string) => useInterfaceQuery({
  queryKey: ['interface-instances', interfaceId, 'diagram'],
  refetchOnMount: 'always',
  queryFn: async ({ signal }) => (await api.get<DiagramData>(`/interfaces/${interfaceId}/instance-editor`, { signal })).data,
});
