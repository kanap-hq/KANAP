import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { writeAuditLog } from '../audit/audit.service';
import { readReportingCurrency } from '../currency/currency-settings.service';

/** The largest daily rate numeric(12,2) holds. */
export const MAX_DAILY_RATE = 9_999_999_999.99;

export type EmploymentTypeRate = { employment_type_id: string; daily_rate: number };
export type ContributorRate = { contributor_id: string; user_id: string; daily_rate: number | null };

export type CostRates = {
  /** The reporting currency: every rate is an amount in it, never converted. */
  currency: string;
  employment_types: EmploymentTypeRate[];
  /** The contributors with a rate of their own; any other takes the rate of their contract type. */
  contributors: Array<{ contributor_id: string; user_id: string; daily_rate: number }>;
};

/**
 * 400 `COST_RATE_INVALID`: a daily rate is a number from 0 to the largest the column holds, with
 * two decimals at most. Zero is a rate (the days are left unvalued); clearing a person's rate is
 * its own route.
 */
function invalidRate(): BadRequestException {
  return new BadRequestException({
    code: 'COST_RATE_INVALID',
    message: 'A daily rate is an amount of 0 or more, with two decimals at most.',
  });
}

/** The rate a body gives, as the text numeric(12,2) stores; refused when it is not a valid rate. */
export function parseDailyRate(body: unknown): string {
  const value = (body as { daily_rate?: unknown } | null)?.daily_rate;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_DAILY_RATE) throw invalidRate();
  const cents = Math.round(value * 100);
  if (Math.abs(cents / 100 - value) > 1e-9) throw invalidRate();
  // A positive amount never becomes 0, which would mean "not valued".
  if (value > 0 && cents === 0) throw invalidRate();
  return (cents / 100).toFixed(2);
}

const toNumber = (value: string | number): number => Number(value);

/**
 * The daily rates of the portfolio costs: one per contract type, and the persons' own rates (D1:
 * empty = the person takes their type's rate, zero = their days are not valued). Every read and
 * write names the tenant and runs on the request's manager. Each write locks its target (the
 * contract type or the contributor) first, so two writers on one target follow each other and
 * the audit row holds the value really replaced; a write that changes nothing writes no row.
 *
 * Audit rows: label `portfolio_cost_rates`, `record_id` the contract type or the contributor
 * (the contributor's page reads them by `record_id`). The payload holds the target and the rate
 * only: a type's row carries `employment_type_id`, a person's row never does (the contract types
 * page shows the rows that carry it).
 */
@Injectable()
export class PortfolioCostRatesService {
  async list(tenantId: string, manager: EntityManager): Promise<CostRates> {
    const types: Array<{ employment_type_id: string; daily_rate: string }> = await manager.query(
      `SELECT r.employment_type_id::text AS employment_type_id, r.daily_rate
         FROM portfolio_cost_rates r
         JOIN portfolio_employment_types et ON et.id = r.employment_type_id AND et.tenant_id = r.tenant_id
        WHERE r.tenant_id = $1 AND r.employment_type_id IS NOT NULL
        ORDER BY et.display_order ASC, et.name ASC`,
      [tenantId],
    );
    const people: Array<{ contributor_id: string; user_id: string; daily_rate: string }> = await manager.query(
      `SELECT tmc.id::text AS contributor_id, r.user_id::text AS user_id, r.daily_rate
         FROM portfolio_cost_rates r
         JOIN portfolio_team_member_configs tmc ON tmc.user_id = r.user_id AND tmc.tenant_id = r.tenant_id
        WHERE r.tenant_id = $1 AND r.user_id IS NOT NULL
        ORDER BY tmc.item_number ASC`,
      [tenantId],
    );
    return {
      currency: await readReportingCurrency(manager, tenantId),
      employment_types: types.map((row) => ({ employment_type_id: row.employment_type_id, daily_rate: toNumber(row.daily_rate) })),
      contributors: people.map((row) => ({ contributor_id: row.contributor_id, user_id: row.user_id, daily_rate: toNumber(row.daily_rate) })),
    };
  }

