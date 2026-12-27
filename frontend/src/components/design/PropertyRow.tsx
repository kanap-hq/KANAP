import React from 'react';
import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { drawerFieldValueSx } from '../../theme/formSx';
import { FieldLabel, mergeSx } from './FieldLabel';
import { MissingDescription, useInvalidControls } from './invalidControls';
import InfoHint from '../workspace/InfoHint';

/** What a person types in or picks from; a switch takes the name only in a row without such a field. A check box, a radio or a button keeps its own. */
const FIELDS = 'input:not([aria-hidden="true"]), textarea:not([aria-hidden="true"]), [role="combobox"]:not(input)';
const SWITCH = '.MuiSwitch-input';
const NOT_A_FIELD = /^(hidden|checkbox|radio|button|submit|reset|file|image)$/;
/** On a control a row named: the row's label id, and the `aria-labelledby` the control had before. */
const NAMED = 'data-row-named';
const BEFORE = 'data-row-named-before';

/** Its own `aria-label`, `<label>`, or an `aria-labelledby` naming something else (MUI's Select may name only itself). */
function hasName(control: HTMLElement) {
  return !!control.getAttribute('aria-label')
    || !!(control as HTMLInputElement).labels?.length
    || (control.getAttribute('aria-labelledby') ?? '').split(/\s+/).some((id) => id && id !== control.id);
}

/**
 * Names the field of a row after the row's label when it has no name of its own. With several unnamed
 * fields none is named: one label would not tell them apart. Only what the row added is taken back.
 * Runs after every render, as `useInvalidControls`.
 */
function useFieldName(ref: React.RefObject<HTMLElement | null>, labelId: string) {
  React.useLayoutEffect(() => {
    const fields = Array.from(ref.current?.querySelectorAll<HTMLElement>(FIELDS) ?? [])
      .filter((control) => control.matches(SWITCH) || !NOT_A_FIELD.test((control as HTMLInputElement).type ?? ''));
    fields.forEach((control) => {
      if (control.getAttribute(NAMED) !== labelId) return;
      if (control.getAttribute('aria-labelledby') === labelId) {
        const before = control.getAttribute(BEFORE);
        if (before) control.setAttribute('aria-labelledby', before);
        else control.removeAttribute('aria-labelledby');
      }
      control.removeAttribute(NAMED);
      control.removeAttribute(BEFORE);
    });
    const typed = fields.filter((control) => !control.matches(SWITCH));
    const unnamed = (typed.length ? typed : fields).filter((control) => !hasName(control));
    if (unnamed.length !== 1) return;
    unnamed[0].setAttribute(BEFORE, unnamed[0].getAttribute('aria-labelledby') ?? '');
    unnamed[0].setAttribute(NAMED, labelId);
    unnamed[0].setAttribute('aria-labelledby', labelId);
  });
}

type PropertyRowProps = {
  children: React.ReactNode;
  helperText?: React.ReactNode;
  /** One sentence the person reads once, in a tooltip beside the label, in place of a help line. */
  hint?: string;
  label: React.ReactNode;
  labelSx?: SxProps<Theme>;
  /**
   * A check found the field missing (Create on a record being created): its label turns red with an alert icon after it and its
   * control says `aria-invalid`, described by "Missing". The page drops it once the field holds a value.
   */
  missing?: boolean;
  required?: boolean;
  sx?: SxProps<Theme>;
  valueSx?: SxProps<Theme>;
};

type PropertyGroupProps = {
  children: React.ReactNode;
  sx?: SxProps<Theme>;
};

export function PropertyRow({
  children,
  helperText,
  hint,
  label,
  labelSx,
  missing = false,
  required = false,
  sx,
  valueSx,
}: PropertyRowProps) {
  const valueRef = React.useRef<HTMLDivElement | null>(null);
  const descriptionId = React.useId();
  useInvalidControls(valueRef, missing, descriptionId);
  const labelId = React.useId();
  useFieldName(valueRef, labelId);
  // The id goes on the text alone when a mark follows it, so the name has no asterisk and no "Missing".
  const marked = required || missing;
  const fieldLabel = (
    <FieldLabel id={marked ? undefined : labelId} required={required} missing={missing} sx={labelSx}>
      {marked ? <span id={labelId}>{label}</span> : label}
    </FieldLabel>
  );
  return (
    <Box
      // A new record's Tab goes from its title through the required rows (`PortfolioDetailWorkspaceShell`).
      data-required-field={required ? '' : undefined}
      sx={mergeSx(
        {
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          py: '5px',
        },
        sx,
      )}
    >
      {hint ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {fieldLabel}
          <InfoHint text={hint} />
        </Box>
      ) : (
        fieldLabel
      )}
      <Box
        ref={valueRef}
        sx={mergeSx(
          drawerFieldValueSx,
          // Bordered fields must not stretch across a wide content tab. 480px
          // matches the KanapDialog paper, so dialogs and drawers are unaffected.
          // A text field fills its row like the selects; `:where` leaves the last word to its own `sx`.
          (theme) => ({ color: theme.palette.kanap.text.primary, maxWidth: 480, ':where(&) > :where(.MuiTextField-root)': { width: '100%' } }),
          valueSx,
        )}
      >
        {children}
      </Box>
      {missing ? <MissingDescription id={descriptionId} /> : null}
      {helperText ? (
        <Box
          sx={(theme) => ({
            mt: '1px',
            fontSize: 12,
            lineHeight: 1.35,
            color: theme.palette.kanap.text.tertiary,
          })}
        >
          {helperText}
        </Box>
      ) : null}
    </Box>
  );
}

export function PropertyGroup({ children, sx }: PropertyGroupProps) {
  return (
    <Box
      sx={mergeSx(
        (theme) => ({
          padding: '6px 18px 8px',
          '& + &': {
            borderTop: `1px solid ${theme.palette.kanap.border.soft}`,
            marginTop: '6px',
            paddingTop: '10px',
          },
        }),
        sx,
      )}
    >
      {children}
    </Box>
  );
}
