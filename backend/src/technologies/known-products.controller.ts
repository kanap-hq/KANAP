import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { KnownProductsService } from './known-products.service';
import { requireManager } from './technology-rows';

type ProductBody = { target?: unknown; language?: unknown };

/**
 * The known products (`known-products.service.ts`) a technology or a utility is linked to, or created from.
 * Registered before the two controllers whose `:id` would take these paths.
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller()
export class KnownProductsController {
  constructor(private readonly products: KnownProductsService) {}

  private opts(ctx: TenantRequest) {
    return { manager: requireManager(ctx.manager), tenantId: ctx.tenantId, userId: ctx.userId || null };
  }

  /** The entries of the catalog and the names of CVE.org these words find (`kind`: for a new technology or utility; `record`: the one to link). */
  @RequireLevel('infrastructure', 'reader')
  @Get('technologies/known-products')
  search(@Query() query: { q?: unknown; kind?: unknown; limit?: unknown; record?: unknown }, @Tenant() ctx: TenantRequest) {
    return this.products.search(query.q, { kind: query.kind === 'utility' ? 'utility' : 'technology', limit: query.limit, record: query.record ? String(query.record) : undefined }, this.opts(ctx));
  }

  /** `{ target }`: the technology of this product, created complete unless the workspace has it already. */
  @RequireLevel('infrastructure', 'member')
  @Post('technologies/from-product')
  createTechnology(@Body() body: ProductBody, @Tenant() ctx: TenantRequest) {
    return this.products.create(body?.target, { ...this.opts(ctx), language: body?.language, kind: 'technology' });
  }

  /** As `technologies/from-product`, for a utility. */
  @RequireLevel('infrastructure', 'member')
  @Post('utilities/from-product')
  createUtility(@Body() body: ProductBody, @Tenant() ctx: TenantRequest) {
    return this.products.create(body?.target, { ...this.opts(ctx), language: body?.language, kind: 'utility' });
  }

  /** The product a hand-typed technology or utility looks like, when it is clear: `{ suggestion }`, null otherwise. */
  @RequireLevel('infrastructure', 'reader')
  @Get('technologies/:id/catalog-suggestion')
  async suggestion(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    const { suggestion } = await this.products.suggestion(id, this.opts(ctx));
    return { suggestion };
  }

  /** Links it to a product, `{ target }`, under its own name. */
  @RequireLevel('infrastructure', 'member')
  @Post('technologies/:id/catalog-link')
  link(@Param('id') id: string, @Body() body: ProductBody, @Tenant() ctx: TenantRequest) {
    return this.products.link(id, body?.target, { ...this.opts(ctx), language: body?.language });
  }
}
