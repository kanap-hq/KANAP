import React from 'react';

/**
 * The value of an autosaved field that the server holds, or was last asked to hold. A value typed
 * while another one is on its way is compared with that one, not with the stored value the page
 * still shows: typing the stored value back sends it again after the first save.
 *
 * `send(value, save)` runs the field's save and records the value asked. A refused or put off save
 * leaves the server on the stored value. A save answered keeps the value asked until the stored
 * value changes (the page applies the server's answer).
 */
export function useRequestedValue<T>(stored: T) {
  const storedRef = React.useRef(stored);
  storedRef.current = stored;
  const requestedRef = React.useRef<{ value: T; storedBefore: T; answered: boolean } | null>(null);

  const held = React.useCallback((): T => {
    const requested = requestedRef.current;
    if (!requested) return storedRef.current;
    // Answered, and the page shows the server's answer since: that answer is what the server holds.
    if (requested.answered && !Object.is(storedRef.current, requested.storedBefore)) return storedRef.current;
    return requested.value;
  }, []);

  const send = React.useCallback(async (value: T, save: () => Promise<void>) => {
    const requested = { value, storedBefore: storedRef.current, answered: false };
    requestedRef.current = requested;
    try {
      await save();
      requested.answered = true;
    } catch (failure) {
      if (requestedRef.current === requested) requestedRef.current = null;
      throw failure;
    }
  }, []);

  return { held, send };
}
