import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// The grid's options, kept for the tests that read its columns.
const grid = vi.hoisted(() => ({ props: undefined as any }));
vi.mock('ag-grid-react', () => ({
  AgGridReact: (props: unknown) => {
    grid.props = props;
    return <div data-testid="grid" />;
  },
}));
// The theme box, with the classes the page gives it.
vi.mock('../AgGridBox', () => ({
  default: ({ children, className }: { children?: React.ReactNode; className?: string }) => <div className={className}>{children}</div>,
}));

import sheet from '../../styles/ag-grid-overrides.css?raw';
import OperationGrid, { operationColumnWidths, operationGridMinWidth, operationGridWidth, type OperationColumnDef } from './OperationGrid';

const name: OperationColumnDef = { field: 'name', minWidth: 200, room: { parts: 4 } };
const nature: OperationColumnDef = { field: 'nature', width: 64 };
const amount = (field: string): OperationColumnDef => ({ field, width: 120, minWidth: 120 });
const status = (field: string): OperationColumnDef => ({ field, minWidth: 90, room: { parts: 1, max: 140 } });
const method = (field: string): OperationColumnDef => ({ field, minWidth: 92, room: { parts: 1, max: 138 } });
/** The budget copy before its preview: the line, its type and two amounts in their group. */
const FOUR_COLUMNS: OperationColumnDef[] = [name, nature, { headerName: 'Amounts', children: [amount('source'), amount('current')] }];
/** The budget copy after the preview of both parts: ten columns, two groups. */
const TEN_COLUMNS: OperationColumnDef[] = [
  name, nature,
  { headerName: 'Amounts', children: [amount('source'), amount('current'), amount('after'), status('amountsStatus')] },
  { headerName: 'Allocations', children: [method('allocationSource'), method('allocationCurrent'), method('allocationAfter'), status('allocationsStatus')] },
];
/** The metrics copy: 882 px of smallest widths, the name and the status flexing. */
const value = (field: string): OperationColumnDef => ({ field, width: 112, minWidth: 112 });
const METRICS: OperationColumnDef[] = [
  { field: 'entityName', flex: 1, minWidth: 220 }, { field: 'entityType', width: 80 }, { field: 'metric', width: 124 },
  value('sourceValue'), value('destinationValue'), value('newValue'), { field: 'reason', flex: 0.5, minWidth: 120, maxWidth: 320 },
];

const renderGrid = (columns: OperationColumnDef[]) => render(
  <ThemeProvider theme={createAppTheme('light')}>
    <OperationGrid columns={columns} rowData={[]} pinnedColumn="name" />
  </ThemeProvider>,
);
/** The grid's leaf columns, groups opened. */
const leaves = (): any[] => grid.props.columnDefs.flatMap((col: any) => col.children ?? [col]);
const byField = () => Object.fromEntries(leaves().map((col) => [col.field, col]));

describe('operationGridMinWidth', () => {
  it('adds the smallest widths of the columns inside their groups, and the grid borders', () => {
    // 200 + 64 + 3 x 120 + 2 x 90 + 3 x 92, and the two borders.
    expect(operationGridMinWidth(TEN_COLUMNS)).toBe(1082);
    expect(operationGridMinWidth(METRICS)).toBe(882);
  });
});

describe('operationGridWidth', () => {
  it('keeps a grid whose columns hold in the page frame to the frame', () => {
    expect(operationGridWidth(FOUR_COLUMNS)).toBe(880);
  });

  it('leaves a grid whose columns need more than the frame the whole content area', () => {
    expect(operationGridWidth(TEN_COLUMNS)).toBeUndefined();
    expect(operationGridWidth(METRICS)).toBeUndefined();
  });
});

