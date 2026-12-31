import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import {
  NetboxConfigService,
  NetboxIntegrationSaveInput,
  NetboxTestInput,
} from './netbox-config.service';
import { NetboxResolveInput, NetboxSyncInput, NetboxSyncService } from './netbox-sync.service';
import { DataSource } from 'typeorm';
import { createRequestReleaseConnection } from '../common/import-connection';
import { RATE_LIMITS } from '../common/rate-limit';
import { OutsideCallLimit } from '../common/rate-limit.guard';

// Netbox inventory administration. Everything is infrastructure:admin except
// the status endpoint, which the home tile reads.
//
// These handlers run inside the request's tenant transaction like the rest of
// the application: PermissionGuard resolves the caller's roles through that
// same query runner, and row-level security would hide them without it. The
// endpoints that call Netbox over HTTP give that connection back before the
// call and take one again after it (`release`); the manual run answers
// immediately and does its work in the background.
@UseGuards(JwtAuthGuard)
@Controller('netbox')
export class NetboxController {
  constructor(
    private readonly config: NetboxConfigService,
    private readonly sync: NetboxSyncService,
    private readonly dataSource: DataSource,
  ) {}

  private manager(req: any) {
    return req?.queryRunner?.manager;
  }

  private tenantId(req: any): string {
    return req?.tenant?.id ?? '';
  }

  private release(req: any) {
    return createRequestReleaseConnection(req, this.dataSource, this.tenantId(req));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Get('integration')
  async getIntegration(@Req() req: any) {
    const manager = this.manager(req);
    return this.config.toView(await this.config.getConfig(manager, this.tenantId(req)));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Put('integration')
  saveIntegration(@Body() body: NetboxIntegrationSaveInput, @Req() req: any) {
    return this.config.save(this.manager(req), this.tenantId(req), body ?? {}, { userId: req?.user?.sub ?? null, sourceRef: req?.id ?? null });
  }

  @OutsideCallLimit(RATE_LIMITS.outsideServerTest)
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('integration/test')
  testIntegration(@Body() body: NetboxTestInput, @Req() req: any) {
    return this.sync.testConnection(this.manager(req), this.tenantId(req), body ?? {}, this.release(req));
  }

  @OutsideCallLimit(RATE_LIMITS.outsideServerRead)
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Get('mapping-options')
  mappingOptions(@Req() req: any) {
    return this.sync.mappingOptions(this.manager(req), this.tenantId(req), this.release(req));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Put('mapping')
  saveMapping(
    @Body() body: {
      role_map?: unknown;
      site_map?: unknown;
      os_map?: unknown;
      cluster_map?: unknown;
      cluster_names?: unknown;
    },
    @Req() req: any,
  ) {
    return this.config.saveMapping(this.manager(req), this.tenantId(req), body ?? {}, { userId: req?.user?.sub ?? null, sourceRef: req?.id ?? null });
  }

  @OutsideCallLimit(RATE_LIMITS.outsideServerRead)
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('sync/preview')
  preview(@Body() body: NetboxSyncInput, @Req() req: any) {
    return this.sync.preview(this.manager(req), this.tenantId(req), body ?? {}, this.release(req));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('sync')
  startSync(@Body() body: NetboxSyncInput, @Req() req: any) {
    return this.sync.startManualRun(this.manager(req), this.tenantId(req), body ?? {}, req?.user?.sub ?? null);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'reader')
  @Get('status')
  status(@Req() req: any) {
    return this.sync.getStatus(this.manager(req), this.tenantId(req));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Get('records')
  listRecords(@Query() query: any, @Req() req: any) {
    return this.sync.listRecords(this.manager(req), this.tenantId(req), query ?? {});
  }

  @OutsideCallLimit(RATE_LIMITS.outsideServerRead)
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('records/:id/resolve')
  resolveRecord(@Param('id') id: string, @Body() body: NetboxResolveInput, @Req() req: any) {
    return this.sync.resolveRecord(this.manager(req), this.tenantId(req), id, body ?? {}, this.release(req));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('records/:id/unignore')
  unignoreRecord(@Param('id') id: string, @Req() req: any) {
    return this.sync.unignoreRecord(this.manager(req), this.tenantId(req), id);
  }

  @OutsideCallLimit(RATE_LIMITS.outsideServerRead)
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('objects/ignore')
  ignoreObject(@Body() body: { external_type?: unknown; external_id?: unknown }, @Req() req: any) {
    return this.sync.ignoreObject(this.manager(req), this.tenantId(req), body ?? {}, this.release(req));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('records/:id/keep')
  keepRecord(@Param('id') id: string, @Req() req: any) {
    return this.sync.keepRecord(this.manager(req), this.tenantId(req), id, true);
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'admin')
  @Post('records/:id/unkeep')
  unkeepRecord(@Param('id') id: string, @Req() req: any) {
    return this.sync.keepRecord(this.manager(req), this.tenantId(req), id, false);
  }
}
