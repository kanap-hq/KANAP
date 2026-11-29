import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../fields/MultiChoiceField';
import { ReportFilter, reportFilterSelectSx } from './ReportLayout';
import { useHeldChoices } from '../fields/useHeldChoices';

export type AllTickedOption = { id: string; name?: string | null; group?: string };

/**
 * A report filter where every value ticked means every value: in that mode every box is
 * checked, and unticking one keeps the others. Unticking the last one, or ticking the last one
 * missing, goes back to every value (`onChange(null)`). Closed, the filter reads `allLabel` exactly
 * while it is on every value (it sends nothing); otherwise the chosen names, with "+N". Identifiers from a link that the options do not hold
 * stay in the filter and show (`useHeldChoices`). Two options may share an identifier (a status
 * shared by two groups): it is one value.
 */
export default function AllTickedFilter({
  label,
  width,
  options,
  all,
  ids,
  onChange,
  allLabel,
  disabled,
  failed = false,
  grouped = false,
}: {
  label: string;
  width?: number;
  /** Undefined while the values load. */
  options: AllTickedOption[] | undefined;
  all: boolean;
  ids: string[];
  /** The identifiers chosen, or null for every value. */
  onChange: (ids: string[] | null) => void;
  allLabel: string;
  disabled?: boolean;
  /** The values could not be read: the field stops waiting and its list says so. */
  failed?: boolean;
  /** The options carry a group and come sorted by it: the others are listed under its headers. */
  grouped?: boolean;
}) {
  const allIds = useMemo(() => Array.from(new Set((options ?? []).map((option) => option.id))), [options]);
  const shown = all ? allIds : ids;
  const { t } = useTranslation('common');
  const { selected, toIds, isWaiting } = useHeldChoices(options, shown, (id, name) => ({ id, name }), failed);

  return (
    <ReportFilter label={label} width={width} fixedWidth>
      <MultiChoiceField<AllTickedOption>
        size="small"
        options={options ?? []}
        getOptionWaiting={isWaiting}
        loading={!options && !failed}
        loadError={!options && failed ? t('messages.loadFailed') : undefined}
        disabled={disabled}
        value={selected}
        onChange={(next) => {
          const chosen = Array.from(new Set(toIds(next)));
          onChange(chosen.length === 0 || allIds.every((id) => chosen.includes(id)) ? null : chosen);
        }}
        getOptionLabel={(option) => option.name ?? ''}
        getOptionKey={(option) => `${option.group ?? ''}\u0000${option.id}`}
        isOptionEqualToValue={(option, current) => option.id === current.id}
        groupBy={grouped ? (option) => option.group ?? '' : undefined}
        // "All" only while the filter sends nothing: a choice that happens to hold every value
        // offered (a list narrowed by another filter, a link naming them all) reads its names.
        allChosenLabel={all ? allLabel : undefined}
        placeholder={all ? allLabel : undefined}
        ariaLabel={label}
        sx={reportFilterSelectSx}
      />
    </ReportFilter>
  );
}
