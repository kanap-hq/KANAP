import * as assert from 'node:assert/strict';
import { mock } from 'node:test';
import { Logger } from '@nestjs/common';
import { ScheduledNotificationsService } from '../scheduled-notifications.service';

/**
 * The weekly review leaves once a week, on the day and at the hour of the setting in the person's
 * time zone, also in the weeks when the clocks change (#2389). The hourly job runs on a fake clock
 * against a fake database: no row is read, no e-mail is sent. The expected hours come from `Intl`
 * alone, not from the date library of the service.
 */

Logger.overrideLogger(false);
process.env.APP_BASE_URL = 'https://acme.example.com';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TENANT = '55555555-5555-4555-8555-555555555555';
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const HOURS = [0, 1, 2, 3, 8, 23];

type Person = {
  user_id: string;
  tenant_id: string;
  email: string;
  timezone: string;
  weekly_review_day: number;
  weekly_review_hour: number;
  weekly_review_last_sent_at: Date | null;
  preferences_updated_at: Date | null;
};

function person(timezone: string, day: number, hour: number, state: Partial<Person> = {}): Person {
  return {
    user_id: `${timezone} day ${day} hour ${hour}`,
    tenant_id: TENANT,
    email: 'ada@example.com',
    timezone,
    weekly_review_day: day,
    weekly_review_hour: hour,
    weekly_review_last_sent_at: null,
    preferences_updated_at: null,
    ...state,
  };
}

const FORMATTERS = new Map<string, Intl.DateTimeFormat>();

/** What the clock on the person's wall shows at this instant: `2026-10-26 08:00`. */
function wallClock(at: number, timeZone: string): string {
  let formatter = FORMATTERS.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    FORMATTERS.set(timeZone, formatter);
  }
  return formatter.format(at).replace(', ', ' ');
}

/** The full hours of [from, to), one tick of the job each. */
function ticks(from: number, to: number): number[] {
  return Array.from({ length: (to - from) / HOUR }, (_, index) => from + index * HOUR);
}

/**
 * The expected sends: on each calendar day of the setting, the first tick at or after its hour.
 * An hour the clocks repeat counts once, an hour they skip gives the next one. A slot that passed
 * before the first tick is not expected.
 */
function expectedSends(ats: number[], timeZone: string, day: number, hour: number): string[] {
  const sends = new Map<string, string>();
  const [firstDate, firstTime] = wallClock(ats[0], timeZone).split(' ');
  const passedOnFirstDate = Number(firstTime.slice(0, 2)) > hour;
  for (const at of ats) {
    const [date, time] = wallClock(at, timeZone).split(' ');
    if (new Date(`${date}T00:00:00Z`).getUTCDay() !== day || Number(time.slice(0, 2)) < hour) continue;
    if (date === firstDate && passedOnFirstDate) continue;
    if (!sends.has(date)) sends.set(date, `${date} ${time}`);
  }
  return [...sends.values()];
}

