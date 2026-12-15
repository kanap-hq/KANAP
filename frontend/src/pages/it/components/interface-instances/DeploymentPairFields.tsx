import React from 'react';
import { Box, Button, ListSubheader, MenuItem, Select, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { PropertyRow } from '../../../../components/design';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentText } from './labels';
import type { BindingEnd, BindingEnds, LegDeploymentChoices } from './types';

const base = 'workspace.interface.instances.path';
const noteSx = { fontSize: 12, lineHeight: 1.35, mt: 0.5, color: 'kanap.text.secondary' } as const;

export type DeploymentPairFieldsProps = {
  interfaceId: string;
  leg: { id: string; from_role: string; to_role: string };
  /** The instance's environment: its deployments are offered first. */
  environment: string;
  /** The instance, once it exists: the neighbouring legs of its path constrain the relay. */
  instanceId: string | null;
  value: BindingEnds;
  onChange: (next: BindingEnds) => void;
  roleLabel: (role: string) => string;
};

/**
 * The two deployments of one binding, chosen per role among those the server offers for this cell: the
 * instance's environment first, every environment on request, each deployment with its real environment.
 * Nothing is chosen for the person: the server's suggestion is offered, and why an end has no deployment is said.
 */
export default function DeploymentPairFields({ interfaceId, leg, environment, instanceId, value, onChange, roleLabel }: DeploymentPairFieldsProps) {
  const { t } = useTranslation(['it', 'common']);
  const [others, setOthers] = React.useState(false);
  const choices = useQuery({
    queryKey: ['interface-binding-deployments', interfaceId, leg.id, environment, instanceId, others],
    queryFn: async ({ signal }) => (await api.get<LegDeploymentChoices>(`/interfaces/${interfaceId}/binding-deployments`, {
      params: {
        interface_leg_id: leg.id, environment, ...(instanceId ? { interface_instance_id: instanceId } : {}),
        ...(others ? { source_environment: 'all', target_environment: 'all' } : {}),
      },
      signal,
    })).data,
  });

  const side = (key: 'source' | 'target') => {
    const role = roleLabel(key === 'source' ? leg.from_role : leg.to_role);
    const chosen = value[key];
    const offered: BindingEnd[] = choices.data?.[key] ?? [];
    // A stored end the server no longer offers is still shown as it is.
    const options = chosen && !offered.some((option) => option.id === chosen.id) ? [chosen, ...offered] : offered;
    const suggested = choices.data && offered.find((option) => option.id === choices.data[`suggested_${key}_deployment_id`]);
    const conflict = choices.data?.conflicts.find((row) => row.side === key);
    const items = options.flatMap((option, index) => [
      ...(others && option.environment !== options[index - 1]?.environment
        ? [<ListSubheader key={`env-${option.environment}`} sx={{ lineHeight: '28px' }}>{environmentLabel(t, option.environment)}</ListSubheader>]
        : []),
      <MenuItem key={option.id} value={option.id}>{deploymentText(t, option.application_name, option)}</MenuItem>,
    ]);
    return (
      <PropertyRow label={role} required>
        <Select
          variant="standard" fullWidth displayEmpty value={chosen?.id ?? ''} SelectDisplayProps={{ 'aria-label': role }}
          onChange={(event) => onChange({ ...value, [key]: options.find((option) => option.id === event.target.value) ?? null })}
          renderValue={() => (chosen ? deploymentText(t, chosen.application_name, chosen)
            : <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t(`${base}.choose`)}</Box>)}
        >
          {items}
        </Select>
        {!chosen && suggested && (
          <Stack direction="row" spacing={1} alignItems="center" sx={noteSx}>
            <span>{t(`${base}.suggested`, { deployment: deploymentText(t, suggested.application_name, suggested) })}</span>
            <Button size="small" variant="text" onClick={() => onChange({ ...value, [key]: suggested })}
              aria-label={t(`${base}.useSuggestionFor`, { role })}>
              {t(`${base}.useSuggestion`)}
            </Button>
          </Stack>
        )}
        {conflict && (
          <Typography sx={noteSx}>
            {conflict.code === 'path_conflict' ? t(`${base}.conflicts.path`)
              : others ? t(`${base}.conflicts.none`) : t(`${base}.conflicts.noneIn`, { environment: environmentLabel(t, environment) })}
          </Typography>
        )}
      </PropertyRow>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {side('source')}
      {side('target')}
      {choices.isLoading && <Typography role="status" sx={noteSx}>{t('common:status.loading')}</Typography>}
      {choices.isError && <Typography role="alert" sx={{ ...noteSx, color: 'kanap.danger' }}>{getApiErrorMessage(choices.error, t, t(`${base}.loadFailed`))}</Typography>}
      <Box>
        <Button size="small" variant="text" onClick={() => setOthers((shown) => !shown)}>
          {others ? t(`${base}.onlyEnvironment`, { environment: environmentLabel(t, environment) }) : t(`${base}.showOthers`)}
        </Button>
      </Box>
    </Box>
  );
}
