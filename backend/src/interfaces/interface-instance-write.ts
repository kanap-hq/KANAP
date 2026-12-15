import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';
import type { InterfaceSharedConfig } from './interface-shared-config.entity';
import type { InterfaceSharedLeg } from './interface-shared-leg.entity';

type Group = { interface_id: string; environment: string };
type Parent = Group & { id: string };
const keyOf = (group: Group) => group.interface_id.toLowerCase() + ':' + group.environment;

/**
 * Maintain the identity implicit in a legacy binding write. The caller has locked the
 * applications and deployments and keeps this manager's transaction through cleanup.
 * The interface serializes even two first bindings, when there is no parent to lock yet.
 */
export async function lockInterfaceInstances(
  mg: EntityManager, tenantId: string, interfaceIds: readonly string[],
  opts?: { lockLinks?: boolean; sharing?: InterfaceSharingIds },
) {
  const ids = [...new Set(interfaceIds.map((id) => id.toLowerCase()))];
  const locked: { id: string }[] = ids.length ? await mg.query(
    'SELECT id FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
    [tenantId, ids],
  ) : [];
  const allowed: ReadonlySet<string> = new Set(locked.map((row) => row.id));
  const parents: Parent[] = locked.length ? await mg.query(
    `SELECT id, interface_id, environment FROM interface_instances
      WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
    [tenantId, ids],
  ) : [];
  // The shared resources rank between the instances and the bindings (see `lockInterfaceSharing`).
  const sharing = opts?.sharing ? await lockInterfaceSharing(mg, tenantId, opts.sharing) : null;
  if (sharing?.interfaceIds.some((id) => !allowed.has(id))) throw retry();
  // A separate statement sees what a writer we waited on committed. In particular, keep
  // track of rows from an older writer that did not yet supply an interface instance.
  const bindings: { id: string; interface_instance_id: string | null }[] = locked.length ? await mg.query(
    `SELECT id, interface_instance_id FROM interface_bindings
      WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
    [tenantId, ids],
  ) : [];
  // Two disjoint interfaces can share a connection. Serialize changes to its links
  // before checking whether the removal would leave it without any interface.
  if (bindings.length && opts?.lockLinks !== false) {
    const bindingIds = bindings.map((row) => row.id);
    await mg.query(
      `SELECT c.id FROM connections c WHERE c.tenant_id = $1 AND EXISTS (
         SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = c.tenant_id
           AND l.connection_id = c.id AND l.interface_binding_id = ANY($2::uuid[])
       ) ORDER BY c.id FOR UPDATE`,
      [tenantId, bindingIds],
    );
    await mg.query(
      `SELECT id FROM interface_connection_links WHERE tenant_id = $1
        AND interface_binding_id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [tenantId, bindingIds],
    );
  }
  const legacy = bindings.filter((row) => !row.interface_instance_id).map((row) => row.id);
  const byGroup = new Map<string, string | null>();
  for (const parent of parents) {
    const key = keyOf(parent);
    byGroup.set(key, byGroup.has(key) ? null : parent.id);
  }

  async function resolve(groups: readonly Group[]): Promise<string[]> {
    const missing = new Map<string, Group>();
    for (const group of groups) {
      if (!allowed.has(group.interface_id.toLowerCase())) throw new NotFoundException('Interface not found');
      const key = keyOf(group);
      if (byGroup.get(key) === null) {
        throw new ConflictException({ code: 'edit_conflict', message: 'Several paths use this environment.' });
      }
      if (!byGroup.has(key)) missing.set(key, group);
    }
    if (missing.size) {
      const needed = [...missing.values()];
      const created: Parent[] = await mg.query(
        `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
         SELECT i.tenant_id, i.id, g.environment, i.lifecycle
           FROM unnest($2::uuid[], $3::text[]) AS g(interface_id, environment)
           JOIN interfaces i ON i.tenant_id = $1 AND i.id = g.interface_id
         RETURNING id, interface_id, environment`,
        [tenantId, needed.map((g) => g.interface_id), needed.map((g) => g.environment)],
      );
      if (created.length !== missing.size) throw new NotFoundException('Interface not found');
      for (const parent of created) {
        byGroup.set(keyOf(parent), parent.id);
        parents.push(parent);
      }
    }
    return groups.map((group) => byGroup.get(keyOf(group))!);
  }

  async function cleanup(userId: string | null | undefined, cause: string, auditSource?: AuditSourceOptions): Promise<void> {
    // Reconcile only the survivors. A cascade can remove every legacy row in a group,
    // in which case there is no reason to create a parent just to delete it again.
    if (legacy.length) {
      const remaining: Group[] = await mg.query(
        `SELECT DISTINCT interface_id, environment FROM interface_bindings
          WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND interface_instance_id IS NULL`,
        [tenantId, legacy],
      );
      if (remaining.length) {
        const parentIds = await resolve(remaining);
        await mg.query(
          `UPDATE interface_bindings b SET interface_instance_id = p.id
             FROM interface_instances p
            WHERE b.tenant_id = $1 AND b.interface_instance_id IS NULL
              AND p.tenant_id = b.tenant_id AND p.id = ANY($2::uuid[])
              AND p.interface_id = b.interface_id AND p.environment = b.environment`,
          [tenantId, parentIds],
        );
      }
    }
    if (!parents.length) return;
    const removed: Parent[] = await mg.query(
      `WITH removed AS (
         DELETE FROM interface_instances p
          WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])
            AND NOT EXISTS (SELECT 1 FROM interface_bindings b
                             WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)
          RETURNING p.*
       ) SELECT * FROM removed ORDER BY id`,
      [tenantId, parents.map((parent) => parent.id)],
    );
    await writeAuditLogs(mg, removed.map((parent) => ({
      table: 'interface_instances', recordId: parent.id, action: 'delete',
      parent: { table: 'interfaces', id: parent.interface_id },
      before: { ...parent, cause }, after: null, userId, ...auditSource,
    })));
  }

  /** The locked instances of one attachment, as `resolve` reads them. */
  function candidates(group: Group): string[] {
    return parents.filter((parent) => keyOf(parent) === keyOf(group)).map((parent) => parent.id);
  }

  return { resolve, cleanup, candidates, interfaceIds: allowed, sharing };
}

export type InterfaceSharingIds = { sharedLegIds: readonly string[]; sharedConfigIds: readonly string[] };
export type InterfaceSharingLocks = {
  /** The definitions named, by id. */
  definitions: InterfaceSharedLeg[];
  /** The configurations named and every configuration of the definitions named, by id. */
  configurations: InterfaceSharedConfig[];
  /** The INTs that use them (a leg on one of the definitions, a binding on one of the configurations), by id. */
  interfaceIds: string[];
};

const retry = () => new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });

/**
 * Locks shared definitions, then their configurations, FOR UPDATE in id order, and reads after these
 * locks the INTs that use them. Rank: after the interface instances, before the bindings
 * (`lockInterfaceInstances` with `sharing` takes it there).
 * Protocol: INT locks come before the definitions, never after. The caller locks the INTs it read as
 * users of these resources (in its preview), then takes this lock. An attachment or a removal writes
 * the leg or the binding, whose key waits on these locks, so the users read here are settled. A user
 * outside the INTs locked is a concurrent attachment: answer 409 `retry` and let the new preview take
 * it (`lockInterfaceInstances` does so with `sharing`).
 */
export async function lockInterfaceSharing(
  mg: EntityManager, tenantId: string, ids: InterfaceSharingIds,
): Promise<InterfaceSharingLocks> {
  const legIds = [...new Set(ids.sharedLegIds.map((id) => id.toLowerCase()))];
  const configIds = [...new Set(ids.sharedConfigIds.map((id) => id.toLowerCase()))];
  const definitions: InterfaceSharedLeg[] = legIds.length ? await mg.query(
    'SELECT * FROM interface_shared_legs WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE', [tenantId, legIds],
  ) : [];
  const configurations: InterfaceSharedConfig[] = legIds.length || configIds.length ? await mg.query(
    `SELECT * FROM interface_shared_configs WHERE tenant_id = $1 AND (id = ANY($2::uuid[]) OR shared_leg_id = ANY($3::uuid[]))
      ORDER BY id FOR UPDATE`, [tenantId, configIds, legIds],
  ) : [];
  const users: { interface_id: string }[] = definitions.length || configurations.length ? await mg.query(
    `SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id = ANY($2::uuid[])
     UNION SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = ANY($3::uuid[])
     ORDER BY 1`, [tenantId, definitions.map((row) => row.id), configurations.map((row) => row.id)],
  ) : [];
  return { definitions, configurations, interfaceIds: users.map((row) => row.interface_id) };
}

/**
 * The instance an older binding command writes into (`resolve`). Several instances of its attachment:
 * nothing is guessed, 409 `INTERFACE_INSTANCE_CHOICE_REQUIRED` lists them (id and attachment, by id).
 * No name: the caller reads them through the readers, which check the right to read.
 */
export async function resolveSingleInterfaceInstance(
  parents: Awaited<ReturnType<typeof lockInterfaceInstances>>, group: Group,
): Promise<string> {
  const ids = parents.candidates(group);
  if (ids.length > 1) {
    throw new ConflictException({
      code: 'INTERFACE_INSTANCE_CHOICE_REQUIRED',
      message: 'Several flows of this interface use this environment. Choose the flow.',
      params: { environment: group.environment },
      interface_instances: [...ids].sort().map((id) => ({ id, environment: group.environment })),
    });
  }
  const [id] = await parents.resolve([group]);
  return id;
}
