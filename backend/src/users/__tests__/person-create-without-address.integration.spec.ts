import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { caught, inRequest, refusedWith, req, type Seed, withSeededWorkspace } from './person-create.fixture';

// @database-spec
// `POST /users` writes a person with an address, whoever calls it. Before this rule the bodies below
// answered: `{}` and no body at all, a 500 (the insert reaches the `NOT NULL` of `users.email`, or
// the service reads `params.email` of nothing); `{ email: '' }`, `{ email: '   ' }`, `{ email: 42 }`
// and `{ email: 'abc' }`, a created person whose address is the empty text, the blanks, "42" or
// "abc". Each is now refused before anything is read or written: 400 `USER_EMAIL_REQUIRED` with the
// field, and the workspace as it was, no person, no role row, no history entry.
// The neighbours of the same route: `role_ids` of another type already answers 400
// `ROLE_IDS_INVALID`; `first_name` and `last_name` of another type answer nothing wrong (the text of
// the value is stored), and none of them answers a 500.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'person-create-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

/** What the workspace holds: the people, their roles and their history, in the request's transaction. */
async function workspaceState(runner: QueryRunner, s: Seed) {
  return (await runner.query(
    `SELECT (SELECT count(*)::int FROM users WHERE tenant_id = $1) AS people,
            (SELECT count(*)::int FROM user_roles WHERE tenant_id = $1) AS role_rows,
            (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1 AND table_name IN ('users', 'user_roles')) AS history`,
    [s.tenantId],
  ))[0];
}

function refusedWithoutAddress(error: unknown, label: string) {
  refusedWith(error, BadRequestException, 'USER_EMAIL_REQUIRED', label);
  assert.equal((error as any).getResponse().field, 'email', `${label}: the field named is the address`);
}

/** A body with no address of its own: refused, and the workspace left as it was. */
async function testWithoutAddress(users: any, dataSource: DataSource, s: Seed) {
  const bodies: Array<{ label: string; body: any }> = [
    { label: 'an empty body', body: {} },
    { label: 'a body with no address', body: { first_name: 'Ann', role_ids: [] } },
    { label: 'an empty address', body: { email: '' } },
    { label: 'a blank address', body: { email: '   ' } },
    { label: 'a number as an address', body: { email: 42 } },
    { label: 'null as an address', body: { email: null } },
    { label: 'no body at all', body: undefined },
  ];
  for (const item of bodies) {
    await inRequest(dataSource, s, async (runner) => {
      const before = await workspaceState(runner, s);
      const error = await caught(users.create(item.body, req(runner, s, 'admin')));
      refusedWithoutAddress(error, `POST /users: ${item.label}`);
      assert.deepEqual(await workspaceState(runner, s), before, `${item.label}: the workspace is as it was`);
    });
  }
}

/** An address that is not one: refused with the words the people file uses for it, nothing written. */
async function testAddressThatIsNotAnAddress(users: any, dataSource: DataSource, s: Seed) {
  for (const body of [{ email: 'abc' }, { email: 'ann@' }, { email: 'ann@example' },
    { email: 'ann@.example' }, { email: 'ann@example.' }, { email: 'ann@sub@example.com' }, { email: 'a nn@example.org' }]) {
    await inRequest(dataSource, s, async (runner) => {
      const before = await workspaceState(runner, s);
      const error = await caught(users.create(body, req(runner, s, 'admin')));
      refusedWith(error, BadRequestException, 'CSV_EMAIL_INVALID', `POST /users: address ${body.email}`);
      assert.equal((error as any).getResponse().field, 'email', `address ${body.email}: the field named is the address`);
      assert.deepEqual(await workspaceState(runner, s), before, `address ${body.email}: the workspace is as it was`);
    });
  }
}

/** The neighbours of the route: an unexpected `role_ids`, and names of another type. */
async function testNeighbours(users: any, dataSource: DataSource, s: Seed) {
  for (const value of [42, {}, 'nope']) {
    await inRequest(dataSource, s, async (runner) => {
      const before = await workspaceState(runner, s);
      const error = await caught(users.create({ email: s.email('roles'), role_ids: value }, req(runner, s, 'admin')));
      refusedWith(error, BadRequestException, 'ROLE_IDS_INVALID', `POST /users: role_ids ${JSON.stringify(value)}`);
      assert.deepEqual(await workspaceState(runner, s), before, `role_ids ${JSON.stringify(value)}: the workspace is as it was`);
    });
  }
  // A name of another type is stored as the text of its value: no refusal, and above all no 500.
  for (const value of [42, {}]) {
    await inRequest(dataSource, s, async (runner) => {
      const error = await caught(users.create({ email: s.email('names'), first_name: value, last_name: value, role_ids: [] }, req(runner, s, 'admin')));
      if (error) assert.ok((error as any).getStatus?.() < 500, `first_name ${JSON.stringify(value)}: no server error`);
    });
  }
}

withSeededWorkspace('person-create-without-address.integration.spec', async (users, dataSource, s) => {
  await testWithoutAddress(users, dataSource, s);
  await testAddressThatIsNotAnAddress(users, dataSource, s);
  await testNeighbours(users, dataSource, s);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});