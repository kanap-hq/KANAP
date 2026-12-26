import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// The name of a stored file and the name a person sees are two things, for the attachments of
// applications, technologies, assets, interfaces, incidents, requests and projects (inline images
// included):
// - a new file is stored under a generated id and its validated extension, in its record's folder;
// - the list and the download give the person's own name, accents, other scripts and emoji included;
// - a file stored earlier, its key holding the person's file name, is still downloaded and deleted;
// - an interface that does not exist takes no file.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'attachment-file-names-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const NAMES = ['Résumé – été.txt', '日本語の資料.txt', 'plan 🧾.TXT', 'notes.v2.txt'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

type Harness = { app: any; dataSource: DataSource; objects: Map<string, Buffer>; get: (token: any) => any };

/** The app's own storage service, on an in-memory bucket. */
async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for attachment-file-names.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { StorageService } = require('../storage/storage.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const objects = new Map<string, Buffer>();
  app.get(StorageService).client = {
    send: async (command: any) => {
      const { Key, Body } = command.input;
      switch (command.constructor.name) {
        case 'PutObjectCommand': objects.set(Key, Body); return {};
        case 'DeleteObjectCommand': objects.delete(Key); return {};
        case 'GetObjectCommand': {
          const body = objects.get(Key);
          if (!body) throw { name: 'NoSuchKey', message: Key, $metadata: { httpStatusCode: 404 } };
          return { Body: Readable.from([body]), ContentLength: body.length };
        }
        default: throw new Error(command.constructor.name);
      }
    },
  };
  return { app, dataSource: app.get(DataSource), objects, get: (token: any) => app.get(token, { strict: false }) };
}

type Ctx = ReturnType<typeof context>;
/** The request as both forms of handlers read it (`@Tenant()` and `@Req()`). */
function context(runner: QueryRunner, tenantId: string, userId: string) {
  const manager = runner.manager;
  return { manager, tenantId, userId, isAdmin: true, permissions: {}, queryRunner: { manager }, tenant: { id: tenantId }, user: { sub: userId } };
}

type Family = {
  name: string;
  folder: string;
  table: string;
  parent: string;
  controller: any;
  record: string;
  upload: (file: Express.Multer.File) => Promise<any>;
  uploadInline?: (file: Express.Multer.File) => Promise<any>;
  remove: (id: string) => Promise<unknown>;
  /** A deleted attachment keeps its file (incidents). */
  keepsFile?: boolean;
};

