import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EntityManager } from 'typeorm';
import dataSource from '../../data-source';
import { buildServices, cleanupTenants, runSpecs } from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { requestDbTimeoutDefaults } from '../../common/request-db-timeouts';
import { Features } from '../../config/features';
import { PublicController, StartTrialDto } from '../public.controller';
import { TrialSignup } from '../trial-signup.entity';

// Trial activation, one at a time per sign-up: a second activation sent while the first creates the
// workspace is answered at once (409), the first one ends normally, and a link already used is
// refused as before. The transaction has the bounded waits of a request. The organisation name of
// the sign-up form is limited to 120 characters.
// @database-spec: opens the data-source, so run-ci-tests.js runs it on a database lane.

const REQUEST = { protocol: 'https', headers: { host: 'kanap.example.test' } };

async function testOneActivationAtATime() {
  const svc = buildServices();
  let entered!: () => void;
  let release!: () => void;
  const inside = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let waits: Record<string, string> = {};
  // The first activation stops here, inside its transaction, until the second is answered.
  const baseline = Object.create(svc.baseline, {
    provisionDefaultGlobalCoa: {
      value: async (manager: EntityManager) => {
        [waits] = await manager.query(
          `SELECT (SELECT setting FROM pg_settings WHERE name = 'lock_timeout') AS lock, (SELECT setting FROM pg_settings WHERE name = 'statement_timeout') AS statement`,
        );
        entered();
        await gate;
        return svc.baseline.provisionDefaultGlobalCoa(manager);
      },
    },
  });
  const controller = new PublicController(
    svc.tenants, svc.users, baseline, dataSource,
    { send: async () => undefined } as any,
    svc.auth, dataSource.getRepository(TrialSignup), {} as any, {} as any, {} as any,
    { provisionTrialSampleData: async () => undefined } as any,
  );
  const token = randomBytes(32).toString('hex');
  const slug = `rs-one-${randomUUID().slice(0, 8)}`;
  try {
    await dataSource.query(
      `INSERT INTO trial_signups (org_name, slug, email, country_iso, token_hash, expires_at)
       VALUES ('One activation', $1, $2, 'FR', $3, now() + interval '1 hour')`,
      [slug, `owner-${slug}@reset-spec.test`, createHash('sha256').update(token, 'utf8').digest('hex')],
    );
    const first = controller.activateTrial({ token }, REQUEST);
    first.catch(() => undefined);
    await Promise.race([inside, first]);
    let timer: NodeJS.Timeout | undefined;
    try {
      const second = controller.activateTrial({ token }, REQUEST).then(() => null, (error) => error);
      const late = new Promise((resolve) => { timer = setTimeout(() => resolve('late'), 2_000); });
      const answer: any = await Promise.race([second, late]);
      assert.notEqual(answer, 'late', 'the second activation is answered while the first still runs');
      assert.equal(answer?.getStatus?.(), 409, String(answer));
      assert.equal(answer.getResponse().code, 'ACTIVATION_IN_PROGRESS');
    } finally {
      clearTimeout(timer);
      release();
    }
    assert.ok((await first).reset_token, 'the first activation ends normally');
    const { lockTimeoutMs, statementTimeoutMs } = requestDbTimeoutDefaults();
    assert.deepEqual(waits, { lock: String(lockTimeoutMs), statement: String(statementTimeoutMs) });
    const again: any = await controller.activateTrial({ token }, REQUEST).then(() => null, (error) => error);
    assert.equal(again?.getStatus?.(), 400, 'a link already used is refused');
  } finally {
    const created = await dataSource.query(`SELECT id FROM tenants WHERE slug = $1`, [slug]);
    await cleanupTenants(created.map((row: { id: string }) => row.id));
    await dataSource.query(`DELETE FROM trial_signups WHERE slug = $1`, [slug]);
  }
}

/** A connection that cannot start its transaction is given back. */
async function testConnectionGivenBack() {
  for (const step of ['connect', 'startTransaction'] as const) {
    let released = 0;
    const runner = {
      connect: async () => undefined,
      startTransaction: async () => undefined,
      rollbackTransaction: async () => { throw new Error('no transaction'); },
      release: async () => { released += 1; },
      [step]: async () => { throw new Error(`${step} failed`); },
    };
    const controller = new PublicController(
      {} as any, {} as any, {} as any, { createQueryRunner: () => runner } as any, {} as any, {} as any,
      { findOne: async () => ({ id: randomUUID(), slug: 'probe', activated_at: null, expires_at: null }) } as any,
      {} as any, {} as any, {} as any, {} as any,
    );
    await assert.rejects(controller.activateTrial({ token: 'x' }, REQUEST), { message: `${step} failed` });
    assert.equal(released, 1, `${step}: the connection is given back`);
  }
}

async function testOrganisationNameLength() {
  const refused = async (field: 'org' | 'org_name', length: number) => {
    const form = plainToInstance(StartTrialDto, { [field]: 'x'.repeat(length), slug: 'probe', email: 'a@example.test', country_iso: 'FR' });
    return (await validate(form)).map((error) => error.property);
  };
  for (const field of ['org', 'org_name'] as const) {
    assert.deepEqual(await refused(field, 120), [], `${field}: 120 characters`);
    assert.deepEqual(await refused(field, 121), [field], `${field}: 121 characters`);
  }
}

const savedUrl = process.env.APP_BASE_URL;
const savedSingleTenant = Features.SINGLE_TENANT;
process.env.APP_BASE_URL = 'https://kanap.example.test';
(Features as any).SINGLE_TENANT = false;
runSpecs('activate-trial-one-at-a-time.integration.spec', [testOneActivationAtATime, testConnectionGivenBack, testOrganisationNameLength])
  .finally(() => {
    if (savedUrl === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = savedUrl;
    (Features as any).SINGLE_TENANT = savedSingleTenant;
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
