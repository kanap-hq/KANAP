import React from 'react';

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
  const held = React.useRef<{ id: string; option: T | null } | null>(null);
  if (!id) held.current = null;
  else if (held.current?.id !== id || !held.current.option) held.current = { id, option: found ?? fallback };
  else if (found && !searching) held.current.option = found;
  return held.current?.option ?? null;
}
