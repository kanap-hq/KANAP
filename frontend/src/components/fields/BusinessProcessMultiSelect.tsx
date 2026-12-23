import React from 'react';
import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { useLookupPicker } from '../../hooks/useLookupPicker';
import { FieldLabel } from '../design';
import MultiChoiceField, { lookupFieldProps } from './MultiChoiceField';
import { businessProcessOptionLabel, type BusinessProcessLookupOption } from './businessProcessOption';

type BusinessProcess = BusinessProcessLookupOption;

type Props = {
  value: string[];
  onChange: (ids: string[]) => void;
  label?: string;
  helperText?: React.ReactNode;
  error?: boolean;
  disabled?: boolean;
  hideLabel?: boolean;
  textFieldSx?: SxProps<Theme>;
};

export default function BusinessProcessMultiSelect({
  value,
  onChange,
  label: labelProp,
  helperText,
  error,
  disabled,
  hideLabel = false,
  textFieldSx,
}: Props) {
  const { t } = useTranslation('common');
  const label = labelProp ?? t('selects.businessProcesses');
  const naked = hideLabel || label === '';
  // Processes searched as the user types; the chosen ones keep their labels (one batch read).
  const picker = useLookupPicker<BusinessProcess>({ endpoint: '/business-processes/lookup', value });

  const control = (
    <MultiChoiceField<BusinessProcess>
      {...lookupFieldProps(picker.autocomplete)}
      options={picker.options}
      value={picker.selected}
      // A chosen process whose name is still loading cannot be dropped by an edit meanwhile.
      disabled={disabled || picker.hydrating}
      onChange={(newValue) => {
        picker.remember(newValue);
        onChange(newValue.map((opt) => opt.id));
      }}
      getOptionLabel={(option) => picker.label(option, (o) => o.name ?? '')}
      getOptionKey={(option) => option.id}
      renderOption={(option) => businessProcessOptionLabel(option)}
      sx={textFieldSx}
      ariaLabel={label || undefined}
      placeholder={t('selects.selectBusinessProcesses')}
      helperText={helperText}
      error={error}
      noOptionsText={picker.loading ? t('selects.loading') : t('selects.noBusinessProcessesFound')}
    />
  );

  if (naked || !label) return control;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', width: '100%' }}>
      <FieldLabel>{label}</FieldLabel>
      {control}
    </Box>
  );
}
