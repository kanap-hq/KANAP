import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { PlatformAiConfigService } from '../platform-ai-config.service';
import { PlatformAiAdminController } from '../platform-ai-admin.controller';
import { AI_LIMIT_OUT_OF_RANGE, PLATFORM_AI_LIMIT_BOUNDS } from '../platform-ai-limits';

// The limits of the included model: one bound per limit, refused with a code the screen writes
// under the field, before anything is read or written; the page reads the same bounds.

function service() {
  const writes: string[] = [];
  const untouched = () => { throw new Error('nothing is read or written for a refused limit'); };
  const dataSource = {
    query: async (sql: string) => { writes.push(sql); return [{ id: 'platform-1' }]; },
    getRepository: untouched,
  };
  const svc = new PlatformAiConfigService(dataSource as any, {} as any, {} as any, { log: async () => undefined } as any);
  return { svc, writes };
}

function refusal(error: unknown): any {
  assert.ok(error instanceof BadRequestException, `expected a 400, got ${String(error)}`);
  return error.getResponse();
}

async function testRatesOutOfTheirBoundsAreRefusedWithTheirCode() {
  const cases: Array<[keyof typeof PLATFORM_AI_LIMIT_BOUNDS, number]> = [
    ['rate_limit_tenant_per_minute', 99_999_999_999],
    ['rate_limit_tenant_per_minute', 1_001],
    ['rate_limit_tenant_per_minute', 0],
    ['rate_limit_user_per_hour', 10_001],
  ];
  for (const [field, value] of cases) {
    const { svc, writes } = service();
    const body = await svc.updateConfig({ [field]: value } as any, null).then(
      () => assert.fail(`${field} ${value} should be refused`),
      refusal,
    );
    const { min, max } = PLATFORM_AI_LIMIT_BOUNDS[field];
    assert.equal(body.code, AI_LIMIT_OUT_OF_RANGE, `${field} ${value}`);
    assert.deepEqual(body.params, { min, max });
    assert.deepEqual(writes, []);
  }
}

async function testMonthlyMessagesOutOfTheirBoundsAreRefusedWithTheirCode() {
  for (const value of [99_999_999_999, 1_000_001, -1]) {
    const { svc, writes } = service();
    const body = await svc.updateFreeMessageLimit(value, null).then(
      () => assert.fail(`${value} should be refused`),
      refusal,
    );
    assert.equal(body.code, AI_LIMIT_OUT_OF_RANGE);
    assert.deepEqual(body.params, { min: 0, max: 1_000_000 });
    assert.deepEqual(writes, []);
  }
}

async function testThePageReadsTheBounds() {
  const config = {
    getConfig: async () => null,
    getFreeMessageLimit: async () => 1500,
  };
  const controller = new PlatformAiAdminController(
    config as any,
    { getUsageForAllTenants: async () => [] } as any,
    { list: () => [] } as any,
  );
  const answer = await controller.getConfig();
  assert.deepEqual(answer.limit_bounds, PLATFORM_AI_LIMIT_BOUNDS);
  assert.deepEqual(PLATFORM_AI_LIMIT_BOUNDS, {
    rate_limit_tenant_per_minute: { min: 1, max: 1_000 },
    rate_limit_user_per_hour: { min: 1, max: 10_000 },
    monthly_message_limit: { min: 0, max: 1_000_000 },
  });
}

async function main() {
  await testRatesOutOfTheirBoundsAreRefusedWithTheirCode();
  await testMonthlyMessagesOutOfTheirBoundsAreRefusedWithTheirCode();
  await testThePageReadsTheBounds();
  console.log('platform-ai-limits.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
