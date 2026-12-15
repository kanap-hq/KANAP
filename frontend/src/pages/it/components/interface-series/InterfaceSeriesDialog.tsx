import React from 'react';
import { Box, Button, Checkbox, CircularProgress, FormControlLabel, Link, Radio, RadioGroup, Stack, Typography } from '@mui/material';
import { useQueries, useQuery } from '@tanstack/react-query';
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
import type { InterfaceInstancesRead, UsageDeployment } from '../interface-instances/types';
import SeriesPreview, { type SeriesRowNames } from './SeriesPreview';
import SeriesRowEditor, { type SeriesCandidate, type SeriesRead } from './SeriesRowEditor';
import {
  MAX_INSTANCES, MAX_ROW_INSTANCES, MAX_ROWS, keptLegType, newIdempotencyKey, seriesCommand, seriesProposals, type RowDraft, type SeriesSide,
} from './seriesDraft';

type Application = { id: string; name: string };
type InterfaceOfApplication = SeriesCandidate & { source_application_id?: string | null; target_application_id?: string | null; middleware_application_ids?: string[] };

export type InterfaceSeriesDialogProps = {
  interfaceId: string;
  onClose: () => void;
  /** The series was written: the page reads the interface again. */
  onApplied: () => void;
};

const textSx = { fontSize: 13 } as const;
const errorSx = { ...textSx, color: 'kanap.danger' } as const;
const BLOCKERS: Record<string, string> = {
  INTERFACE_SERIES_CODE_TAKEN: 'codeTaken', INTERFACE_SERIES_PAIR_CHANGED: 'pairChanged', INTERFACE_SERIES_SIDE_CHANGED: 'sideChanged',
  INTERFACE_SERIES_SHARE_NEEDS_MIDDLEWARE: 'shareNeedsMiddleware', INTERFACE_SERIES_STEP_NEEDS_REVIEW: 'stepNeedsReview',
  INTERFACE_SERIES_MODEL_VALUE_UNKNOWN: 'modelValueUnknown',
};
const sameIds = (a: readonly string[] = [], b: readonly string[] = []) => [...a].sort().join() === [...b].sort().join();

/**
 * Creates a series of interfaces from this one, in one dialog: choose the side kept and the
 * applications of the other side (one row each), compose each row, then check its preview and
 * confirm it once. The idempotency key is drawn when the dialog opens and sent with every attempt.
 */
