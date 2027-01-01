import React from 'react';
import { DateFilter, type DateFilterParams, type IFilterParams } from 'ag-grid-community';
import { useGridDate, type CustomDateProps } from 'ag-grid-react';
import DateEUField from './fields/DateEUField';

/**
 * The date input of every grid date filter: the app's date field, in the app's language, in place
 * of the browser's picker, which follows the browser's language. ServerDataGrid and ReportGrid
 * register it in place of the grid's own (`agDateInput`, GRID_DATE_COMPONENTS). It hands the grid
 * a local midnight, which the grid writes into the filter model as before (`2026-10-15 00:00:00`).
 */

/** AG Grid keeps a filter menu open on clicks inside an element of this class (the calendar). */
export const GRID_POPUP_CLASS = 'ag-custom-component-popup';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** The local day of a date as YYYY-MM-DD, or '' without one. */
export function dateToYmd(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** YYYY-MM-DD as a local midnight, or null when it is not a date. */
export function ymdToDate(ymd: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(y, m, d);
  date.setFullYear(y, m, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

export default function GridDateField({ date, onDateChange, filterParams, api }: CustomDateProps) {
  // An opened filter menu takes the focus, as with the grid's own date input: a date can be typed at
  // once, and Escape closes the menu, which the grid does only while the focus is in it.
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const takeFocus = React.useCallback(() => {
    const popup = rootRef.current?.closest('.ag-popup');
    if (!popup || popup.contains(document.activeElement)) return;
    // The first date of the menu does it, not the end of a range nor a second condition added later.
    const first = popup.querySelector<HTMLElement>('.ag-filter-date-from');
    if (!first?.contains(rootRef.current)) return;
    // Blank and Not blank hide the date: the focus goes to the choice of the condition.
    popup.querySelector<HTMLElement>(first.classList.contains('ag-hidden') ? '.ag-picker-field-wrapper' : '.ag-filter-date-from input')?.focus();
  }, []);
  useGridDate({ afterGuiAttached: takeFocus });
  // The opening that builds the filter calls the above before this field is drawn.
  React.useEffect(takeFocus, [takeFocus]);
  // The filter menu hands the column it filters, which names the field.
  const column = (filterParams as Partial<IFilterParams> | undefined)?.column;
  return (
    <div ref={rootRef}>
      <DateEUField
        label={(column && api.getDisplayNameForColumn(column, 'header')) || ''}
        hideLabel
        valueYmd={dateToYmd(date)}
        onChangeYmd={(ymd) => onDateChange(ymd ? ymdToDate(ymd) : null)}
        popoverClassName={GRID_POPUP_CLASS}
      />
    </div>
  );
}

/**
 * The grid's date filter, left as it is while its menu is open. A page may rebuild its columns when
 * the filter changes, and the grid then drew the menu anew from the filter: "Between" just chosen,
 * which filters nothing before its two dates, went back to "Equals", and the calendar being opened
 * was lost. Once the menu is closed, new columns reach the filter as before.
 */
class OpenMenuDateFilter extends DateFilter {
  refresh(params: DateFilterParams): boolean {
    return this.getGui().isConnected || super.refresh(params);
  }
}

/**
 * The grid components that replace the grid's date input with GridDateField, and its date filter with
 * the one above, for the `components` option. AG Grid 32 takes a date component by this name only (`dateComponent` is no
 * longer a grid option).
 */
export const GRID_DATE_COMPONENTS = { agDateInput: GridDateField, agDateColumnFilter: OpenMenuDateFilter } as const;
