import React from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField } from '@mui/material';
import Add from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { offeredCatalogOptions, catalogOptionLabel } from '../../../../utils/catalogOffered';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import LegSharingActions, { ReuseSuggestions, candidateFilters } from '../interface-sharing/LegSharingActions';
import SharedLegDialog from '../interface-sharing/SharedLegDialog';
import type { CandidateFilters } from '../interface-sharing/sharedLegs';
import type { InterfaceDetail, InterfaceLeg } from '../interface-workspace/types';
import { useEditorChanges } from '../interface-flow/useEditorChanges';
import { applyChange, editor, getFlow, legName, previewChange, type Flow, type FlowLeg } from '../interface-flow/flow';
import { stepLabel } from './labels';
import { form } from './model';
import { drawerMenuItemSx } from '../../../../theme/formSx';

export type SettingsProps = {
  detail: InterfaceDetail; canManage: boolean; onReplaceLegs: (legs: InterfaceLeg[]) => Promise<void>; onReload: () => void;
};
const labels = 'it:workspace.interface.flow.';
const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(190px,100%),1fr))', gap: 1.5 };
type Values = Pick<InterfaceLeg, 'trigger_type' | 'integration_pattern' | 'data_format' | 'job_name'>;

export default function TechnicalSettings(props: SettingsProps & { outputId?: string }) {
  const { t } = useTranslation(['it', 'common']);
  const [open, show] = React.useState(false);
  const [selected, select] = React.useState('');
  const id = props.detail.id;
  const read = useInterfaceQuery({
    queryKey: ['interface-flow', id], queryFn: () => getFlow(id), enabled: !!id && open,
  });
  const graph = read.data;
  const legs = graph?.legs.filter(l => l.leg_type !== 'transform' || stepLabel(l) ||
    graph.deliveries.some(d => d.step_leg_ids.includes(l.id))) ?? [];
  const leg = props.outputId ? legs.find(l => l.id === props.outputId) : legs.find(l => l.id === selected) ?? legs[0];
  const close = () => { show(false); select(''); };
  if (!id || (props.outputId && !props.canManage)) return null;
  return <>
    <Button variant="action" disabled={open && read.isLoading} onClick={() => show(true)}>{t(editor + (props.outputId ? 'addProcessing' : 'spec'))}</Button>
    {open && graph && leg && <SettingsDialog key={leg.id} startAdding={!!props.outputId} {...props} graph={graph} leg={leg} legs={legs}
      onSelect={select} onClose={close} onApplied={() => { close(); props.onReload(); }} />}
    {open && !leg && (read.isError || graph) && <KanapDialog open title={t(editor + 'spec')} onClose={close}
      showSave={false} onSave={() => undefined} cancelLabel={t('common:buttons.close')}>
      {read.isError ? <Alert severity="error">{getApiErrorMessage(read.error, t, t('it:messages.loadInterfaceFailed'))}</Alert>
        : t(labels + 'noLegs')}
    </KanapDialog>}
  </>;
}

