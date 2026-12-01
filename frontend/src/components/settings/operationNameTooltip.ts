import { useEffect } from 'react';
import type { ICellRendererParams } from 'ag-grid-community';

/** An element narrower than its text: the browser cuts it. */
const overflows = (element: Element | null | undefined) => !!element && element.scrollWidth > element.clientWidth;

/**
 * Whether a name is cut in its cell: its own box (a link, a name in a span) or, for a text drawn in the
 * cell itself, the cell is narrower than it.
 */
export function operationNameIsCut(cell: HTMLElement | null | undefined): boolean {
  if (!cell) return false;
  return overflows(cell.querySelector('a, span:not([hidden])')) || overflows(cell);
}

/**
 * The tooltip of a name in an operation grid: the whole name, shown when the pointer or the keyboard
 * reaches a name its cell cuts. AG Grid asks a cell drawn by a renderer to say it (`setTooltip`) and
 * decides at that moment, from the cell as it is drawn then.
 */
export function useOperationNameTooltip(
  cell: Pick<ICellRendererParams, 'setTooltip' | 'eGridCell'>,
  name: string,
  enabled = true,
): void {
  const { setTooltip, eGridCell } = cell;
  useEffect(() => {
    if (enabled) setTooltip?.(name, () => operationNameIsCut(eGridCell));
  }, [enabled, setTooltip, eGridCell, name]);
}
