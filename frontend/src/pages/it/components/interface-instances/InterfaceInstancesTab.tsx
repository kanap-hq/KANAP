import React from 'react';
import { Alert, Box, Button, ButtonBase, IconButton, ListItemButton, Stack } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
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
import { messageSummary } from '../interface-flow/flow';
import RelayDialog from './RelayDialog';
import TechnicalSettings, { type SettingsProps } from './TechnicalSettings';
import { StatusText } from './InstanceSummary';
import { instanceLabel, instanceTitle, restrictionText, stepLabel, usageText } from './labels';
import { binding, diagramGroups, form, ownerOf, ui } from './model';
import { useInstanceGestures } from './useInstanceGestures';
import type { DiagramData, InstanceUsage, InterfaceInstanceRow } from './types';

export type InterfaceInstancesTabProps = { interfaceId: string; canManage: boolean; openInstanceId?: string | null;
  onMapping?: (messageId: string) => void;
  detail?: SettingsProps['detail'] | null; onReplaceLegs?: SettingsProps['onReplaceLegs']; onReload?: () => void;
};

export default function InterfaceInstancesTab({ interfaceId, canManage, openInstanceId, detail, onReplaceLegs, onReload, onMapping }: InterfaceInstancesTabProps) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  const statusName = (code: string) => labelFor('lifecycleStatus', code) || code;
  const [focus, select] = React.useState(openInstanceId ?? '');
  const [relay, setRelay] = React.useState<InstanceUsage>();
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
    canManage, onMapping,
  );
  const error = read.isError && (
    <Alert severity="error">{getApiErrorMessage(read.error, t, t('messages.loadInterfaceFailed'))}</Alert>
  );
  const [folded, fold] = React.useState(new Set<string>());
  const target = React.useRef<HTMLElement>(null);
  const showing = data?.instances.some(p => p.id === focus);
  React.useEffect(() => {
    if (!showing) return;
    fold(was => { const next = new Set(was); next.delete(focus); return next; });
    target.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focus, showing]);
  if (!data) return error;
  const title = (p: InterfaceInstanceRow) => instanceLabel(t, p, data.instances);
  const all = [...data.instances].sort(
    (a, b) => compareEnvironments(a.environment, b.environment) || title(a).localeCompare(title(b)),
  );
  const byId = new Map(all.map(r => [r.id, r]));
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
    const details = [leg?.flow_label, deployment].filter(Boolean);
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
  const section = (active: InterfaceInstanceRow) => {
    const groups = diagramGroups([active]);
    const inputs = [...groups.inputs].map(([key, usages]) => node(key, usages, 'source'));
    const outputs: DiagramOutput[] = groups.deliveries.map(({ usage: u, inputs, steps, gap }) => {
      const direct = u.leg_type === 'direct';
      const relay = [u.source_application_name, environmentLabel(t, u.source_environment)].filter(Boolean).join(' · ');
      return {
        ...node(u.id, [u], 'target'),
        direct,
        inputs,
        route: direct ? t('enums.routeType.direct') : t('workspace.interface.exchange.via', { name: relay || unknown }),
        steps: [
          messageSummary(t, data.messages, u.interface_leg_id ?? '', active.id),
          gap && t(form + gap),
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
        onRoute: () => direct ? open([u]) : setRelay(u),
      };
    });
    const missing = data.legs
        .filter(
          (l) =>
            !active.usages.some((u) => u.interface_leg_id === l.id) &&
            (l.leg_type !== 'transform' || active.deliveries?.some((d) => d.step_leg_ids.includes(l.id))),
        )
        .map((leg) => ({ leg, excluded: active.excluded_leg_ids?.includes(leg.id) }));
    const served = active.effective_companies.map((c) => c.name).join(', ');
    const coverage =
      [
        restrictionText(t, active, data.effective_companies ?? []),
        served !== instanceTitle(t, active, all) && served,
        active.provisional && (served || active.restriction.length > 0) && !data.companies_withheld && t(form + 'pendingCoverage'),
        active.out_of_rule && t(ui + 'blockers.companiesOutOfScope'),
        data.companies_withheld && t(form + 'hidden'),
      ]
        .filter(Boolean)
        .join(' · ');
    const expanded = !folded.has(active.id);
    return (
      <Box key={active.id} component="section" ref={active.id === focus ? target : undefined}
        sx={{ border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '8px', overflow: 'hidden' }}>
        <Stack direction="row" gap={1.5} alignItems="center" sx={{ pl: 0.5, pr: 1, minHeight: 40, bgcolor: 'kanap.bg.drawer' }}>
          <ButtonBase aria-expanded={expanded} onClick={() => fold(was => {
            const next = new Set(was);
            if (next.has(active.id)) next.delete(active.id);
            else next.add(active.id);
            return next;
          })} sx={{ fontSize: 14, fontWeight: 500, gap: 0.5, px: 1, minHeight: 40, flexShrink: 0, maxWidth: '60%', textAlign: 'left',
            '&:focus-visible': { outline: '2px solid', outlineColor: 'kanap.teal', outlineOffset: '-2px' } }}>
            <ExpandMore sx={{ fontSize: 18, color: 'kanap.text.secondary', transform: expanded ? undefined : 'rotate(-90deg)' }} />
            {title(active)}
          </ButtonBase>
          {status(active.lifecycle)}
          <TextTooltip cutOnly title={coverage} sx={{ flex: 1, minWidth: 0, fontSize: 12, color: 'kanap.text.secondary',
            overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{coverage}</TextTooltip>
          {canManage && gestures.renderActions(active)}
        </Stack>
        {expanded && <Box sx={{ borderTop: '1px solid', borderColor: 'kanap.border.soft' }}>
        {!!(inputs.length || outputs.length) && <InterfaceDiagram bare inputs={inputs} outputs={outputs} />}
        {!!(missing.length || groups.other.length) && (
          <Stack direction="row" flexWrap="wrap" gap={1} sx={{ px: 2, pb: 2, pt: inputs.length || outputs.length ? 0 : 2 }}>
            {missing.map(({ leg, excluded }) => {
              const state = excluded ? 'outOfScope' : leg.target.length && leg.source.length ? 'later' : 'noDeployment';
              const app = leg.leg_type === 'extract' ? leg.source_name : leg.target_name;
              const name = stepLabel(leg) || legTypeLabel(t, leg.leg_type);
              const label = [!leg.flow_label && app !== name && app, name, t(form + state)]
                .filter(Boolean)
                .join(' · ');
              return !canManage || (excluded && !data.complex_edits) ? (
                <Box key={leg.id} sx={{ color: 'kanap.text.secondary' }}>
                  {label}
                </Box>
              ) : (
                <TextTooltip asChild key={leg.id} title={excluded ? t(form + 'restore') : ''}>
                  <Button variant="action" onClick={() => gestures.openCell(active, leg, null)}>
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
        </Box>}
      </Box>
    );
  };
  const instance = relay && byId.get(relay.interface_instance_id);
  const settings = detail && onReplaceLegs ? { detail, canManage, onReplaceLegs,
    onReload: () => { setRelay(undefined); void read.refetch(); onReload?.(); } } : undefined;
  return (
    <Stack spacing={2} sx={{ fontSize: 13 }}>
      {error}
      {(!all.length || canManage || !data.complex_edits) && <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
        <Box sx={{ flex: 1 }}>{!all.length && t(ui + 'empty')}</Box>
        {!data.complex_edits && settings && !!data.legs.length && <TechnicalSettings {...settings} />}
        {canManage && gestures.tabAction}
      </Stack>}
      {all.map(section)}
      {relay && instance && <RelayDialog data={data} row={instance} output={relay} settings={settings} canManage={canManage}
        onClose={() => setRelay(undefined)} onMapping={onMapping}
        onOpen={(leg, usage) => { setRelay(undefined); gestures.openCell(instance, leg, usage); }} />}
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
