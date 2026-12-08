import type { QueryRunner } from 'typeorm';
import { CurrencyRateSet } from '../../currency/currency-rate-set.entity';
import { CurrencySettingsService } from '../../currency/currency-settings.service';
import { FxRateService } from '../../currency/fx-rate.service';
import { Tenant } from '../../tenants/tenant.entity';
import { PortfolioTimeCostsService } from '../portfolio-time-costs.service';
import { PortfolioCostsService } from '../portfolio-costs.service';
import { PortfolioProjectsService } from '../services';
import { PortfolioProjectsCrudService } from '../services/portfolio-projects-crud.service';
import { PortfolioCriteriaService } from '../portfolio-criteria.service';

/**
 * The costs service built without Nest (not a spec itself), on the runner's manager: the real effort
 * allocation, criteria and exchange rate reads, as the time costs spec builds them.
 */
export function costsService(runner: QueryRunner): PortfolioCostsService {
  const crud = new PortfolioProjectsCrudService(
    undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any,
    undefined as any,
  );
  const projects = new PortfolioProjectsService(
    undefined as any, crud, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any,
  );
  const time = new PortfolioTimeCostsService(projects, new PortfolioCriteriaService(undefined as any, undefined as any, undefined as any, undefined as any, undefined as any));
  const settings = new CurrencySettingsService(runner.manager.getRepository(Tenant), { log: async () => undefined } as any);
  return new PortfolioCostsService(time, new FxRateService(runner.manager.getRepository(CurrencyRateSet), settings));
}
