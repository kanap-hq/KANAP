import * as assert from 'node:assert/strict';
import { ScheduledTasksService } from '../scheduled-tasks.service';

// A task registered with `runOnStartup` runs once when the API server starts:
// `main.ts` calls `runStartupTasks()` after `listen`, never the bootstrap of an
// AppModule context (scripts, specs). Only enabled tasks run, at most once, the
// run is not awaited, and a failure is logged without escaping as an unhandled
// rejection. The cron jobs follow the same rule: the bootstrap registers none,
// `main.ts` calls `startCronJobs()` after `listen`.

type StoredTask = { name: string; description: string; cron_expression: string; enabled: boolean };

function harness(stored: StoredTask[]) {
  const rows = new Map(stored.map((task) => [task.name, { ...task }]));
  const jobs: Array<{ stop: () => void }> = [];
  const scheduled: string[] = [];
  const taskRepo = {
    findOne: async ({ where }: any) => rows.get(where.name) ?? null,
    findOneBy: async ({ name }: any) => rows.get(name) ?? null,
    // The insert of a task not stored yet (ON CONFLICT (name) DO NOTHING).
    query: async (_sql: string, [name, description, cron]: string[]) => {
      if (!rows.has(name)) rows.set(name, { name, description, cron_expression: cron, enabled: true });
      return [];
    },
    update: async () => undefined,
  };
  const registry = {
    deleteCronJob: () => { throw new Error('no job'); },
    addCronJob: (name: string, job: { stop: () => void }) => { scheduled.push(name); jobs.push(job); },
  };
  const service = new ScheduledTasksService(taskRepo as any, {} as any, {} as any, registry as any);
  (service as any).logger = { log: () => undefined, error: () => undefined, warn: () => undefined, debug: () => undefined };
  const started: string[] = [];
  (service as any).executeTask = async (name: string) => {
    started.push(name);
    if (name === 'failing') throw new Error('boom');
  };
  return { service, started, scheduled, stopJobs: () => jobs.forEach((job) => job.stop()) };
}

const handler = async () => ({});

async function testStartupRunOnlyForEnabledOptIn() {
  const { service, started, stopJobs } = harness([
    { name: 'disabled-opt-in', description: 'd', cron_expression: '0 * * * *', enabled: false },
  ]);
  service.register({ name: 'opt-in', description: 'a', defaultCron: '0 * * * *', handler, runOnStartup: true });
  service.register({ name: 'disabled-opt-in', description: 'd', defaultCron: '0 * * * *', handler, runOnStartup: true });
  service.register({ name: 'cron-only', description: 'c', defaultCron: '0 * * * *', handler });
  try {
    await service.onApplicationBootstrap();
    assert.deepEqual(started, [], 'the bootstrap alone (any AppModule context) runs nothing');
    service.runStartupTasks();
    assert.deepEqual(started, ['opt-in'], 'only the enabled task that opted in runs at startup');
    service.runStartupTasks();
    assert.deepEqual(started, ['opt-in'], 'at most once');
  } finally {
    stopJobs();
  }
}

async function testCronJobsStartOnlyWhenAsked() {
  const { service, started, scheduled, stopJobs } = harness([
    { name: 'disabled', description: 'd', cron_expression: '0 * * * *', enabled: false },
  ]);
  service.register({ name: 'enabled', description: 'e', defaultCron: '0 * * * *', handler });
  service.register({ name: 'disabled', description: 'd', defaultCron: '0 * * * *', handler });
  service.register({ name: 'enabled-opt-in', description: 'o', defaultCron: '0 3 * * *', handler, runOnStartup: true });
  try {
    await service.onApplicationBootstrap();
    assert.deepEqual(scheduled, [], 'the bootstrap alone (any AppModule context) registers no cron job');
    service.startCronJobs();
    assert.deepEqual(scheduled, ['enabled', 'enabled-opt-in'], 'startCronJobs schedules the enabled tasks');
    service.startCronJobs();
    assert.deepEqual(scheduled, ['enabled', 'enabled-opt-in'], 'at most once');
    assert.deepEqual(started, [], 'scheduling runs nothing');
  } finally {
    stopJobs();
  }
}

async function testStartupFailureIsContained() {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  const { service, started, stopJobs } = harness([]);
  service.register({ name: 'failing', description: 'f', defaultCron: '0 * * * *', handler, runOnStartup: true });
  try {
    await service.onApplicationBootstrap();
    service.runStartupTasks();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(started, ['failing']);
    assert.deepEqual(unhandled, [], 'a failing startup run is caught');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    stopJobs();
  }
}

// A schedule the service cannot read is refused with a code, so that a screen says it in the
// person's language; the stored schedule is kept.
async function testUnreadableScheduleIsCoded() {
  const { service } = harness([{ name: 'nvd-feed', description: 'n', cron_expression: '0 3 * * *', enabled: true }]);
  await assert.rejects(
    service.updateTask('nvd-feed', { cron_expression: 'pas une cadence' }),
    (failure: any) => {
      assert.equal(failure.getStatus(), 400);
      assert.equal(failure.getResponse().code, 'INVALID_CRON_EXPRESSION');
      return true;
    },
  );
  assert.equal((await (service as any).taskRepo.findOneBy({ name: 'nvd-feed' })).cron_expression, '0 3 * * *');
}

async function run() {
  await testUnreadableScheduleIsCoded();
  await testStartupRunOnlyForEnabledOptIn();
  await testStartupFailureIsContained();
  await testCronJobsStartOnlyWhenAsked();
  console.log('scheduled-tasks-startup.spec: ok');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
