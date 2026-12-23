import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { Body, Controller, Get, INestApplication, Module, Post, Query, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Company } from '../../companies/company.entity';
import dataSource from '../../data-source';
import { ListContextsService } from '../list-context/list-contexts.service';
import { buildWhereFromAgFilters, parsePagination } from '../pagination';
import { useRequestPipeline } from '../request-pipeline';

// A null character (`%00` in a URL, `\u0000` in a JSON body) reaches PostgreSQL through the list
// parser every list shares, or through a write. PostgreSQL refuses it (22021 for text, 22P05 for
// jsonb) and the global filter answers 400 NULL_CHARACTER. Another invalid byte sequence, which
// only a server fault produces, stays a 500.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

@Controller('probe')
class NullCharacterProbeController {
  @Get('search')
  async search(@Query() query: any, @Req() req: any) {
    const { q } = parsePagination(query);
    await req.queryRunner.manager.query(
      'SELECT id FROM companies WHERE tenant_id = app_current_tenant() AND name ILIKE $1',
      [`%${q ?? ''}%`],
    );
    return { ok: true };
  }

  @Get('filter')
  async filter(@Query() query: any, @Req() req: any) {
    const { filters } = parsePagination(query);
    await req.queryRunner.manager.getRepository(Company).find({
      where: { ...buildWhereFromAgFilters(filters), tenant_id: req.tenant.id },
    });
    return { ok: true };
  }

  @Post('write')
  async write(@Body() body: any, @Req() req: any) {
    await req.queryRunner.manager.getRepository(Company).update(
      { id: randomUUID(), tenant_id: req.tenant.id },
      { name: body.name },
    );
    return { ok: true };
  }

  @Post('jsonb')
  async jsonb(@Body() body: any, @Req() req: any) {
    await req.queryRunner.manager.query('SELECT $1::jsonb AS value', [JSON.stringify(body)]);
    return { ok: true };
  }

  // Bytes the database holds that are no UTF-8: 22021 too, and no null character.
  @Get('server-fault')
  async serverFault(@Req() req: any) {
    await req.queryRunner.manager.query(`SELECT convert_from('\\xff'::bytea, 'UTF8')`);
    return { ok: true };
  }
}

@Module({ controllers: [NullCharacterProbeController], providers: [ListContextsService] })
class NullCharacterProbeModule {}

function assertDedicatedDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required (a dedicated database, for example appdb_ci).');
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  if (name === 'appdb') throw new Error('This spec does not run against appdb. Use a dedicated database.');
}

async function createApp(tenantId: string): Promise<INestApplication> {
  const app = await NestFactory.create(NullCharacterProbeModule, { logger: false });
  app.use((req: any, _res: any, next: () => void) => {
    req.tenant = { id: tenantId, slug: 'null-character-probe', name: 'Null character probe' };
    next();
  });
  useRequestPipeline(app, dataSource);
  await app.listen(0, '127.0.0.1');
  return app;
}

/** Wait until every pooled connection is back, i.e. the request transaction is finished. */
async function waitForIdlePool() {
  const pool: any = (dataSource.driver as any).master;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (pool.totalCount === pool.idleCount && pool.waitingCount === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`a request left a connection out of the pool (total ${pool.totalCount}, idle ${pool.idleCount})`);
}

async function call(app: INestApplication, path: string, body?: unknown) {
  const { port } = app.getHttpServer().address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/probe/${path}`, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  await waitForIdlePool();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed };
}

async function main() {
  assertDedicatedDatabase();
  await dataSource.initialize();
  let app: INestApplication | undefined;
  try {
    app = await createApp(randomUUID());
    const refusal = { code: 'NULL_CHARACTER', message: 'Text cannot hold a null character.' };
    const filters = encodeURIComponent(JSON.stringify({ name: { type: 'contains', filter: 'a\u0000b' } }));
    const refused: Array<[string, string, unknown?]> = [
      ['a search', 'search?q=a%00b'],
      ['a column filter', `filter?filters=${filters}`],
      ['a write of a text field', 'write', { name: 'a\u0000b' }],
      ['a jsonb value', 'jsonb', { note: 'a\u0000b' }],
    ];
    for (const [what, path, body] of refused) {
      const res = await call(app, path, body);
      assert.equal(res.status, 400, `${what}: ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(res.body, refusal, what);
      console.log(`ok - a null character in ${what} answers 400 NULL_CHARACTER`);
    }

    const plain = await call(app, 'search?q=a');
    assert.equal(plain.status, 200, JSON.stringify(plain.body));
    console.log('ok - an ordinary search is unchanged');

    const fault = await call(app, 'server-fault');
    assert.equal(fault.status, 500, JSON.stringify(fault.body));
    console.log('ok - another invalid byte sequence stays 500');
  } finally {
    if (app) await app.close();
    await dataSource.destroy();
  }
}

main()
  .then(() => console.log('null-character-http.integration.spec: ok'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
