// @throwaway-db-spec: commits a temporary workspace with its users and roles; refuses a developer's appdb
import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import { DataSource } from 'typeorm';
import { cleanupTenants } from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { ACCESS_TOKEN_PURPOSE } from '../../auth/access-token.util';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import { withTenantExecution } from '../../common/tenant-runner';
import dataSource from '../../data-source';
import { applyHttpMiddleware, applyTenancyAndPipeline } from '../../http-app';
import { INVENTORY_TABLES } from '../inventory-statement';
import { asset, id, seed, type Harness, type World } from './inventory.fixtures';

// The software inventory over HTTP, as the screen calls it: the whole application with the wiring of
// main.ts, each request in its own transaction. Who may call each route, a file larger than the other
// imports take, and the path from the file to the links.

type Answer = { status: number; type: string; body: any };
const NAME = 'inventory-http.integration.spec.ts';
const nowhere = randomUUID();
const ROUTES: Array<[string, string]> = [
  ['GET', '/inventory/summary'], ['GET', '/inventory/software'], ['GET', `/inventory/software/${nowhere}`], ['POST', '/inventory/software/decide'], ['POST', '/inventory/software/undo'],
  ['GET', '/inventory/servers'], ['GET', `/inventory/servers/${nowhere}`], ['POST', '/inventory/servers/decide'], ['POST', '/inventory/servers/undo'], ['GET', '/inventory/differences'],
  ['POST', '/inventory/preview'], ['POST', '/inventory/apply'], ['GET', '/inventory/reports'], ['GET', `/inventory/reports/${nowhere}`], ['GET', '/inventory/file/export'], ['POST', '/inventory/file/import'],
];

