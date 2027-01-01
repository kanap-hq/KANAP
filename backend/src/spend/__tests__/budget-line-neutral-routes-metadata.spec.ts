import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, HTTP_CODE_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { REQUIRE_LEVEL_KEY, READ_ONLY_ROUTE_KEY } from '../../auth/require-level.decorator';
import { RESERVED_TO_UNSCOPED_DATA_ACCESS_KEY } from '../../data-access/reserved-operations';
import { IMPORT_ROUTE_METADATA } from '../../audit/security-events';
import { REQUEST_DB_TIMEOUTS_KEY } from '../../common/request-db-timeouts';
import { ApplicationsController } from '../../applications/applications.controller';
import { AssetsController } from '../../assets/assets.controller';
import { BudgetLineContractsController } from '../../contracts/budget-line-contracts.controller';
import { PortfolioProjectsController } from '../../portfolio/portfolio-projects.controller';
import { PortfolioRequestsController } from '../../portfolio/portfolio-requests.controller';
import { BudgetLineChildrenController } from '../budget-line-children.controller';
import { BudgetLineTasksController } from '../budget-line-tasks.controller';
import { BudgetLineVersionsController } from '../budget-line-versions.controller';
import { BudgetLinesController } from '../budget-lines.controller';
import { SpendItemsController } from '../spend-items.controller';

/**
 * The access rules of the neutral budget line routes, read from the handlers' metadata: method,
 * path, guards, required level, read only, reserved to people with access to all data, file
 * upload, rate limit, HTTP code, import audit and long-running timeouts. A table written by hand,
 * so that a guard or a level that moves fails here before it reaches a person.
 */

type Snapshot = {
  method: string;
  path: string;
  guards: string[];
  level: string | null;
  readOnly: boolean;
  reserved: boolean;
  interceptors: string[];
  rateLimit: string[];
  httpCode: number;
  importRoute: unknown;
  longRunning: boolean;
};

const joinPath = (...parts: string[]) => '/' + parts.flatMap((part) => part.split('/')).filter(Boolean).join('/');

/** A file interceptor reads as `file:<field>:<size limit>`: Nest builds it as a mixin with a random name. */
function interceptorName(interceptor: any): string {
  if (!String(interceptor.prototype?.intercept ?? '').includes('this.multer.single')) return interceptor.name;
  const instance = new interceptor({});
  const limit = instance.multer?.limits?.fileSize;
  let field: string | undefined;
  instance.multer = { single: (name: string) => { field = name; throw new Error('stop'); } };
  instance.intercept({ switchToHttp: () => ({ getRequest: () => ({}), getResponse: () => ({}) }) }, {}).catch(() => undefined);
  return `file:${field}:${limit}`;
}

function snapshot(controller: any, handlerName: string): Snapshot {
  const handler = controller.prototype[handlerName];
  assert.equal(typeof handler, 'function', `${controller.name}.${handlerName} exists`);
  const meta = (key: string) => Reflect.getMetadata(key, handler);
  const method = RequestMethod[meta(METHOD_METADATA)];
  const level = meta(REQUIRE_LEVEL_KEY);
  const throttles = Reflect.getMetadataKeys(handler)
    .filter((key) => typeof key === 'string' && key.startsWith('THROTTLER:'))
    .filter((key) => meta(key) !== undefined)
    .map((key) => `${key}=${typeof meta(key) === 'function' ? `fn:${meta(key).name}` : meta(key)}`)
    .sort();
  return {
    method,
    path: joinPath(Reflect.getMetadata(PATH_METADATA, controller), meta(PATH_METADATA)),
    guards: [...(Reflect.getMetadata(GUARDS_METADATA, controller) ?? []), ...(meta(GUARDS_METADATA) ?? [])].map((guard: any) => guard.name),
    level: level ? `${level.resource}:${level.level}` : null,
    readOnly: meta(READ_ONLY_ROUTE_KEY) === true,
    reserved: meta(RESERVED_TO_UNSCOPED_DATA_ACCESS_KEY) === true,
    interceptors: (meta(INTERCEPTORS_METADATA) ?? []).map(interceptorName),
    rateLimit: throttles,
    httpCode: meta(HTTP_CODE_METADATA) ?? (method === 'POST' ? 201 : 200),
    importRoute: meta(IMPORT_ROUTE_METADATA) ?? null,
    longRunning: meta(REQUEST_DB_TIMEOUTS_KEY) != null,
  };
}

