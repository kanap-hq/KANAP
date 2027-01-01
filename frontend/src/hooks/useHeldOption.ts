import React from 'react';
import type { AutocompleteCloseReason, AutocompleteInputChangeReason } from '@mui/material';

/**
 * The chosen record of a picker whose list is searched on the server, as one object for as long as
 * the choice stays. Each search reloads the list, which then holds another object for the same
 * record, or none, and the Autocomplete writes the chosen label back over the typed text whenever
 * its value is another object. A fresher object is taken only while nothing is searched.
 */
export default function useHeldOption<T>({ id, found, fallback = null, searching }: {
  id: string | null | undefined;
  /** The chosen record in the list as it stands. */
  found: T | null | undefined;
  /** What stands for it until the list names it. */
  fallback?: T | null;
  /** Text is typed. */
  searching: boolean;
}): T | null {
  // Every record chosen here is remembered whole: a refused save brings the previous one back while
  // the list still shows the last search, without it.
  const held = React.useRef(new Map<string, T>());
  if (!id) return null;
  const current = held.current.get(id);
  const next = !current || (found && !searching) ? found ?? fallback : current;
  if (next) held.current.set(id, next);
  return next;
}

/**
 * The text of such a picker, as props of its Autocomplete. What the person types stays and searches;
 * Escape gives the chosen label back, as leaving the field does, and both end the search.
 */
export function useSearchText(chosenLabel: string, onSearch: (text: string) => void) {
  const [text, setText] = React.useState('');
  return {
    inputValue: text,
    onInputChange: (_: React.SyntheticEvent | null, next: string, reason: AutocompleteInputChangeReason) => {
      setText(next);
      if (reason === 'input' || reason === 'clear') onSearch(next);
    },
    onClose: (_: React.SyntheticEvent, reason: AutocompleteCloseReason) => {
      if (reason !== 'escape') return;
      setText(chosenLabel);
      onSearch('');
    },
    onBlur: () => onSearch(''),
  };
}
