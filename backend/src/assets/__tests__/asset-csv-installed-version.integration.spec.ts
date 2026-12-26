// @database-spec
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { Asset } from '../asset.entity';
import { assetCsvConfig } from '../asset-csv.config';
import { AssetsCsvService } from '../assets-csv.service';
import { AssetsListService } from '../services/assets-list.service';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import type { CsvImportParams, CsvImportResult } from '../../common/csv/csv-field.types';
import { DEFAULT_HOSTING_TYPES, DEFAULT_TECHNOLOGY_FAMILIES } from '../../it-ops-settings/it-ops-settings.service';
import { TechnologyCatalogService } from '../../technologies/catalog/technology-catalog.service';
import { operatingSystemNumbersOf } from '../../technologies/installed-version';
import { OperatingSystemService } from '../../technologies/operating-system.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The exact number of the operating system in the server file (lot V4a of 26.12.5): one column beside
// the operating system. The export writes it and the import reads it back unchanged; a blank cell
// keeps the number, `-` clears it (counted); a new version of the system clears a number of the former
// one, even when the file repeats it; a number on a server without a system refuses the row.

const settings: any = {
  serverKinds: [{ code: 'vm', label: 'Virtual machine' }], lifecycleStates: [{ code: 'active', label: 'Active' }], domains: [], adminZones: [], ipAddressTypes: [],
  technologyFamilies: DEFAULT_TECHNOLOGY_FAMILIES, hostingTypes: DEFAULT_HOSTING_TYPES,
};
const audit = { log: async () => undefined };
const itOps = { getSettings: async () => settings, getSettingsForWrite: async () => settings };
const os = new OperatingSystemService(audit as any, itOps as any, new TechnologyCatalogService(audit as any, itOps as any));
const resolver = new CsvResolverService();
const importer = new CsvImportService(resolver, new CsvJsonValidators());

function importCsv(runner: QueryRunner, tenantId: string, head: string, row: string, params: Partial<CsvImportParams> = {}): Promise<CsvImportResult> {
  const text = `\uFEFF${head}\n${row}`;
  const file = { buffer: Buffer.from(text, 'utf8'), originalname: 'assets.csv', mimetype: 'text/csv', size: text.length } as Express.Multer.File;
  return importer.import(assetCsvConfig, file, { dryRun: false, operation: 'upsert', ...params }, {
    manager: runner.manager, tenantId, userId: null, isAdmin: true, itOpsSettings: settings,
  });
}

/** `system|number` of the only server of the tenant. */
async function stored(runner: QueryRunner, tenantId: string): Promise<string> {
  const [{ id }] = await runner.query(`SELECT id FROM assets WHERE tenant_id = $1`, [tenantId]);
  const label = await os.labelOf(runner.manager, tenantId, id);
  return `${label ?? ''}|${(await operatingSystemNumbersOf(runner.manager, tenantId, [id])).get(id) ?? ''}`;
}

const NEW_HEAD = 'name;location_reference;kind;environment;operating_system;operating_system_installed_version';
const HEAD = 'name;operating_system;operating_system_installed_version';

