import React from 'react';
import { Alert, Box, Button, Stack } from '@mui/material';
import Add from '@mui/icons-material/Add';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow, SaveStatus } from '../../../../components/design';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { companyLabels } from '../servedCompanies';
import MessagePanel from '../interface-flow/MessagePanel';
import { splitJobs, usageTransfer } from '../interface-flow/directGroups';
import { editor } from '../interface-flow/flow';
import { useLiveSave, type Outcome } from '../interface-flow/useLiveSave';
import TechnicalDetails from './TechnicalDetails';
import BindingValuesFields from './BindingValuesFields';
import ConfigurationChoice from './ConfigurationChoice';
import { addJobPlace, freeJobPlace } from './jobPlaces';
import { deploymentText, endsText, instanceLabel, placeOf, placesOf, stepLabel } from './labels';
import { binding, candidates, connected, ends, fedByAdded, form, jobsHere, ownerOf, servedBy, suggest, supply } from './model';
import SharedConfigLinks, { BindingLinks } from './SharedConfigLinks';
import { Choice, Deployment, JobFields, JobRow, StatusField, TextValue } from './TreatmentFields';
import type { Cell, DiagramData, Edit, InstanceUsage, Place, SourceChoice, Submit } from './types';

type Patch = Record<string, string | null>;
/** What the window shows for one transfer: what the server holds, under what the person changed since. */
type Values = { source: string; target: string; status: string; patch: Patch;
  /** What feeds an output, by input. */
  choices: Record<string, string[]> };
const RUNNER = ['job_runner_instance_id', 'job_runner_asset_id'] as const;

