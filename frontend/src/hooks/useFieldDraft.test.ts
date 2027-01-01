import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useFieldDraft } from './useFieldDraft';

function setup(initial = 'stored') {
  return renderHook(({ value }) => useFieldDraft(value), { initialProps: { value: initial } });
}

describe('useFieldDraft', () => {
  it('follows the stored value when the field is not focused', () => {
    const { result, rerender } = setup();
    rerender({ value: 'next' });
    expect(result.current.draft).toBe('next');
  });

  it('keeps what the user types when a save lands during the edit', () => {
    const { result, rerender } = setup();
    act(() => { result.current.onFocus(); });
    act(() => { result.current.setDraft('typed again'); });
    rerender({ value: 'earlier save' });
    expect(result.current.draft).toBe('typed again');
  });

  it('shows a stored change that lands while the field only has focus (a normalised value)', () => {
    const { result, rerender } = setup('  raw  ');
    act(() => { result.current.onFocus(); });
    rerender({ value: 'raw' });
    expect(result.current.draft).toBe('raw');
  });

  it('follows the stored value again after blur, and a programmatic reset does not lock it', () => {
    const { result, rerender } = setup();
    act(() => { result.current.onFocus(); });
    act(() => { result.current.setDraft('typed'); });
    act(() => { result.current.onBlur(); });
    act(() => { result.current.setDraft('stored'); });
    rerender({ value: 'saved elsewhere' });
    expect(result.current.draft).toBe('saved elsewhere');
  });

  it('shows the stored value again when the value sent after a pause is refused, the field still focused', () => {
    const { result } = setup();
    act(() => { result.current.onFocus(); });
    act(() => { result.current.setDraft('refused'); });
    act(() => { result.current.revert('refused'); });
    expect(result.current.draft).toBe('stored');
  });

  it('keeps what was typed after the value refused', () => {
    const { result } = setup();
    act(() => { result.current.onFocus(); });
    act(() => { result.current.setDraft('refused'); });
    act(() => { result.current.setDraft('refused, then more'); });
    act(() => { result.current.revert('refused'); });
    expect(result.current.draft).toBe('refused, then more');
  });

  it('follows the stored value again once the refused value is reverted, the field still focused', () => {
    const { result, rerender } = setup();
    act(() => { result.current.onFocus(); });
    act(() => { result.current.setDraft('refused'); });
    act(() => { result.current.revert('refused'); });
    rerender({ value: 'saved elsewhere' });
    expect(result.current.draft).toBe('saved elsewhere');
  });

  it('shows on leaving the field the value the server stored for what was typed (normalised)', () => {
    const normalize = (text: string) => text.trim().replace(/\s+/g, ' ');
    const { result, rerender } = renderHook(({ value }) => useFieldDraft(value, normalize), { initialProps: { value: 'stored' } });
    act(() => { result.current.onFocus(); });
    act(() => { result.current.setDraft('  Two   words '); });
    // Saved after the pause, the field still focused: the stored value lands while the person edits.
    rerender({ value: 'Two words' });
    expect(result.current.draft).toBe('  Two   words ');
    act(() => { result.current.onBlur(); });
    expect(result.current.draft).toBe('Two words');
  });

  it('keeps on leaving the field a text the stored value does not hold yet', () => {
    const normalize = (text: string) => text.trim();
    const { result, rerender } = renderHook(({ value }) => useFieldDraft(value, normalize), { initialProps: { value: 'stored' } });
    act(() => { result.current.onFocus(); });
    act(() => { result.current.setDraft('ab'); });
    rerender({ value: 'a' });
    act(() => { result.current.onBlur(); });
    expect(result.current.draft).toBe('ab');
  });

  it('keeps the text of a draft the record refused, and follows another record again', () => {
    const { result, rerender } = renderHook(({ value, refused }) => useFieldDraft(value, undefined, refused), {
      initialProps: { value: 'typed', refused: true },
    });
    rerender({ value: 'stored', refused: true });
    expect(result.current.draft).toBe('typed');
    rerender({ value: 'of another record', refused: true });
    expect(result.current.draft).toBe('of another record');
  });
});
