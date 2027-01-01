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
import { MappingEffects, type MappingEffect } from './MappingEffects';
import type { InterfaceBinding } from '../../../../api/endpoints/interfaces';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type Message = Messages['items'][number];
type Route = { output_leg_id: string; interface_instance_id: string | null };
type Action = 'create' | 'rename' | 'link' | 'unlink' | 'inherit' | 'delete';
type Edit = { action: Action; message?: Message };
type DialogProps = Edit & {
  interfaceId: string; catalog: Messages; route?: Route; graph?: Flow;
  bindings?: InterfaceBinding[];
  onClose: () => void; onApplied: (id: string) => void; after?: After;
};
/** What a deletion takes away, as the server read it for the confirmation. */
type Loss = {
  fingerprint: string; rule_count: number; effects: MappingEffect[];
  outputs: Array<{ leg_id: string; rule_count: number; instance_ids: string[] }>;
  groups: Array<{ id: string; title: string }>; jobs: Array<{ id: string; name: string }>;
};
/** Runs a write once the one on its way in the same window has ended. */
export type After = <T>(task: () => Promise<T>) => Promise<T>;

export function MessageDialog({ interfaceId, catalog, action, message, route, graph, bindings = [], onClose, onApplied, after = task => task() }: DialogProps) {
  const { t } = useTranslation(['it','common','errors']);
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
  // As the server: "Default" is reserved, except for a message that has it.
  const wanted = name.trim().toLowerCase();
  const duplicate = editing && (catalog.items.some(m => m.id !== message?.id && m.name.toLowerCase() === wanted)
    || (wanted === 'default' && message?.name.toLowerCase() !== wanted));
  const title = { create: 'newMessage', rename: 'renameMessage', link: 'linkMessage', unlink: 'unlinkTitle', inherit: 'inherit', delete: 'deleteTitle' }[action];
  // A deletion confirms what the server says it takes away, rules included.
  const [loss, setLoss] = React.useState<Loss>();
  const doomed = action === 'delete' ? message?.id : undefined;
  const removal = React.useMemo(() => doomed && { operation: 'edit_message', interface_id: interfaceId,
    change: { action: 'delete', message_id: doomed } }, [doomed, interfaceId]);
  const reviewLoss = React.useCallback(async () => {
    if (!removal) return;
    setLoss(undefined);
    setLoss(await previewChange<Loss>(removal));
  }, [removal]);
  const failed = React.useCallback((e: unknown) => setError(getApiErrorMessage(e, t, t('it:workspace.interface.mapping.errors.saveFailed'))), [t]);
  React.useEffect(() => { reviewLoss().catch(failed); }, [reviewLoss, failed]);
  const routes = new Set(catalog.links.flatMap(l => l.mapping_set_id === message?.id ? [l.output_leg_id + (l.interface_instance_id ?? '')] : [])).size;
  // A rule written before its fields named an output is in no output's count: the total alone is then right.
  const counted = loss?.outputs.reduce((sum, o) => sum + o.rule_count, 0) === loss?.rule_count;
  const destination = route ?? (action === 'create' && target ? { output_leg_id: target, interface_instance_id: null } : undefined);
  const label = action === 'create' && destination ? t(editor + 'createLink')
    : action === 'unlink' || action === 'link' ? t(editor + action)
    : action === 'delete' ? t(routes || loss?.rule_count || loss?.groups.length || loss?.jobs.length ? editor + 'deleteAnyway' : 'common:buttons.delete') : t('common:buttons.save');
  const submit = async () => {
    if (busy || (removal && !loss)) return;
    const change = { action, ...(editing && { name: name.trim() }), ...(destination && { route: destination }),
      ...(action === 'link' ? { message_id: other } : message && { message_id: message.id }) };
    const command = removal || { operation: 'edit_message', interface_id: interfaceId, change };
    setError(''); setBusy(true);
    try {
      const { data } = await after(async () => applyChange(command, (loss ?? await previewChange(command)).fingerprint));
      await Promise.all(['interface-flow', 'interface-instances'].map(key =>
        client.invalidateQueries({ queryKey: [key, interfaceId] })));
      onApplied(data.message_id ?? '');
    } catch (e) {
      failed(e);
      // The interface changed meanwhile: the window shows what a new confirmation would take away.
      await reviewLoss().catch(failed);
    } finally { setBusy(false); }
  };
  return <KanapDialog open title={t(editor + title, { name: message?.name })} onSave={submit}
    subtitle={route?.interface_instance_id && action !== 'inherit' ? t(editor + 'localOnly') : undefined}
    onClose={onClose} closeDisabled={busy} saveLabel={label} saveLoading={busy}
    saveVariant={action === 'delete' ? 'action-danger' : undefined}
    initialFocusRef={editing ? nameField : undefined}
    saveDisabled={editing ? !name.trim() || duplicate || !dirty : action === 'link' ? !other : action === 'delete' && !loss}
    notice={error && <Alert severity="error">{error}</Alert>}>
    <Stack spacing={1.5}>
      {editing && <PropertyRow label={t(editor + 'messageName')} required>
        <TextField inputRef={nameField} fullWidth variant="standard" value={name} disabled={busy} error={duplicate}
          helperText={duplicate ? t('errors:INTERFACE_MAPPING_SET_NAME_TAKEN', { name: name.trim() }) : undefined}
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
      {loss && !loss.rule_count && !routes && <Box>{t('common:delete.cannotUndo')}</Box>}
      {!!loss?.rule_count && <>
        <Box>{t(editor + 'deleteRules', { count: loss.rule_count })} {t('common:delete.cannotUndo')}</Box>
        {loss.outputs.filter(o => (counted && o.rule_count) || o.instance_ids.length).map(o => {
          const output = outputs.find(l => l.id === o.leg_id);
          const environments = bindings.flatMap(b => b.interface_leg_id === o.leg_id && o.instance_ids.includes(b.interface_instance_id ?? '')
            ? [environmentLabel(t, b.environment)] : []);
          return <Box key={o.leg_id}>
            <Box sx={{ fontWeight: 500 }}>{output ? outputName(output) : t(editor + 'unknown')}</Box>
            {counted && !!o.rule_count && <Box>{t('it:workspace.interface.mapping.ruleCount', { count: o.rule_count })}</Box>}
            {!!o.instance_ids.length && <Box>{t(editor + 'deleteInstances', {
              count: o.instance_ids.length, environments: [...new Set(environments)].join(', ') })}</Box>}
          </Box>;
        })}
        {graph && <MappingEffects effects={loss.effects} graph={graph} bindings={bindings} />}
      </>}
      {loss && !!routes && <Box>{t(editor + 'deleteLinked', { count: routes })}</Box>}
      {!!loss?.groups.length && <Box>{t(editor + 'deleteGroups', { names: loss.groups.map(g => g.title).join(', ') })}</Box>}
      {!!loss?.jobs.length && <Box>{t(editor + 'deleteJobs', { names: loss.jobs.map(j => j.name).join(', ') })}</Box>}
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
