/**
 * The route and tab key of a record page's History tab: last in the tab row, and the value
 * `routeTab` takes when the history shows; and the query key of its entries, which a write the tab
 * shows invalidates. Kept in its own module so a page can name them without loading the history
 * itself.
 */
export const RECORD_HISTORY_TAB_KEY = 'history';

export type RecordHistoryTabKey = typeof RECORD_HISTORY_TAB_KEY;

/** The query keys of the History (`RecordHistory`): a record's, and a settings page's. */
export const RECORD_HISTORY_QUERY_ROOT = 'record-history';
export const recordHistoryQueryKey = (table: string, recordId: string) => [RECORD_HISTORY_QUERY_ROOT, table, recordId] as const;
