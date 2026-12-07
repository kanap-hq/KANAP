import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { csvColumnOfHeader } from '../../common/csv';
import { csvProfile } from '../../common/csv-sheet';
import { TasksCsvService } from '../tasks-csv.service';
import { taskCsvConfig } from '../task-csv.config';
import { inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Lot Y1 of 26.12.2: the `Data Enrichment` preset of the tasks round-trips. A task exported with it,
// read back by the import, leaves the task as it was, its task type, its source and its company
// included: the three were left out of the preset, so a round trip through a spreadsheet lost them.
// A name the export writes is the name the record holds (`_originalLookupValue`), and the import
// reads that name back to the same record; a reference the export cannot name leaves an empty cell,
// which keeps the stored value.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

/** The header line of a file, as cells (the BOM off). */
function headerCells(content: string, language: 'fr' | 'en'): string[] {
  return content.replace(/^﻿/, '').split(/\r?\n/)[0].split(csvProfile(language).separator);
}

async function seedTask(runner: QueryRunner, tenantId: string, projectId: string): Promise<string> {
  const [company] = await runner.query(
    `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Fromage & Co SA', 'FR', 'Parme') RETURNING id`,
    [tenantId],
  );
  const [source] = await runner.query(
    `INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Plan stratégique') RETURNING id`,
    [tenantId],
  );
  const [taskType] = await runner.query(
    `INSERT INTO portfolio_task_types (tenant_id, name, code) VALUES ($1, 'Reprise', 'rework') RETURNING id`,
    [tenantId],
  );
  const [task] = await runner.query(
    `INSERT INTO tasks (tenant_id, item_number, title, status, related_object_type, related_object_id,
                        task_type_id, source_id, company_id, viewer_ids, owner_ids)
     VALUES ($1, 1, 'Reprendre la cave', 'open', 'project', $2, $3, $4, $5, '[]'::jsonb, '[]'::jsonb) RETURNING id`,
    [tenantId, projectId, taskType.id, source.id, company.id],
  );
  return task.id;
}

/**
 * The round-trip: the preset exports the task type, the source and the company by their names, and
 * the file it writes imports back without touching the task (fr and en).
 */
async function testEnrichmentPresetRoundTrips() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'y1');
    const manager = runner.manager;
    const resolver = new CsvResolverService();
    const service = new TasksCsvService(
      null as any, new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()),
    );
    const [project] = await runner.query(
      `INSERT INTO portfolio_projects (tenant_id, name, item_number) VALUES ($1, 'Zéro déchet', 4) RETURNING id`,
      [tenantId],
    );
    await seedTask(runner, tenantId, project.id);

    for (const language of ['fr', 'en'] as const) {
      const file = await service.export({ manager, tenantId, language, scope: 'data', preset: 'enrichment' });
      const separator = csvProfile(language).separator;
      const lines = String(file.content).replace(/^﻿/, '').split(/\r?\n/);
      const title = lines[0];
      const headers = title.split(separator).map((header) => csvColumnOfHeader(taskCsvConfig, header));
      const rows = lines.slice(1).filter((line) => line.trim() !== '').map((line) => line.split(separator));
      assert.equal(rows.length, 1, `${language}: the preset exports the task`);
      assert.deepEqual(
        ['task_type_name', 'source_name', 'company_name'].map((column) => rows[0][headers.indexOf(column)]),
        ['Reprise', 'Plan stratégique', 'Fromage & Co SA'],
        `${language}: the preset exports the task type, the source and the company by their names`,
      );

      const back = await service.import(
        { buffer: Buffer.from([title, ...rows.map((row) => row.join(separator))].join('\n') + '\n'), originalname: 'tasks.csv' } as Express.Multer.File,
        { dryRun: false, operation: 'upsert' },
        { manager, tenantId, userId: null, isAdmin: true, access: { isAdmin: true } },
      );
      assert.deepEqual([back.inserted, back.updated, back.errors], [0, 0, []],
        `${language}: the exported file reimports without touching the task`);
      assert.equal(back.unchanged, 1, `${language}: the row is unchanged`);
      assert.deepEqual(back.warnings.filter((warning) => warning.column === 'task_type_name'
        || warning.column === 'source_name' || warning.column === 'company_name'), [],
        `${language}: no reference of the row is lost on the way back`);
    }
  });
}

runSpecs('task-csv-enrichment-preset.integration.spec', [
  ['enrichment preset round-trips', testEnrichmentPresetRoundTrips],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});