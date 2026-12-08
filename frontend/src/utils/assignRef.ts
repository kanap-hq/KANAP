import type React from 'react';

/**
 * Puts `value` on a React reference, be it a callback or an object. The object selectors call it
 * twice in a row for the same node: once for the reference MUI's `inputProps` carries and once
 * for the field's own `ref`, and either one may be absent.
 */
export function assignRef<T>(target: React.Ref<T | null> | undefined, value: T | null) {
  if (!target) return;
  if (typeof target === 'function') {
    target(value);
  } else {
    (target as React.MutableRefObject<T | null>).current = value;
  }
}