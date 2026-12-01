import { BadRequestException, Body, Controller, Get, HttpCode, Logger, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { EntityManager } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BraveSearchService } from '../ai/web-search/brave-search.service';
import { Tenant, TenantRequest } from '../common/decorators';
import { createRequestCommitThenRun } from '../common/import-connection';
import { PROCESS_STARTED_AT } from '../common/process-start';
import { Features } from '../config/features';
import { RATE_LIMITS } from '../common/rate-limit';
import { UserRateLimitGuard } from '../common/rate-limit.guard';
import { ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import type { EmailTestResult } from '../email/email-test';
import { EmailService } from '../email/email.service';
import { ConfigurationFileState, configurationFileState } from './configuration-file';
import { InstallationAdminGuard } from './installation-admin.guard';
import { InstallationSettingsService } from './installation-settings.service';

/**
 * Settles once the response is sent or the connection closed: the request transaction has
 * committed (or ended) by then. Undefined outside HTTP. As in currency.controller.ts.
 */
function responseSent(req: any): Promise<void> | undefined {
  const res = req?.res;
  if (!res || typeof res.once !== 'function') return undefined;
  if (res.writableFinished || res.destroyed) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => resolve();
    res.once('finish', done);
    res.once('close', done);
  });
}

/**
 * The settings of the installation set on the screen (installation-settings.ts): on-premise in
 * Administration > Installation, in the cloud on the platform host. Both modes.
 */
@ReservedToUnscopedDataAccess()
@Controller('admin/installation')
@UseGuards(JwtAuthGuard, InstallationAdminGuard)
export class InstallationSettingsController {
  private readonly logger = new Logger(InstallationSettingsController.name);

  constructor(
    private readonly settings: InstallationSettingsService,
    private readonly braveSearch: BraveSearchService,
    private readonly email: EmailService,
  ) {}

  @Get('ai')
  async getAi(@Tenant() ctx: TenantRequest) {
    return this.settings.getState('ai', requestManager(ctx));
  }

  /**
   * The answer carries the state read in the request's transaction; this process's snapshot
   * follows once the response is sent (the write committed, or not: the refresh reads what is
   * stored). The other processes follow at their next refresh, within 30 seconds.
   */
  @Patch('ai')
  async updateAi(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest, @Req() req: any) {
    const state = await this.settings.update('ai', body, { manager: requestManager(ctx), userId: ctx.userId || null });
    this.refreshAfterResponse(req);
    return state;
  }

  /**
   * Tests a web search key: `{ web_search_api_key }`, typed and not saved, else the key that
   * applies (the file, else the database). One search goes to Brave Search with it; the key is
   * never kept, logged or returned, and nothing is written (no audit entry). Limited per user.
   * The guards read in the request's transaction; the search (up to 5 seconds) runs once that
   * transaction is committed and its connection given back, as the user invitation sends its mail.
   */
  @Post('ai/test-web-search')
  @UseGuards(UserRateLimitGuard)
  @Throttle({ default: RATE_LIMITS.webSearchKeyTest })
  async testWebSearch(@Body() body: Record<string, unknown> | undefined, @Req() req: any) {
    const key = typedWebSearchKey(body);
    let result!: Awaited<ReturnType<BraveSearchService['testConnectivity']>>;
    await createRequestCommitThenRun(req)(async () => {
      result = await this.braveSearch.testConnectivity(key);
    });
    return result;
  }

  @Get('email')
  async getEmail(@Tenant() ctx: TenantRequest) {
    return this.settings.getState('email', requestManager(ctx));
  }

  /** As the AI page: the state read in the transaction, this process's snapshot once the response is sent. */
  @Patch('email')
  async updateEmail(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest, @Req() req: any) {
    const state = await this.settings.update('email', body, { manager: requestManager(ctx), userId: ctx.userId || null });
    this.refreshAfterResponse(req);
    return state;
  }

  /**
   * Tests the e-mail settings: the values of the page in the body, saved or not (none: those that
   * apply), sends one message to the address of the person who asks, read in the request's
   * transaction. The settings and the address are read, then that transaction is committed and its
   * connection given back before the message leaves (up to 15 seconds). Nothing is written, no
   * audit entry; the answer is `{ ok, code?, redirected?, tested_at }`, never what the provider said.
   * Limited per user.
   */
  @Post('email/test')
  @HttpCode(200)
  @UseGuards(UserRateLimitGuard)
  @Throttle({ default: RATE_LIMITS.emailTest })
  async testEmail(@Body() body: Record<string, unknown> | undefined, @Tenant() ctx: TenantRequest, @Req() req: any): Promise<EmailTestResult> {
    const manager = requestManager(ctx);
    const resolved = await this.settings.resolveForTest('email', body ?? {}, manager);
    const [person] = await manager.query(`SELECT email, locale FROM users WHERE id = $1 AND tenant_id = $2`, [ctx.userId, ctx.tenantId]);
    let result!: EmailTestResult;
    await createRequestCommitThenRun(req)(async () => {
      result = await this.email.sendTest(resolved, { email: person?.email ?? null, locale: person?.locale ?? null });
    });
    return result;
  }

  @Get('security')
  async getSecurity(@Tenant() ctx: TenantRequest) {
    return this.settings.getState('security', requestManager(ctx));
  }

  /**
   * As the AI page. A new duration holds for the links sent after it and for each session at its
   * next refresh; a shorter retention of the sign-in events deletes them at the next nightly run.
   */
  @Patch('security')
  async updateSecurity(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest, @Req() req: any) {
    const state = await this.settings.update('security', body, { manager: requestManager(ctx), userId: ctx.userId || null });
    this.refreshAfterResponse(req);
    return state;
  }

  /**
   * The configuration file page (configuration-file.ts): the variables of the registry in the mode
   * of the installation, where each value comes from, never a secret or the credentials of an
   * address. Read only; writes nothing, no audit entry.
   */
  @Get('configuration-file')
  async getConfigurationFile(@Tenant() ctx: TenantRequest): Promise<ConfigurationFileState> {
    const resolved = await this.settings.resolveAll(requestManager(ctx));
    return configurationFileState({
      env: process.env,
      mode: Features.SINGLE_TENANT ? 'onprem' : 'cloud',
      resolved,
      startedAt: PROCESS_STARTED_AT,
    });
  }

  /** Never rejects: a failed refresh leaves the snapshot to the next one, with a warning. */
  private refreshAfterResponse(req: any): void {
    void (responseSent(req) ?? Promise.resolve())
      .then(() => this.settings.refresh())
      .catch((error) => this.logger.warn(`Installation settings refresh after a write failed: ${error instanceof Error ? error.message : String(error)}`));
  }
}

const WEB_SEARCH_KEY_MAX_LENGTH = 4096;

/** The key a test brings, or null to test the key that applies. Refuses anything but text. */
function typedWebSearchKey(body: Record<string, unknown> | undefined): string | null {
  const raw = body?.web_search_api_key;
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw new BadRequestException('web_search_api_key must be text.');
  const key = raw.trim();
  if (key.length > WEB_SEARCH_KEY_MAX_LENGTH) {
    throw new BadRequestException(`web_search_api_key must be at most ${WEB_SEARCH_KEY_MAX_LENGTH} characters.`);
  }
  return key || null;
}

/** The request's transaction (TenantInitGuard): the reads and the audit entry go through it. */
function requestManager(ctx: TenantRequest): EntityManager {
  if (!ctx.manager) throw new Error('installation settings: the request has no transaction');
  return ctx.manager;
}
