// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import * as jwt from 'jsonwebtoken';
import { DataSource } from 'typeorm';
import dataSource from '../../../data-source';
import { buildAccessTokenPayload } from '../../../auth/auth.service';
import { AuditLog } from '../../../audit/audit.entity';
import { AuditService } from '../../../audit/audit.service';
import { StripeConfigService } from '../../../billing/stripe/stripe.config';
import { ListContextsService } from '../../../common/list-context/list-contexts.service';
import { StorageService } from '../../../common/storage/storage.service';
import { useRequestPipeline } from '../../../common/request-pipeline';
import { PermissionsService } from '../../../permissions/permissions.service';
import { RolePermission } from '../../../permissions/role-permission.entity';
import { UserPageRole } from '../../../permissions/user-page-role.entity';
import { TenantsService } from '../../../tenants/tenants.service';
import { Tenant } from '../../../tenants/tenant.entity';
import { User } from '../../../users/user.entity';
import { UsersService } from '../../../users/users.service';
import { createRaceTenant, dropRaceTenant, seed } from '../../../spend/__tests__/race-harness';
import { AdminBrandingController } from '../admin-branding.controller';

// Every change made on the Branding page writes one audit entry on the workspace (`tenants`),
// with the keys that changed only: the name, each colour, the dark mode switch, each logo added,
// replaced or removed, and the restore of the default visual identity. A gesture that changes
// nothing writes nothing, and no entry names a storage path, a file name or the logo version.
// The file refusals the page can meet carry a code the screen translates, and a file whose content
// is no image is refused. The replaced or removed file goes once the row and its entry are written,
// and the row's lock lets a transaction that created a row of the workspace go on.

process.env.JWT_SECRET = process.env.JWT_SECRET || `branding-audit-${randomUUID()}`;

// A 1x1 PNG: the upload checks the file's signature.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const IMAGE_TYPE_MESSAGE = 'Unsupported image type. Allowed: PNG, JPG, JPEG, GIF, WEBP';
// The first bytes of each accepted format: the route reads the signature only.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00', 'latin1');
const WEBP = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.from([0x1a, 0, 0, 0]), Buffer.from('WEBPVP8 ', 'ascii'), Buffer.alloc(8)]);

const objects = new Map<string, Buffer>();
const storageStub = {
  putObject: async ({ key, body }: { key: string; body: Buffer }) => { objects.set(key, Buffer.from(body)); },
  getObjectStream: async () => { throw new Error('unused'); },
  headObject: async () => null,
  deleteObject: async (key: string) => { objects.delete(key); },
  getPresignedUrl: async () => '',
  listObjects: async function* listObjects() { /* unused */ },
};

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
  controllers: [AdminBrandingController],
  providers: [
    ListContextsService,
    { provide: DataSource, useValue: dataSource },
    {
      provide: TenantsService,
      useFactory: () => new TenantsService(dataSource.getRepository(Tenant), undefined as any, undefined as any),
    },
    { provide: StorageService, useValue: storageStub },
    { provide: AuditService, useFactory: () => new AuditService(dataSource.getRepository(AuditLog)) },
    { provide: UsersService, useFactory: () => new (UsersService as any)(dataSource.getRepository(User)) },
    {
      provide: PermissionsService,
      useFactory: () => new PermissionsService(
        dataSource.getRepository(UserPageRole),
        dataSource.getRepository(RolePermission),
      ),
    },
    { provide: StripeConfigService, useValue: { isConfigured: () => false } },
  ],
})
class BrandingAuditProbeModule {}

type Entry = {
  action: string;
  record_id: string;
  tenant_id: string;
  user_id: string | null;
  before_json: Record<string, unknown> | null;
  after_json: Record<string, unknown> | null;
};

