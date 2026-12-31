import * as assert from 'node:assert/strict';
import { incidentCsvConfig } from '../../incidents/incident-csv.config';
import { offeredCatalogList, requireImportCatalogs, resolveOfferedCatalogCode } from '../catalog-resolve';

// An import lists the values it accepts as the screen shows them in the person's language: a shipped
// value by its translated name, a value the workspace renamed or added by its own name.

const itOpsSettings: any = {
  lifecycleStates: [
    { code: 'proposed', label: 'Proposed' },
    { code: 'active', label: 'In production' },
    { code: 'pilot', label: 'Pilot' },
    { code: 'retired', label: 'Retired', deprecated: true },
  ],
  incidentCategories: [{ code: 'security', label: 'Security' }, { code: 'badge', label: 'Badges' }],
};

function refusal(value: string, options: any[]) {
  try {
    resolveOfferedCatalogCode(value, options, { what: 'lifecycle', list: 'lifecycleStates' });
  } catch (error: any) {
    return error.getResponse().params;
  }
  throw new Error('expected a refusal');
}

async function run() {
  const french = await requireImportCatalogs({ itOpsSettings, language: 'fr' });
  const listed = 'proposed (Proposé), active (In production), pilot (Pilot)';
  assert.equal(offeredCatalogList(french.lifecycleStates), listed);
  assert.equal(refusal('Inconnu', french.lifecycleStates).allowed, listed);
  assert.equal(refusal('Retired', french.lifecycleStates).value, 'Retiré', 'a retired value is named the same way');
  const german = await requireImportCatalogs({ itOpsSettings, language: 'de' });
  assert.match(offeredCatalogList(german.lifecycleStates), /^proposed \(Vorgeschlagen\), active \(In production\)/);
  // Without a language (a call that is no person's), the catalog names, as before.
  assert.match(offeredCatalogList((await requireImportCatalogs({ itOpsSettings })).lifecycleStates), /^proposed \(Proposed\)/);

  const row: any = { rowNumber: 2, raw: { category: 'Inconnue' }, parsed: { title: 'Panne', category: 'Inconnue' }, errors: [], warnings: [], isInsert: true };
  await (incidentCsvConfig as any).afterValidate([row], { itOpsSettings, language: 'fr', params: { dryRun: true, operation: 'upsert' }, resolverCache: new Map(), manager: { query: async () => [] }, tenantId: 't', access: { isAdmin: true, permissions: {} } });
  assert.equal(row.errors.find((error: any) => error.column === 'category')?.params.allowed, 'Sécurité, Badges');
}

run().then(() => console.log('catalog-import-names: ok'), (error) => {
  console.error(error);
  process.exit(1);
});
