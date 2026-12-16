import { Box, Typography } from '@mui/material';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { getRoleLabel } from '../../../../utils/interfaceBindingLabels';
import type { InstanceUsage } from './types';

const iconSx = { fontSize: 15, color: 'kanap.orange', flexShrink: 0 } as const;

/** Which side of a usage serves none of the interface's companies, named by its application; null when it keeps the rule. */
export function outOfRuleText(t: TFunction, usage: InstanceUsage): string | null {
  if (!usage.out_of_rule) return null;
  const sides = (usage.out_of_rule_sides ?? []).map((side) => usage[`${side}_application_name`] || getRoleLabel(t, side));
  return t('it:workspace.interface.bindings.outOfRule', { sides: sides.join(', ') });
}

/** The mark of a cell outside the rule: an icon, its sentence on hover and focus. */
export function OutOfRuleMark({ usage }: { usage: InstanceUsage }) {
  const { t } = useTranslation(['it', 'common']);
  const text = outOfRuleText(t, usage);
  if (!text) return null;
  return (
    <TextTooltip asChild title={text}>
      <Box component="span" role="img" aria-label={text} tabIndex={0} sx={{ display: 'inline-flex', flexShrink: 0 }}>
        <WarningAmberOutlinedIcon aria-hidden sx={iconSx} />
      </Box>
    </TextTooltip>
  );
}

/** The same, said in a cell's window. */
export function OutOfRuleLine({ usage }: { usage: InstanceUsage }) {
  const { t } = useTranslation(['it', 'common']);
  const text = outOfRuleText(t, usage);
  if (!text) return null;
  return (
    <Typography sx={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' }}>
      <WarningAmberOutlinedIcon aria-hidden sx={iconSx} />{text}
    </Typography>
  );
}
