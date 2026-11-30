import React from 'react';
import '../../i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../design';
import { DurationField, durationParts, type DurationFieldProps } from './DurationField';
import { useSettingsAutosave } from './useSettingsAutosave';

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;
const UNITS = ['minutes', 'hours', 'days'] as const;

type Props = Partial<Omit<DurationFieldProps, 'autosave' | 'field'>>;

function Harness(props: Props) {
  const autosave = useSettingsAutosave();
  return (
    <DurationField
      autosave={autosave}
      field="session"
      label="Inactivity before sign-out"
      value={null}
      defaultValue={4 * HOUR}
      min={15 * MINUTE}
      max={30 * DAY}
      units={UNITS}
      save={async () => undefined}
      {...props}
    />
  );
}

function renderField(props: Props = {}) {
  const view = (next: Props) => (
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <Harness {...next} />
      </KanapDialogProvider>
    </ThemeProvider>
  );
  const result = render(view(props));
  return { ...result, rerender: (next: Props) => result.rerender(view(next)) };
}

const number = () => screen.getByRole('textbox', { name: 'Inactivity before sign-out' }) as HTMLInputElement;
const unitList = () => screen.getByRole('combobox', { name: 'Unit of Inactivity before sign-out' });

async function chooseUnit(label: string) {
  fireEvent.mouseDown(unitList());
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: label }));
}

/** A page whose stored value follows what the server answers, as the query's cache does. */
function StoredHarness({ initial, save, ...props }: Props & { initial: number | null }) {
  const autosave = useSettingsAutosave();
  const [stored, setStored] = React.useState<number | null>(initial);
  return (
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
  );
}

function renderStored(initial: number | null, props: Props = {}) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <StoredHarness initial={initial} {...props} />
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

const pause = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });

describe('DurationField', () => {
  it('shows a value in the largest unit that holds it whole', () => {
    expect(durationParts(7 * DAY, UNITS)).toEqual({ amount: 7, unit: 'days' });
    expect(durationParts(90 * MINUTE, UNITS)).toEqual({ amount: 90, unit: 'minutes' });
    expect(durationParts(2 * HOUR, UNITS)).toEqual({ amount: 2, unit: 'hours' });
    expect(durationParts(90, UNITS)).toEqual({ amount: 90, unit: 'seconds' });
    const { rerender } = renderField({ value: 7 * DAY });
    expect(number().value).toBe('7');
    expect(unitList().textContent).toBe('days');
    rerender({ value: 90 * MINUTE });
    expect(number().value).toBe('90');
    expect(unitList().textContent).toBe('minutes');
  });

  it('shows the default in grey with its unit while empty, and empties back to the default', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    const { rerender } = renderField({ save });
    expect(number().value).toBe('');
    expect(number().placeholder).toBe('4');
    expect(unitList().textContent).toBe('hours');
    rerender({ save, value: 2 * HOUR });
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '' } });
    fireEvent.blur(number());
    await waitFor(() => expect(save).toHaveBeenCalledWith(null));
  });

  it('sends the number typed in its unit, in seconds, and the unit when chosen', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderField({ save, value: 2 * HOUR });
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '3' } });
    fireEvent.blur(number());
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(3 * HOUR));
    await chooseUnit('days');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(3 * DAY));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('refuses a value outside its bounds under the field and sends nothing', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderField({ save, value: HOUR });
    fireEvent.focus(number());
    await chooseUnit('minute'); // the list agrees with the number shown (1)
    fireEvent.change(number(), { target: { value: '10' } });
    fireEvent.blur(number());
    expect(await screen.findByText('From 15 minutes to 30 days.')).toBeInTheDocument();
    expect(number()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(number(), { target: { value: '1.5' } });
    fireEvent.blur(number());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(save).not.toHaveBeenCalled();
  });

  it('shows a value of the file locked, in seconds when no unit holds it whole', () => {
    renderField({ value: 90, locked: true });
    expect(number().value).toBe('90');
    expect(number()).toHaveAttribute('readonly');
    expect(screen.getByText('seconds')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Set in the configuration file')).toBeInTheDocument();
  });

  it('says a value of the file that cannot be read is ignored', () => {
    renderField({ fileUnreadable: true });
    expect(screen.getByText('The value in the configuration file cannot be read and is ignored.')).toBeInTheDocument();
  });

  it('shows a single unit as text, and the refusal of the server under the field', () => {
    renderField({ units: ['days'], value: 365 * DAY, defaultValue: 365 * DAY, min: 30 * DAY, max: 3650 * DAY, error: 'Not allowed.' });
    expect(number().value).toBe('365');
    expect(screen.getByText('days')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Not allowed.')).toBeInTheDocument();
  });

  it('with hold, sends only when the field is left, after its confirmation; refused, the stored value comes back', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    const confirm = vi.fn(async (_value: number | null) => false);
    const props: Props = { units: ['days'], value: 365 * DAY, defaultValue: 365 * DAY, min: 30 * DAY, max: 3650 * DAY, hold: true, save, confirm };
    renderField(props);
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '90' } });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
    expect(confirm).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    fireEvent.blur(number());
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(90 * DAY));
    await waitFor(() => expect(number().value).toBe('365'));
    expect(save).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '90' } });
    fireEvent.blur(number());
    await waitFor(() => expect(save).toHaveBeenCalledWith(90 * DAY));
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe('DurationField, number and unit from one source', () => {
  // Typed in the unit on screen, saved, then read again without a reload: the form a reload shows.
  it.each([
    ['72 hours', 2 * HOUR, '72', '3', 'days'],
    ['48 hours', 2 * HOUR, '48', '2', 'days'],
    ['90 minutes', 30 * MINUTE, '90', '90', 'minutes'],
    ['24 hours', 2 * HOUR, '24', '1', 'day'],
    ['60 minutes', 30 * MINUTE, '60', '1', 'hour'],
    ['7 days', 2 * DAY, '7', '7', 'days'],
  ])('%s reads as the saved value once left', async (_name, initial, typed, amount, unitText) => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderStored(initial, { save });
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: typed } });
    fireEvent.blur(number());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(number().value).toBe(amount));
    expect(unitList().textContent).toBe(unitText);
  });

  it('keeps the entry whole while the field has the focus, then shows the saved form', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderStored(2 * HOUR, { save });
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '72' } });
    await pause();
    expect(save).toHaveBeenCalledWith(72 * HOUR);
    expect(number().value).toBe('72');
    expect(unitList().textContent).toBe('hours');
    fireEvent.blur(number());
    await waitFor(() => expect(number().value).toBe('3'));
    expect(unitList().textContent).toBe('days');
  });
});

