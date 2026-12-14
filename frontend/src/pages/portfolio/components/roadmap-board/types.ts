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

/** A project that held a place a part waited for (or was paused for), with whom, for how many weeks. */
export interface RoadmapHolder {
  projectKey: string;
  who: RoadmapWho;
  weeks: number;
}

export interface RoadmapPart {
  who: RoadmapWho[];
  start: string | null;
  firstWork: string | null;
  end: string | null;
  waitWeeks: number;
  pausedWeeks: number;
  waitHolders: RoadmapHolder[];
  pauseHolders: RoadmapHolder[];
}

export interface RoadmapProject {
  /** The project's id, or `hidden-N` for a project the person may not read. */
  key: string;
  id: string | null;
  ref: string | null;
  name: string | null;
  /** Priority score, shown beside the rank; null without one, and for a hidden project. */
  score: number | null;
  /** In progress or in testing, with progress, or with an actual start. */
  started: boolean;
  status: string;
  mode: 'collaborative' | 'independent';
  plannedStart: string | null;
  plannedEnd: string | null;
  /** Keys of the projects this one waits for. */
  blockers: string[];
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
  reason: { code: RoadmapUnscheduledCode; who?: RoadmapWho[] } | null;
  parts: RoadmapPart[];
  /** Who holds the date. */
  heldBy: RoadmapWho[];
  servedFirst: boolean;
  deadlineGapWeeks: number | null;
  /** The days each person (or team) still lacks to hold the deadline. */
  deadlineMissing: Array<{ who: RoadmapWho; days: number }>;
  /** Keys of the deadlines served before this one. */
  deadlineLateBecause: string[];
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
  /** `MEM-4`; null without a contributor card. */
  ref: string | null;
  teamId: string | null;
}

export type RoadmapExclusionCode = 'effort_missing' | 'out_of_scope' | 'nothing_left' | 'nobody_named';

/** What the calculation lacks, by code (`PlanningRoadmapMissing`). */
export interface RoadmapMissing {
  /** Projects not computed (a project on hold is in `onHold`). */
  excluded: Array<{ project: { key: string; ref: string | null; name: string | null }; code: RoadmapExclusionCode }>;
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
  resumeToken?: string;
  resumed?: Pick<Exploration, 'request' | 'rank' | 'trialDeadline'>;
  launch: 'open' | 'propose';
  simulatedRequest?: {
    ref: string;
    name: string;
    targetDeliveryDate: string | null;
    effortIt: number | null;
    effortBusiness: number | null;
    unreadable: ('it' | 'business')[];
  };
  today: string;
  weekZero: string;
  settings: { maxParallel: number; allowPause: boolean; countBusinessEffort: boolean };
  version: RoadmapVersion | null;
  readsPersons: boolean;
  projects: RoadmapProject[];
  /** Requested exclusions still readable and applied to this proposal. */
  excludedProjectIds?: string[];
  onHold: Array<{ key: string; ref: string | null; name: string | null }>;
  /** Business days left out while business effort is not counted. */
  notCounted: { businessDays: number };
  missing: RoadmapMissing;
  capacity: Array<{ who: RoadmapWho; daysPerWeek: number }>;
  weeks: RoadmapWeek[];
  idleTotal: number;
  teams: Array<{ id: string; name: string }>;
  persons: RoadmapPerson[];
}

export type RoadmapScale = 'week' | 'month';

/** The row the side panel explains (a project key, a person id), or the "to complete" fact. */
export type RoadmapSelection = { kind: 'project' | 'person' | 'missing' | 'compare'; key: string } | null;

export type RoadmapSettingsValue = RoadmapResponse['settings'];

export type RequestShare = { personId: string; pct: number };

export interface Exploration {
  trialDeadline?: { projectId: string; date: string };
  request?: { ref: string; effortIt?: number; effortBusiness?: number; it?: RequestShare[]; business?: RequestShare[] };
  settings: RoadmapSettingsValue;
  rank?: string[];
  /** Readable slots, including projects temporarily outside the calculation. */
  slots: string[];
  removed: Array<{ id: string; name: string | null; ref: string | null }>;
}
