import * as assert from 'node:assert/strict';
import { CsvFieldType, type CsvEntityConfig } from '../csv-field.types';
import { CsvImportService } from '../csv-import.service';
import { CsvJsonValidators } from '../csv-json-validators';
import { CsvResolverService } from '../csv-resolver.service';

/** The time to find a record by its name grows as the stored name does, whatever its spaces. */
const config: CsvEntityConfig = {
  entityName: 'application',
  tableName: 'applications',
  displayName: 'Applications',
  upsertKey: ['name'],
  upsertKeyIgnoresOuterSpaces: true,
  fields: [{ csvColumn: 'name', entityProperty: 'name', type: CsvFieldType.STRING, required: true }],
};

async function check(stored: string[], cell: string) {
  const rows = stored.map((name, i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, tenant_id: 't1', name }));
  const manager = { query: async (sql: string) => (/FROM applications/.test(sql) ? rows : []) } as any;
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const file = { buffer: Buffer.from(`name\n${cell}\n`, 'utf8'), originalname: 'names.csv' } as Express.Multer.File;
  return service.import(config, file, { dryRun: true, operation: 'upsert' } as any, { manager, tenantId: 't1' });
}

(async () => {
  const found = await check(['  Atlas CRM  '], 'atlas crm');
  assert.deepEqual([found.ok, found.updated, found.inserted], [true, 1, 0], 'outer spaces and case aside');

  const started = process.hrtime.bigint();
  await check([`a${' '.repeat(200_000)}b`], 'Atlas');
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(ms < 3000, `a long stored name is read in ${Math.round(ms)} ms`);

  console.log('CSV import long names tests passed.');
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
