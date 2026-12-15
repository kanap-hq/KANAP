import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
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
 * With `groupTitle`, what the selection leaves out is named too: each instance not ticked, and the
 * bindings without an instance, counted by environment.
 */
export default function CopyPlanSummary({ plan, groupTitle, appName, sideName }: CopyPlanSummaryProps) {
  const { t } = useTranslation(['it', 'common']);
  const shown = plan.bindings.filter((entry) => entry.reason !== 'not_selected');
  const groups: Array<string | null> = [
    ...plan.interface_instances.filter((row) => row.selected).map((row) => row.id),
    ...(shown.some((entry) => !entry.interface_instance_id) ? [null] : []),
  ];
  const unselected = plan.interface_instances.filter((row) => !row.selected);
  const unassigned = new Map<string, number>();
  for (const entry of plan.bindings) {
    if (entry.reason === 'not_selected' && !entry.interface_instance_id) unassigned.set(entry.environment, (unassigned.get(entry.environment) ?? 0) + 1);
  }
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
      {groupTitle && (unselected.length > 0 || unassigned.size > 0) && (
        <Box>
          <Typography sx={{ ...textSx, fontWeight: 500 }}>{t('it:pages.interfaces.duplicateNotSelected')}</Typography>
          <Box component="ul" sx={listSx}>
            {unselected.map((row) => <li key={row.id}>{groupTitle(row.id, row.environment)}</li>)}
            {[...unassigned].map(([environment, count]) => (
              <li key={environment}>{t('it:pages.interfaces.duplicateUnassigned', { count, environment: environmentLabel(t, environment) })}</li>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
}
