import * as assert from 'node:assert/strict';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApplicationsController } from '../applications.controller';
import { IncidentsController } from '../../incidents/incidents.controller';
import { InterfacesController } from '../../interfaces/interfaces.controller';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import { PortfolioProjectsController } from '../../portfolio/portfolio-projects.controller';
import { PortfolioRequestsController } from '../../portfolio/portfolio-requests.controller';
import { TasksController } from '../../spend/tasks.controller';

// Recette C1a: the routes that write a description (locks, text, images, import, revert) check
// that the caller sees the record, as the route that reads it does.

const ctx = { manager: {}, tenantId: 't', userId: 'u' } as any;
const req = { headers: {}, tenant: { id: 't' }, user: { sub: 'u' } } as any;
const image = { source_url: 'https://example.com/x.png' };
const file = { buffer: Buffer.from('x'), originalname: 'x.png' } as any;

function recordingDocuments(calls: string[]) {
  return new Proxy({}, { get: (_target, name) => async () => { calls.push(String(name)); return { ok: true }; } });
}

type Writer = {
  acquireIntegratedDocumentLock(id: string, slotKey: string, ctx: any): Promise<unknown>;
  heartbeatIntegratedDocumentLock(id: string, slotKey: string, req: any, ctx: any): Promise<unknown>;
  releaseIntegratedDocumentLock(id: string, slotKey: string, req: any, ctx: any): Promise<unknown>;
  updateIntegratedDocument(id: string, slotKey: string, body: any, req: any, ctx: any): Promise<unknown>;
  uploadIntegratedDocumentInlineAttachment(id: string, slotKey: string, file: any, ctx: any): Promise<unknown>;
  importIntegratedDocumentInlineAttachment(id: string, slotKey: string, body: any, req: any, ctx: any): Promise<unknown>;
  importIntegratedDocument(id: string, slotKey: string, file: any, req: any, ctx: any): Promise<unknown>;
  revertIntegratedDocument(id: string, slotKey: string, versionNumber: string, req: any, ctx: any): Promise<unknown>;
};

function writes(controller: Writer, slotKey: string): Array<[string, () => Promise<unknown>]> {
  return [
    ['lock', () => controller.acquireIntegratedDocumentLock('x', slotKey, ctx)],
    ['heartbeat', () => controller.heartbeatIntegratedDocumentLock('x', slotKey, req, ctx)],
    ['release', () => controller.releaseIntegratedDocumentLock('x', slotKey, req, ctx)],
    ['update', () => controller.updateIntegratedDocument('x', slotKey, { content_markdown: 'x' }, req, ctx)],
    ['image', () => controller.uploadIntegratedDocumentInlineAttachment('x', slotKey, file, ctx)],
    ['image import', () => controller.importIntegratedDocumentInlineAttachment('x', slotKey, image, req, ctx)],
    ['import', () => controller.importIntegratedDocument('x', slotKey, file, req, ctx)],
    ['revert', () => controller.revertIntegratedDocument('x', slotKey, '1', req, ctx)],
  ];
}

async function expectRefused(label: string, call: () => Promise<unknown>, kind: Function) {
  await assert.rejects(call, (error: unknown) => error instanceof kind, label);
}

async function testApplicationWritesNeedAVisibleApplication() {
  const calls: string[] = [];
  let visible = false;
  const svc = { assertVisible: async () => { if (!visible) throw new NotFoundException('Application not found'); } };
  const controller = new ApplicationsController(svc as any, null as any, null as any, null as any, null as any, recordingDocuments(calls) as any, null as any, null as any, null as any, null as any);
  (controller as any).readApplicationOpts = async () => ({ manager: ctx.manager, tenantId: 't', accessScope: { userId: 'u' } });
  for (const [label, call] of writes(controller as unknown as Writer, 'overview')) await expectRefused(`application ${label}`, call, NotFoundException);
  assert.deepEqual(calls, [], 'nothing reached the documents');
  visible = true;
  for (const [, call] of writes(controller as unknown as Writer, 'overview')) await call();
  assert.equal(calls.length, 8, 'a visible application is written');
}

