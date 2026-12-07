import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, EntityManager } from 'typeorm';
import { UserPageRole } from './user-page-role.entity';
import { RolePermission } from './role-permission.entity';
import { Role } from '../roles/role.entity';

export type PermissionLevel = 'reader' | 'contributor' | 'member' | 'admin';

// Permission level ranking for union logic (higher = more permissive)
export const LEVEL_RANK: Record<PermissionLevel, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };

/**
 * The rights with two levels only, reader and admin: a contributor or member level stored on them
 * reads as reader (a role seeded with `settings: member` keeps what it could do: only `admin` goes
 * beyond reader there). The historical `manager`, which opens nothing, stays as it is.
 */
const READER_OR_ADMIN_RESOURCES = new Set(['settings', 'organization']);

export function normalizePermissionLevel(resource: string, level: PermissionLevel): PermissionLevel {
  const canonical = normalizeResource(resource);
  // Knowledge does not use a contributor tier. Preserve legacy data by folding it down to reader.
  if (canonical === 'knowledge' && level === 'contributor') {
    return 'reader';
  }
  if (READER_OR_ADMIN_RESOURCES.has(canonical) && (level === 'contributor' || level === 'member')) {
    return 'reader';
  }
  return level;
}

export const RESOURCES = [
  // Every budget line, OPEX and CAPEX alike (lot R): the nature is never a matter of rights.
  'budget',
  'projects',
  'contracts',
  'applications',
  'infrastructure',
  'tasks',
  'suppliers',
  'contacts',
  'companies',
  'departments',
  'cost_centers',
  'working_day_profiles',
  'accounts',
  'analytics',
  'business_processes',
  'knowledge',
  'users',
  // The organisation's administration pages: branding, authentication, audit log.
  'organization',
  'reporting',
  'settings',
  'budget_ops',
  'billing',
  'locations',
  'incidents',
  'portfolio_requests',
  'portfolio_projects',
  'portfolio_planning',
  'portfolio_reports',
  'portfolio_settings',
  // The costs of projects and requests, and the daily rates they are computed from (contributor
  // reads them person by person, the screen names that level "Detailed reader").
  'portfolio_costs',
  'ai_chat',
  'ai_mcp',
  'ai_agents',
  'ai_settings',
] as const;

export type Resource = typeof RESOURCES[number];

const RESOURCE_ALIASES: Record<string, string[]> = {
  // The two resources of before lot R (migration 1853990000000): a row still named so (a tenant
  // export or a database of before) is read as `budget`, the higher level of the two; a role
  // written with these keys is written as `budget`.
  budget: ['opex', 'capex'],
  reporting: ['reports'],
  budget_ops: ['budget-ops', 'budget_operations', 'budget-admin', 'budget_admin'],
};

export function normalizeResource(resource: string): string {
  const entry = Object.entries(RESOURCE_ALIASES).find(([canonical, aliases]) =>
    canonical === resource || aliases.includes(resource)
  );
  return entry ? entry[0] : resource;
}

function aliasGroup(resource: string): string[] {
  const canonical = normalizeResource(resource);
  const aliases = RESOURCE_ALIASES[canonical] ?? [];
  return [canonical, ...aliases];
}

/** The rights a role gives, by resource (aliases folded, the derived contacts right included). */
export async function readRolePermissions(manager: EntityManager, roleId: string): Promise<Map<string, PermissionLevel>> {
  const items = await manager.getRepository(RolePermission).find({ where: { role_id: roleId } });
  return rolePermissionMap(items);
}

/** `readRolePermissions` for several roles, in one query. Every given role has an entry. */
export async function readRolesPermissions(manager: EntityManager, roleIds: string[]): Promise<Map<string, Map<string, PermissionLevel>>> {
  const rowsByRole = new Map<string, RolePermission[]>(roleIds.map((id) => [id, []]));
  if (roleIds.length > 0) {
    const items = await manager.getRepository(RolePermission).find({ where: { role_id: In(roleIds) } });
    for (const item of items) rowsByRole.get(item.role_id)?.push(item);
  }
  return new Map([...rowsByRole].map(([roleId, rows]) => [roleId, rolePermissionMap(rows)]));
}

