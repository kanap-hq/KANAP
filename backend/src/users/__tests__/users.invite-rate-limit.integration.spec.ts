import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getStorageToken, ThrottlerModule, ThrottlerStorage } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import dataSource from '../../data-source';
import {
  ActivatedTenant,
  buildServices,
  cleanupTenants,
  createActivatedTenant,
  inTenant,
  runSpecs,
  Services,
} from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { AuditService } from '../../audit/audit.service';
import { StripeConfigService } from '../../billing/stripe';
import { RATE_LIMITS } from '../../common/rate-limit';
import { takeRateLimit } from '../../common/rate-limit.guard';
import { useRequestPipeline } from '../../common/request-pipeline';
import { ListContextsService } from '../../common/list-context/list-contexts.service';
import { Features } from '../../config/features';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { Role } from '../../roles/role.entity';
import { INVITATIONS_PER_TENANT, INVITATIONS_PER_USER } from '../invitation-rate-limit';
import { UserRole } from '../user-role.entity';
import { User } from '../user.entity';
import { UsersDeleteService } from '../users-delete.service';
import { UsersController } from '../users.controller';
import { UsersService } from '../users.service';

// The invitations a person, and a workspace in multi-tenant mode, may send over an hour, on the real
// route and service with a mail service that only counts:
// - inviting 200 people at once, as the users page does, goes through;
// - past the limit the invitation is refused with a code: nothing is written, no e-mail leaves, and
//   it goes through again once the hour has passed;
// - a refusal before the e-mail is queued takes nothing from the limit (an unknown person, e-mail
//   turned off), an e-mail the mail service could not send does;
// - people with limited data access, whose invitations are all refused, take nothing from the
//   workspace's hour;
// - on-premise the person's limit alone applies.

const BULK = 200;

let app: INestApplication;
let svc: Services;
let a: ActivatedTenant;
let storage: ThrottlerStorage;
let secondAdmin = '';
let guest = '';
let mails: string[] = [];
let mailFails = false;

// The counts read the clock at each call: an hour passes at once.
const realNow = Date.now;
let ahead = 0;
Date.now = () => realNow() + ahead;
const anHourLater = () => { ahead += 60 * 60_000 + 1_000; };

const mail = {
  sendUserInviteEmail: async ({ to }: { to: string }) => {
    mails.push(to);
    if (mailFails) throw new Error('mail provider down');
  },
};

async function addPerson(name: string, role: string, status: string): Promise<string> {
  return inTenant(a.tenantId, async (manager) => {
    const [row] = await manager.query(
      `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
       SELECT $1, $2, 'Probe', $3, id, $5 FROM roles WHERE tenant_id = $1 AND role_name = $4 RETURNING id`,
      [a.tenantId, `${name}-${a.slug}@probe.invalid`, name, role, status]);
    await manager.query(
      `INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) SELECT $1, $2, role_id, true FROM users WHERE id = $2`, [a.tenantId, row.id]);
    return row.id;
  });
}

