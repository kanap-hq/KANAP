import React from 'react';
import { Alert, Box, Button, IconButton, ListItemButton, MenuItem, Select, Stack } from '@mui/material';
import Link from '@mui/icons-material/Link';
import LinkOff from '@mui/icons-material/LinkOff';
import Warning from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import api from '../../../../api';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { KanapDialog } from '../../../../components/design';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { environmentLabel, compareEnvironments } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import InterfaceDiagram, { type DiagramNode, type DiagramOutput } from '../interface-flow/InterfaceDiagram';
import TechnicalSettings, { type SettingsProps } from './TechnicalSettings';
import { StatusText } from './InstanceSummary';
import { instanceLabel, instanceTitle, restrictionText, stepLabel, usageText } from './labels';
import { binding, diagramGroups, form, ownerOf, ui } from './model';
import { useInstanceGestures } from './useInstanceGestures';
import type { DiagramData, InstanceUsage, InterfaceInstanceRow } from './types';

export type InterfaceInstancesTabProps = { interfaceId: string; canManage: boolean; openInstanceId?: string | null;
  detail?: SettingsProps['detail'] | null; onReplaceLegs?: SettingsProps['onReplaceLegs']; onReload?: () => void;
};

export default function InterfaceInstancesTab({ interfaceId, canManage, openInstanceId, detail, onReplaceLegs, onReload }: InterfaceInstancesTabProps) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  const statusName = (code: string) => labelFor('lifecycleStatus', code) || code;
  const [selected, select] = React.useState(openInstanceId ?? '');
  const [chooser, setChooser] = React.useState<{ usages: InstanceUsage[]; links: boolean }>();
  React.useEffect(() => {
    select(openInstanceId ?? '');
  }, [interfaceId, openInstanceId]);
  const read = useInterfaceQuery({
    queryKey: ['interface-instances', interfaceId, 'diagram'],
    refetchOnMount: 'always',
    queryFn: async ({ signal }) => (await api.get<DiagramData>(`/interfaces/${interfaceId}/instance-editor`, { signal })).data,
  });
  const data = read.data;
  const gestures = useInstanceGestures(
    data,
    (id) => {
      if (id) select(id);
      void read.refetch();
    },
    canManage,
  );
  const error = read.isError && (
    <Alert severity="error">{getApiErrorMessage(read.error, t, t('messages.loadInterfaceFailed'))}</Alert>
  );
  if (!data) return error;
  const title = (p: InterfaceInstanceRow) => instanceLabel(t, p, data.instances);
  const all = [...data.instances].sort(
    (a, b) => compareEnvironments(a.environment, b.environment) || title(a).localeCompare(title(b)),
  );
  const active = all.length === 1 ? all[0] : all.find((i) => i.id === selected);
  const rows = active ? [active] : all;
  const groups = diagramGroups(rows);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const legs = new Map(data.legs.map((l) => [l.id, l]));
  const open = (usages: InstanceUsage[], links = false) => {
    if (usages.length > 1) {
      setChooser({ usages, links });
      return;
    }
    const u = usages[0];
    const p = byId.get(u.interface_instance_id);
    const leg = legs.get(u.interface_leg_id ?? '');
    if (leg && p) gestures.openCell(p, leg, u, links);
  };
  const unknown = t('workspace.interface.exchange.unknown');
  const status = (code: string | null) => (code ? <StatusText code={code} /> : <span>{unknown}</span>);
  const node = (id: string, group: InstanceUsage[], side: 'source' | 'target'): DiagramNode => {
    const u = group[0],
      row = byId.get(u.interface_instance_id)!;
    const leg = legs.get(u.interface_leg_id ?? '');
    const dep = u[`${side}_deployment`];
    const name = u[`${side}_application_name`] || unknown;
    const owner = ownerOf(data, u);
    const links = owner?.connections;
    const deployment = dep && deploymentLabelFull(t, dep);
    const part = !active && group.length === 1 && instanceTitle(t, row, data.instances);
    const details = [leg?.flow_label, deployment, part && !deployment?.includes(part) && part].filter(Boolean);
    const line = [...new Set(details)].join(' · ');
    const count = owner?.usages.length ?? group.length;
    const caption = !links
      ? t(ui + 'sharedConfig.links.withheld')
      : links.length
        ? links.map((l) => [l.connection_reference, l.name].filter(Boolean).join(' · ')).join(', ')
        : t(binding + 'missingConnection');
    const warning = group.some((r) => r.out_of_rule || r.outside_interface_instance_environment || r.cross_environment);
    const common = group.every((g) => g.status === u.status);
    const tip = [
      u.shared_leg_name && t(ui + 'halfInterface', { name: u.shared_leg_name }),
      count > 1 && t(form + 'uses', { count }),
      line,
      warning && t(u.out_of_rule ? ui + 'blockers.companiesOutOfScope' : form + 'outside'),
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id,
      name,
      onOpen: () => open(group),
      detail: (
        <Stack spacing={0.75}>
          <TextTooltip title={tip} sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {line}
          </TextTooltip>
          <Stack direction="row" alignItems="center" gap={0.5} sx={{ mr: 4, overflow: 'hidden' }}>
            {common ? status(u.status) : t(form + 'varies')}
            {warning && <Warning sx={{ fontSize: 15, color: 'kanap.orange' }} aria-label={tip} />}
            {count > 1 && (
              <TextTooltip title={tip} sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                · {t(form + 'uses', { count })}
              </TextTooltip>
            )}
          </Stack>
        </Stack>
      ),
      action: (
        <Stack direction="row">
          <TextTooltip asChild title={caption}>
            <IconButton size="small" aria-label={caption + ' · ' + name} onClick={() => open(group, true)}>
              {links?.length ? (
                <Link sx={{ fontSize: 16 }} />
              ) : (
                <LinkOff sx={{ fontSize: 16, color: links && u.status === 'active' ? 'kanap.orange' : 'kanap.text.tertiary' }} />
              )}
            </IconButton>
          </TextTooltip>
          {!data.complex_edits &&
            leg &&
            group.length === 1 &&
            canManage &&
            u.leg_type !== 'direct' &&
            gestures.renderCellAction(row, leg, u)}
        </Stack>
      ),
    };
  };
  const inputs = [...groups.inputs].map(([key, usages]) => node(key, usages, 'source'));
  const outputs: DiagramOutput[] = groups.deliveries.map(({ usage: u, inputs, steps, broken }) => {
    const direct = u.leg_type === 'direct';
    const relay = [u.source_application_name, environmentLabel(t, u.source_environment)].filter(Boolean).join(' · ');
    return {
      ...node(u.id, [u], 'target'),
      direct,
      inputs,
      route: direct ? t('enums.routeType.direct') : t('workspace.interface.exchange.via', { name: relay || unknown }),
      steps: [
        broken && unknown,
        ...steps.map((s) =>
          [
            legs.get(s.interface_leg_id ?? '')?.flow_label || s.effective_job_name || legTypeLabel(t, s.leg_type),
            s.status && statusName(s.status),
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      ]
        .filter(Boolean)
        .join(', '),
      onRoute: () => open(steps.length ? steps : [u]),
    };
  });
  const missing = rows.flatMap((p) =>
    data.legs
      .filter(
        (l) =>
          !p.usages.some((u) => u.interface_leg_id === l.id) &&
          (l.leg_type !== 'transform' || p.deliveries?.some((d) => d.step_leg_ids.includes(l.id))),
      )
      .map((leg) => ({ p, leg, excluded: p.excluded_leg_ids?.includes(leg.id) })),
  );
  const served = active?.effective_companies.map((c) => c.name).join(', ');
  const coverage =
    active &&
    [
      restrictionText(t, active, data.effective_companies ?? []),
      served !== instanceTitle(t, active, all) && served,
      active.provisional && (served || active.lifecycle) && t(form + 'pendingCoverage'),
      active.out_of_rule && t(ui + 'blockers.companiesOutOfScope'),
      data.companies_withheld && t(form + 'hidden'),
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <Stack spacing={1.5} sx={{ fontSize: 13 }}>
      {error}
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
          {!all.length ? (
            t(ui + 'empty')
          ) : all.length > 1 ? (
            <Select
              variant="standard"
              displayEmpty
              value={active?.id ?? ''}
              SelectDisplayProps={{ 'aria-label': t(form + 'filter') }}
              onChange={(e) => select(e.target.value)}
              renderValue={() => (active ? title(active) : t(form + 'all'))}
            >
              <MenuItem value="">{t(form + 'all')}</MenuItem>
              {all.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  <Stack direction="row" spacing={2} alignItems="center">
                    <span>{title(p)}</span>
                    {status(p.lifecycle)}
                  </Stack>
                </MenuItem>
              ))}
            </Select>
          ) : (
            <span>{title(all[0])}</span>
          )}
          {active && (
            <>
              {status(active.lifecycle)}
              {canManage && gestures.renderActions(active)}
              {coverage && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{coverage}</Box>}
            </>
          )}
        </Stack>
        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
          {detail && onReplaceLegs && !!data.legs.length && <TechnicalSettings detail={detail} canManage={canManage}
            onReplaceLegs={onReplaceLegs} onReload={() => { void read.refetch(); onReload?.(); }} />}
          {canManage && gestures.tabAction}
        </Stack>
      </Stack>
      {!!(inputs.length || outputs.length) && <InterfaceDiagram inputs={inputs} outputs={outputs} />}
      {!!(missing.length || groups.other.length) && (
        <Stack direction="row" flexWrap="wrap" gap={1}>
          {missing.map(({ p, leg, excluded }) => {
            const state = excluded ? 'outOfScope' : leg.target.length && leg.source.length ? 'later' : 'noDeployment';
            const app = leg.leg_type === 'extract' ? leg.source_name : leg.target_name;
            const name = stepLabel(leg) || legTypeLabel(t, leg.leg_type);
            const label = [!active && title(p), name, data.deliveries.length > 1 && app !== name && app, t(form + state)]
              .filter(Boolean)
              .join(' · ');
            return !canManage || (excluded && !data.complex_edits) ? (
              <Box key={p.id + leg.id} sx={{ color: 'kanap.text.secondary' }}>
                {label}
              </Box>
            ) : (
              <TextTooltip asChild key={p.id + leg.id} title={excluded ? t(form + 'restore') : ''}>
                <Button variant="action" onClick={() => gestures.openCell(p, leg, null)}>
                  {label}
                </Button>
              </TextTooltip>
            );
          })}
          {groups.other.map((u) => (
            <Button variant="action" key={u.id} onClick={() => open([u])}>
              {usageText(t, u)}
            </Button>
          ))}
        </Stack>
      )}
      {!!data.unassigned_count && <Box>{t(ui + 'outOfRoute', { count: data.unassigned_count })}</Box>}
      {chooser && (
        <KanapDialog
          open
          title={t(form + 'filter')}
          onClose={() => setChooser(undefined)}
          showSave={false}
          onSave={() => undefined}
        >
          {chooser.usages.map((u) => (
            <ListItemButton
              key={u.id}
              onClick={() => {
                setChooser(undefined);
                open([u], chooser.links);
              }}
            >
              <Box sx={{ flex: 1 }}>
                {title(byId.get(u.interface_instance_id)!)} · {usageText(t, u)}
              </Box>
              {status(u.status)}
            </ListItemButton>
          ))}
        </KanapDialog>
      )}
      {gestures.dialogs}
    </Stack>
  );
}
