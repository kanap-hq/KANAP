import React from 'react';
import { Box, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { getRoleLabel } from '../../../../utils/interfaceBindingLabels';
import InstanceSummary, { openedCellProps, openedCellSx, StatusText } from './InstanceSummary';
import { OutOfRuleMark } from './OutOfRule';
import UsageSummary from './UsageSummary';
import { LinksLine, MissingConnectionMark, type CellLinks } from './UsageLinks';
import type { InstanceUsage, InterfaceInstanceRow, InterfaceInstancesRead } from './types';

export type InterfaceLegRow = InterfaceInstancesRead['legs'][number];
/** The gesture of one cell, a binding or an empty one. */
export type RenderCellAction = (instance: InterfaceInstanceRow, leg: InterfaceLegRow, usage: InstanceUsage | null) => React.ReactNode;
/** The gesture of one environment's group. */
export type RenderGroupAction = (environment: string) => React.ReactNode;

export type InterfaceInstancesMatrixProps = {
  data: InterfaceInstancesRead;
  /** The network links of the cells; null while read or when the read failed. */
  links?: CellLinks | null;
  /** The gestures on one instance, in its column header. */
  renderInstanceActions?: (instance: InterfaceInstanceRow) => React.ReactNode;
  renderCellAction?: RenderCellAction;
  renderGroupAction?: RenderGroupAction;
  /** The instance the address opens on, marked and scrolled into view. */
  openedInstanceId?: string | null;
};

const COLUMN = 220;
const LEGS = 240;
const smallSx = { fontSize: 12, lineHeight: 1.35 } as const;
// The legs stay in view while the instances scroll sideways.
const stickySx = { position: 'sticky', left: 0, zIndex: 1, bgcolor: 'kanap.bg.primary', width: LEGS, minWidth: LEGS } as const;

/** One column per interface instance, grouped by environment in the catalog's order; one row per leg, in the route's order. */
export default function InterfaceInstancesMatrix({ data, links = null, renderInstanceActions, renderCellAction, renderGroupAction, openedInstanceId }: InterfaceInstancesMatrixProps) {
  const { t } = useTranslation(['it', 'common']);
  const legs = [...(data.legs ?? [])].sort((a, b) => a.order_index - b.order_index);
  const environments = [...new Set(data.instances.map((instance) => instance.environment))].sort(compareEnvironments);
  const groups = environments.map((environment) => ({ environment, instances: data.instances.filter((row) => row.environment === environment) }));
  const columns = groups.flatMap((group) => group.instances);
  const role = (code: string) => getRoleLabel(t, code, data.source_application_name, data.target_application_name);

  return (
    <Box sx={(theme) => ({ overflowX: 'auto', border: `1px solid ${theme.palette.kanap.border.default}`, borderRadius: '8px' })}>
      <Table size="small" sx={{ minWidth: LEGS + columns.length * COLUMN }}>
        <TableHead>
          <TableRow>
            <TableCell rowSpan={2} sx={{ ...stickySx, zIndex: 2, verticalAlign: 'bottom' }}>{t('workspace.interface.flow.leg')}</TableCell>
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
            {columns.map((instance) => (
              <TableCell key={instance.id} {...openedCellProps(instance.id === openedInstanceId)}
                sx={{ width: COLUMN, minWidth: COLUMN, verticalAlign: 'top', ...openedCellSx }}>
                <InstanceSummary instance={instance} all={data.instances} companies={data.effective_companies ?? []} actions={renderInstanceActions?.(instance)} />
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {legs.length === 0 && (
            <TableRow><TableCell colSpan={columns.length + 1}><Typography sx={smallSx}>{t('workspace.interface.bindings.noLegs')}</Typography></TableCell></TableRow>
          )}
          {legs.map((leg) => (
            <TableRow key={leg.id}>
              <TableCell sx={{ ...stickySx, verticalAlign: 'top' }}>
                <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{legTypeLabel(t, leg.leg_type)}</Typography>
                <Typography sx={{ ...smallSx, color: 'kanap.text.tertiary' }}>{`${role(leg.from_role)} → ${role(leg.to_role)}`}</Typography>
                {leg.provenance === 'shared' && leg.shared_leg_name && (
                  <Typography sx={{ ...smallSx, color: 'kanap.text.secondary' }}>{t('workspace.interface.instances.halfInterface', { name: leg.shared_leg_name })}</Typography>
                )}
              </TableCell>
              {columns.map((instance) => {
                const usage = instance.usages.find((row) => row.interface_leg_id === leg.id) ?? null;
                return (
                  <TableCell key={instance.id} sx={{ verticalAlign: 'top' }}>
                    <Stack direction="row" spacing={0.5} alignItems="flex-start" justifyContent="space-between">
                      {usage
                        ? <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 0 }}><StatusText code={usage.status} /><OutOfRuleMark usage={usage} roleLabel={role} /><MissingConnectionMark usage={usage} links={links} /></Stack>
                        : <Typography sx={{ ...smallSx, color: 'kanap.text.tertiary' }}>{t('workspace.interface.instances.missingBinding')}</Typography>}
                      {renderCellAction?.(instance, leg, usage)}
                    </Stack>
                    {usage && <UsageSummary usage={usage} attachment={instance.environment} />}
                    {usage && <LinksLine usage={usage} links={links} />}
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
