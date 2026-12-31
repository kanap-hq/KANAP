import { ConflictException, HttpException, Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, type EntityManager } from 'typeorm';
import { GLPI_ERROR_CODES, glpiBadRequest, type GlpiErrorCode } from '../../ai/glpi/glpi-errors';
import { GlpiService, type GlpiConnection } from '../../ai/glpi/glpi.service';
import { trackBackgroundWork } from '../../common/background-work';
import { INVENTORY_RUN, takeTenantRunLock, type TenantRunLock } from '../../common/tenant-run-lock';
import { withTenantExecution } from '../../common/tenant-runner';
import { ANALYZE_AFTER_IMPORT_ROWS, analyzeTables } from '../../spend/budget-import-statistics';
import { HOSTS_PER_BATCH, InventoryReadingService, noReading, type ReadingCounts } from '../inventory-reading.service';
import { INVENTORY_TABLES } from '../inventory-statement';
import type { InventoryOpts } from '../inventory.types';
import { GlpiInventoryConfigService, type GlpiInventoryView, type GlpiReading, type GlpiReadingNotice } from './glpi-inventory-config.service';
import { readGlpiInventory, type GlpiTables } from './glpi-inventory.reader';

type Trigger = 'manual' | 'scheduled';
type Outcome = { counts: ReadingCounts; notices: GlpiReadingNotice[] };
/** What follows a reading, under the same lock: how many changes it wrote, or why it wrote none. */
export type AfterReading = () => Promise<{ applied: number; notice?: GlpiReadingNotice }>;

/**
 * Reads the inventory of GLPI into the lists every source fills. Everything is read from GLPI first,
 * without a database connection, then written by batches of machines, one short transaction each: a
 * reading that GLPI cuts, or that goes over what one may take (`GLPI_READING_LIMITS`), writes nothing.
 * Nothing is ever written in GLPI.
 */
