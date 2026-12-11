/**
 * Portfolio roadmap calculation, the core: parts, places, weekly capacity,
 * what holds a project back and mandatory deadlines (planning rules,
 * sections 4 to 7).
 *
 * Pure functions: no database, no clock (the day is an input). The input has
 * the shape of the reference engine the rules were proven with, so its cases
 * replay here: items in rank order, remaining days already shared per person,
 * capacities in days per week. Weeks are indexes from the Monday of the given
 * day (week 0, counted whole whatever the day). The result holds codes and
 * numbers only; the page and the assistant write the sentences.
 */

export type PlanningMode = 'collaborative' | 'independent';

export interface PlanningItem {
  id: string;
  /** Remaining IT days per person. */
  it: Record<string, number>;
  /** Remaining business days per person, counted when business effort is. */
  biz?: Record<string, number>;
  /** Default collaborative: one part for everyone. Independent: one part per person. */
  mode?: PlanningMode;
  /** Blocking projects. An id that is neither an item nor stalled holds nothing back. */
  after?: string[];
  /** YYYY-MM-DD: no part starts before this date's week. */
  notBefore?: string | null;
  /** YYYY-MM-DD: mandatory deadline. */
  deadline?: string | null;
  /**
   * YYYY-MM-DD, on opening only: the start in force of a project not started.
   * In the run returned it holds back like "not before": no place and no work
   * before this date's week. The parts served first are chosen at free starts,
   * as when proposing; a part still late with the starts in force joins them.
   */
  startInForce?: string | null;
  /** A side counted with remaining days and nobody: the other side is planned, the end is unknown. */
  unstaffed?: { side: 'it' | 'business'; days: number } | null;
}

export interface PlanningCoreOptions {
  /** Places are given back every Monday and handed out again in rank order. */
  allowPause: boolean;
  /** Blockers that will never finish although they are not items (on hold, not scheduled). */
  stalled?: string[];
}

/**
 * The end is unknown. no_availability, blocked, loop: not scheduled (an independent project
 * plans its other parts). unstaffed_side: a side counted has days and nobody, the other side is
 * planned. beyond_horizon: work left at the horizon, or a start after it.
 */
export type UnscheduledCode = 'no_availability' | 'blocked' | 'loop' | 'unstaffed_side' | 'beyond_horizon';

export interface UnscheduledReason {
  code: UnscheduledCode;
  /** no_availability: the persons without availability. */
  persons?: string[];
  /** blocked or loop: the blockers that never finish. */
  blockers?: string[];
  /** unstaffed_side: the side without anyone and its days not planned. */
  side?: 'it' | 'business';
  days?: number;
}

export interface PlaceHolder {
  projectId: string;
  personId: string;
  weeks: number;
}

export interface PlanningPartResult {
  persons: string[];
  /** First week the part holds a place, whether it works or not. */
  startWeek: number | null;
  /** Last week of work; null while days remain (a part that cannot be scheduled, or beyond the horizon). */
  endWeek: number | null;
  /** Weeks the part could start but waited for a place, before it started. */
  waitWeeks: number;
  /** Weeks the part was interrupted after it started. */
  pausedWeeks: number;
  /** What held its places while it waited before starting. */
  waitHolders: PlaceHolder[];
  /** What held its places while it was interrupted. */
  pauseHolders: PlaceHolder[];
}

export interface PlanningProjectResult {
  /**
   * First week the project holds a place, whether it works or not: the start
   * validation writes, so that its "not before" on reopening gives the same places.
   */
  startWeek: number | null;
  endWeek: number | null;
  /** End unknown while some parts finished: the last week of those parts. */
  partialEndWeek: number | null;
  reason: UnscheduledReason | null;
  parts: PlanningPartResult[];
  /** The persons who hold the date (several when independent parts finish together). */
  heldBy: string[];
  servedFirst: boolean;
  /** Last week whose Friday is not after the deadline. */
  deadlineWeek: number | null;
  /** endWeek - deadlineWeek: above 0, missed by that many weeks. */
  deadlineGapWeeks: number | null;
  /** The deadline cannot hold even when served alone: every person with days after it, most days first; empty otherwise. */
  missing: Array<{ personId: string; days: number }>;
  /** The deadline holds alone yet is missed: the deadlines served before it on its persons. */
  lateBecause: string[];
}

