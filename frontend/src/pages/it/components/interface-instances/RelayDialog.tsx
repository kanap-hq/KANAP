import React from 'react';
import { Alert, Box, Button, Stack } from '@mui/material';
import Add from '@mui/icons-material/Add';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KanapDialog, SaveStatus } from '../../../../components/design';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import MessagePanel from '../interface-flow/MessagePanel';
import { applyChange, previewChange } from '../interface-flow/flow';
import { useLiveSave, type Outcome } from '../interface-flow/useLiveSave';
import { deploymentText, instanceTitle, placeOf, placesOf } from './labels';
import { connected, form, jobsOf, jobsThrough } from './model';
import { Choice, JobRow } from './TreatmentFields';
import type { DiagramData, Edit, InstanceUsage, InterfaceInstanceRow, Place, SourceChoice } from './types';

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
  /** The whole window of a job: its technical details and its connections. */
  onOpen: (jobs: InstanceUsage[]) => void;
};
type Draft = { name?: string; runner?: Place | null };
type Fields = Record<string, string | null>;
/** Change jobs, write a new one in a place of the flow (null: one to add), or run a job the instance has instead of these. */
type Command = { bindings: ({ interface_binding_id: string } & Fields)[] } | { create: Fields; place: string | null } | { join: string; leave: string[] };

const RUNNER = ['job_runner_instance_id', 'job_runner_asset_id'] as const;
const runnerFields = (place: Place | null): Fields => ({
  job_runner_instance_id: place?.kind === 'deployment' ? place.id : null,
  job_runner_asset_id: place?.kind === 'server' ? place.id : null,
});

