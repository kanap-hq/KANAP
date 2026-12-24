import React from 'react';
import { Alert, Box, Button, Stack } from '@mui/material';
import Add from '@mui/icons-material/Add';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { JobInput } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, SaveStatus } from '../../../../components/design';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import MessagePanel from '../interface-flow/MessagePanel';
import { useLiveSave, type Outcome } from '../interface-flow/useLiveSave';
import { BindingLinkList, BindingLinks } from './BindingLinks';
import { addJobPlace, freeJobPlace, jobPlaces } from './jobPlaces';
import { listEdit, swapped } from './jobWrites';
import { deploymentText, instanceTitle, placesOf } from './labels';
import { binding, connected, form, heldBy, jobKey, jobsIn, jobsOf, jobsThrough, linksOf } from './model';
import { Choice, StatusField } from './TreatmentFields';
import type { DiagramData, Edit, InstanceUsage, InterfaceInstanceRow, SourceChoice } from './types';
import { useJobLabel, useJobLines, type JobLine, type LineCommand } from './useJobLines';

type Props = {
  data: DiagramData;
  instance: InterfaceInstanceRow;
  /** The outputs drawn with the box: its jobs serve them all, but those that have their own. */
  outputs: InstanceUsage[];
  readOnly: boolean;
  onWrite: (change: Edit, sources?: SourceChoice[]) => Promise<Outcome>;
  /** The flow has one more place for a job. */
  onFlow?: () => void;
  onClose: () => void;
  onMapping?: (messageId: string) => void;
  /** The window of a job. */
  onOpen: (job: string) => void;
  refresh: () => void;
};

