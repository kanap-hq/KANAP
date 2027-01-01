import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { requestContextMissing, businessContributorNoAccess } from '../auth/module-right-required';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { InterfacesService } from './services';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { attachmentMulterOptions, documentImportMulterOptions, inlineImageMulterOptions } from '../common/upload';
import { contentDisposition } from '../common/content-disposition';
import { StorageService } from '../common/storage/storage.service';
import { createRequestReleaseConnection } from '../common/import-connection';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { RATE_LIMITS } from '../common/rate-limit';
import { OutsideCallLimit, RateLimitGuard } from '../common/rate-limit.guard';
import {
  CreateInterfaceInput,
  UpdateInterfaceInput,
  ListInterfacesQueryInput,
} from './dto';
import { IntegratedDocumentsService } from '../knowledge/integrated-documents.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { ShareItemDto } from '../notifications/dto/share-item.dto';
import { ShareRateLimit } from '../notifications/share-rate-limit';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { readJobChoices, readJobRunnerChoices } from '../interface-bindings/job-runner-choices';
import { interfaceRelationKindOrThrow } from './interface-relations';
import { cancelCreation, readCreationChanges, withCreationToken } from '../common/creation/creation-routes';
import { detailReader, instanceSelection, usageView } from './interface-read-query';
import { countEditedManagedDocuments, withChildCount, type CreationChanges } from '../common/creation/creation-changes';

@UseGuards(JwtAuthGuard)
@Controller('interfaces')
export class InterfacesController {
  constructor(
    private readonly svc: InterfacesService,
    private readonly storage: StorageService,
    private readonly integratedDocuments: IntegratedDocumentsService,
    private readonly knowledge: KnowledgeService,
    private readonly dataSource: DataSource,
  ) {}

  private applicationReadScope(ctx: TenantRequest) {
    if (!ctx.manager) {
      throw requestContextMissing('Access scope could not be resolved');
    }
    return resolveBusinessContributorScopeForUser({
      manager: ctx.manager,
      userId: ctx.userId,
      tenantId: ctx.tenantId,
    }, 'applications', 'reader');
  }

