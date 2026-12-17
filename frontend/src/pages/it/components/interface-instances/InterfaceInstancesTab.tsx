import React from 'react';
import { Alert, Box, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import InterfaceInstancesMatrix from './InterfaceInstancesMatrix';
import InterfaceInstancesRows, { type InstanceRowFilters } from './InterfaceInstancesRows';
import { usageText } from './labels';
import type { InterfaceInstancesRead } from './types';
import { useInstanceGestures } from './useInstanceGestures';
import { useInterfaceLinks } from './UsageLinks';

/** Beyond this many instances the columns no longer fit: the rows are shown first. */
const ROWS_FIRST_ABOVE = 8;
const textSx = { fontSize: 13 } as const;

export type InterfaceInstancesTabProps = {
  interfaceId: string;
  canManage: boolean;
  /** The instance to open on (`?instance=` of the address); an id it does not hold opens the tab as usual. */
  openInstanceId?: string | null;
};

/**
 * The Environments tab of an interface in the instance model: its instances in columns (or in rows),
 * the bindings still to attach to an instance or outside the route, and, for an Applications member,
 * the gestures on an instance and on its cells. The interface is read again each time the tab opens.
 */
export default function InterfaceInstancesTab({ interfaceId, canManage, openInstanceId }: InterfaceInstancesTabProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const read = useInterfaceQuery({
    queryKey: ['interface-instances', interfaceId],
    queryFn: async ({ signal }) => (await api.get<InterfaceInstancesRead>(`/interfaces/${interfaceId}`, {
      params: { include: 'instances,legs' }, signal,
    })).data,
    refetchOnMount: 'always',
  });
  // The network links of every cell, read once with the tab.
  const links = useInterfaceLinks(interfaceId);
  const gestures = useInstanceGestures(read.data, () => { void read.refetch(); }, canManage);
  const [chosenView, setChosenView] = React.useState<'columns' | 'rows' | null>(null);
  const [filters, setFilters] = React.useState<InstanceRowFilters>({ environments: [], companies: [] });

  // A temporary failure keeps the windows open. A refusal hides the entire tab.
  const error = read.isError ? <Alert severity="error">{getApiErrorMessage(read.error, t, t('messages.loadInterfaceFailed'))}</Alert> : null;
  if (!read.data) return error;
  const data = read.data;
  const count = data.instances.length;
  const view = chosenView ?? (count > ROWS_FIRST_ABOVE ? 'rows' : 'columns');
  const actions = canManage ? gestures.renderActions : undefined;
  const tabAction = canManage ? gestures.tabAction : null;
  const legIds = new Set((data.legs ?? []).map((leg) => leg.id));
  const opened = data.instances.some((row) => row.id === openInstanceId) ? openInstanceId : null;
  const outOfRoute = data.instances.flatMap((row) => row.usages).filter((usage) => !legIds.has(usage.interface_leg_id ?? '')).length;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {error}
      {count === 0 ? (
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography sx={{ ...textSx, color: 'kanap.text.tertiary' }}>{t(`${base}.empty`)}</Typography>
          {tabAction}
        </Stack>
      ) : (
        <>
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t(`${base}.count`, { count })}</Typography>
              {tabAction}
            </Stack>
            <ToggleButtonGroup size="small" exclusive value={view} aria-label={t(`${base}.views.label`)}
              onChange={(_, next) => { if (next) setChosenView(next); }}>
              <ToggleButton value="columns">{t(`${base}.views.columns`)}</ToggleButton>
              <ToggleButton value="rows">{t(`${base}.views.rows`)}</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {view === 'columns'
            ? <InterfaceInstancesMatrix data={data} links={links} renderInstanceActions={actions}
              renderCellAction={gestures.renderCellAction} renderGroupAction={canManage ? gestures.renderGroupAction : undefined} openedInstanceId={opened} />
            : <InterfaceInstancesRows data={data} links={links} filters={filters} onFiltersChange={setFilters} renderInstanceActions={actions}
              renderRowAction={gestures.renderRowAction} openedInstanceId={opened} />}
          {outOfRoute > 0 && <Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t(`${base}.outOfRoute`, { count: outOfRoute })}</Typography>}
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
      {gestures.dialogs}
    </Box>
  );
}
