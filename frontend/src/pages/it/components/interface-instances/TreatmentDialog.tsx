import React from 'react';
import { Alert, Box, Button, Stack } from '@mui/material';
import Add from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow, SaveStatus } from '../../../../components/design';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { companyLabels } from '../servedCompanies';
import MessagePanel from '../interface-flow/MessagePanel';
import { editor } from '../interface-flow/flow';
import { useLiveSave, type Outcome } from '../interface-flow/useLiveSave';
import { firstJob, listEdit, NO_JOB, swapped, type JobDraft } from './jobWrites';
import { deploymentText, endsText, instanceLabel, placesOf, stepLabel } from './labels';
import { binding, connected, ends, fedByAdded, form, jobKey, jobsHere, jobsIn, servedBy, suggest, supply } from './model';
import { BindingLinkList, BindingLinks } from './BindingLinks';
import { Choice, Deployment, JobFields, StatusField } from './TreatmentFields';
import type { Cell, DiagramData, Edit, InstanceUsage, SourceChoice, Submit } from './types';
import { useJobLabel, useJobLines, type JobLine, type LineCommand } from './useJobLines';

/** What the window shows for one transfer: what the server holds, under what the person changed since. */
type Values = { source: string; target: string; status: string;
  /** What feeds an output, by input. */
  choices: Record<string, string[]> };

/**
 * A binding, or the direct transfers drawn together. The fields of an existing binding save themselves and
 * lock nothing; a binding still to create is saved by its button, once its two deployments are chosen.
 */
