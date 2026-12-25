import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, IconButton, MenuItem, Select, Stack, TextField } from '@mui/material';
import Add from '@mui/icons-material/Add';
import ArrowForward from '@mui/icons-material/ArrowForward';
import LinkOff from '@mui/icons-material/LinkOff';
import { useTranslation } from 'react-i18next';
import type { JobFields, JobRole } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow, SaveStatus } from '../../../../components/design';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { drawerMenuItemSx } from '../../../../theme/formSx';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { DEFAULT_AUTH_OPTIONS } from '../../../../utils/interfaceBindingLabels';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { editor } from '../interface-flow/flow';
import { useLiveSave, type Outcome } from '../interface-flow/useLiveSave';
import { runnerFields } from './jobWrites';
import { placeOf, placesOf } from './labels';
import { binding, connected, form, servedBy } from './model';
import RunnerSelect from './RunnerSelect';
import { Choice } from './TreatmentFields';
import type { DiagramData, Edit, Job, Place } from './types';

const flow = 'it:workspace.interface.flow.';
const ROLES: JobRole[] = ['extract', 'transform', 'load'];
type Text = 'name' | 'trigger_details' | 'monitoring_url' | 'source_addresses' | 'target_addresses' | 'notes';
type Code = 'trigger_type' | 'integration_pattern' | 'data_format' | 'authentication_mode';

/**
 * A job, for all the interfaces that use it: its name, its place and its settings, each saved as it is changed.
 * Then the messages of the open interface that it handles, linked by hand.
 */
