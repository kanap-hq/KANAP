import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../../../data-source';
import { AiAgentControlService } from '../../agent-control/ai-agent-control.service';
import { AiAgentDefinition } from '../../entities/ai-agent-definition.entity';
import { AiAgentWorkItem } from '../../entities/ai-agent-work-item.entity';
import { AiRun } from '../../entities/ai-run.entity';
import { helpdeskAgentDefaults } from '../agent-definition-defaults';
import { AiAgentHelpdeskTicketingIngestionService } from '../ai-agent-helpdesk-ticketing-ingestion.service';
import { AiAgentWorkQueueService, markWorkItemAttemptFailure } from '../ai-agent-work-queue.service';

/**
 * A ticket whose triage fails keeps its attempts, its delays and its cost after the savepoint of
 * the poller is rolled back, then waits for the ticket to change. Real PostgreSQL, migrations
 * applied: one of the failures is a database error, which aborts the transaction of the attempt.
 */

const RETRY_SECONDS = [600, 3600];

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Ticket attempts', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `ticket-attempts-${tenantId.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const manager = runner.manager;
    const context = { tenantId, userId: '', manager, surface: 'internal' } as any;
    const definitions = manager.getRepository(AiAgentDefinition);
    const items = manager.getRepository(AiAgentWorkItem);
    const defaults = helpdeskAgentDefaults({ ticketingProviderKey: 'mock' }) as Record<string, any>;
    const definition = await definitions.save(definitions.create({
      ...defaults,
      tenant_id: tenantId,
      agent_key: 'helpdesk.attempts',
      name: 'Attempts',
      agent_type: 'helpdesk',
      status: 'enabled',
      environment: 'sandbox',
      trigger_policy_json: { ...defaults.trigger_policy_json, scheduled_poll: { enabled: true }, production_polling_enabled: true },
      scope_policy_json: {
        ...defaults.scope_policy_json,
        targeting: undefined,
        mode: 'new_tickets_only',
        new_tickets_only: {
          enabled: true,
          enabled_at: new Date(Date.now() - 3_600_000).toISOString(),
          max_tickets_per_cycle: 5,
          max_provider_requests_per_cycle: 10,
          hard_backfill_horizon_hours: 24,
        },
      },
      queue_policy_json: {
        ...defaults.queue_policy_json,
        max_attempts: 3,
        retry_backoff_seconds: RETRY_SECONDS,
        economic_guardrails: {
          configured: true,
          per_run: { max_estimated_tokens: 40_000, max_estimated_cost_eur: 1 },
          daily: { max_agent_runs: 25, max_estimated_tokens: 10_000, max_estimated_cost_eur: 5 },
        },
      },
    } as any) as unknown as AiAgentDefinition);

    const createdAt = new Date(Date.now() - 60_000).toISOString();
    const ticket = (id: string, updatedAt: string) => ({ id, title: `Ticket ${id}`, status: 'new', createdAt, updatedAt });
    let tickets = [ticket('101', createdAt), ticket('102', createdAt)];
    const provider = { listTicketsForScope: async () => ({ ok: true, data: { tickets }, evidence: [] }) };
    const providers = { getApplicability: async () => ({ available: true }), ticketing: async () => provider };
    const queue = new AiAgentWorkQueueService();

    let attempts = 0;
    const dispatcher = {
      execute: async (ctx: any, request: any) => {
        if (request.capabilityName === 'ticketing.ticket.get') {
          attempts += 1;
          const runs = ctx.manager.getRepository(AiRun);
          const created = await runs.save(runs.create({
            tenant_id: tenantId, invocation_channel: 'internal', trigger_kind: 'internal', status: 'running', metadata_json: request.execution.metadata,
          }));
          return { run_id: created.id, tool_execution_id: randomUUID(), output: { ok: true, data: ticket(request.input.ticket_id, createdAt), evidence: [] } };
        }
        if (attempts === 1) throw new Error('The ticket history is unavailable.');
        await ctx.manager.query('SELECT 1 / 0');
        return null;
      },
    };
    const control = new AiAgentControlService({} as any, {} as any, dispatcher as any, {} as any, providers as any, queue);
    const poller = new AiAgentHelpdeskTicketingIngestionService(
      {} as any,
      { register: () => undefined } as any,
      providers as any,
      queue,
      {
        // Ticket 102 is triaged without a hitch; 101 goes through the real triage.
        runTicketingTriage: async (ctx: any, input: { work_item_id: string }) => {
          const item = await items.findOneByOrFail({ id: input.work_item_id, tenant_id: tenantId });
          if (item.source_object_ref !== '102') return control.runTicketingTriage(ctx, input);
          return queue.completeWorkItem(ctx, await queue.acquireWorkItem(ctx, item.id, { leaseOwner: 'spec' }));
        },
      } as any,
    );
    const failing = () => items.findOneByOrFail({ tenant_id: tenantId, source_object_ref: '101' });
    const due = async () => items.update({ id: (await failing()).id }, { next_attempt_at: new Date(Date.now() - 1000) });

    const first = await poller.pollTenant(context);
    assert.equal(first.processed, 1, 'the other ticket is triaged in the same cycle');
    assert.equal((await items.findOneByOrFail({ tenant_id: tenantId, source_object_ref: '102' })).status, 'completed');
    let item = await failing();
    assert.deepEqual([item.status, item.attempt_count], ['failed', 1]);
    assert.match(item.last_error ?? '', /ticket history is unavailable/);
    const delay = (row: AiAgentWorkItem) => Math.round((new Date(row.next_attempt_at).getTime() - Date.now()) / 1000);
    assert.ok(Math.abs(delay(item) - RETRY_SECONDS[0]) < 30, `first delay: ${delay(item)} s`);

    await poller.pollTenant(context);
    assert.equal(attempts, 1, 'nothing runs before the delay is over');

    await due();
    await poller.pollTenant(context);
    item = await failing();
    assert.deepEqual([item.status, item.attempt_count], ['failed', 2], 'a database error counts as an attempt too');
    assert.match(item.last_error ?? '', /division by zero/);
    assert.ok(Math.abs(delay(item) - RETRY_SECONDS[1]) < 30, `second delay: ${delay(item)} s`);

    await due();
    await poller.pollTenant(context);
    item = await failing();
    assert.deepEqual([item.status, item.attempt_count, attempts], ['dead_letter', 3, 3]);

    // The run of each attempt is kept, and counts toward the daily limits.
    const kept = await manager.getRepository(AiRun).findOneByOrFail({ id: item.last_run_id!, tenant_id: tenantId });
    assert.equal(kept.status, 'failed');
    assert.equal((await queue.dailyUsageSummary(context, definition)).runs, 3);

    await poller.pollTenant(context);
    assert.equal(await items.countBy({ tenant_id: tenantId, source_object_ref: '101' }), 1, 'an unchanged ticket is not queued again');
    tickets = [ticket('101', new Date(Date.now() + 60_000).toISOString())];
    await poller.pollTenant(context);
    assert.equal(await items.countBy({ tenant_id: tenantId, source_object_ref: '101' }), 2, 'a changed ticket is');
    assert.equal(attempts, 4);

    // What a failed attempt used is counted, and stops the day like any other run.
    const queued = await items.findOneByOrFail({ tenant_id: tenantId, source_object_ref: '101', status: 'failed' });
    await assert.rejects(queue.runWorkItemInSavepoint(context, queued.id, async () => {
      const error = new Error('The model answered, the write failed.');
      markWorkItemAttemptFailure(error, queued.id, { runId: randomUUID(), estimatedTokens: 12_000, estimatedCostEur: 0.02 });
      throw error;
    }));
    const usage = await queue.dailyUsageSummary(context, definition);
    assert.deepEqual([usage.runs, usage.estimatedTokens, usage.reachedReasons], [5, 12_000, ['daily_token_cap']]);

    console.log('ticket-attempts-after-rollback.integration.spec: ok');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
