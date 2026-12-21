import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import ApplicationSelect from '../../../../components/fields/ApplicationSelect';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import type { InterfaceDetail } from '../interface-workspace/types';
import LegSharingActions, { ReuseSuggestions, candidateFilters } from '../interface-sharing/LegSharingActions';
import SharedLegDialog from '../interface-sharing/SharedLegDialog';
import type { CandidateFilters } from '../interface-sharing/sharedLegs';
import { useEditorChanges } from './useEditorChanges';
import MessagePanel from './MessagePanel';
import { applyChange, editor, legName, relayName, previewChange, type MappingLink, type Flow, type FlowLeg, type Named } from './flow';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type Props = {
  data: InterfaceDetail; graph: Flow; choices: Named[]; leg?: FlowLeg; type: FlowLeg['leg_type'];
  canManage: boolean; onClose: () => void; onApplied: () => void;
  relayBlock?: boolean;
  onRoute: (patch: Partial<InterfaceDetail>) => void; onMapping: (link: MappingLink) => void;
};
type Preview = { adds_input: boolean; removed: string[]; links: number; rules: string[]; route_changed: boolean; fingerprint: string };
const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(190px,100%),1fr))', gap: 1.5 };
const labels = 'it:workspace.interface.flow.';
const checkSx = { ml: '-7px', '& .MuiCheckbox-root': { p: '5px' }, '& .MuiFormControlLabel-label': { fontSize: 13 },
  '& .MuiFormControlLabel-label.Mui-disabled': { color: 'kanap.text.secondary' } } as const;

