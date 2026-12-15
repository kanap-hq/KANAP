import { Body, Controller, Get, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ImportRoute } from '../audit/security-events';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { requestContextMissing } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { csvExportBody } from '../common/csv/send-csv-export';
import { BULK_WRITE_TIMEOUTS, LongRunningRequest } from '../common/request-db-timeouts';
import { languageOf } from '../common/csv-sheet/request-options';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { InterfaceTargetModelGuard } from '../common/feature-gates';
import { parseExportFormat } from '../common/xlsx/format';
import { InterfaceFileExportService } from './interface-file-export';
import { InterfaceFileSizeInterceptor, interfaceFileMulterOptions } from './interface-file-import';
import { InterfaceFileLoadService } from './interface-file-load';

/**
 * The interface file. Closed (403 `FEATURE_DISABLED`, before authentication and rights) until the
 * interface model opens. Export: applications reader; import: applications member. A restricted Business
 * Contributor is refused.
 */
@UseGuards(InterfaceTargetModelGuard, JwtAuthGuard)
@Controller('interface-files')
export class InterfaceFilesController {
  constructor(private readonly files: InterfaceFileExportService, private readonly loads: InterfaceFileLoadService) {}

  /** The interfaces the list's filters and the usage reads' instance selection keep, as CSV or a one-sheet workbook. */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('export')
  async export(@Query() query: Record<string, unknown>, @Res() res: Response, @Tenant() ctx: TenantRequest) {
    if (!ctx.manager) throw requestContextMissing('The request has no transaction.');
    const format = parseExportFormat(query.format);
    const language = await languageOf(ctx.manager, ctx.tenantId, ctx.userId || null, query.language);
    res.send(await csvExportBody(res, await this.files.exportInterfaceFile(ctx.manager, ctx, query, language, format)));
  }

  /**
   * The check of an interface file (`dryRun`, by default): its effect and fingerprint, nothing written. The load
   * (`dryRun=false`) sends the same file and the check's `fingerprint` field; the import entry is written on a load only.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @ImportRoute('interface_files')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @Post('import')
  @UseInterceptors(InterfaceFileSizeInterceptor, FileInterceptor('file', interfaceFileMulterOptions))
  async import(
    @UploadedFile() file: Express.Multer.File,
    @Query('dryRun') dryRunRaw: string | undefined,
    @Query('language') languageRaw: string | undefined,
    @Body('fingerprint') fingerprint: string | undefined,
    @Tenant() ctx: TenantRequest,
  ) {
    if (!ctx.manager) throw requestContextMissing('The request has no transaction.');
    const language = await languageOf(ctx.manager, ctx.tenantId, ctx.userId || null, languageRaw);
    const dryRun = String(dryRunRaw ?? 'true').toLowerCase() !== 'false';
    return this.loads.importFile(ctx.manager, ctx, file, language, { dryRun, fingerprint: typeof fingerprint === 'string' && fingerprint ? fingerprint : null });
  }
}
