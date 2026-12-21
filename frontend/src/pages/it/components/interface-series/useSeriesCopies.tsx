import React from 'react';
import { MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { useQueries } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import type { SeriesCopies } from '../../../../api/endpoints/interfaceChanges';
import { PropertyRow } from '../../../../components/design';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import type { InterfaceInstancesRead, UsageDeployment } from '../interface-instances/types';
import { MAX_INSTANCES, MAX_ROWS, MAX_ROW_INSTANCES, type SeriesSide } from './seriesDraft';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type App = { id: string; name: string };
type Draft = { app: App; name: string; deployments: Record<string, string> };

/** A full copy changes exactly one end. Group by deployment id, even when two occurrences
 * have the same environment. Only an unambiguous deployment can be preselected. */
export function useSeriesCopies(model: InterfaceInstancesRead | undefined, apps: App[], loading: boolean, failed: boolean) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.series';
  const [selected, select] = React.useState('');
  const [rows, setRows] = React.useState<Draft[]>([]);
  const ends = model?.legs.flatMap(leg => (['sources', 'targets'] as const).flatMap((side: SeriesSide) => {
    const source = side === 'sources';
    const app = source ? leg.source_application_id : leg.target_application_id;
    if (!app) return [];
    const name = apps.find(a => a.id === app)?.name;
    const label = [t(`workspace.interface.flow.${source ? 'source' : 'target'}`), name, leg.flow_label].filter(Boolean).join(' · ');
    return [{ key: side + leg.id, leg, side, app, name, label }];
  })) ?? [];
  const end = ends.find(e => e.key === selected);
  const required = new Map<string, UsageDeployment>();
  let incomplete = !end?.name;
  for (const use of model?.instances.flatMap(i => i.usages) ?? []) {
    if (!end || use.interface_leg_id !== end.leg.id) continue;
    const deployment = end.side === 'sources' ? use.source_deployment : use.target_deployment;
    if (deployment) required.set(deployment.id, deployment);
    else incomplete = true;
  }
  const deployments = useQueries({ queries: rows.map(({ app }) => ({
    queryKey: ['application-deployments', app.id],
    enabled: required.size > 0,
    queryFn: async () => {
      const { data } = await api.get<UsageDeployment[] | { items: UsageDeployment[] }>(`/applications/${app.id}/deployments`);
      return Array.isArray(data) ? data : data.items;
    },
  })) });
  const targets = rows.map((row, i) => {
    const options = deployments[i].data ?? [];
    const pairs = [...required.values()].map(from => {
      const same = options.filter(d => d.environment === from.environment);
      const to = row.deployments[from.id] ?? (same.length === 1 ? same[0].id : '');
      return { from, to: options.some(d => d.id === to) ? to : '' };
    });
    return { row, options, pairs };
  });
  const count = model?.instances.length ?? 0;
  const tooMany = rows.length > MAX_ROWS || count > MAX_ROW_INSTANCES || rows.length * count > MAX_INSTANCES;
  const ready = !tooMany && !incomplete && rows.length && targets.every(({ row, pairs }) => row.name.trim() && pairs.every(p => p.to));
  const command: SeriesCopies | null = ready && model && end ? {
    operation: 'create_interface_series', interface_id: model.id, model_leg_id: end.leg.id, side: end.side,
    rows: targets.map(({ row, pairs }) => ({ application_id: row.app.id, name: row.name.trim(),
      deployments: pairs.map(p => ({ from: p.from.id, to: p.to })) })),
  } : null;
  const names = rows.map(row => ({ source: end?.name ?? '', target: row.app.name, interface: row.name }));
  const change = (index: number, patch: Partial<Draft>) => setRows(before => before.map((row, i) => i === index ? { ...row, ...patch } : row));
  const form = (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">{t(`${base}.copyHint`)}</Typography>
      <PropertyRow label={t(`${base}.replace`)}>
        <Select variant="standard" fullWidth displayEmpty value={selected} inputProps={{ 'aria-label': t(`${base}.replace`) }}
          onChange={event => { select(event.target.value); setRows([]); }}>
          <MenuItem sx={drawerMenuItemSx} value="" disabled>{t(`${base}.chooseEnd`)}</MenuItem>
          {ends.map((e, index) => <MenuItem sx={drawerMenuItemSx} key={e.key} disabled={!e.name} value={e.key}>
            {ends.some(other => other !== e && other.label === e.label) ? `${e.label} (${index + 1})` : e.label}
          </MenuItem>)}
        </Select>
      </PropertyRow>
      <PropertyRow label={t(`${base}.replacements`)}>
        <MultiChoiceField<App> options={apps.filter(a => a.id !== end?.app)} value={rows.map(r => r.app)}
          onChange={chosen => setRows(chosen.map(app => rows.find(r => r.app.id === app.id) ??
            { app, name: [model?.name, app.name].join(' · '), deployments: {} }))}
          getOptionLabel={a => a.name} getOptionKey={a => a.id} isOptionEqualToValue={(a,b) => a.id === b.id}
          disabled={!end} loading={loading} loadError={failed ? t('messages.loadInterfaceFailed') : undefined}
          ariaLabel={t(`${base}.replacements`)} size="small" />
      </PropertyRow>
      {tooMany && <Typography role="alert" color="error">{rows.length > MAX_ROWS ? t(`${base}.tooManyRows`, { max: MAX_ROWS }) : count > MAX_ROW_INSTANCES ? t(`${base}.tooManyInstances`, { max: MAX_ROW_INSTANCES }) : t(`${base}.tooManyInstancesInAll`, { max: MAX_INSTANCES })}</Typography>}
      {targets.map(({ row, options, pairs }, i) => (
        <Stack key={row.app.id} spacing={1}>
          <PropertyRow label={row.app.name}>
            <TextField fullWidth variant="standard" value={row.name} inputProps={{ 'aria-label': t(`${base}.name`, names[i]) }}
              onChange={e => change(i, { name: e.target.value })} />
          </PropertyRow>
          {deployments[i].isError && <Typography role="alert" color="error">{t('messages.loadInterfaceFailed')}</Typography>}
          {pairs.map(({ from, to }) => {
            const instance = deploymentLabelFull(t, from);
            return (
              <PropertyRow key={from.id} label={instance}>
                <Select variant="standard" fullWidth displayEmpty value={to}
                  inputProps={{ 'aria-label': t(`${base}.deploymentOf`, { instance, application: row.app.name }) }}
                  onChange={e => change(i, { deployments: { ...row.deployments, [from.id]: e.target.value } })}>
                  <MenuItem sx={drawerMenuItemSx} value="" disabled>{t(`${base}.${!options.length && !deployments[i].isLoading ? 'noDeploymentHere' : 'chooseDeployment'}`)}</MenuItem>
                  {options.map(d => <MenuItem sx={drawerMenuItemSx} key={d.id} value={d.id}>{deploymentLabelFull(t, d)}</MenuItem>)}
                </Select>
              </PropertyRow>
            );
          })}
        </Stack>
      ))}
    </Stack>
  );
  return { enabled: !!model?.complete_copy && ends.length > 0, form, command, names };
}
