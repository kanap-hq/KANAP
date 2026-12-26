import { Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { ScheduledTasksService } from '../../admin/scheduled-tasks/scheduled-tasks.service';
import { StripeConfigService } from '../../billing/stripe/stripe.config';
import { evaluateSubscriptionAccess } from '../../billing/subscription-freeze.util';
import { Subscription } from '../../billing/subscription.entity';
import { withTenantExecution } from '../../common/tenant-runner';
import { applicationRights } from '../inventory-applications';
import { InventoryApplyService } from '../inventory-apply.service';
import { GlpiInventoryConfigService } from './glpi-inventory-config.service';
import { personAppliedGlpi } from './glpi-hold';
import { GlpiInventoryService, type AfterReading } from './glpi-inventory.service';

export const GLPI_INVENTORY_READ_TASK_NAME = 'glpi-inventory-read';
const AUDIT = { source: 'system', sourceRef: 'glpi-inventory' };

/**
 * Reads GLPI for the tenants that asked for it, and applies what a person has already decided: their
 * servers and the software written once. What is new waits in the inventory import, and so does everything
 * when GLPI is at a new address, until a person has applied. It holds the lock of the inventories
 * (`INVENTORY_RUN`) from the reading to the end of the application: Netbox comes after.
 */
@Injectable()
export class GlpiScheduledReadService implements OnModuleInit {
  private readonly logger = new Logger(GlpiScheduledReadService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly scheduledTasks: ScheduledTasksService,
    private readonly config: GlpiInventoryConfigService,
    private readonly glpi: GlpiInventoryService,
    private readonly applying: InventoryApplyService,
    @Optional() private readonly stripeConfig?: StripeConfigService,
  ) {}

  onModuleInit() {
    this.scheduledTasks.register({
      name: GLPI_INVENTORY_READ_TASK_NAME,
      description: 'Reads the software inventory of the connected GLPI and updates the servers already decided',
      // Between two hourly runs of Netbox. The agents of GLPI report once a day.
      defaultCron: '30 */6 * * *',
      handler: () => this.run(),
    });
  }

  async run(): Promise<{ tenantsProcessed: number; tenantsSkipped: number; errors: string[] }> {
    const summary = { tenantsProcessed: 0, tenantsSkipped: 0, errors: [] as string[] };
    const tenants: Array<{ id: string }> = await this.dataSource.query('SELECT id FROM tenants ORDER BY id ASC');
    for (const { id: tenantId } of tenants) {
      try {
        const wanted = await withTenantExecution(this.dataSource, tenantId, (mg) => this.wanted(mg, tenantId), { transaction: false });
        const reading = wanted ? await this.glpi.run(tenantId, 'scheduled', () => this.applyDecided(tenantId)) : null;
        if (!reading) summary.tenantsSkipped += 1;
        else summary.tenantsProcessed += 1;
        if (reading?.error_code) summary.errors.push(`Tenant ${tenantId}: ${reading.error_code}`);
      } catch (error) {
        summary.errors.push(`Tenant ${tenantId}: ${(error as Error)?.message ?? error}`);
      }
    }
    this.logger.log(`[${GLPI_INVENTORY_READ_TASK_NAME}] Done: ${summary.tenantsProcessed} tenants read, ${summary.tenantsSkipped} skipped`);
    return summary;
  }

  /** Asked for, on a GLPI a person has read once, and not for a frozen tenant (no-op on-premise). */
  private async wanted(mg: EntityManager, tenantId: string): Promise<boolean> {
    const { enabled, auto_sync, read_once } = await this.config.view(mg, tenantId);
    if (!enabled || !auto_sync || !read_once) return false;
    if (!this.stripeConfig?.isConfigured()) return true;
    const subscription = await mg.getRepository(Subscription).findOne({ where: { tenant_id: tenantId }, order: { created_at: 'DESC' } });
    return evaluateSubscriptionAccess(subscription, Date.now(), true).allowed;
  }

  /** How many records and links it wrote. The switch is read again: a reading takes long enough for somebody to turn it off. */
  private applyDecided(tenantId: string): ReturnType<AfterReading> {
    return withTenantExecution(this.dataSource, tenantId, async (manager) => {
      const { allowed, first } = await this.config.mayApply(manager, tenantId);
      if (!allowed) return { applied: 0 };
      const [scope, opts, rights] = [{ source: 'glpi', decided: true } as const, { manager, tenantId, userId: null, audit: AUDIT }, applicationRights(manager, tenantId, {}, true)];
      if (first) {
        if (await this.applying.hasWork(scope, opts, rights)) return { applied: 0, notice: { code: 'apply_first' } };
        await personAppliedGlpi(manager, tenantId);
        return { applied: 0 };
      }
      const report = await this.applying.apply(scope, opts, rights);
      return { applied: report.id ? report.links.created + report.links.updated + report.operating_systems.written + report.completed.servers + report.applications.assigned : 0 };
    });
  }
}
