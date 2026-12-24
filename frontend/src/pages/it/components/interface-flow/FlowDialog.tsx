import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow, SaveStatus } from '../../../../components/design';
import ApplicationSelect from '../../../../components/fields/ApplicationSelect';
import ApplicationMultiSelect from '../../../../components/fields/ApplicationMultiSelect';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import type { InterfaceDetail } from '../interface-workspace/types';
import LegSharingActions from '../interface-sharing/LegSharingActions';
import SharedLegDialog from '../interface-sharing/SharedLegDialog';
import { useEditorChanges } from './useEditorChanges';
import { useLiveSave, type Outcome } from './useLiveSave';
import MessagePanel from './MessagePanel';
import { Choice } from '../interface-instances/TreatmentFields';
import { applyChange, editor, exchangeName, legName, relayName, previewChange, type MappingLink, type Flow, type FlowLeg, type Named } from './flow';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type Props = {
  data: InterfaceDetail; graph: Flow; choices: Named[]; leg?: FlowLeg; type: FlowLeg['leg_type'];
  canManage: boolean; onClose: () => void;
  /** Reads the flow again; the window stays, on what the server now holds: this leg, or the one it has become. */
  onSaved: (legId?: string) => Promise<unknown>;
  /** The leg is gone, or new: the window closes on a new read. */
  onApplied: () => void;
  relayBlock?: boolean;
  /** The direct transfers, or the outputs of one middleware, drawn together with this one: the same window edits each of them. */
  group?: FlowLeg[];
  onSelect: (legId: string) => void;
  onMapping: (link: MappingLink) => void;
};
/** What the person changed and the server does not hold yet. */
type Draft = Partial<{
  /** The route chosen, and the one it replaces. */
  kind: FlowLeg['leg_type']; was: FlowLeg['leg_type']; source: string | null; target: string | null; label: string; relay: string;
  inputs: string[]; linked: string[]; many: string[]; chosen: string;
}>;
type Preview = { removed: string[]; links: number; rules: string[]; fingerprint: string };
type Removal = {
  fingerprint: string; removed: string[]; links: number; rules: string[]; messages: string[]; unfed: string[]; unused: string[];
  emptied: Array<{ id: string; environment: string; name: string | null }>;
};
const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(190px,100%),1fr))', gap: 1.5 };
const labels = 'it:workspace.interface.flow.';
const checkSx = { ml: '-7px', '& .MuiCheckbox-root': { p: '5px' }, '& .MuiFormControlLabel-label': { fontSize: 13 },
  '& .MuiFormControlLabel-label.Mui-disabled': { color: 'kanap.text.secondary' } } as const;

