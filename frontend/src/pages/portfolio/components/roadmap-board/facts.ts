/**
 * The four facts above the roadmap, counted from the answer alone: each number the page shows is
 * one of these, and can be redone by hand from the response. A hidden project is counted, never
 * named (its name is null).
 */
import { gapOf, toDay } from './geometry';
import type { RoadmapProject, RoadmapResponse, RoadmapWho } from './types';

export interface LateEnds {
  /** Projects whose calculated end is after their end in force. */
  late: number;
  /** Projects with a calculated end. */
  withEnd: number;
  /** The late project that ends last (the first in rank on a tie); `name` null when hidden. */
  latest: { name: string | null; weeks: number } | null;
}

export function lateEnds(roadmap: RoadmapResponse): LateEnds {
  const withEnd = roadmap.projects.filter((p) => p.end);
  const late = withEnd.filter((p) => p.againstCurrent.code === 'late');
  const latest = late.reduce<(typeof late)[number] | null>((best, p) => (!best || (p.end as string) > (best.end as string) ? p : best), null);
  return {
    late: late.length,
    withEnd: withEnd.length,
    latest: latest && { name: latest.name, weeks: latest.againstCurrent.weeks ?? 0 },
  };
}

/** Who holds late ends: a person (with the portfolio reports) or a team, and how many ends. */
export interface Holder {
  who: RoadmapWho;
  projects: number;
}

/** The holders of the late ends, most ends first, then in the order of the roadmap. */
export function lateHolders(roadmap: RoadmapResponse): Holder[] {
  const byKey = new Map<string, Holder>();
  for (const p of roadmap.projects) {
    const who = p.againstCurrent.code === 'late' ? p.againstCurrent.who : null;
    if (!who) continue;
    const key = who.personId ? `p:${who.personId}` : `t:${who.teamId ?? ''}`;
    const holder = byKey.get(key);
    if (holder) holder.projects += 1;
    else byKey.set(key, { who, projects: 1 });
  }
  return [...byKey.values()].sort((a, b) => b.projects - a.projects);
}

/**
 * How a project's deadline stands: held only when its calculated end is known and not after it;
 * missed by n weeks; or not held because the project has no calculated end. Null without a deadline.
 */
export function deadlineState(p: Pick<RoadmapProject, 'deadline' | 'deadlineGapWeeks'>): 'held' | 'missed' | 'unscheduled' | null {
  if (!p.deadline) return null;
  if (p.deadlineGapWeeks == null) return 'unscheduled';
  return p.deadlineGapWeeks > 0 ? 'missed' : 'held';
}

/**
 * By how much a deadline is missed: in days under a week (the calculated end falls on a Friday, so
 * a deadline of that Thursday is one day late), else in weeks of the roadmap.
 */
export function deadlineMiss(p: Pick<RoadmapProject, 'deadline' | 'deadlineGapWeeks' | 'end'>): { unit: 'days' | 'weeks'; count: number } {
  const days = p.end && p.deadline ? toDay(p.end) - toDay(p.deadline) : 0;
  return days > 0 && days < 7 ? { unit: 'days', count: days } : { unit: 'weeks', count: Math.max(0, p.deadlineGapWeeks ?? 0) };
}

export interface RoadmapEnd {
  /** The latest calculated end (`YYYY-MM-DD`), or null when no project has one. */
  end: string | null;
  /** Projects whose mandatory deadline does not hold, in rank order; `name` null when hidden. */
  deadlinesMissed: Array<{ key: string; name: string | null }>;
}

export function roadmapEnd(roadmap: RoadmapResponse): RoadmapEnd {
  const end = roadmap.projects.reduce<string | null>((max, p) => (p.end && (!max || p.end > max) ? p.end : max), null);
  return {
    end,
    deadlinesMissed: roadmap.projects
      .filter((p) => { const state = deadlineState(p); return state === 'missed' || state === 'unscheduled'; })
      .map((p) => ({ key: p.key, name: p.name })),
  };
}

/**
 * What to complete, one count per code: projects without effort, persons without a contributor
 * card, availabilities left at the default, projects whose load goes to their lead alone
 * (`lead_only`), projects with nobody named (`nobody_named`, not computed). Nothing left to do
 * (`nothing_left`) is not something to complete.
 */
export interface ToComplete {
  effortMissing: number;
  withoutCard: number;
  defaultAvailability: number;
  leadOnly: number;
  nobodyNamed: number;
}

const persons = (list: RoadmapWho[]) => list.reduce((sum, who) => sum + who.persons, 0);

export function toComplete(roadmap: RoadmapResponse): ToComplete {
  const { excluded, signals, withoutCard, defaultAvailability } = roadmap.missing;
  return {
    effortMissing: excluded.filter((e) => e.code === 'effort_missing').length,
    withoutCard: persons(withoutCard),
    defaultAvailability: persons(defaultAvailability),
    leadOnly: new Set(signals.filter((s) => s.code === 'lead_only').map((s) => s.projectKey)).size,
    nobodyNamed: excluded.filter((e) => e.code === 'nobody_named').length,
  };
}

export function proposalFacts(roadmap: RoadmapResponse) {
  const gaps = roadmap.projects.map((p) => gapOf(p).kind);
  const deadlines = roadmap.projects.filter((p) => p.deadline);
  // From the first Monday to the last Friday, inclusive. No end means no duration.
  const durations = roadmap.projects.flatMap((p) => p.start && p.end
    ? [Math.floor((toDay(p.end) - toDay(p.start)) / 7) + 1] : []);
  return {
    earlier: gaps.filter((g) => g === 'early').length,
    later: gaps.filter((g) => g === 'late').length,
    unchanged: gaps.filter((g) => g === 'same').length,
    held: deadlines.filter((p) => deadlineState(p) === 'held').length,
    deadlines: deadlines.length,
    paused: roadmap.projects.filter((p) => p.parts.some((part) => part.pausedWeeks > 0)).length,
    weeks: durations.length ? durations.reduce((sum, weeks) => sum + weeks, 0) / durations.length : null,
    end: roadmapEnd(roadmap).end,
    idle: roadmap.idleTotal,
  };
}
