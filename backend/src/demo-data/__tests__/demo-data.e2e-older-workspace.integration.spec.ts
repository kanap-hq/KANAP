// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import {
  ActivatedTenant,
  buildServices,
  cleanupTenants,
  createActivatedTenant,
  inTenant,
  runSpecs,
  Services,
} from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { ensureCapexDimensions } from '../../analytics/capex-dimensions.seed';
import { assertOwnDimensions, fixtureRows, serve, waitForEnd } from './demo-data-e2e-helpers';

// The sample data load end to end (demo-data-e2e-helpers.ts) into a workspace activated before the
// recommended dimensions (its former default dimension, empty, named by the migration that made it
// ordinary, and the three required CAPEX dimensions): it loads too, the cost pool comes as a
// dimension of its own, the former default stays as it is, the investment type stands for the
// purpose, the PP&E type follows the cost pool.

async function testOlderWorkspace() {
  const svc: Services = buildServices();
  const served = await serve();
  let a: ActivatedTenant | undefined;
  try {
    a = await createActivatedTenant(svc, { tag: 'e2e-old', orgName: 'Fromage E2E older', signup: true });
    const tenantId = a.tenantId;
    // As the seed left a workspace before lot D.
    await inTenant(tenantId, async (m) => {
      await m.query(`DELETE FROM analytics_categories WHERE tenant_id = $1`, [tenantId]);
      await m.query(`DELETE FROM analytics_axes WHERE tenant_id = $1 AND code <> 'cost_pool'`, [tenantId]);
      await m.query(
        `UPDATE analytics_axes SET code = 'analytics-dimension', name = 'Analytics dimension', description = NULL WHERE tenant_id = $1 AND code = 'cost_pool'`,
        [tenantId],
      );
      await ensureCapexDimensions(m, tenantId);
      // Both closed lists lack one value. A local description on the other PP&E value must survive.
      await m.query(
        `UPDATE analytics_categories c SET description = 'Local label' FROM analytics_axes a
          WHERE c.tenant_id = $1 AND a.tenant_id = c.tenant_id AND a.id = c.axis_id
            AND a.code = 'ppe_type' AND c.name = 'Software'`,
        [tenantId],
      );
      await m.query(
        `DELETE FROM analytics_categories c USING analytics_axes a
          WHERE c.tenant_id = $1 AND a.tenant_id = c.tenant_id AND a.id = c.axis_id
            AND (a.code, c.name) IN (('priority', 'Mandatory'), ('ppe_type', 'Hardware'))`,
        [tenantId],
      );
    });
    await served.demo.load({ tenantId, actorId: a.ownerId, host: `${a.slug}.lvh.me` });
    const loaded = await waitForEnd(served.demo, tenantId);
    assert.equal(loaded.status, 'loaded', `the load ended ${JSON.stringify(loaded)}`);

    const rows: Array<{ code: string; name: string; nature: string | null; n: number }> = await inTenant(tenantId, (m) => m.query(
      `SELECT a.code, a.name, s.nature, count(s.id)::int AS n
         FROM analytics_axes a
         LEFT JOIN spend_item_analytics_values v ON v.axis_id = a.id AND v.tenant_id = a.tenant_id
         LEFT JOIN spend_items s ON s.id = v.item_id AND s.tenant_id = v.tenant_id
        WHERE a.tenant_id = $1
        GROUP BY a.id, a.code, a.name, s.nature
        ORDER BY a.code, s.nature`, [tenantId]));
    const opex = fixtureRows('14-spend-items.csv').length;
    const capex = fixtureRows('15-capex-items.csv').length;
    const count = (code: string, nature: string) => rows.find((row) => row.code === code && row.nature === nature)?.n ?? 0;
    assert.deepEqual([...new Set(rows.map((row) => row.code))],
      ['analytics-dimension', 'business_domain', 'cost_pool', 'investment_type', 'it_tower', 'ppe_type', 'priority', 'recurrence', 'reference'],
      'no purpose next to the investment type');
    assert.equal(rows.find((row) => row.code === 'cost_pool')?.name, 'Cost pool', 'the cost pool is a dimension of its own');
    assert.deepEqual([count('analytics-dimension', 'opex'), count('analytics-dimension', 'capex')], [0, 0], 'the former default dimension is left as it is');
    await assertOwnDimensions(tenantId, 'en');
    for (const code of ['cost_pool', 'it_tower', 'business_domain']) {
      assert.deepEqual([count(code, 'opex'), count(code, 'capex')], [opex, capex], `${code}: every line`);
    }
    for (const code of ['ppe_type', 'investment_type', 'priority']) {
      assert.deepEqual([count(code, 'opex'), count(code, 'capex')], [0, capex], `${code}: every CAPEX line`);
    }
    const ppe = await inTenant(tenantId, (m) => m.query(
      `SELECT c.name, c.description, count(*)::int AS n FROM spend_item_analytics_values v
         JOIN analytics_axes a ON a.id = v.axis_id AND a.tenant_id = v.tenant_id AND a.code = 'ppe_type'
         JOIN analytics_categories c ON c.id = v.category_id AND c.tenant_id = v.tenant_id
        WHERE v.tenant_id = $1 GROUP BY c.name, c.description ORDER BY c.name`, [tenantId]));
    assert.deepEqual(ppe.map((row: any) => [row.name, row.n]), [['Hardware', 8], ['Software', 7]], 'the PP&E type follows the cost pool');
    assert.equal(ppe[1].description, 'Local label', 'the existing Software value is untouched');
  } finally {
    served.demo.stop();
    await served.app.close();
    await cleanupTenants([a?.tenantId]);
  }
}

runSpecs('demo-data.e2e-older-workspace.integration.spec', [testOlderWorkspace]).catch((err) => {
  console.error(err);
  process.exit(1);
});
