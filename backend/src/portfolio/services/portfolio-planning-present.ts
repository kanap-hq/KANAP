/**
 * The roadmap's third step: mask and shape the result of the calculation for one person. A pure
 * function of the result and of two facts, the projects the person may read and whether she reads
 * the portfolio reports, applied once to the whole response.
 *
 * - A project she may not read keeps its bars and its load, under an opaque key of the response
 *   (`hidden-1`, `hidden-2`...), the same wherever it appears; no name, reference, id or score.
 * - Without the portfolio reports no person is named: every person becomes her team (no team:
 *   `teamId` null), the persons of a team put together with their number, their days summed; the
 *   author of the version in force is not named.
 */
import type {
  PlanningRoadmapHolder,
  PlanningRoadmapProject,
  PlanningRoadmapProjectHeader,
  PlanningRoadmapReason,
  PlanningRoadmapResponse,
  PlanningRoadmapWho,
} from '../dto/planning-roadmap.dto';
import type { PlaceHolder, UnscheduledReason } from './portfolio-planning-calculation';
import { type PlanningInput, type PlanningProject, isStarted } from './portfolio-planning-prepare';
import type { RoadmapVersionHeader } from './portfolio-planning-reading';
import type { RoadmapResult } from './portfolio-planning-roadmap';

/** The input of the calculation and what the response names beside it. */
export interface PlanningData {
  input: PlanningInput;
  projectNames: Record<string, string>;
  /** Contributor cards by person: `MEM-` number, team, availability in days per month. */
  cards: Record<string, { ref: number; teamId: string | null; availability: number }>;
  teams: Array<{ id: string; name: string }>;
  /** The version in force, or null when none has been validated. */
  version: RoadmapVersionHeader | null;
}

export interface RoadmapView {
  readableProjectIds: Set<string>;
  readsPersons: boolean;
}

type Entry = { personId: string; extra: string; value: number };

