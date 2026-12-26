import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Features } from '../config/features';
import { readVulnerabilitySettings } from '../vulnerabilities/vulnerability-settings.service';
import type { InventoryOpts } from './inventory.types';

/** `ai_runs.invocation_channel` of Kad's passes on an inventory. */
export const KAD_INVENTORY_CHANNEL = 'inventory';

/** Why the last pass ended before the end of the list: the model did not answer, the included messages of the month or the limit of the day are used up, or it was cut. */
export const KAD_PROBLEMS = ['model', 'quota', 'budget', 'stopped'] as const;
export type KadProblem = (typeof KAD_PROBLEMS)[number];

export type InventoryKadState = {
  /** `unavailable`: no assistant for this person. `off`: he works when asked. `idle`: he looks at every reading. */
  state: 'unavailable' | 'off' | 'idle' | 'running';
  /** The questions he has not looked at yet. */
  remaining: number;
  problem: KadProblem | null;
};

/** Who does the work: the assistant (`ai/inventory/`), which imports this module. */
export interface InventoryKadWorker {
  /** Refuses with the assistant's own reason: off, not set up, subscription frozen, a right missing. */
  assertAvailable(opts: InventoryOpts): Promise<void>;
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
    if (!await this.available(opts)) return { state: 'unavailable', remaining: 0, problem: null };
    const { manager: mg, tenantId } = opts;
    const [last]: Array<{ status: string; problem: string | null }> = await mg.query(
      `SELECT status, output_summary->>'problem' AS problem FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2
        ORDER BY status IN ('queued', 'running') DESC, created_at DESC LIMIT 1`, [tenantId, KAD_INVENTORY_CHANNEL],
    );
    const running = last?.status === 'queued' || last?.status === 'running';
    const left = await remaining();
    return {
      state: running ? 'running' : await this.checksReadings(mg, tenantId) ? 'idle' : 'off',
      remaining: left,
      problem: !running && left > 0 ? KAD_PROBLEMS.find((problem) => problem === last?.problem) ?? null : null,
    };
  }

  /** At the end of a reading, whatever the source, when the workspace leaves the setting on. */
  async afterReading(opts: InventoryOpts): Promise<void> {
    const { manager: mg, tenantId } = opts;
    if (!await this.checksReadings(mg, tenantId) || !await this.available(opts)) return;
    // A reading that asks nothing new leaves no pass behind it.
    const [{ asks }]: Array<{ asks: boolean }> = await mg.query(
      `SELECT EXISTS (SELECT 1 FROM inventory_software WHERE tenant_id = $1 AND state = 'to_decide' AND decided_at IS NULL AND decision_note IS NULL AND NOT for_person)
           OR EXISTS (SELECT 1 FROM asset_external_links WHERE tenant_id = $1 AND observed IS NOT NULL AND state = 'ambiguous' AND cardinality(candidate_asset_ids) > 0
                         AND proposal->>'by' = 'rule' AND NOT proposal ?| ARRAY['action', 'note', 'for_person']) AS asks`, [tenantId],
    );
    if (asks) await this.queue(opts);
  }

  /** On demand. False when nothing waits for him; refused when the person has no assistant. */
  async run(opts: InventoryOpts, remaining: () => Promise<number>): Promise<boolean> {
    if (!this.worker) return false;
    await this.worker.assertAvailable(opts);
    if (await remaining() === 0) return false;
    await this.queue(opts);
    return true;
  }

  private async queue({ manager: mg, tenantId, userId = null }: InventoryOpts): Promise<void> {
    // One that waits for the same person reads the list when it starts: it covers this one too.
    await mg.query(
      `INSERT INTO ai_runs (tenant_id, user_id, invocation_channel, trigger_kind, status, created_at)
       SELECT $1, $2::uuid, $3, $4, 'queued', clock_timestamp()
        WHERE NOT EXISTS (SELECT 1 FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $3 AND status = 'queued' AND user_id IS NOT DISTINCT FROM $2::uuid)`,
      [tenantId, userId, KAD_INVENTORY_CHANNEL, userId ? 'human_user' : 'scheduled_trigger'],
    );
    const [{ txid }]: Array<{ txid: string }> = await mg.query(`SELECT txid_current()::text AS txid`);
    this.worker!.wake(tenantId, txid);
  }

  private async available(opts: InventoryOpts): Promise<boolean> {
    if (!this.worker) return false;
    try {
      await this.worker.assertAvailable(opts);
      return true;
    } catch (error) {
      // A refusal has a status; a failure of the database is no answer.
      if (typeof (error as { getStatus?: unknown })?.getStatus === 'function') return false;
      throw error;
    }
  }

  /** The setting is in the Vulnerabilities tab of the IT settings: closed with the feed, nobody could turn it off, and he works when asked. */
  private async checksReadings(mg: EntityManager, tenantId: string): Promise<boolean> {
    return Features.VULNERABILITY_FEED_ENABLED && (await readVulnerabilitySettings(mg, tenantId)).kad_checks_imports;
  }
}
