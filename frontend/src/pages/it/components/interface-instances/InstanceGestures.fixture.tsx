import { Fragment } from 'react';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import api from '../../../../api';
import { useInstanceGestures } from './useInstanceGestures';
import type { DiagramData } from './types';

/** Exercise the individual menus and dialogs independently of diagram grouping or filtering. */
export default function Gestures({ interfaceId, canManage }: { interfaceId: string; canManage: boolean }) {
  const read = useInterfaceQuery({
    queryKey: ['interface-instances', interfaceId, 'diagram'],
    queryFn: async ({ signal }) => (await api.get<DiagramData>(`/interfaces/${interfaceId}/instance-editor`, { signal })).data,
  });
  const data = read.data;
  const actions = useInstanceGestures(
    data,
    () => {
      void read.refetch();
    },
    canManage,
  );
  if (!data) return null;
  return (
    <>
      {canManage && actions.tabAction}
      {data.instances.map((row) => (
        <Fragment key={row.id}>
          {canManage && actions.renderActions(row)}
          {data.legs.map((leg) => (
            <Fragment key={leg.id}>
              {actions.renderCellAction(row, leg, row.usages.find((u) => u.interface_leg_id === leg.id) ?? null)}
            </Fragment>
          ))}
        </Fragment>
      ))}
      {actions.dialogs}
    </>
  );
}
