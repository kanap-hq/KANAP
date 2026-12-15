import React from 'react';
import { Box, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { StatusDot } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { getDotColor, LIFECYCLE_COLORS } from '../../../../utils/statusColors';
import { getRoleLabel } from '../InterfaceBindingsMatrix';
import { instanceName } from './labels';
import UsageSummary from './UsageSummary';
import type { InstanceUsage, InterfaceInstanceRow, InterfaceInstancesRead } from './types';

type Leg = InterfaceInstancesRead['legs'][number];

export type InterfaceInstancesMatrixProps = {
  data: InterfaceInstancesRead;
  /** The gestures on one instance, in its column header. */
  renderInstanceActions?: (instance: InterfaceInstanceRow) => React.ReactNode;
  /** The gesture of one cell, a binding or an empty one. */
  renderCellAction?: (instance: InterfaceInstanceRow, leg: Leg, usage: InstanceUsage | null) => React.ReactNode;
  /** The gesture of one environment's group. */
  renderGroupAction?: (environment: string) => React.ReactNode;
};

const COLUMN = 220;
const smallSx = { fontSize: 12, lineHeight: 1.35 } as const;

/** A status or a lifecycle: its dot and its label, never the colour alone. */
export function StatusText({ code }: { code: string }) {
  const { labelFor } = useItOpsEnumOptions();
  const theme = useTheme();
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
      <StatusDot color={getDotColor(LIFECYCLE_COLORS[code] || 'default', theme.palette.mode)} />
      <Typography component="span" sx={smallSx}>{labelFor('lifecycleStatus', code) || code}</Typography>
    </Stack>
  );
}

/** One column per interface instance, grouped by environment in the catalog's order; one row per leg, in the route's order. */
export default function InterfaceInstancesMatrix({ data, renderInstanceActions, renderCellAction, renderGroupAction }: InterfaceInstancesMatrixProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const legs = [...(data.legs ?? [])].sort((a, b) => a.order_index - b.order_index);
  const environments = [...new Set(data.instances.map((instance) => instance.environment))].sort(compareEnvironments);
  const groups = environments.map((environment) => ({ environment, instances: data.instances.filter((row) => row.environment === environment) }));
  const columns = groups.flatMap((group) => group.instances);
  const role = (code: string) => getRoleLabel(t, code, data.source_application_name, data.target_application_name);
  const warning = (text: string) => (
    <Typography sx={{ ...smallSx, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' }}>
      <WarningAmberRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.orange' }} />{text}
    </Typography>
  );

  return (
    <Box sx={(theme) => ({ overflowX: 'auto', border: `1px solid ${theme.palette.kanap.border.default}`, borderRadius: '8px' })}>
      <Table size="small" sx={{ minWidth: 240 + columns.length * COLUMN }}>
        <TableHead>
          <TableRow>
            <TableCell rowSpan={2} sx={{ width: 240, minWidth: 240, verticalAlign: 'bottom' }}>{t('workspace.interface.flow.leg')}</TableCell>
            {groups.map((group) => (
              <TableCell key={group.environment} colSpan={group.instances.length} sx={{ fontWeight: 500 }}>
                <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                  <span>{environmentLabel(t, group.environment)}</span>
                  {renderGroupAction?.(group.environment)}
                </Stack>
              </TableCell>
            ))}
          </TableRow>
          <TableRow>
            {columns.map((instance) => {
              const restriction = instance.restriction.length > 0 ? instance.effective_companies.map((company) => company.name) : [];
              return (
                <TableCell key={instance.id} sx={{ width: COLUMN, minWidth: COLUMN, verticalAlign: 'top' }}>
                  <Stack direction="row" spacing={0.5} alignItems="flex-start" justifyContent="space-between">
                    <Typography sx={{ fontSize: 13, fontWeight: 500, color: 'kanap.text.primary' }}>{instanceName(t, instance, data.instances)}</Typography>
                    {renderInstanceActions?.(instance)}
                  </Stack>
                  <StatusText code={instance.lifecycle} />
                  {restriction.length > 0 && (
                    <Typography sx={{ ...smallSx, color: 'kanap.text.secondary' }}>{t(`${base}.restrictedTo`, { names: restriction.join(', ') })}</Typography>
                  )}
                  <Typography sx={{ ...smallSx, color: 'kanap.text.secondary' }}>
                    {t(`${base}.coverage`, { covered: instance.covered_legs, count: instance.total_legs })}
                  </Typography>
                  {instance.continuity === 'discontinuous' && warning(t(`${base}.discontinuous`))}
                </TableCell>
              );
            })}
          </TableRow>
        </TableHead>
        <TableBody>
          {legs.length === 0 && (
            <TableRow><TableCell colSpan={columns.length + 1}><Typography sx={smallSx}>{t('workspace.interface.bindings.noLegs')}</Typography></TableCell></TableRow>
          )}
          {legs.map((leg) => (
            <TableRow key={leg.id}>
              <TableCell sx={{ verticalAlign: 'top' }}>
                <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{legTypeLabel(t, leg.leg_type)}</Typography>
                <Typography sx={{ ...smallSx, color: 'kanap.text.tertiary' }}>{`${role(leg.from_role)} → ${role(leg.to_role)}`}</Typography>
                {leg.provenance === 'shared' && leg.shared_leg_name && (
                  <Typography sx={{ ...smallSx, color: 'kanap.text.secondary' }}>{t(`${base}.halfInterface`, { name: leg.shared_leg_name })}</Typography>
                )}
              </TableCell>
              {columns.map((instance) => {
                const usage = instance.usages.find((row) => row.interface_leg_id === leg.id) ?? null;
                return (
                  <TableCell key={instance.id} sx={{ verticalAlign: 'top' }}>
                    <Stack direction="row" spacing={0.5} alignItems="flex-start" justifyContent="space-between">
                      {usage
                        ? <StatusText code={usage.status} />
                        : <Typography sx={{ ...smallSx, color: 'kanap.text.tertiary' }}>{t(`${base}.missingBinding`)}</Typography>}
                      {renderCellAction?.(instance, leg, usage)}
                    </Stack>
                    {usage && <UsageSummary usage={usage} attachment={instance.environment} />}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