const AUTH = ['JwtAuthGuard', 'PermissionGuard'];
/** The tasks right, then the budget's (`tasks/record-tasks-access.ts`). */
const TASK_GUARDS = [...AUTH, 'RecordTasksGuard'];
const SHARE_GUARDS = ['JwtAuthGuard', 'PermissionGuard', 'ShareRateLimitGuard'];
const SHARE_LIMIT = ['THROTTLER:KEY_GENERATORdefault=fn:shareLinkRateLimitKey', 'THROTTLER:LIMITdefault=30', 'THROTTLER:TTLdefault=3600000'];
const BUDGET_FILE = ['BudgetFileSizeInterceptor', 'file:file:FILE_SIZE'];
const ATTACHMENT = ['file:file:FILE_SIZE'];
/**
 * The one interceptor of a share route: `ShareRateLimit()` places it, and it writes the `share` row
 * of the audit log (`audit/share-events.interceptor.ts`). Every other route here expects none.
 */
const SHARE_INTERCEPTOR = ['ShareEventsInterceptor'];

type Row = Partial<Snapshot> & Pick<Snapshot, 'method' | 'path' | 'level'>;
type Route = { controller: any; handler: string; expected: Row };

const route = (controller: any, handler: string, expected: Row): Route => ({ controller, handler, expected });
const C = BudgetLineChildrenController;
const V = BudgetLineVersionsController;

