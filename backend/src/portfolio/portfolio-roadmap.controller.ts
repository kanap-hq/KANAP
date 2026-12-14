import { Body, ParseIntPipe, Controller, Get, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { ReadOnlyRoute, RequireLevel } from '../auth/require-level.decorator';
import { requestContextMissing } from '../auth/module-right-required';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { reportExportBody, reportExportRequest, writeReportExport } from '../common/report-export';
import { openRoadmap } from './services/portfolio-planning-reading';
import { readRoadmapHistory } from './services/portfolio-planning-history';
import { proposeRoadmap, validateRoadmap } from './services/portfolio-planning-versions';
import { PortfolioProjectsCrudService } from './services/portfolio-projects-crud.service';
import { requestDraft } from './services/portfolio-planning-request';
import { AuditService } from '../audit/audit.service';
import { roadmapOccupationExport } from './services/roadmap-occupation-export';

@UseGuards(JwtAuthGuard)
@Controller('portfolio')
export class PortfolioRoadmapController {
  constructor(
    private readonly projectsCrud: PortfolioProjectsCrudService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The roadmap on opening, computed from the portfolio. Needs the planning and the projects, both
   * in read. A project outside a Business Contributor's participation keeps its bars and its load
   * under an opaque key, unless she reads the portfolio reports, which name every project; without
   * the portfolio reports persons are put together by team. A read:
   * open to a frozen workspace. `tz`: the person's time zone, today is the day there. The service
   * checks the projects right and resolves the participation scope itself.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_planning', 'reader')
  @Get('planning/roadmap')
  getPlanningRoadmap(@Tenant() ctx: TenantRequest, @Query('tz') tz?: string) {
    if (!ctx.manager) throw requestContextMissing('Tenant context is not available');
    return openRoadmap({ tenantId: ctx.tenantId, manager: ctx.manager, userId: ctx.userId, access: ctx, tz });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_planning', 'reader')
  @Get('planning/roadmap/versions')
  getRoadmapVersions(@Tenant() ctx: TenantRequest, @Query('version', new ParseIntPipe({ optional: true })) version?: number) {
    if (!ctx.manager) throw requestContextMissing('Tenant context is not available');
    return readRoadmapHistory({ tenantId: ctx.tenantId, manager: ctx.manager, userId: ctx.userId, access: ctx, tz: undefined }, version);
  }

  /**
   * The roadmap proposed: the calculation with the starts freed, over the roadmap in force and an
   * exploration (`rank`, `settings`, `excludedProjectIds`, `trialDeadline`, `request`, each optional). With link=1, include a
   * personal link token. A body with just `resume` rechecks the proposal behind that token. A simulated
   * request needs its own read access and cannot be validated. The rights and the mask
   * of the opening, checked by the service. Writes nothing: open to a frozen workspace.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_planning', 'reader')
  @ReadOnlyRoute()
  @Post('planning/roadmap/propose')
  proposePlanningRoadmap(@Tenant() ctx: TenantRequest, @Body() body: unknown, @Query('tz') tz?: string, @Query('link') link?: string) {
    if (!ctx.manager) throw requestContextMissing('Tenant context is not available');
    return proposeRoadmap({ tenantId: ctx.tenantId, manager: ctx.manager, userId: ctx.userId, access: ctx, tz }, body, link === '1');
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_planning', 'reader')
  @Get('planning/roadmap/request')
  getRequestDraft(@Tenant() ctx: TenantRequest, @Query('ref') ref: string) {
    if (!ctx.manager) throw requestContextMissing('Tenant context is not available');
    return requestDraft({ tenantId: ctx.tenantId, manager: ctx.manager, userId: ctx.userId, access: ctx, tz: undefined }, ref);
  }

  /**
   * Validates the roadmap proposed: keeps it as the new version in force and writes the dates of its
   * projects, in the request's transaction. Needs the planning as an administrator (here) and the
   * projects as a member (checked by the service). Body: the exploration proposed, `proposal` (the
   * start and end of each project as proposed) and `basedOnVersion` (the version in force then, or
   * null); 409 `roadmap_version_moved` or `roadmap_changed` when either moved. A write: refused to a
   * frozen workspace. Answers the roadmap reopened.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_planning', 'admin')
  @Post('planning/roadmap/validate')
  validatePlanningRoadmap(@Tenant() ctx: TenantRequest, @Body() body: unknown, @Query('tz') tz?: string) {
    if (!ctx.manager) throw requestContextMissing('Tenant context is not available');
    return validateRoadmap(
      { tenantId: ctx.tenantId, manager: ctx.manager, userId: ctx.userId, access: ctx, tz },
      body,
      { projects: this.projectsCrud, audit: this.audit },
    );
  }

  /** The weekly loads of the opening (empty body) or a simulation (the same input as Propose). */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_reports', 'reader')
  @ReadOnlyRoute()
  @Post('reports/roadmap/occupation/export')
  async exportRoadmapOccupation(
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
    @Tenant() ctx: TenantRequest,
    @Res() res: Response,
  ) {
    if (!ctx.manager) throw requestContextMissing('Tenant context is not available');
    const request = await reportExportRequest(query, ctx, ['table']);
    const roadmap = body != null && typeof body === 'object' && !Array.isArray(body) && !Object.keys(body).length
      ? await this.getPlanningRoadmap(ctx, request.timeZone)
      : await this.proposePlanningRoadmap(ctx, body, request.timeZone);
    const exp = roadmapOccupationExport(roadmap, request.language);
    res.send(await reportExportBody(res, writeReportExport(exp, request), {
      launch: roadmap.launch,
      maxParallel: roadmap.settings.maxParallel,
      allowPause: roadmap.settings.allowPause,
      countBusinessEffort: roadmap.settings.countBusinessEffort,
      excludedProjects: roadmap.excludedProjectIds?.length ?? 0,
    }));
  }
}
