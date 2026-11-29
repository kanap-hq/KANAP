import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { providerValidationSentenceCode } from '../../../../frontend/src/lib/audit/auditLogLabels';
import {
  BUILTIN_NOT_ACCEPTED_MESSAGE,
  BUILTIN_NOT_CONFIGURED_MESSAGE,
  NO_MODEL_AVAILABLE_MESSAGE,
} from '../ai-model-resolver.service';
import { PROVIDER_VALIDATION_MESSAGES } from '../providers/provider-validation';

// The audit history names the causes of an incomplete provider that older rows stored as the
// server's English sentences: each sentence the server writes must be known to the screen with its
// code, and each code must have its text there.

function testEverySentenceOfTheServerHasItsCodeOnTheScreen() {
  const sentences: Array<[string, string]> = [
    [NO_MODEL_AVAILABLE_MESSAGE, 'no_model_available'],
    [BUILTIN_NOT_CONFIGURED_MESSAGE, 'builtin_not_configured'],
    [BUILTIN_NOT_ACCEPTED_MESSAGE, 'builtin_not_accepted'],
    ...(Object.entries(PROVIDER_VALIDATION_MESSAGES) as Array<[string, string]>).map(([code, message]): [string, string] => [message, code]),
  ];
  const screen = JSON.parse(fs.readFileSync(backendPath('..', 'frontend', 'src', 'locales', 'en', 'admin.json'), 'utf8'));
  const texts = screen.aiAdmin.provider.validationCodes as Record<string, string>;
  for (const [sentence, code] of sentences) {
    assert.equal(providerValidationSentenceCode(sentence), code, sentence);
    assert.ok(texts[code], `aiAdmin.provider.validationCodes.${code} has an English text`);
  }
  assert.equal(providerValidationSentenceCode('The gateway refused the model.'), null);
}

testEverySentenceOfTheServerHasItsCodeOnTheScreen();
console.log('provider-validation-sentences.spec: ok');
