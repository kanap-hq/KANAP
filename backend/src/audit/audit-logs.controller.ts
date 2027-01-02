import { BadRequestException, Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { contentDisposition } from '../common/content-disposition';
import { csvExportBody } from '../common/csv/send-csv-export';
import { parseExportFormat } from '../common/xlsx/format';
import { zipOneFile } from '../common/zip-stream';
import { completeExport } from './export-events.interceptor';
import { Tenant, TenantRequest } from '../common/decorators';
import { RATE_LIMITS } from '../common/rate-limit';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { LongRunningRequest } from '../common/request-db-timeouts';
import { ClientAbortedError } from '../common/request-finalizer.middleware';
import { AUDIT_LOG_EXPORT_TRUNCATED_HEADER, AuditLogsService } from './audit-logs.service';
import { ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import { incidentViewerFromContext } from '../incidents/incident-visibility';

/**
 * Writes one part of a streamed answer and waits until the client has taken it when the socket's
 * buffer is full, so a slow client holds back the next database read instead of filling memory.
 * Rejects with ClientAbortedError when the connection is gone.
 */
function writePart(res: Response, part: string | Buffer): Promise<void> {
  if (res.destroyed || res.writableEnded) return Promise.reject(new ClientAbortedError());
  if (res.write(part)) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const settle = (error?: Error) => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      if (error) reject(error);
      else resolve();
    };
    const onDrain = () => settle();
    const onClose = () => settle(new ClientAbortedError());
    res.once('drain', onDrain);
    res.once('close', onClose);
  });
}

/**
 * Admin › Audit log: every route reads, at `organization:reader`, and every route is reserved to
 * people with access to all data (the log shows the before and after of every table). The rows of
 * a label closed by a right (`right-closed-labels.ts`: the daily rates) are left out of the four
 * reads for whoever lacks that right.
 */
@ReservedToUnscopedDataAccess()
@UseGuards(JwtAuthGuard)
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly svc: AuditLogsService) {}

  @UseGuards(PermissionGuard)
  @RequireLevel('organization', 'reader')
  @Get()
  list(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return this.svc.list(query, {
      manager: ctx.manager,
      tenantId: ctx.tenantId,
      viewer: incidentViewerFromContext(ctx),
      reader: { userId: ctx.userId, isAdmin: ctx.isAdmin, permissions: ctx.permissions },
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('organization', 'reader')
  @Get('filter-values')
  listFilterValues(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return this.svc.listFilterValues(query, {
      manager: ctx.manager,
      tenantId: ctx.tenantId,
      viewer: incidentViewerFromContext(ctx),
      reader: { userId: ctx.userId, isAdmin: ctx.isAdmin, permissions: ctx.permissions },
    });
  }

  // The list's rows as a CSV file, that file in a ZIP archive, or a workbook (`format`), same query as
  // `GET /audit-logs`. Declared before ':id'. Recorded in the audit log itself, like every `/export`
  // route (export-events.interceptor.ts), with the format and the row count, written before the file is
  // read: the export's own row in the file carries them. The CSV, zipped or not, holds every row: it is
  // written to the client batch by batch while the request's tenant transaction stays open: the handler
  // returns, and the transaction is committed, after the last part. The workbook stops at the row limit
  // and is written batch by batch, then sent.
  @UseGuards(PermissionGuard, RateLimitGuard)
  @RequireLevel('organization', 'reader')
  @Throttle({ default: RATE_LIMITS.documentExport })
  // Counting and sorting a log of millions of rows may take more than the default 30 s of a statement.
  @LongRunningRequest({ statementTimeoutMs: 120_000 })
  @Get('export')
  async export(
    @Query() query: any,
    @Tenant() ctx: TenantRequest,
    @Res() res: Response,
  ): Promise<void> {
    if (!ctx.manager) throw new BadRequestException('The audit log export needs a tenant.');
    const format = parseExportFormat(query?.format, ['zip']);
    const opts = {
      manager: ctx.manager,
      tenantId: ctx.tenantId,
      viewer: incidentViewerFromContext(ctx),
      reader: { userId: ctx.userId, isAdmin: ctx.isAdmin, permissions: ctx.permissions },
    };
    if (format === 'xlsx') {
      const file = await this.svc.exportXlsx(query, opts);
      if (file.truncated) res.setHeader(AUDIT_LOG_EXPORT_TRUNCATED_HEADER, String(file.limit));
      res.send(await csvExportBody(res, file));
      return;
    }
    const result = await this.svc.exportCsv(query, opts);
    const zipped = format === 'zip';
    res.setHeader('Content-Type', zipped ? 'application/zip' : 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', contentDisposition(zipped ? result.filename.replace(/\.csv$/, '.zip') : result.filename));
    await completeExport(res, { rows: result.rows });
    try {
      for await (const part of zipped ? zipOneFile(result.filename, result.chunks) : result.chunks) await writePart(res, part);
    } catch (error) {
      // The status went out with the first part, so the answer can no longer become an error:
      // closing the connection marks the file as incomplete for the client. The error still
      // rolls the request back and reaches the exception filter, which logs it.
      if (res.headersSent) res.destroy();
      throw error;
    }
    res.end();
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('organization', 'reader')
  @Get(':id')
  getById(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.getById(id, {
      manager: ctx.manager,
      tenantId: ctx.tenantId,
      viewer: incidentViewerFromContext(ctx),
      // The names of the records the entry refers to follow the reader's module rights.
      reader: { userId: ctx.userId, isAdmin: ctx.isAdmin, permissions: ctx.permissions },
    });
  }
}
