import React from 'react';
import { TextField, TextFieldProps } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { decimalMark, formatDecimal } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { marksOf, readTypedNumber } from '../../i18n/typedNumber';

/**
 * Groups the integer part with spaces; a typed separator and trailing zeros are kept ("1.", "400.10").
 * `value` uses a point. `decimalSeparator` is only what the field shows.
 */
function formatWithSpaces(value: string | number | null | undefined, decimalSeparator: '.' | ',' = '.'): string {
  if (value === '' || value == null) return '';
  const str = typeof value === 'number' ? String(value) : value;
  const neg = str.startsWith('-');
  const raw = neg ? str.slice(1) : str;
  const dot = raw.indexOf('.');
  const intPart = (dot >= 0 ? raw.slice(0, dot) : raw).replace(/\s+/g, '');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const shown = dot >= 0 ? `${grouped}${decimalSeparator}${raw.slice(dot + 1)}` : grouped;
  return (neg ? '-' : '') + shown;
}

/**
 * A decimal string (a point, no group) held to `decimals`: the point and trailing zeros stay while
 * `decimals > 0`, so "1." can become "1.5"; the decimals beyond are dropped.
 */
function clampDecimals(value: string, decimals: number): string {
  const dot = value.indexOf('.');
  if (dot < 0) return value;
  return decimals > 0 ? value.slice(0, dot + 1 + decimals) : value.slice(0, dot);
}

/** The decimal string a parent receives: '' while nothing (or only a minus) is typed, no trailing point. */
function emittedString(cleaned: string): string {
  const trimmed = cleaned.endsWith('.') ? cleaned.slice(0, -1) : cleaned;
  return trimmed === '' || trimmed === '-' ? '' : trimmed;
}

/**
 * The value at rest, as the application writes amounts in the interface language: 18,000 in
 * English, 18.000 in German and Spanish, 18 000 in French with the narrow space of the language.
 * `null` for a shape the field does not know:
 * the input form shows then. The form returned is only ever shown, never read back as a value.
 */
