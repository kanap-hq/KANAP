import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Tenant, TenantRequest } from '../../common/decorators/tenant.decorator';
import { ReservedToUnscopedDataAccess } from '../../data-access/reserved-operations';
import { InstallationAdminGuard } from '../../installation/installation-admin.guard';
import { SettingsHistoryService } from './settings-history.service';

type HistoryQuery = { cursor?: string; limit?: string };

/**
 * The History button of an organisation or module settings page. No new right: the service reads
 * the page's `open` rule of the settings page registry, so whoever opens the page, a reader
 * included, reads its history, and nobody else (403). A page of the installation or of the
 * platform is not served here (404): its history has the route below.
 */
@UseGuards(JwtAuthGuard)
@Controller('settings/pages')
export class SettingsHistoryController {
  constructor(private readonly history: SettingsHistoryService) {}

  @Get(':id/history')
  list(@Param('id') id: string, @Query() query: HistoryQuery, @Tenant() ctx: TenantRequest, @Req() req: any) {
    return this.history.list(
      { tenantId: ctx.tenantId, userId: ctx.userId, manager: ctx.manager, isPlatformHost: req?.isPlatformHost === true },
      id,
      'organization',
      { cursor: query?.cursor, limit: query?.limit },
    );
  }
}

/**
 * The History button of an installation or platform settings page, under the guard of the
 * installation settings: on site the Administrator role with access to all data, in the cloud a
 * platform administrator on the platform host. Their rows are in the tenant of the request.
 */
@ReservedToUnscopedDataAccess()
@UseGuards(JwtAuthGuard, InstallationAdminGuard)
@Controller('admin/installation/pages')
export class InstallationSettingsHistoryController {
  constructor(private readonly history: SettingsHistoryService) {}

  @Get(':id/history')
  list(@Param('id') id: string, @Query() query: HistoryQuery, @Tenant() ctx: TenantRequest) {
    return this.history.list(
      { tenantId: ctx.tenantId, userId: ctx.userId, manager: ctx.manager },
      id,
      'installation',
      { cursor: query?.cursor, limit: query?.limit },
    );
  }
}
