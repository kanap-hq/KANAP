import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// The theme box, with the classes the grid gives it; AG Grid itself is the real one.
vi.mock('../AgGridBox', () => ({
  default: React.forwardRef<HTMLDivElement, { children?: React.ReactNode; className?: string }>(
    ({ children, className, ...rest }, ref) => <div ref={ref} className={className} {...rest}>{children}</div>,
  ),
}));

import OperationGrid from './OperationGrid';
import type { OperationColumnDef } from './operationGridSizes';

type Row = { id: string; name: string; status: string };
const COLUMNS: OperationColumnDef<Row>[] = [
  { field: 'name', headerName: 'Line', fit: { kind: 'name', min: 200 } },
  // A label wraps onto its second line: AG Grid sizes its row from its height.
  { field: 'status', headerName: 'Status', fit: { kind: 'label', share: 'status' } },
];
const rows = (...names: string[]): Row[] => names.map((name) => ({ id: name, name, status: `Status of ${name}` }));

/** The names in the grid's rows, as the page shows them. */
const shownNames = (container: HTMLElement) => [...container.querySelectorAll('.ag-center-cols-container .ag-row [col-id="name"]')]
  .map((cell) => cell.textContent);

function draw(rowData: Row[], drawKey: string | undefined, onDrawn: (key: string) => void) {
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <OperationGrid<Row> columns={COLUMNS} rowData={rowData} pinnedColumn="name" getRowId={(p) => p.data.id} drawKey={drawKey} onDrawn={onDrawn} />
    </ThemeProvider>
  );
}

// jsdom's own `offsetHeight`, put back after a test that gives the cells a height.
const OFFSET_HEIGHT = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!;

describe('OperationGrid, drawn', () => {
  afterEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', OFFSET_HEIGHT);
  });

  it('says an image drawn once its lines are in the grid, and only then', async () => {
    const seen: string[][] = [];
    const onDrawn = vi.fn((_key: string) => { seen.push(shownNames(document.body)); });
    render(draw(rows('Alpha', 'Beta'), 'a', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    expect(seen).toEqual([['Alpha', 'Beta']]);
    expect(onDrawn).toHaveBeenCalledTimes(1);
  });

  it('says an image without lines drawn', async () => {
    const onDrawn = vi.fn();
    render(draw([], 'empty', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('empty'));
  });

  it('says a new key drawn at once when the grid already holds its lines', async () => {
    const onDrawn = vi.fn();
    const same = rows('Alpha');
    const view = render(draw(same, 'a', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    view.rerender(draw(same, 'b', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('b'));
  });

  it('never says a new image drawn on the lines of the former one', async () => {
    const shown: Array<[string, string[]]> = [];
    const onDrawn = vi.fn((key: string) => { shown.push([key, shownNames(document.body)]); });
    const view = render(draw(rows('Alpha'), 'a', onDrawn));
    // The next image is given before the first one is drawn: only its own lines say it drawn.
    view.rerender(draw(rows('Gamma', 'Delta'), 'b', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('b'));
    expect(shown.filter(([key]) => key === 'b')).toEqual([['b', ['Gamma', 'Delta']]]);
  });

  it('waits for the rows to take the height of their cells before it says the image drawn', async () => {
    // Every cell's content is 40 px tall: AG Grid sizes each row from it, after it drew the row.
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains('ag-cell-wrapper') ? 40 : 0; },
    });
    const heights: number[][] = [];
    const onDrawn = vi.fn(() => {
      heights.push([...document.querySelectorAll<HTMLElement>('.ag-center-cols-container .ag-row')].map((row) => Number.parseFloat(row.style.height)));
    });
    render(draw(rows('Alpha', 'Beta'), 'a', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'), { timeout: 2000 });
    // Drawn with the rows at the height of their content (40 px and the cell's padding), never before.
    expect(heights).toHaveLength(1);
    expect(heights[0]).toHaveLength(2);
    for (const height of heights[0]) expect(height).toBeGreaterThanOrEqual(40);
  });

  it('says nothing once it is gone, even while an image waits', async () => {
    const onDrawn = vi.fn();
    const view = render(draw(rows('Alpha'), 'a', onDrawn));
    view.unmount();
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    expect(onDrawn).not.toHaveBeenCalled();
  });

  it('says nothing without a key', async () => {
    const onDrawn = vi.fn();
    render(draw(rows('Alpha'), undefined, onDrawn));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    expect(onDrawn).not.toHaveBeenCalled();
  });
});
