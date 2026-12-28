import { NotFoundException } from '@nestjs/common';

/**
 * What a row of `technologies` is, `technologies.kind` (migration 1856910000000). One tracking for
 * three kinds of software: its published names, its versions, its servers, its vulnerabilities and
 * what was decided on them.
 *
 * - `technology`: what applications depend on. Its record is in Technologies (`TEC-n`).
 * - `utility`: a common tool installed on the servers, listed and watched, nothing more. Its record
 *   is in Utilities (`UTI-n`), under the number the row already has.
 * - `application`: the software one or several applications are. It has no record and no reference:
 *   it is read on those applications, which name it in `application_technologies` (one each at most).
 *
 * The rule: **every statement that names `technologies` says which kinds it reads** (`kindAnd`), or
 * why it reads them all (`everyKind`). A list of technologies would otherwise show 7-Zip, and the
 * software of an application, without a word. `software-kind.guard.spec.ts` checks the sources.
 *
 * Names and catalog entries are unique among the technologies and the utilities together, and apart
 * among the software of the applications: Grafana may be a technology here and an application there.
 */
export const SOFTWARE_KINDS = ['technology', 'utility', 'application'] as const;
export type SoftwareKind = (typeof SOFTWARE_KINDS)[number];

/** The kinds that have a record of their own, and a reference. */
export const RECORD_KINDS = ['technology', 'utility'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** The kinds a name, or an entry of the catalog, is unique among: the records together, the software of the applications apart. */
export function namespaceOf(kind: SoftwareKind): readonly SoftwareKind[] {
  return kind === 'application' ? ['application'] : RECORD_KINDS;
}

const PREFIX: Record<RecordKind, string> = { technology: 'TEC', utility: 'UTI' };

export function isSoftwareKind(value: unknown): value is SoftwareKind {
  return (SOFTWARE_KINDS as readonly unknown[]).includes(value);
}

/**
 * ` AND <alias>.kind IN (...)`, to append to a predicate or to the condition of a join. The values are
 * constants, never the caller's input; no kind at all reads no row.
 */
export function kindAnd(alias: string | null, kinds: readonly SoftwareKind[]): string {
  const wanted = Array.from(new Set(kinds));
  for (const kind of wanted) if (!isSoftwareKind(kind)) throw new Error(`Unknown kind of software: ${String(kind)}`);
  if (wanted.length === 0) return ' AND false';
  const column = `${alias ? `${alias}.` : ''}kind`;
  return wanted.length === 1 ? ` AND ${column} = '${wanted[0]}'` : ` AND ${column} IN (${wanted.map((kind) => `'${kind}'`).join(', ')})`;
}

/** The statement reads the three kinds on purpose. Adds nothing to it: `why` is for whoever reads the code. */
export function everyKind(why: string): '' {
  if (!why.trim()) throw new Error('Say why every kind of software is read.');
  return '';
}

/** `TEC-12` or `UTI-12`; null for the software of an application, and without a number. */
export function softwareReference(kind: SoftwareKind, itemNumber: number | null | undefined): string | null {
  return kind === 'application' || itemNumber == null ? null : `${PREFIX[kind]}-${itemNumber}`;
}

/** `softwareReference` in SQL, on the row `alias`. */
export function softwareReferenceSql(alias: string): string {
  return `(CASE ${alias}.kind ${RECORD_KINDS.map((kind) => `WHEN '${kind}' THEN '${PREFIX[kind]}-'`).join(' ')} END || ${alias}.item_number)`;
}

const REFERENCE = new RegExp(`^(${Object.values(PREFIX).join('|')})-(\\d+)$`, 'i');

/** The number of `TEC-12` or `UTI-12`: a row keeps its number when it changes kind, so both find it. */
export function softwareNumberOf(reference: string): string | null {
  return REFERENCE.exec(reference.trim())?.[2] ?? null;
}

/** Where a record is now that its software is of another kind. `reference`: `UTI-29`, or `APP-141` for an application. */
export type MovedTo = { kind: SoftwareKind; reference: string | null };

/** The 404 of a record that changed kind: the screen follows `moved_to`, so that the old links still lead somewhere. */
export function softwareMoved(message: string, movedTo: MovedTo): NotFoundException {
  return new NotFoundException({ statusCode: 404, code: 'SOFTWARE_TYPE_CHANGED', message, moved_to: movedTo });
}
