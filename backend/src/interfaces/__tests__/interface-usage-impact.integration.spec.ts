// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { insert, prepareSharing, reject, setTenant } from '../../migrations/__tests__/interface-instances.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readInterfaceUsageImpact, type InterfaceImpactAccess, type InterfaceUsageSubject } from '../interface-usage-impact';
import { seedFork } from './interface-usage-reference';

async function testDirectReferences() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    const access = { tenantId: w.tenantId, isAdmin: true, userId: randomUUID() };
    const impact = (kind: InterfaceUsageSubject['kind'], id: string) =>
      readInterfaceUsageImpact(runner.manager, w.tenantId, { kind, id }, access);
    const definition = await impact('definition', w.leg);
    assert.deepEqual(definition.binding_ids, [w.first], 'a private cell still uses the shared leg');
    assert.deepEqual(definition.interface_instance_ids, [w.prod]);
    assert.deepEqual(definition.unused_interface_leg_ids, []);
    assert.deepEqual(definition.shared_config_ids, [w.parallel, w.shared].sort());
    assert.deepEqual((await impact('configuration', w.shared)).binding_ids, [], 'same deployments, no explicit usage');

    const deployment = await impact('deployment', w.hubDeployment);
    assert.deepEqual(deployment.binding_ids, [w.first, w.last].sort(), 'both ends, no other sites');
    assert.deepEqual(deployment.shared_config_ids, [w.parallel, w.shared, w.otherConfig].sort());
    assert.deepEqual(deployment.unused_shared_config_ids, deployment.shared_config_ids);
    assert.deepEqual(deployment.interface_ids, [w.via]);
    const link = await insert(runner, `INSERT INTO interface_connection_links (tenant_id, connection_id, shared_config_id)
      VALUES ($1,$2,$3)`, [w.tenantId, w.network, w.shared]);
    const connection = await impact('connection', w.network);
    assert.deepEqual(connection.binding_ids, [w.first]);
    assert.equal(connection.connection_link_ids.length, 2);
    assert.ok(connection.connection_link_ids.includes(link));
    assert.deepEqual(connection.shared_config_ids, [w.shared]);

    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.first]);
    const withoutCell = await impact('definition', w.leg);
    assert.deepEqual(withoutCell.binding_ids, []);
    assert.deepEqual(withoutCell.interface_leg_ids, [w.extract]);
    assert.deepEqual(withoutCell.unused_interface_leg_ids, [w.extract]);
    assert.deepEqual(withoutCell.interface_instance_ids, [w.prod], 'the path retains its load only');
    const [rule] = await runner.query('SELECT id FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2',
      [w.tenantId, w.via]);
    const idle = await impact('mapping_rule', rule.id);
    assert.deepEqual([idle.binding_ids, idle.interface_ids, idle.interface_leg_ids, idle.unused_interface_leg_ids],
      [[], [w.via], [w.extract], [w.extract]], 'a rule without usage keeps its interface and its leg');
    await assert.rejects(impact('mapping_rule', randomUUID()), NotFoundException);
    const unused = await impact('connection', w.network);
    assert.deepEqual(unused.connection_link_ids, [link]);
    assert.deepEqual(unused.interface_ids, []);
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.last]);
    const withoutPath = await impact('definition', w.leg);
    assert.deepEqual(withoutPath.interface_ids, [w.via]);
    assert.deepEqual(withoutPath.interface_instance_ids, []);
  });
}

async function testHistoricalReferences() {
  await inRolledBackTransaction(async (runner) => {
    const local = await prepareSharing(runner);
    const other = await prepareSharing(runner);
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
    const subject = { kind: 'configuration', id: w.common } as const;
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
    assert.deepEqual(all.unused_shared_config_ids, []);
    await assert.rejects(read({ ...member, covers: (scope) => scope.binding_ids.every((id) => id === w.left.extract) }),
      (error: unknown) => error instanceof ForbiddenException
        && !JSON.stringify(error.getResponse()).includes(w.right.extract)
        && !JSON.stringify(error.getResponse()).includes(w.second.id));
  });
}

void runSpecs('Interface usage impact', [
  ['a configuration, definition, deployment and connection touch different references', testDirectReferences],
  ['a historical orphan does not create an impact in another tenant', testHistoricalReferences],
  ['preview refuses an incomplete scope and enforces the server permission level', testAccess],
]);
