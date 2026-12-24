import React from 'react';
import { Autocomplete, Box, IconButton, MenuItem, Select, Stack, TextField } from '@mui/material';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Close from '@mui/icons-material/Close';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { interfaceAccessMeta } from '../../../../auth/useInterfaceQuery';
import { PropertyRow } from '../../../../components/design';
import OptionWithHint from '../../../../components/fields/OptionWithHint';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import useDebouncedValue from '../../../../hooks/useDebouncedValue';
import { LOOKUP_DEBOUNCE_MS, narrowToText } from '../../../../hooks/useLookupPicker';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import type { JobDraft } from './jobWrites';
import { deploymentText, jobContext, placeOf } from './labels';
import { form, outside, ui } from './model';
import RunnerSelect from './RunnerSelect';
import type { BindingEnd, JobChoice } from './types';
import { drawerAutocompleteListboxSx, drawerMenuItemSx } from '../../../../theme/formSx';

export function Choice({
  label,
  value,
  options,
  onChange,
  empty,
  disabled,
}: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onChange: (value: string) => void;
  empty?: string;
  disabled?: boolean;
}) {
  return (
    <PropertyRow label={label}>
      <Select
        fullWidth
        variant="standard"
        displayEmpty
        value={value}
        disabled={disabled}
        SelectDisplayProps={{ 'aria-label': label }}
        onChange={(event) => onChange(String(event.target.value))}
      >
        {empty && <MenuItem sx={drawerMenuItemSx} value="">{empty}</MenuItem>}
        {options.map((o) => (
          <MenuItem sx={drawerMenuItemSx} key={o.id} value={o.id}>
            {o.name}
          </MenuItem>
        ))}
      </Select>
    </PropertyRow>
  );
}

const NEW = 'new';

export function Deployment({
  label,
  value,
  options,
  onChange,
  optional,
  allowExclusion,
  creation,
  disabled,
}: {
  label: string;
  value: string;
  options: BindingEnd[];
  onChange: (value: string) => void;
  /** The deployment the application lacks in this environment, created from the list. */
  creation?: { environment: string; run: () => void };
  optional?: boolean;
  allowExclusion?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation('it');
  return (
    <Choice
      {...{ label, value, disabled }}
      onChange={(next) => (creation && next === NEW ? creation.run() : onChange(next))}
      empty={t(!options.length ? form + 'noDeployment' : optional ? form + 'later' : ui + 'path.choose')}
      options={[
        ...options.map((o) => ({ id: o.id, name: deploymentText(t, o.application_name, o) })),
        ...(creation ? [{ id: NEW, name: t('workspace.asset.assignments.createDeployment', { environment: environmentLabel(t, creation.environment) }) }] : []),
        ...(allowExclusion ? [{ id: outside, name: t(form + 'outOfScope') }] : []),
      ]}
    />
  );
}

export function StatusField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('it');
  const { byField } = useItOpsEnumOptions();
  return (
    <Choice
      {...{ label, value, onChange, disabled }}
      options={offeredCatalogOptions(byField.lifecycleStatus ?? [], value).map((o) => ({
        id: o.code,
        name: catalogOptionLabel(o, t),
      }))}
    />
  );
}

export function TextValue({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <PropertyRow label={label}>
      <TextField
        variant="standard"
        fullWidth
        autoFocus={autoFocus}
        inputProps={{ 'aria-label': label }}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </PropertyRow>
  );
}

/** The reference of an interface, or its beginning: a search, never the name of a job. */
const REFERENCE = /^INT-\d*$/i;

/**
 * The name of a job, with the existing ones offered while it is typed, each with its place and its interfaces: those of
 * the deployments of the box first, then the others. They are found by all that the list shows of them.
 * Choosing one takes that job; a name typed is given when the field is left, or by Enter.
 */