@Injectable()
export class GlpiInventoryService {
  private readonly logger = new Logger(GlpiInventoryService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: GlpiInventoryConfigService,
    private readonly reading: InventoryReadingService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Starts a reading in the background: the page follows it by its state. */
  async start(mg: EntityManager, tenantId: string, userId: string | null): Promise<GlpiInventoryView> {
    const view = await this.config.view(mg, tenantId);
    if (!view.enabled) throw glpiBadRequest('glpi_inventory_off', 'The inventory of GLPI is not read. Turn it on in the integration settings.');
    const lock = await takeTenantRunLock(this.dataSource, INVENTORY_RUN, tenantId);
    if (!lock) throw new ConflictException({ statusCode: 409, code: 'glpi_inventory_running', message: 'An inventory is already being read. Wait for it to finish.' });
    const started = await this.begin(tenantId, 'manual', lock);
    void trackBackgroundWork(this.finish(tenantId, userId, started, lock)).catch((error) => this.logger.error(`GLPI inventory, tenant ${tenantId}: ${error?.message ?? error}`));
    return { ...view, last: started };
  }

  /** One reading from start to end; null when another run of the tenant holds the lock. `then` runs after the reading, under the same lock. */
  async run(tenantId: string, trigger: Trigger, then?: AfterReading): Promise<GlpiReading | null> {
    const lock = await takeTenantRunLock(this.dataSource, INVENTORY_RUN, tenantId);
    if (!lock) return null;
    return this.finish(tenantId, null, await this.begin(tenantId, trigger, lock), lock, then);
  }

  private async begin(tenantId: string, trigger: Trigger, lock: TenantRunLock): Promise<GlpiReading> {
    const started: GlpiReading = { status: 'running', trigger, started_at: new Date().toISOString(), finished_at: null, counts: null, applied: null, notices: [], error_code: null };
    try {
      await this.inTenant(tenantId, (mg) => this.config.writeReading(mg, tenantId, started));
      return started;
    } catch (error) {
      await lock.release();
      throw error;
    }
  }

  private async finish(tenantId: string, userId: string | null, started: GlpiReading, lock: TenantRunLock, then?: AfterReading): Promise<GlpiReading> {
    try {
      let ended: GlpiReading;
      try {
        const outcome = await this.read(tenantId, started.trigger, { userId, ...(userId ? {} : { audit: { source: 'system', sourceRef: 'glpi-inventory' } }) });
        const after = then && await then();
        ended = {
          ...started, status: 'success', counts: outcome.counts, notices: [...outcome.notices, ...(after?.notice ? [after.notice] : [])], applied: after?.applied ?? null, finished_at: new Date().toISOString(),
        };
      } catch (error) {
        ended = { ...started, status: 'failure', error_code: codeOf(error), finished_at: new Date().toISOString() };
        this.logger.warn(`The inventory of GLPI could not be read for tenant ${tenantId}: ${(error as Error)?.message ?? error}`);
      }
      await this.inTenant(tenantId, (mg) => this.config.writeReading(mg, tenantId, ended));
      return ended;
    } finally {
      await lock.release();
    }
  }

  private async read(tenantId: string, trigger: GlpiReading['trigger'], who: Pick<InventoryOpts, 'userId' | 'audit'>): Promise<Outcome> {
    // The connection belongs to the AI module, which itself reads the inventory: asked for when it is used.
    const glpi = this.moduleRef.get(GlpiService, { strict: false });
    const inTenant = <T>(work: (opts: InventoryOpts) => Promise<T>) => this.inTenant(tenantId, (manager) => work({ manager, tenantId, ...who }));
    // The settings alone are read with the database: GLPI is only asked once its connection is given back.
    const { connection, moved } = await withTenantExecution(this.dataSource, tenantId, async (mg): Promise<{ connection: GlpiConnection; moved: boolean }> => {
      const found = await glpi.connection(tenantId, mg);
      return { connection: found, moved: await this.config.moved(mg, tenantId, found.baseUrl) };
    }, { transaction: false });
    if (moved && trigger === 'scheduled') throw glpiBadRequest('glpi_inventory_interrupted', 'The address of GLPI changed: a person reads it first.');
    const session = await glpi.openReading(connection);
    let complete: boolean;
    let found: Awaited<ReturnType<typeof readGlpiInventory>>;
    try {
      const tables: GlpiTables = {
        read: (itemType, take, opts) => glpi.readTable(session, itemType, take, opts),
        optional: async (itemType, take) => {
          try { await glpi.readTable(session, itemType, take); } catch (error) { if (!['glpi_inventory_right_missing', 'glpi_inventory_unsupported'].includes(codeOf(error))) throw error; }
        },
      };
      complete = await glpi.seesAllComputers(session);
      found = await readGlpiInventory(tables, (hosts) => inTenant((opts) => this.reading.workstations('glpi', hosts, opts)));
    } finally {
      await glpi.killSession(session).catch(() => undefined);
    }

    const notices: GlpiReadingNotice[] = [];
    if (found.read.length === 0) notices.push({ code: 'no_computer' });
    if (!complete) notices.push({ code: 'partial_account' });
    if (found.hidden > 0) notices.push({ code: 'hidden_software', count: found.hidden });
    // Not one software where some were read before: an inventory turned off, not as many removals.
    if (found.read.length > 0 && found.installations === 0 && await inTenant((opts) => this.hasSoftware(opts))) {
      notices.push({ code: 'no_software' });
      for (const host of found.hosts) host.partial = true;
    }

    const counts = noReading();
    // An answer without a computer says nothing of the ones that were read, at this address or another.
    if (found.read.length > 0) counts.servers_missing = await inTenant(async (opts) => {
      const missing = await this.reading.follow('glpi', found.hosts, opts, { complete, read: found.read, moved });
      // After the lock of the inventory, here and below, as an application takes them.
      if (moved) await this.config.leaveAddress(opts.manager, tenantId);
      return missing;
    });
    for (let start = 0; start < found.hosts.length; start += HOSTS_PER_BATCH) {
      const batch = await inTenant((opts) => this.reading.readHosts('glpi', found.hosts.slice(start, start + HOSTS_PER_BATCH), opts));
      for (const key of Object.keys(counts) as Array<keyof ReadingCounts>) counts[key] += batch[key];
    }
    const total = await inTenant(async (opts) => {
      const ended = await this.reading.finish('glpi', opts, { complete, read: found.read, counts });
      await this.config.readToItsEnd(opts.manager, tenantId, trigger === 'manual' && found.read.length > 0 ? connection.baseUrl : null);
      return ended;
    });
    if (total.added + total.updated + total.missing >= ANALYZE_AFTER_IMPORT_ROWS) await analyzeTables(this.dataSource, INVENTORY_TABLES);
    return { counts: total, notices };
  }

  private async hasSoftware({ manager, tenantId }: InventoryOpts): Promise<boolean> {
    const [{ found }] = await manager.query(
      `SELECT EXISTS (SELECT 1 FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.source = 'glpi'
         WHERE i.tenant_id = $1 AND i.missing_since IS NULL) AS found`,
      [tenantId],
    );
    return found;
  }

  private inTenant<T>(tenantId: string, work: (mg: EntityManager) => Promise<T>): Promise<T> {
    return withTenantExecution(this.dataSource, tenantId, work);
  }
}

/** The code of a failure the interface has a sentence for. */
function codeOf(error: unknown): GlpiErrorCode {
  const code = error instanceof HttpException ? (error.getResponse() as { code?: unknown } | string) : null;
  const found = code && typeof code === 'object' ? String(code.code ?? '') : '';
  return (GLPI_ERROR_CODES as readonly string[]).includes(found) ? found as GlpiErrorCode : 'glpi_inventory_failed';
}