export default function TreatmentDialog({
  data,
  cell,
  onSave,
  onWrite,
  onClose,
  saving,
  readOnly,
  onMapping,
  refresh,
  onOpen,
}: {
  data: DiagramData;
  cell: Cell;
  onSave: Submit;
  onWrite: (change: Edit, sources?: SourceChoice[]) => Promise<Outcome>;
  onClose: () => void;
  saving: boolean;
  readOnly: boolean;
  onMapping?: (messageId: string) => void;
  refresh: () => void;
  /** The window of a job. */
  onOpen: (job: string) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const labelOf = useJobLabel(data);
  const { instance } = cell;
  const [selected, select] = React.useState(cell.usage?.id);
  const usage = cell.job?.find((u) => u.id === selected) ?? cell.usage;
  const legOf = (u: InstanceUsage | null) => data.legs.find((l) => l.id === u?.interface_leg_id) ?? cell.leg;
  const leg = legOf(usage);
  const transfers = cell.job && cell.job.length > 1 ? cell.job : null;
  const local = leg.leg_type === 'transform';
  const options = (side: 'source' | 'target') => {
    const list = ends(data, leg, side, instance.environment, instance.restriction);
    const current = usage?.[`${side}_deployment`];
    if (current && !list.some((d) => d.id === current.id))
      list.unshift({
        ...current,
        application_name: side === 'source' ? usage!.source_application_name : usage!.target_application_name,
      });
    return list;
  };
  // Among several transfers, a missing deployment is never filled in behind the person's back.
  const start = (u: InstanceUsage | null): Values => ({
    source: u?.source_deployment?.id ?? (transfers ? '' : suggest(options('source'), instance.environment)),
    target: u?.target_deployment?.id ?? (transfers ? '' : suggest(options('target'), instance.environment)),
    status: u ? (u.status ?? '') : 'active',
    choices: {},
  });
  const [drafts, setDrafts] = React.useState<ReadonlyMap<string | undefined, Partial<Values>>>(new Map());
  const valuesOf = (u: InstanceUsage | null): Values => ({ ...start(u), ...drafts.get(u?.id) });
  const { source, target, status, choices } = valuesOf(usage);
  const edit = (rows: Array<InstanceUsage | null>, change: (values: Values) => Partial<Values>) =>
    setDrafts((was) => new Map([...was, ...rows.map((u): [string | undefined, Partial<Values>] => {
      const held = was.get(u?.id);
      return [u?.id, { ...held, ...change({ ...start(u), ...held }) }];
    })]));

  // The jobs of a direct transfer are its own. Those that have the same ones are written together, until one parts.
  const listOf = (u: InstanceUsage) => (u.job_ids ?? []).join();
  const sharing = (id?: string) => {
    const one = transfers?.find((u) => u.id === id);
    return one ? transfers!.filter((u) => listOf(u) === listOf(one)).map((u) => u.id) : [];
  };
  // Chosen with the transfer, then kept.
  const [scope, setScope] = React.useState(() => sharing(selected));
  const flows = !usage ? [] : transfers ? transfers.filter((u) => u === usage || scope.includes(u.id)) : [usage];
  const alone = !!transfers && flows.length === 1;
  /** All of them: this transfer, those without a job and those with jobs of the same names and places take the ones of the others, else its own. */
  const given = transfers?.find((u) => u !== usage && !!listOf(u)) ?? usage;
  const names = (u: InstanceUsage) => jobsIn(data, u).map(jobKey).join('\n\n');
  const team = alone ? transfers!.filter((u) => u === usage || !listOf(u) || names(u) === names(given!)) : flows;

  const inputs = usage && leg.leg_type === 'load' ? (instance.deliveries?.find((d) => d.output_leg_id === leg.id)?.input_leg_ids ?? [])
    .map((id) => ({ id, ...supply(instance, usage, id) })) : [];
  const sources: SourceChoice[] = !usage ? fedByAdded(instance, leg.leg_type === 'extract'
    ? [{ interface_leg_id: leg.id, source_instance_id: source, target_instance_id: target }] : []) : inputs.flatMap(({ id, current }) => {
    const chosen = choices[id];
    return !chosen || (chosen.length === current.length && current.every((u) => chosen.includes(u.id))) ? []
      : chosen.map((upstream_binding_id) => ({ upstream_binding_id, output_binding_id: usage.id }));
  });
  const changesOf = (u: InstanceUsage | null) => {
    const v = valuesOf(u);
    return {
      fields: {
        ...(v.source && u?.source_deployment?.id !== v.source && { source_instance_id: v.source }),
        ...(v.target && u?.target_deployment?.id !== v.target && { target_instance_id: v.target }),
      },
      restated: !!u && (u.status ?? '') !== v.status,
    };
  };
  const { fields, restated } = changesOf(usage);
  const bindings = (transfers ?? []).flatMap((u) => {
    const change = changesOf(u);
    const fields = { ...change.fields, ...(change.restated && { status: valuesOf(u).status }) };
    return Object.keys(fields).length ? [{ interface_binding_id: u.id, ...fields }] : [];
  });
  const dirty = Object.keys(fields).length > 0 || (!!usage && (restated || sources.length > 0)) || bindings.length > 0;
  const incomplete = !source || !target;
  const change: Edit | null = !usage || !dirty || readOnly ? null
    : transfers ? (bindings.length === 1 ? { operation: 'update_binding', ...bindings[0] }
      : { operation: 'update_bindings', interface_instance_id: instance.id, bindings })
      : { operation: 'update_binding', interface_binding_id: usage.id, ...fields, ...(status && { status }) };

  // Its own jobs, then those of the middleware that this source or destination runs; the other way round where the flow ends.
  // One given another place stays until the window closes.
  const around = [...new Set([...flows.map((u) => valuesOf(u).source), ...flows.map((u) => valuesOf(u).target), ...(!usage ? [source, target] : []),
    ...(local && usage ? connected(instance, servedBy(instance, usage.id)) : [])])];
  const own = placesOf(t, data, around);
  const mine: JobLine[] = usage ? jobsIn(data, usage).map((held, i) => {
    const having = flows.filter((u) => u.job_ids?.includes(held.id));
    const apart = alone && data.instances.some((row) => row.usages.some((u) => u.id !== usage.id && u.job_ids?.includes(held.id)));
    return {
      key: `own:${usage.id}:${i}`, jobs: [held], listed: usage.job_ids!, own, label: labelOf(having.length, apart ? undefined : held.id), apart,
      put: (job) => onWrite(listEdit(instance, having, swapped(new Set([held.id]), job))),
    };
  }) : [];
  const keyOf = (u: InstanceUsage, job: string) => `here:${u.id}:${u.job_ids!.indexOf(job)}`;
  const hosted = usage && !transfers ? jobsHere(data, instance, usage) : [];
  const [met, meet] = React.useState(() => hosted.map(({ usage: u, job }) => keyOf(u, job.id)));
  const shown = new Set([...met, ...hosted.map(({ usage: u, job }) => keyOf(u, job.id))]);
  const here = !usage || transfers ? [] : instance.usages.filter((u) => u.leg_type === 'transform' && u !== usage).flatMap((u) =>
    jobsIn(data, u).filter((job) => shown.has(keyOf(u, job.id))).map((held): JobLine => ({
      key: keyOf(u, held.id), jobs: [held], listed: u.job_ids!, own: placesOf(t, data, connected(instance, servedBy(instance, u.id))), label: labelOf(servedBy(instance, u.id).length, held.id),
      // The last job of a step takes the step with it.
      put: (job) => onWrite(!job && u.job_ids!.length === 1 ? { operation: 'delete_binding', interface_binding_id: u.id }
        : listEdit(instance, [u], swapped(new Set([held.id]), job))),
    })));
  const [adding, setAdding] = React.useState<number>();
  const fresh: JobLine = { key: `own:${usage?.id}:${mine.length}`, jobs: [], listed: mine.flatMap(({ jobs }) => jobs.map((job) => job.id)), own, label: labelOf(flows.length),
    put: (job) => (job ? onWrite(listEdit(instance, flows, swapped(new Set(), job))) : Promise.resolve('saved')) };
  // The row to fill is there until its job is written: that one then takes its place.
  const empty = !mine.length && !here.length;
  const blank = !readOnly && (adding === mine.length || empty);
  const held = blank || empty ? [...mine, fresh] : mine;
  const lines = !usage ? [] : leg.leg_type === 'extract' ? [...held, ...here] : [...here, ...held];
  const jobs = useJobLines({ lines, environment: instance.environment, readOnly, onWrite });
  const reset = () => { setAdding(undefined); meet([]); jobs.reset(); };
  // The job of a binding still to create, written with it.
  const [first, setFirst] = React.useState<JobDraft>(NO_JOB);

  const live = useLiveSave<{ change: Edit; sources: SourceChoice[] } | LineCommand>({
    command: change ? { change, sources: transfers ? [] : sources } : jobs.command,
    send: async (command) => {
      if ('line' in command) return jobs.send(command);
      const before = drafts;
      const outcome = await onWrite(command.change, command.sources);
      if (outcome === 'dropped') setDrafts(new Map());
      // What still waits to be written stays.
      if (outcome === 'saved') setDrafts((now) => (now === before ? new Map() : now));
      return outcome;
    },
    onClose,
  });
  // The other commands of the window start once its last field is written.
  const act: Submit = (...command) => void live.after(async () => onSave(...command));
  const [refused, refuse] = React.useState('');
  /** Another write of the window, then what follows it. */
  const run = (write: () => Promise<Outcome>, then: () => void) => void live.after(async () => {
    refuse('');
    const outcome = await write();
    if (typeof outcome === 'object') refuse(outcome.error);
    if (outcome === 'saved') then();
  });
  const setAlone = (yes: boolean) => {
    if (yes) return setScope([usage!.id]);
    const wanted = listOf(given!);
    const late = team.filter((u) => listOf(u) !== wanted);
    const then = () => { setScope(team.map((u) => u.id)); reset(); };
    if (!late.length) then();
    else run(() => onWrite(listEdit(instance, late, () => (given!.job_ids ?? []).map((id) => ({ id })))), then);
  };
  const save = () =>
    onSave(
      { operation: 'create_binding', interface_instance_id: instance.id, interface_leg_id: leg.id, ...fields, status, ...firstJob(first) },
      sources,
    );
  const coverage = instance.coverage?.find((c) => c.output_binding_id === usage?.id);
  // An instance without a name takes that of its job: the heading stays the one the window opened with, on as many lines.
  const [heading] = React.useState(() => instanceLabel(t, instance, data.instances));
  const title = [legTypeLabel(t, leg.leg_type), !transfers && stepLabel(leg), heading]
    .filter(Boolean)
    .join(' · ');
  const destinations = instance.usages.filter((row) =>
    instance.branches?.some(
      (b) =>
        b.output_binding_id === row.id && usage && (b.input_binding_id === usage.id || b.step_binding_ids.includes(usage.id)),
    ),
  );
  const disable = readOnly || saving;
  return (
    <KanapDialog
      open
      title={title}
      onClose={() => !saving && live.close()}
      onSave={save}
      cancelLabel={usage ? t('common:buttons.close') : undefined}
      showSave={!readOnly && !usage}
      saveLabel={t('common:buttons.save')}
      saveDisabled={!dirty || incomplete}
      saveLoading={saving}
      notice={(live.error || refused) && (
        <Alert severity="error" action={live.error && <Button size="small" variant="text" onClick={live.retry}>{t('common:buttons.retry')}</Button>}>
          {live.error || refused}
        </Alert>
      )}
      footerLeft={
        !readOnly &&
        !usage &&
        !local &&
        !instance.usages.some((u) => u.interface_leg_id === leg.id) &&
        (leg.leg_type !== 'direct' || data.deliveries.length > 1) ? (
          <Button
            variant="action"
            disabled={saving}
            onClick={() =>
              onSave({ operation: 'update_instance', interface_instance_id: instance.id }, [], [
                { leg_id: leg.id, excluded: true },
              ])
            }
          >
            {t(form + 'exclude')}
          </Button>
        ) : (
          usage &&
          !readOnly && (
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
              <Button
                variant="action-danger"
                disabled={saving}
                onClick={() => act({ operation: 'delete_binding', interface_binding_id: usage.id })}
              >
                {t('common:buttons.remove')}
              </Button>
              <SaveStatus status={live.status} />
            </Stack>
          )
        )
      }
    >
      <Stack spacing={1.5} sx={{ fontSize: 13 }} {...live.fields}>
        {transfers && usage && (
          <Choice
            label={t(editor + 'transfer')}
            value={usage.id}
            options={transfers.map((u, i) => {
              const text = (row: InstanceUsage) => [endsText(t, row), legOf(row).flow_label].filter(Boolean).join(' · ');
              // Two alike, stored before they were refused: the job and the order tell which one is removed.
              const twin = transfers.some((other) => other.id !== u.id && text(other) === text(u));
              return { id: u.id, name: [text(u), twin && jobsIn(data, u).map((job) => job.name).join(', '), twin && i + 1].filter(Boolean).join(' · ') };
            })}
            onChange={(key) => live.leave(() => {
              select(key);
              setScope(sharing(key));
              reset();
            })}
          />
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
          <Deployment
            label={t(form + 'source')}
            value={source}
            options={options('source')}
            onChange={(next) => (next || !usage) && edit([usage], () => ({ source: next }))}
            disabled={disable}
          />
          <Deployment
            label={t(form + 'target')}
            value={target}
            options={options('target')}
            onChange={(next) => (next || !usage) && edit([usage], () => ({ target: next }))}
            disabled={disable}
          />
        </Stack>
        <StatusField
          label={t(binding + 'status')}
          value={status}
          onChange={(next) => edit([usage], () => ({ status: next }))}
          disabled={disable}
        />
        {inputs.map(({ id, options, current, all, open }) => {
          if (options.length < 2 && !open) return null;
          const chosen = choices[id] ?? (all ? [] : current.map((u) => u.id));
          const input = data.legs.find((l) => l.id === id);
          const label = [t(form + 'fedBy'), inputs.length > 1 && (input?.flow_label || input?.source_name)].filter(Boolean).join(' · ');
          const text = (u: InstanceUsage) => deploymentText(t, u.source_application_name, u.source_deployment);
          return (
            <PropertyRow key={id} label={label}>
              <MultiChoiceField<InstanceUsage>
                fullWidth
                keepOrder
                ariaLabel={label}
                options={options}
                value={options.filter((u) => chosen.includes(u.id) && chosen.length < options.length)}
                allLabel={open && !chosen.length ? undefined : t(form + 'fedByAll')}
                placeholder={t(form + 'later')}
                getOptionLabel={(u) => [text(u), options.some((o) => o !== u && text(o) === text(u))
                  && (jobsIn(data, u).map((job) => job.name).join(', ') || options.indexOf(u) + 1)].filter(Boolean).join(' · ')}
                getOptionKey={(u) => u.id}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                disabled={disable}
                // None ticked is all of them, as in every list.
                onChange={(next) => edit([usage], () => ({ choices: { ...choices, [id]: (next.length ? next : options).map((u) => u.id) } }))}
              />
            </PropertyRow>
          );
        })}
        {destinations.length > 1 && (
          <Box>
            {t(form + 'target')} ·{' '}
            {destinations.map((u) => deploymentText(t, u.target_application_name, u.target_deployment)).join(', ')}
          </Box>
        )}
        {coverage && !!coverage.companies.length && (
          <Box>
            {t(form + 'coverage')} · {companyLabels(t, coverage.companies, data.group_company_ids).join(', ')}
          </Box>
        )}
        {!usage && <JobFields name={first.name} value={first.runner} own={own} environment={instance.environment} disabled={disable}
          onChange={(next) => setFirst((was) => ({ ...was, id: undefined, ...next }))} />}
        {lines.map((line, i) => jobs.row(line, i, {
          added: line === fresh && adding !== undefined,
          onRemove: line !== fresh ? () => run(() => line.put(null), reset) : adding === undefined ? undefined : reset,
          onOpen: (job) => live.leave(() => onOpen(job)),
        }))}
        {/* What waits for a job stays in its place, off: nothing moves when the job is written. */}
        {!readOnly && usage && <Box>
          <Button variant="action" startIcon={<Add />} disabled={blank && !jobs.named(fresh)} onClick={() => live.leave(() => setAdding(mine.length + Number(blank)))}>{t(form + 'addJob')}</Button>
        </Box>}
        {/* While none has a job, the name typed goes to all. */}
        {transfers && !readOnly && (
          <Choice
            label={t(form + 'appliesTo')}
            value={alone ? 'one' : 'all'}
            disabled={disable || (!alone && !transfers.some(listOf))}
            options={[
              { id: 'all', name: t(form + 'appliesAll', { count: team.length }) },
              { id: 'one', name: t(form + 'appliesOne') },
            ]}
            onChange={(v) => live.leave(() => setAlone(v === 'one'))}
          />
        )}
        {usage && leg.leg_type === 'direct' && data.messages &&
          <MessagePanel key={leg.id} catalog={data.messages} interfaceId={data.id} outputId={leg.id} instanceId={instance.id}
            canManage={!readOnly} after={live.after}
            onOpen={onMapping && (id => live.leave(() => { onClose(); onMapping(id); }))} />}
        {usage && (readOnly ? <BindingLinkList bindingId={usage.id} />
          : <BindingLinks key={usage.id} bindingId={usage.id} deployments={[source, target]} after={live.after} onGone={refresh} />)}
      </Stack>
    </KanapDialog>
  );
}
