import { z } from 'zod';
import { moduleRightRequired } from '../auth/module-right-required';
import { accentFreeKey, matchByName } from '../common/name-matching';
import { isCalendarDate } from '../common/report-period';
import type {
  PlanningRoadmapPerson, PlanningRoadmapProject, PlanningRoadmapResponse, PlanningRoadmapWho,
} from '../portfolio/dto/planning-roadmap.dto';
import { mondayOf, weekFriday, weekMonday } from '../portfolio/services/portfolio-planning-calculation';

export const ROADMAP_ACCESS_MESSAGE = 'Reading the portfolio roadmap requires read access to both Portfolio planning and Projects.';
const REPORTS_REQUIRED = 'Individual workload and names require read access to Portfolio reports. Only team workload is available. Do not infer names from other records.';

export const AiRoadmapInput = z.object({
  project: z.string().trim().regex(/^PRJ-[1-9]\d*$/i).optional().describe('One project reference such as PRJ-4 to check its finish.'),
  team: z.string().trim().min(1).max(255).optional().describe('One portfolio team name for its planned load. "unassigned" covers people without a team.'),
  person: z.string().trim().min(1).max(255).optional().describe('One person by name or MEM-n for their planned load.'),
  history: z.string().regex(/^(versions|slipped|0|[1-9]\d{0,9})$/).optional().describe('versions lists saved roadmaps. slipped compares current planned finishes with the version in force. A version number as text reads its saved order, dates and settings. 0 is before first validation. Use alone or with offset.'),
  week: z.string().refine(isCalendarDate).optional().describe('For load only, a date (YYYY-MM-DD) in the week of interest. Defaults to this week.'),
  offset: z.number().int().nonnegative().optional().describe('The next_offset of a previous page for the same question.'),
}).strict().refine(({ team, person, project, week }) =>
  [team, person, project].filter(Boolean).length <= 1 && (!week || !!team || !!person),
  'Choose at most one project, team or person. A week requires a team or person.',
);

type Input = z.output<typeof AiRoadmapInput>;
const PAGE_SIZE = 25;
const personName = (p: PlanningRoadmapPerson) => [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
const projectName = (p: PlanningRoadmapProject) => p.ref ? [p.ref, p.name].filter(Boolean).join(' ') : 'Unnamed project (access restricted)';
function days(n: number) {
  const rounded = Number(n.toFixed(2));
  if (n > 0 && !rounded) return 'less than 0.01 days';
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}
const weeks = (n: number) => `${n} week${n === 1 ? '' : 's'}`;
const missesDeadline = (p: PlanningRoadmapProject) => !!p.deadline && (p.deadlineGapWeeks == null || p.deadlineGapWeeks > 0);

function finishes(r: PlanningRoadmapResponse, ref?: string) {
  const people = new Map(r.persons.map((p) => [p.id, personName(p) || p.ref || 'Unnamed contributor']));
  const teams = new Map(r.teams.map((t) => [t.id, t.name]));
  const who = (w: PlanningRoadmapWho) => w.personId ? people.get(w.personId) : w.teamId ? teams.get(w.teamId) : 'People without a team';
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
      else if (gapWeeks > 0) words.push(`The forecast exceeds the mandatory deadline of ${p.deadline} by ${weeks(gapWeeks)}.`);
      else words.push(`Mandatory deadline ${p.deadline} holds.`);
      if (gap.code === 'holds') words.push(`The planned finish of ${p.plannedEnd} still holds.`);
    }
    const holders = gap.who ? [gap.who] : p.heldBy;
    if (holders.length) words.push(`Critical resource for the finish is ${holders.map(who).join(', ')}.`);
    return words.join(' ');
  };
  if (ref) {
    const p = r.projects.find((item) => item.ref === ref);
    // Neither confirm that an unseen reference exists nor reflect it in a link.
    return p ? { summary: describe(p, 'project'), lines: [], link: '&project=' + p.ref }
      : { summary: 'No calculated project with that reference is visible on the roadmap. It may be outside your access.', lines: null };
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
  const detail = openEnded && horizon && monday > horizon ? 'This week is outside the calculation horizon.'
    : `Week of ${monday} has ${days(selected)} planned out of ${days(capacity)}.`;
  return {
    summary: `${label} has ${days(total)} of planned work on the roadmap. ${detail} ${availability}`,
    lines: projects.flatMap((p) => {
      const row = byProject.get(p.key)!;
      if (input.week && !row.selected) return [];
      return [input.week ? `${projectName(p)} takes ${days(row.selected)} that week.`
        : `${projectName(p)} takes ${days(row.days)} through ${weekFriday(0, row.last)}.`];
    }),
    link,
  };
}

/** Only the already masked answer from openRoadmap enters this projection. */
export function roadmapAnswer(r: PlanningRoadmapResponse, input: Input, origin: string | null) {
  const result = input.person || input.team ? load(r, input) : finishes(r, input.project?.toUpperCase());
  const answer = {
    page_url: (origin ?? '') + '/portfolio/planning?view=board' + ('link' in result ? result.link ?? '' : ''),
    as_of: r.today,
    ...(!input.person && !input.team && result.lines !== null ? {
      week_basis: 'Forecast finishes fall on Fridays. The roadmap counts weeks from the last Friday on or before the planned finish or deadline. Finishing on Friday after a Thursday deadline is one calendar day late and one week late on the roadmap.',
    } : {}),
    ...(!r.readsPersons ? { access: REPORTS_REQUIRED } : {}),
    summary: result.summary,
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
