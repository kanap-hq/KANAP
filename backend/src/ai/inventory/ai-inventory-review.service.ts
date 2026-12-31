import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { ScheduledTasksService } from '../../admin/scheduled-tasks/scheduled-tasks.service';
import type { SeedLanguage } from '../../analytics/recommended-dimensions.seed';
import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { hasLevel } from '../../common/relations/relations-access';
import { runOutsideRequest } from '../../common/tenancy/request-tenant-context';
import { workspaceLanguage } from '../../common/workspace-language';
import { applicationRights, type ApplicationRights } from '../../inventory/inventory-applications';
import { InventoryKadService, KAD_INVENTORY_CHANNEL, type InventoryKadWorker, type KadProblem } from '../../inventory/inventory-kad.service';
import { ASK_PERSON, InventoryListsService, type KadAnswer } from '../../inventory/inventory-lists.service';
import type { InventoryOpts } from '../../inventory/inventory.types';
import type { AiExecutionContext, AiExecutionContextWithManager } from '../ai.types';
import { AiPolicyService } from '../ai-policy.service';
import { AiAgentLlmClient, agentCallCostEur, type AgentLlmRuntime } from '../control-plane/agent-control/ai-agent-llm-client';
import { DEFAULT_DAILY_COST_CAP_EUR, DEFAULT_DAILY_TOKEN_CAP } from '../control-plane/agent/agent-definition-defaults';
import { AiTenantExecutionService } from '../execution/ai-tenant-execution.service';
import { AiBuiltinUsageService } from '../platform/ai-builtin-usage.service';
import { answersSchema, NO_ANSWER, payloadOf, readAnswers, serverPrompt, softwarePrompt, suggestion, TWO_ANSWERS, type Batch, type RawAnswers, type ServerQuestion, type SoftwareQuestion } from './ai-inventory-review.prompt';

export const KAD_INVENTORY_TASK_NAME = 'kad-inventory-review';

/** Questions in one call of the model, and read at once. */
export const BATCH_SIZE = 20;
const PAGE_SIZE = 200;
const MAX_OUTPUT_TOKENS = 8_000;
const CALL_TIMEOUT_MS = 240_000;
/** A pass that gives no sign for that long was cut with its process: another one goes on with it. */
const SILENT_AFTER = '3 minutes';
const HEARTBEAT_MS = 30_000;
/** A pass cut that many times is what cuts the process: it is given up. */
const MAX_RESUMES = 3;
/** Two calls in a row without a usable answer: the model is out. */
const MAX_FAILURES = 2;
/** How long the transaction that asks for a pass may take; past it, the scheduled task finds the pass. */
const COMMIT_WAIT_MS = 15 * 60_000;

type Run = { id: string; tenantId: string; userId: string | null; onDemand: boolean };
/** What the pass knows of the rows it has read: how often, in which batches, the answer that waits for a second reading, and the machines first read as each record. */
type Readings = { claims: Map<string, number>; tries: Map<string, number>; batches: Map<string, number[]>; first: Map<string, KadAnswer> };
type Counts = { asked: number; decided: number; left: number; suggested: number; unanswered: number; calls: number };
type End = { status: 'completed' | 'failed' | 'cancelled'; problem?: KadProblem; refused?: string | null };
type Step = { opts: InventoryOpts; context: AiExecutionContextWithManager; rights: ApplicationRights };

/** The pass is no longer this process's: another one took it over, or the workspace is gone. */
class LostRun extends Error {}
/** The setting was turned off during a pass that nobody asked for. */
class TurnedOff extends Error {}

/**
 * Kad's work on the questions of a software inventory (lot V6k of 26.12.5). What he may answer, and what
 * is written, is `InventoryListsService`'s (`questions`, `answerAsKad`): the model chooses in a closed
 * list, and each of its answers is checked again there.
 *
 * - One pass at a time per workspace, in any API process: a row of `ai_runs`, `queued` by the reading
 *   (`InventoryKadService`), then `running` under the process that renews it. A stopped or killed process
 *   leaves it to another; what was answered is no longer asked.
 * - The rights are those of the person whose reading or request it is, checked again at each batch. A
 *   scheduled reading has nobody: no application is read, so a software that may be one stays with a person.
 * - A link or a set aside is read twice, the second time with its candidates in the reverse order and with
 *   none of the rows it was read with, so that one name cannot weigh on both answers: two that differ are a
 *   doubt, a person's. What a doubt keeps from being taken is suggested to them. A row that may be an
 *   application is read alone, so that no other reason names it.
 * - No transaction is open while the model answers.
 * - Spending: the daily limits an agent has by default, per workspace; one included message per call on
 *   the included model.
 */
