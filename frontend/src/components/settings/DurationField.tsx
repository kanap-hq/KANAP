import React from 'react';
import { MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { useLeaveGuard } from '../../hooks/leaveGuard';
import { useLocale } from '../../i18n/useLocale';
import { SettingField } from './SettingField';
import { SETTINGS_NOTHING_SAVED, type SettingsAutosave } from './useSettingsAutosave';
import { useRequestedValues } from './useRequestedValues';

/** The units a duration is typed in. Seconds only show a value of the file that no unit holds whole. */
export type DurationUnit = 'minutes' | 'hours' | 'days';
type ShownUnit = DurationUnit | 'seconds';

// A press of the pointer under way, until its click has gone through: a link of the menu pressed
// while a question is due must get its click, which a dialog opened at the field's blur would take.
let pressing = false;
let afterPressing: Array<() => void> = [];
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => {
    pressing = true;
  }, true);
  const released = () => {
    // After the click that follows the release, whatever handles it.
    window.setTimeout(() => {
      pressing = false;
      const waiting = afterPressing;
      afterPressing = [];
      waiting.forEach((resume) => resume());
    }, 0);
  };
  document.addEventListener('pointerup', released, true);
  document.addEventListener('pointercancel', released, true);
}
/** Resolves once no press of the pointer is under way. */
const afterPress = () => (pressing ? new Promise<void>((resume) => { afterPressing.push(resume); }) : Promise.resolve());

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
   * Asked once per entry before it is sent (a shorter retention), when the field is left: false
   * keeps the stored value, nothing is sent. Resolves to whether to send.
   */
  confirm?: (value: number | null) => Promise<boolean>;
}

type Entry = { text: string; unit: ShownUnit };

