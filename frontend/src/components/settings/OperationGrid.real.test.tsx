import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../AgGridBox', () => ({
  default: React.forwardRef<HTMLDivElement, { children?: React.ReactNode; className?: string }>(
    ({ children, className, ...rest }, ref) => <div ref={ref} className={`ag-theme-quartz ${className ?? ''}`} {...rest}>{children}</div>,
  ),
}));

import OperationGrid from './OperationGrid';
import { operationGridHeight, type OperationColumnDef } from './operationGridSizes';

type Row = { id: string; name: string; amount: number };
const COLUMNS: OperationColumnDef<Row>[] = [
  { field: 'name', headerName: 'Line', fit: { kind: 'name' } },
  { headerName: 'Budget 2026', children: [{ field: 'amount', headerName: 'Amount', fit: { kind: 'amount' } }] },
];
const ROWS: Row[] = [1, 2, 3].map((id) => ({ id: String(id), name: `Line ${id}`, amount: id * 100 }));
const TOTAL: Row[] = [{ id: 'total', name: 'Total', amount: 600 }];

// A Mac whose bars are drawn over the content (an overlay bar is 0 px wide): AG Grid reads both once, when
// its first grid is made, and hides its bars until they scroll.
const platform = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');
const sheet = document.createElement('style');
beforeAll(() => {
  Object.defineProperty(navigator, 'platform', { configurable: true, get: () => 'MacIntel' });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 100 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
  // AG Grid's rules for the bars drawn over the content (`ag-grid.css`; jsdom loads no sheet of a package).
  sheet.textContent = `
    .ag-body-horizontal-scroll.ag-scrollbar-invisible, .ag-body-vertical-scroll.ag-scrollbar-invisible { position: absolute; bottom: 0; }
    .ag-body-horizontal-scroll.ag-scrollbar-invisible.ag-apple-scrollbar, .ag-body-vertical-scroll.ag-scrollbar-invisible.ag-apple-scrollbar { opacity: 0; visibility: hidden; }
  `;
  document.head.append(sheet);
});
afterAll(() => {
  delete (navigator as { platform?: string }).platform;
  if (platform) Object.defineProperty(Navigator.prototype, 'platform', platform);
  delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth;
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  sheet.remove();
});

const px = (element: Element | null) => Number.parseFloat((element as HTMLElement | null)?.style.height ?? '');

describe('OperationGrid in AG Grid', () => {
  it('gives its lines the room the frame keeps for them, the bar band and the totals below them', async () => {
    const { container } = render(
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={COLUMNS} rowData={ROWS} pinnedBottomRowData={TOTAL} pinnedColumn="name" getRowId={(p) => p.data.id} />
      </ThemeProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll('.ag-center-cols-container .ag-row')).toHaveLength(3));
    // AG Grid sizes the bar band after it draws the lines: wait for it before measuring.
    await waitFor(() => expect(px(container.querySelector('.ag-body-horizontal-scroll'))).not.toBeNaN());
    // The frame's height as the grid computes it (jsdom drops a `min()` height): a group row, one title row, four rows.
    const frame = operationGridHeight({ rows: 4, groups: true, twoLineTitles: false });
    const parts = {
      header: px(container.querySelector('.ag-header')),
      totals: px(container.querySelector('.ag-floating-bottom')),
      bar: px(container.querySelector('.ag-body-horizontal-scroll')),
    };
    // What the frame leaves the lines, within its two borders, is the height of the lines.
    expect({ ...parts, body: frame - 2 - parts.header - parts.totals - parts.bar }).toEqual({ ...parts, body: 3 * 38 });
    expect({ header: parts.header, bar: parts.bar }).toEqual({ header: 32 + 36 + 1, bar: 10 });
  });

  it('keeps its bars in view on a Mac whose bars are drawn over the content', async () => {
    const { container } = render(
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={COLUMNS} rowData={ROWS} pinnedColumn="name" getRowId={(p) => p.data.id} />
      </ThemeProvider>,
    );
    // AG Grid marks the bands once it has sized them.
    await waitFor(() => expect(container.querySelectorAll('.ag-scrollbar-invisible.ag-apple-scrollbar')).toHaveLength(2));
    for (const band of container.querySelectorAll('.ag-body-horizontal-scroll, .ag-body-vertical-scroll')) {
      const style = getComputedStyle(band);
      expect({ band: band.className.split(' ')[0], visibility: style.visibility, opacity: style.opacity, position: style.position })
        .toEqual({ band: band.className.split(' ')[0], visibility: 'visible', opacity: '1', position: 'static' });
    }
  });
});
