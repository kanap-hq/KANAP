/**
 * The roadmap the board draws: the answer of `GET /portfolio/planning/roadmap` and of
 * `POST .../propose` (`backend/src/portfolio/dto/planning-roadmap.dto.ts`). Codes, numbers and
 * `YYYY-MM-DD` dates; the board writes the words.
 */

/** One person (`personId`), or the persons of one team put together (`personId` null). */
export interface RoadmapWho {
  personId: string | null;
  teamId: string | null;
  persons: number;
}

export type RoadmapUnscheduledCode = 'no_availability' | 'blocked' | 'loop' | 'unstaffed_side' | 'beyond_horizon';

export interface RoadmapPart {
  who: RoadmapWho[];
  start: string | null;
  firstWork: string | null;
  end: string | null;
  waitWeeks: number;
  pausedWeeks: number;
}

export interface RoadmapProject {
  /** The project's id, or `hidden-N` for a project the person may not read. */
  key: string;
  id: string | null;
  ref: string | null;
  name: string | null;
  /** Priority score, shown beside the rank; null without one, and for a hidden project. */
  score: number | null;
  status: string;
  mode: 'collaborative' | 'independent';
  plannedStart: string | null;
  plannedEnd: string | null;
  deadline: string | null;
  rank: number;
  /** Monday of the first week the project holds a place. */
  start: string | null;
  /** Monday of the first week of work. */
  firstWork: string | null;
  /** Friday of the last week of work. */
  end: string | null;
  partialEnd: string | null;
  noDates: boolean;
  reason: { code: RoadmapUnscheduledCode } | null;
  parts: RoadmapPart[];
  servedFirst: boolean;
  deadlineGapWeeks: number | null;
  /** The calculated end against the end in force; `who` holds a late end (a person, or a team without the reports). */
  againstCurrent: { code: 'holds' | 'late' | 'no_end_in_force' | 'not_scheduled'; weeks: number | null; who: RoadmapWho | null };
}

export interface RoadmapWeek {
  monday: string;
  load: Array<{ who: RoadmapWho; projectKey: string; days: number }>;
}

export interface RoadmapPerson {
  id: string;
  firstName: string | null;
  lastName: string | null;
  teamId: string | null;
}

export type RoadmapExclusionCode = 'effort_missing' | 'out_of_scope' | 'nothing_left' | 'nobody_named';

/** What the calculation lacks, by code (`PlanningRoadmapMissing`). */
export interface RoadmapMissing {
  /** Projects not computed (a project on hold is in `onHold`). */
  excluded: Array<{ project: { key: string; name: string | null }; code: RoadmapExclusionCode }>;
  /** lead_only: a side whose whole load goes to its lead, nobody else named. */
  signals: Array<{ code: 'lead_only' | 'started_without_progress'; projectKey: string }>;
  /** Persons with work and no contributor card. */
  withoutCard: RoadmapWho[];
  /** Persons with work whose availability is still the default. */
  defaultAvailability: RoadmapWho[];
}

/** The version in force; `validatedBy` null without the portfolio reports. */
export interface RoadmapVersion {
  number: number;
  /** ISO timestamp. */
  validatedAt: string;
  validatedBy: { id: string; firstName: string | null; lastName: string | null } | null;
}

export interface RoadmapResponse {
  launch: 'open' | 'propose';
  today: string;
  weekZero: string;
  settings: { maxParallel: number; allowPause: boolean; countBusinessEffort: boolean };
  version: RoadmapVersion | null;
  readsPersons: boolean;
  projects: RoadmapProject[];
  onHold: Array<{ key: string }>;
  /** Business days left out while business effort is not counted. */
  notCounted: { businessDays: number };
  missing: RoadmapMissing;
  capacity: Array<{ who: RoadmapWho; daysPerWeek: number }>;
  weeks: RoadmapWeek[];
  teams: Array<{ id: string; name: string }>;
  persons: RoadmapPerson[];
}

export type RoadmapScale = 'week' | 'month';

export type RoadmapSelection = { kind: 'project' | 'person'; key: string } | null;