async function invite(personId: string, actorId = a.ownerId): Promise<{ status: number; body: any }> {
  const { port } = app.getHttpServer().address() as AddressInfo;
  const token = svc.auth.signToken({ id: actorId, email: a.ownerEmail, tenant_id: a.tenantId }).access_token;
  const res = await fetch(`http://127.0.0.1:${port}/users/${personId}/invite`, {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, body: await res.json() };
}

/** Uses `amount` of the hour, as so many invitations would. */
async function use(amount: number, actorId = a.ownerId) {
  const outcome = await takeRateLimit(storage, [
    { budget: INVITATIONS_PER_USER, tracker: `${a.tenantId}:${actorId}`, amount },
    { budget: INVITATIONS_PER_TENANT, tracker: a.tenantId, amount },
  ]);
  assert.ok(outcome.ok, `${amount} more invitations fit`);
}

/** Every trace an invitation leaves on the person. */
async function traces(personId: string) {
  const [row] = await inTenant(a.tenantId, (manager) => manager.query(
    `SELECT status, (SELECT count(*)::int FROM password_reset_tokens WHERE tenant_id = $1 AND user_id = $2) AS links
       FROM users WHERE tenant_id = $1 AND id = $2`, [a.tenantId, personId]));
  return row;
}

async function testLimitsLeaveRoomForAFirstDay() {
  assert.ok(RATE_LIMITS.invitationsPerUser.limit >= 2 * BULK, 'two hundred people, and as many again');
  assert.ok(RATE_LIMITS.invitationsPerTenant.limit >= RATE_LIMITS.invitationsPerUser.limit);
}

async function testTwoHundredAtOnce() {
  mails = [];
  const statuses: number[] = [];
  for (let sent = 0; sent < BULK; sent += 5) {
    statuses.push(...(await Promise.all(Array.from({ length: 5 }, () => invite(guest)))).map((answer) => answer.status));
  }
  assert.deepEqual([...new Set(statuses)], [201]);
  assert.equal(mails.length, BULK);
}

async function testRefusedThenSentAgain() {
  anHourLater();
  await use(INVITATIONS_PER_USER.limit - 1);
  mails = [];
  assert.equal((await invite(guest)).status, 201, 'the last one of the hour');
  const waiting = await addPerson('waiting', 'Contact', 'disabled');
  const refused = await invite(waiting);
  assert.equal(refused.status, 429);
  assert.equal(refused.body.code, 'INVITATIONS_RATE_LIMITED');
  assert.equal(mails.length, 1, 'no e-mail for the refused one');
  assert.deepEqual(await traces(waiting), { status: 'disabled', links: 0 }, 'nothing is written');
  assert.equal((await invite(waiting, secondAdmin)).status, 201, 'another administrator has their own limit');
  anHourLater();
  assert.equal((await invite(guest)).status, 201, 'an hour later');
}

async function testWorkspaceLimit() {
  anHourLater();
  const half = INVITATIONS_PER_TENANT.limit - INVITATIONS_PER_USER.limit;
  await use(INVITATIONS_PER_USER.limit, '00000000-0000-4000-8000-000000000001');
  await use(half - 1, '00000000-0000-4000-8000-000000000002');
  assert.equal((await invite(guest)).status, 201);
  const refused = await invite(guest);
  assert.equal(refused.body.code, 'INVITATIONS_RATE_LIMITED', 'the workspace has used its hour');
  (Features as any).SINGLE_TENANT = true;
  try {
    assert.equal((await invite(guest)).status, 201, 'on-premise the workspace is the whole installation: no limit of its own');
  } finally {
    (Features as any).SINGLE_TENANT = false;
  }
}

async function testWhatCounts() {
  anHourLater();
  await use(INVITATIONS_PER_USER.limit - 1);
  mails = [];
  assert.equal((await invite('00000000-0000-4000-8000-00000000dead')).status, 400, 'an unknown person');
  (Features as any).EMAIL_ENABLED = false;
  const off = await invite(guest);
  (Features as any).EMAIL_ENABLED = true;
  assert.ok(off.status >= 400 && off.status !== 429, `e-mail turned off: ${off.status}`);
  assert.equal(mails.length, 0);

  mailFails = true;
  const consoleError = console.error;
  console.error = () => undefined;
  const failed = await invite(guest);
  console.error = consoleError;
  mailFails = false;
  assert.deepEqual([failed.status, failed.body.code], [503, 'INVITATION_EMAIL_NOT_SENT'], 'the refusals above left room for one');
  assert.equal((await invite(guest)).body.code, 'INVITATIONS_RATE_LIMITED', 'an e-mail that was queued counts');
}

async function testRefusedForDataAccessTakesNothing() {
  anHourLater();
  // An Administrator always reads all data: these two manage the users through another role.
  await inTenant(a.tenantId, async (manager) => {
    const [role] = await manager.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'User manager') RETURNING id`, [a.tenantId]);
    await manager.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'users', 'admin')`, [a.tenantId, role.id]);
  });
  const limited = [await addPerson('limited-1', 'User manager', 'enabled'), await addPerson('limited-2', 'User manager', 'enabled')];
  await inTenant(a.tenantId, (manager) => manager.query(
    `UPDATE users SET data_access_mode = 'limited' WHERE tenant_id = $1 AND id = ANY($2)`, [a.tenantId, limited]));
  // Three invitations are left to the workspace.
  await use(INVITATIONS_PER_USER.limit, '00000000-0000-4000-8000-000000000003');
  await use(INVITATIONS_PER_TENANT.limit - INVITATIONS_PER_USER.limit - 3, '00000000-0000-4000-8000-000000000004');
  mails = [];
  for (const person of limited) {
    for (let i = 0; i < 5; i += 1) assert.equal((await invite(guest, person)).status, 403, 'refused for data access, never for the limit');
  }
  assert.equal(mails.length, 0);
  assert.equal((await invite(guest)).status, 201, 'the administrator still invites');
}

async function main() {
  process.env.RATE_LIMIT_ENABLED = 'true';
  process.env.APP_BASE_URL = 'https://kanap.example.test';
  process.env.JWT_SECRET ||= 'invite-limit-spec-signing-key-0123456789';
  (Features as any).EMAIL_ENABLED = true;
  (Features as any).SINGLE_TENANT = false;

  const setup = async () => {
    svc = buildServices();
    (svc.users as any).emailService = mail;
    a = await createActivatedTenant(svc, { tag: 'invl', orgName: 'Invitation limits' });
    secondAdmin = await addPerson('second-admin', 'Administrator', 'enabled');
    guest = await addPerson('guest', 'Contact', 'contact');
    const permissions = new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission));

    @Module({
      imports: [ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 10 }] })],
      controllers: [UsersController],
      providers: [
        ListContextsService,
        { provide: DataSource, useValue: dataSource },
        { provide: UsersService, useValue: svc.users },
        { provide: UsersDeleteService, useValue: {} },
        { provide: PermissionsService, useValue: permissions },
        { provide: AuditService, useValue: svc.audit },
        { provide: StripeConfigService, useValue: { isConfigured: () => false } },
        ...[UserRole, Role, User].map((entity) => ({ provide: getRepositoryToken(entity), useValue: dataSource.getRepository(entity as any) })),
      ],
    })
    class InvitationProbeModule {}
    app = await NestFactory.create(InvitationProbeModule, { logger: false, abortOnError: false });
    app.use((req: any, _res: any, next: () => void) => { req.tenant = { id: a.tenantId, slug: a.slug, name: 'Invitation limits' }; next(); });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    storage = app.get(getStorageToken(), { strict: false });
  };
  const teardown = async () => {
    await app?.close();
    await cleanupTenants([a?.tenantId]);
  };
  await runSpecs('users.invite-rate-limit.integration.spec', [
    setup, testLimitsLeaveRoomForAFirstDay, testTwoHundredAtOnce, testRefusedThenSentAgain, testWorkspaceLimit, testWhatCounts, testRefusedForDataAccessTakesNothing, teardown,
  ]);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
