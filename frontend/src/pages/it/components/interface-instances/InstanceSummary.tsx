import React from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { StatusDot } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { getDotColor, LIFECYCLE_COLORS } from '../../../../utils/statusColors';
import { instanceTitle, restrictionText } from './labels';
import type { InterfaceInstanceRow } from './types';

const smallSx = { fontSize: 12, lineHeight: 1.35 } as const;

// Stable, so the cell scrolls into view once, when it appears.
const scrollToCell = (cell: HTMLElement | null) => cell?.scrollIntoView?.({ block: 'nearest', inline: 'center' });

/** The props of the cell of the instance an address opens on (`?instance=`): marked and scrolled into view. */
export function openedCellProps(opened: boolean) {
  return opened ? { 'aria-current': true as const, ref: scrollToCell } : {};
}
export const openedCellSx = { '&[aria-current="true"]': { bgcolor: 'kanap.bg.hover' } } as const;

/** A status or a lifecycle: its dot and its label, never the colour alone; a binding without status reads "Configured". */
export function StatusText({ code }: { code: string | null }) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  const theme = useTheme();
  const label = (code && (labelFor('lifecycleStatus', code) || code)) || t('workspace.interface.bindings.configured');
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
      <StatusDot color={getDotColor((code && LIFECYCLE_COLORS[code]) || 'default', theme.palette.mode)} />
      <Typography component="span" sx={smallSx}>{label}</Typography>
    </Stack>
  );
}

/**
 * What an instance is, in its column header or its row: what tells it apart in its environment, its
 * lifecycle, its own restriction, its coverage and a discontinuous path.
 */
export default function InstanceSummary({ instance, all, companies, actions }: {
  instance: InterfaceInstanceRow;
  all: readonly InterfaceInstanceRow[];
  /** The interface's companies, which name the restriction. */
  companies: ReadonlyArray<{ id: string; name: string }>;
  actions?: React.ReactNode;
}) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const title = instanceTitle(t, instance, all);
  const restriction = restrictionText(t, instance, companies);
  const secondary = { ...smallSx, color: 'kanap.text.secondary' };
  return (
    <Box sx={{ minWidth: 0 }}>
      <Stack direction="row" spacing={0.5} alignItems="flex-start" justifyContent="space-between">
        {title ? <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{title}</Typography> : <span />}
        {actions}
      </Stack>
      <StatusText code={instance.lifecycle} />
      {restriction && <Typography sx={secondary}>{restriction}</Typography>}
      <Typography sx={secondary}>{t(`${base}.coverage`, { covered: instance.covered_legs, count: instance.total_legs })}</Typography>
      {instance.continuity === 'discontinuous' && (
        <Typography sx={{ ...secondary, display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <WarningAmberRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.orange' }} />{t(`${base}.discontinuous`)}
        </Typography>
      )}
    </Box>
  );
}
