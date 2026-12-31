import { Body, CanActivate, Controller, Delete, Get, Injectable, Param, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { csvExportBody } from '../common/csv/send-csv-export';
import { parseExportFormat } from '../common/xlsx/format';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { ATTACHMENT_MAX_BYTES, multipartLimits } from '../common/upload';
import { throwFeatureDisabled } from '../common/feature-gates';
import { Features } from '../config/features';
import { hasLevel } from '../technologies/technologies.controller';
import { requireManager } from '../technologies/technology-rows';
import { ApplicationContainersService, type SameImageChoice } from './application-containers.service';
import { CveNamesService } from './cve-names.service';
import { vulnerabilityHomeSummary } from './vulnerability-home-summary';
import { VulnerabilitiesService, type ApplicationsAccess, type VulnerabilityFilters, type VulnOpts } from './vulnerabilities.service';
import { VulnerabilityReachService } from './vulnerability-reach.service';
import { VulnerabilityUpdatesService } from './vulnerability-updates.service';

/** Every vulnerability route answers 403 `FEATURE_DISABLED` while `VULNERABILITY_FEED_ENABLED` is off. */
@Injectable()
export class VulnerabilityFeedGuard implements CanActivate {
  canActivate(): boolean {
    if (!Features.VULNERABILITY_FEED_ENABLED) throwFeatureDisabled('vulnerabilityFeed');
    return true;
  }
}

function opts(ctx: TenantRequest): VulnOpts {
  return { manager: requireManager(ctx.manager), tenantId: ctx.tenantId, userId: ctx.userId || null };
}

/** The applications the caller reads: none without `applications:reader`, a Business Contributor's own only. */
async function applicationsAccess(ctx: TenantRequest): Promise<ApplicationsAccess> {
  if (!hasLevel(ctx, 'applications', 'reader')) return null;
  const scope = await resolveBusinessContributorScopeForUser(
    { manager: requireManager(ctx.manager), userId: ctx.userId, tenantId: ctx.tenantId, isAdmin: ctx.isAdmin },
    'applications',
    'reader',
  );
  return { scope };
}

/** The vulnerabilities of the tenant (lot T6a), under the `infrastructure` permission. `export`, `filter-values`, `cve-names`, `sources`, `searching`, `home-summary`, `not-verified` and `updates` before `:cveId`. */
@UseGuards(JwtAuthGuard, VulnerabilityFeedGuard, PermissionGuard)
@Controller('vulnerabilities')
export class VulnerabilitiesController {
  constructor(
    private readonly svc: VulnerabilitiesService,
    private readonly cveNames: CveNamesService,
    private readonly toUpdate: VulnerabilityUpdatesService,
    private readonly reach: VulnerabilityReachService,
  ) {}

  /** `outcome`: the CVE one of the totals of the updates counts, where no update closes them, or those none counts. */
  @RequireLevel('infrastructure', 'reader')
  @Get()
  async list(@Query() query: VulnerabilityFilters, @Tenant() ctx: TenantRequest) {
    const searching = await this.reach.searching(opts(ctx));
    const applications = await applicationsAccess(ctx);
    return { ...(await this.svc.list(await this.toUpdate.withRowsLeft(query ?? {}, opts(ctx), applications), opts(ctx), applications)), searching };
  }

  /** The list as a CSV file or a workbook (`format`); a path ending with /export: recorded as an export in the audit log. */
  @RequireLevel('infrastructure', 'reader')
  @Get('export')
  async export(
    @Query() query: VulnerabilityFilters & { language?: string; format?: string },
    @Res() res: Response,
    @Tenant() ctx: TenantRequest,
  ) {
    const format = parseExportFormat(query?.format);
    const applications = await applicationsAccess(ctx);
    const file = await this.svc.exportCsv(await this.toUpdate.withRowsLeft(query ?? {}, opts(ctx), applications), query?.language, opts(ctx), applications, format);
    res.send(await csvExportBody(res, file));
  }

  /** The values of the page's filters: the version labels under the other filters, the assets and applications with vulnerabilities that count. */
  @RequireLevel('infrastructure', 'reader')
  @Get('filter-values')
  async filterValues(@Query() query: VulnerabilityFilters & { fields?: string }, @Tenant() ctx: TenantRequest) {
    const applications = await applicationsAccess(ctx);
    return this.svc.filterValues(await this.toUpdate.withRowsLeft(query ?? {}, opts(ctx), applications), opts(ctx), applications);
  }

  /** The state (and a common note) of many rows at once: chosen ones, or all of the filter. */
  @RequireLevel('infrastructure', 'member')
  @Post('bulk-state')
  async bulkState(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    const applications = await applicationsAccess(ctx);
    const filters = body?.filters && typeof body.filters === 'object' ? await this.toUpdate.withRowsLeft(body.filters as VulnerabilityFilters, opts(ctx), applications) : body?.filters;
    return this.svc.bulkState({ ...body, filters }, opts(ctx), applications);
  }

  /** Published CVE.org vendor and product names. A static path, declared before `:cveId`. */
  @RequireLevel('infrastructure', 'reader')
  @Get('cve-names')
  cveNameDirectory(@Query('q') q: string | undefined, @Query('vendor') vendor: string | undefined, @Tenant() ctx: TenantRequest) {
    return this.cveNames.directory(requireManager(ctx.manager), q, vendor);
  }

  /** How fresh the NVD, CVE.org and the exploitation catalogues are. A static path, declared before `:cveId`. */
  @RequireLevel('infrastructure', 'reader')
  @Get('sources')
  sources(@Tenant() ctx: TenantRequest) {
    return this.svc.sources(opts(ctx));
  }

  /** What the lists still wait for, as in their answers: the page reads it until nothing waits. A static path, declared before `:cveId`. */
  @RequireLevel('infrastructure', 'reader')
  @Get('searching')
  searching(@Tenant() ctx: TenantRequest) {
    return this.reach.searching(opts(ctx));
  }

  /** The home tile's figures (lot 6). A static path, declared before `:cveId`. */
  @RequireLevel('infrastructure', 'reader')
  @Get('home-summary')
  async homeSummary(@Tenant() ctx: TenantRequest) {
    return vulnerabilityHomeSummary(opts(ctx), await applicationsAccess(ctx), (o) => this.svc.sources(o), (o, access) => this.svc.notVerifiedIn(o, access));
  }

  /** What was not verified, under the page's filters on the records and the software (`vulnerability-not-verified.ts`). A static path, declared before `:cveId`. */
  @RequireLevel('infrastructure', 'reader')
  @Get('not-verified')
  async notVerified(@Query() query: VulnerabilityFilters, @Tenant() ctx: TenantRequest) {
    return this.svc.notVerified(query ?? {}, opts(ctx), await applicationsAccess(ctx));
  }

  /** The updates to make, the first to make first: the page's filters, grouped by what an update changes (lot V4b). */
  @RequireLevel('infrastructure', 'reader')
  @Get('updates')
  async updates(@Query() query: VulnerabilityFilters, @Tenant() ctx: TenantRequest) {
    const searching = await this.reach.searching(opts(ctx));
    return { ...(await this.toUpdate.list(query ?? {}, opts(ctx), await applicationsAccess(ctx))), searching };
  }

  /** The CVE one of the totals counts (`outcome`), with the updates they are in: where they stay open. */
  @RequireLevel('infrastructure', 'reader')
  @Get('updates/cves')
  async updateCves(@Query() query: VulnerabilityFilters & { on?: string }, @Tenant() ctx: TenantRequest) {
    return this.toUpdate.cvesOf(query ?? {}, opts(ctx), await applicationsAccess(ctx));
  }

  /** The updates to make as a CSV file or a workbook (`format`), recorded as an export in the audit log. */
  @RequireLevel('infrastructure', 'reader')
  @Get('updates/export')
  async exportUpdates(
    @Query() query: VulnerabilityFilters & { language?: string; format?: string },
    @Res() res: Response,
    @Tenant() ctx: TenantRequest,
  ) {
    const format = parseExportFormat(query?.format);
    const file = await this.toUpdate.exportCsv(query ?? {}, query?.language, opts(ctx), await applicationsAccess(ctx), format);
    res.send(await csvExportBody(res, file));
  }

  /** One update (`update`, its id), with its servers, its applications and its CVE. */
  @RequireLevel('infrastructure', 'reader')
  @Get('updates/detail')
  async updateDetail(@Query() query: VulnerabilityFilters & { update?: string }, @Tenant() ctx: TenantRequest) {
    return this.toUpdate.detail(query ?? {}, opts(ctx), await applicationsAccess(ctx));
  }

  @RequireLevel('infrastructure', 'reader')
  @Get(':cveId')
  async detail(@Param('cveId') cveId: string, @Tenant() ctx: TenantRequest) {
    return this.svc.detail(cveId, opts(ctx), await applicationsAccess(ctx));
  }
}

/** The vulnerabilities seen from a technology, mounted under `technologies/:id/vulnerabilities`. */
@UseGuards(JwtAuthGuard, VulnerabilityFeedGuard, PermissionGuard)
@Controller('technologies/:id/vulnerabilities')
export class TechnologyVulnerabilitiesController {
  constructor(private readonly svc: VulnerabilitiesService) {}

  @RequireLevel('infrastructure', 'reader')
  @Get()
  async list(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.ofTechnology(id, opts(ctx));
  }

  /** One row per version (lot V4). Declared before `:cveId`. */
  @RequireLevel('infrastructure', 'reader')
  @Get('summary')
  async summary(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.summary(id, opts(ctx), await applicationsAccess(ctx));
  }

  /** The published vulnerabilities of the versions nothing uses. Declared before `:cveId`. */
  @RequireLevel('infrastructure', 'reader')
  @Get('published')
  async published(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.publishedForUnused(id, opts(ctx));
  }

  @RequireLevel('infrastructure', 'member')
  @Post('rematch')
  async rematch(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.rematch(id, opts(ctx));
  }

  @RequireLevel('infrastructure', 'member')
  @Patch(':cveId')
  async update(@Param('id') id: string, @Param('cveId') cveId: string, @Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.svc.update(id, cveId, body ?? {}, opts(ctx));
  }
}

/** The vulnerabilities of an asset (id or `AST-n`), for its record and badge, under `infrastructure`. */
@UseGuards(JwtAuthGuard, VulnerabilityFeedGuard, PermissionGuard)
@Controller('assets/:id/vulnerabilities')
export class AssetVulnerabilitiesController {
  constructor(private readonly svc: VulnerabilityReachService) {}

  @RequireLevel('infrastructure', 'reader')
  @Get()
  async list(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.ofAsset(id, opts(ctx), await applicationsAccess(ctx));
  }
}

/**
 * The vulnerabilities of an application (id or `APP-n`), for its record and badge, under
 * `applications`, among the applications the user reads (outside them: 404).
 */
@UseGuards(JwtAuthGuard, VulnerabilityFeedGuard, PermissionGuard)
@Controller('applications/:id/vulnerabilities')
export class ApplicationVulnerabilitiesController {
  constructor(private readonly svc: VulnerabilityReachService) {}

  @RequireLevel('applications', 'reader')
  @Get()
  async list(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.ofApplication(id, opts(ctx), await applicationsAccess(ctx));
  }
}

/**
 * The containers of an application, from the CycloneDX files a person puts on it (lot V7b), under
 * `applications`, among those the user reads. They are listed with its vulnerabilities.
 */
@UseGuards(JwtAuthGuard, VulnerabilityFeedGuard, PermissionGuard)
@Controller('applications/:id/containers')
export class ApplicationContainersController {
  constructor(private readonly svc: ApplicationContainersService, private readonly reach: VulnerabilityReachService) {}

  @RequireLevel('applications', 'member')
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: multipartLimits(ATTACHMENT_MAX_BYTES) }))
  async put(@Param('id') id: string, @UploadedFile() file: Express.Multer.File | undefined, @Tenant() ctx: TenantRequest, @Body() choice?: SameImageChoice) {
    const application = await this.reach.readApplication(requireManager(ctx.manager), ctx.tenantId, id, await applicationsAccess(ctx));
    return this.svc.put(application.id, file, opts(ctx), choice);
  }

  @RequireLevel('applications', 'member')
  @Delete(':containerId')
  async remove(@Param('id') id: string, @Param('containerId') containerId: string, @Tenant() ctx: TenantRequest) {
    const application = await this.reach.readApplication(requireManager(ctx.manager), ctx.tenantId, id, await applicationsAccess(ctx));
    return this.svc.remove(application.id, containerId, opts(ctx));
  }
}