async function testInterfaceWritesNeedAnUnrestrictedReader() {
  const calls: string[] = [];
  let restricted = true;
  const controller = new InterfacesController(null as any, null as any, recordingDocuments(calls) as any, null as any, null as any);
  (controller as any).assertUnrestrictedApplicationReader = async () => {
    if (restricted) throw new ForbiddenException('Business Contributor cannot access interfaces');
  };
  for (const [label, call] of writes(controller as unknown as Writer, 'specification')) await expectRefused(`interface ${label}`, call, ForbiddenException);
  assert.deepEqual(calls, [], 'nothing reached the documents');
  restricted = false;
  for (const [, call] of writes(controller as unknown as Writer, 'specification')) await call();
  assert.equal(calls.length, 8);
}

/** An image named by its address is asked for once the record is known to be the caller's to write. */
async function testImageImportsCheckTheRecordFirst() {
  const calls: string[] = [];
  let allowed = false;
  const access = async () => { if (!allowed) throw new NotFoundException('Not found'); };
  const services = recordingDocuments(calls);
  const svc = Object.assign(Object.create(services), { assertVisible: access, ensureEditable: access });
  const scope = async () => undefined;
  const controller = (type: { prototype: object }) => Object.assign(Object.create(type.prototype), {
    svc, integratedDocuments: services, attachmentsSvc: services, dataSource: null,
    resolve: async () => 'x', resolveId: async () => 'x', projectAccessScope: scope, requestAccessScope: scope, taskAccessScope: scope,
  });
  const projects = controller(PortfolioProjectsController);
  const requests = controller(PortfolioRequestsController);
  const incidents = controller(IncidentsController);
  const tasks = controller(TasksController);
  // The route of a document hands over to the service, which knows the rights of its library.
  const documents = Object.assign(Object.create(KnowledgeService.prototype), {
    getManager: () => ctx.manager, resolveDocumentId: async () => 'x', assertDocumentWritable: access, uploadAttachment: async () => ({ ok: true }),
    remoteInlineImages: { importForRequest: async () => { calls.push('importForRequest'); return { file, manager: ctx.manager }; } },
  });
  const imports: Array<[string, () => Promise<unknown>]> = [
    ['project', () => projects.importInlineAttachment('x', image, req, ctx)],
    ['project document', () => projects.importIntegratedDocumentInlineAttachment('x', 'purpose', image, req, ctx)],
    ['request', () => requests.importInlineAttachment('x', image, req)],
    ['request document', () => requests.importIntegratedDocumentInlineAttachment('x', 'purpose', image, req)],
    ['incident document', () => incidents.importIntegratedDocumentInlineAttachment('x', 'summary', image, req, ctx)],
    ['document', () => documents.importInlineAttachmentFromUrl('x', image.source_url, 'u')],
    ['task', () => tasks.importInlineAttachment('x', image, req)],
  ];
  for (const [label, call] of imports) await expectRefused(`${label} image import`, call, NotFoundException);
  assert.deepEqual(calls, [], 'no image is asked for');
  allowed = true;
  for (const [, call] of imports) await call();
  assert.equal(calls.length, imports.length);
}

/**
 * The Relations tab resolves four participation scopes on the request's connection. Two queries in
 * flight at once are the node-postgres warning (`client.query() when the client is already executing
 * a query`).
 */
async function testRelationsScopesRunOneAfterTheOther() {
  let busy = 0;
  let queries = 0;
  const manager = {
    query: async () => {
      if (busy > 0) throw new Error('client.query() when the client is already executing a query');
      busy += 1;
      try {
        await new Promise((resolve) => setImmediate(resolve));
        queries += 1;
        return [{ role_id: '11111111-1111-4111-8111-111111111111', role_name: 'administrator', level: 'admin' }];
      } finally {
        busy -= 1;
      }
    },
  };
  let received: { scopes?: unknown } | undefined;
  const relations = {
    getRelations: async (_id: string, context: { scopes?: unknown }) => {
      received = context;
      return { ok: true };
    },
  };
  const controller = new ApplicationsController(
    null as any, null as any, null as any, null as any, null as any, null as any, null as any, null as any, relations as any, null as any,
  );
  const result = await controller.getRelations('app-1', {
    manager,
    tenantId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    isAdmin: false,
    permissions: { applications: 'reader' },
  } as any);
  assert.deepEqual(result, { ok: true });
  assert.equal(queries, 4, 'one role read per scope');
  assert.ok(received?.scopes);
}

(async () => {
  await testApplicationWritesNeedAVisibleApplication();
  await testInterfaceWritesNeedAnUnrestrictedReader();
  await testImageImportsCheckTheRecordFirst();
  await testRelationsScopesRunOneAfterTheOther();
  console.log('integrated-document-write-visibility.spec: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