export default function JobDialog({ data, job, readOnly, onWrite, onClose, onMapping }: {
  data: DiagramData; job: Job; readOnly: boolean;
  onWrite: (change: Edit) => Promise<Outcome>;
  onClose: () => void;
  onMapping?: (messageId: string) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { byField, labelFor } = useItOpsEnumOptions();
  const [draft, setDraft] = React.useState<JobFields>({});
  const [place, setPlace] = React.useState<Place | null>();
  const set = (fields: JobFields) => setDraft((was) => ({ ...was, ...fields }));
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const valueOf = (key: Text | Code) => text(key in draft ? draft[key] : job[key]);
  const roles = draft.roles ?? job.roles;

  // The name and the place go together, after the rest: refused, they hold back nothing else.
  const tidy = (key: string) => (key.endsWith('_addresses') ? [...new Set(valueOf(key as Text).split('\n').map((line) => line.trim()).filter(Boolean))].join('\n') : valueOf(key as Text).trim());
  const settings: JobFields = Object.fromEntries((Object.keys(draft) as Array<Text | Code | 'roles'>).filter((key) => key !== ('name' as string)).flatMap((key): Array<[string, unknown]> => (key === 'roles'
    ? (roles.join() === ROLES.filter((role) => job.roles.includes(role)).join() ? [] : [[key, roles]]) : tidy(key) === text(job[key]) ? [] : [[key, tidy(key) || null]])));
  const identity: JobFields = {
    ...(draft.name?.trim() && draft.name.trim() !== job.name && { name: draft.name.trim() }),
    ...(place !== undefined && place?.id !== placeOf(t, job)?.id && runnerFields(place)),
  };
  const fields = Object.keys(settings).length ? settings : identity;
  const live = useLiveSave<{ fields: JobFields }>({
    command: !readOnly && Object.keys(fields).length ? { fields } : null,
    send: async ({ fields: sent }) => {
      const before = draft;
      const outcome = await onWrite({ operation: 'edit_job', job_id: job.id, change: { action: 'update', fields: sent } });
      // Written, or given up: the window shows what the server holds, but for what was changed meanwhile.
      if (outcome === 'saved') setDraft((now) => Object.fromEntries(Object.entries(now).filter(([key, value]) => !(key in sent) || value !== before[key as keyof JobFields])));
      return outcome;
    },
    onClose,
  });

  const [linking, setLinking] = React.useState(false);
  const [refused, refuse] = React.useState('');
  const connect = (action: 'link' | 'unlink', message_id: string) => void live.after(async () => {
    refuse('');
    const outcome = await onWrite({ operation: 'edit_job', job_id: job.id, change: { action, message_id } });
    if (typeof outcome === 'object') refuse(outcome.error);
    else setLinking(false);
  });
  const messages = data.messages?.items ?? [];
  const linked = messages.filter((message) => job.message_ids.includes(message.id));
  const free = messages.filter((message) => !job.message_ids.includes(message.id));
  const here = job.used_by.find((use) => use.id === data.id);

  const input = (key: Text, label: string, options: { placeholder?: string; lines?: number } = {}) => (
    <PropertyRow label={label}>
      <TextField variant="standard" fullWidth value={valueOf(key)} disabled={readOnly} multiline={!!options.lines} minRows={options.lines}
        placeholder={readOnly ? undefined : options.placeholder} inputProps={{ 'aria-label': label }} onChange={(event) => set({ [key]: event.target.value })}
        // A job keeps a name: a field left empty shows it again.
        onBlur={key === 'name' ? () => { if (!valueOf('name').trim()) set({ name: job.name }); } : undefined} />
    </PropertyRow>
  );
  const select = (key: Code, label: string, options: Parameters<typeof offeredCatalogOptions>[0], unset: string) => (
    <Choice label={label} value={valueOf(key)} empty={unset} disabled={readOnly} onChange={(value) => set({ [key]: value })}
      options={offeredCatalogOptions(options, job[key] ?? '').map((option) => ({ id: option.code, name: catalogOptionLabel(option, t) }))} />
  );
  const unset = t('common:selects.notSet');
  const auths = byField.interfaceAuthMode?.length ? byField.interfaceAuthMode
    : DEFAULT_AUTH_OPTIONS.map((mode) => ({ code: mode.code, label: t(`${binding}auth.${mode.labelKey}`) }));
  const pair = (left: React.ReactNode, right: React.ReactNode) => (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>{left}{right}</Stack>
  );
  // The deployments of its flows; for a step of the middleware, all those it exchanges with.
  const around = [...new Set(data.instances.flatMap((row) => row.usages.filter((u) => u.job_ids?.includes(job.id)).flatMap((u) => [
    ...(u.leg_type === 'transform' ? connected(row, servedBy(row, u.id)) : []), u.source_deployment?.id ?? '', u.target_deployment?.id ?? ''])))].filter(Boolean);
  const error = live.error || refused;
  return (
    <KanapDialog open title={job.name} subtitle={t(form + 'usedBy', { names: job.used_by.map((use) => use.interface_reference || use.name).join(', ') })}
      onClose={live.close} onSave={() => undefined} showSave={false} cancelLabel={t('common:buttons.close')}
      footerLeft={!readOnly && <Stack alignItems="flex-end"><SaveStatus status={live.status} /></Stack>}
      notice={error && <Alert severity="error" action={live.error && <Button size="small" variant="text" onClick={live.retry}>{t('common:buttons.retry')}</Button>}>{error}</Alert>}>
      <Stack spacing={1.5} sx={{ fontSize: 13 }} {...live.fields}>
        {pair(input('name', t(form + 'job')),
          <RunnerSelect value={place !== undefined ? place : placeOf(t, job)} environment="" disabled={readOnly} withheld={!!job.runner_withheld}
            own={placesOf(t, data, around)} onChange={setPlace} />)}
        <PropertyRow label={t(form + 'roles')}>
          <Stack direction="row" flexWrap="wrap" columnGap={2} role="group" aria-label={t(form + 'roles')}>
            {ROLES.map((role) => (
              <FormControlLabel key={role} label={legTypeLabel(t, role)} disabled={readOnly}
                sx={{ ml: '-7px', mr: 0, '& .MuiCheckbox-root': { p: '5px' }, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
                control={<Checkbox size="small" checked={roles.includes(role)}
                  onChange={(_, on) => set({ roles: ROLES.filter((one) => (one === role ? on : roles.includes(one))) })} />} />
            ))}
          </Stack>
        </PropertyRow>
        {pair(select('trigger_type', t(flow + 'triggerType'), byField.interfaceTriggerType ?? [], unset),
          input('trigger_details', t(binding + 'triggerDetails'), { placeholder: t(binding + 'triggerDetailsPlaceholder'), lines: 1 }))}
        {pair(select('integration_pattern', t(flow + 'pattern'), byField.interfacePattern ?? [], unset),
          select('data_format', t(form + 'format'), byField.interfaceFormat ?? [], unset))}
        {pair(select('authentication_mode', t(binding + 'authMode'), job.authentication_mode && !auths.some((mode) => mode.code === job.authentication_mode)
          ? [...auths, { code: job.authentication_mode, label: labelFor('interfaceAuthMode', job.authentication_mode) || job.authentication_mode }] : auths, t(binding + 'notSpecified')),
        input('monitoring_url', t(binding + 'monitoringUrl'), { placeholder: t(binding + 'monitoringUrlPlaceholder') }))}
        {input('source_addresses', t(form + 'sourceAddresses'), { placeholder: t(binding + 'endpointPlaceholder'), lines: 1 })}
        {input('target_addresses', t(form + 'targetAddresses'), { placeholder: t(binding + 'endpointPlaceholder'), lines: 1 })}
        {input('notes', t(binding + 'notes'), { lines: 2 })}
        {data.messages && <Stack spacing={0.75}>
          <Box sx={{ fontWeight: 500 }}>{t(form + 'messagesIn', { name: here?.interface_reference || data.name || here?.name })}</Box>
          {!linked.length && <Box sx={{ color: 'kanap.text.secondary' }}>{t(form + 'noMessage')}</Box>}
          {linked.map((message) => (
            <Stack key={message.id} direction="row" alignItems="center" flexWrap="wrap" gap={0.5}>
              <Box sx={{ flex: '1 1 124px', overflowWrap: 'anywhere' }}>{message.name}</Box>
              {onMapping && <Button variant="action" endIcon={<ArrowForward />} aria-label={t(editor + 'viewMapping') + ' · ' + message.name}
                onClick={() => live.leave(() => { onClose(); onMapping(message.id); })}>{t(editor + 'viewMapping')}</Button>}
              {!readOnly && <TextTooltip asChild title={t(editor + 'unlink')}>
                <IconButton size="small" aria-label={t(editor + 'unlink') + ' · ' + message.name} onClick={() => connect('unlink', message.id)}><LinkOff fontSize="small" /></IconButton>
              </TextTooltip>}
            </Stack>
          ))}
          {!readOnly && free.length > 0 && (linking ? (
            <Select variant="standard" fullWidth displayEmpty autoFocus defaultOpen value="" SelectDisplayProps={{ 'aria-label': t(editor + 'message') }}
              onClose={() => setLinking(false)} onChange={(event) => connect('link', String(event.target.value))}>
              <MenuItem sx={drawerMenuItemSx} disabled value="">{t(editor + 'selectMessage')}</MenuItem>
              {free.map((message) => <MenuItem sx={drawerMenuItemSx} key={message.id} value={message.id}>{message.name}</MenuItem>)}
            </Select>
          ) : <Box><Button variant="action" startIcon={<Add />} onClick={() => setLinking(true)}>{t(editor + 'linkMessage')}</Button></Box>)}
        </Stack>}
      </Stack>
    </KanapDialog>
  );
}