export interface PlanningCoreResult {
  projects: Record<string, PlanningProjectResult>;
  /** Weeks computed, up to the last one with work (weeks - 1); never more than the horizon. */
  weeks: number;
  /** load[week][personId][projectId] = days. */
  load: Array<Record<string, Record<string, number>>>;
  /** idle[week][personId] = capacity left free while one of the person's parts, free to start, had no place. */
  idle: Array<Record<string, number>>;
  idleTotal: number;
  /** Most projects one person worked on in a week. */
  maxFront: number;
}

const EPS = 1e-6;
/** Ten years: work not done by then has an unknown end. */
export const PLANNING_HORIZON_WEEKS = 520;
/** Projects led at once per person: 1, 2 or 3; any other value counts as the default. */
const DEFAULT_MAX_PARALLEL = 2;
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

// ---------------------------------------------------------------------------
// Dates (UTC, YYYY-MM-DD)

function ymdToMs(ymd: string): number {
  return Date.parse(`${ymd}T00:00:00Z`);
}

function msToYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Day of the week, Monday = 0 ... Sunday = 6. */
function dayOfWeek(ymd: string): number {
  return (new Date(ymdToMs(ymd)).getUTCDay() + 6) % 7;
}

export function mondayOf(ymd: string): string {
  return msToYmd(ymdToMs(ymd) - dayOfWeek(ymd) * DAY_MS);
}

/** Index of a date's week, from the week of `today` (week 0). */
export function weekIndex(ymd: string, today: string): number {
  return Math.round((ymdToMs(mondayOf(ymd)) - ymdToMs(mondayOf(today))) / WEEK_MS);
}

/** Last week whose Friday is not after the date: its own week from Friday to Sunday, the week before otherwise. */
export function lastWeekBy(ymd: string, today: string): number {
  return weekIndex(ymd, today) - (dayOfWeek(ymd) <= 3 ? 1 : 0);
}

export function weekMonday(week: number, today: string): string {
  return msToYmd(ymdToMs(mondayOf(today)) + week * WEEK_MS);
}

export function weekFriday(week: number, today: string): string {
  return msToYmd(ymdToMs(mondayOf(today)) + week * WEEK_MS + 4 * DAY_MS);
}

// ---------------------------------------------------------------------------
// Parts

interface Unit {
  key: string;
  id: string;
  rank: number;
  solo: boolean;
  ws: string[];
  frac: number[];
  tot: number;
  zero: string[];
  blocked: boolean;
}

interface Units {
  units: Unit[];
  unitsOf: Record<string, Unit[]>;
  byKey: Record<string, Unit>;
  unscheduled: Record<string, UnscheduledReason>;
}

function sharesOf(item: PlanningItem, countBusiness: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (m: Record<string, number>) => {
    for (const w of Object.keys(m)) if (m[w] > EPS) out[w] = (out[w] || 0) + m[w];
  };
  add(item.it || {});
  if (countBusiness) add(item.biz || {});
  return out;
}

