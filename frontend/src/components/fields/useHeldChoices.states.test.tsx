import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import MultiChoiceField from './MultiChoiceField';
import { useHeldChoices } from './useHeldChoices';

// Every state of a field fed by `useHeldChoices`, crossed: the reading of its options, its value,
// its list, and whether nothing chosen means every value. Each state gets the same checks.

type Item = { id: string; name: string };
const OPTIONS: Item[] = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }];
const ALL = 'All items';

type Reading = 'pending' | 'failed' | 'loaded' | 'loadedEmpty';
type Value = 'empty' | 'inOptions' | 'outside' | 'twoOutside' | 'mixed';
type List = 'closed' | 'openedBefore' | 'openedAfter';

const VALUES: Record<Value, string[]> = { empty: [], inOptions: ['a'], outside: ['x'], twoOutside: ['x', 'y'], mixed: ['a', 'x'] };
const optionsOf = (reading: Reading) => (reading === 'loaded' ? OPTIONS : reading === 'loadedEmpty' ? [] : undefined);

function Probe({ reading, initial, allLabel, onChange }: { reading: Reading; initial: string[]; allLabel?: string; onChange: (ids: string[]) => void }) {
  const [ids, setIds] = useState(initial);
  const held = useHeldChoices<Item>({
    options: optionsOf(reading),
    value: ids,
    make: (id, name) => ({ id, name }),
    failed: reading === 'failed',
    onChange: (next) => { setIds(next); onChange(next); },
  });
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <MultiChoiceField<Item> {...held} getOptionLabel={(item) => item.name} getOptionKey={(item) => item.id} allLabel={allLabel} ariaLabel="Items" />
    </ThemeProvider>
  );
}

const STATES: Array<[Reading, Value, List, boolean]> = [];
for (const reading of ['pending', 'failed', 'loaded', 'loadedEmpty'] as Reading[]) {
  for (const value of ['empty', 'inOptions', 'outside', 'twoOutside', 'mixed'] as Value[]) {
    for (const list of ['closed', 'openedBefore', 'openedAfter'] as List[]) {
      for (const withAll of [true, false]) {
        // Still loading, the list opened "after" the options is the list opened before them.
        if (reading === 'pending' && list === 'openedAfter') continue;
        // No option to hold the value: an empty catalogue has no value in its options.
        if (reading === 'loadedEmpty' && value === 'inOptions') continue;
        STATES.push([reading, value, list, withAll]);
      }
    }
  }
}

const count = (text: string | null | undefined, part: string) => (text ?? '').split(part).length - 1;

