import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import {
  ActivatedTenant,
  buildServices,
  cleanupTenants,
  createActivatedTenant,
  inTenant,
  loadDemoSet,
  runSpecs,
} from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { applyHttpMiddleware, applyTenancyAndPipeline } from '../../http-app';
import { ApplicationsService } from '../../applications/services';
import { NotificationsService } from '../../notifications/notifications.service';
import { RATE_LIMITS } from '../../common/rate-limit';
import { withoutReceipt } from '../share-events.interceptor';

// The `share` row of a "Send link" (`POST <object>/:id/share`), over HTTP against the database,
// with the whole application (AppModule with the HTTP wiring of main.ts) and the real routes, as
// the administrator of a workspace: one row per accepted send (who, the record, how many people the
// mail went to, where the send came from), committed with the request. A send refused by the right,
// a body the route refuses and the send past the per-user request limit write none. The row holds no
// recipient address: the number is the one the mail went to, not the one of the body (an account that
// cannot be sent a mail is left out of it). It carries the address and the browser of the sender, as
// the rows of an export and of a sign-in event do. No record's history shows it. Two families: an
// application of the IT landscape and a budget line, the line through each of its two routes.
//
// No mail leaves the spec: `NotificationsService.notifyShare` is replaced by a counter, so the
// number the row writes is the one the mail would have gone to.
//
// The receipt is the row's: the person gets the answer without `record_id` and `mailed_to` (a count
// under the list they sent would tell them an account they named gets no mail), and keeps whatever
// the route answers beside it, `cannot_open` first.

process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'share-events-http-spec';
delete process.env.EMAIL_OVERRIDE;

type Answer = { status: number; body: any };

type ShareRow = {
  table_name: string;
  action: string;
  record_id: string;
  user_id: string;
  source: string;
  source_ref: string | null;
  before_json: unknown;
  after_json: unknown;
  parent_table: string | null;
  parent_id: string | null;
};

const tag = () => randomUUID().slice(0, 8);

/** The browser every request of the spec says it is, and the address it comes from (127.0.0.1, the server's own). */
const UA = 'Share events spec/1.0';
const CLIENT_IP = '127.0.0.1';

/** One request to the workspace (the tenant comes from the Host header, as on the dev stack). */
function call(port: number, host: string, token: string, method: string, path: string, body?: unknown): Promise<Answer> {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Host: host, 'User-Agent': UA };
  if (payload) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(payload.length);
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed: unknown = text;
        try { parsed = text ? JSON.parse(text) : null; } catch { /* the answer is not JSON */ }
        resolve({ status: res.statusCode ?? 0, body: parsed });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function shareRows(tenantId: string): Promise<ShareRow[]> {
  return inTenant(tenantId, (manager) => manager.query(
    `SELECT table_name, action, record_id, user_id, source, source_ref, before_json, after_json, parent_table, parent_id
       FROM audit_log WHERE tenant_id = $1 AND table_name = 'share' ORDER BY created_at, id`,
    [tenantId],
  ));
}

const created = (answer: Answer, what: string) =>
  assert.equal(answer.status, 201, `${what}: ${answer.status} ${JSON.stringify(answer.body)}`);

/** The body of an accepted send: no key of the receipt, whatever else the route answers. */
const noReceipt = (body: unknown, what: string) => {
  assert.ok(body && typeof body === 'object', `${what}: the answer is an object`);
  for (const key of ['record_id', 'mailed_to']) {
    assert.ok(!Object.prototype.hasOwnProperty.call(body, key), `${what}: the answer holds no ${key}`);
  }
};

/**
 * One workspace, one administrator sending, and everything a "Send link" needs: an application and
 * a budget line of the sample data, a person of the workspace whose mail goes out, one whose
 * account is disabled (no mail), and an account no role gives a right to.
 */
