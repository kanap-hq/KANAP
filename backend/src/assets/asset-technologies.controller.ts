import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { hasLevel } from '../common/relations/relations-access';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { OperatingSystemService } from '../technologies/operating-system.service';
import { TechnologyLinksService, type LinkInput } from '../technologies/technology-links.service';
import { requireManager } from '../technologies/technology-rows';

/**
 * The technologies of an asset, from the asset's side (lot S): installed on it (removable) and
 * carried to it by the asset graph (with the asset they are installed on).
 */
@UseGuards(JwtAuthGuard)
@Controller('assets')
export class AssetTechnologiesController {
  constructor(
    private readonly links: TechnologyLinksService,
    private readonly operatingSystems: OperatingSystemService,
  ) {}

  private opts(ctx: TenantRequest) {
    return { manager: requireManager(ctx.manager), tenantId: ctx.tenantId, userId: ctx.userId || null };
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get(':id/technologies')
  async list(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    const opts = this.opts(ctx);
    // The applications a tracked software is named by: those the person reads.
    const applications = hasLevel(ctx, 'applications', 'reader')
      ? { scope: await resolveBusinessContributorScopeForUser({ manager: opts.manager, userId: ctx.userId, tenantId: ctx.tenantId, isAdmin: ctx.isAdmin }, 'applications', 'reader') }
      : null;
    return this.links.technologiesOfAsset(id, opts, applications);
  }

  /**
   * Install a technology: `{ technology_id, technology_version_id? | version_label?, installed_version?, notes?, is_operating_system? }`.
   * A technology of family `operating_system` is marked as the OS when the asset is not a cluster
   * and has no marked link yet. `is_operating_system` still forces the mark (the previous marked
   * link is deleted).
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'member')
  @Post(':id/technologies')
  async add(@Param('id') id: string, @Body() body: LinkInput & { technology_id?: string; is_operating_system?: boolean }, @Tenant() ctx: TenantRequest) {
    const opts = this.opts(ctx);
    const result = await this.links.addAssetLink(String(body?.technology_id ?? ''), id, body ?? {}, opts);
    if (result.link_id) {
      await this.operatingSystems.onAssetLinkAdded(
        opts.manager, opts.tenantId, id, result.link_id, 'manual', opts.userId, body?.is_operating_system === true,
      );
    }
    return result;
  }

  /** Mark a technology as the server's operating system, or clear it when `technology_id` is empty. */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'member')
  @Put(':id/operating-system')
  setOperatingSystem(
    @Param('id') id: string,
    @Body() body: { technology_id?: string; technology_version_id?: string | null; version_label?: string | null; installed_version?: string | null },
    @Tenant() ctx: TenantRequest,
  ) {
    const opts = this.opts(ctx);
    return this.operatingSystems.setFromBody(opts.manager, opts.tenantId, id, body ?? {}, 'manual', opts.userId);
  }

  /** Remove the server's operating system. The marked link is deleted. */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'member')
  @Delete(':id/operating-system')
  clearOperatingSystem(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    const opts = this.opts(ctx);
    return this.operatingSystems.setOperatingSystem(opts.manager, opts.tenantId, id, null, 'manual', opts.userId);
  }

  /**
   * Remove an installed link. When it was the operating system and the asset is not a cluster,
   * the mark passes to the oldest remaining link of family `operating_system`, under the asset
   * row lock.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'member')
  @Delete(':id/technologies/:linkId')
  remove(@Param('id') id: string, @Param('linkId') linkId: string, @Tenant() ctx: TenantRequest) {
    const opts = this.opts(ctx);
    return this.operatingSystems.onInstalledLinkRemoved(
      opts.manager, opts.tenantId, id, linkId,
      () => this.links.removeAssetLinkOfAsset(id, linkId, opts),
      opts.userId,
    );
  }
}
