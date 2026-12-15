import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { requestContextMissing } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { InterfaceTargetModelGuard } from '../common/feature-gates';
import { InterfaceChangesService, type InterfaceChangeOptions } from './interface-changes.service';

/** The request's transaction, and one history reference for every write of the call. */
function options(ctx: TenantRequest): InterfaceChangeOptions {
  if (!ctx.manager) throw requestContextMissing('The request has no transaction.');
  return { manager: ctx.manager, audit: { sourceRef: randomUUID() } };
}

/**
 * The commands of the interface model being built: a preview, then its application with the
 * preview's fingerprint. Closed (403 `FEATURE_DISABLED`, before authentication and rights) until the model
 * opens. Applications member: each service checks the author again. The static `changes/*` paths
 * meet no `:id` route of the interfaces controller, which has no two-segment POST on them.
 */
@UseGuards(InterfaceTargetModelGuard, JwtAuthGuard)
@Controller('interfaces')
export class InterfaceChangesController {
  constructor(private readonly changes: InterfaceChangesService) {}

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post('changes/preview')
  @HttpCode(200)
  preview(@Body() body: unknown, @Tenant() ctx: TenantRequest) {
    return this.changes.preview(body, ctx, options(ctx));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post('changes/apply')
  @HttpCode(200)
  apply(@Body() body: unknown, @Tenant() ctx: TenantRequest) {
    return this.changes.apply(body, ctx, options(ctx));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Post(':id/instances')
  createInstance(@Param('id') id: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    return this.changes.createInstance(id, body, ctx, options(ctx));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Patch(':id/instances/:instanceId')
  updateInstance(@Param('id') id: string, @Param('instanceId') instanceId: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    return this.changes.updateInstance(id, instanceId, body, ctx, options(ctx));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'member')
  @Delete(':id/instances/:instanceId')
  deleteInstance(@Param('id') id: string, @Param('instanceId') instanceId: string, @Query('fingerprint') fingerprint: unknown, @Tenant() ctx: TenantRequest) {
    return this.changes.deleteInstance(id, instanceId, fingerprint, ctx, options(ctx));
  }
}
