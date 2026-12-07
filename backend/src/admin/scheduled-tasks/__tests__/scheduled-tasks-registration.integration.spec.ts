import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import {
  OPTIONAL_DEPS_METADATA,
  PARAMTYPES_METADATA,
  SELF_DECLARED_DEPS_METADATA,
} from '@nestjs/common/constants';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AiAgentApprovalLifecycleSweeperService } from '../../../ai/control-plane/agent/ai-agent-approval-lifecycle-sweeper.service';
import { AiAgentControlService } from '../../../ai/control-plane/agent-control/ai-agent-control.service';
import { StripeConfigService } from '../../../billing/stripe/stripe.config';
import { ScheduledTasksService } from '../scheduled-tasks.service';
import { registeredTaskNames } from './scheduled-task-names';

// Three things about the application the moment it has started, on one boot:
// - every task the sources ask for is in the list the task service holds. A service that registers
//   from its `onModuleInit` loses its task without a word when its task service is not injected:
//   `ScheduledTasksModule` is `@Global()`, but a `@Optional()` dependency turns a failed injection
//   into nothing. The names are read from the sources (`scheduled-task-names.ts`), so a task added
//   tomorrow is checked here without anyone touching this file.
// - the agent approval lifecycle sweeper holds its four optional dependencies: its subscription
//   guard reads one of them, and a guard that arrives as nothing lets a frozen workspace's approved
//   executions run again.
// - no provider of the application takes an optional dependency that `design:paramtypes` cannot
//   resolve, which is the same trap anywhere else.
//
// The context is built as `main.ts` builds it, minus what `main.ts` does after `listen`: no cron job
// starts, no `runOnStartup` task runs, nothing is sent, and no task is run here. The boot stores the
// tasks in `scheduled_tasks` (name, description, default schedule), which is all this spec reads.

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

/**
 * The classes the application provides, and those whose `@Optional()` constructor parameter (with
 * no `@Inject`, which names the token itself) has `Object` in `design:paramtypes`: the placeholder
 * TypeScript writes for a type that is a union (`Type | null`, `Type | undefined`). Nest resolves a
 * parameter by that entry, so `Object` resolves to nothing and the service runs without it.
 */
function optionalDependencies(container: any) {
  const providers = new Set<Function>();
  const unresolved: string[] = [];
  for (const module of (container.getModules() as Map<any, any>).values()) {
    for (const token of module.providers.keys() as Iterable<unknown>) {
      if (typeof token !== 'function' || providers.has(token)) continue;
      providers.add(token);
      const optional: number[] = Reflect.getMetadata(OPTIONAL_DEPS_METADATA, token) ?? [];
      const declared = new Set<number>(
        (Reflect.getMetadata(SELF_DECLARED_DEPS_METADATA, token) ?? []).map((entry: any) => entry.index),
      );
      const paramtypes: any[] = Reflect.getMetadata(PARAMTYPES_METADATA, token) ?? [];
      for (const index of optional) {
        if (!declared.has(index) && paramtypes[index] === Object) unresolved.push(`${token.name} parameter ${index}`);
      }
    }
  }
  return { providers, unresolved };
}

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
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    const registered: string[] = ((app.get(ScheduledTasksService) as any).registrations as Array<{ name: string }>)
      .map((task) => task.name);
    const missing = declared.filter((name) => !registered.includes(name) && !(name in CONDITIONAL));
    assert.deepEqual(
      missing,
      [],
      `these tasks are registered nowhere at startup: a service is not injected or its module is missing (expected conditional: ${JSON.stringify(CONDITIONAL)})`,
    );
    const unknown = registered.filter((name) => !declared.includes(name));
    assert.deepEqual(unknown, [], `a task is registered whose name the sources do not give: ${unknown.join(', ')}`);

    // The private fields are read through a cast: nothing is made public for the spec.
    const sweeper = app.get(AiAgentApprovalLifecycleSweeperService);
    for (const [field, dependency] of Object.entries({
      dataSource: DataSource,
      scheduledTasks: ScheduledTasksService,
      control: AiAgentControlService,
      stripeConfig: StripeConfigService,
    })) {
      assert.ok((sweeper as any)[field] instanceof dependency, `the sweeper's ${field} is not injected`);
    }

    const { providers, unresolved } = optionalDependencies((app as any).container);
    assert.ok(providers.has(AiAgentApprovalLifecycleSweeperService), 'the scan did not reach the providers');
    assert.deepEqual(
      unresolved,
      [],
      `these optional dependencies resolve to nothing, their type is a union: ${unresolved.join(', ')}`,
    );
    console.log(`scheduled-tasks-registration.integration.spec: ok - ${registered.length} tasks, ${providers.size} providers in ${seconds}s`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});