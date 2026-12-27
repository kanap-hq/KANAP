import React from 'react';
import { Box, Stack, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useTranslation } from 'react-i18next';
import { PropertyRow } from '../design';
import { visuallyHiddenSx } from '../design/FieldLabel';
import { useSettingsReadOnly } from './SettingsPage';

/** What the field's control needs from the row: draw itself read-only, mark the error and point to it. */
export type SettingFieldControl = {
  readOnly: boolean;
  error: boolean;
  /** The id of the error line, for `aria-describedby`; undefined without an error. */
  errorId?: string;
  /**
   * The two attributes that tie the error to the control, empty without an error: spread them on the
   * focusable element (`inputProps` of a `TextField` or a `Switch`, `SelectDisplayProps` of a
   * `Select`, the `RadioGroup` itself).
   */
  aria: { 'aria-describedby'?: string; 'aria-invalid'?: true };
};

type SettingFieldBaseProps = {
  /** The label, with the unit when the value has one: "Maximum image size (MB)". */
  label: string;
  /** One sentence in a tooltip beside the label: where to find the value of an external system. */
  hint?: string;
  /** Marked with the asterisk of a required field. */
  required?: boolean;
  /** The refusal of the value typed or chosen, under the field. The stored value stays meanwhile. */
  error?: string | null;
};

/** The control drawn with the row's read-only state and the attributes to wire. */
type SettingFieldRender = (control: SettingFieldControl) => React.ReactNode;

export type SettingFieldProps = SettingFieldBaseProps & (
  | {
    locked?: false;
    /**
     * The control (`TextField variant="standard"`, `Select`), 32 px drawn by the theme. Its placeholder
     * shows an example of the expected shape, or the default that applies when it is empty. A function
     * receives the read-only state of the page and the error to wire; a plain element (`input`) given
     * as is gets `aria-describedby` and `aria-invalid` from the field.
     */
    children: React.ReactNode | SettingFieldRender;
  }
  | {
    /**
     * The value is set in the configuration file: the control is read-only and a grey line with a
     * lock says so under it, in its description (with the hint and the refusal). Only a render
     * function draws the control read-only, so a locked field takes no other child.
     */
    locked: boolean;
    children: SettingFieldRender;
  }
);

/**
 * A field of a settings page (design-ecrans.md §4), on `PropertyRow`: label above (12 px, tertiary),
 * the field at most 480 px, the error under it. On a read-only page the control gets `readOnly`
 * (render function) and the theme draws it on the drawer background, like every read-only field.
 */
export function SettingField({ label, hint, required = false, error, locked = false, children }: SettingFieldProps) {
  const { t } = useTranslation(['common']);
  const readOnly = useSettingsReadOnly() || locked;
  const errorId = React.useId();
  const hintId = React.useId();
  const lockedId = React.useId();
  // A locked control is described by its hint, the lock line and its refusal; otherwise by its refusal.
  const describedBy = [locked && hint ? hintId : null, locked ? lockedId : null, error ? errorId : null]
    .filter(Boolean).join(' ');
  let control: React.ReactNode;
  if (typeof children === 'function') {
    control = children({
      readOnly,
      error: !!error,
      errorId: error ? errorId : undefined,
      aria: describedBy ? { 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true as const } : {}) } : {},
    });
  } else if (error && React.isValidElement<React.HTMLAttributes<HTMLElement>>(children) && typeof children.type === 'string') {
    // A plain element (`input`, `select`) takes the attributes itself. A component (MUI `TextField`,
    // `Select`) would put them on its wrapper, away from the focusable control: it uses the render
    // function and wires `errorId` where its control reads it (`inputProps`).
    const describedBy = [children.props['aria-describedby'], errorId].filter(Boolean).join(' ');
    control = React.cloneElement(children, { 'aria-describedby': describedBy, 'aria-invalid': true });
  } else {
    control = children;
  }
  return (
    <PropertyRow label={label} hint={hint} required={required}>
      {control}
      {locked && hint && (
        // The hint is a tooltip: its text, hidden, describes the control too.
        <Box component="span" id={hintId} sx={visuallyHiddenSx}>{hint}</Box>
      )}
      {locked && (
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ mt: 0.5 }}>
          <LockOutlinedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.text.tertiary' }} />
          <Typography id={lockedId} sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{t('common:connectionCard.setInFile')}</Typography>
        </Stack>
      )}
      {error && (
        <Typography id={errorId} sx={{ fontSize: 12, color: 'kanap.danger', mt: 0.5 }}>{error}</Typography>
      )}
    </PropertyRow>
  );
}

export default SettingField;
