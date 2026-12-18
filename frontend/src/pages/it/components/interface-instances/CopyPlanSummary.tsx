import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { copiedText, leftOutText, type CopyPlan } from './copyPlan';

const textSx = { fontSize: 13 } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;

export type CopyPlanSummaryProps = {
  plan: CopyPlan;
  /** Omit the group title for a plan of one instance. */
  groupTitle?: (instanceId: string, environment: string) => string;
  appName: (applicationId: string) => string | null;
  sideName: (side: 'source' | 'target' | null) => string;
};

/**
 * What a copy for a company does, instance by instance: each binding taken onto its deployments, or
 * left out and why, and an instance none of whose bindings is taken, which the copy does not create.
 * With groupTitle, also name the instances excluded by the selection.
 */
export default function CopyPlanSummary({ plan, groupTitle, appName, sideName }: CopyPlanSummaryProps) {
  const { t } = useTranslation(['it', 'common']);
  const shown = plan.bindings.filter((entry) => entry.reason !== 'not_selected');
  const groups = plan.interface_instances.filter((row) => row.selected);
  const unselected = plan.interface_instances.filter((row) => !row.selected);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {groups.map((instance) => {
        const { id } = instance;
        const entries = shown.filter((entry) => entry.interface_instance_id === id);
        return (
          <Box key={id}>
            {groupTitle && <Typography sx={{ ...textSx, fontWeight: 500 }}>{groupTitle(id, instance.environment)}</Typography>}
            {!instance.copied && <Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t('it:pages.interfaces.duplicateInstanceNotCopied')}</Typography>}
            <Box component="ul" sx={listSx}>
              {entries.map((entry) => (
                <li key={entry.binding_id}>{entry.copied ? copiedText(t, entry, appName) : leftOutText(t, entry, sideName)}</li>
              ))}
            </Box>
          </Box>
        );
      })}
      {groupTitle && unselected.length > 0 && (
        <Box>
          <Typography sx={{ ...textSx, fontWeight: 500 }}>{t('it:pages.interfaces.duplicateNotSelected')}</Typography>
          <Box component="ul" sx={listSx}>
            {unselected.map((row) => <li key={row.id}>{groupTitle(row.id, row.environment)}</li>)}
          </Box>
        </Box>
      )}
    </Box>
  );
}
