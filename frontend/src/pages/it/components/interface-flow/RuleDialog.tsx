import React from 'react';
import { Alert, Autocomplete, Box, Button, IconButton, MenuItem, Stack, TextField } from '@mui/material';
import Close from '@mui/icons-material/Close';
import ContentCopy from '@mui/icons-material/ContentCopy';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import type { InterfaceMappingRule as Rule, InterfaceMappingGroup as Group, InterfaceBinding } from '../../../../api/endpoints/interfaces';
import { drawerAutocompleteListboxSx, drawerFieldValueSx, drawerMenuItemSx } from '../../../../theme/formSx';
import { APPLICATION_ENVIRONMENTS, environmentLabel } from '../../../../utils/applicationEnvironments';
import { editor, legName, type Flow } from './flow';
import { origins, groupName, mapping, operations, operationName, fieldKey, path, pathKeys, typeKeys, prefix, type Side } from './mapping';
type EnvironmentOption = { value: string };

const ENVIRONMENT_OPTIONS: readonly EnvironmentOption[] = APPLICATION_ENVIRONMENTS;

const BINDING_TYPE_OPTIONS = [
  'string',
  'number',
  'integer',
  'decimal',
  'boolean',
  'date',
  'datetime',
  'time',
  'object',
  'array',
  'identifier',
  'code',
  'amount',
];
/**
 * The environments a rule applies to. None ticked means every environment the interface declares;
 * an interface that declares none offers nothing to tick.
 */
export function RuleEnvironmentsField({
  options,
  value,
  onChange,
  disabled,
}: {
  options: readonly EnvironmentOption[];
  value: string[];
  onChange: (value: string[]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(['it', 'common']);
  const values = React.useMemo(() => options.map((option) => option.value), [options]);
  const none = values.length === 0;
  return (
    <MultiChoiceField<string>
      size="small"
      options={values}
      value={value}
      onChange={onChange}
      getOptionLabel={(environment) => environmentLabel(t, environment)}
      allLabel={none ? undefined : t('it:workspace.interface.mapping.allDeclaredEnvironments')}
      placeholder={none ? t('it:workspace.interface.mapping.noEnvironments') : undefined}
      ariaLabel={t('it:workspace.interface.mapping.columns.environments')}
      disabled={disabled || none}
      fullWidth
      sx={drawerFieldValueSx}
    />
  );
}

const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(200px,100%),1fr))', gap: 1.5 };
type Props = {
  rule: Rule; rules: Rule[]; groups: Group[]; graph: Flow; bindings: InterfaceBinding[]; canManage: boolean;
  onChange: (rule: Rule) => void; onClose: () => void; onSave: () => Promise<boolean>;
  confirmation: React.ReactNode; onDelete: () => void; onCopy: () => void; error: string; busy: boolean;
};