@Injectable()
export class AiInventoryReviewService implements InventoryKadWorker, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiInventoryReviewService.name);
  private readonly worker = randomUUID();
  private readonly running = new Map<string, Run>();
  private stopping = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly scheduledTasks: ScheduledTasksService,
    private readonly kad: InventoryKadService,
    private readonly lists: InventoryListsService,
    private readonly policy: AiPolicyService,
    private readonly tenantExecutor: AiTenantExecutionService,
    private readonly llm: AiAgentLlmClient,
    private readonly builtinUsage: AiBuiltinUsageService,
  ) {}

  onModuleInit(): void {
    this.kad.register(this);
    this.scheduledTasks.register({
      name: KAD_INVENTORY_TASK_NAME,
      description: 'Goes on with the inventory checks of Kad that a stop or a limit interrupted',
      defaultCron: '*/5 * * * *',
      handler: () => this.sweep(),
      runOnStartup: true,
    });
  }

  /** A stop: the pass goes back to the queue at once, for another process or the next start. */
  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    await Promise.all(Array.from(this.running.values(), (run) => this.update(run, `status = 'queued'`).catch(() => undefined)));
  }

  // ==================== PORT ====================

  async assertAvailable({ manager, tenantId, userId = null }: InventoryOpts): Promise<void> {
    if (!userId) return this.policy.assertAssistantReady(tenantId, manager);
    // What Kad writes for a person, they could write from the assistant: its right to write, and the screen's.
    await this.policy.assertWriteAccess(contextOf(tenantId, userId), 'infrastructure', manager, { level: 'admin' });
  }

  async asks(opts: InventoryOpts): Promise<boolean> {
    const rights = await this.rightsOf({ ...contextOf(opts.tenantId, opts.userId ?? ''), manager: opts.manager });
    return await this.lists.remainingForKad(opts, rights) > 0;
  }

  wake(tenantId: string, txid: string): void {
    runOutsideRequest(() => { void this.whenCommitted(tenantId, txid); });
  }

  private async whenCommitted(tenantId: string, txid: string): Promise<void> {
    try {
      for (const start = Date.now(), delay = { ms: 200 }; Date.now() - start < COMMIT_WAIT_MS && !this.stopping; delay.ms = Math.min(delay.ms * 2, 3_000)) {
        await new Promise((resolve) => { setTimeout(resolve, delay.ms).unref(); });
        if (this.stopping) return;
        const [{ status }]: Array<{ status: string | null }> = await this.dataSource.query(`SELECT txid_status($1::bigint) AS status`, [txid]);
        if (status === 'committed') return await this.work(tenantId);
        if (status !== 'in progress') return;
      }
    } catch (error) {
      this.logger.warn(`Kad could not start on the inventory of ${tenantId}, the scheduled task will: ${messageOf(error)}`);
    }
  }

  /** The passes nobody works on: asked for while no process listened, cut with theirs, or stopped by a limit that is over. */
  async sweep(): Promise<{ started: number }> {
    const tenants: Array<{ id: string }> = await this.dataSource.query(`SELECT id FROM tenants WHERE deleted_at IS NULL ORDER BY id`);
    let started = 0;
    for (const { id } of tenants) {
      if (this.stopping) break;
      const waits = await this.tenantExecutor.run(id, async (mg) => {
        await mg.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`kad-inventory:${id}`]);
        await this.goOn(mg, id);
        const [row]: Array<{ waits: boolean }> = await mg.query(
          `SELECT EXISTS (SELECT 1 FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2 AND (status = 'queued' OR (status = 'running' AND updated_at < now() - $3::interval))) AS waits`,
          [id, KAD_INVENTORY_CHANNEL, SILENT_AFTER],
        );
        return row.waits;
      });
      if (!waits) continue;
      started += 1;
      // Not awaited: the task ends, the pass goes on.
      void this.work(id).catch((error) => this.logger.warn(`Kad stopped on the inventory of ${id}: ${messageOf(error)}`));
    }
    return { started };
  }

  /** Asks again for the last pass when what stopped it is over: the limit of an earlier day, or the included messages, there again. */
  private async goOn(mg: EntityManager, tenantId: string): Promise<void> {
    const [last]: Array<{ id: string; problem: string | null; earlier: boolean }> = await mg.query(
      `SELECT id, CASE WHEN status = 'failed' THEN output_summary->>'problem' END AS problem, completed_at < date_trunc('day', now()) AS earlier
         FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2 ORDER BY created_at DESC LIMIT 1`,
      [tenantId, KAD_INVENTORY_CHANNEL],
    );
    if (last?.problem === 'quota') {
      const { count, limit } = await this.builtinUsage.getCurrentUsage(tenantId, mg);
      if (count >= limit) return;
    } else if (last?.problem !== 'budget' || !last.earlier) return;
    await mg.query(
      `INSERT INTO ai_runs (tenant_id, user_id, invocation_channel, trigger_kind, status, metadata_json, created_at)
       SELECT tenant_id, user_id, invocation_channel, trigger_kind, 'queued', jsonb_build_object('on_demand', metadata_json->'on_demand'), clock_timestamp()
         FROM ai_runs WHERE tenant_id = $1 AND id = $2`,
      [tenantId, last.id],
    );
  }

  // ==================== PASS ====================

  /** Every pass that waits in a workspace, one after the other; nothing when one is under way elsewhere. */
  async work(tenantId: string): Promise<void> {
    while (!this.stopping) {
      const run = await this.claim(tenantId);
      if (!run) return;
      this.running.set(run.id, run);
      const beat = setInterval(() => { void this.update(run).catch(() => undefined); }, HEARTBEAT_MS);
      beat.unref();
      const counts: Counts = { asked: 0, decided: 0, left: 0, suggested: 0, unanswered: 0, calls: 0 };
      try {
        const end = await this.review(run, counts);
        if (end) await this.finish(run, end, counts);
      } catch (error) {
        if (!(error instanceof LostRun)) {
          this.logger.warn(`Kad stopped on the inventory of ${tenantId}: ${messageOf(error)}`);
          await this.finish(run, { status: 'failed', problem: 'stopped' }, counts);
        }
      } finally {
        clearInterval(beat);
        this.running.delete(run.id);
      }
    }
  }

  private async claim(tenantId: string): Promise<Run | null> {
    return this.tenantExecutor.run(tenantId, async (mg) => {
      await mg.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`kad-inventory:${tenantId}`]);
      const open: Array<{ id: string; user_id: string | null; status: string; silent: boolean; resumed: number; on_demand: boolean }> = await mg.query(
        `SELECT id, user_id, status, updated_at < now() - $3::interval AS silent, COALESCE((metadata_json->>'resumed')::int, 0) AS resumed,
                metadata_json->>'on_demand' = 'true' AS on_demand
           FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2 AND status IN ('queued', 'running') ORDER BY created_at, id`,
        [tenantId, KAD_INVENTORY_CHANNEL, SILENT_AFTER],
      );
      if (open.some(({ status, silent }) => status === 'running' && !silent)) return null;
      for (const row of open) {
        const cut = row.status === 'running';
        const givenUp = cut && row.resumed >= MAX_RESUMES;
        await mg.query(
          `UPDATE ai_runs SET status = $3, updated_at = now(), completed_at = CASE WHEN $3 = 'failed' THEN now() END,
                  output_summary = CASE WHEN $3 = 'failed' THEN '{"problem": "stopped"}'::jsonb END,
                  metadata_json = COALESCE(metadata_json, '{}'::jsonb) || jsonb_build_object('worker', $4::text, 'resumed', $5::int)
            WHERE tenant_id = $1 AND id = $2`,
          [tenantId, row.id, givenUp ? 'failed' : 'running', this.worker, row.resumed + (cut ? 1 : 0)],
        );
        if (!givenUp) return { id: row.id, tenantId, userId: row.user_id, onDemand: row.on_demand === true };
      }
      return null;
    });
  }

  /** Null when the process stops: the pass goes back to the queue. */
  private async review(run: Run, counts: Counts): Promise<End | null> {
    const readings: Readings = { tries: new Map(), batches: new Map(), first: new Map(), claims: new Map() };
    const { tries, batches, first, claims } = readings;
    let waiting: Batch[] = [];
    let failures = 0;
    for (;;) {
      if (this.stopping) return null;
      let turn: { batch: Batch; runtime: AgentLlmRuntime | null; language: SeedLanguage } | End;
      try {
        turn = await this.step(run, async ({ opts, context, rights }) => {
          if (waiting.length === 0) waiting = await this.next(opts, rights, readings);
          const batch = waiting.shift();
          if (!batch) return { status: 'completed', ...(counts.unanswered > 0 ? { problem: 'model' as const } : {}) };
          if (await this.overBudget(opts.manager, run.tenantId)) return { status: 'failed', problem: 'budget' };
          return { batch, runtime: await this.llm.resolveRuntime(context), language: await workspaceLanguage(opts.manager, run.tenantId) };
        });
      } catch (error) {
        return refusalOf(error);
      }
      if ('status' in turn) return turn;
      const { batch, runtime, language } = turn;
      if (!runtime) return { status: 'failed', problem: 'model' };
      if (runtime.source === 'builtin') {
        try {
          await this.builtinUsage.reserveMessageDetached(run.tenantId, await this.builtinUsage.getMonthlyLimit());
        } catch (error) {
          if (error instanceof HttpException && error.getStatus() === 429) return { status: 'failed', problem: 'quota' };
          throw error;
        }
      }

      counts.calls += 1;
      for (const { id } of batch.items) tries.set(id, (tries.get(id) ?? 0) + 1);
      const raw = await this.ask(run, batch, runtime, language);
      if (raw) for (const { id } of batch.items) batches.set(id, [...(batches.get(id) ?? []), counts.calls]);
      const { answers: read, missing } = raw ? readAnswers(batch, raw) : { answers: [], missing: batch.items.map(({ id }) => id) };
      counts.asked += batch.items.filter(({ id }) => tries.get(id) === 1).length;
      // A row alone may have no answer without the model being out.
      failures = raw && (read.length > 0 || batch.items.length === 1) ? 0 : failures + 1;
      const answers = read.flatMap(({ doubt, ...answer }): KadAnswer[] => {
        const before = first.get(answer.id);
        if (before) {
          first.delete(answer.id);
          if (answer.choice === ASK_PERSON) return [suggestion(before, 'second_reading', language)];
          if (answer.choice !== before.choice) return [{ id: answer.id, choice: ASK_PERSON, why: TWO_ANSWERS[language] }];
          if (doubt) return [suggestion(answer, doubt, language)];
          // Two machines in one record: neither.
          if ((claims.get(before.choice) ?? 0) > 1) return [suggestion(answer, 'same_record', language)];
          // Two readings, two types: the one Kadratis proposes.
          const { type, ...same } = answer;
          return [type && type === before.type ? answer : same];
        }
        if (answer.choice === ASK_PERSON) return [answer];
        if (doubt) return [suggestion(answer, doubt, language)];
        first.set(answer.id, answer);
        if (batch.kind === 'servers') claims.set(answer.choice, (claims.get(answer.choice) ?? 0) + 1);
        return [];
      });
      const givenUp = missing.filter((id) => (tries.get(id) ?? 0) >= (first.has(id) ? 3 : 2));
      // The model answers, and never on this row: a person's. The model out: the row waits for it.
      if (raw) answers.push(...givenUp.map((id) => ({ id, choice: ASK_PERSON, why: NO_ANSWER[language] })));
      else counts.unanswered += givenUp.length;
      if (answers.length > 0) {
        try {
          const given = await this.step(run, ({ opts, rights }) => this.lists.answerAsKad({ [batch.kind]: answers }, opts, rights));
          for (const { updated, left, suggested } of [given.software, given.servers]) { counts.decided += updated; counts.left += left; counts.suggested += suggested; }
        } catch (error) {
          return refusalOf(error);
        }
      }
      if (failures >= MAX_FAILURES) return { status: 'failed', problem: 'model' };
    }
  }

  /** The questions not asked yet, in batches, then those that come back: once without a usable answer, and each decision for its second reading. */
  private async next(opts: InventoryOpts, rights: ApplicationRights, { tries, batches, first }: Readings): Promise<Batch[]> {
    for (let page = 1; ; page += 1) {
      const { software, servers } = await this.lists.questions({ page, limit: PAGE_SIZE }, opts, rights);
      for (const again of [0, 1, 2]) {
        const due = <T extends SoftwareQuestion | ServerQuestion>(items: readonly T[]) => batchesOf(items
          .filter(({ id }) => (tries.get(id) ?? 0) === again && (again < 2 || first.has(id)))
          .map((item) => (first.has(item.id) ? { ...item, candidates: [...item.candidates].reverse() } : item)), batches);
        const found: Batch[] = [
          ...due<ServerQuestion>(servers.items).map((items): Batch => ({ kind: 'servers', items })),
          ...due<SoftwareQuestion>(software.items).map((items): Batch => ({ kind: 'software', items })),
        ];
        if (found.length > 0) return found;
      }
      if (page * PAGE_SIZE >= Math.max(software.total, servers.total)) return [];
    }
  }

  /** One call, and what it cost, written whatever becomes of its answers. Null: no usable answer. */
  private async ask(run: Run, batch: Batch, runtime: AgentLlmRuntime, language: SeedLanguage): Promise<RawAnswers | null> {
    const systemPrompt = batch.kind === 'software' ? softwarePrompt(language) : serverPrompt(language);
    const userPayload = payloadOf(batch);
    try {
      // The runtime is given: the client reads nothing in the database.
      const result = await this.llm.callStructuredJsonModel<RawAnswers>({ ...contextOf(run.tenantId, run.userId ?? ''), manager: this.dataSource.manager }, {
        taskName: 'inventory_review', systemPrompt, userPayload, schema: answersSchema, runtime,
        maxTokens: MAX_OUTPUT_TOKENS, timeoutEnvName: 'AI_CHAT_PROVIDER_TIMEOUT_MS', defaultTimeoutMs: CALL_TIMEOUT_MS,
      });
      if (!result) return null;
      // A provider that reports no usage: about four characters a token.
      const estimate = (text: string) => Math.ceil(text.length / 4);
      const input = result.usage?.input_tokens ?? estimate(systemPrompt + JSON.stringify(userPayload));
      const output = result.usage?.output_tokens ?? estimate(result.text ?? '');
      await this.spent(run, input, output, agentCallCostEur(input, output, runtime, result.usage), `${runtime.providerId}:${runtime.model}`);
      if (!result.ok) this.logger.warn(`Kad's model gave no usable answer on the inventory of ${run.tenantId}: ${result.metadata.failure?.kind}`);
      return result.ok ? result.value : null;
    } catch (error) {
      if (error instanceof LostRun) throw error;
      this.logger.warn(`Kad's model failed on the inventory of ${run.tenantId}: ${messageOf(error)}`);
      return null;
    }
  }

  // ==================== INSIDE ====================

  /** A transaction of the pass: still this process's, still allowed, and with the rights of now. */
  private async step<T>(run: Run, work: (step: Step) => Promise<T>): Promise<T> {
    return this.tenantExecutor.runWithContext(contextOf(run.tenantId, run.userId ?? ''), async (context) => {
      const { manager } = context;
      if (!await this.keep(manager, run)) throw new LostRun();
      const opts: InventoryOpts = { manager, tenantId: run.tenantId, userId: run.userId, audit: { source: 'ai_chat', sourceRef: run.id } };
      if (!run.onDemand && !await this.kad.checksReadings(manager, run.tenantId)) throw new TurnedOff();
      await this.assertAvailable(opts);
      return work({ opts, context, rights: await this.rightsOf(context) });
    });
  }

  private async rightsOf(context: AiExecutionContextWithManager): Promise<ApplicationRights> {
    const { manager, tenantId, userId } = context;
    if (!userId) return applicationRights(manager, tenantId, null, false);
    const access = await this.policy.effectiveAccess(context, manager);
    const reads = hasLevel(access, 'applications', 'reader')
      ? { scope: await resolveBusinessContributorScopeForUser({ manager, userId, tenantId, isAdmin: access.isAdmin }, 'applications', 'reader') }
      : null;
    return applicationRights(manager, tenantId, reads, hasLevel(access, 'applications', 'member'), hasLevel(access, 'companies', 'reader'));
  }

  private async overBudget(mg: EntityManager, tenantId: string): Promise<boolean> {
    const [today]: Array<{ tokens: string; cost: string }> = await mg.query(
      `SELECT COALESCE(sum((usage_json->>'total_tokens')::numeric), 0) AS tokens, COALESCE(sum((cost_json->>'estimated_cost_eur')::numeric), 0) AS cost
         FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2 AND updated_at >= date_trunc('day', now())`,
      [tenantId, KAD_INVENTORY_CHANNEL],
    );
    return Number(today.tokens) >= DEFAULT_DAILY_TOKEN_CAP || Number(today.cost) >= DEFAULT_DAILY_COST_CAP_EUR;
  }

  private async spent(run: Run, input: number, output: number, cost: number, model: string): Promise<void> {
    const more = (column: string, key: string, param: string) => `COALESCE((${column}->>'${key}')::numeric, 0) + ${param}`;
    await this.update(run,
      `usage_json = jsonb_build_object('input_tokens', ${more('usage_json', 'input_tokens', '$4::numeric')}, 'output_tokens', ${more('usage_json', 'output_tokens', '$5::numeric')}, 'total_tokens', ${more('usage_json', 'total_tokens', '($4::numeric + $5::numeric)')}),
       cost_json = jsonb_build_object('estimated_cost_eur', ${more('cost_json', 'estimated_cost_eur', '$6::numeric')},
         'inventory', jsonb_build_object('estimated_cost_eur', ${more('cost_json', 'estimated_cost_eur', '$6::numeric')}, 'model', $7::text))`,
      [input, output, cost, model]);
  }

  private async finish(run: Run, { status, ...end }: End, counts: Counts): Promise<void> {
    await this.update(run, `status = $4, completed_at = now(), output_summary = $5::jsonb`, [status, JSON.stringify({ ...counts, ...end })]);
  }

  private async update(run: Run, set?: string, params: unknown[] = []): Promise<void> {
    await this.tenantExecutor.run(run.tenantId, (mg) => this.keep(mg, run, set, params));
  }

  /** Writes on the pass, and renews it, as long as it is this process's. */
  private async keep(mg: EntityManager, run: Run, set?: string, params: unknown[] = []): Promise<boolean> {
    const [{ kept }]: Array<{ kept: number }> = await mg.query(
      `WITH kept AS (UPDATE ai_runs SET ${set ? `${set}, ` : ''}updated_at = now() WHERE tenant_id = $1 AND id = $2 AND status = 'running' AND metadata_json->>'worker' = $3 RETURNING 1)
       SELECT count(*)::int AS kept FROM kept`,
      [run.tenantId, run.id, this.worker, ...params],
    );
    return kept > 0;
  }
}