/** Every route the neutral paths added, and the list routes, which also take `nature=capex|opex`. */
const ROUTES: Route[] = [
  route(BudgetLinesController, 'summary', { method: 'GET', path: '/budget-lines/summary', level: 'budget:reader' }),
  route(BudgetLinesController, 'summaryFilterValues', { method: 'GET', path: '/budget-lines/summary/filter-values', level: 'budget:reader' }),
  route(BudgetLinesController, 'summaryIds', { method: 'GET', path: '/budget-lines/summary/ids', level: 'budget:reader' }),
  route(BudgetLinesController, 'summaryNeighbors', { method: 'GET', path: '/budget-lines/summary/neighbors', level: 'budget:reader' }),
  route(BudgetLinesController, 'summaryTotals', { method: 'GET', path: '/budget-lines/summary/totals', level: 'budget:reader' }),
  route(BudgetLinesController, 'summaryAggregate', { method: 'POST', path: '/budget-lines/summary/aggregate', level: 'budget:reader', readOnly: true, httpCode: 200 }),
  route(BudgetLinesController, 'exportBudgetFile', { method: 'GET', path: '/budget-lines/budget-file/export', level: 'budget:admin', readOnly: true, longRunning: true }),
  route(BudgetLinesController, 'delete', { method: 'DELETE', path: '/budget-lines/:id', level: 'budget:admin', reserved: true }),
  route(C, 'preflightBudgetFile', { method: 'POST', path: '/budget-lines/budget-file/preflight', level: 'budget:admin', readOnly: true, interceptors: BUDGET_FILE, httpCode: 200, longRunning: true }),
  route(C, 'importBudgetFile', { method: 'POST', path: '/budget-lines/budget-file/import', level: 'budget:admin', interceptors: BUDGET_FILE, httpCode: 200, importRoute: { list: 'budget_lines' }, longRunning: true }),
  route(C, 'downloadAttachment', { method: 'GET', path: '/budget-lines/attachments/:attachmentId', level: 'budget:reader' }),
  route(C, 'deleteAttachment', { method: 'PATCH', path: '/budget-lines/attachments/:attachmentId/delete', level: 'budget:member' }),
  route(C, 'listAttachments', { method: 'GET', path: '/budget-lines/:id/attachments', level: 'budget:reader' }),
  route(C, 'uploadAttachment', { method: 'POST', path: '/budget-lines/:id/attachments', level: 'budget:member', interceptors: ATTACHMENT }),
  route(C, 'yearlyTotals', { method: 'GET', path: '/budget-lines/:id/yearly-totals', level: 'budget:reader' }),
  route(C, 'meta', { method: 'GET', path: '/budget-lines/:id/meta', level: 'budget:reader' }),
  route(C, 'relationCounts', { method: 'GET', path: '/budget-lines/:id/relation-counts', level: 'budget:reader' }),
  route(C, 'share', { method: 'POST', path: '/budget-lines/:id/share', level: 'budget:reader', guards: SHARE_GUARDS, rateLimit: SHARE_LIMIT, interceptors: SHARE_INTERCEPTOR }),
  route(C, 'listLinks', { method: 'GET', path: '/budget-lines/:id/links', level: 'budget:reader' }),
  route(C, 'createLink', { method: 'POST', path: '/budget-lines/:id/links', level: 'budget:member' }),
  route(C, 'updateLink', { method: 'PATCH', path: '/budget-lines/:id/links/:linkId', level: 'budget:member' }),
  route(C, 'deleteLink', { method: 'DELETE', path: '/budget-lines/:id/links/:linkId', level: 'budget:member' }),
  route(C, 'listContacts', { method: 'GET', path: '/budget-lines/:id/contacts', level: 'budget:reader' }),
  route(C, 'attachContact', { method: 'POST', path: '/budget-lines/:id/contacts', level: 'budget:member' }),
  route(C, 'detachContact', { method: 'DELETE', path: '/budget-lines/:id/contacts/:linkId', level: 'budget:member' }),
  route(C, 'syncContactsFromSupplier', { method: 'POST', path: '/budget-lines/:id/contacts/sync-from-supplier', level: 'budget:member' }),
  route(C, 'bulkReplaceProjects', { method: 'POST', path: '/budget-lines/:id/projects/bulk-replace', level: 'budget:member' }),
  route(C, 'bulkReplaceApplications', { method: 'POST', path: '/budget-lines/:id/applications/bulk-replace', level: 'budget:member' }),
  route(C, 'listTechnologies', { method: 'GET', path: '/budget-lines/:id/technologies', level: 'budget:reader' }),
  route(C, 'bulkReplaceTechnologies', { method: 'POST', path: '/budget-lines/:id/technologies/bulk-replace', level: 'budget:member' }),
  route(C, 'changeTypeCheck', { method: 'GET', path: '/budget-lines/:id/change-type/check', level: 'budget:member' }),
  route(C, 'changeType', { method: 'POST', path: '/budget-lines/:id/change-type', level: 'budget:member', httpCode: 200 }),
  route(V, 'listForItem', { method: 'GET', path: '/budget-lines/:id/versions', level: 'budget:reader' }),
  route(V, 'createForItem', { method: 'POST', path: '/budget-lines/:id/versions', level: 'budget:member' }),
  route(V, 'updateForItem', { method: 'PATCH', path: '/budget-lines/:id/versions', level: 'budget:member' }),
  route(V, 'upsertAmounts', { method: 'POST', path: '/budget-lines/versions/:versionId/amounts/bulk-upsert', level: 'budget:member' }),
  route(V, 'upsertAllocations', { method: 'POST', path: '/budget-lines/versions/:versionId/allocations/bulk-upsert', level: 'budget:member' }),
  route(V, 'putAllocations', { method: 'PUT', path: '/budget-lines/versions/:versionId/allocations', level: 'budget:member' }),
  route(V, 'listAllocations', { method: 'GET', path: '/budget-lines/versions/:versionId/allocations', level: 'budget:reader' }),
  route(V, 'listAmounts', { method: 'GET', path: '/budget-lines/versions/:versionId/amounts', level: 'budget:reader' }),
  route(BudgetLineTasksController, 'list', { method: 'GET', path: '/budget-lines/:id/tasks', level: 'tasks:reader', guards: TASK_GUARDS }),
  route(BudgetLineTasksController, 'create', { method: 'POST', path: '/budget-lines/:id/tasks', level: 'tasks:member', guards: TASK_GUARDS }),
  route(BudgetLineTasksController, 'update', { method: 'PATCH', path: '/budget-lines/:id/tasks', level: 'tasks:member', guards: TASK_GUARDS }),
  route(BudgetLineContractsController, 'list', { method: 'GET', path: '/budget-lines/:id/contracts', level: 'budget:reader' }),
  route(BudgetLineContractsController, 'bulkReplace', { method: 'POST', path: '/budget-lines/:id/contracts/bulk-replace', level: 'budget:member' }),
  route(ApplicationsController, 'listLinkedBudgetLines', { method: 'GET', path: '/applications/:id/budget-lines', level: 'applications:reader' }),
  route(ApplicationsController, 'bulkReplaceLinkedBudgetLines', { method: 'POST', path: '/applications/:id/budget-lines/bulk-replace', level: 'applications:member' }),
  route(AssetsController, 'listLinkedBudgetLines', { method: 'GET', path: '/assets/:id/budget-lines', level: 'infrastructure:reader' }),
  route(AssetsController, 'replaceLinkedBudgetLines', { method: 'POST', path: '/assets/:id/budget-lines', level: 'infrastructure:member' }),
  route(PortfolioProjectsController, 'bulkReplaceBudgetLines', { method: 'POST', path: '/portfolio/projects/:id/budget-lines/bulk-replace', level: 'portfolio_projects:contributor' }),
  route(PortfolioRequestsController, 'bulkReplaceBudgetLines', { method: 'POST', path: '/portfolio/requests/:id/budget-lines/bulk-replace', level: 'portfolio_requests:member' }),
];

