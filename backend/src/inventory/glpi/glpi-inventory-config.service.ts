import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AiAdapterConfig } from '../../ai/control-plane/providers/adapter-config.entity';
import { GLPI_ERROR_CODES, glpiBadRequest, type GlpiErrorCode } from '../../ai/glpi/glpi-errors';
import { writeAuditLog } from '../../audit/audit.service';
import { INVENTORY_RUN, isTenantRunning } from '../../common/tenant-run-lock';
import { sameSecretDestination } from '../../common/secret-destination';
import type { ReadingCounts } from '../inventory-reading.service';
import { placeKey, type SiteAnswer, type SiteMap } from '../server-places';

/** What a reading says besides its counts. `partial_account`: nothing is taken for gone. `apply_first`: GLPI is at a new address, and a person applies before the scheduled run does. */
export type GlpiReadingNotice = { code: 'partial_account' | 'hidden_software' | 'no_software' | 'no_computer' | 'apply_first'; count?: number };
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
type Metadata = {
  auto_sync?: boolean; sync_state?: GlpiReading;
  /** When a reading last came to its end (`glpi-hold.ts`). */
  last_success_at?: string;
  /** The address the rows of this inventory come from. Absent: none, or more than one. */
  read_from?: string;
  /** That address is new, and nobody has applied what it says. */
  apply_first?: boolean;
  /** The site of each place, as a person said it (`server-places.ts`). */
  site_map?: SiteMap;
};

/**
 * Whether the inventory of GLPI is read. The connection is the one of the tickets (`ai_settings`): its
 * address and its tokens are set there and nowhere else. This choice has a row of its own beside the
 * other inventory (`ai_adapter_configs`), without an address or a secret.
 */
@Injectable()
export class GlpiInventoryConfigService {
  async view(mg: EntityManager, tenantId: string): Promise<GlpiInventoryView> {
    let row = await this.row(mg, tenantId);
    const address = await this.address(mg, tenantId);
    const lastOf = (): GlpiReading => ({ ...NEVER, ...metadataOf(row).sync_state });
    let last = lastOf();
    if (last.status === 'running' && !(await isTenantRunning(mg, INVENTORY_RUN, tenantId))) {
      // It was cut, or it has just ended: a reading writes its state, then gives the lock back.
      const { started_at } = last;
      row = await this.row(mg, tenantId);
      last = lastOf();
      if (last.status === 'running' && last.started_at === started_at) last = { ...last, status: 'failure', error_code: 'glpi_inventory_interrupted' };
    }
    const metadata = metadataOf(row);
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

  /** Keeps the site of a place, or forgets it. By its name: a place answers the same at another address. */
  async savePlace(mg: EntityManager, tenantId: string, place: string, answer: SiteAnswer | null, userId: string | null): Promise<void> {
    const row = await this.row(mg, tenantId, true);
    if (!row) throw glpiBadRequest('glpi_inventory_off', 'The inventory of GLPI is not read. Turn it on in the integration settings.');
    const before = metadataOf(row).site_map ?? {};
    const others = Object.entries(before).filter(([known]) => placeKey(known) !== placeKey(place));
    const after: SiteMap = Object.fromEntries([...others, ...(answer ? [[place, 'location_id' in answer ? answer.location_id : answer.new_location] as const] : [])]);
    // A site to create has no record to name yet: its name says it.
    const said = (map: SiteMap) => ({ ...KEYS, glpi_site_map: Object.fromEntries(Object.entries(map).map(([key, site]) => [key, typeof site === 'string' ? site : site.name])) });
    if (JSON.stringify(said(before)) === JSON.stringify(said(after)) && JSON.stringify(before) === JSON.stringify(after)) return;
    await this.keep(mg, tenantId, () => ({ site_map: after }));
    await writeAuditLog(mg, { table: 'ai_adapter_configs', recordId: row.id, action: 'update', before: said(before), after: said(after), userId });
  }

  /** Keeps the state of a reading. */
  async writeReading(mg: EntityManager, tenantId: string, reading: GlpiReading): Promise<void> {
    await this.keep(mg, tenantId, () => ({ sync_state: reading }));
  }

  /** A reading came to its end. `readFrom`: the GLPI a person has just read, which the scheduled run may read from now on. */
  async readToItsEnd(mg: EntityManager, tenantId: string, readFrom: string | null): Promise<void> {
    await this.keep(mg, tenantId, () => ({ last_success_at: new Date().toISOString(), ...(readFrom ? { read_from: readFrom } : {}) }));
  }

  /** Whether the rows of this inventory come from another address: a number then names another machine. */
  async moved(mg: EntityManager, tenantId: string, address: string): Promise<boolean> {
    return !sameSecretDestination(metadataOf(await this.row(mg, tenantId)).read_from ?? null, address);
  }

  /** The rows are about to come from another address: until a person has read it whole they come from none, and a person applies first. */
  async leaveAddress(mg: EntityManager, tenantId: string): Promise<void> {
    await this.keep(mg, tenantId, ({ read_from, apply_first }) => ({ read_from: undefined, apply_first: apply_first || !!read_from || undefined }));
  }

  /** Whether the scheduled run may apply now: still asked for, on the address a person read. `first`: once a person has applied. */
  async mayApply(mg: EntityManager, tenantId: string): Promise<{ allowed: boolean; first: boolean }> {
    const { enabled, auto_sync, read_once } = await this.view(mg, tenantId);
    return { allowed: enabled && auto_sync && read_once, first: metadataOf(await this.row(mg, tenantId)).apply_first === true };
  }

  private async keep(mg: EntityManager, tenantId: string, change: (metadata: Metadata) => Metadata): Promise<void> {
    const row = await this.row(mg, tenantId, true);
    if (!row) return;
    const metadata = metadataOf(row);
    await mg.getRepository(AiAdapterConfig).update({ id: row.id, tenant_id: tenantId }, { metadata_json: { ...metadata, ...change(metadata) } as any, updated_at: new Date() });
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