/** The rights of one role from its stored rows. */
function rolePermissionMap(items: Array<Pick<RolePermission, 'resource' | 'level'>>): Map<string, PermissionLevel> {
  const map = new Map<string, PermissionLevel>();
  for (const i of items) {
    const key = normalizeResource(i.resource);
    const level = normalizePermissionLevel(key, i.level);
    // Prefer explicitly mapped resource; do not overwrite higher privilege with lower
    const existing = map.get(key);
    if (!existing || (LEVEL_RANK[level] ?? 0) > (LEVEL_RANK[existing] ?? 0)) {
      map.set(key, level);
    }
  }
  // Derived: if role has suppliers:member or suppliers:admin, grant contacts:reader unless explicitly set
  const suppliersLevel = map.get('suppliers');
  const contactsLevel = map.get('contacts');
  if (!contactsLevel && suppliersLevel && (LEVEL_RANK[suppliersLevel] ?? 0) >= LEVEL_RANK.contributor) {
    map.set('contacts', 'reader');
  }
  return map;
}

@Injectable()
export class PermissionsService {
  constructor(
    @InjectRepository(UserPageRole)
    private readonly userPageRoleRepo: Repository<UserPageRole>,
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepo: Repository<RolePermission>,
  ) {}

  // Role-derived permissions (RBAC)

  async listForRole(roleId: string, opts?: { manager?: EntityManager }) {
    return readRolePermissions(opts?.manager ?? this.rolePermissionRepo.manager, roleId);
  }

  async getRolePermissionsMap(roleId: string, opts?: { manager?: EntityManager }) {
    const map = await this.listForRole(roleId, opts);
    const out: Record<string, PermissionLevel> = {} as any;
    for (const [k, v] of map.entries()) out[k] = v;
    return out;
  }

  /**
   * A role's rights as the Roles screen shows them (`GET /roles/:id/permissions`): every resource,
   * in `RESOURCES` order, at the level read (aliases folded, the derived contacts right included),
   * `null` where the role gives none.
   */
  async getRolePermissionMatrix(roleId: string, opts?: { manager?: EntityManager }): Promise<Record<Resource, PermissionLevel | null>> {
    const map = await this.getRolePermissionsMap(roleId, opts);
    const out = {} as Record<Resource, PermissionLevel | null>;
    for (const resource of RESOURCES) out[resource] = map[resource] ?? null;
    return out;
  }

