// The time the contributors logged on their projects, written by the runner (setup-tenant.mjs)
// through the API. LOGGED_WORK gives the days of each person on each project; they are spread over
// the working days from five months before the month of the load to the day before it, the months the
// capacity report reads. Every entry is one day of eight hours: no weekend, no public holiday, no
// day of leave. Notes go through the runner's `t`, so the translation generator reads them here
// (translations/fields.mjs, RUNNER_FILES).

import { CONTRIBUTORS } from './portfolio-story.mjs';

/**
 * The days logged on each project, by person: `{ project, task, email, category, days, until, notes }`.
 * `task`: the time is on that task of the project. `until`: the project ended when that part of the
 * months was over. The days of a project make its progress of its effort, and nobody goes over her
 * part of it, so the cost at completion stays the estimated one.
 */
export function loggedWork(t) {
  const work = [
    ['Fromage-as-a-Service', 'it', { amelie: 57, clara: 43, hugo: 43 }, [t('Subscription and checkout screens'), t('Payment and delivery services'), t('Beta feedback and corrections')]],
    ['Fromage-as-a-Service', 'business', { isabelle: 9 }, [t('Offer and prices of the cheese boxes'), t('Beta test with the cheese clubs')]],
    ['Zero Trust Fromage', 'it', { lucas: 26, pierre: 9, thomas: 10 }, [t('Segmentation rules on the firewalls'), t('Conditional access and MFA')]],
    ['Workday Global Rollout', 'it', { sophie: 32, jan: 30, luca: 30 }, [t('Dutch payroll configuration'), t('Italian payroll configuration'), t('Payroll parallel run')]],
    ['Workday Global Rollout', 'business', { maria: 10 }, [t('Workday payroll review')]],
    ['E-invoicing 2026', 'it', { sophie: 25, pierre: 32 }, [t('Connection of SAP to the approved platform'), t('Factur-X invoice tests'), t('Follow-up of rejected invoices')]],
    ['E-invoicing 2026', 'business', { maria: 6 }, [t('Supplier data corrections')]],
    ['Endpoint Compliance Automation', 'it', { lucas: 17, pierre: 11 }, [t('Automatic fixes for workstations'), t('Audit evidence reports')]],
    ['Customer 360 Data Contracts', 'it', { jan: 22, clara: 22, luca: 16 }, [t('Customer data model'), t('Contract tests between CRM and analytics')]],
    ['Supplier contract workspace', 'it', { isabelle: 18, maria: 15 }, [t('Contract renewal screens'), t('User tests with the buyers')]],
    ['Cave Climate Digital Twin', 'it', { marc: 34, jacques: 15, enora: 26 }, [t('Airflow and temperature model'), t('Comparison with the cave readings')]],
    ['Cave Climate Digital Twin', 'business', { jacques: 5, catherine: 17 }, [t('Workshop with the cave masters'), t('Quality checks on the test wheels')]],
    ['Shop Till Replacement', 'it', { hugo: 25, amelie: 11, marc: 8, clara: 8, lucas: 9, pierre: 5, thomas: 6 }, [t('Till software and price link'), t('Installation in the shops')], { until: 0.9 }],
    ['Shop Till Replacement', 'business', { isabelle: 4 }, [t('Training of the shop teams')], { until: 0.9 }],
    ['Cave Climate Digital Twin', 'it', { marc: 3 }, [t('Cleaning of the sensor history')], { task: 'Collect CaveGuard sensor history', until: 0.3 }],
    ['Cave Climate Digital Twin', 'it', { marc: 7 }, [t('Airflow model of the aging rooms')], { task: 'Model cave airflow and temperature' }],
    ['Cave Climate Digital Twin', 'business', { jacques: 1 }, [t('First calibration with the cave masters')], { task: 'Calibrate microbial activity with the cave masters' }],
  ];
  return work.flatMap(([project, category, people, notes, more]) => Object.entries(people).map(([name, days]) => ({
    ...more, project, category, days, notes, email: CONTRIBUTORS.find(({ email }) => email.startsWith(`${name}.`)).email,
  })));
}

/** The months the time covers: the month of the load and the five before it. */
const LOGGED_MONTHS = 6;
const HOURS_PER_DAY = 8;
const DAY_MS = 86_400_000;

/** Public holidays on a fixed date (MM-DD). */
const HOLIDAYS = new Set(['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25']);

const utc = (ymd) => Date.parse(`${ymd}T00:00:00.000Z`);
const iso = (time) => new Date(time).toISOString().slice(0, 10);

/**
 * Whether the contributor number `index` is on leave that day: everyone between Christmas and New
 * Year, then three weeks in summer, one in February and one in spring, in turns.
 */
