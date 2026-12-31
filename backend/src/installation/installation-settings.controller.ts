import { BadRequestException, Body, Controller, Get, HttpCode, Logger, Optional, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { DataSource, EntityManager } from 'typeorm';
import { ScheduledTasksService } from '../admin/scheduled-tasks/scheduled-tasks.service';
import { NvdKeyTestResult, testNvdKey as runNvdKeyTest } from '../vulnerabilities/nvd-key-test';
import { VULNERABILITY_SIGNALS_TASK } from '../vulnerabilities/vulnerability-signals.service';
import { FEED_TASKS, FeedReadStates, feedReadStates } from './feeds-installation-status';
import { NVD_KEY_PATTERN } from './feeds-installation-settings.domain';
import type { SecretSettingState, ValueSettingState } from './installation-settings';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BraveSearchService } from '../ai/web-search/brave-search.service';
import { Tenant, TenantRequest } from '../common/decorators';
import { waitingMails, type WaitingMails } from '../vulnerabilities/vulnerability-mail-log';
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
    /** Starts the first reading of a feed switched on. */
    @Optional() private readonly scheduledTasks?: ScheduledTasksService,
    /** Counts the vulnerability e-mails that wait, on connections of its own. */
    @Optional() private readonly dataSource?: DataSource,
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

  @Get('feeds')
  async getFeeds(@Tenant() ctx: TenantRequest) {
    return this.settings.getState('feeds', requestManager(ctx));
  }

  /**
   * The reading of each feed beside its switch: last success, last failure and its cause, the task's state; and
   * the vulnerability e-mails that wait to be sent, with the cause of the last failure. They are counted in
   * every workspace once the request's connection is given back: a number, that names none of them.
   */
  @Get('feeds/status')
  async getFeedsStatus(@Tenant() ctx: TenantRequest, @Req() req: any): Promise<FeedReadStates & { emails?: WaitingMails }> {
    const states = await feedReadStates(requestManager(ctx));
    let emails: WaitingMails | undefined;
    await createRequestCommitThenRun(req)(async () => {
      if (this.dataSource) emails = await waitingMails(this.dataSource);
    });
    return { ...states, ...(emails ? { emails } : {}) };
  }

  /**
   * As the AI page, except that this process's snapshot follows before the answer: the request's
   * transaction is committed and its connection given back, then the snapshot is refreshed, so the
   * pages, the routes and `GET /config/public` this process serves follow the switch at once (the
   * other processes at their next refresh, within 30 seconds). A feed switched on starts its first
   * reading at once, as a run of its scheduled task (the vulnerabilities, and the catalog). The Kadratis
   * feed and the Linux packages are read or let go at once too, either way, without that task
   * (`NvdFeedService.followKadratisSwitch`, `followLinuxSwitch`).
   */
  @Patch('feeds')
  async updateFeeds(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest, @Req() req: any) {
    // Before and after read under the write's lock: two writes at once that both turn a feed on
    // start one first reading.
    const { before, state } = await this.settings.updateFrom('feeds', body, { manager: requestManager(ctx), userId: ctx.userId || null });
    const switchedOn = (key: string) => valueOf(before.settings[key]) !== true && valueOf(state.settings[key]) === true;
    const moved = (key: string) => valueOf(before.settings[key]) !== valueOf(state.settings[key]);
    const firstReads = [
      ...(switchedOn('vulnerability_feed_enabled') ? [FEED_TASKS.vulnerabilities, VULNERABILITY_SIGNALS_TASK] : []),
      ...(switchedOn('technology_catalog_sync_enabled') ? [FEED_TASKS.technology_catalog] : []),
    ];
    await createRequestCommitThenRun(req)(async () => {
      try {
        await this.settings.refresh();
      } catch (error) {
        this.logger.warn(`Installation settings refresh after a write failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      // Moved with the vulnerabilities, which it follows: their run does it.
      for (const key of ['kadratis_feed_enabled', 'linux_packages_feed_enabled']) {
        if (moved(key) && !moved('vulnerability_feed_enabled')) this.settings.switched(key);
      }
      for (const task of firstReads) {
        try {
          await this.scheduledTasks?.triggerTask(task);
        } catch (error) {
          this.logger.warn(`First reading of ${task} not started: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    });
    return state;
  }

  /**
   * Tests an NVD key: `{ nvd_api_key }`, typed and not saved, else the key that applies (the file,
   * else the database), read in the request's transaction. Once that transaction is committed and
   * its connection given back, one request of one result goes to the NVD (`NVD_API_BASE_URL`, else
   * the NVD), tried once: `{ ok, outcome, tested_at }`, the outcome `accepted`, `refused` or
   * `unreachable`. The key is never kept, logged or returned; nothing is written. Without a key,
   * 400 `nvd_api_key_missing`. Limited per user.
   */
  @Post('feeds/test-nvd-key')
  @HttpCode(200)
  @UseGuards(UserRateLimitGuard)
  @Throttle({ default: RATE_LIMITS.nvdKeyTest })
  async testNvdKey(@Body() body: Record<string, unknown> | undefined, @Tenant() ctx: TenantRequest, @Req() req: any): Promise<NvdKeyTestResult> {
    const typed = typedSecret(body, 'nvd_api_key', NVD_KEY_MAX_LENGTH, NVD_KEY_PATTERN);
    const applied = typed ?? (await this.settings.currentValue('feeds', 'nvd_api_key', requestManager(ctx)));
    const key = typeof applied === 'string' && applied ? applied : null;
    if (!key) {
      throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'nvd_api_key_missing', message: 'No NVD key to test.' });
    }
    let result!: NvdKeyTestResult;
    await createRequestCommitThenRun(req)(async () => {
      result = await runNvdKeyTest(key);
    });
    return result;
  }

  /** Never rejects: a failed refresh leaves the snapshot to the next one, with a warning. */
  private refreshAfterResponse(req: any): void {
    void (responseSent(req) ?? Promise.resolve())
      .then(() => this.settings.refresh())
      .catch((error) => this.logger.warn(`Installation settings refresh after a write failed: ${error instanceof Error ? error.message : String(error)}`));
  }
}

