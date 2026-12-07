import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { USER_EMAIL_REQUIRED_MESSAGE, USER_EMAIL_TAKEN_MESSAGE } from '../users.service';
import { caught, inRequest, refusedWith, req, type Seed, withSeededWorkspace } from './person-create.fixture';

// @database-spec
// `PATCH /users/:id` on a body whose `email` changes the person's address takes the same refusals as
// `POST /users`. Before this rule the address was stored as it came: `{ email: '' }`, `{ email: '   ' }`,
// `{ email: null }`, `{ email: 42 }` and `{ email: 'abc' }` wrote that address on the person, and the
// address of another person fell on the database's own error instead of the person's one. Each is now
// refused before anything is written: 400 `USER_EMAIL_REQUIRED`, 400 `CSV_EMAIL_INVALID`, 409
// `USER_EMAIL_TAKEN`, with the words of the creation, and the person's row and history as they were.
// Two changes of one new address at the same time write one person: the second is refused
// `USER_EMAIL_TAKEN`, not the generic error.
// A body that leaves the address alone is not judged: the person whose stored address is empty or is
// not one keeps it, and may be changed on their other fields.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'person-create-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

/** The person as stored: their address, the fields a change writes, and their history. */
async function personRow(runner: QueryRunner, userId: string) {
  return (await runner.query(
    `SELECT u.email, u.first_name, u.last_name, u.status, u.role_id, u.updated_at,
            (SELECT count(*)::int FROM audit_log WHERE table_name = 'users' AND record_id = u.id) AS history
       FROM users u WHERE u.id = $1`,
    [userId],
  ))[0];
}

/** The refusal, with the words the creation gives it. `field` is the address for the 400s; the 409 names no field, as at the creation. */
function refusedAsCreated(error: unknown, expected: { code: string; status: number; message: string; field?: string }, label: string, type: any) {
  refusedWith(error, type, expected.code, label);
  assert.equal((error as any).getStatus(), expected.status, `${label}: the status`);
  const response = (error as any).getResponse();
  assert.equal(response.statusCode, expected.status, `${label}: the status of the answer`);
  assert.equal(response.message, expected.message, `${label}: the message of the creation`);
  if (expected.field) assert.equal(response.field, expected.field, `${label}: the field named is the address`);
}

/** No address, and no address at all: 400 `USER_EMAIL_REQUIRED`, the person as they were. */
async function testAddressThatIsNone(users: any, dataSource: DataSource, s: Seed) {
  const cases: Array<{ label: string; email: unknown }> = [
    { label: 'an empty address', email: '' },
    { label: 'a blank address', email: '   ' },
    { label: 'null as an address', email: null },
    { label: 'a number as an address', email: 42 },
  ];
  for (const item of cases) {
    await inRequest(dataSource, s, async (runner) => {
      const before = await personRow(runner, s.users.enabled);
      const error = await caught(users.update(s.users.enabled, { email: item.email }, req(runner, s, 'admin')));
      refusedAsCreated(error, { code: 'USER_EMAIL_REQUIRED', status: 400, message: USER_EMAIL_REQUIRED_MESSAGE, field: 'email' }, `PATCH /users: ${item.label}`, BadRequestException);
      assert.deepEqual(await personRow(runner, s.users.enabled), before, `${item.label}: the person is as they were`);
    });
  }
}

/** An address that is not one: 400 `CSV_EMAIL_INVALID`, the words the people file uses. */
async function testAddressThatIsNotAnAddress(users: any, dataSource: DataSource, s: Seed) {
  for (const email of ['abc', 'ann@', 'ann@example']) {
    await inRequest(dataSource, s, async (runner) => {
      const before = await personRow(runner, s.users.enabled);
      const error = await caught(users.update(s.users.enabled, { email }, req(runner, s, 'admin')));
      refusedAsCreated(error, { code: 'CSV_EMAIL_INVALID', status: 400, message: 'email must be valid', field: 'email' }, `PATCH /users: address ${email}`, BadRequestException);
      assert.deepEqual(await personRow(runner, s.users.enabled), before, `address ${email}: the person is as they were`);
    });
  }
}

/**
 * The address of another person of the workspace, in any case and whatever their status: 409
 * `USER_EMAIL_TAKEN`, no second account, and the person left as they are. The same for a users
 * administrator, who is not an Administrator.
 */
async function testTakenAddress(users: any, dataSource: DataSource, s: Seed) {
  for (const item of [
    { label: 'an administrator, the address as it is stored', who: 'admin' as const, target: 'disabled' as const, from: 'enabled' as const, email: (s: Seed) => s.email('enabled') },
    { label: 'an administrator, the address in capitals', who: 'admin' as const, target: 'disabled' as const, from: 'invited' as const, email: (s: Seed) => s.email('invited').toUpperCase() },
    { label: 'a users administrator, the address of a disabled person', who: 'ua' as const, target: 'enabled' as const, from: 'disabled' as const, email: (s: Seed) => s.email('disabled') },
  ]) {
    await inRequest(dataSource, s, async (runner) => {
      const address = item.email(s);
      const before = await personRow(runner, s.users[item.target]);
      const error = await caught(users.update(s.users[item.target], { email: address }, req(runner, s, item.who)));
      refusedAsCreated(error, { code: 'USER_EMAIL_TAKEN', status: 409, message: USER_EMAIL_TAKEN_MESSAGE }, `PATCH /users: ${item.label}`, ConflictException);
      assert.deepEqual(await personRow(runner, s.users[item.target]), before, `${item.label}: the person is as they were`);
      const [{ count }] = await runner.query(`SELECT count(*)::int AS count FROM users WHERE lower(email) = $1`, [address.toLowerCase()]);
      assert.equal(count, 1, `${item.label}: no second account`);
    });
  }
}

