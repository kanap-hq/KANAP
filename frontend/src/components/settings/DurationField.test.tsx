import React from 'react';
import '../../i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../design';
import { DurationField, durationParts, type DurationFieldProps } from './DurationField';
import { SETTINGS_TEXT_DELAY_MS, useSettingsAutosave } from './useSettingsAutosave';
import { confirmLeave, isLeaveGuarded } from '../../hooks/leaveGuard';

// The waits of the field are the file's clock, moved by hand (`settle`): the pause a typed text waits
// for is run at once instead of spent as real time. Testing Library polls with `waitFor`, which does
// not know Vitest's fake clock: time keeps moving on its own (`shouldAdvanceTime`).
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { vi.useRealTimers(); });

// The number and its unit are one field: sent when the focus leaves the pair or on Enter, never at
// a pause or at a change of unit; Escape drops an entry whose save has not started. What shows comes
// from one source, and once the pair is left and saved it is the stored value in its own form.

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;
const UNITS = ['minutes', 'hours', 'days'] as const;

type Props = Partial<Omit<DurationFieldProps, 'autosave' | 'field'>>;

type Harness = {
  initial: number | null;
  /** The save of the field under test, before the stored value follows. */
  save?: (value: number | null) => Promise<unknown>;
  /** A second field of the page, whose save stays on its way until `finishOther` is called. */
  withOther?: boolean;
} & Props;

let finishOther: () => void = () => undefined;

/** A page whose stored values follow what the server answers, as the query's cache does. */
function Page({ initial, save, withOther, ...props }: Harness) {
  const autosave = useSettingsAutosave();
  const [stored, setStored] = React.useState<number | null>(initial);
  const [other, setOther] = React.useState<number | null>(HOUR);
  return (
    <>
      <DurationField
        autosave={autosave}
        field="session"
        label="Inactivity before sign-out"
        value={stored}
        defaultValue={4 * HOUR}
        min={15 * MINUTE}
        max={30 * DAY}
        units={UNITS}
        save={async (next) => {
          await save?.(next);
          setStored(next);
        }}
        {...props}
      />
      <span data-testid="status">{autosave.status}</span>
      {withOther && (
        <DurationField
          autosave={autosave}
          field="other"
          label="Invitation link"
          value={other}
          defaultValue={DAY}
          min={HOUR}
          max={30 * DAY}
          units={UNITS}
          save={(next) => new Promise<void>((resolve) => {
            finishOther = () => {
              setOther(next);
              resolve();
            };
          })}
        />
      )}
    </>
  );
}

function renderPage(harness: Harness) {
  const view = (next: Harness) => (
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <Page {...next} />
      </KanapDialogProvider>
    </ThemeProvider>
  );
  const result = render(view(harness));
  return { ...result, rerender: (next: Harness) => result.rerender(view(next)) };
}

const number = (name = 'Inactivity before sign-out') => screen.getByRole('textbox', { name }) as HTMLInputElement;
const unitList = (name = 'Inactivity before sign-out') => screen.getByRole('combobox', { name: `Unit of ${name}` });
/** The pause a typed text waits for, run at once on the field's clock. */
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(SETTINGS_TEXT_DELAY_MS + 200); });
/** The focus leaves the pair for the page. */
const leave = (element: Element = number()) => fireEvent.blur(element, { relatedTarget: document.body });
const type = (text: string) => {
  fireEvent.focus(number());
  fireEvent.change(number(), { target: { value: text } });
};

/** Chooses a unit with the mouse: the list opens outside the field, which does not count as leaving. */
async function chooseUnit(label: string, name?: string) {
  const input = number(name);
  fireEvent.mouseDown(unitList(name));
  const listbox = await screen.findByRole('listbox');
  leave(input);
  fireEvent.click(within(listbox).getByRole('option', { name: label }));
  fireEvent.focus(unitList(name));
}

/** The value shown, as "<number> <unit>". */
const shown = () => `${number().value} ${unitList().textContent}`;
const formOf = (seconds: number) => {
  const parts = durationParts(seconds, UNITS);
  return `${parts.amount} ${parts.unit === 'seconds' ? 'seconds' : (parts.amount === 1 ? parts.unit.slice(0, -1) : parts.unit)}`;
};

