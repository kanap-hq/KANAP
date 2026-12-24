import { z } from 'zod';
import { deadlineMiss, Simulation } from './ai-roadmap-simulation';
import { moduleRightRequired } from '../auth/module-right-required';
import { accentFreeKey, matchByName } from '../common/name-matching';
import { isCalendarDate } from '../common/report-period';
import type {
  PlanningRoadmapPerson, PlanningRoadmapProject, PlanningRoadmapProjectHeader, PlanningRoadmapResponse, PlanningRoadmapWho,
} from '../portfolio/dto/planning-roadmap.dto';
import { mondayOf, weekFriday, weekMonday } from '../portfolio/services/portfolio-planning-calculation';

export const ROADMAP_ACCESS_MESSAGE = 'Reading the portfolio roadmap requires read access to both Portfolio planning and Projects.';
const REPORTS_REQUIRED = 'Individual workload and names require read access to Portfolio reports. Only team workload is available. Do not infer names from other records.';

export const AiRoadmapInput = z.object({
  simulation: Simulation.optional().describe('Read-only what-if, alone or with offset. Put project (PRJ-n), deadline (YYYY-MM-DD) or an explicit absolute rank (1 first) inside simulation. For PRJ-5 before PRJ-15, pass project: PRJ-5, before_project: PRJ-15 and omit rank. Use immediately_before_project only for explicit adjacency. For a request (REQ-n), optionally set it_days, business_days and it or business allocations (person, pct totaling 100, [] means unassigned). Settings: max_parallel 1 to 3, allow_pause, count_business_effort.'),
  topic: z.enum(['missing', 'version']).optional().describe('missing: estimates, assignments, missing contributor profiles or default capacity on this roadmap. version: last validation and settings. Use alone or with offset.'),
  project: z.string().trim().regex(/^PRJ-[1-9]\d*$/i).optional().describe('One project reference such as PRJ-4 to explain its dates or why it has none.'),
  team: z.string().trim().min(1).max(255).optional().describe('One portfolio team name for its planned load. "unassigned" covers people without a team.'),
  person: z.string().trim().min(1).max(255).optional().describe('One person by name or MEM-n for their planned load.'),
  history: z.string().regex(/^(versions|slipped|0|[1-9]\d{0,9})$/).optional().describe('versions lists saved roadmaps. slipped compares current planned finishes with the version in force. A version number as text reads its saved order, dates and settings. 0 is before first validation. Use alone or with offset.'),
  week: z.string().refine(isCalendarDate).optional().describe('For load only, a date (YYYY-MM-DD) in the week of interest. Defaults to this week.'),
  offset: z.number().int().nonnegative().optional().describe('The next_offset of a previous page for the same question.'),
}).strict().refine(({ team, person, project, topic, week }) =>
  [team, person, project, topic].filter(Boolean).length <= 1 && (!week || !!team || !!person),
  'Choose at most one topic, project, team or person. A week requires a team or person.',
);

