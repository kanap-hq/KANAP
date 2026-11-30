import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// The supplier, owner and data residency check-box filters of the application list, through the
// routes, for an administrator and for a Business Contributor (who reads the applications they
// own). The values route offers the values of the rows the person sees, no more, no less; an
// empty set, one value and two values never error.

process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'application-list-scoped-set-filters-spec';

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

/** Values compared as a set, the blank written `(blank)`. */
function asSet(values: Array<unknown>): string[] {
  return values.map((value) => (value == null ? '(blank)' : String(value))).sort();
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for application-list-scoped-set-filters.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { ApplicationsController } = require('../applications.controller');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const applications = app.get(ApplicationsController);
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    const slug = `app-set-${tenantId.slice(0, 8)}`;
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, slug, slug],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const role = (name: string) => insertId(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2)`, [tenantId, name]);
    const contributorRole = await role('Business Contributor');
    const adminRole = await role('Administrator');
    const user = (first: string, last: string, roleId: string) => insertId(runner,
      `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, $4, $5, 'enabled')`,
      [tenantId, `${first.toLowerCase()}-${tenantId.slice(0, 8)}@example.test`, first, last, roleId]);
    const bea = await user('Bea', 'Contributor', contributorRole);
    const ivan = await user('Ivan', 'Itowner', contributorRole);
    const zed = await user('Zed', 'Other', contributorRole);
    const adminId = await user('Ada', 'Admin', adminRole);
    const supplierOne = await insertId(runner, `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Supplier One')`, [tenantId]);
    const supplierTwo = await insertId(runner, `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Supplier Two')`, [tenantId]);
    const application = async (name: string, supplierId: string | null, owners: Array<[string, 'business' | 'it']>, residency: string[]) => {
      const id = await insertId(runner,
        `INSERT INTO applications (tenant_id, name, supplier_id, lifecycle) VALUES ($1, $2, $3, 'active')`, [tenantId, name, supplierId]);
      for (const [userId, type] of owners) {
        await runner.query(`INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, $4)`,
          [tenantId, id, userId, type]);
      }
      for (const iso of residency) {
        await runner.query(`INSERT INTO application_data_residency (tenant_id, application_id, country_iso) VALUES ($1, $2, $3)`,
          [tenantId, id, iso]);
      }
      return id;
    };
    // Bea owns A (business) and C (IT); B is someone else's.
    const a = await application('Alpha', supplierOne, [[bea, 'business'], [ivan, 'it']], ['FR']);
    const b = await application('Beta', supplierTwo, [[zed, 'business'], [zed, 'it']], ['DE']);
    const c = await application('Gamma', null, [[bea, 'it']], []);

    const ctxOf = (userId: string, isAdmin: boolean) => ({
      tenantId, userId, userRoles: [], isAdmin,
      permissions: isAdmin ? undefined : { applications: 'reader', users: 'reader' },
      manager: runner.manager, queryRunner: runner,
    });
    const people = [
      { who: 'administrator', ctx: ctxOf(adminId, true), sees: [a, b, c] },
      { who: 'contributor', ctx: ctxOf(bea, false), sees: [a, c] },
    ];
    const sorted = (ids: string[]) => [...ids].sort();
    const listed = async (ctx: unknown, filters?: Record<string, unknown>) => {
      const answer = await applications.list({ limit: 50, ...(filters ? { filters: JSON.stringify(filters) } : {}) }, ctx);
      return answer.items.map((item: { id: string }) => item.id).sort();
    };
    const valuesOf = async (ctx: unknown, field: string) => (await applications.listFilterValues({ fields: field }, ctx))[field] ?? [];

    // What each application offers per column: the values route must offer exactly those of the rows shown.
    const offered: Record<string, Record<string, Array<string | null>>> = {
      supplier_name: { [a]: ['Supplier One'], [b]: ['Supplier Two'], [c]: [null] },
      owners_business: { [a]: ['Bea Contributor'], [b]: ['Zed Other'], [c]: [] },
      owners_it: { [a]: ['Ivan Itowner'], [b]: ['Zed Other'], [c]: ['Bea Contributor'] },
      data_residency: { [a]: ['FR'], [b]: ['DE'], [c]: [null] },
    };
    // Set filter cases: values ticked, rows expected among those the person sees.
    const cases: Array<[string, Array<string | null>, string[]]> = [
      ['supplier_name', [], []],
      ['supplier_name', ['Supplier One'], [a]],
      ['supplier_name', ['Supplier One', 'Supplier Two'], [a, b]],
      ['owners_business', [], []],
      ['owners_business', ['Bea Contributor'], [a]],
      ['owners_business', ['Bea Contributor', 'Zed Other'], [a, b]],
      ['owners_it', [], []],
      ['owners_it', ['Ivan Itowner'], [a]],
      ['owners_it', ['Ivan Itowner', 'Bea Contributor'], [a, c]],
      ['data_residency', [], []],
      ['data_residency', ['FR'], [a]],
      ['data_residency', ['FR', 'DE'], [a, b]],
    ];

    for (const { who, ctx, sees } of people) {
      assert.deepEqual(await listed(ctx), sorted(sees), `${who}: rows shown`);
      for (const [field, byApp] of Object.entries(offered)) {
        const expected = [...new Set(sees.flatMap((id) => byApp[id]))];
        assert.deepEqual(asSet(await valuesOf(ctx, field)), asSet(expected), `${who}: values of ${field}`);
      }
      for (const [field, values, rows] of cases) {
        const expected = rows.filter((id) => sees.includes(id));
        assert.deepEqual(await listed(ctx, { [field]: { filterType: 'set', values } }), sorted(expected),
          `${who}: ${field} with ${JSON.stringify(values)}`);
      }
    }
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
