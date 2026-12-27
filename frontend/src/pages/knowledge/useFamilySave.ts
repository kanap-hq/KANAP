import React from 'react';
import useAutosave, { isTransientSaveFailure, type AutosaveStatus } from '../../hooks/useAutosave';

type Options<T> = {
  /** Writes the value, and puts it in the document read. */
  send: (value: T) => Promise<void>;
  onRefused: (error: unknown) => void;
};

/**
 * One family of the document with a route of its own (its people, its classification, its links),
 * which asks for no lock. `value` is what the person chose, over the stored one until it is saved;
 * a refusal drops it, and the page shows the stored one again.
 */
export function useFamilySave<T>({ send, onRefused }: Options<T>) {
  const [value, setValue] = React.useState<T | null>(null);
  const valueRef = React.useRef<T | null>(null);
  const refusalRef = React.useRef<unknown>(null);
  const show = (next: T | null) => {
    valueRef.current = next;
    setValue(next);
  };
  const autosave = useAutosave({
    delay: 350,
    onError: (error) => {
      refusalRef.current = error;
      if (!isTransientSaveFailure(error)) show(null);
      onRefused(error);
    },
  });

  return {
    value,
    status: autosave.status as AutosaveStatus,
    isBusy: autosave.isBusy,
    /** `incomplete`: the value is still being given, and stays on screen once its save has answered. */
    change: (next: T, { incomplete = false } = {}) => {
      show(next);
      autosave.schedule(async () => {
        await send(next);
        if (valueRef.current === next && !incomplete) show(null);
      });
    },
    /** What is pending goes now; throws on a refusal. */
    flush: async () => {
      if (!(await autosave.flush())) throw refusalRef.current;
    },
  };
}
