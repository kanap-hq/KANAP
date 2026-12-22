import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import ApplicationSelect from '../../../../components/fields/ApplicationSelect';
import ApplicationMultiSelect from '../../../../components/fields/ApplicationMultiSelect';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import type { InterfaceDetail } from '../interface-workspace/types';
import LegSharingActions from '../interface-sharing/LegSharingActions';
import SharedLegDialog from '../interface-sharing/SharedLegDialog';
import { useEditorChanges } from './useEditorChanges';
import MessagePanel from './MessagePanel';
import { Choice } from '../interface-instances/TreatmentFields';
import { applyChange, editor, exchangeName, legName, relayName, previewChange, transferName, type MappingLink, type Flow, type FlowLeg, type Named } from './flow';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type Props = {
  data: InterfaceDetail; graph: Flow; choices: Named[]; leg?: FlowLeg; type: FlowLeg['leg_type'];
  canManage: boolean; onClose: () => void; onApplied: () => void;
  relayBlock?: boolean;
  /** The direct transfers drawn together with this one: the same window edits each of them. */
  group?: FlowLeg[];
  onMapping: (link: MappingLink) => void;
};
type Preview = { adds_input: boolean; removed: string[]; links: number; rules: string[]; route_changed: boolean; fingerprint: string };
type Removal = {
  fingerprint: string; removed: string[]; links: number; rules: string[]; messages: string[]; unfed: string[]; unused: string[];
  emptied: Array<{ id: string; environment: string; name: string | null }>;
};
const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(190px,100%),1fr))', gap: 1.5 };
const labels = 'it:workspace.interface.flow.';
const checkSx = { ml: '-7px', '& .MuiCheckbox-root': { p: '5px' }, '& .MuiFormControlLabel-label': { fontSize: 13 },
  '& .MuiFormControlLabel-label.Mui-disabled': { color: 'kanap.text.secondary' } } as const;

