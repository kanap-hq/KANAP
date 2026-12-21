import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import ApplicationSelect from '../../../../components/fields/ApplicationSelect';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import type { InterfaceDetail } from '../interface-workspace/types';
import { useEditorChanges } from './useEditorChanges';
import { applyChange, editor, legName, outputMapping, previewChange, type MappingLink, type Flow, type FlowLeg, type Named } from './flow';

type Props = {
  data: InterfaceDetail; graph: Flow; choices: Named[]; leg?: FlowLeg; type: FlowLeg['leg_type'];
  canManage: boolean; onClose: () => void; onApplied: () => void;
  onRoute: (patch: Partial<InterfaceDetail>) => void; onMapping: (link: MappingLink) => void;
};
type Preview = { adds_input: boolean; removed: string[]; links: number; rules: string[]; route_changed: boolean; fingerprint: string };
const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(190px,100%),1fr))', gap: 1.5 };
const labels = 'it:workspace.interface.flow.';

export default function FlowDialog({ data, graph, choices, leg, type, canManage, onClose, onApplied,
  onRoute, onMapping }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const extended = graph.complex_edits;
  const delivery = graph.deliveries.find(d => d.output_leg_id === leg?.id);
  const extracts = graph.legs.filter(l => l.leg_type === 'extract');
  const required = new Set(graph.contributions.filter(p => p.output_leg_id === leg?.id && p.rule_ids?.length).map(p => p.input_leg_id));
  const original = delivery?.input_leg_ids.filter(id => id !== leg?.id) ?? [];
  const initialInputs = !leg && extracts.length === 1 ? [extracts[0].id] : original;
  const [inputs, setInputs] = React.useState(initialInputs);
  const mapping = delivery && outputMapping(t, graph, delivery.output_leg_id);
  const adding = !leg;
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
  const initialRelay = fixedRelay ?? (graph.middleware.length === 1 ? graph.middleware[0].id : '');
  const [relay, setRelay] = React.useState(initialRelay);
  const relayRequired = extended && (kind === 'extract' || kind === 'load') && !byInstance;
  // Pinning an implicit relay counts as a route change and retires its instance settings.
  const selectedRelay = openRelay && relay === initialRelay ? null : relay || null;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [preview, showPreview] = React.useState<Preview>();
  const sourceShown = kind === 'extract' || direct;
  const targetShown = kind === 'load' || direct;
  const canEdit = canManage && !leg?.shared_leg_id && (extended || graph.singlePath);
  const legacyChange = !extended && via.map(m => m.id).join() !== graph.middleware.map(m => m.id).join();
  const pending = legacyChange || kind !== initialKind || label !== (leg?.flow_label || '') || relay !== initialRelay
    || inputs.join() !== initialInputs.join()
    || (sourceShown && source !== (leg?.source_application_id ?? null))
    || (targetShown && target !== (leg?.target_application_id ?? null));
  const leave = useEditorChanges(pending, busy);
  const command = {
    operation: 'edit_flow', interface_id: data.id, leg_id: leg?.id ?? null, leg_type: kind,
    flow_label: label || null, source_application_id: sourceShown ? source : null,
    target_application_id: targetShown ? target : null,
    from_relay_id: kind === 'load' ? selectedRelay : null,
    to_relay_id: kind === 'extract' ? selectedRelay : null,
    input_ids: kind === 'load' ? inputs : [],
  };
  const save = async () => {
    if (busy || !canEdit) return;
    setBusy(true);
    setError('');
    try {
      if (!extended) {
        onRoute({
          ...(sourceShown ? { source_application_id: source! } : {}), ...(targetShown ? { target_application_id: target! } : {}),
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
  const heading = leg ? legName(t, leg) : t(editor + (type === 'extract' ? 'input' : 'output'));
  return (
    <KanapDialog open title={preview ? t(editor + 'review') : heading}
      showSave={canEdit} onSave={save} saveLoading={busy} closeDisabled={busy}
      onClose={preview ? () => showPreview(undefined) : async () => { if (await leave()) onClose(); }}
      saveDisabled={!pending || (sourceShown && !source) || (targetShown && !target) || (relayRequired && !relay)}
      saveLabel={preview ? t('it:workspace.interface.mapping.apply') : t('common:buttons.save')}>
      {preview ? <Stack spacing={1}>
        <Box>{heading} → {direct ? t('it:enums.routeType.direct') : relay
          ? t(editor + 'via', { name: relayOptions.find(o => o.id === relay)?.name })
          : t('it:enums.routeType.viaMiddleware')}</Box>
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
        {(adding || targetShown) && <ToggleButtonGroup exclusive fullWidth size="small" value={kind}
          disabled={!canEdit} onChange={(_, value) => {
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
        {!direct && <PropertyRow label={t(labels + 'middleware')} required={relayRequired}>
          {extended ? <TextField select fullWidth variant="standard" value={relay} disabled={!canEdit}
            SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t(labels + 'middleware') },
              renderValue: !relay && !byInstance ? () => t(editor + 'unknown') : undefined }} onChange={e => setRelay(e.target.value)}>
            {byInstance && <MenuItem value="">{t(editor + 'perInstance')}</MenuItem>}
            {!relayOptions.length && <MenuItem disabled>{t('common:filters.noOptions')}</MenuItem>}
            {relayOptions.map(o => <MenuItem key={o.id} value={o.id}>{o.name}</MenuItem>)}
          </TextField> : <MultiChoiceField options={relayOptions} value={via} onChange={setVia} getOptionLabel={a => a.name}
            getOptionKey={a => a.id} isOptionEqualToValue={(a,b) => a.id === b.id} ariaLabel={t(labels + 'middleware')}
            disabled={!canEdit} placeholder={t('it:workspace.interface.fields.addMiddleware')} />}
        </PropertyRow>}
        {kind === 'load' && extended && original.length > 1 && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'multiSource')}</Box>}
        {kind === 'load' && extracts.length > 0 && <PropertyRow label={t(editor + 'feeds')}>
          <Stack>
            {extracts.map(l => <FormControlLabel key={l.id} label={legName(t, l)}
              sx={{ '& .MuiFormControlLabel-label.Mui-disabled': { color: 'kanap.text.secondary' } }}
              control={<Checkbox size="small" checked={inputs.includes(l.id)}
                disabled={!canEdit || !extended || required.has(l.id) || (type === 'direct' &&
                  (l.source_application_id !== source || inputs.length === 1 && inputs[0] === l.id))}
                onChange={(_, yes) => setInputs(type === 'direct' ? [l.id] : yes ? [...inputs, l.id] : inputs.filter(i => i !== l.id))} />} />)}
          </Stack>
        </PropertyRow>}
        {mapping && <Button sx={{ alignSelf: 'flex-start' }} onClick={async () => { if (await leave()) onMapping(mapping.link); }}>
          {t('it:workspace.interface.tabs.dataMapping')} · {mapping.label} →
        </Button>}
        {leg?.shared_leg_id && <Box sx={{ color: 'kanap.text.secondary' }}>{t(editor + 'shared')} · {leg.shared_leg_name}</Box>}
      </Stack>}
    </KanapDialog>
  );
}
