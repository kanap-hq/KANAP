import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import type { CostCenterNode } from '../../services/costCenters';

// `requested`: the `enabled` of every read of the tree; a disabled or pending read gets nothing, as a tree never loaded.
const treeState = vi.hoisted(() => ({ nodes: [] as unknown[], isError: false, pending: false, requested: [] as boolean[] }));

vi.mock('../../hooks/useCostCenterTree', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useCostCenterTree')>();
  return {
    ...actual,
    useCostCenterTree: (options?: { enabled?: boolean }) => {
      const enabled = options?.enabled ?? true;
      treeState.requested.push(enabled);
      if (enabled && treeState.isError) return actual.buildCostCenterTree([], true, true);
      return enabled && !treeState.pending
        ? actual.buildCostCenterTree(treeState.nodes as CostCenterNode[], true)
        : actual.buildCostCenterTree([], false);
    },
  };
});

import CostCenterMultiSelect from './CostCenterMultiSelect';

function node(partial: Partial<CostCenterNode> & Pick<CostCenterNode, 'id' | 'code' | 'name'>): CostCenterNode {
  return {
    kind: 'cost_center',
    parent_id: null,
    company_id: 'company-1',
    company_name: 'Company one',
    owner_user_id: null,
    owner_name: null,
    status: 'enabled',
    disabled_at: null,
    sort_order: 0,
    depth: 0,
    path: partial.name,
    path_ids: [partial.id],
    ...partial,
  };
}

// IT › (Infrastructure, Applications disabled, Europe › Paris); Logistics stands alone.
const NODES: CostCenterNode[] = [
  node({ id: 'it', code: 'IT', name: 'IT department', kind: 'group', company_id: null }),
  node({ id: 'it-100', code: 'IT-100', name: 'Infrastructure', parent_id: 'it', depth: 1, path: 'IT department › Infrastructure', path_ids: ['it', 'it-100'] }),
  node({ id: 'it-200', code: 'IT-200', name: 'Applications', parent_id: 'it', depth: 1, status: 'disabled', path: 'IT department › Applications', path_ids: ['it', 'it-200'] }),
  node({ id: 'eu', code: 'EU', name: 'Europe', kind: 'group', parent_id: 'it', depth: 1, path: 'IT department › Europe', path_ids: ['it', 'eu'] }),
  node({ id: 'eu-par', code: 'EU-PAR', name: 'Paris', parent_id: 'eu', depth: 2, path: 'IT department › Europe › Paris', path_ids: ['it', 'eu', 'eu-par'] }),
  node({ id: 'lg', code: 'LG', name: 'Logistics' }),
];

function renderField(value: string[] = []) {
  const onChange = vi.fn();
  const view = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <CostCenterMultiSelect value={value} onChange={onChange} ariaLabel="Cost center" allLabel="All cost centers" />
    </ThemeProvider>,
  );
  return { onChange, view, field: () => screen.getByRole('combobox', { name: 'Cost center' }) };
}

const row = (id: string) => screen.getByTestId(`cost-center-option-${id}`).closest('li') as HTMLElement;
const shownIds = () => within(screen.getByRole('listbox'))
  .queryAllByTestId(/cost-center-option-/)
  .map((el) => el.getAttribute('data-testid')!.replace('cost-center-option-', ''));

beforeEach(() => {
  treeState.nodes = NODES;
  treeState.isError = false;
  treeState.pending = false;
  treeState.requested = [];
});