async function seedFamilies(h: Harness, runner: QueryRunner, ctx: Ctx): Promise<Family[]> {
  const { tenantId, manager, userId } = ctx;
  const insert = async (sql: string, params: unknown[]) => (await runner.query(`${sql} RETURNING id`, params))[0].id as string;
  const tag = tenantId.slice(0, 8);
  const application = await insert(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2)`, [tenantId, `Source ${tag}`]);
  const target = await insert(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2)`, [tenantId, `Target ${tag}`]);
  const technology = await insert(`INSERT INTO technologies (tenant_id, item_number, name) VALUES ($1, 1, $2)`, [tenantId, `Technology ${tag}`]);
  const asset = await insert(`INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'Spec asset', 'server', 'prod')`, [tenantId]);
  const iface = await insert(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, interface_reference)
     VALUES ($1, 'Spec interface', 'Spec', $2, $3, 'master_data', 'direct', $4)`, [tenantId, application, target, `IF-${tag}`]);
  const incident = await insert(`INSERT INTO incidents (tenant_id, item_number, title, severity, status) VALUES ($1, 1, 'Spec incident', 'low', 'open')`, [tenantId]);
  const request = await insert(
    `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, criteria_values, feasibility_review, priority_override)
     VALUES ($1, 1, 'Spec request', 'approved', '{}'::jsonb, '{}'::jsonb, false)`, [tenantId]);
  const project = await insert(`INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, 1, 'Spec project')`, [tenantId]);

  const { ApplicationsController } = require('../../applications/applications.controller');
  const { TechnologiesController } = require('../../technologies/technologies.controller');
  const { AssetsController } = require('../../assets/assets.controller');
  const { InterfacesController } = require('../../interfaces/interfaces.controller');
  const { IncidentsController } = require('../../incidents/incidents.controller');
  const { PortfolioRequestsController } = require('../../portfolio/portfolio-requests.controller');
  const { PortfolioProjectsController } = require('../../portfolio/portfolio-projects.controller');
  const { PortfolioRequestsService } = require('../../portfolio/portfolio-requests.service');
  const { PortfolioAttachmentsService } = require('../../portfolio/services/portfolio-attachments.service');
  const applications = h.get(ApplicationsController);
  const technologies = h.get(TechnologiesController);
  const assets = h.get(AssetsController);
  const interfaces = h.get(InterfacesController);
  const incidents = h.get(IncidentsController);
  const requests = h.get(PortfolioRequestsService);
  const projects = h.get(PortfolioAttachmentsService);
  const opts = { manager };
  return [
    {
      name: 'applications', folder: 'applications', table: 'application_attachments', parent: 'application_id', controller: applications, record: application,
      upload: (file) => applications.uploadAttachment(application, file, ctx), remove: (id) => applications.deleteAttachment(id, ctx),
    },
    {
      name: 'technologies', folder: 'technologies', table: 'technology_attachments', parent: 'technology_id', controller: technologies, record: technology,
      upload: (file) => technologies.uploadAttachment(technology, file, ctx), remove: (id) => technologies.deleteAttachment(id, ctx),
    },
    {
      name: 'assets', folder: 'assets', table: 'asset_attachments', parent: 'asset_id', controller: assets, record: asset,
      upload: (file) => assets.uploadAttachment(asset, file, ctx), remove: (id) => assets.deleteAttachment(id, ctx),
    },
    {
      name: 'interfaces', folder: 'interfaces', table: 'interface_attachments', parent: 'interface_id', controller: interfaces, record: iface,
      upload: (file) => interfaces.uploadAttachment(iface, file, {}, ctx), remove: (id) => interfaces.deleteAttachment(id, ctx),
    },
    {
      name: 'incidents', folder: 'incidents', table: 'incident_attachments', parent: 'incident_id', controller: incidents, record: incident, keepsFile: true,
      upload: (file) => incidents.uploadAttachment(incident, file, ctx), remove: (id) => incidents.deleteAttachment(id, ctx),
    },
    {
      name: 'requests', folder: 'portfolio-requests', table: 'portfolio_request_attachments', parent: 'request_id', controller: h.get(PortfolioRequestsController), record: request,
      upload: (file) => requests.uploadAttachment(request, file, userId, opts),
      uploadInline: (file) => requests.uploadInlineAttachment(request, file, 'current_situation', userId, opts),
      remove: (id) => requests.deleteAttachment(request, id, userId, opts),
    },
    {
      name: 'projects', folder: 'portfolio-projects', table: 'portfolio_project_attachments', parent: 'project_id', controller: h.get(PortfolioProjectsController), record: project,
      upload: (file) => projects.uploadAttachment(project, file, userId, opts),
      uploadInline: (file) => projects.uploadInlineAttachment(project, file, 'purpose', userId, opts),
      remove: (id) => projects.deleteAttachment(project, id, userId, opts),
    },
  ];
}

/** An uploaded file as multer hands it over: its name holds one character per byte. */
function uploaded(name: string, body: Buffer, mimetype: string): Express.Multer.File {
  return { fieldname: 'file', originalname: Buffer.from(name, 'utf8').toString('latin1'), encoding: '7bit', mimetype, size: body.length, buffer: body } as Express.Multer.File;
}

/** What the browser receives from the download route: the content, and the name it saves. */
async function download(family: Family, id: string, ctx: Ctx): Promise<{ body: string; name: string }> {
  const headers = new Map<string, string>();
  const chunks: Buffer[] = [];
  const res: any = new Writable({ write(chunk, _encoding, done) { chunks.push(Buffer.from(chunk)); done(); } });
  res.setHeader = (key: string, value: string) => { headers.set(key.toLowerCase(), value); };
  const finished = new Promise((resolve, reject) => { res.once('finish', resolve); res.once('error', reject); });
  await family.controller.downloadAttachment(id, res, ctx);
  await finished;
  const disposition = headers.get('content-disposition') ?? '';
  const encoded = /filename\*=UTF-8''(.+)$/.exec(disposition)?.[1];
  return { body: Buffer.concat(chunks).toString(), name: encoded ? decodeURIComponent(encoded) : /filename="(.+)"$/.exec(disposition)?.[1] ?? '' };
}

async function testNewFiles(h: Harness, runner: QueryRunner, ctx: Ctx, family: Family) {
  const check = async (saved: any, folder: string, name: string, extension: string) => {
    const [row] = await runner.query(`SELECT original_filename, stored_filename, storage_path FROM ${family.table} WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, saved.id]);
    assert.match(row.storage_path, new RegExp(`^files/${ctx.tenantId}/${folder}/${UUID}\\${extension}$`), `${family.name}: key of ${name}`);
    assert.equal(row.stored_filename, row.storage_path.split('/').pop());
    assert.equal(row.original_filename, name, `${family.name}: the person's name is kept`);
    assert.ok(h.objects.has(row.storage_path), `${family.name}: stored under its key`);
    return row.storage_path as string;
  };
  for (const name of NAMES) {
    const saved = await family.upload(uploaded(name, Buffer.from(`content of ${name}`), 'text/plain'));
    assert.equal(saved.original_filename, name, `${family.name}: the answer shows the person's name`);
    const key = await check(saved, `${family.folder}/${family.record}`, name, '.txt');
    assert.deepEqual(await download(family, saved.id, ctx), { body: `content of ${name}`, name }, `${family.name}: downloaded`);
    await family.remove(saved.id);
    assert.equal(h.objects.has(key), !!family.keepsFile, `${family.name}: file after the delete`);
  }
  if (family.uploadInline) {
    const saved = await family.uploadInline(uploaded('Schéma – 図.png', PNG, 'image/png'));
    await check(saved, `${family.folder}/${family.record}/inline`, 'Schéma – 図.png', '.png');
  }
}

