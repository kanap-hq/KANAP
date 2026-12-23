import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { moduleRightRequired } from '../auth/module-right-required';
import { accentFreeKey } from '../common/name-matching';
import { isCalendarDate } from '../common/report-period';
import { RequestRef, type PlanningRoadmapResponse, type RoadmapExploration } from '../portfolio/dto/planning-roadmap.dto';
import type { RoadmapReader } from '../portfolio/services/portfolio-planning-reading';
import { proposeRoadmap, RoadmapFinishComparison } from '../portfolio/services/portfolio-planning-versions';

const shares = z.array(z.object({
  person: z.string().trim().min(1).max(255).describe('Exact full name or MEM-n on the roadmap or request.'),
  pct: z.number().int().min(0).max(100),
}).strict()).max(1000);
const days = z.number().min(0).max(99999999.99);
const projectRef = z.string().regex(/^PRJ-[1-9]\d{0,9}$/);
export const Simulation = z.object({
  request: RequestRef.optional(),
  it_days: days.optional(),
  business_days: days.optional(),
  it: shares.optional(),
  business: shares.optional(),
  project: projectRef.optional(),
  before_project: projectRef.optional().describe('Place project before this project, preserving the order if it already comes first among the two.'),
  immediately_before_project: projectRef.optional().describe('Only for an explicit request to put the two projects next to each other.'),
  deadline: z.string().refine(isCalendarDate).optional(),
  rank: z.number().int().min(1).max(10000).optional(),
  max_parallel: z.number().int().min(1).max(3).optional(),
  allow_pause: z.boolean().optional(),
  count_business_effort: z.boolean().optional(),
}).strict().refine(s => ![s.it_days, s.business_days, s.it, s.business].some(v => v !== undefined) || !!s.request,
  'Days and shares require a request.').refine(s => !s.deadline || !!s.project, 'A deadline requires a project.')
  .refine(s => !s.rank || !!s.project || !!s.request, 'A rank requires a project or a request.')
  .refine(s => [s.rank, s.before_project, s.immediately_before_project].filter(Boolean).length <= 1,
    'Choose an absolute rank or one relative position.')
  .refine(s => {
    const anchor = s.before_project ?? s.immediately_before_project;
    return !anchor || (!!s.project && !s.request && anchor !== s.project);
  }, 'A relative position requires two distinct projects.');

type Scenario = z.output<typeof Simulation>;
type Row = PlanningRoadmapResponse['projects'][number];
const unavailable = () => new BadRequestException('This reference is unavailable on the visible roadmap. Check the reference and your access.');
const project = (r: PlanningRoadmapResponse, ref: string) => r.projects.find(p => p.ref === ref);

function allocate(r: PlanningRoadmapResponse, side: NonNullable<Scenario['it']>) {
  if (!r.readsPersons) throw moduleRightRequired('portfolio_reports', 'reader', 'Individual allocations require access to Portfolio reports.');
  return side.map(({ person, pct }) => {
    const key = accentFreeKey(person);
    const matches = r.persons.filter(p => p.ref === person.toUpperCase()
      || (key && accentFreeKey([p.firstName, p.lastName].filter(Boolean).join(' ')) === key));
    if (matches.length !== 1) throw new BadRequestException('Use one unambiguous full name or MEM reference from the roadmap or request.');
    return { personId: matches[0].id, pct };
  });
}

// Compare two proposals from the same week. Opening the page keeps planned starts fixed.
export async function simulateRoadmap(reader: RoadmapReader, s: Scenario, origin: string | null, offset = 0) {
  const comparison = new RoadmapFinishComparison();
  const before = await proposeRoadmap(reader, {}, false, comparison);
  let draft: PlanningRoadmapResponse | undefined;
  const trial: RoadmapExploration = {};
  if (s.project) {
    const target = project(before, s.project);
    if (!target?.id) throw unavailable();
    if (s.deadline) trial.trialDeadline = { projectId: target.id, date: s.deadline };
  }
  if (s.max_parallel != null || s.allow_pause != null || s.count_business_effort != null) {
    trial.settings = {
      ...(s.max_parallel != null && { maxParallel: s.max_parallel }),
      ...(s.allow_pause != null && { allowPause: s.allow_pause }),
      ...(s.count_business_effort != null && { countBusinessEffort: s.count_business_effort }),
    };
  }
  if (s.request) {
    trial.request = { ref: s.request };
    if (s.it_days != null) trial.request.effortIt = s.it_days;
    if (s.business_days != null) trial.request.effortBusiness = s.business_days;
    if (s.it || s.business) {
      draft = await proposeRoadmap(reader, trial);
      if (s.it) trial.request.it = allocate(draft, s.it);
      if (s.business) trial.request.business = allocate(draft, s.business);
    }
  }
  const anchor = s.before_project ?? s.immediately_before_project;
  if (anchor && s.project) {
    const rows = [...before.projects];
    const from = rows.findIndex(p => p.ref === s.project);
    const to = rows.findIndex(p => p.ref === anchor);
    if (from < 0 || !rows[to]?.id || from === to) throw unavailable();
    if (from > to || s.immediately_before_project) {
      const [moving] = rows.splice(from, 1);
      rows.splice(from < to ? to - 1 : to, 0, moving);
      trial.rank = rows.flatMap(p => p.id ? [p.id] : []);
    }
  } else if (s.rank) {
    const ranked = s.request ? (draft ?? await proposeRoadmap(reader, trial)) : before;
    const target = s.project ?? s.request;
    const rows = [...ranked.projects];
    const from = rows.findIndex(p => p.ref === target);
    if (from < 0 || !rows[s.rank - 1]?.id) throw unavailable();
    const [moving] = rows.splice(from, 1);
    rows.splice(s.rank - 1, 0, moving);
    trial.rank = rows.flatMap(p => p.id ? [p.id] : []);
  }
  const after = await proposeRoadmap(reader, trial, true, comparison);
  if (after.weekZero !== before.weekZero || before.version?.number !== after.version?.number) {
    throw new ConflictException('The roadmap changed. Run the simulation again.');
  }
  if (s.project && !project(after, s.project)) throw unavailable();
  if (anchor && s.project) {
    const a = project(after, s.project);
    const b = project(after, anchor);
    if (!a || !b || a.rank >= b.rank || (s.immediately_before_project && a.rank + 1 !== b.rank)) {
      throw unavailable();
    }
  }
  return describeSimulation(before, after, s, origin, offset, comparison);
}

