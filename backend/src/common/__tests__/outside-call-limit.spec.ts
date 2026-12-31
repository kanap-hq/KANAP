import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { Controller, ForbiddenException, Get, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AiAgentControlController } from '../../ai/control-plane/agent-control/ai-agent-control.controller';
import { AiIntegrationsController } from '../../ai/ai-integrations.controller';
import { AiModelConfigsController } from '../../ai/ai-model-configs.controller';
import { AiSettingsController } from '../../ai/ai-settings.controller';
import { OutsideCallLimit } from '../rate-limit.guard';

// Who shares the count of a route that calls an outside server: the workspace, and no other one;
// on a route that checks the right in its method, one person, so that the requests refused to
// someone leave the others theirs.

const LIMIT = { limit: 2, ttl: 60_000 };

@Controller()
class RoutesController {
  @OutsideCallLimit(LIMIT)
  @Get('shared')
  shared() { return 'ok'; }

  @OutsideCallLimit(LIMIT, { perPerson: true })
  @Get('own')
  own(@Req() req: any) {
    if (req.user.sub === 'visitor') throw new ForbiddenException();
    return 'ok';
  }
}

@Module({ imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])], controllers: [RoutesController] })
class SpecModule {}

async function main() {
  const app = await NestFactory.create(SpecModule, { logger: false });
  app.use((req: any, _res: unknown, next: () => void) => {
    req.tenant = { id: req.headers['x-tenant'] };
    req.user = { sub: req.headers['x-person'] };
    next();
  });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const call = async (path: string, tenant: string, person: string) =>
    (await fetch(`http://127.0.0.1:${port}/${path}`, { headers: { 'x-tenant': tenant, 'x-person': person } })).status;
  try {
    assert.deepEqual([await call('shared', 'one', 'ada'), await call('shared', 'one', 'bob'), await call('shared', 'one', 'ada')], [200, 200, 429]);
    assert.equal(await call('shared', 'two', 'ada'), 200, 'another workspace keeps its own count');

    assert.deepEqual([await call('own', 'one', 'visitor'), await call('own', 'one', 'visitor'), await call('own', 'one', 'visitor')], [403, 403, 429]);
    assert.equal(await call('own', 'one', 'admin'), 200, 'the refused requests of a person take nothing from the administrator');
    assert.equal(await call('own', 'two', 'visitor'), 403, 'the same person id in another workspace is counted apart');
  } finally {
    await app.close();
  }

  // The AI routes check the right in their method: each is counted per person.
  const keys = (target: object) => Reflect.getMetadataKeys(target).filter((key) => /TRACKER/.test(String(key)));
  const ownKeys = keys(RoutesController.prototype.own).filter((key) => Reflect.getMetadata(key, RoutesController.prototype.own));
  const sharedKeys = keys(RoutesController.prototype.shared).filter((key) => Reflect.getMetadata(key, RoutesController.prototype.shared));
  assert.deepEqual([ownKeys.length, sharedKeys.length], [0, 1]);
  for (const route of [
    AiSettingsController.prototype.testGlpi, AiIntegrationsController.prototype.testPrtg, AiModelConfigsController.prototype.test,
    AiAgentControlController.prototype.previewAgentTargeting, AiAgentControlController.prototype.getAgentTargetingOptions,
  ]) {
    assert.ok(Reflect.getMetadataKeys(route).some((key) => /THROTTLER:LIMIT/.test(String(key))), `${route.name}: limited`);
    assert.deepEqual(keys(route).filter((key) => Reflect.getMetadata(key, route)), [], `${route.name}: counted per person`);
  }
  console.log('outside-call-limit.spec.ts: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
