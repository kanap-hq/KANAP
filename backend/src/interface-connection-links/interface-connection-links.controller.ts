import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { requestContextMissing } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { InterfaceTargetModelGuard } from '../common/feature-gates';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { readConnectionLinksByOwner } from './connection-links-by-owner';

/**
 * The network links of the interface model, read by owner (a line of the map). Closed (403 `FEATURE_DISABLED`,
 * before authentication and rights) until the interface model opens. Applications reader; a restricted Business
 * Contributor is refused; the network side needs Infrastructure (`withheld`).
 */
@UseGuards(InterfaceTargetModelGuard, JwtAuthGuard)
@Controller('interface-connection-links')
export class InterfaceConnectionLinksController {
  constructor(private readonly itOpsSettings: ItOpsSettingsService) {}

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get()
  list(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    if (!ctx.manager) throw requestContextMissing('The request has no transaction.');
    const manager = ctx.manager;
    return readConnectionLinksByOwner(manager, ctx, query, () => this.itOpsSettings.getClassificationCatalog(ctx.tenantId, { manager }));
  }
}