type Input = z.output<typeof AiRoadmapInput>;
/** Without it, Kad advised assigning business days to finish earlier, which moves no date (first hour, 26.12.4). */
const BUSINESS_NOT_COUNTED = 'The roadmap settings do not count business effort: it moves no date here, and assigning or reducing it would not either. Say so, and explain the dates by the IT effort and the project capacity.';
const PAGE_SIZE = 25;
const personName = (p: PlanningRoadmapPerson) => [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
const projectName = (p: PlanningRoadmapProjectHeader) => p.ref ? [p.ref, p.name].filter(Boolean).join(' ') : 'Unnamed project (access restricted)';
function days(n: number, precision = 2) {
  const rounded = Number(n.toFixed(precision));
  if (n > 0 && !rounded) return precision === 1 ? 'less than 0.1 days' : 'less than 0.01 days';
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}
const weeks = (n: number) => `${n} week${n === 1 ? '' : 's'}`;
const missesDeadline = (p: PlanningRoadmapProject) => !!p.deadline && (p.deadlineGapWeeks == null || p.deadlineGapWeeks > 0);

const excludedReasons = {
  on_hold: 'is on hold',
  effort_missing: 'has no effort estimate',
  out_of_scope: 'has only business effort and the roadmap excludes it',
  nobody_named: 'has no one assigned to do the work',
  nothing_left: 'has no work left',
};

function names(r: PlanningRoadmapResponse) {
  const people = new Map(r.persons.map((p) => [p.id, personName(p) || p.ref || 'Unnamed contributor']));
  const teams = new Map(r.teams.map((t) => [t.id, t.name]));
  const who = (w: PlanningRoadmapWho) => w.personId ? people.get(w.personId) || 'Unnamed contributor'
    : w.teamId ? teams.get(w.teamId) || 'Unnamed team' : 'People without a team';
  const projects = new Map([...r.projects, ...r.onHold, ...r.missing.excluded.map(e => e.project)].map(p => [p.key, p]));
  const project = (key: string) => {
    const p = projects.get(key);
    return p?.ref ? projectName(p) : 'another project outside your access';
  };
  return { who, project, projects };
}

/** The facts in the project's panel, from the masked roadmap. A team's capacity is
 * never the capacity of an individual who holds the project's finish. */
function why(r: PlanningRoadmapResponse, p: PlanningRoadmapProject, labels: ReturnType<typeof names>) {
  const { who, project } = labels;
  const lines: string[] = [];
  if (p.notBefore) lines.push('Earliest permitted start is the week of ' + mondayOf(p.notBefore) + '.');
  if (!p.started && p.plannedStart) lines.push('The planned start sets a lower bound of the week of ' + mondayOf(p.plannedStart) + '.');
  if (p.blockers.length) lines.push('Depends on ' + [...new Set(p.blockers.map(project))].join(', ') + '.');
  if (p.reason) {
    const reason = p.reason;
    const reasons = {
      blocked: 'A dependency has no calculated finish.',
      loop: 'A dependency cycle prevents scheduling.',
      beyond_horizon: 'The calculation horizon ends before the work can finish.',
      no_availability: r.readsPersons
        ? 'No project capacity for ' + (reason.who?.map(who).join(', ') || 'an assigned resource') + '.'
        : 'Some assigned people have no project capacity' + (reason.who?.length ? ' in ' + reason.who.map(who).join(', ') : '') + '.',
      unstaffed_side: 'No one is assigned to the ' + (reason.side === 'business' ? 'business' : 'IT') + ' work.',
    };
    lines.push(reasons[reason.code]);
  }
  if (p.start) lines.push('Starts the week of ' + p.start + '.' + (p.firstWork && p.firstWork !== p.start ? ' Work first takes place the week of ' + p.firstWork + '.' : ''));
  if (p.servedFirst) lines.push('The project gets priority for its mandatory deadline.');
  const load = new Map<string, number>();
  for (const week of r.weeks) {
    for (const row of week.load) {
      if (row.projectKey === p.key && row.who.personId) {
        load.set(row.who.personId, (load.get(row.who.personId) ?? 0) + row.days);
      }
    }
  }
  const capacity = new Map(r.capacity.map(c => [c.who.personId, c.daysPerWeek]));
  for (const holder of p.heldBy) {
    if (!holder.personId) continue;
    const perWeek = capacity.get(holder.personId);
    if (perWeek != null) lines.push(who(holder) + ' has ' + days(load.get(holder.personId) ?? 0) + ' planned on this project and ' + days(perWeek, 1) + ' per week of project capacity.');
  }
  // Parallel parts can be waiting in the same weeks. The panel reports the longest wait.
  for (const waiting of [true, false]) {
    const count = Math.max(0, ...p.parts.map(part => waiting ? part.waitWeeks : part.pausedWeeks));
    if (!count) continue;
    const held = new Map<string, number>();
    for (const part of p.parts) {
      for (const h of waiting ? part.waitHolders : part.pauseHolders) {
        const label = project(h.projectKey) + ' (' + who(h.who) + ')';
        held.set(label, Math.max(h.weeks, held.get(label) ?? 0));
      }
    }
    const holders = [...held].sort((a, b) => b[1] - a[1]).map(([label]) => label);
    lines.push((waiting ? 'Waited for a place for ' : 'Paused for ') + weeks(count) + '.'
      + (holders.length ? ' Work taking priority included ' + holders.join(', ') + '.' : ''));
  }
  if (missesDeadline(p)) {
    for (const gap of p.deadlineMissing) lines.push(who(gap.who) + ' would need ' + days(gap.days) + ' more by the deadline.');
    if (p.deadlineLateBecause.length) lines.push('Earlier deadline priority went to ' + [...new Set(p.deadlineLateBecause.map(project))].join(', ') + '.');
  }
  return lines;
}

/** The five checks of the "To complete" panel. Never turn a concealed row into a count. */
function missing(r: PlanningRoadmapResponse) {
  const { who, projects } = names(r);
  const lines: string[] = [];
  const { excluded, signals, withoutCard, defaultAvailability } = r.missing;
  let estimates = 0;
  for (const { project, code } of excluded) {
    if (project.ref && (code === 'effort_missing' || code === 'nobody_named')) {
      if (code === 'effort_missing') estimates++;
      lines.push(projectName(project) + ' ' + excludedReasons[code] + '.');
    }
  }
  const leads = new Set(signals.filter(s => s.code === 'lead_only').map(s => s.projectKey));
  for (const key of leads) {
    const p = projects.get(key);
    if (p?.ref) lines.push(projectName(p) + ' assigns work to only the lead on at least one side.');
  }
  for (const w of withoutCard) lines.push(w.personId ? who(w) + ' has no contributor profile.' : 'Missing contributor profiles among ' + who(w) + '.');
  for (const w of defaultAvailability) lines.push(w.personId ? who(w) + ' still has default project capacity.' : 'Check default capacity among ' + who(w) + '.');
  const count = (rows: PlanningRoadmapWho[]) => rows.reduce((n, w) => n + w.persons, 0);
  const summary = `Visible roadmap only. Projects without an effort estimate: ${estimates}. `
    + `People without a contributor profile: ${count(withoutCard)}. People with default capacity: ${count(defaultAvailability)}. `
    + 'Lead-only assignments are separate from missing estimates. The directory covers a different population.';
  return { summary, lines };
}

function inForce(r: PlanningRoadmapResponse, timeZone: string) {
  const { version, settings } = r;
  const author = r.readsPersons ? version?.validatedBy : null;
  const name = author && [author.firstName, author.lastName].filter(Boolean).join(' ');
  const validation = version
    ? 'Version ' + version.number + ' was validated on ' + new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(version.validatedAt))
      + (name ? ' by ' + name : '') + '.'
    : 'No roadmap has been validated yet.';
  const summary = validation + ' Current settings allow ' + settings.maxParallel + ' simultaneous project' + (settings.maxParallel === 1 ? '' : 's')
    + ' per person, pauses ' + (settings.allowPause ? 'allowed' : 'disabled') + ', business effort ' + (settings.countBusinessEffort ? 'included' : 'excluded') + '.';
  return { summary, lines: [] };
}

