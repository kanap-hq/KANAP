import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { copiedText, leftOutText, type CopyPlan } from './copyPlan';

const textSx = { fontSize: 13 } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;

export type CopyPlanSummaryProps = {
  plan: CopyPlan;
  /** The title of an instance's group (null: the bindings without an instance); none for a plan of one instance. */
  groupTitle?: (instanceId: string | null, environment: string) => string;
  appName: (applicationId: string) => string | null;
  sideName: (side: 'source' | 'target' | null) => string;
};

/**
 * What a copy for a company does, instance by instance: each binding taken onto its deployments, or
 * left out and why, and an instance none of whose bindings is taken, which the copy does not create.
 * Instances left out of the selection are not shown.
 */
export default function CopyPlanSummary({ plan, groupTitle, appName, sideName }: CopyPlanSummaryProps) {
  const { t } = useTranslation(['it', 'common']);
  const shown = plan.bindings.filter((entry) => entry.reason !== 'not_selected');
  const groups: Array<string | null> = [
    ...plan.interface_instances.filter((row) => row.selected).map((row) => row.id),
    ...(shown.some((entry) => !entry.interface_instance_id) ? [null] : []),
  ];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {groups.map((id) => {
        const entries = shown.filter((entry) => entry.interface_instance_id === id);
        const instance = plan.interface_instances.find((row) => row.id === id);
        const created = instance ? instance.copied : entries.some((entry) => entry.copied);
        return (
          <Box key={id ?? 'none'}>
            {groupTitle && <Typography sx={{ ...textSx, fontWeight: 500 }}>{groupTitle(id, instance?.environment ?? entries[0]?.environment ?? '')}</Typography>}
            {!created && <Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t('it:pages.interfaces.duplicateInstanceNotCopied')}</Typography>}
            <Box component="ul" sx={listSx}>
              {entries.map((entry) => (
                <li key={entry.binding_id}>{entry.copied ? copiedText(t, entry, appName) : leftOutText(t, entry, sideName)}</li>
              ))}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
