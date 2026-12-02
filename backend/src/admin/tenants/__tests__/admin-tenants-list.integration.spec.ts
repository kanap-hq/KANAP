import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../../data-source';
import { AdminTenantsController } from '../admin-tenants.controller';
import {
  ActivatedTenant,
  buildServices,
  cleanupTenants,
  createActivatedTenant,
  refusal,
  runSpecs,
} from './tenant-reset-test-helpers';

// The workspaces list of platform administration, read through its route: the status filter takes
// one status or several comma separated; an unknown, repeated or twice-given value is refused.
// @database-spec: opens the data-source, so run-ci-tests.js runs it on a database lane.

async function testStatusFilter() {
  const svc = buildServices();
  const route = new AdminTenantsController(svc.admin);
  const run = randomUUID().slice(0, 8);
  let active: ActivatedTenant | undefined;
  let frozen: ActivatedTenant | undefined;
  try {
    active = await createActivatedTenant(svc, { tag: `tl${run}-a`, orgName: 'List Active' });
    frozen = await createActivatedTenant(svc, { tag: `tl${run}-f`, orgName: 'List Frozen' });
    // The spec's own workspace, frozen as the freeze action leaves it.
    await dataSource.query(`UPDATE tenants SET status = 'frozen', frozen_at = now() WHERE id = $1`, [frozen.tenantId]);
    const slugs = async (status?: unknown) => {
      const list: any = await route.list({ q: `tl${run}`, ...(status === undefined ? {} : { status }), limit: '50' });
      return list.items.map((item: any) => item.slug).sort();
    };

    assert.deepEqual(await slugs(), [active.slug, frozen.slug].sort(), 'no status: every workspace');
    assert.deepEqual(await slugs('frozen'), [frozen.slug], 'one status');
    assert.deepEqual(await slugs('active'), [active.slug]);
    assert.deepEqual(await slugs('active,frozen'), [active.slug, frozen.slug].sort(), 'several statuses');
    assert.deepEqual(await slugs('deleting,deleted'), [], 'statuses no workspace of the spec has');

    for (const bad of ['enabled', 'active,unknown', 'frozen,frozen', ['active', 'frozen']]) {
      const error = await refusal(() => route.list({ q: `tl${run}`, status: bad }));
      assert.equal(error.getStatus?.(), 400, `status=${JSON.stringify(bad)} is refused`);
    }
  } finally {
    await cleanupTenants([active?.tenantId, frozen?.tenantId]);
  }
}

runSpecs('admin-tenants-list', [testStatusFilter]).catch((err) => {
  console.error(err);
  process.exit(1);
});
