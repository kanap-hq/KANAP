import { Body, ParseIntPipe, Controller, Get, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { ReadOnlyRoute, RequireLevel } from '../auth/require-level.decorator';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { requestContextMissing } from '../auth/module-right-required';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { reportExportBody, reportExportRequest, writeReportExport } from '../common/report-export';
import { RoadmapApplyInput, RoadmapGenerateInput } from './dto/roadmap.dto';
import { PortfolioRoadmapService } from './services/portfolio-roadmap.service';
import { openRoadmap } from './services/portfolio-planning-reading';
import { readRoadmapHistory } from './services/portfolio-planning-history';
import { proposeRoadmap, validateRoadmap } from './services/portfolio-planning-versions';
import { PortfolioProjectsCrudService } from './services/portfolio-projects-crud.service';
import { requestDraft } from './services/portfolio-planning-request';
import { AuditService } from '../audit/audit.service';
import { ROADMAP_OCCUPATION_EXPORT_QUERY_KEYS, roadmapOccupationExport } from './services/roadmap-occupation-export';

@UseGuards(JwtAuthGuard)
@Controller('portfolio')
export class PortfolioRoadmapController {
  constructor(
    private readonly roadmapService: PortfolioRoadmapService,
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

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_reports', 'reader')
  @Post('reports/roadmap/generate')
  generateRoadmap(
    @Body() body: RoadmapGenerateInput,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.roadmapService.generateRoadmap(
      ctx.tenantId,
      body,
      { manager: ctx.manager },
    );
  }

  /**
   * The occupation tables of a generation as a file: the body is the generate payload (validated the same
   * way), the query `format`, `language`, `tz` and `table` (`contributors` or `teams`, the table of a CSV).
   * The generation runs without the sensitivity reruns, which only rank the bottlenecks. The guard of
   * `generate`. Recorded as an export (the path ends with `/export`).
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_reports', 'reader')
  @Post('reports/roadmap/occupation/export')
  async exportRoadmapOccupation(
    @Query() query: Record<string, unknown>,
    @Body() body: RoadmapGenerateInput,
    @Tenant() ctx: TenantRequest,
    @Res() res: Response,
  ) {
    const request = await reportExportRequest(query, ctx, ROADMAP_OCCUPATION_EXPORT_QUERY_KEYS);
    const response = await this.roadmapService.generateRoadmap(ctx.tenantId, body, { manager: ctx.manager }, { skipSensitivity: true });
    const exp = roadmapOccupationExport(response, response.options, request.language);
    res.send(await reportExportBody(res, writeReportExport(exp, request)));
  }

  /**
   * Writes the planned dates of the listed projects, as `PATCH /portfolio/projects/:id` does for
   * one: the same level, and the same participation scope on each project (a Business Contributor
   * changes the projects they take part in). One project outside it and nothing is written.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post('projects/planning/roadmap/apply')
  async applyRoadmapDates(
    @Body() body: RoadmapApplyInput,
    @Tenant() ctx: TenantRequest,
  ) {
    if (!ctx.manager) throw requestContextMissing('Tenant context is not available');
    const accessScope = await resolveBusinessContributorScopeForUser(
      { manager: ctx.manager, userId: ctx.userId, tenantId: ctx.tenantId },
      'portfolio_projects',
      'contributor',
    );
    return this.roadmapService.applyDates(
      ctx.tenantId,
      body,
      ctx.userId || null,
      { manager: ctx.manager, accessScope },
    );
  }
}