  private async assertUnrestrictedApplicationReader(ctx: TenantRequest) {
    if (await this.applicationReadScope(ctx)) {
      throw businessContributorNoAccess('interfaces', 'Business Contributor cannot access interfaces');
    }
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get()
  async list(
    @Query() query: ListInterfacesQueryInput,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    const usageReader = usageView(query, ctx);
    if (usageReader) {
      return this.svc.list(query, { manager: ctx.manager, usageReader, interfaceInstanceSelection: instanceSelection(query) });
    }
    return this.svc.list(query, { manager: ctx.manager, reader: ctx });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('ids')
  async listIds(
    @Query() query: ListInterfacesQueryInput,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    // The same selection as the list, so prev/next walks the rows it shows.
    const usageReader = usageView(query, ctx);
    if (usageReader) {
      return this.svc.listIds(query, { manager: ctx.manager, usageReader, interfaceInstanceSelection: instanceSelection(query) });
    }
    return this.svc.listIds(query, { manager: ctx.manager, reader: ctx });
  }

  // Declared before ':id', which would otherwise take 'filter-values' for an id.
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('filter-values/business-processes')
  async businessProcessFilterValues(@Tenant() ctx: TenantRequest) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.businessProcessFilterValues({ manager: ctx.manager, reader: ctx });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('filter-values/middleware')
  async middlewareFilterValues(@Tenant() ctx: TenantRequest) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.middlewareFilterValues({ manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('filter-values/flow/:field')
  async flowFilterValues(@Tenant() ctx: TenantRequest, @Param('field') field: string) {
    await this.assertUnrestrictedApplicationReader(ctx);
    if (field !== 'integration_pattern' && field !== 'data_format') throw new BadRequestException('Unknown interface flow field.');
    return this.svc.flowFilterValues(field, { manager: ctx.manager });
  }

  // Where a job may run (a deployment or a server), for the editor of an instance; before ':id' too.
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('job-runners')
  async jobRunners(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return readJobRunnerChoices(ctx.manager!, ctx, query);
  }

  // The jobs a flow may take, by name, with their place and their interfaces; before ':id' too.
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('jobs')
  async jobs(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return readJobChoices(ctx.manager!, ctx, query);
  }

  // The Companies column's values (the effective companies by name, null for none); before ':id' too.
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('filter-values/companies')
  async companyFilterValues(@Tenant() ctx: TenantRequest) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.companyFilterValues({ manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('map')
  async getMap(
    @Query() query: ListInterfacesQueryInput,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    if ((query as { view?: unknown }).view === 'flows') return this.svc.getFlowMap(query, ctx.tenantId, { manager: ctx.manager, usageReader: ctx });
    const usageReader = usageView(query, ctx);
    if (usageReader) {
      return this.svc.getMap(query, ctx.tenantId, { manager: ctx.manager, usageReader, interfaceInstanceSelection: instanceSelection(query, 'prod') });
    }
    return this.svc.getMap(query, ctx.tenantId, { manager: ctx.manager });
  }

  // What a delete of `ids` would refuse (interfaces with bindings), asked before the confirmation.
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'admin')
  @Post('delete-check')
  deleteCheck(@Body() body: { ids: string[] }, @Tenant() ctx: TenantRequest) {
    return this.svc.deleteCheck(Array.isArray(body?.ids) ? body.ids : [], { manager: ctx.manager });
  }

  @ShareRateLimit()
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Post(':id/share')
  async share(
    @Param('id') id: string,
    @Body() body: ShareItemDto,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.shareInterface(id, body, ctx.tenantId, ctx.userId || '', {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('by-application/:applicationId')
  async listByApplication(
    @Param('applicationId') applicationId: string,
    @Tenant() ctx: TenantRequest,
    @Query() query?: Record<string, unknown>,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    const usageReader = usageView(query, ctx);
    if (usageReader) {
      return this.svc.listByApplication(applicationId, ctx.tenantId, { manager: ctx.manager, usageReader, interfaceInstanceSelection: instanceSelection(query) });
    }
    return this.svc.listByApplication(applicationId, ctx.tenantId, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/connection-links')
  async listConnectionLinksForInterface(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    const usageReader = usageView(query, ctx);
    if (usageReader) {
      return this.svc.listConnectionLinksForInterface(id, ctx.tenantId, query, {
        manager: ctx.manager, usageReader, interfaceInstanceSelection: instanceSelection(query),
      });
    }
    return this.svc.listConnectionLinksForInterface(id, ctx.tenantId, query, {
      manager: ctx.manager, historicalReader: ctx,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/integrated-documents/:slotKey')
  async getIntegratedDocument(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.getBySource('interfaces', id, slotKey, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/integrated-documents/:slotKey/locks')
  async acquireIntegratedDocumentLock(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.acquireLockBySource('interfaces', id, slotKey, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/integrated-documents/:slotKey/locks/heartbeat')
  async heartbeatIntegratedDocumentLock(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.heartbeatLockBySource(
      'interfaces',
      id,
      slotKey,
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Delete(':id/integrated-documents/:slotKey/locks')
  async releaseIntegratedDocumentLock(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.releaseLockBySource(
      'interfaces',
      id,
      slotKey,
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Patch(':id/integrated-documents/:slotKey')
  async updateIntegratedDocument(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Body() body: any,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.updateBySource(
      'interfaces',
      id,
      slotKey,
      body,
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/integrated-documents/:slotKey/attachments/inline')
  @UseInterceptors(FileInterceptor('file', inlineImageMulterOptions))
  async uploadIntegratedDocumentInlineAttachment(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @UploadedFile() file: Express.Multer.File,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.uploadInlineAttachmentBySource(
      'interfaces',
      id,
      slotKey,
      file,
      ctx.userId || null,
      { manager: ctx.manager },
    );
  }

  @OutsideCallLimit(RATE_LIMITS.remoteImageImport)
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/integrated-documents/:slotKey/attachments/inline/import')
  async importIntegratedDocumentInlineAttachment(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Body() body: { source_url?: string },
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.importInlineAttachmentBySourceUrl(
      'interfaces',
      id,
      slotKey,
      body?.source_url || '',
      ctx.userId || null,
      { manager: ctx.manager, releaseConnection: createRequestReleaseConnection(req, this.dataSource, ctx.tenantId) },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.documentImport })
  @Post(':id/integrated-documents/:slotKey/import')
  @UseInterceptors(FileInterceptor('file', documentImportMulterOptions))
  async importIntegratedDocument(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.importDocumentBySource(
      'interfaces',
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
  @RequireLevel('applications', 'reader')
  @Get(':id/integrated-documents/:slotKey/versions')
  async listIntegratedDocumentVersions(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.listVersionsBySource('interfaces', id, slotKey, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/integrated-documents/:slotKey/revert/:versionNumber')
  async revertIntegratedDocument(
    @Param('id') id: string,
    @Param('slotKey') slotKey: string,
    @Param('versionNumber') versionNumber: string,
    @Req() req: any,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.integratedDocuments.revertBySource(
      'interfaces',
      id,
      slotKey,
      Number(versionNumber),
      ctx.userId || null,
      req?.headers?.['x-lock-token'],
      { manager: ctx.manager },
    );
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/knowledge-context')
  async getKnowledgeContext(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.knowledge.getKnowledgeContextForEntity('interfaces', id, {
      manager: ctx.manager,
      userId: ctx.userId || null,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id')
  async get(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.get(id, query, { manager: ctx.manager, reader: ctx, usageReader: detailReader(query, ctx) });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/legs')
  async listLegs(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
    @Query() query?: Record<string, unknown>,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listLegs(id, { manager: ctx.manager, usageReader: usageView(query, ctx) });
  }

  /**
   * Creates the interface and hands its creator a creation token (`common/creation`), which opens
   * "Cancel" (`DELETE :id/creation`) for this record and this person only. The screen creates it
   * once its draft has its title and both applications.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post()
  async create(
    @Body() body: CreateInterfaceInput,
    @Tenant() ctx: TenantRequest,
  ) {
    const created = await this.svc.create(body as Record<string, unknown>, ctx.tenantId, ctx.userId || null, { manager: ctx.manager, reader: ctx });
    return withCreationToken('interfaces', created, ctx);
  }

  /**
   * Before "Cancel": what was written on the interface and its children since its creation (its
   * history's audit rows), its edited specification and its attachments. Nothing is written.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Get(':id/creation')
  creationChanges(
    @Param('id') id: string,
    @Query('token') token: string,
    @Tenant() ctx: TenantRequest,
  ): Promise<{ changes: CreationChanges }> {
    return readCreationChanges('interfaces', id, token, ctx, {
      extra: async (changes, manager) => {
        changes = withChildCount(changes, 'document', await countEditedManagedDocuments(manager, ctx.tenantId, 'interfaces', id));
        const [{ total }] = await manager.query(
          'SELECT count(*)::int AS total FROM interface_attachments WHERE tenant_id = $1 AND interface_id = $2',
          [ctx.tenantId, id],
        );
        return withChildCount(changes, 'attachment', total);
      },
    });
  }

  /**
   * "Cancel" of an interface being created: its creator deletes it with its token, even without the
   * delete right (admin), while nobody else has written on it (403 `CREATION_CANCEL_EXPIRED`
   * otherwise, checked under its lock). Same delete as `DELETE :id`, with the bindings the creator
   * added meanwhile.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Delete(':id/creation')
  cancelCreation(
    @Param('id') id: string,
    @Body() body: { token?: string },
    @Tenant() ctx: TenantRequest,
  ): Promise<void> {
    return cancelCreation('interfaces', id, body?.token, ctx, (manager) => this.svc.delete(id, ctx.userId || null, { manager, usageReader: ctx, creatorCancellation: true, deleteRelatedBindings: true }));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Get(':id/duplicate/options')
  previewCopy(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.previewCopy(id, { manager: ctx.manager, usageReader: ctx });
  }

  /**
   * What duplicating for a company does with the bindings: each one copied onto that company's
   * deployment, or left out and why (`interface-copy-for-company.ts`). Nothing is written.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/duplicate/preview')
  previewDuplicate(
    @Param('id') id: string,
    @Body() body: { company_id?: string; interface_instance_ids?: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.previewDuplicate(id, { company_id: body?.company_id, interface_instance_ids: body?.interface_instance_ids }, { manager: ctx.manager, usageReader: ctx });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/duplicate')
  duplicate(
    @Param('id') id: string,
    @Body() body: { copyBindings?: boolean; fingerprint?: string; company_id?: string; interface_instance_ids?: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.duplicate(id, ctx.tenantId, ctx.userId || null, {
      manager: ctx.manager,
      usageReader: ctx, fingerprint: body?.fingerprint,
      copyBindings: body?.copyBindings === true,
      companyId: body?.company_id,
      interfaceInstanceIds: body?.interface_instance_ids,
    });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: UpdateInterfaceInput,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.update(id, body as Record<string, unknown>, ctx.tenantId, ctx.userId || null, { manager: ctx.manager, reader: ctx });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Patch(':id/legs')
  async updateLegs(
    @Param('id') id: string,
    @Body() body: { legs: Array<Record<string, unknown>> },
    @Tenant() ctx: TenantRequest,
  ) {
    const result = await this.svc.updateLegs(id, body, ctx.tenantId, ctx.userId || null, {
      manager: ctx.manager,
    });
    // The response contains the same effective technical values as GET /legs.
    return await this.applicationReadScope(ctx) ? { items: [], withheld: 'applications' } : result;
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'admin')
  @Delete('bulk')
  bulkDelete(
    @Body() body: { ids: string[]; deleteRelatedBindings?: boolean },
    @Tenant() ctx: TenantRequest,
  ) {
    const ids: string[] = Array.isArray(body?.ids) ? body.ids : [];
    return this.svc.bulkDelete(ids, ctx.userId || null, {
      manager: ctx.manager, usageReader: ctx,
      deleteRelatedBindings: body?.deleteRelatedBindings === true,
    });
  }

  // Admin, as the list's bulk delete, the only screen that deletes an interface: the delete takes
  // its integrated documents with it, whatever the Knowledge library rights.
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'admin')
  @Delete(':id')
  delete(
    @Param('id') id: string,
    @Body() body: { deleteRelatedBindings?: boolean },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.delete(id, ctx.userId || null, {
      manager: ctx.manager, usageReader: ctx,
      deleteRelatedBindings: body?.deleteRelatedBindings === true,
    });
  }

  // Owners
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/owners')
  async listOwners(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listOwners(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/owners/bulk-replace')
  bulkReplaceOwners(
    @Param('id') id: string,
    @Body() body: { owners: Array<{ user_id: string; owner_type: 'business' | 'it' }> },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.bulkReplaceOwners(id, body?.owners ?? [], ctx.userId || null, { manager: ctx.manager });
  }

  // Companies
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/companies')
  async listCompanies(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listCompanies(id, { manager: ctx.manager });
  }

  /**
   * What `POST :id/companies/bulk-replace` would take with it for the same list: the bindings the new
   * restriction would leave out of rule I3, the fingerprint and the blockers. Nothing is written.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/companies/preview')
  previewCompanies(
    @Param('id') id: string,
    @Body() body: { company_ids: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.previewCompanies(id, body?.company_ids ?? [], ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/companies/bulk-replace')
  bulkReplaceCompanies(
    @Param('id') id: string,
    @Body() body: { company_ids: string[]; removal_fingerprint?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const fingerprint = typeof body?.removal_fingerprint === 'string' && body.removal_fingerprint.trim() ? body.removal_fingerprint.trim() : null;
    return this.svc.bulkReplaceCompanies(id, body?.company_ids ?? [], ctx.userId || null, { manager: ctx.manager, removalFingerprint: fingerprint });
  }

  // Dependencies
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/dependencies')
  async listDependencies(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listDependencies(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/dependencies/bulk-replace')
  bulkReplaceDependencies(
    @Param('id') id: string,
    @Body() body: { upstream_ids?: string[]; downstream_ids?: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.bulkReplaceDependencies(
      id,
      body?.upstream_ids ?? [],
      body?.downstream_ids ?? [],
      ctx.userId || null,
      { manager: ctx.manager },
    );
  }

  /** The Relations tab: upstream and downstream interfaces in one round trip. `:id` is a uuid or `INT-n`. */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/relations')
  async relations(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.relations(id, { manager: ctx.manager });
  }

  /** Link one upstream or downstream interface (`{ id }`). */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/relations/:kind')
  linkRelation(
    @Param('id') id: string,
    @Param('kind') kind: string,
    @Body() body: { id?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.writeRelation(kind, id, String(body?.id ?? ''), true, ctx);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Delete(':id/relations/:kind/:targetId')
  unlinkRelation(
    @Param('id') id: string,
    @Param('kind') kind: string,
    @Param('targetId') targetId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.writeRelation(kind, id, targetId, false, ctx);
  }

  /** An unknown kind is 404 before the access scope is read. */
  private async writeRelation(kind: string, ref: string, targetId: string, add: boolean, ctx: TenantRequest) {
    interfaceRelationKindOrThrow(kind);
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.setRelation(kind, ref, targetId, add, ctx.userId || null, { manager: ctx.manager });
  }

  // Key identifiers
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/key-identifiers')
  async listKeyIdentifiers(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listKeyIdentifiers(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/key-identifiers/bulk-replace')
  bulkReplaceKeyIdentifiers(
    @Param('id') id: string,
    @Body()
    body: { items: Array<{ source_identifier: string; destination_identifier: string; identifier_notes?: string | null }> },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.bulkReplaceKeyIdentifiers(id, body?.items ?? [], ctx.userId || null, { manager: ctx.manager });
  }

  // Data residency
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/data-residency')
  async listDataResidency(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listDataResidency(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/data-residency/bulk-replace')
  bulkReplaceDataResidency(
    @Param('id') id: string,
    @Body() body: { countries: string[] },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.bulkReplaceDataResidency(id, body?.countries ?? [], ctx.userId || null, { manager: ctx.manager });
  }

  // Links
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/links')
  async listLinks(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listLinks(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/links/bulk-replace')
  bulkReplaceLinks(
    @Param('id') id: string,
    @Body() body: { links: Array<{ kind?: string; description?: string | null; url: string }> },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.bulkReplaceLinks(id, body?.links ?? [], ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/links')
  createLink(
    @Param('id') id: string,
    @Body() body: { description?: string; url: string },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.createLink(id, body, ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Patch(':id/links/:linkId')
  updateLink(
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @Body() body: { description?: string; url?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.updateLink(id, linkId, body, ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Delete(':id/links/:linkId')
  deleteLink(
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.deleteLink(id, linkId, ctx.userId || null, { manager: ctx.manager });
  }

  // Attachments for interface id
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/attachments')
  async listAttachments(
    @Param('id') id: string,
    @Tenant() ctx: TenantRequest,
  ) {
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.listAttachments(id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', attachmentMulterOptions))
  uploadAttachment(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: Record<string, unknown>,
    @Tenant() ctx: TenantRequest,
  ) {
    return this.svc.uploadAttachment(id, file, body, ctx.userId || null, {
      manager: ctx.manager,
    });
  }

  // Attachments: static segment before :id for download
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('attachments/:attachmentId')
  async downloadAttachment(
    @Param('attachmentId') attachmentId: string,
    @Res() res: Response,
    @Tenant() ctx: TenantRequest,
  ): Promise<void> {
    await this.assertUnrestrictedApplicationReader(ctx);
    const meta = await this.svc.downloadAttachment(attachmentId, { manager: ctx.manager });
    const obj = await this.storage.getObjectStream(meta.storage_path);
    res.setHeader('Content-Type', obj.contentType || meta.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(meta.original_filename));
    if (obj.contentLength != null) res.setHeader('Content-Length', String(obj.contentLength));
    obj.stream.pipe(res);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Patch('attachments/:attachmentId/delete')
  async deleteAttachment(
    @Param('attachmentId') attachmentId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    // As the download: interfaces are outside a Business Contributor's participation scope.
    await this.assertUnrestrictedApplicationReader(ctx);
    return this.svc.deleteAttachment(attachmentId, ctx.userId || null, {
      manager: ctx.manager,
    });
  }
}
