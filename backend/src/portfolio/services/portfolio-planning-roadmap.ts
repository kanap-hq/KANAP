/**
 * Portfolio roadmap calculation, opening or proposing and what it returns
 * (planning rules, sections 8 and 9).
 *
 * One calculation, launched two ways. On opening, the starts in force are
 * kept: a project not started does not start before its planned start, and the
 * parts served first kept by the roadmap in force are served first again, in
 * their order. Proposing frees the starts and judges every deadline anew;
 * "not before", dependencies and deadlines stay. Starts
 * are the Monday of the first week, ends the Friday of the last one. Pure
 * functions; the result holds codes, dates and numbers only.
 */
import {
  PlaceHolder,
  PlanningItem,
  ServedFirstPart,
  UnscheduledReason,
  lastWeekBy,
  mondayOf,
  planPortfolio,
  weekFriday,
  weekMonday,
} from './portfolio-planning-calculation';
import {
  PlanningExclusion,
  PlanningInput,
  PlanningShareGap,
  PlanningSignal,
  isStarted,
  preparePlanning,
} from './portfolio-planning-prepare';

export type PlanningLaunch = 'open' | 'propose';

export interface RoadmapPart {
  persons: string[];
  start: string | null;
  /** Monday of the first week of work; the part waits between its start and this week. */
  firstWork: string | null;
  end: string | null;
  waitWeeks: number;
  pausedWeeks: number;
  waitHolders: PlaceHolder[];
  pauseHolders: PlaceHolder[];
}

/**
 * The calculated end against the end in force: holds (weeks <= 0, early by
 * -weeks), late by weeks because of personId, no end in force, or not scheduled.
 */
export interface RoadmapAgainstCurrent {
  code: 'holds' | 'late' | 'no_end_in_force' | 'not_scheduled';
  weeks: number | null;
  personId: string | null;
}

export interface RoadmapProject {
  projectId: string;
  /** 1-based position in the order. */
  rank: number;
  /** Monday of the first week the project holds a place: the start validating writes. */
  start: string | null;
  /** Monday of the first week of work. */
  firstWork: string | null;
  end: string | null;
  /** Independent project with a part that cannot be scheduled: the end of the others; the end is unknown. */
  partialEnd: string | null;
  reason: UnscheduledReason | null;
  /** No planned start nor end in force: computed at its rank and shown without dates. */
  noDates: boolean;
  parts: RoadmapPart[];
  heldBy: string[];
  servedFirst: boolean;
  deadlineGapWeeks: number | null;
  /** Every person with days after the deadline when it cannot hold even served first alone, most days first. */
  deadlineMissing: Array<{ personId: string; days: number }>;
  deadlineLateBecause: string[];
  againstCurrent: RoadmapAgainstCurrent;
  /**
   * The calculated dates validating starts from; null when nothing is written (not
   * scheduled). A started project keeps its start here, an unknown end is null; the
   * validation decides what it writes from them (`portfolio-planning-versions.ts`).
   */
  validation: { plannedStart: string | null; plannedEnd: string | null } | null;
}

export interface RoadmapWeek {
  monday: string;
  /** days[personId][projectId]. */
  days: Record<string, Record<string, number>>;
  /** Capacity left free per person while one of her parts, free to start, had no place. */
  idle: Record<string, number>;
}

export interface RoadmapResult {
  launch: PlanningLaunch;
  /** Monday of week 0. */
  weekZero: string;
  order: string[];
  capacity: Record<string, number>;
  projects: RoadmapProject[];
  excluded: PlanningExclusion[];
  signals: PlanningSignal[];
  shareGaps: PlanningShareGap[];
  weeks: RoadmapWeek[];
  idleTotal: number;
  maxFront: number;
  /** Remaining effort the settings leave out, in days (`notCountedBusinessDays` of the preparation). */
  notCounted: { businessDays: number };
  /** What validating keeps for the whole roadmap, with the rank and the settings: the parts served first, in their order. */
  validation: { servedFirst: ServedFirstPart[] };
}

export function computeRoadmap(input: PlanningInput, launch: PlanningLaunch): RoadmapResult {
  const { today, settings } = input;
  const prepared = preparePlanning(input);
  const byId = new Map(input.projects.map((p) => [p.id, p]));

  // On opening, a project not started takes no place and does no work before its planned start.
  const items: PlanningItem[] = prepared.items.map((item) => {
    const p = byId.get(item.id);
    if (launch !== 'open' || !p || isStarted(p) || !p.plannedStart) return item;
    return { ...item, startInForce: p.plannedStart };
  });

  const r = planPortfolio(items, settings.maxParallel, settings.countBusinessEffort, prepared.capacity, today, {
    allowPause: settings.allowPause,
    stalled: prepared.stalled,
    servedFirstInForce: launch === 'open' ? input.servedFirstInForce : null,
  });
  const monday = (w: number | null) => (w == null ? null : weekMonday(w, today));
  const friday = (w: number | null) => (w == null ? null : weekFriday(w, today));

  const projects: RoadmapProject[] = items.map((item, i) => {
    const p = byId.get(item.id);
    const c = r.projects[item.id];
    let againstCurrent: RoadmapAgainstCurrent;
    if (c.endWeek == null) againstCurrent = { code: 'not_scheduled', weeks: null, personId: null };
    else if (!p?.plannedEnd) againstCurrent = { code: 'no_end_in_force', weeks: null, personId: null };
    else {
      const weeks = c.endWeek - lastWeekBy(p.plannedEnd, today);
      againstCurrent = weeks > 0 ? { code: 'late', weeks, personId: c.heldBy[0] ?? null } : { code: 'holds', weeks, personId: null };
    }
    const started = p ? isStarted(p) : false;
    return {
      projectId: item.id,
      rank: i + 1,
      start: monday(c.startWeek),
      firstWork: monday(c.firstWorkWeek),
      end: friday(c.endWeek),
      partialEnd: friday(c.partialEndWeek),
      reason: c.reason,
      noDates: !p?.plannedStart && !p?.plannedEnd,
      parts: c.parts.map((part) => ({
        persons: part.persons,
        start: monday(part.startWeek),
        firstWork: monday(part.firstWorkWeek),
        end: friday(part.endWeek),
        waitWeeks: part.waitWeeks,
        pausedWeeks: part.pausedWeeks,
        waitHolders: part.waitHolders,
        pauseHolders: part.pauseHolders,
      })),
      heldBy: c.heldBy,
      servedFirst: c.servedFirst,
      deadlineGapWeeks: c.deadlineGapWeeks,
      deadlineMissing: c.missing,
      deadlineLateBecause: c.lateBecause,
      againstCurrent,
      validation:
        c.startWeek == null
          ? null
          : { plannedStart: started ? (p?.plannedStart ?? null) : monday(c.startWeek), plannedEnd: friday(c.endWeek) },
    };
  });

  return {
    launch,
    weekZero: mondayOf(today),
    order: items.map((i) => i.id),
    capacity: prepared.capacity,
    projects,
    excluded: prepared.excluded,
    signals: prepared.signals,
    shareGaps: prepared.shareGaps,
    weeks: r.load.map((days, w) => ({ monday: weekMonday(w, today), days, idle: r.idle[w] })),
    idleTotal: r.idleTotal,
    maxFront: r.maxFront,
    notCounted: { businessDays: prepared.notCountedBusinessDays },
    validation: { servedFirst: r.servedFirstOrder },
  };
}