async function run() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'asset-number');
    await runner.query(
      `INSERT INTO locations (id, tenant_id, location_reference, name, hosting_type) VALUES ($1, $2, 'LOC-1', 'Paris', 'on_prem')`, [randomUUID(), tenantId]);

    const created = await importCsv(runner, tenantId, NEW_HEAD, 'srv;LOC-1;vm;prod;Ubuntu 22.04;22.04.3');
    assert.deepEqual([created.ok, created.inserted], [true, 1], JSON.stringify(created.errors));
    assert.equal(await stored(runner, tenantId), 'Ubuntu 22.04 LTS|22.04.3');

    // There and back, by the titles of the file's language.
    const csv = new AssetsCsvService(new CsvExportService(resolver), importer, itOps as any, os, new AssetsListService(runner.manager.getRepository(Asset)));
    const exported = String((await csv.export({ manager: runner.manager, tenantId, language: 'fr', scope: 'data' })).content);
    assert.match(exported, /Version exacte du système d’exploitation/);
    assert.match(exported, /22\.04\.3/);
    const lines = exported.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const back = await importCsv(runner, tenantId, lines[0], lines.slice(1).join('\n'));
    assert.deepEqual([back.ok, back.unchanged, back.updated], [true, 1, 0], JSON.stringify(back));

    const check = await importCsv(runner, tenantId, HEAD, 'srv;;22.04.4', { dryRun: true });
    assert.deepEqual(check.updates?.[0]?.changes, [{ column: 'operating_system_installed_version', before: '22.04.3', after: '22.04.4' }]);
    await importCsv(runner, tenantId, HEAD, 'srv;;22.04.4');
    assert.equal(await stored(runner, tenantId), 'Ubuntu 22.04 LTS|22.04.4');
    assert.equal((await importCsv(runner, tenantId, HEAD, 'srv;Ubuntu 22.04;')).unchanged, 1, 'a blank cell keeps the number');

    const cleared = await importCsv(runner, tenantId, HEAD, 'srv;;-');
    assert.deepEqual([cleared.updated, cleared.cleared], [1, 1]);
    assert.equal(await stored(runner, tenantId), 'Ubuntu 22.04 LTS|');

    // The next version, the cell of the former number left as exported.
    await importCsv(runner, tenantId, HEAD, 'srv;;22.04.5');
    await importCsv(runner, tenantId, HEAD, 'srv;Ubuntu 24.04;22.04.5');
    assert.equal(await stored(runner, tenantId), 'Ubuntu 24.04 LTS|');
    await importCsv(runner, tenantId, HEAD, 'srv;Ubuntu 26.04;26.04.1');
    assert.equal(await stored(runner, tenantId), 'Ubuntu 26.04 LTS|26.04.1');

    // A number of another version is said, and written. One the server holds is not said again.
    const said = async (row: string) => (await importCsv(runner, tenantId, HEAD, row)).warnings
      .filter((warning) => warning.code === 'CSV_EXACT_VERSION_OF_ANOTHER').map((warning) => [warning.column, warning.params]);
    const other = [['operating_system_installed_version', { value: '24.04.9', version: '26.04 LTS' }]];
    assert.deepEqual(await said('srv;;24.04.9'), other);
    assert.equal(await stored(runner, tenantId), 'Ubuntu 26.04 LTS|24.04.9');
    assert.deepEqual(await said('srv;Ubuntu 26.04;24.04.9'), []);
    assert.deepEqual(await said('srv;Ubuntu 22.04;22.04.1'), []);
    assert.deepEqual(await said('srv;Ubuntu 26.04;24.04.9'), other);
    assert.deepEqual(await said('srv;;26.04.1'), []);

    const codes = (result: CsvImportResult) => result.errors.map((error) => [error.column, error.code]);
    const column = 'operating_system_installed_version';
    assert.deepEqual(codes(await importCsv(runner, tenantId, HEAD, `srv;;${'1'.repeat(101)}`)), [[column, 'CSV_VERSION_TOO_LONG']]);
    assert.deepEqual(codes(await importCsv(runner, tenantId, HEAD, 'srv;-;26.04.1')), [[column, 'CSV_EXACT_VERSION_WITHOUT_SYSTEM']]);
    assert.deepEqual(codes(await importCsv(runner, tenantId, NEW_HEAD, 'other;LOC-1;vm;prod;;1.2')), [[column, 'CSV_EXACT_VERSION_WITHOUT_SYSTEM']]);
    assert.equal(await stored(runner, tenantId), 'Ubuntu 26.04 LTS|26.04.1', 'a refused file writes nothing');
  });
}

runSpecs('asset-csv-installed-version.integration', [['the exact version of the operating system, there and back', run]]).catch((error) => {
  console.error(error);
  process.exit(1);
});
