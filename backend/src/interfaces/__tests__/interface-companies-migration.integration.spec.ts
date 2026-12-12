// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { InterfaceEffectiveCompanies1856551000000 } from '../../migrations/1856551000000-interface-effective-companies';

/**
 * Migration 1856551000000, replayed in a rolled-back transaction on a tenant whose stored links
 * break rule I2: it counts them in its log, changes no link, and logs the same count when rerun.
 */
async function testCountsWithoutChanging() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenant = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Interface companies', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenant, `intfco-${tenant.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
    const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
    const north = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'North', 'FR', 'Brest') RETURNING id`, [tenant]);
    const south = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'South', 'FR', 'Brest') RETURNING id`, [tenant]);
    const source = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Source') RETURNING id`, [tenant]);
    const target = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Target') RETURNING id`, [tenant]);
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenant, source, north]);
    const intf = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Feed', 'Purpose', $2, $3, 'master_data', 'direct', 'active') RETURNING id`,
      [tenant, source, target],
    );
    await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)`, [tenant, intf, north, south]);
    const links = async () => {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
      return (await runner.query(`SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2 ORDER BY 1`, [tenant, intf]))
        .map((row: { id: string }) => row.id);
    };
    const before = await links();

    const run = async () => {
      const logged: string[] = [];
      const log = console.log;
      console.log = (...args: unknown[]) => { logged.push(args.join(' ')); };
      try {
        await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
        await new InterfaceEffectiveCompanies1856551000000().up(runner);
      } finally {
        console.log = log;
      }
      return logged.filter((line) => line.includes('InterfaceEffectiveCompanies'));
    };
    const first = await run();
    // Other tenants of the database may hold links out of rule too: the count holds this one at least.
    const counted = Number(first[0]?.match(/(\d+) company link/)?.[1] ?? 0);
    assert.ok(counted >= 1, `the link out of rule is counted: ${first.join(' | ')}`);
    assert.deepEqual(await links(), before, 'no link changed');
    assert.deepEqual(await run(), first, 'rerun, the same count and nothing changed');
    assert.deepEqual(await links(), before);
    const [{ ids }] = await runner.query(`SELECT interface_effective_company_ids($1, $2)::text[] AS ids`, [tenant, intf]);
    assert.deepEqual([...ids].sort(), [north, south].sort(), 'the restriction gives the companies');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function main() {
  await dataSource.initialize();
  try {
    await testCountsWithoutChanging();
  } finally {
    await dataSource.destroy();
  }
  console.log('interface-companies-migration: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
