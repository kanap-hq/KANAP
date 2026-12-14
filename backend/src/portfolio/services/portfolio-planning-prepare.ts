/**
 * Portfolio roadmap calculation, preparation (planning rules, sections 1 to 3):
 * capacity per week, remaining days per person, what is not computed and why,
 * the signals that block nothing, and the order.
 *
 * Pure functions: no database, no clock (the day is an input). A simulated
 * request comes in as a project. The automatic split between the persons is
 * the Effort tab's (`computeAutoAllocations`, whole percentages); shares
 * entered by hand replace it. The result holds codes and numbers only.
 */
import { AllocationUser, computeAutoAllocations } from '../utils/allocation-utils';
import { PlanningItem, PlanningMode, ServedFirstPart } from './portfolio-planning-calculation';

export type PlanningProjectStatus = 'waiting_list' | 'planned' | 'in_progress' | 'in_testing' | 'on_hold' | 'done' | 'cancelled';

export interface PlanningPerson {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  /** Project availability in days per month; null when the person has no contributor card. */
  availabilityDaysPerMonth: number | null;
}

export interface PlanningShare {
  personId: string;
  pct: number;
}

export interface PlanningSide {
  leadId: string | null;
  memberIds: string[];
  /** Shares entered by hand; when present they replace the automatic split. */
  shares?: PlanningShare[] | null;
}

export interface PlanningProject {
  id: string;
  itemNumber: number;
  status: PlanningProjectStatus;
  effortIt: number | null;
  effortBusiness: number | null;
  /** 0 to 100. */
  progress: number | null;
  score: number | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  mode: PlanningMode;
  it: PlanningSide;
  business: PlanningSide;
  /** Ids of the projects this one waits for. */
  blockers: string[];
  notBefore: string | null;
  deadline: string | null;
}

export interface PlanningSettings {
  /** Projects led at once per person: 1, 2 or 3; the calculation counts any other value as 2. */
  maxParallel: number;
  /** Allow a project to be paused to respect priorities. */
  allowPause: boolean;
  /** Count business effort. */
  countBusinessEffort: boolean;
}

export interface PlanningInput {
  /** YYYY-MM-DD. */
  today: string;
  people: PlanningPerson[];
  projects: PlanningProject[];
  settings: PlanningSettings;
  /** The order kept by the roadmap in force (or by a drag), if any. */
  keptRank: string[] | null;
  /** The parts served first kept by the roadmap in force, in their order; read on opening only. */
  servedFirstInForce?: ServedFirstPart[] | null;
}

export type PlanningSideName = 'it' | 'business';

/**
 * Why a project is not computed: on hold; no effort entered; effort outside the
 * scope (business effort only, not counted); nothing left (progress at 100 %);
 * nobody named on the sides that carry the remaining work.
 */
export type PlanningExclusionCode = 'on_hold' | 'effort_missing' | 'out_of_scope' | 'nothing_left' | 'nobody_named';

export interface PlanningExclusion {
  projectId: string;
  code: PlanningExclusionCode;
}

/**
 * Signals that block nothing: an availability left at the default 5 days a
 * month; a side whose whole load goes to its lead for lack of a named person;
 * a project in progress still at 0 %. (A side counted with remaining work and
 * nobody is not a signal: the end of its project is unknown, see the item.)
 */
export type PlanningSignalCode = 'default_availability' | 'lead_only' | 'started_without_progress';

export interface PlanningSignal {
  code: PlanningSignalCode;
  projectId?: string;
  personId?: string;
  side?: PlanningSideName;
}

/** Shares entered by hand that do not make 100 %: the days left out, or planned beyond the remaining work. */
export interface PlanningShareGap {
  projectId: string;
  side: PlanningSideName;
  code: 'unallocated' | 'over_allocated';
  totalPct: number;
  days: number;
}

export interface PreparedPlanning {
  /** Days per week per person, keys in name order. */
  capacity: Record<string, number>;
  /** The computed projects in rank order, with their remaining days per person. */
  items: PlanningItem[];
  /** Blockers that never finish: on hold, or not computed for lack of anyone. */
  stalled: string[];
  excluded: PlanningExclusion[];
  signals: PlanningSignal[];
  shareGaps: PlanningShareGap[];
  /**
   * Business days left out when business effort is not counted: for each project that enters, its
   * business effort times what is left of it (1 - progress), projects with business effort only
   * included, rounded to one decimal; 0 when business effort is counted.
   */
  notCountedBusinessDays: number;
}