export function presentRoadmap(result: RoadmapResult, data: PlanningData, view: RoadmapView): PlanningRoadmapResponse {
  const { input, cards } = data;
  const projectById = new Map(input.projects.map((p) => [p.id, p]));

  // Project keys: the id when readable, otherwise hidden-N in the order of the roadmap.
  const keys = new Map<string, string>();
  let hidden = 0;
  const key = (id: string): string => {
    let k = keys.get(id);
    if (!k) {
      k = view.readableProjectIds.has(id) ? id : `hidden-${++hidden}`;
      keys.set(id, k);
    }
    return k;
  };
  result.order.forEach(key);
  input.projects.forEach((p) => key(p.id));

  // Persons: named, or put together by team.
  const teamOf = (personId: string) => cards[personId]?.teamId ?? null;
  const whoKey = (personId: string) => (view.readsPersons ? `p:${personId}` : `t:${teamOf(personId) ?? ''}`);
  const one = (personId: string): PlanningRoadmapWho => ({
    personId: view.readsPersons ? personId : null,
    teamId: teamOf(personId),
    persons: 1,
  });
  /** Entries of the same who (and the same `extra`) merged: their values summed or the largest kept. */
  const combine = (entries: Entry[], how: 'sum' | 'max') => {
    const out = new Map<string, { who: PlanningRoadmapWho; extra: string; value: number; ids: Set<string> }>();
    for (const e of entries) {
      const k = `${whoKey(e.personId)}|${e.extra}`;
      const g = out.get(k);
      if (!g) {
        out.set(k, { who: one(e.personId), extra: e.extra, value: e.value, ids: new Set([e.personId]) });
        continue;
      }
      g.value = how === 'sum' ? g.value + e.value : Math.max(g.value, e.value);
      g.ids.add(e.personId);
      g.who.persons = g.ids.size;
    }
    return [...out.values()];
  };
  const many = (personIds: string[]): PlanningRoadmapWho[] =>
    combine(personIds.map((personId) => ({ personId, extra: '', value: 0 })), 'sum').map((g) => g.who);
  const holders = (list: PlaceHolder[]): PlanningRoadmapHolder[] =>
    combine(list.map((h) => ({ personId: h.personId, extra: key(h.projectId), value: h.weeks })), 'max')
      .map((g) => ({ projectKey: g.extra, who: g.who, weeks: g.value }));

  const header = (p: PlanningProject): PlanningRoadmapProjectHeader => {
    const readable = view.readableProjectIds.has(p.id);
    return {
      key: key(p.id),
      id: readable ? p.id : null,
      ref: readable ? (p.id.startsWith('REQ-') ? p.id : `PRJ-${p.itemNumber}`) : null,
      name: readable ? (data.projectNames[p.id] ?? null) : null,
      score: readable ? p.score : null,
      started: isStarted(p),
      status: p.status,
      mode: p.mode,
      plannedStart: p.plannedStart,
      plannedEnd: p.plannedEnd,
      blockers: p.blockers.map(key),
      deadline: p.deadline,
      notBefore: p.notBefore,
    };
  };
  const reasonOf = (r: UnscheduledReason | null): PlanningRoadmapReason | null =>
    r && {
      code: r.code,
      ...(r.persons ? { who: many(r.persons) } : {}),
      ...(r.blockers ? { blockers: r.blockers.map(key) } : {}),
      ...(r.side ? { side: r.side } : {}),
      ...(r.days != null ? { days: r.days } : {}),
    };

  const projects: PlanningRoadmapProject[] = result.projects.map((r) => ({
    ...header(projectById.get(r.projectId) as PlanningProject),
    rank: r.rank,
    start: r.start,
    firstWork: r.firstWork,
    end: r.end,
    partialEnd: r.partialEnd,
    noDates: r.noDates,
    reason: reasonOf(r.reason),
    parts: r.parts.map((part) => ({
      who: many(part.persons),
      start: part.start,
      firstWork: part.firstWork,
      end: part.end,
      waitWeeks: part.waitWeeks,
      pausedWeeks: part.pausedWeeks,
      waitHolders: holders(part.waitHolders),
      pauseHolders: holders(part.pauseHolders),
    })),
    heldBy: many(r.heldBy),
    servedFirst: r.servedFirst,
    deadlineGapWeeks: r.deadlineGapWeeks,
    deadlineMissing: combine(r.deadlineMissing.map((m) => ({ personId: m.personId, extra: '', value: m.days })), 'sum')
      .map((g) => ({ who: g.who, days: g.value })),
    deadlineLateBecause: r.deadlineLateBecause.map(key),
    againstCurrent: {
      code: r.againstCurrent.code,
      weeks: r.againstCurrent.weeks,
      who: r.againstCurrent.personId ? one(r.againstCurrent.personId) : null,
    },
  }));

  // A person named on a project, carrying work there, without a contributor card.
  const withoutCard = result.projects
    .flatMap((r) => [...r.parts.flatMap((part) => part.persons), ...(r.reason?.persons ?? [])])
    .filter((id) => !cards[id]);

  const people = [...input.people].sort(
    (a, b) => (a.lastName ?? '').localeCompare(b.lastName ?? '') || (a.firstName ?? '').localeCompare(b.firstName ?? '') || a.id.localeCompare(b.id),
  );

  return {
    launch: result.launch,
    today: input.today,
    weekZero: result.weekZero,
    settings: { ...input.settings },
    // Its author is a person: named only to whom reads the persons.
    version: data.version && {
      number: data.version.number,
      validatedAt: data.version.validatedAt,
      validatedBy: view.readsPersons ? data.version.validatedBy : null,
    },
    readsPersons: view.readsPersons,
    projects,
    onHold: input.projects.filter((p) => p.status === 'on_hold').map(header),
    capacity: combine(Object.entries(result.capacity).map(([personId, value]) => ({ personId, extra: '', value })), 'sum')
      .map((g) => ({ who: g.who, daysPerWeek: g.value })),
    weeks: result.weeks.map((w) => ({
      monday: w.monday,
      load: combine(
        Object.entries(w.days).flatMap(([personId, byProject]) =>
          Object.entries(byProject).map(([projectId, value]) => ({ personId, extra: key(projectId), value }))),
        'sum',
      ).map((g) => ({ who: g.who, projectKey: g.extra, days: g.value })),
      idle: combine(Object.entries(w.idle).map(([personId, value]) => ({ personId, extra: '', value })), 'sum')
        .map((g) => ({ who: g.who, days: g.value })),
    })),
    idleTotal: result.idleTotal,
    maxFront: result.maxFront,
    notCounted: { businessDays: result.notCounted.businessDays },
    missing: {
      excluded: result.excluded.flatMap((e) => {
        const p = projectById.get(e.projectId);
        return e.code === 'on_hold' || !p ? [] : [{ project: header(p), code: e.code }];
      }),
      signals: result.signals.flatMap((s) =>
        (s.code === 'lead_only' || s.code === 'started_without_progress') && s.projectId
          ? [{ code: s.code, projectKey: key(s.projectId), side: s.side ?? null }]
          : []),
      shareGaps: result.shareGaps.map((g) => ({ projectKey: key(g.projectId), side: g.side, code: g.code, totalPct: g.totalPct, days: g.days })),
      withoutCard: many(withoutCard),
      defaultAvailability: many(result.signals.flatMap((s) => (s.code === 'default_availability' && s.personId ? [s.personId] : []))),
    },
    teams: data.teams.map((t) => ({ id: t.id, name: t.name })),
    persons: view.readsPersons
      ? people.map((p) => ({
        id: p.id,
        firstName: p.firstName ?? null,
        lastName: p.lastName ?? null,
        ref: cards[p.id] ? `MEM-${cards[p.id].ref}` : null,
        teamId: teamOf(p.id),
      }))
      : [],
  };
}
