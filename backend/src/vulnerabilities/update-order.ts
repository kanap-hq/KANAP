import type { FlawFigures } from './linux-packages/package-updates';

/** What ranks an update, of a software as of a package. The marks are those of the applications the person reads. */
export type Urgency = { open: FlawFigures; closed: FlawFigures; critical: boolean; external_facing: boolean };

/**
 * What to update first: a line with an exploited flaw, then one of an application at the highest criticality of the
 * workspace, then one of an application open to the Internet, then the number of exploited flaws to handle, then of
 * critical or high ones. No score, and a line without a fix follows the same order. At equal rank, the update that
 * closes the most comes first, so that under a filter one that closes none of the flaws shown never passes, on its
 * servers alone, one that closes some.
 */
export function byUrgency(a: Urgency, b: Urgency): number {
  return Number(b.open.exploited > 0) - Number(a.open.exploited > 0)
    || Number(b.critical) - Number(a.critical)
    || Number(b.external_facing) - Number(a.external_facing)
    || b.open.exploited - a.open.exploited
    || b.open.severe - a.open.severe
    || b.closed.exploited - a.closed.exploited
    || b.closed.severe - a.closed.severe
    || b.closed.total - a.closed.total;
}
