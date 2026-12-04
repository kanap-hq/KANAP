import { Injectable, Logger, OnApplicationBootstrap, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { ScheduledTask } from './scheduled-task.entity';
import { ScheduledTaskRun } from './scheduled-task-run.entity';
import { runOutsideRequest } from '../../common/tenancy/request-tenant-context';
import { writeAuditLog } from '../../audit/audit.service';

export interface TaskRegistration {
  name: string;
  description: string;
  defaultCron: string;
  handler: () => Promise<Record<string, any>>;
  /** Also run once when the API server starts (`runStartupTasks`, after `listen`), if the task is enabled. */
  runOnStartup?: boolean;
}

/** Recorded on a run still going when its API process stopped. */
export const INTERRUPTED_BY_STOP = 'Interrupted: the API process stopped before the run finished';

/** Per-tick chatter only with LOG_LEVEL=debug or verbose (Nest prints every level otherwise). */
function verboseLogging(): boolean {
  const level = String(process.env.LOG_LEVEL ?? '').trim().toLowerCase();
  return level === 'debug' || level === 'verbose';
}

/** The next time a cron job fires, or null when it cannot say. */
function nextScheduledDate(job: CronJob): Date | null {
  try {
    return job.nextDate().toJSDate();
  } catch {
    return null;
  }
}

@Injectable()
export class ScheduledTasksService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ScheduledTasksService.name);
  private readonly handlers = new Map<string, () => Promise<Record<string, any>>>();
  private readonly registrations: TaskRegistration[] = [];
  private startupTaskNames: string[] = [];
  /** Enabled tasks seen at bootstrap, scheduled by `startCronJobs` (name → cron expression). */
  private pendingCronJobs = new Map<string, string>();
  /** Set by `drain` at a stop: no run starts any more. */
  private stopping = false;
  /** Runs of this process: `executeTask` calls in progress, and run rows written as running. */
  private readonly inFlight = new Set<Promise<void>>();
  private readonly activeRuns = new Map<string, string>();

  constructor(
    @InjectRepository(ScheduledTask)
    private readonly taskRepo: Repository<ScheduledTask>,
    @InjectRepository(ScheduledTaskRun)
    private readonly runRepo: Repository<ScheduledTaskRun>,
    private readonly dataSource: DataSource,
    private readonly schedulerRegistry: SchedulerRegistry,
  ) {}

  register(opts: TaskRegistration) {
    this.registrations.push(opts);
    this.handlers.set(opts.name, opts.handler);
  }

  /**
   * Registers the tasks in `scheduled_tasks` and remembers the enabled ones. Schedules nothing:
   * any AppModule context boots this (scripts, specs), and only the served API runs the jobs
   * (`startCronJobs`, called by `main.ts`).
   */
  async onApplicationBootstrap() {
    const startupRuns: string[] = [];
    const enabled = new Map<string, string>();
    for (const reg of this.registrations) {
      // Upsert: preserve user-customized cron/enabled
      const existing = await this.taskRepo.findOne({ where: { name: reg.name } });
      if (!existing) {
        // Another API process starting at the same time may insert it first (unique name): its
        // row stands, and no failed statement reaches the database log.
        await this.taskRepo.query(
          `INSERT INTO scheduled_tasks (name, description, cron_expression, enabled)
           VALUES ($1, $2, $3, true)
           ON CONFLICT (name) DO NOTHING`,
          [reg.name, reg.description, reg.defaultCron],
        );
      } else {
        // Update description only (preserve user's cron/enabled)
        if (existing.description !== reg.description) {
          await this.taskRepo.update({ name: reg.name }, { description: reg.description });
        }
      }

      const task = await this.taskRepo.findOneBy({ name: reg.name });
      if (task && task.enabled) {
        enabled.set(task.name, task.cron_expression);
        if (reg.runOnStartup) startupRuns.push(task.name);
      }
    }

    this.startupTaskNames = startupRuns;
    this.pendingCronJobs = enabled;
    this.logger.log(`Registered ${this.registrations.length} scheduled tasks`);
  }

  /**
   * Creates and starts the cron jobs of the tasks enabled at bootstrap, once. Called by `main.ts`
   * after `listen`, in every API process (they compete for each tick through `claimTick`), never
   * by another AppModule context (scripts, specs).
   */
  startCronJobs(): void {
    const jobs = this.pendingCronJobs;
    this.pendingCronJobs = new Map();
    for (const [name, cronExpression] of jobs) this.createCronJob(name, cronExpression);
  }

  /**
   * Starts the enabled `runOnStartup` tasks once. Called by `main.ts` after
   * `listen`, so other AppModule contexts (scripts, specs) never run them. Not
   * awaited: the API serves while they run.
   */
  runStartupTasks(): void {
    const names = this.startupTaskNames;
    this.startupTaskNames = [];
    for (const name of names) {
      this.executeTask(name).catch((err) => {
        this.logger.error(`[${name}] Startup run failed: ${err.message}`);
      });
    }
  }

  private createCronJob(name: string, cronExpression: string) {
    // Created outside any request: the job's timers would otherwise keep, for every later tick,
    // the request that scheduled it again (an admin edit, a reschedule seen in a tick).
    runOutsideRequest(() => this.scheduleCronJob(name, cronExpression));
  }

  private scheduleCronJob(name: string, cronExpression: string) {
    try {
      // Remove existing job if any
      try { this.schedulerRegistry.deleteCronJob(name); } catch {}

      // The scheduled time of the coming tick. Every API process computes the same one from the
      // same cron expression, so it names the tick they compete for (`claimTick`).
      let scheduledFor: Date | null = null;
      const job = new CronJob(cronExpression, () => {
        const tick = scheduledFor ?? new Date();
        scheduledFor = nextScheduledDate(job);
        this.runScheduledTick(name, cronExpression, tick).catch(err => {
          this.logger.error(`[${name}] Unhandled execution error: ${err.message}`);
        });
      });

      this.schedulerRegistry.addCronJob(name, job);
      job.start();
      scheduledFor = nextScheduledDate(job);
      this.logger.log(`Cron job '${name}' scheduled: ${cronExpression}`);
    } catch (err: any) {
      this.logger.error(`Failed to create cron job '${name}': ${err.message}`);
    }
  }

  /**
   * One cron tick: runs the task if this process wins the tick. Every API process schedules
   * every task; with several processes (API_WORKERS > 1) they all fire at the same time, and the
   * advisory lock of `executeTask` alone does not stop a fast task from running once per
   * process (a run can end before the next process tries the lock).
   */
  private async runScheduledTick(name: string, cronExpression: string, tick: Date): Promise<void> {
    if (!(await this.claimTick(name, cronExpression, tick))) return;
    await this.executeTask(name);
  }

  /**
   * Claims a tick in `scheduled_tasks.last_tick_at`: one process moves it to the tick's
   * scheduled time and runs; the others find it there and skip. The claim also checks the task
   * as it is stored: a cron change or a disable made through another process (the admin console
   * reaches one process only) makes this process reschedule or drop its job instead of running.
   */
  async claimTick(name: string, cronExpression: string, tick: Date): Promise<boolean> {
    // A stored tick more than a day ahead (a clock that was ahead, a VM restored from a snapshot)
    // would stop the task until that date: it is claimed over, with a warning.
    // A CTE: TypeORM answers a top-level UPDATE with [rows, count], a SELECT with its rows.
    const claimed: Array<{ previous: Date | null }> = await this.dataSource.query(
      `WITH claimed AS (
         UPDATE scheduled_tasks t SET last_tick_at = $2
           FROM (SELECT name, last_tick_at AS previous FROM scheduled_tasks WHERE name = $1 FOR UPDATE) p
          WHERE t.name = p.name AND t.enabled AND t.cron_expression = $3
            AND (p.previous IS NULL OR p.previous < $2 OR p.previous > now() + interval '1 day')
         RETURNING p.previous
       )
       SELECT previous FROM claimed`,
      [name, tick, cronExpression],
    );
    if (claimed.length > 0) {
      const previous = claimed[0].previous ? new Date(claimed[0].previous) : null;
      if (previous && previous.getTime() > tick.getTime()) {
        this.logger.warn(`[${name}] The last claimed tick was in the future (${previous.toISOString()}): clock moved back? Claimed again from ${tick.toISOString()}`);
      }
      return true;
    }

    const [stored]: Array<{ enabled: boolean; cron_expression: string }> = await this.dataSource.query(
      `SELECT enabled, cron_expression FROM scheduled_tasks WHERE name = $1`,
      [name],
    );
    if (!stored || !stored.enabled) {
      try { this.schedulerRegistry.deleteCronJob(name); } catch {}
      this.logger.log(`[${name}] Disabled in another process: cron job removed here`);
    } else if (stored.cron_expression !== cronExpression) {
      this.logger.log(`[${name}] Rescheduled in another process: ${cronExpression} -> ${stored.cron_expression}`);
      this.createCronJob(name, stored.cron_expression);
    } else if (verboseLogging()) {
      // Every tick in every process but one: logged only when asked (LOG_LEVEL=debug or verbose).
      this.logger.debug(`[${name}] Tick ${tick.toISOString()} taken by another process`);
    }
    return false;
  }

  async executeTask(name: string): Promise<void> {
    if (this.stopping) {
      this.logger.log(`[${name}] Not started: the API process is stopping`);
      return;
    }
    const run = this.executeTaskNow(name);
    this.inFlight.add(run);
    try {
      await run;
    } finally {
      this.inFlight.delete(run);
    }
  }

  /**
   * At a stop (main.ts), once the cron jobs are stopped: no run starts any more, the running ones
   * get until `deadlineAt` (ms) to finish. A run still going then is recorded as failed,
   * "interrupted", instead of staying "running" until the stale-run check an hour later; if it
   * still ends before the process exits, its real outcome replaces that. Returns how many.
   */
  async drain(deadlineAt: number): Promise<number> {
    this.stopping = true;
    while (this.inFlight.size > 0 && Date.now() < deadlineAt) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.allSettled([...this.inFlight]),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, Math.max(1, deadlineAt - Date.now())); }),
      ]);
      if (timer) clearTimeout(timer);
    }
    const interrupted = [...this.activeRuns.entries()];
    if (interrupted.length === 0) return 0;
    const names = [...new Set(interrupted.map(([, taskName]) => taskName))];
    try {
      await this.dataSource.query(
        `UPDATE scheduled_task_runs
            SET status = 'failure', error = $2, finished_at = now(),
                duration_ms = (EXTRACT(EPOCH FROM (now() - started_at)) * 1000)::integer
          WHERE id = ANY($1::uuid[]) AND status = 'running'`,
        [interrupted.map(([id]) => id), INTERRUPTED_BY_STOP],
      );
      await this.dataSource.query(
        `UPDATE scheduled_tasks SET last_status = 'failure', updated_at = now()
          WHERE name = ANY($1::text[]) AND last_status = 'running'`,
        [names],
      );
    } catch (err: any) {
      this.logger.warn(`Interrupted runs not recorded: ${err?.message ?? err}`);
    }
    this.logger.warn(`${names.join(', ')}: still running at the stop, recorded as interrupted`);
    return interrupted.length;
  }

  private async executeTaskNow(name: string): Promise<void> {
    const handler = this.handlers.get(name);
    if (!handler) {
      this.logger.warn(`No handler registered for task '${name}'`);
      return;
    }

    const startedAt = new Date();

    // Stale detection: mark old "running" entries as failed
    await this.dataSource.query(
      `UPDATE scheduled_task_runs
       SET status = 'failure', error = 'Timed out (stale run detected)', finished_at = now(),
           duration_ms = EXTRACT(EPOCH FROM (now() - started_at))::integer * 1000
       WHERE task_name = $1 AND status = 'running' AND started_at < now() - interval '1 hour'`,
      [name],
    );
    await this.dataSource.query(
      `UPDATE scheduled_tasks
       SET last_status = 'failure', updated_at = now()
       WHERE name = $1 AND last_status = 'running' AND last_run_at < now() - interval '1 hour'`,
      [name],
    );

    // Session-level advisory lock, taken and released on one dedicated connection:
    // an unlock sent on another pool connection fails silently and leaves the
    // lock held. A run that finds the lock taken (another run of the same task,
    // in this process or another) is skipped.
    const lockRunner = this.dataSource.createQueryRunner();
    await lockRunner.connect();
    try {
      const lockResult = await lockRunner.query(
        `SELECT pg_try_advisory_lock(hashtext($1)) as acquired`,
        [name],
      );
      if (!lockResult[0]?.acquired) {
        this.logger.debug(`[${name}] Skipped: another run holds the lock`);
        return;
      }
      try {
        await this.runLocked(name, handler, startedAt);
      } finally {
        await lockRunner.query(`SELECT pg_advisory_unlock(hashtext($1))`, [name]).catch(() => {});
      }
    } finally {
      await lockRunner.release();
    }
  }

  private async runLocked(name: string, handler: () => Promise<Record<string, any>>, startedAt: Date): Promise<void> {
    // Insert run row
    const run = this.runRepo.create({
      task_name: name,
      status: 'running',
      started_at: startedAt,
    });
    await this.runRepo.save(run);
    this.activeRuns.set(run.id, name);
    try {
      await this.runRecorded(name, handler, startedAt, run.id);
    } finally {
      this.activeRuns.delete(run.id);
    }

    // Auto-prune old runs
    await this.dataSource.query(
      `DELETE FROM scheduled_task_runs WHERE task_name = $1 AND started_at < now() - interval '90 days'`,
      [name],
    );
  }

  private async runRecorded(name: string, handler: () => Promise<Record<string, any>>, startedAt: Date, runId: string): Promise<void> {
    // Update task status
    await this.taskRepo.update({ name }, {
      last_run_at: startedAt,
      last_status: 'running',
      updated_at: new Date(),
    });

    try {
      const summary = await handler();
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();

      await this.runRepo.update({ id: runId }, {
        status: 'success',
        finished_at: finishedAt,
        duration_ms: durationMs,
        summary: summary ?? null,
      });

      await this.taskRepo.update({ name }, {
        last_status: 'success',
        last_duration_ms: durationMs,
        updated_at: new Date(),
      });

      this.logger.log(`[${name}] Completed in ${durationMs}ms`);
    } catch (err: any) {
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();

      await this.runRepo.update({ id: runId }, {
        status: 'failure',
        finished_at: finishedAt,
        duration_ms: durationMs,
        error: err.message || String(err),
      });

      await this.taskRepo.update({ name }, {
        last_status: 'failure',
        last_duration_ms: durationMs,
        updated_at: new Date(),
      });

      this.logger.error(`[${name}] Failed after ${durationMs}ms: ${err.message}`);
    }

  }

  // ========== CRUD ==========

  async listTasks(): Promise<ScheduledTask[]> {
    return this.taskRepo.find({ order: { name: 'ASC' } });
  }

  /**
   * Changes the schedule or the switch of a task. With `context` (the request), the save and its
   * audit entry go through the request's transaction: one `scheduled_tasks` entry holding the task's
   * name and the fields that changed, by the person who changed them. A save that changes nothing
   * writes no entry.
   */
  async updateTask(
    name: string,
    patch: { cron_expression?: string; enabled?: boolean },
    context?: { manager: EntityManager; userId: string | null },
  ): Promise<ScheduledTask> {
    const repo = context ? context.manager.getRepository(ScheduledTask) : this.taskRepo;
    const task = await repo.findOneBy({ name });
    if (!task) throw new NotFoundException(`Task '${name}' not found`);

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    if (patch.cron_expression !== undefined) {
      this.validateCron(patch.cron_expression);
      if (patch.cron_expression !== task.cron_expression) {
        before.cron_expression = task.cron_expression;
        after.cron_expression = patch.cron_expression;
      }
      task.cron_expression = patch.cron_expression;
    }
    if (patch.enabled !== undefined) {
      if (patch.enabled !== task.enabled) {
        before.enabled = task.enabled;
        after.enabled = patch.enabled;
      }
      task.enabled = patch.enabled;
    }
    task.updated_at = new Date();
    await repo.save(task);

    if (context && Object.keys(after).length > 0) {
      // The task's name names the row in the page's history (`ops.scheduled-tasks`, settings-history/registry.ts).
      await writeAuditLog(context.manager, {
        table: 'scheduled_tasks',
        recordId: task.id,
        action: 'update',
        before: { name: task.name, ...before },
        after: { name: task.name, ...after },
        userId: context.userId,
      });
    }

    // Reschedule or stop the cron job (this decision replaces the one taken at bootstrap)
    this.pendingCronJobs.delete(name);
    if (task.enabled && this.handlers.has(name)) {
      this.createCronJob(name, task.cron_expression);
    } else {
      try { this.schedulerRegistry.deleteCronJob(name); } catch {}
    }

    return task;
  }

  async getTaskRuns(name: string, page = 1, limit = 20): Promise<{ runs: ScheduledTaskRun[]; total: number }> {
    const task = await this.taskRepo.findOneBy({ name });
    if (!task) throw new NotFoundException(`Task '${name}' not found`);

    const [runs, total] = await this.runRepo.findAndCount({
      where: { task_name: name },
      order: { started_at: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { runs, total };
  }

  async triggerTask(name: string): Promise<void> {
    if (!this.handlers.has(name)) {
      throw new NotFoundException(`Task '${name}' not found or has no handler`);
    }

    // Fire and forget — don't block the HTTP request. The run is a background task, not part
    // of the request that triggered it.
    runOutsideRequest(() => this.executeTask(name)).catch(err => {
      this.logger.error(`[${name}] Manual trigger failed: ${err.message}`);
    });
  }

  private validateCron(expression: string) {
    try {
      // Use CronJob constructor to validate the expression
      new CronJob(expression, () => {});
    } catch {
      // The code lets a screen say it in the person's language (`errors:INVALID_CRON_EXPRESSION`).
      throw new BadRequestException({ code: 'INVALID_CRON_EXPRESSION', message: `Invalid cron expression: '${expression}'` });
    }
  }
}
