import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import { User } from './user.entity';
import { Role } from '../roles/role.entity';
import { RolesService } from '../roles/roles.service';
import { isReservedRoleName, isSystemRoleName, storedRoleName } from '../roles/system-roles';
import { UserRole } from './user-role.entity';
import { accountOfAddress, addressKey } from './account-address';
import { OWN_LAST_ROLE_MESSAGE, peopleHoldingAFormerMainRole, readAdditionalRoleIds, withMainRole, writePersonRoles } from './person-roles';
import * as argon2 from 'argon2';
import { parsePagination, parseExportPagination } from '../common/pagination';
import { orderListQuery, textSortKey } from '../common/list-sort';

const USER_TEXT_SORTS = new Set(['email', 'first_name', 'last_name', 'job_title']);
const AI_USER_TEXT_SORTS = new Set([
  'display_name', 'email', 'first_name', 'last_name', 'job_title', 'company_name', 'department_name',
  'primary_role_name', 'team_name', 'contributor_profile',
]);
import {
  buildQuickSearchConditions,
  compileAgFilterCondition,
  createParamNameGenerator,
  FilterTargetConfig,
  isExcludeSetModel,
  normalizeAgFilterModel,
} from '../common/ag-grid-filtering';
import { compileUserListFilters } from './users-list-filters';
import { userAssignedRolesSql, userDataAccessModeSql } from './user-access-sql';
import { AuditService, writeAuditLogs } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
// import { PermissionsService, PermissionLevel } from '../permissions/permissions.service';
import { Company } from '../companies/company.entity';
import { Department } from '../departments/department.entity';
import { EmailService } from '../email/email.service';
import {
  createPasswordResetToken as buildPasswordResetToken,
  getInviteLinkTtl,
} from '../auth/password-reset.util';
import { linkTtlMinutes } from '../auth/token-ttl.util';
import { PasswordResetToken } from '../auth/password-reset-token.entity';
import { LINK_CONFIRMATION_HASH_PREFIX } from '../auth/entra-link-confirmation';
import { RefreshToken } from '../auth/refresh-token.entity';
import { Tenant } from '../tenants/tenant.entity';
import { type InviteSignIn, tenantSignsInWithEntra } from './invite-sign-in';
import { RolePermission } from '../permissions/role-permission.entity';
import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';
import type { CommitThenRunFn } from '../common/import-connection';
import { appUrlNotConfigured } from '../common/url';
import {
  cellText,
  clearRefusals,
  CsvDateOrder,
  CsvLanguage,
  DecimalMark,
  keepsStoredValue,
  readMasterDataFile,
  rowError,
  rowProblemErrors,
  storedRecordValues,
} from '../common/csv-sheet';
import { sameStoredValues } from '../common/csv-sheet/unchanged';
import { uploadedBytes } from '../common/upload';
import { ListExportCell, ListExportFile, writeListExport } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';
import { mapDatabaseError, sqlStateOf } from '../common/filters/database-error.mapping';
import { DEPARTMENT_PAIR, givenMembership, listParents, nameInOtherParents, settleRecordMembership } from '../common/record-membership';
import {
  assertKeepsAnActiveAdministrator,
  assertPersonWithinActorRights,
  LAST_ADMINISTRATOR_MESSAGE,
  lastActiveAdministratorsLeaving,
  lockPeople,
  assertRoleGrantWithinActorRights,
  PERSON_ABOVE_OWN_RIGHTS_MESSAGE,
  peopleAboveActorRights,
  personAboveActorRights,
  RoleGrantActor,
} from '../roles/role-grant-ceiling';

const SUPPORTED_USER_LOCALES = ['en', 'fr', 'de', 'es'] as const;
const SELF_SERVICE_FIELDS = ['first_name', 'last_name', 'job_title', 'business_phone', 'mobile_phone', 'locale'] as const;
const ADMIN_FIELDS = [...SELF_SERVICE_FIELDS, 'email', 'status', 'company_id', 'department_id', 'role_id'] as const;

type UpdateUserField = (typeof ADMIN_FIELDS)[number];
type UpdateUserActor =
  | {
      actorUserId?: string | null;
      canManageUsers?: boolean;
    }
  | string
  | null
  | undefined;

type AiUserQueryOpts = {
  manager?: EntityManager;
  tenantId?: string;
  /**
   * The caller administers users and their own access is not limited, as the users list's access
   * column: each row then carries every role of the user and their effective data-access mode, and
   * the quick search looks in the administration fields too (job, role, company, department, team,
   * expertise). Otherwise it looks in the name and the email only, as the users list for a reader.
   */
  accessView?: boolean;
  /** These users only: the detail of a person reads the list's columns for that one row. */
  ids?: string[];
};

/**
 * A filter on every role a user holds (primary or additional): the user matches when one of their
 * roles does; in exclude mode, when none does.
 */
function compileAiUserRolesFilter(rawModel: any, nextParam: () => string): { sql: string; params: Record<string, any> } | null {
  const model = normalizeAgFilterModel(rawModel);
  const exclude = isExcludeSetModel(model);
  // In exclude mode the condition is the include one, negated around the whole set of roles.
  const { mode: _mode, ...stripped } = model ?? {};
  const include = exclude ? stripped : model;
  const condition = compileAgFilterCondition(include, { expression: 'held_role.role_name', dataType: 'string' }, nextParam);
  if (!condition) return null;
  const held = `EXISTS (
    SELECT 1
      FROM ${userAssignedRolesSql('u')} held_assigned
      JOIN roles held_role ON held_role.id = held_assigned.role_id AND held_role.tenant_id = u.tenant_id
     WHERE ${condition.sql}
  )`;
  return { sql: exclude ? `NOT ${held}` : held, params: condition.params };
}

const buildAiUserDisplayNameSql = (alias: string): string =>
  `COALESCE(NULLIF(TRIM(CONCAT(${alias}.first_name, ' ', ${alias}.last_name)), ''), ${alias}.email)`;

const buildAiUserExpertiseSql = (configAlias: string): string =>
  `COALESCE((
    SELECT string_agg(DISTINCT area.value, ', ' ORDER BY area.value)
    FROM jsonb_array_elements_text(COALESCE(${configAlias}.areas_of_expertise, '[]'::jsonb)) area(value)
  ), '')`;

const AI_USER_CONTRIBUTOR_PROFILE_SQL = `CASE WHEN tmc.id IS NULL THEN 'not_configured' ELSE 'configured' END`;

export const USER_EMAIL_TAKEN_MESSAGE = 'A person already has this e-mail address.';

/** 409 `USER_EMAIL_TAKEN`: a new person with the address of an existing one. */
export function userEmailTaken(): ConflictException {
  return new ConflictException({ statusCode: 409, error: 'Conflict', code: 'USER_EMAIL_TAKEN', message: USER_EMAIL_TAKEN_MESSAGE });
}

export const ROLE_NOT_FOUND_MESSAGE = 'This role does not exist.';

/** 400 `ROLE_NOT_FOUND`: a new person named with a role the workspace does not have. */
export function roleNotFound(): BadRequestException {
  return new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'ROLE_NOT_FOUND', message: ROLE_NOT_FOUND_MESSAGE });
}

export const USER_EMAIL_REQUIRED_MESSAGE = 'An email address is required.';

/** 400 `USER_EMAIL_REQUIRED`: a new person with no address, or one that is not text. */
export function userEmailRequired(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'USER_EMAIL_REQUIRED',
    field: 'email',
    message: USER_EMAIL_REQUIRED_MESSAGE,
  });
}

/** The shape of an address, the one the people file reads (`importCsv`), for the same fault and the same words. */
function isPersonAddress(value: string) {
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@')) return false;
  const dot = value.indexOf('.', at + 2);
  return dot >= 0 && dot < value.length - 1;
}

/** 400 `CSV_EMAIL_INVALID`: a new person whose address is not one, as the people file refuses it. */
export function personEmailNotAnAddress(email: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'CSV_EMAIL_INVALID',
    field: 'email',
    message: 'email must be valid',
    params: { value: email },
  });
}

// A new address has no row to lock. Claim its case-insensitive key until commit, before
// checking availability in a fresh statement. Existing people are always locked first.
// Imports take the keys in a common order, even when two files reverse the rows.
async function claimAddresses(manager: EntityManager, addresses: string[]) {
  if (!addresses.length) return;
  await manager.query(
    `SELECT pg_advisory_xact_lock(key)
       FROM (SELECT DISTINCT hashtextextended('person-email:' || app_current_tenant()::text || ':' || lower(address), 0) AS key
               FROM unnest($1::text[]) AS file(address) ORDER BY key) AS claims`,
    [addresses],
  );
}

/**
 * The address a request gives for a person, read before anything is written and in the same words for
 * whoever writes it: `createUser` (the route, the Microsoft sign-in, the trial activation, the sample
 * data) and `updateUser`, which passes the person being changed so that their own address comes back.
 * Nothing is put in form: the address is stored as it is written, and only compared without regard to
 * case, so the same address in another case is one address and not another person.
 */
async function assertPersonEmailFree(repo: Repository<User>, email: unknown, exceptUserId?: string): Promise<void> {
  const value = typeof email === 'string' ? email : '';
  if (!value.trim()) throw userEmailRequired();
  if (!isPersonAddress(value)) throw personEmailNotAnAddress(value);
  // The address of an existing person, whatever their status and in any case, is refused and that
  // person left as they are. A caller that finds or creates looks the person up first (Microsoft
  // sign-in, the sample data script).
  await claimAddresses(repo.manager, [value]);
  const lookup = repo
    .createQueryBuilder('u')
    .select('u.id')
    .where('u.tenant_id = app_current_tenant()')
    .andWhere('lower(btrim(u.email)) = lower(:email)', { email: value });
  const existing = exceptUserId ? await lookup.andWhere('u.id <> :exceptUserId', { exceptUserId }).getOne() : await lookup.getOne();
  if (existing) throw userEmailTaken();
}

const INVITATION_EMAIL_NOT_SENT_MESSAGE = 'The invitation is saved, but its e-mail could not be sent. Send the invitation again.';

/** 503 `INVITATION_EMAIL_NOT_SENT`: the invitation is committed, its e-mail failed. A proxy would replace a 502 by its own page. */
function invitationEmailNotSent(): ServiceUnavailableException {
  return new ServiceUnavailableException({ statusCode: 503, error: 'Service Unavailable', code: 'INVITATION_EMAIL_NOT_SENT', message: INVITATION_EMAIL_NOT_SENT_MESSAGE });
}

/** 400 `MICROSOFT_SIGN_IN_NOT_SET_UP`: a Microsoft invitation in a workspace without Microsoft sign-in. */
function microsoftSignInNotSetUp(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'MICROSOFT_SIGN_IN_NOT_SET_UP',
    message: 'Microsoft sign-in is not set up for this workspace.',
  });
}

/** 400 `SSO_SIGN_IN_NOT_SET_UP`: the same for a workspace without an OpenID Connect sign-in. */
function ssoNotSetUp(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'SSO_SIGN_IN_NOT_SET_UP',
    message: 'Single sign-on is not set up for this workspace.',
  });
}

/** The fields of one's own profile that Microsoft Entra writes (entra-directory-sync.util.ts); the language is not one. */
const DIRECTORY_FIELDS = ['first_name', 'last_name', 'job_title', 'business_phone', 'mobile_phone'] as const;

