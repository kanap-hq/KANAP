import * as assert from 'node:assert/strict';
import { formatTrialDate } from '../../email/trial-mails/trial-mail-templates';
import { formatDateOnly, formatDateTime } from '../../incidents/services/incident-report.service';
import { buildWeeklyReviewEmail, formatEmailDate, formatEmailDateTime } from '../../notifications/notification-templates';

/**
 * French writes the first day of a month as "1er" when the month is in words. Other days and other
 * languages keep what Intl writes.
 */

const FIRST = new Date(Date.UTC(2026, 8, 1, 10, 5));

function testLongDates() {
  assert.equal(formatEmailDate('2026-09-01', 'fr'), '1er septembre 2026');
  assert.equal(formatTrialDate('fr', FIRST), '1er septembre 2026');
  assert.equal(formatEmailDate('2026-09-02', 'fr'), '2 septembre 2026', 'the second day stays a number');
  assert.equal(formatEmailDate('2026-09-01', 'en'), '1 September 2026');
  assert.equal(formatEmailDate('2026-09-01', 'de'), '1. September 2026');
  assert.equal(formatEmailDate('2026-09-01', 'es'), '1 de septiembre de 2026');
  assert.equal(formatTrialDate('en', FIRST), '1 September 2026');
}

function testShortDates() {
  assert.equal(formatDateOnly('2026-09-01', 'fr'), '1er sept. 2026');
  assert.equal(formatDateOnly('2026-09-02', 'fr'), '2 sept. 2026');
  assert.equal(formatDateOnly('2026-09-01', 'en'), '1 Sept 2026');
}

function testDatesWithATime() {
  assert.equal(formatEmailDateTime(FIRST, 'fr'), '1er septembre 2026 à 10:05 UTC');
  assert.equal(formatEmailDateTime(FIRST, 'en'), '1 September 2026 at 10:05 UTC');
  assert.equal(formatDateTime(FIRST, 'fr', 'UTC'), '1er sept. 2026, 10:05 UTC');
  assert.equal(formatDateTime(FIRST, 'en', 'UTC'), '1 Sept 2026, 10:05 UTC');
}

function weekSubject(weekStart: string, weekEnd: string, locale: string): string {
  const email = buildWeeklyReviewEmail({
    firstName: 'Ada',
    weekStart,
    weekEnd,
    appUrl: 'https://acme.example.com',
    tasksClosed: [{ id: '11111111-1111-4111-8111-111111111111', itemNumber: 4, title: 'Renew the licence' }],
    projectsWithChanges: [],
    tasksClosedOnProjects: [],
    topTasks: [],
    topProjectsAsLead: [],
    topProjectsAsContributor: [],
    newRequests: [],
    locale,
  });
  assert.ok(email);
  return email.subject;
}

function testWeekRanges() {
  const has = (subject: string, range: string) => assert.ok(subject.includes(range), `"${subject}" should say "${range}"`);
  has(weekSubject('2026-11-01', '2026-11-07', 'fr'), 'du 1er au 7 novembre');
  has(weekSubject('2026-11-02', '2026-11-08', 'fr'), 'du 2 au 8 novembre');
  has(weekSubject('2026-10-26', '2026-11-01', 'fr'), 'du 26 octobre au 1er novembre');
  has(weekSubject('2026-11-01', '2026-11-07', 'en'), 'from 1 to 7 November');
  has(weekSubject('2026-11-01', '2026-11-07', 'de'), 'vom 1. bis 7. November');
  has(weekSubject('2026-11-01', '2026-11-07', 'es'), 'del 1 al 7 de noviembre');
}

testLongDates();
testShortDates();
testDatesWithATime();
testWeekRanges();
console.log('date words: OK');
