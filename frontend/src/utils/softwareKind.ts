/**
 * The kinds of software one tracking covers (`backend/src/technologies/software-kind.ts`): a technology,
 * a utility, or the software an application is, which is read on that application.
 */
export type SoftwareKind = 'technology' | 'utility' | 'application';
export const SOFTWARE_KINDS: readonly SoftwareKind[] = ['technology', 'utility', 'application'];

const LISTS: Record<SoftwareKind, string> = { technology: '/it/technologies', utility: '/it/utilities', application: '/it/applications' };

/** The page of a record of this kind, by its reference (`UTI-29`) or its id. */
export const softwarePath = (kind: SoftwareKind, reference: string): string => `${LISTS[kind]}/${encodeURIComponent(reference)}`;

/** The list of the records of this kind. */
export const softwareListPath = (kind: SoftwareKind): string => LISTS[kind];

/** Where a record went when its software changed kind: the 404 of its old address says it. Null for any other error. */
export function movedSoftware(error: unknown): { kind: SoftwareKind; reference: string } | null {
  const data = (error as { response?: { data?: { code?: string; moved_to?: { kind?: SoftwareKind; reference?: string | null } } } } | null)?.response?.data;
  const to = data?.code === 'SOFTWARE_TYPE_CHANGED' ? data.moved_to : null;
  return to?.kind && to.reference && to.kind in LISTS ? { kind: to.kind, reference: to.reference } : null;
}