describe('a field with held choices, in every state', () => {
  const failure = i18n.t('common:messages.loadFailed');
  const waiting = i18n.t('common:selects.loading');
  const notLoaded = i18n.t('common:selects.valueNotLoaded');
  const gone = i18n.t('common:selects.valueUnavailable');

  it.each(STATES)('reading %s, value %s, list %s, all row %s', (reading, value, list, withAll) => {
    const onChange = vi.fn();
    const ui = (state: Reading) => <Probe reading={state} initial={VALUES[value]} allLabel={withAll ? ALL : undefined} onChange={onChange} />;
    const { rerender } = render(ui(list === 'openedBefore' ? 'pending' : reading));
    const field = () => screen.getByRole('combobox', { name: 'Items', hidden: true });
    if (list !== 'closed') fireEvent.mouseDown(field());
    if (list === 'openedBefore') rerender(ui(reading));

    // No gesture, no change.
    expect(onChange).not.toHaveBeenCalled();
    const popover = list === 'closed' ? null : document.querySelector('.MuiPopover-paper');
    const closedText = field().textContent;
    // A finished reading leaves no waiting row.
    if (reading !== 'pending') {
      expect(count(closedText, waiting)).toBe(0);
      expect(count(popover?.textContent, waiting)).toBe(0);
    }
    // The failure is said once in the closed field, once in the open list; never "No options".
    expect(count(closedText, failure)).toBe(reading === 'failed' ? 1 : 0);
    expect(count(popover?.textContent, failure)).toBe(reading === 'failed' && popover ? 1 : 0);
    if (reading === 'failed') expect(document.body.textContent).not.toContain('No options');
    // A value sent never reads as every value.
    if (VALUES[value].length > 0) expect(closedText).not.toBe(ALL);

    if (list === 'closed') return;
    // A chosen value is "not loaded" when the options failed, "no longer available" only when
    // options were read without it.
    const named = OPTIONS.map((option) => option.id);
    const rowsReading = (label: string) => within(screen.getByRole('listbox', { hidden: true }))
      .queryAllByRole('option', { hidden: true }).filter((option) => option.textContent === label).length;
    if (reading !== 'pending' && VALUES[value].length > 0) {
      const outside = VALUES[value].filter((id) => reading === 'loadedEmpty' || !named.includes(id)).length;
      expect(rowsReading(notLoaded)).toBe(reading === 'failed' ? VALUES[value].length : 0);
      expect(rowsReading(gone)).toBe(reading === 'failed' ? 0 : outside);
    }
    // Two clicks on the same row: the first unticked value row (a round trip that gives back the
    // starting value, in its order), else the first ticked one (untick, then tick again). The "All"
    // row is a reset, no round trip. A list with no row shows its text without a listbox.
    const rows = () => {
      const listbox = screen.queryByRole('listbox');
      return listbox ? within(listbox).queryAllByRole('option') : [];
    };
    const tickable = rows().map((row, index) => ({ row, index }))
      .filter(({ row }) => row.getAttribute('aria-disabled') !== 'true' && row.textContent !== ALL);
    const target = tickable.find(({ row }) => row.getAttribute('aria-selected') === 'false') ?? tickable[0];
    if (!target) return;
    const roundTrip = target.row.getAttribute('aria-selected') === 'false';
    // The waiting row stands for the names not yet read: unticked, it leaves the list and drops them.
    const waitingRow = target.row.textContent === waiting;
    for (let gesture = 1; gesture <= (waitingRow ? 1 : 2); gesture += 1) {
      fireEvent.click(rows()[target.index]);
      expect(onChange).toHaveBeenCalledTimes(gesture);
    }
    for (const [ids] of onChange.mock.calls as Array<[string[]]>) {
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => id.startsWith('\u0000'))).toEqual([]);
    }
    if (waitingRow) {
      expect(onChange).toHaveBeenLastCalledWith([]);
      expect(rows().map((row) => row.textContent)).not.toContain(waiting);
      return;
    }
    const back = onChange.mock.calls[1][0] as string[];
    if (roundTrip) expect(back).toEqual(VALUES[value]);
    else expect([...back].sort()).toEqual([...VALUES[value]].sort());
  });

  it.each([true, false])('keeps a chosen option that leaves the options, open, as no longer available, ticked, all row %s', (withAll) => {
    const onChange = vi.fn();
    function Leaving({ options }: { options: Item[] }) {
      const held = useHeldChoices<Item>({ options, value: ['a'], make: (id, name) => ({ id, name }), onChange });
      return (
        <ThemeProvider theme={createAppTheme('light')}>
          <MultiChoiceField<Item> {...held} getOptionLabel={(item) => item.name} getOptionKey={(item) => item.id} allLabel={withAll ? ALL : undefined} ariaLabel="Items" />
        </ThemeProvider>
      );
    }
    const { rerender } = render(<Leaving options={OPTIONS} />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Items', hidden: true }));
    rerender(<Leaving options={[OPTIONS[1]]} />);
    const listed = within(screen.getByRole('listbox')).getAllByRole('option')
      .filter((row) => row.textContent !== ALL).map((row) => [row.textContent, row.getAttribute('aria-selected')]);
    expect(listed).toEqual([[gone, 'true'], ['Beta', 'false']]);
    expect(onChange).not.toHaveBeenCalled();
  });
});
