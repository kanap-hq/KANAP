import React from 'react';
import { MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import { useLocale } from '../../i18n/useLocale';
import { SettingField } from './SettingField';
import { SETTINGS_NOTHING_SAVED, type SettingsAutosave } from './useSettingsAutosave';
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
  const storedUnit: ShownUnit = stored?.unit ?? shownDefault.unit;
  const draft = useFieldDraft(stored ? String(stored.amount) : '');
  const [unit, setUnit] = React.useState<ShownUnit>(storedUnit);
  const storedUnitRef = React.useRef(storedUnit);
  storedUnitRef.current = storedUnit;
  // The unit follows the stored value (an answer, a value put back), as the number does.
  React.useEffect(() => setUnit(storedUnit), [storedUnit, value]);
  const [invalid, setInvalid] = React.useState(false);

  const number = (amount: number) => new Intl.NumberFormat(locale).format(amount);
  const unitWord = (shown: ShownUnit, count: number) => t(`common:durationField.units.${shown}`, { count });
  const spoken = (seconds: number) => {
    const parts = durationParts(seconds, units);
    return `${number(parts.amount)} ${unitWord(parts.unit, parts.amount)}`;
  };

  /** The seconds of a text in a unit: null for empty, undefined when refused. */
  const parse = (text: string, inUnit: ShownUnit): number | null | undefined => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (!/^\d+$/.test(trimmed)) return undefined;
    const seconds = Number(trimmed) * UNIT_SECONDS[inUnit];
    return seconds < min || seconds > max ? undefined : seconds;
  };

  const putBack = () => {
    draft.revert();
    setUnit(storedUnitRef.current);
  };

  const schedule = (text: string, inUnit: ShownUnit, how: 'type' | 'choose') => {
    const seconds = parse(text, inUnit);
    setInvalid(seconds === undefined);
    const send = seconds === undefined || seconds === requested.held(field, value) ? null : async () => {
      if (confirm && !(await confirm(seconds))) {
        putBack();
        return SETTINGS_NOTHING_SAVED;
      }
      try {
        return await requested.send(field, seconds, () => save(seconds));
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) putBack();
        throw failure;
      }
    };
    if (hold) autosave.hold(field, send);
    else if (how === 'type') autosave.type(field, send);
    else autosave.choose(field, send);
  };

  const onNumber = (text: string) => {
    draft.setDraft(text);
    // A value of the file in seconds is typed over in the smallest unit offered.
    const inUnit = unit === 'seconds' ? units[0] : unit;
    if (inUnit !== unit) setUnit(inUnit);
    schedule(text, inUnit, 'type');
  };

  const onUnit = (next: DurationUnit) => {
    setUnit(next);
    schedule(draft.draft, next, 'choose');
  };

  const shownError = invalid
    ? t('common:durationField.bounds', { min: spoken(min), max: spoken(max) })
    : error ?? null;
  const typed = draft.draft.trim();
  const count = /^\d+$/.test(typed) ? Number(typed) : shownDefault.amount;
  const empty = typed === '';
  const unitLabel = t('common:durationField.unitOf', { label });

  return (
    <SettingField label={label} hint={hint} error={shownError} locked={locked}>
      {({ readOnly, aria }) => (
        <>
          <Stack direction="row" alignItems="center" spacing={1}>
            <TextField
              variant="standard"
              value={draft.draft}
              placeholder={number(shownDefault.amount)}
              onChange={(event) => onNumber(event.target.value)}
              onFocus={draft.onFocus}
              onBlur={() => {
                draft.onBlur();
                autosave.commit();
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
                onClose={() => autosave.commit()}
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
