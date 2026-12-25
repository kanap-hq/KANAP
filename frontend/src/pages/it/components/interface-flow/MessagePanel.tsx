import React from 'react';
import { Alert, Box, Button, IconButton, MenuItem, Stack, TextField } from '@mui/material';
import Add from '@mui/icons-material/Add';
import ArrowForward from '@mui/icons-material/ArrowForward';
import LinkOff from '@mui/icons-material/LinkOff';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { applyChange, editor, exchangeName, legName, messageSelection, previewChange, type Flow, type FlowLeg, type Messages } from './flow';
import { useEditorChanges } from './useEditorChanges';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type Message = Messages['items'][number];
type Route = { output_leg_id: string; interface_instance_id: string | null };
type Action = 'create' | 'rename' | 'link' | 'unlink' | 'inherit' | 'delete';
type Edit = { action: Action; message?: Message };
type DialogProps = Edit & {
  interfaceId: string; catalog: Messages; route?: Route; graph?: Flow;
  onClose: () => void; onApplied: (id: string) => void; after?: After;
};
/** Runs a write once the one on its way in the same window has ended. */
export type After = <T>(task: () => Promise<T>) => Promise<T>;

export function MessageDialog({ interfaceId, catalog, action, message, route, graph, onClose, onApplied, after = task => task() }: DialogProps) {
  const { t } = useTranslation(['it','common']);
  const client = useQueryClient();
  const [name, setName] = React.useState(message?.name ?? '');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const outputs = graph?.legs.filter(l => l.leg_type === 'load' || l.leg_type === 'direct') ?? [];
  // Two flows to one application are told apart by their source.
  const outputName = (output: FlowLeg) => (outputs.some(o => o.id !== output.id && legName(t, o) === legName(t, output)) ? exchangeName : legName)(t, output);
  const [target, setTarget] = React.useState(outputs.length === 1 ? outputs[0].id : '');
  const available = route ? messageSelection(catalog, route.output_leg_id, route.interface_instance_id).available : [];
  const [other, choose] = React.useState(available.length === 1 ? available[0].id : '');
  const editing = action === 'create' || action === 'rename';
  const dirty = editing && name !== (message?.name ?? '');
  const nameField = React.useRef<HTMLInputElement>(null);
  useEditorChanges(dirty, busy);
  const duplicate = editing && (name.trim() === 'Default' || catalog.items.some(m =>
    m.id !== message?.id && m.name.toLowerCase() === name.trim().toLowerCase()));
  const title = { create: 'newMessage', rename: 'renameMessage', link: 'linkMessage', unlink: 'unlinkTitle', inherit: 'inherit', delete: 'deleteTitle' }[action];
  // A message that holds rules stays: its rules go first, each with its own preview.
  const kept = action === 'delete' && !!message?.rule_count;
  const routes = new Set(catalog.links.flatMap(l => l.mapping_set_id === message?.id ? [l.output_leg_id + (l.interface_instance_id ?? '')] : [])).size;
  const destination = route ?? (action === 'create' && target ? { output_leg_id: target, interface_instance_id: null } : undefined);
  const label = action === 'create' && destination ? t(editor + 'createLink')
    : action === 'unlink' || action === 'link' ? t(editor + action)
    : action === 'delete' ? t(routes ? editor + 'deleteAnyway' : 'common:buttons.delete') : t('common:buttons.save');
  const submit = async () => {
    if (busy) return;
    const change = { action, ...(editing && { name: name.trim() }), ...(destination && { route: destination }),
      ...(action === 'link' ? { message_id: other } : message && { message_id: message.id }) };
    const command = { operation: 'edit_message', interface_id: interfaceId, change };
    setError(''); setBusy(true);
    try {
      const { data } = await after(async () => applyChange(command, (await previewChange(command)).fingerprint));
      await Promise.all(['interface-flow', 'interface-instances'].map(key =>
        client.invalidateQueries({ queryKey: [key, interfaceId] })));
      onApplied(data.message_id ?? '');
    } catch (e) {
      setError(getApiErrorMessage(e, t, t('it:workspace.interface.mapping.errors.saveFailed')));
    } finally { setBusy(false); }
  };
  return <KanapDialog open title={t(editor + title, { name: message?.name })} onSave={submit}
    subtitle={route?.interface_instance_id && action !== 'inherit' ? t(editor + 'localOnly') : undefined}
    onClose={onClose} closeDisabled={busy} saveLabel={label} saveLoading={busy} showSave={!kept}
    saveVariant={action === 'delete' ? 'action-danger' : undefined} cancelLabel={kept ? t('common:buttons.close') : undefined}
    initialFocusRef={editing ? nameField : undefined}
    saveDisabled={editing ? !name.trim() || duplicate || !dirty : action === 'link' && !other}
    notice={error && <Alert severity="error">{error}</Alert>}>
    <Stack spacing={1.5}>
      {editing && <PropertyRow label={t(editor + 'messageName')} required>
        <TextField inputRef={nameField} fullWidth variant="standard" value={name} disabled={busy} error={duplicate}
          helperText={duplicate ? t(editor + 'nameTaken') : undefined}
          inputProps={{ 'aria-label': t(editor + 'messageName'), maxLength: 160 }} onChange={e => setName(e.target.value)} />
      </PropertyRow>}
      {action === 'create' && !!outputs.length && <PropertyRow label={t(editor + 'routeOutput')}>
        <TextField select fullWidth variant="standard" value={target} disabled={busy}
          SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t(editor + 'routeOutput') } }}
          onChange={e => setTarget(e.target.value)}>
          <MenuItem sx={drawerMenuItemSx} value="">{t(editor + 'unlinked')}</MenuItem>
          {outputs.map(l => <MenuItem sx={drawerMenuItemSx} key={l.id} value={l.id}>{outputName(l)}</MenuItem>)}
        </TextField>
      </PropertyRow>}
      {action === 'link' && <PropertyRow label={t(editor + 'message')} required>
        <TextField select fullWidth variant="standard" value={other} disabled={busy}
          SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t(editor + 'message') } }}
          onChange={e => choose(e.target.value)}>
          {!other && <MenuItem sx={drawerMenuItemSx} disabled value="">{t(editor + 'selectMessage')}</MenuItem>}
          {available.map(m => <MenuItem sx={drawerMenuItemSx} value={m.id} key={m.id}>{m.name}</MenuItem>)}
        </TextField>
      </PropertyRow>}
      {action === 'unlink' && <Box>{t(editor + 'unlinkNote')}</Box>}
      {action === 'inherit' && <Box>{t(editor + 'inheritNote')}</Box>}
      {action === 'delete' && <Box>{kept ? t(editor + 'deleteHasRules', { count: message?.rule_count })
        : routes ? t(editor + 'deleteLinked', { count: routes }) : t('common:delete.cannotUndo')}</Box>}
    </Stack>
  </KanapDialog>;
}

