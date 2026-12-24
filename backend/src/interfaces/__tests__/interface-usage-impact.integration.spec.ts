// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { insert, reject, seed, setTenant } from '../../migrations/__tests__/interface-instances.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readInterfaceUsageImpact, type InterfaceImpactAccess, type InterfaceUsageSubject } from '../interface-usage-impact';
import { seedFork } from './interface-usage-reference';

async function testDirectReferences() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner);
    const access = { tenantId: w.tenantId, isAdmin: true, userId: randomUUID() };
    const impact = (kind: InterfaceUsageSubject['kind'], id: string) =>
      readInterfaceUsageImpact(runner.manager, w.tenantId, { kind, id }, access);
    const deployment = await impact('deployment', w.hubDeployment);
    assert.deepEqual(deployment.binding_ids, [w.first, w.last].sort(), 'both ends, no other sites');
    assert.deepEqual(deployment.interface_leg_ids, [w.extract, w.load].sort());
    assert.deepEqual(deployment.unused_interface_leg_ids, []);
    assert.deepEqual([deployment.interface_instance_ids, deployment.interface_ids], [[w.viaPath], [w.via]]);
    const link = await insert(runner, `INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id)
      VALUES ($1,$2,$3)`, [w.tenantId, w.network, w.last]);
    const connection = await impact('connection', w.network);
    assert.deepEqual(connection.binding_ids, [w.first, w.last].sort());
    assert.equal(connection.connection_link_ids.length, 2);
    assert.ok(connection.connection_link_ids.includes(link));

    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.first]);
    const [rule] = await runner.query('SELECT id FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2',
      [w.tenantId, w.via]);
    const idle = await impact('mapping_rule', rule.id);
    assert.deepEqual([idle.binding_ids, idle.interface_ids, idle.interface_leg_ids, idle.unused_interface_leg_ids],
      [[], [w.via], [w.extract], [w.extract]], 'a rule without usage keeps its interface and its leg');
    await assert.rejects(impact('mapping_rule', randomUUID()), NotFoundException);
    const left = await impact('connection', w.network);
    assert.deepEqual([left.connection_link_ids, left.binding_ids], [[link], [w.last]], 'the links of a usage leave with it');
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.last]);
    const unused = await impact('connection', w.network);
    assert.deepEqual([unused.connection_link_ids, unused.interface_ids, unused.interface_instance_ids], [[], [], []]);
  });
}

async function testHistoricalReferences() {
  await inRolledBackTransaction(async (runner) => {
    const local = await seed(runner);
    const other = await seed(runner);
    const { tenantId } = local;
    await setTenant(runner, tenantId);
    const read = (tenant: string, subject: InterfaceUsageSubject) =>
      readInterfaceUsageImpact(runner.manager, tenant, subject, { tenantId: tenant, userId: randomUUID(), isAdmin: true });
    const source = 'UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2';
    const network = 'UPDATE interface_connection_links SET connection_id = $3 WHERE tenant_id = $1 AND connection_id = $2';
    const sourceArgs = [tenantId, local.first, other.sourceDeployment];
    const networkArgs = [tenantId, local.network, other.network];
    // An old single-column key could retain these orphan references after the upgrade.
    await runner.query('SAVEPOINT orphaned');
    try {
      await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_source');
      await runner.query('ALTER TABLE interface_connection_links DROP CONSTRAINT fk_interface_connection_links_connection');
      await runner.query(source, sourceArgs);
      await runner.query(network, networkArgs);
      const subjects = [
        [{ kind: 'deployment', id: other.sourceDeployment }, [other.directBinding, other.first]],
        [{ kind: 'connection', id: other.network }, [other.first]],
      ] as const;
      for (const [subject, own] of subjects) {
        await setTenant(runner, other.tenantId);
        assert.deepEqual((await read(other.tenantId, subject)).binding_ids, [...own].sort(), 'the orphan stays out');
        await setTenant(runner, tenantId);
        await assert.rejects(read(tenantId, subject), NotFoundException);
      }
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT orphaned');
      await runner.query('RELEASE SAVEPOINT orphaned');
    }
    await reject(runner, source, sourceArgs);
    await reject(runner, network, networkArgs);
  });
}

async function testAccess() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedFork(runner, 'extract');
    const { tenantId } = w;
    const role = await insert(runner, "INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor')", [tenantId]);
    const userId = await insert(runner, `INSERT INTO users (tenant_id, role_id, email, first_name, last_name)
      VALUES ($1,$2,'test@example.invalid','Alex','Dupont')`, [tenantId, role]);
    const [{ source_instance_id: id }] = await runner.query('SELECT source_instance_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2',
      [tenantId, w.left.extract]);
    const subject = { kind: 'deployment', id } as const;
    const read = (access: InterfaceImpactAccess, target: InterfaceUsageSubject = subject) =>
      readInterfaceUsageImpact(runner.manager, tenantId, target, access);
    const reader = { userId: randomUUID(), tenantId, permissions: { applications: 'reader' } };
    assert.deepEqual((await read(reader)).binding_ids, [w.left.extract, w.right.extract].sort());
    await assert.rejects(read({ ...reader, userId }), ForbiddenException);
    await assert.rejects(read({ ...reader, tenantId: randomUUID(), isAdmin: true }), ForbiddenException);
    await assert.rejects(read({ ...reader, requiredLevel: 'member' }), ForbiddenException);
    await assert.rejects(read({ ...reader, permissions: { infrastructure: 'admin' } }), ForbiddenException);
    await assert.rejects(read(reader, { kind: 'connection', id: randomUUID() }), ForbiddenException);
    const appRole = await insert(runner, "INSERT INTO roles (tenant_id, role_name) VALUES ($1,'Applications')", [tenantId]);
    await runner.query("INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1,$2,'applications','reader')",
      [tenantId, appRole]);
    await runner.query("INSERT INTO user_roles (tenant_id, role_id, user_id) VALUES ($1,$2,$3)", [tenantId, appRole, userId]);
    const contributor = { userId, tenantId, permissions: { applications: 'reader', infrastructure: 'reader' } };
    assert.equal((await read(contributor)).binding_ids.length, 2);
    await assert.rejects(read(contributor, { kind: 'connection', id: randomUUID() }), ForbiddenException);
    const member = { ...reader, permissions: { applications: 'member' }, requiredLevel: 'member' } as const;
    const all = await read(member);
    assert.deepEqual(all.interface_ids, [w.first.id, w.second.id].sort());
  });
}

void runSpecs('Interface usage impact', [
  ['a deployment, a connection and a rule touch different references', testDirectReferences],
  ['a historical orphan does not create an impact in another tenant', testHistoricalReferences],
  ['preview refuses an incomplete scope and enforces the server permission level', testAccess],
]);