function expectedSnapshot(row: Row): Snapshot {
  return {
    guards: AUTH,
    readOnly: false,
    reserved: false,
    interceptors: [],
    rateLimit: [],
    httpCode: row.method === 'POST' ? 201 : 200,
    importRoute: null,
    longRunning: false,
    ...row,
  };
}

const sizes = (snap: Snapshot) => ({ ...snap, interceptors: snap.interceptors.map((name) => name.replace(/^(file:[^:]*):\d+$/, '$1:FILE_SIZE')) });

function testNeutralRoutesMatchTheTable() {
  const failures = ROUTES.flatMap(({ controller, handler, expected }) => {
    const actual = sizes(snapshot(controller, handler));
    const wanted = expectedSnapshot(expected);
    const differs = (Object.keys(wanted) as Array<keyof Snapshot>).filter((key) => JSON.stringify(actual[key]) !== JSON.stringify(wanted[key]));
    return differs.map((key) => `${controller.name}.${handler} ${key}: ${JSON.stringify(actual[key])}, expected ${JSON.stringify(wanted[key])}`);
  });
  assert.deepEqual(failures, [], `the neutral routes differ from the table:\n${failures.join('\n')}`);
  console.log(`  ${ROUTES.length} neutral routes match the table: OK`);
}

function testFileSizeLimits() {
  const limit = (controller: any, handler: string) => snapshot(controller, handler).interceptors.find((name) => name.startsWith('file:'));
  assert.equal(limit(C, 'preflightBudgetFile'), limit(SpendItemsController, 'preflightBudgetFile'));
  assert.equal(limit(C, 'importBudgetFile'), limit(SpendItemsController, 'importBudgetFile'));
  assert.equal(limit(C, 'uploadAttachment'), limit(SpendItemsController, 'uploadAttachment'));
  assert.match(limit(C, 'uploadAttachment') ?? '', /^file:file:\d+$/, 'an attachment upload has a size limit');
  console.log('  file size limits match the OPEX routes: OK');
}

function run() {
  testNeutralRoutesMatchTheTable();
  testFileSizeLimits();
  console.log('budget-line-neutral-routes-metadata.spec: ok');
}

run();
