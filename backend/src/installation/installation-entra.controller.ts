import { Body, Controller, Get, HttpCode, Logger, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { EntityManager } from 'typeorm';
import { EntraApplicationTestResult, EntraAuthService } from '../auth/entra-auth.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Tenant, TenantRequest } from '../common/decorators';
import { SingleTenantOnlyGuard } from '../common/feature-gates';
import { createRequestCommitThenRun } from '../common/import-connection';
import { RATE_LIMITS } from '../common/rate-limit';
import { UserRateLimitGuard } from '../common/rate-limit.guard';
import { ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import { InstallationAdminGuard } from './installation-admin.guard';
import { InstallationSettingsService } from './installation-settings.service';

/**
 * The Microsoft Entra application of the installation (entra-installation-settings.domain.ts), on
 * the Authentication page, for the operator of the installation. On site only: in the cloud the
 * file holds the application and every route answers 404, before any other check.
 */
@ReservedToUnscopedDataAccess()
@Controller('admin/installation/entra')
@UseGuards(SingleTenantOnlyGuard, JwtAuthGuard, InstallationAdminGuard)
export class InstallationEntraController {
  private readonly logger = new Logger(InstallationEntraController.name);

  constructor(
    private readonly settings: InstallationSettingsService,
    private readonly entra: EntraAuthService,
  ) {}

  @Get()
  async get(@Tenant() ctx: TenantRequest) {
    return this.settings.getState('entra', requestManager(ctx));
  }

  /**
   * As the other installation pages, except that this process's snapshot follows before the
   * answer, as the feeds do: the request's transaction is committed and its connection given back,
   * then the snapshot is refreshed, so `GET /config/public` and the sign-in this process serves
   * follow the application at once (the other processes at their next refresh, within 30 seconds).
   */
  @Patch()
  async update(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest, @Req() req: any) {
    const state = await this.settings.update('entra', body, { manager: requestManager(ctx), userId: ctx.userId || null });
    await createRequestCommitThenRun(req)(async () => {
      try {
        await this.settings.refresh();
      } catch (error) {
        this.logger.warn(`Installation settings refresh after a write failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    return state;
  }

  /**
   * Tests the application: the values of the card in the body, saved or not (none: those that
   * apply; a card set in the file is tested on the file's values), read in the request's
   * transaction, refused as a write would be. Once that transaction is committed and its connection
   * given back, the authority's metadata is read, and Microsoft is asked for a token of the
   * application when the authority names a directory (`EntraAuthService.testApplication`). Nothing
   * is written, no audit entry, the secret never returned. Limited per user.
   */
  @Post('test')
  @HttpCode(200)
  @UseGuards(UserRateLimitGuard)
  @Throttle({ default: RATE_LIMITS.entraApplicationTest })
  async test(@Body() body: Record<string, unknown> | undefined, @Tenant() ctx: TenantRequest, @Req() req: any): Promise<EntraApplicationTestResult> {
    const resolved = await this.settings.resolveForTest('entra', body ?? {}, requestManager(ctx));
    const text = (key: string) => {
      const value = resolved.get(key)?.value;
      return typeof value === 'string' ? value.trim() : '';
    };
    let result!: EntraApplicationTestResult;
    await createRequestCommitThenRun(req)(async () => {
      result = await this.entra.testApplication({ clientId: text('client_id'), clientSecret: text('client_secret'), authority: text('authority') });
    });
    return result;
  }
}

/** The request's transaction (TenantInitGuard): the reads and the audit entry go through it. */
function requestManager(ctx: TenantRequest): EntityManager {
  if (!ctx.manager) throw new Error('installation settings: the request has no transaction');
  return ctx.manager;
}