/**
 * The person's own address comes back, as it is stored or in another case: no refusal. The address is
 * stored as the body writes it, the way the creation stores it. The address sent back as it is stored
 * changes nothing, so the history keeps its rule: a change that changes nothing has no entry.
 */
async function testOwnAddress(users: any, dataSource: DataSource, s: Seed) {
  const own = s.email('invited');
  for (const item of [
    { label: 'as it is stored', email: own, written: own, entries: 0 },
    { label: 'in capitals', email: own.toUpperCase(), written: own.toUpperCase(), entries: 1 },
  ]) {
    await inRequest(dataSource, s, async (runner) => {
      const before = await personRow(runner, s.users.invited);
      const saved = await users.update(s.users.invited, { email: item.email }, req(runner, s, 'admin'));
      assert.equal(saved.email, item.written, `${item.label}: the answer`);
      const row = await personRow(runner, s.users.invited);
      assert.equal(row.email, item.written, `${item.label}: the address written`);
      assert.equal(row.last_name, 'Tester', `${item.label}: the rest of the person`);
      assert.equal(row.history, before.history + item.entries, `${item.label}: the history`);
    });
  }
}

/** A new address, with another field of the same body: both written, and one history entry. */
async function testNewAddress(users: any, dataSource: DataSource, s: Seed) {
  const email = s.email('renamed');
  await inRequest(dataSource, s, async (runner) => {
    const before = await personRow(runner, s.users.enabled);
    const saved = await users.update(s.users.enabled, { email, first_name: 'Renamed' }, req(runner, s, 'admin'));
    assert.equal(saved.email, email, 'the answer');
    const row = await personRow(runner, s.users.enabled);
    assert.equal(row.email, email, 'the address written');
    assert.equal(row.first_name, 'Renamed', 'the other field written');
    assert.equal(row.history, before.history + 1, 'one history entry');
  });
}

/**
 * The rule plays only on a change of address: a person whose stored address is empty (a row the
 * creation would refuse now) keeps it, and is changed on their other fields.
 */
async function testStoredAddressThatIsNotOne(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    await runner.query(`UPDATE users SET email = '' WHERE id = $1`, [s.users.ua]);
    const before = await personRow(runner, s.users.ua);
    assert.equal(before.email, '', 'the stored address is the empty text');
    await users.update(s.users.ua, { first_name: 'Ann' }, req(runner, s, 'admin'));
    const changed = await personRow(runner, s.users.ua);
    assert.equal(changed.first_name, 'Ann', 'the other field is changed');
    assert.equal(changed.email, '', 'the address is left as it is');

    // The same address sent back: no change, so no refusal either.
    await users.update(s.users.ua, { email: '' }, req(runner, s, 'admin'));
    const sentBack = await personRow(runner, s.users.ua);
    assert.equal(sentBack.email, '', 'the address sent back is the one stored');
    assert.equal(sentBack.first_name, 'Ann', 'the other field is still changed');
  });
}

/** Two changes of one new address at the same time, on two connections: one person, the second refused. */
async function testSameAddressAtOnce(users: any, dataSource: DataSource, s: Seed) {
  const email = s.email('race');
  const one = dataSource.createQueryRunner();
  const two = dataSource.createQueryRunner();
  await one.connect();
  await two.connect();
  try {
    for (const runner of [one, two]) {
      await runner.startTransaction();
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [s.tenantId]);
    }
    await users.update(s.users.disabled, { email, first_name: 'First' }, req(one, s, 'ua'));
    let settled = false;
    const second = caught(users.update(s.users.invited, { email, first_name: 'Second' }, req(two, s, 'admin')))
      .finally(() => { settled = true; });
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(settled, false, 'the second change waits for the first');
    await one.commitTransaction();
    refusedWith(await second, ConflictException, 'USER_EMAIL_TAKEN', 'second change of the same address');
    if (two.isTransactionActive) await two.rollbackTransaction();
  } finally {
    for (const runner of [one, two]) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  }
  const rows = await inRequest(dataSource, s, (runner) => runner.query(
    `SELECT first_name FROM users WHERE lower(email) = $1`, [email],
  ));
  assert.deepEqual(rows, [{ first_name: 'First' }], 'one person holds the address');
}

withSeededWorkspace('person-update-email.integration.spec', async (users, dataSource, s) => {
  // Every group runs, so one run names every case that is wrong, not only the first. Each group works
  // in a transaction of its own, rolled back: none depends on what another wrote.
  const failures: string[] = [];
  const groups: Array<[string, (users: any, dataSource: DataSource, s: Seed) => Promise<void>]> = [
    ['an address that is none', testAddressThatIsNone],
    ['an address that is not one', testAddressThatIsNotAnAddress],
    ['a taken address', testTakenAddress],
    ['the own address', testOwnAddress],
    ['a stored address that is not one', testStoredAddressThatIsNotOne],
    ['a new address', testNewAddress],
    ['the same address at once', testSameAddressAtOnce],
  ];
  for (const [label, run] of groups) {
    try {
      await run(users, dataSource, s);
    } catch (error) {
      failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  assert.deepEqual(failures, [], 'PATCH /users/:id and the address');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});