  /** Sets the daily rate of a contract type of the tenant (404 for any other id). */
  async setEmploymentTypeRate(
    tenantId: string,
    employmentTypeId: string,
    body: unknown,
    opts: { manager: EntityManager; userId: string | null },
  ): Promise<EmploymentTypeRate> {
    const rate = parseDailyRate(body);
    const { manager } = opts;
    const [type] = await manager.query(
      `SELECT id::text AS id FROM portfolio_employment_types WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
      [tenantId, uuidOrNull(employmentTypeId)],
    );
    if (!type) throw new NotFoundException('Contract type not found');
    const [before] = await manager.query(
      `SELECT daily_rate FROM portfolio_cost_rates WHERE tenant_id = $1 AND employment_type_id = $2`,
      [tenantId, type.id],
    );
    const result = { employment_type_id: type.id, daily_rate: toNumber(rate) };
    if (before && toNumber(before.daily_rate) === result.daily_rate) return result;
    await manager.query(
      `INSERT INTO portfolio_cost_rates (tenant_id, employment_type_id, daily_rate)
       VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, employment_type_id)
       DO UPDATE SET daily_rate = EXCLUDED.daily_rate, updated_at = now()`,
      [tenantId, type.id, rate],
    );
    await writeAuditLog(manager, {
      table: 'portfolio_cost_rates',
      recordId: type.id,
      action: before ? 'update' : 'create',
      before: before ? { employment_type_id: type.id, daily_rate: toNumber(before.daily_rate) } : null,
      after: result,
      userId: opts.userId,
    });
    return result;
  }

  /** Clears the daily rate of a contract type of the tenant (404 for any other id). */
  async clearEmploymentTypeRate(
    tenantId: string,
    employmentTypeId: string,
    opts: { manager: EntityManager; userId: string | null },
  ): Promise<{ employment_type_id: string; daily_rate: null }> {
    const { manager } = opts;
    const [type] = await manager.query(
      `SELECT id::text AS id FROM portfolio_employment_types WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
      [tenantId, uuidOrNull(employmentTypeId)],
    );
    if (!type) throw new NotFoundException('Contract type not found');
    await deleteEmploymentTypeRate(manager, tenantId, type.id, opts.userId);
    return { employment_type_id: type.id, daily_rate: null };
  }

  /** Sets the daily rate of a contributor of the tenant (404 for any other id): it replaces their type's. */
  async setContributorRate(
    tenantId: string,
    contributorId: string,
    body: unknown,
    opts: { manager: EntityManager; userId: string | null },
  ): Promise<ContributorRate> {
    const rate = parseDailyRate(body);
    const { manager } = opts;
    const contributor = await lockContributor(manager, tenantId, contributorId);
    const before = await personRate(manager, tenantId, contributor.user_id);
    const result = { contributor_id: contributor.id, user_id: contributor.user_id, daily_rate: toNumber(rate) };
    if (before != null && before === result.daily_rate) return result;
    await manager.query(
      `INSERT INTO portfolio_cost_rates (tenant_id, user_id, daily_rate)
       VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, user_id)
       DO UPDATE SET daily_rate = EXCLUDED.daily_rate, updated_at = now()`,
      [tenantId, contributor.user_id, rate],
    );
    await writeAuditLog(manager, {
      table: 'portfolio_cost_rates',
      recordId: contributor.id,
      action: before != null ? 'update' : 'create',
      before: before != null ? { user_id: contributor.user_id, daily_rate: before } : null,
      after: { user_id: contributor.user_id, daily_rate: result.daily_rate },
      userId: opts.userId,
    });
    return result;
  }

  /** Clears the rate of a contributor of the tenant: they take their contract type's rate again. */
  async clearContributorRate(
    tenantId: string,
    contributorId: string,
    opts: { manager: EntityManager; userId: string | null },
  ): Promise<ContributorRate> {
    const { manager } = opts;
    const contributor = await lockContributor(manager, tenantId, contributorId);
    await deletePersonRate(manager, tenantId, contributor, opts.userId);
    return { contributor_id: contributor.id, user_id: contributor.user_id, daily_rate: null };
  }
}

/**
 * Deletes the rate of a contributor's person, with its audit row, when there is one. Called by the
 * clear route and by the delete of the contributor (`team-member-config.service.ts`): a rate is
 * a value of the contributor's card, and never outlives it.
 */
export async function deletePersonRate(
  manager: EntityManager,
  tenantId: string,
  contributor: { id: string; user_id: string },
  userId: string | null,
): Promise<void> {
  const deleted: Array<{ daily_rate: string }> = await manager.query(
    // A DELETE answers [rows, count] through query(): the CTE answers the rows.
    `WITH gone AS (DELETE FROM portfolio_cost_rates WHERE tenant_id = $1 AND user_id = $2 RETURNING daily_rate)
     SELECT daily_rate FROM gone`,
    [tenantId, contributor.user_id],
  );
  if (deleted.length === 0) return;
  await writeAuditLog(manager, {
    table: 'portfolio_cost_rates',
    recordId: contributor.id,
    action: 'delete',
    before: { user_id: contributor.user_id, daily_rate: toNumber(deleted[0].daily_rate) },
    after: null,
    userId,
  });
}

/** Deletes the rate of a contract type, with its audit row, when there is one: called by the type's delete. */
export async function deleteEmploymentTypeRate(manager: EntityManager, tenantId: string, employmentTypeId: string, userId: string | null): Promise<void> {
  const deleted: Array<{ daily_rate: string }> = await manager.query(
    `WITH gone AS (DELETE FROM portfolio_cost_rates WHERE tenant_id = $1 AND employment_type_id = $2 RETURNING daily_rate)
     SELECT daily_rate FROM gone`,
    [tenantId, employmentTypeId],
  );
  if (deleted.length === 0) return;
  await writeAuditLog(manager, {
    table: 'portfolio_cost_rates',
    recordId: employmentTypeId,
    action: 'delete',
    before: { employment_type_id: employmentTypeId, daily_rate: toNumber(deleted[0].daily_rate) },
    after: null,
    userId,
  });
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An id that is not a uuid finds nothing (a 404), never a database error. */
function uuidOrNull(id: string): string | null {
  return UUID_PATTERN.test(String(id ?? '')) ? String(id) : null;
}

async function lockContributor(manager: EntityManager, tenantId: string, contributorId: string): Promise<{ id: string; user_id: string }> {
  const [row] = await manager.query(
    `SELECT id::text AS id, user_id::text AS user_id FROM portfolio_team_member_configs
      WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
    [tenantId, uuidOrNull(contributorId)],
  );
  if (!row) throw new NotFoundException('Contributor not found');
  return row;
}

async function personRate(manager: EntityManager, tenantId: string, userId: string): Promise<number | null> {
  const [row] = await manager.query(
    `SELECT daily_rate FROM portfolio_cost_rates WHERE tenant_id = $1 AND user_id = $2`,
    [tenantId, userId],
  );
  return row ? toNumber(row.daily_rate) : null;
}
