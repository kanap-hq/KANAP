import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { requestContextMissing } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { InterfaceTargetModelGuard } from '../common/feature-gates';
import {
  listSharedLegs, readLegInventory, readSharedLeg, readSharedLegConfigurations, readSharedLegUsages,
} from './interface-shared-legs-read';

function manager(ctx: TenantRequest) {
  if (!ctx.manager) throw requestContextMissing('The request has no transaction.');
  return ctx.manager;
}

/**
 * The shared leg definitions and their configurations, read only: their changes go through
 * `POST /interfaces/changes/*`. Closed (403 `FEATURE_DISABLED`, before authentication and rights) until
 * the interface model opens. Applications reader; a restricted Business Contributor is refused.
 */
@UseGuards(InterfaceTargetModelGuard, JwtAuthGuard)
@Controller('interface-shared-legs')
export class InterfaceSharedLegsController {
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get()
  list(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return listSharedLegs(manager(ctx), ctx, query);
  }

  /** The "Legs" inventory of a middleware application; declared before `:id`. */
  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get('inventory')
  inventory(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return readLegInventory(manager(ctx), ctx, query);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id')
  get(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return readSharedLeg(manager(ctx), ctx, id);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/configurations')
  configurations(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return readSharedLegConfigurations(manager(ctx), ctx, id);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/usages')
  usages(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return readSharedLegUsages(manager(ctx), ctx, id);
  }
}
