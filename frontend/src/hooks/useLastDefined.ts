import { useRef } from 'react';

/**
 * The value, or while it is undefined the last value it had: what a page keeps on screen while the
 * next answer loads, so the screen does not empty and jump back.
 */
export default function useLastDefined<T>(value: T | undefined): T | undefined {
  const last = useRef(value);
  if (value !== undefined) last.current = value;
  return value ?? last.current;
}
