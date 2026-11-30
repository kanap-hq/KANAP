import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../fields/MultiChoiceField';
import { reportFilterSelectSx } from './ReportLayout';

export type ExclusionOption = { id: string; label: string };

/**
 * The values a report leaves out (lines, accounts, dimension values): a multiple-choice field
 * whose long list draws only the rows in view. The options load when the list first opens
 * (`onFirstOpen`), not with the report: most reports are read without excluding anything. A
 * picked value keeps its name while its list reloads (another year, another scope).
 */
export default function ReportExclusionPicker({
  options,
  loading,
  value,
  onChange,
  onFirstOpen,
  label,
  inFilter = false,
  placeholder,
  noOptionsText,
  minWidth = 260,
}: {
  options: ExclusionOption[] | undefined;
  loading: boolean;
  value: readonly string[];
  onChange: (ids: string[]) => void;
  onFirstOpen?: () => void;
  /** The field's name: its label, or only its accessible name inside a `ReportFilter` (`inFilter`). */
  label: string;
  inFilter?: boolean;
  placeholder: string;
  noOptionsText: string;
  /** The field's width, outside a `ReportFilter`. */
  minWidth?: number;
}) {
  const { t } = useTranslation(['ops']);
  const [opened, setOpened] = useState(false);
  const known = useRef(new Map<string, ExclusionOption>());
  const list = useMemo(() => options ?? [], [options]);
  const selected = useMemo(() => {
    list.forEach((option) => known.current.set(option.id, option));
    if (value.length === 0) return [];
    return value.map((id) => known.current.get(id)).filter((option): option is ExclusionOption => Boolean(option));
  }, [value, list]);

  return (
    <MultiChoiceField<ExclusionOption>
      size="small"
      windowed
      options={list}
      value={selected}
      loading={loading}
      loadingText={t('reports.shared.loadingData')}
      onOpen={() => {
        if (!opened) {
          setOpened(true);
          onFirstOpen?.();
        }
      }}
      onChange={(next) => onChange(next.map((option) => option.id))}
      getOptionLabel={(option) => option.label}
      getOptionKey={(option) => option.id}
      isOptionEqualToValue={(option, other) => option.id === other.id}
      placeholder={placeholder}
      noOptionsText={noOptionsText}
      {...(inFilter
        ? { ariaLabel: label, sx: reportFilterSelectSx }
        : { label, InputLabelProps: { shrink: true }, fullWidth: false, sx: { width: minWidth } })}
    />
  );
}
