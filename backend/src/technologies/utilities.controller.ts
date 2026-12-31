import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { csvExportBody } from '../common/csv/send-csv-export';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { parseLookupRequest, runLookup } from '../common/lookup/reference-lookup';
import { parseExportFormat } from '../common/xlsx/format';
import { TechnologiesDeleteService } from './technologies-delete.service';
import { UTILITY_LOOKUP } from './technologies.controller';
import { TechnologiesService, type Opts } from './technologies.service';
import { requireManager } from './technology-rows';
import { UtilitiesService } from './utilities.service';

/**
 * The utilities (browsers, agents, small tools), under the `infrastructure` permission as the
 * technologies, whose services they use. What tracks them (versions, servers, alerts, catalog link,
 * vulnerabilities) is under `/technologies/:id`, which takes both kinds. Static routes before `:id`.
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('utilities')
export class UtilitiesController {
  constructor(
    private readonly utilities: UtilitiesService,
    private readonly technologies: TechnologiesService,
    private readonly deleteSvc: TechnologiesDeleteService,
  ) {}

  private opts(ctx: TenantRequest): Opts {
    return { manager: requireManager(ctx.manager), tenantId: ctx.tenantId, userId: ctx.userId || null, kind: 'utility' };
  }

  @RequireLevel('infrastructure', 'reader')
  @Get()
  list(@Query() query: Record<string, any>, @Tenant() ctx: TenantRequest) {
    return this.utilities.list(query, this.opts(ctx));
  }

  /** The ids and references of the whole list, with its sort and filters: the record's previous / next band. */
  @RequireLevel('infrastructure', 'reader')
  @Get('ids')
  listIds(@Query() query: Record<string, any>, @Tenant() ctx: TenantRequest) {
    return this.technologies.listIds(query, this.opts(ctx));
  }

  /** Picker search (`q`) and hydration of chosen values (`ids`), see common/lookup. */
  @RequireLevel('infrastructure', 'reader')
  @Get('lookup')
  lookup(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return runLookup(requireManager(ctx.manager), ctx.tenantId, UTILITY_LOOKUP, parseLookupRequest(query));
  }

  /** The values of the grid's set filters (`fields=editor`). */
  @RequireLevel('infrastructure', 'reader')
  @Get('filter-values')
  filterValues(@Query('fields') fields: string, @Tenant() ctx: TenantRequest) {
    return this.technologies.filterValues(fields, this.opts(ctx));
  }

  /** The list as a CSV file or a workbook (`format`); a path ending with /export: recorded as an export in the audit log. */
  @RequireLevel('infrastructure', 'reader')
  @Get('export')
  async export(@Query() query: Record<string, any>, @Res() res: Response, @Tenant() ctx: TenantRequest) {
    const format = parseExportFormat(query?.format);
    res.send(await csvExportBody(res, await this.utilities.exportList(query, query?.language, this.opts(ctx), format)));
  }

  /** What a delete of `ids` takes with it, asked before the confirmation. */
  @RequireLevel('infrastructure', 'admin')
  @Post('delete-check')
  deleteCheck(@Body() body: { ids?: string[] }, @Tenant() ctx: TenantRequest) {
    return this.deleteSvc.deleteCheck(Array.isArray(body?.ids) ? body.ids : [], this.opts(ctx));
  }

  @RequireLevel('infrastructure', 'admin')
  @Delete('bulk')
  bulkDelete(@Body() body: { ids?: string[] }, @Tenant() ctx: TenantRequest) {
    return this.deleteSvc.bulkDelete(Array.isArray(body?.ids) ? body.ids : [], this.opts(ctx));
  }

  @RequireLevel('infrastructure', 'member')
  @Post()
  create(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.technologies.create(body, this.opts(ctx));
  }

  @RequireLevel('infrastructure', 'reader')
  @Get(':id')
  get(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.technologies.get(id, this.opts(ctx));
  }

  /** `name`, `editor`, `notes`, `cve_names` and `cpe_products`; any other field is ignored. */
  @RequireLevel('infrastructure', 'member')
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.technologies.update(id, body, this.opts(ctx));
  }

  @RequireLevel('infrastructure', 'admin')
  @Delete(':id')
  async delete(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    await this.deleteSvc.delete(id, this.opts(ctx));
    return { ok: true };
  }
}
