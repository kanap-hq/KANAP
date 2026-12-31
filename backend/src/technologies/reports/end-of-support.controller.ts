import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionGuard } from '../../auth/permission.guard';
import { RequireLevel } from '../../auth/require-level.decorator';
import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { Tenant, TenantRequest } from '../../common/decorators/tenant.decorator';
import { paged } from '../../common/list-rows';
import { reportExportBody, reportExportRequest, writeReportExport, type ReportExport } from '../../common/report-export';
import { hasLevel } from '../technologies.controller';
import type { ApplicationsReach } from '../technology-links.service';
import { requireManager } from '../technology-rows';
import { incidentViewerFromContext } from '../../incidents/incident-visibility';
import type { ActionReach, ActionType } from './deadline-actions';
import { ACTION_MODULES, actionTypeOf, DeadlineActionLinksService } from './deadline-action-links.service';
import { deadlinesExport, gapsExport } from './end-of-support-export';
import { deadlineRows, gapRows, rowsQueryOf, unreadFields } from './end-of-support-rows';
import { EndOfSupportService, type ReportOpts } from './end-of-support.service';

/**
 * The "End of support" report (lot T4), under `infrastructure:reader`. Its own controller, listed
 * before `TechnologiesController` in the module so its static paths are registered first; none of
 * them has the shape of a `technologies/:id/...` route either (spec `end-of-support-routes`).
 */
@UseGuards(JwtAuthGuard)
@Controller('technologies/reports/end-of-support')
export class EndOfSupportController {
  constructor(
    private readonly svc: EndOfSupportService,
    private readonly actionLinks: DeadlineActionLinksService,
  ) {}

  private opts(ctx: TenantRequest): ReportOpts {
    return { manager: requireManager(ctx.manager), tenantId: ctx.tenantId, userId: ctx.userId || null };
  }

  /** As `GET /technologies/:id/applications`: none without `applications:reader`, a Business Contributor's own only. */
  private async applicationsReach(ctx: TenantRequest): Promise<ApplicationsReach> {
    if (!hasLevel(ctx, 'applications', 'reader')) return null;
    const scope = await resolveBusinessContributorScopeForUser({ manager: requireManager(ctx.manager), userId: ctx.userId, tenantId: ctx.tenantId, isAdmin: ctx.isAdmin }, 'applications', 'reader');
    return { scope };
  }

  /**
   * The families of actions the caller reads whole: not one without its `reader` right, nor for a
   * Business Contributor, who reads only what they take part in. The rest is counted, never named.
   */
  private async actionReach(ctx: TenantRequest): Promise<ActionReach> {
    const reads = async (type: ActionType) => {
      const resource = ACTION_MODULES[type];
      if (!hasLevel(ctx, resource, 'reader')) return false;
      return !(await resolveBusinessContributorScopeForUser({ manager: requireManager(ctx.manager), userId: ctx.userId, tenantId: ctx.tenantId, isAdmin: ctx.isAdmin }, resource, 'reader'));
    };
    return { reads: { project: await reads('project'), request: await reads('request'), task: await reads('task') }, viewer: incidentViewerFromContext(ctx) };
  }

  /**
   * The deadlines within `?horizon_months=6|12|24|36` (12 by default), one page of a list (`page`, `limit`,
   * `sort`, `filters`, `q`, on the fields of `DEADLINE_FIELDS`), or the one of `key` (the open row, read again).
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get()
  async deadlines(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest, @Query('key') key?: string) {
    const report = await this.deadlineReport(query, ctx);
    const rows = key ? report.items.filter((row) => row.key === key) : deadlineRows(report.items, rowsQueryOf(query, unreadFields(report)));
    return { ...report, ...paged(rows, query) };
  }

  private async deadlineReport(query: Record<string, unknown>, ctx: TenantRequest) {
    return this.svc.deadlines(query, this.opts(ctx), await this.applicationsReach(ctx), await this.actionReach(ctx));
  }

  /**
   * Attach a project, a request or a task to a deadline (`{ type, id }`), `key` being the row's. The
   * guard opens the report; the service asks for the right that edits the item
   * (`infrastructure:member`, `applications:member` for an application) and the read of the family.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Post(':key/actions')
  async attachAction(@Param('key') key: string, @Body() body: { type?: string; id?: string }, @Tenant() ctx: TenantRequest) {
    return this.actionLinks.set(key, { type: actionTypeOf(body?.type), id: String(body?.id ?? '') }, true, await this.actionOpts(ctx));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Delete(':key/actions/:type/:id')
  async detachAction(@Param('key') key: string, @Param('type') type: string, @Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.actionLinks.set(key, { type: actionTypeOf(type), id }, false, await this.actionOpts(ctx));
  }

  /** A Business Contributor edits the applications they take part in only. */
  private async actionOpts(ctx: TenantRequest) {
    const applications = await this.applicationsReach(ctx);
    return {
      manager: requireManager(ctx.manager),
      tenantId: ctx.tenantId,
      userId: ctx.userId || null,
      reach: await this.actionReach(ctx),
      writes: { infrastructure: hasLevel(ctx, 'infrastructure', 'member'), applications: hasLevel(ctx, 'applications', 'member') },
      applicationScope: applications?.scope ?? null,
    };
  }

  /** The missing data that keeps the report from answering, one page of a list (the fields of `GAP_FIELDS`). */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get('gaps')
  async gaps(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    const report = await this.svc.gaps(this.opts(ctx), await this.applicationsReach(ctx));
    return { ...report, ...paged(gapRows(report.items, rowsQueryOf(query)), query) };
  }

  /**
   * One list as a CSV or Excel file (`?list=deadlines|gaps`, `horizon_months`, `format`, `language`): the rows of the
   * screen (`filters`, `sort`, `q`) and the columns it shows (`fields`). A path ending with /export: recorded as an export.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get('export')
  async export(@Query() query: Record<string, unknown>, @Res() res: Response, @Tenant() ctx: TenantRequest) {
    const request = await reportExportRequest(query, ctx, ['list', 'horizon_months', 'filters', 'sort', 'q', 'fields']);
    const list = query.list || 'deadlines';
    if (list !== 'deadlines' && list !== 'gaps') throw new BadRequestException('list must be deadlines or gaps.');
    let exp: ReportExport;
    if (list === 'gaps') {
      const { items } = await this.svc.gaps(this.opts(ctx), await this.applicationsReach(ctx));
      exp = gapsExport(items, { ...rowsQueryOf(query), fields: query.fields }, request.language);
    } else {
      const report = await this.deadlineReport(query, ctx);
      exp = deadlinesExport(report, { ...rowsQueryOf(query, unreadFields(report)), fields: query.fields }, request.language);
    }
    res.send(await reportExportBody(res, writeReportExport(exp, request)));
  }
}
