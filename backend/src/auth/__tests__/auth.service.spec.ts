import * as assert from 'node:assert/strict';
import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';
import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService, FIXED_PASSWORD_HASH } from '../auth.service';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { ACCESS_TOKEN_PURPOSE, PASSWORD_RESET_PURPOSE } from '../access-token.util';
import { deriveSecret, getPasswordResetSecret } from '../token-secret.util';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createContext(req: any) {
  return {
    getHandler: () => 'handler',
    getClass: () => 'controller',
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

function guardRequest(accessToken: string, tenantId: string) {
  return {
    headers: { authorization: `Bearer ${accessToken}` },
    tenant: { id: tenantId },
  };
}

function createService() {
  const state = {
    findOneArgs: [] as any[],
    saveArgs: [] as any[],
    updateArgs: [] as any[],
    deleteArgs: [] as any[],
  };

  const repo = {
    create: (value: any) => ({ ...value }),
    save: async (value: any) => {
      state.saveArgs.push(value);
      return value;
    },
    findOne: async (value: any): Promise<Record<string, unknown> | null> => {
      state.findOneArgs.push(value);
      return null;
    },
    update: async (where: any, values: any) => {
      state.updateArgs.push({ where, values });
      return { affected: 1 };
    },
    delete: async (value: any) => {
      state.deleteArgs.push(value);
      return { affected: 1 };
    },
  };

  const service = new AuthService({} as any, repo as any, repo as any);
  return { service, repo, state };
}

async function testSignTokensIncludeTenantIdInAccessAndRefreshTokens() {
  process.env.JWT_SECRET = 'auth-service-spec-secret';
  const { service, state } = createService();

  const result = await service.signTokens({
    id: 'user-1',
    email: 'user@example.com',
    role: { role_name: 'Member' },
    tenant_id: 'tenant-1',
  });

  const payload = jwt.verify(result.access_token, process.env.JWT_SECRET as string) as Record<string, any>;

  assert.equal(payload.sub, 'user-1');
  assert.equal(payload.tenant_id, 'tenant-1');
  assert.equal(state.saveArgs.length, 1);
  assert.equal(state.saveArgs[0]?.tenant_id, 'tenant-1');
}

async function testRefreshAccessTokenRejectsTenantMismatchAndMintsTenantBoundTokens() {
  process.env.JWT_SECRET = 'auth-service-spec-secret';
  const refreshToken = 'refresh-token-raw';
  const expectedHash = hashToken(refreshToken);
  const { service, repo, state } = createService();

  repo.findOne = async (value: any) => {
    state.findOneArgs.push(value);
    if (value?.where?.token_hash === expectedHash && value?.where?.tenant_id === 'tenant-1') {
      return {
        id: 'refresh-record-1',
        tenant_id: 'tenant-1',
        expires_at: new Date(Date.now() + 60_000),
        user: {
          id: 'user-1',
          email: 'user@example.com',
          role: { role_name: 'Member' },
          // `refreshAccessToken` refuses a disabled account; the fixture must carry a status.
          status: 'enabled',
        },
      };
    }
    return null;
  };

  await assert.rejects(
    () => service.refreshAccessToken(refreshToken, 'tenant-2'),
    (error: unknown) => {
      assert.ok(error instanceof UnauthorizedException);
      return true;
    },
  );

  assert.deepEqual(state.findOneArgs[0]?.where, {
    token_hash: expectedHash,
    tenant_id: 'tenant-2',
  });

  const refreshed = await service.refreshAccessToken(refreshToken, 'tenant-1');
  const payload = jwt.verify(refreshed.access_token, process.env.JWT_SECRET as string) as Record<string, any>;

  assert.deepEqual(state.findOneArgs[1]?.where, {
    token_hash: expectedHash,
    tenant_id: 'tenant-1',
  });
  assert.equal(payload.tenant_id, 'tenant-1');
  // The renewal updates the session it read, in its tenant; it never saves (re-inserts) it.
  assert.equal(state.saveArgs.length, 0);
  assert.equal(state.updateArgs.length, 1);
  assert.deepEqual(state.updateArgs[0].where, { id: 'refresh-record-1', tenant_id: 'tenant-1' });
  assert.ok(state.updateArgs[0].values.expires_at instanceof Date);

  // A session closed between the read and the update is not renewed.
  repo.update = async () => ({ affected: 0 });
  await assert.rejects(() => service.refreshAccessToken(refreshToken, 'tenant-1'), UnauthorizedException);
}

async function testRevokeTokenDeletesByHashAndTenant() {
  const refreshToken = 'refresh-token-raw';
  const expectedHash = hashToken(refreshToken);
  const { service, repo, state } = createService();
  // One DELETE ... RETURNING: the session is removed and its account read in the same statement.
  const statements: Array<{ where: string; params: Record<string, unknown>; returning: unknown }> = [];
  let closed: Array<{ user_id: string }> = [{ user_id: 'user-1' }];
  (repo as any).createQueryBuilder = () => {
    const statement: any = { where: '', params: {}, returning: null };
    const builder: any = {
      delete: () => builder,
      where: (where: string, params: Record<string, unknown>) => {
        statement.where = where;
        statement.params = params;
        return builder;
      },
      returning: (columns: unknown) => {
        statement.returning = columns;
        return builder;
      },
      execute: async () => {
        statements.push(statement);
        return { raw: closed, affected: closed.length };
      },
    };
    return builder;
  };

  assert.equal(await service.revokeToken(refreshToken, 'tenant-1'), 'user-1');
  assert.equal(statements.length, 1);
  assert.equal(statements[0].where, 'token_hash = :tokenHash AND tenant_id = :tenantId');
  assert.deepEqual(statements[0].params, { tokenHash: expectedHash, tenantId: 'tenant-1' });
  assert.equal(statements[0].returning, 'user_id');
  assert.equal(state.findOneArgs.length, 0, 'no read before the delete');
  assert.equal(state.deleteArgs.length, 0);

  // No session of the tenant with this token: nothing closed.
  closed = [];
  assert.equal(await service.revokeToken(refreshToken, 'tenant-1'), null);
}

async function testPasswordResetConsumesTokenAndRevokesSessions() {
  process.env.JWT_SECRET = 'auth-service-spec-secret';
  const resetTokenRepoState = {
    saved: [] as any[],
    updates: [] as any[],
    /** The writes in order: the person's lock (`lockPeople`), then the link consumed. */
    steps: [] as string[],
  };
  const resetTokenRepo = {
    manager: {
      query: async (sql: string, params: any[]) => {
        if (/FOR UPDATE/.test(sql)) resetTokenRepoState.steps.push(`lock ${params[0].join(',')}`);
        return [];
      },
    },
    create: (value: any) => ({ id: 'reset-token-1', ...value }),
    save: async (value: any) => {
      resetTokenRepoState.saved.push(value);
      return value;
    },
    findOne: async (query: any) => {
      const hash = query?.where?.token_hash;
      const saved = resetTokenRepoState.saved.find((entry) => entry.token_hash === hash);
      if (!saved || saved.used_at) return null;
      return saved;
    },
    update: async (where: any, value: any) => {
      resetTokenRepoState.updates.push({ where, value });
      resetTokenRepoState.steps.push('consume');
      const saved = resetTokenRepoState.saved.find((entry) => entry.id === where.id && entry.used_at === null);
      if (!saved) return { affected: 0 };
      saved.used_at = value.used_at;
      return { affected: 1 };
    },
  };
  const refreshRepo = {
    delete: async (value: any) => {
      assert.deepEqual(value, { user_id: 'user-1' });
      return { affected: 2 };
    },
  };
  const users = {
    findById: async () => ({
      id: 'user-1',
      email: 'user@example.com',
      tenant_id: 'tenant-1',
      status: 'enabled',
      role: { role_name: 'Member' },
    }),
    updateUser: async () => ({ id: 'user-1' }),
  };
  const service = new AuthService(users as any, refreshRepo as any, resetTokenRepo as any);

  const token = await service.createPasswordResetToken({
    id: 'user-1',
    email: 'user@example.com',
    tenant_id: 'tenant-1',
  });

  await service.resetPasswordWithToken(token, 'NextPassword!2026');

  assert.equal(resetTokenRepoState.updates.length, 1);
  // The person is locked before the link is consumed: the order of a change of password.
  assert.deepEqual(resetTokenRepoState.steps, ['lock user-1', 'consume']);
  await assert.rejects(() => service.resetPasswordWithToken(token, 'OtherPassword!2026'));
}

/** A refused link always gets the same answer: it never says whether the link or the account existed. */
async function testEveryRefusedResetLinkGetsTheSameAnswer() {
  process.env.JWT_SECRET = 'auth-service-spec-secret';
  const saved: any[] = [];
  const resetTokenRepo = {
    manager: { query: async () => [] },
    create: (value: any) => ({ id: `link-${saved.length}`, ...value }),
    save: async (value: any) => { saved.push(value); return value; },
    findOne: async ({ where }: any) => saved.find((link) => link.token_hash === where.token_hash && !link.used_at) ?? null,
    update: async () => ({ affected: 1 }),
  };
  const person = { id: 'user-1', email: 'user@example.com', tenant_id: 'tenant-1', status: 'enabled', role: { role_name: 'Member' } };
  let account: any = person;
  const service = new AuthService({ findById: async () => account } as any, {} as any, resetTokenRepo as any);
  const issued = () => service.createPasswordResetToken({ id: 'user-1', email: person.email, tenant_id: 'tenant-1' });
  const cases: Array<[string, () => Promise<string>, any?]> = [
    ['no link at all', async () => 'nothing'],
    ['another kind of token', async () => {
      const claims = jwt.decode(await issued()) as any;
      return jwt.sign({ ...claims, purpose: 'other' }, getPasswordResetSecret());
    }],
    ['a used link', async () => { const token = await issued(); saved[saved.length - 1].used_at = new Date(); return token; }],
    ['an expired link', async () => { const token = await issued(); saved[saved.length - 1].expires_at = new Date(0); return token; }],
    ['a deleted account', issued, null],
    ['another address', issued, { ...person, email: 'moved@example.com' }],
    ['a disabled account', issued, { ...person, status: 'disabled' }],
    ['an account of the company sign-in', issued, { ...person, external_auth_provider: 'entra' }],
  ];
  for (const [label, link, holder = person] of cases) {
    const token = await link();
    account = holder;
    await assert.rejects(() => service.resetPasswordWithToken(token, 'NextPassword!2026'), (error: any) => {
      assert.deepEqual(error.getResponse?.(), { code: 'PASSWORD_LINK_INVALID', message: 'invalid or expired token' }, label);
      return true;
    });
  }
}

async function testEveryAccessTokenPathIsMarkedAsAnAccessToken() {
  process.env.JWT_SECRET = 'auth-service-spec-secret';
  // No deadline: the guard refuses a token without the marker, so each acceptance below proves
  // that path marks its token.
  process.env.JWT_LEGACY_ACCESS_TOKEN_DEADLINE = '';
  const { service, repo } = createService();

  repo.findOne = async () => ({
    id: 'refresh-record-1',
    tenant_id: 'tenant-1',
    expires_at: new Date(Date.now() + 60_000),
    user: { id: 'user-1', email: 'user@example.com', role: { role_name: 'Member' }, status: 'enabled' },
  });

  const signed = await service.signTokens({
    id: 'user-1',
    email: 'user@example.com',
    role: { role_name: 'Member' },
    tenant_id: 'tenant-1',
  });
  const refreshed = await service.refreshAccessToken('refresh-token-raw', 'tenant-1');
  const exchanged = service.signToken({
    id: 'user-1',
    email: 'user@example.com',
    role: { role_name: 'Member' },
    tenant_id: 'tenant-1',
  });

  const guard = new JwtAuthGuard({ getAllAndOverride: () => false } as any);
  for (const [label, token] of [
    ['login', signed.access_token],
    ['refresh', refreshed.access_token],
    ['provisioning exchange', exchanged.access_token],
  ] as const) {
    const payload = jwt.verify(token, process.env.JWT_SECRET as string) as Record<string, unknown>;
    assert.equal(payload.purpose, ACCESS_TOKEN_PURPOSE, `${label} access token must carry the purpose marker`);
    assert.equal(
      guard.canActivate(createContext(guardRequest(token, 'tenant-1'))),
      true,
      `${label} access token must be accepted by the guard`,
    );
  }
}

async function testLegacyPasswordResetTokenSignedWithJwtSecretIsRejected() {
  process.env.JWT_SECRET = 'auth-service-spec-secret';
  process.env.PASSWORD_RESET_SECRET = '';
  const resetTokenRepoState = { saved: [] as any[], updates: [] as any[] };
  const resetTokenRepo = {
    // `lockPeople` takes the person's row first; nothing to lock here.
    manager: { query: async () => [] },
    create: (value: any) => ({ id: 'reset-token-1', ...value }),
    save: async (value: any) => {
      resetTokenRepoState.saved.push(value);
      return value;
    },
    findOne: async (query: any) => {
      const saved = resetTokenRepoState.saved.find((entry) => entry.token_hash === query?.where?.token_hash);
      return !saved || saved.used_at ? null : saved;
    },
    update: async (where: any, value: any) => {
      resetTokenRepoState.updates.push({ where, value });
      const saved = resetTokenRepoState.saved.find((entry) => entry.id === where.id && entry.used_at === null);
      if (!saved) return { affected: 0 };
      saved.used_at = value.used_at;
      return { affected: 1 };
    },
  };
  const users = {
    findById: async () => ({
      id: 'user-1',
      email: 'user@example.com',
      tenant_id: 'tenant-1',
      status: 'enabled',
      role: { role_name: 'Member' },
    }),
    updateUser: async () => ({ id: 'user-1' }),
    enableUser: async () => ({ id: 'user-1' }),
  };
  const service = new AuthService(users as any, { delete: async () => ({ affected: 0 }) } as any, resetTokenRepo as any);

  // A link issued by the previous build: same claims, signed with the shared access-token secret.
  const legacyUser = { id: 'user-1', email: 'user@example.com', tenant_id: 'tenant-1' };
  const legacyToken = jwt.sign(
    { purpose: PASSWORD_RESET_PURPOSE, ...legacyUser, jti: 'legacy-jti' },
    process.env.JWT_SECRET as string,
    { expiresIn: '1h' },
  );
  const currentToken = await service.createPasswordResetToken(legacyUser);
  assert.equal(resetTokenRepoState.saved.length, 1, 'only the current-family link is persisted');

  const guard = new JwtAuthGuard({ getAllAndOverride: () => false } as any);
  const rejects = (token: string, label: string) => assert.throws(
    () => guard.canActivate(createContext(guardRequest(token, 'tenant-1'))),
    (error: unknown) => {
      assert.ok(error instanceof UnauthorizedException, label);
      return true;
    },
    label,
  );

  // The link of the previous build is neither a usable credential nor a usable reset link.
  rejects(legacyToken, 'legacy reset link as Bearer');
  await assert.rejects(() => service.resetPasswordWithToken(legacyToken, 'NextPassword!2026'));
  assert.equal(resetTokenRepoState.updates.length, 0, 'the previous build key can no longer consume a link');

  // Current links stay usable, and are still not credentials.
  rejects(currentToken, 'current reset link as Bearer');
  await service.resetPasswordWithToken(currentToken, 'NextPassword!2026');
  assert.equal(resetTokenRepoState.updates.length, 1, 'exactly one consumption');
  rejects(currentToken, 'consumed reset link as Bearer');
  await assert.rejects(() => service.resetPasswordWithToken(currentToken, 'OtherPassword!2026'));
}

/**
 * Every sign-in that reaches the account lookup runs exactly one argon2 check: against the
 * account's hash, or against FIXED_PASSWORD_HASH for an unknown address, an account without a
 * local password and a directory account. The answers stay the same.
 */
async function testEveryRefusedSignInRunsOnePasswordCheck() {
  const accountHash = await argon2.hash('Right-pass-2026', { type: argon2.argon2id });
  const role = { role_name: 'Member', is_system: false };
  const accounts: Record<string, any> = {
    'ada@example.com': { id: 'user-ada', email: 'ada@example.com', password_hash: accountHash, status: 'enabled', role },
    'invited@example.com': { id: 'user-invited', email: 'invited@example.com', password_hash: null, status: 'invited', role },
    'directory@example.com': {
      id: 'user-directory',
      email: 'directory@example.com',
      password_hash: null,
      external_auth_provider: 'entra',
      status: 'enabled',
      role,
    },
  };
  const users = {
    findByEmailForSignIn: async (email: string) => accounts[email] ?? null,
    lockForSignIn: async (user: { id: string }) => {
      const account = Object.values(accounts).find((candidate) => candidate.id === user.id);
      return account ? { password_hash: account.password_hash, status: account.status } : null;
    },
  };
  const service = new AuthService(users as any, {} as any, {} as any);
  const checks: string[] = [];
  const realCheck = (service as any).verifyPasswordHash;
  (service as any).verifyPasswordHash = async (hash: string, password: string) => {
    checks.push(hash);
    return realCheck(hash, password);
  };

  const refusal = async (email: string, password: string) => {
    checks.length = 0;
    let caught: any = null;
    try {
      await service.validateUser(email, password);
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof UnauthorizedException, `${email}: refused with a 401`);
    return { status: caught.getStatus(), body: caught.getResponse(), checks: [...checks] };
  };
  const invalid = { status: 401, body: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' } };

  for (const email of ['nobody@example.com', 'invited@example.com', 'directory@example.com']) {
    const refused = await refusal(email, 'Right-pass-2026');
    assert.deepEqual({ status: refused.status, body: refused.body }, invalid, `${email}: the same answer`);
    assert.deepEqual(refused.checks, [FIXED_PASSWORD_HASH], `${email}: one check, against the fixed hash`);
  }
  // The password of the fixed hash is unknown, and would not sign in anyway: the answer is no.
  (service as any).verifyPasswordHash = async (hash: string) => {
    checks.push(hash);
    return true;
  };
  const matchingFixed = await refusal('nobody@example.com', 'Right-pass-2026');
  assert.deepEqual({ status: matchingFixed.status, body: matchingFixed.body }, invalid);
  (service as any).verifyPasswordHash = async (hash: string, password: string) => {
    checks.push(hash);
    return realCheck(hash, password);
  };

  const wrong = await refusal('ada@example.com', 'Wrong-pass-0');
  assert.deepEqual({ status: wrong.status, body: wrong.body }, invalid);
  assert.deepEqual(wrong.checks, [accountHash], 'a wrong password: one check, against the account hash');

  checks.length = 0;
  assert.equal((await service.validateUser('ada@example.com', 'Right-pass-2026')).id, 'user-ada');
  assert.deepEqual(checks, [accountHash]);

  // The fixed hash has the parameters an account hash gets today: the check costs the same.
  // Compared as values: argon2 0.45 writes the costs in another order (`m=65536,p=4,t=3`).
  const parameters = (hash: string) => {
    const [, algorithm, version, costs] = hash.split('$');
    const cost = Object.fromEntries(costs.split(',').map((pair) => pair.split('=')));
    return { algorithm, version, m: cost.m, t: cost.t, p: cost.p };
  };
  assert.deepEqual(parameters(FIXED_PASSWORD_HASH), parameters(accountHash));
  assert.equal(await argon2.verify(FIXED_PASSWORD_HASH, 'Right-pass-2026'), false);
}

async function run() {
  await testSignTokensIncludeTenantIdInAccessAndRefreshTokens();
  await testRefreshAccessTokenRejectsTenantMismatchAndMintsTenantBoundTokens();
  await testRevokeTokenDeletesByHashAndTenant();
  await testPasswordResetConsumesTokenAndRevokesSessions();
  await testEveryRefusedResetLinkGetsTheSameAnswer();
  await testEveryAccessTokenPathIsMarkedAsAnAccessToken();
  await testLegacyPasswordResetTokenSignedWithJwtSecretIsRejected();
  await testEveryRefusedSignInRunsOnePasswordCheck();
}

void run();