const contextOf = (tenantId: string, userId: string): AiExecutionContext => ({ tenantId, userId, isPlatformHost: false, surface: 'chat', authMethod: 'jwt' });

/** Batches where no two rows were in one batch before, and where a row that may be an application is alone. */
function batchesOf<T extends SoftwareQuestion | ServerQuestion>(items: readonly T[], before: ReadonlyMap<string, readonly number[]>): T[][] {
  const batches: T[][] = [];
  const open: Array<{ items: T[]; read: Set<number> }> = [];
  for (const item of items) {
    if (item.candidates.some((candidate) => 'kind' in candidate && candidate.kind === 'application')) {
      batches.push([item]);
      continue;
    }
    const read = before.get(item.id) ?? [];
    let batch = open.find((one) => one.items.length < BATCH_SIZE && !read.some((earlier) => one.read.has(earlier)));
    if (!batch) {
      batch = { items: [], read: new Set() };
      open.push(batch);
      batches.push(batch.items);
    }
    batch.items.push(item);
    for (const earlier of read) batch.read.add(earlier);
  }
  return batches;
}

/** The assistant is no longer there for this person (a right, the setting, the subscription): the pass ends, the rest is theirs. */
function refusalOf(error: unknown): End {
  if (error instanceof TurnedOff) return { status: 'cancelled' };
  if (!(error instanceof HttpException) || error.getStatus() !== 403) throw error;
  const body = error.getResponse() as { code?: string; error?: string };
  return { status: 'cancelled', problem: 'access', refused: body.code ?? body.error ?? null };
}

const messageOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 300);
