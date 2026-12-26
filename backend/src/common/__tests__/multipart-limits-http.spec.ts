import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { Body, Controller, INestApplication, Module, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { FileInterceptor } from '@nestjs/platform-express';
import { MulterError } from 'multer';
import { ReleaseTenantRunnerFilter } from '../filters/release-tenant-runner.filter';
import { mapMultipartError } from '../filters/multipart-error.mapping';
import {
  aiAttachmentMulterOptions,
  ATTACHMENT_MAX_BYTES,
  attachmentMulterOptions,
  CSV_IMPORT_MAX_BYTES,
  csvImportMulterOptions,
  documentImportMulterOptions,
  inlineImageMulterOptions,
  MULTIPART_LIMITS,
} from '../upload';
import { withImportXlsx } from './import-xlsx-flag';
import { inventoryFileMulterOptions } from '../../inventory/inventory-file.service';
import { BUDGET_FILE_MAX_BYTES, BUDGET_FILE_SNAPSHOT_MAX_BYTES, budgetFileMulterOptions } from '../../spend/budget-file/upload';

// Every multipart upload is bounded: one file, a few text fields with short,
// flat names, besides the file size. A refused upload answers 4xx (400 with a
// message, or 413 for the file size), never 500, through the global filter
// main.ts installs.

function testOptionObjects() {
  const expected: Array<[string, any, number]> = [
    ['attachment', attachmentMulterOptions, ATTACHMENT_MAX_BYTES],
    ['inline image', inlineImageMulterOptions, ATTACHMENT_MAX_BYTES],
    ['Plaid attachment', aiAttachmentMulterOptions, ATTACHMENT_MAX_BYTES],
    ['document import', documentImportMulterOptions, ATTACHMENT_MAX_BYTES],
    ['CSV import', csvImportMulterOptions, CSV_IMPORT_MAX_BYTES],
    ['software inventory', inventoryFileMulterOptions, ATTACHMENT_MAX_BYTES],
  ];
  for (const [label, options, fileSize] of expected) {
    assert.deepEqual(options.limits, { ...MULTIPART_LIMITS, fileSize }, `${label}: complete limits`);
    assert.equal(typeof options.fileFilter, 'function', `${label}: keeps its file filter`);
  }
  // The budget file: its own file and snapshot sizes, and room for its two text fields only (the
  // load's `snapshot`, and `choices` on the check and the load, lot I1 of 26.11.9).
  assert.deepEqual(budgetFileMulterOptions.limits, {
    ...MULTIPART_LIMITS, fileSize: BUDGET_FILE_MAX_BYTES, fieldSize: BUDGET_FILE_SNAPSHOT_MAX_BYTES, fields: 2, parts: 3,
  }, 'budget file: complete limits');
  assert.equal(typeof budgetFileMulterOptions.fileFilter, 'function', 'budget file: keeps its file filter');
  assert.equal(MULTIPART_LIMITS.files, 1);
  assert.ok(MULTIPART_LIMITS.fields >= 2, 'room for the one text field the app sends');
  assert.equal(MULTIPART_LIMITS.parts, MULTIPART_LIMITS.files + MULTIPART_LIMITS.fields);
  assert.equal((MULTIPART_LIMITS as any).fieldSize, undefined, 'the field size keeps the multer default');
}

function testMapping() {
  for (const code of ['LIMIT_FIELD_ARRAY_INDEX', 'INVALID_FIELD_NAME', 'STREAM_DESTROYED']) {
    const mapped = mapMultipartError(new MulterError(code as any, 'items[3]'));
    assert.ok(mapped, `${code} is mapped`);
    assert.equal(mapped!.getStatus(), 400);
  }
  assert.equal(mapMultipartError(new Error('other')), null);
  assert.equal(mapMultipartError(null), null);
}

@Controller('probe')
class UploadProbeController {
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', attachmentMulterOptions))
  upload(@UploadedFile() file: Express.Multer.File | undefined, @Body() body: Record<string, unknown>) {
    return { size: file?.size ?? null, fields: { ...body } };
  }

  // Multer without limits: only its own name checks apply.
  @Post('bare')
  @UseInterceptors(FileInterceptor('file'))
  bare(@UploadedFile() file: Express.Multer.File | undefined) {
    return { size: file?.size ?? null };
  }

  // A refusal multer raises from its storage (disk storage only, unreachable with
  // the memory storage the API uses): checked through the same filter.
  @Post('stream-destroyed')
  streamDestroyed() {
    throw new MulterError('STREAM_DESTROYED' as any);
  }
}

@Module({ controllers: [UploadProbeController] })
class UploadProbeModule {}

async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(UploadProbeModule, { logger: false });
  const { httpAdapter } = app.get(HttpAdapterHost);
  app.useGlobalFilters(new ReleaseTenantRunnerFilter(httpAdapter));
  await app.listen(0, '127.0.0.1');
  return app;
}

function form(parts: Array<[string, string] | [string, Blob, string]>): FormData {
  const body = new FormData();
  for (const part of parts) {
    if (part.length === 3) body.append(part[0], part[1], part[2]);
    else body.append(part[0], part[1]);
  }
  return body;
}

const textFile = () => new Blob(['hello'], { type: 'text/plain' });

