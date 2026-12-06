import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { resolveBudgetLine, resolveBudgetLineForWrite } from '../common/resolve-item-id';
import { budgetLineNatureOfChild } from './budget-line-links';
import type { BudgetNature } from './budget-nature';
import { CapexAllocationsService, SpendAllocationsService } from './spend-allocations.service';
import { CapexAmountsService, SpendAmountsService } from './spend-amounts.service';
import { CapexVersionsService, SpendVersionsService } from './spend-versions.service';

/**
 * The budget versions of a line of either nature, their months and their allocation, under
 * `/budget-lines`: `:id/versions` by the line (UUID or `BL-n`, `OPX-n`, `CPX-n`), and
 * `versions/:versionId/*` by the version's own id. Each is served by the services of the line's
 * nature, the ones of `/spend-items/:id/versions`, `/spend-versions/*` and their CAPEX aliases,
 * with the same levels; a write takes the line's reference by the rule of the writes
 * (`resolveBudgetLineForWrite`). The versions of a CAPEX line keep the shape the aliases give them
 * (`capex_item_id`).
 */
@UseGuards(JwtAuthGuard)
@Controller('budget-lines')
export class BudgetLineVersionsController {
  constructor(
    private readonly opexVersions: SpendVersionsService,
    private readonly capexVersions: CapexVersionsService,
    private readonly opexAmounts: SpendAmountsService,
    private readonly capexAmounts: CapexAmountsService,
    private readonly opexAllocations: SpendAllocationsService,
    private readonly capexAllocations: CapexAllocationsService,
  ) {}

  private versions(nature: BudgetNature): SpendVersionsService {
    return nature === 'capex' ? this.capexVersions : this.opexVersions;
  }

  /** The nature of the version's line; OPEX for a version the person cannot read, which its service answers as missing. */
  private versionNature(versionId: string, ctx: TenantRequest): Promise<BudgetNature> {
    return budgetLineNatureOfChild(ctx.manager as EntityManager, 'version', ctx.tenantId, versionId);
  }

  private async amounts(versionId: string, ctx: TenantRequest): Promise<SpendAmountsService> {
    return (await this.versionNature(versionId, ctx)) === 'capex' ? this.capexAmounts : this.opexAmounts;
  }

  private async allocations(versionId: string, ctx: TenantRequest): Promise<SpendAllocationsService> {
    return (await this.versionNature(versionId, ctx)) === 'capex' ? this.capexAllocations : this.opexAllocations;
  }

  @Get(':id/versions')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  async listForItem(@Param('id') ref: string, @Tenant() ctx: TenantRequest) {
    const line = await resolveBudgetLine(ref, ctx.manager as EntityManager);
    return this.versions(line.nature).listForItem(line.id, { manager: ctx.manager });
  }

  @Post(':id/versions')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  async createForItem(@Param('id') ref: string, @Body() body: any, @Tenant() ctx: TenantRequest) {
    const line = await resolveBudgetLineForWrite(ref, ctx.manager as EntityManager);
    return this.versions(line.nature).createForItem(line.id, body, ctx.userId || null, { manager: ctx.manager });
  }

  @Patch(':id/versions')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  async updateForItem(@Param('id') ref: string, @Body() body: any, @Tenant() ctx: TenantRequest) {
    const line = await resolveBudgetLineForWrite(ref, ctx.manager as EntityManager);
    return this.versions(line.nature).updateForItem(line.id, body, ctx.userId || null, { manager: ctx.manager });
  }

  @Post('versions/:versionId/amounts/bulk-upsert')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  async upsertAmounts(@Param('versionId') versionId: string, @Body() body: any, @Tenant() ctx: TenantRequest) {
    return (await this.amounts(versionId, ctx)).bulkUpsert(versionId, body, ctx.userId || null, { manager: ctx.manager });
  }

  @Post('versions/:versionId/allocations/bulk-upsert')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  async upsertAllocations(@Param('versionId') versionId: string, @Body() body: any, @Tenant() ctx: TenantRequest) {
    const items = Array.isArray(body) ? body : body?.items;
    return (await this.allocations(versionId, ctx)).bulkUpsert(versionId, items, ctx.userId || null, { manager: ctx.manager, tenantId: ctx.tenantId });
  }

  /**
   * Method, driver and rows of the version's allocation in one request, compared with
   * `base_signature` under the version's lock (`spend/allocation-save.ts`).
   */
  @Put('versions/:versionId/allocations')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  async putAllocations(@Param('versionId') versionId: string, @Body() body: any, @Tenant() ctx: TenantRequest) {
    return (await this.allocations(versionId, ctx)).put(versionId, body, ctx.userId || null, { manager: ctx.manager, tenantId: ctx.tenantId });
  }

  @Get('versions/:versionId/allocations')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  async listAllocations(@Param('versionId') versionId: string, @Tenant() ctx: TenantRequest) {
    return (await this.allocations(versionId, ctx)).listForVersion(versionId, { manager: ctx.manager, tenantId: ctx.tenantId });
  }

  @Get('versions/:versionId/amounts')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  async listAmounts(@Param('versionId') versionId: string, @Tenant() ctx: TenantRequest, @Query('year') year?: string) {
    const y = year ? parseInt(String(year), 10) : undefined;
    return (await this.amounts(versionId, ctx)).listByYear(versionId, y as any, { manager: ctx.manager });
  }
}
