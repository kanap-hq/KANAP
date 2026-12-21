import React from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { StatusDot } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { getDotColor, LIFECYCLE_COLORS } from '../../../../utils/statusColors';
const smallSx = { fontSize: 12, lineHeight: 1.35 } as const;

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
