import React from 'react';
import { Alert, Box, Button, ButtonBase, IconButton, Stack } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Link from '@mui/icons-material/Link';
import LinkOff from '@mui/icons-material/LinkOff';
import Terminal from '@mui/icons-material/Terminal';
import Warning from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import api from '../../../../api';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { environmentLabel, compareEnvironments } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import InterfaceDiagram, { type DiagramNode, type DiagramOutput } from '../interface-flow/InterfaceDiagram';
import MessageMark from '../interface-flow/MessageMark';
import { messagesOf } from '../interface-flow/flow';
import { cardLabels, directJobs, relayBoxes, usageTransfer } from '../interface-flow/directGroups';
import { StatusText } from './InstanceSummary';
import { companyLabels } from '../servedCompanies';
import { deploymentText, instanceLabel, instanceTitle, placeOf, legText, restrictionText, usageText } from './labels';
import { binding, diagramGroups, form, jobKey, jobsHere, jobsIn, jobsThrough, linksOf, ui, type Held } from './model';
import { useInstanceGestures } from './useInstanceGestures';
import type { DiagramData, InstanceUsage, InterfaceInstanceRow, Job } from './types';

export type InterfaceInstancesTabProps = { interfaceId: string; canManage: boolean; openInstanceId?: string | null;
  onMapping?: (messageId: string) => void;
  onReload?: () => void;
};