/** Puts the other field's save on its way: what the field under test queues waits behind it. */
async function occupyTheQueue() {
  fireEvent.focus(number('Invitation link'));
  fireEvent.change(number('Invitation link'), { target: { value: '2' } });
  leave(number('Invitation link'));
  await settle();
}

describe('DurationField', () => {
  it('shows a value in the largest unit that holds it whole', () => {
    expect(durationParts(7 * DAY, UNITS)).toEqual({ amount: 7, unit: 'days' });
    expect(durationParts(90 * MINUTE, UNITS)).toEqual({ amount: 90, unit: 'minutes' });
    expect(durationParts(2 * HOUR, UNITS)).toEqual({ amount: 2, unit: 'hours' });
    expect(durationParts(90, UNITS)).toEqual({ amount: 90, unit: 'seconds' });
    const { rerender } = renderPage({ initial: 7 * DAY });
    expect(shown()).toBe('7 days');
    rerender({ initial: 7 * DAY, value: 90 * MINUTE });
    expect(shown()).toBe('90 minutes');
  });

  it('shows the default in grey with its unit while empty, and empties back to the default', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    type('');
    leave();
    await waitFor(() => expect(save).toHaveBeenCalledWith(null));
    expect(number().value).toBe('');
    expect(number().placeholder).toBe('4');
    expect(unitList().textContent).toBe('hours');
  });

  it('shows a value of the file locked, in seconds when no unit holds it whole', () => {
    renderPage({ initial: 90, locked: true });
    expect(number().value).toBe('90');
    expect(number()).toHaveAttribute('readonly');
    expect(screen.getByText('seconds')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Set in the configuration file')).toBeInTheDocument();
  });

  it('says a value of the file that cannot be read is ignored', () => {
    renderPage({ initial: null, fileUnreadable: true });
    expect(screen.getByText('The value in the configuration file cannot be read and is ignored.')).toBeInTheDocument();
  });

  it('shows a single unit as text, and the refusal of the server under the field', () => {
    renderPage({ initial: 365 * DAY, units: ['days'], defaultValue: 365 * DAY, min: 30 * DAY, max: 3650 * DAY, error: 'Not allowed.' });
    expect(number().value).toBe('365');
    expect(screen.getByText('days')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Not allowed.')).toBeInTheDocument();
  });

  it('sends nothing at a pause of typing, only when the pair is left', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    type('3');
    await settle();
    expect(save).not.toHaveBeenCalled();
    leave();
    await waitFor(() => expect(save).toHaveBeenCalledWith(3 * HOUR));
  });

  it('says a number with decimals is not whole, keeps the bounds sentence for the rest, and sends none', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    for (const typed of ['1,5', '1.5']) {
      type(typed);
      leave();
      expect(await screen.findByText('A whole number.')).toBeInTheDocument();
    }
    for (const typed of ['abc', '-3', '0']) {
      type(typed);
      leave();
      expect(await screen.findByText('From 15 minutes to 30 days.')).toBeInTheDocument();
    }
    await settle();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('DurationField, the number and its unit as one field', () => {
  it('sends 4 hours changed to days then to 1 once, as 1 day: nobody wanted 4 days', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 4 * HOUR, save });
    fireEvent.focus(number());
    await chooseUnit('days');
    await settle();
    expect(save).not.toHaveBeenCalled();
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '1' } });
    leave();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(DAY);
    await waitFor(() => expect(shown()).toBe('1 day'));
  });

  it('sends nothing when 7 days is said again as 168 hours', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 7 * DAY, save });
    fireEvent.focus(number());
    await chooseUnit('hours');
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '168' } });
    leave();
    await settle();
    expect(save).not.toHaveBeenCalled();
    expect(shown()).toBe('7 days');
  });

  it('with the mouse: a unit chosen alone goes once the person clicks elsewhere', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 30 * MINUTE, save });
    await chooseUnit('days');
    await settle();
    expect(save).not.toHaveBeenCalled();
    leave(unitList());
    await waitFor(() => expect(save).toHaveBeenCalledWith(30 * DAY));
  });

  it('refuses a pair that leaves the bounds when left, under the field, without sending', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 45 * MINUTE, save });
    await chooseUnit('days');
    leave(unitList());
    expect(await screen.findByText('From 15 minutes to 30 days.')).toBeInTheDocument();
    await settle();
    expect(save).not.toHaveBeenCalled();
  });

  // Typed in the unit on screen, saved, then read again without a reload: the form a reload shows.
  it.each([
    ['72 hours', 2 * HOUR, '72', '3 days'],
    ['48 hours', 2 * HOUR, '48', '2 days'],
    ['90 minutes', 30 * MINUTE, '90', '90 minutes'],
    ['24 hours', 2 * HOUR, '24', '1 day'],
    ['60 minutes', 30 * MINUTE, '60', '1 hour'],
    ['7 days', 2 * DAY, '7', '7 days'],
  ])('%s reads as the saved value once left', async (_name, initial, typed, form) => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial, save });
    type(typed);
    leave();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(shown()).toBe(form));
  });

  it('on Enter sends while the field keeps the entry whole, then shows the saved form once left', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    type('72');
    fireEvent.keyDown(number(), { key: 'Enter' });
    await waitFor(() => expect(save).toHaveBeenCalledWith(72 * HOUR));
    expect(shown()).toBe('72 hours');
    leave();
    await waitFor(() => expect(shown()).toBe('3 days'));
    expect(save).toHaveBeenCalledTimes(1);
  });
});