function buildService(people: Person[]) {
  const sends = new Map<string, number[]>(people.map((row) => [row.user_id, []]));
  const query = async (sql: string, params: unknown[] = []) => {
    if (/set_config/.test(sql)) return [];
    if (/FROM tenants/.test(sql)) return [{ id: TENANT, slug: 'acme' }];
    if (/SET weekly_review_last_sent_at = now\(\)/.test(sql)) {
      people.find((row) => row.user_id === params[0])!.weekly_review_last_sent_at = new Date();
      return [];
    }
    if (/FROM users u/.test(sql)) {
      return people.map((row) => ({ ...row, emails_enabled: true, weekly_review_enabled: true, role_is_system: false }));
    }
    throw new Error(`unexpected query: ${sql}`);
  };
  const runner = {
    connect: async () => undefined,
    startTransaction: async () => undefined,
    commitTransaction: async () => undefined,
    rollbackTransaction: async () => undefined,
    release: async () => undefined,
    query,
    manager: { query },
  };
  const service = new ScheduledNotificationsService(
    { query, createQueryRunner: () => runner } as any,
    { send: async () => { throw new Error('no e-mail may leave this spec'); } } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  (service as any).sendWeeklyReviewForUser = async (user: Person) => {
    sends.get(user.user_id)!.push(Date.now());
    return 'sent';
  };
  return { service, sends };
}

/** Runs the hourly job at each tick and gives the local time of each person's sends. */
async function runJob(people: Person[], ats: number[]): Promise<Map<string, string[]>> {
  const { service, sends } = buildService(people);
  for (const at of ats) {
    mock.timers.setTime(at);
    const summary = await service.sendWeeklyReviews();
    assert.deepEqual(summary.errors, []);
    assert.equal(summary.totalUsers, people.length);
  }
  return new Map(people.map((row) => [row.user_id, sends.get(row.user_id)!.map((at) => wallClock(at, row.timezone))]));
}

/** Three weeks and a day around a date, every day and hour of the setting. */
async function testAround(timeZone: string, date: string, clocksChange: boolean) {
  const middle = Date.parse(`${date}T00:00:00Z`);
  const start = middle - 10 * DAY;
  const ats = ticks(start + HOUR, middle + 12 * DAY);
  const offsets = new Set(ats.map((at) => Date.parse(`${wallClock(at, timeZone).replace(' ', 'T')}Z`) - at));
  assert.equal(offsets.size, clocksChange ? 2 : 1, `${timeZone} around ${date}: the period holds the clock change`);

  const settings = DAYS.flatMap((day) => HOURS.map((hour) => ({ day, hour })));
  const served = { weekly_review_last_sent_at: new Date(start), preferences_updated_at: new Date(start - 90 * DAY) };
  const sent = await runJob(settings.map(({ day, hour }) => person(timeZone, day, hour, served)), ats);
  const failures: string[] = [];
  for (const { day, hour } of settings) {
    const actual = sent.get(person(timeZone, day, hour).user_id)!;
    const expected = expectedSends(ats, timeZone, day, hour);
    assert.ok(expected.length === 3 || expected.length === 4, 'one send a week over three weeks and a day');
    if (actual.join() !== expected.join()) {
      failures.push(`day ${day} hour ${hour}: sent ${actual.join(', ')}; expected ${expected.join(', ')}`);
    }
  }
  assert.deepEqual(failures, [], `${timeZone} around ${date}`);
}

async function testIssueCase() {
  const lastSent = new Date('2026-10-19T06:00:00Z');
  const ada = person('Europe/Paris', 1, 8, { weekly_review_last_sent_at: lastSent });
  const sent = await runJob([ada], ticks(Date.parse('2026-10-18T22:00:00Z'), Date.parse('2026-10-27T23:00:00Z')));
  // The ticks of 19 October before 8:00 come before the last send: they send nothing either.
  assert.deepEqual(sent.get(ada.user_id), ['2026-10-26 08:00']);
}

async function testSkippedAndRepeatedHours() {
  const spring = person('Europe/Paris', 0, 2, { weekly_review_last_sent_at: new Date('2027-03-21T01:00:00Z') });
  const springSends = await runJob([spring], ticks(Date.parse('2027-03-21T02:00:00Z'), Date.parse('2027-04-05T00:00:00Z')));
  assert.deepEqual(springSends.get(spring.user_id), ['2027-03-28 03:00', '2027-04-04 02:00'], 'the skipped hour leaves at the next one');

  const autumn = person('Europe/Paris', 0, 2, { weekly_review_last_sent_at: new Date('2026-10-18T00:00:00Z') });
  const autumnSends = await runJob([autumn], ticks(Date.parse('2026-10-18T01:00:00Z'), Date.parse('2026-11-02T00:00:00Z')));
  assert.deepEqual(autumnSends.get(autumn.user_id), ['2026-10-25 02:00', '2026-11-01 02:00'], 'the repeated hour sends once');
}

/** A person who never received a review and saves the setting after its slot waits for the next one. */
async function testSettingChangedAfterTheSlot() {
  for (const [label, changedAt, from, expected] of [
    ['an ordinary week', '2026-11-10T09:30:00Z', '2026-11-10T10:00:00Z', '2026-11-16 08:00'],
    ['seconds after the slot', '2026-11-09T07:00:30Z', '2026-11-09T08:00:00Z', '2026-11-16 08:00'],
    ['the week before the clocks change', '2026-10-19T06:30:00Z', '2026-10-19T07:00:00Z', '2026-10-26 08:00'],
    ['the day the clocks changed', '2026-10-26T07:30:00Z', '2026-10-26T08:00:00Z', '2026-11-02 08:00'],
  ]) {
    const ada = person('Europe/Paris', 1, 8, { preferences_updated_at: new Date(changedAt) });
    const start = Date.parse(from);
    const sent = await runJob([ada], ticks(start, start + 8 * DAY));
    assert.deepEqual(sent.get(ada.user_id), [expected], label);
  }
}

async function testNextDateOfTheTestEmail() {
  for (const [timeZone, day, hour, now, expected] of [
    ['Europe/Paris', 1, 8, '2026-10-20T10:00:00Z', 'Mon 2026-10-26 08:00'],
    ['Europe/Paris', 1, 8, '2026-10-25T00:30:00Z', 'Mon 2026-10-26 08:00'],
    ['Europe/Paris', 1, 8, '2026-10-26T06:30:00Z', 'Mon 2026-10-26 08:00'],
    ['Europe/Paris', 1, 8, '2026-10-26T07:30:00Z', 'Mon 2026-11-02 08:00'],
    ['Europe/Paris', 0, 8, '2026-10-25T06:30:00Z', 'Sun 2026-10-25 08:00'],
    ['Europe/Paris', 0, 8, '2027-03-28T06:30:00Z', 'Sun 2027-04-04 08:00'],
    ['America/New_York', 0, 8, '2026-11-01T12:30:00Z', 'Sun 2026-11-01 08:00'],
    ['Pacific/Auckland', 0, 8, '2026-09-26T20:30:00Z', 'Sun 2026-10-04 08:00'],
  ] as Array<[string, number, number, string, string]>) {
    mock.timers.setTime(Date.parse(now));
    const ada = person(timeZone, day, hour);
    const { service } = buildService([ada]);
    const result = await service.sendTestWeeklyReview(ada.user_id, TENANT);
    assert.equal(result.success, true, result.message);
    assert.ok(result.message.endsWith(`Next scheduled run: ${expected} (${timeZone}).`), `${now}: ${result.message}, expected ${expected}`);
  }
}

async function main() {
  mock.timers.enable({ apis: ['Date'] });
  const checks: Array<[string, () => Promise<void>]> = [
    ['Monday 8:00 in Paris: one send on 26 October 2026', testIssueCase],
    ['skipped and repeated hours', testSkippedAndRepeatedHours],
    ['Paris, autumn', () => testAround('Europe/Paris', '2026-10-25', true)],
    ['Paris, spring', () => testAround('Europe/Paris', '2027-03-28', true)],
    ['New York, autumn', () => testAround('America/New_York', '2026-11-01', true)],
    ['New York, spring', () => testAround('America/New_York', '2027-03-14', true)],
    ['Auckland, autumn', () => testAround('Pacific/Auckland', '2027-04-04', true)],
    ['Auckland, spring', () => testAround('Pacific/Auckland', '2026-09-27', true)],
    ['Tokyo, no clock change', () => testAround('Asia/Tokyo', '2026-10-25', false)],
    ['setting changed after the slot', testSettingChangedAfterTheSlot],
    ['next date of the test e-mail', testNextDateOfTheTestEmail],
  ];
  let failed = 0;
  for (const [label, check] of checks) {
    try {
      await check();
      console.log(`  weekly review schedule, ${label}: OK`);
    } catch (error) {
      failed += 1;
      console.error(`  weekly review schedule, ${label}: FAILED`, error);
    }
  }
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