function onLeave(ymd, index) {
  const day = ymd.slice(5);
  if (day >= '12-24') return true;
  return [['07-13', index % 4, 21], ['02-08', index % 3, 7], ['04-19', index % 3, 7]].some(([first, turn, length]) => {
    const start = utc(`${ymd.slice(0, 4)}-${first}`) + turn * 7 * DAY_MS;
    return utc(ymd) >= start && utc(ymd) < start + length * DAY_MS;
  });
}

/** The days the contributor number `index` works, from the first month covered to the eve of `today`. */
export function workedDays(today, index) {
  const [year, month] = today.split('-').map(Number);
  const days = [];
  for (let time = Date.UTC(year, month - LOGGED_MONTHS, 1); time < utc(today); time += DAY_MS) {
    const ymd = iso(time);
    const weekday = new Date(time).getUTCDay();
    if (weekday === 0 || weekday === 6 || HOLIDAYS.has(ymd.slice(5)) || onLeave(ymd, index)) continue;
    days.push(ymd);
  }
  return days;
}

/**
 * The time entries of the story for a load on `today`, oldest first:
 * `{ project, task, email, category, day, hours, notes }`. A person's days are spread evenly over
 * the days she works, and each day goes to the project that is the furthest behind its share.
 */
export function loggedEntries(work, today) {
  const entries = [];
  for (const [index, { email }] of CONTRIBUTORS.entries()) {
    const rows = work.filter((row) => row.email === email && row.days > 0).map((row) => ({ ...row, booked: 0 }));
    const total = rows.reduce((sum, row) => sum + row.days, 0);
    const days = workedDays(today, index);
    if (total > days.length) throw new Error(`${email} has ${total} days to log and works ${days.length} days before ${today}.`);
    for (let n = 0; n < total; n += 1) {
      const day = days[Math.floor(((n + 0.5) * days.length) / total)];
      const row = rows
        .filter((item) => item.booked < item.days)
        // A finished project takes its share of the days before its end, the others of them all.
        .sort((a, b) => (b.days * (n + 1)) / (total * (b.until ?? 1)) - b.booked - ((a.days * (n + 1)) / (total * (a.until ?? 1)) - a.booked))[0];
      const { project, task, category, notes } = row;
      entries.push({ project, task, email, category, day, hours: HOURS_PER_DAY, notes: notes[Math.floor((row.booked * notes.length) / row.days)] });
      row.booked += 1;
    }
  }
  return entries.sort((a, b) => a.day.localeCompare(b.day));
}

/** The projects written side by side: as many as the sockets of the HTTP client. */
const PARALLEL_PROJECTS = 4;

/**
 * Logs the time of the story for a load on `today`. The entries a person already has on a project
 * (or on the task the time is on) count as the first of hers: a re-run only adds what is missing.
 */
export async function ensureLoggedTime({ t, getAll, apiPost, warn, ok }, today) {
  const users = await getAll('/users?limit=1000');
  const projects = await getAll('/portfolio/projects?limit=1000&status=all');
  const routes = new Map();
  const missing = new Map();
  let logged = 0;
  for (const { project, task, email, category, day, hours, notes } of loggedEntries(loggedWork(t), today)) {
    const key = `${project} > ${task ?? ''}`;
    if (!routes.has(key)) {
      const id = projects.find((item) => item.name === t(project))?.id;
      const taskId = id && task ? (await getAll(`/portfolio/projects/${id}/tasks`)).find((item) => item.title === t(task))?.id : null;
      const found = id && (!task || taskId);
      if (!found) warn(`No time logged on '${task ?? project}': it was not found`);
      const route = `/portfolio/projects/${id}${task ? `/tasks/${taskId}` : ''}/time-entries`;
      routes.set(key, found ? { route, existing: await getAll(route) } : null);
    }
    const target = routes.get(key);
    const user_id = users.find((user) => user.email.toLowerCase() === email)?.id;
    if (!user_id) warn(`User '${email}' not found; no time logged`);
    if (!target || !user_id) continue;
    const already = target.existing.findIndex((entry) => entry.user_id === user_id && entry.category === category);
    if (already >= 0) {
      target.existing.splice(already, 1);
      continue;
    }
    if (!missing.has(project)) missing.set(project, []);
    missing.get(project).push([target.route, { user_id, hours, category, notes, logged_at: day }]);
    logged += 1;
  }
  // The largest part of the load. The entries of a project follow one another, since each one updates
  // its totals; the projects go side by side, the longest first.
  const queue = [...missing.values()].sort((a, b) => b.length - a.length);
  await Promise.all(Array.from({ length: PARALLEL_PROJECTS }, async () => {
    for (let entries = queue.shift(); entries; entries = queue.shift()) {
      for (const [route, entry] of entries) await apiPost(route, entry);
    }
  }));
  ok(`Logged time ensured (${logged} entries added)`);
}
