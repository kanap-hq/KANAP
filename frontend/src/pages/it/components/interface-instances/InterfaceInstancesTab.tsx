import React from 'react';
import { Alert, Box, Button, ButtonBase, IconButton, ListItemButton, Stack } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Link from '@mui/icons-material/Link';
import LinkOff from '@mui/icons-material/LinkOff';
import Terminal from '@mui/icons-material/Terminal';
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
import { cardLabels, directJobs, usageTransfer } from '../interface-flow/directGroups';
import RelayDialog from './RelayDialog';
import type { SettingsProps } from './TechnicalSettings';
import { StatusText } from './InstanceSummary';
import { deploymentText, instanceLabel, instanceTitle, legText, restrictionText, usageText } from './labels';
import { binding, diagramGroups, form, ownerOf, ui } from './model';
import { useInstanceGestures } from './useInstanceGestures';
import type { DiagramData, InstanceUsage, InterfaceInstanceRow } from './types';

export type InterfaceInstancesTabProps = { interfaceId: string; canManage: boolean; openInstanceId?: string | null;
  onMapping?: (messageId: string) => void;
  detail?: SettingsProps['detail'] | null; onReload?: () => void;
};

export default function InterfaceInstancesTab({ interfaceId, canManage, openInstanceId, detail, onReload, onMapping }: InterfaceInstancesTabProps) {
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
    async (id) => {
      if (id) select(id);
      return (await read.refetch()).data;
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
  const open = (usages: InstanceUsage[], links = false, job?: InstanceUsage[]) => {
    if (!job && usages.length > 1) {
      setChooser({ usages, links });
      return;
    }
    const u = usages[0];
    const p = byId.get(u.interface_instance_id);
    const leg = legs.get(u.interface_leg_id ?? '');
    if (leg && p) gestures.openCell(p, leg, u, links, job);
  };
  const unknown = t('workspace.interface.exchange.unknown');
  const status = (code: string | null) => (code ? <StatusText code={code} /> : <span>{unknown}</span>);
  const jobOf = (usages: InstanceUsage[]) => usages.map((u) => u.effective_job_name?.trim()).find(Boolean);
  /** Marks the place where a job runs: its name on hover, its window on click. */
  const runs = (usages: InstanceUsage[], place: string, onClick: () => void) => {
    const job = jobOf(usages) ?? t(form + 'jobUnnamed');
    return (
      <TextTooltip asChild title={job}>
        <IconButton size="small" aria-label={[job, t(form + 'runner') + ' ' + place].join(' · ')} onClick={onClick}>
          <Terminal sx={{ fontSize: 16 }} />
        </IconButton>
      </TextTooltip>
    );
  };
  const runner = (usages: InstanceUsage[]) => usages.find((u) => u.job_runner_instance_id || u.job_runner_label);
  /** The place of a job in words, for one that runs on no card of the drawing. */
  const placeText = (u: InstanceUsage | undefined) => {
    const place = data.deployments.find((d) => d.id === u?.job_runner_instance_id);
    return place ? deploymentText(t, place.application_name, place)
      : u?.job_runner_label || (u && ownerOf(data, u)?.runner?.application_name) || undefined;
  };
  const node = (id: string, group: InstanceUsage[], side: 'source' | 'target', job?: InstanceUsage[]): DiagramNode => {
    const u = group[0];
    const leg = legs.get(u.interface_leg_id ?? '');
    const dep = u[`${side}_deployment`];
    const name = u[`${side}_application_name`] || unknown;
    const owner = ownerOf(data, u);
    const links = group.map((g) => ownerOf(data, g)?.connections);
    const withheld = links.some((l) => !l);
    const linked = links.every((l) => l?.length);
    const networks = links.flatMap((l) => l ?? []).map((l) => [l.connection_reference, l.name].filter(Boolean).join(' · '));
    const deployment = dep && deploymentLabelFull(t, dep);
    const details = [cardLabels(group.map((g) => legs.get(g.interface_leg_id ?? '')?.flow_label)), deployment].filter(Boolean);
    const line = [...new Set(details)].join(' · ');
    const count = owner?.usages.length ?? (job ? 1 : group.length);
    const caption = withheld
      ? t(ui + 'sharedConfig.links.withheld')
      : [!linked && t(binding + 'missingConnection'), ...new Set(networks)].filter(Boolean).join(', ');
    const warning = group.some((r) => r.out_of_rule || r.outside_interface_instance_environment || r.cross_environment);
    const common = group.every((g) => g.status === u.status);
    const here = !!dep && runner(job ?? group)?.job_runner_instance_id === dep.id;
    const tip = [
      u.shared_leg_name && t(ui + 'halfInterface', { name: u.shared_leg_name }),
      count > 1 && t(form + 'uses', { count }),
      line,
      warning && t(group.some((g) => g.out_of_rule) ? ui + 'blockers.companiesOutOfScope' : form + 'outside'),
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id,
      name,
      onOpen: () => open(group, false, job),
      detail: (
        <Stack spacing={0.75}>
          <TextTooltip title={tip} sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {line}
          </TextTooltip>
          <Stack direction="row" alignItems="center" gap={0.5} sx={{ mr: here ? 7.5 : 4, overflow: 'hidden' }}>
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
          {here && runs(job ?? group, deploymentText(t, name, dep), () => open(group, false, job))}
          <TextTooltip asChild title={caption}>
            <IconButton size="small" aria-label={caption + ' · ' + name} onClick={() => open(group, true, job)}>
              {linked ? (
                <Link sx={{ fontSize: 16 }} />
              ) : (
                <LinkOff sx={{ fontSize: 16, color: !withheld && group.some((g, i) => g.status === 'active' && !links[i]!.length) ? 'kanap.orange' : 'kanap.text.tertiary' }} />
              )}
            </IconButton>
          </TextTooltip>
        </Stack>
      ),
    };
  };
  const section = (active: InterfaceInstanceRow) => {
    const groups = diagramGroups([active]);
    const inputs = [...groups.inputs].map(([key, usages]) => node(key, usages, 'source'));
    const outputs: DiagramOutput[] = groups.deliveries.filter(d => d.usage.leg_type === 'load').map(({ usage: u, inputs, steps, gap }) => {
      const relay = [u.source_application_name, environmentLabel(t, u.source_environment)].filter(Boolean).join(' · ');
      // The jobs of this path that the middleware runs, then those run by none of the applications drawn.
      const path = [...inputs.flatMap((key) => groups.inputs.get(key) ?? []), ...steps, u];
      const onRelay = path.filter((p) => p.job_runner_instance_id && p.job_runner_instance_id === u.source_deployment?.id);
      const elsewhere = path.filter((p) => runner([p]) && ![p.source_deployment?.id, p.target_deployment?.id].includes(p.job_runner_instance_id));
      return {
        ...node(u.id, [u], 'target'),
        inputs,
        route: t('workspace.interface.exchange.via', { name: relay || unknown }),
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
        place: [...new Set(elsewhere.map(placeText))].filter(Boolean).join(', ') || undefined,
        boxAction: onRelay.length > 0 && runs(onRelay, relay, () => (onRelay.length === 1 ? open(onRelay) : setRelay(u))),
        onRoute: () => setRelay(u),
      };
    });
    const direct = new Map(active.usages.filter((u) => u.leg_type === 'direct').map((u) => [u.id, u]));
    const pick = (ids: string[]) => ids.map((key) => direct.get(key)!);
    for (const drawn of directJobs([...direct.values()].map(usageTransfer))) {
      const job = pick(drawn.ids);
      const run = runner(job);
      const drawnHere = job.some((u) => run?.job_runner_instance_id && [u.source_deployment?.id, u.target_deployment?.id].includes(run.job_runner_instance_id));
      inputs.push(...drawn.inputs.map((card) => node(card.key, pick(card.ids), 'source', job)));
      for (const box of drawn.boxes) {
        const usages = pick(box.ids);
        const gap = groups.deliveries.find((d) => d.gap && box.ids.includes(d.usage.id))?.gap;
        const shared = {
          box: box.key,
          inputs: box.inputs,
          route: jobOf(job) ?? t('enums.routeType.direct'),
          place: drawnHere ? undefined : placeText(run),
          steps: [messageSummary(t, data.messages, usages.map((u) => u.interface_leg_id ?? ''), active.id), gap && t(form + gap)]
            .filter(Boolean).join(', '),
          onRoute: () => open(usages, false, job),
        };
        outputs.push(...box.outputs.map((card) => ({ ...node(card.key, pick(card.ids), 'target', job), ...shared })));
      }
    }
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
              const label = [legText(t, leg), t(form + state)].join(' · ');
              return !canManage ? (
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
  const settings = detail ? { detail, canManage,
    onReload: () => { setRelay(undefined); void read.refetch(); onReload?.(); } } : undefined;
  return (
    <Stack spacing={2} sx={{ fontSize: 13 }}>
      {error}
      {(!all.length || canManage) && <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
        <Box sx={{ flex: 1 }}>{!all.length && t(ui + 'empty')}</Box>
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
