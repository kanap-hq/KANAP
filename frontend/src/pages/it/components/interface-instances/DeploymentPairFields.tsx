import React from 'react';
import { Box, Button, MenuItem, Select, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { PropertyRow } from '../../../../components/design';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentText } from './labels';
import type { BindingEnd, BindingEnds, LegDeploymentChoices } from './types';
import { drawerMenuItemSx } from '../../../../theme/formSx';

const base = 'workspace.interface.instances.path';
const noteSx = { fontSize: 12, lineHeight: 1.35, mt: 0.5, color: 'kanap.text.secondary' } as const;
/** The deployments a cell may name, read again after every write of its interface. */
export const LEG_CHOICES_KEY = 'interface-binding-deployments';

/**
 * The deployments each end of one cell may name (`GET /interfaces/:id/binding-deployments`): the
 * instance's environment first, every environment once `others` is on. The server computes them from
 * the instance's other bindings, so the read is never served stale.
 */
export function useLegChoices(interfaceId: string, legId: string | null, environment: string, instanceId: string | null) {
  const [others, setOthers] = React.useState(false);
  const query = useQuery({
    queryKey: [LEG_CHOICES_KEY, interfaceId, legId, environment, instanceId, others],
    queryFn: async ({ signal }) => (await api.get<LegDeploymentChoices>(`/interfaces/${interfaceId}/binding-deployments`, {
      params: {
        interface_leg_id: legId, environment, ...(instanceId ? { interface_instance_id: instanceId } : {}),
        ...(others ? { source_environment: 'all', target_environment: 'all' } : {}),
      },
      signal,
    })).data,
    enabled: !!legId && !!environment,
    staleTime: 0,
    gcTime: 0,
  });
  return { query, others, setOthers };
}
export type LegChoices = ReturnType<typeof useLegChoices>;

export type DeploymentPairFieldsProps = {
  choices: LegChoices;
  leg: { from_role: string; to_role: string };
  /** The instance's environment: its deployments are offered first. */
  environment: string;
  value: BindingEnds;
  onChange: (next: BindingEnds) => void;
  roleLabel: (role: string) => string;
};

/**
 * The two deployments of one binding, chosen per role among those the server offers for this cell, each
 * with its real environment. Nothing is chosen for the person: the server's suggestion is offered, and
 * why an end has no deployment is said.
 */
export default function DeploymentPairFields({ choices, leg, environment, value, onChange, roleLabel }: DeploymentPairFieldsProps) {
  const { t } = useTranslation(['it', 'common']);
  const { query, others, setOthers } = choices;
  const roles = { source: roleLabel(leg.from_role), target: roleLabel(leg.to_role) };
  // Two ends with one name (a transformation on a middleware) are told apart.
  const twins = roles.source === roles.target;

  const side = (key: 'source' | 'target') => {
    const role = twins ? t(`${base}.${key === 'source' ? 'roleSource' : 'roleTarget'}`, { role: roles[key] }) : roles[key];
    const chosen = value[key];
    const offered: BindingEnd[] = query.data?.[key] ?? (chosen ? [chosen] : []);
    const text = (option: BindingEnd) => deploymentText(t, option.application_name, option);
    // A stored end the server no longer offers stays shown, marked, at its place in the order.
    const filtered = !!chosen && !others && chosen.environment !== environment;
    const stale = !!chosen && !filtered && !!query.data && !offered.some((option) => option.id === chosen.id);
    const at = stale ? offered.findIndex((option) => (compareEnvironments(option.environment, chosen.environment)
      || text(option).localeCompare(text(chosen), undefined, { sensitivity: 'base' })) > 0) : -1;
    const options = filtered && !offered.some(o => o.id === chosen.id) ? [chosen, ...offered] : !stale ? offered : at < 0 ? [...offered, chosen] : [...offered.slice(0, at), chosen, ...offered.slice(at)];
    const label = (option: BindingEnd) => (stale && option.id === chosen!.id ? `${text(option)} (${t('common:enumEditor.retiredSuffix')})` : text(option));
    const suggested = query.data && offered.find((option) => option.id === query.data[`suggested_${key}_deployment_id`]);
    const conflict = query.data?.conflicts.find((row) => row.side === key);
    const conflictText = conflict?.code === 'path_conflict' ? t(`${base}.conflicts.${others ? 'path' : 'pathElsewhere'}`)
      : others ? t(`${base}.conflicts.none`) : t(`${base}.conflicts.noneIn`, { environment: environmentLabel(t, environment) });
    return (
      <PropertyRow label={role} required>
        <Select
          variant="standard" fullWidth displayEmpty value={chosen?.id ?? ''} SelectDisplayProps={{ 'aria-label': role }}
          onChange={(event) => onChange({ ...value, [key]: options.find((option) => option.id === event.target.value) ?? null })}
          renderValue={() => (chosen ? label(chosen)
            : <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t(`${base}.choose`)}</Box>)}
        >
          {options.map((option) => <MenuItem sx={drawerMenuItemSx} key={option.id} value={option.id}>{label(option)}</MenuItem>)}
        </Select>
        {!chosen && suggested && (
          <Stack direction="row" spacing={1} alignItems="center" sx={noteSx}>
            <span>{t(`${base}.suggested`, { deployment: text(suggested) })}</span>
            <Button size="small" variant="text" onClick={() => onChange({ ...value, [key]: suggested })}
              aria-label={t(`${base}.useSuggestionFor`, { role })}>
              {t(`${base}.useSuggestion`)}
            </Button>
          </Stack>
        )}
        {conflict && <Typography sx={noteSx}>{conflictText}</Typography>}
      </PropertyRow>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {side('source')}
      {side('target')}
      {query.isLoading && <Typography role="status" sx={noteSx}>{t('common:status.loading')}</Typography>}
      {query.isError && <Typography role="alert" sx={{ ...noteSx, color: 'kanap.danger' }}>{t(`${base}.loadFailed`)}</Typography>}
      <Box>
        <Button size="small" variant="text" aria-pressed={others} onClick={() => setOthers((shown) => !shown)}>
          {t(`${base}.showOthers`)}
        </Button>
      </Box>
    </Box>
  );
}