const WEB_SEARCH_KEY_MAX_LENGTH = 4096;
/** As the setting's `maxLength` (feeds-installation-settings.domain.ts). */
const NVD_KEY_MAX_LENGTH = 256;

/** The key a test brings, or null to test the key that applies. Refuses anything but text. */
function typedWebSearchKey(body: Record<string, unknown> | undefined): string | null {
  return typedSecret(body, 'web_search_api_key', WEB_SEARCH_KEY_MAX_LENGTH);
}

/**
 * The secret `name` a test brings, trimmed, or null to test the one that applies. Refuses anything
 * but text, and a key with a character `pattern` does not allow, as a write would (never citing it).
 */
function typedSecret(body: Record<string, unknown> | undefined, name: string, maxLength: number, pattern?: RegExp): string | null {
  const raw = body?.[name];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw new BadRequestException(`${name} must be text.`);
  const key = raw.trim();
  if (key.length > maxLength) {
    throw new BadRequestException(`${name} must be at most ${maxLength} characters.`);
  }
  if (key && pattern && !pattern.test(key)) {
    throw new BadRequestException({
      statusCode: 400, error: 'Bad Request', code: 'installation_setting_invalid', setting: name, message: `${name} holds a character it cannot contain.`,
    });
  }
  return key || null;
}

/** The value of a setting of a state (none for a secret). */
function valueOf(setting: SecretSettingState | ValueSettingState | undefined): unknown {
  return setting && 'value' in setting ? setting.value : undefined;
}

/** The request's transaction (TenantInitGuard): the reads and the audit entry go through it. */
function requestManager(ctx: TenantRequest): EntityManager {
  if (!ctx.manager) throw new Error('installation settings: the request has no transaction');
  return ctx.manager;
}
