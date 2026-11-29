import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useHeldChoices } from './useHeldChoices';

type Option = { id: string; name: string };
const make = (id: string, name: string): Option => ({ id, name });
const OPTIONS: Option[] = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }];

describe('useHeldChoices', () => {
  it('holds the identifiers not yet named in one waiting row while the options load', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useHeldChoices<Option>({ options: undefined, value: ['gone', 'a'], make, onChange }));
    expect(result.current.value.map((option) => option.name)).toEqual(['Loading…']);
    expect(result.current.loading).toBe(true);
    result.current.onChange(result.current.value);
    expect(onChange).toHaveBeenLastCalledWith(['gone', 'a']);
    result.current.onChange([]);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('never turns a waiting row kept from before into identifiers once the options are there', () => {
    const onChange = vi.fn();
    const { result, rerender } = renderHook(({ options }) => useHeldChoices<Option>({ options, value: ['gone'], make, onChange }), {
      initialProps: { options: undefined as Option[] | undefined },
    });
    const waiting = result.current.value[0];
    expect(result.current.getOptionWaiting(waiting)).toBe(true);
    rerender({ options: OPTIONS });
    expect(result.current.value.map((option) => option.name)).toEqual(['Value no longer available']);
    result.current.onChange([...result.current.value, waiting]);
    expect(onChange).toHaveBeenLastCalledWith(['gone']);
  });

  it('reads a chosen value as not loaded when the options failed, as gone only from options read', () => {
    const onChange = vi.fn();
    const { result, rerender } = renderHook(({ options, failed }) => useHeldChoices<Option>({ options, value: ['a', 'gone'], make, onChange, failed }), {
      initialProps: { options: undefined as Option[] | undefined, failed: true },
    });
    expect(result.current.value.map((option) => option.name)).toEqual(['Name not loaded', 'Name not loaded']);
    rerender({ options: OPTIONS, failed: false });
    expect(result.current.value.map((option) => option.name)).toEqual(['Alpha', 'Value no longer available']);
  });

  it('hands over each identifier once', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useHeldChoices<Option>({ options: OPTIONS, value: ['a', 'a', 'b'], make, onChange }));
    result.current.onChange(result.current.value);
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b']);
  });

  it('stands for the chosen identifiers in one row for a person who may not read the options', () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useHeldChoices<Option>({ options: undefined, value: ['a', 'b'], make, onChange, withheld: '2 chosen' }));
    expect(result.current.value.map((option) => option.name)).toEqual(['2 chosen']);
    expect(result.current.loading).toBe(false);
    result.current.onChange(result.current.value);
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b']);
  });
});
