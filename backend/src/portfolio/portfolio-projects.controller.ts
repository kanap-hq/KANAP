import { alignFunding, compareFunding } from './funded-share';
import { fundedEffort } from './funded-effort.service';
import { ImportRoute } from '../audit/security-events';
import { languageOf } from '../common/csv-sheet';
import {
  Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { moduleRightRequired, requestContextMissing } from '../auth/module-right-required';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { DataSource, EntityManager } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Public } from '../auth/public.decorator';
import { PortfolioProjectsService } from './services';
import { timelineFilters } from './services/portfolio-projects-list.service';
import { PortfolioProjectsCsvService } from './portfolio-projects-csv.service';
import { StorageService } from '../common/storage/storage.service';
import { resolveToUuid } from '../common/resolve-item-id';
import { attachmentMulterOptions, csvImportMulterOptions, documentImportMulterOptions, inlineImageMulterOptions } from '../common/upload';
import { contentDisposition } from '../common/content-disposition';
import { csvCallerAccess, csvExportFormat, csvUnmatched } from '../common/csv';
import { exportListQuery } from '../common/pagination';
import { csvExportBody } from '../common/csv/send-csv-export';
import { createRequestReleaseConnection } from '../common/import-connection';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { RATE_LIMITS } from '../common/rate-limit';
import { OutsideCallLimit, RateLimitGuard } from '../common/rate-limit.guard';
import {
  CreateProjectInput,
  UpdateProjectInput,
  ListProjectsQueryInput,
  ReorderPhasesDto,
} from './dto';
import { ShareItemDto } from '../notifications/dto/share-item.dto';
import { ShareRateLimit } from '../notifications/share-rate-limit';
import { IntegratedDocumentsService } from '../knowledge/integrated-documents.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { REFRESH_TOKEN_COOKIE_NAME, parseCookieValue } from '../auth/auth-cookie.util';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { PermissionLevel } from '../permissions/permissions.service';
import { LongRunningRequest, BULK_WRITE_TIMEOUTS } from '../common/request-db-timeouts';
import { buildRelationsAccess, hasLevel } from '../common/relations/relations-access';
import { budgetLineIdsByNature, joinReplacements } from '../spend/budget-line-links';
import { linkedReadsFromContext, removableLinks } from '../common/relations/linked-reads';
import { assertApplicationsInScope, idsInScope, PortfolioLinkedReads } from './portfolio-linked-reads';
import { cancelCreation, readCreationChanges, withCreationToken } from '../common/creation/creation-routes';
import { countEditedManagedDocuments, withChildCount, type CreationChanges } from '../common/creation/creation-changes';
import { PortfolioProjectCreationService } from './services/portfolio-project-creation.service';
import { costsViewOf } from './portfolio-time-costs.service';
import { PortfolioCostsService } from './portfolio-costs.service';
import { PortfolioCostWritesService } from './portfolio-cost-writes.service';
import { PortfolioCostBaselinesService } from './portfolio-cost-baselines.service';
import {
  PortfolioRelationsService,
  PROJECT_RELATION_READS,
  projectRelationKindOrThrow,
} from './portfolio-relations.service';

/**
 * The fields the screens let a contributor change: the purpose (project page) and the planned dates
 * (the Gantt of the planning page). Every other field needs `member` (`canManage` on the project
 * page), the scheduling mode, the deadline and the "not before" date included.
 */
const CONTRIBUTOR_PROJECT_FIELDS = new Set(['purpose', 'planned_start', 'planned_end']);

/** 403 naming the fields a contributor sent that the project page keeps for members. */
function assertContributorProjectFields(ctx: TenantRequest, body: Record<string, unknown>): void {
  if (hasLevel(ctx, 'portfolio_projects', 'member')) return;
  const refused = Object.keys(body ?? {}).filter((key) => !CONTRIBUTOR_PROJECT_FIELDS.has(key));
  if (refused.length > 0) {
    throw moduleRightRequired(
      'portfolio_projects',
      'member',
      `Changing ${refused.join(', ')} needs the member level on projects. A contributor can change the purpose and the planned dates.`,
    );
  }
}

// `access=contributor` narrows the list to the projects the user may write to (time entries).
function listAccessLevel(query: ListProjectsQueryInput): PermissionLevel {
  return query?.access === 'contributor' ? 'contributor' : 'reader';
}

@UseGuards(JwtAuthGuard)
@Controller('portfolio/projects')
export class PortfolioProjectsController {
  constructor(
    private readonly svc: PortfolioProjectsService,
    private readonly csvSvc: PortfolioProjectsCsvService,
    private readonly storage: StorageService,
    private readonly knowledge: KnowledgeService,
    private readonly integratedDocuments: IntegratedDocumentsService,
    private readonly dataSource: DataSource,
    private readonly relations: PortfolioRelationsService,
    private readonly creationSvc: PortfolioProjectCreationService,
    private readonly costs: PortfolioCostsService,
    private readonly costWrites: PortfolioCostWritesService,
    private readonly baselines: PortfolioCostBaselinesService,
  ) {}

  /**
   * The tenant-bound manager for this request. `TenantInitGuard` creates the query runner for every
   * non-public tenant route, so a missing manager means the request has no tenant context.
   */
  private requireManager(ctx: TenantRequest): EntityManager {
    if (!ctx.manager) {
      throw requestContextMissing('Tenant context is not available');
    }
    return ctx.manager;
  }

  private resolve(idOrRef: string, ctx: TenantRequest): Promise<string> {
    return resolveToUuid(idOrRef, 'project', this.requireManager(ctx));
  }