/** One part for a collaborative project, one per person for an independent one; which never finish, and why. */
function buildUnits(items: PlanningItem[], countBusiness: boolean, capacity: Record<string, number>, stalled: Set<string>): Units {
  const units: Unit[] = [];
  const unitsOf: Record<string, Unit[]> = {};
  const byKey: Record<string, Unit> = {};
  const capOf = (w: string) => capacity[w] ?? 0;
  items.forEach((item, rank) => {
    const sh = sharesOf(item, countBusiness);
    const solo = item.mode === 'independent';
    unitsOf[item.id] = [];
    const ws = Object.keys(sh);
    if (!ws.length) return;
    for (const p of solo ? ws.map((w) => [w]) : [ws]) {
      const t = p.reduce((a, w) => a + sh[w], 0);
      const u: Unit = {
        key: solo ? `${item.id}@${p[0]}` : item.id,
        id: item.id,
        rank,
        solo,
        ws: p,
        frac: p.map((w) => sh[w] / t),
        tot: t,
        zero: p.filter((w) => capOf(w) <= EPS),
        blocked: false,
      };
      units.push(u);
      unitsOf[item.id].push(u);
      byKey[u.key] = u;
    }
  });

  // A project finishes some day when all its persons have availability
  // (collaborative) or every part does (independent), every side counted has
  // someone, and all its blockers finish. Fixed point: a loop never finishes. A project without work in
  // scope finishes at once and holds nothing back.
  const byId: Record<string, PlanningItem> = {};
  items.forEach((i) => (byId[i.id] = i));
  const zeroOf: Record<string, string[]> = {};
  items.forEach((i) => (zeroOf[i.id] = [...new Set(unitsOf[i.id].flatMap((u) => u.zero))]));
  const blockersOf = (id: string) => (byId[id].after || []).filter((b) => byId[b] || stalled.has(b));
  const ends: Record<string, boolean> = {};
  let changed = true;
  while (changed) {
    changed = false;
    for (const it of items) {
      if (ends[it.id]) continue;
      const free = unitsOf[it.id].length === 0 || (!zeroOf[it.id].length && !it.unstaffed && blockersOf(it.id).every((b) => ends[b]));
      if (free) {
        ends[it.id] = true;
        changed = true;
      }
    }
  }
  const inLoop = (id: string) => {
    const seen = new Set<string>();
    const st = [...blockersOf(id)];
    while (st.length) {
      const b = st.pop() as string;
      if (b === id) return true;
      if (seen.has(b) || !byId[b]) continue;
      seen.add(b);
      st.push(...blockersOf(b));
    }
    return false;
  };
  const unscheduled: Record<string, UnscheduledReason> = {};
  const depOk: Record<string, boolean> = {};
  for (const it of items) {
    if (!unitsOf[it.id].length) {
      depOk[it.id] = true;
      continue;
    }
    const bad = blockersOf(it.id).filter((b) => !ends[b]);
    depOk[it.id] = bad.length === 0;
    if (zeroOf[it.id].length) {
      unscheduled[it.id] = { code: 'no_availability', persons: zeroOf[it.id], ...(bad.length ? { blockers: bad } : {}) };
    } else if (bad.length) {
      unscheduled[it.id] = { code: inLoop(it.id) ? 'loop' : 'blocked', blockers: bad };
    } else if (it.unstaffed) {
      unscheduled[it.id] = { code: 'unstaffed_side', side: it.unstaffed.side, days: it.unstaffed.days };
    }
  }
  for (const u of units) u.blocked = u.zero.length > 0 || !depOk[u.id];
  return { units, unitsOf, byKey, unscheduled };
}

// ---------------------------------------------------------------------------
// One run: the weeks, with a given list of parts served first.

interface Waiting {
  weeks: number;
  paused: number;
  before: Map<string, PlaceHolder>;
  during: Map<string, PlaceHolder>;
}

interface Run {
  start: Record<string, number>;
  end: Record<string, number>;
  partStart: Record<string, number>;
  partEnd: Record<string, number>;
  unitEnd: Record<string, number>;
  restU: Record<string, number>;
  wait: Record<string, Waiting>;
  /** pace[part][personId] = weeks the person set the part's pace (each person on a tie). */
  pace: Record<string, Record<string, number>>;
  load: Array<Record<string, Record<string, number>>>;
  idle: Array<Record<string, number>>;
  idleTotal: number;
  maxFront: number;
  weeks: number;
}