function JobName({ label, value, listed, near, environment, disabled, autoFocus, onTyped, onName, onPick }: {
  label: string; value: string; environment: string; disabled?: boolean; autoFocus?: boolean;
  /** Already in the list: not offered again. */
  listed: string[];
  /** The deployments of the box. */
  near: string[];
  onTyped: (typed: boolean) => void;
  onName: (name: string) => void;
  onPick: (job: JobChoice) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [text, setText] = React.useState(value);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => { setText(value); }, [value]);
  const typed = text.trim();
  const q = useDebouncedValue(typed, LOOKUP_DEBOUNCE_MS);
  const deployments = [...near].sort().join(',');
  const { data, isPlaceholderData } = useQuery({
    queryKey: ['interface-jobs', environment, deployments, q],
    queryFn: async ({ signal }) => (await api.get<{ items: JobChoice[] }>('/interfaces/jobs', { params: { environment, q: q || undefined, deployments: deployments || undefined }, signal })).data,
    enabled: open, meta: interfaceAccessMeta, placeholderData: keepPreviousData, staleTime: 0,
  });
  const found = (data?.items ?? []).filter((job) => !listed.includes(job.id));
  const matching = isPlaceholderData || q !== typed ? narrowToText(found, text, (job) => job.name + ' ' + jobContext(t, job)) : found;
  // Two groups, each in the order of the server.
  const options = [...matching.filter((job) => job.related), ...matching.filter((job) => !job.related)];
  const grouped = options.some((job) => job.related);
  const give = () => {
    if (REFERENCE.test(typed) && typed !== value) {
      setText(value);
      onTyped(false);
      return;
    }
    // A job keeps a name: a field left empty shows it again.
    if (!typed && value) setText(value);
    else if (typed !== value) onName(typed);
  };
  return (
    // On one line: a job named after a long application stays level with its place.
    <PropertyRow
      label={<TextTooltip cutOnly title={label} sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</TextTooltip>}
      labelSx={{ minWidth: 0, maxWidth: '100%' }}
    >
      <Autocomplete<JobChoice, false, true, true>
        fullWidth
        freeSolo
        disableClearable
        open={open && options.length > 0}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        options={options}
        // The text is the value: a job chosen goes to the row at once.
        value={null as unknown as undefined}
        inputValue={text}
        disabled={disabled}
        filterOptions={(rows) => rows}
        groupBy={grouped ? (job) => t(form + (job.related ? 'jobsNear' : 'jobsElsewhere')) : undefined}
        getOptionLabel={(job) => (typeof job === 'string' ? job : job.name)}
        getOptionKey={(job) => (typeof job === 'string' ? job : job.id)}
        onInputChange={(_, next, reason) => {
          if (reason !== 'input') return;
          setText(next);
          onTyped(!!next.trim());
        }}
        onChange={(_, job) => {
          if (typeof job === 'string') return give();
          setText(job.name);
          onPick(job);
        }}
        onBlur={give}
        ListboxProps={{ sx: drawerAutocompleteListboxSx }}
        slotProps={{ popper: { placement: 'bottom-start', style: { width: 'max-content', minWidth: 240, maxWidth: 'min(480px, 90vw)' } }, paper: { sx: { border: '1px solid', borderColor: 'kanap.border.default' } } }}
        renderOption={(props, job) => <OptionWithHint key={job.id} optionProps={props} label={job.name} trailing={jobContext(t, job)} />}
        renderInput={(params) => (
          <TextTooltip cutOnly title={open ? null : text} sx={{ display: 'block', width: '100%' }}>
            <TextField {...params} variant="standard" autoFocus={autoFocus} inputProps={{ ...params.inputProps, 'aria-label': label, maxLength: 200 }}
              placeholder={value || disabled ? undefined : t(form + 'jobSearch')} />
          </TextTooltip>
        )}
      />
    </PropertyRow>
  );
}

/** A job: its name and the place that runs it, which waits for a name. */
export function JobFields({ label, name, listed = [], disabled, added, onTyped, onChange, ...runner }: {
  label?: string; name: string; listed?: string[]; disabled?: boolean;
  /** Just added: its name takes the cursor. */
  added?: boolean;
  /** A name is being typed, or no more. */
  onTyped?: (typed: boolean) => void;
  onChange: (change: Partial<JobDraft>) => void;
} & Omit<React.ComponentProps<typeof RunnerSelect>, 'onChange'>) {
  const { t } = useTranslation('it');
  const [typed, setTyped] = React.useState(false);
  React.useEffect(() => setTyped(false), [name]);
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
      <JobName label={label ?? t(form + 'job')} value={name} listed={listed} near={runner.own.map((place) => place.id)} environment={runner.environment} disabled={disabled} autoFocus={added}
        onTyped={(yes) => { setTyped(yes); onTyped?.(yes); }} onName={(next) => onChange({ name: next })}
        onPick={(job) => onChange({ id: job.id, name: job.name, runner: placeOf(t, job) })} />
      <RunnerSelect {...runner} disabled={disabled || (!name && !typed)} onChange={(place) => onChange({ runner: place })} />
    </Stack>
  );
}

/** One job among those of a box: its fields, then what removes it and what opens its own window. */
export function JobRow({ onRemove, onOpen, ...job }: React.ComponentProps<typeof JobFields> & { onRemove?: () => void; onOpen?: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const action = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <TextTooltip asChild title={label}>
      <IconButton size="small" aria-label={[label, job.name].filter(Boolean).join(' · ')} onClick={onClick}>{icon}</IconButton>
    </TextTooltip>
  );
  return (
    <Stack direction="row" alignItems="end" gap={0.5}>
      <Box sx={{ flex: 1, minWidth: 0 }}><JobFields {...job} /></Box>
      {/* Each button has its place, there or not: a job just written gains the second one. */}
      <Box sx={{ display: 'grid', gridTemplateColumns: '30px 30px', pb: '5px' }}>
        <Box>{onRemove && action(t('common:buttons.remove'), <Close fontSize="small" />, onRemove)}</Box>
        <Box>{onOpen && action(t(form + 'openJob'), <ChevronRight fontSize="small" />, onOpen)}</Box>
      </Box>
    </Stack>
  );
}
