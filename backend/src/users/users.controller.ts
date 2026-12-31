import { ImportRoute } from '../audit/security-events';
import { exportListQuery } from '../common/pagination';
import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, Res, UseGuards, UploadedFile, UseInterceptors, BadRequestException } from '@nestjs/common';
import { roleNotFound, UsersService } from './users.service';
import { UsersDeleteService } from './users-delete.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { csvImportMulterOptions } from '../common/upload';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireAnyLevel, RequireLevel } from '../auth/require-level.decorator';
import { Tenant, TenantRequest } from '../common/decorators';
import { USER_LOOKUP_ACCESS, USER_LOOKUP_READERS, assertLookupSearch } from '../common/lookup/lookup-requirements';
import { lookupReference, USER_LOOKUP } from '../common/lookup/reference-lookups';
import { resolveAppBaseUrl } from '../common/url';
import { Features } from '../config/features';
import { throwFeatureDisabled } from '../common/feature-gates';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserRole } from './user-role.entity';
import { Role } from '../roles/role.entity';
import { User } from './user.entity';
import { AuditService } from '../audit/audit.service';
import { LongRunningRequest, BULK_WRITE_TIMEOUTS } from '../common/request-db-timeouts';
import { createRequestCommitThenRun } from '../common/import-connection';
import { languageOf, parseDateOrder, parseDecimalMark } from '../common/csv-sheet';
import { ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import { csvExportFormat } from '../common/csv/csv-export.service';
import { csvExportBody } from '../common/csv/send-csv-export';
import { InvitationRateLimit } from './invitation-rate-limit';
import { parseInviteSignIn } from './invite-sign-in';
import { isContactRole } from '../roles/system-roles';
import { OWN_LAST_ROLE_MESSAGE, peopleHoldingAFormerMainRole, readAdditionalRoleIds, readPersonRoles, withMainRole, writePersonRoles } from './person-roles';
import {
  assertKeepsAnActiveAdministrator,
  assertPersonWithinActorRights,
  assertRoleGrantWithinActorRights,
  lockPeople,
  personAboveActorRights,
  type PersonChange,
  roleGrantActorOf,
} from '../roles/role-grant-ceiling';

function canViewUserAdministration(req: any): boolean {
  return req?.isAdmin === true || req?.permissionLevel === 'admin';
}

const USER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The `:id` of a user route. `/users/me` is not a route (the current user is `/auth/me`): a name
 * that is not an id answers 404 instead of a database cast error.
 */
function userIdParam(id: string): string {
  if (!USER_ID_RE.test(String(id || ''))) throw new NotFoundException('User not found');
  return id;
}

function hasField(body: any, field: string): boolean {
  return !!body && Object.prototype.hasOwnProperty.call(body, field);
}

/** `role_ids` of `POST /users` and `PATCH /users/:id`: a list of role ids, anything else refused (never read as "no role"). */
function assertRoleIdList(raw: unknown) {
  if (!Array.isArray(raw) || raw.some((rid: unknown) => typeof rid !== 'string' || !USER_ID_RE.test(rid))) {
    throw new BadRequestException({ code: 'ROLE_IDS_INVALID', message: 'role_ids must be a list of role ids.' });
  }
}

function toUserLookup(user: User | null | undefined) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    first_name: user.first_name,
    last_name: user.last_name,
    status: user.status,
  };
}