function restPresentation(value: unknown, locale: string, decimals: number): string | null {
  if (value === '' || value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? formatDecimal(value, locale, decimals) : null;
  if (typeof value === 'string') {
    if (value.trim() === '') return '';
    const n = Number(clampDecimals(value.replace(/\s+/g, ''), decimals));
    return Number.isFinite(n) ? formatDecimal(n, locale, decimals) : null;
  }
  return null;
}

export type FormattedNumberFieldProps = TextFieldProps & {
  /** Decimals kept while typing (default 2, amounts); extra ones are dropped. */
  decimals?: number;
  /**
   * What `onChange` carries in `event.target.value`: a JS number (default, amounts), or the cleaned
   * decimal string (point separator, no group spaces, minus kept, '' when empty) for values that must
   * stay exact, such as quantities, prices and working days.
   */
  emit?: 'number' | 'string';
  /**
   * The decimal mark the field shows. When omitted, the mark of the application language: a comma
   * in French, German and Spanish, a point in English. What `onChange` emits still uses a point.
   */
  decimalSeparator?: '.' | ',';
  /**
   * For an amount read at a glance (the budget tab's annual amount): while the field is not
   * focused it shows the value as the application writes amounts in the interface language
   * (18,000 in English, 18.000 in German and Spanish, 18 000 in French), as the column cards do.
   * On focus the field goes back to the input form (thousands grouped with spaces, the decimal
   * mark of the language, trailing zeros as typed) and on blur back to the language. What
   * `onChange` emits stays the cleaned input, whatever the form shown: a focus or a blur sends
   * nothing. Off by default, so the exact quantities and prices keep the input form at all times.
   */
  restAsLocale?: boolean;
};

type Emitted = { value: number | string } | null;

/**
 * A number typed or pasted, read with the marks of the interface language (`readTypedNumber`).
 * While it is typed with the other mark (`12,5` on its way to `12,500` in English), the text stays
 * as typed; leaving the field writes it as the field does. A text that is no number ("12k") is never
 * cut to its digits: the value the field had comes back, and a message names what was refused until
 * the next input.
 *
 * Forwards the ref so a tooltip can describe the field, as it does for a TextField.
 */
const FormattedNumberField = React.forwardRef<HTMLDivElement, FormattedNumberFieldProps>(function FormattedNumberField({
  value,
  onChange,
  inputProps,
  InputLabelProps,
  onFocus,
  onBlur,
  onKeyDown,
  error,
  helperText,
  decimals = 2,
  emit = 'number',
  decimalSeparator,
  restAsLocale = false,
  ...rest
}, ref) {
  const locale = useLocale();
  // An explicit mark wins. With none, the application language decides.
  const separator = decimalSeparator ?? decimalMark(locale);
  const { t } = useTranslation('common');
  const [text, setText] = React.useState<string>('');
  // The typed text that is no number, until the field is left (then `refused` names it).
  const unreadableRef = React.useRef<string | null>(null);
  const [refused, setRefused] = React.useState<string | null>(null);
  // What the field held when the typing began: a text that is no number gives it back.
  const heldRef = React.useRef(value);
  // The field is being edited, so it shows the input form. A change means it too: in a browser an
  // edit cannot arrive unfocused, and the input form is what the next keystroke reads.
  const [focused, setFocused] = React.useState(false);
  // The value this field last sent. When the parent hands it back, the text the user typed stays as
  // typed ("400.10", "1."), instead of being rewritten from the parent's form of the same value.
  const emittedRef = React.useRef<Emitted>(null);
  const separatorRef = React.useRef(separator);
  // Tab selects the whole field, then the input form replaces the form at rest and the browser drops the selection:
  // it is put back, or the digits typed would follow the former amount.
  const selectedOnFocus = React.useRef<HTMLInputElement | null>(null);
  React.useLayoutEffect(() => {
    if (focused) selectedOnFocus.current?.select();
    selectedOnFocus.current = null;
  }, [focused]);

  React.useEffect(() => {
    const separatorChanged = separatorRef.current !== separator;
    separatorRef.current = separator;
    const emitted = emittedRef.current;
    if (!separatorChanged && emitted && sameValue(value, emitted.value, emit)) return;
    emittedRef.current = null;

    if (value === '' || value == null) {
      setText('');
      return;
    }

    if (typeof value === 'number' || typeof value === 'string') {
      setText(formatWithSpaces(value, separator));
      return;
    }

    if (Array.isArray(value)) {
      setText(formatWithSpaces(value.join(''), separator));
      return;
    }

    // Unsupported value shapes (e.g. objects) fall back to empty string.
    setText('');
    // `emit` is fixed for the life of a field. A separator change reformats the same value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, separator]);

  const read = (raw: string) => {
    const marks = marksOf(locale);
    return readTypedNumber(raw, separator === marks.decimal ? marks : { decimal: separator, group: null }, decimals);
  };

  const emitValue = (e: React.ChangeEvent<HTMLInputElement>, asString: string) => {
    const next: number | string = emit === 'string' ? asString : asString === '' ? '' : Number(asString);
    emittedRef.current = { value: next };
    const synthetic = { ...e, target: { ...e.target, value: next as any } } as React.ChangeEvent<HTMLInputElement>;
    (onChange as any)?.(synthetic);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!focused) {
      heldRef.current = value;
      setFocused(true);
    }
    setRefused(null);
    const raw = String(e?.target?.value ?? '');
    const typed = read(raw);
    unreadableRef.current = typed.kind === 'unreadable' ? raw : null;
    if (typed.kind === 'unreadable') {
      setText(raw);
      emitValue(e, heldRef.current == null ? '' : String(heldRef.current));
      return;
    }
    const cleaned = typed.kind === 'empty' ? (raw.trim().startsWith('-') ? '-' : '') : clampDecimals(typed.value, decimals);
    // A mark that may still turn out to group thousands stays as typed until the field is left.
    setText(typed.kind === 'number' && typed.foreign ? raw : formatWithSpaces(cleaned, separator));
    emitValue(e, emittedString(cleaned));
  };

  /** The field is left, or Enter gives its value: the text takes the field's form. */
  const settle = () => {
    if (unreadableRef.current != null) {
      setRefused(unreadableRef.current.trim());
      unreadableRef.current = null;
      const held = heldRef.current;
      setText(typeof held === 'number' || typeof held === 'string' ? formatWithSpaces(held, separator) : '');
    } else if (emittedRef.current) {
      const typed = read(text);
      if (typed.kind === 'number' && typed.foreign) setText(formatWithSpaces(clampDecimals(typed.value, decimals), separator));
    }
  };

  // At rest, `restAsLocale` shows the value as the language writes amounts; focused, or off, the
  // input form. The form shown never feeds a value: `onChange` carries the cleaned input, and focus
  // and blur send nothing.
  const restText = restAsLocale && !focused ? restPresentation(value, locale, decimals) : null;

  return (
    <TextField
      {...rest}
      ref={ref}
      InputLabelProps={{ shrink: true, ...(InputLabelProps as any) }}
      value={restText ?? text}
      onChange={handleChange}
      error={error || refused != null}
      helperText={refused != null ? t('messages.notANumber', { text: refused }) : helperText}
      onFocus={(e) => {
        heldRef.current = value;
        const field = e.target as HTMLInputElement;
        if (restAsLocale && field.value && field.selectionStart === 0 && field.selectionEnd === field.value.length) selectedOnFocus.current = field;
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        settle();
        setFocused(false);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') settle();
        onKeyDown?.(e);
      }}
      inputProps={{ inputMode: 'decimal', ...inputProps }}
    />
  );
});

export default FormattedNumberField;

/** The parent's value is the one this field sent: same string, or the same number. */
function sameValue(value: unknown, emitted: number | string, emit: 'number' | 'string'): boolean {
  const blank = value === '' || value == null;
  if (emitted === '') return blank;
  if (blank) return false;
  if (emit === 'string') return String(value) === emitted;
  return Number(value) === emitted;
}