function finishes(r: PlanningRoadmapResponse, ref?: string) {
  const labels = names(r);
  const { who } = labels;
  const describe = (p: PlanningRoadmapProject, category: 'project' | 'finish' | 'deadline') => {
    const gap = p.againstCurrent;
    const words = [projectName(p) + (p.end ? ` is forecast to finish on ${p.end}.` : ' has no calculated finish.')];
    if (p.plannedEnd && category !== 'deadline') {
      const delay = gap.code === 'late' && gap.weeks ? ', ' + weeks(gap.weeks) + ' late against that plan' : '';
      words.push(`Planned finish ${p.plannedEnd}${delay}.`);
    }
    if (p.deadline && category !== 'finish') {
      const gapWeeks = p.deadlineGapWeeks;
      if (gapWeeks == null) words.push(`Mandatory deadline ${p.deadline} cannot be confirmed.`);
      else if (gapWeeks > 0) words.push(`The forecast exceeds the mandatory deadline of ${p.deadline} by ${deadlineMiss(p)}.`);
      else words.push(`Mandatory deadline ${p.deadline} holds.`);
      if (gap.code === 'holds') words.push(`The planned finish of ${p.plannedEnd} still holds.`);
    }
    const holders = gap.who ? [gap.who] : p.heldBy;
    if (holders.length) words.push(`Critical resource for the finish is ${holders.map(who).join(', ')}.`);
    return words.join(' ');
  };
  if (ref) {
    const p = r.projects.find((item) => item.ref === ref);
    const link = '&project=' + ref;
    if (p) return { summary: describe(p, 'project'), lines: why(r, p, labels), link };
    const excluded = r.missing.excluded.find(e => e.project.ref === ref);
    const absent = excluded?.project ?? r.onHold.find(item => item.ref === ref);
    if (absent) return { summary: projectName(absent) + ' ' + excludedReasons[excluded?.code ?? 'on_hold'] + '.', lines: [], link };
    // Neither confirm that an unseen reference exists nor reflect it in a link.
    return { summary: 'No calculated project with that reference is visible on the roadmap. It may be outside your access.', lines: null };
  }
  const ends = r.projects.filter((p) => p.end);
  const delayed = ends.filter((p) => p.againstCurrent.code === 'late');
  const missed = r.projects.filter(missesDeadline);
  return {
    summary: `Of ${ends.length} projects with a calculated finish, ${delayed.length} finish later than planned. The separate mandatory deadline check includes ${missed.length} missed or unconfirmed deadlines. The two lists can overlap.`,
    lateProjects: delayed.map((p) => describe(p, 'finish')),
    deadlines: missed.map((p) => describe(p, 'deadline')),
  };
}

