import { ImportRoute } from '../audit/security-events';
import { exportListQuery } from '../common/pagination';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  InternalServerErrorException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireAnyLevel, RequireLevel } from '../auth/require-level.decorator';
import { languageOf, parseDateOrder, parseDecimalMark } from '../common/csv-sheet';
import { Tenant, TenantRequest } from '../common/decorators';
import { csvImportMulterOptions } from '../common/upload';
import { AnalyticsCategoriesCsvService } from './analytics-categories-csv.service';
import { AnalyticsCategoriesService } from './analytics-categories.service';
import { AnalyticsContext } from './analytics-context';
import { isForced } from './analytics-forced-delete';
import { lookupAnalyticsValues } from '../common/lookup/reference-lookups';
import {
  AnalyticsCategoryBulkDeleteDto,
  AnalyticsCategoryCreateDto,
  AnalyticsCategoryFromLineDto,
  AnalyticsCategoryReorderDto,
  AnalyticsCategoryUpdateDto,
  AnalyticsLinkedValueDto,
} from './dto/analytics.dto';
import { AnalyticsLinkedValuesService } from './analytics-linked-values.service';
import { LongRunningRequest, BULK_WRITE_TIMEOUTS } from '../common/request-db-timeouts';
import { ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import { csvExportFormat } from '../common/csv/csv-export.service';
import { csvExportBody } from '../common/csv/send-csv-export';
import { cancelCreation, readCreationChanges, withCreationToken } from '../common/creation/creation-routes';

export function analyticsContext(ctx: TenantRequest): AnalyticsContext {
  if (!ctx.manager) throw new InternalServerErrorException('Missing request transaction.');
  return { manager: ctx.manager, tenantId: ctx.tenantId, userId: ctx.userId || null };
}

/** Item forms, lists and budget reports read the values without access to the page. */
export const ANALYTICS_READERS = [
  { resource: 'analytics', level: 'reader' as const },
  { resource: 'budget', level: 'reader' as const },
  { resource: 'reporting', level: 'reader' as const },
];

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('analytics-categories')
export class AnalyticsCategoriesController {
  constructor(
    private readonly svc: AnalyticsCategoriesService,
    private readonly csv: AnalyticsCategoriesCsvService,
    private readonly linked: AnalyticsLinkedValuesService,
  ) {}

  @RequireAnyLevel(ANALYTICS_READERS)
  @Get()
  list(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return this.svc.listWithUsage(query, analyticsContext(ctx));
  }

  // Picker search within one dimension (`axis_id`) and hydration (`ids`); see common/lookup.
  @RequireAnyLevel(ANALYTICS_READERS)
  @Get('lookup')
  lookup(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return lookupAnalyticsValues({ manager: ctx.manager, tenantId: ctx.tenantId }, query);
  }

  @RequireAnyLevel(ANALYTICS_READERS)
  @Get('ids')
  listIds(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return this.svc.listIds(query, analyticsContext(ctx));
  }

  @RequireLevel('analytics', 'admin')
  @Get('export')
  async export(
    @Query('scope') scopeRaw: string,
    @Query('language') languageRaw: string | undefined,
    @Query() query: any,
    @Res() res: Response,
    @Tenant() ctx: TenantRequest,
  ) {
    const scope = scopeRaw === 'template' ? 'template' : scopeRaw == null || scopeRaw === 'data' ? 'data' : null;
    if (!scope) throw new BadRequestException("scope must be 'data' or 'template'.");
    const format = csvExportFormat(query?.format, scope);
    const caller = analyticsContext(ctx);
    const language = await languageOf(caller.manager, caller.tenantId, caller.userId ?? null, languageRaw);
    const file = await this.csv.exportCsv(scope, caller, language, exportListQuery(query), format);
    res.send(await csvExportBody(res, file));
  }

  // The order of one dimension's values (same permission as PATCH :id), before the `:id` routes.
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'member')
  @Post('reorder')
  reorder(@Body() body: AnalyticsCategoryReorderDto, @Tenant() ctx: TenantRequest) {
    const context = analyticsContext(ctx);
    return this.svc.reorder(body?.axis_id, body?.value_ids, context.userId, context);
  }

  /**
   * The line's picker (planning/data-scoped-access spec §3.5, §7.7): finds the value of `name` in a
   * dimension with open values, or creates it, for a person who may modify the line (`line_id`) or
   * place a new one (`paying_company_id`, `cost_center_id`). Not reserved: the open values are the
   * exception to the dimension values reserved to unscoped persons (`isReservedDimensionValueWrite`).
   */
  @RequireLevel('budget', 'member')
  @Post('from-line')
  createFromLine(@Body() body: AnalyticsCategoryFromLineDto, @Tenant() ctx: TenantRequest) {
    const context = analyticsContext(ctx);
    return this.svc.createFromLine(body, context.userId, context);
  }

  @RequireAnyLevel(ANALYTICS_READERS)
  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.get(id, analyticsContext(ctx));
  }

  // The value's linked value for each field of its dimension.
  @RequireAnyLevel(ANALYTICS_READERS)
  @Get(':id/linked-values')
  linkedValues(@Param('id', new ParseUUIDPipe()) id: string, @Tenant() ctx: TenantRequest) {
    return this.linked.valueLinks(id, analyticsContext(ctx));
  }

  // Sets the value's linked value for one field (same permission as PATCH :id); no budget line changes.
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'member')
  @Put(':id/linked-values/:fieldId')
  setLinkedValue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('fieldId', new ParseUUIDPipe()) fieldId: string,
    @Body() body: AnalyticsLinkedValueDto,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.linked.setValueLink(id, fieldId, body, analyticsContext(ctx));
  }

  // The value holds no linked value for the field any more; no budget line changes.
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'member')
  @Delete(':id/linked-values/:fieldId')
  clearLinkedValue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('fieldId', new ParseUUIDPipe()) fieldId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.linked.clearValueLink(id, fieldId, analyticsContext(ctx));
  }

  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'member')
  @Post()
  async create(@Body() body: AnalyticsCategoryCreateDto, @Tenant() ctx: TenantRequest) {
    const context = analyticsContext(ctx);
    return withCreationToken('analytics_categories', await this.svc.create(body, context.userId, context), ctx);
  }

  // Before Cancel of the value being created: what was written on it since (common/creation).
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'member')
  @Get(':id/creation')
  creationChanges(@Param('id', new ParseUUIDPipe()) id: string, @Query('token') token: string, @Tenant() ctx: TenantRequest) {
    return readCreationChanges('analytics_categories', id, token, ctx);
  }

  // Cancel: the creator deletes the value they just created, with its token, without the delete right.
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'member')
  @Delete(':id/creation')
  cancelCreation(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: { token?: string }, @Tenant() ctx: TenantRequest) {
    return cancelCreation('analytics_categories', id, body?.token, ctx, () => this.svc.delete(id, analyticsContext(ctx).userId, analyticsContext(ctx)));
  }

  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'admin')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @ImportRoute('analytics_categories')
  @Post('import')
  @UseInterceptors(FileInterceptor('file', csvImportMulterOptions))
  async import(
    @UploadedFile() file: Express.Multer.File,
    @Query('dryRun') dryRunRaw: string,
    @Query('language') languageRaw: string | undefined,
    @Query('dateOrder') dateOrderRaw: string | undefined,
    @Query('decimalMark') decimalMarkRaw: string | undefined,
    @Tenant() ctx: TenantRequest,
  ) {
    const dryRun = String(dryRunRaw ?? 'true').toLowerCase() !== 'false';
    const caller = analyticsContext(ctx);
    const language = await languageOf(caller.manager, caller.tenantId, caller.userId ?? null, languageRaw);
    return this.csv.importCsv(
      {
        file,
        dryRun,
        language,
        dateOrder: parseDateOrder(dateOrderRaw),
        decimalMark: parseDecimalMark(decimalMarkRaw),
        // The clearing rule of every import (D21 of 26.11.9): a blank cell keeps, `-` clears.
        mode: 'enrich',
      },
      caller,
    );
  }

  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'member')
  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: AnalyticsCategoryUpdateDto,
    @Tenant() ctx: TenantRequest,
  ) {
    const context = analyticsContext(ctx);
    return this.svc.update(id, body, context.userId, context);
  }

  // What a delete of `ids` would do, asked before the confirmation: `forced`, the values in use.
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'admin')
  @Post('delete-check')
  deleteCheck(@Body() body: { ids?: unknown }, @Tenant() ctx: TenantRequest) {
    return this.svc.deleteCheck(Array.isArray(body?.ids) ? body.ids : [], analyticsContext(ctx));
  }

  // `force: true` deletes values in use too: the lines lose them (analytics-forced-delete.ts).
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'admin')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @Delete('bulk')
  bulkDelete(@Body() body: AnalyticsCategoryBulkDeleteDto, @Tenant() ctx: TenantRequest) {
    const context = analyticsContext(ctx);
    return this.svc.bulkDelete(body.ids, context.userId, context, { force: isForced(body.force) });
  }

  // `?force=true` deletes a value in use too: the lines lose it (analytics-forced-delete.ts).
  @ReservedToUnscopedDataAccess()
  @RequireLevel('analytics', 'admin')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @Delete(':id')
  delete(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('force') force: string | undefined,
    @Tenant() ctx: TenantRequest,
  ) {
    const context = analyticsContext(ctx);
    return this.svc.delete(id, context.userId, context, { force: isForced(force) });
  }
}
