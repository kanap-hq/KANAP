import React from 'react';
import { MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { useLocale } from '../../i18n/useLocale';
import { SettingField } from './SettingField';
import type { SettingsAutosave } from './useSettingsAutosave';
import { useRequestedValues } from './useRequestedValues';

/** The units a duration is typed in. Seconds only show a value of the file that no unit holds whole. */
export type DurationUnit = 'minutes' | 'hours' | 'days';
type ShownUnit = DurationUnit | 'seconds';

const UNIT_SECONDS: Record<ShownUnit, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86_400 };

/** The number, as the number fields of the settings pages (the limits of Kad). */
export const DURATION_NUMBER_WIDTH = 240;
/**
 * The unit list: its longest word in the four languages and the arrow of the list. Measured in Inter
 * at 13 px: "Stunden" 51 px, "Minuten" 50 px, "minutos" 49 px, "minutes" 49 px, "heures" 42 px; the
 * arrow takes 24 px.
 */
export const DURATION_UNIT_WIDTH = 96;

/** A duration in the largest of `units` that holds it whole ("7 days", "90 minutes"), else in seconds. */
export function durationParts(seconds: number, units: readonly DurationUnit[]): { amount: number; unit: ShownUnit } {
  const largestFirst = [...units].sort((a, b) => UNIT_SECONDS[b] - UNIT_SECONDS[a]);
  const unit = largestFirst.find((candidate) => seconds % UNIT_SECONDS[candidate] === 0);
  return unit ? { amount: seconds / UNIT_SECONDS[unit], unit } : { amount: seconds, unit: 'seconds' };
}

export interface DurationFieldProps {
  /** The page's autosave and the field's name in it. */
  autosave: SettingsAutosave;
  field: string;
  label: string;
  /** One sentence in a tooltip beside the label. */
  hint?: string;
  /** The value set here, or the file's when `locked`, in seconds; null while the default applies (the field is empty). */
  value: number | null;
  /** The value that applies when the field is empty, in seconds: shown in grey, with its unit. */
  defaultValue: number;
  /** The bounds of a value set here, in seconds: outside them the reason shows under the field and nothing is sent. */
  min: number;
  max: number;
  /** The units offered (minutes, hours, days); a single one shows as text, without a list. */
  units: readonly DurationUnit[];
  /** Set in the configuration file: the file's value, read-only, in seconds when no unit holds it whole. */
  locked?: boolean;
  /** The configuration file sets a value that cannot be read: a line under the field says it is ignored. */
  fileUnreadable?: boolean;
  /** The server's refusal of the last value sent, under the field (the stored value shows again). */
  error?: string | null;
  /** Sends a value (seconds, or null: back to the default). Rejects as the page's save does. */
  save: (value: number | null) => Promise<unknown>;
  /**
   * Asked before a value is sent (a shorter retention): false keeps the stored value, nothing is
   * sent. Resolves to whether to send.
   */
  confirm?: (value: number | null) => Promise<boolean>;
  /**
   * Sent only when the field is left (`hold`), never at a pause of typing: a value that asks a
   * confirmation is confirmed once.
   */
  hold?: boolean;
}

/**
 * A duration of a settings page (settings-pages.md §4): a whole number and its unit, on
 * `SettingField`. The value is in seconds, in and out, shown in the largest unit that holds it
 * whole. Empty, the default shows in grey with its unit; emptying the field goes back to the default
 * (null). The number is sent at a pause of typing, the unit when chosen (both when the field is left
 * with `hold`). A value outside the bounds is refused under the field and never sent.
 *
 * The number and the unit on screen always come from one source: the stored value, or the entry
 * being made (text and unit together). The stored value shows again, in its own form ("72 hours"
 * saved reads "3 days"), once the field is left. Escape drops an entry not sent yet: the stored value
 * shows again and nothing is sent; once sent, Escape does nothing. With `confirm`, nothing is under
 * way before the person confirms: the field asks when it is left, then sends.
 */
