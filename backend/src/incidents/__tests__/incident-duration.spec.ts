import * as assert from 'node:assert/strict';
import { assertLocaleLabels } from '../../common/report-export/__tests__/locale-labels';
import { INCIDENT_DURATION_WORDS, incidentDurationText } from '../incident-duration';

const DETECTED = '2026-03-10T08:00:00.000Z';

/** [case, detection, resolution, text in en, fr, de, es] */
const CASES: Array<[string, string, string | null, string, string, string, string]> = [
  ['45 minutes', DETECTED, '2026-03-10T08:45:00.000Z', '45m', '45 min', '45 Min.', '45 min'],
  ['2 h 35', DETECTED, '2026-03-10T10:35:00.000Z', '2h 35m', '2 h 35 min', '2 Std. 35 Min.', '2 h 35 min'],
  ['3 days 4 h, minutes left out', DETECTED, '2026-03-13T12:20:00.000Z', '3d 4h', '3 j 4 h', '3 T 4 Std.', '3 d 4 h'],
  ['exactly one hour', DETECTED, '2026-03-10T09:00:00.000Z', '1h 0m', '1 h 0 min', '1 Std. 0 Min.', '1 h 0 min'],
  ['exactly one day', DETECTED, '2026-03-11T08:00:00.000Z', '1d 0h', '1 j 0 h', '1 T 0 Std.', '1 d 0 h'],
  ['zero minute', DETECTED, '2026-03-10T08:00:59.000Z', '0m', '0 min', '0 Min.', '0 min'],
  // 08:00:50 to 08:45:10 is 44 min 20 s, and the screen shows 08:00 and 08:45.
  ['seconds do not shift the minute', '2026-03-10T08:00:50.000Z', '2026-03-10T08:45:10.000Z', '45m', '45 min', '45 Min.', '45 min'],
  ['same minute, seconds before the detection', '2026-03-10T08:00:50.000Z', '2026-03-10T08:00:10.000Z', '0m', '0 min', '0 Min.', '0 min'],
  ['resolved before the detection', DETECTED, '2026-03-10T07:59:00.000Z', '', '', '', ''],
  ['no resolution', DETECTED, null, '', '', '', ''],
];

for (const [name, from, to, en, fr, de, es] of CASES) {
  for (const [language, expected] of Object.entries({ en, fr, de, es }) as Array<['en' | 'fr' | 'de' | 'es', string]>) {
    assert.equal(incidentDurationText(from, to, language), expected, `${name} (${language})`);
    // The PDF reads the dates as Date, the export as text.
    assert.equal(incidentDurationText(new Date(from), to && new Date(to), language), expected, `${name} (${language}, dates)`);
  }
}

// The words are those of the screen, in the four languages.
assertLocaleLabels('it', {
  label: 'workspace.incident.metadata.duration',
  days: 'workspace.incident.duration.days',
  hours: 'workspace.incident.duration.hours',
  minutes: 'workspace.incident.duration.minutes',
}, INCIDENT_DURATION_WORDS);

console.log('incident-duration.spec: ok');
