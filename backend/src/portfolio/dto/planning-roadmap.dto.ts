/**
 * The roadmap on opening (`GET /portfolio/planning/roadmap`), proposed (`POST .../propose`) or
 * reopened after a validation (`POST .../validate`): codes, numbers and `YYYY-MM-DD` dates, never a
 * sentence. The page, the assistant and the MCP server write the words.
 *
 * Projects are named by a key: the project's id when the person may read it, otherwise an opaque
 * key of this response (`hidden-1`, `hidden-2`...), the same everywhere the project appears.
 * Persons appear as a `PlanningRoadmapWho`: one named person when the person reads the portfolio
 * reports, otherwise the persons of one team put together (`personId` null, `persons` counted).
 * Whoever reads the portfolio reports reads every project by name: the reports already name them.
 */
import { z } from 'zod';
import { isCalendarDate } from '../../common/report-period';
import { mondayOf } from '../services/portfolio-planning-calculation';
import type { PlanningExclusionCode, PlanningProjectStatus, PlanningSideName } from '../services/portfolio-planning-prepare';
import type { PlanningMode, UnscheduledCode } from '../services/portfolio-planning-calculation';
import type { RoadmapAgainstCurrent } from '../services/portfolio-planning-roadmap';

/** One person (`personId`, `persons` = 1), or the persons of one team (`personId` null); `teamId` null = no team. */
export interface PlanningRoadmapWho {
  personId: string | null;
  teamId: string | null;
  persons: number;
}

export interface PlanningRoadmapProjectHeader {
  /** For the simulated request, key, id and ref are its REQ-number. Otherwise the project's id, or `hidden-N` for a project the person may not read. */
  key: string;
  /** Null for a hidden project. */
  id: string | null;
  /** `PRJ-12`; null for a hidden project. */
  ref: string | null;
  /** Null for a hidden project. */
  name: string | null;
  /** The project's priority score, beside its rank; null when it has none, and for a hidden project. */
  score: number | null;
  /** In progress or in testing, with progress, or with an actual start: served before the others at the start. */
  started: boolean;
  status: PlanningProjectStatus;
  mode: PlanningMode;
  /** The dates in force (the project's planned start and end). */
  plannedStart: string | null;
  plannedEnd: string | null;
  /** Keys of the projects this one waits for (a blocker done or cancelled is not one). */
  blockers: string[];
  /** The project's deadline and its "not before" date (`YYYY-MM-DD`), null when not set. */
  deadline: string | null;
  notBefore: string | null;
}

export interface PlanningRoadmapHolder {
  projectKey: string;
  who: PlanningRoadmapWho;
  weeks: number;
}

export interface PlanningRoadmapPart {
  who: PlanningRoadmapWho[];
  start: string | null;
  firstWork: string | null;
  end: string | null;
  waitWeeks: number;
  pausedWeeks: number;
  waitHolders: PlanningRoadmapHolder[];
  pauseHolders: PlanningRoadmapHolder[];
}

export interface PlanningRoadmapReason {
  code: UnscheduledCode;
  /** no_availability: the persons without availability. */
  who?: PlanningRoadmapWho[];
  /** blocked, loop, beyond_horizon: the keys of the blockers that never finish. */
  blockers?: string[];
  side?: PlanningSideName;
  days?: number;
}

export interface PlanningRoadmapProject extends PlanningRoadmapProjectHeader {
  rank: number;
  start: string | null;
  firstWork: string | null;
  end: string | null;
  partialEnd: string | null;
  noDates: boolean;
  reason: PlanningRoadmapReason | null;
  parts: PlanningRoadmapPart[];
  /** Who holds the date. */
  heldBy: PlanningRoadmapWho[];
  servedFirst: boolean;
  deadlineGapWeeks: number | null;
  deadlineMissing: Array<{ who: PlanningRoadmapWho; days: number }>;
  /** Keys of the deadlines served before it. */
  deadlineLateBecause: string[];
  againstCurrent: { code: RoadmapAgainstCurrent['code']; weeks: number | null; who: PlanningRoadmapWho | null };
}

export interface PlanningRoadmapWeek {
  monday: string;
  load: Array<{ who: PlanningRoadmapWho; projectKey: string; days: number }>;
  /** Capacity left free while a part, free to start, had no place. */
  idle: Array<{ who: PlanningRoadmapWho; days: number }>;
}

export interface PlanningRoadmapMissing {
  /** Projects not computed (a project on hold is in `onHold`). */
  excluded: Array<{ project: PlanningRoadmapProjectHeader; code: Exclude<PlanningExclusionCode, 'on_hold'> }>;
  /** lead_only (whole load on the lead), started_without_progress. */
  signals: Array<{ code: 'lead_only' | 'started_without_progress'; projectKey: string; side: PlanningSideName | null }>;
  /** Shares entered by hand that do not make 100 %. */
  shareGaps: Array<{ projectKey: string; side: PlanningSideName; code: 'unallocated' | 'over_allocated'; totalPct: number; days: number }>;
  /** Persons named on a project, with work, and no contributor card: computed without availability. */
  withoutCard: PlanningRoadmapWho[];
  /** Persons with work whose availability is still 5 days a month, the default. */
  defaultAvailability: PlanningRoadmapWho[];
}

export interface PlanningRoadmapPerson {
  id: string;
  firstName: string | null;
  lastName: string | null;
  /** `MEM-4`; null without a contributor card. */
  ref: string | null;
  teamId: string | null;
}

