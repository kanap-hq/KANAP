import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import dataSource from '../../data-source';
import { KnowledgeService } from '../knowledge.service';
import { Document } from '../document.entity';
import { DocumentFolder } from '../document-folder.entity';
import { DocumentLibrary } from '../document-library.entity';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { User } from '../../users/user.entity';

// `include_subfolders` with `folder_id`: the knowledge list, its ids and its filter values hold the
// documents of the folder and of every folder under it. Without it, the folder alone, as before.

function knowledgeService(): KnowledgeService {
  const repo = <T extends ObjectLiteral>(target: EntityTarget<T>) => dataSource.getRepository(target);
  const unused = {} as any;
  const users: any = {
    findById: async (id: string, opts?: any) =>
      (opts?.manager ?? dataSource.manager).getRepository(User).findOne({ where: { id }, relations: ['role'] }),
  };
  return new KnowledgeService(
    repo(Document), repo(DocumentFolder), unused, repo(DocumentLibrary), unused,
    unused, unused, unused, unused, unused, unused, unused, unused, unused, unused, unused, unused,
    unused, unused, unused, unused, unused, unused,
    dataSource,
    new PermissionsService(repo(UserPageRole), repo(RolePermission)), users,
    unused, unused,
  );
}

async function inTenant<T>(tenantId: string, fn: (manager: EntityManager) => Promise<T>): Promise<T> {
  return dataSource.transaction(async (manager) => {
    await manager.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    return fn(manager);
  });
}

type Seeded = { reader: string; ops: string; backups: string; secret: string; secretBelow: string };