  /**
   * `autoTasksRead` (default true): whether a role with a right on budget, projects or contracts also
   * gets `tasks: reader` when the call does not set tasks. False for a person who does not read tasks.
   */
  async setRolePermissionsMap(
    roleId: string,
    permissions: Record<string, PermissionLevel | null>,
    opts?: { manager?: EntityManager; autoTasksRead?: boolean },
  ) {
    // Upsert/delete
    const mgr = opts?.manager ?? this.rolePermissionRepo.manager;
    const repo = mgr.getRepository(RolePermission);
    const roleRepo = mgr.getRepository(Role);

    // Fetch the role to get its tenant_id - we must explicitly set it on new permissions
    // to avoid relying on database defaults (which could fail or return wrong value)
    const role = await roleRepo.findOne({ where: { id: roleId } });
    if (!role) {
      throw new Error(`Role not found: ${roleId}`);
    }
    const tenantId = role.tenant_id;

    const current = await this.listForRole(roleId, opts);
    // The keys of one call that name the same resource (`opex` and `capex` both name `budget`)
    // are merged first: the highest level given wins, and a null removes the resource only when
    // every key naming it is null.
    const merged = new Map<string, PermissionLevel | null>();
    for (const [resource, level] of Object.entries(permissions)) {
      const normalized = normalizeResource(resource);
      const next = level == null ? null : normalizePermissionLevel(normalized, level);
      const previous = merged.get(normalized);
      if (previous == null || (next != null && (LEVEL_RANK[next] ?? 0) > (LEVEL_RANK[previous] ?? 0))) {
        merged.set(normalized, next);
      }
    }
    const toSave: { resource: string; level: PermissionLevel }[] = [];
    const toDelete: string[] = [];
    for (const [resource, level] of merged) {
      if (level == null) {
        if (current.has(resource)) toDelete.push(resource);
      } else {
        toSave.push({ resource, level });
      }
    }

    // Auto-grant tasks:reader if any operations resource has access
    const OPERATIONS_RESOURCES = ['budget', 'projects', 'contracts'];
    const hasAnyOpsAccess = OPERATIONS_RESOURCES.some(res => {
      const level = merged.get(res);
      return level === 'reader' || level === 'member' || level === 'admin';
    });

    // If user has any operations access and tasks is not explicitly set, auto-grant tasks:reader
    if (opts?.autoTasksRead !== false && hasAnyOpsAccess && !merged.has('tasks')) {
      toSave.push({ resource: 'tasks', level: 'reader' });
    }
    for (const r of toSave) {
      const rows = await repo.find({ where: aliasGroup(r.resource).map((alias) => ({ role_id: roleId, resource: alias })) });
      const existing = rows.find((row) => row.resource === r.resource) ?? rows[0];
      // The rows of the resource's other names (`opex`, `capex` for `budget`) go: the level saved is the only one.
      const others = rows.filter((row) => row !== existing).map((row) => row.id);
      if (others.length > 0) await repo.delete({ id: In(others) as any });
      if (existing) {
        existing.resource = r.resource;
        existing.level = r.level;
        // Ensure tenant_id matches the role (fix any historical mismatches)
        existing.tenant_id = tenantId;
        await repo.save(existing);
      } else {
        // Explicitly set tenant_id from the role - don't rely on database defaults
        await repo.save(repo.create({
          role_id: roleId,
          resource: r.resource,
          level: r.level,
          tenant_id: tenantId,
        }));
      }
    }
    if (toDelete.length > 0) {
      const resources = new Set<string>();
      for (const res of toDelete) {
        for (const alias of aliasGroup(res)) resources.add(alias);
      }
      await repo.delete({ role_id: roleId, resource: In([...resources]) as any });
    }
    return this.getRolePermissionsMap(roleId, opts);
  }

  /**
   * Compute effective permissions across multiple roles using union logic.
   * For each resource, the highest permission level across all roles is applied.
   */
  async listForRoles(roleIds: string[], opts?: { manager?: EntityManager }): Promise<Map<string, PermissionLevel>> {
    if (roleIds.length === 0) return new Map();
    if (roleIds.length === 1) return this.listForRole(roleIds[0], opts);

    const merged = new Map<string, PermissionLevel>();

    for (const roleId of roleIds) {
      const rolePerms = await this.listForRole(roleId, opts);
      for (const [resource, level] of rolePerms.entries()) {
        const existing = merged.get(resource);
        // Union logic: keep the higher permission level
        if (!existing || (LEVEL_RANK[level] ?? 0) > (LEVEL_RANK[existing] ?? 0)) {
          merged.set(resource, level);
        }
      }
    }

    return merged;
  }

  /**
   * Get effective permissions map for multiple roles as a plain object.
   */
  async getEffectivePermissionsMap(roleIds: string[], opts?: { manager?: EntityManager }): Promise<Record<string, PermissionLevel>> {
    const map = await this.listForRoles(roleIds, opts);
    const out: Record<string, PermissionLevel> = {};
    for (const [k, v] of map.entries()) out[k] = v;
    return out;
  }
}