async function main() {
  assertThrowawayDatabase(NAME);
  const app: INestApplication = await NestFactory.create(require('../../app.module').AppModule, { logger: false });
  const ds = app.get(DataSource);
  await assertThrowawayConnection(ds, NAME);
  let tenantId: string | null = null;
  try {
    const runner = ds.createQueryRunner();
    await runner.startTransaction();
    const world: World = await seed({} as Harness, runner);
    ({ tenantId } = world);
    await asset(world, 'nantes-web');
    const person = async (permissions: Record<string, string>) => {
      const tag = randomUUID().slice(0, 8);
      const role = await id(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2)`, [tenantId, tag]);
      for (const [resource, level] of Object.entries(permissions)) await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, role, resource, level]);
      const email = `${tag}@example.test`;
      return { email, sub: await id(runner, `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, 'Ines', 'Le Goff', $3, 'enabled')`, [tenantId, email, role]) };
    };
    const admin = await person({ infrastructure: 'admin', applications: 'admin' });
    const member = await person({ infrastructure: 'member', applications: 'admin' });
    const [{ slug }] = await runner.query(`SELECT slug FROM tenants WHERE id = $1`, [tenantId]);
    await runner.commitTransaction();
    await runner.release();
    // On-premise, the workspace is the installation's; in the cloud, the address names it.
    process.env.DEFAULT_TENANT_SLUG = slug;
    applyHttpMiddleware(app);
    applyTenancyAndPipeline(app, ds);
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;

    // Node's fetch drops a custom Host header, which names the workspace: `http.request`.
    const call = (who: typeof admin | null, method: string, path: string, body?: unknown, file?: Buffer): Promise<Answer> => new Promise((resolve, reject) => {
      const boundary = 'inventory-spec';
      const payload = file
        ? Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="inventory.csv"\r\nContent-Type: text/csv\r\n\r\n`), file, Buffer.from(`\r\n--${boundary}--\r\n`)])
        : Buffer.from(body === undefined ? '' : JSON.stringify(body));
      const token = who && jwt.sign({ purpose: ACCESS_TOKEN_PURPOSE, ...who, role: 'temporary', tenant_id: tenantId }, process.env.JWT_SECRET!, { expiresIn: '5m' });
      const req = http.request({
        host: '127.0.0.1', port, method, path, timeout: 60_000,
        headers: { Host: `${slug}.lvh.me`, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': file ? `multipart/form-data; boundary=${boundary}` : 'application/json', 'Content-Length': String(payload.length) },
      }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: any = text;
          try { parsed = JSON.parse(text); } catch { /* a file */ }
          resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), body: parsed });
        });
      });
      req.on('timeout', () => req.destroy(new Error(`${path}: no answer`)));
      req.on('error', reject);
      req.end(payload);
    });
    const done = async (method: string, path: string, body?: unknown, file?: Buffer) => {
      const answer = await call(admin, method, path, body, file);
      assert.ok(answer.status < 300, `${method} ${path}: ${answer.status} ${JSON.stringify(answer.body).slice(0, 300)}`);
      return answer.body;
    };

    // Administering the infrastructure, for every route, reading included.
    for (const [method, path] of ROUTES) {
      assert.equal((await call(null, method, path, {})).status, 401, `${method} ${path}`);
      assert.equal((await call(member, method, path, {})).status, 403, `${method} ${path}`);
    }

    const template = await call(admin, 'GET', '/inventory/file/export?language=fr');
    assert.match(template.type, /text\/csv/);
    assert.match(template.body, /Logiciel/);

    // Past the 1 MB of the other imports: 20,000 packages on one server, and what the screen shows of it.
    const rows = ['server,publisher,software,version', 'nantes-web,Ubuntu,apache2,2.4.58-1ubuntu8.21', 'nantes-web,Contoso,Billing,4.2', ...Array.from({ length: 20_000 }, (_, index) => `nantes-web,Ubuntu,lib-part-with-a-rather-long-name-${index},1.${index}-0ubuntu1`)];
    const file = Buffer.from(rows.join('\r\n'));
    assert.ok(file.length > 1024 * 1024, `${file.length}`);
    const checked = await done('POST', '/inventory/file/import?dryRun=true&language=en', undefined, file);
    assert.deepEqual([checked.ok, checked.dryRun, checked.reading.software], [true, true, 20_002], JSON.stringify(checked.errors));
    assert.deepEqual((await done('GET', '/inventory/summary')).sources, [], 'a check commits nothing');
    const [{ since }] = await ds.query(`SELECT clock_timestamp() AS since`);
    assert.equal((await done('POST', '/inventory/file/import?dryRun=false&complete=true&language=en', undefined, file)).inserted, 20_002);
    // A large file: the statistics its lists are planned on are read again, and it is one import in the audit log.
    let analysed: string[] = [];
    for (let left = 30; left > 0 && analysed.length < INVENTORY_TABLES.length; left -= 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      analysed = (await ds.query(`SELECT relname FROM pg_stat_user_tables WHERE relname = ANY($1) AND last_analyze >= $2 ORDER BY 1`, [INVENTORY_TABLES, since])).map((row: { relname: string }) => row.relname);
    }
    assert.deepEqual(analysed, [...INVENTORY_TABLES].sort());
    const audited = await withTenantExecution(ds, world.tenantId, (manager) => manager.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND action = 'import'`, [world.tenantId]));
    assert.equal(audited[0].n, 1);
    assert.equal((await call(admin, 'POST', '/inventory/file/import', undefined, Buffer.alloc(21 * 1024 * 1024, 'a'))).status, 413);
    const summary = await done('GET', '/inventory/summary');
    assert.deepEqual([summary.software.to_decide, summary.software.ready, summary.set_aside_reasons.software], [1, 1, { library: 20_000 }]);

    // Asked, decided, previewed, applied: each in its request.
    const [billing] = (await done('GET', '/inventory/software?state=to_decide')).items;
    assert.equal(billing.name, 'Billing');
    assert.equal((await call(admin, 'POST', '/inventory/software/decide', { ids: 'all' })).status, 400);
    assert.equal((await done('POST', '/inventory/software/decide', { ids: [billing.id], decision: { action: 'link', target: { kind: 'new', name: 'Billing', editor: 'Contoso' } }, note: 'Ours.' })).updated, 1);
    const preview = await done('POST', '/inventory/preview', {});
    assert.deepEqual([preview.servers.linked, preview.links.created], [1, 2]);
    assert.equal((await call(admin, 'POST', '/inventory/apply', { digest: 'other' })).status, 409);
    const report = await done('POST', '/inventory/apply', { digest: preview.digest });
    assert.equal((await done('GET', `/inventory/reports/${report.id}`)).links.created, 2);
    assert.equal((await done('POST', '/inventory/apply', {})).id, null);
    assert.equal((await done('GET', '/inventory/software?state=applied&sort=name')).total, 2);
    assert.equal((await call(admin, 'GET', `/inventory/software/${nowhere}`)).status, 404);
    assert.equal((await call(admin, 'GET', '/inventory/software/not-an-id')).status, 404);
    console.log('software inventory over HTTP: ok');
  } finally {
    if (tenantId) {
      await dataSource.initialize();
      await cleanupTenants([tenantId]);
      await dataSource.destroy();
    }
    await app.close();
  }
  process.exit(0);
}

main().catch((error) => { console.error(error); process.exit(1); });
