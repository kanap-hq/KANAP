import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { SOFTWARE_CARD_TEXTS, softwareCardText } from '../ai-software-type-texts';

/** The approval card and the window say the same change in the same words. */
for (const language of ['en', 'fr', 'de', 'es'] as const) {
  const screen = JSON.parse(readFileSync(backendPath('..', 'frontend', 'src', 'locales', language, 'it.json'), 'utf8'));
  for (const [section, texts] of Object.entries(SOFTWARE_CARD_TEXTS[language])) {
    for (const [key, value] of Object.entries(texts)) {
      assert.deepEqual(value, screen[section][key], `${language} ${section}.${key}`);
    }
  }
}

assert.equal(softwareCardText('en', 'softwareType.kept.versions', { count: 1 }), '1 version');
assert.equal(softwareCardText('fr', 'softwareType.kept.servers', { count: 0 }), '0 serveur');
assert.equal(softwareCardText('en', 'softwareType.refusals.declared_by', { count: 2 }), '2 applications declare it: remove these links first.');

console.log('ai-software-type-texts.spec: ok');
