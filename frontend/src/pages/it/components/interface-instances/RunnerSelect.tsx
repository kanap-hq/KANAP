import React from 'react';
import { Autocomplete, TextField } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { interfaceAccessMeta } from '../../../../auth/useInterfaceQuery';
import OptionWithHint from '../../../../components/fields/OptionWithHint';
import { PropertyRow } from '../../../../components/design';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import useDebouncedValue from '../../../../hooks/useDebouncedValue';
import { LOOKUP_DEBOUNCE_MS, narrowToText } from '../../../../hooks/useLookupPicker';
import { drawerAutocompleteListboxSx } from '../../../../theme/formSx';
import { editor } from '../interface-flow/flow';
import { deploymentText } from './labels';
import { form } from './model';
import type { BindingEnd, Place } from './types';

type JobRunners = { deployments: BindingEnd[]; servers: Array<{ id: string; name: string }> };
type Row = Place & { group: string };
const nameOf = (place: Place) => place.name;

/** Where a job runs: the deployments it reads or feeds first, then any other one, then the servers. */
export default function RunnerSelect({ value, own, environment, withheld, disabled, onChange }: {
  value: Place | null; own: Place[]; environment: string; disabled?: boolean;
  /** It runs on a server the person may not read. */
  withheld?: boolean;
  onChange: (place: Place | null) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const label = t(form + 'runner');
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const q = useDebouncedValue(text.trim(), LOOKUP_DEBOUNCE_MS);
  const { data, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['interface-job-runners', environment, q],
    queryFn: async ({ signal }) =>
      (await api.get<JobRunners>('/interfaces/job-runners', { params: { environment, q: q || undefined }, signal })).data,
    enabled: open, meta: interfaceAccessMeta, placeholderData: keepPreviousData,
  });
  const found = [
    ...(data?.deployments ?? []).map((d): Place => ({ kind: 'deployment', id: d.id, name: deploymentText(t, d.application_name, d) })),
    ...(data?.servers ?? []).map((s): Place => ({ kind: 'server', id: s.id, name: s.name })),
  ].filter((place) => !own.some((d) => d.id === place.id));
  // The server also matches what a name does not show, a hostname for instance: only a pending search is narrowed here.
  const others = isPlaceholderData || q !== text.trim() ? narrowToText(found, text, nameOf) : found;
  if (value && !text && ![...own, ...others].some((place) => place.id === value.id)) others.unshift(value);
  const group = (name: string, places: Place[]): Row[] => places.map((place) => ({ ...place, group: t(form + name) }));
  const options = [
    ...group('runnerOwn', narrowToText(own, text, nameOf)),
    ...group('runnerApplications', others.filter((place) => place.kind === 'deployment')),
    ...group('runnerServers', others.filter((place) => place.kind === 'server')),
  ];
  return (
    <PropertyRow label={label}>
      <Autocomplete<Place>
        fullWidth
        open={open}
        onOpen={() => setOpen(true)}
        onClose={() => { setOpen(false); setText(''); }}
        options={options}
        value={value}
        disabled={disabled || withheld}
        loading={isFetching}
        loadingText={t('common:selects.loadingEllipsis')}
        noOptionsText={t('common:filters.noResults')}
        filterOptions={(rows) => rows}
        groupBy={(row) => (row as Row).group}
        getOptionLabel={nameOf}
        getOptionKey={(row) => row.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        onInputChange={(_, typed, reason) => { if (reason === 'input' || reason === 'clear') setText(typed); }}
        onChange={(_, row) => onChange(row && { kind: row.kind, id: row.id, name: row.name })}
        ListboxProps={{ sx: drawerAutocompleteListboxSx }}
        // The names (an application, its environment, its companies) are longer than the field.
        slotProps={{ popper: { placement: 'bottom-start', style: { width: 'max-content', minWidth: 240, maxWidth: 'min(420px, 90vw)' } }, paper: { sx: { border: '1px solid', borderColor: 'kanap.border.default' } } }}
        renderOption={(props, row) => <OptionWithHint key={row.id} optionProps={props} label={row.name} />}
        renderInput={(params) => (
          <TextTooltip cutOnly title={open ? null : value?.name} sx={{ display: 'block', width: '100%' }}>
            <TextField {...params} variant="standard" placeholder={t(withheld ? form + 'runnerHidden' : disabled ? editor + 'unknown' : form + 'runnerPlaceholder')}
              inputProps={{ ...params.inputProps, 'aria-label': label }} />
          </TextTooltip>
        )}
      />
    </PropertyRow>
  );
}
