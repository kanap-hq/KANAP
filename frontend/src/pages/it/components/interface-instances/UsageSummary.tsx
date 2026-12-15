import { Box, Typography } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { deploymentText, gapKeys } from './labels';
import type { InstanceUsage } from './types';

const lineSx = { fontSize: 12, lineHeight: 1.35, mt: 0.5 } as const;
const gapSx = { ...lineSx, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' } as const;

/**
 * A binding's two deployments with their real environment, what it shares (its half-interface, its
 * shared configuration) and its environment gaps, all in words.
 */
export default function UsageSummary({ usage, attachment }: { usage: InstanceUsage; attachment: string }) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const shared = usage.shared_leg_name
    ? t(usage.shared_config_id ? `${base}.sharedConfiguration` : `${base}.halfInterface`, { name: usage.shared_leg_name })
    : null;
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={lineSx}>{deploymentText(t, usage.source_application_name, usage.source_deployment)}</Typography>
      <Typography sx={lineSx}>{`→ ${deploymentText(t, usage.target_application_name, usage.target_deployment)}`}</Typography>
      {shared && <Typography sx={{ ...lineSx, color: 'kanap.text.secondary' }}>{shared}</Typography>}
      {gapKeys(usage, attachment).map((key) => (
        <Typography key={key} sx={gapSx}>
          <WarningAmberRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.orange' }} />
          {t(`components.interfacePath.gaps.${key}`)}
        </Typography>
      ))}
    </Box>
  );
}