export default function FlowDialog({ data, graph, choices, leg: opened, type, canManage, onClose, onApplied,
  onMapping, relayBlock, group = [] }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const [leg, setLeg] = React.useState(opened);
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
  // As a new output takes the only input, a new input feeds the only output.
  const [linked, setLinked] = React.useState(() => adding && type === 'extract' && loads.length === 1 && !loads[0].shared_leg_id
    ? [loads[0].id] : initialOutputs);
  const linksChanged = linked.length !== initialOutputs.length || linked.some(id => !initialOutputs.includes(id));
  const eligible = outputs.filter(o => o.single && !o.output.shared_leg_id);
  const [chosen, choose] = React.useState(eligible.length === 1 ? eligible[0].output.id : '');
  const destination = eligible.find(o => o.output.id === chosen)?.output;
  const convert = direct && fromInput;
  const singleInput = extracts.find(l => l.id === original[0]);
  const [source, setSource] = React.useState(leg?.source_application_id ?? singleInput?.source_application_id ?? null);
  const [target, setTarget] = React.useState(leg?.target_application_id ?? null);
  // A new direct output takes several sources, a new direct input several targets: one transfer per pair.
  const manySide = adding && direct ? (type === 'extract' ? 'target' : 'source') : null;
  const [initialMany] = React.useState(() => {
    const side = type === 'extract' ? 'target_application_id' : 'source_application_id';
    const known = new Set(graph.legs.flatMap(l => l.leg_type === 'direct' && l[side] || []));
    return known.size === 1 ? [...known] : [];
  });
  const [many, setMany] = React.useState(initialMany);
  const [label, setLabel] = React.useState(leg?.flow_label || '');
  const relayOptions = [...choices, ...graph.middleware.filter(m => !choices.some(c => c.id === m.id))];
  const fixedRelay = leg?.from_relay_id ?? leg?.to_relay_id ?? leg?.middleware_application_id;
  const openRelay = !!leg && (type === 'extract' || type === 'load') && !fixedRelay;
  const byInstance = openRelay && graph.middleware.length > 1;
  const initialRelay = fixedRelay ?? (graph.middleware.length === 1 ? graph.middleware[0].id : '');
  const [relay, setRelay] = React.useState(initialRelay);
  const relayRequired = (kind === 'extract' || kind === 'load') && !byInstance;
  // Pinning an implicit relay counts as a route change and retires its instance settings.
  const selectedRelay = openRelay && relay === initialRelay ? null : relay || null;
  const [shared, showShared] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [preview, showPreview] = React.useState<Preview>();
  const [removal, showRemoval] = React.useState<Removal>();
  const sourceShown = kind === 'extract' || direct;
  const targetShown = kind === 'load' || direct;
  const canEdit = canManage && !leg?.shared_leg_id;
  const pending: boolean = kind !== initialKind || label !== (leg?.flow_label || '') || relay !== initialRelay
    || inputs.join() !== initialInputs.join() || (kind === 'extract' && linksChanged)
    || (!!manySide && many.join() !== initialMany.join())
    || (sourceShown && manySide !== 'source' && source !== (leg?.source_application_id ?? null))
    || (targetShown && manySide !== 'target' && target !== (leg?.target_application_id ?? null));
  useEditorChanges(pending, busy);
  // Offered while nothing is pending: only the values read from the leg start again.
  const selectTransfer = (id: string) => {
    const next = group.find(l => l.id === id)!;
    setLeg(next);
    setInputs(undefined);
    setSource(next.source_application_id ?? null);
    setTarget(next.target_application_id ?? null);
    setLabel(next.flow_label || '');
    setError('');
  };
  const [first, ...also] = manySide ? many.map(id => ({
    source_application_id: manySide === 'source' ? id : source, target_application_id: manySide === 'target' ? id : target,
  })) : [{ source_application_id: sourceShown ? source : null, target_application_id: targetShown ? target : null }];
  const command = convert && destination ? {
    operation: 'edit_flow', interface_id: data.id, leg_id: destination.id, leg_type: 'direct',
    flow_label: destination.flow_label || null, source_application_id: leg.source_application_id,
    target_application_id: destination.target_application_id, from_relay_id: null, to_relay_id: null, input_ids: [],
  } : {
    operation: 'edit_flow', interface_id: data.id, leg_id: leg?.id ?? null, leg_type: kind,
    flow_label: label || null, source_application_id: first?.source_application_id ?? null,
    target_application_id: first?.target_application_id ?? null, ...(also.length && { also }),
    from_relay_id: kind === 'load' ? selectedRelay : null,
    to_relay_id: kind === 'extract' ? selectedRelay : null,
    input_ids: kind === 'load' ? inputs : [],
    ...(kind === 'extract' && linksChanged && { output_ids: linked }),
  };
  const attempt = async (step: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await step();
    } catch (e) {
      showPreview(undefined);
      showRemoval(undefined);
      setError(getApiErrorMessage(e, t, t('it:messages.saveInterfaceFailed')));
    } finally { setBusy(false); }
  };
  const save = () => attempt(async () => {
    if (!canEdit || (convert && !destination)) return;
    const check = preview || await previewChange<Preview>(command);
    if (!preview && (check.route_changed || check.removed.length || check.rules.length)) {
      showPreview(check);
      return;
    }
    await applyChange(command, check.fingerprint);
    onApplied();
  });
  // What remains must still take data in and deliver it. A shared half-interface can be removed too.
  const rest = graph.legs.filter(l => l.id !== leg?.id);
  const removable = canManage && !!leg && !relayBlock && rest.some(l => l.leg_type === 'extract' || l.leg_type === 'direct')
    && rest.some(l => l.leg_type === 'load' || l.leg_type === 'direct');
  const removeCommand = { operation: 'edit_flow', interface_id: data.id, leg_id: leg?.id, remove: true };
  const askRemoval = () => attempt(async () => showRemoval(await previewChange<Removal>(removeCommand)));
  const remove = () => attempt(async () => {
    await applyChange(removeCommand, removal!.fingerprint);
    onApplied();
  });
  const pick = (side: 'source' | 'target', value: string | null, onChange: (id: string | null) => void) => {
    if (side === manySide) {
      const name = t(editor + side + 'Applications');
      return <PropertyRow label={name} required>
        <ApplicationMultiSelect value={many} onChange={setMany} hideLabel label={name} disabled={!canEdit} />
      </PropertyRow>;
    }
    const name = t('it:workspace.interface.fields.' + side + 'Application');
    return <PropertyRow label={name} required>
      <ApplicationSelect value={value} onChange={onChange} hideLabel label={name}
        disabled={!canEdit || (type === 'load' && direct && !!singleInput)} />
    </PropertyRow>;
  };
  const heading = leg && relayBlock ? relayName(t, graph, leg) : leg ? legName(t, leg) : t(editor + (type === 'extract' ? 'input' : 'output'));
  return (
    <KanapDialog open title={removal ? t(editor + 'removeTitle', { name: exchangeName(t, leg) })
      : preview ? t(editor + 'review') : group.length > 1 ? t('it:enums.routeType.direct') : heading}
      cancelLabel={removal ? t('common:buttons.back')
        : delivery && graph.messages && (relayBlock || type === 'direct') && !pending ? t('common:buttons.close') : undefined}
      showSave={!!removal || canEdit} onSave={removal ? remove : save} saveLoading={busy} closeDisabled={busy}
      onClose={removal ? () => showRemoval(undefined) : preview ? () => showPreview(undefined) : onClose}
      saveDisabled={!removal && (!pending || (sourceShown && !command.source_application_id) || (targetShown && !command.target_application_id) || (relayRequired && !relay))}
      saveLabel={removal ? t('common:buttons.remove') : preview ? t('it:workspace.interface.mapping.apply') : t('common:buttons.save')}
      saveVariant={removal ? 'action-danger' : undefined}
      footerLeft={removable && !preview && !removal &&
        <Button variant="action-danger" disabled={pending || busy} onClick={askRemoval}>{t('common:buttons.remove')}</Button>}>
      {removal ? <RemovalEffects removal={removal} legs={graph.legs} /> : preview ? <Stack spacing={1}>
        <Box>{heading} → {direct ? t('it:enums.routeType.direct') : relay
          ? t(editor + 'via', { name: relayOptions.find(o => o.id === relay)?.name })
          : t('it:enums.routeType.viaMiddleware')}</Box>
        {convert && destination && <Box>{legName(t, destination)} · {t(editor + 'keepInput')}</Box>}
        {preview.adds_input && <Box>{t(editor + 'addInput')}</Box>}
        {!!preview.removed.length && <Box>{t(editor + 'reset', { count: preview.removed.length })} {preview.removed.map(e => environmentLabel(t, e)).join(', ')}</Box>}
        {!!preview.links && <Box>{t(editor + 'links', { count: preview.links })}</Box>}
        {!!preview.rules.length && <Box>{t(editor + 'remap')} <RuleTitles titles={preview.rules} /></Box>}
      </Stack> : <Stack spacing={1.5}>
        {error && <Alert severity="error">{error}</Alert>}
        {group.length > 1 && <Choice label={t(editor + 'transfer')} value={leg?.id ?? ''} disabled={pending || busy}
          options={group.map(l => ({ id: l.id, name: transferName(t, l) }))} onChange={selectTransfer} />}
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
          <ToggleButton value="direct" disabled={original.length > 1 || (fromInput && (!eligible.length || (!direct && pending)))}>{t('it:enums.routeType.direct')}</ToggleButton>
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
          <PropertyRow label={t(editor + 'label')}>
            <TextField fullWidth variant="standard" value={label} disabled={!canEdit} inputProps={{ 'aria-label': t(editor + 'label') }}
              onChange={e => setLabel(e.target.value)} />
          </PropertyRow>
        </Box>}
        {!direct && <PropertyRow label={t(labels + 'middleware')} required={relayRequired}>
          <TextField select fullWidth variant="standard" value={relay} disabled={!canEdit}
            SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t(labels + 'middleware') },
              renderValue: !relay && !byInstance ? () => t(editor + 'unknown') : undefined }} onChange={e => setRelay(e.target.value)}>
            {byInstance && <MenuItem sx={drawerMenuItemSx} value="">{t(editor + 'perInstance')}</MenuItem>}
            {!relayOptions.length && <MenuItem sx={drawerMenuItemSx} disabled>{t('common:filters.noOptions')}</MenuItem>}
            {relayOptions.map(o => <MenuItem sx={drawerMenuItemSx} key={o.id} value={o.id}>{o.name}</MenuItem>)}
          </TextField>
        </PropertyRow>}
        {kind === 'extract' && !!loads.length && <PropertyRow label={t(editor + 'destinations')}>
          <Stack>
            {loads.map(output => <FormControlLabel key={output.id} label={legName(t, output)}
              sx={checkSx}
              control={<Checkbox size="small" checked={linked.includes(output.id)}
                disabled={!canEdit || !!output.shared_leg_id || requiredOutputs.has(output.id)}
                onChange={(_, yes) => setLinked(yes ? [...linked, output.id] : linked.filter(id => id !== output.id))} />} />)}
          </Stack>
        </PropertyRow>}
        {fromInput && !direct && canEdit && !eligible.length &&
          <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'directNeedsOutput')}</Box>}
        {kind === 'load' && !relayBlock && original.length > 1 && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'multiSource')}</Box>}
        {kind === 'load' && extracts.length > 0 && <PropertyRow label={t(editor + 'feeds')}>
          <Stack>
            {extracts.map(l => <FormControlLabel key={l.id} label={legName(t, l)}
              sx={checkSx}
              control={<Checkbox size="small" checked={inputs.includes(l.id)}
                disabled={!canEdit || required.has(l.id) || (type === 'direct' &&
                  (l.source_application_id !== source || inputs.length === 1 && inputs[0] === l.id))}
                onChange={(_, yes) => setInputs(type === 'direct' ? [l.id] : yes ? [...inputs, l.id] : inputs.filter(i => i !== l.id))} />} />)}
          </Stack>
        </PropertyRow>}
        {delivery && graph.messages && (relayBlock || type === 'direct') &&
          <MessagePanel key={delivery.output_leg_id} catalog={graph.messages} interfaceId={data.id} outputId={delivery.output_leg_id}
            canManage={canManage} disabled={pending || busy}
            onOpen={messageId => onMapping({ messageId })} />}
        {leg?.shared_leg_id && <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
          <Button onClick={() => showShared(true)}>{t(editor + 'shared')} · {leg.shared_leg_name}</Button>
          {canManage && !relayBlock && !pending &&
            <LegSharingActions leg={{ ...leg, shared_leg_id: leg.shared_leg_id }} intf={data} onApplied={onApplied} />}
        </Stack>}
        {shared && leg?.shared_leg_id && <SharedLegDialog id={leg.shared_leg_id} onClose={() => showShared(false)} onDeleted={onApplied} />}
      </Stack>}
    </KanapDialog>
  );
}