/** Files stored under `<id>_<name>`, the name possibly cut to its low bytes (a control character). */
async function testFilesStoredUnderTheirName(h: Harness, runner: QueryRunner, ctx: Ctx, family: Family) {
  for (const [name, inKey] of [['Résumé – été.txt', 'Résumé – été.txt'], ['日本語の資料.txt', '日本語の資料.txt'], ['Map 2024.txt', 'Map \u0013 2024.txt']]) {
    const stored = `${randomUUID()}_${inKey}`;
    const key = `files/${ctx.tenantId}/${family.folder}/${family.record}/${stored}`;
    h.objects.set(key, Buffer.from(`earlier ${name}`));
    const [{ id }] = await runner.query(
      `INSERT INTO ${family.table} (tenant_id, ${family.parent}, original_filename, stored_filename, mime_type, size, storage_path${family.name === 'interfaces' ? ', kind' : ''})
       VALUES ($1, $2, $3, $4, 'text/plain', 7, $5${family.name === 'interfaces' ? `, 'functional'` : ''}) RETURNING id`,
      [ctx.tenantId, family.record, name, stored, key]);
    assert.deepEqual(await download(family, id, ctx), { body: `earlier ${name}`, name }, `${family.name}: an earlier file is read`);
    await family.remove(id);
    assert.equal(h.objects.has(key), !!family.keepsFile, `${family.name}: an earlier file is deleted`);
  }
}

async function testUnknownInterfaceTakesNoFile(h: Harness, ctx: Ctx) {
  const { InterfacesController } = require('../../interfaces/interfaces.controller');
  const before = h.objects.size;
  for (const id of [randomUUID(), 'no-such-interface', '../applications/x']) {
    const refused = await h.get(InterfacesController).uploadAttachment(id, uploaded('a.txt', Buffer.from('a'), 'text/plain'), {}, ctx).then(() => null, (e: any) => e);
    assert.equal(refused?.getStatus?.(), 404, `unknown interface ${id}: ${refused}`);
  }
  assert.equal(h.objects.size, before, 'no file stored');
}

async function run() {
  const h = await createHarness();
  try {
    const runner = h.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const tenantId = randomUUID();
      const tag = tenantId.slice(0, 8);
      await runner.query(
        `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
         VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`, [tenantId, `file-names-${tag}`, `File names ${tag}`]);
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
      const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Spec editor', 'Spec editor') RETURNING id`, [tenantId]);
      const [user] = await runner.query(
        `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, 'Spec', 'Editor', $3, 'enabled') RETURNING id`,
        [tenantId, `editor-${tag}@example.test`, role.id]);
      const ctx = context(runner, tenantId, user.id);
      for (const family of await seedFamilies(h, runner, ctx)) {
        await testFilesStoredUnderTheirName(h, runner, ctx, family);
        await testNewFiles(h, runner, ctx, family);
      }
      await testUnknownInterfaceTakesNoFile(h, ctx);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  } finally {
    await h.app.close();
  }
  console.log('attachment-file-names.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