async function main() {
  await dataSource.initialize();
  let tenantId: string | undefined;
  let app: INestApplication | undefined;
  try {
    tenantId = await createRaceTenant('branding-audit');
    const id = tenantId;
    const people = await seed(id, async (runner) => {
      await runner.query(`UPDATE tenants SET name = 'Acme' WHERE id = $1`, [id]);
      const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;
      const roleId = await one(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Branding organisation admin') RETURNING id`, [id]);
      await runner.query(
        `INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'organization', 'admin')`,
        [id, roleId],
      );
      const email = `branding-audit-${randomUUID()}@example.invalid`;
      const userId = await one(
        `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status)
         VALUES ($1, $2, 'Branding', 'Admin', $3, 'enabled') RETURNING id`,
        [id, roleId, email],
      );
      const [row] = await runner.query(`SELECT slug FROM tenants WHERE id = $1`, [id]);
      return { admin: { id: userId, email, tenant_id: id }, slug: row.slug as string };
    });

    app = await NestFactory.create(BrandingAuditProbeModule, { logger: false, abortOnError: false });
    app.use((req: any, _res: any, next: () => void) => {
      req.tenant = { id, slug: people.slug, name: 'probe' };
      if (req.headers['x-probe-platform'] === '1') req.isPlatformHost = true;
      next();
    });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const authorization = `Bearer ${jwt.sign(buildAccessTokenPayload(people.admin), process.env.JWT_SECRET as string, { expiresIn: '10m' })}`;

    const parse = async (res: Response) => {
      const text = await res.text();
      let json: any = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      return { status: res.status, json, text };
    };
    const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
      const headers: Record<string, string> = { authorization, ...extra };
      if (body !== undefined) headers['content-type'] = 'application/json';
      return parse(await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
    };
    const upload = async (query: string, content: Buffer, name: string, type = 'image/png', extra: Record<string, string> = {}) => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(content)], { type }), name);
      return parse(await fetch(`${base}/admin/branding/logo${query}`, { method: 'POST', headers: { authorization, ...extra }, body: form }));
    };
    const entries = () => seed(id, (runner) => runner.query(
      `SELECT action, record_id, tenant_id, user_id, before_json, after_json
       FROM audit_log WHERE tenant_id = $1 AND table_name = 'tenants'
       ORDER BY created_at, id`,
      [id],
    )) as Promise<Entry[]>;
    const logoVersion = async () => {
      const [row] = await dataSource.query(`SELECT branding FROM tenants WHERE id = $1`, [id]);
      return Number(row.branding.logo_version);
    };

    let seen = 0;
    /** The gesture wrote exactly one entry, with these values; or none (`expected` null). */
    const expectEntry = async (
      label: string,
      expected: { action?: string; before: Record<string, unknown>; after: Record<string, unknown> } | null,
    ) => {
      const all = await entries();
      const added = all.slice(seen);
      seen = all.length;
      if (!expected) {
        assert.deepEqual(added, [], `${label}: no entry`);
        return;
      }
      assert.equal(added.length, 1, `${label}: one entry, got ${JSON.stringify(added)}`);
      const [entry] = added;
      assert.equal(entry.action, expected.action ?? 'update', `${label}: action`);
      assert.equal(entry.record_id, id, `${label}: the workspace is the record`);
      assert.equal(entry.tenant_id, id, `${label}: the workspace's entry`);
      assert.equal(entry.user_id, people.admin.id, `${label}: who`);
      assert.deepEqual(entry.before_json, expected.before, `${label}: before`);
      assert.deepEqual(entry.after_json, expected.after, `${label}: after`);
      const text = JSON.stringify(entry);
      for (const word of ['storage_path', 'files/', '.png', 'logo_version']) {
        assert.equal(text.includes(word), false, `${label}: the entry names no ${word}`);
      }
    };

    // The name, alone, then the same name again.
    let res = await call('PATCH', '/admin/branding/settings', { name: 'Northwind' });
    assert.equal(res.status, 200, res.text);
    await expectEntry('name', { before: { name: 'Acme' }, after: { name: 'Northwind' } });
    res = await call('PATCH', '/admin/branding/settings', { name: '  Northwind ' });
    assert.equal(res.status, 200, res.text);
    await expectEntry('same name', null);

    // Each colour, stored in capitals: the same colour again writes nothing.
    res = await call('PATCH', '/admin/branding/settings', { primary_color_light: '#abcdef' });
    assert.equal(res.status, 200, res.text);
    await expectEntry('light colour', { before: { primary_color_light: null }, after: { primary_color_light: '#ABCDEF' } });
    res = await call('PATCH', '/admin/branding/settings', { primary_color_light: '#ABCDEF' });
    await expectEntry('same light colour', null);
    res = await call('PATCH', '/admin/branding/settings', { primary_color_dark: '#123456' });
    await expectEntry('dark colour', { before: { primary_color_dark: null }, after: { primary_color_dark: '#123456' } });

    // One gesture, several keys: one entry.
    res = await call('PATCH', '/admin/branding/settings', { name: 'Acme', primary_color_dark: null });
    assert.equal(res.status, 200, res.text);
    await expectEntry('name and colour', {
      before: { name: 'Northwind', primary_color_dark: '#123456' },
      after: { name: 'Acme', primary_color_dark: null },
    });
    res = await call('PATCH', '/admin/branding/settings', { primary_color_dark: '#123456' });
    await expectEntry('dark colour again', { before: { primary_color_dark: null }, after: { primary_color_dark: '#123456' } });

    // The dark mode switch.
    res = await call('PATCH', '/admin/branding/settings', { use_logo_in_dark: false });
    await expectEntry('switch', { before: { use_logo_in_dark: true }, after: { use_logo_in_dark: false } });

    // The workspace name in place of the logo: off until chosen, a boolean only.
    assert.equal((await call('GET', '/admin/branding/settings')).json.use_workspace_name, false, 'off by default');
    for (const value of ['yes', null, 1]) {
      const refused = await call('PATCH', '/admin/branding/settings', { use_workspace_name: value });
      assert.equal(refused.status, 400, `${JSON.stringify(value)}: ${refused.text}`);
    }
    await expectEntry('workspace name refused', null);
    res = await call('PATCH', '/admin/branding/settings', { use_workspace_name: true });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.use_workspace_name, true, 'the answer says what is stored');
    await expectEntry('workspace name', { before: { use_workspace_name: false }, after: { use_workspace_name: true } });
    assert.equal((await call('GET', '/admin/branding/settings')).json.use_workspace_name, true);
    res = await call('PATCH', '/admin/branding/settings', { use_workspace_name: true });
    await expectEntry('same workspace name choice', null);
    res = await call('PATCH', '/admin/branding/settings', { use_workspace_name: false });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.use_workspace_name, false, 'unticked');
    await expectEntry('workspace name unticked', { before: { use_workspace_name: true }, after: { use_workspace_name: false } });
    assert.equal((await call('GET', '/admin/branding/settings')).json.use_workspace_name, false);
    res = await call('PATCH', '/admin/branding/settings', { use_workspace_name: true });
    await expectEntry('workspace name ticked again', { before: { use_workspace_name: false }, after: { use_workspace_name: true } });

    // Each logo added, then replaced by another file.
    res = await upload('', PNG, 'light.png');
    assert.equal(res.status, 201, res.text);
    await expectEntry('light logo added', { before: { has_logo: false }, after: { has_logo: true } });
    res = await upload('', PNG, 'other.png');
    assert.equal(res.status, 201, res.text);
    await expectEntry('light logo replaced', { before: {}, after: { logo_replaced: true } });
    res = await upload('?variant=dark', PNG, 'dark.png');
    assert.equal(res.status, 201, res.text);
    await expectEntry('dark logo added', { before: { has_dark_logo: false }, after: { has_dark_logo: true } });
    res = await upload('?variant=dark', PNG, 'dark-2.png');
    await expectEntry('dark logo replaced', { before: {}, after: { dark_logo_replaced: true } });

    // A logo removed; removing an absent one writes nothing and leaves the version.
    res = await call('DELETE', '/admin/branding/logo?variant=dark');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.has_dark_logo, false);
    await expectEntry('dark logo removed', { before: { has_dark_logo: true }, after: { has_dark_logo: false } });
    const version = await logoVersion();
    res = await call('DELETE', '/admin/branding/logo?variant=dark');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.has_dark_logo, false);
    assert.equal(res.json.has_logo, true);
    assert.equal(res.json.logo_version, version, 'the answer says what is stored');
    await expectEntry('absent logo removed', null);
    assert.equal(await logoVersion(), version, 'removing an absent logo leaves the version');

    // The file refusals the page can meet: each carries its code, with its message and status.
    const refusals: Array<[string, Promise<{ status: number; json: any; text: string }>, number, string, string]> = [
      ['a text file', upload('', Buffer.from('hello'), 'notes.txt', 'text/plain'), 400, 'UPLOAD_IMAGE_TYPE', IMAGE_TYPE_MESSAGE],
      ['a text type under an image name', upload('', Buffer.from('hello'), 'logo.png', 'text/plain'), 400, 'UPLOAD_IMAGE_TYPE', IMAGE_TYPE_MESSAGE],
      ['an empty file', upload('', Buffer.alloc(0), 'empty.png'), 400, 'UPLOAD_EMPTY', 'Empty upload'],
    ];
    for (const [label, pending, status, code, message] of refusals) {
      const refused = await pending;
      assert.equal(refused.status, status, `${label}: ${refused.text}`);
      assert.equal(refused.json?.code, code, `${label}: ${refused.text}`);
      assert.equal(refused.json?.message, message, `${label}: ${refused.text}`);
      assert.equal(refused.json?.statusCode, status, `${label}: Nest's fields are kept`);
      assert.equal(refused.json?.error, 'Bad Request', `${label}: Nest's fields are kept`);
    }
    // Over 20 MB: multer's own refusal, its status kept (the page refuses such a file before sending it).
    const large = Buffer.concat([PNG, Buffer.alloc(21 * 1024 * 1024)]);
    const tooLarge = await upload('', large, 'large.png');
    assert.equal(tooLarge.status, 413, tooLarge.text);
    await expectEntry('refused files', null);
    assert.equal((await call('GET', '/admin/branding/settings')).json.has_logo, true, 'a refusal leaves the stored logo');

    // The platform console is refused, with nothing written.
    for (const [label, pending] of [
      ['reset', call('POST', '/admin/branding/reset', {}, { 'x-probe-platform': '1' })],
      ['settings', call('PATCH', '/admin/branding/settings', { name: 'Platform' }, { 'x-probe-platform': '1' })],
      ['logo', upload('', PNG, 'light.png', 'image/png', { 'x-probe-platform': '1' })],
    ] as const) {
      const refused = await pending;
      assert.equal(refused.status, 403, `${label}: ${refused.text}`);
      assert.equal(refused.json?.code, 'BRANDING_NOT_ON_PLATFORM_HOST', label);
    }
    await expectEntry('platform host', null);

    // Restore the default visual identity: one `restored` entry with what changed, the name kept.
    res = await call('POST', '/admin/branding/reset', {});
    assert.equal(res.status, 201, res.text);
    await expectEntry('restore', {
      action: 'restored',
      before: { has_logo: true, primary_color_light: '#ABCDEF', primary_color_dark: '#123456', use_logo_in_dark: false, use_workspace_name: true },
      after: { has_logo: false, primary_color_light: null, primary_color_dark: null, use_logo_in_dark: true, use_workspace_name: false },
    });
    assert.equal(res.json.use_workspace_name, false, 'the default identity shows the logo');
    const [stored] = await dataSource.query(`SELECT name FROM tenants WHERE id = $1`, [id]);
    assert.equal(stored.name, 'Acme', 'the name stays');
    res = await call('POST', '/admin/branding/reset', {});
    assert.equal(res.status, 201, res.text);
    await expectEntry('restore on the default', null);

    // A file whose content is no image is refused, even under an image name and type.
    const notImage = await upload('', Buffer.from('just some text'), 'notes.png', 'image/png');
    assert.equal(notImage.status, 400, notImage.text);
    assert.equal(notImage.json?.code, 'UPLOAD_IMAGE_TYPE', notImage.text);
    assert.equal(notImage.json?.message, IMAGE_TYPE_MESSAGE, notImage.text);
    await expectEntry('a text file named as an image', null);

    // Each accepted format, one after the other: the file of the one before goes, a single one is left.
    const lightFiles = () => [...objects.keys()].filter((key) => key.startsWith(`files/${id}/branding/logo.`)).sort();
    for (const [name, content, type] of [
      ['a.png', PNG, 'image/png'],
      ['b.jpg', JPEG, 'image/jpeg'],
      ['c.gif', GIF, 'image/gif'],
      ['d.webp', WEBP, 'image/webp'],
    ] as const) {
      const accepted = await upload('', content, name, type);
      assert.equal(accepted.status, 201, `${name}: ${accepted.text}`);
      assert.deepEqual(lightFiles(), [`files/${id}/branding/logo${name.slice(1)}`], `${name}: one file left`);
    }
    seen = (await entries()).length;

    // A write refused after the file was stored (here its audit entry) keeps the file the row names.
    const refusingController = new AdminBrandingController(
      app.get(TenantsService),
      storageStub as any,
      { log: async () => { throw new Error('audit refused'); } } as any,
    );
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [id]);
      const req = { tenant: { id }, user: { sub: people.admin.id }, queryRunner: { manager: runner.manager } };
      await assert.rejects(() => refusingController.uploadLogo(
        { buffer: PNG, originalname: 'e.png', mimetype: 'image/png', size: PNG.length } as any,
        req,
      ), /audit refused/);
      assert.equal(objects.has(`files/${id}/branding/logo.webp`), true, 'a refused upload keeps the stored file');
      await assert.rejects(() => refusingController.deleteLogo(req), /audit refused/);
      assert.equal(objects.has(`files/${id}/branding/logo.webp`), true, 'a refused removal keeps the stored file');
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }

    // A transaction that created a row of the workspace holds FOR KEY SHARE on its row: the
    // branding write goes through without waiting for it.
    const holder = dataSource.createQueryRunner();
    const writer = dataSource.createQueryRunner();
    await holder.connect();
    await writer.connect();
    try {
      await holder.startTransaction();
      await holder.query(`SELECT 1 FROM tenants WHERE id = $1 FOR KEY SHARE`, [id]);
      await writer.startTransaction();
      await writer.query(`SELECT set_config('app.current_tenant', $1, true)`, [id]);
      await writer.query(`SET LOCAL lock_timeout = '800ms'`);
      const controller = app.get(AdminBrandingController);
      const req = { tenant: { id }, user: { sub: people.admin.id }, queryRunner: { manager: writer.manager } };
      const renamed = await controller.updateSettings({ name: 'Acme Locked', primary_color_light: '#111111' } as any, req);
      assert.equal(renamed.name, 'Acme Locked');
      assert.equal(renamed.primary_color_light, '#111111');
    } finally {
      if (writer.isTransactionActive) await writer.rollbackTransaction();
      if (holder.isTransactionActive) await holder.rollbackTransaction();
      await writer.release();
      await holder.release();
    }

    console.log('admin branding audit: ok');
  } finally {
    await app?.close().catch((error) => console.error(error));
    if (tenantId) await dropRaceTenant(tenantId).catch((error) => console.error(error));
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

main().catch((error) => {
  const text = error instanceof Error ? error.stack || error.message : String(error);
  console.error(text);
  process.exit(1);
});