  private projectAccessScope(ctx: TenantRequest, level: PermissionLevel = 'reader') {
    return resolveBusinessContributorScopeForUser({
      manager: ctx.manager!,
      userId: ctx.userId,
      tenantId: ctx.tenantId,
    }, 'portfolio_projects', level);
  }

  private async resolveForAccess(
    idOrRef: string,
    ctx: TenantRequest,
    level: PermissionLevel = 'reader',
  ) {
    const id = await this.resolve(idOrRef, ctx);
    const accessScope = await this.projectAccessScope(ctx, level);
    await this.svc.assertVisible(id, accessScope, { manager: ctx.manager });
    return { id, accessScope };
  }

  /**
   * What the Relations tab may show. One query after the other: the request's connection runs them
   * in turn. A Business Contributor's scope hides an application or a source request they do not
   * take part in.
   */
  private async projectRelationsContext(ctx: TenantRequest) {
    const manager = this.requireManager(ctx);
    const who = { manager, userId: ctx.userId, tenantId: ctx.tenantId };
    const { access, writes } = buildRelationsAccess(ctx, {
      read: PROJECT_RELATION_READS,
      write: { processes: 'business_processes' },
    });
    const applicationScope = await resolveBusinessContributorScopeForUser(who, 'applications', 'reader');
    const requestScope = await resolveBusinessContributorScopeForUser(who, 'portfolio_requests', 'reader');
    return {
      manager,
      tenantId: ctx.tenantId,
      userId: ctx.userId ?? null,
      access,
      writes: { processes: writes.processes },
      applicationScope,
      requestScope,
    };
  }

  /** What the project detail may name of other portfolio records (`include=source_requests`). */
  private async projectLinkedReads(ctx: TenantRequest): Promise<PortfolioLinkedReads> {
    const { requestScope, applicationScope } = await this.projectRelationsContext(ctx);
    return {
      reads: linkedReadsFromContext(ctx),
      requestScope,
      applicationScope,
      taskScope: await resolveBusinessContributorScopeForUser(
        { manager: this.requireManager(ctx), userId: ctx.userId, tenantId: ctx.tenantId }, 'tasks', 'reader',
      ),
    };
  }

