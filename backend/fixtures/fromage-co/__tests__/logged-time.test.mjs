// The logged time of the sample portfolio, whatever the day of the load: working days only, the
// last six months, close to the availability of each person, and to the progress of each project.
//
//   node --test backend/fixtures/fromage-co/__tests__/logged-time.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../../../scripts/lib/fixture-csv.mjs';
import { loggedEntries, loggedWork, pastEntries, pastWork } from '../logged-time.mjs';
import { CONTRIBUTORS, PROJECT_TEAMS } from '../portfolio-story.mjs';
import { CAVE_PROJECT } from '../sample-story.mjs';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rows = (name) => parseCsv(readFileSync(path.join(DIR, name), 'utf8'));
const work = loggedWork((text) => text);

/** A load in January, in June and in December, and one on a first of January. */
const DAYS = ['2027-01-15', '2027-06-10', '2027-12-06', '2027-01-01'];
const HOLIDAYS = /-(01-01|05-01|05-08|07-14|08-15|11-01|11-11|12-25)$/;

const projects = new Map([
  ...[...rows('16-portfolio-projects.csv'), ...rows('16b-portfolio-projects-next.csv')].map((row) => [row.name, {
    lead: row.it_lead_email, it: Number(row.estimated_effort_it), business: Number(row.estimated_effort_business), progress: Number(row.execution_progress), status: row.status,
  }]),
  ['Cave Climate Digital Twin', {
    lead: 'marc.petit@fromage-co.example', it: CAVE_PROJECT.estimated_effort_it, business: CAVE_PROJECT.estimated_effort_business, progress: CAVE_PROJECT.execution_progress, status: 'in_progress',
  }],
]);

test('every entry is a day of work, in the last six months', () => {
  for (const today of DAYS) {
    const [year, month] = today.split('-').map(Number);
    const first = new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10);
    const taken = new Set();
    for (const { email, day, hours } of loggedEntries(work, today)) {
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      assert.ok(weekday > 0 && weekday < 6, `${today}: ${day} is a weekend`);
      assert.doesNotMatch(day, HOLIDAYS, today);
      assert.ok(day >= first && day < today, `${today}: ${day}`);
      assert.equal(hours, 8);
      assert.ok(!taken.has(`${email} ${day}`), `${today}: ${email} logs twice on ${day}`);
      taken.add(`${email} ${day}`);
    }
    assert.equal(taken.size, work.reduce((sum, row) => sum + row.days, 0), today);
  }
});

test('the months of each person are close to her availability', () => {
  for (const { email, availability } of CONTRIBUTORS) {
    const month = work.filter((row) => row.email === email).reduce((sum, row) => sum + row.days, 0) / 6;
    assert.ok(month >= availability * 0.7 && month <= availability, `${email}: ${month.toFixed(1)} days a month for ${availability}`);
  }
});

test('the days of each project follow its progress, and nobody goes over her part of it', () => {
  for (const [name, project] of projects) {
    const logged = work.filter((row) => row.project === name && row.category === 'it');
    if (project.status === 'planned' || project.status === 'waiting_list') assert.equal(logged.length, 0, `${name} has not started`);
    if (project.status === 'done' || !logged.length) continue;
    const total = logged.reduce((sum, row) => sum + row.days, 0);
    assert.ok(Math.abs((total / project.it) * 100 - project.progress) <= 5, `${name}: ${total} of ${project.it} days for ${project.progress} %`);
    const team = PROJECT_TEAMS[name].it;
    for (const email of new Set(logged.map((row) => row.email))) {
      assert.ok(team.includes(email), `${email} is not in the team of ${name}`);
      // The lead takes 10 % of the effort, the team shares the rest.
      const part = project.it * ((email === project.lead ? 0.1 : 0) + 0.9 / team.length);
      const days = logged.filter((row) => row.email === email).reduce((sum, row) => sum + row.days, 0);
      assert.ok(days <= part + 0.5, `${name}: ${email} logged ${days} days for ${part.toFixed(1)}`);
    }
  }
  const started = [...projects].filter(([, project]) => project.progress > 0 && project.progress < 100).map(([name]) => name);
  for (const name of started) assert.ok(work.some((row) => row.project === name), `${name} has no logged time`);
});

test('the two projects that ended in 2025 have their time inside their dates, close to the effort planned', () => {
  const entries = pastEntries(pastWork((text) => text), (day) => day);
  const dates = new Map(rows('16-portfolio-projects.csv').map((row) => [row.name, [row.actual_start, row.actual_end]]));
  const days = {};
  for (const { project, email, category, day, hours } of entries) {
    const [start, end] = dates.get(project);
    assert.ok(day >= start && day <= end, `${project}: ${day}`);
    assert.equal(new Date(`${day}T00:00:00Z`).getUTCDay(), 5, `${day} is a Friday`);
    assert.ok(PROJECT_TEAMS[project][category].includes(email), `${email} is not in the team of ${project}`);
    const key = `${project} ${category}`;
    days[key] = (days[key] ?? 0) + hours / 8;
  }
  assert.equal(new Set(entries.map(({ email, project, day }) => `${email} ${project} ${day}`)).size, entries.length, 'one entry a week');
  // Planned: 90 and 30 days, then 45 and 20.
  assert.deepEqual(days, {
    'Legacy CRM Decommission it': 100,
    'Legacy CRM Decommission business': 30,
    'Connected cheese maturation monitoring it': 45,
    'Connected cheese maturation monitoring business': 20,
  });
});
