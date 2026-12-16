import { Box, Typography } from '@mui/material';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { useTranslation } from 'react-i18next';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { namedDeploymentLabel, outsideAttachment, type ConnectionLinkUsage } from './connectionInterfaceLinks';

/** The two deployments of a usage, each marked when it runs outside the instance's attachment. */
export default function UsageDeployments({ usage }: { usage: ConnectionLinkUsage }) {
  const { t } = useTranslation(['it']);
  const env = (value: string | null | undefined) => environmentLabel((key) => t(key), value);
  const end = (deployment: ConnectionLinkUsage['source_deployment']) => {
    const hint = outsideAttachment(deployment, usage.environment)
      ? t('workspace.application.interfaces.instances.outside', { environment: env(usage.environment), used: env(deployment!.environment) })
      : '';
    return (
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
        <span>{namedDeploymentLabel(t, deployment)}</span>
        {hint && (
          <TextTooltip title={hint} asChild>
            <SwapHorizIcon role="img" aria-hidden={false} aria-label={hint} sx={(theme) => ({ fontSize: 16, color: theme.palette.kanap.text.secondary })} />
          </TextTooltip>
        )}
      </Box>
    );
  };
  return (
    <Typography component="span" sx={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
      {end(usage.source_deployment)}
      <span aria-hidden>→</span>
      {end(usage.target_deployment)}
    </Typography>
  );
}
