import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { recordImport } from '../audit/import-events.interceptor';
import { moduleRightRequired } from '../auth/module-right-required';
import type { TenantRequest } from '../common/decorators/tenant.decorator';
import { canReadResource } from '../common/record-usages';
import { assertLinkedRecordsReadable, readableLinkedItems, removableLinks } from '../common/relations/linked-reads';
import { analyzeAfterLargeImport } from './budget-import-statistics';
import { canCreateSuppliers, readableLists, type BudgetFileService } from './budget-file/budget-file.service';
import { importAnalyzeTables, type BudgetFileAudit, type BudgetFileFreeze } from './budget-file/import-file';
import type { BudgetFileScope } from './budget-file/types';
import { budgetFileChoices } from './budget-file/upload';
import type { CapexItemsService, SpendItemsService } from './spend-items.service';

/**
 * The bodies of the routes of one budget line that more than one family of routes serves: the
 * OPEX routes (`/spend-items`), the CAPEX aliases (`/capex-items`) and the neutral routes
 * (`/budget-lines`), each on the item service of the line's nature. `resolve` gives the line's id
 * and the service of its nature, once the checks that come before any read have passed.
 */

type ItemService = SpendItemsService;

/** The line a route names, and the item service of its nature. */
export type LineTarget = { id: string; svc: ItemService };

/** `:id/projects/bulk-replace`: only the links to projects the person reads may leave; the answer names no other project. */
export async function replaceLineProjects(resolve: () => Promise<LineTarget>, projectIds: string[], ctx: TenantRequest) {
  await assertLinkedRecordsReadable(ctx, 'projects', projectIds);
  const { id, svc } = await resolve();
  const stored = (await svc.listProjects(id, { manager: ctx.manager })).items.map((row: { id: string }) => row.id);
  const removable = await removableLinks(ctx, 'projects', stored);
  const answer = await svc.bulkReplaceProjects(id, projectIds, { manager: ctx.manager, removable, userId: ctx.userId || null });
  return { ...answer, items: await readableLinkedItems(ctx, 'projects', answer.items) };
}

/**
 * `:id/applications/bulk-replace`: as the line's Relations tab, applications of the person's
 * participation only, and the links to the applications they do not read stay.
 */
export async function replaceLineApplications(resolve: () => Promise<LineTarget>, applicationIds: string[], ctx: TenantRequest) {
  await assertLinkedRecordsReadable(ctx, 'applications', applicationIds);
  const { id, svc } = await resolve();
  const stored = (await svc.listApplications(id, { manager: ctx.manager })).items.map((row: { id: string }) => row.id);
  const removable = await removableLinks(ctx, 'applications', stored);
  const answer = await svc.bulkReplaceApplications(id, applicationIds, ctx.userId || null, { manager: ctx.manager, removable });
  return { ...answer, items: await readableLinkedItems(ctx, 'applications', answer.items) };
}

/** `:id/technologies`: the section is null without the right to read the infrastructure. */
export async function lineTechnologies(svc: ItemService, id: string, ctx: TenantRequest) {
  const list = await svc.listTechnologies(id, { manager: ctx.manager });
  return canReadResource(ctx, 'infrastructure') ? list : { items: null };
}

/** `:id/technologies/bulk-replace`: a set the caller cannot read is never replaced (an empty list would remove every link). */
export async function replaceLineTechnologies(resolve: () => Promise<LineTarget>, technologyIds: string[], ctx: TenantRequest) {
  if (!canReadResource(ctx, 'infrastructure')) throw moduleRightRequired('infrastructure', 'reader', 'You cannot read technologies.');
  const { id, svc } = await resolve();
  return svc.bulkReplaceTechnologies(id, technologyIds, ctx.userId || null, { manager: ctx.manager });
}

/** `:id/yearly-totals`: the four years before the current one to the next when `from` or `to` is not a year. */
export function lineYearlyTotals(svc: ItemService, id: string, from: string, to: string, ctx: TenantRequest) {
  const Y = new Date().getFullYear();
  const fromY = Number.parseInt(from, 10);
  const toY = Number.parseInt(to, 10);
  return svc.yearlyTotals(id, Number.isFinite(fromY) ? fromY : Y - 3, Number.isFinite(toY) ? toY : Y + 1, { manager: ctx.manager });
}

/** The query and body fields of the budget file's preflight and load. */
export type BudgetFileRouteInput = {
  language: string;
  dateOrder: string;
  decimalMark: string;
  createSuppliers: string;
  choices: unknown;
};

function budgetFileCaller(ctx: TenantRequest) {
  return { manager: ctx.manager as EntityManager, tenantId: ctx.tenantId, userId: ctx.userId || null };
}

function budgetFileOptions(input: BudgetFileRouteInput, ctx: TenantRequest) {
  return {
    language: input.language,
    dateOrder: input.dateOrder,
    decimalMark: input.decimalMark,
    createSuppliers: input.createSuppliers === 'true' || input.createSuppliers === '1',
    canCreateSuppliers: canCreateSuppliers(ctx),
    ...readableLists(ctx),
    matching: { choices: budgetFileChoices(input.choices) },
  };
}

/** `budget-file/preflight`: `scope`, the nature of the rows that name none. */
export function preflightBudgetFileRoute(budgetFile: BudgetFileService, scope: BudgetFileScope, file: Express.Multer.File, input: BudgetFileRouteInput, ctx: TenantRequest) {
  if (!file?.buffer) throw new BadRequestException('Choose a file.');
  return budgetFile.preflight(scope, file.buffer, budgetFileCaller(ctx), budgetFileOptions(input, ctx));
}

/** `budget-file/import`. `analyzeAfterLargeImport` is the last call, after the import row. */
export async function importBudgetFileRoute(
  budgetFile: BudgetFileService,
  scope: BudgetFileScope,
  file: Express.Multer.File,
  snapshot: string,
  input: BudgetFileRouteInput,
  deps: { opex: SpendItemsService; capex: CapexItemsService; audit: BudgetFileAudit; freeze: BudgetFileFreeze },
  ctx: TenantRequest,
  req: any,
) {
  if (!file?.buffer) throw new BadRequestException('Choose a file.');
  const result = await budgetFile.importFile(scope, file.buffer, snapshot, budgetFileCaller(ctx), budgetFileOptions(input, ctx), {
    items: { opex: deps.opex, capex: deps.capex }, audit: deps.audit, freeze: deps.freeze,
  });
  // Its import row first: above the threshold, the ANALYZE commits the request.
  await recordImport(req, result);
  await analyzeAfterLargeImport(req, importAnalyzeTables(scope, result), result);
  return result;
}
