import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '../../i18n';
import { useHeldChoices } from './useHeldChoices';

type Option = { id: string; name: string };
const make = (id: string, name: string): Option => ({ id, name });
const OPTIONS: Option[] = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }];

describe('useHeldChoices', () => {
  it('holds the identifiers not yet named in one waiting row while the options load', () => {
    const { result } = renderHook(() => useHeldChoices<Option>(undefined, ['gone', 'a'], make));
    expect(result.current.selected.map((option) => option.name)).toEqual(['Loading…']);
    expect(result.current.toIds(result.current.selected)).toEqual(['gone', 'a']);
    expect(result.current.toIds([])).toEqual([]);
  });

  it('never turns a waiting row kept from before into identifiers once the options are there', () => {
    const { result, rerender } = renderHook(({ options }) => useHeldChoices<Option>(options, ['gone'], make), {
      initialProps: { options: undefined as Option[] | undefined },
    });
    const waiting = result.current.selected[0];
    rerender({ options: OPTIONS });
    expect(result.current.selected.map((option) => option.name)).toEqual(['Value no longer available']);
    expect(result.current.toIds([...result.current.selected, waiting])).toEqual(['gone']);
  });

  it('hands over each identifier once', () => {
    const { result } = renderHook(() => useHeldChoices<Option>(OPTIONS, ['a', 'a', 'b'], make));
    expect(result.current.toIds(result.current.selected)).toEqual(['a', 'b']);
  });
});
