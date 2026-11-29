import React, { useEffect } from 'react';
import type { ICellRendererParams } from 'ag-grid-community';
import { LinkCellRenderer } from '../../components/grid/renderers';
import { itemHref } from '../reports/useReportScope';

/** The page of a budget line: `/ops/budget/BL-n` when its number is known, its id otherwise. */
export function operationLineHref(row: { id?: string | null; itemNumber?: number | null } | null | undefined): string | null {
  return row ? itemHref('all', row.id, row.itemNumber) : null;
}

/** The name is cut: its link (or its text, without a page) is narrower than the name. */
const nameIsCut = (cell: HTMLElement | undefined) => {
  const name = cell?.querySelector('a, span');
  return !!name && name.scrollWidth > name.clientWidth;
};

/**
 * The name of a budget line in an operation's table: a link to the line's page in a new tab, so the
 * preview stays where it is, then `notes` (what the operation says about the line). A name cut short
 * reads whole in the grid's tooltip: AG Grid leaves a custom cell to say when it is cut.
 */
export default function OperationLineCell(props: ICellRendererParams & { notes?: React.ReactNode }) {
  const { notes, ...cell } = props;
  const name = String(cell.valueFormatted ?? cell.value ?? '');
  const { setTooltip, eGridCell } = cell;
  useEffect(() => {
    setTooltip?.(name, () => nameIsCut(eGridCell));
  }, [setTooltip, eGridCell, name]);
  // A total at the grid's foot names no line.
  if (cell.node?.rowPinned) return <span>{name}</span>;
  return <LinkCellRenderer {...cell} newTab getHref={operationLineHref} endAdornment={notes} />;
}