describe('CostCenterMultiSelect', () => {
  it('reads "All" closed and empty, and loads the tree only when opened', () => {
    const { field } = renderField();
    expect(field().textContent).toBe('All cost centers');
    expect(treeState.requested.every((enabled) => !enabled)).toBe(true);
    fireEvent.mouseDown(field());
    expect(treeState.requested).toContain(true);
    expect(shownIds()).toEqual(['it', 'it-100', 'it-200', 'eu', 'eu-par', 'lg']);
  });

  it('keeps each chosen node in its place in the tree, under its own group', () => {
    const { field } = renderField(['lg', 'it-100']);
    fireEvent.mouseDown(field());
    expect(shownIds()).toEqual(['it', 'it-100', 'it-200', 'eu', 'eu-par', 'lg']);
  });

  it('counts the depth indent and the disabled note in the width of a long, windowed tree', () => {
    // Past a hundred nodes the list is windowed and sized on its rows' text: the longest row is a
    // deep disabled node, indented 48px, its note 12px after it.
    const fillers = Array.from({ length: 100 }, (_, index) => node({ id: `f-${index}`, code: `F${index}`, name: 'Short' }));
    const deep = node({ id: 'deep', code: 'EU-PAR-01', name: 'Paris data centre operations', parent_id: 'eu-par', depth: 3, status: 'disabled', path: 'IT department › Europe › Paris › Paris data centre operations', path_ids: ['it', 'eu', 'eu-par', 'deep'] });
    treeState.nodes = [...NODES, deep, ...fillers];
    const { field } = renderField();
    fireEvent.mouseDown(field());
    const css = Array.from(document.querySelectorAll('style')).map((style) => style.textContent).join('');
    expect(css).toMatch(/width:calc\(max\([^;}]*ch \+ 60px[^;}]*\) \+ 72px\)/);
  });

  it('lists the tree with each code, indented by depth, the path as a hint and disabled nodes noted', () => {
    const { field } = renderField();
    fireEvent.mouseDown(field());
    expect(screen.getByTestId('cost-center-option-eu-par')).toHaveStyle({ paddingLeft: '32px' });
    expect(row('eu-par').querySelector('span[hidden]')?.textContent).toBe('IT department › Europe › Paris');
    expect(row('it').querySelector('span[hidden]')).toBeNull();
    expect(row('it-200')).toHaveTextContent('Disabled');
    expect(row('it-200')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('names the chosen nodes from a link, and one the tree does not hold reads as no longer available', () => {
    const { field } = renderField(['eu', 'gone']);
    // A value to name loads the tree without opening.
    expect(treeState.requested).toContain(true);
    expect(field().textContent).toBe('EU · Europe, Value no longer available');
  });

  it('reads "Loading…" while the tree that names the chosen nodes loads, never "All"', () => {
    treeState.pending = true;
    const { field } = renderField(['eu']);
    expect(field().textContent).toBe('Loading…');
  });

  it('says once that the tree could not be read, and keeps a row to untick each chosen node', () => {
    treeState.isError = true;
    const { field, onChange } = renderField(['eu']);
    expect(field().textContent).toBe('Failed to load data');
    fireEvent.mouseDown(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Name not loaded' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('shows the nodes below a chosen group ticked and inactive, and never sends them', () => {
    const { field, onChange } = renderField(['eu']);
    fireEvent.mouseDown(field());
    expect(row('eu')).toHaveAttribute('aria-selected', 'true');
    expect(row('eu-par')).toHaveAttribute('aria-selected', 'true');
    expect(row('eu-par')).toHaveAttribute('aria-disabled', 'true');
    expect(row('it-100')).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(row('eu-par'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(row('lg'));
    expect(onChange).toHaveBeenLastCalledWith(['eu', 'lg']);
  });

  it('drops the chosen nodes below a group when the group is ticked', () => {
    const { field, onChange } = renderField(['eu-par', 'lg']);
    fireEvent.mouseDown(field());
    fireEvent.click(row('it'));
    expect(onChange).toHaveBeenLastCalledWith(['lg', 'it']);
  });

  it('searches code, name and path, keeping the ancestors of each match', () => {
    const { field } = renderField();
    fireEvent.mouseDown(field());
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'paris' } });
    expect(shownIds()).toEqual(['it', 'eu', 'eu-par']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'it-1' } });
    expect(shownIds()).toEqual(['it', 'it-100']);
  });

  it('clears the choice from its "All" row', () => {
    const { field, onChange } = renderField(['lg']);
    fireEvent.mouseDown(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'All cost centers' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
