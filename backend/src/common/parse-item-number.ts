/** Largest value stored in a PostgreSQL `integer` column (`item_number`). */
export const ITEM_NUMBER_MAX = 2_147_483_647;

/**
 * The record number in `text`, or null when it is not a PostgreSQL integer
 * from 0 through 2147483647. Leading zeros are ignored (`00012` is 12).
 * A digit string longer than 10 characters after those zeros is null, so a
 * value that would not fit in a JavaScript safe integer never reaches an
 * integer column. Empty text and any non-digit character are null.
 */
export function parseItemNumber(text: string | null | undefined): number | null {
  if (text == null) return null;
  const raw = String(text).trim();
  if (!/^\d+$/.test(raw)) return null;
  const digits = raw.replace(/^0+/, '') || '0';
  if (digits.length > 10) return null;
  const value = Number(digits);
  if (!Number.isSafeInteger(value) || value > ITEM_NUMBER_MAX) return null;
  return value;
}

/**
 * The prefixes of the references the database numbers at insertion (suppliers, companies,
 * contacts, departments, contracts: migration 1856240000000). Their records also carry codes of
 * their own that look like one (`SUP-013`, the ERP ID of a sample supplier): a number written with
 * a leading zero is no reference of these families.
 */
const PADDED_NUMBER_REFUSED_PREFIXES: ReadonlySet<string> = new Set(['SUP', 'COMP', 'CTCT', 'DEPT', 'CTR']);

/**
 * True when `digits`, read as a number of a `prefix` reference (or as the bare number of that
 * family), is written with a leading zero in a family whose references refuse it (`SUP-013`).
 */
export function isPaddedReferenceNumber(prefix: string | null | undefined, digits: string): boolean {
  return !!prefix && PADDED_NUMBER_REFUSED_PREFIXES.has(prefix.toUpperCase()) && /^0\d/.test(digits);
}

/**
 * The number a cell or a search names as a `prefix` reference: `SUP-12`, without case, the prefix
 * followed by a dash, a space or the number itself (`SUP 12`, `SUP12`, as the incident import reads
 * `INC 12`), or the bare number `12` unless `prefixRequired`. Null for anything else, a number with
 * a leading zero of these families included (`SUP-013`, `013`: text, such as an ERP ID).
 */
export function parseReferenceNumber(
  text: string | null | undefined,
  prefix: string,
  options: { prefixRequired?: boolean } = {},
): number | null {
  const match = String(text ?? '').trim().match(/^(?:([A-Z]+)[-\s]?)?(\d+)$/i);
  if (!match) return null;
  if (match[1] ? match[1].toUpperCase() !== prefix.toUpperCase() : options.prefixRequired) return null;
  if (isPaddedReferenceNumber(prefix, match[2])) return null;
  return parseItemNumber(match[2]);
}

/**
 * The digits a text starts the references of a `prefix` family with: `COMP-1` gives `1`, `COMP-`
 * gives the empty string (every reference of the family starts with it), `COMP-12` gives `12`. Null
 * when the text starts no reference of that family: `COMP` without its dash, the digits alone (a
 * text search), `COMP-013` (a leading zero, which no reference of these families is written as) and
 * anything else. The family's records all carry a reference, so the empty digits match all of them.
 */
export function parseReferenceStart(text: string | null | undefined, prefix: string): string | null {
  const match = String(text ?? '').trim().match(/^([A-Z]+)-(\d*)$/i);
  if (!match || match[1].toUpperCase() !== prefix.toUpperCase()) return null;
  return isPaddedReferenceNumber(prefix, match[2]) ? null : match[2];
}

/**
 * What the quick search of a list or of a picker does with a typed text of a reference family, where
 * a resolution (a file, a link, an import) keeps the whole reference alone (`parseReferenceNumber`).
 * At most one of the two is set: `COMP-1` gives `{ digits: '1' }`, the records whose reference
 * starts with it (COMP-1, COMP-10 to COMP-19, COMP-100); `COMP 12` and `COMP12`, which no reference
 * is written as but name one, give `{ number: 12 }`. Null when the text is neither.
 *
 * The digits hold nothing but 0 to 9, so a search comparing them against the number's text
 * (`item_number::text LIKE :digits || '%'`) takes no LIKE wildcard from the request.
 */
export interface ReferenceSearch {
  /** The digits every reference starting with the text shares (`COMP-1` → `1`, `COMP-` → ``). */
  digits: string | null;
  /** The one reference the text names whole (`COMP 12`, `COMP12`). */
  number: number | null;
}

export function parseReferenceSearch(text: string | null | undefined, prefix: string): ReferenceSearch | null {
  const digits = parseReferenceStart(text, prefix);
  if (digits !== null) return { digits, number: null };
  const number = parseReferenceNumber(text, prefix, { prefixRequired: true });
  return number === null ? null : { digits: null, number };
}
