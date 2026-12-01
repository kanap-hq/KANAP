import { useLayoutEffect, useRef } from 'react';

/**
 * The value, or while it is undefined the last value it had on screen: what a page keeps on screen while
 * the next answer loads, so the screen does not empty and jump back. `drop` lets nothing through and
 * forgets the last value (a failed read: the former value would be taken for the new one).
 *
 * The last value is kept once drawn, never during a render React may drop.
 */
export default function useLastDefined<T>(value: T | undefined, drop = false): T | undefined {
  const last = useRef(value);
  useLayoutEffect(() => {
    if (drop) last.current = undefined;
    else if (value !== undefined) last.current = value;
  });
  if (drop) return undefined;
  return value ?? last.current;
}
