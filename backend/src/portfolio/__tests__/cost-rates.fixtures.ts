import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { createRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { seedPerson, type Person } from '../../audit/__tests__/record-history.fixtures';
import { AiPolicyService } from '../../ai/ai-policy.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { User } from '../../users/user.entity';
import { PortfolioCostRatesService } from '../portfolio-cost-rates.service';

/**
 * The daily rates' fixture: an organisation with two contract types and two contributors, persons
 * at each level of the costs right and without it, and a second organisation with its own type and
 * contributor. Committed (the specs read it in transactions of their own); the caller drops both
 * tenants (`dropRaceTenant`).
 */
export type CostRatesSeed = {
  tenantId: string;
  foreignTenantId: string;
  internal: string;
  external: string;
  /** Alice's contributor (type Internal) and Bob's (no rate of his own). */
  alice: { contributor: string; user: string };
  bob: { contributor: string; user: string };
  foreign: { type: string; contributor: string };
  persons: Record<'costsAdmin' | 'costsMember' | 'costsDetailed' | 'costsReader' | 'settingsReader' | 'organizationReader' | 'portfolioAdmin', Person>;
};

/** The rights of each person: the costs at each level beside the portfolio settings, and without them. */
export const PERSON_RIGHTS = {
  costsAdmin: { portfolio_costs: 'admin', portfolio_settings: 'reader' },
  costsMember: { portfolio_costs: 'member', portfolio_settings: 'reader' },
  costsDetailed: { portfolio_costs: 'contributor', portfolio_settings: 'reader' },
  costsReader: { portfolio_costs: 'reader', portfolio_settings: 'admin', portfolio_requests: 'reader' },
  settingsReader: { portfolio_settings: 'reader', portfolio_requests: 'reader', ai_chat: 'reader', ai_mcp: 'reader' },
  organizationReader: { organization: 'reader' },
  portfolioAdmin: {
    portfolio_requests: 'admin', portfolio_projects: 'admin', portfolio_planning: 'admin', portfolio_reports: 'admin',
    portfolio_settings: 'admin', tasks: 'admin', users: 'admin', organization: 'admin', ai_chat: 'member', ai_mcp: 'reader',
  },
} as const;

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return row.id as string;
}

async function seedContributor(runner: QueryRunner, tenantId: string, userId: string, itemNumber: number, typeId: string | null): Promise<string> {
  return one(
    runner,
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, employment_type_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [tenantId, userId, itemNumber, typeId],
  );
}

export async function seedCostRates(tag: string): Promise<CostRatesSeed> {
  const tenantId = await createRaceTenant(`${tag}-a`);
  const foreignTenantId = await createRaceTenant(`${tag}-b`);
  const foreign = await seed(foreignTenantId, async (runner) => {
    const person = await seedPerson(runner, foreignTenantId, { first: 'Far', last: 'Away' }, { portfolio_settings: 'reader' });
    const type = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, is_system) VALUES ($1, 'Internal', true) RETURNING id`, [foreignTenantId]);
    return { type, contributor: await seedContributor(runner, foreignTenantId, person.id, 1, type) };
  });
  return seed(tenantId, async (runner): Promise<CostRatesSeed> => {
    const persons = {} as CostRatesSeed['persons'];
    for (const [key, rights] of Object.entries(PERSON_RIGHTS) as Array<[keyof CostRatesSeed['persons'], Record<string, any>]>) {
      persons[key] = await seedPerson(runner, tenantId, { first: key, last: 'Person' }, rights);
    }
    const internal = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 0, true) RETURNING id`, [tenantId]);
    const external = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'External', 1, true) RETURNING id`, [tenantId]);
    const aliceUser = await seedPerson(runner, tenantId, { first: 'Alice', last: 'Martin' }, { tasks: 'reader' });
    const bobUser = await seedPerson(runner, tenantId, { first: 'Bob', last: 'Durand' }, { tasks: 'reader' });
    return {
      tenantId,
      foreignTenantId,
      internal,
      external,
      alice: { user: aliceUser.id, contributor: await seedContributor(runner, tenantId, aliceUser.id, 1, internal) },
      bob: { user: bobUser.id, contributor: await seedContributor(runner, tenantId, bobUser.id, 2, external) },
      foreign,
      persons,
    };
  });
}

/** Runs `fn` in a transaction of the tenant, rolled back. */
export async function inTenant<T>(tenantId: string, fn: (runner: QueryRunner) => Promise<T>): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    return await fn(runner);
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

/** The rates the confidentiality specs look for: a type's, and one person's own. */
export const INTERNAL_RATE = 612.34;
export const ALICE_RATE = 987.65;

/** Writes the two rates through the service, committed, as `userId`. */
export async function writeRates(seeded: CostRatesSeed, userId: string): Promise<void> {
  const service = new PortfolioCostRatesService();
  await seed(seeded.tenantId, async (runner) => {
    await service.setEmploymentTypeRate(seeded.tenantId, seeded.internal, { daily_rate: INTERNAL_RATE }, { manager: runner.manager, userId });
    await service.setContributorRate(seeded.tenantId, seeded.alice.contributor, { daily_rate: ALICE_RATE }, { manager: runner.manager, userId });
  });
}

/** The policy a settings page's history reads the person's rights with, from their roles in the database. */
export function settingsPolicy(): AiPolicyService {
  const users = {
    findById: (id: string, opts: { manager: EntityManager }) =>
      opts.manager.getRepository(User).findOne({ where: { id }, relations: ['role'] }),
  };
  const aiSettings = {
    find: async () => null,
    getProviderReadiness: async () => ({ errors: [] }),
    getProviderErrorsWithoutConfirmation: async () => [],
    isBuiltinConfirmationNeeded: async () => false,
  };
  return new AiPolicyService(users as any, new PermissionsService({} as any, {} as any), aiSettings as any, {} as any, {} as any, {} as any);
}