export default function InterfaceSeriesDialog({ interfaceId, onClose, onApplied }: InterfaceSeriesDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.series';
  const [idempotencyKey] = React.useState(newIdempotencyKey);
  const [side, setSide] = React.useState<SeriesSide | null>(null);
  const [share, setShare] = React.useState(false);
  const [rows, setRows] = React.useState<RowDraft[]>([]);
  const [tooManyRows, setTooManyRows] = React.useState(false);
  const [result, setResult] = React.useState<InterfaceSeriesResult | null>(null);
  const change = useInterfaceChange<InterfaceSeriesCommand>((done) => { setResult(done); onApplied(); }, { idempotencyKey });
  const errorOf = (error: unknown) => getApiErrorMessage(error, t, t('messages.loadInterfaceFailed'));

  const model = useQuery({
    queryKey: ['interface-instances', interfaceId],
    queryFn: async ({ signal }) => (await api.get<InterfaceInstancesRead>(`/interfaces/${interfaceId}`, { params: { include: 'instances,legs' }, signal })).data,
  });
  const applications = useQuery({
    queryKey: ['applications', 'multi-select'],
    queryFn: async () => (await api.get<{ items: Application[] }>('/applications', { params: { limit: 500, sort: 'name:ASC' } })).data.items || [],
  });
  const keptApplication = model.data && side ? model.data[side === 'targets' ? 'source_application_id' : 'target_application_id'] : null;
  // The interfaces of the kept application, once: each row finds those of its pair among them.
  const existing = useQuery({
    queryKey: ['interfaces', 'by-application', keptApplication],
    enabled: !!keptApplication,
    queryFn: async () => (await api.get<{ items: InterfaceOfApplication[] }>(`/interfaces/by-application/${keptApplication}`)).data.items,
  });
  const proposals = React.useMemo(() => new Map((model.data && side ? seriesProposals(model.data, side) : [])
    .map((proposal) => [proposal.instance.id, proposal])), [model.data, side]);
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
    if (!existing.data || !data) return { error: null };
    const [source, target] = side === 'targets' ? [keptApplication, row.applicationId] : [row.applicationId, keptApplication];
    const found = existing.data.filter((item, k, all) => all.findIndex((other) => other.id === item.id) === k && item.id !== data.id
      && item.source_application_id === source && item.target_application_id === target
      && sameIds(item.middleware_application_ids, data.middleware_application_ids));
    return { data: found, error: null };
  };
  // Without an interface of the same route, the row's interface is a new one.
  const effective = rows.map((row) => ({ ...row, target: row.target ?? (candidatesOf(row).data?.length === 0 ? 'new' : null) }));

  const choose = (chosen: Application[]) => {
    setTooManyRows(chosen.length > MAX_ROWS);
    if (chosen.length > MAX_ROWS) return;
    setRows(chosen.map((app) => rows.find((row) => row.applicationId === app.id) ?? {
      applicationId: app.id, target: null, code: '',
      name: t(`${base}.pair`, side === 'targets' ? { source: keptName, target: app.name } : { source: app.name, target: keptName }),
      instances: [...proposals.keys()].map((modelInstanceId) => ({ modelInstanceId, deploymentId: null, showAll: false })),
    }));
  };
  const instanceCount = rows.reduce((sum, row) => sum + row.instances.length, 0);
  const ready = !!data && !!side && rows.length > 0 && instanceCount <= MAX_INSTANCES && effective.every((row) => row.target !== null
    && (row.target !== 'new' || !!row.name.trim()) && row.instances.length <= MAX_ROW_INSTANCES && row.instances.every((draft) => draft.deploymentId));
  const check = () => { if (ready) change.requestPreview(seriesCommand(data!, side!, share, effective, proposals)); };

  const blockerText = (blocker: InterfaceChangeBlocker) => (BLOCKERS[blocker.code]
    ? t(`${base}.blockers.${BLOCKERS[blocker.code]}`, { code: String(blocker.params.code ?? '') })
    : getApiErrorMessage({ response: { status: 400, data: blocker } }, t, blocker.message));
  const interfaceName = (row: (typeof effective)[number]) => {
    if (row.target === 'new') return row.name.trim();
    const found = candidatesOf(row).data?.find((item) => item.id === row.target);
    return found ? t(`${base}.interfaceLabel`, { reference: found.interface_reference ?? '', name: found.name }) : '';
  };
  const rowNames: SeriesRowNames[] = effective.map((row) => ({ ...pairOf(row), interface: interfaceName(row) }));
  const first = proposals.values().next().value;
  const relay = (first && (first.kept.leg_type === 'extract' ? first.kept.target_application_name : first.kept.source_application_name)) || '';

  const preview = change.preview;
  const created = preview?.rows.filter((row) => row.interface.created).length ?? 0;
  const phase = result ? 'done' : change.open ? 'check' : 'compose';
  const close = () => { if (!change.applying) onClose(); };

  const compose = (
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
          options={applications.data ?? []} value={rows.flatMap((row) => (names.has(row.applicationId) ? [{ id: row.applicationId, name: names.get(row.applicationId)! }] : []))}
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
            candidates={candidatesOf(row)} proposals={proposals} modelInstances={data.instances}
            deployments={{ data: read?.data, error: read?.isError ? errorOf(read.error) : null }}
            onChange={(next) => setRows(rows.map((item, k) => (k === index ? next : item)))}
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
      {change.changed && <Typography role="status" sx={textSx}>{t('components.interfaceChanges.changed')}</Typography>}
      {change.error && <Typography role="alert" sx={errorSx}>{change.error}</Typography>}
      {change.blockers.some((blocker) => blocker.params.row == null) && (
        <Box component="ul" role="alert" sx={{ m: 0, pl: 2.5, ...errorSx }}>
          {change.blockers.filter((blocker) => blocker.params.row == null).map((blocker, n) => <li key={n}>{blockerText(blocker)}</li>)}
        </Box>
      )}
      {preview && data && <SeriesPreview preview={preview} rows={rowNames} relay={relay} modelInstances={data.instances} blockerText={blockerText} />}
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
                ? t(`${base}.interfaceLabel`, { reference: row.interface.interface_reference ?? '', name: rowNames[row.row]?.interface ?? '' })
                : rowNames[row.row]?.interface}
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
      showSave={phase !== 'done'}
      cancelLabel={phase === 'done' ? t('common:buttons.close') : undefined}
      secondaryActions={phase === 'check' && (
        <Button variant="action" disabled={change.applying} onClick={change.close}>{t('common:buttons.back')}</Button>
      )}
      onSave={() => { if (phase === 'check') void change.confirm(); else check(); }}
      saveLabel={phase === 'check' ? (created > 0 ? t(`${base}.confirm`, { count: created }) : t(`${base}.confirmCompletion`)) : t(`${base}.check`)}
      saveDisabled={phase === 'check' ? !preview || change.blockers.length > 0 : !ready}
      saveLoading={phase === 'check' && (change.loading || change.applying)}
    >
      {phase === 'compose' ? compose : phase === 'check' ? checkView : doneView}
    </KanapDialog>
  );
}