describe('DurationField, Escape', () => {
  it('drops an entry typed and not sent yet: the stored value shows, nothing is sent', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderStored(2 * HOUR, { save });
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '5' } });
    fireEvent.keyDown(number(), { key: 'Escape' });
    expect(number().value).toBe('2');
    expect(unitList().textContent).toBe('hours');
    await pause();
    fireEvent.blur(number());
    await pause();
    expect(save).not.toHaveBeenCalled();
  });

  it('does nothing once the entry was sent', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderStored(2 * HOUR, { save });
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '5' } });
    await pause();
    expect(save).toHaveBeenCalledWith(5 * HOUR);
    fireEvent.keyDown(number(), { key: 'Escape' });
    expect(number().value).toBe('5');
    fireEvent.blur(number());
    await waitFor(() => expect(number().value).toBe('5'));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('undoes a change of unit not sent yet', async () => {
    let finish!: () => void;
    const save = vi.fn((_value: number | null) => new Promise<void>((resolve) => { finish = resolve; }));
    renderStored(30 * MINUTE, { save });
    fireEvent.focus(number());
    fireEvent.change(number(), { target: { value: '45' } });
    fireEvent.blur(number());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    // A save is on its way: the unit chosen now waits behind it.
    await chooseUnit('hours');
    fireEvent.keyDown(unitList(), { key: 'Escape' });
    await act(async () => { finish(); });
    await pause();
    expect(save).toHaveBeenCalledTimes(1);
    expect(number().value).toBe('45');
    expect(unitList().textContent).toBe('minutes');
  });
});

describe('DurationField, refusals on the screen', () => {
  it('says a number with decimals is not whole, and keeps the bounds sentence for the rest', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderStored(2 * HOUR, { save });
    fireEvent.focus(number());
    for (const typed of ['1,5', '1.5']) {
      fireEvent.change(number(), { target: { value: typed } });
      expect(await screen.findByText('A whole number.')).toBeInTheDocument();
    }
    for (const typed of ['abc', '-3', '0']) {
      fireEvent.change(number(), { target: { value: typed } });
      expect(await screen.findByText('From 15 minutes to 30 days.')).toBeInTheDocument();
    }
    await pause();
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses a change of unit that leaves the bounds, under the field and without sending', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderStored(45 * MINUTE, { save });
    await chooseUnit('days');
    expect(await screen.findByText('From 15 minutes to 30 days.')).toBeInTheDocument();
    await pause();
    expect(save).not.toHaveBeenCalled();
  });

  it('changes the unit of a number already there as a new entry: 30 minutes becomes 30 days', async () => {
    const save = vi.fn(async (_value: number | null) => undefined);
    renderStored(30 * MINUTE, { save });
    await chooseUnit('days');
    await waitFor(() => expect(save).toHaveBeenCalledWith(30 * DAY));
  });
});