async function post(app: INestApplication, path: string, body?: FormData) {
  const { port } = app.getHttpServer().address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/probe/${path}`, { method: 'POST', body });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

async function testHttp(app: INestApplication) {
  // An ordinary upload: one file and one text field.
  const ok = await post(app, 'upload', form([['file', textFile(), 'note.txt'], ['kind', 'reference']]));
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual(ok.body, { size: 5, fields: { kind: 'reference' } });

  const refusals: Array<[string, FormData, RegExp]> = [
    ['two files', form([['file', textFile(), 'a.txt'], ['file', textFile(), 'b.txt']]), /Too many files|Unexpected file field/],
    ['too many fields', form([
      ['file', textFile(), 'a.txt'],
      ...Array.from({ length: MULTIPART_LIMITS.fields + 1 }, (_, i) => [`field${i}`, 'x'] as [string, string]),
    ]), /Too many (fields|parts)/],
    ['field name too long', form([['file', textFile(), 'a.txt'], ['n'.repeat(MULTIPART_LIMITS.fieldNameSize + 1), 'x']]), /Field name too long/],
    ['nested field name', form([['file', textFile(), 'a.txt'], ['a[b][c][d]', 'x']]), /nesting too deep/],
    ['array index too large', form([['file', textFile(), 'a.txt'], [`items[${MULTIPART_LIMITS.fieldArrayIndexLimit + 1}]`, 'x']]), /array index too large/],
  ];
  for (const [label, body, message] of refusals) {
    const res = await post(app, 'upload', body);
    assert.equal(res.status, 400, `${label}: HTTP ${res.status} ${JSON.stringify(res.body)}`);
    assert.match(String(res.body?.message), message, label);
  }

  // A field name multer cannot store answers 400 (it answered 500 before).
  const invalid = await post(app, 'bare', form([['a[4294967294]', 'x'], ['a[]', 'y']]));
  assert.equal(invalid.status, 400, `invalid field name: HTTP ${invalid.status} ${JSON.stringify(invalid.body)}`);
  assert.match(String(invalid.body?.message), /Invalid field name/);

  // A file stream destroyed under multer answers 400.
  const destroyed = await post(app, 'stream-destroyed');
  assert.equal(destroyed.status, 400);
  assert.match(String(destroyed.body?.message), /interrupted/);
}

/**
 * With the imports in CSV only (IMPORT_XLSX off), a CSV import refuses a workbook by its name with the
 * translated sentence that says how to save it as CSV. While they read workbooks, an .xlsx (by name or
 * type) and an .xls pass, for their content to decide; the budget file has the same filter.
 */
async function testCsvFileFilter() {
  const refusal = (originalname: string, mimetype: string, options: any = csvImportMulterOptions) => {
    let answer: { error: any; accepted: boolean } | null = null;
    options.fileFilter!({} as any, { originalname, mimetype } as any, (error: any, accepted?: boolean) => {
      answer = { error, accepted: accepted === true };
    });
    return answer!;
  };
  const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const cases: Array<[boolean, string, string, string | null]> = [
    [false, 'budget.csv', 'text/csv', null],
    [false, 'projects.xlsx', xlsxType, 'CSV_FILE_EXCEL'],
    [false, 'projects.xls', 'application/vnd.ms-excel', 'CSV_FILE_EXCEL'],
    [false, 'projects.xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12', 'CSV_FILE_EXCEL'],
    [false, 'projects.ods', 'application/vnd.oasis.opendocument.spreadsheet', 'CSV_FILE_OPENDOCUMENT'],
    [false, 'projects.pdf', 'application/pdf', 'CSV_FILE_NOT_TEXT'],
    [true, 'budget.csv', 'text/csv', null],
    [true, 'projects.xlsx', xlsxType, null],
    [true, 'PROJECTS.XLSX', 'application/octet-stream', null],
    [true, 'projects', xlsxType, null],
    [true, 'projects.xls', 'application/vnd.ms-excel', null],
    [true, 'projects.xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12', 'CSV_FILE_EXCEL'],
    [true, 'projects.ods', 'application/vnd.oasis.opendocument.spreadsheet', 'CSV_FILE_OPENDOCUMENT'],
    [true, 'projects.pdf', 'application/pdf', 'CSV_FILE_NOT_TEXT'],
  ];
  for (const options of [csvImportMulterOptions, budgetFileMulterOptions]) {
    for (const [xlsx, name, mimetype, code] of cases) {
      const label = `${name} (IMPORT_XLSX ${xlsx ? 'on' : 'off'})`;
      const { error, accepted } = await withImportXlsx(xlsx, () => refusal(name, mimetype, options));
      if (code === null) {
        assert.equal(accepted, true, label);
        assert.equal(error, null, label);
        continue;
      }
      assert.equal(accepted, false, label);
      assert.equal(error.getStatus(), 400, label);
      assert.equal(error.getResponse().code, code, label);
    }
  }
}

async function run() {
  testOptionObjects();
  testMapping();
  await testCsvFileFilter();
  const app = await createApp();
  try {
    await testHttp(app);
  } finally {
    await app.close();
  }
  console.log('multipart-limits-http.spec: all assertions passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
