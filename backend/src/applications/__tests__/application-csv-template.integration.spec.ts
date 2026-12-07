import 'dotenv/config';
import { BadRequestException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { csvColumnOfHeader, type CsvImportResult } from '../../common/csv';
import { csvProfile } from '../../common/csv-sheet';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../application.entity';
import { ApplicationsCsvService } from '../applications-csv.service';
import { applicationCsvConfig } from '../application-csv.config';
import { ApplicationsListService } from '../services/applications-list.service';

// Lot Y1 of 26.12.2: the import template of the applications titles its columns the way the data
// export does. The template goes through the common export (`csv-export.service.ts`), which writes
// the headers of `headerLabels` in the language of the file for the importable columns; the import
// reads those titles back as the columns, and the technical keys stay accepted (an older file).

type Ctx = {
  runner: QueryRunner;
  tenantId: string;
  csv: ApplicationsCsvService;
};

async function inTenant(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'y1');
    const manager = runner.manager;
    const audit = new AuditService(manager.getRepository(AuditLog));
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const resolver = new CsvResolverService();
    const csv = new ApplicationsCsvService(
      manager.getRepository(Application), null as any, null as any,
      new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()), resolver, audit,
      new ApplicationsListService(manager.getRepository(Application)), settings,
    );
    await fn({ runner, tenantId, csv });
  });
}

/** The header line of a file, as cells (the BOM off). */
function headerCells(content: string, language: 'fr' | 'en'): string[] {
  return content.replace(/^﻿/, '').split(/\r?\n/)[0].split(csvProfile(language).separator);
}

async function importLines(ctx: Ctx, lines: string[], dryRun: boolean): Promise<CsvImportResult> {
  return ctx.csv.import(
    { buffer: Buffer.from(lines.join('\n') + '\n'), originalname: 'apps.csv' } as Express.Multer.File,
    { dryRun, operation: 'upsert' },
    { manager: ctx.runner.manager, tenantId: ctx.tenantId },
  ).catch((error) => {
    throw new Error(`import refused: ${JSON.stringify(error.getResponse?.() ?? error.message)}`);
  });
}

/**
 * The template titles its columns as the data export does, for the importable columns, in the same
 * order: both files are written from the same config in the same pass (`selectExportFields` then
 * `buildHeaders`), the data export listing the exportable fields and the template the importable
 * ones, in the order of `config.fields`; every importable field is exportable here, so the
 * template's columns are the data export's columns minus the export-only ones, in that order.
 */
async function testTemplateHeadersFollowTheDataExport() {
  await inTenant(async (ctx) => {
    const importable = new Set(
      applicationCsvConfig.fields.filter((f) => f.importable !== false).map((f) => f.csvColumn),
    );
    for (const language of ['fr', 'en'] as const) {
      const template = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language, scope: 'template' });
      const data = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language, scope: 'data' });
      assert.equal(template.filename, 'application_template.csv', `${language}: the file name does not change`);
      const headers = headerCells(template.content as string, language);
      const expected = headerCells(data.content as string, language)
        .filter((header) => importable.has(csvColumnOfHeader(applicationCsvConfig, header)));
      assert.deepEqual(headers, expected, `${language}: the template titles its columns as the data export does, for the importable ones`);
      // No technical key of a column that has a title is left in the template.
      for (const f of applicationCsvConfig.fields) {
        if (applicationCsvConfig.headerLabels?.[f.csvColumn]) {
          assert.ok(!headers.includes(f.csvColumn), `${language}: the template keeps the technical key '${f.csvColumn}' of a column that has a title`);
        }
      }
      // The first ten columns, locked: the identity column has no title, the rest are the export's.
      assert.deepEqual(headers.slice(0, 10), language === 'fr'
        ? ['id', 'Nom', 'Description', 'Cycle de vie', 'Catégorie', 'Fournisseur', 'Éditeur', 'Version', 'Date de mise en service', 'Date de fin de support']
        : ['id', 'Name', 'Description', 'Lifecycle', 'Category', 'Supplier', 'Publisher', 'Version', 'Go-live date', 'End-of-support date'],
        `${language}: the first ten headers`);
    }
  });
}

/**
 * The filled template imports: a file whose first line is the template of the language, with one
 * row filling the name, the notes and the data residency, is checked then loaded (fr and en), and
 * the application holds what the row wrote.
 */