function RuleTitles({ titles }: { titles: string[] }) {
  const { t } = useTranslation('it');
  if (titles.length <= 4) return <>{titles.join(', ')}</>;
  return <Box component="details">
    <Box component="summary" sx={{ cursor: 'pointer', color: 'kanap.teal' }}>
      {t('workspace.interface.mapping.ruleCount', { count: titles.length })}
    </Box>
    {titles.join(', ')}
  </Box>;
}

function RemovalEffects({ removal, legs }: { removal: Removal; legs: FlowLeg[] }) {
  const { t } = useTranslation(['it', 'common']);
  const { removed, links, emptied, unfed, unused, messages, rules } = removal;
  const names = (ids: string[]) => ids.map(id => exchangeName(t, legs.find(l => l.id === id))).join(', ');
  const environments = [...new Set(removed)].sort(compareEnvironments).map(environment => {
    const count = removed.filter(e => e === environment).length;
    return environmentLabel(t, environment) + (count > 1 ? ` (${count})` : '');
  });
  return <Stack spacing={1}>
    {!!removed.length && <Box>{t('workspace.interface.instances.bindingsRemoved', { count: removed.length })} {environments.join(', ')}</Box>}
    {!!links && <Box>{t(editor + 'links', { count: links })}</Box>}
    {!!emptied.length && <Box>{t(editor + 'emptied', { count: emptied.length,
      names: emptied.map(i => [environmentLabel(t, i.environment), i.name].filter(Boolean).join(' · ')).join(', ') })}</Box>}
    {!!unfed.length && <Box>{t(editor + 'unfed', { names: names(unfed) })}</Box>}
    {!!unused.length && <Box>{t(editor + 'unused', { names: names(unused) })}</Box>}
    {!!messages.length && <Box>{t(editor + 'messagesUnlinked', { names: messages.join(', ') })}</Box>}
    {!!rules.length && <Box>{t(editor + 'rulesToReview', { names: '' })}<RuleTitles titles={rules} /></Box>}
    {![removed.length, links, emptied.length, unfed.length, unused.length, messages.length, rules.length].some(Boolean)
      && <Box>{t('common:delete.cannotUndo')}</Box>}
  </Stack>;
}
