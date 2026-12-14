import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { moduleRightRequired } from '../auth/module-right-required';
import { accentFreeKey } from '../common/name-matching';
import { isCalendarDate } from '../common/report-period';
import { RequestRef, type PlanningRoadmapResponse, type RoadmapExploration } from '../portfolio/dto/planning-roadmap.dto';
import type { RoadmapReader } from '../portfolio/services/portfolio-planning-reading';
import { proposeRoadmap } from '../portfolio/services/portfolio-planning-versions';

const shares = z.array(z.object({
  person: z.string().trim().min(1).max(255).describe('Exact full name or MEM-n on the roadmap or request.'),
  pct: z.number().int().min(0).max(100),
}).strict()).max(1000);
const days = z.number().min(0).max(99999999.99);
export const Simulation = z.object({
  request: RequestRef.optional(),
  it_days: days.optional(),
  business_days: days.optional(),
  it: shares.optional(),
  business: shares.optional(),
  project: z.string().regex(/^PRJ-[1-9]\d{0,9}$/).optional(),
  deadline: z.string().refine(isCalendarDate).optional(),
  rank: z.number().int().min(1).max(10000).optional(),
  max_parallel: z.number().int().min(1).max(3).optional(),
  allow_pause: z.boolean().optional(),
  count_business_effort: z.boolean().optional(),
}).strict().refine(s => ![s.it_days, s.business_days, s.it, s.business].some(v => v !== undefined) || !!s.request,
  'Days and shares require a request.').refine(s => !s.deadline || !!s.project, 'A deadline requires a project.')
  .refine(s => !s.rank || !!s.project || !!s.request, 'A rank requires a project or a request.');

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
  const before = await proposeRoadmap(reader, {});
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
  if (s.rank) {
    const ranked = s.request ? (draft ?? await proposeRoadmap(reader, trial)) : before;
    const target = s.project ?? s.request;
    const rows = [...ranked.projects];
    const from = rows.findIndex(p => p.ref === target);
    if (from < 0 || !rows[s.rank - 1]?.id) throw unavailable();
    const [moving] = rows.splice(from, 1);
    rows.splice(s.rank - 1, 0, moving);
    trial.rank = rows.flatMap(p => p.id ? [p.id] : []);
  }
  const after = await proposeRoadmap(reader, trial, true);
  if (after.weekZero !== before.weekZero || before.version?.number !== after.version?.number) {
    throw new ConflictException('The roadmap changed. Run the simulation again.');
  }
  if (s.project && !project(after, s.project)) throw unavailable();
  return describeSimulation(before, after, s, origin, offset);
}

function deadline(p: Row) {
  if (!p.deadline) return '';
  const gap = p.deadlineGapWeeks;
  const outcome = gap == null ? 'unconfirmed' : gap > 0 ? gap + (gap === 1 ? ' week late' : ' weeks late') : 'met';
  return ' Deadline ' + p.deadline + ' ' + outcome + '. ' + (p.servedFirst ? 'Priority required.' : 'No priority required.');
}

export function describeSimulation(before: PlanningRoadmapResponse, after: PlanningRoadmapResponse,
  scenario: Scenario, origin: string | null, offset: number) {
  const previous = new Map(before.projects.filter(p => p.id).map(p => [p.id, p]));
  const lines: string[] = [];
  let later = 0;
  let earlier = 0;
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
    if (old?.end && p.end) {
      if (p.end > old.end) later++;
      if (p.end < old.end) earlier++;
    }
    const changed = !old || old.start !== p.start || old.end !== p.end;
    if (!changed && p.ref !== scenario.project && !p.deadline) continue;
    const was = old && changed ? ' Previously ' + (old.start ?? 'unknown') + ' to ' + (old.end ?? 'unknown') + '.' : '';
    lines.push(p.ref + ' rank ' + p.rank + '. Start ' + (p.start ?? 'unknown') + ', finish ' + (p.end ?? 'unknown') + '.' + was + deadline(p));
  }
  const request = after.simulatedRequest;
  if (request && !project(after, request.ref)) {
    unknown++;
    lines.unshift(request.ref + ' has no calculated finish. Check estimates and allocations.');
  }
  const next = offset + 25;
  return {
    summary: 'Simulation only. No changes saved. Compared with a fresh proposal for the week of ' + after.weekZero
      + (masked ? ', changes by project are incomplete because some rows are anonymous.' : ', ' + later + ' projects finish later and ' + earlier + ' earlier.')
      + ' Last known finish across the whole roadmap '
      + (last ?? 'unknown') + '. Unknown finishes ' + unknown + '.'
      + ' Mandatory deadlines met ' + met + ', missed ' + missed + ', unconfirmed ' + uncertain + '.'
      + (masked ? ' These totals include anonymous rows. Do not infer their identity.' : ''),
    settings: after.settings,
    ...(request && { request: { ref: request.ref, it_days: request.effortIt, business_days: request.effortBusiness } }),
    items: lines.slice(offset, next),
    complete: next >= lines.length, truncated: next < lines.length, next_offset: next < lines.length ? next : null,
    page_url: after.resumeToken ? (origin ?? '') + '/portfolio/planning?view=board#simulation=' + after.resumeToken : null,
  };
}
