import { environmentLabel } from '../../../utils/applicationEnvironments';
import React, { forwardRef, useImperativeHandle } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, IconButton, InputAdornment, List, ListItem,
  MenuItem, Popover, Select, Stack, TextField } from '@mui/material';
import Add from '@mui/icons-material/Add';
import Edit from '@mui/icons-material/Edit';
import Delete from '@mui/icons-material/Delete';
import Search from '@mui/icons-material/Search';
import ViewColumn from '@mui/icons-material/ViewColumn';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../components/design';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { interfacesApi, type InterfaceMappingRule as Rule, type InterfaceMappingGroup as Group,
  type InterfaceMappingSet, type InterfaceBinding } from '../../../api/endpoints/interfaces';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import type { InterfaceDetail } from '../components/interface-workspace/types';
import { applyChange, editor, getFlow, legName, previewChange, type Flow, type Pair } from '../components/interface-flow/flow';
import { groupName, isDefault, mapping, matches, newRule, path, ruleValues } from '../components/interface-flow/mapping';
import { useEditorChanges } from '../components/interface-flow/useEditorChanges';
import MappingSections from '../components/interface-flow/MappingSections';
import RuleDialog from '../components/interface-flow/RuleDialog';
export { RuleEnvironmentsField } from '../components/interface-flow/RuleDialog';
export { defaultMappingLeg } from '../components/interface-flow/mapping';

export type InterfaceMappingTabHandle = {
  save: () => Promise<boolean>; reset: () => Promise<void>; isDirty: () => boolean;
};
type Props = {
  canManage: boolean; interfaceId: string; data: InterfaceDetail | null; active?: boolean;
  onDirtyChange?: (dirty: boolean) => void; openRuleId?: string | null; outputId?: string | null; onRuleClose?: () => void;
};
type Loaded = { set: InterfaceMappingSet; sets: InterfaceMappingSet[]; groups: Group[]; rules: Rule[]; graph: Flow; bindings: InterfaceBinding[] };
type GroupEdit = { title: string; description?: string | null; id?: string };
type Preview = { fingerprint: string; effects: { instance_id: string | null; added: Pair[]; review: Pair[] }[] };
const columns = { operation_label: 'operation', lifecycle_label: 'lifecycle', environment_scope_label: 'environments', leg_label: 'legScope' };
const storage = 'kanap.interfaces.mappingRuleColumns.hidden';
function hiddenColumns(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storage) || 'null');
    if (Array.isArray(saved)) return saved;
  } catch { /* Local preferences may be unavailable. */ }
  return ['lifecycle_label','environment_scope_label','leg_label'];
}

