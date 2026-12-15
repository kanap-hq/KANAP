import React from 'react';
import { Box, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import InterfaceInstancesMatrix from './InterfaceInstancesMatrix';
import InterfaceInstancesRows from './InterfaceInstancesRows';
import { usageText } from './labels';
import type { InterfaceInstancesRead } from './types';
import { useInstanceGestures } from './useInstanceGestures';

/** Beyond this many instances the columns no longer fit: the rows are shown first. */
const ROWS_FIRST_ABOVE = 8;
const textSx = { fontSize: 13 } as const;

export type InterfaceInstancesTabProps = { interfaceId: string; canManage: boolean };

/**
 * The Environments tab of an interface in the instance model: its instances in columns (or in rows),
 * the bindings still to attach to an instance, and, for an Applications member, the gestures on an instance.
 */
export default function InterfaceInstancesTab({ interfaceId, canManage }: InterfaceInstancesTabProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const read = useQuery({
    queryKey: ['interface-instances', interfaceId],
    queryFn: async ({ signal }) => (await api.get<InterfaceInstancesRead>(`/interfaces/${interfaceId}`, {
      params: { include: 'instances,legs' }, signal,
    })).data,
  });
  const gestures = useInstanceGestures(read.data, () => { void read.refetch(); });
  const [chosenView, setChosenView] = React.useState<'columns' | 'rows' | null>(null);

  if (read.isError) {
    return <Typography role="alert" sx={{ ...textSx, color: 'kanap.danger' }}>{getApiErrorMessage(read.error, t, t('messages.loadInterfaceFailed'))}</Typography>;
  }
  if (!read.data) return null;
  const data = read.data;
  const count = data.instances.length;
  const view = chosenView ?? (count > ROWS_FIRST_ABOVE ? 'rows' : 'columns');
  const actions = canManage ? gestures.renderActions : undefined;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {count === 0 ? (
        <Typography sx={{ ...textSx, color: 'kanap.text.tertiary' }}>{t(`${base}.empty`)}</Typography>
      ) : (
        <>
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            <Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t(`${base}.count`, { count })}</Typography>
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, next) => { if (next) setChosenView(next); }}>
              <ToggleButton value="columns">{t(`${base}.views.columns`)}</ToggleButton>
              <ToggleButton value="rows">{t(`${base}.views.rows`)}</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {view === 'columns'
            ? <InterfaceInstancesMatrix data={data} renderInstanceActions={actions} />
            : <InterfaceInstancesRows data={data} renderInstanceActions={actions} />}
        </>
      )}
      {data.unassigned_bindings.length > 0 && (
        <Box>
          <Typography sx={{ ...textSx, fontWeight: 500 }}>{t(`${base}.unassigned`, { count: data.unassigned_bindings.length })}</Typography>
          <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, ...textSx }}>
            {data.unassigned_bindings.map((usage) => <li key={usage.id}>{`${environmentLabel(t, usage.environment)} · ${usageText(t, usage)}`}</li>)}
          </Box>
        </Box>
      )}
      {canManage && gestures.dialogs}
    </Box>
  );
}