/** The version in force: `validatedBy` null without the portfolio reports, or once its author is deleted. */
export interface PlanningRoadmapVersion {
  number: number;
  /** ISO timestamp. */
  validatedAt: string;
  validatedBy: { id: string; firstName: string | null; lastName: string | null } | null;
}

export interface PlanningRoadmapResponse {
  /** Personal link for this proposal. Reopening returns only the rechecked inputs. */
  resumeToken?: string;
  resumed?: RoadmapExploration;
  /** `open`: the starts in force kept; `propose`: freed. */
  launch: 'open' | 'propose';
  /** Only on proposal. Its target date is indicative and never gives it precedence. */
  simulatedRequest?: {
    ref: string;
    name: string;
    targetDeliveryDate: string | null;
    effortIt: number | null;
    effortBusiness: number | null;
    unreadable: ('it' | 'business')[];
  };
  /** On proposal with exclusions, only the requested projects the reader can still see and remove. */
  excludedProjectIds?: string[];
  today: string;
  weekZero: string;
  settings: { maxParallel: number; allowPause: boolean; countBusinessEffort: boolean };
  /** The version in force (the one a validation must name), or null when none has been validated. */
  version: PlanningRoadmapVersion | null;
  /** True: persons are named (`persons` lists them); false: put together by team. */
  readsPersons: boolean;
  /** The computed projects, in order. */
  projects: PlanningRoadmapProject[];
  onHold: PlanningRoadmapProjectHeader[];
  /** Days per week. */
  capacity: Array<{ who: PlanningRoadmapWho; daysPerWeek: number }>;
  weeks: PlanningRoadmapWeek[];
  idleTotal: number;
  maxFront: number;
  /**
   * Remaining effort the settings leave out of the calculation, in days. `businessDays`: when
   * `countBusinessEffort` is false, the business effort of every project read and not on hold
   * (projects with business effort only included) times what is left of it (1 - progress), rounded
   * to one decimal; 0 otherwise.
   */
  notCounted: { businessDays: number };
  missing: PlanningRoadmapMissing;
  teams: Array<{ id: string; name: string }>;
  /** Empty when `readsPersons` is false. */
  persons: PlanningRoadmapPerson[];
}

/** A ceiling on every list a roadmap body carries, so a huge body fails once. */
const MAX_ROADMAP_LIST = 10_000;
const ProjectId = z.string().uuid().transform((id) => id.toLowerCase());
const YmdOrNull = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format').nullable();

/**
 * An exploration of the roadmap, over the roadmap in force: an order (project ids, top first; a
 * project it does not name keeps the place the starting order gives it), the three settings, and
 * projects left out. Each part is optional: absent, the roadmap in force's.
 */
const ProjectExploration = z.object({
  rank: z.array(ProjectId).max(MAX_ROADMAP_LIST).optional(),
  settings: z.object({
    maxParallel: z.number().int().min(1).max(3).optional(),
    allowPause: z.boolean().optional(),
    countBusinessEffort: z.boolean().optional(),
  }).strict().optional(),
  excludedProjectIds: z.array(ProjectId).max(MAX_ROADMAP_LIST).optional(),
}).strict();

export const RequestRef = z.string().regex(/^REQ-[1-9]\d{0,9}$/).refine((ref) => Number(ref.slice(4)) <= 2147483647);
// Omitted keeps the request team. An explicit empty side leaves its days unassigned.
const SimulationShares = z.array(z.object({
  personId: ProjectId, pct: z.number().int().min(0).max(100),
}).strict()).max(MAX_ROADMAP_LIST).refine((rows) =>
  !rows.length || (new Set(rows.map((row) => row.personId)).size === rows.length &&
    rows.reduce((sum, row) => sum + row.pct, 0) === 100),
  'Use distinct contributors with a total of 100 percent');
const Days = z.number().min(0).max(99999999.99);
export const RoadmapExplorationSchema = ProjectExploration.extend({
  trialDeadline: z.object({ projectId: ProjectId, date: z.string().refine(isCalendarDate) }).strict().optional(),
  request: z.object({
    ref: RequestRef, effortIt: Days.optional(), effortBusiness: Days.optional(),
    it: SimulationShares.optional(), business: SimulationShares.optional(),
  }).strict().optional(),
  rank: z.array(z.union([ProjectId, RequestRef])).max(MAX_ROADMAP_LIST).optional(),
}).refine((input) => !input.rank?.some((id) => id.startsWith('REQ-') && id !== input.request?.ref),
  'Only the simulated request can be ranked');

/**
 * Validating: the exploration proposed, the start and end of each project as the proposal showed
 * them (`start` and `end` of `projects`), the number of the version in force it was proposed over
 * (`version.number`, null when none) and its `weekZero`.
 */
export const RoadmapValidateSchema = ProjectExploration.extend({
  proposal: z.array(z.object({ projectId: ProjectId, start: YmdOrNull, end: YmdOrNull }).strict())
    .max(MAX_ROADMAP_LIST)
    .superRefine((rows, ctx) => {
      const seen = new Set<string>();
      rows.forEach((row, index) => {
        if (seen.has(row.projectId)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate projectId '${row.projectId}'`, path: [index, 'projectId'] });
        seen.add(row.projectId);
      });
    }),
  basedOnVersion: z.number().int().min(1).nullable(),
  /** The Monday of week 0 of the proposal (`weekZero`): the calculation's weeks start there. */
  weekZero: z.string().refine((d) => isCalendarDate(d) && mondayOf(d) === d, 'weekZero must be a Monday, YYYY-MM-DD'),
}).strict();

export type RoadmapExploration = z.output<typeof RoadmapExplorationSchema>;
export type RoadmapValidation = z.output<typeof RoadmapValidateSchema>;