/** By how much a deadline is missed, as the roadmap says it: in days under a week, else in its weeks. */
export function deadlineMiss(p: Pick<Row, 'deadline' | 'end' | 'deadlineGapWeeks'>): string {
  const days = p.end && p.deadline ? Math.round((Date.parse(p.end) - Date.parse(p.deadline)) / 86_400_000) : 0;
  const [count, unit] = days > 0 && days < 7 ? [days, 'day'] : [p.deadlineGapWeeks ?? 0, 'week'];
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

function deadline(p: Row) {
  if (!p.deadline) return '';
  const gap = p.deadlineGapWeeks;
  const outcome = gap == null ? 'unconfirmed' : gap > 0 ? deadlineMiss(p) + ' late' : 'met';
  return ' Deadline ' + p.deadline + ' ' + outcome + '. ' + (p.servedFirst ? 'Priority required.' : 'No priority required.');
}

function describeSimulation(before: PlanningRoadmapResponse, after: PlanningRoadmapResponse,
  scenario: Scenario, origin: string | null, offset: number, { later, earlier }: RoadmapFinishComparison) {
  const anchor = scenario.before_project ?? scenario.immediately_before_project;
  const positions = anchor && scenario.project ? [scenario.project, anchor].map(ref => ({
    project: ref, previous_rank: project(before, ref)!.rank, rank: project(after, ref)!.rank,
  })) : undefined;
  const previous = new Map(before.projects.filter(p => p.id).map(p => [p.id, p]));
  const lines: string[] = [];
  let unknown = 0;
  let last: string | null = null;
  let masked = false;
  let missed = 0;
  let met = 0;
  let uncertain = 0;
  for (const p of after.projects) {
    // The panel includes unnamed rows in the aggregate end and deadline counts.
    // Never correlate their temporary keys across two calculations.
    if (p.deadline) {
      if (p.deadlineGapWeeks == null) uncertain++;
      else if (p.deadlineGapWeeks > 0) missed++;
      else met++;
    }
    if (p.end && (!last || p.end > last)) last = p.end;
    if (!p.end) unknown++;
    if (!p.id || !p.ref) { masked = true; continue; }
    const old = previous.get(p.id);
    const changed = !old || old.start !== p.start || old.end !== p.end;
    if (!changed && p.ref !== scenario.project && p.ref !== anchor && !p.deadline) continue;
    const was = old && changed ? ' Previously ' + (old.start ?? 'unknown') + ' to ' + (old.end ?? 'unknown') + '.' : '';
    const priorRank = old && anchor ? (old.rank === p.rank ? ' Rank unchanged.' : ' Previous rank ' + old.rank + '.') : '';
    lines.push(p.ref + ' rank ' + p.rank + '.' + priorRank + ' Start ' + (p.start ?? 'unknown') + ', finish ' + (p.end ?? 'unknown') + '.' + was + deadline(p));
  }
  const request = after.simulatedRequest;
  if (request && !project(after, request.ref)) {
    unknown++;
    lines.unshift(request.ref + ' has no calculated finish. Check estimates and allocations.');
  }
  const next = offset + 25;
  return {
    summary: 'Simulation only. No changes saved. Compared with a fresh proposal for the week of ' + after.weekZero
      + ', ' + later + ' projects finish later and ' + earlier + ' earlier.'
      + ' Last known finish across the whole roadmap '
      + (last ?? 'unknown') + '. Unknown finishes ' + unknown + '.'
      + ' Mandatory deadlines met ' + met + ', missed ' + missed + ', unconfirmed ' + uncertain + '.'
      + (masked ? ' These totals include anonymous rows. The list excludes them. Do not infer their identity or use the list to count changes.' : ''),
    ...(positions && { positions, order_changed: positions.some(p => p.previous_rank !== p.rank) }),
    settings: after.settings,
    ...(request && { request: { ref: request.ref, it_days: request.effortIt, business_days: request.effortBusiness } }),
    items: lines.slice(offset, next),
    complete: next >= lines.length, truncated: next < lines.length, next_offset: next < lines.length ? next : null,
    page_url: after.resumeToken ? (origin ?? '') + '/portfolio/planning?view=board#simulation=' + after.resumeToken : null,
  };
}
