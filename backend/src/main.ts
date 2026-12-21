import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { InterfaceCandidateModule } from './interface-candidate.module';
import { DataSource } from 'typeorm';
import { parseBoolean, requireEnv, validateStartupEnv } from './common/env';
import { shouldColourLogs } from './common/log-colours';
import { describeTokenPurposePolicy } from './auth/access-token.util';
import { describeSecretPolicy } from './auth/token-secret.util';
import { PROCESS_STARTED_AT } from './common/process-start';
import { Features } from './config/features';
import { PRODUCT_NAME } from './config/product';
import { APP_VERSION } from './config/version';
import { TenantsService } from './tenants/tenants.service';
import { TenantBaselineService } from './tenants/tenant-baseline.service';
import { createSingleTenantOnFirstStart, defaultTenantLanguage } from './tenants/single-tenant-provisioning';
import { ensureBootstrapAdministrator } from './tenants/bootstrap-admin';
import { jwtSecretWarnings } from './common/startup-secrets';
import { ScheduledTasksService } from './admin/scheduled-tasks/scheduled-tasks.service';
import { assertSafeDatabaseRoleAtStart } from './common/database-role-safety';
import { SchedulerRegistry } from '@nestjs/schedule';
import { installGracefulShutdown } from './common/graceful-shutdown';
import { waitForBackgroundWork } from './common/background-work';
import { EmailService } from './email/email.service';
import { apiProcessCount, clusterWorkerId, isLeadProcess, processLabel } from './common/cluster/process-role';
import { closeMarkdownWorkers, startMarkdownWorkers } from './common/markdown-worker';
import { STARTUP_PROVISIONING_LOCK, withStartupLock } from './common/cluster/startup-lock';
import { checkPoolBudget, poolMaxFloorWarning, readPoolMax } from './common/db-pool-budget';
import { DemoDataService } from './demo-data/demo-data.service';
import { applyHttpMiddleware, applyTenancyAndPipeline } from './http-app';
import { runDataAccessStartup } from './data-access/data-access-availability';
import { DEFAULT_ORGANISATION_NAME } from './config/product';
import { InstallationSettingsService } from './installation/installation-settings.service';
import { missingEncryptionSecretWarning } from './installation/settings-encryption-secret';

/**
 * Environment checks (common/env.ts): throws where the API refuses to start (a DEPLOYMENT_MODE
 * outside single-tenant, multi-tenant or unset, plus the checks that already stopped the start),
 * prints the rest as warnings (run mode, application address, browser origins, token lifetimes,
 * `API_WORKERS`, `S3_BUCKET`). Every process checks; the lead process alone prints, so the lines
 * appear once per start (`API_WORKERS` > 1).
 */
function checkStartupEnv() {
  const report = validateStartupEnv(process.env, { singleTenant: Features.SINGLE_TENANT });
  if (!isLeadProcess()) return;
  // eslint-disable-next-line no-console
  console.log(`[VERSION] ${PRODUCT_NAME} ${APP_VERSION}`);
  // eslint-disable-next-line no-console
  console.log(`[ENV] run mode: ${report.mode}`);
  for (const warning of report.warnings) {
    // eslint-disable-next-line no-console
    console.warn(warning);
  }
}

/**
 * Token families sign with their own key: `PASSWORD_RESET_SECRET` / `ENTRA_STATE_SECRET` when
 * configured, otherwise a key derived from `JWT_SECRET` with a versioned label. Provisioning keeps
 * `JWT_SECRET` until `PROVISIONING_TOKEN_SECRET` is set, because its issuer is outside this
 * repository. Report where each key comes from (never a value) and where the access-token
 * compatibility window stands.
 */
function logTokenSecretPolicy() {
  try {
    const entries = describeSecretPolicy();
    const families = entries.map((entry) => `${entry.family}=${entry.source}`).join(' ');
    // eslint-disable-next-line no-console
    console.log(`[SECRETS] token families: ${families} (environment variables: ${entries.map((e) => e.envVar).join(', ')})`);
    const purpose = describeTokenPurposePolicy(process.env, PROCESS_STARTED_AT, PROCESS_STARTED_AT);
    // eslint-disable-next-line no-console
    (purpose.level === 'warn' ? console.warn : console.log)(`[SECRETS] ${purpose.message}`);
  } catch (err: any) {
    // Never block start-up on this line: the access-token policy itself logs its own warnings.
    // eslint-disable-next-line no-console
    console.warn(`[SECRETS] unable to report token secret policy: ${err?.message || String(err)}`);
  }
}

