import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import type { ColDef } from 'ag-grid-community';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('ag-grid-react', () => ({ AgGridReact: () => <div data-testid="grid" /> }));
// The theme box, with the classes the page gives it.
vi.mock('../AgGridBox', () => ({
  default: ({ children, className }: { children?: React.ReactNode; className?: string }) => <div className={className}>{children}</div>,
}));

import OperationGrid, { operationGridWidth } from './OperationGrid';

const name: ColDef = { field: 'name', flex: 1, minWidth: 200 };
const nature: ColDef = { field: 'nature', width: 72 };
const amount = (field: string): ColDef => ({ field, width: 126, minWidth: 126 });
const wrapped = (field: string, minWidth: number): ColDef => ({ field, minWidth, flex: 0.5 });
/** The budget copy before its preview: the line, its type and two amounts. */
const FOUR_COLUMNS = [name, nature, amount('source'), amount('current')];
/** The budget copy after the preview of both parts: 1,084 px of smallest widths. */
const TEN_COLUMNS = [
  ...FOUR_COLUMNS, amount('after'), wrapped('amountsStatus', 96),
  wrapped('allocationSource', 80), wrapped('allocationCurrent', 80), wrapped('allocationAfter', 80), wrapped('allocationsStatus', 96),
];
/** The metrics copy: 898 px of smallest widths. */
const value = (field: string): ColDef => ({ field, width: 112, minWidth: 112 });
const METRICS: ColDef[] = [
  { field: 'entityName', flex: 1, minWidth: 220 }, { field: 'entityType', width: 108 }, { field: 'metric', width: 112 },
  value('sourceValue'), value('destinationValue'), value('newValue'), wrapped('reason', 120),
];

describe('operationGridWidth', () => {
  it('keeps a grid whose columns hold in the page frame to the frame', () => {
    expect(operationGridWidth(FOUR_COLUMNS)).toBe(880);
  });

  it('leaves a grid whose columns need more than the frame the whole content area', () => {
    expect(operationGridWidth(TEN_COLUMNS)).toBeUndefined();
    expect(operationGridWidth(METRICS)).toBeUndefined();
  });
});

describe('OperationGrid', () => {
  const renderGrid = (columns: ColDef[]) => render(
    <ThemeProvider theme={createAppTheme('light')}>
      <OperationGrid columns={columns} rowData={[]} pinnedColumn="name" />
    </ThemeProvider>,
  );

  it('takes the whole content area for columns wider than the frame, in a positioned box', () => {
    renderGrid(TEN_COLUMNS);
    const box = screen.getByTestId('grid').parentElement!;
    expect(box).toHaveClass('kanap-operation-grid');
    // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the page and lengthen it.
    expect(getComputedStyle(box).position).toBe('relative');
    expect(getComputedStyle(box).maxWidth).toBe('none');
  });

  it('lines a grid of few columns up with the page frame', () => {
    renderGrid(FOUR_COLUMNS);
    expect(getComputedStyle(screen.getByTestId('grid').parentElement!).maxWidth).toBe('880px');
  });
});
