import { Box, Tooltip, Typography } from '@mui/material';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { InstanceUsage } from './types';

const iconSx = { fontSize: 15, color: 'kanap.orange', flexShrink: 0 } as const;
type RoleLabel = (role: string) => string;

/**
 * Which side of a usage serves none of the interface's companies, named by the usage's application, else as the
 * interface names its role (`roleLabel`); null when it keeps the rule.
 */
export function outOfRuleText(t: TFunction, usage: InstanceUsage, roleLabel: RoleLabel): string | null {
  if (!usage.out_of_rule) return null;
  const sides = (usage.out_of_rule_sides ?? []).map((side) => usage[`${side}_application_name`] || roleLabel(side));
  return t('it:workspace.interface.bindings.outOfRule', { sides: sides.join(', ') });
}

/** The mark of a cell outside the rule: an icon named by its sentence, shown on hover and focus. */
export function OutOfRuleMark({ usage, roleLabel }: { usage: InstanceUsage; roleLabel: RoleLabel }) {
  const { t } = useTranslation(['it', 'common']);
  const text = outOfRuleText(t, usage, roleLabel);
  if (!text) return null;
  return (
    <Tooltip title={text}>
      <Box component="span" role="img" aria-label={text} tabIndex={0} sx={{ display: 'inline-flex', flexShrink: 0 }}>
        <WarningAmberOutlinedIcon aria-hidden sx={iconSx} />
      </Box>
    </Tooltip>
  );
}

/** The same, said in a cell's window. */
export function OutOfRuleLine({ usage, roleLabel }: { usage: InstanceUsage; roleLabel: RoleLabel }) {
  const { t } = useTranslation(['it', 'common']);
  const text = outOfRuleText(t, usage, roleLabel);
  if (!text) return null;
  return (
    <Typography sx={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' }}>
      <WarningAmberOutlinedIcon aria-hidden sx={iconSx} />{text}
    </Typography>
  );
}
