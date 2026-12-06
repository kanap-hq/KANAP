import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { ImportRoute } from '../audit/security-events';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { ReadOnlyRoute, RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { contentDisposition } from '../common/content-disposition';
import { canReadResource } from '../common/record-usages';
import { resolveBudgetLine, resolveBudgetLineForWrite } from '../common/resolve-item-id';
import { LongRunningRequest, BULK_WRITE_TIMEOUTS } from '../common/request-db-timeouts';
import { StorageService } from '../common/storage/storage.service';
import { attachmentMulterOptions } from '../common/upload';
import { SupplierContactRole } from '../contacts/supplier-contact.entity';
import { FreezeService } from '../freeze/freeze.service';
import { ShareItemDto } from '../notifications/dto/share-item.dto';
import { ShareRateLimit } from '../notifications/share-rate-limit';
import { BudgetFileService } from './budget-file/budget-file.service';
import { BudgetFileSizeInterceptor, budgetFileMulterOptions } from './budget-file/upload';
import { budgetLineNatureOfChild } from './budget-line-links';
import {
  importBudgetFileRoute,
  lineTechnologies,
  lineYearlyTotals,
  preflightBudgetFileRoute,
  replaceLineApplications,
  replaceLineProjects,
  replaceLineTechnologies,
  type LineTarget,
} from './budget-line-routes';
import { BudgetLineTypeChangeService } from './budget-line-type-change.service';
import { budgetNatureParam, type BudgetNature } from './budget-nature';
import { CapexItemContactsService, SpendItemContactsService } from './spend-item-contacts.service';
import { CapexItemsService, SpendItemsService } from './spend-items.service';

/**
 * The routes of one budget line's children under `/budget-lines`, for a line of either nature: the
 * line is named by its UUID or a reference (`BL-n`, `OPX-n`, `CPX-n`) and served by the item
 * service of its nature, the one of the `/spend-items` routes and of the `/capex-items` aliases,
 * with the same guards. A line the person cannot read (data access included) is 404 "Budget line
 * not found". A read takes the reference by the rule of the reads (`resolveBudgetLine`), a write
 * by the rule of the writes (`resolveBudgetLineForWrite`: `CPX-n` is the old number only); the
 * check of a change of type follows the change. The children of a CAPEX line keep the shape the aliases give them (`capex_item_id`).
 * The line itself, its list and the line operations are in `budget-lines.controller.ts`.
 */
@UseGuards(JwtAuthGuard)
@Controller('budget-lines')
export class BudgetLineChildrenController {
  constructor(
    private readonly opex: SpendItemsService,
    private readonly capex: CapexItemsService,
    private readonly opexContacts: SpendItemContactsService,
    private readonly capexContacts: CapexItemContactsService,
    private readonly storage: StorageService,
    private readonly typeChange: BudgetLineTypeChangeService,
    private readonly budgetFile: BudgetFileService,
    private readonly audit: AuditService,
    private readonly freeze: FreezeService,
  ) {}

  private items(nature: BudgetNature): SpendItemsService {
    return nature === 'capex' ? this.capex : this.opex;
  }

  private contacts(nature: BudgetNature): SpendItemContactsService {
    return nature === 'capex' ? this.capexContacts : this.opexContacts;
  }

  /** The line a read names, of either nature, under the person's access (`resolveBudgetLine`). */
  private resolveLine(ref: string, ctx: TenantRequest): Promise<{ id: string; nature: BudgetNature }> {
    return resolveBudgetLine(ref, ctx.manager as EntityManager);
  }

  /** The line a write names, by the rule of the writes: `OPX-n` and `CPX-n` are the old number only (`resolveBudgetLineForWrite`). */
  private writeLine(ref: string, ctx: TenantRequest): Promise<{ id: string; nature: BudgetNature }> {
    return resolveBudgetLineForWrite(ref, ctx.manager as EntityManager);
  }

  /** The line a replacement names and the item service of its nature (the shared bodies of `budget-line-routes.ts`). */
  private async lineTarget(ref: string, ctx: TenantRequest): Promise<LineTarget> {
    const line = await this.writeLine(ref, ctx);
    return { id: line.id, svc: this.items(line.nature) };
  }

  private fileInput(language: string, dateOrder: string, decimalMark: string, createSuppliers: string, choices: unknown) {
    return { language, dateOrder, decimalMark, createSuppliers, choices };
  }

  /**
   * The budget file's preflight (C2a). `nature`: the nature of the rows that name none (`opex` or
   * `capex`), the one the routes of each nature gave. A read: a frozen tenant keeps it.
   */
  @ReadOnlyRoute()
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'admin')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @Post('budget-file/preflight')
  @HttpCode(200)
  @UseInterceptors(BudgetFileSizeInterceptor, FileInterceptor('file', budgetFileMulterOptions))
  preflightBudgetFile(
    @UploadedFile() file: Express.Multer.File,
    @Query('nature') nature: string,
    @Query('language') language: string,
    @Query('dateOrder') dateOrder: string,
    @Query('decimalMark') decimalMark: string,
    @Query('createSuppliers') createSuppliers: string,
    @Body('choices') choices: unknown,
    @Tenant() ctx: TenantRequest,
  ) {
    const scope = budgetNatureParam(nature);
    return preflightBudgetFileRoute(this.budgetFile, scope, file, this.fileInput(language, dateOrder, decimalMark, createSuppliers, choices), ctx);
  }

  /** The load (C2b), `nature` as for the preflight. Not a read. */
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'admin')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @ImportRoute('budget_lines')
  @Post('budget-file/import')
  @HttpCode(200)
  @UseInterceptors(BudgetFileSizeInterceptor, FileInterceptor('file', budgetFileMulterOptions))
  importBudgetFile(
    @UploadedFile() file: Express.Multer.File,
    @Body('snapshot') snapshot: string,
    @Query('nature') nature: string,
    @Query('language') language: string,
    @Query('dateOrder') dateOrder: string,
    @Query('decimalMark') decimalMark: string,
    @Query('createSuppliers') createSuppliers: string,
    @Body('choices') choices: unknown,
    @Tenant() ctx: TenantRequest,
    @Req() req: any,
  ) {
    const scope = budgetNatureParam(nature);
    return importBudgetFileRoute(
      this.budgetFile,
      scope,
      file,
      snapshot,
      this.fileInput(language, dateOrder, decimalMark, createSuppliers, choices),
      { opex: this.opex, capex: this.capex, audit: this.audit, freeze: this.freeze },
      ctx,
      req,
    );
  }

  // Attachments by their own id: static segments, declared before the `:id` routes.
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get('attachments/:attachmentId')
  async downloadAttachment(
    @Param('attachmentId') attachmentId: string,
    @Res() res: Response,
    @Tenant() ctx: TenantRequest,
  ): Promise<void> {
    const nature = await budgetLineNatureOfChild(ctx.manager as EntityManager, 'attachment', ctx.tenantId, attachmentId);
    const meta = await this.items(nature).downloadAttachment(attachmentId, { manager: ctx.manager });
    const obj = await this.storage.getObjectStream(meta.storage_path);
    res.setHeader('Content-Type', obj.contentType || meta.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(meta.original_filename));
    if (obj.contentLength != null) res.setHeader('Content-Length', String(obj.contentLength));
    obj.stream.pipe(res);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Patch('attachments/:attachmentId/delete')
  async deleteAttachment(
    @Param('attachmentId') attachmentId: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const nature = await budgetLineNatureOfChild(ctx.manager as EntityManager, 'attachment', ctx.tenantId, attachmentId);
    return this.items(nature).deleteAttachment(attachmentId, ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get(':id/attachments')
  async listAttachments(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await this.resolveLine(ref, ctx);
    return this.items(line.nature).listAttachments(line.id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', attachmentMulterOptions))
  async uploadAttachment(
    @Param('id') ref: string,
    @UploadedFile() file: Express.Multer.File,
    @Tenant() ctx: TenantRequest,
  ) {
    const line = await this.writeLine(ref, ctx);
    return this.items(line.nature).uploadAttachment(line.id, file, ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get(':id/yearly-totals')
  async yearlyTotals(
    @Param('id') ref: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Tenant() ctx: TenantRequest,
  ) {
    const line = await this.resolveLine(ref, ctx);
    return lineYearlyTotals(this.items(line.nature), line.id, from, to, ctx);
  }

  /** What the workspace polls to learn that someone else changed the line or its budget (`item-meta.ts`). */
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get(':id/meta')
  async meta(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await this.resolveLine(ref, ctx);
    return this.items(line.nature).meta(line.id, ctx.tenantId, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get(':id/relation-counts')
  async relationCounts(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await this.resolveLine(ref, ctx);
    return this.items(line.nature).relationCounts(line.id, { manager: ctx.manager, technologies: canReadResource(ctx, 'infrastructure') });
  }

  @ShareRateLimit()
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Post(':id/share')
  async share(@Param('id') ref: string, @Body() body: ShareItemDto, @Tenant() ctx: TenantRequest) {
    const line = await this.writeLine(ref, ctx);
    return this.items(line.nature).share(line.id, body, ctx.tenantId, ctx.userId || '', { manager: ctx.manager });
  }

  // Links
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get(':id/links')
  async listLinks(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await this.resolveLine(ref, ctx);
    return this.items(line.nature).listLinks(line.id, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/links')
  async createLink(
    @Param('id') ref: string,
    @Body() body: { description?: string; url: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const line = await this.writeLine(ref, ctx);
    return this.items(line.nature).createLink(line.id, body, ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Patch(':id/links/:linkId')
  async updateLink(
    @Param('id') ref: string,
    @Param('linkId') linkId: string,
    @Body() body: { description?: string; url?: string },
    @Tenant() ctx: TenantRequest,
  ) {
    const line = await this.writeLine(ref, ctx);
    return this.items(line.nature).updateLink(line.id, linkId, body, ctx.userId || null, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Delete(':id/links/:linkId')
  async deleteLink(@Param('id') ref: string, @Param('linkId') linkId: string, @Tenant() ctx: TenantRequest) {
    const line = await this.writeLine(ref, ctx);
    return this.items(line.nature).deleteLink(line.id, linkId, ctx.userId || null, { manager: ctx.manager });
  }

  // Contacts
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get(':id/contacts')
  async listContacts(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await this.resolveLine(ref, ctx);
    return this.contacts(line.nature).listForItem(line.id, { manager: ctx.manager, tenantId: ctx.tenantId });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/contacts')
  async attachContact(
    @Param('id') ref: string,
    @Body() body: { contactId: string; role: SupplierContactRole },
    @Tenant() ctx: TenantRequest,
  ) {
    const line = await this.writeLine(ref, ctx);
    return this.contacts(line.nature).attachManual(line.id, body, ctx.userId || null, { manager: ctx.manager, tenantId: ctx.tenantId });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Delete(':id/contacts/:linkId')
  async detachContact(@Param('id') ref: string, @Param('linkId') linkId: string, @Tenant() ctx: TenantRequest) {
    const line = await this.writeLine(ref, ctx);
    return this.contacts(line.nature).detach(line.id, linkId, ctx.userId || null, { manager: ctx.manager, tenantId: ctx.tenantId });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/contacts/sync-from-supplier')
  async syncContactsFromSupplier(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await this.writeLine(ref, ctx);
    return this.contacts(line.nature).syncFromSupplierForItem(line.id, ctx.userId || null, { manager: ctx.manager, tenantId: ctx.tenantId });
  }

  // Projects, applications and technologies in one replacement each: the read of the linked module
  // is checked before the line is read.
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/projects/bulk-replace')
  bulkReplaceProjects(@Param('id') ref: string, @Body() body: { project_ids: string[] }, @Tenant() ctx: TenantRequest) {
    return replaceLineProjects(() => this.lineTarget(ref, ctx), body?.project_ids ?? [], ctx);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/applications/bulk-replace')
  bulkReplaceApplications(@Param('id') ref: string, @Body() body: { application_ids: string[] }, @Tenant() ctx: TenantRequest) {
    return replaceLineApplications(() => this.lineTarget(ref, ctx), body?.application_ids ?? [], ctx);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  @Get(':id/technologies')
  async listTechnologies(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await this.resolveLine(ref, ctx);
    return lineTechnologies(this.items(line.nature), line.id, ctx);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/technologies/bulk-replace')
  bulkReplaceTechnologies(@Param('id') ref: string, @Body() body: { technology_ids: string[] }, @Tenant() ctx: TenantRequest) {
    return replaceLineTechnologies(() => this.lineTarget(ref, ctx), body?.technology_ids ?? [], ctx);
  }

  /** What the "Change the type" dialog shows (`budget-line-type-change.service.ts`). Same level as the change. */
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Get(':id/change-type/check')
  async changeTypeCheck(@Param('id') ref: string, @Query('from_year') fromYear: string, @Tenant() ctx: TenantRequest) {
    const line = await this.writeLine(ref, ctx);
    return this.typeChange.check(line.nature, line.id, { from_year: fromYear }, { manager: ctx.manager as EntityManager, tenantId: ctx.tenantId });
  }

  /** Changes the type of the line (lot M). Body: `row_version`, `from_year`, `account_id`, `analytics_values`, `reason`. */
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  @Post(':id/change-type')
  @HttpCode(200)
  async changeType(@Param('id') ref: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    const line = await this.writeLine(ref, ctx);
    return this.typeChange.change(line.nature, line.id, body, ctx.userId || null, { manager: ctx.manager as EntityManager, tenantId: ctx.tenantId });
  }
}