function runWeeks(
  items: PlanningItem[],
  k: number,
  capacity: Record<string, number>,
  U: Units,
  prio: string[],
  today: string,
  allowPause: boolean,
  withStartsInForce: boolean,
): Run {
  const { units, unitsOf, byKey } = U;
  const byId: Record<string, PlanningItem> = {};
  items.forEach((i) => (byId[i.id] = i));
  const capOf = (w: string) => capacity[w] ?? 0;
  const persons = [...new Set([...Object.keys(capacity), ...units.flatMap((u) => u.ws)])];
  const prioSet = new Set(prio);
  const order = [...prio.filter((x) => byKey[x]), ...units.map((u) => u.key).filter((x) => !prioSet.has(x))];
  const pos: Record<string, number> = {};
  order.forEach((x, i) => (pos[x] = i));
  const restU: Record<string, number> = {};
  units.forEach((u) => (restU[u.key] = u.tot));
  // "Not before" and, on opening, the start in force of a project not started: no place, no work before.
  const nb: Record<string, number> = {};
  const weekOf = (ymd?: string | null) => (ymd ? weekIndex(ymd, today) : 0);
  items.forEach((i) => (nb[i.id] = Math.max(weekOf(i.notBefore), withStartsInForce ? weekOf(i.startInForce) : 0)));
  const slots: Record<string, string[]> = {};
  persons.forEach((w) => (slots[w] = []));
  const start: Record<string, number> = {};
  const end: Record<string, number> = {};
  const partStart: Record<string, number> = {};
  const partEnd: Record<string, number> = {};
  const doneWeek: Record<string, number> = {};
  const wait: Record<string, Waiting> = {};
  const pace: Record<string, Record<string, number>> = {};
  const load: Array<Record<string, Record<string, number>>> = [];
  const idle: Array<Record<string, number>> = [];
  let idleTotal = 0;
  let maxFront = 0;
  // A project without parts is done before week 0: it holds nothing back.
  for (const id of Object.keys(unitsOf)) if (!unitsOf[id].length) doneWeek[id] = -1;
  const projDone = (id: string) => unitsOf[id].length > 0 && unitsOf[id].every((u) => restU[u.key] <= EPS);
  const eligible = (u: Unit, wk: number) =>
    !u.blocked && wk >= nb[u.id] && (byId[u.id].after || []).every((b) => !byId[b] || (doneWeek[b] != null && doneWeek[b] < wk));
  let live = units.filter((u) => !u.blocked && restU[u.key] > EPS).length;

  let wk = 0;
  for (; live > 0 && wk < PLANNING_HORIZON_WEEKS; wk++) {
    const used: Record<string, number> = {};
    const burn: Record<string, number> = {};
    const pacer: Record<string, string[]> = {};
    const waiting = new Set<string>();
    persons.forEach((w) => (used[w] = 0));
    if (allowPause) persons.forEach((w) => (slots[w] = []));
    else persons.forEach((w) => (slots[w] = slots[w].filter((x) => restU[x] > EPS)));
    for (const x of order) {
      const u = byKey[x];
      if (restU[x] <= EPS) continue;
      if (u.ws.every((w) => slots[w].includes(x))) continue;
      if (!eligible(u, wk)) continue;
      if (u.ws.every((w) => slots[w].length < k)) {
        u.ws.forEach((w) => slots[w].push(x));
        continue;
      }
      u.ws.forEach((w) => waiting.add(w));
      const a = (wait[x] = wait[x] || { weeks: 0, paused: 0, before: new Map(), during: new Map() });
      const started = partStart[x] != null;
      a.weeks++;
      if (started) a.paused++;
      const holders = started ? a.during : a.before;
      for (const w of u.ws) {
        if (slots[w].length < k) continue;
        for (const y of slots[w]) {
          const hk = `${byKey[y].id}\u0000${w}`;
          const h = holders.get(hk) || { projectId: byKey[y].id, personId: w, weeks: 0 };
          h.weeks++;
          holders.set(hk, h);
        }
      }
    }
    const act = order.filter((x) => restU[x] > EPS && byKey[x].ws.every((w) => slots[w].includes(x)));
    // A project, and a part, starts the first week it holds a place, whether it works or not.
    for (const x of act) {
      if (start[byKey[x].id] == null) start[byKey[x].id] = wk;
      if (partStart[x] == null) partStart[x] = wk;
    }
    const give = (x: string, b: number) => {
      if (b > 1e-9) {
        burn[x] = (burn[x] || 0) + b;
        const u = byKey[x];
        for (let i = 0; i < u.ws.length; i++) used[u.ws[i]] += b * u.frac[i];
      }
    };
    // The smallest advance its persons allow, and the persons who set it (all of them on a tie).
    const tightest = (x: string, avail: (w: string) => number): number => {
      const u = byKey[x];
      const v = u.ws.map((w, i) => avail(w) / u.frac[i]);
      const best = Math.min(...v);
      if (pacer[x] == null) pacer[x] = u.ws.filter((_, i) => v[i] - best <= 1e-9 * Math.max(1, Math.abs(best)));
      return best;
    };
    const room = (x: string) => {
      const u = byKey[x];
      return Math.min(...u.ws.map((w, i) => (capOf(w) - used[w]) / u.frac[i]));
    };
    // 1. Parts served first take all they can, without sharing.
    for (const x of act) if (prioSet.has(x)) give(x, Math.min(restU[x], tightest(x, (w) => capOf(w) - used[w])));
    // 2-3. Each person's remaining capacity is sliced between her parts by rank (k..1), at the pace of the tightest person.
    const left: Record<string, number> = {};
    persons.forEach((w) => (left[w] = capOf(w) - used[w]));
    const inStage = new Set(act);
    for (const x of act) {
      if (prioSet.has(x)) continue;
      const slice = (w: string) => {
        const list = slots[w].filter((y) => inStage.has(y) && !prioSet.has(y) && restU[y] > EPS).sort((a, b) => pos[a] - pos[b]);
        const m = list.length;
        const i = list.indexOf(x);
        return (left[w] * (m - i)) / ((m * (m + 1)) / 2);
      };
      give(x, Math.min(restU[x], tightest(x, slice)));
    }
    // 4. What a part left unused goes back to its persons; parts take it in rank order.
    for (const x of act) give(x, Math.min(restU[x] - (burn[x] || 0), room(x)));
    // 5. Crumb: a part left with less than a tenth of a day is finished this week (a tenth up to rounding is not less).
    for (const x of act) {
      if ((burn[x] || 0) > EPS) {
        const r0 = restU[x] - burn[x];
        if (r0 > EPS && r0 < 0.1 - 1e-9) give(x, r0);
      }
    }
    const row: Record<string, Record<string, number>> = {};
    const front: Record<string, Set<string>> = {};
    for (const x of order) {
      if (!((burn[x] || 0) > EPS)) continue;
      const u = byKey[x];
      restU[x] -= burn[x];
      if (restU[x] <= EPS && !u.blocked) live--;
      partEnd[x] = wk;
      const p = (pace[x] = pace[x] || {});
      for (const w of pacer[x] ?? []) p[w] = (p[w] || 0) + 1;
      for (let i = 0; i < u.ws.length; i++) {
        const w = u.ws[i];
        const r = (row[w] = row[w] || {});
        r[u.id] = (r[u.id] || 0) + burn[x] * u.frac[i];
        (front[w] = front[w] || new Set()).add(u.id);
      }
    }
    for (const id of Object.keys(unitsOf)) {
      if (doneWeek[id] == null && projDone(id) && start[id] != null) {
        doneWeek[id] = wk;
        end[id] = wk;
      }
    }
    for (const w of Object.keys(front)) maxFront = Math.max(maxFront, front[w].size);
    load.push(row);
    const free: Record<string, number> = {};
    for (const w of waiting) {
      const f = Math.max(0, capOf(w) - used[w]);
      if (f > EPS) free[w] = f;
    }
    idle.push(free);
  }
  // No empty week after the last week of work (a "not before" beyond the horizon, work too slow to show).
  while (wk > 0 && !Object.keys(load[wk - 1]).length) wk--;
  load.length = wk;
  idle.length = wk;
  for (const row of idle) for (const f of Object.values(row)) idleTotal += f;
  const unitEnd: Record<string, number> = {};
  units.forEach((u) => {
    if (partEnd[u.key] != null && restU[u.key] <= EPS) unitEnd[u.key] = partEnd[u.key];
  });
  return { start, end, partStart, partEnd, unitEnd, restU, wait, pace, load, idle, idleTotal, maxFront, weeks: wk };
}

