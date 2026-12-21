import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { requestContextMissing } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { InterfaceChangesService, type InterfaceChangeOptions } from './interface-changes.service';

/** The request's transaction, and one history reference for every write of the call. */
function options(ctx: TenantRequest): InterfaceChangeOptions {
  if (!ctx.manager) throw requestContextMissing('The request has no transaction.');
  return { manager: ctx.manager, audit: { sourceRef: randomUUID() } };
}

/**
 * Each change requires a preview, followed by confirmation with the
 * preview's fingerprint.
 * Applications member: each service checks the author again. The static `changes/*` paths
 * meet no `:id` route of the interfaces controller, which has no two-segment POST on them.
 */
@UseGuards(JwtAuthGuard)
@Controller('interfaces')
export class InterfaceChangesController {
  constructor(private readonly changes: InterfaceChangesService) {}

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/instance-editor')
  instanceEditor(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.changes.instanceEditor(id, ctx, options(ctx));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('applications', 'reader')
  @Get(':id/flow')
  flow(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.changes.flow(id, ctx, options(ctx));
  }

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