/**
 * A text of DIRECTORY_FIELDS as it is compared and stored: the spaces at both ends taken off
 * (`trim` takes every Unicode space and the byte order mark), and empty as null.
 */
const profileText = (value: unknown): unknown => (typeof value === 'string' ? value.trim() || null : value ?? null);

/** The DIRECTORY_FIELDS that `values` holds with another value than `existing` (both as `profileText`). */
function directoryFieldsChanged(existing: User, values: Record<string, unknown>): string[] {
  return DIRECTORY_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(values, field) && profileText(values[field]) !== profileText(existing[field]));
}

/**
 * Whether Microsoft Entra manages the DIRECTORY_FIELDS of `existing`: an Entra account in a
 * workspace that signs in with Entra (the condition of the person's record, UserDialog.tsx, and of
 * team-member-config.service.ts).
 */
async function managedByDirectory(manager: EntityManager, existing: User): Promise<boolean> {
  if (existing.external_auth_provider !== 'entra') return false;
  const rows: Array<{ sso_provider: string | null; sso_enabled: boolean | null }> = await manager.query(
    `SELECT sso_provider, sso_enabled FROM tenants WHERE id = $1`,
    [existing.tenant_id],
  );
  return rows[0]?.sso_provider === 'entra' && rows[0]?.sso_enabled === true;
}

/**
 * The DIRECTORY_FIELDS a request or an import row would change on an account Microsoft Entra
 * manages (`managedByDirectory`), whoever sends it: the person, a users administrator, a users
 * import. A field sent with its stored value is no change. Empty for an account it does not manage.
 */
async function directoryFieldsRefused(manager: EntityManager, existing: User, values: Record<string, unknown>): Promise<string[]> {
  const changed = directoryFieldsChanged(existing, values);
  return changed.length > 0 && await managedByDirectory(manager, existing) ? changed : [];
}

const PROFILE_FIELD_FROM_ENTRA_MESSAGE = 'This field comes from Microsoft Entra and cannot be changed here.';

/** 403 `PROFILE_FIELD_FROM_ENTRA` when `body` changes a field the directory writes (`directoryFieldsRefused`). */
async function assertNoDirectoryFieldChange(manager: EntityManager, existing: User, body: Record<string, unknown>): Promise<void> {
  if ((await directoryFieldsRefused(manager, existing, body)).length > 0) {
    throw new ForbiddenException({ code: 'PROFILE_FIELD_FROM_ENTRA', message: PROFILE_FIELD_FROM_ENTRA_MESSAGE });
  }
}

