import { describe, expect, it } from 'vitest';
import { summarizeMultiChoice } from './multiChoiceSummary';

const more = (hidden: number) => 4 + 8 * (1 + String(hidden).length);

describe('summarizeMultiChoice', () => {
  it('shows every name when they fit', () => {
    expect(summarizeMultiChoice({ widths: [30, 30], available: 100, separator: 8, more })).toEqual({ shown: 2, hidden: 0, cut: false });
  });

  it('shows the whole names that fit, then counts the others', () => {
    // 80 + 8 + 90 + 8 + 70 = 256 for three names; with "+4" (4 + 16) that is 276.
    const widths = [80, 90, 70, 60, 60, 60, 60];
    expect(summarizeMultiChoice({ widths, available: 280, separator: 8, more })).toEqual({ shown: 3, hidden: 4, cut: false });
  });

  it('keeps room for the count before adding a name', () => {
    // Two names take 178 and fit the width alone, but not with "+1" (20).
    expect(summarizeMultiChoice({ widths: [80, 90, 70], available: 190, separator: 8, more })).toEqual({ shown: 1, hidden: 2, cut: false });
  });

  it('cuts the first name only when it does not fit alone', () => {
    expect(summarizeMultiChoice({ widths: [300, 40], available: 120, separator: 8, more })).toEqual({ shown: 1, hidden: 1, cut: true });
    expect(summarizeMultiChoice({ widths: [300], available: 120, separator: 8, more })).toEqual({ shown: 1, hidden: 0, cut: true });
  });

  it('shows every name while the width is unknown', () => {
    expect(summarizeMultiChoice({ widths: [0, 0, 0], available: 0, separator: 0, more })).toEqual({ shown: 3, hidden: 0, cut: false });
  });

  it('shows nothing for no value', () => {
    expect(summarizeMultiChoice({ widths: [], available: 200, separator: 8, more })).toEqual({ shown: 0, hidden: 0, cut: false });
  });
});
