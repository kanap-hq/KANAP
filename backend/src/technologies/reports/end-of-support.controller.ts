import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionGuard } from '../../auth/permission.guard';
import { RequireLevel } from '../../auth/require-level.decorator';
import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { Tenant, TenantRequest } from '../../common/decorators/tenant.decorator';
import { reportExportBody, reportExportRequest, writeReportExport } from '../../common/report-export';
import { hasLevel } from '../technologies.controller';
import type { ApplicationsReach } from '../technology-links.service';
import { requireManager } from '../technology-rows';
import { EndOfSupportService, type ReportOpts } from './end-of-support.service';

/**
 * The "End of support" report (lot T4), under `infrastructure:reader`. Its own controller, listed
 * before `TechnologiesController` in the module so its static paths are registered first; none of
 * them has the shape of a `technologies/:id/...` route either (spec `end-of-support-routes`).
 */
@UseGuards(JwtAuthGuard)
@Controller('technologies/reports/end-of-support')
export class EndOfSupportController {
  constructor(private readonly svc: EndOfSupportService) {}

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
   * Projects show to a caller who reads them all: neither without `portfolio_projects:reader`, nor to
   * a Business Contributor, whose missing projects would read as "no project".
   */
  private async readsProjects(ctx: TenantRequest): Promise<boolean> {
    if (!hasLevel(ctx, 'portfolio_projects', 'reader')) return false;
    const scope = await resolveBusinessContributorScopeForUser({ manager: requireManager(ctx.manager), userId: ctx.userId, tenantId: ctx.tenantId, isAdmin: ctx.isAdmin }, 'portfolio_projects', 'reader');
    return !scope;
  }

  /**
   * The deadlines: `?horizon_months=6|12|24|36` (12 by default), `?type=` optional (one type, or several
   * comma separated), `?project=none,late` optional.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get()
  async deadlines(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.svc.deadlines(query, this.opts(ctx), await this.applicationsReach(ctx), await this.readsProjects(ctx));
  }

  /** The missing data that keeps the report from answering. */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get('gaps')
  async gaps(@Tenant() ctx: TenantRequest) {
    return this.svc.gaps(this.opts(ctx), await this.applicationsReach(ctx));
  }

  /**
   * One list as a CSV or Excel file (`?list=deadlines|gaps`, `horizon_months`, `type`, `project`, `format`, `language`),
   * from the same calls as the screen; a path ending with /export: recorded as an export.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get('export')
  async export(@Query() query: Record<string, unknown>, @Res() res: Response, @Tenant() ctx: TenantRequest) {
    const request = await reportExportRequest(query, ctx, ['list', 'horizon_months', 'type', 'project']);
    const exp = await this.svc.exportTable(query, request.language, this.opts(ctx), await this.applicationsReach(ctx), await this.readsProjects(ctx));
    res.send(await reportExportBody(res, writeReportExport(exp, request)));
  }
}
