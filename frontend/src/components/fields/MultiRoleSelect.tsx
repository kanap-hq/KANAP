import React from 'react';
import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from './MultiChoiceField';
import api from '../../api';
import { FieldLabel } from '../design';
import { roleDescription, roleLabel } from '../../utils/roleLabel';

// `/roles` returns the lock flags with the row. They decide whether the stored English name is translated.
type Role = {
  id: string;
  role_name: string;
  role_description: string | null;
  is_system?: boolean;
  is_built_in?: boolean;
  /** False when the reader may not give this role to a person who does not hold it yet. */
  grantable?: boolean;
};

const isContactRole = (role: Role) => !!role.is_system && role.role_name.trim().toLowerCase() === 'contact';

export default function MultiRoleSelect({
  label: labelProp,
  value,
  onChange,
  disabled,
  error,
  helperText,
  required,
  hideLabel = false,
  textFieldSx,
  heldRoleIds,
}: {
  label?: string;
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
  error?: boolean;
  helperText?: React.ReactNode;
  required?: boolean;
  hideLabel?: boolean;
  textFieldSx?: SxProps<Theme>;
  /**
   * The roles the person already holds: they stay selectable. The other roles the reader may not
   * give (`grantable: false` from `/roles`) are shown disabled.
   */
  heldRoleIds?: string[];
}) {
  const { t, i18n } = useTranslation('common');
  const label = labelProp ?? t('selects.roles');
  const naked = hideLabel || label === '';
  // A hidden label still names the field for assistive technology; the placeholder must not.
  const ariaLabel = naked && label ? label : undefined;
  const { data, isLoading } = useQuery({
    queryKey: ['roles'],
    queryFn: async () => {
      const res = await api.get<{ items: Role[] }>('/roles');
      return res.data.items;
    },
  });

  const language = i18n.resolvedLanguage || i18n.language;
  const options: Role[] = React.useMemo(() => {
    // Contact is the absence of a role: the server takes it out of the list, so it is not offered.
    const list = (data ?? []).filter((role) => !isContactRole(role) || (heldRoleIds ?? []).includes(role.id));
    return list.sort((a, b) => roleLabel(a, t).localeCompare(roleLabel(b, t), language, { sensitivity: 'base' }));
  }, [data, heldRoleIds, t, language]);

  const selectedRoles = React.useMemo(
    () => options.filter((o) => value.includes(o.id)),
    [options, value]
  );

  const control = (
    <MultiChoiceField<Role>
      options={options}
      getOptionLabel={(o) => roleLabel(o, t)}
      getOptionKey={(o) => o.id}
      value={selectedRoles}
      onChange={(newRoles) => onChange(newRoles.map((r) => r.id))}
      disabled={disabled}
      loading={isLoading}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionDisabled={(o) => o.grantable === false && !(heldRoleIds ?? []).includes(o.id)}
      getOptionHint={(o) => roleDescription(o, t)}
      required={required}
      sx={textFieldSx}
      placeholder={naked ? t('selects.notSet') : undefined}
      ariaLabel={ariaLabel}
      error={error}
      helperText={helperText}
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
