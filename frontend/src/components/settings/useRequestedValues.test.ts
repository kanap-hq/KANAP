import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRequestedValues } from './useRequestedValues';

type Deferred = { promise: Promise<void>; resolve: () => void; reject: (error: unknown) => void };

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const refused = Object.assign(new Error('Bad Request'), { response: { status: 400, data: { message: 'No.' } } });
const busy = Object.assign(new Error('busy'), { response: { status: 503, data: { code: 'busy' } } });

describe('useRequestedValues', () => {
  it('holds the stored value while nothing was asked', () => {
    const { result } = renderHook(() => useRequestedValues());
    expect(result.current.held('name', 'A')).toBe('A');
  });

  it('holds the value on its way: going back to the stored value then counts as a change to send', async () => {
    const { result } = renderHook(() => useRequestedValues());
    const answer = deferred();
    expect(result.current.held('name', 'A')).toBe('A');
    let sending: Promise<unknown> | undefined;
    act(() => { sending = result.current.send('name', 'B', () => answer.promise); });
    expect(result.current.held('name', 'A')).toBe('B');
    expect(result.current.held('other', 'A')).toBe('A');
    answer.resolve();
    await act(async () => { await sending; });
  });

  it('holds the stored value again once the server refuses the value asked', async () => {
    const { result } = renderHook(() => useRequestedValues());
    result.current.held('name', 'A');
    await act(async () => {
      await expect(result.current.send('name', 'B', async () => { throw refused; })).rejects.toBe(refused);
    });
    expect(result.current.held('name', 'A')).toBe('A');
  });

  it('holds the stored value again when the busy server puts the value off', async () => {
    const { result } = renderHook(() => useRequestedValues());
    result.current.held('name', 'A');
    await act(async () => {
      await expect(result.current.send('name', 'B', async () => { throw busy; })).rejects.toBe(busy);
    });
    expect(result.current.held('name', 'A')).toBe('A');
  });

  it('holds the value answered until the stored value changes', async () => {
    const { result } = renderHook(() => useRequestedValues());
    result.current.held('name', 'A');
    await act(async () => { await result.current.send('name', 'B', async () => undefined); });
    // The page has not shown the answer yet: the server holds what was asked.
    expect(result.current.held('name', 'A')).toBe('B');
    // The stored value changed (the answer, or someone else since): it is what the server holds.
    expect(result.current.held('name', 'C')).toBe('C');
    expect(result.current.held('name', 'A')).toBe('A');
  });

  it('keeps the latest value asked when an earlier one is refused', async () => {
    const { result } = renderHook(() => useRequestedValues());
    result.current.held('name', 'A');
    const first = deferred();
    const second = deferred();
    let one: Promise<unknown> | undefined;
    let two: Promise<unknown> | undefined;
    act(() => {
      one = result.current.send('name', 'B', () => first.promise).catch(() => undefined);
      two = result.current.send('name', 'C', () => second.promise);
    });
    first.reject(refused);
    await act(async () => { await one; });
    expect(result.current.held('name', 'A')).toBe('C');
    second.resolve();
    await act(async () => { await two; });
    expect(result.current.held('name', 'A')).toBe('C');
  });

  it('holds the latest value answered while the stored value shows an earlier one of the same field', async () => {
    const { result } = renderHook(() => useRequestedValues());
    result.current.held('name', 'A');
    const first = deferred();
    let one: Promise<unknown> | undefined;
    act(() => { one = result.current.send('name', 'B', () => first.promise); });
    // C is typed while B is on its way; B lands, then C goes.
    expect(result.current.held('name', 'A')).toBe('B');
    first.resolve();
    await act(async () => { await one; });
    await act(async () => { await result.current.send('name', 'C', async () => undefined); });
    // B's answer shows (a late render or a reread from before C): the server holds C.
    expect(result.current.held('name', 'B')).toBe('C');
    expect(result.current.held('name', 'C')).toBe('C');
    expect(result.current.held('name', 'B')).toBe('B');
  });
});
