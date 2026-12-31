import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import en from '../locales/en/common.json';
import fr from '../locales/fr/common.json';

/** A `t` reading a common locale file, with `{{name}}` interpolation. */
function translator(bundle: Record<string, unknown>) {
  return (key: string, options?: Record<string, unknown>) => {
    let value: unknown = bundle;
    for (const part of key.replace(/^common:/, '').split('.')) value = (value as Record<string, unknown> | undefined)?.[part];
    return String(value ?? key).replace(/{{(\w+)}}/g, (_, name: string) => String(options?.[name] ?? ''));
  };
}

const translation = vi.hoisted(() => ({ t: null as any }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translation.t }) }));
vi.mock('../i18n/useLocale', () => ({ useLocale: () => 'en' }));

import DateFloatingFilter, { dateFilterSigns, dateFilterText } from './DateFloatingFilter';

const enT = translator(en as Record<string, unknown>) as any;
const frT = translator(fr as Record<string, unknown>) as any;
translation.t = enT;

const condition = (type: string, dateFrom: string | null = null, dateTo: string | null = null) => ({ filterType: 'date' as const, type, dateFrom, dateTo });
const WINDOW = { filterType: 'date' as const, operator: 'OR' as const, conditions: [condition('blank'), condition('greaterThan', '2024-12-31 00:00:00')] };

describe('dateFilterText', () => {
  it('names every condition of a combined model, joined by its operator', () => {
    expect(dateFilterText(enT, WINDOW, 'en')).toBe('Blank or after 31 Dec 24');
    expect(dateFilterText(enT, { ...WINDOW, operator: 'AND', conditions: [condition('notBlank'), condition('lessThan', '2026-01-01 00:00:00')] }, 'en'))
      .toBe('Not blank and before 1 Jan 26');
    expect(dateFilterText(frT, WINDOW, 'fr')).toBe('Vide ou après le 31 déc. 24');
  });

  it('names a single condition, a range, and nothing without a model', () => {
    expect(dateFilterText(enT, condition('greaterThan', '2024-12-31 00:00:00'), 'en')).toBe('After 31 Dec 24');
    expect(dateFilterText(enT, condition('equals', '2025-03-04'), 'en')).toBe('On 4 Mar 25');
    expect(dateFilterText(enT, condition('inRange', '2025-01-01 00:00:00', '2025-06-30 00:00:00'), 'en')).toBe('From 1 Jan 25 to 30 Jun 25');
    expect(dateFilterText(enT, condition('blank'), 'en')).toBe('Blank');
    expect(dateFilterText(enT, null, 'en')).toBe('');
  });
});

describe('dateFilterSigns', () => {
  it('puts the date first behind a sign, and keeps the words for blank and not blank', () => {
    expect(dateFilterSigns(enT, condition('greaterThan', '2025-01-01 00:00:00'), 'en')).toBe('> 1 Jan 25');
    expect(dateFilterSigns(enT, condition('lessThan', '2025-01-01 00:00:00'), 'en')).toBe('< 1 Jan 25');
    expect(dateFilterSigns(enT, condition('notEqual', '2025-01-01 00:00:00'), 'en')).toBe('≠ 1 Jan 25');
    expect(dateFilterSigns(enT, condition('equals', '2025-03-04'), 'en')).toBe('4 Mar 25');
    expect(dateFilterSigns(frT, condition('inRange', '2025-01-02 00:00:00', '2025-02-03 00:00:00'), 'fr')).toBe('02/01/25\u00a0– 03/02/25');
    expect(dateFilterSigns(frT, condition('inRange', '2025-01-02 00:00:00', '2025-02-03 00:00:00'), 'de')).toBe('02.01.25\u00a0– 03.02.25');
    expect(dateFilterSigns(frT, condition('notBlank'), 'fr')).toBe('Non vide');
    expect(dateFilterSigns(frT, WINDOW, 'fr')).toBe('Vide ou > 31 déc. 24');
    expect(dateFilterSigns(enT, null, 'en')).toBe('');
  });
});

describe('DateFloatingFilter', () => {
  function setup(model: Record<string, unknown>) {
    let current = { ...model };
    const listeners: Array<() => void> = [];
    const api = {
      getFilterModel: () => current,
      setFilterModel: vi.fn((next: Record<string, unknown>) => {
        current = next;
        listeners.forEach((listener) => listener());
      }),
      addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
      removeEventListener: vi.fn(),
    };
    const showParentFilter = vi.fn();
    const column = { getColId: () => 'disabled_at', getColDef: () => ({ headerName: 'End of validity' }) };
    render(<DateFloatingFilter {...({ api, column, showParentFilter } as any)} />);
    return { api, showParentFilter };
  }

  it('shows the combined model in signs and says it in words, opens the menu on a click and clears the column in one click', () => {
    const { api, showParentFilter } = setup({ disabled_at: WINDOW, has_fte: { filterType: 'set', values: ['yes'] } });
    const box = screen.getByRole('button', { name: 'Filter End of validity: Blank or after 31 Dec 24' });
    expect(box).toHaveTextContent('Blank or > 31 Dec 24');
    fireEvent.click(box);
    expect(showParentFilter).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    // The other columns' filters stay.
    expect(api.setFilterModel).toHaveBeenCalledWith({ has_fte: { filterType: 'set', values: ['yes'] } });
    expect(screen.queryByRole('button', { name: 'Clear filter' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Filter End of validity' })).toHaveTextContent('');
  });

  it('closes its tooltip on the click that opens the menu', async () => {
    const { showParentFilter } = setup({ disabled_at: WINDOW });
    const box = screen.getByRole('button', { name: 'Filter End of validity: Blank or after 31 Dec 24' });
    fireEvent.mouseOver(box);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Blank or after 31 Dec 24');
    fireEvent.click(box);
    expect(showParentFilter).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    // It comes back at the next visit.
    fireEvent.mouseLeave(box);
    fireEvent.mouseOver(box);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
  });

  it('without a filter: an empty box, no icon of its own (the grid draws the filter button), no clear button', () => {
    setup({});
    expect(screen.getByRole('button', { name: 'Filter End of validity' })).toHaveTextContent('');
    expect(screen.queryByTestId('FilterListIcon')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear filter' })).toBeNull();
  });

  it('skips removeEventListener once the grid is destroyed, and still removes the listener on a live grid', () => {
    const column = { getColId: () => 'disabled_at', getColDef: () => ({ headerName: 'End of validity' }) };
    const mount = (isDestroyed: () => boolean) => {
      const api = {
        isDestroyed,
        getFilterModel: () => ({}),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const view = render(<DateFloatingFilter {...({ api, column, showParentFilter: vi.fn() } as any)} />);
      return { api, view };
    };

    const destroyed = mount(() => true);
    destroyed.view.unmount();
    expect(destroyed.api.removeEventListener).not.toHaveBeenCalled();

    const live = mount(() => false);
    live.view.unmount();
    expect(live.api.removeEventListener).toHaveBeenCalledTimes(1);
    expect(live.api.removeEventListener).toHaveBeenCalledWith('filterChanged', expect.any(Function));
  });
});
