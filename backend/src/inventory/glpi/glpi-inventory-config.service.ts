import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AiAdapterConfig } from '../../ai/control-plane/providers/adapter-config.entity';
import { GLPI_ERROR_CODES, glpiBadRequest, type GlpiErrorCode } from '../../ai/glpi/glpi-errors';
import { writeAuditLog } from '../../audit/audit.service';
import { INVENTORY_RUN, isTenantRunning } from '../../common/tenant-run-lock';
import { sameSecretDestination } from '../../common/secret-destination';
import type { ReadingCounts } from '../inventory-reading.service';

/** What a reading says besides its counts. `partial_account`: nothing is taken for gone. */
export type GlpiReadingNotice = { code: 'partial_account' | 'hidden_software' | 'no_software' | 'no_computer'; count?: number };
export type GlpiReading = {
  status: 'never' | 'running' | 'success' | 'failure';
  trigger: 'manual' | 'scheduled' | null;
  started_at: string | null;
  finished_at: string | null;
  counts: ReadingCounts | null;
  /** What the scheduled run applied, of what was already decided. */
  applied: number | null;
  notices: GlpiReadingNotice[];
  error_code: GlpiErrorCode | null;
};
export type GlpiInventoryView = {
  /** GLPI has its address and its token, whatever its tickets are used for. */
  connected: boolean;
  /** The inventory is read: off until somebody asks for it. */
  enabled: boolean;
  auto_sync: boolean;
  /** A person has read this GLPI once: the scheduled run waits for it. */
  read_once: boolean;
  last: GlpiReading;
};

const NEVER: GlpiReading = { status: 'never', trigger: null, started_at: null, finished_at: null, counts: null, applied: null, notices: [], error_code: null };
const KEYS = { provider_kind: 'inventory', provider_key: 'glpi' } as const;
type Metadata = { auto_sync?: boolean; sync_state?: GlpiReading; read_from?: string };

/**
 * Whether the inventory of GLPI is read. The connection is the one of the tickets (`ai_settings`): its
 * address and its tokens are set there and nowhere else. This choice has a row of its own beside the
 * other inventory (`ai_adapter_configs`), without an address or a secret.
 */
@Injectable()
export class GlpiInventoryConfigService {
  async view(mg: EntityManager, tenantId: string): Promise<GlpiInventoryView> {
    const [row, address] = [await this.row(mg, tenantId), await this.address(mg, tenantId)];
    const metadata = metadataOf(row);
    let last = { ...NEVER, ...metadata.sync_state };
    if (last.status === 'running' && !(await isTenantRunning(mg, INVENTORY_RUN, tenantId))) last = { ...last, status: 'failure', error_code: 'glpi_inventory_interrupted' };
    if (last.error_code && !GLPI_ERROR_CODES.includes(last.error_code)) last.error_code = 'glpi_inventory_failed';
    return {
      connected: !!address,
      enabled: !!address && row?.enabled === true,
      auto_sync: metadata.auto_sync === true,
      read_once: !!address && sameSecretDestination(metadata.read_from ?? null, address),
      last,
    };
  }

  async save(mg: EntityManager, tenantId: string, input: Record<string, unknown> | undefined, userId: string | null): Promise<GlpiInventoryView> {
    const existing = await this.row(mg, tenantId, true);
    const metadata = metadataOf(existing);
    const enabled = typeof input?.enabled === 'boolean' ? input.enabled : existing?.enabled === true;
    const autoSync = typeof input?.auto_sync === 'boolean' ? input.auto_sync : metadata.auto_sync === true;
    if (enabled && input?.enabled === true && !(await this.address(mg, tenantId))) throw glpiBadRequest('glpi_url_missing', 'Connect GLPI first.');
    // Named after GLPI: the history of the page shows the changes of its three connections together.
    const said = (on: boolean, auto: boolean) => ({ ...KEYS, glpi_inventory_enabled: on, glpi_inventory_auto_sync: auto });
    if (!existing || existing.enabled !== enabled || (metadata.auto_sync === true) !== autoSync) {
      const repo = mg.getRepository(AiAdapterConfig);
      const saved = await repo.save(repo.create({
        ...(existing ?? { ...KEYS, tenant_id: tenantId, implementation: 'glpi', environment: 'production', live_test_safety: 'mock_only', created_at: new Date() }),
        enabled, metadata_json: { ...metadata, auto_sync: autoSync }, updated_at: new Date(),
      }));
      await writeAuditLog(mg, { table: 'ai_adapter_configs', recordId: saved.id, action: existing ? 'update' : 'create', before: existing ? said(existing.enabled, metadata.auto_sync === true) : null, after: said(enabled, autoSync), userId });
    }
    return this.view(mg, tenantId);
  }

  /** Keeps the state of a reading. `readFrom`: the GLPI a person has just read, which the scheduled run may read from now on. */
  async writeReading(mg: EntityManager, tenantId: string, reading: GlpiReading, readFrom?: string): Promise<void> {
    const row = await this.row(mg, tenantId, true);
    if (!row) return;
    await mg.getRepository(AiAdapterConfig).update({ id: row.id, tenant_id: tenantId }, {
      metadata_json: { ...metadataOf(row), sync_state: reading, ...(readFrom ? { read_from: readFrom } : {}) } as any, updated_at: new Date(),
    });
  }

  private row(mg: EntityManager, tenantId: string, forUpdate = false): Promise<AiAdapterConfig | null> {
    return mg.getRepository(AiAdapterConfig).findOne({ where: { tenant_id: tenantId, ...KEYS }, ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
  }

  private async address(mg: EntityManager, tenantId: string): Promise<string | null> {
    const [settings] = await mg.query('SELECT glpi_url FROM ai_settings WHERE tenant_id = $1 AND glpi_user_token_encrypted IS NOT NULL', [tenantId]);
    return settings?.glpi_url?.trim() || null;
  }
}

const metadataOf = (row: AiAdapterConfig | null): Metadata => (row?.metadata_json ?? {}) as Metadata;