/** A user as written to the audit log: a copy without its password hash or MFA secret. */
export function userAuditSnapshot(user: Partial<User>): Record<string, unknown> {
  const snapshot: Record<string, unknown> = { ...user };
  delete snapshot.password_hash;
  delete snapshot.mfa_secret;
  return snapshot;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly repo: Repository<User>,
    @InjectRepository(Company)
    private readonly companies: Repository<Company>,
    @InjectRepository(Department)
    private readonly departments: Repository<Department>,
    private readonly rolesService: RolesService,
    private readonly billingService: BillingService,
    // private readonly permsService: PermissionsService,
    private readonly emailService: EmailService,
    private readonly audit?: AuditService,
    @InjectRepository(PasswordResetToken)
    private readonly passwordResetTokens?: Repository<PasswordResetToken>,
  ) {}

  private getRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(User) : this.repo;
  }

  private buildAiUserBaseQuery(query: any, opts?: AiUserQueryOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(User);
    const tenantId = String(opts?.tenantId || '').trim();
    const { page, limit, skip, sort, status, q, filters } = parsePagination(query, {
      field: 'last_name',
      direction: 'ASC',
    });
    const fm = filters && typeof filters === 'object' ? filters : undefined;
    const nextParam = createParamNameGenerator('u');

    type Target = FilterTargetConfig;
    const displayNameSql = buildAiUserDisplayNameSql('u');
    const expertiseSql = buildAiUserExpertiseSql('tmc');
    const targets: Record<string, Target> = {
      email: { expression: 'u.email', dataType: 'string' },
      first_name: { expression: 'u.first_name', dataType: 'string' },
      last_name: { expression: 'u.last_name', dataType: 'string' },
      status: { expression: 'u.status', dataType: 'string' },
      job_title: { expression: 'u.job_title', dataType: 'string' },
      locale: { expression: 'u.locale', dataType: 'string' },
      company_name: {
        expression: 'u.company_id',
        textExpression: `COALESCE(c.name, '')`,
        dataType: 'string',
      },
      department_name: {
        expression: 'u.department_id',
        textExpression: `COALESCE(d.name, '')`,
        dataType: 'string',
      },
      primary_role_name: {
        expression: 'u.role_id',
        textExpression: `COALESCE(r.role_name, '')`,
        dataType: 'string',
      },
      team_name: {
        expression: 'tmc.team_id',
        textExpression: `COALESCE(pt.name, '')`,
        dataType: 'string',
      },
      contributor_profile: {
        expression: AI_USER_CONTRIBUTOR_PROFILE_SQL,
        textExpression: AI_USER_CONTRIBUTOR_PROFILE_SQL,
        dataType: 'string',
      },
      project_availability: {
        expression: 'tmc.project_availability',
        numericExpression: 'tmc.project_availability',
        dataType: 'number',
      },
      areas_of_expertise: {
        expression: 'u.id',
        textExpression: expertiseSql,
        dataType: 'string',
      },
      // The effective mode: a user holding the Administrator role reads `all` whatever is stored.
      data_access: {
        expression: userDataAccessModeSql('u'),
        dataType: 'string',
      },
    };

    const qb = repo.createQueryBuilder('u')
      .leftJoin('roles', 'r', 'r.id = u.role_id AND r.tenant_id = u.tenant_id')
      .leftJoin('companies', 'c', 'c.id = u.company_id AND c.tenant_id = u.tenant_id')
      .leftJoin('departments', 'd', 'd.id = u.department_id AND d.tenant_id = u.tenant_id')
      .leftJoin('portfolio_team_member_configs', 'tmc', 'tmc.user_id = u.id AND tmc.tenant_id = u.tenant_id')
      .leftJoin('portfolio_teams', 'pt', 'pt.id = tmc.team_id AND pt.tenant_id = u.tenant_id');

    if (tenantId) {
      qb.andWhere('u.tenant_id = :tenantId', { tenantId });
    }

    if (opts?.ids) {
      qb.andWhere('u.id = ANY(:aiUserIds::uuid[])', { aiUserIds: opts.ids });
    }

    if (status) {
      qb.andWhere('u.status = :status', { status });
    }

    if (fm) {
      for (const [field, model] of Object.entries(fm)) {
        if (field === 'roles') {
          const held = compileAiUserRolesFilter(model, nextParam);
          if (held) qb.andWhere(new Brackets((sub) => sub.where(held.sql, held.params)));
          continue;
        }
        const target = targets[field];
        if (!target) continue;
        const condition = compileAgFilterCondition(model, target, nextParam);
        if (!condition) continue;
        qb.andWhere(new Brackets((sub) => sub.where(condition.sql, condition.params)));
      }
    }

    // A word finds a person by a field the caller may read only: the name and the email, plus the
    // administration fields for the administration view.
    const quickSearchExpressions = opts?.accessView
      ? [
        displayNameSql,
        'u.email',
        `COALESCE(u.job_title, '')`,
        `COALESCE(r.role_name, '')`,
        `COALESCE(c.name, '')`,
        `COALESCE(d.name, '')`,
        `COALESCE(pt.name, '')`,
        expertiseSql,
      ]
      : [displayNameSql, 'u.email'];
    const quickSearch = q ? buildQuickSearchConditions(q, quickSearchExpressions, nextParam) : [];
    if (quickSearch.length > 0) {
      qb.andWhere(new Brackets((sub) => {
        quickSearch.forEach((condition, index) => {
          if (index === 0) sub.where(condition.sql, condition.params);
          else sub.orWhere(condition.sql, condition.params);
        });
      }));
    }

    return { qb, page, limit, skip, sort };
  }

  async listForAi(query: any, opts?: AiUserQueryOpts) {
    const { qb, page, limit, skip, sort } = this.buildAiUserBaseQuery(query, opts);
    const total = await qb.clone().getCount();

    const displayNameSql = buildAiUserDisplayNameSql('u');
    const expertiseSql = buildAiUserExpertiseSql('tmc');
    const sortFieldMap: Record<string, string> = {
      display_name: displayNameSql,
      email: 'u.email',
      first_name: 'u.first_name',
      last_name: 'u.last_name',
      status: 'u.status',
      job_title: 'u.job_title',
      company_name: 'c.name',
      department_name: 'd.name',
      primary_role_name: 'r.role_name',
      locale: 'u.locale',
      team_name: 'pt.name',
      contributor_profile: AI_USER_CONTRIBUTOR_PROFILE_SQL,
      project_availability: 'tmc.project_availability',
      created_at: 'u.created_at',
      updated_at: 'u.updated_at',
    };
    const rawSortField = sortFieldMap[sort.field] ?? 'u.last_name';
    // Text alphabetically, case and accents ignored (`textSortKey`).
    const sortField = AI_USER_TEXT_SORTS.has(sort.field in sortFieldMap ? sort.field : 'last_name')
      ? (await textSortKey(qb.connection.manager))(rawSortField)
      : rawSortField;

    const items = await qb
      .clone()
      .select('u.id', 'id')
      .addSelect('u.first_name', 'first_name')
      .addSelect('u.last_name', 'last_name')
      .addSelect('u.email', 'email')
      .addSelect('u.job_title', 'job_title')
      .addSelect('u.locale', 'locale')
      .addSelect('u.status', 'status')
      .addSelect('u.created_at', 'created_at')
      .addSelect('u.updated_at', 'updated_at')
      .addSelect('c.name', 'company_name')
      .addSelect('d.name', 'department_name')
      .addSelect('r.role_name', 'primary_role_name')
      .addSelect('u.role_id', 'role_id')
      .addSelect('pt.name', 'team_name')
      .addSelect('tmc.project_availability', 'project_availability')
      .addSelect(AI_USER_CONTRIBUTOR_PROFILE_SQL, 'contributor_profile')
      .addSelect(expertiseSql, 'areas_of_expertise')
      .addSelect(displayNameSql, 'display_name')
      .orderBy(sortField, sort.direction, 'NULLS LAST')
      // A tie-break on another expression: one on u.email would replace the email sort itself.
      .addOrderBy('u.id', 'ASC')
      .offset(skip)
      .limit(limit)
      .getRawMany();

    // Every role and the effective mode, read as the users list reads them for its access column.
    if (opts?.accessView && items.length > 0) {
      const mg = opts?.manager ?? this.repo.manager;
      const pageUsers = items.map((row: any) => ({ id: row.id, role_id: row.role_id ?? null, role_name: row.primary_role_name ?? null }));
      const { rolesByUser, adminRoleIds } = await this.readUsersRoles(mg, pageUsers);
      const modes = await this.readDataAccessModes(mg, pageUsers, rolesByUser, adminRoleIds);
      for (const row of items) {
        row.roles = (rolesByUser.get(row.id) ?? []).map((role) => role.name).filter((name): name is string => !!name);
        row.data_access = modes.get(row.id)?.mode ?? 'all';
      }
    }

    return { items, total, page, limit };
  }

  async listIdsForAi(query: any, opts?: AiUserQueryOpts): Promise<{ ids: string[]; total: number }> {
    const { qb } = this.buildAiUserBaseQuery(query, opts);
    const rows = await qb
      .clone()
      .select('u.id', 'id')
      .orderBy('u.id', 'ASC')
      .getRawMany();
    const ids = rows.map((row: any) => row.id);
    return { ids, total: ids.length };
  }

  async listFilterValuesForAi(query: any, opts?: AiUserQueryOpts): Promise<Record<string, Array<string | null>>> {
    const mg = opts?.manager ?? this.repo.manager;
    const tenantId = String(opts?.tenantId || '').trim() || null;
    const rawFields = String(query?.fields || query?.field || '').split(',').map((field) => field.trim()).filter(Boolean);
    const result: Record<string, Array<string | null>> = {};

    for (const field of rawFields) {
      if (field === 'company_name') {
        const rows = await mg.query(
          `SELECT DISTINCT c.name AS value
           FROM users u
           LEFT JOIN companies c ON c.id = u.company_id AND c.tenant_id = u.tenant_id
           WHERE u.tenant_id = COALESCE($1, app_current_tenant())
           ORDER BY value ASC NULLS LAST`,
          [tenantId],
        );
        result[field] = rows.map((row: any) => row.value ?? null);
        continue;
      }
      if (field === 'department_name') {
        const rows = await mg.query(
          `SELECT DISTINCT d.name AS value
           FROM users u
           LEFT JOIN departments d ON d.id = u.department_id AND d.tenant_id = u.tenant_id
           WHERE u.tenant_id = COALESCE($1, app_current_tenant())
           ORDER BY value ASC NULLS LAST`,
          [tenantId],
        );
        result[field] = rows.map((row: any) => row.value ?? null);
        continue;
      }
      if (field === 'primary_role_name') {
        const rows = await mg.query(
          `SELECT DISTINCT r.role_name AS value
           FROM users u
           LEFT JOIN roles r ON r.id = u.role_id AND r.tenant_id = u.tenant_id
           WHERE u.tenant_id = COALESCE($1, app_current_tenant())
           ORDER BY value ASC NULLS LAST`,
          [tenantId],
        );
        result[field] = rows.map((row: any) => row.value ?? null);
        continue;
      }
      if (field === 'roles') {
        // Every role held by a user of the tenant, primary or additional.
        const rows = await mg.query(
          `SELECT DISTINCT held_role.role_name AS value
           FROM users u
           CROSS JOIN LATERAL ${userAssignedRolesSql('u')} held_assigned
           JOIN roles held_role ON held_role.id = held_assigned.role_id AND held_role.tenant_id = u.tenant_id
           WHERE u.tenant_id = COALESCE($1, app_current_tenant())
           ORDER BY value ASC NULLS LAST`,
          [tenantId],
        );
        result[field] = rows.map((row: any) => row.value ?? null);
        continue;
      }
      if (field === 'locale') {
        const rows = await mg.query(
          `SELECT DISTINCT u.locale AS value
           FROM users u
           WHERE u.tenant_id = COALESCE($1, app_current_tenant())
           ORDER BY value ASC NULLS LAST`,
          [tenantId],
        );
        result[field] = rows.map((row: any) => row.value ?? null);
        continue;
      }
      if (field === 'team_name') {
        const rows = await mg.query(
          `SELECT DISTINCT pt.name AS value
           FROM users u
           LEFT JOIN portfolio_team_member_configs tmc ON tmc.user_id = u.id AND tmc.tenant_id = u.tenant_id
           LEFT JOIN portfolio_teams pt ON pt.id = tmc.team_id AND pt.tenant_id = u.tenant_id
           WHERE u.tenant_id = COALESCE($1, app_current_tenant())
           ORDER BY value ASC NULLS LAST`,
          [tenantId],
        );
        result[field] = rows.map((row: any) => row.value ?? null);
        continue;
      }
      if (field === 'areas_of_expertise') {
        const rows = await mg.query(
          `SELECT DISTINCT area.value AS value
           FROM users u
           JOIN portfolio_team_member_configs tmc ON tmc.user_id = u.id AND tmc.tenant_id = u.tenant_id
           CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(tmc.areas_of_expertise, '[]'::jsonb)) area(value)
           WHERE u.tenant_id = COALESCE($1, app_current_tenant())
           ORDER BY value ASC NULLS LAST`,
          [tenantId],
        );
        result[field] = rows.map((row: any) => row.value ?? null);
        continue;
      }
      result[field] = [];
    }

    return result;
  }

  /**
   * Every role of these users, primary first, then the others in the order they were given; a user
   * without a row in `user_roles` holds their primary role alone. Also the ids of the Administrator
   * roles among them, and every role id seen. One query for the whole page: the users list's admin
   * columns, and the assistant's users family.
   */
  private async readUsersRoles(
    mg: EntityManager,
    users: Array<{ id: string; role_id: string | null; role_name: string | null }>,
  ): Promise<{
    rolesByUser: Map<string, Array<{ id: string; name: string | null }>>;
    adminRoleIds: Set<string>;
    allRoleIds: Set<string>;
  }> {
    const userRoles = await mg.getRepository(UserRole).find({
      where: { user_id: In(users.map((u) => u.id)) },
      relations: ['role'],
      order: { is_primary: 'DESC', created_at: 'ASC' },
    });
    const rolesByUser = new Map<string, Array<{ id: string; name: string | null }>>();
    const adminRoleIds = new Set<string>();
    const allRoleIds = new Set<string>();
    for (const u of users) {
      if (u.role_id) allRoleIds.add(u.role_id);
      if (u.role_id && (u.role_name ?? '').toLowerCase() === 'administrator') adminRoleIds.add(u.role_id);
    }
    for (const ur of userRoles) {
      allRoleIds.add(ur.role_id);
      const list = rolesByUser.get(ur.user_id) ?? [];
      list.push({ id: ur.role_id, name: ur.role?.role_name ?? null });
      rolesByUser.set(ur.user_id, list);
      if ((ur.role?.role_name ?? '').toLowerCase() === 'administrator') adminRoleIds.add(ur.role_id);
    }
    for (const u of users) {
      if (!rolesByUser.has(u.id)) rolesByUser.set(u.id, u.role_id ? [{ id: u.role_id, name: u.role_name }] : []);
    }
    return { rolesByUser, adminRoleIds, allRoleIds };
  }

  /**
   * The effective data-access mode of these users and, for a limited one, their node names (spec
   * §7.4): a user holding the Administrator role sees all data whatever the stored mode. Two
   * queries for the whole page. The users list's access column, and the assistant's users family.
   */
  private async readDataAccessModes(
    mg: EntityManager,
    users: Array<{ id: string; role_id: string | null }>,
    rolesByUser: Map<string, Array<{ id: string; name: string | null }>>,
    adminRoleIds: Set<string>,
  ): Promise<Map<string, { mode: 'all' | 'limited'; nodes: Array<{ type: 'all' | 'company' | 'cost_center'; name: string | null }> }>> {
    const pageIds = users.map((u) => u.id);
    const modes: Array<{ id: string; data_access_mode: string }> = await mg.query(
      `SELECT id, data_access_mode FROM users WHERE tenant_id = app_current_tenant() AND id = ANY($1::uuid[])`,
      [pageIds],
    );
    const modeById = new Map(modes.map((row) => [row.id, row.data_access_mode]));
    const nodeRows: Array<{
      user_id: string;
      node_type: string;
      company_name: string | null;
      cost_center_code: string | null;
      cost_center_name: string | null;
    }> = await mg.query(
      `SELECT n.user_id, n.node_type, co.name AS company_name,
              cc.code AS cost_center_code, cc.name AS cost_center_name
         FROM user_data_access_nodes n
         LEFT JOIN companies co ON co.tenant_id = n.tenant_id AND co.id = n.company_id
         LEFT JOIN cost_centers cc ON cc.tenant_id = n.tenant_id AND cc.id = n.cost_center_id
        WHERE n.tenant_id = app_current_tenant() AND n.user_id = ANY($1::uuid[])
        ORDER BY CASE n.node_type WHEN 'all' THEN 0 WHEN 'company' THEN 1 ELSE 2 END,
                 lower(co.name), lower(cc.code), n.id`,
      [pageIds],
    );
    const names = new Map<string, Array<{ type: 'all' | 'company' | 'cost_center'; name: string | null }>>();
    for (const row of nodeRows) {
      const list = names.get(row.user_id) ?? [];
      // The server sends the node type and its name, never a label: the screen writes
      // "Everything" for an `all` node (spec §7.4). `name` is null for `all`.
      if (row.node_type === 'company') list.push({ type: 'company', name: row.company_name ?? null });
      else if (row.node_type === 'cost_center') list.push({ type: 'cost_center', name: row.cost_center_name ?? row.cost_center_code ?? null });
      else list.push({ type: 'all', name: null });
      names.set(row.user_id, list);
    }
    const out = new Map<string, { mode: 'all' | 'limited'; nodes: Array<{ type: 'all' | 'company' | 'cost_center'; name: string | null }> }>();
    for (const u of users) {
      const roles = rolesByUser.get(u.id) ?? [];
      const isAdministrator = (!!u.role_id && adminRoleIds.has(u.role_id))
        || roles.some((role) => adminRoleIds.has(role.id)
          || (role.name ?? '').trim().toLowerCase() === 'administrator');
      const limited = modeById.get(u.id) === 'limited' && !isAdministrator;
      out.set(u.id, { mode: limited ? 'limited' : 'all', nodes: limited ? names.get(u.id) ?? [] : [] });
    }
    return out;
  }

  async list(query: any, opts?: { manager?: EntityManager; adminView?: boolean; exportAll?: boolean; dataAccessView?: boolean; roleGrant?: RoleGrantActor }) {
    const repo = this.getRepo(opts?.manager);
    const { page, limit, skip, sort, status, q, filters } = opts?.exportAll ? parseExportPagination(query) : parsePagination(query);
    const allowedSortFields = [
      'email', 'first_name', 'last_name', 'job_title', 'status', 'created_at', 'updated_at', 'last_login_at'
    ];
    // 'invited' is a users-only lifecycle status, so the shared pagination
    // parser does not know it; honour it here.
    const statusScope = String(query?.status ?? '').toLowerCase() === 'invited' ? 'invited' : status;
    const nextParam = createParamNameGenerator('uf');
    const compiledFilters = compileUserListFilters(filters, nextParam);
    const quickSearch = q
      ? buildQuickSearchConditions(q, ['u.email', "COALESCE(u.first_name, '')", "COALESCE(u.last_name, '')"], nextParam)
      : [];

    const applyFilters = (builder: ReturnType<typeof repo.createQueryBuilder>) => {
      if (statusScope) {
        builder.andWhere('u.status = :statusScope', { statusScope });
      }
      for (const condition of compiledFilters) {
        builder.andWhere(condition.sql, condition.params);
      }
      if (quickSearch.length > 0) {
        builder.andWhere(new Brackets((sub) => {
          quickSearch.forEach((condition, index) => {
            if (index === 0) sub.where(condition.sql, condition.params);
            else sub.orWhere(condition.sql, condition.params);
          });
        }));
      }
    };

    const qb = repo.createQueryBuilder('u');
    if (opts?.adminView) {
      qb.leftJoinAndSelect('u.role', 'role')
        .leftJoinAndSelect('u.company', 'company')
        .leftJoinAndSelect('u.department', 'department');
    } else {
      qb.leftJoin('u.company', 'company')
        .leftJoin('u.department', 'department');
    }
    applyFilters(qb);

    const sortField = allowedSortFields.includes(sort.field) ? sort.field : 'created_at';
    const direction = sort.direction === 'ASC' ? 'ASC' : 'DESC';
    // "Never signed in" rows sort last in both directions instead of Postgres' NULLS-first-on-DESC.
    await orderListQuery(qb, `u.${sortField}`, direction, {
      text: USER_TEXT_SORTS.has(sortField),
      idExpr: 'u.id',
      nulls: sortField === 'last_login_at' ? 'NULLS LAST' : undefined,
    });
    qb.skip(skip).take(limit);
    const [items, total] = await qb.getManyAndCount();

    // Admin view: batch-load every role of the page rows plus an access flag
    // (pending_access = enabled but no role grants any permission). Single
    // queries for the whole page — never per-row lookups.
    let rolesByUser: Map<string, Array<{ id: string; name: string | null }>> | undefined;
    let rolesWithPerms: Set<string> | undefined;
    let adminRoleIds: Set<string> | undefined;
    let dataAccessByUser: Map<string, {
      mode: 'all' | 'limited';
      nodes: Array<{ type: 'all' | 'company' | 'cost_center'; name: string | null }>;
    }> | undefined;
    let dataAccessAnyLimited: boolean | undefined;
    let aboveOwnRights: Set<string> | undefined;
    if (opts?.adminView && items.length > 0) {
      const mg = opts?.manager ?? repo.manager;
      const pageUsers = items.map((u) => ({ id: u.id, role_id: u.role_id, role_name: u.role?.role_name ?? null }));
      const read = await this.readUsersRoles(mg, pageUsers);
      rolesByUser = read.rolesByUser;
      adminRoleIds = read.adminRoleIds;
      const allRoleIds = read.allRoleIds;
      if (opts?.dataAccessView) {
        dataAccessByUser = await this.readDataAccessModes(mg, pageUsers, rolesByUser, adminRoleIds);
      }
      const permRows: Array<{ role_id: string }> = allRoleIds.size > 0
        ? await mg.getRepository(RolePermission)
            .createQueryBuilder('rp')
            .select('DISTINCT rp.role_id', 'role_id')
            .where('rp.role_id IN (:...roleIds)', { roleIds: Array.from(allRoleIds) })
            .getRawMany()
        : [];
      rolesWithPerms = new Set(permRows.map((r) => r.role_id));
      // The people the reader may not change (the screen offers no change on them).
      if (opts?.roleGrant) aboveOwnRights = await peopleAboveActorRights(mg, opts.roleGrant, pageUsers.map((u) => u.id));
    }

    if (opts?.dataAccessView) {
      const mg = opts?.manager ?? repo.manager;
      const [anyLimited]: Array<{ any_limited: boolean }> = await mg.query(
        `SELECT EXISTS (
           SELECT 1 FROM users u
            WHERE u.tenant_id = app_current_tenant()
              AND u.data_access_mode = 'limited'
              AND NOT EXISTS (
                SELECT 1
                FROM (
                  SELECT u.role_id
                  UNION
                  SELECT ur.role_id FROM user_roles ur WHERE ur.user_id = u.id AND ur.tenant_id = u.tenant_id
                ) assigned
                JOIN roles r ON r.id = assigned.role_id AND r.tenant_id = u.tenant_id
                WHERE lower(trim(r.role_name)) = 'administrator'
              )
         ) AS any_limited`,
      );
      dataAccessAnyLimited = anyLimited?.any_limited === true;
    }
    const safe = items.map(u => {
      if (opts?.adminView) {
        const roles = rolesByUser?.get(u.id) ?? [];
        const accessRoleIds = new Set(roles.map((r) => r.id));
        if (u.role_id) accessRoleIds.add(u.role_id);
        const hasAccess = Array.from(accessRoleIds).some(
          (rid) => adminRoleIds?.has(rid) || rolesWithPerms?.has(rid),
        );
        return {
          ...u,
          password_hash: undefined,
          roles,
          pending_access: u.status === 'enabled' && !hasAccess,
          above_own_rights: aboveOwnRights?.has(u.id) === true,
          ...(opts?.dataAccessView && dataAccessByUser
            ? { data_access: dataAccessByUser.get(u.id) ?? { mode: 'all', nodes: [] } }
            : {}),
        };
      }
      return {
        id: u.id,
        email: u.email,
        first_name: u.first_name,
        last_name: u.last_name,
        status: u.status,
      };
    });
    const result: any = { items: safe, total, page, limit };
    if (opts?.dataAccessView) result.data_access_any_limited = dataAccessAnyLimited === true;
    return result;
  }

  /** The account of the workspace an address names, and its role (`accountOfAddress`), or null. */
  findByEmail(email: string, opts?: { manager?: EntityManager }): Promise<User | null> {
    return this.findAccount(this.getRepo(opts?.manager).createQueryBuilder('u'), email);
  }

  /**
   * Sign-in only: the account `findByEmail` finds, with the password hash that no other read of a
   * user selects (`select: false` on the column).
   */
  findByEmailForSignIn(email: string, opts?: { manager?: EntityManager }): Promise<User | null> {
    return this.findAccount(this.getRepo(opts?.manager).createQueryBuilder('u').addSelect('u.password_hash'), email);
  }

  private async findAccount(qb: SelectQueryBuilder<User>, email: string): Promise<User | null> {
    const accounts = await qb
      .leftJoinAndSelect('u.role', 'role')
      .where('u.tenant_id = app_current_tenant()')
      .andWhere('(u.email = :typed OR lower(btrim(u.email)) = :key)', { typed: String(email ?? '').trim(), key: addressKey(email) })
      .getMany();
    return accountOfAddress(accounts, email);
  }

  /**
   * A change of one's own password only: the person, with the password hash no other read selects,
   * read after their row is locked (see lockPeople), so two changes at once run one after the other.
   */
  async findByIdForPasswordChange(id: string, opts?: { manager?: EntityManager }) {
    const repo = this.getRepo(opts?.manager);
    await lockPeople(opts?.manager ?? repo.manager, [id]);
    return repo
      .createQueryBuilder('u')
      .addSelect('u.password_hash')
      .where('u.tenant_id = app_current_tenant()')
      .andWhere('u.id = :id', { id })
      .getOne();
  }

  /**
   * A sign-in only, once its password is checked: the account's hash and status, read under a row
   * lock held until the end of the caller's transaction, so a change of password, a reset or a
   * disabling waits for the session the sign-in writes, and one committed before is seen. The lock
   * is the one the sign-in's update of `last_login_at` takes anyway (a share lock there would
   * deadlock two sign-ins of the same account).
   */
  async lockForSignIn(
    user: { id: string; tenant_id: string },
    opts?: { manager?: EntityManager },
  ): Promise<{ password_hash: string | null; status: string } | null> {
    const rows: Array<{ password_hash: string | null; status: string }> = await (opts?.manager ?? this.repo.manager).query(
      `SELECT password_hash, status FROM users WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`,
      [user.tenant_id, user.id],
    );
    return rows[0] ?? null;
  }

  /**
   * Cancels the person's pending password links (a password invitation, a reset link: the table
   * does not tell them apart). Microsoft link confirmations stay.
   */
  async cancelPasswordLinks(user: { id: string; tenant_id: string }, opts?: { manager?: EntityManager }): Promise<void> {
    await (opts?.manager ?? this.repo.manager).query(
      `UPDATE password_reset_tokens SET used_at = now()
        WHERE tenant_id = $1 AND user_id = $2 AND used_at IS NULL AND token_hash NOT LIKE $3`,
      [user.tenant_id, user.id, `${LINK_CONFIRMATION_HASH_PREFIX}%`],
    );
  }

  /**
   * Closes the person's sessions in the caller's transaction: an account that is no longer enabled
   * keeps none, and an account enabled again later starts without its former ones.
   */
  private async closeSessions(user: { id: string; tenant_id: string }, manager: EntityManager): Promise<void> {
    await manager.getRepository(RefreshToken).delete({ tenant_id: user.tenant_id, user_id: user.id });
  }

  /** Whether the person has a password of their own. The hash itself is never read here. */
  async hasPassword(id: string, opts?: { manager?: EntityManager }): Promise<boolean> {
    const rows: Array<{ has_password: boolean }> = await (opts?.manager ?? this.repo.manager).query(
      `SELECT (password_hash IS NOT NULL AND password_hash <> '') AS has_password
         FROM users WHERE tenant_id = app_current_tenant() AND id = $1`,
      [id],
    );
    return rows[0]?.has_password === true;
  }

  /**
   * Sets the person's own password (`POST /auth/change-password`, once its checks passed): the
   * argon2id hash, and the history entry written by the person with `password_changed`, never the
   * hash. The caller has locked the row (`findByIdForPasswordChange`).
   */
  async setOwnPassword(id: string, password: string, opts?: { manager?: EntityManager }): Promise<void> {
    const repo = this.getRepo(opts?.manager);
    const existing = await repo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    const saved = await repo.save({ ...existing, password_hash: await argon2.hash(password, { type: argon2.argon2id }) } as User);
    if (this.audit) {
      await this.audit.log(
        {
          table: 'users',
          recordId: saved.id,
          action: 'update',
          before: userAuditSnapshot(existing),
          after: { ...userAuditSnapshot(saved), password_changed: true },
          userId: id,
        },
        { manager: opts?.manager ?? repo.manager },
      );
    }
  }

  /** Every role name of a user, primary first, as the users list's admin columns read them. */
  async rolesOf(
    user: { id: string; role_id: string | null; role?: { role_name?: string | null } | null },
    opts?: { manager?: EntityManager },
  ): Promise<string[]> {
    const mg = opts?.manager ?? this.repo.manager;
    const { rolesByUser } = await this.readUsersRoles(mg, [{ id: user.id, role_id: user.role_id, role_name: user.role?.role_name ?? null }]);
    return (rolesByUser.get(user.id) ?? []).map((role) => role.name).filter((name): name is string => !!name);
  }

  async findById(id: string, opts?: { manager?: EntityManager }) {
    const repo = this.getRepo(opts?.manager);
    return repo.findOne({
      where: { id },
      relations: ['role', 'company', 'department']
    });
  }

  /** Stamp last_login_at on session creation (not on refresh). Not audited: pure telemetry. */
  async touchLastLogin(id: string, opts?: { manager?: EntityManager }) {
    await this.getRepo(opts?.manager).update({ id } as any, { last_login_at: new Date() } as any);
  }

  async createUser(params: {
    email: string;
    password?: string | null;
    role_name?: string | null;
    role_id?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    job_title?: string | null;
    business_phone?: string | null;
    mobile_phone?: string | null;
    company_id?: string | null;
    department_id?: string | null;
    status?: string | null;
    tenant_id?: string;
  }, opts?: {
    manager?: EntityManager;
    roleGrant?: RoleGrantActor;
    /** Who creates the person, for the history; absent, the person themselves (a sign-in, an activation). */
    actorUserId?: string | null;
  }) {
    const repo = this.getRepo(opts?.manager);
    // Every caller writes a person with an address (the route, the Microsoft sign-in, the trial
    // activation, the test helpers), and none of them may write one without. Read here, before
    // anything is looked up or written: a person with no address is refused, and nothing is left.
    await assertPersonEmailFree(repo, params?.email);

    // The role the person gets: `role_id`, else `role_name` (the Contact role when neither is
    // given). A role the workspace does not have is refused, never made on the fly.
    const role = params.role_id
      ? await this.rolesService.findById(params.role_id, { manager: opts?.manager })
      : await this.rolesService.findByNameOrSystemName(params.role_name ?? 'Contact', { manager: opts?.manager });
    if (!role) throw roleNotFound();
    // A person created from a request gets a role within the rights of the one who creates them.
    if (opts?.roleGrant) {
      await assertRoleGrantWithinActorRights(opts?.manager ?? repo.manager, opts.roleGrant, null, [role.id]);
    }

    const passwordToHash = params.password && params.password.trim().length > 0 ? params.password : null;
    const password_hash = passwordToHash
      ? await argon2.hash(passwordToHash, { type: argon2.argon2id })
      : null;
    const status = (params.status && typeof params.status === 'string'
      ? params.status
      : 'enabled') as any;
    // A department belongs to its company (`common/record-membership.ts`).
    const membership = await settleRecordMembership(
      opts?.manager ?? repo.manager, [DEPARTMENT_PAIR], givenMembership([DEPARTMENT_PAIR], params as Record<string, unknown>), null, params.tenant_id ?? null,
    );
    const user = repo.create({
      email: params.email,
      password_hash,
      role_id: role.id,
      tenant_id: params.tenant_id as any,
      first_name: params.first_name ?? null,
      last_name: params.last_name ?? null,
      job_title: params.job_title ?? null,
      business_phone: params.business_phone ?? null,
      mobile_phone: params.mobile_phone ?? null,
      company_id: membership.company_id ?? null,
      department_id: membership.department_id ?? null,
      status,
    });
    let saved: User;
    try {
      saved = await repo.save(user);
    } catch (error) {
      // The same address created at the same time by another request: its row came first.
      if (sqlStateOf(error) === '23505' && mapDatabaseError(error)?.constraint === 'uq_users_tenant_email') throw userEmailTaken();
      throw error;
    }
    const manager = opts?.manager ?? repo.manager;
    const userRoleRepo = manager.getRepository(UserRole);
    const tenantId = saved.tenant_id ?? params.tenant_id ?? (await manager.query(`SELECT app_current_tenant()::text AS tenant_id`))?.[0]?.tenant_id;
    await userRoleRepo.save(userRoleRepo.create({
      tenant_id: tenantId,
      user_id: saved.id,
      role_id: role.id,
      is_primary: true,
    }));
    if (this.audit) {
      await this.audit.log(
        {
          table: 'users',
          recordId: saved.id,
          action: 'create',
          before: null,
          after: userAuditSnapshot(saved),
          userId: opts?.actorUserId !== undefined ? opts.actorUserId : saved.id,
        },
        { manager: opts?.manager ?? repo.manager },
      );
    }
    return { ...saved, password_hash: undefined } as any;
  }

  async updateUser(
    id: string,
    body: Partial<User> & { password?: string },
    actor?: UpdateUserActor,
    opts?: { manager?: EntityManager },
  ) {
    const repo = this.getRepo(opts?.manager);
    // The person's row is locked before it is read (see lockPeople).
    await lockPeople(opts?.manager ?? repo.manager, [id]);
    const existing = await repo.findOne({ where: { id } });
    if (!existing) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    const isInternalUpdate = actor == null;
    const actorUserId = typeof actor === 'string' ? actor : actor?.actorUserId ?? null;
    const canManageUsers = typeof actor === 'string' ? false : actor?.canManageUsers === true;
    const isSelfService = actorUserId === id;

    if (!isInternalUpdate && !isSelfService && !canManageUsers) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_PROFILE_UPDATE',
        message: 'You can only update your own profile.',
      });
    }

    const allowedFields = (isInternalUpdate || canManageUsers ? ADMIN_FIELDS : SELF_SERVICE_FIELDS) as readonly UpdateUserField[];
    // The texts the directory writes, compared and stored in one form.
    const input: Record<string, unknown> = { ...body };
    for (const field of DIRECTORY_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(input, field)) input[field] = profileText(input[field]);
    }
    if (!isInternalUpdate) {
      await assertNoDirectoryFieldChange(opts?.manager ?? repo.manager, existing, input);
    }
    const safeFields: Partial<User> = {};
    for (const field of allowedFields) {
      if (!Object.prototype.hasOwnProperty.call(input, field)) continue;
      const value = input[field];
      if (field === 'locale') {
        if (value === null) {
          safeFields.locale = null;
          continue;
        }
        if (typeof value !== 'string') {
          throw new BadRequestException({
            code: 'INVALID_LOCALE',
            message: `Invalid locale. Allowed: ${SUPPORTED_USER_LOCALES.join(', ')}`,
          });
        }
        const normalizedLocale = value.trim().toLowerCase();
        if (!SUPPORTED_USER_LOCALES.includes(normalizedLocale as (typeof SUPPORTED_USER_LOCALES)[number])) {
          throw new BadRequestException({
            code: 'INVALID_LOCALE',
            message: `Invalid locale. Allowed: ${SUPPORTED_USER_LOCALES.join(', ')}`,
          });
        }
        safeFields.locale = normalizedLocale;
        continue;
      }
      if (field === 'email') {
        // The same refusals as the creation, on a body that changes the address. A body that sends
        // the person's own address back, in any case, is not judged: a person whose stored address is
        // empty or is not one (a row older than the rule) may still be changed on their other fields.
        const stored = typeof existing.email === 'string' ? existing.email : '';
        const unchanged = typeof value === 'string' && value.toLowerCase() === stored.toLowerCase();
        if (!unchanged) await assertPersonEmailFree(repo, value, id);
      }
      (safeFields as Record<string, unknown>)[field] = value;
    }

    // A department belongs to its company: a company changed alone drops a department of another one
    // (`common/record-membership.ts`).
    Object.assign(safeFields, await settleRecordMembership(
      opts?.manager ?? repo.manager, [DEPARTMENT_PAIR], givenMembership([DEPARTMENT_PAIR], safeFields as Record<string, unknown>), existing as unknown as Record<string, unknown>, existing.tenant_id,
    ));
    const next = { ...existing, ...safeFields } as User;
    if (body.password) {
      if (!isInternalUpdate) {
        throw new BadRequestException({
          code: 'PASSWORD_UPDATE_NOT_ALLOWED',
          message: 'Password updates are not supported on this endpoint.',
        });
      }
      next.password_hash = await argon2.hash(body.password, { type: argon2.argon2id });
    }
    let saved: User;
    try {
      saved = await repo.save(next);
    } catch (error) {
      // The address given to another person at the same time by another request: its row came first.
      if (sqlStateOf(error) === '23505' && mapDatabaseError(error)?.constraint === 'uq_users_tenant_email') throw userEmailTaken();
      throw error;
    }
    // The pending password links went to the former address. Another case is the same address.
    if ((saved.email ?? '').toLowerCase() !== (existing.email ?? '').toLowerCase()) {
      await this.cancelPasswordLinks(existing, { manager: opts?.manager ?? repo.manager });
    }
    if (existing.status === 'enabled' && saved.status !== 'enabled') {
      await this.closeSessions(existing, opts?.manager ?? repo.manager);
    }
    if (this.audit) {
      await this.audit.log(
        {
          table: 'users',
          recordId: saved.id,
          action: 'update',
          before: userAuditSnapshot(existing),
          // The hash never enters the entry: the change of password is said by a flag.
          after: { ...userAuditSnapshot(saved), ...(body.password ? { password_changed: true } : {}) },
          userId: actorUserId,
        },
        { manager: opts?.manager ?? repo.manager },
      );
    }
    return { ...saved, password_hash: undefined } as any;
  }

  // CSV helpers for Users
  private csvHeaders(): string[] {
    return [
      'email',
      'first_name',
      'last_name',
      'role',
      'company_name',
      'department_name',
      'status',
    ];
  }

  async exportCsv<F extends ExportFileFormat = 'csv'>(
    scope: 'template' | 'data' = 'data',
    opts?: { manager?: EntityManager; language?: CsvLanguage; listQuery?: Record<string, unknown>; format?: F },
  ): Promise<ListExportFile<F>> {
    const language = opts?.language ?? 'en';
    const headers = this.csvHeaders();
    const rows: ListExportCell[][] = [];
    if (scope === 'data') {
      const repo = this.getRepo(opts?.manager);
      // What the list shows (its search, filters, scope and sort), or the whole register, newest first.
      const items: User[] = opts?.listQuery
        ? (await this.list(opts.listQuery, { manager: opts.manager, adminView: true, exportAll: true })).items as any
        : await repo.find({ order: { created_at: 'DESC' as any, id: 'ASC' as any }, relations: ['role', 'company', 'department'] });
      for (const u of items) {
        rows.push([
          u.email ?? '',
          u.first_name ?? '',
          u.last_name ?? '',
          u.role?.role_name ?? '',
          u.company?.name ?? '',
          u.department?.name ?? '',
          String(u.status ?? 'enabled'),
        ]);
      }
    }
    const filename = scope === 'template' ? 'users_template.csv' : 'users.csv';
    const sheetNames = { en: 'Users', fr: 'Utilisateurs', de: 'Benutzer', es: 'Usuarios' };
    return writeListExport({ format: opts?.format ?? ('csv' as F), language, filename, sheetNames, headers, rows });
  }

  async importCsv(
    {
      file,
      dryRun,
      userId,
      language,
      dateOrder,
      decimalMark,
      roleGrant,
    }: {
      file: Express.Multer.File;
      dryRun: boolean;
      userId?: string | null;
      language?: CsvLanguage;
      dateOrder?: CsvDateOrder;
      decimalMark?: DecimalMark;
      /** The person importing: a role the file gives stays within their rights. */
      roleGrant?: RoleGrantActor;
    },
    opts?: { manager?: EntityManager },
  ) {
    if (!file) throw new BadRequestException('No file uploaded');
    const readLanguage = language ?? 'en';
    const expectedHeaders = this.csvHeaders();
    const buf = uploadedBytes(file);
    const read = await readMasterDataFile({
      file: buf as Buffer,
      fields: expectedHeaders,
      // A row finds its person by the address: any other column may be absent, and is then never written.
      keys: [['email']],
      language: readLanguage,
      dateOrder,
      decimalMark,
    });
    const errors: { row: number; message: string }[] = [];
    if (read.headerError) {
      return {
        ok: false, dryRun, total: 0, inserted: 0, updated: 0, unchanged: 0,
        errors: [read.headerError],
        rolesToCreate: [], ignoredColumns: read.ignoredColumns, notices: read.notices,
      };
    }
    const repo = this.getRepo(opts?.manager);
    const companiesRepo = opts?.manager ? opts.manager.getRepository(Company) : this.companies;
    const departmentsRepo = opts?.manager ? opts.manager.getRepository(Department) : this.departments;

    // The roles of the file. A role the tenant does not have is created by the
    // load, never by a check: a check lists it in `rolesToCreate` and writes
    // nothing, so a typo in a role name leaves no trace when the user only
    // looks at the file.
    type FileRole = { name: string; id: string | null };
    const roleByName = new Map<string, FileRole>();
    const rolesToCreate: string[] = [];
    const resolveRole = async (name: string): Promise<FileRole> => {
      const key = name.toLowerCase();
      const known = roleByName.get(key);
      if (known) return known;
      // The workspace's own role of that name first, then the system or built-in role the screen shows
      // under it in one of its languages ("Lecteur Cartographie").
      const shipped = storedRoleName(name);
      const existing = await this.rolesService.findByNameOrSystemName(name, { manager: opts?.manager })
        ?? (shipped ? await this.rolesService.findByNameOrSystemName(shipped, { manager: opts?.manager }) : null);
      const roleName = existing?.role_name ?? (shipped && isSystemRoleName(shipped) ? shipped : name);
      // Two spellings of one role ("Kontakt", "Contact") are one role of the file.
      let role = roleByName.get(roleName.toLowerCase());
      if (!role) {
        role = { name: roleName, id: existing ? existing.id : null };
        if (!existing) rolesToCreate.push(roleName);
        roleByName.set(roleName.toLowerCase(), role);
      }
      roleByName.set(key, role);
      return role;
    };
    // Company names are unique whatever their case (`uq_companies_tenant_name_ci`).
    // The cache key and the lookup both ignore case, so a name finds the same company
    // on every row, and a name that matches nothing is refused on every row.
    const companyCache = new Map<string, Company | null>();
    const getCompanyByName = async (name: string): Promise<Company | null> => {
      const key = name.toLowerCase();
      if (companyCache.has(key)) return companyCache.get(key) ?? null;
      const c = await companiesRepo.createQueryBuilder('c')
        .where('c.tenant_id = app_current_tenant() AND lower(c.name) = lower(:name)', { name })
        .getOne();
      companyCache.set(key, c ?? null);
      return c ?? null;
    };
    // Department names are unique in their company whatever their case
    // (`uniq_departments_tenant_company_name_ci`): the same rule as companies.
    const deptCache = new Map<string, Department | null>();
    const getDepartmentByName = async (companyId: string, name: string): Promise<Department | null> => {
      const key = `${companyId}|${name.toLowerCase()}`;
      if (deptCache.has(key)) return deptCache.get(key) ?? null;
      const d = await departmentsRepo.createQueryBuilder('d')
        .where('d.tenant_id = app_current_tenant() AND d.company_id = :companyId AND lower(d.name) = lower(:name)', { companyId, name })
        .getOne();
      deptCache.set(key, d ?? null);
      return d ?? null;
    };

    // The departments of a name in every company, with their company's name (a row without a company),
    // read once per name whatever its case.
    const departmentsByName = new Map<string, Array<Department & { company_name: string }>>();
    const findDepartmentsByName = async (name: string): Promise<Array<Department & { company_name: string }>> => {
      const key = name.toLowerCase();
      if (!departmentsByName.has(key)) departmentsByName.set(key, await readDepartmentsByName(name));
      return departmentsByName.get(key)!;
    };
    const readDepartmentsByName = async (name: string): Promise<Array<Department & { company_name: string }>> => {
      const rows: Array<{ id: string; company_name: string }> = await (opts?.manager ?? repo.manager).query(
        `SELECT d.id, c.name AS company_name
           FROM departments d JOIN companies c ON c.id = d.company_id AND c.tenant_id = d.tenant_id
          WHERE d.tenant_id = app_current_tenant() AND lower(d.name) = lower($1)
          ORDER BY c.name`,
        [name],
      );
      if (rows.length === 0) return [];
      const found = await departmentsRepo.findBy({ id: In(rows.map((row) => row.id)) } as any);
      return rows.map((row) => Object.assign(found.find((d) => d.id === row.id)!, { company_name: row.company_name }));
    };

    // The rows of the people the file names are locked before they are read (see lockPeople).
    const fileEmails = [...new Set(read.rows.map((row) => cellText(row, 'email', 'enrich')).filter((email) => email !== ''))];
    const matches = (): Promise<Array<{ id: string; address: string }>> => fileEmails.length
      ? repo.manager.query(
        `SELECT u.id, file.address FROM unnest($1::text[]) AS file(address)
           JOIN users u ON u.tenant_id = app_current_tenant() AND lower(btrim(u.email)) = lower(file.address)`,
        [fileEmails],
      )
      : Promise.resolve([]);
    const ids = new Set((await matches()).map((person) => person.id));
    await lockPeople(repo.manager, [...ids]);
    if (!dryRun) await claimAddresses(repo.manager, fileEmails);
    // Re-read after waiting. A new match outside our locked rows needs a fresh check,
    // never an update based on the previous person's permissions.
    const byAddress = new Map<string, string[]>();
    for (const { id, address } of await matches()) {
      const group = byAddress.get(address) ?? [];
      group.push(id);
      byAddress.set(address, group);
    }
    const people = ids.size ? await repo.createQueryBuilder('u')
      .where('u.tenant_id = app_current_tenant() AND u.id = ANY(:ids)', { ids: [...ids] }).getMany() : [];
    const byId = new Map(people.map((person) => [person.id, person]));

    // The clearing rule of every import (D21 of 26.11.9, T-I6g): on a stored person a blank cell keeps
    // the value, role and status included, and `-` clears the first name, the last name, the company
    // and the department; `-` on the address, the role or the status refuses the row. A new person
    // takes the row's cells and the defaults (role Contact, status contact); `-` is a blank cell there.
    type UserValues = Pick<User, 'first_name' | 'last_name' | 'company_id' | 'department_id' | 'status'>;
    type Normalized = {
      email: string;
      existing: User | null;
      /** The row's role, its id filled once the load has created it; null when the row keeps the stored one. */
      role: FileRole | null;
      /** What the row writes: every value for a new person, the values it does not keep for a stored one. */
      values: Partial<UserValues>;
    };
    const normalized: Normalized[] = [];
    /** The file line of each row, for the errors found once the rows are read. */
    const lineOf = new Map<Normalized, number>();
    for (const row of read.rows) {
      const line = row.line;
      const problems = rowProblemErrors(row);
      if (problems.length > 0) {
        errors.push(...problems);
        continue;
      }
      const refusals = clearRefusals(row, ['email', 'role', 'status'], 'enrich');
      if (refusals.length > 0) {
        errors.push(...refusals);
        continue;
      }
      const text = (column: string) => cellText(row, column, 'enrich');
      const email = text('email');
      const first_name = text('first_name') || null;
      const last_name = text('last_name') || null;
      let roleName = text('role');
      const companyName = text('company_name');
      const departmentName = text('department_name');
      const statusRaw = text('status').toLowerCase();

      if (!email) errors.push(rowError(line, 'email', 'CSV_VALUE_REQUIRED', 'email is required'));
      if (email && !isPersonAddress(email)) errors.push(rowError(line, 'email', 'CSV_EMAIL_INVALID', 'email must be valid', { value: email }));
      if (statusRaw && !['enabled','disabled','contact','invited'].includes(statusRaw)) {
        errors.push(rowError(line, 'status', 'CSV_ENUM_INVALID', `Invalid status '${statusRaw}'. Use 'contact', 'invited', 'enabled' or 'disabled'.`, { value: statusRaw, allowed: 'contact, invited, enabled, disabled' }));
      }
      const matchesForRow = byAddress.get(email) ?? [];
      if (matchesForRow.length > 1) {
        errors.push(rowError(line, 'email', 'CSV_NAME_AMBIGUOUS', 'Several people use this email address.', { value: email }));
        continue;
      }
      const existing = byId.get(matchesForRow[0]) ?? null;
      if (matchesForRow.length && !existing) {
        errors.push(rowError(line, 'email', 'USER_EMAIL_TAKEN', USER_EMAIL_TAKEN_MESSAGE));
        continue;
      }

      // A new person without a role gets Contact; a stored one keeps their role.
      if (!roleName && !existing) roleName = 'Contact';
      const role: FileRole | null = roleName ? await resolveRole(roleName) : null;
      // A role the file would create keeps clear of the names of the system and built-in roles (a
      // system role the workspace lacks is created as that role).
      if (role && !role.id && isReservedRoleName(role.name) && !isSystemRoleName(role.name)) {
        errors.push(rowError(line, 'role', 'ROLE_NAME_RESERVED', 'This name belongs to a system or built-in role.', { value: roleName }));
      }

      let company: Company | null = null;
      if (companyName) {
        company = await getCompanyByName(companyName);
        if (!company) errors.push(rowError(line, 'company_name', 'CSV_REFERENCE_NOT_FOUND', `Unknown company '${companyName}'`, { value: companyName }));
      }
      // A stored person whose row keeps the company finds the department in the stored company.
      const keepsCompany = !!existing && keepsStoredValue(row, read.present, 'company_name', 'enrich');
      const departmentCompany = company
        ?? (keepsCompany && existing!.company_id ? await companiesRepo.findOne({ where: { id: existing!.company_id } }) : null);

      let department: Department | null = null;
      // A department named without any company gives its company (P13 of 26.12.1): the one department
      // of that name, else the row names the companies that have one.
      let companyOfDepartment: string | null = null;
      if (departmentName && !departmentCompany && !companyName) {
        const found = await findDepartmentsByName(departmentName);
        if (found.length === 1) {
          department = found[0];
          companyOfDepartment = found[0].company_id;
        } else if (found.length > 1) {
          const parents = listParents(found.map((d) => d.company_name));
          errors.push(rowError(line, 'department_name', 'CSV_DEPARTMENT_IN_SEVERAL_COMPANIES',
            `"${departmentName}" names a department in each of the companies ${parents}: give one of them in company_name.`,
            { value: departmentName, parents, columns: 'company_name' }));
        } else {
          errors.push(rowError(line, 'department_name', 'CSV_REFERENCE_NOT_FOUND', `Unknown department '${departmentName}'`, { value: departmentName }));
        }
      } else if (departmentName) {
        if (!departmentCompany) {
          errors.push(rowError(line, 'department_name', 'CSV_DEPARTMENT_COMPANY_REQUIRED', 'department_name provided but company_name is missing or invalid'));
        } else {
          department = await getDepartmentByName(departmentCompany.id, departmentName);
          if (!department) {
            // A name of other companies says so, naming them; a name of none is not found.
            const elsewhere = await findDepartmentsByName(departmentName);
            if (elsewhere.length > 0) {
              const { code, message, params } = nameInOtherParents('department', departmentName, departmentCompany.name, elsewhere.map((d) => d.company_name));
              errors.push(rowError(line, 'department_name', code, message, params));
            } else {
              errors.push(rowError(line, 'department_name', 'CSV_REFERENCE_NOT_FOUND', `Unknown department '${departmentName}' for company '${departmentCompany.name}'`, { value: departmentName }));
            }
          }
        }
      }

      const fileValues: UserValues = {
        first_name,
        last_name,
        company_id: company ? company.id : companyOfDepartment,
        department_id: department ? department.id : null,
        status: (['enabled','disabled','contact','invited'].includes(statusRaw) ? (statusRaw as any) : 'contact'),
      };
      const values: Partial<UserValues> = existing
        ? storedRecordValues(fileValues, row, read.present, 'enrich', { company_id: 'company_name', department_id: 'department_name' })
        : fileValues;
      if (companyOfDepartment) values.company_id = companyOfDepartment;
      // A department belongs to its company: another company drops the stored department the row keeps.
      if (existing && 'company_id' in values && values.company_id !== existing.company_id && !('department_id' in values) && existing.department_id) {
        values.department_id = null;
      }
      // The fields the directory writes stay its own, as on PATCH /users/:id: another value refuses the row.
      if (existing) {
        for (const field of await directoryFieldsRefused(opts?.manager ?? repo.manager, existing, values as Record<string, unknown>)) {
          errors.push(rowError(line, field, 'PROFILE_FIELD_FROM_ENTRA', PROFILE_FIELD_FROM_ENTRA_MESSAGE, { value: String((values as Record<string, unknown>)[field] ?? '') }));
        }
      }
      const item: Normalized = { email, existing, role, values };
      normalized.push(item);
      lineOf.set(item, line);
    }

    if (errors.length > 0) {
      return {
        ok: false, dryRun, total: read.rows.length, inserted: 0, updated: 0, unchanged: 0, errors,
        // Nothing would be written: no role is offered for creation either.
        rolesToCreate: [], ignoredColumns: read.ignoredColumns, notices: read.notices,
      };
    }

    // Deduplicate by email (lowercased)
    const uniqueByEmail = new Map<string, Normalized>();
    for (const item of normalized) {
      const key = (item.email as string).toLowerCase();
      if (!uniqueByEmail.has(key)) uniqueByEmail.set(key, item);
    }
    const unique = Array.from(uniqueByEmail.values());

    // Count inserts, updates and unchanged rows. A row equal to the stored user is
    // unchanged and is not written: no save, no audit line. The file carries the main
    // role alone: it changes when the row names another one than `role_id`, or when a former main
    // role an earlier import left behind still counts.
    // A role the load still has to create has no id yet: the row is an update.
    // `cleared` counts the stored values the rows empty (`-`, and the department another company drops).
    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    let cleared = 0;
    const holdingAFormerRole = await peopleHoldingAFormerMainRole(
      opts?.manager ?? repo.manager,
      unique.filter((item) => !!item.existing && !!item.role).map((item) => item.existing!.id),
    );
    const changesMainRole = (item: Normalized) => !!item.existing && !!item.role
      && (item.role.id !== item.existing.role_id || holdingAFormerRole.has(item.existing.id));
    const toWrite: Normalized[] = [];
    for (const item of unique) {
      const existing = item.existing;
      if (!existing) {
        inserted += 1;
      } else if (!changesMainRole(item) && sameStoredValues(existing as unknown as Record<string, unknown>, item.values)) {
        unchanged += 1;
        continue;
      } else {
        updated += 1;
        cleared += (Object.entries(item.values) as Array<[keyof UserValues, unknown]>)
          .filter(([key, value]) => value === null && existing[key] != null && existing[key] !== '').length;
      }
      toWrite.push(item);
    }
    // The role of a row is the main role. When it changes, the former one goes and the additional
    // roles, which the file does not carry, stay.
    const additionalRoles = await readAdditionalRoleIds(
      opts?.manager ?? repo.manager,
      toWrite.filter(changesMainRole).map((item) => item.existing!.id),
    );
    /** The roles of a stored person whose main role changes. A role the load still has to create reads ''. */
    const rolesAfter = (item: Normalized) => withMainRole(
      { id: item.role!.id ?? '', role_name: item.role!.name }, additionalRoles.get(item.existing!.id)!,
    );
    // As on the record, a person does not take away their own last role: the row is refused.
    const refused: { row: number; message: string }[] = toWrite
      .filter((item) => !!userId && item.existing?.id === userId && changesMainRole(item) && rolesAfter(item).length === 0)
      .map((item) => rowError(lineOf.get(item) ?? 0, 'role', 'OWN_LAST_ROLE', OWN_LAST_ROLE_MESSAGE));
    const ownLastRole = refused.length > 0 ? userId : null;
    // A row changes no person who has more rights than the one importing, and leaves an enabled
    // Administrator: the row is refused.
    if (roleGrant) {
      for (const item of toWrite) {
        if (item.existing && await personAboveActorRights(opts?.manager ?? repo.manager, roleGrant, item.existing.id)) {
          refused.push(rowError(lineOf.get(item) ?? 0, 'email', 'PERSON_ABOVE_OWN_RIGHTS', PERSON_ABOVE_OWN_RIGHTS_MESSAGE));
        }
      }
      // The workspace keeps an enabled Administrator: a row that disables the last ones or takes
      // their role away is refused. A row that names neither the role nor the status keeps them.
      const leaving = new Set(await lastActiveAdministratorsLeaving(
        opts?.manager ?? repo.manager,
        toWrite.filter((item) => !!item.existing).map((item) => ({
          userId: item.existing!.id,
          status: item.values.status ?? item.existing!.status,
          // A role the load still has to create (a check) is not the Administrator role.
          ...(changesMainRole(item) ? { roleIds: rolesAfter(item).filter((id) => id !== '') } : {}),
        })),
      ));
      for (const item of toWrite) {
        if (item.existing && item.existing.id !== ownLastRole && leaving.has(item.existing.id)) {
          refused.push(rowError(lineOf.get(item) ?? 0, 'email', 'LAST_ADMINISTRATOR', LAST_ADMINISTRATOR_MESSAGE));
        }
      }
    }
    if (refused.length > 0) {
      return {
        ok: false, dryRun, total: read.rows.length, inserted: 0, updated: 0, unchanged: 0, errors: refused,
        rolesToCreate: [], ignoredColumns: read.ignoredColumns, notices: read.notices,
      };
    }
    // The load creates the roles the file names, once no row is refused any more: a refused file
    // answers without an error, so what it wrote would stay. A check creates nothing and answers
    // with `rolesToCreate` instead.
    if (!dryRun) {
      for (const name of rolesToCreate) {
        const created = await this.rolesService.createRole({ role_name: name, role_description: `${name} role` }, { manager: opts?.manager });
        if (!created) {
          return {
            ok: false, dryRun, total: read.rows.length, inserted: 0, updated: 0, unchanged: 0,
            errors: [{ row: 0, message: `Unknown role '${name}'` }],
            rolesToCreate: [], ignoredColumns: read.ignoredColumns, notices: read.notices,
          };
        }
        roleByName.get(name.toLowerCase())!.id = created.id;
      }
    }
    // A role the file gives (a new person, or a main role that changes) stays within the rights of
    // the person importing, unless the person already holds it. A role the load creates gives no
    // right yet.
    if (roleGrant) {
      for (const item of toWrite) {
        if (!item.role?.id || item.role.id === item.existing?.role_id) continue;
        await assertRoleGrantWithinActorRights(opts?.manager ?? repo.manager, roleGrant, item.existing?.id ?? null, [item.role.id]);
      }
    }
    if (dryRun) {
      return {
        ok: true, dryRun: true, total: read.rows.length, inserted, updated, unchanged, cleared, errors: [],
        rolesToCreate, ignoredColumns: read.ignoredColumns, notices: read.notices,
      };
    }

    // Commit: upsert by email
    let processed = 0;
    const createdIds: string[] = [];
    for (const item of toWrite) {
      const { existing } = item;
      if (existing) {
        const before = { ...existing };
        const next = { ...existing, ...item.values } as User;
        const saved = await repo.save(next);
        processed += 1;
        if (before.status === 'enabled' && saved.status !== 'enabled') {
          await this.closeSessions(before, opts?.manager ?? repo.manager);
        }
        if (this.audit) {
          await this.audit.log(
            {
              table: 'users',
              recordId: saved.id,
              action: 'update',
              before: userAuditSnapshot(before),
              after: userAuditSnapshot(saved),
              userId: userId ?? null,
            },
            { manager: opts?.manager ?? repo.manager },
          );
        }
        if (changesMainRole(item)) {
          // Written with the other roles, never with the row's values: its one change is said once.
          await writePersonRoles(
            opts?.manager ?? repo.manager,
            this.audit,
            existing.id,
            { roleIds: rolesAfter(item), mainRoleId: item.role!.id! },
            userId ?? null,
          );
        }
      } else {
        // A new person always has a role, whose id the load resolved above.
        const created = repo.create({ email: item.email, ...item.values, role_id: item.role!.id!, password_hash: null, mfa_enabled: false });
        const saved = await repo.save(created);
        createdIds.push(saved.id);
        processed += 1;
        if (this.audit) {
          await this.audit.log(
            {
              table: 'users',
              recordId: saved.id,
              action: 'create',
              before: null,
              after: userAuditSnapshot(saved),
              userId: userId ?? null,
            },
            { manager: opts?.manager ?? repo.manager },
          );
        }
      }
    }
    // A person the import creates holds their role in a row, as one created on the screen; Contact is
    // no role, and has none (see `person-roles.ts`).
    if (createdIds.length > 0) {
      await (opts?.manager ?? repo.manager).query(
        `INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary)
         SELECT u.tenant_id, u.id, u.role_id, true
           FROM users u JOIN roles r ON r.id = u.role_id AND r.tenant_id = u.tenant_id
          WHERE u.tenant_id = app_current_tenant() AND u.id = ANY($1::uuid[]) AND lower(trim(r.role_name)) <> 'contact'`,
        [createdIds],
      );
    }
    return {
      ok: true, dryRun: false, total: read.rows.length, inserted, updated, unchanged, cleared, processed, errors: [],
      rolesToCreate, ignoredColumns: read.ignoredColumns, notices: read.notices,
    };
  }

  async enableUser(id: string, actorId?: string | null, opts?: { manager?: EntityManager; roleGrant?: RoleGrantActor }) {
    const repo = this.getRepo(opts?.manager);
    await lockPeople(opts?.manager ?? repo.manager, [id]);
    const user = await repo.findOne({ where: { id } });
    if (!user) throw new BadRequestException('User not found');
    if (opts?.roleGrant) await assertPersonWithinActorRights(opts?.manager ?? repo.manager, opts.roleGrant, id);
    if (user.status === 'enabled') return user;
    const summary = await this.billingService.getSubscriptionSummary({ manager: opts?.manager });
    if (summary.seat_limit !== null && summary.seats_used >= summary.seat_limit) {
      throw new BadRequestException('This subscription allows ' + summary.seat_limit + ' enabled users. Disable another user first.');
    }
    const before = userAuditSnapshot(user);
    user.status = 'enabled' as any;
    const saved = await repo.save(user);
    if (this.audit) {
      await this.audit.log(
        { table: 'users', recordId: saved.id, action: 'update', before, after: userAuditSnapshot(saved), userId: actorId ?? null },
        { manager: opts?.manager ?? repo.manager },
      );
    }
    return { ...saved, password_hash: undefined } as any;
  }

  async disableUser(
    id: string,
    actorId?: string | null,
    opts?: { manager?: EntityManager; sourceRef?: string; roleGrant?: RoleGrantActor },
  ) {
    const repo = this.getRepo(opts?.manager);
    await lockPeople(opts?.manager ?? repo.manager, [id]);
    const user = await repo.findOne({ where: { id } });
    if (!user) throw new BadRequestException('User not found');
    if (opts?.roleGrant) await assertPersonWithinActorRights(opts?.manager ?? repo.manager, opts.roleGrant, id);
    if (user.status === 'disabled') return user;
    // A person does not disable the workspace's last enabled Administrator.
    if (opts?.roleGrant) await assertKeepsAnActiveAdministrator(opts?.manager ?? repo.manager, [{ userId: id, status: 'disabled' }]);
    const before = userAuditSnapshot(user);
    user.status = 'disabled' as any;
    const saved = await repo.save(user);
    // Kill live sessions immediately: without this the user could keep refreshing
    // tokens for the remainder of the sliding refresh-token window.
    await this.closeSessions(user, opts?.manager ?? repo.manager);
    if (this.audit) {
      await this.audit.log(
        {
          table: 'users',
          recordId: saved.id,
          action: 'update',
          before,
          after: userAuditSnapshot(saved),
          userId: actorId ?? null,
          source: opts?.sourceRef ? 'system' : undefined,
          sourceRef: opts?.sourceRef ?? null,
        },
        { manager: opts?.manager ?? repo.manager },
      );
    }
    return { ...saved, password_hash: undefined } as any;
  }

  /**
   * Makes an account local: its link to the identity provider is removed (provider, subject, last
   * directory refresh), so it signs in with a password and "Forgot password" sends it a link. A
   * password it already has stays. Written to the person's history. No-op for a local account.
   * With `roleGrant` (a person's request), refused on a person with more rights than the actor.
   */
  async unlinkExternalSignIn(
    id: string,
    actorId?: string | null,
    opts?: { manager?: EntityManager; sourceRef?: string; roleGrant?: RoleGrantActor },
  ) {
    const repo = this.getRepo(opts?.manager);
    await lockPeople(opts?.manager ?? repo.manager, [id]);
    const user = await repo.findOne({ where: { id } });
    if (!user) throw new BadRequestException('User not found');
    if (opts?.roleGrant) await assertPersonWithinActorRights(opts?.manager ?? repo.manager, opts.roleGrant, id);
    if (!user.external_auth_provider && !user.external_subject) return user;
    const before = userAuditSnapshot(user);
    user.external_auth_provider = null;
    user.external_subject = null;
    user.external_synced_at = null;
    const saved = await repo.save(user);
    if (this.audit) {
      await this.audit.log(
        {
          table: 'users',
          recordId: saved.id,
          action: 'update',
          before,
          after: userAuditSnapshot(saved),
          userId: actorId ?? null,
          source: opts?.sourceRef ? 'system' : undefined,
          sourceRef: opts?.sourceRef ?? null,
        },
        { manager: opts?.manager ?? repo.manager },
      );
    }
    return { ...saved, password_hash: undefined } as any;
  }

  /**
   * `unlinkExternalSignIn` for many accounts at once (every account of a workspace whose Microsoft
   * connection is removed): one read, one update and one write of their history entries, whatever
   * their number. The caller holds the accounts' rows (`lockPeople` order). Each account changed
   * gets the entry `unlinkExternalSignIn` writes; local accounts are left alone. Returns the ids
   * of the accounts changed.
   */
  async unlinkExternalSignIns(
    ids: string[],
    actorId: string | null,
    opts: { manager: EntityManager; sourceRef: string },
  ): Promise<string[]> {
    if (ids.length === 0) return [];
    const repo = this.getRepo(opts.manager);
    const linked = (await repo.find({ where: { id: In(ids) }, order: { id: 'ASC' } })).filter(
      (user) => !!user.external_auth_provider || !!user.external_subject,
    );
    if (linked.length === 0) return [];
    const changed = linked.map((user) => user.id);
    await opts.manager.query(
      `UPDATE users SET external_auth_provider = NULL, external_subject = NULL, external_synced_at = NULL
        WHERE tenant_id = app_current_tenant() AND id = ANY($1::uuid[])`,
      [changed],
    );
    if (this.audit) {
      await writeAuditLogs(
        opts.manager,
        linked.map((user) => ({
          table: 'users',
          recordId: user.id,
          action: 'update',
          before: userAuditSnapshot(user),
          after: userAuditSnapshot({ ...user, external_auth_provider: null, external_subject: null, external_synced_at: null }),
          userId: actorId,
          sourceRef: opts.sourceRef,
        })),
      );
    }
    return changed;
  }

  /**
   * Invites a user by e-mail: a link that sets the password (`signIn` 'password', the default,
   * valid `INVITE_LINK_TTL`), or, in a workspace with Microsoft Entra or OpenID Connect sign-in,
   * an e-mail that asks the person to sign in with it (`signIn` 'microsoft' or 'oidc': no link, no
   * password; the first such sign-in links the account and enables it; the person's pending
   * password links are cancelled). The token, the status change and
   * the audit row are written first, the e-mail goes last.
   *
   * With `commitThenRun` (the HTTP route) those writes are committed and the
   * request's connection given back before the e-mail waits on the mail
   * queue, whose rate limit and retries can take minutes: the request never
   * holds its transaction open on the mail service (the server would end it
   * after the idle limit, taking the token with it, while the e-mail with its
   * link still went out). A send that fails then leaves the invitation saved
   * without its e-mail: the answer says so, and inviting again sends a new
   * link. Without it (a caller with its own transaction) a failed send fails
   * the call, as before.
   */
  async inviteUser(
    id: string,
    actorId?: string | null,
    baseUrl?: string,
    opts?: { manager?: EntityManager; commitThenRun?: CommitThenRunFn; signIn?: InviteSignIn; roleGrant?: RoleGrantActor },
  ) {
    const repo = this.getRepo(opts?.manager);
    await lockPeople(opts?.manager ?? repo.manager, [id]);
    const user = await repo.findOne({ where: { id }, relations: ['role'] });
    if (!user) throw new BadRequestException('User not found');
    // The invitation opens the account: not for a person who has more rights than the one inviting.
    if (opts?.roleGrant) await assertPersonWithinActorRights(opts?.manager ?? repo.manager, opts.roleGrant, id);
    if (!user.email) throw new BadRequestException('User email is missing');
    if (user.external_auth_provider) {
      throw new BadRequestException(
        `This user signs in with ${user.external_auth_provider === 'entra' ? 'Microsoft Entra' : 'single sign-on'}. Invitations and passwords are managed by the identity provider.`,
      );
    }
    const signIn: InviteSignIn = opts?.signIn ?? 'password';
    let provider: string | undefined;
    if (signIn === 'oidc') {
      const [server] = await repo.manager.query(
        `SELECT s.display_name FROM tenant_oidc_settings s JOIN tenants t ON t.id = s.tenant_id
          WHERE s.tenant_id = $1 AND t.sso_provider = 'oidc' AND t.sso_enabled`,
        [user.tenant_id],
      );
      if (!server) throw ssoNotSetUp();
      provider = server.display_name;
    }
    if (signIn === 'microsoft') {
      const tenant = await repo.manager.getRepository(Tenant).findOne({ where: { id: user.tenant_id } });
      if (!tenantSignsInWithEntra(tenant)) {
        throw microsoftSignInNotSetUp();
      }
    }

    // The caller passes the link base (the HTTP route: `resolveAppBaseUrl`, common/url.ts). No
    // fallback to the configured address: without the tenant it is no tenant's address in
    // multi-tenant mode.
    const resolvedBaseUrl = baseUrl?.trim();
    if (!resolvedBaseUrl) {
      throw appUrlNotConfigured();
    }
    const normalizedBase = resolvedBaseUrl.replace(/\/$/, '');

    let sendEmail: () => Promise<void>;
    if (signIn !== 'password') {
      const email = {
        to: user.email,
        signInUrl: normalizedBase,
        ...(provider ? { provider } : {}),
        firstName: user.first_name ?? null,
        inviterName: await this.inviterName(repo, actorId),
        tenantId: user.tenant_id ?? null,
        locale: user.locale ?? undefined,
      };
      // One way in at a time: the person's pending password links stop working.
      await this.cancelPasswordLinks(user, { manager: opts?.manager ?? repo.manager });
      sendEmail = () => this.emailService.sendUserMicrosoftInviteEmail(email);
    } else {
      // Read once: the link, its stored expiry and the e-mail state the same duration.
      const lifetime = getInviteLinkTtl();
      const token = buildPasswordResetToken(
        { id: user.id, email: user.email, tenant_id: user.tenant_id },
        crypto.randomBytes(16).toString('hex'),
        lifetime,
      );
      await this.storePasswordResetToken(token, user, lifetime, opts);
      const email = {
        to: user.email,
        inviteUrl: `${normalizedBase}/accept-invite#token=${encodeURIComponent(token)}`,
        expiresInMinutes: linkTtlMinutes(lifetime),
        firstName: user.first_name ?? null,
        inviterName: await this.inviterName(repo, actorId),
        tenantId: user.tenant_id ?? null,
        locale: user.locale ?? undefined,
      };
      sendEmail = () => this.emailService.sendUserInviteEmail(email);
    }

    let result: any;
    // Invited to sign in with the provider, and no way in was ever used: the account has no password
    // and never signed in. It waits for its first sign-in as an invited one, which links it at once
    // (`linksWithoutConfirmation`), without a second e-mail.
    const awaitsFirstSignIn = signIn !== 'password' && !user.last_login_at
      && !(await this.hasPassword(id, { manager: opts?.manager ?? repo.manager }));
    if (user.status === 'invited' || (user.status === 'enabled' && !awaitsFirstSignIn)) {
      // Never demote an active account: for an enabled user the invite email is
      // just a "set your password" onboarding mail. Flipping them to 'invited'
      // would block their existing password login and hide them from the
      // default Users view.
      result = { ...user, password_hash: undefined };
    } else {
      const before = userAuditSnapshot(user);
      user.status = 'invited' as any;
      const saved = await repo.save(user);
      if (this.audit) {
        await this.audit.log(
          { table: 'users', recordId: saved.id, action: 'update', before, after: userAuditSnapshot(saved), userId: actorId ?? null },
          { manager: opts?.manager ?? repo.manager },
        );
      }
      result = { ...saved, password_hash: undefined };
    }

    if (!opts?.commitThenRun) {
      await sendEmail();
      return result;
    }
    let sendError: unknown = null;
    await opts.commitThenRun(async () => {
      try {
        await sendEmail();
      } catch (error) {
        sendError = error;
      }
    });
    if (sendError) {
      // eslint-disable-next-line no-console
      console.error(`[users] invitation of user ${user.id}: saved, but its e-mail could not be sent:`, sendError);
      throw invitationEmailNotSent();
    }
    return result;
  }

  /** The inviting administrator as the invitation e-mail names them: first and last name, or none. */
  private async inviterName(repo: Repository<User>, actorId?: string | null): Promise<string | null> {
    if (!actorId) return null;
    const actor = await repo.findOne({ where: { id: actorId } });
    const name = `${actor?.first_name ?? ''} ${actor?.last_name ?? ''}`.trim();
    return name || null;
  }

  private async storePasswordResetToken(token: string, user: User, lifetime: number, opts?: { manager?: EntityManager }) {
    const decoded = jwt.decode(token) as { exp?: number } | null;
    const expiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + lifetime * 1000);
    const manager = opts?.manager ?? this.passwordResetTokens?.manager;
    if (!manager) {
      throw new BadRequestException('password reset token storage is not configured');
    }
    const repo = manager.getRepository(PasswordResetToken);
    await repo.save(repo.create({
      tenant_id: user.tenant_id,
      user_id: user.id,
      token_hash: crypto.createHash('sha256').update(token).digest('hex'),
      expires_at: expiresAt,
      used_at: null,
    }));
  }

  // Per-user permission editing removed in RBAC model
}
