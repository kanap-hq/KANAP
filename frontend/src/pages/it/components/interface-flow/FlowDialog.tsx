import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import ApplicationSelect from '../../../../components/fields/ApplicationSelect';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { offeredCatalogOptions, catalogOptionLabel } from '../../../../utils/catalogOffered';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import LegSharingActions, { ReuseSuggestions, candidateFilters } from '../interface-sharing/LegSharingActions';
import SharedLegDialog from '../interface-sharing/SharedLegDialog';
import type { CandidateFilters } from '../interface-sharing/sharedLegs';
import type { InterfaceDetail, InterfaceLeg } from '../interface-workspace/types';
import { useEditorChanges } from './useEditorChanges';
import { applyChange, editor, legName, previewChange, type Flow, type FlowLeg, type Named } from './flow';

type Props = {
  data: InterfaceDetail; graph: Flow; choices: Named[]; leg?: FlowLeg; type: FlowLeg['leg_type']; output?: string;
  canManage: boolean; onClose: () => void; onApplied: () => void;
  onRoute: (patch: Partial<InterfaceDetail>) => void; onSpec: (legs: InterfaceLeg[]) => Promise<void>;
  onStep: (output: string, leg?: FlowLeg) => void; onMapping: (rule: string) => void;
};
type Preview = { checks: string[]; adds_input: boolean; removed: string[]; links: number; rules: string[]; route_changed: boolean; fingerprint: string };
const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(190px,100%),1fr))', gap: 1.5 };
const labels = 'it:workspace.interface.flow.';

