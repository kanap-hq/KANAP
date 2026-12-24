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
import { KanapDialog } from '../../../../components/design';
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
import { binding, diagramGroups, form, jobsHere, jobsThrough, ownerOf, ui } from './model';
import { useInstanceGestures } from './useInstanceGestures';
import type { DiagramData, InstanceUsage, InterfaceInstanceRow } from './types';

export type InterfaceInstancesTabProps = { interfaceId: string; canManage: boolean; openInstanceId?: string | null;
  onMapping?: (messageId: string) => void;
  onReload?: () => void;
};

export default function InterfaceInstancesTab({ interfaceId, canManage, openInstanceId, onReload, onMapping }: InterfaceInstancesTabProps) {
  const { t } = useTranslation(['it', 'common']);
  const [focus, select] = React.useState(openInstanceId ?? '');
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
  /** The name of a job; that of a step of the flow stands for its own. */
  const jobName = (u: InstanceUsage) => u.effective_job_name?.trim()
    || (u.leg_type === 'transform' && legs.get(u.interface_leg_id ?? '')?.flow_label?.trim()) || '';
  /** Where a job runs: on this deployment, on none of the cards, or not said yet. */
  const runner = (usages: InstanceUsage[]) => usages.find((u) => u.job_runner_instance_id || u.job_runner_asset_id || u.job_runner_withheld);
  /** Marks the place where jobs run: their names on hover, with the place unless the mark is on its card (`here`); their window on click. */
  const runs = (jobs: InstanceUsage[][], here: string | undefined, onClick: () => void) => {
    const lines = (whole: boolean) => [...new Set(jobs.map((usages) => {
      const u = runner(usages);
      const place = u?.job_runner_withheld ? t(form + 'runnerHidden')
        : u && (whole || u.job_runner_instance_id !== here) && `${t(form + 'runner')} ${placeOf(t, data, u)?.name}`;
      return [usages.map(jobName).find(Boolean) ?? t(form + 'jobUnnamed'), place].filter(Boolean).join(' · ');
    }))];
    return (
      <TextTooltip asChild title={lines(false).join('\n')}>
        <IconButton size="small" aria-label={lines(true).join(', ')} onClick={onClick}>
          <Terminal sx={{ fontSize: 16 }} />
        </IconButton>
      </TextTooltip>
    );
  };
  const onCards = (usages: InstanceUsage[], rows: InstanceUsage[]) => {
    const place = runner(usages)?.job_runner_instance_id;
    return !!place && rows.some((u) => [u.source_deployment?.id, u.target_deployment?.id].includes(place));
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
    // Its own job, then those of the middleware it runs: its window holds them all.
    const relayed = job ? [] : [...new Set(group.flatMap((g) => jobsHere(byId.get(g.interface_instance_id)!, g)))];
    const marked = [...(here ? [job ?? group] : []), ...relayed.map((row) => [row])];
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
          <Stack direction="row" alignItems="center" gap={0.5} sx={{ mr: marked.length ? 7.5 : 4, overflow: 'hidden' }}>
            {common ? status(u.status) : t(form + 'varies')}
            {warning && (
              <TextTooltip asChild title={tip}>
                <Warning sx={{ fontSize: 15, color: 'kanap.orange' }} aria-label={tip} />
              </TextTooltip>
            )}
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
          {marked.length > 0 && runs(marked, dep?.id, () => open(group, false, job))}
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
      job: steps.some(jobName) ? steps.map(jobName).join('\n') : '',
      runner: steps.map((s) => usageTransfer(s).runner).join('\n').trim(),
    })));
    const outputs: DiagramOutput[] = boxes.flatMap((ids) => {
      const served = ids.map((id) => loads.get(id)!);
      const usages = served.map((d) => d.usage);
      const [u] = usages;
      const relay = [u.source_application_name, environmentLabel(t, u.source_environment)].filter(Boolean).join(' · ');
      // The jobs of these paths that no card shows: run by the middleware, elsewhere, or nobody said where.
      const middleware = u.source_deployment?.id;
      const openBox = () => gestures.openRelay(active, usages);
      const onCard = new Set([...served[0].inputs.flatMap((key) => groups.inputs.get(key) ?? []), ...usages].flatMap((p) => jobsHere(active, p)));
      const through = jobsThrough(active, usages);
      const jobs = [...through.filter((p) => p.leg_type === 'extract'),
        ...[...new Set(served.flatMap((d) => d.steps))].filter((p) => !onCard.has(p) && (jobName(p) || runner([p]))),
        ...through.filter((p) => p.leg_type !== 'extract')];
      const wrong = served.find((d) => d.gap);
      const shared = {
        box: u.id,
        inputs: served[0].inputs,
        route: t('workspace.interface.exchange.via', { name: relay || unknown }),
        steps: wrong ? t(form + wrong.gap) : undefined,
        boxActions: marks(jobs.length > 0 && runs(jobs.map((p) => [p]), middleware, openBox), usages, active.id),
        // An input to choose is chosen on the destination that lacks it.
        onRoute: () => (wrong?.gap === 'selectUpstream' ? open([wrong.usage]) : openBox()),
      };
      return usages.map((usage) => ({ ...node(usage.id, [usage], 'target'), ...shared }));
    });
    const inputs = [...groups.inputs].map(([key, usages]) => node(key, usages, 'source'));
    const direct = new Map(active.usages.filter((u) => u.leg_type === 'direct').map((u) => [u.id, u]));
    const pick = (ids: string[]) => ids.map((key) => direct.get(key)!);
    for (const drawn of directJobs([...direct.values()].map(usageTransfer))) {
      const job = pick(drawn.ids);
      inputs.push(...drawn.inputs.map((card) => node(card.key, pick(card.ids), 'source', job)));
      for (const box of drawn.boxes) {
        const usages = pick(box.ids);
        const gap = groups.deliveries.find((d) => d.gap && box.ids.includes(d.usage.id))?.gap;
        const shared = {
          box: box.key,
          direct: true,
          inputs: box.inputs,
          route: t('enums.routeType.direct'),
          steps: gap ? t(form + gap) : undefined,
          boxActions: marks((job.some(jobName) || runner(job)) && !onCards(job, job)
            && runs([job], undefined, () => open(usages, false, job)), usages, active.id),
          onRoute: () => open(usages, false, job),
        };
        outputs.push(...box.outputs.map((card) => ({ ...node(card.key, pick(card.ids), 'target', job), ...shared })));
      }
    }
    const missing = data.legs
        .filter((l) => l.leg_type !== 'transform' && !active.usages.some((u) => u.interface_leg_id === l.id))
        .map((leg) => ({ leg, excluded: active.excluded_leg_ids?.includes(leg.id) }));
    const other = groups.other.filter((u) => jobName(u) || runner([u]));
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
      {chooser && (
        <KanapDialog
          open
          title={t(form + 'jobs')}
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
                {[usageText(t, u), jobName(u)].filter(Boolean).join(' · ')}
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