/** The middleware of an instance: the jobs it runs one after the other, and the messages it sends. The fields save themselves. */
export default function RelayDialog({ data, instance, outputs, readOnly, onWrite, onFlow, onClose, onMapping, onOpen, refresh }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const labelOf = useJobLabel(data);
  const client = useQueryClient();
  const [selected, select] = React.useState(outputs[0].id);
  const output = outputs.find((o) => o.id === selected) ?? outputs[0];
  const relay = output.source_deployment;

  // As for a direct job, one output can part from the others to have jobs of its own.
  const [apart, setApart] = React.useState<ReadonlySet<string>>(new Set());
  const alone = apart.has(output.id);
  const team = outputs.filter((o) => !apart.has(o.id));
  const scope = alone ? [output] : team;
  /** The steps the middleware runs for these outputs, by rank: one each, or one for all. */
  const ranksOf = (served: InstanceUsage[]) => {
    const lists = served.map((o) => jobsOf(instance, o.id));
    return Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => [...new Set(lists.flatMap((l) => l[i] ?? []))]);
  };
  const ranks = ranksOf(scope);
  const steps = ranks.flat();
  /** A step that other outputs have too: this one gets a step of its own as soon as it differs. */
  const servesOthers = (usage: InstanceUsage) =>
    instance.branches?.some((b) => b.step_binding_ids.includes(usage.id) && !scope.some((o) => o.id === b.output_binding_id)) ?? false;

  /** One step after the other: the first refusal, or a confirmation given up, stops there. */
  const inTurn = async (writes: Array<() => Promise<Outcome>>): Promise<Outcome> => {
    let outcome: Outcome = 'saved';
    for (const write of writes) {
      outcome = await write();
      if (outcome !== 'saved') break;
    }
    return outcome;
  };
  const without = (usages: InstanceUsage[]) => usages.map((u) => () => onWrite({ operation: 'delete_binding', interface_binding_id: u.id }));
  /** A step the middleware already runs there for others with this job: it is that one. */
  const twinOf = (job: JobInput, open: Array<string | null | undefined>, usages: InstanceUsage[]) => {
    const wanted = 'id' in job ? data.jobs.find((one) => one.id === job.id) : 'from' in job ? { ...data.jobs.find((one) => one.id === job.from)!, ...job, name: job.name ?? data.jobs.find((one) => one.id === job.from)!.name }
      : job.runner_instance_id || job.runner_asset_id ? job : null;
    return wanted && instance.usages.find((u) => u.leg_type === 'transform' && u.source_deployment?.id === relay?.id && open.includes(u.interface_leg_id)
      && !usages.includes(u) && jobsIn(data, u).length === 1 && jobKey(jobsIn(data, u)[0]) === jobKey(wanted));
  };
  /** A step of their own for these outputs, or the one they join. */
  const place = async (jobs: JobInput[], usages: InstanceUsage[]): Promise<Outcome> => {
    const twin = jobs.length === 1 && twinOf(jobs[0], usages.length ? usages.map((u) => u.interface_leg_id) : jobPlaces(data, instance, scope), usages);
    const feed = (upstream_binding_id: string) => scope.map((o) => ({ output_binding_id: o.id, upstream_binding_id }));
    if (twin) return onWrite({ operation: 'update_instance', interface_instance_id: instance.id }, feed(twin.id));
    try {
      let leg = usages[0]?.interface_leg_id ?? freeJobPlace(data, instance, scope);
      if (!leg) {
        leg = await addJobPlace(client, data, relay!);
        onFlow?.();
      }
      return await onWrite({
        operation: 'create_binding', interface_instance_id: instance.id, interface_leg_id: leg,
        source_instance_id: relay!.id, target_instance_id: relay!.id, status: output.status ?? 'active', jobs,
      }, feed('new:0'));
    } catch (e) {
      return { error: getApiErrorMessage(e, t, t('components.interfaceChanges.failed')) };
    }
  };

  const own = placesOf(t, data, connected(instance, outputs));
  // The jobs of the sources and destinations drawn on this box: each stays in its flow, and in its place in the order.
  // One given to its own card stays until the window closes.
  const keyOf = ({ usage, job }: { usage: InstanceUsage; job: { id: string } }) => `${usage.id}:${usage.job_ids!.indexOf(job.id)}`;
  const [met, meet] = React.useState(() => jobsThrough(data, instance, outputs).map(keyOf));
  const through = jobsThrough(data, instance, scope).map(keyOf);
  const guests = heldBy(data, instance.usages.filter((u) => u.leg_type === 'extract' || scope.some((o) => o.id === u.id)))
    .filter((held) => through.includes(keyOf(held)) || met.includes(keyOf(held)));
  const guestLine = (held: (typeof guests)[number]): JobLine => ({
    key: keyOf(held), jobs: [held.job], listed: held.usage.job_ids!, own,
    label: [labelOf(1, held.job.id), held.usage.leg_type === 'extract' ? held.usage.source_application_name : held.usage.target_application_name].filter(Boolean).join(' · '),
    put: (job) => onWrite(listEdit(instance, [held.usage], swapped(new Set([held.job.id]), job))),
  });
  const stored: JobLine[] = ranks.flatMap((usages, rank) => {
    const lists = usages.map((u) => jobsIn(data, u));
    return Array.from({ length: Math.max(1, ...lists.map((l) => l.length)) }, (_, i): JobLine => {
      const jobs = [...new Map(lists.flatMap((l) => l[i] ?? []).map((job) => [job.id, job])).values()];
      const held = new Set(jobs.map((job) => job.id));
      const having = usages.filter((u) => !held.size || u.job_ids?.some((id) => held.has(id)));
      const others = alone && usages.some(servesOthers);
      return {
        key: `step:${rank}:${i}`, jobs, listed: steps.flatMap((u) => u.job_ids ?? []), own, label: labelOf(scope.length, others ? undefined : jobs[0]?.id), apart: others,
        put: async (job) => {
          if (others) return place(swapped(held, job)(usages[0].job_ids ?? []), usages);
          const last = !job && lists.every((l) => l.length <= 1);
          if (last) return inTurn(without(usages));
          const twin = job && lists.every((l) => l.length === 1) && twinOf(job, usages.map((u) => u.interface_leg_id), usages);
          if (!twin) return onWrite(listEdit(instance, having, swapped(held, job)));
          // The outputs join the step that already has this job, and leave theirs.
          return inTurn([() => onWrite({ operation: 'delete_binding', interface_binding_id: usages[0].id },
            scope.map((o) => ({ output_binding_id: o.id, upstream_binding_id: twin.id }))), ...without(usages.slice(1))]);
        },
      };
    });
  });
  const [adding, setAdding] = React.useState<number>();
  const fresh: JobLine = { key: `step:${ranks.length}:0`, jobs: [], listed: steps.flatMap((u) => u.job_ids ?? []), own, label: labelOf(scope.length), locked: !relay,
    put: (job) => (job ? place([job], []) : Promise.resolve('saved')) };
  // The row to fill is there until its job is written: that one then takes its place.
  const blank = !readOnly && (adding === ranks.length || (!stored.length && !guests.length));
  const middle = blank || (readOnly && !stored.length && !guests.length) ? [...stored, fresh] : stored;
  const lines = [...guests.filter(({ usage }) => usage.leg_type === 'extract').map(guestLine), ...middle,
    ...guests.filter(({ usage }) => usage.leg_type !== 'extract').map(guestLine)];
  const jobs = useJobLines({ lines, environment: instance.environment, readOnly, onWrite });
  const reset = () => { setAdding(undefined); meet([]); jobs.reset(); };

  // A step has no window of its own: what it holds besides its jobs shows here when there is something to say.
  const [drafts, setDrafts] = React.useState<ReadonlyMap<string, string>>(new Map());
  const [told] = React.useState(() => new Set(ranksOf(outputs).flat().filter((u) => linksOf(data, u)?.length || u.source_deployment?.id !== u.target_deployment?.id
    || !outputs.some((o) => o.status === u.status)).map((u) => u.id)));
  const [status] = steps.filter((u) => drafts.has(u.id) && drafts.get(u.id) !== u.status)
    .map((u): Edit => ({ operation: 'update_binding', interface_binding_id: u.id, status: drafts.get(u.id) }));
  const live = useLiveSave<LineCommand | { status: Edit }>({
    command: jobs.command ?? (status && !readOnly ? { status } : null),
    send: async (next) => {
      if ('line' in next) return jobs.send(next);
      const outcome = await onWrite(next.status);
      if (outcome === 'dropped') setDrafts(new Map());
      return outcome;
    },
    onClose,
  });
  const [refused, refuse] = React.useState('');
  /** Another write of the window, then what follows it. */
  const run = (write: () => Promise<Outcome>, then: () => void) => void live.after(async () => {
    refuse('');
    const outcome = await write();
    if (typeof outcome === 'object') refuse(outcome.error);
    if (outcome === 'saved') then();
  });
  const setAlone = (yes: boolean) => {
    if (yes) { setApart(new Set([...apart, output.id])); reset(); return; }
    // Back with the others, it has their steps again.
    const theirs = ranksOf(team).flat();
    run(() => inTurn(jobsOf(instance, output.id).filter((step) => !servesOthers(step)).map((step) => () => onWrite(
      { operation: 'delete_binding', interface_binding_id: step.id }, theirs.filter((u) => u.interface_leg_id === step.interface_leg_id)
        .slice(0, 1).map((u) => ({ output_binding_id: output.id, upstream_binding_id: u.id }))))),
    () => { setApart(new Set([...apart].filter((id) => id !== output.id))); reset(); });
  };
  const legOf = (id?: string | null) => data.legs.find((l) => l.id === id);
  const error = live.error || refused;
  // An instance without a name takes that of its job: the heading stays the one the window opened with, on as many lines.
  const [heading] = React.useState(() => instanceTitle(t, instance, data.instances));
  return (
    <KanapDialog open title={deploymentText(t, output.source_application_name, relay)}
      subtitle={heading || undefined} onClose={live.close} onSave={() => undefined}
      showSave={false} cancelLabel={t('common:buttons.close')} footerLeft={!readOnly && <Stack alignItems="flex-end"><SaveStatus status={live.status} /></Stack>}
      notice={error && <Alert severity="error" action={live.error && <Button size="small" variant="text" onClick={live.retry}>{t('common:buttons.retry')}</Button>}>
        {error}
      </Alert>}>
      <Stack spacing={1.5} sx={{ fontSize: 13 }} {...live.fields}>
        {outputs.length > 1 && <Choice label={t(form + 'target')} value={output.id}
          options={outputs.map((o, i) => {
            const text = (row: InstanceUsage) => [deploymentText(t, row.target_application_name, row.target_deployment),
              legOf(row.interface_leg_id)?.flow_label].filter(Boolean).join(' · ');
            return { id: o.id, name: text(o) + (outputs.some((other) => other !== o && text(other) === text(o)) ? ` · ${i + 1}` : '') };
          })}
          onChange={(id) => live.leave(() => {
            // Taken apart without a step of its own yet, it is still with the others.
            if (alone && jobsOf(instance, output.id).every(servesOthers)) setApart(new Set([...apart].filter((key) => key !== output.id)));
            reset();
            select(id);
          })} />}
        {lines.map((line, i) => jobs.row(line, i, {
          added: line === fresh && adding !== undefined,
          onRemove: line === fresh ? (adding === undefined ? undefined : reset)
            : line.jobs.length && !line.apart ? () => run(() => line.put(null), reset) : undefined,
          onOpen: (job) => live.leave(() => onOpen(job)),
        }))}
        {/* What waits for a job stays in its place, off: nothing moves when the job is written. */}
        {!readOnly && <Box>
          <Button variant="action" startIcon={<Add />} disabled={!relay || (blank && !jobs.named(fresh))} onClick={() => live.leave(() => setAdding(ranks.length + Number(blank)))}>{t(form + 'addJob')}</Button>
        </Box>}
        {!readOnly && outputs.length > 1 && (alone || scope.length > 1) && <Choice label={t(form + 'appliesTo')}
          value={alone ? 'one' : 'all'} disabled={!alone && !stored.length}
          options={[{ id: 'all', name: t(form + 'appliesAll', { count: team.length + Number(alone) }) }, { id: 'one', name: t(form + 'appliesOne') }]}
          onChange={(v) => live.leave(() => setAlone(v === 'one'))} />}
        {steps.filter((u) => told.has(u.id)).map((u) => (
          <Box key={u.id}>
            <StatusField label={[t(binding + 'status'), legOf(u.interface_leg_id)?.flow_label || legTypeLabel(t, 'transform')].join(' · ')} disabled={readOnly}
              value={drafts.get(u.id) ?? u.status ?? ''} onChange={(next) => setDrafts((was) => new Map(was).set(u.id, next))} />
            {readOnly ? <BindingLinkList bindingId={u.id} />
              : <BindingLinks bindingId={u.id} deployments={[u.source_deployment?.id ?? '', u.target_deployment?.id ?? '']} after={live.after} onGone={refresh} />}
          </Box>
        ))}
        {output.interface_leg_id && data.messages &&
          <MessagePanel key={output.interface_leg_id} catalog={data.messages} interfaceId={data.id} outputId={output.interface_leg_id}
            instanceId={instance.id} canManage={!readOnly} after={live.after}
            onOpen={onMapping && ((id) => live.leave(() => { onClose(); onMapping(id); }))} />}
      </Stack>
    </KanapDialog>
  );
}