export default function FlowDialog({ data, graph, choices, leg, type, canManage, onClose, onApplied,
  onRoute, onMapping, relayBlock }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const extended = graph.complex_edits;
  const delivery = graph.deliveries.find(d => d.output_leg_id === leg?.id);
  const extracts = graph.legs.filter(l => l.leg_type === 'extract');
  const required = new Set(graph.contributions.filter(p => p.output_leg_id === leg?.id && p.rule_ids?.length).map(p => p.input_leg_id));
  const original = delivery?.input_leg_ids.filter(id => id !== leg?.id) ?? [];
  const initialInputs = !leg && extracts.length === 1 ? [extracts[0].id] : original;
  const [inputDraft, setInputs] = React.useState<string[]>();
  // A message may add or remove a field dependency while this block stays open.
  const inputs = inputDraft ?? initialInputs;
  const adding = !leg;
  const loads = graph.legs.filter(l => l.leg_type === 'load');
  // A new input goes through the middleware when an output waits there; a new output, when an input does.
  const initialKind = adding && !(type === 'extract' ? loads : extracts).length ? 'direct' : type;
  const [kind, setKind] = React.useState(initialKind);
  const direct = kind === 'direct';
  // A direct route belongs to its destination. Changing one destination never rewrites
  // the extraction or disconnects the other outputs that use it.
  const fromInput = !!leg && type === 'extract';
  const outputs = fromInput ? graph.deliveries.flatMap(d => {
    const output = graph.legs.find(l => l.id === d.output_leg_id);
    return output && d.input_leg_ids.includes(leg.id) ? [{ output, single: d.input_leg_ids.length === 1 }] : [];
  }) : [];
  const requiredOutputs = new Set(graph.contributions.filter(p => p.input_leg_id === leg?.id && p.rule_ids?.length).map(p => p.output_leg_id));
  const initialOutputs = outputs.map(o => o.output.id);
  // As a new output takes the only input, a new input feeds the only output while nothing feeds it yet.
  const [linked, setLinked] = React.useState(() => adding && type === 'extract' && loads.length === 1 && !loads[0].shared_leg_id
    && !graph.deliveries.some(d => d.output_leg_id === loads[0].id && d.input_leg_ids.some(id => id !== loads[0].id))
    ? [loads[0].id] : initialOutputs);
  const linksChanged = linked.length !== initialOutputs.length || linked.some(id => !initialOutputs.includes(id));
  const eligible = outputs.filter(o => o.single && !o.output.shared_leg_id);
  const [chosen, choose] = React.useState(eligible.length === 1 ? eligible[0].output.id : '');
  const destination = eligible.find(o => o.output.id === chosen)?.output;
  const convert = direct && fromInput;
  const singleInput = extracts.find(l => l.id === original[0]);
  const [source, setSource] = React.useState(leg?.source_application_id ?? singleInput?.source_application_id ?? null);
  const [target, setTarget] = React.useState(leg?.target_application_id ?? null);
  const [label, setLabel] = React.useState(leg?.flow_label || '');
  const [via, setVia] = React.useState(graph.middleware);
  const relayOptions = [...choices, ...graph.middleware.filter(m => !choices.some(c => c.id === m.id))];
  const fixedRelay = leg?.from_relay_id ?? leg?.to_relay_id ?? leg?.middleware_application_id;
  const openRelay = !!leg && (type === 'extract' || type === 'load') && !fixedRelay;
  const byInstance = openRelay && graph.middleware.length > 1;
  const initialRelay = fixedRelay ?? (graph.middleware.length === 1 ? graph.middleware[0].id : '');
  const [relay, setRelay] = React.useState(initialRelay);
  const relayRequired = extended && (kind === 'extract' || kind === 'load') && !byInstance;
  // Pinning an implicit relay counts as a route change and retires its instance settings.
  const selectedRelay = openRelay && relay === initialRelay ? null : relay || null;
  const [shared, showShared] = React.useState(false);
  const [reuse, setReuse] = React.useState<CandidateFilters | null>(null);
  const sharing = extended && canManage && !relayBlock && graph.singlePath && leg && type !== 'direct';
  const filters = sharing && candidateFilters(leg, data);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [preview, showPreview] = React.useState<Preview>();
  const sourceShown = kind === 'extract' || direct;
  const targetShown = kind === 'load' || direct;
  const canEdit = canManage && !leg?.shared_leg_id && (extended || graph.singlePath);
  const legacyChange = !extended && via.map(m => m.id).join() !== graph.middleware.map(m => m.id).join();
  const pending = legacyChange || kind !== initialKind || label !== (leg?.flow_label || '') || relay !== initialRelay
    || inputs.join() !== initialInputs.join() || (kind === 'extract' && linksChanged)
    || (sourceShown && source !== (leg?.source_application_id ?? null))
    || (targetShown && target !== (leg?.target_application_id ?? null));
  useEditorChanges(pending, busy);
  const command = convert && destination ? {
    operation: 'edit_flow', interface_id: data.id, leg_id: destination.id, leg_type: 'direct',
    flow_label: destination.flow_label || null, source_application_id: leg.source_application_id,
    target_application_id: destination.target_application_id, from_relay_id: null, to_relay_id: null, input_ids: [],
  } : {
    operation: 'edit_flow', interface_id: data.id, leg_id: leg?.id ?? null, leg_type: kind,
    flow_label: label || null, source_application_id: sourceShown ? source : null,
    target_application_id: targetShown ? target : null,
    from_relay_id: kind === 'load' ? selectedRelay : null,
    to_relay_id: kind === 'extract' ? selectedRelay : null,
    input_ids: kind === 'load' ? inputs : [],
    ...(kind === 'extract' && linksChanged && { output_ids: linked }),
  };
  const save = async () => {
    if (busy || !canEdit || (convert && !destination)) return;
    setBusy(true);
    setError('');
    try {
      if (!extended) {
        onRoute({
          ...(sourceShown ? { source_application_id: source! } : {}), ...(targetShown ? { target_application_id: command.target_application_id! } : {}),
          integration_route_type: direct ? 'direct' : 'via_middleware', middleware_application_ids: direct ? [] : via.map(m => m.id),
        });
        return;
      } else {
        const check = preview || await previewChange<Preview>(command);
        if (!preview && (check.route_changed || check.removed.length || check.rules.length)) {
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
        disabled={!canEdit || (extended && type === 'load' && direct && !!singleInput)} />
    </PropertyRow>;
  };
  const heading = leg && relayBlock ? relayName(t, graph, leg) : leg ? legName(t, leg) : t(editor + (type === 'extract' ? 'input' : 'output'));
  return (
    <KanapDialog open title={preview ? t(editor + 'review') : heading}
      cancelLabel={delivery && graph.messages && (relayBlock || type === 'direct') && !pending ? t('common:buttons.close') : undefined}
      showSave={canEdit} onSave={save} saveLoading={busy} closeDisabled={busy}
      onClose={preview ? () => showPreview(undefined) : onClose}
      saveDisabled={!pending || (sourceShown && !source) || (targetShown && !command.target_application_id) || (relayRequired && !relay)}
      saveLabel={preview ? t('it:workspace.interface.mapping.apply') : t('common:buttons.save')}>
      {preview ? <Stack spacing={1}>
        <Box>{heading} → {direct ? t('it:enums.routeType.direct') : relay
          ? t(editor + 'via', { name: relayOptions.find(o => o.id === relay)?.name })
          : t('it:enums.routeType.viaMiddleware')}</Box>
        {convert && destination && <Box>{legName(t, destination)} · {t(editor + 'keepInput')}</Box>}
        {preview.adds_input && <Box>{t(editor + 'addInput')}</Box>}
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
        {!relayBlock && <ToggleButtonGroup exclusive fullWidth size="small" value={kind}
          disabled={!canEdit} onChange={(_, value) => {
            if (!value) return;
            setKind(value);
            if (value === 'load' && type === 'direct') {
              const matches = extracts.filter(l => l.source_application_id === source);
              setInputs(matches.length === 1 ? [matches[0].id] : []);
            }
          }}>
          <ToggleButton value={type === 'extract' ? 'extract' : 'load'}>{t('it:enums.routeType.viaMiddleware')}</ToggleButton>
          <ToggleButton value="direct" disabled={(extended && original.length > 1) || (fromInput && (!eligible.length || (!direct && pending)))}>{t('it:enums.routeType.direct')}</ToggleButton>
        </ToggleButtonGroup>}
        {convert ? <>
          <PropertyRow label={t('it:workspace.interface.fields.sourceApplication')}>{legName(t, leg)}</PropertyRow>
          <PropertyRow label={t(editor + 'output')} required>
            {eligible.length === 1 ? legName(t, destination) :
              <TextField select variant="standard" fullWidth value={chosen} onChange={event => choose(event.target.value)}
                SelectProps={{ inputProps: { 'aria-label': t(editor + 'output') } }}>
                {eligible.map(({ output }) => <MenuItem sx={drawerMenuItemSx} key={output.id} value={output.id}>{legName(t, output)}</MenuItem>)}
              </TextField>}
          </PropertyRow>
        </> : relayBlock ? <PropertyRow label={t(editor + 'output')}>{legName(t, leg)}</PropertyRow> : <Box sx={columns}>
          {sourceShown && pick('source', source, setSource)}
          {targetShown && pick('target', target, setTarget)}
          {extended && <PropertyRow label={t(editor + 'label')}>
            <TextField fullWidth variant="standard" value={label} disabled={!canEdit} inputProps={{ 'aria-label': t(editor + 'label') }}
              onChange={e => setLabel(e.target.value)} />
          </PropertyRow>}
        </Box>}
        {!direct && <PropertyRow label={t(labels + 'middleware')} required={relayRequired}>
          {extended ? <TextField select fullWidth variant="standard" value={relay} disabled={!canEdit}
            SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t(labels + 'middleware') },
              renderValue: !relay && !byInstance ? () => t(editor + 'unknown') : undefined }} onChange={e => setRelay(e.target.value)}>
            {byInstance && <MenuItem sx={drawerMenuItemSx} value="">{t(editor + 'perInstance')}</MenuItem>}
            {!relayOptions.length && <MenuItem sx={drawerMenuItemSx} disabled>{t('common:filters.noOptions')}</MenuItem>}
            {relayOptions.map(o => <MenuItem sx={drawerMenuItemSx} key={o.id} value={o.id}>{o.name}</MenuItem>)}
          </TextField> : <MultiChoiceField options={relayOptions} value={via} onChange={setVia} getOptionLabel={a => a.name}
            getOptionKey={a => a.id} isOptionEqualToValue={(a,b) => a.id === b.id} ariaLabel={t(labels + 'middleware')}
            disabled={!canEdit} placeholder={t('it:workspace.interface.fields.addMiddleware')} />}
        </PropertyRow>}
        {kind === 'extract' && !!loads.length && <PropertyRow label={t(editor + 'destinations')}>
          <Stack>
            {loads.map(output => <FormControlLabel key={output.id} label={legName(t, output)}
              sx={checkSx}
              control={<Checkbox size="small" checked={linked.includes(output.id)}
                disabled={!canEdit || !extended || !!output.shared_leg_id || requiredOutputs.has(output.id)}
                onChange={(_, yes) => setLinked(yes ? [...linked, output.id] : linked.filter(id => id !== output.id))} />} />)}
          </Stack>
        </PropertyRow>}
        {fromInput && !direct && canEdit && !eligible.length &&
          <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'directNeedsOutput')}</Box>}
        {kind === 'load' && !relayBlock && extended && original.length > 1 && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'multiSource')}</Box>}
        {kind === 'load' && extracts.length > 0 && <PropertyRow label={t(editor + 'feeds')}>
          <Stack>
            {extracts.map(l => <FormControlLabel key={l.id} label={legName(t, l)}
              sx={checkSx}
              control={<Checkbox size="small" checked={inputs.includes(l.id)}
                disabled={!canEdit || !extended || required.has(l.id) || (type === 'direct' &&
                  (l.source_application_id !== source || inputs.length === 1 && inputs[0] === l.id))}
                onChange={(_, yes) => setInputs(type === 'direct' ? [l.id] : yes ? [...inputs, l.id] : inputs.filter(i => i !== l.id))} />} />)}
          </Stack>
        </PropertyRow>}
        {delivery && graph.messages && (relayBlock || type === 'direct') &&
          <MessagePanel catalog={graph.messages} interfaceId={data.id} outputId={delivery.output_leg_id}
            canManage={canManage && extended} disabled={pending || busy}
            onOpen={messageId => onMapping({ messageId })} />}
        {leg?.shared_leg_id && <Button onClick={() => showShared(true)}>{t(editor + 'shared')} · {leg.shared_leg_name}</Button>}
        {sharing && !pending && <Stack direction="row" alignItems="center">
          {filters && <ReuseSuggestions filters={filters} onOpen={setReuse} />}
          <LegSharingActions leg={leg} intf={data} middlewareName={id => graph.middleware.find(o => o.id === id)?.name}
            reuse={reuse} onReuseClose={() => setReuse(null)} onApplied={onApplied} />
        </Stack>}
        {shared && leg?.shared_leg_id && <SharedLegDialog id={leg.shared_leg_id} onClose={() => showShared(false)} onDeleted={onApplied} />}
      </Stack>}
    </KanapDialog>
  );
}
