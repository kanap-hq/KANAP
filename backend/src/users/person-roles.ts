import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { AuditService } from '../audit/audit.service';
import { isContactRole } from '../roles/system-roles';
import { User } from './user.entity';
import { UserRole } from './user-role.entity';

/**
 * The roles of a person live in two places: the main role on `users.role_id`, and every role, the
 * main one included, in `user_roles`. The rights add both up (`PermissionGuard`), so whoever changes
 * the main role goes through `writePersonRoles`: a former main role left in `user_roles` would keep
 * giving its rights.
 *
 * Contact is the absence of a role. It stands on `users.role_id`, which is NOT NULL, and never beside
 * another role: a person whose main role is Contact is refused at the sign-in whatever else they hold.
 */

/** A person does not take away their own last role: they would lock themselves out. */
export const OWN_LAST_ROLE_MESSAGE = 'You cannot remove your own last role.';

export type PersonRole = { id: string; name: string | null; is_primary: boolean };

/**
 * The roles of a person as their record lists them, the main one first. A person without a row
 * (created by the people import when it wrote none) holds their main role alone, and Contact without a
 * row is no role.
 */
export async function readPersonRoles(manager: EntityManager, userId: string): Promise<PersonRole[]> {
  const rows = await manager.getRepository(UserRole).find({
    where: { user_id: userId },
    relations: ['role'],
    order: { is_primary: 'DESC', created_at: 'ASC' },
  });
  if (rows.length > 0) return rows.map((row) => ({ id: row.role_id, name: row.role?.role_name ?? null, is_primary: row.is_primary }));
  const user = await manager.getRepository(User).findOne({ where: { id: userId }, relations: ['role'] });
  if (!user?.role || isContactRole(user.role)) return [];
  return [{ id: user.role_id, name: user.role.role_name, is_primary: true }];
}

/**
 * The additional roles of each person, in the order they were given: what stays when their main role
 * is replaced. A row marked primary is a main role too, even when `users.role_id` names another, and
 * Contact is no role.
 */
export async function readAdditionalRoleIds(manager: EntityManager, userIds: string[]): Promise<Map<string, string[]>> {
  const additional = new Map<string, string[]>(userIds.map((id) => [id, []]));
  if (userIds.length === 0) return additional;
  const rows: Array<{ user_id: string; role_id: string }> = await manager.query(
    `SELECT ur.user_id, ur.role_id
       FROM user_roles ur
       JOIN users u ON u.id = ur.user_id AND u.tenant_id = ur.tenant_id
       JOIN roles r ON r.id = ur.role_id AND r.tenant_id = ur.tenant_id
      WHERE ur.tenant_id = app_current_tenant() AND ur.user_id = ANY($1::uuid[])
        AND NOT ur.is_primary AND ur.role_id <> u.role_id
        AND lower(trim(r.role_name)) <> 'contact'
      ORDER BY ur.created_at, ur.id`,
    [userIds],
  );
  for (const row of rows) additional.get(row.user_id)!.push(row.role_id);
  return additional;
}

/**
 * The people whose former main role still gives its rights: the primary row names another role than
 * `users.role_id`, as the people import left it before it wrote the rows. Naming their main role
 * again is a change: it takes the former one away.
 */
export async function peopleHoldingAFormerMainRole(manager: EntityManager, userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows: Array<{ user_id: string }> = await manager.query(
    `SELECT DISTINCT ur.user_id
       FROM user_roles ur JOIN users u ON u.id = ur.user_id AND u.tenant_id = ur.tenant_id
      WHERE ur.tenant_id = app_current_tenant() AND ur.user_id = ANY($1::uuid[])
        AND ur.is_primary AND ur.role_id <> u.role_id`,
    [userIds],
  );
  return new Set(rows.map((row) => row.user_id));
}

/**
 * The roles of a person once `main` is their main role: it comes first, the additional roles follow.
 * Contact as the main role leaves them none, the additional ones included.
 */
export function withMainRole(main: { id: string; role_name: string }, additionalRoleIds: string[]): string[] {
  return isContactRole(main) ? [] : [main.id, ...additionalRoleIds.filter((id) => id !== main.id)];
}

/**
 * The audit snapshot of a person's roles, from a list whose first role is the main one: the roles in
 * name order, so that the same roles read the same whatever their order, and the main role by its
 * name, so that a change of the main role alone is a change of the entry.
 */
function rolesAuditSnapshot(list: PersonRole[]) {
  const roles = list
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id));
  return { roles, primary_role: list[0]?.name ?? null };
}

/**
 * Replaces the roles of `userId` with a checked list, whose first role is the main one, and audits
 * the change. `mainRoleId` goes on `users.role_id`: the first role, or Contact for an empty list.
 */
export async function writePersonRoles(
  manager: EntityManager,
  audit: AuditService | undefined,
  userId: string,
  list: { roleIds: string[]; mainRoleId: string },
  actorId: string | null,
): Promise<void> {
  const userRepo = manager.getRepository(User);
  const userRoleRepo = manager.getRepository(UserRole);
  const user = await userRepo.findOne({ where: { id: userId } });
  if (!user) throw new BadRequestException('User not found');
  const previousRoles = await readPersonRoles(manager, userId);

  await userRoleRepo.delete({ user_id: userId });
  for (const [index, roleId] of list.roleIds.entries()) {
    await userRoleRepo.save(userRoleRepo.create({ tenant_id: user.tenant_id, user_id: userId, role_id: roleId, is_primary: index === 0 }));
  }
  const previousMainRole = user.role_id;
  user.role_id = list.mainRoleId;
  await userRepo.save(user);

  // The main role is a right of its own: its change is the person's, as every writer of it says.
  if (previousMainRole !== list.mainRoleId) {
    await audit?.log(
      { table: 'users', recordId: userId, action: 'update', before: { role_id: previousMainRole }, after: { role_id: list.mainRoleId }, userId: actorId },
      { manager },
    );
  }
  // Role assignment changes a user's effective permissions: always audited.
  await audit?.log(
    {
      table: 'user_roles',
      recordId: userId,
      action: 'update',
      before: rolesAuditSnapshot(previousRoles),
      after: rolesAuditSnapshot(await readPersonRoles(manager, userId)),
      userId: actorId,
    },
    { manager },
  );
}