/**
 * A duration of a settings page (settings-pages.md §4): a whole number and its unit, on
 * `SettingField`. The value is in seconds, in and out, shown in the largest unit that holds it
 * whole. Empty, the default shows in grey with its unit; emptying the field goes back to the default
 * (null).
 *
 * The number and its unit are one field. It is sent when the focus leaves the pair, or on Enter in
 * the number; moving between the number and the unit, or opening the list of units (drawn outside
 * the field), sends nothing. A pair outside the bounds is refused under the field and never sent.
 * What shows comes from one source: the stored value, or the entry being made (text and unit
 * together); once the pair is left and saved, the stored value shows in its own form ("72 hours"
 * reads "3 days"). Escape drops an entry whose save has not started, whatever it waits for (the
 * confirmation, another field's save): the stored value shows again and nothing is sent. With
 * `confirm`, the entry is confirmed once, before it is queued: nothing is under way meanwhile, and
 * no other question is asked for that entry while it is open.
 *
 * An entry not sent yet is a change the page has not saved, from its first character: the page
 * warns before a reload, and leaving it (a link, the browser's way back) sends the entry first.
 * The window losing the focus while the field keeps it is not leaving the field: nothing is sent.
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
}: DurationFieldProps) {
  const { t } = useTranslation(['common']);
  const locale = useLocale();
  const requested = useRequestedValues();
  const shownDefault = durationParts(defaultValue, units);
  const stored = value === null ? null : durationParts(value, units);
  const storedText = stored ? String(stored.amount) : '';
  const storedUnit: ShownUnit = stored?.unit ?? shownDefault.unit;
  // The entry being made, text and unit together; null: the stored value shows.
  const [entry, setEntry] = React.useState<Entry | null>(null);
  const entryRef = React.useRef(entry);
  entryRef.current = entry;
  const pairRef = React.useRef<HTMLDivElement | null>(null);
  // The focus is in the pair (the number, the unit, or the list of units while it is open).
  const focusedRef = React.useRef(false);
  const menuOpenRef = React.useRef(false);
  // The save of the current entry: queued (its seconds and whether it was dropped), or started.
  const ticketRef = React.useRef<{ seconds: number | null; dropped: boolean; started: boolean } | null>(null);
  // The seconds the person confirmed for the current entry: not asked again until it changes.
  const confirmedRef = React.useRef<{ seconds: number | null } | null>(null);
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

  // The stored value changed (an answer, someone else's change): it shows, unless the pair has the
  // focus; left, the pair shows it in its own form.
  React.useEffect(() => {
    if (focusedRef.current) return;
    setEntry(null);
    setProblem(null);
  }, [value]);

  // A question is open for the current entry: no other one is asked for it.
  const askingRef = React.useRef(false);
  // The question asked while the page sends everything was just cancelled: leaving stops.
  const cancelledRef = React.useRef(false);
  // The last entry whose question was answered no.
  const refusedRef = React.useRef<Entry | null>(null);

  /** The save queued and not started is dropped: it will send nothing. Nothing waits for the field. */
  const dropQueued = () => {
    const ticket = ticketRef.current;
    if (ticket && !ticket.started) ticket.dropped = true;
    ticketRef.current = null;
    autosave.type(field, null);
  };

  /** Back to the stored value: the entry is dropped, with its queued save. */
  const putBack = () => {
    dropQueued();
    confirmedRef.current = null;
    setEntry(null);
    setProblem(null);
  };

  /** The request of a ticket: refused, the stored value shows again. */
  const request = async (ticket: { seconds: number | null; dropped: boolean; started: boolean }) => {
    if (ticket.dropped) return SETTINGS_NOTHING_SAVED;
    ticket.started = true;
    try {
      return await requested.send(field, ticket.seconds, () => save(ticket.seconds));
    } catch (failure) {
      if (!isTransientSaveFailure(failure) && ticketRef.current === ticket) putBack();
      throw failure;
    }
  };

  /**
   * The entry on screen as it would be sent: its seconds, or null when nothing is to be sent
   * (refused on the screen, its save queued or sent already, the value the server holds).
   */
  const sendable = (current: Entry): { seconds: number | null } | null => {
    const seconds = parse(current.text, current.unit);
    if (seconds === 'bounds' || seconds === 'whole') {
      setProblem(seconds);
      return null;
    }
    setProblem(null);
    if (ticketRef.current && Object.is(ticketRef.current.seconds, seconds)) return null;
    if (Object.is(seconds, requested.held(field, valueRef.current))) return null;
    return { seconds };
  };

  /** Asks once for an entry that needs it: false when refused or another question is open. */
  const confirmed = async (current: Entry, seconds: number | null): Promise<boolean> => {
    if (!confirm || (confirmedRef.current && Object.is(confirmedRef.current.seconds, seconds))) return true;
    if (askingRef.current) return false;
    askingRef.current = true;
    let accepted: boolean;
    try {
      accepted = await confirm(seconds);
    } finally {
      askingRef.current = false;
    }
    // Changed or dropped while the question was open: that entry is no longer the one on screen.
    if (entryRef.current !== current) return false;
    if (!accepted) {
      refusedRef.current = current;
      putBack();
      return false;
    }
    confirmedRef.current = { seconds };
    return true;
  };

  /**
   * What waits for the page while an entry is being made: it counts as a change not sent (the page
   * warns before a reload, its links send it first). Run only when the page sends everything.
   */
  const pendingEntry = async () => {
    const current = entryRef.current;
    const next = current ? sendable(current) : null;
    if (!current || !next) return SETTINGS_NOTHING_SAVED;
    if (!(await confirmed(current, next.seconds))) {
      // Cancelled while the page sends everything (a link of the app): the move stops there.
      if (refusedRef.current === current) {
        cancelledRef.current = true;
        window.setTimeout(() => { cancelledRef.current = false; }, 0);
      }
      return SETTINGS_NOTHING_SAVED;
    }
    const ticket = { seconds: next.seconds, dropped: false, started: false };
    ticketRef.current = ticket;
    return request(ticket);
  };

  /** A new entry: what was queued for the previous one is dropped, and its confirmation with it. */
  const edit = (next: Entry) => {
    const ticket = ticketRef.current;
    if (ticket && !ticket.started) ticket.dropped = true;
    ticketRef.current = null;
    confirmedRef.current = null;
    setProblem(null);
    setEntry(next);
    // Back to the value the server holds, in any unit ("120 minutes" for 2 hours, emptied back to
    // the default): nothing would go, so nothing waits for the page, as `sendable` decides.
    const same = Object.is(parse(next.text, next.unit), requested.held(field, valueRef.current));
    autosave.hold(field, same ? null : pendingEntry);
  };

  const onNumber = (typed: string) => {
    // A value of the file in seconds is typed over in the smallest unit offered.
    edit({ text: typed, unit: unit === 'seconds' ? units[0] : unit });
  };

  const onUnit = (next: DurationUnit) => edit({ text, unit: next });

  /** Sends the entry (the pair was left, or Enter): refused on the screen, confirmed once, queued once. */
  const submit = async () => {
    const current = entryRef.current;
    if (!current || askingRef.current) return;
    const next = sendable(current);
    if (!next) {
      // Refused, or nothing to send: nothing waits for the field any more (a queued save stays).
      if (!ticketRef.current) autosave.type(field, null);
      return;
    }
    if (confirm && !(confirmedRef.current && Object.is(confirmedRef.current.seconds, next.seconds))) {
      // Nothing is under way while the person reads the question.
      autosave.type(field, null);
      if (!(await confirmed(current, next.seconds))) return;
    }
    const ticket = { seconds: next.seconds, dropped: false, started: false };
    ticketRef.current = ticket;
    autosave.choose(field, () => request(ticket));
  };

  /** The focus left the pair: the entry goes, and the stored value shows in its own form once saved. */
  /** The entry needs its question before it goes (or the question is open). */
  const questionDue = () => {
    if (!confirm || locked) return false;
    if (askingRef.current) return true;
    const current = entryRef.current;
    if (!current) return false;
    const seconds = parse(current.text, current.unit);
    if (seconds === 'bounds' || seconds === 'whole') return false;
    if (ticketRef.current && Object.is(ticketRef.current.seconds, seconds)) return false;
    if (Object.is(seconds, requested.held(field, valueRef.current))) return false;
    return !(confirmedRef.current && Object.is(confirmedRef.current.seconds, seconds));
  };

  // Leaving the page through its links with a question due asks it here, before the page goes:
  // confirmed, the entry goes and the move goes on; cancelled, the person stays on the page.
  useLeaveGuard(() => cancelledRef.current || questionDue(), async () => {
    if (cancelledRef.current) return false;
    const current = entryRef.current;
    if (askingRef.current || !current) return !askingRef.current;
    const next = sendable(current);
    if (!next) return true;
    if (!(await confirmed(current, next.seconds))) return false;
    await submit();
    return true;
  });

  const leave = async () => {
    focusedRef.current = false;
    const current = entryRef.current;
    // A question due waits for the press under way: a click on a link goes through first.
    if (questionDue()) await afterPress();
    await submit();
    if (current && entryRef.current === current && Object.is(parse(current.text, current.unit), valueRef.current)) setEntry(null);
  };

  const onBlur = (event: React.FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (menuOpenRef.current || (next && pairRef.current?.contains(next))) return;
    // The window lost the focus and the field is still the document's active element: the entry
    // waits for the person to come back.
    if (!next && pairRef.current?.contains(document.activeElement)) return;
    void leave();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Escape in the open list of units closes the list only: its modal stops the key there.
    if (locked) return;
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      void submit();
      return;
    }
    // Escape drops an entry whose save has not started; once started, it does nothing.
    if (event.key !== 'Escape' || !entryRef.current || ticketRef.current?.started) return;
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
          <Stack
            ref={pairRef}
            direction="row"
            alignItems="center"
            spacing={1}
            onKeyDown={onKeyDown}
            onFocus={() => {
              focusedRef.current = true;
            }}
            onBlur={onBlur}
          >
            <TextField
              variant="standard"
              value={text}
              placeholder={number(shownDefault.amount)}
              onChange={(event) => onNumber(event.target.value)}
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
                onOpen={() => {
                  menuOpenRef.current = true;
                  focusedRef.current = true;
                }}
                // The list gives the focus back to the unit when it closes, still in the pair (the
                // theme turns that off for the menus of buttons). Should the focus land outside the
                // pair all the same, no blur says so: the pair is left once the list has closed.
                MenuProps={{ disableRestoreFocus: false }}
                onClose={() => {
                  menuOpenRef.current = false;
                  window.setTimeout(() => {
                    const pair = pairRef.current;
                    if (!pair || !focusedRef.current || menuOpenRef.current || pair.contains(document.activeElement)) return;
                    void leave();
                  }, 0);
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
