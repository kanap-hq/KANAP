import React from 'react';

/** One value asked of the server for a field. */
type Request = {
  value: unknown;
  /**
   * The values the field went through before this one: the stored value when the first of the
   * values still counting was asked, and those asked since. A stored value among them is an answer
   * not shown yet (a late render, a reread from before): the server holds `value`. Any other stored
   * value is what the server holds now.
   */
  earlier: unknown[];
  answered: boolean;
};

export interface RequestedValues {
  /**
   * The value the server holds for `field`, or the one it was last asked for: what a new value is
   * compared with to know whether it must be sent. A value typed back to the stored one while
   * another is on its way is then sent too. Call it with the page's stored value before `send`.
   */
  held: <T>(field: string, stored: T) => T;
  /**
   * Runs `save`, the request asking the server for `value`, and notes the value. Refused or put off
   * by a busy server, the stored value counts again; answered, the value asked counts until the
   * stored value changes (the answer shown, or someone else's change). The outcome of `save` is
   * returned as is.
   */
  send: <R>(field: string, value: unknown, save: () => Promise<R>) => Promise<R>;
}

/**
 * The values asked of the server, by field (a page of many lists keeps one for all of them). A page
 * that sends nothing when a value is the stored one compares with `held` instead: a value typed
 * back while another is on its way, or before its answer shows, still goes.
 */
export function useRequestedValues(): RequestedValues {
  const requestsRef = React.useRef(new Map<string, Request>());
  // The stored value of each field at its last `held`: the one a request is asked against.
  const storedRef = React.useRef(new Map<string, unknown>());

  const held = React.useCallback(<T,>(field: string, stored: T): T => {
    storedRef.current.set(field, stored);
    const request = requestsRef.current.get(field);
    if (!request) return stored;
    if (request.answered && !request.earlier.some((value) => Object.is(value, stored))) {
      requestsRef.current.delete(field);
      return stored;
    }
    return request.value as T;
  }, []);

  const send = React.useCallback(async <R,>(field: string, value: unknown, save: () => Promise<R>): Promise<R> => {
    const before = requestsRef.current.get(field);
    const earlier = before ? [...before.earlier, before.value] : [storedRef.current.get(field)];
    const request: Request = { value, earlier, answered: false };
    requestsRef.current.set(field, request);
    try {
      const result = await save();
      request.answered = true;
      return result;
    } catch (failure) {
      // A later value asked for the field keeps counting.
      if (requestsRef.current.get(field) === request) requestsRef.current.delete(field);
      throw failure;
    }
  }, []);

  return React.useMemo(() => ({ held, send }), [held, send]);
}

export default useRequestedValues;
