import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { AddressInfo } from 'node:net';
import express = require('express');
import * as jwt from 'jsonwebtoken';
import { ExpressAdapter } from '@nestjs/platform-express';
import { createBodyParsers, JSON_BODY_LIMIT, LARGE_JSON_BODY_LIMIT, LARGE_JSON_ROUTES, OAUTH_JSON_BODY_LIMIT, URLENCODED_BODY_LIMIT } from '../body-parsers';
import { backendPath } from './backend-root';

// The API's body parsers:
// - a JSON body is limited to 1 MB; the routes that write rich text, export a document, plan the
//   portfolio or write to the assistant keep 20 MB, for a request that carries an access token;
// - a compressed body is refused with a 415;
// - the bytes received are kept on the route that checks a signature only;
// - form-encoded bodies, which only the OAuth routes take, are small and parsed flat.

function testMainUsesTheseParsers() {
  // main.ts mounts the HTTP wiring of http-app.ts.
  const main = fs.readFileSync(backendPath('src', 'main.ts'), 'utf8');
  const wiring = fs.readFileSync(backendPath('src', 'http-app.ts'), 'utf8');
  assert.match(main, /applyHttpMiddleware\(app\)/, 'main.ts mounts the HTTP middleware of http-app.ts');
  assert.match(wiring, /app\.use\(\.\.\.createBodyParsers\(rawBodySaver\)\)/, 'http-app.ts installs these parsers');
  assert.match(
    wiring, /app\.use\('\/stripe\/webhook', express\.raw\(\{ type: '\*\/\*', limit: JSON_BODY_LIMIT, inflate: false \}\)\)/,
    'the Stripe webhook reads the raw bytes, up to the same limit as JSON',
  );
  for (const [name, source] of [['main.ts', main], ['http-app.ts', wiring]]) {
    assert.doesNotMatch(source, /express\.(json|urlencoded)\(/, `${name} installs no other JSON or form parser`);
  }
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return entry.name.endsWith('.controller.ts') ? [full] : [];
  });
}

/** Without a token these parsers leave the body unread: every controller of these routes must refuse such a request itself. */
function testLargeRoutesNeedAnAccount() {
  let seen = 0;
  for (const file of sourceFiles(backendPath('src'))) {
    const source = fs.readFileSync(file, 'utf8');
    for (const [block, prefix] of source.matchAll(/(?:^@.*\n|^ .*\n|^[)}\]]+\n|^\/\/.*\n)*^@Controller\((?:'([^']*)')?\)\n(?:^@.*\n)*/gm)) {
      const start = source.indexOf(block);
      const next = source.indexOf('\n@Controller(', start + block.length);
      const body = source.slice(start + block.length, next < 0 ? undefined : next);
      const large = [...body.matchAll(/^  @(?:Post|Put|Patch|Delete)\((?:'([^']*)')?\)/gm)]
        .some(([, route]) => LARGE_JSON_ROUTES.test(`/${[prefix, route].filter(Boolean).join('/')}`));
      if (!large) continue;
      seen += 1;
      assert.match(block, /JwtAuthGuard/, `${path.relative(backendPath('src'), file)} (${prefix ?? ''}): JwtAuthGuard on the controller`);
    }
  }
  assert.ok(seen >= 20, `the controllers of the large routes are found (${seen})`);
}