/** The person panel's half-free rule, also applied to the combined capacity of a team. */
function load(r: PlanningRoadmapResponse, input: Input) {
  const unavailable = (summary: string) => ({ summary, lines: null, link: '' });
  let matches: (who: PlanningRoadmapWho) => boolean;
  let label: string;
  let link = '';
  if (input.person) {
    if (!r.readsPersons) throw moduleRightRequired('portfolio_reports', 'reader', REPORTS_REQUIRED);
    const key = accentFreeKey(input.person);
    const people = /^mem-\d+$/.test(key) ? r.persons.filter((p) => p.ref === key.toUpperCase())
      : r.persons.filter((p) => accentFreeKey(personName(p)).includes(key));
    if (!people.length) return unavailable('No matching person on this roadmap. Check the name or MEM reference.');
    if (people.length > 1) return unavailable('Several people match. Ask for the full name or MEM reference.');
    const person = people[0];
    label = personName(person) || person.ref || 'Unnamed contributor';
    if (person.ref) link = '&contributor=' + person.ref;
    matches = (w) => w.personId === person.id;
  } else {
    const match = matchByName(r.teams, input.team!);
    if (match.kind === 'many') return unavailable('Several teams match. Specify the exact team name.');
    const team = match.kind === 'one' ? match.row : null;
    if (!team && accentFreeKey(input.team!) !== 'unassigned') {
      return unavailable(`No matching team. Use a portfolio team name such as ${[...r.teams.slice(0, 10).map((t) => t.name), 'unassigned'].join(', ')}.`);
    }
    label = team?.name ?? 'People without a team';
    matches = (w) => w.teamId === (team?.id ?? null);
  }

  const monday = input.week ? mondayOf(input.week) : r.weekZero;
  if (monday < r.weekZero) return unavailable(`The roadmap covers planned work from ${r.weekZero} onwards.`);
  const capacity = r.capacity.reduce((total, c) => total + (matches(c.who) ? c.daysPerWeek : 0), 0);
  const byProject = new Map<string, { days: number; last: string; selected: number }>();
  let busyUntil: string | null = null;
  let selected = 0;
  let total = 0;
  for (const week of r.weeks) {
    let weekly = 0;
    for (const entry of week.load) {
      if (!matches(entry.who) || entry.days <= 0) continue;
      const item = byProject.get(entry.projectKey) ?? { days: 0, last: '', selected: 0 };
      item.days += entry.days;
      item.last = week.monday;
      if (week.monday === monday) item.selected += entry.days;
      byProject.set(entry.projectKey, item);
      weekly += entry.days;
    }
    if (week.monday === monday) selected = weekly;
    if (weekly > capacity / 2) busyUntil = week.monday;
    total += weekly;
  }
  const projects = r.projects.filter((p) => byProject.has(p.key));
  const openEnded = projects.some((p) => !p.end);
  const horizon = r.weeks.at(-1)?.monday;
  const availability = !capacity ? 'No project capacity is recorded. Availability is unknown.'
    : openEnded && busyUntil && busyUntil === horizon ? 'Load exceeds half capacity through the calculation horizon. The release date is unknown.'
      : `At least half of project capacity stays free from ${busyUntil ? weekMonday(1, busyUntil) : r.weekZero}.`;
  const precision = input.person ? 1 : 2;
  const capacityText = days(capacity, precision);
  const detail = openEnded && horizon && monday > horizon ? 'This week is outside the calculation horizon.'
    : `Week of ${monday} has ${days(selected, precision)} planned out of ${capacityText}.`;
  return {
    summary: `${label} has ${days(total)} of planned work on the roadmap. Project capacity is ${capacityText} per week. ${detail} ${availability}`,
    lines: projects.flatMap((p) => {
      const row = byProject.get(p.key)!;
      if (input.week && !row.selected) return [];
      return [input.week ? `${projectName(p)} takes ${days(row.selected, precision)} that week.`
        : `${projectName(p)} takes ${days(row.days)} through ${weekFriday(0, row.last)}.`];
    }),
    link,
  };
}

