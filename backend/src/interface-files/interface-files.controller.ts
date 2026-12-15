import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { requestContextMissing } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { csvExportBody } from '../common/csv/send-csv-export';
import { languageOf } from '../common/csv-sheet/request-options';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { InterfaceTargetModelGuard } from '../common/feature-gates';
import { parseExportFormat } from '../common/xlsx/format';
import { InterfacesService } from '../interfaces/services/interfaces.service';
import { exportInterfaceFile } from './interface-file-export';

/**
 * The interface file. Closed (403 `FEATURE_DISABLED`, before authentication and rights) until the
 * interface model opens. Applications reader; a restricted Business Contributor is refused.
 */
@UseGuards(InterfaceTargetModelGuard, JwtAuthGuard)
@Controller('interface-files')
export class InterfaceFilesController {
  constructor(private readonly interfaces: InterfacesService) {}

  /** The interfaces the list's filters and the usage reads' instance selection keep, as CSV or a one-sheet workbook. */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('export')
  async export(@Query() query: Record<string, unknown>, @Res() res: Response, @Tenant() ctx: TenantRequest) {
    if (!ctx.manager) throw requestContextMissing('The request has no transaction.');
    const format = parseExportFormat(query.format);
    const language = await languageOf(ctx.manager, ctx.tenantId, ctx.userId || null, query.language);
    res.send(await csvExportBody(res, await exportInterfaceFile(ctx.manager, ctx, this.interfaces, query, language, format)));
  }
}
