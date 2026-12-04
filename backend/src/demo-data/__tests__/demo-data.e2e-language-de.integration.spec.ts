// @database-spec
import 'reflect-metadata';
import { runSpecs } from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { checkLanguageNextToEnglish } from './demo-data-e2e-helpers';

// The sample data in German, next to the English set, end to end (checkLanguageNextToEnglish in
// demo-data-e2e-helpers.ts). One file per language, so that each runs on its own.

async function testGermanNextToEnglish() {
  await checkLanguageNextToEnglish('de');
}

runSpecs('demo-data.e2e-language-de.integration.spec', [testGermanNextToEnglish]).catch((err) => {
  console.error(err);
  process.exit(1);
});
