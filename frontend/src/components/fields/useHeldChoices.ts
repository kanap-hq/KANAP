import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/** The row that stands, while the options load, for the chosen identifiers not yet named. */
const LOADING_ID = '\u0000loading';

/** What `useHeldChoices` hands the field: spread it into `MultiChoiceField`, whole. */
export type HeldChoiceProps<TOption> = {
  options: TOption[];
  value: TOption[];
  onChange: (next: TOption[]) => void;
  isOptionEqualToValue: (option: TOption, value: TOption) => boolean;
  getOptionWaiting: (option: TOption) => boolean;
  loading: boolean;
  loadError?: string;
};

/**
 * The choice of a field whose identifiers may come from a link, with the state of its options.
 * What the page sends is what the field shows: an identifier the options do not hold stays chosen
 * and reads "Value no longer available", and unticking it takes it out. While the options load,
 * one row "Loading…" stands for the identifiers not yet named, so the field never reads "All"
 * while a filter applies; once they are there, that row leaves the open list. When they cannot be
 * read (`failed`), the field says so once, and each chosen identifier keeps a row "Name not loaded"
 * to untick. The result is the
 * field's own props, spread whole, so no caller forgets one of them.
 */
export function useHeldChoices<TOption extends { id: string }>({
  options,
  value,
  make,
  onChange,
  failed = false,
  withheld,
}: {
  /** Undefined while the options load. */
  options: TOption[] | undefined;
  value: string[];
  /** A row for an identifier the options do not name. */
  make: (id: string, label: string) => TOption;
  onChange: (ids: string[]) => void;
  /** The options could not be read. */
  failed?: boolean;
  /** The person may not read the options: one row with this text stands for the chosen identifiers. */
  withheld?: string;
}): HeldChoiceProps<TOption> {
  const { t } = useTranslation('common');
  const unavailable = t('selects.valueUnavailable');
  const loadingLabel = t('selects.loading');
  // The options could not be read: each chosen identifier keeps a row, which reads as a name not
  // loaded (the value may well exist; the failure itself is said once, by the field).
  const unread = !options && failed && withheld === undefined;
  const notLoaded = t('selects.valueNotLoaded');
  const { selected, missing } = useMemo(() => {
    const byId = new Map((options ?? []).map((option) => [option.id, option]));
    const notNamed = value.filter((id) => !byId.has(id));
    const rows: TOption[] = [];
    if (withheld !== undefined) {
      if (value.length > 0) rows.push(make(LOADING_ID, withheld));
      return { selected: rows, missing: value };
    }
    let waitingShown = false;
    value.forEach((id) => {
      const option = byId.get(id);
      if (option) rows.push(option);
      else if (options) rows.push(make(id, unavailable));
      else if (unread) rows.push(make(id, notLoaded));
      else if (!waitingShown) {
        waitingShown = true;
        rows.push(make(LOADING_ID, loadingLabel));
      }
    });
    return { selected: rows, missing: notNamed };
    // `make` builds a plain row: a new function on each render changes nothing.
  }, [options, value, unavailable, notLoaded, loadingLabel, withheld, unread]); // eslint-disable-line react-hooks/exhaustive-deps

  // The waiting row stands for the identifiers not yet named only while the options load: once
  // they are there, a waiting row kept from before stands for nothing. Each identifier once.
  const toIds = (next: TOption[]) => Array.from(new Set(next.flatMap((option) => (
    option.id === LOADING_ID ? (options && withheld === undefined ? [] : missing) : [option.id]
  ))));
  return {
    options: options ?? [],
    value: selected,
    onChange: (next) => onChange(toIds(next)),
    isOptionEqualToValue: (option, other) => option.id === other.id,
    getOptionWaiting: (option) => option.id === LOADING_ID,
    loading: !options && !failed && withheld === undefined,
    loadError: unread ? t('messages.loadFailed') : undefined,
  };
}
