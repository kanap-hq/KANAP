/**
 * How many chosen names a closed multiple-choice field shows before "+N": the whole names that
 * fit, then the count of the others. A name is cut (ellipsis) only when it does not fit alone, so
 * at least one name is always shown.
 *
 * The widths come from the field itself (`MultiChoiceField` measures each name in its own font);
 * this function only does the arithmetic, so it runs without a layout engine.
 */
export type MultiChoiceSummaryInput = {
  /** The width of each chosen name, in the order the field shows them. */
  widths: readonly number[];
  /** The width the text may take. Zero or less means unknown: every name is shown. */
  available: number;
  /** The width of the separator between two names (", "). */
  separator: number;
  /** The width of the "+N" mark, its gap included, for N hidden names. */
  more: (hidden: number) => number;
};

export type MultiChoiceSummary = {
  /** The names shown, from the first. */
  shown: number;
  /** Names left out, summed up by "+N". */
  hidden: number;
  /** The first name does not fit even alone: it is cut with an ellipsis. */
  cut: boolean;
};

export function summarizeMultiChoice({ widths, available, separator, more }: MultiChoiceSummaryInput): MultiChoiceSummary {
  const count = widths.length;
  if (count === 0) return { shown: 0, hidden: 0, cut: false };
  if (!(available > 0)) return { shown: count, hidden: 0, cut: false };
  const textWidth = (names: number) => {
    let total = 0;
    for (let i = 0; i < names; i += 1) total += widths[i];
    return total + separator * Math.max(0, names - 1);
  };
  if (textWidth(count) <= available) return { shown: count, hidden: 0, cut: false };
  for (let names = count - 1; names >= 1; names -= 1) {
    if (textWidth(names) + more(count - names) <= available) return { shown: names, hidden: count - names, cut: false };
  }
  return { shown: 1, hidden: count - 1, cut: true };
}