/** Ops > Backups > Restore and Ops > Network in an open library, Secret > Below in a restricted one. */
async function seed(tenantId: string): Promise<Seeded> {
  const tag = tenantId.slice(0, 8);
  await dataSource.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'Knowledge subfolders', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `kb-subfolders-${tag}`],
  );
  return inTenant(tenantId, async (m) => {
    const id = async (sql: string, params: unknown[]) => (await m.query(`${sql} RETURNING id`, params))[0].id as string;
    const roleId = await id(
      `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, 'Knowledge reader', '', false, false)`,
      [tenantId],
    );
    await m.query(
      `INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'knowledge', 'reader')`,
      [tenantId, roleId],
    );
    const reader = await id(
      `INSERT INTO users (tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status)
       VALUES ($1, 'Know', 'Reader', $2, null, $3, false, 'enabled')`,
      [tenantId, `kb-reader-${tag}@subfolders.test`, roleId],
    );
    const library = (name: string, accessMode: string) => id(
      `INSERT INTO document_libraries (tenant_id, name, slug, access_mode) VALUES ($1, $2, $3, $4)`,
      [tenantId, name, name.toLowerCase(), accessMode],
    );
    const folder = (libraryId: string, name: string, parentId: string | null) => id(
      `INSERT INTO document_folders (tenant_id, library_id, name, parent_id) VALUES ($1, $2, $3, $4)`,
      [tenantId, libraryId, name, parentId],
    );
    let itemNumber = 0;
    const doc = (title: string, libraryId: string, folderId: string | null, status = 'draft') => id(
      `INSERT INTO documents (tenant_id, item_number, title, library_id, folder_id, status) VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, ++itemNumber, title, libraryId, folderId, status],
    );
    const open = await library('Open', 'default');
    const ops = await folder(open, 'Ops', null);
    const backups = await folder(open, 'Backups', ops);
    const restore = await folder(open, 'Restore', backups);
    const network = await folder(open, 'Network', ops);
    await doc('Ops doc', open, ops);
    await doc('Backup doc', open, backups);
    await doc('Restore doc', open, restore, 'published');
    await doc('Network doc', open, network);
    await doc('Unfiled doc', open, null, 'archived');
    await doc('Elsewhere doc', open, await folder(open, 'Elsewhere', null));
    const restricted = await library('Restricted', 'restricted');
    const secret = await folder(restricted, 'Secret', null);
    const secretBelow = await folder(restricted, 'Below', secret);
    await doc('Secret doc', restricted, secretBelow);
    return { reader, ops, backups, secret, secretBelow };
  });
}

async function cleanup(tenantId: string) {
  await inTenant(tenantId, async (m) => {
    for (const table of ['documents', 'document_folders', 'document_libraries', 'role_permissions', 'users', 'roles']) {
      await m.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [tenantId]);
    }
  });
  await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
}

const titles = async (tenantId: string, query: Record<string, unknown>, userId?: string): Promise<string[]> => {
  const { items, total } = await inTenant(tenantId, (manager) => knowledgeService().list(query, { manager, tenantId, userId }));
  assert.equal(total, items.length, 'the count follows the rows');
  return items.map((row: any) => String(row.title)).sort();
};

const under = (folderId: string) => ({ folder_id: folderId, include_subfolders: '1' });

async function testFolderWithWhatIsUnderIt(tenantId: string, s: Seeded) {
  assert.deepEqual(await titles(tenantId, { folder_id: s.ops }), ['Ops doc'], 'without the parameter, the folder alone');
  assert.deepEqual(await titles(tenantId, { folder_id: s.ops, include_subfolders: '0' }), ['Ops doc']);
  assert.deepEqual(await titles(tenantId, under(s.ops)), ['Backup doc', 'Network doc', 'Ops doc', 'Restore doc']);
  assert.deepEqual(await titles(tenantId, under(s.backups)), ['Backup doc', 'Restore doc']);
  assert.deepEqual(await titles(tenantId, { ...under(s.ops), q: 'Restore' }), ['Restore doc'], 'a search stays in the folder');
  assert.deepEqual(await titles(tenantId, { root_folder: '1', include_subfolders: '1' }), ['Unfiled doc']);

  const ids = await inTenant(tenantId, (manager) => knowledgeService().listIds(under(s.ops), { manager, tenantId }));
  assert.equal(ids.total, 4, 'the ids follow the list');
}

async function testFilterValuesFollow(tenantId: string, s: Seeded) {
  const statuses = async (query: Record<string, unknown>, userId?: string) => (await inTenant(tenantId, (manager) =>
    knowledgeService().listFilterValues({ ...query, fields: 'status,folder_key' }, { manager, tenantId, userId }))) as any;
  const alone = await statuses({ folder_id: s.ops });
  assert.deepEqual(alone, { status: ['draft'], folder_key: ['Ops'] });
  const whole = await statuses(under(s.ops));
  assert.deepEqual(whole.status, ['draft', 'published']);
  assert.deepEqual([...whole.folder_key].sort(), ['Backups', 'Network', 'Ops', 'Restore']);
  assert.deepEqual(await statuses(under(s.secret), s.reader), { status: [], folder_key: [] }, 'nor the values of a restricted library');
}

async function testRestrictedLibrary(tenantId: string, s: Seeded) {
  assert.deepEqual(await titles(tenantId, under(s.secret)), ['Secret doc'], 'the documents exist');
  assert.deepEqual(await titles(tenantId, under(s.secret), s.reader), [], 'a reader left out of the library gets none');
  assert.equal((await titles(tenantId, under(s.ops), s.reader)).length, 4);
}

async function testOtherTenant(tenantId: string, s: Seeded) {
  const other = randomUUID();
  try {
    const theirs = await seed(other);
    assert.deepEqual(await titles(other, under(s.ops)), [], "another tenant's folder holds nothing here");
    assert.equal((await titles(other, under(theirs.ops))).length, 4);
    const values: any = await inTenant(other, (manager) =>
      knowledgeService().listFilterValues({ ...under(s.ops), fields: 'status' }, { manager, tenantId: other }));
    assert.deepEqual(values, { status: [] });
  } finally {
    await cleanup(other);
  }
}

async function main() {
  await dataSource.initialize();
  const tenantId = randomUUID();
  const failures: string[] = [];
  try {
    const seeded = await seed(tenantId);
    for (const test of [testFolderWithWhatIsUnderIt, testFilterValuesFollow, testRestrictedLibrary, testOtherTenant]) {
      try {
        await test(tenantId, seeded);
        console.log(`  ok ${test.name}`);
      } catch (err) {
        failures.push(`${test.name}: ${(err as Error).message.split('\n').slice(0, 8).join(' | ')}`);
      }
    }
  } finally {
    await cleanup(tenantId);
    await dataSource.destroy();
  }
  if (failures.length) {
    throw new Error(`knowledge-list-subfolders.integration.spec: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  }
  console.log('knowledge-list-subfolders.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
