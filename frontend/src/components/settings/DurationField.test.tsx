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