export default forwardRef<InterfaceMappingTabHandle, Props>(function InterfaceMappingTab({
  interfaceId, data, canManage, onDirtyChange, active = true, openRuleId, outputId, onRuleClose,
}, ref) {
  const { t } = useTranslation(['it','common']);
  const [loaded, setLoaded] = React.useState<Loaded>();
  const [error, fail] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [search, find] = React.useState('');
  const [filter, select] = React.useState('*');
  const [anchor, choose] = React.useState<HTMLElement | null>(null);
  const [hidden, hide] = React.useState(hiddenColumns);
  const [manager, manage] = React.useState(false);
  const [group, editGroup] = React.useState<GroupEdit>();
  const [rule, edit] = React.useState<Rule>();
  const [deleting, remove] = React.useState<'group' | 'rule'>();
  const [review, ask] = React.useState<{ preview: Preview; command: object }>();
  const [dirty, mark] = React.useState(false);
  const confirmDiscard = useEditorChanges(dirty, busy);
  const [refresh, reload] = React.useReducer(n => n+1, 0);
  const [selectedSet, selectSet] = React.useState('');
  const [sameInputs, accept] = React.useState(false);
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  const skipLink = React.useRef<string | null>(null);
  React.useEffect(() => { onDirtyChange?.(dirty || busy); }, [dirty, busy, onDirtyChange]);
  React.useEffect(() => {
    if (!active || dirtyRef.current) return;
    let live = true;
    fail('');
    void (async () => {
      const [sets, bindings, graph] = await Promise.all([interfacesApi.listMappingSets(interfaceId),
        interfacesApi.getBindings(interfaceId), getFlow(interfaceId)]);
      const link = openRuleId && sets.items.length > 1 ? await interfacesApi.getMappingRule(openRuleId) : null;
      const targets = new Set(graph.rules?.filter(r => r.output_leg_id === outputId).map(r => r.mapping_set_id));
      const available = outputId ? sets.items.filter(s => targets.has(s.id)) : sets.items;
      const set = available.find(s => s.id === (outputId ? selectedSet : link?.mapping_set_id))
        ?? available.find(s => s.is_default) ?? available[0] ?? sets.items.find(s => s.is_default) ?? sets.items[0];
      if (!set) { if (live) fail(t(mapping + 'noDefaultSet')); return; }
      const [groups, rules] = await Promise.all([interfacesApi.listMappingGroups(set.id), interfacesApi.listMappingRules(set.id)]);
      if (!live) return;
      const rank = (g: Group) => ['head','item'].indexOf(g.title.toLowerCase());
      groups.items.sort((a,b) => Number(isDefault(b))-Number(isDefault(a)) || rank(a)-rank(b) || a.order_index-b.order_index);
      setLoaded({ set, sets: available, groups: groups.items, rules: rules.items, bindings: bindings.items,
        graph });
      if (openRuleId && skipLink.current !== openRuleId) {
        const linked = rules.items.find(r => r.id === openRuleId);
        if (linked) edit(linked);
        else fail(t(editor + 'gone'));
      }
      skipLink.current = null;
    })().catch(e => { if (live) { setLoaded(undefined); fail(getApiErrorMessage(e, t, t(mapping + 'errors.loadFailed'))); } });
    return () => { live = false; };
  }, [interfaceId, active, refresh, openRuleId, outputId, selectedSet, !!data, t]);

  const close = () => {
    if (openRuleId) { skipLink.current = openRuleId; onRuleClose?.(); }
    edit(undefined); editGroup(undefined); remove(undefined); ask(undefined); mark(false); fail(''); accept(false);
  };
  const cancel = async () => { if (await confirmDiscard()) close(); };
  const submit = async (write: () => Promise<unknown>) => {
    if (!canManage || busy) return false;
    fail(''); setBusy(true);
    try {
      if (await write() === false) return false;
      close(); reload();
      return true;
    } catch (e) {
      ask(undefined);
      fail(getApiErrorMessage(e, t, t(mapping + 'errors.saveFailed')));
      return false;
    } finally { setBusy(false); }
  };
  const multiple = !!rule && rule.target_bindings.length > 1 && new Set(rule.field_legs?.source).size > 1;
  async function save() {
    if (!loaded || !canManage || !active) return false;
    const { graph, set } = loaded;
    if (review) return submit(() => applyChange(review.command, review.preview.fingerprint));
    if (group) {
      if (deleting) return submit(async () => { await interfacesApi.deleteMappingGroup(group.id!); select('*'); });
      if (!group.title.trim()) { fail(t(mapping + 'errors.groupTitleRequired')); return false; }
      const value = { title: group.title, description: group.description || null };
      return submit(() => group.id ? interfacesApi.updateMappingGroup(group.id, value) : interfacesApi.createMappingGroup(set.id, value));
    }
    if (!rule) return true;
    const value = ruleValues(rule);
    if (!deleting) {
      if (!rule.title.trim()) { fail(t(mapping + 'errors.ruleTitleRequired')); return false; }
      if (!rule.operation_kind.trim()) { fail(t(mapping + 'errors.operationRequired')); return false; }
      if (graph.complex_edits && (!rule.target_bindings.length || !rule.field_legs?.target[0]
        || rule.source_bindings.some((_,i) => !rule.field_legs?.source[i]) || (multiple && !sameInputs)
        || [...rule.source_bindings,...rule.target_bindings].some(f => !path(f).trim() || path(f).endsWith('.')))) {
        fail(t(editor + 'checkFields')); return false;
      }
    }
    return submit(async () => {
      if (graph.complex_edits) {
        const command = { operation: 'edit_mapping', interface_id: interfaceId, mapping_set_id: set.id,
          revision: set.revision_number, rule_id: rule.id || null, value: deleting ? null : value,
          field_legs: deleting ? undefined : rule.field_legs, same_inputs: sameInputs || undefined };
        const preview = await previewChange<Preview>(command);
        if (preview.effects.length) { ask({ command, preview }); return false; }
        return applyChange(command, preview.fingerprint);
      }
      if (deleting) return interfacesApi.deleteMappingRule(rule.id);
      if (!rule.id) return interfacesApi.createMappingRule(set.id, value);
      const old = loaded.rules.find(r => r.id === rule.id)!;
      const patch = Object.fromEntries(Object.entries(value).filter(([k,v]) => JSON.stringify(v) !== JSON.stringify(old[k as keyof Rule])));
      if (Object.keys(patch).length) return interfacesApi.updateMappingRule(rule.id, patch);
    });
  }
  useImperativeHandle(ref, () => ({ save, reset: async () => { close(); reload(); }, isDirty: () => dirty || busy }));
  if (!active) return null;
  if (!loaded) return error ? <Alert severity="error">{error}</Alert> : null;
  const { graph, groups, rules, bindings } = loaded;
  const activeIds = new Set(graph.rules?.filter(r => r.output_leg_id === outputId).map(r => r.id));
  const scoped = outputId ? rules.filter(r => activeIds.has(r.id)) : rules;
  const shown = scoped.filter(r => (filter === '*' || (r.group_id || '') === filter)
    && matches(t, r, groups.find(g => g.id === r.group_id), graph, search));
  const allow = canManage && (graph.singlePath || graph.complex_edits);
  const add = (output: string, group: string | null) => {
    const unique = graph.deliveries.length === 1 ? graph.deliveries[0].output_leg_id : '';
    edit(newRule(rules, graph, output || outputId || unique, group, bindings));
  };
  const name = (id: string) => legName(t, graph.legs.find(l => l.id === id));
  const count = (id?: string) => scoped.filter(r => (r.group_id || '') === (id || '')).length;
  const changeColumns = (next: string[]) => {
    hide(next);
    try { localStorage.setItem(storage, JSON.stringify(next)); } catch { /* Session only. */ }
  };
  return <Stack spacing={1.5}>
    {outputId && (graph.deliveries.length > 1 || loaded.sets.length > 1 || rules.length !== scoped.length) && <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap">
      <Box>{t(editor + 'output')} · {name(outputId)}</Box>
      {loaded.sets.length > 1 && <Select variant="standard" value={loaded.set.id}
        inputProps={{ 'aria-label': t(mapping + 'columns.mapping') }} onChange={e => { selectSet(e.target.value); select('*'); }}>
        {loaded.sets.map(set => <MenuItem key={set.id} value={set.id}>{set.name}</MenuItem>)}
      </Select>}
      <Button onClick={() => { select('*'); find(''); onRuleClose?.(); }}>{t(editor + 'clearOutput')}</Button>
    </Stack>}
    {error && !group && !rule && <Alert severity="error">{error}</Alert>}
    <Stack direction="row" useFlexGap flexWrap="wrap" alignItems="center" spacing={1}>
      <TextField type="search" variant="standard" placeholder={t(mapping + 'searchRules')} inputProps={{ 'aria-label': t(mapping + 'searchRules') }}
        value={search} onChange={e => find(e.target.value)} sx={{ flex: '1 1 190px', maxWidth: 330 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 17 }} /></InputAdornment> }} />
      <Box role="status" sx={{ fontSize: 12, color: 'kanap.text.secondary', mr: 'auto' }}>
        {shown.length === scoped.length ? t(mapping + 'ruleCount', { count: scoped.length })
          : t(editor + 'found', { count: shown.length, total: scoped.length })}
      </Box>
      <Select displayEmpty variant="standard" value={filter} onChange={e => select(e.target.value)}
        inputProps={{ 'aria-label': t(mapping + 'columns.group') }} sx={{ maxWidth: 180 }}>
        <MenuItem value="*">{t(mapping + 'allRules')}</MenuItem>
        {[...groups, undefined].map(g => <MenuItem key={g?.id || ''} value={g?.id || ''}>{groupName(t,g)} ({count(g?.id)})</MenuItem>)}
      </Select>
      <TextTooltip asChild title={t(mapping + 'columnsButton')}>
        <IconButton size="small" aria-label={t(mapping + 'columnsButton')} onClick={e => choose(e.currentTarget)}><ViewColumn fontSize="small" /></IconButton>
      </TextTooltip>
      {allow && <>
        <Button variant="action" onClick={() => manage(true)}>{t(mapping + 'manageGroups')}</Button>
        <Button variant="action-primary" startIcon={<Add />} onClick={() => add('', filter === '*' ? groups[0]?.id ?? null : filter || null)}>{t(mapping + 'addRule')}</Button>
      </>}
    </Stack>
    <Popover open={!!anchor} anchorEl={anchor} onClose={() => choose(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
      <Stack sx={{ p: 1.5 }}>{Object.entries(columns).map(([id, key]) => <FormControlLabel key={id}
        label={t(mapping + 'columns.' + key)} control={<Checkbox size="small" checked={!hidden.includes(id)}
          onChange={(_, checked) => changeColumns(checked ? hidden.filter(k => k !== id) : [...hidden, id])} />} />)}
        <Button variant="action" onClick={() => changeColumns(['lifecycle_label','environment_scope_label','leg_label'])}>{t('common:buttons.reset')}</Button>
      </Stack>
    </Popover>
    <MappingSections key={search + '/' + filter} graph={graph} groups={groups} rules={shown} hidden={hidden}
      canManage={allow} onOpen={edit} onAdd={add} />
    {rule && <RuleDialog key={rule.id} rule={rule} graph={graph} rules={rules} groups={groups} bindings={bindings}
      canManage={allow && (graph.complex_edits || rule.origin !== 'assigned')} busy={busy} error={deleting ? '' : error}
      onClose={cancel} onSave={save} onDelete={() => remove('rule')}
      onChange={next => { edit(next); mark(true); accept(false); }}
      onCopy={() => {
        edit({ ...rule, id: '', title: t(mapping + 'copyTitle', { title: rule.title }), rule_key: null,
          order_index: Math.max(0, ...rules.filter(r => r.group_id === rule.group_id).map(r => r.order_index)) + 1 });
        mark(true);
      }}
      confirmation={graph.complex_edits && multiple && <FormControlLabel label={t(editor + 'sameInputs')}
        control={<Checkbox size="small" checked={sameInputs} onChange={(_,checked) => accept(checked)} />} />} />}
    <KanapDialog open={manager} title={t(mapping + 'manageGroupsTitle')} onClose={() => manage(false)}
      onSave={() => undefined} showSave={false} cancelLabel={t('common:buttons.close')}>
      <Button variant="action" startIcon={<Add />} onClick={() => editGroup({ title: '' })}>{t(mapping + 'addGroup')}</Button>
      <List dense>{groups.map(g => <ListItem key={g.id} disableGutters>
        <Box sx={{ flex: 1 }}>{groupName(t,g)}</Box>
        <Box sx={{ color: 'kanap.text.secondary', mr: 1 }}>{t(mapping + 'ruleCount', { count: count(g.id) })}</Box>
        {!isDefault(g) && <>
          <IconButton aria-label={t('common:buttons.edit')} size="small" onClick={() => editGroup(g)}><Edit fontSize="small" /></IconButton>
          <IconButton aria-label={t('common:buttons.delete')} size="small" onClick={() => { editGroup(g); remove('group'); }}><Delete fontSize="small" /></IconButton>
        </>}
      </ListItem>)}</List>
    </KanapDialog>
    {group && !deleting && <KanapDialog open title={t(mapping + (group.id ? 'editGroup' : 'createGroup'))} onClose={cancel}
      onSave={async () => { await save(); }} saveLoading={busy} closeDisabled={busy}>
      {error && <Alert severity="error">{error}</Alert>}
      {(['title','description'] as const).map(key => {
        const label = t(mapping + (key === 'title' ? 'groupTitle' : 'description'));
        return <PropertyRow key={key} label={label} required={key === 'title'}>
          <TextField fullWidth variant="standard" inputProps={{ 'aria-label': label }} value={group[key] || ''}
            onChange={e => { editGroup({ ...group, [key]: e.target.value }); mark(true); }} />
        </PropertyRow>;
      })}
    </KanapDialog>}
    {deleting && <KanapDialog open title={t(mapping + (group ? 'deleteGroupTitle' : 'deleteRuleTitle'))}
      onClose={() => { if (group) close(); else remove(undefined); }} saveVariant="action-danger"
      saveLabel={t('common:buttons.delete')} onSave={async () => { await save(); }} saveLoading={busy} closeDisabled={busy}>
      {error && <Alert severity="error">{error}</Alert>}
      {group ? <>{group.title} · {t(mapping + 'ruleCount', { count: count(group.id) })}. {t(mapping + 'deleteGroupMessage')}</>
        : t(mapping + 'deleteRuleMessage', { title: rule?.title })}
    </KanapDialog>}
    {review && <KanapDialog open title={t(editor + 'review')} onClose={() => ask(undefined)}
      saveLabel={t(mapping + 'apply')} onSave={async () => { await save(); }} saveLoading={busy} closeDisabled={busy}>
      {review.preview.effects.map(effect => <Box key={effect.instance_id || '*'}>
        {effect.instance_id && <Box sx={{ fontWeight: 500 }}>{environmentLabel(t, bindings.find(b => b.interface_instance_id === effect.instance_id)?.environment || '')}</Box>}
        {(['added','review'] as const).map(k => effect[k].map(p =>
          <Box key={p.input_leg_id + p.output_leg_id}>{t(editor + (k === 'review' ? 'reviewInputs' : 'newInput'))} · {name(p.input_leg_id)} → {name(p.output_leg_id)}</Box>))}
      </Box>)}
    </KanapDialog>}
  </Stack>;
});
