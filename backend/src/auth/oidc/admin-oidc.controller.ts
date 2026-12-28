import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { DataSource, EntityManager } from 'typeorm';
import { createRequestCommitThenRun } from '../../common/import-connection';
import { RATE_LIMITS } from '../../common/rate-limit';
import { UserRateLimitGuard } from '../../common/rate-limit.guard';
import { withTenant } from '../../common/tenant-runner';
import { ReservedToUnscopedDataAccess } from '../../data-access/reserved-operations';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { PermissionGuard } from '../permission.guard';
import { RequireAnyLevel, RequireLevel } from '../require-level.decorator';
import { OidcFailure, oidcFailureOf } from './oidc-failure';
import { OidcProtocolService } from './oidc-protocol.service';
import { keepJourney, OIDC_TEST_STATE_PREFIX } from './oidc-round-trip';
import { oidcRedirectUri } from './oidc.controller';
import { OidcSettingsInput, OidcSettingsService } from './oidc-settings.service';

class OidcSettingsDto implements OidcSettingsInput {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  display_name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  issuer!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  client_id!: string;

  /** Absent: the stored one stays. */
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  client_secret?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  scopes?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\s*[A-Za-z0-9_.:/-]{0,100}\s*$/)
  email_claim?: string;

  @IsOptional()
  @IsBoolean()
  require_verified_email?: boolean;
}

/**
 * Administration > Authentication, the workspace's OpenID Connect server. Reading needs
 * `organization:reader`, as the page; writing needs `organization:admin` and `users:admin` both,
 * and access to all data, as the Microsoft connection. The removal of a connection in use is the
 * page's Disconnect (`POST admin/auth/disconnect`).
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('admin/auth/oidc')
export class AdminOidcController {
  constructor(
    private readonly settings: OidcSettingsService,
    private readonly protocol: OidcProtocolService,
    private readonly dataSource: DataSource,
  ) {}

  private requestOf(req: any): { tenantId: string; slug: string; manager: EntityManager; userId: string | null } {
    const manager = req?.queryRunner?.manager;
    if (req?.isPlatformHost || !req?.tenant?.id || !manager) throw new BadRequestException('TENANT_REQUIRED');
    return { tenantId: req.tenant.id, slug: req.tenant.slug, manager, userId: req.user?.sub ?? null };
  }

  private async state(req: any) {
    const { tenantId, slug, manager } = this.requestOf(req);
    return { ...(await this.settings.state(manager, tenantId)), redirect_uri: oidcRedirectUri(req, slug) };
  }

  @Get()
  @RequireLevel('organization', 'reader')
  async get(@Req() req: any) {
    return this.state(req);
  }

  @ReservedToUnscopedDataAccess()
  @Put()
  @RequireLevel('organization', 'admin')
  // A list of one entry next to `@RequireLevel`: PermissionGuard asks for both.
  @RequireAnyLevel([{ resource: 'users', level: 'admin' }])
  async save(@Req() req: any, @Body() body: OidcSettingsDto) {
    const { tenantId, manager, userId } = this.requestOf(req);
    await this.settings.save(manager, tenantId, userId, body);
    return this.state(req);
  }

  @ReservedToUnscopedDataAccess()
  @Post('activate')
  @HttpCode(200)
  @RequireLevel('organization', 'admin')
  @RequireAnyLevel([{ resource: 'users', level: 'admin' }])
  async activate(@Req() req: any) {
    const { tenantId, manager, userId } = this.requestOf(req);
    await this.settings.activate(manager, tenantId, userId);
    return this.state(req);
  }

  @ReservedToUnscopedDataAccess()
  @Delete()
  @RequireLevel('organization', 'admin')
  @RequireAnyLevel([{ resource: 'users', level: 'admin' }])
  async discard(@Req() req: any) {
    const { tenantId, manager, userId } = this.requestOf(req);
    await this.settings.discard(manager, tenantId, userId);
    return this.state(req);
  }

  /**
   * Starts a test of the saved settings: what the server says before anyone signs in, then the
   * address where the administrator signs in (`url`), whose return ends the test
   * (`OidcController.callback`). A refusal found here is the answer, and is kept as the last test.
   * The server is called once the request's connection is given back.
   */
  @ReservedToUnscopedDataAccess()
  @Post('test')
  @HttpCode(200)
  @UseGuards(UserRateLimitGuard)
  @Throttle({ default: RATE_LIMITS.oidcSettingsTest })
  @RequireLevel('organization', 'admin')
  @RequireAnyLevel([{ resource: 'users', level: 'admin' }])
  async test(@Req() req: any, @Res({ passthrough: true }) res: Response): Promise<{ url: string } | { ok: false; code: string; detail: string | null }> {
    const { tenantId, slug, manager, userId } = this.requestOf(req);
    const connection = await this.settings.connection(manager, tenantId);
    if (!connection) throw new ConflictException({ statusCode: 409, code: 'OIDC_NOT_SAVED', message: 'Save the settings first.' });
    const redirectUri = oidcRedirectUri(req, slug);
    let started: Awaited<ReturnType<OidcProtocolService['start']>> | null = null;
    let failure: OidcFailure | null = null;
    await createRequestCommitThenRun(req)(async () => {
      try {
        await this.protocol.check(connection.client, redirectUri);
        started = await this.protocol.start(connection.client, redirectUri, OIDC_TEST_STATE_PREFIX);
      } catch (error) {
        failure = oidcFailureOf(error);
        if (!failure) throw error;
        await withTenant(this.dataSource, tenantId, (own) => this.settings.recordTest(own, tenantId, userId, connection.revision, failure));
      }
    });
    if (failure) {
      const { code, detail } = failure as OidcFailure;
      return { ok: false, code, detail };
    }
    const { url, roundTrip } = started!;
    keepJourney(req, res, { ...roundTrip, mode: 'test', tenantId, revision: connection.revision, ...(userId ? { userId } : {}) });
    return { url };
  }
}
