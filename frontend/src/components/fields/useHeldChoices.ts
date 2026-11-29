import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/** The row that stands, while the options load, for the chosen identifiers not yet named. */
const LOADING_ID = '\u0000loading';

/**
 * The chosen options of a filter whose identifiers may come from a link (`failed`: the options
 * could not be read, so the row that stands for them says that instead of "Loading…"). What the report sends is
 * what the field shows: an identifier the options do not hold stays chosen and reads "Value no
 * longer available", and unticking it takes it out of the filter. While the options load, one row
 * "Loading…" stands for the identifiers not yet named, so the field never reads "All" while a
 * filter applies.
 */
export function useHeldChoices<TOption extends { id: string }>(
  options: TOption[] | undefined,
  value: string[],
  make: (id: string, label: string) => TOption,
  failed = false,
): { selected: TOption[]; toIds: (next: TOption[]) => string[]; isWaiting: (option: TOption) => boolean } {
  const { t } = useTranslation('common');
  const unavailable = t('selects.valueUnavailable');
  const loadingLabel = failed ? t('messages.loadFailed') : t('selects.loading');
  return useMemo(() => {
    const byId = new Map((options ?? []).map((option) => [option.id, option]));
    const missing = value.filter((id) => !byId.has(id));
    const selected: TOption[] = [];
    let loadingShown = false;
    value.forEach((id) => {
      const option = byId.get(id);
      if (option) selected.push(option);
      else if (options) selected.push(make(id, unavailable));
      else if (!loadingShown) {
        loadingShown = true;
        selected.push(make(LOADING_ID, loadingLabel));
      }
    });
    // The waiting row stands for the identifiers not yet named only while the options load: once
    // they are there, a waiting row kept from before stands for nothing. Each identifier once.
    const isWaiting = (option: TOption) => option.id === LOADING_ID;
    const toIds = (next: TOption[]) => Array.from(new Set(next.flatMap((option) => (
      option.id === LOADING_ID ? (options ? [] : missing) : [option.id]
    ))));
    return { selected, toIds, isWaiting };
    // `make` builds a plain row: a new function on each render changes nothing.
  }, [options, value, unavailable, loadingLabel]); // eslint-disable-line react-hooks/exhaustive-deps
}
