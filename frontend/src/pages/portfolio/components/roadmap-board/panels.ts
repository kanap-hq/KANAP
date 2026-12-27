/**
 * What the side panels of the roadmap say, counted from the answer alone: why a project ends when
 * it does, what a person carries, and what to complete. Each figure a panel shows is one of these
 * and can be redone by hand from the response. A hidden project is counted, never named: its key
 * (`hidden-N`) never leaves the page.
 */
import { deadlineMiss, deadlineState } from './facts';
import { toDay } from './geometry';
import type { RoadmapProject, RoadmapResponse, RoadmapSelection, RoadmapWho } from './types';

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` of a day count. */
function ymd(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** A project as a panel names it: `ref` and `name` null when the person cannot read it. */
export interface ProjectMention {
  key: string;
  ref: string | null;
  name: string | null;
}

/** Every project the answer names (computed, on hold, not computed), by key. */
export function projectMentions(roadmap: RoadmapResponse): Map<string, ProjectMention> {
  const out = new Map<string, ProjectMention>();
  const add = (p: ProjectMention) => {
    if (!out.has(p.key)) out.set(p.key, { key: p.key, ref: p.ref, name: p.name });
  };
  roadmap.projects.forEach(add);
  roadmap.onHold.forEach(add);
  roadmap.missing.excluded.forEach((e) => add(e.project));
  return out;
}

function mention(mentions: Map<string, ProjectMention>, key: string): ProjectMention {
  return mentions.get(key) ?? { key, ref: null, name: null };
}

/** The same person or team. */
export function sameWho(a: RoadmapWho, b: RoadmapWho): boolean {
  return a.personId || b.personId ? a.personId === b.personId : a.teamId === b.teamId;
}

/** Days of load a project gives one person or team, and its first and last week (`YYYY-MM-DD` Mondays). */
export interface LoadLine {
  who: RoadmapWho;
  days: number;
  from: string;
  to: string;
}

/** The load of a project, per person (or team), the latest to finish first. */
export function projectLoad(roadmap: RoadmapResponse, projectKey: string): LoadLine[] {
  const lines: LoadLine[] = [];
  for (const week of roadmap.weeks) {
    for (const entry of week.load) {
      if (entry.projectKey !== projectKey || !(entry.days > 0)) continue;
      const line = lines.find((candidate) => sameWho(candidate.who, entry.who));
      if (line) {
        line.days += entry.days;
        line.to = week.monday;
      } else lines.push({ who: entry.who, days: entry.days, from: week.monday, to: week.monday });
    }
  }
  return lines.sort((a, b) => b.to.localeCompare(a.to) || b.days - a.days);
}

export function capacityOf(roadmap: RoadmapResponse, who: RoadmapWho): number | null {
  return roadmap.capacity.find((entry) => sameWho(entry.who, who))?.daysPerWeek ?? null;
}

/** A place lost to another project: which one, with whom, for how many weeks (the longest kept). */
export interface PlaceHolding {
  project: ProjectMention;
  who: RoadmapWho;
  weeks: number;
  /** Projects the person cannot read, held with the same person or team: one mention, said without weeks (`weeks` orders it). */
  hiddenCount?: number;
}

export interface WhyDate {
  project: RoadmapProject;
  hidden: boolean;
  /** Who holds the date; `days` (left to do on this project) and `perWeek` only for a named person. */
  heldBy: Array<{ who: RoadmapWho; days: number | null; perWeek: number | null }>;
  /** Weeks between the start (a place held) and the first week of work. */
  waitBeforeWork: number;
  /** Weeks waited for a place before the start, and the projects that held it, longest first. */
  waited: { weeks: number; holders: PlaceHolding[] };
  /** Weeks paused after the first week of work, and the projects let through, longest first. */
  paused: { weeks: number; holders: PlaceHolding[] };
  deadline: {
    date: string;
    /** Held, missed by `missedBy`, or not held because the project has no calculated end. */
    state: 'held' | 'missed' | 'unscheduled';
    missedBy: { unit: 'days' | 'weeks'; count: number };
    missing: Array<{ who: RoadmapWho; days: number }>;
    servedBefore: ProjectMention[];
  } | null;
  /** The calculated end against the end in force. */
  inForce: { date: string | null; code: RoadmapProject['againstCurrent']['code']; weeks: number };
  blockers: ProjectMention[];
  load: LoadLine[];
}

function holdings(roadmap: RoadmapResponse, mentions: Map<string, ProjectMention>, list: RoadmapProject['parts'][number]['waitHolders']): PlaceHolding[] {
  const out: PlaceHolding[] = [];
  for (const holder of list) {
    const known = out.find((h) => h.project.key === holder.projectKey && sameWho(h.who, holder.who));
    if (known) known.weeks = Math.max(known.weeks, holder.weeks);
    else out.push({ project: mention(mentions, holder.projectKey), who: holder.who, weeks: holder.weeks });
  }
  // The projects the person cannot read are told apart by nothing: one mention per person or team.
  const grouped: PlaceHolding[] = [];
  for (const holding of out) {
    if (holding.project.name != null) {
      grouped.push(holding);
      continue;
    }
    const known = grouped.find((h) => h.hiddenCount && sameWho(h.who, holding.who));
    if (known) {
      known.weeks = Math.max(known.weeks, holding.weeks);
      known.hiddenCount! += 1;
    } else grouped.push({ project: { key: 'hidden', ref: null, name: null }, who: holding.who, weeks: holding.weeks, hiddenCount: 1 });
  }
  return grouped.sort((a, b) => b.weeks - a.weeks);
}

/** Why a project ends when it does; null when the key is not a computed project. */
export function whyDate(roadmap: RoadmapResponse, key: string): WhyDate | null {
  const project = roadmap.projects.find((p) => p.key === key);
  if (!project) return null;
  const mentions = projectMentions(roadmap);
  const load = projectLoad(roadmap, key);
  const heldBy = project.heldBy.map((who) => {
    const named = !!who.personId;
    return {
      who,
      days: named ? (load.find((line) => sameWho(line.who, who))?.days ?? 0) : null,
      perWeek: named ? capacityOf(roadmap, who) : null,
    };
  });
  const waitBeforeWork = project.start && project.firstWork
    ? Math.max(0, Math.round((toDay(project.firstWork) - toDay(project.start)) / 7))
    : 0;
  const parts = project.parts;
  const gap = project.againstCurrent;
  return {
    project,
    hidden: !project.id && !project.name,
    heldBy,
    waitBeforeWork,
    waited: {
      weeks: Math.max(0, ...parts.map((part) => part.waitWeeks)),
      holders: holdings(roadmap, mentions, parts.flatMap((part) => part.waitHolders)),
    },
    paused: {
      weeks: Math.max(0, ...parts.map((part) => part.pausedWeeks)),
      holders: holdings(roadmap, mentions, parts.flatMap((part) => part.pauseHolders)),
    },
    deadline: project.deadline
      ? {
        date: project.deadline,
        state: deadlineState(project)!,
        missedBy: deadlineMiss(project),
        missing: project.deadlineMissing,
        servedBefore: project.deadlineLateBecause.map((k) => mention(mentions, k)),
      }
      : null,
    inForce: { date: project.plannedEnd, code: gap.code, weeks: Math.abs(gap.weeks ?? 0) },
    blockers: project.blockers.map((k) => mention(mentions, k)),
    load,
  };
}

/** What one person carries on the roadmap (only answered with the persons named). */
export interface PersonLoad {
  personId: string;
  teamId: string | null;
  ref: string | null;
  daysPerWeek: number | null;
  /** Availability still at the default (never entered). */
  defaultAvailability: boolean;
  /** Her projects in rank order: days and the Friday of her last week on it. */
  projects: Array<{ project: ProjectMention; days: number; until: string }>;
  /**
   * Monday of the first week after which her load never again goes over half her capacity; null
   * when it never does (free from this week). Without capacity, after her last week of load.
   */
  halfFreeFrom: string | null;
  /** Her load runs over half of her capacity up to the last week of the answer on a project without a calculated end: no date to give. */
  busyToHorizon: boolean;
  /**
   * The projects whose date she holds (their critical resource), in rank order; `late` when the
   * project is late because of her (the projects the "critical resources" fact counts).
   */
  holds: Array<ProjectMention & { late: boolean }>;
}

export function personLoad(roadmap: RoadmapResponse, personId: string): PersonLoad | null {
  const person = roadmap.persons.find((p) => p.id === personId);
  if (!roadmap.readsPersons || !person) return null;
  const who: RoadmapWho = { personId, teamId: person.teamId, persons: 1 };
  const perWeek = capacityOf(roadmap, who);
  const byProject = new Map<string, { days: number; last: string }>();
  let busyUntil: string | null = null;
  const lastWeek = roadmap.weeks[roadmap.weeks.length - 1]?.monday ?? null;
  roadmap.weeks.forEach((week) => {
    let total = 0;
    for (const entry of week.load) {
      if (entry.who.personId !== personId || !(entry.days > 0)) continue;
      total += entry.days;
      const known = byProject.get(entry.projectKey);
      if (known) {
        known.days += entry.days;
        known.last = week.monday;
      } else byProject.set(entry.projectKey, { days: entry.days, last: week.monday });
    }
    if (total > 0 && (perWeek == null || perWeek <= 0 || total > perWeek * 0.5)) busyUntil = week.monday;
  });
  const projects = roadmap.projects
    .filter((p) => byProject.has(p.key))
    .map((p) => {
      const entry = byProject.get(p.key)!;
      return { project: { key: p.key, ref: p.ref, name: p.name }, days: entry.days, until: ymd(toDay(entry.last) + 4) };
    });
  return {
    personId,
    teamId: person.teamId,
    ref: person.ref,
    daysPerWeek: perWeek,
    defaultAvailability: roadmap.missing.defaultAvailability.some((d) => d.personId === personId),
    projects,
    halfFreeFrom: busyUntil == null ? null : ymd(toDay(busyUntil) + 7),
    // Over half up to the last week of the answer: free the week after, unless one of her projects
    // has no calculated end (its load runs past what the answer holds).
    busyToHorizon: busyUntil != null && busyUntil === lastWeek
      && roadmap.projects.some((p) => byProject.has(p.key) && !p.end),
    holds: roadmap.projects
      .filter((p) => p.heldBy.some((who) => who.personId === personId))
      .map((p) => ({
        key: p.key,
        ref: p.ref,
        name: p.name,
        late: p.againstCurrent.code === 'late' && p.againstCurrent.who?.personId === personId,
      })),
  };
}

/** Projects of the roadmap where a person has no load: the rows the board dims. */
export function projectsWithout(roadmap: RoadmapResponse, personId: string): Set<string> {
  const loaded = new Set<string>();
  for (const week of roadmap.weeks) {
    for (const entry of week.load) if (entry.who.personId === personId && entry.days > 0) loaded.add(entry.projectKey);
  }
  return new Set(roadmap.projects.filter((p) => !loaded.has(p.key)).map((p) => p.key));
}

export type ToCompleteCode = 'effortMissing' | 'leadOnly' | 'nobodyNamed' | 'withoutCard' | 'defaultAvailability';

/** Where a line is completed: a project's tab, or a contributor's page. */
export type CompletionTarget = 'effort' | 'team' | 'contributor' | null;

export interface ToCompleteLine {
  code: ToCompleteCode;
  /** Projects named (readable), in the order of the answer. */
  projects: ProjectMention[];
  /** Projects counted without a name. */
  hiddenProjects: number;
  /** Persons, or the persons of a team put together. */
  persons: Array<{ who: RoadmapWho; ref: string | null }>;
  target: CompletionTarget;
}

const TARGET: Record<ToCompleteCode, CompletionTarget> = {
  effortMissing: 'effort',
  leadOnly: 'team',
  nobodyNamed: 'team',
  withoutCard: null,
  defaultAvailability: 'contributor',
};

/**
 * What to complete, one line per code, in the order of the fact; a code with nothing is left out.
 * Nothing left to do (`nothing_left`) is not something to complete.
 */
export function toCompleteLines(roadmap: RoadmapResponse): ToCompleteLine[] {
  const mentions = projectMentions(roadmap);
  const { excluded, signals, withoutCard, defaultAvailability } = roadmap.missing;
  const projectLine = (code: ToCompleteCode, keys: string[]): ToCompleteLine => {
    const unique = [...new Set(keys)].map((k) => mention(mentions, k));
    const named = unique.filter((p) => p.ref);
    return { code, projects: named, hiddenProjects: unique.length - named.length, persons: [], target: TARGET[code] };
  };
  const personLine = (code: ToCompleteCode, list: RoadmapWho[]): ToCompleteLine => ({
    code,
    projects: [],
    hiddenProjects: 0,
    persons: list.map((who) => ({ who, ref: who.personId ? (roadmap.persons.find((p) => p.id === who.personId)?.ref ?? null) : null })),
    target: TARGET[code],
  });
  const lines = [
    projectLine('effortMissing', excluded.filter((e) => e.code === 'effort_missing').map((e) => e.project.key)),
    projectLine('leadOnly', signals.filter((s) => s.code === 'lead_only').map((s) => s.projectKey)),
    projectLine('nobodyNamed', excluded.filter((e) => e.code === 'nobody_named').map((e) => e.project.key)),
    personLine('withoutCard', withoutCard),
    personLine('defaultAvailability', defaultAvailability),
  ];
  return lines.filter((line) => line.projects.length + line.hiddenProjects + line.persons.length > 0);
}

/** The address of a completion: null when the person cannot follow it. */
export function completionHref(target: CompletionTarget, ref: string | null, canOpenContributors: boolean): string | null {
  if (ref?.startsWith('REQ-')) return `/portfolio/requests/${ref}/scoring`;
  if (!ref || !target) return null;
  if (target === 'contributor') return canOpenContributors ? `/portfolio/contributors/${ref}/general` : null;
  return `/portfolio/projects/${ref}/${target}`;
}

/** Why an address's reference has no row: the same answer for an unknown and a hidden one. */
export type ArrivalMiss =
  | { kind: 'project'; code: 'unknown' | 'on_hold' | RoadmapResponse['missing']['excluded'][number]['code'] }
  | { kind: 'contributor'; code: 'unknown' };

const PROJECT_REF = /^PRJ-\d+$/i;
const CONTRIBUTOR_REF = /^MEM-\d+$/i;

/**
 * What `?project=PRJ-12` or `?contributor=MEM-4` opens: the row found by its reference in the
 * answer, or why there is none. A hidden project has no reference, so it is never found.
 */
export function arrivalOf(
  roadmap: RoadmapResponse,
  asked: { project: string | null; contributor: string | null },
): { selection: RoadmapSelection } | { miss: ArrivalMiss } | null {
  const same = (a: string | null, b: string) => !!a && a.toUpperCase() === b.toUpperCase();
  if (asked.project != null) {
    const ref = asked.project.trim();
    if (!PROJECT_REF.test(ref)) return { miss: { kind: 'project', code: 'unknown' } };
    const project = roadmap.projects.find((p) => same(p.ref, ref));
    if (project) return { selection: { kind: 'project', key: project.key } };
    if (roadmap.onHold.some((p) => same(p.ref, ref))) return { miss: { kind: 'project', code: 'on_hold' } };
    const excluded = roadmap.missing.excluded.find((e) => same(e.project.ref, ref));
    return { miss: { kind: 'project', code: excluded ? excluded.code : 'unknown' } };
  }
  if (asked.contributor != null) {
    const ref = asked.contributor.trim();
    const person = CONTRIBUTOR_REF.test(ref) ? roadmap.persons.find((p) => same(p.ref, ref)) : undefined;
    return person ? { selection: { kind: 'person', key: person.id } } : { miss: { kind: 'contributor', code: 'unknown' } };
  }
  return null;
}