const DEFAULT_AVAILABILITY = 5;
const STARTED_STATUSES = new Set<PlanningProjectStatus>(['in_progress', 'in_testing']);
const ENTERING_STATUSES = new Set<PlanningProjectStatus>(['waiting_list', 'planned', 'in_progress', 'in_testing']);

export function remainingFraction(progress: number | null): number {
  return 1 - Math.min(100, Math.max(0, progress ?? 0)) / 100;
}

/** Days a month into days a week (10 days a month give 2.31). */
export function weeklyCapacity(daysPerMonth: number | null): number {
  return daysPerMonth && daysPerMonth > 0 ? (daysPerMonth * 12) / 52 : 0;
}

/** In progress or in testing, with progress, or with an actual start. */
export function isStarted(p: PlanningProject): boolean {
  return STARTED_STATUSES.has(p.status) || (p.progress ?? 0) > 0 || p.actualStart != null;
}

function nameKey(p: { id: string; firstName?: string | null; lastName?: string | null }): string {
  return `${(p.firstName ?? '').trim().toLowerCase()} ${(p.lastName ?? '').trim().toLowerCase()}`.trim();
}

/** Starting order: started first; highest score, projects without one after; earliest planned start; item number. */
export function compareStartingOrder(a: PlanningProject, b: PlanningProject): number {
  const sa = isStarted(a) ? 0 : 1;
  const sb = isStarted(b) ? 0 : 1;
  if (sa !== sb) return sa - sb;
  if (a.score != null || b.score != null) {
    if (a.score == null) return 1;
    if (b.score == null) return -1;
    if (a.score !== b.score) return b.score - a.score;
  }
  if (a.plannedStart !== b.plannedStart) {
    if (a.plannedStart == null) return 1;
    if (b.plannedStart == null) return -1;
    return a.plannedStart < b.plannedStart ? -1 : 1;
  }
  return a.itemNumber - b.itemNumber;
}

/**
 * The rank: the kept order when there is one, the starting order otherwise.
 * A project the kept order does not know enters just above the first project
 * of the kept order, read from the top, that the starting order places after
 * it; at the end when there is none.
 */
export function rankProjects(projects: PlanningProject[], keptRank: string[] | null): string[] {
  const starting = [...projects].sort(compareStartingOrder).map((p) => p.id);
  if (!keptRank) return starting;
  const present = new Set(starting);
  const order = keptRank.filter((id, i) => present.has(id) && keptRank.indexOf(id) === i);
  const placed = new Set(order);
  const at = new Map(starting.map((id, i) => [id, i]));
  starting.forEach((id, i) => {
    if (placed.has(id)) return;
    const next = order.findIndex((x) => (at.get(x) as number) > i);
    if (next < 0) order.push(id);
    else order.splice(next, 0, id);
    placed.add(id);
  });
  return order;
}

