import React from 'react';
import { Box, Button, Checkbox, CircularProgress, FormControlLabel, Link, Radio, RadioGroup, Stack, Typography } from '@mui/material';
import { interfaceAccessMeta, useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import api from '../../../../api';
import type { InterfaceChangeBlocker, InterfaceSeriesCommand, InterfaceSeriesResult } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import InfoHint from '../../../../components/workspace/InfoHint';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { instanceLabel } from '../interface-instances/labels';
import type { InterfaceInstancesRead, UsageDeployment } from '../interface-instances/types';
import { useSeriesCopies } from './useSeriesCopies';
import SeriesPreview, { type SeriesRowNames } from './SeriesPreview';
import SeriesRowEditor, { type SeriesCandidate, type SeriesRead } from './SeriesRowEditor';
import {
  MAX_INSTANCES, MAX_ROW_INSTANCES, MAX_ROWS, indistinctEnvironments, instanceKey, keptLegType, newIdempotencyKey, seriesCommand, seriesProposals,
  type RowDraft, type SeriesSide,
} from './seriesDraft';

type Application = { id: string; name: string };
type InterfaceOfApplication = SeriesCandidate & Pick<InterfaceInstancesRead,
  'source_application_id' | 'target_application_id' | 'integration_route_type' | 'middleware_application_ids'>;

export type InterfaceSeriesDialogProps = {
  interfaceId: string;
  onClose: () => void;
  /** The series was written: the page reads the interface again. */
  onApplied: () => void;
};

const textSx = { fontSize: 13 } as const;
const errorSx = { ...textSx, color: 'kanap.danger' } as const;
/** The refusals of a series in the screen's words; the rules of a binding as the instances tab says them; an object gone: the state moved. */
const CODES: Record<string, string> = {
  INTERFACE_SERIES_ROUTE_CHANGED: 'routeChanged',
  INTERFACE_SERIES_CODE_TAKEN: 'codeTaken', INTERFACE_SERIES_PAIR_CHANGED: 'pairChanged', INTERFACE_SERIES_SIDE_CHANGED: 'sideChanged',
  INTERFACE_SERIES_SHARE_NEEDS_MIDDLEWARE: 'shareNeedsMiddleware', INTERFACE_SERIES_STEP_NEEDS_REVIEW: 'stepNeedsReview',
  INTERFACE_SERIES_MODEL_VALUE_UNKNOWN: 'modelValueUnknown', INTERFACE_SERIES_CONFIG_PRIVATE: 'configPrivate',
  INTERFACE_SERIES_ROW_REFUSED: 'rowRefused', INTERFACE_SERIES_TOO_LARGE: 'tooLarge', INTERFACE_SERIES_KEY_REUSED: 'keyReused',
};
const RULES: Record<string, string> = {
  INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE: 'deploymentOutOfRuleUnnamed', INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: 'companiesOutOfScope',
  INTERFACE_INSTANCE_DUPLICATE_PATH: 'duplicatePath',
};
const GONE = new Set(['INTERFACE_NOT_FOUND', 'INTERFACE_LEG_NOT_FOUND', 'INTERFACE_BINDING_NOT_FOUND', 'INTERFACE_INSTANCE_NOT_FOUND',
  'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND', 'INTERFACE_SHARED_CONFIG_NOT_FOUND', 'INTERFACE_SHARED_LEG_NOT_FOUND']);
const sameIds = (a: readonly string[] = [], b: readonly string[] = []) => [...a].sort().join() === [...b].sort().join();
const statusOf = (error: unknown) => (error as { response?: { status?: number } } | null)?.response?.status;

/**
 * Creates a series of interfaces from this one, in one dialog: choose the side kept and the
 * applications of the other side (one row each), compose each row, then check its preview and
 * confirm it once. The idempotency key is drawn when the dialog opens and sent with every attempt.
 */
export default function InterfaceSeriesDialog({ interfaceId, onClose, onApplied }: InterfaceSeriesDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.series';
  const queryClient = useQueryClient();
  const [idempotencyKey] = React.useState(newIdempotencyKey);
  const [side, setSide] = React.useState<SeriesSide | null>(null);
  const [share, setShare] = React.useState(false);
  const [rows, setRows] = React.useState<RowDraft[]>([]);
  const [tooManyRows, setTooManyRows] = React.useState(false);
  // The names of the rows as they were when the preview was asked for: the preview and the result read them.
  const [sentNames, setSentNames] = React.useState<SeriesRowNames[]>([]);
  const [result, setResult] = React.useState<InterfaceSeriesResult | null>(null);
  const errorOf = (error: unknown) => getApiErrorMessage(error, t, t('messages.loadInterfaceFailed'));
  const codeText = (code: string, params: Record<string, unknown>, name = '') => (CODES[code]
    ? t(`${base}.blockers.${CODES[code]}`, { code: String(params.code ?? ''), max: String(params.max ?? ''), name })
    : RULES[code] ? t(`workspace.interface.instances.blockers.${RULES[code]}`, { companies: typeof params.companies === 'string' ? params.companies : '' })
      : GONE.has(code) ? t(`${base}.blockers.changed`) : code.startsWith('INTERFACE_') ? t(`${base}.blockers.other`) : null);
  const change = useInterfaceChange<InterfaceSeriesCommand>((done) => {
    setResult(done);
    void queryClient.invalidateQueries({ queryKey: ['interfaces', 'by-application'] });
    done.rows.forEach((row) => { if (row.interface.id) void queryClient.invalidateQueries({ queryKey: ['interface-instances', row.interface.id] }); });
    onApplied();
  }, { idempotencyKey, describeError: (error) => {
    const data = (error as { response?: { data?: { code?: unknown; params?: Record<string, unknown> } } } | null)?.response?.data;
    if (data?.code === 'edit_conflict') return t('pages.interfaces.copyUnavailable');
    return typeof data?.code === 'string' ? codeText(data.code, data.params ?? {}) : null;
  } });

  // Only the model needs its declared middleware. Keep this richer read separate from the instances tab.
  const instancesRead = (id: string, isModel = false) => ({
    queryKey: isModel ? ['interface-instances', id, 'series-model'] : ['interface-instances', id],
    meta: interfaceAccessMeta, staleTime: 0,
    queryFn: async ({ signal }: { signal: AbortSignal }) => (await api.get<InterfaceInstancesRead>(`/interfaces/${id}`, {
      params: { include: isModel ? 'instances,legs,relations' : 'instances,legs' }, signal,
    })).data,
  });
  const model = useInterfaceQuery(instancesRead(interfaceId, true));
  const applications = useQuery({
    queryKey: ['applications', 'multi-select'],
    queryFn: async () => (await api.get<{ items: Application[] }>('/applications', { params: { limit: 500, sort: 'name:ASC' } })).data.items || [],
  });
  const keptApplication = model.data && side ? model.data[side === 'targets' ? 'source_application_id' : 'target_application_id'] : null;
  // The interfaces of the kept application, read again on each opening: each row finds those of its pair among them.
  const existing = useQuery({
    queryKey: ['interfaces', 'by-application', keptApplication],
    enabled: !!keptApplication, staleTime: 0, refetchOnMount: 'always',
    queryFn: async () => (await api.get<{ items: InterfaceOfApplication[] }>(`/interfaces/by-application/${keptApplication}`)).data.items,
  });
  const forbidden = statusOf(existing.error) === 403 || statusOf(model.error) === 403;
  const offered = React.useMemo(() => (model.data && side ? seriesProposals(model.data, side) : { proposals: [], unproposed: [] }), [model.data, side]);
  const proposals = React.useMemo(() => new Map(offered.proposals.map((proposal) => [proposal.instance.id, proposal])), [offered]);
  const deployments = useQueries({
    queries: rows.map((row) => ({
      queryKey: ['application-deployments', row.applicationId],
      enabled: proposals.size > 0,
      queryFn: async () => {
        const data = (await api.get<UsageDeployment[] | { items: UsageDeployment[] }>(`/applications/${row.applicationId}/deployments`)).data;
        return Array.isArray(data) ? data : data.items;
      },
    })),
  });

  const data = model.data;
  const names = new Map((applications.data ?? []).map((app) => [app.id, app.name]));
  const keptName = (data && side && (side === 'targets' ? data.source_application_name : data.target_application_name)) || '';
  const pairOf = (row: RowDraft) => {
    const other = names.get(row.applicationId) ?? '';
    return side === 'targets' ? { source: keptName, target: other } : { source: other, target: keptName };
  };
  const candidatesOf = (row: RowDraft): SeriesRead<SeriesCandidate[]> => {
    if (existing.isError) return { error: errorOf(existing.error) };
    // A list read before this opening is not trusted: until it is read again, no row is a new interface.
    if (!existing.isFetchedAfterMount || !existing.data || !data) return { error: null };
    const [source, target] = side === 'targets' ? [keptApplication, row.applicationId] : [row.applicationId, keptApplication];
    const found = existing.data.filter((item, k, all) => all.findIndex((other) => other.id === item.id) === k && item.id !== data.id
      && item.source_application_id === source && item.target_application_id === target
      && item.integration_route_type === data.integration_route_type
      && sameIds(item.middleware_application_ids, data.middleware_application_ids));
    return { data: found, error: null };
  };
  // A refresh can remove a selected interface. Require an explicit choice in that case,
  // even when a new interface is the only option left.
  const effective = rows.map((row) => {
    const candidates = candidatesOf(row).data;
    if (!candidates) return { ...row, target: null };
    if (row.target === null && !candidates.length) return { ...row, target: 'new' };
    if (row.target === 'new' || candidates.some((item) => item.id === row.target)) return row;
    return { ...row, target: null };
  });
  const lostSelection = rows.some((row, i) => row.target && row.target !== 'new' && !effective[i].target);
  const completedIds = [...new Set(effective.flatMap((row) => (row.target && row.target !== 'new' ? [row.target] : [])))];
  const completedReads = useQueries({ queries: completedIds.map((id) => ({ ...instancesRead(id), refetchOnMount: 'always' as const })) });
  const interfaceName = (row: RowDraft) => {
    if (row.target === 'new') return row.name.trim();
    const found = candidatesOf(row).data?.find((item) => item.id === row.target);
    return found ? t(`${base}.interfaceLabel`, { reference: found.interface_reference ?? '', name: found.name }) : '';
  };
  /** An interface to complete: the model's instances it already has, by environment and name. */
  const completedOf = (row: RowDraft) => {
    if (!row.target || row.target === 'new') return null;
    const read = completedReads[completedIds.indexOf(row.target)];
    const name = interfaceName(row);
    if (read?.isError) return { name, present: { error: errorOf(read.error) } };
    if (!read?.data || read.fetchStatus !== 'idle') return { name, present: { error: null } };
    const held = new Set(read.data.instances.map(instanceKey));
    const present = row.instances.filter((draft) => { const proposal = proposals.get(draft.modelInstanceId); return !!proposal && held.has(instanceKey(proposal.instance)); });
    return { name, present: { data: new Set(present.map((draft) => draft.modelInstanceId)), error: null } };
  };
  const sent = effective.map((row) => {
    const completed = completedOf(row);
    return { ...row, completed, instances: row.instances.filter((draft) => proposals.has(draft.modelInstanceId) && !completed?.present.data?.has(draft.modelInstanceId)) };
  });
  const unproposed = offered.unproposed.map((instance) => instanceLabel(t, instance, data?.instances ?? []));
  const options = (applications.data ?? []).filter((app) => app.id !== data?.source_application_id && app.id !== data?.target_application_id);

  const choose = (chosen: Application[]) => {
    setTooManyRows(chosen.length > MAX_ROWS);
    if (chosen.length > MAX_ROWS) return;
    setRows(chosen.map((app) => rows.find((row) => row.applicationId === app.id) ?? {
      applicationId: app.id, target: null, code: '',
      name: t(`${base}.pair`, side === 'targets' ? { source: keptName, target: app.name } : { source: app.name, target: keptName }),
      instances: [...proposals.keys()].map((modelInstanceId) => ({ modelInstanceId, deploymentId: null, showAll: false })),
    }));
  };
  const instanceCount = sent.reduce((sum, row) => sum + row.instances.length, 0);
  const copies = useSeriesCopies(data, applications.data ?? [], applications.isLoading, applications.isError);
  const simple = !!(data?.source_application_id && data.target_application_id && data.integration_route_type);
  const ready = copies.enabled ? !!copies.command : simple && !!side && rows.length > 0 && instanceCount <= MAX_INSTANCES && sent.every((row) => row.target !== null
    && (row.target !== 'new' || !!row.name.trim()) && (!row.completed || !!row.completed.present.data)
    && row.instances.length <= MAX_ROW_INSTANCES && indistinctEnvironments(row.instances, proposals).length === 0
    && row.instances.every((draft) => draft.deploymentId));
  const check = () => {
    if (!ready) return;
    if (copies.command) {
      setSentNames(copies.names);
      change.requestPreview(copies.command);
      return;
    }
    setSentNames(sent.map((row) => ({ ...pairOf(row), interface: interfaceName(row) })));
    change.requestPreview(seriesCommand(data!, side!, share, sent, proposals));
  };

  const blockerText = (blocker: InterfaceChangeBlocker) => {
    const row = typeof blocker.params.row === 'number' ? sentNames[blocker.params.row] : undefined;
    return codeText(blocker.code, blocker.params, row?.interface) ?? getApiErrorMessage({ response: { status: 400, data: blocker } }, t, t(`${base}.blockers.other`));
  };
  // An object of the series gone meanwhile: the model and the interfaces are read again.
  const gone = change.blockers.some((blocker) => GONE.has(blocker.code) || blocker.code === 'INTERFACE_SERIES_ROUTE_CHANGED') || change.error === t(`${base}.blockers.changed`);
  const { refetch: readModel } = model;
  const { refetch: readExisting } = existing;
  React.useEffect(() => {
    if (gone) { void readModel(); void readExisting(); }
  }, [gone, readModel, readExisting]);
  const preview = change.preview;
  const created = preview?.rows.filter((row) => row.interface.created).length ?? 0;
  const phase = result ? 'done' : forbidden ? 'forbidden' : change.open ? 'check' : 'compose';
  const close = () => { if (!change.applying) onClose(); };

  const compose = copies.enabled ? copies.form : (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {model.isError && <Typography role="alert" sx={errorSx}>{errorOf(model.error)}</Typography>}
      <PropertyRow label={t(`${base}.side`)}>
        <RadioGroup row value={side ?? ''} onChange={(event) => { setSide(event.target.value as SeriesSide); setRows([]); setTooManyRows(false); }}>
          <FormControlLabel value="targets" control={<Radio size="small" />} label={t(`${base}.sides.targets`)} disabled={!data} />
          <FormControlLabel value="sources" control={<Radio size="small" />} label={t(`${base}.sides.sources`)} disabled={!data} />
        </RadioGroup>
      </PropertyRow>
      <PropertyRow label={t(`${base}.applications`)}>
        <MultiChoiceField<Application>
          options={options} value={rows.flatMap((row) => (names.has(row.applicationId) ? [{ id: row.applicationId, name: names.get(row.applicationId)! }] : []))}
          onChange={choose} getOptionLabel={(app) => app.name} getOptionKey={(app) => app.id} isOptionEqualToValue={(a, b) => a.id === b.id}
          disabled={!side} loading={applications.isLoading} loadError={applications.isError ? errorOf(applications.error) : undefined}
          ariaLabel={t(`${base}.applications`)} size="small"
        />
        {tooManyRows && <Typography role="alert" sx={errorSx}>{t(`${base}.tooManyRows`, { max: MAX_ROWS })}</Typography>}
      </PropertyRow>
      {data && side && keptLegType(data, side) !== 'direct' && (
        <Stack direction="row" alignItems="center">
          <FormControlLabel control={<Checkbox size="small" checked={share} onChange={(event) => setShare(event.target.checked)} />}
            label={t(`${base}.share`)} sx={{ mr: 0.5 }} />
          <InfoHint text={t(`${base}.shareHint`, { leg: legTypeLabel(t, keptLegType(data, side)) })} />
        </Stack>
      )}
      {data && rows.map((row, index) => {
        const read = deployments[index];
        return (
          <SeriesRowEditor key={row.applicationId} row={effective[index]} side={side!} application={names.get(row.applicationId) ?? ''} kept={keptName}
            candidates={candidatesOf(row)} proposals={proposals} modelInstances={data.instances} unproposed={unproposed} completed={sent[index].completed}
            deployments={{ data: read?.data, error: read?.isError ? errorOf(read.error) : null }}
            onChange={(next) => setRows(rows.map((item, k) => (k === index ? { ...next, target: next.target ?? item.target } : item)))}
            onRemove={() => setRows(rows.filter((_, k) => k !== index))} />
        );
      })}
      {instanceCount > MAX_INSTANCES && <Typography role="alert" sx={errorSx}>{t(`${base}.tooManyInstancesInAll`, { max: MAX_INSTANCES })}</Typography>}
    </Box>
  );

  const checkView = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {change.loading && (
        <Box role="status" aria-busy sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CircularProgress size={12} /><Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t('common:status.loading')}</Typography>
        </Box>
      )}
      {lostSelection && !change.blockers.length && <Typography role="alert" sx={errorSx}>{t(`${base}.blockers.routeChanged`)}</Typography>}
      {change.changed && <Typography role="status" sx={textSx}>{t('components.interfaceChanges.changed')}</Typography>}
      {change.error && <Typography role="alert" sx={errorSx}>{change.error}</Typography>}
      {change.blockers.some((blocker) => blocker.params.row == null) && (
        <Box component="ul" role="alert" sx={{ m: 0, pl: 2.5, ...errorSx }}>
          {change.blockers.filter((blocker) => blocker.params.row == null).map((blocker, n) => <li key={n}>{blockerText(blocker)}</li>)}
        </Box>
      )}
      {preview && data && <SeriesPreview preview={preview} rows={sentNames} modelInstances={data.instances} blockerText={blockerText} />}
    </Box>
  );

  const doneView = result && (
    <Box>
      <Typography sx={textSx}>{t(`${base}.done`)}</Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.5, ...textSx }}>
        {result.rows.map((row) => row.interface.id && (
          <li key={row.row}>
            <Link component={RouterLink} to={`/it/interfaces/${row.interface.interface_reference ?? row.interface.id}`} onClick={onClose}>
              {row.interface.created
                ? t(`${base}.interfaceLabel`, { reference: row.interface.interface_reference ?? '', name: sentNames[row.row]?.interface ?? '' })
                : sentNames[row.row]?.interface}
            </Link>
            {!row.interface.created && ` · ${t(`${base}.completed`)}`}
          </li>
        ))}
      </Box>
    </Box>
  );

  return (
    <KanapDialog
      open
      title={t(`${base}.title`)}
      onClose={close}
      disableEscapeKeyDown={change.applying}
      sx={{ maxWidth: 960 }}
      showSave={phase === 'compose' || phase === 'check'}
      cancelLabel={phase === 'done' || phase === 'forbidden' ? t('common:buttons.close') : undefined}
      secondaryActions={phase === 'check' && (
        <Button variant="action" disabled={change.applying} onClick={change.close}>{t('common:buttons.back')}</Button>
      )}
      onSave={() => {
        if (phase === 'compose') check();
        if (phase === 'check' && !lostSelection) void change.confirm();
      }}
      saveLabel={phase === 'check' ? (created > 0 ? t(`${base}.confirm`, { count: created }) : t(`${base}.confirmCompletion`)) : t(`${base}.check`)}
      saveDisabled={phase === 'check' ? lostSelection || !data || !preview || change.blockers.length > 0 : !ready}
      saveLoading={phase === 'check' && (change.loading || change.applying)}
    >
      {phase === 'forbidden' ? <Typography sx={textSx}>{t(`${base}.forbidden`)}</Typography>
        : phase === 'compose' ? compose : phase === 'check' ? checkView : doneView}
    </KanapDialog>
  );
}
