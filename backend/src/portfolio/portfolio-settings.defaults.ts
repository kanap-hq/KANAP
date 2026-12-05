import { EntityManager } from 'typeorm';
import { PortfolioSettings } from './portfolio-settings.entity';

/**
 * The portfolio settings of the tenant, written with their default values on the first read.
 * Reads sent together (the settings page) may all find none: the insert of one waits for the
 * other's transaction and then does nothing, and the row read back is the one that won.
 */
export async function ensurePortfolioSettings(mg: EntityManager, tenantId: string): Promise<PortfolioSettings> {
  const repo = mg.getRepository(PortfolioSettings);
  const settings = await repo.findOne({ where: { tenant_id: tenantId } });
  if (settings) return settings;
  await mg.query(
    `INSERT INTO portfolio_settings (tenant_id, mandatory_bypass_enabled)
     VALUES ($1, false)
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId],
  );
  return repo.findOneOrFail({ where: { tenant_id: tenantId } });
}
