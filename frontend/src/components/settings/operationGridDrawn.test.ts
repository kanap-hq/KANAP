import { describe, expect, it } from 'vitest';
import type { GridApi } from 'ag-grid-community';
import { OPERATION_DRAW_MARK, operationGridMismatch, type OperationGridTarget } from './operationGridDrawn';

/**
 * A grid of one column as the browser shows it: each row's place and height as the page's style reads
 * them (the browser writes six significant digits), against the exact values AG Grid holds. A row whose
 * cell sizes it says what its content needs: the content's height (a whole number of pixels, as
 * `offsetHeight` gives it) and the cell's padding.
 */
type Line = { top: number; height: number; styleTop: string; styleHeight: string; content?: { height: number; padding: string } };

function page(lines: Line[]) {
  const key = 'image';
  const columnDefs = [{ colId: 'name' }];
  const rowData = lines.map((_, index) => ({ id: index }));
  const root = document.createElement('div');
  root.innerHTML = `<div class="ag-root-wrapper"><div class="ag-header-cell" col-id="name"><span class="ag-header-cell-text">Name</span></div><div class="ag-center-cols-container"></div></div>`;
  const body = root.querySelector('.ag-center-cols-container')!;
  lines.forEach((line, index) => {
    const row = document.createElement('div');
    row.className = 'ag-row';
    row.setAttribute('row-index', String(index));
    row.style.transform = `translateY(${line.styleTop}px)`;
    row.style.height = `${line.styleHeight}px`;
    const cell = document.createElement('div');
    cell.className = line.content ? 'ag-cell ag-cell-auto-height' : 'ag-cell';
    cell.setAttribute('col-id', 'name');
    const wrapper = document.createElement('div');
    wrapper.className = 'ag-cell-wrapper';
    wrapper.innerHTML = `<span ${OPERATION_DRAW_MARK}="${key}">Line ${index}</span>`;
    if (line.content) {
      cell.style.paddingTop = line.content.padding;
      cell.style.paddingBottom = line.content.padding;
      Object.defineProperty(wrapper, 'offsetHeight', { value: line.content.height });
    }
    cell.append(wrapper);
    row.append(cell);
    body.append(row);
  });
  const nodes = lines.map((line, index) => ({ rowIndex: index, rowTop: line.top, rowHeight: line.height }));
  const column = { getColId: () => 'name', getParent: () => null };
  const options: Record<string, unknown> = { rowData, columnDefs, pinnedBottomRowData: undefined, domLayout: 'autoHeight' };
  const api = {
    isDestroyed: () => false,
    getGridOption: (name: string) => options[name],
    isAnimationFrameQueueEmpty: () => true,
    getAllDisplayedColumns: () => [column],
    getAllDisplayedVirtualColumns: () => [column],
    getDisplayNameForColumn: () => 'Name',
    getDisplayedRowCount: () => nodes.length,
    getRenderedNodes: () => nodes,
    getDisplayedRowAtIndex: (index: number) => nodes[index],
    getPinnedTopRowCount: () => 0,
    getPinnedBottomRowCount: () => 0,
    getSizesForCurrentTheme: () => ({ rowHeight: 38 }),
  } as unknown as GridApi;
  const target: OperationGridTarget = { key, rowData, columnDefs, pinnedBottomRowData: undefined, width: null, layout: 'autoHeight' };
  return operationGridMismatch(api, root, target);
}

// At a fractional scale of the screen (150 %), a 1 px border is 0.666667 px: a row of two lines is 57.333334 px
// tall, and the rows below sit at sums of such values, which the page's style writes with six digits.
const TWO_LINES = 57.333334;
const SECOND = TWO_LINES + 38;

describe('operationGridMismatch at a fractional scale of the screen', () => {
  it('takes a row at its place and height as the page writes them for the exact values of the grid', () => {
    expect(SECOND).toBe(95.33333400000001);
    expect(page([
      { top: 0, height: TWO_LINES, styleTop: '0', styleHeight: '57.3333', content: { height: 56, padding: '0.666667px' } },
      { top: TWO_LINES, height: 38, styleTop: '57.3333', styleHeight: '38' },
      { top: SECOND, height: 38, styleTop: '95.3333', styleHeight: '38' },
    ])).toBeNull();
  });

  it('takes a row far down at its place, where six digits leave a twentieth of a pixel out', () => {
    expect(page([
      { top: 0, height: 12345.666667, styleTop: '0', styleHeight: '12345.7' },
      { top: 12345.666667, height: 38, styleTop: '12345.7', styleHeight: '38' },
    ])).toBeNull();
  });

  it('still waits for a row of one line that holds a cell of two', () => {
    expect(page([
      { top: 0, height: 38, styleTop: '0', styleHeight: '38', content: { height: 56, padding: '0.666667px' } },
    ])).toBe(`row 0 is 38 tall, its cells need ${TWO_LINES}`);
  });

  it('still waits for a row a pixel away from its place', () => {
    expect(page([
      { top: 0, height: 38, styleTop: '0', styleHeight: '38' },
      { top: 38, height: 38, styleTop: '37', styleHeight: '38' },
    ])).toBe('row 1 sits at 37, its place is 38');
  });
});
