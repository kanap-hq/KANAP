import { Box, Tooltip } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import VerifiedIcon from '@mui/icons-material/Verified';
import { useTranslation } from 'react-i18next';
import { getDotColor } from '../../../utils/statusColors';
import DotLabel from './DotLabel';

type ValidatedBadgeProps = {
  size?: 'small' | 'medium';
  validatedAtLabel?: string | null;
  iconOnly?: boolean;
};

export default function ValidatedBadge({ size = 'small', validatedAtLabel, iconOnly = false }: ValidatedBadgeProps) {
  const { t } = useTranslation(['knowledge']);
  const mode = useTheme().palette.mode;
  const title = validatedAtLabel
    ? t('validatedBadge.validatedOn', { date: validatedAtLabel })
    : t('validatedBadge.label');
  if (iconOnly) {
    return (
      <Tooltip title={title}>
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', color: getDotColor('success', mode) }}>
          <VerifiedIcon fontSize={size === 'small' ? 'small' : 'medium'} />
        </Box>
      </Tooltip>
    );
  }

  return (
    <Tooltip title={title}>
      <Box component="span"><DotLabel color="success" label={t('validatedBadge.label')} /></Box>
    </Tooltip>
  );
}