async function testEachAcceptedSendWritesOneRow() {
  const svc = buildServices();
  const { AppModule } = require('../../app.module');
  const app: INestApplication = await NestFactory.create(AppModule, { logger: ['error'] });
  applyHttpMiddleware(app);
  applyTenancyAndPipeline(app, app.get(DataSource));
  // The mail is counted, never sent.
  const mails: Array<{ itemType: string; itemId: string; senderEmail?: string | null; recipients: Array<{ email: string }>; rawEmails?: string[] }> = [];
  (app.get(NotificationsService) as NotificationsService).notifyShare = async (params: any) => { mails.push(params); };
  await app.listen(0, '127.0.0.1');
  const port = (app.getHttpServer().address() as AddressInfo).port;
  let tenant: ActivatedTenant | undefined;
  try {
    tenant = await createActivatedTenant(svc, { tag: 'sh-ev', orgName: 'Share events' });
    const t = tenant;
    const demo = await loadDemoSet(t.tenantId);

    const [application] = await inTenant(t.tenantId, (manager) => manager.query(
      `SELECT id, sequential_id FROM applications WHERE tenant_id = $1 AND sequential_id IS NOT NULL ORDER BY sequential_id LIMIT 1`,
      [t.tenantId],
    ));
    const [line] = await inTenant(t.tenantId, (manager) => manager.query(
      `SELECT id, item_number FROM spend_items WHERE tenant_id = $1 AND nature = 'opex' ORDER BY item_number LIMIT 1`,
      [t.tenantId],
    ));
    assert.ok(application?.sequential_id, 'the sample data has an application with its reference');
    assert.ok(line?.item_number, 'the sample data has an OPEX line');
    assert.ok(demo.demoUserIds.length >= 2, 'the sample data has people to send a link to');

    const people = await inTenant(t.tenantId, async (manager) => {
      const [role] = await manager.query(
        `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Share probe', 'Share probe') RETURNING id`,
        [t.tenantId],
      );
      const lockedEmail = `locked-${tag()}@share-events.test`;
      const [locked] = await manager.query(
        `INSERT INTO users (tenant_id, email, role_id, status) VALUES ($1, $2, $3, 'enabled') RETURNING id`,
        [t.tenantId, lockedEmail, role.id],
      );
      await manager.query(
        `INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`,
        [t.tenantId, locked.id, role.id],
      );
      const [quiet] = await manager.query(
        `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name)
         VALUES ($1, $2, (SELECT id FROM roles WHERE tenant_id = $1 AND role_name = 'Portfolio Member'), 'disabled', 'Quiet', 'Recipient')
         RETURNING id`,
        [t.tenantId, `quiet-${tag()}@share-events.test`],
      );
      const secondEmail = `second-${tag()}@share-events.test`;
      const [second] = await manager.query(
        `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name)
         VALUES ($1, $2, (SELECT id FROM roles WHERE tenant_id = $1 AND role_name = 'Administrator'), 'enabled', 'Second', 'Sender')
         RETURNING id`,
        [t.tenantId, secondEmail],
      );
      return {
        locked: { id: locked.id as string, email: lockedEmail },
        quiet: quiet.id as string,
        second: { id: second.id as string, email: secondEmail },
      };
    });

    const host = `${t.slug}.lvh.me`;
    const token = (person: { id: string; email: string }) => svc.auth.signToken({ id: person.id, email: person.email, tenant_id: t.tenantId }).access_token;
    const ownerToken = token({ id: t.ownerId, email: t.ownerEmail });
    const lockedToken = token(people.locked);
    const secondToken = token(people.second);
    const send = (sender: string, path: string, body: unknown) => call(port, host, sender, 'POST', path, body);
    const read = (sender: string, path: string) => call(port, host, sender, 'GET', path);

    // The application's own history, before any send: its tab must still show it after.
    await inTenant(t.tenantId, (manager) => manager.query(
      `INSERT INTO audit_log (tenant_id, table_name, record_id, action, user_id, after_json)
       VALUES ($1, 'applications', $2, 'create', $3, '{"name":"Cave ERP"}'::jsonb)`,
      [t.tenantId, application.id, demo.demoUserIds[0]],
    ));

    // An accepted send: two people of the workspace and one address typed, a message with them.
    const outsider = `outsider-${tag()}@example.test`;
    const applicationSend = await send(ownerToken, `/applications/${application.sequential_id}/share`, {
      recipient_user_ids: [demo.demoUserIds[0], demo.demoUserIds[1]],
      recipient_emails: [outsider],
      message: 'Have a look at this one.',
    });
    created(applicationSend, 'the application send');
    noReceipt(applicationSend.body, 'the application send');

    // The same, on a budget line, through its reference: the row names the record, not the address
    // the route was called with. Its body names three people and the mail goes to two of them: the
    // disabled account is left out of the count, and the person is not told which one.
    const lineSend = await send(ownerToken, `/spend-items/OPX-${line.item_number}/share`, {
      recipient_user_ids: [demo.demoUserIds[0], people.quiet],
      recipient_emails: [outsider],
    });
    created(lineSend, 'the budget line send');
    noReceipt(lineSend.body, 'the budget line send');
    assert.ok(Array.isArray(lineSend.body?.cannot_open), `the line keeps its warning list: ${JSON.stringify(lineSend.body)}`);

    // The same line again, by the reference of the neutral route of both natures (`/budget-lines/:id`):
    // the row names the same record, whatever the address the route was called at.
    const neutralSend = await send(ownerToken, `/budget-lines/BL-${line.item_number}/share`, {
      recipient_user_ids: [demo.demoUserIds[1]],
    });
    created(neutralSend, 'the budget line send on the neutral route');
    noReceipt(neutralSend.body, 'the budget line send on the neutral route');

    // A send refused by the right: the account has no role that reads the applications.
    const noRight = await send(lockedToken, `/applications/${application.sequential_id}/share`, {
      recipient_user_ids: [demo.demoUserIds[0]],
    });
    assert.equal(noRight.status, 403, `a person with no right: ${noRight.status} ${JSON.stringify(noRight.body)}`);
    assert.equal(noRight.body?.code, 'NO_ACCESS');

    // A body the route refuses: no recipient at all.
    const nobody = await send(ownerToken, `/applications/${application.sequential_id}/share`, {});
    assert.equal(nobody.status, 400, `an empty body: ${nobody.status} ${JSON.stringify(nobody.body)}`);

    const before = await shareRows(t.tenantId);
    assert.equal(before.length, 3, 'the three accepted sends wrote three rows');
    assert.deepEqual(
      before.map((row) => [row.record_id === application.id ? 'application' : 'budget line', (row.after_json as { recipients: number }).recipients]),
      [['application', 3], ['budget line', 2], ['budget line', 1]],
      'each row holds the count the mail went to, not the one of its body, and the two routes of a line name the same record',
    );

    // A send whose answer carries no receipt: the answer goes through, no row is written, and the
    // server log says which route it was.
    const applications = app.get(ApplicationsService) as any;
    const shareApplication = applications.shareApplication;
    const warnings: string[] = [];
    const warn = Logger.prototype.warn;
    applications.shareApplication = async () => ({ ok: true });
    Logger.prototype.warn = function (message: any, ...rest: any[]) { warnings.push(String(message)); return warn.call(this, message, ...rest); };
    let bare: Answer | undefined;
    try {
      bare = await send(ownerToken, `/applications/${application.sequential_id}/share`, { recipient_emails: [outsider] });
      created(bare, 'a send without a receipt');
    } finally {
      applications.shareApplication = shareApplication;
      Logger.prototype.warn = warn;
    }
    assert.equal(warnings.filter((line) => line.includes('/applications/:id/share')).length, 1, `the warning names the route: ${JSON.stringify(warnings)}`);
    assert.ok(!warnings.join(' ').includes(outsider), 'the warning holds no address');
    assert.deepEqual(bare?.body, { ok: true }, 'the answer of a send with no receipt goes through as it is');
    assert.equal((await shareRows(t.tenantId)).length, 3, 'a send without a receipt writes no row');

    // The per-user request limit: the thirtieth send of the hour goes, the next one is refused.
    const limit = RATE_LIMITS.shareLink.limit;
    const bulk = Array.from({ length: limit }, (_, index) => `bulk-${tag()}-${index}@example.test`);
    for (const [index, address] of bulk.entries()) {
      created(await send(secondToken, `/applications/${application.sequential_id}/share`, { recipient_emails: [address] }), `send ${index + 1} of ${limit}`);
    }
    const past = await send(secondToken, `/applications/${application.sequential_id}/share`, { recipient_emails: [`past-${tag()}@example.test`] });
    assert.equal(past.status, 429, `the send past the limit: ${past.status} ${JSON.stringify(past.body)}`);

    const rows = await shareRows(t.tenantId);
    assert.equal(rows.length, 3 + limit, 'every accepted send wrote one row, the refused ones none');
    assert.equal(rows.filter((row) => row.user_id === people.second.id).length, limit, 'the refused send wrote no row');

    const row = rows.find((candidate) => candidate.record_id === application.id && candidate.user_id === t.ownerId)!;
    assert.deepEqual(row, {
      table_name: 'share',
      action: 'share',
      record_id: application.id,
      user_id: t.ownerId,
      source: 'user',
      source_ref: null,
      before_json: null,
      after_json: { recipients: 3, ip: CLIENT_IP, user_agent: UA },
      parent_table: 'applications',
      parent_id: application.id,
    }, 'the row of an accepted send: the person, the record, the number of recipients, where it came from');
    const lineRows = rows.filter((candidate) => candidate.record_id === line.id);
    assert.equal(lineRows.length, 2, 'each of the two routes of the line wrote its own row');
    for (const lineRow of lineRows) {
      assert.equal(lineRow.parent_table, 'spend_items');
      assert.equal(lineRow.parent_id, line.id);
    }

    // Every row says where its send came from, as the rows of an export and of a sign-in event do.
    for (const shareRow of rows) {
      const after = shareRow.after_json as { recipients: number; ip: string | null; user_agent: string | null };
      assert.equal(after.ip, CLIENT_IP, 'the row names the address of the sender');
      assert.equal(after.user_agent, UA, 'the row names the browser of the sender');
    }

    // No recipient address, no message, no recipient id: the row says a number and where it came from.
    const held = JSON.stringify(rows);
    assert.ok(!held.includes('@'), 'no recipient address in the rows');
    for (const address of [outsider, ...bulk]) assert.ok(!held.includes(address), `the row holds no ${address}`);
    for (const id of [demo.demoUserIds[0], demo.demoUserIds[1], people.quiet]) {
      assert.ok(!held.includes(id), 'the row holds no recipient');
    }
    assert.ok(!held.includes('Have a look'), 'the row holds no message');
    assert.equal(mails.length, rows.length, 'one mail per accepted send');
    const mailed = mails.filter((mail) => mail.itemId === application.id && mail.senderEmail === t.ownerEmail);
    assert.equal(mailed.length, 1, 'the application send of the administrator');
    assert.equal(
      mailed[0].recipients.length + (mailed[0].rawEmails ?? []).length,
      3,
      'the number of the row is the number of the mail',
    );

    // No record's history shows the row: the application's tab still holds its own entry, and the
    // budget line's holds none of the send.
    const history = await read(ownerToken, `/records/applications/${application.id}/history`);
    assert.equal(history.status, 200, `the application history: ${history.status} ${JSON.stringify(history.body)}`);
    assert.deepEqual(history.body.items.map((item: any) => item.action), ['create'], "the record's own history, and no link send");
    const lineHistory = await read(ownerToken, `/records/spend_items/${line.id}/history`);
    assert.equal(lineHistory.status, 200, `the budget line history: ${lineHistory.status} ${JSON.stringify(lineHistory.body)}`);
    assert.deepEqual(lineHistory.body.items, [], 'the budget line history holds no link send');
  } finally {
    await app.close();
    await cleanupTenants([tenant?.tenantId]);
  }
}

// The answer the person gets, without a database: the handler's own, less the two keys of the row.
async function testTheReceiptStopsAtTheInterceptor() {
  assert.deepEqual(
    withoutReceipt({ success: true, record_id: 'r-1', mailed_to: 3, cannot_open: [{ id: 'u-1' }] }),
    { success: true, cannot_open: [{ id: 'u-1' }] },
    'the receipt is out, everything else stays',
  );
  assert.deepEqual(withoutReceipt({ ok: true, cannot_open: [] }), { ok: true, cannot_open: [] }, 'an answer with no receipt keeps its content');
  for (const value of [null, undefined, 0, '', 'text', 42, ['a'], [{ record_id: 'r-1' }]]) {
    assert.equal(withoutReceipt(value), value, 'a value that is no object goes through as it is');
  }
  console.log('  the receipt stops at the interceptor: OK');
}

runSpecs('share-events-http', [testTheReceiptStopsAtTheInterceptor, testEachAcceptedSendWritesOneRow]).catch((error) => {
  console.error(error);
  process.exit(1);
});