async function testFilledTemplateImports() {
  await inTenant(async (ctx) => {
    const rows: Array<{ language: 'fr' | 'en'; name: string }> = [
      { language: 'fr', name: 'Atlas du modèle' },
      { language: 'en', name: 'Atlas of the template' },
    ];
    for (const { language, name } of rows) {
      const template = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language, scope: 'template' });
      const separator = csvProfile(language).separator;
      const columns = headerCells(template.content as string, language).map((header) => csvColumnOfHeader(applicationCsvConfig, header));
      const filled: Record<string, string> = { name, notes: 'Rempli depuis le modèle', data_residency: 'FR' };
      const row = columns.map((column) => filled[column] ?? '').join(separator);
      const lines = [String(template.content).replace(/\n$/, ''), row];

      const check = await importLines(ctx, lines, true);
      assert.deepEqual(check.errors, [], `${language}: the filled template passes the check`);
      const load = await importLines(ctx, lines, false);
      assert.deepEqual(load.errors, [], `${language}: the filled template loads`);
      assert.deepEqual([load.inserted, load.updated, load.unchanged], [1, 0, 0], `${language}: the row creates one application`);
      const [app] = await ctx.runner.query(
        `SELECT id::text AS id, notes FROM applications WHERE tenant_id = $1 AND name = $2`, [ctx.tenantId, name],
      );
      assert.ok(app, `${language}: the application is there`);
      assert.equal(app.notes, 'Rempli depuis le modèle', `${language}: the notes the row wrote are stored`);
      const residency = (await ctx.runner.query(
        `SELECT country_iso FROM application_data_residency WHERE tenant_id = $1 AND application_id = $2`, [ctx.tenantId, app.id],
      )).map((entry: any) => entry.country_iso);
      assert.deepEqual(residency, ['FR'], `${language}: the residency the row wrote is stored`);
    }
  });
}

/**
 * Lot Y1 of 26.12.2: the `Data Enrichment` preset round-trips. An application exported with it, read
 * back by the import, leaves the application as it was, the data residency included: the preset left
 * that column out, so a round trip through a spreadsheet dropped the residency.
 */
async function testEnrichmentPresetRoundTrips() {
  await inTenant(async (ctx) => {
    for (const language of ['fr', 'en'] as const) {
      const name = language === 'fr' ? 'Atlas du préréglage' : 'Atlas of the preset';
      const separator = csvProfile(language).separator;
      const template = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language, scope: 'template' });
      const columns = headerCells(template.content as string, language)
        .map((header) => csvColumnOfHeader(applicationCsvConfig, header));
      const seeded = columns.map((column) => (column === 'name' ? name : column === 'data_residency' ? 'FR' : ''));
      const created = await importLines(
        ctx, [String(template.content).replace(/\n$/, ''), seeded.join(separator)], false,
      );
      assert.deepEqual([created.inserted, created.errors], [1, []], `${language}: the application is there`);

      const file = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language, scope: 'data', preset: 'enrichment' });
      const headers = headerCells(file.content as string, language).map((header) => csvColumnOfHeader(applicationCsvConfig, header));
      assert.ok(headers.includes('data_residency'), `${language}: the preset exports the data residency`);
      const lines = String(file.content).replace(/^﻿/, '').split(/\r?\n/);
      const title = lines[0];
      const rows = lines.slice(1).filter((line) => line.trim() !== '').map((line) => line.split(separator));
      assert.ok(rows.length > 0, `${language}: the preset exports the applications`);
      for (const row of rows) {
        assert.equal(row[headers.indexOf('data_residency')], 'FR',
          `${language}: every exported row carries the stored countries`);
      }

      const back = await importLines(ctx, [title, ...rows.map((row) => row.join(separator))], false);
      assert.deepEqual([back.inserted, back.updated, back.errors], [0, 0, []],
        `${language}: the exported file reimports without touching the applications`);
      assert.equal(back.unchanged, rows.length, `${language}: every row is unchanged`);
    }
  });
}

/** A file built on the older template (the technical keys of the importable columns) still imports. */
async function testTechnicalKeyFileStillImports() {
  await inTenant(async (ctx) => {
    const headers = applicationCsvConfig.fields.filter((f) => f.importable !== false).map((f) => f.csvColumn);
    const row = headers.map((column) => (column === 'name' ? 'Atlas des clés' : '')).join(';');
    const check = await importLines(ctx, [headers.join(';'), row], true);
    assert.deepEqual(check.errors, [], 'the technical-key file passes the check');
    const load = await importLines(ctx, [headers.join(';'), row], false);
    assert.deepEqual(load.errors, [], 'the technical-key file loads');
    assert.deepEqual([load.inserted, load.updated, load.unchanged], [1, 0, 0], 'the row creates one application');
  });
}

/** A template stays a CSV file: `format=xlsx` is refused, as before. */
async function testTemplateStaysCsv() {
  await inTenant(async (ctx) => {
    await assert.rejects(
      ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language: 'fr', scope: 'template', format: 'xlsx' }),
      (error: any) => error instanceof BadRequestException && error.getStatus() === 400 && /CSV/.test(error.message),
      'a template with format=xlsx is refused',
    );
  });
}

runSpecs('application-csv-template.integration.spec', [
  ['template headers follow the data export', testTemplateHeadersFollowTheDataExport],
  ['filled template imports', testFilledTemplateImports],
  ['enrichment preset round-trips', testEnrichmentPresetRoundTrips],
  ['technical-key file still imports', testTechnicalKeyFileStillImports],
  ['template stays a CSV', testTemplateStaysCsv],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});