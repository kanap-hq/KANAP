import type { Response } from 'express';
import type { EntityManager } from 'typeorm';
import { completeExport } from '../../audit/export-events.interceptor';
import { contentDisposition } from '../../common/content-disposition';
import type { TenantRequest } from '../../common/decorators/tenant.decorator';
import { parseExportFormat } from '../../common/xlsx';
import { DATA_ACCESS_HEADER } from '../../data-access/data-access';
import type { BudgetFileExport, BudgetFileService } from './budget-file.service';
import { exportListQuery } from './export-file';
import type { BudgetFileExportScope } from './types';

/**
 * The file of the budget file export routes (`/spend-items`, `/budget-lines` with or without
 * `nature`): the ids of the list's state, read by `listIds` (the list of the route's scope,
 * with the caller's access), then the file of `scope` on them, its headers set on `res` and its
 * body returned: the route sends it (`res.send(await budgetFileExportBody(...))`).
 */
export async function budgetFileExportBody(
  budgetFile: BudgetFileService,
  scope: BudgetFileExportScope,
  listIds: (listQuery: Record<string, unknown>) => Promise<{ ids: string[] }>,
  query: Record<string, string>,
  res: Response,
  ctx: TenantRequest,
): Promise<string | Buffer> {
  const format = parseExportFormat(query.format);
  const listQuery = exportListQuery(query, query.all === 'true' || query.all === '1');
  const { ids } = await listIds(listQuery);
  const exported = await budgetFile.exportFile(scope, ids, {
    manager: ctx.manager as EntityManager,
    tenantId: ctx.tenantId,
    userId: ctx.userId || null,
  }, {
    language: query.language,
    amountYears: query.amountYears,
    columns: query.columns,
    detail: query.detail,
    format,
  });
  return budgetFileBody(res, exported);
}

/**
 * The headers of the three budget file export routes (`GET …/budget-file/export`), and the body
 * they send: `res.send(await budgetFileBody(res, exported))`. Before the body goes out, the export
 * row of the audit log gets the format and the number of lines the file holds (completeExport).
 */
export async function budgetFileBody(res: Response, exported: BudgetFileExport): Promise<string | Buffer> {
  res.setHeader('Content-Type', exported.contentType);
  res.setHeader('Content-Disposition', contentDisposition(exported.filename));
  // A limited person's file holds the lines of their access: the dialog says "Calculated on your access".
  if (exported.dataAccessLimited) res.setHeader(DATA_ACCESS_HEADER, 'limited');
  await completeExport(res, { rows: exported.rows });
  return exported.content;
}