function SettingsDialog({ startAdding, graph, leg, legs, detail, canManage, onReplaceLegs, onSelect, onApplied, onClose }: SettingsProps & {
  startAdding: boolean; graph: Flow; leg: FlowLeg; legs: FlowLeg[]; onSelect: (id: string) => void; onApplied: () => void; onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const [adding, add] = React.useState(startAdding);
  const [busy, setBusy] = React.useState(false);
  const [error, fail] = React.useState('');
  const [shared, showShared] = React.useState(false);
  const [reuse, setReuse] = React.useState<CandidateFilters | null>(null);
  const [draft, update] = React.useState<Partial<Values>>({});
  const local = adding || (leg.leg_type === 'transform' && leg.from_relay_id === leg.to_relay_id);
  const editable = canManage && !leg.shared_leg_id && (graph.complex_edits || graph.singlePath);
  const pending = Object.entries(draft).some(([k,v]) => v !== (adding ? null : leg[k as keyof Values]));
  const leave = useEditorChanges(pending, busy);
  const filters = canManage && graph.singlePath ? candidateFilters(leg, detail) : null;
  const catalogs = {
    trigger_type: [byField.interfaceTriggerType, 'triggerType'], integration_pattern: [byField.interfacePattern, 'pattern'],
    data_format: [byField.interfaceFormat, 'format'],
  } as const;
  const keys = Object.keys(catalogs) as (keyof typeof catalogs)[];
  const spec = adding ? draft : { ...leg, ...draft };
  const save = async () => {
    if (!editable || busy || !pending) return;
    setBusy(true);
    fail('');
    try {
      if (graph.complex_edits) {
        const relay = leg.from_relay_id ?? leg.middleware_application_id ?? (graph.middleware.length === 1 ? graph.middleware[0].id : null);
        const command = adding ? {
          operation: 'edit_flow', interface_id: detail.id, leg_id: null, leg_type: 'transform', output_id: leg.id,
          flow_label: null, source_application_id: null, target_application_id: null,
          from_relay_id: relay, to_relay_id: relay, input_ids: [], ...draft,
        } : { operation: 'edit_flow', interface_id: detail.id, leg_id: leg.id, settings: draft };
        const { fingerprint } = await previewChange(command);
        await applyChange(command, fingerprint);
      } else {
        await onReplaceLegs(graph.legs.map(l => l.id === leg.id ? { ...l, ...draft } : l));
      }
      onApplied();
    } catch (e) {
      fail(getApiErrorMessage(e, t, t('it:messages.saveInterfaceFailed')));
    } finally { setBusy(false); }
  };
  const name = (l: FlowLeg) => {
    if (l.leg_type === 'direct') return [l.source_name, legName(t, l)].filter(Boolean).join(' → ');
    if (l.leg_type === 'transform') return [t(form + 'processing'), stepLabel(l)].filter(Boolean).join(' · ');
    return t(editor + (l.leg_type === 'load' ? 'output' : 'input')) + ' · ' + legName(t, l);
  };
  return <>
    <KanapDialog open title={t(adding ? editor + 'addProcessing' : editor + 'spec')} subtitle={t(editor + (adding ? 'processingScope' : 'allInstances'))}
      showSave={editable} onSave={save} saveLoading={busy} closeDisabled={busy}
      onClose={async () => { if (await leave()) onClose(); }}
      saveDisabled={!pending || (adding && (!spec.trigger_type || !spec.job_name?.trim()))}>
      <Stack spacing={1.5}>
        {error && <Alert severity="error">{error}</Alert>}
        {legs.length === 1 || adding ? <Box>{name(leg)}</Box> : <PropertyRow label={t(labels + 'leg')}>
          <TextField select fullWidth variant="standard" value={leg.id} disabled={busy}
            SelectProps={{ inputProps: { 'aria-label': t(labels + 'leg') } }}
            onChange={async e => { const id = e.target.value; if (await leave()) onSelect(id); }}>
            {legs.map(l => <MenuItem sx={drawerMenuItemSx} key={l.id} value={l.id}>{name(l)}</MenuItem>)}
          </TextField>
        </PropertyRow>}
        {leg.shared_leg_id && <Button onClick={() => showShared(true)}>{t(editor + 'shared')} · {leg.shared_leg_name}</Button>}
        <Box sx={columns}>
          {keys.filter(k => !local || k === 'trigger_type').map(k => <PropertyRow key={k} label={t(labels + catalogs[k][1])} required={adding}>
            <TextField select fullWidth variant="standard" value={spec[k] ?? ''} disabled={!editable || busy}
              SelectProps={{ inputProps: { 'aria-label': t(labels + catalogs[k][1]) } }}
              onChange={e => update({ ...draft, [k]: e.target.value })}>
              {offeredCatalogOptions(catalogs[k][0], graph.legs.map(l => l[k])).map(o =>
                <MenuItem sx={drawerMenuItemSx} key={o.code} value={o.code}>{catalogOptionLabel(o, t)}</MenuItem>)}
            </TextField>
          </PropertyRow>)}
          <PropertyRow label={t(editor + 'suggestedJob')} required={adding}>
            <TextField variant="standard" fullWidth disabled={!editable || busy} value={spec.job_name || ''}
              inputProps={{ 'aria-label': t(editor + 'suggestedJob') }} onChange={e => update({ ...draft, job_name: e.target.value || null })} />
          </PropertyRow>
        </Box>
        {!adding && !pending && canManage && <Stack direction="row" alignItems="center">
          {graph.singlePath && <>
            {filters && <ReuseSuggestions filters={filters} onOpen={setReuse} />}
            <LegSharingActions leg={leg} intf={detail} middlewareName={id => graph.middleware.find(o => o.id === id)?.name}
              reuse={reuse} onReuseClose={() => setReuse(null)} onApplied={onApplied} />
          </>}
          {editable && graph.complex_edits && leg.leg_type === 'load' &&
            <Button startIcon={<Add />} onClick={() => { update({}); add(true); }}>{t(editor + 'addProcessing')}</Button>}
        </Stack>}
      </Stack>
    </KanapDialog>
    {shared && leg.shared_leg_id && <SharedLegDialog id={leg.shared_leg_id} onClose={() => showShared(false)} onDeleted={onApplied} />}
  </>;
}