async function bootstrap() {
  // Rich text is processed off the main thread (common/markdown-worker.ts): the workers start
  // while the application initialises.
  const markdownWorkers = startMarkdownWorkers();
  // Colours only on a terminal. A non-empty NO_COLOR turns them off (log-colours.ts).
  // A container has no terminal, so `docker compose logs` and log files stay plain.
  const root = process.argv.includes('--interface-editor') ? InterfaceCandidateModule : AppModule;
  const app = await NestFactory.create(root, {
    bufferLogs: true,
    logger: new ConsoleLogger({ colors: shouldColourLogs(process.stdout.isTTY, process.env) }),
  });
  checkStartupEnv();
  // Start-up report lines (`[SECRETS]`, `[DB]`, `[CORS]`, `[RATE-LIMIT]`, `[SECURITY]`): printed once
  // per start, by the lead process (the single process, or worker 1).
  if (isLeadProcess()) logTokenSecretPolicy();
  // Proxy trust, headers, browser origins, body parsers, ops metrics (http-app.ts).
  applyHttpMiddleware(app);

  // Seed admin user (dev-only convenience). Enable explicitly via SEED_ADMIN=true.
  const ds = app.get(DataSource);
  // A role with SUPERUSER or BYPASSRLS stops the start: one line, exit 1 (database-role-safety.ts).
  const roleState = await assertSafeDatabaseRoleAtStart(ds);
  // eslint-disable-next-line no-console
  if (isLeadProcess()) console.log(`[DB] Connected as PostgreSQL role "${roleState.currentUser}" with native RLS enforcement`);
  // `[SECURITY]` lines (startup-secrets.ts): printed once per start, by the lead process.
  const securityWarnings = new Set<string>(jwtSecretWarnings(process.env));
  // Start-up writes (admin seed, single-tenant provisioning) check then insert: with several API
  // processes starting together they take turns under one advisory lock (startup-lock.ts).
  await withStartupLock(ds, STARTUP_PROVISIONING_LOCK, async () => {
    const shouldSeedAdmin = parseBoolean(process.env.SEED_ADMIN);
    if (shouldSeedAdmin) {
      const adminEmail = requireEnv('ADMIN_EMAIL');
      const adminPassword = requireEnv('ADMIN_PASSWORD');
      const defaultTenantSlug = requireEnv('DEFAULT_TENANT_SLUG');
      try {
        const seeded = await ensureBootstrapAdministrator(ds, {
          // Single-tenant: the provisioning below checks the same account's password.
          tenantSlug: defaultTenantSlug, email: adminEmail, password: adminPassword, checkPassword: isLeadProcess() && !Features.SINGLE_TENANT,
          logUnchanged: isLeadProcess(),
        });
        seeded.warnings.forEach((warning) => securityWarnings.add(warning));
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('Admin seed check failed:', err instanceof Error ? err.message : err);
      }
    } else if (isLeadProcess() && !Features.SINGLE_TENANT) {
      // Multi-tenant only. Single-tenant creates the administrator from ADMIN_EMAIL below, so this
      // line would read as a missing step on an on-premise start.
      // eslint-disable-next-line no-console
      console.log('Admin seeding disabled (set SEED_ADMIN=true to enable)');
    }

    // Single-tenant auto-provisioning: create tenant + admin + subscription on first boot
    if (Features.SINGLE_TENANT) {
      const slug = (process.env.DEFAULT_TENANT_SLUG || 'default').trim();
      const name = (process.env.DEFAULT_TENANT_NAME || DEFAULT_ORGANISATION_NAME).trim();
      // The language of the recommended dimensions the tenant starts with (en, fr, de, es).
      const language = defaultTenantLanguage();

      // 1. Create the tenant on the first start only, with the default global chart of accounts
      if (await createSingleTenantOnFirstStart(ds, app.get(TenantsService), app.get(TenantBaselineService), { slug, name, language })) {
        // eslint-disable-next-line no-console
        console.log(`[on-prem] Created tenant '${slug}'`);
      }

      // 2. Administrator account: created, or restored, only when no active administrator remains (bootstrap-admin.ts)
      const adminEmail = process.env.ADMIN_EMAIL?.trim();
      const adminPassword = process.env.ADMIN_PASSWORD?.trim();
      if (adminEmail && adminPassword) {
        const seeded = await ensureBootstrapAdministrator(ds, {
          tenantSlug: slug, email: adminEmail, password: adminPassword, checkPassword: isLeadProcess(), logPrefix: '[on-prem] ',
          logUnchanged: isLeadProcess(),
        });
        seeded.warnings.forEach((warning) => securityWarnings.add(warning));
      }

      // 3. Bootstrap subscription row
      const tenantRow = await ds.query('SELECT id FROM tenants WHERE slug = $1 LIMIT 1', [slug]);
      const tenantId = tenantRow[0].id;
      const subRunner = ds.createQueryRunner();
      await subRunner.connect();
      await subRunner.startTransaction();
      try {
        await subRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
        const subRows = await subRunner.query('SELECT id FROM subscriptions LIMIT 1');
        if (!subRows?.[0]) {
          await subRunner.query(`
            INSERT INTO subscriptions (tenant_id, plan_name, seat_limit, active_seats, subscription_type, payment_mode, status)
            VALUES ($1, 'On-Prem', NULL, 0, 'annual', 'card', 'active')
          `, [tenantId]);
          // eslint-disable-next-line no-console
          console.log('[on-prem] Created default subscription (On-Prem)');
        } else {
          await subRunner.query(`
            UPDATE subscriptions
            SET plan_name = 'On-Prem',
                seat_limit = NULL,
                subscription_type = 'annual',
                payment_mode = 'card',
                status = 'active'
            WHERE id = $1
          `, [subRows[0].id]);
        }
        await subRunner.commitTransaction();
      } catch (e) {
        await subRunner.rollbackTransaction();
        // eslint-disable-next-line no-console
        console.error('[on-prem] Subscription bootstrap failed:', e);
      } finally {
        await subRunner.release();
      }
    }
  });
  // eslint-disable-next-line no-console
  if (isLeadProcess()) securityWarnings.forEach((warning) => console.warn(warning));

  // Data-scoped access (data-access/data-access-availability.ts): once per start, after the
  // migrations, the lead process restores the limited role's missing grants and policies (5 s lock
  // timeout, retried at the next start on failure) and logs the availability. Never throws. The
  // other processes check the availability when they first need it.
  if (isLeadProcess()) await runDataAccessStartup(ds);

  // The encryption key is missing while encrypted secrets are stored (installation tables; on
  // premise, also the workspace's secrets): once per start, by the lead process. Never throws.
  if (isLeadProcess()) {
    const missingKey = await missingEncryptionSecretWarning(ds, {
      singleTenant: Features.SINGLE_TENANT,
      tenantSlug: (process.env.DEFAULT_TENANT_SLUG || 'default').trim(),
    });
    // eslint-disable-next-line no-console
    if (missingKey) console.warn(missingKey);
  }

  // Tenant resolution from the Host header, the request pipeline and the finalizer (http-app.ts).
  applyTenancyAndPipeline(app, ds);

  if (await markdownWorkers) {
    if (isLeadProcess()) console.log('[markdown] Text processing workers ready');
  } else {
    // eslint-disable-next-line no-console
    console.error(
      `[markdown] ${processLabel()}: the text processing workers could not start. Until they start, writes of rich `
      + 'text are refused (503 MARKDOWN_UNAVAILABLE) and emails show comments as plain text.',
    );
  }

  // The installation settings stored in the database, loaded before the API listens and refreshed
  // every 30 seconds in every process (installation/installation-settings.service.ts). The lead
  // process names the file values that cannot be read.
  await app.get(InstallationSettingsService).start({ warn: isLeadProcess() });

  const port = process.env.PORT || 8080;
  await app.listen(port as number);
  // Only the served API schedules the cron jobs, in every process, never another AppModule
  // context (scripts, specs).
  const scheduledTasks = app.get(ScheduledTasksService);
  scheduledTasks.startCronJobs();

  // Stop (graceful-shutdown.ts): the cron jobs stop at once, no new connections, the requests in
  // flight finish; then, before the pool closes and within the drain time, the work they left:
  // notification chains, running scheduled tasks (still going at the deadline: recorded as
  // interrupted), the notifications those tasks started, and the email queue.
  const schedulerRegistry = app.get(SchedulerRegistry);
  const emailService = app.get(EmailService);
  const demoData = app.get(DemoDataService);
  installGracefulShutdown({
    server: app.getHttpServer(),
    label: processLabel(),
    beforeDrain: () => {
      schedulerRegistry.getCronJobs().forEach((job) => job.stop());
      // A sample data load of this process stops; the next start takes it over (reset).
      demoData.stop();
    },
    close: async (deadlineAt) => {
      await waitForBackgroundWork(deadlineAt);
      await scheduledTasks.drain(deadlineAt);
      const left = await waitForBackgroundWork(deadlineAt);
      if (left > 0) {
        // eslint-disable-next-line no-console
        console.warn(`[shutdown] ${processLabel()}: ${left} notification(s) or background job(s) still running, cut by the stop`);
      }
      await emailService.drain(deadlineAt);
      await app.close();
      // The text processing workers of this process (common/markdown-worker.ts).
      await closeMarkdownWorkers();
    },
  });

  if (isLeadProcess()) {
    // Once per start, not once per worker: the connection budget of all the processes
    // (warning only, db-pool-budget.ts) and the startup tasks. Only the served API runs the
    // startup tasks, never another AppModule context (scripts, specs).
    try {
      const budget = await checkPoolBudget((sql, params) => ds.query(sql, params), {
        processes: apiProcessCount(),
        poolMax: readPoolMax(),
      });
      // eslint-disable-next-line no-console
      (budget.ok ? console.log : console.warn)(budget.message);
      const floor = poolMaxFloorWarning();
      // eslint-disable-next-line no-console
      if (floor) console.warn(floor);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[DB] pool budget not checked: ${(err as Error)?.message ?? err}`);
    }
    scheduledTasks.runStartupTasks();
    // Sample data loads and resets left by a stopped API process, now and every 2 minutes (demo-data.service.ts).
    void demoData.reconcileOnStartup();
  }
  if (clusterWorkerId() !== null) {
    // eslint-disable-next-line no-console
    console.log(`[cluster] ${processLabel()} (pid ${process.pid}) listening on ${port}`);
  }
}

bootstrap();