export function preparePlanning(input: PlanningInput): PreparedPlanning {
  const { settings } = input;
  const people = [...input.people].sort((a, b) => nameKey(a).localeCompare(nameKey(b)) || a.id.localeCompare(b.id));
  const personById = new Map(people.map((p) => [p.id, p]));
  const capacity: Record<string, number> = {};
  for (const p of people) capacity[p.id] = weeklyCapacity(p.availabilityDaysPerMonth);
  const user = (id: string): AllocationUser => {
    const p = personById.get(id);
    return { id, first_name: p?.firstName ?? null, last_name: p?.lastName ?? null };
  };

  const excluded: PlanningExclusion[] = [];
  const signals: PlanningSignal[] = [];
  const shareGaps: PlanningShareGap[] = [];
  const computed: PlanningProject[] = [];
  const days: Record<string, { it: Record<string, number>; biz: Record<string, number> }> = {};
  const unstaffedOf: Record<string, PlanningItem['unstaffed']> = {};
  const status = new Map<string, 'computed' | 'stalled' | 'nothing'>();
  let notCountedBusinessDays = 0;

  for (const p of input.projects) {
    if (!ENTERING_STATUSES.has(p.status)) {
      if (p.status === 'on_hold') {
        excluded.push({ projectId: p.id, code: 'on_hold' });
        status.set(p.id, 'stalled');
      } else status.set(p.id, 'nothing');
      continue;
    }
    const left = remainingFraction(p.progress);
    if (!settings.countBusinessEffort) notCountedBusinessDays += Math.max(0, p.effortBusiness ?? 0) * left;
    const sides: Array<{ name: PlanningSideName; side: PlanningSide; effort: number }> = [{ name: 'it', side: p.it, effort: p.effortIt ?? 0 }];
    if (settings.countBusinessEffort) sides.push({ name: 'business', side: p.business, effort: p.effortBusiness ?? 0 });
    const inScope = sides.reduce((a, s) => a + Math.max(0, s.effort), 0);
    if (inScope <= 0) {
      excluded.push({ projectId: p.id, code: (p.effortBusiness ?? 0) > 0 ? 'out_of_scope' : 'effort_missing' });
      status.set(p.id, 'nothing');
      continue;
    }
    if (left <= 0) {
      excluded.push({ projectId: p.id, code: 'nothing_left' });
      status.set(p.id, 'nothing');
      continue;
    }

    const perSide: { it: Record<string, number>; biz: Record<string, number> } = { it: {}, biz: {} };
    const pending: PlanningSignal[] = [];
    let staffed = false;
    let unstaffed: PlanningItem['unstaffed'] = null;
    for (const { name, side, effort } of sides) {
      const remaining = Math.max(0, effort) * left;
      if (remaining <= 0) continue;
      const target = name === 'it' ? perSide.it : perSide.biz;
      let shares: PlanningShare[];
      if (side.shares && side.shares.length) {
        shares = side.shares;
        const total = shares.reduce((a, s) => a + s.pct, 0);
        if (Math.abs(total - 100) > 1e-8) {
          shareGaps.push({
            projectId: p.id,
            side: name,
            code: total < 100 ? 'unallocated' : 'over_allocated',
            totalPct: total,
            days: (remaining * Math.abs(total - 100)) / 100,
          });
        }
      } else {
        const members = side.memberIds.filter((id) => id !== side.leadId);
        shares = computeAutoAllocations(side.leadId ? user(side.leadId) : null, side.memberIds.map(user)).map((a) => ({
          personId: a.user_id,
          pct: a.allocation_pct,
        }));
        if (side.leadId && members.length === 0) pending.push({ code: 'lead_only', projectId: p.id, side: name });
      }
      if (!shares.some((s) => s.pct > 0)) {
        unstaffed = { side: name, days: remaining };
        continue;
      }
      staffed = true;
      for (const s of shares) if (s.pct > 0) target[s.personId] = (target[s.personId] || 0) + (remaining * s.pct) / 100;
    }
    if (!staffed) {
      excluded.push({ projectId: p.id, code: 'nobody_named' });
      status.set(p.id, 'stalled');
      continue;
    }
    signals.push(...pending);
    if (p.status === 'in_progress' && !((p.progress ?? 0) > 0)) signals.push({ code: 'started_without_progress', projectId: p.id });
    days[p.id] = perSide;
    if (unstaffed) unstaffedOf[p.id] = unstaffed;
    computed.push(p);
    status.set(p.id, 'computed');
  }

  // A person left at the default availability, once, when she carries computed work.
  const working = new Set(Object.values(days).flatMap((d) => [...Object.keys(d.it), ...Object.keys(d.biz)]));
  for (const p of people) {
    if (working.has(p.id) && p.availabilityDaysPerMonth === DEFAULT_AVAILABILITY) signals.push({ code: 'default_availability', personId: p.id });
  }

  // A blocker done, cancelled, unknown or without work in scope holds nothing back;
  // one on hold or not computed for lack of anyone never finishes.
  const stalled = new Set<string>();
  const byId = new Map(computed.map((p) => [p.id, p]));
  const items: PlanningItem[] = rankProjects(computed, input.keptRank).map((id) => {
    const p = byId.get(id) as PlanningProject;
    const after = p.blockers.filter((b) => {
      const s = status.get(b);
      if (s === 'stalled') stalled.add(b);
      return s === 'computed' || s === 'stalled';
    });
    return {
      id,
      it: days[id].it,
      biz: days[id].biz,
      mode: p.mode,
      ...(after.length ? { after } : {}),
      ...(p.notBefore ? { notBefore: p.notBefore } : {}),
      ...(p.deadline ? { deadline: p.deadline } : {}),
      ...(unstaffedOf[id] ? { unstaffed: unstaffedOf[id] } : {}),
    };
  });

  // Read as it is by the page, the assistant and the MCP server: one decimal, as the page shows it.
  return { capacity, items, stalled: [...stalled], excluded, signals, shareGaps, notCountedBusinessDays: Math.round(notCountedBusinessDays * 10) / 10 };
}