async function run() {
  testMainUsesTheseParsers();
  testLargeRoutesNeedAnAccount();
  process.env.JWT_SECRET = 'body-parsers-spec-signing-key-0123456789';
  const app = express();
  const seenRaw: number[] = [];
  app.use(...createBodyParsers((req, _res, buffer) => { seenRaw.push(buffer.length); (req as any).rawBody = buffer; }));
  // As Nest does when the application starts: it adds none of its own parsers after these.
  new ExpressAdapter(app).registerParserMiddleware('', false);
  app.post(['/echo', '/oauth/token', '/discovery-call/calcom', '/knowledge/:id', '/tasks', '/ai/chat/stream'], (req, res) => res.json({ body: req.body ?? null }));
  app.use((error: any, _req: any, res: any, _next: any) => res.status(error.status || 500).json({ type: error.type }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (contentType: string, body: string | Uint8Array<ArrayBuffer>, path = '/echo', headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': contentType, ...headers }, body });
    return { status: res.status, json: await res.json() as any };
  };
  try {
    assert.equal(URLENCODED_BODY_LIMIT, '64kb');

    // A small form body is parsed, without nesting.
    const small = await post('application/x-www-form-urlencoded', 'a=1&b%5Bc%5D=2');
    assert.equal(small.status, 200);
    assert.deepEqual(small.json.body, { a: '1', 'b[c]': '2' });

    // A form body over the limit is refused with 413.
    const large = await post('application/x-www-form-urlencoded', `a=${'x'.repeat(100 * 1024)}`);
    assert.equal(large.status, 413);
    assert.equal(large.json.type, 'entity.too.large');

    // A JSON body is accepted up to 1 MB, refused just above; its bytes are not kept.
    assert.equal(JSON_BODY_LIMIT, '1mb');
    assert.equal(LARGE_JSON_BODY_LIMIT, '20mb');
    const MB = 1024 * 1024;
    const textOf = (bytes: number) => JSON.stringify({ text: 'y'.repeat(bytes - 11) });
    assert.equal(textOf(MB).length, MB);
    const json = await post('application/json', textOf(MB));
    assert.equal(json.status, 200);
    assert.equal(json.json.body.text.length, MB - 11);
    const over = await post('application/json', textOf(MB + 1));
    assert.equal(over.status, 413);
    assert.equal(over.json.type, 'entity.too.large');
    assert.equal(seenRaw.length, 0, 'no copy of the bytes outside the signed route');
    await post('application/json', '{"a":1}', '/discovery-call/calcom');
    assert.deepEqual(seenRaw, [7], 'the signed route keeps the bytes it checks');

    // The large routes: 20 MB with an access token, ended or not; without one the body is left unread.
    const sign = (secret: string, expiresIn: number) => ({ authorization: `Bearer ${jwt.sign({ sub: 'u' }, secret, { algorithm: 'HS256', expiresIn })}` });
    for (const route of ['/knowledge/DOC-1', '/Tasks', '/tasks/', '/ai/chat/stream']) {
      for (const headers of [sign(process.env.JWT_SECRET!, 60), sign(process.env.JWT_SECRET!, -60)]) {
        const large = await post('application/json', textOf(MB + 1), route, headers);
        assert.equal(large.status, 200, route);
        assert.equal(large.json.body.text.length, MB + 1 - 11, route);
      }
      for (const headers of [{}, sign('another-signing-key-0123456789-0123456789', 60)] as Record<string, string>[]) {
        const unread = await post('application/json', '{"text":"y"}', route, headers);
        assert.deepEqual(unread, { status: 200, json: { body: null } }, `${route}: the body is left unread`);
      }
    }
    const beyond = await post('application/json', textOf(20 * MB + 1), '/tasks', sign(process.env.JWT_SECRET!, 60));
    assert.equal(beyond.status, 413);
    for (const route of ['/tasks-other', '/public/start-trial', '/auth/login', '/ai/mcp', '/knowledge-folders']) assert.doesNotMatch(route, LARGE_JSON_ROUTES);

    // A compressed body is refused whatever the route and the type.
    for (const [type, route] of [['application/json', '/echo'], ['application/json', '/tasks'], ['application/json', '/oauth/token'],
      ['application/json', '/discovery-call/calcom'], ['application/x-www-form-urlencoded', '/oauth/token']]) {
      const compressed = await post(type, new Uint8Array(zlib.gzipSync('{"a":1}')), route, { 'content-encoding': 'gzip', ...sign(process.env.JWT_SECRET!, 60) });
      assert.equal(compressed.status, 415, `${type} ${route}`);
      assert.equal(compressed.json.type, 'encoding.unsupported');
    }

    // The OAuth routes take a small JSON body only, whatever the case of the path.
    assert.equal(OAUTH_JSON_BODY_LIMIT, '64kb');
    const token = JSON.stringify({ grant_type: 'refresh_token' });
    assert.deepEqual((await post('application/json', token, '/oauth/token')).json.body, { grant_type: 'refresh_token' });
    for (const path of ['/oauth/token', '/OAuth/Token', '/oauth/token?x=1']) {
      const refused = await post('application/json', JSON.stringify({ resource: 'y'.repeat(100 * 1024) }), path);
      assert.equal(refused.status, 413, path);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  console.log('body-parsers.spec: all assertions passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