/**
 * Every state an entry waits in, crossed with every gesture. At the end, once everything has gone,
 * three invariants hold in each case: what shows is the last value sent (the stored one when nothing
 * went), no entry was sent or confirmed more than once, and nothing is left pending for the page.
 */
describe('DurationField, waits crossed with gestures', () => {
  type Wait = 'typing' | 'queue' | 'confirmed';
  type Gesture = 'Escape' | 'leave' | 'come back and leave' | 'change the unit' | 'Enter';
  const WAITS: Wait[] = ['typing', 'queue', 'confirmed'];
  const GESTURES: Gesture[] = ['Escape', 'leave', 'come back and leave', 'change the unit', 'Enter'];
  const cases = WAITS.flatMap((wait) => GESTURES.map((gesture) => [wait, gesture] as const));

  it.each(cases)('waiting for %s, then %s', async (wait, gesture) => {
    finishOther = () => undefined;
    const initial = 2 * HOUR;
    const sent: Array<number | null> = [];
    const save = vi.fn(async (value: number | null) => { sent.push(value); });
    const confirm = vi.fn(async (_value: number | null) => true);
    renderPage({ initial, save, withOther: true, ...(wait === 'confirmed' ? { confirm } : {}) });

    if (wait !== 'typing') await occupyTheQueue();
    type('5');
    // Not sent yet: pending for the page until a gesture sends it or drops it.
    expect(isLeaveGuarded()).toBe(true);
    // Queued behind the other field's save (confirmed first when the field asks).
    if (wait !== 'typing') {
      leave();
      await settle();
      expect(save).not.toHaveBeenCalled();
    }

    if (gesture === 'Escape') {
      fireEvent.keyDown(number(), { key: 'Escape' });
    } else if (gesture === 'leave') {
      leave();
    } else if (gesture === 'come back and leave') {
      fireEvent.focus(number());
      leave();
    } else if (gesture === 'change the unit') {
      await chooseUnit('days');
      leave(unitList());
    } else {
      fireEvent.focus(number());
      fireEvent.keyDown(number(), { key: 'Enter' });
      leave();
    }
    await settle();
    await act(async () => { finishOther(); });
    await settle();
    leave();
    await settle();

    expect(shown()).toBe(formOf(sent.length ? sent[sent.length - 1]! : initial));
    expect(isLeaveGuarded()).toBe(false);
    expect(new Set(sent).size).toBe(sent.length);
    expect(sent.length).toBeLessThanOrEqual(1);
    const asked = confirm.mock.calls.map(([value]) => value);
    expect(new Set(asked).size).toBe(asked.length);
    if (gesture === 'Escape') expect(sent).toEqual([]);
    else expect(sent).toEqual([gesture === 'change the unit' ? 5 * DAY : 5 * HOUR]);
  });

  it('asks a shorter retention once when the person comes back before it went (another save on its way)', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    const confirm = vi.fn(async (_value: number | null) => true);
    renderPage({ initial: 4 * HOUR, save, confirm, withOther: true });
    await occupyTheQueue();
    type('1');
    leave();
    await settle();
    fireEvent.focus(number());
    leave();
    await settle();
    expect(confirm).toHaveBeenCalledTimes(1);
    await act(async () => { finishOther(); });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it('a confirmation refused or cancelled keeps the stored value and sends nothing', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    const confirm = vi.fn(async (_value: number | null) => false);
    renderPage({ initial: 4 * HOUR, save, confirm });
    type('1');
    leave();
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(HOUR));
    await waitFor(() => expect(shown()).toBe('4 hours'));
    await settle();
    expect(save).not.toHaveBeenCalled();
  });
});