@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly svc: UsersService,
    private readonly deleteSvc: UsersDeleteService,
    @InjectRepository(UserRole)
    private readonly userRoleRepo: Repository<UserRole>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'reader')
  list(@Query() query: any, @Req() req: any) {
    return this.svc.list(query, {
      manager: req?.queryRunner?.manager,
      adminView: canViewUserAdministration(req),
      // The data-access column (spec §7.4) is for unscoped users administrators only.
      dataAccessView: canViewUserAdministration(req) && req?.dataAccessMode === 'all',
      roleGrant: roleGrantActorOf(req),
    });
  }

  // What a delete of `ids` would refuse, asked before the confirmation.
  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  @Post('delete-check')
  deleteCheck(@Body() body: { ids?: unknown }, @Req() req: any) {
    return this.deleteSvc.deleteCheck(Array.isArray(body?.ids) ? body.ids : [], req.user?.sub ?? null, {
      manager: req?.queryRunner?.manager,
      roleGrant: roleGrantActorOf(req),
    });
  }

  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  @Delete('bulk')
  bulkDelete(@Body() body: { ids: string[] }, @Req() req: any) {
    const ids: string[] = Array.isArray(body?.ids) ? body.ids : [];
    return this.deleteSvc.bulkDelete(ids, req.user?.sub ?? null, { manager: req?.queryRunner?.manager, roleGrant: roleGrantActorOf(req) });
  }

  @Get('export')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async export(
    @Query('scope') scope: 'template' | 'data' = 'data',
    @Query('language') languageRaw: string | undefined,
    @Query() query: any,
    @Res() res: Response,
    @Req() req: any,
  ) {
    const language = await languageOf(req?.queryRunner?.manager, req.tenant.id, req.user?.sub ?? null, languageRaw);
    const format = csvExportFormat(query?.format, scope);
    const file = await this.svc.exportCsv(scope, { manager: req?.queryRunner?.manager, language, listQuery: exportListQuery(query), format });
    res.send(await csvExportBody(res, file));
  }

  // Every person picker: names only (see common/lookup). Readable from every page that picks a person.
  @Get('lookup')
  @UseGuards(PermissionGuard)
  @RequireAnyLevel(USER_LOOKUP_READERS)
  lookup(@Query() query: any, @Tenant() ctx: TenantRequest) {
    // A role that only reads a picking page gets the chosen labels (`ids`), not the list.
    assertLookupSearch(USER_LOOKUP_ACCESS, ctx, query);
    return lookupReference({ manager: ctx.manager, tenantId: ctx.tenantId }, USER_LOOKUP, query);
  }

  @Get(':id')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'reader')
  async getById(@Param('id') id: string, @Req() req: any) {
    const user = await this.svc.findById(userIdParam(id), { manager: req?.queryRunner?.manager });
    if (!user) return null;
    if (!canViewUserAdministration(req)) return toUserLookup(user);
    // Whether the reader may change this person (the dialog opens read-only otherwise).
    const aboveOwnRights = await personAboveActorRights(req?.queryRunner?.manager ?? this.userRepo.manager, roleGrantActorOf(req), user.id);
    return { ...user, password_hash: undefined, above_own_rights: aboveOwnRights };
  }

  @ReservedToUnscopedDataAccess()
  @Post()
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async create(@Body() body: any, @Req() req: any) {
    const roleGrant = roleGrantActorOf(req);
    // The history names the person who creates.
    const actorUserId = req.user?.sub ?? null;
    if (!hasField(body, 'role_ids')) return this.svc.createUser(body, { manager: req?.queryRunner?.manager, roleGrant, actorUserId });
    // `role_ids`: all the roles of the new person, given with their profile in the same request
    // (the user dialog creates both at once, or neither), under the checks of `PUT /users/:id/roles`.
    // A refused role is refused before anything is written.
    assertRoleIdList(body.role_ids);
    const { role_ids: _roleIds, role_name: _roleName, ...profile } = body;
    const roleList = await this.readRoleList(null, body.role_ids, req);
    await assertRoleGrantWithinActorRights(req?.queryRunner?.manager ?? this.userRepo.manager, roleGrant, null, roleList.roleIds);
    const created = await this.svc.createUser(
      { ...profile, role_id: roleList.mainRoleId },
      { manager: req?.queryRunner?.manager, roleGrant, actorUserId },
    );
    await writePersonRoles(req?.queryRunner?.manager ?? this.userRepo.manager, this.audit, created.id, roleList, actorUserId);
    return { ...created, role_id: roleList.mainRoleId };
  }

  @Patch('me')
  updateMe(@Body() body: any, @Req() req: any) {
    const userId = req.user?.sub;
    return this.svc.updateUser(
      userId,
      body,
      { actorUserId: userId, canManageUsers: false },
      { manager: req?.queryRunner?.manager },
    );
  }

  @ReservedToUnscopedDataAccess()
  @Patch(':id')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'member')
  async update(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    const userId = userIdParam(id);
    const canManageUsers = req.isAdmin === true || req.permissionLevel === 'admin';
    const manager = req?.queryRunner?.manager ?? this.userRepo.manager;
    const has = (field: string) => hasField(body, field);
    // `role_ids`: all the roles of the person, set with the profile in the same request (the user
    // dialog saves both at once, or neither).
    if (has('role_ids')) assertRoleIdList(body.role_ids);
    // The person's row is locked before their rights are read (see lockPeople).
    await lockPeople(manager, [userId]);
    let roleIds: string[] | null = canManageUsers && has('role_ids') ? body.role_ids : null;
    // `role_id` alone replaces the main role: the former one goes, the additional roles stay.
    if (canManageUsers && !roleIds && body?.role_id) {
      const person = await manager.getRepository(User).findOne({ where: { id: userId }, select: { id: true, role_id: true } });
      if (person && (person.role_id !== body.role_id || (await peopleHoldingAFormerMainRole(manager, [userId])).has(userId))) {
        const main = await manager.getRepository(Role).findOne({ where: { id: body.role_id } });
        if (!main) throw roleNotFound();
        roleIds = withMainRole(main, (await readAdditionalRoleIds(manager, [userId])).get(userId) ?? []);
      }
    }
    const roleList = roleIds ? await this.readRoleList(userId, roleIds, req) : null;
    // A person does not change a person who has more rights than they do (their own profile aside).
    if (canManageUsers && userId !== req.user?.sub) {
      await assertPersonWithinActorRights(manager, roleGrantActorOf(req), userId);
    }
    if (canManageUsers && body?.role_id) {
      await assertRoleGrantWithinActorRights(manager, roleGrantActorOf(req), userId, [body.role_id]);
    }
    if (roleList) {
      await assertRoleGrantWithinActorRights(manager, roleGrantActorOf(req), userId, roleList.roleIds);
    }
    // The workspace keeps an enabled Administrator: the status or the roles of the last one stay.
    if (canManageUsers && (has('status') || roleList)) {
      const change: PersonChange = { userId };
      if (has('status')) change.status = body.status;
      if (roleList) change.roleIds = roleList.roleIds;
      await assertKeepsAnActiveAdministrator(manager, [change]);
    }
    // The main role is written with the other roles (`writePersonRoles`), never with the profile, so
    // its one change is said once. With `role_ids`, it is the first of them.
    const { role_id: _mainRole, ...withoutMainRole } = body ?? {};
    const saved = await this.svc.updateUser(
      userId,
      roleList ? withoutMainRole : body,
      { actorUserId: req.user?.sub ?? null, canManageUsers },
      { manager: req?.queryRunner?.manager },
    );
    if (!roleList) return saved;
    await writePersonRoles(manager, this.audit, userId, roleList, req.user?.sub ?? null);
    return { ...saved, role_id: roleList.mainRoleId };
  }

  /**
   * The roles a request sets on `userId` (`PUT /users/:id/roles`, `role_ids` of `PATCH /users/:id`;
   * null for the person `POST /users` creates), checked before anything is written: an empty list
   * falls back to the Contact system role, and a person does not take away their own last role.
   * Contact is no role (see `person-roles.ts`): it is taken out of the list.
   */
  private async readRoleList(userId: string | null, raw: unknown, req: any): Promise<{ roleIds: string[]; mainRoleId: string }> {
    const manager = req?.queryRunner?.manager;
    const roleRepo = manager ? manager.getRepository(Role) : this.roleRepo;
    const userRepo = manager ? manager.getRepository(User) : this.userRepo;
    // Empty list is allowed: the user keeps no app access and falls back to
    // the Contact system role (same state as a freshly provisioned SSO user).
    // A role named twice counts once (the first place keeps the order: the first role is the main one).
    const requested: string[] = Array.isArray(raw) ? [...new Set(raw as string[])] : [];
    // Validate all roles exist
    const roles = requested.length > 0 ? await roleRepo.find({ where: requested.map(rid => ({ id: rid })) }) : [];
    if (roles.length !== requested.length) throw roleNotFound();
    const contactIds = new Set(roles.filter(isContactRole).map((role: Role) => role.id));
    const roleIds = requested.filter((id) => !contactIds.has(id));
    if (roleIds.length === 0 && req.user?.sub === userId) {
      throw new BadRequestException({ code: 'OWN_LAST_ROLE', message: OWN_LAST_ROLE_MESSAGE });
    }
    if (userId && !(await userRepo.findOne({ where: { id: userId } }))) throw new BadRequestException('User not found');
    // Legacy role_id column is NOT NULL: first role, or the Contact system
    // role when the list is empty (no roles = no access -> pending).
    let mainRoleId = roleIds[0];
    if (!mainRoleId) {
      const contact = await roleRepo.findOne({ where: { role_name: 'Contact' } as any });
      if (!contact) throw new BadRequestException('Cannot clear roles: the Contact system role is missing.');
      mainRoleId = contact.id;
    }
    return { roleIds, mainRoleId };
  }

  @ReservedToUnscopedDataAccess()
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @ImportRoute('users')
  @Post('import')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  @UseInterceptors(FileInterceptor('file', csvImportMulterOptions))
  async import(
    @UploadedFile() file: Express.Multer.File,
    @Query('dryRun') dryRunRaw: string,
    @Query('language') languageRaw: string | undefined,
    @Query('dateOrder') dateOrderRaw: string | undefined,
    @Query('decimalMark') decimalMarkRaw: string | undefined,
    @Req() req: any,
  ) {
    const dryRun = String(dryRunRaw ?? 'true').toLowerCase() !== 'false';
    const language = await languageOf(req?.queryRunner?.manager, req.tenant.id, req.user?.sub ?? null, languageRaw);
    return this.svc.importCsv(
      {
        file,
        dryRun,
        userId: req.user?.sub ?? null,
        language,
        dateOrder: parseDateOrder(dateOrderRaw),
        decimalMark: parseDecimalMark(decimalMarkRaw),
        roleGrant: roleGrantActorOf(req),
      },
      { manager: req?.queryRunner?.manager },
    );
  }

  // Seat-controlled status endpoints (Admin only)
  @ReservedToUnscopedDataAccess()
  @Post(':id/enable')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async enable(@Param('id') id: string, @Req() req: any) {
    return this.svc.enableUser(id, req.user?.sub ?? null, { manager: req?.queryRunner?.manager, roleGrant: roleGrantActorOf(req) });
  }

  @ReservedToUnscopedDataAccess()
  @Post(':id/disable')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async disable(@Param('id') id: string, @Req() req: any) {
    return this.svc.disableUser(id, req.user?.sub ?? null, { manager: req?.queryRunner?.manager, roleGrant: roleGrantActorOf(req) });
  }

  /**
   * Makes a person's account local: its Microsoft link is removed, a password it holds stays, and
   * "Forgot password" works for it. For an account linked to the wrong Microsoft account.
   */
  @ReservedToUnscopedDataAccess()
  @Post(':id/unlink-microsoft')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async unlinkMicrosoft(@Param('id') id: string, @Req() req: any) {
    return this.svc.unlinkExternalSignIn(userIdParam(id), req.user?.sub ?? null, {
      manager: req?.queryRunner?.manager,
      roleGrant: roleGrantActorOf(req),
    });
  }

  @ReservedToUnscopedDataAccess()
  @InvitationRateLimit()
  @Post(':id/invite')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async invite(@Param('id') id: string, @Req() req: any, @Body() body?: { sign_in?: unknown }) {
    if (!Features.EMAIL_ENABLED) throwFeatureDisabled('email');
    const signIn = parseInviteSignIn(body?.sign_in);
    const baseUrl = resolveAppBaseUrl(req);
    // The invitation is committed before its e-mail waits on the mail queue (see inviteUser).
    return this.svc.inviteUser(id, req.user?.sub ?? null, baseUrl, {
      manager: req?.queryRunner?.manager,
      roleGrant: roleGrantActorOf(req),
      commitThenRun: createRequestCommitThenRun(req),
      signIn,
    });
  }

  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  @Delete(':id')
  async delete(@Param('id') id: string, @Req() req: any) {
    return this.deleteSvc.deleteUser(userIdParam(id), req.user?.sub ?? null, { manager: req?.queryRunner?.manager, roleGrant: roleGrantActorOf(req) });
  }

  // Per-user page permissions removed: permissions are now role-based

  // Multi-role management endpoints
  @Get(':id/roles')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async getUserRoles(@Param('id') id: string, @Req() req: any) {
    const userId = userIdParam(id);
    return { items: await readPersonRoles(req?.queryRunner?.manager ?? this.userRoleRepo.manager, userId) };
  }

  @ReservedToUnscopedDataAccess()
  @Put(':id/roles')
  @UseGuards(PermissionGuard)
  @RequireLevel('users', 'admin')
  async setUserRoles(
    @Param('id') id: string,
    @Body() body: { role_ids: string[] },
    @Req() req: any,
  ) {
    const userId = userIdParam(id);
    const manager = req?.queryRunner?.manager;
    // The person's row is locked before their rights are read (see lockPeople).
    await lockPeople(manager ?? this.userRoleRepo.manager, [userId]);
    const list = await this.readRoleList(userId, body?.role_ids, req);

    // A person does not change the roles of a person who has more rights than they do, and a role
    // the person does not hold yet stays within the rights of the one who gives it.
    await assertPersonWithinActorRights(manager ?? this.userRoleRepo.manager, roleGrantActorOf(req), userId);
    await assertRoleGrantWithinActorRights(manager ?? this.userRoleRepo.manager, roleGrantActorOf(req), userId, list.roleIds);
    // The workspace keeps an enabled Administrator.
    await assertKeepsAnActiveAdministrator(manager ?? this.userRoleRepo.manager, [{ userId, roleIds: list.roleIds }]);

    await writePersonRoles(manager ?? this.userRoleRepo.manager, this.audit, userId, list, req.user?.sub ?? null);

    return this.getUserRoles(userId, req);
  }
}