export default function FlowDialog({ data, graph, choices, leg, type, output, canManage, onClose, onApplied,
  onRoute, onSpec, onStep, onMapping }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const extended = graph.complex_edits;
  const delivery = graph.deliveries.find(d => d.output_leg_id === leg?.id);
  const extracts = graph.legs.filter(l => l.leg_type === 'extract');
  const required = graph.contributions.filter(p => p.output_leg_id === leg?.id && p.rule_ids?.length);
  const original = delivery?.input_leg_ids.filter(id => id !== leg?.id) ?? [];
  const initialInputs = !leg && extracts.length === 1 ? [extracts[0].id] : original;
  const [inputs, setInputs] = React.useState(initialInputs);
  const [confirmed, confirm] = React.useState(delivery?.sources_confirmed ?? false);
  const adding = !leg && type !== 'transform';
  const initialKind = adding && !extracts.length ? 'direct' : type;
  const [kind, setKind] = React.useState(initialKind);
  const direct = kind === 'direct';
  const singleInput = extracts.find(l => l.id === original[0]);
  const [source, setSource] = React.useState(leg?.source_application_id ?? singleInput?.source_application_id ?? null);
  const [target, setTarget] = React.useState(leg?.target_application_id ?? null);
  const [label, setLabel] = React.useState(leg?.flow_label || '');
  const [via, setVia] = React.useState(graph.middleware);
  const relayOptions = [...choices, ...graph.middleware.filter(m => !choices.some(c => c.id === m.id))];
  const fixedRelay = leg?.from_relay_id ?? leg?.to_relay_id ?? leg?.middleware_application_id;
  const openRelay = !!leg && (type === 'extract' || type === 'load') && !fixedRelay;
  const byInstance = openRelay && graph.middleware.length > 1;
  const initialRelay = fixedRelay ?? (graph.middleware.length === 1 && (!leg || type !== 'transform') ? graph.middleware[0].id : '');
  const [relay, setRelay] = React.useState(initialRelay);
  const relayRequired = extended && (kind === 'extract' || kind === 'load') && !byInstance;
  // Pinning an implicit relay counts as a route change and retires its instance settings.
  const selectedRelay = openRelay && relay === initialRelay ? null : relay || null;
  const [showShared, setShared] = React.useState(false);
  const [reuse, setReuse] = React.useState<CandidateFilters | null>(null);
  const filters = leg && graph.singlePath && canManage ? candidateFilters(leg, data) : null;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [preview, showPreview] = React.useState<Preview>();
  const catalogs = {
    trigger_type: [byField.interfaceTriggerType, 'triggerType'], integration_pattern: [byField.interfacePattern, 'pattern'],
    data_format: [byField.interfaceFormat, 'format'],
  } as const;
  const keys = Object.keys(catalogs) as (keyof typeof catalogs)[];
  const initial = {
    trigger_type: leg?.trigger_type ?? byField.interfaceTriggerType?.find(o => !o.deprecated)?.code ?? '',
    integration_pattern: leg?.integration_pattern ?? byField.interfacePattern?.find(o => !o.deprecated)?.code ?? '',
    data_format: leg?.data_format ?? byField.interfaceFormat?.find(o => !o.deprecated)?.code ?? '',
    job_name: leg?.job_name || null,
  };
  const [draft, update] = React.useState<Partial<typeof initial>>({});
  const spec = { ...initial, ...draft };
  const sourceShown = kind === 'extract' || direct;
  const targetShown = kind === 'load' || direct;
  const canEdit = canManage && !leg?.shared_leg_id && (extended || graph.singlePath);
  const legacyChange = !extended && (kind !== type || (sourceShown && source !== leg?.source_application_id)
    || (targetShown && target !== leg?.target_application_id) || via.map(m => m.id).join() !== graph.middleware.map(m => m.id).join());
  const specDirty = Object.entries(draft).some(([k,v]) => v !== initial[k as keyof typeof initial]);
  const pending = specDirty || legacyChange || kind !== initialKind || label !== (leg?.flow_label || '') || relay !== initialRelay
    || inputs.join() !== initialInputs.join() || confirmed !== (delivery?.sources_confirmed ?? false)
    || (sourceShown && source !== (leg?.source_application_id ?? null))
    || (targetShown && target !== (leg?.target_application_id ?? null));
  const leave = useEditorChanges(pending, busy);
  const command = {
    operation: 'edit_flow', interface_id: data.id, leg_id: leg?.id ?? null, leg_type: kind,
    ...spec, flow_label: label || null, source_application_id: sourceShown ? source : null,
    target_application_id: targetShown ? target : null,
    from_relay_id: kind === 'load' ? selectedRelay : kind === 'transform' ? leg?.from_relay_id ?? (relay || null) : null,
    to_relay_id: kind === 'extract' ? selectedRelay : kind === 'transform' ? leg?.to_relay_id ?? (relay || null) : null,
    input_ids: kind === 'load' ? inputs : [], sources_confirmed: confirmed || (inputs.length > 0 && inputs.length === extracts.length),
    output_id: leg ? undefined : output,
  };
  const save = async () => {
    if (busy || !canEdit) return;
    setBusy(true);
    setError('');
    try {
      if (!extended) {
        if (legacyChange) {
          onRoute({
            ...(sourceShown ? { source_application_id: source! } : {}), ...(targetShown ? { target_application_id: target! } : {}),
            integration_route_type: direct ? 'direct' : 'via_middleware', middleware_application_ids: direct ? [] : via.map(m => m.id),
          });
          return;
        }
        await onSpec(graph.legs.map(l => l.id === leg?.id ? { ...l, ...spec } : l));
      } else {
        const check = preview || await previewChange<Preview>(command);
        if (!preview && (check.route_changed || check.checks.length || check.removed.length || check.rules.length)) {
          showPreview(check);
          return;
        }
        await applyChange(command, check.fingerprint);
      }
      onApplied();
    } catch (e) {
      showPreview(undefined);
      setError(getApiErrorMessage(e, t, t('it:messages.saveInterfaceFailed')));
    } finally { setBusy(false); }
  };
  const pick = (side: 'source' | 'target', value: string | null, onChange: (id: string | null) => void) => {
    const name = t('it:workspace.interface.fields.' + side + 'Application');
    return <PropertyRow label={name} required>
      <ApplicationSelect value={value} onChange={onChange} hideLabel label={name}
        disabled={!canEdit || (!extended && specDirty) || (extended && type === 'load' && direct && !!singleInput)} />
    </PropertyRow>;
  };
  const heading = leg ? legName(t, leg) : type === 'transform' ? legTypeLabel(t, type) : t(editor + (type === 'extract' ? 'input' : 'output'));
  return <>
    <KanapDialog open title={preview ? t(editor + 'review') : heading}
      showSave={canEdit} onSave={save} saveLoading={busy} closeDisabled={busy}
      onClose={preview ? () => showPreview(undefined) : async () => { if (await leave()) onClose(); }}
      saveDisabled={!pending || (sourceShown && !source) || (targetShown && !target) || (relayRequired && !relay)
        || (extended && !leg && keys.some(k => !spec[k]))}
      saveLabel={preview ? t('it:workspace.interface.mapping.apply') : t('common:buttons.save')}>
      {preview ? <Stack spacing={1}>
        <Box>{heading} → {direct ? t('it:enums.routeType.direct') : relay
          ? t(editor + 'via', { name: relayOptions.find(o => o.id === relay)?.name })
          : t('it:enums.routeType.viaMiddleware')}</Box>
        {preview.adds_input && <Box>{t(editor + 'addInput')}</Box>}
        {!!preview.checks.length && <Box>{t(editor + 'checkInputs')} · {preview.checks.map(id => legName(t, graph.legs.find(l => l.id === id))).join(', ')}</Box>}
        {!!preview.removed.length && <Box>{t(editor + 'reset', { count: preview.removed.length })} {preview.removed.map(e => environmentLabel(t, e)).join(', ')}</Box>}
        {!!preview.links && <Box>{t(editor + 'links', { count: preview.links })}</Box>}
        {!!preview.rules.length && <Box>{t(editor + 'remap')} {preview.rules.length <= 4 ? preview.rules.join(', ') :
          <Box component="details">
            <Box component="summary" sx={{ cursor: 'pointer', color: 'kanap.teal' }}>
              {t('it:workspace.interface.mapping.ruleCount', { count: preview.rules.length })}
            </Box>
            {preview.rules.join(', ')}
          </Box>}
        </Box>}
      </Stack> : <Stack spacing={1.5}>
        {error && <Alert severity="error">{error}</Alert>}
        {(adding || targetShown) && <ToggleButtonGroup exclusive fullWidth size="small" value={kind}
          disabled={!canEdit || (!extended && specDirty)} onChange={(_, value) => {
            if (!value) return;
            setKind(value);
            if (value === 'load' && type === 'direct') {
              const matches = extracts.filter(l => l.source_application_id === source);
              setInputs(matches.length === 1 ? [matches[0].id] : []);
            }
          }}>
          <ToggleButton value={type === 'extract' ? 'extract' : 'load'}>{t('it:enums.routeType.viaMiddleware')}</ToggleButton>
          <ToggleButton value="direct" disabled={extended && original.length > 1}>{t('it:enums.routeType.direct')}</ToggleButton>
        </ToggleButtonGroup>}
        <Box sx={columns}>
          {sourceShown && pick('source', source, setSource)}
          {targetShown && pick('target', target, setTarget)}
          {extended && <PropertyRow label={t(editor + 'label')}>
            <TextField fullWidth variant="standard" value={label} disabled={!canEdit} inputProps={{ 'aria-label': t(editor + 'label') }}
              onChange={e => setLabel(e.target.value)} />
          </PropertyRow>}
        </Box>
        {!direct && kind !== 'transform' && <PropertyRow label={t(labels + 'middleware')} required={relayRequired}>
          {extended ? <TextField select fullWidth variant="standard" value={relay} disabled={!canEdit}
            SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t(labels + 'middleware') },
              renderValue: !relay && !byInstance ? () => t(editor + 'unknown') : undefined }} onChange={e => setRelay(e.target.value)}>
            {byInstance && <MenuItem value="">{t(editor + 'perInstance')}</MenuItem>}
            {!relayOptions.length && <MenuItem disabled>{t('common:filters.noOptions')}</MenuItem>}
            {relayOptions.map(o => <MenuItem key={o.id} value={o.id}>{o.name}</MenuItem>)}
          </TextField> : <MultiChoiceField options={relayOptions} value={via} onChange={setVia} getOptionLabel={a => a.name}
            getOptionKey={a => a.id} isOptionEqualToValue={(a,b) => a.id === b.id} ariaLabel={t(labels + 'middleware')}
            disabled={!canEdit || specDirty} placeholder={t('it:workspace.interface.fields.addMiddleware')} />}
        </PropertyRow>}
        {kind === 'load' && extended && original.length > 1 && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'multiSource')}</Box>}
        {kind === 'load' && extracts.length > 0 && <PropertyRow label={t(editor + 'feeds')}>
          {extracts.map(l => {
            const proofs = required.find(p => p.input_leg_id === l.id)?.rule_ids ?? [];
            return <Stack key={l.id} direction="row" alignItems="center" justifyContent="space-between">
              <FormControlLabel label={legName(t, l)} control={<Checkbox size="small" checked={inputs.includes(l.id)}
                disabled={!canEdit || !extended || !!proofs.length || (type === 'direct' && (l.source_application_id !== source || inputs.length === 1 && inputs[0] === l.id))} onChange={(_, yes) => {
                  setInputs(type === 'direct' ? [l.id] : yes ? [...inputs, l.id] : inputs.filter(i => i !== l.id)); confirm(false);
                }} />} />
              {proofs.length > 0 && <Stack alignItems="end" sx={{ maxHeight: 96, overflowY: 'auto', maxWidth: '52%' }}>
                {proofs.map(proof => <Button key={proof} onClick={async () => { if (await leave()) onMapping(proof); }}>
                  {graph.rules?.find(r => r.id === proof)?.title || t('it:workspace.interface.tabs.dataMapping')} →
                </Button>)}
              </Stack>}
            </Stack>;
          })}
          {!!inputs.length && inputs.length < extracts.length && <FormControlLabel label={t(editor + 'confirmed')}
            control={<Checkbox size="small" checked={confirmed} disabled={!canEdit || !extended} onChange={(_, yes) => confirm(yes)} />} />}
        </PropertyRow>}
        {leg?.shared_leg_id && <Button onClick={() => setShared(true)}>{t(editor + 'shared')} · {leg.shared_leg_name}</Button>}
        <Box component="details" open={kind === 'transform' || undefined}>
          <Box component="summary" sx={{ cursor: 'pointer', color: 'kanap.teal', fontSize: 13 }}>{t(editor + 'spec')}</Box>
          <Box sx={columns}>
            {keys.map(k => <PropertyRow key={k} label={t(labels + catalogs[k][1])}>
              <TextField select fullWidth variant="standard" value={spec[k]} disabled={!canEdit || legacyChange}
                SelectProps={{ inputProps: { 'aria-label': t(labels + catalogs[k][1]) } }}
                onChange={e => update({ ...draft, [k]: e.target.value })}>
                {offeredCatalogOptions(catalogs[k][0], graph.legs.map(l => l[k])).map(o =>
                  <MenuItem key={o.code} value={o.code}>{catalogOptionLabel(o, t)}</MenuItem>)}
              </TextField>
            </PropertyRow>)}
            <PropertyRow label={t(editor + 'suggestedJob')}>
              <TextField variant="standard" fullWidth disabled={!canEdit || legacyChange} value={spec.job_name || ''}
                inputProps={{ 'aria-label': t(editor + 'suggestedJob') }} onChange={e => update({ ...draft, job_name: e.target.value || null })} />
            </PropertyRow>
          </Box>
          {leg && !pending && canManage && graph.singlePath && <Stack direction="row" alignItems="center">
            {filters && <ReuseSuggestions filters={filters} onOpen={setReuse} />}
            <LegSharingActions leg={leg} intf={data} middlewareName={id => relayOptions.find(o => o.id === id)?.name}
              reuse={reuse} onReuseClose={() => setReuse(null)} onApplied={onApplied} />
          </Stack>}
        </Box>
        {type === 'load' && kind === 'load' && delivery && <>
          {delivery.step_leg_ids.map(id => <Button key={id} onClick={async () => { if (await leave()) onStep(delivery.output_leg_id, graph.legs.find(l => l.id === id)); }}>
            {legName(t, graph.legs.find(l => l.id === id))}
          </Button>)}
          {extended && canManage && <Button onClick={async () => { if (await leave()) onStep(delivery.output_leg_id); }}>+ {legTypeLabel(t, 'transform')}</Button>}
        </>}
      </Stack>}
    </KanapDialog>
    {showShared && leg?.shared_leg_id && <SharedLegDialog id={leg.shared_leg_id} onClose={() => setShared(false)} onDeleted={onApplied} />}
  </>;
}