/** The middleware of an instance: the jobs it runs one after the other, and the messages it sends. The fields save themselves. */
export default function RelayDialog({ data, instance, outputs, readOnly, onWrite, onFlow, onClose, onMapping, onOpen }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const client = useQueryClient();
  const [selected, select] = React.useState(outputs[0].id);
  const output = outputs.find((o) => o.id === selected) ?? outputs[0];
  const relay = output.source_deployment;
  const routeOf = (o: InstanceUsage) => (instance.deliveries ?? data.deliveries).find((d) => d.output_leg_id === o.interface_leg_id);

  // As for a direct job, one output can part from the others to have jobs of its own.
  const [apart, setApart] = React.useState<ReadonlySet<string>>(new Set());
  const alone = apart.has(output.id);
  const team = outputs.filter((o) => !apart.has(o.id));
  const scope = alone ? [output] : team;
  const rowsOf = (served: InstanceUsage[]) => {
    const lists = served.map((o) => jobsOf(instance, o.id));
    return Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => [...new Set(lists.flatMap((l) => l[i] ?? []))]);
  };
  const stored = rowsOf(scope);
  /** A job that other outputs run too: this one gets a job of its own as soon as it differs. */
  const servesOthers = (usage: InstanceUsage) =>
    instance.branches?.some((b) => b.step_binding_ids.includes(usage.id) && !scope.some((o) => o.id === b.output_binding_id)) ?? false;

  // The jobs of the sources and destinations drawn on this box: each keeps its own binding, and its place in the order of the flow.
  // One given to its own card stays until the window closes.
  const [met] = React.useState(() => jobsThrough(instance, outputs).map((u) => u.id));
  const through = jobsThrough(instance, scope);
  const guests = instance.usages.filter((u) => through.includes(u) || (met.includes(u.id) && (u.leg_type === 'extract' || scope.some((o) => o.id === u.id))));
  const [first, last] = [guests.filter((u) => u.leg_type === 'extract'), guests.filter((u) => u.leg_type !== 'extract')];
  const [notes, setNotes] = React.useState<ReadonlyMap<string, Draft>>(new Map());

  // By place in the list: a job just created keeps what is being typed in its fields.
  const [wanted, want] = React.useState<number>();
  const [drafts, setDrafts] = React.useState<ReadonlyMap<number, Draft>>(new Map());
  const rows: InstanceUsage[][] = Array.from({ length: Math.max(stored.length, wanted ?? (guests.length ? 0 : 1)) }, (_, i) => stored[i] ?? []);
  const reset = (count?: number) => { want(count); setDrafts(new Map()); setNotes(new Map()); };
  const legOf = (id?: string | null) => data.legs.find((l) => l.id === id);

  /** Where one more job goes: the places of the flow these outputs still have after their last job. */
  const places = () => {
    const routes = scope.map((o) => ({ steps: routeOf(o)?.step_leg_ids ?? [], held: jobsOf(instance, o.id).map((u) => u.interface_leg_id!) }));
    const after = ({ steps, held }: (typeof routes)[number], id: string) => steps.indexOf(id) > Math.max(-1, ...held.map((h) => steps.indexOf(h)));
    return routes[0].steps.filter((id) => routes.every((route) => after(route, id)));
  };
  const free = () => {
    const [place] = places();
    if (place) return place;
    // A simple interface has one from its creation, which nothing shows until a job takes it.
    return scope.some((o) => routeOf(o)?.historical) && !stored.length
      ? data.legs.find((l) => l.leg_type === 'transform' && !data.deliveries.some((d) => d.step_leg_ids.includes(l.id)))?.id : undefined;
  };
  const addPlace = async () => {
    const command = {
      operation: 'edit_flow', interface_id: data.id, leg_id: null, leg_type: 'transform', flow_label: null,
      source_application_id: null, target_application_id: null, from_relay_id: relay!.application_id, to_relay_id: relay!.application_id,
      input_ids: [], output_ids: data.legs.filter((l) => l.leg_type === 'load' && l.source.includes(relay!.id)).map((l) => l.id),
    };
    const { fingerprint } = await previewChange(command);
    const { data: written } = await applyChange(command, fingerprint);
    void client.invalidateQueries({ queryKey: ['interface-flow', data.id] });
    onFlow?.();
    return written.leg_id as string;
  };

  const nameOf = (usages: InstanceUsage[]) => usages.map((u) => u.env_job_name).find(Boolean) ?? '';
  const placeIn = (usages: InstanceUsage[]) => usages.map((u) => placeOf(t, data, u)).find(Boolean) ?? null;
  const show = (i: number) => ({ name: drafts.get(i)?.name ?? nameOf(rows[i]), runner: drafts.has(i) && drafts.get(i)!.runner !== undefined
    ? drafts.get(i)!.runner! : placeIn(rows[i]) });
  /** What the first changed row asks for. A job that also serves other outputs stays theirs: this one takes a new job in the same place. */
  const commandOf = (i: number): Command | null => {
    const { name, runner } = show(i);
    const draft = drafts.get(i);
    const wish: Fields = { ...(draft?.name !== undefined && { env_job_name: name.trim() || null }), ...(draft?.runner !== undefined && runnerFields(runner)) };
    const changed = rows[i].flatMap((u) => {
      const differs = (key: string) => key in wish && wish[key] !== ((u[key as keyof InstanceUsage] as string | null | undefined) || null);
      const fields: Fields = {
        ...(differs('env_job_name') && { env_job_name: wish.env_job_name }),
        ...(RUNNER.some(differs) && runnerFields(runner)),
      };
      return Object.keys(fields).length ? [{ interface_binding_id: u.id, ...fields }] : [];
    });
    if (rows[i].length ? !changed.length : !name.trim() && !runner) return null;
    const leaves = rows[i].length > 0 && !(alone && rows[i].some(servesOthers));
    // The name of a job the middleware already runs there, for others: it is that job.
    const open = rows[i].length ? rows[i].map((u) => u.interface_leg_id) : places();
    const twin = instance.usages.find((u) => u.leg_type === 'transform' && u.source_deployment?.id === relay?.id && open.includes(u.interface_leg_id)
      && !rows[i].includes(u) && name.trim() && u.effective_job_name?.trim() === name.trim() && (!runner || placeOf(t, data, u)?.id === runner.id));
    if (twin) return { join: twin.id, leave: leaves ? rows[i].map((u) => u.id) : [] };
    if (leaves) return { bindings: changed };
    return { create: { ...runnerFields(runner), env_job_name: name.trim() || null }, place: rows[i][0]?.interface_leg_id ?? free() ?? null };
  };
  const guest = (u: InstanceUsage) => ({ name: notes.get(u.id)?.name ?? u.env_job_name ?? '',
    runner: notes.get(u.id)?.runner !== undefined ? notes.get(u.id)!.runner! : placeOf(t, data, u) });
  const guestCommand = (u: InstanceUsage): Command | null => {
    const note = notes.get(u.id);
    const wish: Fields = { ...(note?.name !== undefined && { env_job_name: note.name.trim() || null }), ...(note?.runner !== undefined && runnerFields(note.runner)) };
    return Object.entries(wish).some(([key, value]) => value !== ((u[key as keyof InstanceUsage] as string | null | undefined) || null))
      ? { bindings: [{ interface_binding_id: u.id, ...wish }] } : null;
  };
  const command = readOnly ? null : rows.map((_, i) => commandOf(i)).find(Boolean) ?? guests.map(guestCommand).find(Boolean) ?? null;
  const live = useLiveSave({
    command,
    send: async (next) => {
      const before = drafts;
      const noted = notes;
      let outcome: Outcome;
      if ('join' in next) {
        const sources = scope.map((o) => ({ output_binding_id: o.id, upstream_binding_id: next.join }));
        const [first, ...others] = next.leave;
        outcome = await onWrite(first ? { operation: 'delete_binding', interface_binding_id: first }
          : { operation: 'update_instance', interface_instance_id: instance.id }, sources);
        for (const id of others) if (outcome === 'saved') outcome = await onWrite({ operation: 'delete_binding', interface_binding_id: id });
        if (outcome === 'saved') setApart((now) => new Set([...now].filter((id) => !scope.some((o) => o.id === id))));
      } else if ('create' in next) {
        try {
          outcome = await onWrite({
            operation: 'create_binding', interface_instance_id: instance.id, interface_leg_id: next.place ?? await addPlace(),
            source_instance_id: relay!.id, target_instance_id: relay!.id, status: output.status ?? 'active', ...next.create,
          }, scope.map((o) => ({ output_binding_id: o.id, upstream_binding_id: 'new:0' })));
        } catch (e) {
          outcome = { error: getApiErrorMessage(e, t, t('components.interfaceChanges.failed')) };
        }
      } else {
        const [first, ...others] = next.bindings;
        outcome = await onWrite(others.length ? { operation: 'update_bindings', interface_instance_id: instance.id, bindings: next.bindings }
          : { operation: 'update_binding', ...first });
      }
      if (outcome === 'dropped') { setDrafts(new Map()); setNotes(new Map()); }
      if (outcome === 'saved') {
        // What another job still waits to write stays.
        const own = !('bindings' in next && next.bindings.every((b) => notes.has(b.interface_binding_id)));
        if (own) setDrafts((now) => (now === before ? new Map() : now));
        else setNotes((now) => (now === noted ? new Map() : now));
      }
      return outcome;
    },
    onClose,
  });
  const edit = (i: number, change: Draft) => setDrafts((was) => new Map(was).set(i, { ...was.get(i), ...change }));
  const [refused, refuse] = React.useState('');
  /** Removes jobs one by one, each with its confirmation, then goes on when all are gone. */
  const remove = (jobs: InstanceUsage[], then: () => void, sources: (job: InstanceUsage) => SourceChoice[] = () => []) => void live.after(async () => {
    refuse('');
    for (const job of jobs) {
      const outcome = await onWrite({ operation: 'delete_binding', interface_binding_id: job.id }, sources(job));
      if (typeof outcome === 'object') refuse(outcome.error);
      if (outcome !== 'saved') return;
    }
    then();
  });
  const setAlone = (yes: boolean) => {
    const own = jobsOf(instance, output.id).filter((job) => !servesOthers(job));
    const back = () => { setApart(new Set([...apart].filter((id) => id !== output.id))); reset(); };
    if (yes) { setApart(new Set([...apart, output.id])); reset(); }
    // Back with the others, it runs their jobs again.
    else remove(own, back, (job) => rowsOf(team).flat().filter((u) => u.interface_leg_id === job.interface_leg_id)
      .slice(0, 1).map((u) => ({ output_binding_id: output.id, upstream_binding_id: u.id })));
  };

  const own = placesOf(t, data, connected(instance, outputs));
  const total = rows.length + guests.length;
  const numbered = (i: number, label: string) => (total > 1 ? `${i + 1}. ${label}` : label);
  /** A job of a source or a destination: named by its application, changed on its own binding. */
  const guestRow = (u: InstanceUsage, i: number) => {
    const { name, runner } = guest(u);
    return (
      <JobRow key={u.id} label={numbered(i, [t(form + 'job'), u.leg_type === 'extract' ? u.source_application_name : u.target_application_name].filter(Boolean).join(' · '))}
        name={name} value={runner} own={own} placeholder={u.effective_job_name ?? ''} environment={instance.environment}
        disabled={readOnly || !!u.shared_config_id} withheld={!runner && !!u.job_runner_withheld}
        onChange={(change) => setNotes((was) => new Map(was).set(u.id, { ...was.get(u.id), ...change }))}
        onOpen={() => live.leave(() => onOpen([u]))} />
    );
  };
  const error = live.error || refused;
  return (
    <KanapDialog open title={deploymentText(t, output.source_application_name, relay)}
      subtitle={instanceTitle(t, instance, data.instances) || undefined} onClose={live.close} onSave={() => undefined}
      showSave={false} cancelLabel={t('common:buttons.close')} footerLeft={!readOnly && <SaveStatus status={live.status} />}>
      <Stack spacing={1.5} sx={{ fontSize: 13 }} {...live.fields}>
        {error && <Alert severity="error" action={live.error && <Button size="small" variant="text" onClick={live.retry}>{t('common:buttons.retry')}</Button>}>
          {error}
        </Alert>}
        {outputs.length > 1 && <Choice label={t(form + 'target')} value={output.id}
          options={outputs.map((o, i) => {
            const text = (row: InstanceUsage) => [deploymentText(t, row.target_application_name, row.target_deployment),
              legOf(row.interface_leg_id)?.flow_label].filter(Boolean).join(' · ');
            return { id: o.id, name: text(o) + (outputs.some((other) => other !== o && text(other) === text(o)) ? ` · ${i + 1}` : '') };
          })}
          onChange={(id) => live.leave(() => {
            // Taken apart without a job of its own yet, it is still with the others.
            if (alone && jobsOf(instance, output.id).every(servesOthers)) setApart(new Set([...apart].filter((key) => key !== output.id)));
            reset();
            select(id);
          })} />}
        {first.map(guestRow)}
        {rows.map((usages, i) => {
          const leg = legOf(usages[0]?.interface_leg_id ?? free());
          const { name, runner } = show(i);
          const label = scope.length > 1 ? t(form + 'jobShared', { count: scope.length }) : t(form + 'job');
          // What several interfaces share is changed in the window that says so.
          const locked = readOnly || !relay || usages.some((u) => u.shared_config_id);
          const removable = !readOnly && !(alone && usages.some(servesOthers));
          return (
            <JobRow key={i} label={numbered(first.length + i, label)} name={name} value={runner} own={own}
              placeholder={usages.map((u) => u.effective_job_name).find(Boolean) ?? leg?.flow_label ?? leg?.job_name ?? ''}
              environment={instance.environment} disabled={locked}
              withheld={!runner && usages.some((u) => u.job_runner_withheld)}
              onChange={(change) => edit(i, change)}
              onRemove={usages.length && removable ? () => remove(usages, () => reset(rows.length > 1 ? rows.length - 1 : undefined)) : undefined}
              onOpen={usages.length ? () => live.leave(() => onOpen(usages)) : undefined} />
          );
        })}
        {last.map((u, i) => guestRow(u, first.length + rows.length + i))}
        {!readOnly && rows.length === stored.length && <Box>
          <Button variant="action" startIcon={<Add />} onClick={() => want(rows.length + 1)}>{t(form + 'addJob')}</Button>
        </Box>}
        {!readOnly && outputs.length > 1 && (alone || (scope.length > 1 && stored.length > 0)) && <Choice label={t(form + 'appliesTo')}
          value={alone ? 'one' : 'all'}
          options={[{ id: 'all', name: t(form + 'appliesAll', { count: team.length + Number(alone) }) }, { id: 'one', name: t(form + 'appliesOne') }]}
          onChange={(v) => live.leave(() => setAlone(v === 'one'))} />}
        {output.interface_leg_id && data.messages &&
          <MessagePanel key={output.interface_leg_id} catalog={data.messages} interfaceId={data.id} outputId={output.interface_leg_id}
            instanceId={instance.id} canManage={!readOnly} after={live.after}
            onOpen={onMapping && ((id) => live.leave(() => { onClose(); onMapping(id); }))} />}
      </Stack>
    </KanapDialog>
  );
}
