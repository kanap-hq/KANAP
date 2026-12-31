import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Features } from '../config/features';
import { readVulnerabilitySettings } from '../vulnerabilities/vulnerability-settings.service';
import type { InventoryOpts } from './inventory.types';

/** `ai_runs.invocation_channel` of Kad's passes on an inventory. */
export const KAD_INVENTORY_CHANNEL = 'inventory';

/** Why the last pass ended before the end of the list: the model did not answer, the included messages of the month or the limit of the day are used up, it was cut, the assistant or a right was gone (`access`), or the model is not set up any more (`setup`, said as long as it holds). */
export const KAD_PROBLEMS = ['model', 'quota', 'budget', 'stopped', 'access', 'setup'] as const;
export type KadProblem = (typeof KAD_PROBLEMS)[number];

export type InventoryKadState = {
  /** `unavailable`: no assistant for this person. `off`: he works when asked. `idle`: he looks at every reading. */
  state: 'unavailable' | 'off' | 'idle' | 'running';
  /** The questions he has not looked at yet. */
  remaining: number;
  problem: KadProblem | null;
  /** The last pass that reached the end: what he settled, and what he suggests for a person to confirm. */
  last: { id: string; at: Date; settled: number; suggested: number } | null;
};

/** Who does the work: the assistant (`ai/inventory/`), which imports this module. */
/** The assistant's code when its model is not set up. */
const NOT_SET_UP = 'AI_NOT_CONFIGURED';

export interface InventoryKadWorker {
  /** Refuses with the assistant's own reason: off, not set up, subscription frozen, a right missing. */
  assertAvailable(opts: InventoryOpts): Promise<void>;
  /** Whether a question waits for him, with the rights of this person. */
  asks(opts: InventoryOpts): Promise<boolean>;
  /** A pass was asked for in this transaction: it starts once the transaction has committed. */
  wake(tenantId: string, txid: string): void;
}

/**
 * Asks Kad to look at the questions of an inventory (lot V6k of 26.12.5), after a reading or on
 * demand. The request is a row of `ai_runs` in the caller's transaction, `queued`: undone with it (the
 * check of a file, a failed reading), kept through a stop of the server, and followed with the rights
 * of its `user_id`, nobody for a scheduled reading. Without the assistant, nothing here does anything.
 */
@Injectable()
export class InventoryKadService {
  private worker: InventoryKadWorker | null = null;

  register(worker: InventoryKadWorker): void {
    this.worker = worker;
  }

  async state(opts: InventoryOpts, remaining: () => Promise<number>): Promise<InventoryKadState> {
    const { manager: mg, tenantId } = opts;
    const refusal = await this.refusal(opts);
    const [last]: Array<{ status: string; problem: string | null; refused: string | null }> = await mg.query(
      `SELECT status, output_summary->>'problem' AS problem, output_summary->>'refused' AS refused FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2
        ORDER BY status IN ('queued', 'running') DESC, created_at DESC LIMIT 1`, [tenantId, KAD_INVENTORY_CHANNEL],
    );
    if (refusal) return { state: 'unavailable', remaining: 0, problem: refusal === NOT_SET_UP && last?.refused === NOT_SET_UP ? 'setup' : null, last: null };
    const running = last?.status === 'queued' || last?.status === 'running';
    const left = await remaining();
    const [done]: Array<NonNullable<InventoryKadState['last']>> = await mg.query(
      `SELECT id, completed_at AS at, COALESCE((output_summary->>'decided')::int, 0) AS settled, COALESCE((output_summary->>'suggested')::int, 0) AS suggested
         FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2 AND status = 'completed' AND completed_at IS NOT NULL ORDER BY created_at DESC LIMIT 1`, [tenantId, KAD_INVENTORY_CHANNEL],
    );
    return {
      state: running ? 'running' : await this.checksReadings(mg, tenantId) ? 'idle' : 'off',
      remaining: left,
      problem: !running && left > 0 ? KAD_PROBLEMS.find((problem) => problem === last?.problem) ?? null : null,
      last: done ?? null,
    };
  }

  /** At the end of a reading, whatever the source, when the workspace leaves the setting on. */
  async afterReading(opts: InventoryOpts): Promise<void> {
    const { manager: mg, tenantId } = opts;
    if (!await this.checksReadings(mg, tenantId) || await this.refusal(opts)) return;
    // A reading that asks him nothing leaves no pass behind it.
    if (await this.worker!.asks(opts)) await this.queue(opts);
  }

  /** On demand. False when nothing waits for him; refused when the person has no assistant. */
  async run(opts: InventoryOpts, remaining: () => Promise<number>): Promise<boolean> {
    if (!this.worker) return false;
    await this.worker.assertAvailable(opts);
    if (await remaining() === 0) return false;
    await this.queue(opts, true);
    return true;
  }

  /** `onDemand`: a person asked for it, so the setting does not stop it. */
  private async queue({ manager: mg, tenantId, userId = null }: InventoryOpts, onDemand = false): Promise<void> {
    // One that waits for the same person reads the list when it starts: it covers this one too.
    await mg.query(
      `INSERT INTO ai_runs (tenant_id, user_id, invocation_channel, trigger_kind, status, created_at)
       SELECT $1, $2::uuid, $3, $4, 'queued', clock_timestamp()
        WHERE NOT EXISTS (SELECT 1 FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $3 AND status = 'queued' AND user_id IS NOT DISTINCT FROM $2::uuid)`,
      [tenantId, userId, KAD_INVENTORY_CHANNEL, userId ? 'human_user' : 'scheduled_trigger'],
    );
    if (onDemand) {
      await mg.query(
        `UPDATE ai_runs SET metadata_json = COALESCE(metadata_json, '{}'::jsonb) || '{"on_demand": true}' WHERE tenant_id = $1 AND invocation_channel = $2 AND status = 'queued' AND user_id IS NOT DISTINCT FROM $3::uuid`,
        [tenantId, KAD_INVENTORY_CHANNEL, userId],
      );
    }
    const [{ txid }]: Array<{ txid: string }> = await mg.query(`SELECT txid_current()::text AS txid`);
    this.worker!.wake(tenantId, txid);
  }

  /** Why he does not work for this person; null when he does. */
  private async refusal(opts: InventoryOpts): Promise<string | null> {
    if (!this.worker) return 'none';
    try {
      await this.worker.assertAvailable(opts);
      return null;
    } catch (error) {
      // A refusal has a status; a failure of the database is no answer.
      const refused = error as { getStatus?: unknown; getResponse?: () => unknown };
      if (typeof refused?.getStatus !== 'function') throw error;
      return (refused.getResponse?.() as { code?: string } | undefined)?.code ?? 'refused';
    }
  }

  /** The setting is in the Vulnerabilities tab of the IT settings: closed with the feed, nobody could turn it off, and he works when asked. */
  async checksReadings(mg: EntityManager, tenantId: string): Promise<boolean> {
    return Features.VULNERABILITY_FEED_ENABLED && (await readVulnerabilitySettings(mg, tenantId)).kad_checks_imports;
  }
}
