import { BadRequestException, Body, Controller, Delete, Get, HttpException, Param, Post, Put, UseGuards, Req } from '@nestjs/common';
import { RolesService } from './roles.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { Role } from './role.entity';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireAnyLevel, RequireLevel } from '../auth/require-level.decorator';
import { PermissionsService } from '../permissions/permissions.service';
import { RolePermission } from '../permissions/role-permission.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UserRole } from '../users/user-role.entity';
import { AuditService } from '../audit/audit.service';
import { RecordInUseException } from '../common/record-in-use';
import { sqlStateOf } from '../common/filters/database-error.mapping';
import { DataAccessReservedException, ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import {
  assertKeepsOwnUsersAdministration,
  assertRoleGrantWithinActorRights,
  assertRolePermissionsWithinActorRights,
  roleGrantActorOf,
  rolesAboveActorRights,
} from './role-grant-ceiling';
import { isAdministratorRole, roleLocked, roleNameReserved, roleNameTaken, unknownRole } from './system-roles';

/** What the audit log keeps of a role: its name and description, and its permissions when given. */
function roleSnapshot(role: Pick<Role, 'role_name' | 'role_description'>, permissions?: Record<string, unknown>) {
  return {
    role_name: role.role_name,
    role_description: role.role_description ?? null,
    ...(permissions ? { permissions } : {}),
  };
}

/** JSON with object keys in order, so two snapshots compare whatever order their keys came in. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Who reads Admin › Roles: a person who administers users, whatever their data access, and,
 * read-only, a person who reads the organization with access to all data (`assertRolesReadable`).
 * Every write asks users at admin level.
 */
const ROLES_READERS = [
  { resource: 'users', level: 'admin' as const },
  { resource: 'organization', level: 'reader' as const },
];

/**
 * After the guard and the tenant interceptor (which sets the person's mode on the request): a
 * reader who does not administer users is refused (403 `DATA_ACCESS_LIMITED`) when their access is
 * limited, as the screen, Kad and MCP refuse them.
 */
function assertRolesReadable(req: any): void {
  if (req?.isAdmin === true || req?.permissions?.users === 'admin') return;
  if (req?.dataAccessMode === 'limited') throw new DataAccessReservedException();
}

@Controller('roles')
@UseGuards(JwtAuthGuard)
export class RolesController {
  constructor(
    private readonly rolesService: RolesService,
    private readonly perms: PermissionsService,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(RolePermission)
    private readonly rolePermRepo: Repository<RolePermission>,
    @InjectRepository(UserRole)
    private readonly userRoleRepo: Repository<UserRole>,
    private readonly audit: AuditService,
  ) {}

  /**
   * A change to a role (creation, rename, permissions, deletion): before, after and who, in the
   * request's transaction. An update that changes nothing is not logged.
   */
  private async logRoleChange(
    req: any,
    roleId: string,
    action: 'create' | 'update' | 'delete',
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
  ) {
    if (action === 'update' && stableJson(before) === stableJson(after)) return;
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    await this.audit.log(
      { table: 'roles', recordId: roleId, action, before, after, userId: req?.user?.sub ?? null },
      mg ? { manager: mg } : undefined,
    );
  }

  @Get()
  @UseGuards(PermissionGuard)
  @RequireAnyLevel(ROLES_READERS)
  async getRoles(@Req() req: any) {
    assertRolesReadable(req);
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    const items = await this.rolesService.list({ manager: mg });
    // On the request's single connection (the assistant reads the same count).
    const counts = await this.rolesService.userCounts(items.map((role) => role.id), { manager: mg ?? this.userRoleRepo.manager });
    // Whether the reader may give the role to a person who does not hold it yet (the role pickers).
    const above = await rolesAboveActorRights(mg ?? this.userRoleRepo.manager, roleGrantActorOf(req), items.map((role) => role.id));
    return { items: items.map((role) => ({ ...role, user_count: counts.get(role.id) ?? 0, grantable: !above.has(role.id) })) };
  }

  @ReservedToUnscopedDataAccess()
  @Post()
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async createRole(@Body() body: { role_name?: string; role_description?: string }, @Req() req: any) {
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    if (!body?.role_name) throw new BadRequestException('role_name is required');
    // A name another role has is refused: the dialog creates a role, it never changes one.
    const existing = await this.rolesService.findByName(body.role_name, { manager: mg });
    if (existing?.is_system || existing?.is_built_in || isAdministratorRole(existing)) throw roleNameReserved();
    if (existing) throw roleNameTaken();
    const saved = await this.rolesService.createRole({ role_name: body.role_name, role_description: body.role_description || null }, { manager: mg });
    await this.logRoleChange(req, saved.id, 'create', null, roleSnapshot(saved));
    return saved;
  }

  @ReservedToUnscopedDataAccess()
  @Put(':id')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async updateRole(@Param('id') id: string, @Body() body: { role_name?: string; role_description?: string | null }, @Req() req: any) {
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    const role = await (mg ?? this.roleRepo.manager).getRepository(Role).findOne({ where: { id } });
    if (!role) throw unknownRole();
    if (role.is_system) throw roleLocked('Cannot modify a system role');
    if (role.is_built_in) throw roleLocked('Cannot modify a built-in role');
    const before = roleSnapshot(role);
    let saved: Role | null;
    try {
      saved = await this.rolesService.updateRole(id, { role_name: body.role_name, role_description: body.role_description }, { manager: mg });
      if (!saved) throw unknownRole();
    } catch (e: any) {
      // A refusal of the person's data access stays a 403 (the exception filter maps it), and a
      // coded refusal of the name keeps its code.
      if (sqlStateOf(e) === '42501' || e instanceof HttpException) throw e;
      if (String(e?.message || '').includes('unique')) throw roleNameTaken();
      throw new BadRequestException(e?.message || 'Failed to update role');
    }
    await this.logRoleChange(req, id, 'update', before, roleSnapshot(saved));
    return saved;
  }

  @ReservedToUnscopedDataAccess()
  @Delete(':id')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async deleteRole(@Param('id') id: string, @Req() req: any) {
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    const role = await (mg ?? this.roleRepo.manager).getRepository(Role).findOne({ where: { id } });
    if (!role) throw unknownRole();
    // A refusal the interface words (ROLE_BUILT_IN, ROLE_IN_USE with its users counted), with what to do instead.
    if (role.is_system || role.is_built_in) {
      throw new RecordInUseException('ROLE_BUILT_IN', 'role', role.role_name, [],
        `Cannot delete ${role.is_system ? 'system' : 'built-in'} role "${role.role_name}". Duplicate it to make a role you can change.`);
    }
    // The same count as the Roles screen: a primary role with no `user_roles` row still holds the role.
    const count = (await this.rolesService.userCounts([id], { manager: mg ?? this.userRoleRepo.manager })).get(id) ?? 0;
    if (count > 0) {
      throw new RecordInUseException('ROLE_IN_USE', 'role', role.role_name, [{ type: 'users', total: count }],
        `Cannot delete role "${role.role_name}" with users assigned. Give them another role first.`);
    }
    const before = roleSnapshot(role, await this.perms.getRolePermissionsMap(id, { manager: mg }));
    await (mg ?? this.roleRepo.manager).getRepository(Role).delete({ id });
    await this.logRoleChange(req, id, 'delete', before, null);
    return { ok: true };
  }

  @ReservedToUnscopedDataAccess()
  @Post(':id/duplicate')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async duplicateRole(@Param('id') id: string, @Body() body: { role_name?: string }, @Req() req: any) {
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    const role = await (mg ?? this.roleRepo.manager).getRepository(Role).findOne({ where: { id } });
    if (!role) throw unknownRole();
    if (role.is_system) throw roleLocked('Cannot duplicate system role');
    // A copy gives the rights of the role: only a role the person could give (`grantable`).
    const actor = roleGrantActorOf(req);
    await assertRoleGrantWithinActorRights(mg ?? this.roleRepo.manager, actor, null, [role.id]);

    // Generate unique name
    let newName = body?.role_name?.trim() || `${role.role_name} (Copy)`;
    const existing = await this.rolesService.findByName(newName, { manager: mg });
    if (existing) {
      // Add suffix to make unique
      let suffix = 2;
      while (await this.rolesService.findByName(`${newName} ${suffix}`, { manager: mg })) {
        suffix++;
      }
      newName = `${newName} ${suffix}`;
    }

    // Create new role (not built-in, not system)
    const saved = await this.rolesService.createRole(
      { role_name: newName, role_description: role.role_description, is_system: false },
      { manager: mg }
    );

    // Copy permissions
    const perms = await this.perms.getRolePermissionsMap(id, { manager: mg });
    if (Object.keys(perms).length > 0) {
      // The tasks read added with a budget, projects or contracts right: only by a person who reads
      // tasks, as on `PUT /roles/:id/permissions`.
      const autoTasksRead = actor.isAdmin || !!actor.permissions.tasks;
      await this.perms.setRolePermissionsMap(saved.id, perms as any, { manager: mg, autoTasksRead });
    }
    await this.logRoleChange(req, saved.id, 'create', null, {
      ...roleSnapshot(saved, await this.perms.getRolePermissionsMap(saved.id, { manager: mg })),
      duplicated_from: { id: role.id, role_name: role.role_name },
    });

    return saved;
  }

  @Get(':id/permissions')
  @UseGuards(PermissionGuard)
  @RequireAnyLevel(ROLES_READERS)
  async getRolePermissions(@Param('id') id: string, @Req() req: any) {
    assertRolesReadable(req);
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    const role = await (mg ?? this.roleRepo.manager).getRepository(Role).findOne({ where: { id } });
    if (!role) throw unknownRole();
    return this.perms.getRolePermissionMatrix(id, { manager: mg });
  }

  @ReservedToUnscopedDataAccess()
  @Put(':id/permissions')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async setRolePermissions(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    const mg: EntityManager | undefined = req?.queryRunner?.manager;
    const role = await (mg ?? this.roleRepo.manager).getRepository(Role).findOne({ where: { id } });
    if (!role) throw unknownRole();
    const key = (role.role_name ?? '').toLowerCase();
    if (role.is_system || key === 'administrator' || key === 'contact') {
      throw roleLocked('System role permissions cannot be modified');
    }
    if (role.is_built_in) {
      throw roleLocked('Built-in role permissions cannot be modified');
    }
    if (!body || typeof body !== 'object' || !body.permissions) throw new BadRequestException('permissions required');
    const perms = body.permissions as Record<string, 'reader'|'contributor'|'member'|'admin'|null>;
    const before = await this.perms.getRolePermissionsMap(id, { manager: mg });
    // A right raised on the role stays within the rights of the one who sets it.
    const actor = roleGrantActorOf(req);
    assertRolePermissionsWithinActorRights(actor, before, perms);
    await assertKeepsOwnUsersAdministration(mg ?? this.roleRepo.manager, actor, req?.user?.sub, id, perms);
    // The tasks read added with a budget, projects or contracts right: only by a person who reads tasks.
    const autoTasksRead = actor.isAdmin || !!actor.permissions.tasks;
    const after = await this.perms.setRolePermissionsMap(id, perms as any, { manager: mg, autoTasksRead });
    await this.logRoleChange(req, id, 'update', roleSnapshot(role, before), roleSnapshot(role, after));
    return after;
  }
}