describe('operationColumnWidths', () => {
  const at = (gridWidth: number) => {
    const widths = operationColumnWidths(TEN_COLUMNS, gridWidth);
    return { name: widths.name, method: widths.allocationSource, status: widths.amountsStatus, all: widths };
  };

  it('shares the room beyond the smallest widths: four parts to the line, one to each method and status', () => {
    expect(at(1115)).toMatchObject({ name: 218, method: 95, status: 93 });
    expect(at(1178)).toMatchObject({ name: 246, method: 102, status: 100 });
    expect(at(1338)).toMatchObject({ name: 316, method: 120, status: 118 });
  });

  // Each share is rounded down; the pixels left go to the line, so the columns fill the grid exactly.
  it('fills the grid to the pixel, amounts and type keeping their width', () => {
    for (const gridWidth of [1115, 1178, 1338, 1601]) {
      const { all } = at(gridWidth);
      const fixed = 64 + 3 * 120;
      expect(Object.values(all).reduce((sum, width) => sum + width, 0) + fixed + 2).toBe(gridWidth);
      expect(all.sourceValue).toBeUndefined();
    }
  });

  it('stops a method and a status at their widest, and gives the rest to the line', () => {
    const { all } = at(1800);
    expect(all.allocationSource).toBe(138);
    expect(all.amountsStatus).toBe(140);
    expect(all.name).toBe(1800 - 2 - 64 - 3 * 120 - 3 * 138 - 2 * 140);
  });

  it('keeps every column to its smallest width when the grid has no room', () => {
    expect(operationColumnWidths(TEN_COLUMNS, 900)).toMatchObject({ name: 200, allocationSource: 92, amountsStatus: 90 });
    expect(operationColumnWidths(TEN_COLUMNS, null)).toMatchObject({ name: 200, allocationSource: 92, amountsStatus: 90 });
  });
});

describe('OperationGrid', () => {
  it('sizes the columns to the grid it measures, inside their groups, and hands AG Grid no column of its own', () => {
    renderGrid(TEN_COLUMNS);
    act(() => grid.props.onGridSizeChanged({ clientWidth: 1178, clientHeight: 0 }));
    expect(grid.props.columnDefs.map((col: any) => col.headerName ?? col.field)).toEqual(['name', 'nature', 'Amounts', 'Allocations']);
    expect(byField().name).toMatchObject({ width: 246, minWidth: 200, pinned: null });
    expect(byField().allocationSource).toMatchObject({ width: 102 });
    expect(byField().source).toMatchObject({ width: 120 });
    for (const col of leaves()) {
      expect(col.room).toBeUndefined();
      expect(col.flex).toBeUndefined();
    }

    // Narrower than the columns: the line is pinned on the left at its smallest width.
    act(() => grid.props.onGridSizeChanged({ clientWidth: 1018, clientHeight: 0 }));
    expect(grid.props.columnDefs[0]).toMatchObject({ field: 'name', pinned: 'left', width: 200 });
    expect(grid.props.domLayout).toBe('normal');
  });

  it('takes the whole content area for columns wider than the frame, in a positioned box', () => {
    renderGrid(TEN_COLUMNS);
    const box = screen.getByTestId('grid').parentElement!;
    // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the page and lengthen it.
    expect(getComputedStyle(box).position).toBe('relative');
    expect(getComputedStyle(box).maxWidth).toBe('none');
  });

  it('lines a grid of few columns up with the page frame', () => {
    renderGrid(FOUR_COLUMNS);
    expect(getComputedStyle(screen.getByTestId('grid').parentElement!).maxWidth).toBe('880px');
  });

  it('carries its own list style, above the theme whatever the order of the style sheets', () => {
    renderGrid(TEN_COLUMNS);
    const box = screen.getByTestId('grid').parentElement!;
    const own = [...box.classList].find((name) => name.startsWith('css-'))!;
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n');
    const twice = `.${own}.${own}`;
    // The cell padding, on two classes: the theme sets it on one, on the same element.
    expect(css).toMatch(new RegExp(`${twice}\\{[^}]*--ag-cell-horizontal-padding:10px`));
    // Every cell reads on 20 px lines, 8 px above and below: a cell on one line and a cell on several share their first line.
    expect(css).toMatch(new RegExp(`${twice} \\.ag-cell\\{[^}]*line-height:20px;[^}]*padding-top:8px;[^}]*padding-bottom:8px`));
    expect(css).toMatch(new RegExp(`${twice} \\.ag-cell-wrap-text[^{]*\\{[^}]*hyphens:auto;[^}]*overflow-wrap:anywhere`));
    expect(css).toMatch(new RegExp(`${twice} \\.ag-header-group-text\\{[^}]*font-size:11px;[^}]*font-weight:500`));
    // The shared style sheet no longer holds them.
    expect(sheet).not.toContain('kanap-operation-grid');
  });
});