// ---------------------------------------------------------------------------
// The plan: rank order, then the parts that miss their deadline served first.

export function planPortfolio(
  items: PlanningItem[],
  k: number,
  countBusiness: boolean,
  capacity: Record<string, number>,
  today: string,
  options: PlanningCoreOptions,
): PlanningCoreResult {
  if (!(Number.isInteger(k) && k >= 1 && k <= 3)) k = DEFAULT_MAX_PARALLEL;
  const byId: Record<string, PlanningItem> = {};
  items.forEach((i) => (byId[i.id] = i));
  const U = buildUnits(items, countBusiness, capacity, new Set(options.stalled || []));
  const dl: Record<string, number> = {};
  items.forEach((i) => {
    if (i.deadline) dl[i.id] = lastWeekBy(i.deadline, today);
  });
  const idOf = (x: string) => U.byKey[x].id;
  const run = (prio: string[], withStartsInForce: boolean) =>
    runWeeks(items, k, capacity, U, prio, today, options.allowPause, withStartsInForce);
  const dUnits = U.units.filter((u) => byId[u.id].deadline && !u.blocked).map((u) => u.key);
  const hold: Record<string, boolean> = {};
  const missingU: Record<string, Array<{ personId: string; days: number }>> = {};
  // A part not finished at the horizon is late too.
  const late = (res: Run, x: string) => !lane.includes(x) && (res.unitEnd[x] ?? Infinity) > dl[idOf(x)];
  // Does it hold when served alone, first? If not, who misses most days after the deadline.
  const judge = (x: string, withStartsInForce: boolean) => {
    const alone = run([x], withStartsInForce);
    const id = idOf(x);
    hold[x] = alone.unitEnd[x] != null && alone.unitEnd[x] <= dl[id];
    if (hold[x]) return;
    const by: Record<string, number> = {};
    const ws = U.byKey[x].ws;
    alone.load.forEach((row, wk) => {
      if (wk <= dl[id]) return;
      for (const w of ws) if (row[w]?.[id]) by[w] = (by[w] || 0) + row[w][id];
    });
    // Days still left at the horizon fall after the deadline too.
    if (alone.restU[x] > EPS) U.byKey[x].ws.forEach((w, i) => (by[w] = (by[w] || 0) + alone.restU[x] * U.byKey[x].frac[i]));
    missingU[x] = Object.keys(by)
      .filter((w) => by[w] > EPS)
      .map((w) => ({ personId: w, days: by[w] }));
  };
  const byDateThenRank = (x: string, y: string) => {
    const dx = byId[idOf(x)].deadline as string;
    const dy = byId[idOf(y)].deadline as string;
    if (dx !== dy) return dx < dy ? -1 : 1;
    return U.byKey[x].rank - U.byKey[y].rank;
  };

  // 1. The parts served first and their order, at free starts (proposing, or the first run of an opening).
  let lane: string[] = [];
  let r = run(lane, false);
  for (let guard = 0; guard < dUnits.length; guard++) {
    const add = dUnits.filter((x) => late(r, x));
    if (!add.length) break;
    for (const x of add) judge(x, false);
    // A deadline that can hold goes before one that cannot; then the nearest date; then the rank.
    lane = [...lane, ...add].sort((x, y) => (hold[x] !== hold[y] ? (hold[x] ? -1 : 1) : byDateThenRank(x, y)));
    r = run(lane, false);
  }
  // 2. On opening, the run returned keeps the starts in force with that choice; 3. a part that
  // still misses its deadline joins the parts served first, after them, until none does.
  if (items.some((i) => i.startInForce)) {
    r = run(lane, true);
    for (let guard = 0; guard < dUnits.length; guard++) {
      const add = dUnits.filter((x) => late(r, x));
      if (!add.length) break;
      for (const x of add) judge(x, true);
      lane = [...lane, ...add.sort(byDateThenRank)];
      r = run(lane, true);
    }
  }

  const laneSet = new Set(lane);
  const persons = Object.keys(capacity);
  const nameRank = (w: string) => {
    const i = persons.indexOf(w);
    return i < 0 ? persons.length : i;
  };
  // A person's remaining days in scope, over her capacity: how loaded she is.
  const remaining: Record<string, number> = {};
  for (const item of items) for (const [w, d] of Object.entries(sharesOf(item, countBusiness))) remaining[w] = (remaining[w] || 0) + d;
  const loadRatio = (w: string) => (capacity[w] > EPS ? remaining[w] / capacity[w] : Infinity);
  const projects: Record<string, PlanningProjectResult> = {};
  for (const item of items) {
    const id = item.id;
    const units = U.unitsOf[id];
    const parts: PlanningPartResult[] = units.map((u) => {
      const a = r.wait[u.key];
      const list = (m?: Map<string, PlaceHolder>) => (m ? [...m.values()] : []);
      return {
        persons: [...u.ws],
        startWeek: r.partStart[u.key] ?? null,
        endWeek: r.unitEnd[u.key] ?? null,
        waitWeeks: a ? a.weeks - a.paused : 0,
        pausedWeeks: a ? a.paused : 0,
        waitHolders: list(a?.before),
        pauseHolders: list(a?.during),
      };
    });
    const endWeek = item.unstaffed ? null : (r.end[id] ?? null);
    const startWeek = r.start[id] ?? null;
    let partialEndWeek: number | null = null;
    const finished = units.filter((u) => r.unitEnd[u.key] != null).map((u) => r.unitEnd[u.key]);
    if (endWeek == null && finished.length) partialEndWeek = Math.max(...finished);
    const beyondHorizon = units.some((u) => !u.blocked && r.restU[u.key] > EPS);
    // Who holds the date: the persons whose part finishes last (independent), or the person
    // who set the pace most weeks (collaborative; a tied week counts for each tied person);
    // on equal weeks, the most loaded against her capacity, then the name order.
    let heldBy: string[] = [];
    if (endWeek != null) {
      if (item.mode === 'independent') {
        heldBy = units.filter((u) => r.partEnd[u.key] === endWeek).map((u) => u.ws[0]);
      } else {
        const counts = r.pace[units[0].key] || {};
        const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || loadRatio(b) - loadRatio(a) || nameRank(a) - nameRank(b))[0];
        if (best) heldBy = [best];
      }
    }
    const deadlineWeek = item.deadline ? dl[id] : null;
    const missing = units
      .flatMap((u) => missingU[u.key] ?? [])
      .sort((a, b) => b.days - a.days || nameRank(a.personId) - nameRank(b.personId));
    const deadlineGapWeeks = deadlineWeek != null && endWeek != null ? endWeek - deadlineWeek : null;
    // A deadline that holds alone yet is missed names the deadlines served before it on its persons.
    const lateBecause: string[] = [];
    if (deadlineGapWeeks != null && deadlineGapWeeks > 0 && !missing.length) {
      const mine = new Set(units.flatMap((u) => u.ws));
      for (const x of lane) {
        if (idOf(x) === id) break;
        if (U.byKey[x].ws.some((w) => mine.has(w)) && !lateBecause.includes(idOf(x))) lateBecause.push(idOf(x));
      }
    }
    projects[id] = {
      startWeek,
      endWeek,
      partialEndWeek,
      reason: U.unscheduled[id] ?? (beyondHorizon ? { code: 'beyond_horizon' } : null),
      parts,
      heldBy,
      servedFirst: units.some((u) => laneSet.has(u.key)),
      deadlineWeek,
      deadlineGapWeeks,
      missing,
      lateBecause,
    };
  }
  return { projects, weeks: r.weeks, load: r.load, idle: r.idle, idleTotal: r.idleTotal, maxFront: r.maxFront };
}