/**
 * A binding, or the direct transfers of one job. The fields of an existing binding save themselves and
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
  network,
  refresh,
  onOpen,
  onFlow,
}: {
  data: DiagramData;
  cell: Cell;
  onSave: Submit;
  onWrite: (change: Edit, sources?: SourceChoice[]) => Promise<Outcome>;
  onClose: () => void;
  saving: boolean;
  readOnly: boolean;
  onMapping?: (messageId: string) => void;
  network: boolean;
  refresh: () => void;
  /** The window of a job of the middleware that runs here. */
  onOpen: (job: InstanceUsage) => void;
  /** The flow has one more place for a job. */
  onFlow?: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const client = useQueryClient();
  const { byField } = useItOpsEnumOptions();
  const { instance } = cell;
  const [selected, select] = React.useState(cell.usage?.id);
  const usage = cell.job?.find((u) => u.id === selected) ?? cell.usage;
  const legOf = (u: InstanceUsage | null) => data.legs.find((l) => l.id === u?.interface_leg_id) ?? cell.leg;
  const leg = legOf(usage);
  const transfers = cell.job && cell.job.length > 1 ? cell.job : null;
  const shared = usage?.shared_config_id;
  const held = usage && ownerOf(data, usage);
  // A copy can hold a shared configuration that nothing else uses yet: there is nothing to share or to part from.
  const several = !!shared && (held?.usages.length ?? 1) > 1;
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
    patch: {},
    choices: {},
  });
  const [drafts, setDrafts] = React.useState<ReadonlyMap<string | undefined, Partial<Values>>>(new Map());
  const valuesOf = (u: InstanceUsage | null): Values => ({ ...start(u), ...drafts.get(u?.id) });
  const { source, target, status, patch, choices } = valuesOf(usage);
  const edit = (rows: Array<InstanceUsage | null>, change: (values: Values) => Partial<Values>) =>
    setDrafts((was) => new Map([...was, ...rows.map((u): [string | undefined, Partial<Values>] => {
      const held = was.get(u?.id);
      return [u?.id, { ...held, ...change({ ...start(u), ...held }) }];
    })]));
  const [reuse, setReuse] = React.useState(false);
  const read = (u: InstanceUsage | null, key: string) => {
    const typed = valuesOf(u).patch;
    return key in typed ? (typed[key] ?? '') : ((u?.[key as keyof InstanceUsage] as string | null | undefined) ?? '');
  };
  const value = (key: string) => read(usage, key);
  // A value nobody chose can be left or put back so; one the leg gives has nothing to go back to.
  const unset = (given?: string | null) => given ? undefined : t('common:selects.notSet');
  const update = (key: string, next: string) => edit([usage], (v) => ({ patch: { ...v.patch, [key]: next || null } }));

  // The name of the job and its place belong to the job: they are read and written on all its transfers,
  // but the ones the person took apart to give them another job.
  const [apart, setApart] = React.useState<ReadonlySet<string>>(new Set());
  const alone = !!usage && apart.has(usage.id);
  const team = transfers?.filter((u) => !apart.has(u.id)) ?? [];
  const job = transfers && !alone ? team : [usage];
  const common = (rows: Array<InstanceUsage | null>, key: string) => rows.map((u) => read(u, key)).find(Boolean) ?? '';
  const jobValue = (key: string) => common(job, key);
  const nameOf = (u: InstanceUsage) =>
    (!('env_job_name' in valuesOf(u).patch) ? u.effective_job_name
      : read(u, 'env_job_name') || (read(u, 'produced_format') ? '' : legOf(u).job_name))?.trim() ?? '';
  /** The name a job runs under once its field is left as it is: a name just cleared is gone, only its flow's remains. */
  const jobName = (u: InstanceUsage | null) => (u ? nameOf(u) : read(u, 'env_job_name') || leg.job_name || '');
  const runnerOf = (rows: Array<InstanceUsage | null>): Patch =>
    Object.fromEntries(RUNNER.map((key) => [key, common(rows, key) || null]));
  /** The values once taken apart: a blank the drawing filled with the job of the others is written down. */
  const written = (u: InstanceUsage | null): Patch => {
    const typed = valuesOf(u).patch;
    if (!u || !apart.size || apart.has(u.id)) return typed;
    const name = team.map(nameOf).find(Boolean);
    return {
      ...typed,
      ...(!nameOf(u) && name && { env_job_name: name }),
      ...(RUNNER.every((key) => !read(u, key)) && runnerOf(team)),
    };
  };
  const setAlone = (yes: boolean) => {
    const others = team.filter((u) => u !== usage);
    setApart(new Set(yes ? [...apart, usage!.id] : [...apart].filter((key) => key !== usage!.id)));
    // Back with the others, the transfer takes their job.
    if (!yes && others.length)
      edit([usage], (v) => ({
        patch: { ...v.patch, env_job_name: others.map(nameOf).find(Boolean) ?? null, ...runnerOf(others) },
      }));
  };

  // Sources first, as they are drawn. A job of the middleware also takes the places its box offers.
  const own = placesOf(t, data, [...new Set([...job.map((u) => valuesOf(u).source), ...job.map((u) => valuesOf(u).target),
    ...(local && usage ? connected(instance, servedBy(instance, usage.id)) : [])])]);
  // The place just chosen is named here until the next read names it.
  const [place, setPlace] = React.useState<Place>();
  const runnerId = RUNNER.map(jobValue).find(Boolean);
  const runner = !runnerId ? null
    : [place, ...own, ...job.map((u) => u && placeOf(t, data, u))].find((p) => p?.id === runnerId) ?? null;
  const inputs = usage && leg.leg_type === 'load' ? (instance.deliveries?.find((d) => d.output_leg_id === leg.id)?.input_leg_ids ?? [])
    .map((id) => ({ id, ...supply(instance, usage, id) })) : [];
  const sources: SourceChoice[] = !usage ? fedByAdded(instance, leg.leg_type === 'extract'
    ? [{ interface_leg_id: leg.id, source_instance_id: source, target_instance_id: target }] : []) : inputs.flatMap(({ id, current }) => {
    const chosen = choices[id];
    return !chosen || (chosen.length === current.length && current.every((u) => chosen.includes(u.id))) ? []
      : chosen.map((upstream_binding_id) => ({ upstream_binding_id, output_binding_id: usage.id }));
  });
  // A transfer apart with the job of the others is still drawn with them: only its other fields are written.
  const regrouped = alone && splitJobs(transfers!.map((u) =>
    usageTransfer({ ...u, ...written(u), effective_job_name: written(u).env_job_name || nameOf(u) } as InstanceUsage),
  )).some((drawn) => drawn.some((row) => row.id === usage.id) && drawn.some((row) => !apart.has(row.id)));
  const changesOf = (u: InstanceUsage | null) => {
    const v = valuesOf(u);
    const patch = regrouped ? v.patch : written(u);
    const differs = (key: string) => key in patch && (patch[key] || null) !== ((u?.[key as keyof InstanceUsage] as string | null | undefined) || null);
    // The two kinds of place exclude each other: the server wants both as soon as one changes.
    const runner = RUNNER.some(differs) ? Object.fromEntries(RUNNER.map((key) => [key, (key in patch ? patch[key] : u?.[key]) || null])) : {};
    // These two choices stay local even when the job has been explicitly shared.
    const { trigger_type, integration_pattern, ...rest } =
      Object.fromEntries(Object.entries(patch).filter(([key]) => !(RUNNER as readonly string[]).includes(key) && differs(key)));
    const technical: Patch = {
      ...rest,
      ...runner,
      ...(v.source && u?.source_deployment?.id !== v.source && { source_instance_id: v.source }),
      ...(v.target && u?.target_deployment?.id !== v.target && { target_instance_id: v.target }),
    };
    const settings = { ...(trigger_type !== undefined && { trigger_type }), ...(integration_pattern !== undefined && { integration_pattern }) };
    return { technical, settings, restated: !!u && (u.status ?? '') !== v.status };
  };
  // The jobs of the middleware that this source or destination runs. One given another place stays until the window closes.
  const hosted = usage && !transfers ? jobsHere(instance, usage).map((u) => u.id) : [];
  const [met, meet] = React.useState(hosted);
  const here = [...new Set([...met, ...hosted])].flatMap((id) => instance.usages.find((u) => u.id === id) ?? []);
  const runnerHere = (u: InstanceUsage) => {
    const id = RUNNER.map((key) => read(u, key)).find(Boolean);
    return !id ? null : [place, ...placesOf(t, data, connected(instance, servedBy(instance, u.id))), placeOf(t, data, u)].find((p) => p?.id === id) ?? null;
  };
  const [adding, setAdding] = React.useState(false);
  // One more job run here: a job of the middleware for what this card sends or receives, whose own exchange keeps a single one.
  const [extra, setExtra] = React.useState<string>();
  const [card, relay] = leg.leg_type === 'extract' ? [usage?.source_deployment, usage?.target_deployment] : [usage?.target_deployment, usage?.source_deployment];
  const fed = !usage || transfers ? [] : leg.leg_type === 'load' ? [usage] : leg.leg_type !== 'extract' ? []
    : instance.usages.filter((o) => instance.branches?.some((b) => b.input_binding_id === usage.id && b.output_binding_id === o.id));
  const canAdd = !readOnly && !!card && !!relay && card.id !== relay.id && fed.length > 0;
  const fresh = hosted.filter((id) => !met.includes(id));
  if (fresh.length) {
    meet([...met, ...fresh]);
    // Just written, it takes what is still being typed.
    const made = instance.usages.find((u) => u.id === fresh[0])!;
    if (extra !== undefined && extra.trim() !== made.env_job_name) edit([made], (v) => ({ patch: { ...v.patch, env_job_name: extra || null } }));
    setExtra(undefined);
  }
  const { technical, settings, restated } = changesOf(usage);
  const changed = Object.keys(technical).length > 0;
  const localChange = !!usage && (Object.keys(settings).length > 0 || restated || sources.length > 0);
  const bindings = (transfers ?? []).flatMap((u) => {
    const change = changesOf(u);
    const fields = { ...change.technical, ...change.settings, ...(change.restated && { status: valuesOf(u).status }) };
    return Object.keys(fields).length ? [{ interface_binding_id: u.id, ...fields }] : [];
  });
  const dirty = changed || localChange || bindings.length > 0;
  const incomplete = !source || !target;
  const offers = candidates(data, leg, source, target, instance.id);
  // What a shared configuration shares goes first, then what stays local to this use.
  const ownChange: Edit | null = !usage || !dirty || readOnly ? null
    : shared && changed ? { operation: 'update_shared_config', shared_config_id: shared, ...technical }
      : transfers ? (bindings.length === 1 ? { operation: 'update_binding', ...bindings[0] }
        : { operation: 'update_bindings', interface_instance_id: instance.id, bindings })
        : { operation: 'update_binding', interface_binding_id: usage.id, ...technical, ...settings, ...(status && { status }) };
  const [hostedChange] = readOnly ? [] : here.flatMap((u): Edit[] => {
    const fields = changesOf(u).technical;
    return Object.keys(fields).length ? [{ operation: 'update_binding', interface_binding_id: u.id, ...fields }] : [];
  });
  const change = ownChange ?? hostedChange ?? null;
  const writeExtra = async (name: string): Promise<Outcome> => {
    try {
      let place = freeJobPlace(data, instance, fed);
      if (!place) {
        place = await addJobPlace(client, data, relay!);
        onFlow?.();
      }
      return await onWrite({
        operation: 'create_binding', interface_instance_id: instance.id, interface_leg_id: place, status: usage!.status ?? 'active',
        source_instance_id: relay!.id, target_instance_id: relay!.id, env_job_name: name, job_runner_instance_id: card!.id, job_runner_asset_id: null,
      }, fed.map((o) => ({ output_binding_id: o.id, upstream_binding_id: 'new:0' })));
    } catch (e) {
      return { error: getApiErrorMessage(e, t, t('components.interfaceChanges.failed')) };
    }
  };
  const live = useLiveSave<{ change: Edit; sources: SourceChoice[] } | { job: string }>({
    command: change ? { change, sources: !ownChange || transfers || (shared && changed) ? [] : sources }
      : canAdd && extra?.trim() ? { job: extra.trim() } : null,
    send: async (command) => {
      if ('job' in command) {
        const outcome = await writeExtra(command.job);
        if (outcome === 'dropped') setExtra(undefined);
        return outcome;
      }
      const before = drafts;
      const outcome = await onWrite(command.change, command.sources);
      if (outcome === 'dropped') setDrafts(new Map());
      // What still waits to be written stays.
      if (outcome === 'saved' && !(shared && changed && localChange) && !(ownChange && hostedChange)) setDrafts((now) => (now === before ? new Map() : now));
      return outcome;
    },
    onClose,
  });
  // The other commands of the window start once its last field is written.
  const act: Submit = (...command) => void live.after(async () => onSave(...command));
  const [refused, refuse] = React.useState('');
  const removeJob = (u: InstanceUsage) => void live.after(async () => {
    refuse('');
    const outcome = await onWrite({ operation: 'delete_binding', interface_binding_id: u.id });
    if (typeof outcome === 'object') refuse(outcome.error);
  });
  const save = () =>
    onSave(
      { operation: 'create_binding', interface_instance_id: instance.id, interface_leg_id: leg.id, ...technical, ...settings, status },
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
  const jobChange = (rows: Array<InstanceUsage | null>) => ({ name, runner: next }: { name?: string; runner?: Place | null }) => {
    if (next) setPlace(next);
    edit(rows, (was) => ({
      patch: {
        ...was.patch,
        ...(name !== undefined && { env_job_name: name || null }),
        ...(next !== undefined && {
          job_runner_instance_id: next?.kind === 'deployment' ? next.id : null,
          job_runner_asset_id: next?.kind === 'server' ? next.id : null,
        }),
      },
    }));
  };
  const ownFields = {
    name: jobValue('env_job_name'),
    placeholder: job.map(jobName).find(Boolean) ?? '',
    value: runner,
    own,
    environment: instance.environment,
    withheld: !runner && job.some((u) => u?.job_runner_withheld),
    disabled: disable,
    onChange: jobChange(job),
  };
  // With jobs of the middleware beside it, the one of this exchange shows once it exists or is asked for.
  const heldJob = job.some((u) => u && (u.effective_job_name?.trim() || RUNNER.some((key) => u[key]) || u.job_runner_withheld));
  const filled = heldJob || !!(ownFields.name || runner);
  const more: 'more'[] = extra === undefined ? [] : ['more'];
  const mine: 'own'[] = adding || filled || (!here.length && !more.length) ? ['own'] : [];
  const listed = leg.leg_type === 'extract' ? [...mine, ...here, ...more] : [...here, ...more, ...mine];
  const canAddHere = canAdd || here.length > 0;
  // Where more jobs may come, the first one leaves the room of their buttons at once.
  const Row = canAddHere ? JobRow : JobFields;
  const jobRows = listed.map((u, i) => {
    const number = listed.length > 1 ? `${i + 1}. ` : '';
    if (u === 'own') return <Row key="own" {...ownFields} added={adding} label={number + (job.length > 1 ? t(form + 'jobShared', { count: job.length }) : t(form + 'job'))}
      {...(!disable && (here.length > 0 || more.length > 0) && { onRemove: () => { setAdding(false); ownFields.onChange({ name: '', runner: null }); } })} />;
    // By place among the jobs of the middleware: the one just written keeps the cursor.
    const key = leg.leg_type === 'extract' ? i - mine.length : i;
    if (u === 'more') return <JobRow key={key} label={number + (fed.length > 1 ? t(form + 'jobShared', { count: fed.length }) : t(form + 'job'))}
      name={extra!} value={{ kind: 'deployment', id: card!.id, name: deploymentText(t, leg.leg_type === 'extract' ? usage!.source_application_name : usage!.target_application_name, card!) }}
      own={[]} environment={instance.environment} fixed added onChange={({ name }) => setExtra(name ?? '')} onRemove={() => setExtra(undefined)} />;
    const count = servedBy(instance, u.id).length;
    const value = runnerHere(u);
    return <JobRow key={key} label={number + (count > 1 ? t(form + 'jobShared', { count }) : t(form + 'job'))}
      name={read(u, 'env_job_name')} placeholder={u.effective_job_name || legOf(u).flow_label || ''} value={value}
      own={placesOf(t, data, connected(instance, servedBy(instance, u.id)))} environment={instance.environment}
      withheld={!value && !!u.job_runner_withheld} disabled={disable || !!u.shared_config_id} onChange={jobChange([u])}
      onRemove={disable ? undefined : () => removeJob(u)} onOpen={() => live.leave(() => onOpen(u))} />;
  });
  return (
    <>
      <KanapDialog
        open
        title={title}
        subtitle={usage?.result_name || undefined}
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
                onSave({ operation: 'update_instance', interface_instance_id: instance.id }, [], undefined, [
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
                return { id: u.id, name: [text(u), twin && u.effective_job_name, twin && i + 1].filter(Boolean).join(' · ') };
              })}
              onChange={(key) => {
                if (regrouped) setAlone(false);
                select(key);
              }}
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
          {several && <Box sx={{ color: 'kanap.text.secondary' }}>{t(form + 'statusScope')}</Box>}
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
                    && (u.effective_job_name || options.indexOf(u) + 1)].filter(Boolean).join(' · ')}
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
          {jobRows}
          {/* What waits for a job stays in its place, off: nothing moves when the job is written. */}
          {!readOnly && canAddHere && <Box>
            <Button variant="action" startIcon={<Add />} disabled={more.length > 0 || (filled ? !canAdd : mine.length > 0)}
              onClick={() => (filled ? setExtra('') : setAdding(true))}>{t(form + 'addJob')}</Button>
          </Box>}
          {/* Without a common name yet, the name typed goes to all. */}
          {transfers && !readOnly && (alone || job.length > 1) && (
            <Choice
              label={t(form + 'appliesTo')}
              value={alone ? 'one' : 'all'}
              disabled={disable || !transfers.some((u) => u.effective_job_name?.trim())}
              options={[
                { id: 'all', name: t(form + 'appliesAll', { count: team.length + Number(alone) }) },
                { id: 'one', name: t(form + 'appliesOne') },
              ]}
              onChange={(v) => setAlone(v === 'one')}
            />
          )}
          {usage && leg.leg_type === 'direct' && data.messages &&
            <MessagePanel key={leg.id} catalog={data.messages} interfaceId={data.id} outputId={leg.id} instanceId={instance.id}
              canManage={!readOnly} after={live.after}
              onOpen={onMapping && (id => live.leave(() => { onClose(); onMapping(id); }))} />}
          <TechnicalDetails network={network}>
            <Stack spacing={1} sx={{ pt: 1 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(150px,100%),1fr))', gap: 1 }}>
                <Choice label={t('workspace.interface.flow.triggerType')}
                  disabled={disable}
                  value={value('trigger_type') || leg.trigger_type || ''} empty={unset(leg.trigger_type)}
                  options={offeredCatalogOptions(byField.interfaceTriggerType ?? [], usage?.trigger_type || leg.trigger_type)
                    .map(o => ({ id: o.code, name: catalogOptionLabel(o, t) }))}
                  onChange={v => update('trigger_type', v)} />
                {(!local || source !== target) && <>
                  <Choice label={t('workspace.interface.flow.pattern')}
                    disabled={disable}
                    value={value('integration_pattern') || leg.integration_pattern || ''} empty={unset(leg.integration_pattern)}
                    options={offeredCatalogOptions(byField.interfacePattern ?? [], usage?.integration_pattern || leg.integration_pattern)
                      .map(o => ({ id: o.code, name: catalogOptionLabel(o, t) }))}
                    onChange={v => update('integration_pattern', v)} />
                  <Choice label={t(form + 'format')}
                    disabled={disable}
                    value={value('produced_format') || leg.data_format || ''} empty={unset(leg.data_format)}
                    options={offeredCatalogOptions(byField.interfaceFormat, usage?.data_format || leg.data_format)
                      .map(o => ({ id: o.code, name: catalogOptionLabel(o, t) }))}
                    onChange={v => edit([usage], () => ({ patch: {
                      ...patch, produced_format: v || null,
                      env_job_name: jobName(usage) || null,
                    } }))} />
                </>}
              </Box>
              <BindingValuesFields
                held={usage ?? {}}
                readOnly={disable}
                detailOnly
                hideAddresses={local && source === target}
                value={value}
                onChange={update}
                jobName={leg.job_name}
                tools={data.middleware}
              />
              {usage &&
                (readOnly || shared ? (
                  <SharedConfigLinks
                    bindingId={usage.id}
                    owner={shared ? 'shared_config' : 'binding'}
                    busy={saving}
                    deployments={[source, target]}
                    onAdd={
                      shared && !readOnly
                        ? (o) =>
                            act({ operation: 'create_shared_link', shared_config_id: shared, connection_id: o.id }, [], o.name)
                        : undefined
                    }
                    onRemove={
                      shared && !readOnly
                        ? (l) =>
                            act({ operation: 'delete_shared_link', interface_connection_link_id: l.id }, [], l.connection.name)
                        : undefined
                    }
                  />
                ) : (
                  <BindingLinks key={usage.id} bindingId={usage.id} deployments={[source, target]} after={live.after} onGone={refresh} />
                ))}
            </Stack>
          </TechnicalDetails>
          {several && (
            <Stack direction="row" alignItems="center" spacing={1}>
              <span>{t(form + 'uses', { count: held!.usages.length })}</span>
              {!readOnly && (
                <Button
                  variant="action"
                  disabled={saving}
                  onClick={() => void live.after(() => onWrite({ operation: 'detach_binding', interface_binding_id: usage!.id }))}
                >
                  {t(form + 'detach')}
                </Button>
              )}
            </Stack>
          )}
          {!!offers.length && !readOnly && (
            <Box>
              <Button variant="action" disabled={saving} onClick={() => setReuse(true)}>
                {t(form + 'reuseAction')}
              </Button>
            </Box>
          )}
        </Stack>
      </KanapDialog>
      {reuse && (
        <ConfigurationChoice
          data={data}
          saving={saving}
          replace
          suggestions={[{ key: 0, title, options: offers }]}
          onBack={() => setReuse(false)}
          onChoose={(answers) => {
            const owner = answers.get(0)!;
            const ref = owner.shared_config_id
              ? { shared_config_id: owner.shared_config_id }
              : { source_binding_id: owner.source_binding_id };
            act(
              usage
                ? { operation: 'update_binding', interface_binding_id: usage.id, ...ref }
                : {
                    operation: 'create_binding',
                    interface_leg_id: leg.id,
                    interface_instance_id: instance.id,
                    status,
                    ...ref,
                  },
              sources,
            );
          }}
        />
      )}
    </>
  );
}