type Props = {
  interfaceId: string; outputId: string; instanceId?: string; catalog: Messages;
  canManage: boolean; after?: After; onOpen?: (id: string) => void;
};

/** The same selection on a direct transfer, a relay or its instance. */
export default function MessagePanel({ interfaceId, outputId, instanceId, catalog, canManage, after, onOpen }: Props) {
  const { t } = useTranslation('it');
  const [draft, edit] = React.useState<Edit>();
  const { selected, available, inherited } = messageSelection(catalog, outputId, instanceId);
  const flow = messageSelection(catalog, outputId).selected.map(m => m.name);
  const close = () => edit(undefined);
  return <Stack spacing={0.75} sx={{ fontSize: 13 }}>
    <Stack direction="row" flexWrap="wrap" alignItems="baseline" gap={1}>
      <Box sx={{ fontWeight: 500 }}>{t(editor + 'messages')}</Box>
      {instanceId && <Box sx={{ color: 'kanap.text.secondary', fontSize: 12 }}>
        {t(editor + (inherited ? 'same' : 'ownList'))}
        {canManage && !inherited && <TextTooltip asChild title={flow.join('\n') || t(editor + 'emptyMessages')}>
          <Button variant="text" size="small" sx={{ ml: 0.5, minWidth: 0, py: 0, fontSize: 12 }}
            onClick={() => edit({ action: 'inherit' })}>{t(editor + 'backToFlow')}</Button>
        </TextTooltip>}
      </Box>}
    </Stack>
    {!selected.length && <Box sx={{ color: 'kanap.text.secondary' }}>{t(editor + 'emptyMessages')}</Box>}
    {selected.map(m => <Stack key={m.id} direction="row" alignItems="center" flexWrap="wrap" gap={0.5}>
      <Box sx={{ flex: '1 1 124px', overflowWrap: 'anywhere' }}>
        <Box>{m.name}</Box>
        <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
          {t('workspace.interface.mapping.ruleCount', { count: m.rule_count })}
        </Box>
      </Box>
      {onOpen && <Button variant="action" endIcon={<ArrowForward />} aria-label={t(editor + 'viewMapping') + ' · ' + m.name}
        onClick={() => onOpen(m.id)}>{t(editor + 'viewMapping')}</Button>}
      {canManage && <TextTooltip asChild title={t(editor + 'unlink')}>
        <IconButton size="small" aria-label={t(editor + 'unlink') + ' · ' + m.name}
          onClick={() => edit({ action: 'unlink', message: m })}><LinkOff fontSize="small" /></IconButton>
      </TextTooltip>}
    </Stack>)}
    {canManage && <Stack direction="row" flexWrap="wrap" gap={0.75}>
      <Button variant="action" startIcon={<Add />} onClick={() => edit({ action: 'create' })}>{t(editor + 'newMessage')}</Button>
      {!!available.length && <Button variant="action" onClick={() => edit({ action: 'link' })}>{t(editor + 'linkMessage')}</Button>}
    </Stack>}
    {draft && <MessageDialog {...draft} interfaceId={interfaceId} catalog={catalog}
      route={{ output_leg_id: outputId, interface_instance_id: instanceId ?? null }} after={after} onClose={close} onApplied={close} />}
  </Stack>;
}
