import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { ScheduledTasksService } from '../scheduled-tasks.service';
import { registeredTaskNames } from './scheduled-task-names';

// Every task the sources ask for is in the list the application holds once it has started. A
// service that registers from its `onModuleInit` loses its task without a word when its task
// service is not injected: `ScheduledTasksModule` is `@Global()`, but a `@Optional()` dependency
// turns a failed injection into nothing, and two services take it that way. The names are read from
// the sources (see `scheduled-task-names.ts`), so a task added tomorrow is checked here without
// anyone touching this file.
//
// The context is built as `main.ts` builds it, minus what `main.ts` does after `listen`: no cron job
// starts, no `runOnStartup` task runs, nothing is sent. The boot stores the tasks in
// `scheduled_tasks` (name, description, default schedule), which is all this spec reads back.

process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= 'test-settings-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'scheduled-tasks-registration-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

/**
 * Tasks that register only under a condition this spec does not reproduce, each with its reason.
 * Empty: the application starts in multi-tenant here, where the three cloud-only tasks (trial
 * mails, trial sign-up retention, trial workspace expiry, guarded by `Features.SINGLE_TENANT`)
 * register too. A task behind a feature flag or a mode goes here, with what it waits for named.
 */
const CONDITIONAL: Record<string, string> = {};

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required (a dedicated database, for example appdb_s122_y1_sweeper).');
  }
  const declared = registeredTaskNames();
  // The reading finds the tasks: an empty list would pass for a pattern that no longer matches.
  assert.ok(declared.length >= 20, `expected the tasks the sources register, found ${declared.length}`);

  const started = Date.now();
  const { AppModule } = require('../../../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const registered: string[] = ((app.get(ScheduledTasksService) as any).registrations as Array<{ name: string }>)
      .map((task) => task.name);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    const missing = declared.filter((name) => !registered.includes(name) && !(name in CONDITIONAL));
    assert.deepEqual(
      missing,
      [],
      `these tasks are registered nowhere at startup: a service is not injected or its module is missing (expected conditional: ${JSON.stringify(CONDITIONAL)})`,
    );
    const unknown = registered.filter((name) => !declared.includes(name));
    assert.deepEqual(unknown, [], `a task is registered whose name the sources do not give: ${unknown.join(', ')}`);
    console.log(`scheduled-tasks-registration.integration.spec: ok - ${registered.length} tasks registered in ${seconds}s`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});