/**
 * An entry started and not sent yet is a change the page has not saved: from its first character
 * until it is sent, refused on the screen or dropped with Escape. One question at most per entry,
 * whatever the focus does while it is open; the window losing the focus is not leaving the field.
 */
describe('DurationField, an entry not sent yet', () => {
  /** A reload warns when the page has something not saved. */
  const reloadWarns = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  /** Typed with the real focus in the field, as a person does. */
  const typeFocused = (text: string) => {
    act(() => number().focus());
    fireEvent.change(number(), { target: { value: text } });
  };

  it('on Enter alone sends once, the focus kept in the field, and the page has nothing pending after', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    typeFocused('72');
    expect(isLeaveGuarded()).toBe(true);
    fireEvent.keyDown(number(), { key: 'Enter' });
    await waitFor(() => expect(save).toHaveBeenCalledWith(72 * HOUR));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(number());
    expect(shown()).toBe('72 hours');
    expect(isLeaveGuarded()).toBe(false);
    expect(reloadWarns()).toBe(false);
  });

  it.each([true, false])('on Enter asks once while the question takes the focus (answer %s), and asks nothing more', async (answer) => {
    const outside = document.body.appendChild(document.createElement('button'));
    const sent: Array<number | null> = [];
    const save = vi.fn(async (value: number | null) => { sent.push(value); });
    // The dialog takes the focus, then the person answers.
    const confirm = vi.fn(async (_value: number | null) => {
      outside.focus();
      await new Promise((resolve) => setTimeout(resolve, 50));
      return answer;
    });
    try {
      renderPage({ initial: 4 * HOUR, save, confirm });
      typeFocused('1');
      fireEvent.keyDown(number(), { key: 'Enter' });
      await settle();
      // Back in the field, then out again: nothing more is asked for that entry.
      act(() => number().focus());
      act(() => outside.focus());
      await settle();
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(sent).toEqual(answer ? [HOUR] : []);
      expect(shown()).toBe(answer ? '1 hour' : '4 hours');
      expect(isLeaveGuarded()).toBe(false);
    } finally {
      outside.remove();
    }
  });

  it('counts as pending from the first character, and Escape or a refusal on the screen ends it', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    typeFocused('5');
    expect(isLeaveGuarded()).toBe(true);
    expect(reloadWarns()).toBe(true);
    await waitFor(() => expect(save).toHaveBeenCalledWith(5 * HOUR));
    save.mockClear();
    typeFocused('6');
    fireEvent.keyDown(number(), { key: 'Escape' });
    expect(isLeaveGuarded()).toBe(false);
    expect(reloadWarns()).toBe(false);
    typeFocused('1.5');
    expect(isLeaveGuarded()).toBe(true);
    leave();
    await settle();
    expect(isLeaveGuarded()).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('a link of the menu sends the entry not left before the page goes, once', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    typeFocused('5');
    let allowed = false;
    await act(async () => { allowed = await confirmLeave(); });
    expect(allowed).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(5 * HOUR);
  });

  it('the way back of the browser (the page goes) sends the entry not left, once', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    const { unmount } = renderPage({ initial: 2 * HOUR, save });
    typeFocused('5');
    unmount();
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(5 * HOUR);
  });

  it('an entry back to the value held waits for nothing, in any unit; a different one still waits', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    const status = () => screen.getByTestId('status').textContent;
    typeFocused('3');
    expect([isLeaveGuarded(), status(), reloadWarns()]).toEqual([true, 'pending', true]);
    await waitFor(() => expect(save).toHaveBeenCalledWith(3 * HOUR));
    save.mockClear();
    typeFocused('4');
    fireEvent.change(number(), { target: { value: '3' } });
    expect([isLeaveGuarded(), status(), reloadWarns()]).toEqual([false, 'idle', false]);
    // The same value said in minutes.
    await chooseUnit('minutes');
    expect(isLeaveGuarded()).toBe(true);
    act(() => number().focus());
    fireEvent.change(number(), { target: { value: '180' } });
    expect([isLeaveGuarded(), status(), reloadWarns()]).toEqual([false, 'idle', false]);
    await settle();
    expect(save).not.toHaveBeenCalled();
  });

  it('a field at its default emptied back waits for nothing; the default typed in waits, as it is sent', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: null, save });
    typeFocused('5');
    fireEvent.change(number(), { target: { value: '' } });
    expect([isLeaveGuarded(), reloadWarns()]).toEqual([false, false]);
    fireEvent.change(number(), { target: { value: '4' } });
    expect([isLeaveGuarded(), reloadWarns()]).toEqual([true, true]);
    await waitFor(() => expect(save).toHaveBeenCalledWith(4 * HOUR));
  });

  it('a shorter value not left is asked once before it goes with the page', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    const confirm = vi.fn(async (_value: number | null) => true);
    renderPage({ initial: 4 * HOUR, save, confirm });
    typeFocused('1');
    await act(async () => { await confirmLeave(); });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(HOUR);
  });

  it('sends nothing when the window loses the focus: the entry waits, still pending, and goes once left', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    typeFocused('3');
    // Another window: the field stays the document's active element.
    fireEvent.blur(number(), { relatedTarget: null });
    expect(document.activeElement).toBe(number());
    await settle();
    expect(save).not.toHaveBeenCalled();
    expect(shown()).toBe('3 hours');
    expect(isLeaveGuarded()).toBe(true);
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '30' } });
    leave();
    await waitFor(() => expect(save).toHaveBeenCalledWith(30 * HOUR));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
  });
});

