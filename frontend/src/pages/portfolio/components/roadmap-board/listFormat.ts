import { namesInSentence } from '../../../../components/finance/heldChoices';

/** Names joined the way the reader's language joins a list ("A, B and C", "A, B et C"). */
export function joinNames(names: string[], locale: string): string {
  return names.length < 2 ? (names[0] ?? '') : namesInSentence(locale, names);
}

export type ListPart = { item: number } | { text: string };

/**
 * The same list, cut into its items and the words between them, for a list whose items are
 * elements (a button per name): `{ item: index }` for an item, `{ text }` for what joins them.
 */
export function listParts(count: number, locale: string): ListPart[] {
  const placeholders = Array.from({ length: count }, (_, i) => `\u0000${i}\u0000`);
  return joinNames(placeholders, locale).split(/\u0000(\d+)\u0000/).flatMap((piece, i): ListPart[] => {
    if (i % 2 === 1) return [{ item: Number(piece) }];
    return piece ? [{ text: piece }] : [];
  });
}
