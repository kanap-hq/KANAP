import * as assert from 'node:assert/strict';
import { withSentAt } from '../ai-message-date.util';

const sent = '2026-12-27T23:30:12.345Z';
// The day is the person's: already Monday in Paris, still Sunday in New York.
assert.equal(withSentAt('Bonjour', sent, 'Europe/Paris'), '[Monday 2026-12-28T00:30+01:00] Bonjour');
assert.equal(withSentAt('Hello', new Date(sent), 'America/New_York'), '[Sunday 2026-12-27T18:30-05:00] Hello');
assert.equal(withSentAt('Hello', sent, 'Mars/Olympus'), '[Sunday 2026-12-27T23:30+00:00] Hello', 'an unknown zone reads as UTC');
// The same stored message always reads the same.
assert.equal(withSentAt('Hello', sent, 'UTC'), withSentAt('Hello', new Date(sent), 'UTC'));
assert.equal(withSentAt('Hello', null, 'UTC'), 'Hello');
console.log('ai-message-date.util.spec: ok');