export default function FlowDialog({ data, graph, choices, leg, type: opened, canManage, onClose, onSaved, onApplied,
  onSelect, onMapping, relayBlock, group = [] }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const adding = !leg;
  // A route change is saved in the window, which then goes on with the leg it has become.
  const type = leg?.leg_type ?? opened;
  const [held, setDraft] = React.useState<Draft>({});
  // What was chosen for the former route is over once the leg has the new one: kept, it would be saved again.
  const current = (one: Draft) => (one.was && one.was !== type ? {} : one);
  const draft = current(held);
  const edit = (change: Draft) => setDraft(now => ({ ...current(now), ...change }));
  const delivery = graph.deliveries.find(d => d.output_leg_id === leg?.id);
  const extracts = graph.legs.filter(l => l.leg_type === 'extract');
  const loads = graph.legs.filter(l => l.leg_type === 'load');
  const required = new Set(graph.contributions.filter(p => p.output_leg_id === leg?.id && p.rule_ids?.length).map(p => p.input_leg_id));
  const original = delivery?.input_leg_ids.filter(id => id !== leg?.id) ?? [];
  // A new input goes through the middleware when an output waits there; a new output, when an input does.
  const initialKind = adding && !(type === 'extract' ? loads : extracts).length ? 'direct' : type;
  const kind = draft.kind ?? initialKind;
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
  const eligible = outputs.filter(o => o.single && !o.output.shared_leg_id);
  const chosen = draft.chosen ?? (eligible.length === 1 ? eligible[0].output.id : '');
  const destination = eligible.find(o => o.output.id === chosen)?.output;
  const convert = direct && fromInput;
  const singleInput = extracts.find(l => l.id === original[0]);
  const source = draft.source !== undefined ? draft.source : leg?.source_application_id ?? singleInput?.source_application_id ?? null;
  const target = draft.target !== undefined ? draft.target : leg?.target_application_id ?? null;
  // A new direct output takes several sources, a new direct input several targets: one transfer per pair.
  // The input a direct transfer goes through once it is relayed: one of its source, or the one the change adds.
  const sameSource = type === 'direct' ? extracts.filter(l => l.source_application_id === source) : [];
  const newInput = !adding && type === 'direct' && kind === 'load' && !sameSource.length;
  const manySide = adding && direct ? (type === 'extract' ? 'target' : 'source') : null;
  const known = new Set(graph.legs.flatMap(l => l.leg_type === 'direct' && l[type === 'extract' ? 'target_application_id' : 'source_application_id'] || []));
  const initialMany = [...known];
  const many = draft.many ?? initialMany;
  const label = draft.label ?? (leg?.flow_label || '');
  const relayOptions = [...choices, ...graph.middleware.filter(m => !choices.some(c => c.id === m.id))];
  const fixedRelay = leg?.from_relay_id ?? leg?.to_relay_id ?? leg?.middleware_application_id;
  const openRelay = !!leg && (type === 'extract' || type === 'load') && !fixedRelay;
  const byInstance = openRelay && graph.middleware.length > 1;
  const initialRelay = fixedRelay ?? (graph.middleware.length === 1 ? graph.middleware[0].id : '');
  const relay = draft.relay ?? initialRelay;
  const relayRequired = (kind === 'extract' || kind === 'load') && !byInstance;
  // A new output takes every input of its middleware, and a new input feeds every output: the person unticks what does not apply.
  const relayed = (l: FlowLeg, own = l.from_relay_id ?? l.to_relay_id ?? l.middleware_application_id) => !relay || !own || own === relay;
  const initialInputs = adding && type === 'load' ? extracts.filter(l => relayed(l)).map(l => l.id) : original;
  const inputs = draft.inputs ?? initialInputs;
  const linked = draft.linked ?? (adding && type === 'extract' ? loads.filter(l => !l.shared_leg_id && relayed(l)).map(l => l.id) : initialOutputs);
  const linksChanged = linked.length !== initialOutputs.length || linked.some(id => !initialOutputs.includes(id));
  // Pinning an implicit relay counts as a route change and retires its instance settings.
  const selectedRelay = openRelay && relay === initialRelay ? null : relay || null;
  const [shared, showShared] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [review, ask] = React.useState<{ check: Preview; answer?: (yes: boolean) => void }>();
  const [removal, showRemoval] = React.useState<Removal>();
  const sourceShown = kind === 'extract' || direct;
  const targetShown = kind === 'load' || direct;
  const canEdit = canManage && !leg?.shared_leg_id;
  const rerouting = !adding && kind !== initialKind;
  const pending: boolean = kind !== initialKind || label !== (leg?.flow_label || '') || relay !== initialRelay
    || inputs.join() !== initialInputs.join() || (kind === 'extract' && linksChanged)
    || (!!manySide && many.join() !== initialMany.join())
    || (sourceShown && manySide !== 'source' && source !== (leg?.source_application_id ?? null))
    || (targetShown && manySide !== 'target' && target !== (leg?.target_application_id ?? null));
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
  const complete = canEdit && pending && !(convert && !destination) && !(sourceShown && !command.source_application_id)
    && !(targetShown && !command.target_application_id) && !(relayRequired && !relay);
  /** Checks, asks when the change has consequences, writes, then reads again. */
  const send = async (change: object): Promise<Outcome> => {
    const before = draft;
    try {
      const check = await previewChange<Preview>(change);
      // Asked only when documented settings go: the drawing shows the rest.
      if (check.removed.length || check.links) {
        const agreed = await new Promise<boolean>(answer => ask({ check, answer }));
        if (!agreed) {
          if (!adding && !rerouting) setDraft({});
          return 'dropped';
        }
        ask({ check });
      }
      await applyChange(change, check.fingerprint);
      if (adding) onApplied();
      else {
        // The direct transfer made from an input is its destination's: the window goes on with it.
        await onSaved(convert ? destination?.id : undefined);
        setDraft(now => now === before ? {} : now);
      }
      return 'saved';
    } catch (e) {
      return { error: getApiErrorMessage(e, t, t('it:messages.saveInterfaceFailed')) };
    } finally { ask(undefined); }
  };
  // The fields of a leg save themselves. A new leg, or another route, is one choice of several fields: a button saves it.
  const live = useLiveSave({ command: complete && !adding && !rerouting ? command : null, send, onClose });
  useEditorChanges(adding || rerouting ? pending : live.status === 'pending', busy || live.running);
  const attempt = async (step: () => Promise<Outcome | void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const outcome = await live.after(step);
    if (typeof outcome === 'object') setError(outcome.error);
    setBusy(false);
  };
  const save = () => attempt(async () => { if (complete) return send(command); });
  // What remains must still take data in and deliver it. A shared half-interface can be removed too.
  const rest = graph.legs.filter(l => l.id !== leg?.id);
  const removable = canManage && !!leg && !relayBlock && rest.some(l => l.leg_type === 'extract' || l.leg_type === 'direct')
    && rest.some(l => l.leg_type === 'load' || l.leg_type === 'direct');
  const removeCommand = { operation: 'edit_flow', interface_id: data.id, leg_id: leg?.id, remove: true };
  const refused = (e: unknown): Outcome => {
    showRemoval(undefined);
    return { error: getApiErrorMessage(e, t, t('it:messages.saveInterfaceFailed')) };
  };
  const askRemoval = () => attempt(() => previewChange<Removal>(removeCommand).then(showRemoval, refused));
  const remove = () => attempt(() => applyChange(removeCommand, removal!.fingerprint).then(onApplied, refused));
  const pick = (side: 'source' | 'target', value: string | null, onChange: (id: string | null) => void) => {
    if (side === manySide) {
      const name = t(editor + side + 'Applications');
      return <PropertyRow label={name} required>
        <ApplicationMultiSelect value={many} onChange={value => edit({ many: value })} hideLabel label={name} disabled={!canEdit} />
      </PropertyRow>;
    }
    const name = t('it:workspace.interface.fields.' + side + 'Application');
    // Emptied on an existing leg, it waits for another application: nothing is saved until then.
    return <PropertyRow label={name} required missing={!!leg && canEdit && draft[side] === null}>
      <ApplicationSelect value={value} onChange={onChange} hideLabel label={name}
        disabled={!canEdit || (type === 'load' && direct && !!singleInput)} />
    </PropertyRow>;
  };
  const heading = leg && relayBlock ? relayName(t, graph, leg) : leg ? legName(t, leg) : t(editor + (type === 'extract' ? 'newInput' : 'newOutput'));
  const byButton = adding || rerouting;
  const shownError = error || live.error;
  return (
    <KanapDialog open title={removal ? t(editor + 'removeTitle', { name: exchangeName(t, leg) })
      : review ? t(editor + 'review') : group.length > 1 && !relayBlock ? t('it:enums.routeType.direct') : heading}
      cancelLabel={removal || review ? t('common:buttons.back') : byButton ? undefined : t('common:buttons.close')}
      showSave={!!removal || !!review || (byButton && canEdit)}
      onSave={removal ? remove : review ? () => review.answer?.(true) : save}
      saveLoading={review ? !review.answer : busy} closeDisabled={review ? !review.answer : busy}
      onClose={removal ? () => showRemoval(undefined) : review ? () => review.answer?.(false) : live.close}
      saveDisabled={!removal && !review && !complete}
      saveLabel={removal ? t('common:buttons.remove') : review ? t('it:workspace.interface.mapping.apply') : t('common:buttons.save')}
      saveVariant={removal ? 'action-danger' : undefined}
      footerLeft={!review && !removal && <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
        {removable ? <Button variant="action-danger" disabled={rerouting || busy} onClick={askRemoval}>{t('common:buttons.remove')}</Button> : <span />}
        {!byButton && canEdit && <SaveStatus status={live.status} />}
      </Stack>}
      notice={!removal && !review && shownError && <Alert severity="error" action={!byButton && live.error &&
        <Button size="small" variant="text" onClick={live.retry}>{t('common:buttons.retry')}</Button>}>{shownError}</Alert>}>
      {removal ? <RemovalEffects removal={removal} legs={graph.legs} /> : review ? <Stack spacing={1}>
        <Box>{heading} → {direct ? t('it:enums.routeType.direct') : relay
          ? t(editor + 'via', { name: relayOptions.find(o => o.id === relay)?.name })
          : t('it:enums.routeType.viaMiddleware')}</Box>
        {!!review.check.removed.length && <Box>{t(editor + 'reset', { count: review.check.removed.length })} {review.check.removed.map(e => environmentLabel(t, e)).join(', ')}</Box>}
        {!!review.check.links && <Box>{t(editor + 'links', { count: review.check.links })}</Box>}
        {!!review.check.rules.length && <Box>{t(editor + 'remap')} <RuleTitles titles={review.check.rules} /></Box>}
      </Stack> : <Stack spacing={1.5} {...live.fields}>
        {group.length > 1 && <Choice label={t(editor + (relayBlock ? 'output' : 'transfer'))} value={leg?.id ?? ''} disabled={rerouting}
          options={group.map(l => ({ id: l.id, name: exchangeName(t, l) }))}
          onChange={id => live.leave(() => { setDraft({}); setError(''); onSelect(id); })} />}
        {(!relayBlock || (canEdit && original.length === 1)) && <ToggleButtonGroup exclusive fullWidth size="small" value={kind}
          disabled={!canEdit} onChange={(_, value) => {
            if (!value) return;
            if (value === 'load' && type === 'direct') {
              edit({ kind: value, was: type, inputs: sameSource.slice(0, 1).map(l => l.id) });
            } else if (value === type && !adding) setDraft({ label: draft.label });
            else edit({ kind: value, was: type });
          }}>
          <ToggleButton value={type === 'extract' ? 'extract' : 'load'}>{t('it:enums.routeType.viaMiddleware')}</ToggleButton>
          <ToggleButton value="direct" disabled={original.length > 1 || (fromInput && !eligible.length)}>{t('it:enums.routeType.direct')}</ToggleButton>
        </ToggleButtonGroup>}
        {convert ? <>
          <PropertyRow label={t('it:workspace.interface.fields.sourceApplication')}>{legName(t, leg)}</PropertyRow>
          <PropertyRow label={t(editor + 'output')} required>
            {eligible.length === 1 ? legName(t, destination) :
              <TextField select variant="standard" fullWidth value={chosen} onChange={event => edit({ chosen: event.target.value })}
                SelectProps={{ inputProps: { 'aria-label': t(editor + 'output') } }}>
                {eligible.map(({ output }) => <MenuItem sx={drawerMenuItemSx} key={output.id} value={output.id}>{legName(t, output)}</MenuItem>)}
              </TextField>}
          </PropertyRow>
        </> : relayBlock ? group.length < 2 && <PropertyRow label={t(editor + 'output')}>{legName(t, leg)}</PropertyRow> : <Box sx={columns}>
          {sourceShown && pick('source', source, value => edit({ source: value }))}
          {targetShown && pick('target', target, value => edit({ target: value }))}
          <PropertyRow label={t(editor + 'label')}>
            <TextField fullWidth variant="standard" value={label} disabled={!canEdit} inputProps={{ 'aria-label': t(editor + 'label') }}
              onChange={e => edit({ label: e.target.value })} />
          </PropertyRow>
        </Box>}
        {!direct && <PropertyRow label={t(labels + 'middleware')} required={relayRequired}>
          <TextField select fullWidth variant="standard" value={relay} disabled={!canEdit}
            SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t(labels + 'middleware') },
              renderValue: !relay && !byInstance ? () => t(editor + 'unknown') : undefined }} onChange={e => edit({ relay: e.target.value })}>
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
                onChange={(_, yes) => edit({ linked: yes ? [...linked, output.id] : linked.filter(id => id !== output.id) })} />} />)}
          </Stack>
        </PropertyRow>}
        {fromInput && !direct && canEdit && !eligible.length &&
          <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'directNeedsOutput')}</Box>}
        {kind === 'load' && !relayBlock && original.length > 1 && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(editor + 'multiSource')}</Box>}
        {kind === 'load' && (extracts.length > 0 || newInput) && <PropertyRow label={t(editor + 'feeds')}>
          <Stack>
            {newInput && <FormControlLabel label={legName(t, leg, 'source')} sx={checkSx} control={<Checkbox size="small" checked disabled />} />}
            {extracts.map(l => <FormControlLabel key={l.id} label={legName(t, l)}
              sx={checkSx}
              control={<Checkbox size="small" checked={inputs.includes(l.id)}
                disabled={!canEdit || required.has(l.id) || (type === 'direct' &&
                  (l.source_application_id !== source || inputs.length === 1 && inputs[0] === l.id))}
                onChange={(_, yes) => edit({ inputs: type === 'direct' ? [l.id] : yes ? [...inputs, l.id] : inputs.filter(i => i !== l.id) })} />} />)}
          </Stack>
        </PropertyRow>}
        {delivery && graph.messages && (relayBlock || type === 'direct') &&
          <MessagePanel key={delivery.output_leg_id} catalog={graph.messages} interfaceId={data.id} outputId={delivery.output_leg_id}
            canManage={canManage} after={live.after}
            onOpen={messageId => live.leave(() => onMapping({ messageId }))} />}
        {leg?.shared_leg_id && <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
          <Button onClick={() => showShared(true)}>{t(editor + 'shared')} · {leg.shared_leg_name}</Button>
          {canManage && !relayBlock &&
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
