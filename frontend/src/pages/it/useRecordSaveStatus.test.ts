import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRecordSaveStatus } from './useRecordSaveStatus';

describe('record save feedback', () => {
  it.each([true, false])('withholds success if a concurrent edit failed (success first: %s)', async (successFirst) => {
    const { result } = renderHook(() => useRecordSaveStatus('A'));
    let finish!: (ok: boolean) => void;
    const pending = new Promise<boolean>((resolve) => { finish = resolve; });
    await act(async () => {
      result.current.track(pending);
      await result.current.track(Promise.resolve(successFirst));
    });
    expect(result.current.status).toBe('saving');
    await act(async () => finish(!successFirst));
    expect(result.current.status).toBe('idle');
    await act(async () => { await result.current.track(Promise.resolve(true)); });
    expect(result.current.status).toBe('saved');
  });

  it('ignores a late response from the previous record', async () => {
    const { result, rerender } = renderHook((id) => useRecordSaveStatus(id), { initialProps: 'A' });
    let finish!: () => void;
    act(() => { result.current.track(new Promise<void>((resolve) => { finish = resolve; })); });
    rerender('B');
    expect(result.current.status).toBe('idle');
    await act(async () => finish());
    expect(result.current.status).toBe('idle');
  });
});