export default function InterfaceInstancesTab({ interfaceId, canManage, openInstanceId, onReload, onMapping }: InterfaceInstancesTabProps) {
  const { t } = useTranslation(['it', 'common']);
  const [focus, select] = React.useState(openInstanceId ?? '');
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
    canManage, onMapping, onReload,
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
  const open = (usages: InstanceUsage[], job?: InstanceUsage[]) => {
    const u = usages[0];
    const p = byId.get(u.interface_instance_id);
    const leg = legs.get(u.interface_leg_id ?? '');
    if (leg && p) gestures.openCell(p, leg, u, job);
  };
  const unknown = t('workspace.interface.exchange.unknown');
  const status = (code: string | null) => (code ? <StatusText code={code} /> : <span>{unknown}</span>);
  /** What a mark says of a job: its name and its place. */
  type Mark = { name: string; at?: string | null; place?: string };
  const markOf = (job: Job): Mark => ({ name: job.name, at: job.runner_instance_id,
    place: job.runner_withheld ? t(form + 'runnerHidden') : job.runner ? `${t(form + 'runner')} ${placeOf(t, job)?.name ?? ''}`.trim() : undefined });
  /** A step of a middleware without a job goes by its name in the flow. */
  const stepName = (u: InstanceUsage) => legs.get(u.interface_leg_id ?? '')?.flow_label?.trim() || '';
  /** Marks the place where jobs run: their names on hover, with the place unless the mark is on its card (`here`); their window on click. */
  const runs = (jobs: Mark[], here: string | undefined, onClick: () => void) => {
    const lines = (whole: boolean) => [...new Set(jobs.map(({ name, at, place }) => [name, (whole || !at || at !== here) && place].filter(Boolean).join(' · ')))];
    return (
      <TextTooltip asChild title={lines(false).join('\n')}>
        <IconButton size="small" aria-label={lines(true).join(', ')} onClick={onClick}>
          <Terminal sx={{ fontSize: 16 }} />
        </IconButton>
      </TextTooltip>
    );
  };
  const node = (id: string, group: InstanceUsage[], side: 'source' | 'target', job?: InstanceUsage[]): DiagramNode => {
    const u = group[0];
    const leg = legs.get(u.interface_leg_id ?? '');
    const dep = u[`${side}_deployment`];
    const name = u[`${side}_application_name`] || unknown;
    const links = group.map((g) => linksOf(data, g));
    const withheld = links.some((l) => !l);
    const linked = links.every((l) => l?.length);
    const networks = links.flatMap((l) => l ?? []).map((l) => [l.connection_reference, l.name].filter(Boolean).join(' · '));
    const deployment = dep && deploymentLabelFull(t, dep);
    const details = [cardLabels(group.map((g) => legs.get(g.interface_leg_id ?? '')?.flow_label)), deployment].filter(Boolean);
    const line = [...new Set(details)].join(' · ');
    const caption = withheld
      ? t(ui + 'links.withheld')
      : [!linked && t(binding + 'missingConnection'), ...new Set(networks)].filter(Boolean).join(', ');
    const warning = group.some((r) => r.out_of_rule || r.outside_interface_instance_environment || r.cross_environment);
    const common = group.every((g) => g.status === u.status);
    // Its own jobs, then those of the middleware it runs: its window holds them all.
    const relayed = job ? [] : group.flatMap((g) => jobsHere(data, byId.get(g.interface_instance_id)!, g));
    const marked = [...group.flatMap((g) => jobsIn(data, g)).filter((one) => dep && one.runner_instance_id === dep.id), ...relayed.map((held) => held.job)].map(markOf);
    const tip = [
      line,
      warning && t(group.some((g) => g.out_of_rule) ? ui + 'blockers.companiesOutOfScope' : form + 'outside'),
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id,
      name,
      onOpen: () => open(group, job),
      detail: (
        <Stack spacing={0.75}>
          <TextTooltip title={tip} sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {line}
          </TextTooltip>
          <Stack direction="row" alignItems="center" gap={0.5} sx={{ mr: marked.length ? 7.5 : 4, overflow: 'hidden' }}>
            {common ? status(u.status) : t(form + 'varies')}
            {warning && (
              <TextTooltip asChild title={tip}>
                <Warning sx={{ fontSize: 15, color: 'kanap.orange' }} aria-label={tip} />
              </TextTooltip>
            )}
          </Stack>
        </Stack>
      ),
      action: (
        <Stack direction="row">
          {marked.length > 0 && runs(marked, dep?.id, () => open(group, job))}
          <TextTooltip asChild title={caption}>
            <IconButton size="small" aria-label={caption + ' · ' + name} onClick={() => open(group, job)}>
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
  /** The foot of a middle box: the jobs no card shows, then the messages sent. */
  const marks = (jobs: React.ReactNode, usages: InstanceUsage[], instanceId: string) => {
    const messages = messagesOf(data.messages, usages.map((u) => u.interface_leg_id ?? ''), instanceId);
    return (jobs || messages.length > 0) && <>{jobs}<MessageMark messages={messages} onOpen={(id) => onMapping?.(id)} /></>;
  };
  const section = (active: InterfaceInstanceRow) => {
    const groups = diagramGroups([active]);
    const loads = new Map(groups.deliveries.filter(d => d.usage.leg_type === 'load').map(d => [d.usage.id, d]));
    const boxes = relayBoxes([...loads.values()].map(({ usage: u, inputs, steps }) => ({
      id: u.id, relay: u.source_deployment?.id ?? u.id, inputs,
      // One box runs the same jobs, one after the other, for all its outputs.
      jobs: [steps.map((s) => jobsIn(data, s).map(jobKey).join('\n\n') || stepName(s)).join('\n\n\n')].filter((key) => key.trim()),
    })));
    const outputs: DiagramOutput[] = boxes.flatMap((ids) => {
      const served = ids.map((id) => loads.get(id)!);
      const usages = served.map((d) => d.usage);
      const [u] = usages;
      const relay = [u.source_application_name, environmentLabel(t, u.source_environment)].filter(Boolean).join(' · ');
      // The jobs of these paths that no card shows: run by the middleware, elsewhere, or nobody said where.
      const middleware = u.source_deployment?.id;
      const openBox = () => gestures.openRelay(active, usages);
      const keyOf = ({ usage, job }: Held) => `${usage.id} ${job.id}`;
      const onCard = new Set([...groups.inputs.filter((p) => served[0].inputs.includes(p.id)), ...usages].flatMap((p) => jobsHere(data, active, p)).map(keyOf));
      const through = jobsThrough(data, active, usages);
      const jobs: Mark[] = [...through.filter(({ usage }) => usage.leg_type === 'extract').map(({ job }) => markOf(job)),
        ...[...new Set(served.flatMap((d) => d.steps))].flatMap((step) => {
          const own = jobsIn(data, step);
          return own.length ? own.filter((job) => !onCard.has(keyOf({ usage: step, job }))).map(markOf) : stepName(step) ? [{ name: stepName(step) }] : [];
        }),
        ...through.filter(({ usage }) => usage.leg_type !== 'extract').map(({ job }) => markOf(job))];
      const wrong = served.find((d) => d.gap);
      const shared = {
        box: u.id,
        inputs: served[0].inputs,
        route: t('workspace.interface.exchange.via', { name: relay || unknown }),
        steps: wrong ? t(form + wrong.gap) : undefined,
        boxActions: marks(jobs.length > 0 && runs(jobs, middleware, openBox), usages, active.id),
        // An input to choose is chosen on the destination that lacks it.
        onRoute: () => (wrong?.gap === 'selectUpstream' ? open([wrong.usage]) : openBox()),
      };
      return usages.map((usage) => ({ ...node(usage.id, [usage], 'target'), ...shared }));
    });
    const inputs = groups.inputs.map((usage) => node(usage.id, [usage], 'source'));
    const direct = new Map(active.usages.filter((u) => u.leg_type === 'direct').map((u) => [u.id, u]));
    const pick = (ids: string[]) => ids.map((key) => direct.get(key)!);
    for (const drawn of directJobs([...direct.values()].map((u) => usageTransfer(data, u)))) {
      const job = pick(drawn.ids);
      inputs.push(...drawn.inputs.map((card) => node(card.key, pick(card.ids), 'source', job)));
      for (const box of drawn.boxes) {
        const usages = pick(box.ids);
        const gap = groups.deliveries.find((d) => d.gap && box.ids.includes(d.usage.id))?.gap;
        const aside = usages.flatMap((u) => jobsIn(data, u)
          .filter((one) => !one.runner_instance_id || ![u.source_deployment?.id, u.target_deployment?.id].includes(one.runner_instance_id)));
        const shared = {
          box: box.key,
          direct: true,
          inputs: box.inputs,
          route: t('enums.routeType.direct'),
          steps: gap ? t(form + gap) : undefined,
          // Those that one of the two deployments runs are marked on its card.
          boxActions: marks(aside.length > 0 && runs(aside.map(markOf), undefined, () => open(usages, job)), usages, active.id),
          onRoute: () => open(usages, job),
        };
        outputs.push(...box.outputs.map((card) => ({ ...node(card.key, pick(card.ids), 'target', job), ...shared })));
      }
    }
    const missing = data.legs
        .filter((l) => l.leg_type !== 'transform' && !active.usages.some((u) => u.interface_leg_id === l.id))
        .map((leg) => ({ leg, excluded: active.excluded_leg_ids?.includes(leg.id) }));
    const other = groups.other.filter((u) => u.job_ids?.length || stepName(u));
    const served = companyLabels(t, active.effective_companies, data.group_company_ids).join(', ');
    const coverage =
      [
        restrictionText(t, active, data.effective_companies ?? []),
        served !== instanceTitle(t, active, all) && served,
        // A flow still to complete says so below: only flows deployed on both sides are told here.
        active.provisional && missing.every((flow) => flow.excluded) && (served || active.restriction.length > 0) && !data.companies_withheld
          && t(form + 'pendingCoverage'),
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
        {!!(inputs.length || outputs.length) && <InterfaceDiagram bare inputs={inputs} outputs={outputs}
          addInput={gestures.renderAdd(active, 'source')} addOutput={gestures.renderAdd(active, 'target')} />}
        {!!(missing.length || other.length) && (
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
            {other.map((u) => (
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
  return (
    <Stack spacing={2} sx={{ fontSize: 13 }}>
      {error}
      {(!all.length || canManage) && <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
        <Box sx={{ flex: 1 }}>{!all.length && t(ui + 'empty')}</Box>
        {canManage && gestures.tabAction}
      </Stack>}
      {all.map(section)}
      {!!data.unassigned_count && <Box>{t(ui + 'outOfRoute', { count: data.unassigned_count })}</Box>}
      {gestures.dialogs}
    </Stack>
  );
}
