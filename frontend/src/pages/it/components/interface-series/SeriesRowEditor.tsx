import React from 'react';
import { Box, Button, IconButton, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { deploymentText, instanceLabel, usageText } from '../interface-instances/labels';
import type { InterfaceInstanceRow, UsageDeployment } from '../interface-instances/types';
import { MAX_ROW_INSTANCES, indistinctEnvironments, type InstanceDraft, type Proposal, type RowDraft, type SeriesSide } from './seriesDraft';
import { drawerMenuItemSx } from '../../../../theme/formSx';

/** An interface of the same route between the row's two applications, as the list of interfaces names it. */
export type SeriesCandidate = { id: string; interface_reference: string | null; name: string };
/** A read in the row: its data once loaded, or the reason it failed. */
export type SeriesRead<T> = { data?: T; error: string | null };

export type SeriesRowEditorProps = {
  row: RowDraft;
  side: SeriesSide;
  /** The row's own application and the model's on the kept side. */
  application: string;
  kept: string;
  candidates: SeriesRead<SeriesCandidate[]>;
  deployments: SeriesRead<UsageDeployment[]>;
  proposals: Map<string, Proposal>;
  modelInstances: InterfaceInstanceRow[];
  /** The model's instances not repeated (their path is incomplete), by name. */
  unproposed: string[];
  /** An interface to complete: its name, and the model's instances it already has (same environment and name). */
  completed: { name: string; present: SeriesRead<Set<string>> } | null;
  onChange: (row: RowDraft) => void;
  onRemove: () => void;
};

const textSx = { fontSize: 13 } as const;
const quietSx = { ...textSx, color: 'kanap.text.tertiary' } as const;
const errorSx = { ...textSx, color: 'kanap.danger' } as const;

/**
 * One row of a series: the interface to create (its name, an optional business code) or the one to
 * complete, chosen explicitly when one exists; then the instances it repeats from the model, each
 * with its deployment of the row's application, taken in the instance's environment first. Nothing
 * is chosen for the person.
 */
export default function SeriesRowEditor({
  row, side, application, kept, candidates, deployments, proposals, modelInstances, unproposed, completed, onChange, onRemove,
}: SeriesRowEditorProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.series';
  const pair = side === 'targets' ? { source: kept, target: application } : { source: application, target: kept };
  const setInstance = (id: string, next: InstanceDraft | null) => onChange({
    ...row, instances: row.instances.flatMap((draft) => (draft.modelInstanceId !== id ? [draft] : next ? [next] : [])),
  });
  const present = completed?.present.data;
  const sent = row.instances.filter((draft) => !present?.has(draft.modelInstanceId));
  const labelOf = (id: string) => { const proposal = proposals.get(id); return proposal ? instanceLabel(t, proposal.instance, modelInstances) : ''; };
  const presentLabels = row.instances.filter((draft) => present?.has(draft.modelInstanceId)).map((draft) => labelOf(draft.modelInstanceId));
  const indistinct = indistinctEnvironments(sent, proposals);

  const choice = candidates.data && (candidates.data.length > 0 || !row.target) && (
    <Select variant="standard" fullWidth displayEmpty value={row.target ?? ''} inputProps={{ 'aria-label': t(`${base}.interfaceChoice`, pair) }}
      onChange={(event) => onChange({ ...row, target: String(event.target.value) || null })}>
      <MenuItem sx={drawerMenuItemSx} value="" disabled>{t(`${base}.chooseInterface`)}</MenuItem>
      <MenuItem sx={drawerMenuItemSx} value="new">{t(`${base}.newInterface`)}</MenuItem>
      {candidates.data.map((item) => (
        <MenuItem sx={drawerMenuItemSx} key={item.id} value={item.id}>{t(`${base}.interfaceLabel`, { reference: item.interface_reference ?? '', name: item.name })}</MenuItem>
      ))}
    </Select>
  );

  const instance = (draft: InstanceDraft) => {
    const proposal = proposals.get(draft.modelInstanceId);
    if (!proposal) return null;
    const { environment } = proposal.instance;
    const label = instanceLabel(t, proposal.instance, modelInstances);
    // The kept side as the model has it: its binding through a middleware, its own deployment on a direct route.
    const { kept: usage } = proposal;
    const keptText = usage.leg_type !== 'direct' ? usageText(t, usage) : side === 'targets'
      ? deploymentText(t, usage.source_application_name, usage.source_deployment) : deploymentText(t, usage.target_application_name, usage.target_deployment);
    const all = deployments.data ?? [];
    const shown = draft.showAll ? all : all.filter((item) => item.environment === environment || item.id === draft.deploymentId);
    const others = all.length > shown.length;
    return (
      <Box key={draft.modelInstanceId} sx={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 1fr) minmax(160px, 2fr) minmax(200px, 2fr) auto', gap: 1, alignItems: 'center' }}>
        <Typography sx={textSx}>{label}</Typography>
        <Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{keptText}</Typography>
        <Box>
          {deployments.error ? <Typography sx={errorSx}>{deployments.error}</Typography>
            : !deployments.data ? <Typography sx={quietSx}>{t('common:status.loading')}</Typography>
              : (
                <Stack direction="row" spacing={1} alignItems="center">
                  {shown.length > 0 ? (
                    <Select variant="standard" fullWidth displayEmpty value={draft.deploymentId ?? ''}
                      inputProps={{ 'aria-label': t(`${base}.deploymentOf`, { instance: label, application }) }}
                      onChange={(event) => setInstance(draft.modelInstanceId, { ...draft, deploymentId: String(event.target.value) || null })}>
                      <MenuItem sx={drawerMenuItemSx} value="" disabled>{t(`${base}.chooseDeployment`)}</MenuItem>
                      {shown.map((item) => <MenuItem sx={drawerMenuItemSx} key={item.id} value={item.id}>{deploymentLabelFull(t, item)}</MenuItem>)}
                    </Select>
                  ) : <Typography sx={quietSx}>{t(`${base}.noDeploymentHere`)}</Typography>}
                  {others && (
                    <Button size="small" variant="text" sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                      onClick={() => setInstance(draft.modelInstanceId, { ...draft, showAll: true })}>{t(`${base}.otherEnvironments`)}</Button>
                  )}
                </Stack>
              )}
        </Box>
        <IconButton size="small" aria-label={t(`${base}.removeInstance`, { instance: label })} onClick={() => setInstance(draft.modelInstanceId, null)}>
          <CloseIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Box>
    );
  };

  return (
    <Box sx={{ border: 1, borderColor: 'kanap.border.default', borderRadius: '8px', p: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <Typography sx={{ ...textSx, fontWeight: 500 }}>{t(`${base}.pair`, pair)}</Typography>
        <IconButton size="small" aria-label={t(`${base}.removeRow`, pair)} onClick={onRemove}><CloseIcon sx={{ fontSize: 16 }} /></IconButton>
      </Stack>
      {candidates.error ? <Typography sx={errorSx}>{candidates.error}</Typography>
        : !candidates.data ? <Typography sx={quietSx}>{t('common:status.loading')}</Typography> : choice}
      {row.target === 'new' && (
        <Stack direction="row" spacing={1}>
          <TextField variant="standard" fullWidth value={row.name} inputProps={{ 'aria-label': t(`${base}.name`, pair) }}
            error={!row.name.trim()} helperText={row.name.trim() ? undefined : t('messages.nameRequired')}
            onChange={(event) => onChange({ ...row, name: event.target.value })} />
          <TextField variant="standard" sx={{ width: 200 }} value={row.code} placeholder={t(`${base}.codePlaceholder`)}
            inputProps={{ 'aria-label': t(`${base}.code`, pair) }} onChange={(event) => onChange({ ...row, code: event.target.value })} />
        </Stack>
      )}
      {completed?.present.error && <Typography role="alert" sx={errorSx}>{completed.present.error}</Typography>}
      {completed && !completed.present.error && !present ? <Typography sx={quietSx}>{t('common:status.loading')}</Typography>
        : sent.length === 0 ? <Typography sx={quietSx}>{t(`${base}.noInstance`)}</Typography> : sent.map(instance)}
      {presentLabels.length > 0 && <Typography sx={quietSx}>{t(`${base}.alreadyPresent`, { interface: completed!.name, names: presentLabels.join(', ') })}</Typography>}
      {unproposed.length > 0 && <Typography sx={quietSx}>{t(`${base}.notProposed`, { names: unproposed.join(', ') })}</Typography>}
      {indistinct.map((environment) => (
        <Typography key={environment} role="alert" sx={errorSx}>{t(`${base}.indistinct`, { environment: environmentLabel(t, environment) })}</Typography>
      ))}
      {sent.length > MAX_ROW_INSTANCES && <Typography role="alert" sx={errorSx}>{t(`${base}.tooManyInstances`, { max: MAX_ROW_INSTANCES })}</Typography>}
    </Box>
  );
}