export default function RuleDialog({ rule, rules, groups, graph, bindings, canManage, onChange,
  onClose, onSave, onDelete, onCopy, error, busy, confirmation }: Props) {
  const { t } = useTranslation(['it','common']);
  const [custom, setCustom] = React.useState(!operations.includes(rule.operation_kind));
  const fresh = React.useRef(!rule.id && !rule.title);
  const locked = !canManage || busy;
  const refs = rule.field_legs ?? { source: [], target: [], place: null };
  const output = refs.target[0] || '';
  const inputs = graph.deliveries.find(d => d.output_leg_id === output)?.input_leg_ids ?? [];
  const choices = origins(graph, output).filter(l => inputs.includes(l.id) || refs.source.includes(l.id));
  const patch = (change: Partial<Rule>) => onChange({ ...rule, ...change });
  // A refused save marks what it waits for on the field itself: the input of a source, an unfinished path.
  const refused = !!error;
  const targets = graph.legs.filter(l => ['direct', 'load'].includes(l.leg_type));
  const name = (id: string) => legName(t, graph.legs.find(l => l.id === id));
  const pick = (label: string, value: string, options: { id: string; name: string }[], set: (s: string) => void, readOnly = false, missing = false) => (
    <PropertyRow label={label} missing={missing}>
      <TextField select variant="standard" fullWidth disabled={locked || readOnly} value={value}
        SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': label } }} onChange={e => set(e.target.value)}>
        {options.map(o => <MenuItem value={o.id} key={o.id} sx={drawerMenuItemSx}>{o.name}</MenuItem>)}
      </TextField>
    </PropertyRow>
  );
  const field = (key: keyof Rule, label: string, multiline = false) => <PropertyRow label={label} key={key} required={key === 'title'}>
    <TextField fullWidth variant="standard" value={rule[key] ?? ''} disabled={locked} multiline={multiline} minRows={multiline ? 2 : undefined}
      inputProps={{ 'aria-label': label }} onChange={e => patch({ [key]: e.target.value || (key === 'title' ? '' : null) })} />
  </PropertyRow>;
  function changeGroup(id: string) {
    const group_id = id || null;
    const change: Partial<Rule> = { group_id };
    if (fresh.current) for (const side of ['source','target'] as const) {
      const key = `${side}_bindings` as const;
      const fields = rule[key];
      if (fields.length === 1 && path(fields[0]) === prefix(rules, output, rule.group_id ?? null, side)) {
        change[key] = [{ ...fields[0], path: prefix(rules, output, group_id, side) }];
      }
    }
    patch(change);
  }
  function fields(side: Side) {
    const key = `${side}_bindings` as const;
    const rows = rule[key];
    const source = side === 'source';
    const options = source ? choices : targets;
    const title = t(mapping + (source ? 'sourcePath' : 'targetPath'));
    const typeLabel = t(mapping + 'dataType');
    const selectOrigin = options.length > 0 && source && (options.length !== 1 || !refs.source.every(Boolean));
    const named = source ? choices.length === 1 && choices[0] : targets.find(l => l.id === output);
    const label = named && !selectOrigin ? title + ' · ' + legName(t, named, side) : title;
    return <Box>
      {rows.map((row, i) => {
        const modify = (keys: string[], value: string) => {
          const k = fieldKey(row, keys);
          const next = { ...row, [k]: value };
          if (!value) delete next[k];
          patch({ [key]: rows.map((r,j) => i === j ? next : r) });
        };
        const type = String(row[fieldKey(row, typeKeys)] ?? '');
        return <Box key={i} sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr) 32px', sm: selectOrigin ? 'minmax(0,1.3fr) minmax(0,2fr) minmax(0,1fr) 32px' : 'minmax(0,3fr) minmax(0,1.25fr) 32px' }, alignItems: 'start', columnGap: 1,
          '& > :not(button)': { gridColumn: { xs: '1', sm: 'auto' } } }}>
          {selectOrigin && pick(t(editor + 'input'), refs.source[i] || '', [
            { id: '', name: t(editor + 'unknown') }, ...options.map(l => ({ id: l.id, name: name(l.id) })),
          ], id => patch({ field_legs: { ...refs, source: rows.map((_, j) => i === j ? id : refs.source[j] || '') } }),
          false, refused && !!refs.target[0] && !refs.source[i])}
          <PropertyRow label={label} missing={refused && (!path(row).trim() || path(row).endsWith('.'))}>
            <TextField fullWidth variant="standard" disabled={locked} inputProps={{ 'aria-label': title + ' ' + (i + 1) }}
              value={path(row)} onChange={e => modify(pathKeys, e.target.value)} />
          </PropertyRow>
          <PropertyRow label={typeLabel}>
            {/* A choice in the list arrives through onChange, typed text through onInputChange. */}
            <Autocomplete freeSolo disabled={locked} options={BINDING_TYPE_OPTIONS} size="small"
              value={type} onChange={(_, v) => modify(typeKeys, v ?? '')}
              inputValue={type} onInputChange={(_, v, reason) => { if (reason !== 'reset') modify(typeKeys, v); }}
              ListboxProps={{ sx: drawerAutocompleteListboxSx } as React.HTMLAttributes<HTMLUListElement>}
              renderInput={params => <TextField {...params} variant="standard" inputProps={{ ...params.inputProps, 'aria-label': typeLabel }} />} />
          </PropertyRow>
          {canManage && <IconButton size="small" sx={{ alignSelf: 'end', mb: 0.75 }} disabled={busy || (!source && rows.length === 1)}
            aria-label={t(mapping + (source ? 'removeSource' : 'removeTarget'), { index: i+1 })} onClick={() =>
              patch({ [key]: rows.filter((_, j) => j !== i), field_legs: { ...refs, [side]: refs[side].filter((_, j) => i !== j) } })}>
            <Close fontSize="small" /></IconButton>}
        </Box>;
      })}
      {canManage && <Button size="small" disabled={busy} onClick={() => patch({
        [key]: [...rows, { path: '' }], field_legs: { ...refs, [side]: [...refs[side], source ? (choices.length === 1 ? choices[0].id : '') : output] },
      })}>+ {t(mapping + (source ? 'addSource' : 'addTarget'))}</Button>}
    </Box>;
  }
  const environments = new Set<string>([...bindings.map(b => b.environment), ...rule.environment_scope ?? []]);
  return <KanapDialog open title={t(mapping + (rule.id ? 'editRule' : 'createRule'))} onClose={onClose}
    showSave={canManage} onSave={async () => { await onSave(); }} saveLoading={busy} closeDisabled={busy}
    sx={{ maxWidth: 660 }}
    notice={error && <Alert severity="error">{error}</Alert>}
    footerLeft={canManage && rule.id && <Stack direction="row" gap={1}>
      <Button variant="action" disabled={busy} startIcon={<ContentCopy />} onClick={onCopy}>{t(editor + 'duplicate')}</Button>
      <Button variant="action-danger" disabled={busy} onClick={onDelete}>{t('common:buttons.delete')}</Button>
    </Stack>}>
    <Stack spacing={1}>
      <Box sx={columns}>
        {field('title', t(mapping + 'ruleTitle'))}
        {pick(t(mapping + 'columns.group'), rule.group_id || '', [...groups.map(g => ({ id: g.id, name: groupName(t,g) })),
          { id: '', name: groupName(t) }], changeGroup)}
      </Box>
      {fields('source')}
      <Box sx={columns}>
        {pick(t(mapping + 'columns.operation'), custom ? '' : rule.operation_kind,
          [...operations.map(op => ({ id: op, name: operationName(t, op) })), { id: '', name: t(mapping + 'operations.other') }],
          op => { setCustom(!op); patch({ operation_kind: op }); })}
        {custom ? field('operation_kind', t(mapping + 'otherOperation')) : <span />}
      </Box>
      {fields('target')}
      {confirmation}
      <Box component="details" open={!!(rule.condition_text || rule.business_rule_text || rule.environment_scope || rule.applies_to_leg_id) || undefined}>
        <Box component="summary" sx={{ color: 'kanap.teal', fontSize: 13, cursor: 'pointer' }}>{t(editor + 'details')}</Box>
        {field('business_rule_text', t(mapping + 'businessRule'), true)}
        <Box sx={columns}>
          {field('condition_text', t(mapping + 'condition'))}
          <PropertyRow label={t(mapping + 'columns.environments')}>
            <RuleEnvironmentsField options={ENVIRONMENT_OPTIONS.filter(e => environments.has(e.value))} disabled={locked}
              value={rule.environment_scope || []}
              onChange={values => patch({ environment_scope: values.length ? values : null })} />
          </PropertyRow>
          {pick(t(mapping + 'columns.lifecycle'), rule.lifecycle, ['active','proposed','deprecated','retired'].map(id => ({
            id, name: t('common:statuses.' + id),
          })), lifecycle => patch({ lifecycle }))}
          {field('rule_key', t(mapping + 'ruleKey'))}
          {field('remarks', t(mapping + 'remarks'))}
        </Box>
        <Box component="details">
          <Box component="summary" sx={{ color: 'kanap.teal', fontSize: 13, cursor: 'pointer' }}>{t(editor + 'implementation')}</Box>
          {field('middleware_rule_text', t(editor + 'technicalRule'), true)}
          <Box sx={columns}>
            {field('example_input', t(editor + 'sampleIn'), true)}
            {field('example_output', t(editor + 'sampleOut'), true)}
            {field('implementation_status', t(editor + 'implementationStatus'))}
            {field('test_status', t(editor + 'testStatus'))}
          </Box>
        </Box>
      </Box>
    </Stack>
  </KanapDialog>;
}
