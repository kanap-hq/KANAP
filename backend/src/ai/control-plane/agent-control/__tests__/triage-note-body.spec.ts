import * as assert from 'node:assert/strict';
import { isKanapMarkedBody, triageNoteBody } from '../agent-control-timeline-synthesis.util';

/**
 * The internal note a sample triage proposes is read on the Approvals page: it is written in the
 * workspace's language, names the ticket, and names an alert only when the caller chose one.
 */

const base = {
  ticketId: 'FRO-2213',
  preparedAt: new Date('2026-11-11T09:00:00.000Z'),
};

function testTheNoteFollowsTheLanguageOfTheWorkspace() {
  const heads = { en: 'Ticket #FRO-2213', fr: 'Alerte : PRTG-42', de: 'Alarm: PRTG-42', es: 'Alerta: PRTG-42' };
  assert.match(triageNoteBody({ ...base, alertId: null, language: 'fr' }), /^Préparée le 11 novembre 2026/m);
  for (const [language, line] of Object.entries(heads)) {
    const body = triageNoteBody({ ...base, alertId: 'PRTG-42', language: language as keyof typeof heads });
    assert.ok(body.split('\n').includes(line), `${language}: ${body}`);
    assert.doesNotMatch(body, /mock|demo|Run:|Recommendation:/i);
    assert.equal(isKanapMarkedBody(body), true, `${language}: the note is recognised as the agent's own`);
  }
}

function testNoAlertLineWithoutAChosenAlert() {
  assert.doesNotMatch(triageNoteBody({ ...base, alertId: null, language: 'en' }), /^Alert:/m);
}

for (const test of [testTheNoteFollowsTheLanguageOfTheWorkspace, testNoAlertLineWithoutAChosenAlert]) {
  test();
  console.log(`ok - ${test.name}`);
}
