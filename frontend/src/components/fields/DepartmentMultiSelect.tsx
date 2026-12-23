import { useTranslation } from 'react-i18next';
import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { FieldLabel } from '../design';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import { formatItemRef } from '../../utils/item-ref';
import { useLookupPicker } from '../../hooks/useLookupPicker';
import { OptionLabel } from './OptionWithHint';
import MultiChoiceField, { lookupFieldProps } from './MultiChoiceField';

type Department = { id: string; name: string; company_id?: string | null; item_number?: number | null };

type DepartmentMultiSelectProps = {
  label?: string;
  value: string[];
  onChange: (value: string[]) => void;
  companyId?: string | null;
  disabled?: boolean;
  placeholder?: string;
  size?: 'small' | 'medium';
  /** Kept for callers; departments are not year-scoped. */
  year?: number;
  hideLabel?: boolean;
  textFieldSx?: SxProps<Theme>;
};

export default function DepartmentMultiSelect({
  label: labelProp,
  value,
  onChange,
  companyId,
  disabled,
  placeholder,
  size = 'medium',
  hideLabel = false,
  textFieldSx,
}: DepartmentMultiSelectProps) {
  const { t } = useTranslation(['master-data', 'common']);
  const label = labelProp ?? t('common:selects.departments');
  const naked = hideLabel || label === '';
  // The company's departments, searched as the user types; nothing before a company is chosen.
  const picker = useLookupPicker<Department>({
    endpoint: '/departments/lookup',
    scope: { company_id: companyId || null },
    enabled: !!companyId,
    value: value || [],
  });
  const selected = picker.selected;
  const isDisabled = disabled || !companyId || picker.hydrating;

  const control = (
    <MultiChoiceField<Department>
      {...lookupFieldProps(picker.autocomplete)}
      options={picker.options}
      value={selected}
      onChange={(next) => {
        picker.remember(next);
        onChange(next.map((department) => department.id));
      }}
      getOptionLabel={(option) => picker.label(option, (o) => o.name ?? '')}
      getOptionKey={(option) => option.id}
      renderOption={(option) => (
        <OptionLabel
          label={option.name}
          trailing={option.item_number ? (
            <Box component="span" sx={{ fontFamily: MONO_FONT_FAMILY, fontVariantNumeric: 'tabular-nums' }}>
              {formatItemRef('department', option.item_number)}
            </Box>
          ) : null}
        />
      )}
      placeholder={
        !companyId
          ? t('departments.selectCompanyFirst')
          : (placeholder ?? (naked ? t('common:selects.notSet') : t('common:selects.allDepartments')))
      }
      size={size}
      sx={textFieldSx}
      ariaLabel={label || undefined}
      disabled={isDisabled}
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