/** Only the already masked answer from openRoadmap enters this projection. */
export function roadmapAnswer(r: PlanningRoadmapResponse, input: Input, origin: string | null, timeZone = 'UTC') {
  const result = input.topic === 'missing' ? missing(r)
    : input.topic === 'version' ? inForce(r, timeZone)
    : input.person || input.team ? load(r, input) : finishes(r, input.project?.toUpperCase());
  const answer = {
    page_url: (origin ?? '') + '/portfolio/planning?view=board' + ('link' in result ? result.link ?? '' : ''),
    as_of: r.today,
    ...(!input.topic && !input.person && !input.team && result.lines !== null ? {
      week_basis: 'Forecast finishes fall on Fridays. The roadmap counts weeks from the last Friday on or before the planned finish or deadline. Under a week, the gap with a deadline is said in calendar days: finishing on Friday after a Thursday deadline is one day late.',
    } : {}),
    ...(!r.readsPersons ? { access: REPORTS_REQUIRED } : {}),
    summary: result.summary,
    ...(!input.topic && !input.person && !input.team && result.lines !== null && r.notCounted.businessDays > 0 ? { business_effort: BUSINESS_NOT_COUNTED } : {}),
  };
  const offset = input.offset ?? 0;
  const next = offset + PAGE_SIZE;
  const page = (lines: string[]) => ({ total: lines.length, items: lines.slice(offset, next) });
  const continuation = (more: boolean) => ({ complete: !more, truncated: more, next_offset: more ? next : null });
  if ('lateProjects' in result && result.lateProjects) {
    // The same offset advances each list. A combined total would count some projects twice.
    return {
      ...answer,
      late_projects: page(result.lateProjects),
      mandatory_deadlines_at_risk: page(result.deadlines),
      ...continuation(next < result.lateProjects.length || next < result.deadlines.length),
    };
  }
  if (!result.lines) return { ...answer, complete: false };
  return { ...answer, ...page(result.lines), ...continuation(next < result.lines.length) };
}