/**
 * The list of units, chosen with the mouse. It gives the focus back to the unit, in the pair: the
 * next click outside the pair sends the number and the unit together, once. Should the focus be
 * outside the pair once the list has closed, the pair is left. Escape in the list closes the list
 * and keeps the entry; Escape then drops it.
 */
describe('DurationField, the list of units with the mouse', () => {
  /** Opens the list with the mouse, from the number typed with the real focus. */
  async function openTheList(text: string) {
    act(() => number().focus());
    fireEvent.change(number(), { target: { value: text } });
    fireEvent.mouseDown(unitList());
    return screen.findByRole('listbox');
  }

  it('gives the focus back to the unit, sends nothing then, and the next click outside sends the pair once', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    const unit = unitList();
    const listbox = await openTheList('4');
    fireEvent.click(within(listbox).getByRole('option', { name: 'days' }));
    await settle();
    expect(document.activeElement).toBe(unit);
    expect(save).not.toHaveBeenCalled();
    expect(isLeaveGuarded()).toBe(true);
    // A click on the background of the page.
    act(() => unit.blur());
    await waitFor(() => expect(save).toHaveBeenCalledWith(4 * DAY));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(isLeaveGuarded()).toBe(false);
  });

  it('leaves the pair when the list closes with the focus outside it: the pair is sent once', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    const unit = unitList();
    const listbox = await openTheList('4');
    // The focus cannot come back to the unit: it ends on the page once the list is gone.
    const restore = vi.spyOn(unit, 'focus').mockImplementation(() => undefined);
    try {
      fireEvent.click(within(listbox).getByRole('option', { name: 'days' }));
      await settle();
      expect(unit.contains(document.activeElement)).toBe(false);
      await waitFor(() => expect(save).toHaveBeenCalledWith(4 * DAY));
      await settle();
      expect(save).toHaveBeenCalledTimes(1);
      expect(isLeaveGuarded()).toBe(false);
    } finally {
      restore.mockRestore();
    }
  });

  it('Escape in the open list closes it and keeps the entry; Escape then drops it', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderPage({ initial: 2 * HOUR, save });
    const unit = unitList();
    const listbox = await openTheList('4');
    fireEvent.keyDown(within(listbox).getAllByRole('option')[0], { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await settle();
    expect(shown()).toBe('4 hours');
    expect(document.activeElement).toBe(unit);
    expect(isLeaveGuarded()).toBe(true);
    fireEvent.keyDown(unit, { key: 'Escape' });
    expect(shown()).toBe('2 hours');
    expect(isLeaveGuarded()).toBe(false);
    await settle();
    expect(save).not.toHaveBeenCalled();
  });
});
