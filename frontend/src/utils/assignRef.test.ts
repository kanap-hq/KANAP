import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { assignRef } from './assignRef';

describe('assignRef', () => {
  it('gives the value to a callback ref', () => {
    const ref = vi.fn();
    assignRef(ref, 3);
    assignRef(ref, null);
    expect(ref.mock.calls).toEqual([[3], [null]]);
  });

  it('writes the value on an object ref', () => {
    const ref = createRef<HTMLInputElement>();
    const input = document.createElement('input');
    assignRef(ref, input);
    expect(ref.current).toBe(input);
    assignRef(ref, null);
    expect(ref.current).toBe(null);
  });

  it('does nothing when there is no ref', () => {
    expect(() => assignRef(undefined, 3)).not.toThrow();
  });
});