import React from 'react';
import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { useLookupPicker } from '../../hooks/useLookupPicker';
import { formatUserOption, USERS_LOOKUP_ENDPOINT, useMeOption, withMeFirst, type UserOption } from './userLookup';
import { FieldLabel } from '../design';
import MultiChoiceField, { lookupFieldProps } from './MultiChoiceField';

type User = UserOption;

type UserMultiSelectProps = {
  label?: string;
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
  readOnly?: boolean;
  error?: boolean;
  helperText?: React.ReactNode;
  placeholder?: string;
  required?: boolean;
  size?: 'small' | 'medium';
  hideLabel?: boolean;
  textFieldSx?: SxProps<Theme>;
  /** Ids of the lines that describe the field (its error line, for one). */
  describedBy?: string;
  /** Labels of chosen people the caller already holds: no request to show them. */
  selectedOptions?: UserOption[];
};

export default function UserMultiSelect({
  label: labelProp,
  value,
  onChange,
  disabled,
  readOnly,
  error,
  helperText,
  placeholder,
  required,
  size,
  hideLabel = false,
  textFieldSx,
  describedBy,
  selectedOptions,
}: UserMultiSelectProps) {
  const { t } = useTranslation('common');
  const label = labelProp ?? t('selects.users');
  const naked = hideLabel || label === '';
  const me = useMeOption();
  const myId = me?.id ?? null;
  const picker = useLookupPicker<User>({
    endpoint: USERS_LOOKUP_ENDPOINT,
    value,
    given: selectedOptions,
  });
  const options = React.useMemo(() => withMeFirst(picker.options, me, picker.searching), [picker.options, me, picker.searching]);
  const selected = picker.selected;

  // `…` while a chosen person's name loads, "Value no longer available" when it cannot.
  const formatName = (u: User) => picker.label(u, formatUserOption);

  const control = (
    <MultiChoiceField<User>
      {...lookupFieldProps(picker.autocomplete)}
      options={options}
      value={selected}
      onChange={(newValue) => {
        picker.remember(newValue);
        onChange(newValue.map((u) => u.id));
      }}
      getOptionLabel={(option) => formatName(option)}
      getOptionKey={(option) => option.id}
      size={size}
      renderOption={(option) => (
        <span style={{ fontWeight: 500 }}>
          {formatName(option)}{option.id === myId ? ` ${t('selects.meSuffix')}` : ''}
        </span>
      )}
      separatorAfter={(option) => option.id === myId && !picker.searching}
      required={required}
      sx={textFieldSx}
      ariaLabel={label || undefined}
      placeholder={placeholder ?? (naked ? t('selects.notSet') : undefined)}
      describedBy={describedBy}
      readOnly={readOnly}
      error={error}
      helperText={helperText}
      // A chosen person whose name is still loading cannot be dropped by an edit meanwhile.
      disabled={disabled || picker.hydrating}
      noOptionsText={picker.loading ? t('selects.loading') : t('selects.noUsersFound')}
    />
  );

  if (naked || !label) return control;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', width: '100%' }}>
      <FieldLabel required={required}>{label}</FieldLabel>
      {control}
    </Box>
  );
}