export function DurationField({
  autosave,
  field,
  label,
  hint,
  value,
  defaultValue,
  min,
  max,
  units,
  locked = false,
  fileUnreadable = false,
  error,
  save,
  confirm,
  hold = false,
}: DurationFieldProps) {
  const { t } = useTranslation(['common']);
  const locale = useLocale();
  const requested = useRequestedValues();
  const shownDefault = durationParts(defaultValue, units);
  const stored = value === null ? null : durationParts(value, units);
  const storedText = stored ? String(stored.amount) : '';
  const storedUnit: ShownUnit = stored?.unit ?? shownDefault.unit;
  // The entry being made, text and unit together; null: the stored value shows.
  const [entry, setEntry] = React.useState<{ text: string; unit: ShownUnit } | null>(null);
  const entryRef = React.useRef(entry);
  entryRef.current = entry;
  const focusedRef = React.useRef(false);
  // A save of the entry waits in the page's autosave and has not started; one has started.
  const waitingRef = React.useRef(false);
  const startedRef = React.useRef(false);
  const [problem, setProblem] = React.useState<'bounds' | 'whole' | null>(null);
  const valueRef = React.useRef(value);
  valueRef.current = value;

  const text = entry?.text ?? storedText;
  const unit = entry?.unit ?? storedUnit;

  const number = (amount: number) => new Intl.NumberFormat(locale).format(amount);
  const unitWord = (shown: ShownUnit, count: number) => t(`common:durationField.units.${shown}`, { count });
  const spoken = (seconds: number) => {
    const parts = durationParts(seconds, units);
    return `${number(parts.amount)} ${unitWord(parts.unit, parts.amount)}`;
  };

  /** The seconds of a text in a unit: null for empty, else a number or why it is refused. */
  const parse = (typed: string, inUnit: ShownUnit): number | null | 'bounds' | 'whole' => {
    const trimmed = typed.trim();
    if (!trimmed) return null;
    if (/^\d+[.,]\d+$/.test(trimmed)) return 'whole';
    if (!/^\d+$/.test(trimmed)) return 'bounds';
    const seconds = Number(trimmed) * UNIT_SECONDS[inUnit];
    return seconds < min || seconds > max ? 'bounds' : seconds;
  };
  const secondsOf = (current: { text: string; unit: ShownUnit } | null) => (current ? parse(current.text, current.unit) : valueRef.current);

  // The stored value changed (an answer, someone else's change): it shows, unless an entry is
  // being made in the field; left, the field shows it in its own form.
  React.useEffect(() => {
    if (focusedRef.current) return;
    setEntry(null);
    setProblem(null);
  }, [value]);

  /** Back to the stored value: the entry is dropped. */
  const putBack = () => {
    setEntry(null);
    setProblem(null);
  };

  const send = (seconds: number | null) => async () => {
    waitingRef.current = false;
    startedRef.current = true;
    try {
      return await requested.send(field, seconds, () => save(seconds));
    } catch (failure) {
      if (!isTransientSaveFailure(failure)) putBack();
      throw failure;
    }
  };

  /** The save of an entry, or null: refused on the screen, or the value the server holds. */
  const saveOf = (next: { text: string; unit: ShownUnit }) => {
    const seconds = parse(next.text, next.unit);
    setProblem(seconds === 'bounds' || seconds === 'whole' ? seconds : null);
    if (seconds === 'bounds' || seconds === 'whole' || seconds === requested.held(field, value)) return { seconds: undefined, save: null };
    return { seconds, save: send(seconds) };
  };

  const schedule = (next: { text: string; unit: ShownUnit }, how: 'type' | 'choose') => {
    const { save: pending } = saveOf(next);
    // A field that asks first, or that waits for its exit, is sent when left (`leave`).
    if (hold || confirm) return;
    waitingRef.current = !!pending;
    if (how === 'type') autosave.type(field, pending);
    else autosave.choose(field, pending);
  };

  const onNumber = (typed: string) => {
    // A value of the file in seconds is typed over in the smallest unit offered.
    const inUnit = unit === 'seconds' ? units[0] : unit;
    const next = { text: typed, unit: inUnit };
    startedRef.current = false;
    setEntry(next);
    schedule(next, 'type');
  };

  const onUnit = (next: DurationUnit) => {
    const changed = { text, unit: next as ShownUnit };
    startedRef.current = false;
    setEntry(changed);
    if (hold || confirm) {
      saveOf(changed);
      return;
    }
    schedule(changed, 'choose');
  };

  /** The field is left: a held or confirmed entry goes now, and the stored value shows in its own form. */
  const leave = async () => {
    focusedRef.current = false;
    const current = entryRef.current;
    if (hold || confirm) {
      if (current) {
        const { seconds, save: pending } = saveOf(current);
        if (pending) {
          if (confirm && !(await confirm(seconds ?? null))) {
            putBack();
            return;
          }
          autosave.choose(field, pending);
          return;
        }
      }
    } else {
      autosave.commit();
    }
    // Saved already, or nothing to send: the stored value shows in its own form.
    if (!current || secondsOf(current) === valueRef.current) setEntry(null);
  };

  /** Escape drops an entry not sent yet; once its save has started, it does nothing. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape' || locked || !entryRef.current || startedRef.current) return;
    if (waitingRef.current) {
      waitingRef.current = false;
      autosave.type(field, null);
    }
    putBack();
  };

  const shownError = problem === 'whole'
    ? t('common:durationField.wholeNumber')
    : problem === 'bounds'
      ? t('common:durationField.bounds', { min: spoken(min), max: spoken(max) })
      : error ?? null;
  const typed = text.trim();
  const count = /^\d+$/.test(typed) ? Number(typed) : shownDefault.amount;
  const empty = typed === '';
  const unitLabel = t('common:durationField.unitOf', { label });

  return (
    <SettingField label={label} hint={hint} error={shownError} locked={locked}>
      {({ readOnly, aria }) => (
        <>
          <Stack direction="row" alignItems="center" spacing={1} onKeyDown={onKeyDown}>
            <TextField
              variant="standard"
              value={text}
              placeholder={number(shownDefault.amount)}
              onChange={(event) => onNumber(event.target.value)}
              onFocus={() => {
                focusedRef.current = true;
              }}
              onBlur={() => {
                void leave();
              }}
              error={!!shownError}
              InputProps={{ readOnly }}
              inputProps={{ 'aria-label': label, inputMode: 'numeric', ...aria }}
              sx={{ width: DURATION_NUMBER_WIDTH }}
            />
            {units.length === 1 || locked || unit === 'seconds' ? (
              <Typography sx={{ fontSize: 13, color: empty ? 'kanap.text.tertiary' : 'kanap.text.primary' }}>
                {unitWord(unit, count)}
              </Typography>
            ) : (
              <Select
                variant="standard"
                value={unit}
                readOnly={readOnly}
                onChange={(event) => onUnit(event.target.value as DurationUnit)}
                onClose={() => {
                  if (hold || confirm) void leave();
                  else autosave.commit();
                }}
                SelectDisplayProps={{ 'aria-label': unitLabel } as React.HTMLAttributes<HTMLDivElement>}
                sx={{ width: DURATION_UNIT_WIDTH, fontSize: 13, color: empty ? 'kanap.text.tertiary' : 'kanap.text.primary' }}
              >
                {units.map((option) => (
                  <MenuItem key={option} value={option} sx={{ fontSize: 13 }}>{unitWord(option, count)}</MenuItem>
                ))}
              </Select>
            )}
          </Stack>
          {fileUnreadable && (
            <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary', mt: 0.5 }}>
              {t('common:durationField.fileUnreadable')}
            </Typography>
          )}
        </>
      )}
    </SettingField>
  );
}

export default DurationField;
