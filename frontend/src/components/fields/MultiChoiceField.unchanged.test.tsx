import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import MultiChoiceField from './MultiChoiceField';

// A field used without the filter props (no "All" row, no windowed list, no load error, no held
// choices) lists its rows as it always did: a value no option holds (a server search result, a
// value created on the fly) stays in the open list once unticked, so it can be ticked again and
// nothing moves under the pointer.

type Item = { id: string; name: string };
const OPTIONS: Item[] = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'g', name: 'Gamma' }];
const XENO: Item = { id: 'x', name: 'Xeno' };

function Bare({ initial }: { initial: Item[] }) {
  const [value, setValue] = useState<Item[]>(initial);
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <MultiChoiceField<Item>
        options={OPTIONS}
        value={value}
        onChange={setValue}
        getOptionLabel={(item) => item.name}
        getOptionKey={(item) => item.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        ariaLabel="Items"
      />
    </ThemeProvider>
  );
}

const field = () => screen.getByRole('combobox', { name: 'Items', hidden: true });
const search = () => screen.getByRole('combobox', { name: 'Search' });
/** The rows of the open list, a tick mark after each ticked one. */
const rows = () => within(screen.getByRole('listbox')).getAllByRole('option')
  .map((option) => `${option.textContent}${option.getAttribute('aria-selected') === 'true' ? ' ✓' : ''}`);
const click = (name: string) => fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name }));

describe('MultiChoiceField used without the filter props', () => {
  it('keeps an unticked value that no option holds in the open list', () => {
    render(<Bare initial={[XENO]} />);
    fireEvent.mouseDown(field());
    expect(rows()).toEqual(['Xeno ✓', 'Alpha', 'Beta', 'Gamma']);
    click('Xeno');
    expect(rows()).toEqual(['Xeno', 'Alpha', 'Beta', 'Gamma']);
  });

  it('lists the same rows in the same order through every gesture', () => {
    render(<Bare initial={[XENO, OPTIONS[1]]} />);
    fireEvent.mouseDown(field());
    expect(rows()).toEqual(['Xeno ✓', 'Beta ✓', 'Alpha', 'Gamma']);
    click('Xeno');
    expect(rows()).toEqual(['Xeno', 'Beta ✓', 'Alpha', 'Gamma']);
    click('Xeno');
    expect(rows()).toEqual(['Xeno ✓', 'Beta ✓', 'Alpha', 'Gamma']);
    click('Alpha');
    expect(rows()).toEqual(['Xeno ✓', 'Beta ✓', 'Alpha ✓', 'Gamma']);
    click('Xeno');
    expect(rows()).toEqual(['Xeno', 'Beta ✓', 'Alpha ✓', 'Gamma']);
    fireEvent.change(search(), { target: { value: 'ta' } });
    expect(rows()).toEqual(['Beta ✓']);
    fireEvent.change(search(), { target: { value: 'xe' } });
    expect(rows()).toEqual(['Xeno']);
    click('Xeno');
    expect(rows()).toEqual(['Xeno ✓']);
    fireEvent.change(search(), { target: { value: '' } });
    expect(rows()).toEqual(['Xeno ✓', 'Beta ✓', 'Alpha ✓', 'Gamma']);
    click('Xeno');
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(field().textContent).toBe('Beta, Alpha');

    // Reopened, the list starts from the value as it is now.
    fireEvent.mouseDown(field());
    expect(rows()).toEqual(['Beta ✓', 'Alpha ✓', 'Gamma']);
    click('Beta');
    expect(rows()).toEqual(['Beta', 'Alpha ✓', 'Gamma']);
    fireEvent.keyDown(search(), { key: 'Escape' });
    fireEvent.mouseDown(field());
    expect(rows()).toEqual(['Alpha ✓', 'Beta', 'Gamma']);
  });
});