  // ==================== CRUD ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get()
  list(
    @Query() query: ListProjectsQueryInput,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.projectAccessScope(ctx, listAccessLevel(query)).then((accessScope) =>
      this.svc.list(query, { manager: ctx.manager, accessScope }),
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get('ids')
  listIds(
    @Query() query: ListProjectsQueryInput,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.projectAccessScope(ctx, listAccessLevel(query)).then((accessScope) =>
      this.svc.listIds(query, { manager: ctx.manager, accessScope }),
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get('filter-values')
  listFilterValues(
    @Query() query: any,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.projectAccessScope(ctx, 'reader').then((accessScope) =>
      this.svc.listFilterValues(query, { manager: ctx.manager, accessScope }),
    );
  }

  // ==================== CSV ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'admin')
  @Get('export')
  async exportCsv(
    @Query() query: Record<string, unknown>,
    @Query('language') languageRaw: string | undefined,
    @Query('scope') scope: 'template' | 'data' = 'data',
    @Query('fields') fields: string | undefined,
    @Query('preset') preset: string | undefined,
    @Query('status') status: string | undefined,
    @Query('format') formatRaw: unknown,
    @Tenant() ctx: TenantRequest,
    @Res() res: Response,
  ) {
    const format = csvExportFormat(formatRaw, scope);
    // The screen's language (the user's own when the screen sends none), as every shared-layer file.
    const language = await languageOf(this.requireManager(ctx), ctx.tenantId, ctx.userId ?? null, languageRaw);
    // `rows=list` (the dialog): the rows of the list, its filters, search, scope and sort, every page.
    const listQuery = scope === 'template' ? undefined : exportListQuery(query);
    const ids = listQuery
      ? (await this.svc.listIds({ ...listQuery, __export: true }, {
        manager: ctx.manager,
        tenantId: ctx.tenantId,
        accessScope: await this.projectAccessScope(ctx, listAccessLevel(listQuery as ListProjectsQueryInput)),
      })).ids
      : undefined;
    const result = await this.csvSvc.export({
      ids,
      language,
      manager: this.requireManager(ctx),
      tenantId: ctx.tenantId,
      scope,
      fields: fields ? fields.split(',').map((f) => f.trim()) : undefined,
      preset,
      status,
      format,
    });
    res.send(await csvExportBody(res, result));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'admin')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @ImportRoute('portfolio_projects')
  @Post('import')
  @UseInterceptors(FileInterceptor('file', csvImportMulterOptions))
  async importCsv(
    @UploadedFile() file: Express.Multer.File,
    @Query('dryRun') dryRun: string = 'true',
    @Query('operation') operation: 'upsert' | 'update_only' | 'insert_only' = 'upsert',
    @Query('language') languageRaw: string | undefined,
    @Body('unmatched') unmatchedRaw: unknown,
    @Tenant() ctx: TenantRequest,
  ) {
    // The screen's language (the user's own when the screen sends none), as the export.
    const language = await languageOf(this.requireManager(ctx), ctx.tenantId, ctx.userId ?? null, languageRaw);
    return this.csvSvc.import(
      file,
      {
        dryRun: dryRun !== 'false',
        operation,
        unmatched: csvUnmatched(unmatchedRaw),
      },
      {
        manager: this.requireManager(ctx),
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        language,
        access: csvCallerAccess(ctx),
      },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'admin')
  @Get('csv-fields')
  getCsvFields() {
    return this.csvSvc.getFieldInfo();
  }

  // Inline view for embedded images
  // No JWT auth required, but tenant ownership is validated via URL parameter
  @Public()
  @Get('inline/:tenantSlug/:attachmentId')
  async viewAttachmentInline(
    @Param('tenantSlug') tenantSlug: string,
    @Param('attachmentId') attachmentId: string,
    @Req() req: any,
    @Res() res: Response,
  ): Promise<void> {
    // Private + Vary:Cookie on every response (incl. 404) so no shared cache serves
    // tenant bytes and denials aren't cached across sessions.
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Vary', 'Cookie');
    const refreshToken = parseCookieValue(req?.headers?.cookie as string | undefined, REFRESH_TOKEN_COOKIE_NAME);
    const meta = await this.svc.getInlineAttachmentMeta(tenantSlug, attachmentId, refreshToken);
    if (!meta) {
      res.status(404).send('Attachment not found');
      return;
    }
    const obj = await this.storage.getObjectStream(meta.storagePath);
    res.setHeader('Content-Type', obj.contentType || meta.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition('', 'inline'));
    const contentLength = obj.contentLength ?? meta.size ?? null;
    if (contentLength != null) res.setHeader('Content-Length', String(contentLength));
    obj.stream.pipe(res);
  }

  // Attachment download needs to be before :id route
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get('attachments/:attachmentId')
  async downloadAttachment(
    @Param('attachmentId') attachmentId: string,
    @Res() res: Response,
    @Tenant() ctx: TenantRequest,
  ): Promise<void> {
    const meta = await this.svc.getAttachment(attachmentId, { manager: ctx.manager });
    const accessScope = await this.projectAccessScope(ctx, 'reader');
    await this.svc.assertVisible(meta.project_id, accessScope, { manager: ctx.manager });
    const obj = await this.storage.getObjectStream(meta.storage_path);
    res.setHeader('Content-Type', obj.contentType || meta.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(meta.original_filename));
    if (obj.contentLength != null) res.setHeader('Content-Length', String(obj.contentLength));
    obj.stream.pipe(res);
  }

  // ==================== TIMELINE / GANTT DATA ====================
  // Place BEFORE @Get(':id') to avoid route conflict with 'planning' being matched as a project ID

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get('planning/timeline')
  async getTimelineData(
    @Query('months') months: string | undefined,
    // `category=<id>,…`; `status` one value or repeated keys: read and checked by `timelineFilters`.
    @Query('category') category: unknown,
    @Query('status') status: unknown,
    @Tenant() ctx: TenantRequest,
  ) {
    const filters = timelineFilters({ category, status });
    const accessScope = await this.projectAccessScope(ctx, 'reader');
    return this.svc.getTimelineData(
      {
        months: months ? parseInt(months, 10) : undefined,
        ...filters,
      },
      { manager: ctx.manager, accessScope },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id')
  async get(
    @Param('id') idOrRef: string,
    @Query() query: Record<string, unknown>,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id, accessScope } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    const project = await this.svc.get(id, query, {
      manager: ctx.manager,
      accessScope,
      readsBudget: hasLevel(ctx, 'budget', 'reader'),
      linked: await this.projectLinkedReads(ctx),
    });
    return { ...project, can_contribute: await this.canContribute(id, ctx) };
  }

  /**
   * Whether the reader may contribute to this project (tasks, time, managed documents): the check
   * those writes make. A Business Contributor who reads every project through another role
   * contributes only to the projects they take part in.
   */
  private async canContribute(id: string, ctx: TenantRequest): Promise<boolean> {
    if (!hasLevel(ctx, 'portfolio_projects', 'contributor')) return false;
    try {
      await this.resolveForAccess(id, ctx, 'contributor');
      return true;
    } catch (error) {
      if (error instanceof NotFoundException) return false;
      throw error;
    }
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/knowledge')
  async listDocuments(
    @Param('id') idOrRef: string,
    @Tenant() ctx: TenantRequest,
    @Req() req: any,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.knowledge.listDocumentsForEntity('projects', id, {
      manager: ctx.manager,
      userId: req?.user?.sub ?? null,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/knowledge-context')
  async getKnowledgeContext(
    @Param('id') idOrRef: string,
    @Tenant() ctx: TenantRequest,
    @Req() req: any,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.knowledge.getKnowledgeContextForEntity('projects', id, {
      manager: ctx.manager,
      userId: req?.user?.sub ?? null,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/integrated-documents/:slotKey')
  async getIntegratedDocument(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.integratedDocuments.getBySource('projects', id, slotKey, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/integrated-documents/:slotKey/locks')
  async acquireIntegratedDocumentLock(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.acquireLockBySource('projects', id, slotKey, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/integrated-documents/:slotKey/locks/heartbeat')
  async heartbeatIntegratedDocumentLock(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.heartbeatLockBySource(
      'projects',
      id,
      slotKey,
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Delete(':id/integrated-documents/:slotKey/locks')
  async releaseIntegratedDocumentLock(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.releaseLockBySource(
      'projects',
      id,
      slotKey,
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Patch(':id/integrated-documents/:slotKey')
  async updateIntegratedDocument(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Body() body: any,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.updateBySource(
      'projects',
      id,
      slotKey,
      body,
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/integrated-documents/:slotKey/attachments/inline')
  @UseInterceptors(FileInterceptor('file', inlineImageMulterOptions))
  async uploadIntegratedDocumentInlineAttachment(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @UploadedFile() file: Express.Multer.File,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.uploadInlineAttachmentBySource(
      'projects',
      id,
      slotKey,
      file,
      ctx.userId || null,
      { manager: ctx.manager },
    );
  }

  @OutsideCallLimit(RATE_LIMITS.remoteImageImport)
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/integrated-documents/:slotKey/attachments/inline/import')
  async importIntegratedDocumentInlineAttachment(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Body() body: { source_url?: string },
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.importInlineAttachmentBySourceUrl(
      'projects',
      id,
      slotKey,
      body?.source_url || '',
      ctx.userId || null,
      { manager: ctx.manager, releaseConnection: createRequestReleaseConnection(req, this.dataSource, ctx.tenantId) },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.documentImport })
  @Post(':id/integrated-documents/:slotKey/import')
  @UseInterceptors(FileInterceptor('file', documentImportMulterOptions))
  async importIntegratedDocument(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.importDocumentBySource(
      'projects',
      id,
      slotKey,
      file,
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      {
        manager: ctx.manager,
        releaseConnection: createRequestReleaseConnection(req, this.dataSource, ctx.tenantId),
      },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/integrated-documents/:slotKey/versions')
  async listIntegratedDocumentVersions(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.integratedDocuments.listVersionsBySource('projects', id, slotKey, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/integrated-documents/:slotKey/revert/:versionNumber')
  async revertIntegratedDocument(
    @Param('id') idOrRef: string,
    @Param('slotKey') slotKey: string,
    @Param('versionNumber') versionNumber: string,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.integratedDocuments.revertBySource(
      'projects',
      id,
      slotKey,
      Number(versionNumber),
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  /**
   * Creates the project and hands its creator a creation token (`common/creation`), which opens
   * "Cancel creation" (`DELETE :id/creation`) for this record and this person only.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post()
  async create(
    @Body() body: CreateProjectInput,
    @Tenant() ctx: TenantRequest,
  ) {
    const created = await this.svc.create(body as Record<string, unknown>, ctx.tenantId, ctx.userId || null, {
      manager: ctx.manager,
    });
    return withCreationToken('portfolio_projects', created, ctx);
  }

  /**
   * Before "Cancel creation": what was written on the project and its children since its creation
   * (its history's audit rows), with its purpose document counted when its content changed, and
   * its attachments and time entries as they stand. Nothing is written.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Get(':id/creation')
  creationChanges(
    @Param('id') id: string,
    @Query('token') token: string,
    @Tenant() ctx: TenantRequest,
  ): Promise<{ changes: CreationChanges }> {
    return readCreationChanges('portfolio_projects', id, token, ctx, {
      extra: async (changes, manager) => {
        const [counts]: Array<{ attachments: number; time_entries: number }> = await manager.query(
          `SELECT (SELECT count(*)::int FROM portfolio_project_attachments WHERE tenant_id = $1 AND project_id = $2) AS attachments,
                  (SELECT count(*)::int FROM portfolio_project_time_entries WHERE tenant_id = $1 AND project_id = $2) AS time_entries`,
          [ctx.tenantId, id],
        );
        changes = withChildCount(changes, 'document', await countEditedManagedDocuments(manager, ctx.tenantId, 'projects', id));
        changes = withChildCount(changes, 'attachment', counts.attachments);
        return withChildCount(changes, 'time_entry', counts.time_entries);
      },
    });
  }

  /**
   * "Cancel creation": the creator deletes the project they just created, with its token. Projects
   * have no other delete: this route is the only one (`PortfolioProjectCreationService`). Once
   * someone else has written on it, the cancel is over (403 `CREATION_CANCEL_EXPIRED`, checked
   * under its lock).
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Delete(':id/creation')
  cancelCreation(
    @Param('id') id: string,
    @Body() body: { token?: string },
    @Tenant() ctx: TenantRequest,
  ): Promise<void> {
    return cancelCreation('portfolio_projects', id, body?.token, ctx, (manager) => this.creationSvc.deleteCreated(id, ctx.tenantId, ctx.userId || null, manager));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Patch(':id')
  async update(
    @Param('id') idOrRef: string,
    @Body() body: UpdateProjectInput,
    @Tenant() ctx: TenantRequest,
    @Query('tz') timeZone?: string,
  ) {
    assertContributorProjectFields(ctx, body as Record<string, unknown>);
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.update(id, body as Record<string, unknown>, ctx.tenantId, ctx.userId || null, {
      manager: ctx.manager,
      timeZone,
    });
  }

  // ==================== SHARE ====================

  @ShareRateLimit()
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Post(':id/share')
  async share(
    @Param('id') idOrRef: string,
    @Body() body: ShareItemDto,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.svc.shareProject(id, body, ctx.tenantId, ctx.userId || '', {
      manager: ctx.manager,
    });
  }

  // ==================== SOURCE REQUESTS ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/source-requests')
  async linkSourceRequest(
    @Param('id') idOrRef: string,
    @Body() body: { request_id: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.linkSourceRequest(id, body?.request_id, ctx.tenantId, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Delete(':id/source-requests/:requestId')
  async unlinkSourceRequest(
    @Param('id') idOrRef: string,
    @Param('requestId') requestId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.unlinkSourceRequest(id, requestId, {
      manager: ctx.manager,
    });
  }

  // ==================== TEAM MANAGEMENT ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/business-team/bulk-replace')
  async bulkReplaceBusinessTeam(
    @Param('id') idOrRef: string,
    @Body() body: { user_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.bulkReplaceTeam(id, 'business_team', body?.user_ids ?? [], {
      manager: ctx.manager,
      userId: ctx.userId ?? null,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/it-team/bulk-replace')
  async bulkReplaceItTeam(
    @Param('id') idOrRef: string,
    @Body() body: { user_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.bulkReplaceTeam(id, 'it_team', body?.user_ids ?? [], {
      manager: ctx.manager,
      userId: ctx.userId ?? null,
    });
  }

  // ==================== COSTS ====================

  /**
   * The costs of the project (`portfolio_costs`), on a project the person may open: its time, its
   * budget lines with their share and its entered costs (`PortfolioCostsService`). A reader of the
   * costs receives the time by contract type; the detailed view (`contributor` and above) each person
   * with their rate, the team and the members a line covers. With the budget (its frozen photo,
   * masked as the live costs are, or "not frozen") and the variance with its causes
   * (`PortfolioCostBaselinesService`).
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'reader')
  @Get(':id/costs')
  async getCosts(@Param('id') idOrRef: string, @Tenant() ctx: TenantRequest, @Query('tz') tz?: string) {
    if (!hasLevel(ctx, 'portfolio_projects', 'reader')) throw moduleRightRequired('portfolio_projects', 'reader', 'You cannot read projects.');
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.baselines.projectCosts(ctx.tenantId, id, costsViewOf(ctx), {
      manager: this.requireManager(ctx), timeZone: tz, readsBudget: hasLevel(ctx, 'budget', 'reader'),
      readsContributors: hasLevel(ctx, 'portfolio_settings', 'reader'),
      // The rows of a line and the choices: for whoever may save the link's dialog (its write's right).
      writesCosts: hasLevel(ctx, 'portfolio_costs', 'member'),
    }, { member: hasLevel(ctx, 'portfolio_costs', 'member'), admin: hasLevel(ctx, 'portfolio_costs', 'admin') });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'contributor')
  @Post(':id/costs/lines/:lineId/effort/preview')
  async compareFundedEffort(@Param('id') ref: string, @Param('lineId') lineId: string, @Body() body: unknown,
    @Tenant() ctx: TenantRequest, @Query('tz') timeZone?: string) {
    return compareFunding({ ...ctx, manager: this.requireManager(ctx), timeZone }, this.costs, await this.resolve(ref, ctx), lineId, body);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Post(':id/costs/lines/:lineId/effort/align-budget')
  async alignCostsShare(@Param('id') ref: string, @Param('lineId') lineId: string, @Body() body: unknown,
    @Tenant() ctx: TenantRequest, @Query('tz') timeZone?: string) {
    return alignFunding({ ...ctx, manager: this.requireManager(ctx), timeZone }, this.costs, this.costWrites,
      await this.costsOwner(ref, ctx), lineId, body);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/costs/lines/:lineId/effort/apply')
  async adjustFundedEffort(@Param('id') ref: string, @Param('lineId') lineId: string, @Body() body: unknown,
    @Tenant() ctx: TenantRequest, @Query('tz') timeZone?: string) {
    return fundedEffort({ ...ctx, manager: this.requireManager(ctx), timeZone }, await this.resolve(ref, ctx), lineId, body, true);
  }

  /** Freezes the budget of a project in progress, in testing or on hold that has none (E3-11). */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Post(':id/costs/baseline')
  async freezeCostsBaseline(@Param('id') idOrRef: string, @Tenant() ctx: TenantRequest) {
    const id = await this.costsOwner(idOrRef, ctx);
    return this.baselines.freeze(ctx.tenantId, id, { manager: this.requireManager(ctx), userId: ctx.userId ?? null });
  }

  /** Takes the budget again (E3-11): an administrator of the costs, on the same statuses. */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'admin')
  @Post(':id/costs/baseline/redo')
  async redoCostsBaseline(@Param('id') idOrRef: string, @Tenant() ctx: TenantRequest) {
    const id = await this.costsOwner(idOrRef, ctx);
    return this.baselines.redo(ctx.tenantId, id, { manager: this.requireManager(ctx), userId: ctx.userId ?? null });
  }

  /**
   * The project a member of the costs writes on (D7, `portfolio_costs:member`): one they may open,
   * with a read of the projects.
   */
  private async costsOwner(idOrRef: string, ctx: TenantRequest): Promise<string> {
    if (!hasLevel(ctx, 'portfolio_projects', 'reader')) throw moduleRightRequired('portfolio_projects', 'reader', 'You cannot read projects.');
    return (await this.resolveForAccess(idOrRef, ctx, 'reader')).id;
  }

  /**
   * Link or unlink a budget line from the Costs tab: the Relations tab's write (lock, audit, History),
   * on a line the person reads in the budget (D7: the right on the budget, and their data access).
   */
  private writeCostsLine(idOrRef: string, lineId: string, add: boolean, ctx: TenantRequest) {
    if (!hasLevel(ctx, 'portfolio_projects', 'reader')) throw moduleRightRequired('portfolio_projects', 'reader', 'You cannot read projects.');
    return this.projectRelationsContext(ctx).then((relCtx) =>
      this.relations.setProjectLink('budget_lines', lineId, add, relCtx, async () => ({ id: await this.costsOwner(idOrRef, ctx), tenantId: ctx.tenantId })),
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Post(':id/costs/lines')
  linkCostsLine(@Param('id') idOrRef: string, @Body() body: { id?: string }, @Tenant() ctx: TenantRequest) {
    return this.writeCostsLine(idOrRef, String(body?.id ?? ''), true, ctx);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Delete(':id/costs/lines/:lineId')
  unlinkCostsLine(@Param('id') idOrRef: string, @Param('lineId') lineId: string, @Tenant() ctx: TenantRequest) {
    return this.writeCostsLine(idOrRef, lineId, false, ctx);
  }

  /** The share of a linked line for one fiscal year: `{ year, pct }`, `{ year, amount }`, or `{ year }` to clear it. */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Put(':id/costs/lines/:lineId/shares')
  async setCostsShare(@Param('id') idOrRef: string, @Param('lineId') lineId: string, @Body() body: unknown, @Tenant() ctx: TenantRequest, @Query('tz') tz?: string) {
    const id = await this.costsOwner(idOrRef, ctx);
    return this.costWrites.setShare('project', ctx.tenantId, id, lineId, body, { manager: this.requireManager(ctx), userId: ctx.userId ?? null, timeZone: tz });
  }

  /** The team members a linked line covers: `{ user_ids }`. */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Put(':id/costs/lines/:lineId/covered')
  async setCostsCovered(@Param('id') idOrRef: string, @Param('lineId') lineId: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    const id = await this.costsOwner(idOrRef, ctx);
    return this.costWrites.setCovered(ctx.tenantId, id, lineId, body, { manager: this.requireManager(ctx), userId: ctx.userId ?? null });
  }

  /** A cost entered by hand: `{ label, category_id, amounts: { "2026": 12000 } }`. */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Post(':id/costs/items')
  async createCostsItem(@Param('id') idOrRef: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    const id = await this.costsOwner(idOrRef, ctx);
    return this.costWrites.createItem('project', ctx.tenantId, id, body, { manager: this.requireManager(ctx), userId: ctx.userId ?? null });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Patch(':id/costs/items/:itemId')
  async updateCostsItem(@Param('id') idOrRef: string, @Param('itemId') itemId: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    const id = await this.costsOwner(idOrRef, ctx);
    return this.costWrites.updateItem('project', ctx.tenantId, id, itemId, body, { manager: this.requireManager(ctx), userId: ctx.userId ?? null });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_costs', 'member')
  @Delete(':id/costs/items/:itemId')
  async deleteCostsItem(@Param('id') idOrRef: string, @Param('itemId') itemId: string, @Tenant() ctx: TenantRequest) {
    const id = await this.costsOwner(idOrRef, ctx);
    return this.costWrites.deleteItem('project', ctx.tenantId, id, itemId, { manager: this.requireManager(ctx), userId: ctx.userId ?? null });
  }

  // ==================== EFFORT ALLOCATIONS ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/effort-allocations/:effortType')
  async getEffortAllocations(
    @Param('id') idOrRef: string,
    @Param('effortType') effortType: 'it' | 'business',
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.svc.getEffortAllocations(id, effortType, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/effort-allocations/:effortType')
  async setEffortAllocations(
    @Param('id') idOrRef: string,
    @Param('effortType') effortType: 'it' | 'business',
    @Body() body: { allocations: Array<{ user_id: string; allocation_pct: number }> },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.setEffortAllocations(id, effortType, body?.allocations ?? [], {
      manager: ctx.manager,
      userId: ctx.userId,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Delete(':id/effort-allocations/:effortType')
  async resetEffortAllocations(
    @Param('id') idOrRef: string,
    @Param('effortType') effortType: 'it' | 'business',
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.resetEffortAllocations(id, effortType, {
      manager: ctx.manager,
      userId: ctx.userId,
    });
  }

  // ==================== CONTACTS ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/contacts/bulk-replace')
  async bulkReplaceContacts(
    @Param('id') idOrRef: string,
    @Body() body: { contact_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.bulkReplaceContacts(id, body?.contact_ids ?? [], {
      manager: ctx.manager,
      userId: ctx.userId,
    });
  }

  // ==================== RELATIONS ====================

  /** Budget lines, applications, assets, technologies, processes and source requests, in one round trip. */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/relations')
  async getRelations(@Param('id') idOrRef: string, @Tenant() ctx: TenantRequest) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.relations.getProjectRelations(id, await this.projectRelationsContext(ctx));
  }

  /** Link one budget line, application, asset, technology or business process (`{ id }`). */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/relations/:kind')
  linkRelation(
    @Param('id') idOrRef: string,
    @Param('kind') kind: string,
    @Body() body: { id?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.writeRelation(kind, idOrRef, String(body?.id ?? ''), true, ctx);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Delete(':id/relations/:kind/:targetId')
  unlinkRelation(
    @Param('id') idOrRef: string,
    @Param('kind') kind: string,
    @Param('targetId') targetId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.writeRelation(kind, idOrRef, targetId, false, ctx);
  }

  /**
   * `technologies` also needs a read of the infrastructure, before the service runs; `processes`
   * the right to manage business processes (`PortfolioRequestsController.assertProcessWrite`).
   */
  private writeRelation(kind: string, idOrRef: string, targetId: string, add: boolean, ctx: TenantRequest) {
    const relation = projectRelationKindOrThrow(kind);
    if (relation === 'technologies' && !hasLevel(ctx, 'infrastructure', 'reader')) {
      throw moduleRightRequired('infrastructure', 'reader', 'You cannot read technologies.');
    }
    if (relation === 'processes') this.assertProcessWrite(ctx);
    return this.projectRelationsContext(ctx).then((relCtx) =>
      this.relations.setProjectLink(relation, targetId, add, relCtx, async () => {
        const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
        return { id, tenantId: ctx.tenantId };
      }),
    );
  }

  /** A process link needs a read of business processes, then the right to manage them. */
  private assertProcessWrite(ctx: TenantRequest): void {
    if (!hasLevel(ctx, 'business_processes', 'reader')) {
      throw moduleRightRequired('business_processes', 'reader', 'You cannot read this module.');
    }
    if (!hasLevel(ctx, 'business_processes', 'member')) {
      throw moduleRightRequired('business_processes', 'member', 'You cannot edit this module.');
    }
  }

  // ==================== LINKED APPLICATIONS ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/applications/bulk-replace')
  async bulkReplaceLinkedApplications(
    @Param('id') idOrRef: string,
    @Body() body: { application_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    // As the Relations tab: a read of the applications, and only applications in the person's scope.
    if (!hasLevel(ctx, 'applications', 'reader')) throw moduleRightRequired('applications', 'reader', 'You cannot read applications.');
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    const linked = await this.svc.listLinkedApplications(id, { manager: ctx.manager });
    const { applicationScope } = await this.projectRelationsContext(ctx);
    // Only the links to applications the person reads may leave; the answer lists those they read.
    await assertApplicationsInScope(this.requireManager(ctx), body?.application_ids ?? [], applicationScope);
    const removable = await removableLinks(ctx, 'applications', linked.items.map((row: { id: string }) => row.id));
    const answer = await this.svc.bulkReplaceLinkedApplications(id, body?.application_ids ?? [], {
      manager: ctx.manager,
      userId: ctx.userId ?? null,
      removable,
    });
    const visible = await idsInScope(this.requireManager(ctx), 'applications', answer.items.map((row: { id: string }) => row.id), applicationScope);
    return { ...answer, items: answer.items.filter((row: { id: string }) => visible.has(String(row.id))) };
  }

  // ==================== LINKED ASSETS ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/assets/bulk-replace')
  async bulkReplaceLinkedAssets(
    @Param('id') idOrRef: string,
    @Body() body: { asset_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    if (!hasLevel(ctx, 'infrastructure', 'reader')) throw moduleRightRequired('infrastructure', 'reader', 'You cannot read assets.');
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.bulkReplaceLinkedAssets(id, body?.asset_ids ?? [], {
      manager: ctx.manager,
      userId: ctx.userId ?? null,
    });
  }

  // ==================== BUDGET LINES ====================

  /** The lines of both natures in one replacement, the neutral segment: each nature's set is replaced by its ids. */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/budget-lines/bulk-replace')
  async bulkReplaceBudgetLines(
    @Param('id') idOrRef: string,
    @Body() body: { budget_line_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    if (!hasLevel(ctx, 'budget', 'reader')) throw moduleRightRequired('budget', 'reader', 'You cannot read budget lines.');
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    const ids = await budgetLineIdsByNature(ctx.manager as EntityManager, body?.budget_line_ids);
    const opts = { manager: ctx.manager, userId: ctx.userId ?? null };
    const opex = await this.svc.bulkReplaceOpex(id, ids.opex, opts);
    const capex = await this.svc.bulkReplaceCapex(id, ids.capex, opts);
    return joinReplacements([opex, capex]);
  }

  // ==================== OPEX ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/opex/bulk-replace')
  async bulkReplaceOpex(
    @Param('id') idOrRef: string,
    @Body() body: { opex_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    if (!hasLevel(ctx, 'budget', 'reader')) throw moduleRightRequired('budget', 'reader', 'You cannot read budget lines.');
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.bulkReplaceOpex(id, body?.opex_ids ?? [], {
      manager: ctx.manager,
      userId: ctx.userId ?? null,
    });
  }

  // ==================== DEPENDENCIES ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/dependencies')
  async addDependency(
    @Param('id') idOrRef: string,
    @Body() body: { target_type: 'request' | 'project'; target_id: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.addDependency(id, body.target_type, body.target_id, ctx.tenantId, {
      manager: ctx.manager,
      userId: ctx.userId ?? null,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Delete(':id/dependencies/:targetType/:targetId')
  async removeDependency(
    @Param('id') idOrRef: string,
    @Param('targetType') targetType: 'request' | 'project',
    @Param('targetId') targetId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.removeDependency(id, targetType, targetId, {
      manager: ctx.manager,
      userId: ctx.userId ?? null,
    });
  }

  // ==================== URLs ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/urls')
  async replaceUrls(
    @Param('id') idOrRef: string,
    @Body() body: { urls: Array<{ url: string; label?: string }> },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.replaceUrls(id, body?.urls ?? [], {
      manager: ctx.manager,
      userId: ctx.userId,
    });
  }

  // ==================== COMMENTS ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/comments')
  async addComment(
    @Param('id') idOrRef: string,
    @Body() body: {
      content: string;
      context?: string;
      is_decision?: boolean;
      decision_outcome?: string;
      new_status?: string;
    },
    @Tenant() ctx: TenantRequest,
    @Query('tz') timeZone?: string,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.addComment(
      id,
      body?.content ?? '',
      body?.context ?? null,
      ctx.tenantId,
      ctx.userId || null,
      {
        manager: ctx.manager,
        isDecision: body?.is_decision,
        decisionOutcome: body?.decision_outcome,
        newStatus: body?.new_status,
        timeZone,
      },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Patch(':id/comments/:activityId')
  async updateComment(
    @Param('id') idOrRef: string,
    @Param('activityId', ParseUUIDPipe) activityId: string,
    @Body() body: { content: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    if (!ctx.userId) {
      throw new Error('User ID required');
    }
    return this.svc.updateComment(id, activityId, body?.content ?? '', ctx.userId, {
      manager: ctx.manager,
    });
  }

  // ==================== ATTACHMENTS ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', attachmentMulterOptions))
  async uploadAttachment(
    @Param('id') idOrRef: string,
    @UploadedFile() file: Express.Multer.File,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.uploadAttachment(id, file, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  // Inline attachment upload for rich text editor images
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/attachments/inline')
  @UseInterceptors(FileInterceptor('file', inlineImageMulterOptions))
  async uploadInlineAttachment(
    @Param('id') idOrRef: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('source_field') sourceField: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.uploadInlineAttachment(id, file, sourceField || 'content', ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @OutsideCallLimit(RATE_LIMITS.remoteImageImport)
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/attachments/inline/import')
  async importInlineAttachment(
    @Param('id') idOrRef: string,
    @Body() body: { source_field?: string; source_url?: string },
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.importInlineAttachmentFromUrl(
      id,
      body?.source_url || '',
      body?.source_field || 'content',
      ctx.userId || null,
      { manager: ctx.manager, releaseConnection: createRequestReleaseConnection(req, this.dataSource, ctx.tenantId) },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Delete(':id/attachments/:attachmentId')
  async deleteAttachment(
    @Param('id') idOrRef: string,
    @Param('attachmentId') attachmentId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.deleteAttachment(id, attachmentId, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  // ==================== PHASES ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/phases')
  async listPhases(
    @Param('id') idOrRef: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.svc.listPhases(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/phases')
  async createPhase(
    @Param('id') idOrRef: string,
    @Body() body: { name: string; planned_start?: string; planned_end?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.createPhase(id, body, ctx.tenantId, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Patch(':id/phases/:phaseId')
  async updatePhase(
    @Param('id') idOrRef: string,
    @Param('phaseId') phaseId: string,
    @Body() body: { name?: string; planned_start?: string; planned_end?: string; status?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.updatePhase(id, phaseId, body as Record<string, unknown>, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Delete(':id/phases/:phaseId')
  async deletePhase(
    @Param('id') idOrRef: string,
    @Param('phaseId') phaseId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.deletePhase(id, phaseId, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/phases/reorder')
  async reorderPhases(
    @Param('id') idOrRef: string,
    @Body() body: ReorderPhasesDto,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.reorderPhases(id, body.phase_ids, ctx.tenantId, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/phases/:phaseId/toggle-milestone')
  async togglePhaseMilestone(
    @Param('id') idOrRef: string,
    @Param('phaseId') phaseId: string,
    @Body() body: { enabled: boolean; milestone_name?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.togglePhaseMilestone(
      id,
      phaseId,
      body.enabled,
      body.milestone_name || null,
      ctx.tenantId,
      ctx.userId || null,
      { manager: ctx.manager },
    );
  }

  // ==================== MILESTONES ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/milestones')
  async listMilestones(
    @Param('id') idOrRef: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.svc.listMilestones(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/milestones')
  async createMilestone(
    @Param('id') idOrRef: string,
    @Body() body: { name: string; phase_id?: string; target_date?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.createMilestone(id, body, ctx.tenantId, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Patch(':id/milestones/:milestoneId')
  async updateMilestone(
    @Param('id') idOrRef: string,
    @Param('milestoneId') milestoneId: string,
    @Body() body: { name?: string; target_date?: string; status?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.updateMilestone(id, milestoneId, body as Record<string, unknown>, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Delete(':id/milestones/:milestoneId')
  async deleteMilestone(
    @Param('id') idOrRef: string,
    @Param('milestoneId') milestoneId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.deleteMilestone(id, milestoneId, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  // ==================== APPLY TEMPLATE ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'member')
  @Post(':id/apply-template')
  async applyPhaseTemplate(
    @Param('id') idOrRef: string,
    @Body() body: { template_id: string; replace?: boolean },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'member');
    return this.svc.applyPhaseTemplate(
      id,
      body.template_id,
      { replace: body.replace },
      ctx.tenantId,
      ctx.userId || null,
      { manager: ctx.manager },
    );
  }

  // ==================== TIME ENTRIES ====================

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'reader')
  @Get(':id/time-entries')
  async listTimeEntries(
    @Param('id') idOrRef: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'reader');
    return this.svc.listTimeEntries(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Post(':id/time-entries')
  async createTimeEntry(
    @Param('id') idOrRef: string,
    @Body() body: {
      category: 'it' | 'business';
      user_id?: string;
      hours: number;
      notes?: string;
      logged_at: string;
    },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    return this.svc.createTimeEntry(id, body, ctx.tenantId, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Patch(':id/time-entries/:entryId')
  async updateTimeEntry(
    @Param('id') idOrRef: string,
    @Param('entryId') entryId: string,
    @Body() body: {
      category?: 'it' | 'business';
      user_id?: string;
      hours?: number;
      notes?: string;
      logged_at?: string;
    },
    @Req() req: { isAdmin?: boolean },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    const isAdmin = req?.isAdmin === true;
    return this.svc.updateTimeEntry(id, entryId, body, ctx.userId || null, isAdmin, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_projects', 'contributor')
  @Delete(':id/time-entries/:entryId')
  async deleteTimeEntry(
    @Param('id') idOrRef: string,
    @Param('entryId') entryId: string,
    @Req() req: { isAdmin?: boolean },
    @Tenant() ctx: TenantRequest,
  ) {
    const { id } = await this.resolveForAccess(idOrRef, ctx, 'contributor');
    const isAdmin = req?.isAdmin === true;
    return this.svc.deleteTimeEntry(id, entryId, ctx.userId || null, isAdmin, {
      manager: ctx.manager,
    });
  }
}
