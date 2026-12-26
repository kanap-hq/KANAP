// @database-spec: reads the history of each settings page in seeded tenants, in their own transactions.
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { Features } from '../../config/features';
import { PermissionsService } from '../../permissions/permissions.service';
import { User } from '../../users/user.entity';
import { AiPolicyService } from '../../ai/ai-policy.service';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import {
  SETTINGS_PAGES_MIRROR,
  findSettings,
  readSettingsAccessSources,
  settingsAccessContext,
  workspaceSettingsFeatureFlags,
  type SettingsAccessRule,
} from '../../ai/ai-settings-pages';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { AuditLog } from '../audit.entity';
import { writeAuditLog } from '../audit.service';
import { AuditLogsService, SETTINGS_TABLE_FILTER } from '../audit-logs.service';
import { SETTINGS_HISTORY, type SettingsHistorySource } from '../settings-history/registry';
import { SettingsHistoryService, type SettingsHistoryRoute, type SettingsHistoryResponse } from '../settings-history/settings-history.service';
import { seedPerson, type Level, type Person } from './record-history.fixtures';

/**
 * The history of every settings page with sources, driven by the registry: one audit row per source
 * is written in a tenant; each page's history holds the rows its sources declare and no row of
 * another page under the same label; the person with the least rights that opens the page reads
 * it; a person who does not open it gets 403; another tenant sees none of the rows. Then the
 * cards, the installation settings held on the AI page, a person with limited data access, and the
 * `Settings` filter of the audit log.
 */

type Seeded = { id: string; label: string; key: string; whereKey?: string; whereValue?: string; managed?: string };

const FLAGS = ['SINGLE_TENANT', 'STRIPE_BILLING', 'ENTRA_SSO', 'AI_SETTINGS_ENABLED', 'AI_MCP_ENABLED', 'VULNERABILITY_FEED_ENABLED'] as const;
const savedFlags = Object.fromEntries(FLAGS.map((flag) => [flag, (Features as any)[flag]]));

function setMode(mode: 'cloud' | 'onprem') {
  (Features as any).SINGLE_TENANT = mode === 'onprem';
  (Features as any).STRIPE_BILLING = mode === 'cloud';
  (Features as any).ENTRA_SSO = true;
  (Features as any).AI_SETTINGS_ENABLED = true;
  (Features as any).AI_MCP_ENABLED = true;
  (Features as any).VULNERABILITY_FEED_ENABLED = true;
}

function restoreFlags() {
  for (const flag of FLAGS) (Features as any)[flag] = savedFlags[flag];
}

function policy(): AiPolicyService {
  const users = {
    findById: (id: string, opts: { manager: EntityManager }) =>
      opts.manager.getRepository(User).findOne({ where: { id }, relations: ['role'] }),
  };
  const aiSettings = {
    find: async () => null,
    getProviderReadiness: async () => ({ errors: [] }),
    getProviderErrorsWithoutConfirmation: async () => [],
    isBuiltinConfirmationNeeded: async () => false,
  };
  return new AiPolicyService(users as any, new PermissionsService({} as any, {} as any), aiSettings as any, {} as any, {} as any, {} as any);
}

// The library check reads with the request's manager, the person through the users service and their rights.
const knowledge = (): KnowledgeService => Object.assign(Object.create(KnowledgeService.prototype), {
  users: { findById: (id: string, opts: { manager: EntityManager }) => opts.manager.getRepository(User).findOne({ where: { id }, relations: ['role'] }) },
  permissions: new PermissionsService({} as any, {} as any),
});
const service = () => new SettingsHistoryService(policy(), knowledge());

async function inTenant<T>(tenantId: string, fn: (runner: QueryRunner) => Promise<T>, options: { limited?: string } = {}): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    if (options.limited) await runner.query(`SELECT data_access_apply($1)`, [options.limited]);
    return await fn(runner);
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

async function read(tenantId: string, person: Person, pageId: string, route: SettingsHistoryRoute, options: { limited?: boolean } = {}): Promise<SettingsHistoryResponse> {
  return inTenant(tenantId, (runner) => service().list(
    { tenantId, userId: person.id, manager: runner.manager },
    pageId,
    route,
    { limit: '100' },
  ), options.limited ? { limited: person.id } : {});
}

async function status(promise: Promise<unknown>): Promise<number> {
  try {
    await promise;
    return 200;
  } catch (error: any) {
    if (typeof error?.getStatus === 'function') return error.getStatus();
    throw error;
  }
}

const pagesWithSources = SETTINGS_HISTORY.filter((entry): entry is { page: string; sources: readonly SettingsHistorySource[] } => 'sources' in entry);
const mirrorPage = (id: string) => SETTINGS_PAGES_MIRROR.pages.find((page) => page.id === id)!;

function routeOf(pageId: string, mode: 'cloud' | 'onprem'): SettingsHistoryRoute {
  const scope = mirrorPage(pageId).scope[mode];
  return scope === 'installation' || scope === 'platform' ? 'installation' : 'organization';
}

function availableIn(pageId: string, mode: 'cloud' | 'onprem', route: SettingsHistoryRoute): boolean {
  const hosts = mirrorPage(pageId).availability[mode] ?? ['organization'];
  const host = route === 'installation' && mode === 'cloud' ? 'platform' : 'organization';
  return hosts !== false && hosts.includes(host);
}

/** A record of the family a source is scoped by: a library open to every knowledge reader, or restricted to its owner. */
async function seedRecord(runner: QueryRunner, tenantId: string, family: string, name: string, restricted = false): Promise<string> {
  assert.equal(family, 'document_library', `the spec seeds a record of ${family}`);
  const [{ id }] = await runner.query(
    `INSERT INTO document_libraries (tenant_id, name, slug, access_mode) VALUES ($1, $2, $3, $4) RETURNING id`,
    [tenantId, name, `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomUUID().slice(0, 8)}`, restricted ? 'restricted' : 'default'],
  );
  return id;
}

/** The row each source of each page is about: one per (page, source), its first key and its required value. */
async function seedRows(runner: QueryRunner, tenantId: string, author: Person): Promise<Seeded[]> {
  const rows: Seeded[] = [];
  for (const entry of pagesWithSources) {
    for (const source of entry.sources) {
      const key = source.keys[0];
      const where = source.where ? { [source.where.key]: source.where.values[0] } : {};
      // A source read under its record's visibility needs a record every reader of the page reads.
      const recordId = source.managed ? await seedRecord(runner, tenantId, source.managed, `${entry.page} record`) : randomUUID();
      const id = await writeAuditLog(runner.manager, {
        table: source.label,
        recordId,
        action: 'update',
        before: { [key]: `${entry.page} before`, ...where, never_shown: 'before' },
        after: { [key]: `${entry.page} after`, ...where, never_shown: 'after' },
        userId: author.id,
      });
      assert.ok(id, `the writer wrote the row of ${entry.page} (${source.label})`);
      rows.push({
        id: id!, label: source.label, key,
        ...(source.where ? { whereKey: source.where.key, whereValue: source.where.values[0] } : {}),
        ...(source.managed ? { managed: recordId } : {}),
      });
    }
  }
  return rows;
}

/** The seeded rows a page's sources declare: label, a key of its allow-list, the value it requires. */
function expectedRows(rows: Seeded[], sources: readonly SettingsHistorySource[]): Set<string> {
  return new Set(rows.filter((row) => sources.some((source) => source.label === row.label
    && source.keys.includes(row.key)
    && (!source.where || (row.whereKey === source.where.key && source.where.values.includes(row.whereValue ?? ''))))).map((row) => row.id));
}

/** The least rights that open a page: one branch of each `anyOf`, the Administrator role only when nothing else opens it. */
function openerOf(rule: SettingsAccessRule, mode: 'cloud' | 'onprem'): { administrator: boolean; permissions: Record<string, Level> } | null {
  const RANK: Record<Level, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };
  const merge = (parts: Array<ReturnType<typeof openerOf>>) => {
    if (parts.some((part) => part === null)) return null;
    const permissions: Record<string, Level> = {};
    for (const part of parts as Array<{ administrator: boolean; permissions: Record<string, Level> }>) {
      for (const [resource, level] of Object.entries(part.permissions)) {
        if (!permissions[resource] || RANK[level] > RANK[permissions[resource]]) permissions[resource] = level;
      }
    }
    return { administrator: parts.some((part) => part!.administrator), permissions };
  };
  switch (rule.kind) {
    case 'signedIn':
    case 'fullDataAccess':
      return { administrator: false, permissions: {} };
    case 'level':
      return { administrator: false, permissions: { [rule.resource]: rule.level } };
    case 'allOf':
      return merge(rule.rules.map((item) => openerOf(item, mode)));
    case 'anyOf': {
      const options = rule.rules.map((item) => openerOf(item, mode)).filter((item) => item !== null);
      return options.find((item) => !item!.administrator) ?? options[0] ?? null;
    }
    case 'administrator':
      return { administrator: true, permissions: {} };
    case 'custom':
      if (rule.name === 'aiSettingsSurface') return { administrator: false, permissions: { ai_settings: 'admin' } };
      if (rule.name === 'billingAdmin') return { administrator: false, permissions: { billing: 'admin' } };
      if (rule.name === 'aiAgentsInstance') return { administrator: false, permissions: {} };
      return null;
    case 'byMode':
      return openerOf(mode === 'onprem' ? rule.onprem : rule.cloud, mode);
    default:
      return null;
  }
}

async function seedPersonFor(tenantId: string, name: string, opener: { administrator: boolean; permissions: Record<string, Level> }, mode: 'all' | 'limited' = 'all'): Promise<Person> {
  return seed(tenantId, (runner) => seedPerson(
    runner,
    tenantId,
    { first: name.slice(0, 40), last: 'Reader' },
    opener.permissions,
    { ...(opener.administrator ? { exactRoleName: 'Administrator' } : {}), mode },
  ));
}

async function testPages(mode: 'cloud' | 'onprem', tenantA: string, tenantB: string, rows: Seeded[], admin: Person, nobody: Person, adminB: Person) {
  setMode(mode);
  let served = 0;
  for (const entry of pagesWithSources) {
    const route = routeOf(entry.page, mode);
    if (!availableIn(entry.page, mode, route)) {
      assert.equal(await status(read(tenantA, admin, entry.page, route)), 404, `${entry.page} does not exist in ${mode}: 404`);
      continue;
    }
    served += 1;
    // The Administrator opens every page; the installation settings of the AI page are the operator's, on site.
    const sources = entry.sources.filter((source) => !source.installation || mode === 'onprem');
    const expected = expectedRows(rows, sources);
    assert.ok(expected.size > 0, `${entry.page} has rows of its own`);
    const page = await read(tenantA, admin, entry.page, route);
    const got = new Set(page.items.map((item) => item.id));
    assert.deepEqual([...got].sort(), [...expected].sort(), `${entry.page} (${mode}): its own changes, and no change of another page`);
    for (const item of page.items) {
      for (const side of [item.before, item.after]) {
        assert.ok(!side || !Object.prototype.hasOwnProperty.call(side, 'never_shown'), `${entry.page}: a key outside the allow-list never leaves the server`);
      }
      assert.equal(item.actor.kind, 'user', `${entry.page}: the author is named`);
    }
    // The other route never serves the page.
    assert.equal(await status(read(tenantA, admin, entry.page, route === 'installation' ? 'organization' : 'installation')), 404, `${entry.page}: not on the other route`);
    // Another tenant reads none of these rows.
    const other = await read(tenantB, adminB, entry.page, route);
    assert.equal(other.items.filter((item) => got.has(item.id)).length, 0, `${entry.page}: another tenant sees nothing`);

    if (route === 'installation') continue;
    // The person with the least rights that opens the page reads its history.
    const opener = openerOf(mirrorPage(entry.page).open, mode);
    assert.ok(opener, `${entry.page}: an opener exists`);
    const reader = await seedPersonFor(tenantA, `${entry.page} ${mode}`, opener!);
    // A record whose settings only its managers read (a library) is handed to the reader.
    const managed = rows.filter((row) => expected.has(row.id) && row.managed).map((row) => row.managed!);
    if (managed.length > 0) {
      await seed(tenantA, (runner) => runner.query(`UPDATE document_libraries SET owner_user_id = $1 WHERE id = ANY($2::uuid[])`, [reader.id, managed]));
    }
    const theirs = await read(tenantA, reader, entry.page, route);
    assert.ok(theirs.items.length > 0, `${entry.page} (${mode}): the person who opens the page reads its history`);
    assert.ok(theirs.items.every((item) => expected.has(item.id)), `${entry.page}: the reader reads the page's rows only`);
    // A person who does not open the page is refused.
    assert.equal(await status(read(tenantA, nobody, entry.page, route)), 403, `${entry.page} (${mode}): 403 for a person who does not open it`);
  }
  assert.ok(served > 10, `${mode}: the pages were served (${served})`);
}

async function testCards(tenantId: string, rows: Seeded[]) {
  setMode('cloud');
  const labelOf = (id: string) => rows.find((row) => row.id === id)!;
  const infrastructure = await seedPersonFor(tenantId, 'Infrastructure admin', { administrator: false, permissions: { infrastructure: 'admin' } });
  const viaInfra = await read(tenantId, infrastructure, 'org.integrations', 'organization');
  assert.deepEqual(viaInfra.items.map((item) => labelOf(item.id).label === 'ai_settings' ? 'glpi connection' : labelOf(item.id).whereValue).sort(), ['glpi', 'netbox'], 'Netbox and the switch of the GLPI inventory, not the connection of GLPI, for an infrastructure administrator');
  const ai = await seedPersonFor(tenantId, 'AI admin', { administrator: false, permissions: { ai_settings: 'admin' } });
  const viaAi = await read(tenantId, ai, 'org.integrations', 'organization');
  assert.deepEqual(viaAi.items.map((item) => labelOf(item.id).label === 'ai_settings' ? 'glpi' : labelOf(item.id).whereValue).sort(), ['glpi', 'glpi', 'prtg'], 'GLPI (its connection and its inventory) and PRTG, not Netbox, for an AI settings administrator');
}

async function testInstallationOnAiPage(tenantId: string, rows: Seeded[], admin: Person) {
  setMode('onprem');
  const installationRows = new Set(rows.filter((row) => row.label === 'installation_ai_settings').map((row) => row.id));
  const byAdmin = await read(tenantId, admin, 'org.ai', 'organization');
  assert.ok(byAdmin.items.some((item) => installationRows.has(item.id)), 'on site, the installation operator reads the installation settings of the AI page');
  const ai = await seedPersonFor(tenantId, 'AI admin on site', { administrator: false, permissions: { ai_settings: 'admin' } });
  const byAi = await read(tenantId, ai, 'org.ai', 'organization');
  assert.ok(byAi.items.length > 0 && !byAi.items.some((item) => installationRows.has(item.id)), 'an AI settings administrator does not read them');
}

async function testLimitedAccess(tenantId: string) {
  setMode('cloud');
  const limited = await seedPersonFor(tenantId, 'Limited', { administrator: false, permissions: { budget_ops: 'admin', settings: 'reader' } }, 'limited');
  assert.equal(await status(read(tenantId, limited, 'budget.columns', 'organization', { limited: true })), 403, 'a budget settings page is refused to a person with limited data access');
  const lists = await read(tenantId, limited, 'it.settings-lists', 'organization', { limited: true });
  assert.ok(lists.items.length > 0, 'the IT landscape lists stay open to them');
}

async function testUnchangedForThePage(tenantId: string, admin: Person) {
  setMode('cloud');
  const id = await seed(tenantId, (runner) => writeAuditLog(runner.manager, {
    table: 'tenants',
    recordId: tenantId,
    action: 'update',
    before: { billing_email: 'same@example.invalid', stripe_customer_id: 'cus_a' },
    after: { billing_email: 'same@example.invalid', stripe_customer_id: 'cus_b' },
    userId: admin.id,
  }));
  const page = await read(tenantId, admin, 'org.billing', 'organization');
  assert.ok(!page.items.some((item) => item.id === id), 'a write that changed nothing the page shows is not an entry');
}

/** A row another page created under a shared label, or that sets nothing of the page, is not an entry of it. */
async function testCreationsOfAnotherPage(tenantId: string, admin: Person) {
  setMode('cloud');
  const write = (after: Record<string, unknown>) => seed(tenantId, (runner) => writeAuditLog(runner.manager, {
    table: 'ai_settings', recordId: randomUUID(), action: 'create', before: null, after, userId: admin.id,
  }));
  const defaults = { chat_enabled: false, mcp_enabled: false, chat_model_config_id: null, web_search_enabled: false, builtin_provider: { in_use: true, name: 'Included' } };
  const fromGlpi = await write({ ...defaults, glpi_enabled: true, glpi_url: 'https://glpi.example.invalid', has_glpi_user_token: false });
  const fromAi = await write({ ...defaults, chat_enabled: true, glpi_enabled: false, glpi_url: null, has_glpi_user_token: false });
  const ai = (await read(tenantId, admin, 'org.ai', 'organization')).items.map((item) => item.id);
  const integrations = (await read(tenantId, admin, 'org.integrations', 'organization')).items.map((item) => item.id);
  assert.ok(ai.includes(fromAi!) && !ai.includes(fromGlpi!), 'the AI page shows the record its own save created, not the one the GLPI card created');
  assert.ok(integrations.includes(fromGlpi!) && !integrations.includes(fromAi!), 'the GLPI card shows its own creation, not the AI page\'s');
}

/** A library's settings (owner, readers, writers) are read by whoever manages it, as the library settings show them. */
async function testManagedLibrary(tenantId: string, admin: Person) {
  setMode('cloud');
  const knowledgeReader = { administrator: false, permissions: { knowledge: 'reader' as Level } };
  const owner = await seedPersonFor(tenantId, 'Library owner', knowledgeReader);
  const member = await seedPersonFor(tenantId, 'Library member', knowledgeReader);
  const library = await seed(tenantId, (runner) => seedRecord(runner, tenantId, 'document_library', 'Restricted library', true));
  const id = await seed(tenantId, async (runner) => {
    await runner.query(`UPDATE document_libraries SET owner_user_id = $1 WHERE id = $2`, [owner.id, library]);
    await runner.query(
      `INSERT INTO document_library_members (tenant_id, library_id, user_id, access_level) VALUES ($1, $2, $3, 'reader')`,
      [tenantId, library, member.id],
    );
    return writeAuditLog(runner.manager, {
      table: 'document_libraries', recordId: library, action: 'update',
      before: { name: 'Restricted library', reader_user_ids: [] }, after: { name: 'Restricted library', reader_user_ids: [member.id] }, userId: admin.id,
    });
  });
  const theirs = await read(tenantId, member, 'knowledge.library', 'organization');
  assert.deepEqual(theirs.items, [], 'a reader of a restricted library, who manages no library, reads no change of a library');
  const owners = await read(tenantId, owner, 'knowledge.library', 'organization');
  assert.deepEqual(owners.items.map((item) => item.id), [id], 'the person who manages it reads the changes of their library, and of no other');
  const admins = await read(tenantId, admin, 'knowledge.library', 'organization');
  assert.ok(admins.items.some((item) => item.id === id), 'a knowledge administrator, who manages every library, reads them');

  const deletion = await seed(tenantId, async (runner) => {
    await runner.query(`DELETE FROM document_library_members WHERE library_id = $1`, [library]);
    await runner.query(`DELETE FROM document_libraries WHERE id = $1`, [library]);
    return writeAuditLog(runner.manager, {
      table: 'document_libraries', recordId: library, action: 'delete',
      before: { name: 'Restricted library', owner_user_id: owner.id, reader_user_ids: [member.id] }, after: null, userId: admin.id,
    });
  });
  const afterDeletion = await read(tenantId, admin, 'knowledge.library', 'organization');
  assert.ok([id, deletion].every((entry) => afterDeletion.items.some((item) => item.id === entry)), 'a knowledge administrator still reads the rows of a deleted library');
  assert.deepEqual((await read(tenantId, owner, 'knowledge.library', 'organization')).items, [], 'its former owner no longer reads them');
  assert.deepEqual((await read(tenantId, member, 'knowledge.library', 'organization')).items, [], 'nor does its former member');
}

/** A creation that sets only empty values stays an entry of a page whose label no other page reads. */
async function testEmptyCreationOfOwnLabel(tenantId: string, admin: Person) {
  setMode('onprem');
  const id = await seed(tenantId, (runner) => writeAuditLog(runner.manager, {
    table: 'installation_email_settings', recordId: randomUUID(), action: 'create', before: null, after: { smtp_secure: false }, userId: admin.id,
  }));
  const page = await read(tenantId, admin, 'ops.email', 'installation');
  assert.ok(page.items.some((item) => item.id === id), 'the creation of the email settings with secure off is an entry');
}

/** An update of a row of a page's list carries the keys that name that row; a creation and a page without a list carry none. */
async function testNamedUpdate(tenantId: string, admin: Person) {
  setMode('cloud');
  const recordId = randomUUID();
  const [update, creation] = await seed(tenantId, async (runner) => [
    await writeAuditLog(runner.manager, {
      table: 'ai_shared_context_profiles', recordId, action: 'update',
      before: { name: 'Contexte usine', description: 'Brest', lines: [], status: 'active' },
      after: { name: 'Contexte usine', description: 'Brest', lines: [], status: 'archived' }, userId: admin.id,
    }),
    await writeAuditLog(runner.manager, {
      table: 'ai_shared_context_profiles', recordId: randomUUID(), action: 'create',
      before: null, after: { name: 'Contexte siège', description: '', lines: [], status: 'active' }, userId: admin.id,
    }),
  ]);
  const items = (await read(tenantId, admin, 'agents.shared-context', 'organization')).items;
  const archived = items.find((item) => item.id === update);
  assert.deepEqual(archived?.names, ['name'], 'the archiving names the profile it changed');
  assert.equal(archived?.before?.name, 'Contexte usine', 'with the name the page shows');
  assert.equal(items.find((item) => item.id === creation)?.names, undefined, 'a creation lists the name among its fields');
  const branding = (await read(tenantId, admin, 'org.branding', 'organization')).items;
  assert.ok(branding.every((item) => item.names === undefined), 'a page without a list names no row');
}

/** The ids a page's entries hold are named in one read for the whole page, whatever its length. */
async function testReferenceQueries(tenantId: string, admin: Person) {
  setMode('cloud');
  const companies = await seed(tenantId, async (runner) => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const [{ id }] = await runner.query(
        `INSERT INTO companies (tenant_id, name, country_iso, city, item_number)
         VALUES ($1, $2, 'FR', 'Quimper', (SELECT COALESCE(MAX(item_number), 0) + 1 FROM companies WHERE tenant_id = $1)) RETURNING id`,
        [tenantId, `Company ${i} ${randomUUID().slice(0, 6)}`],
      );
      ids.push(id);
    }
    for (let i = 0; i < 80; i += 1) {
      await writeAuditLog(runner.manager, {
        table: 'allocation_rules', recordId: randomUUID(), action: 'update',
        before: { company_ids: [ids[i % 3]], fiscal_year: 2000 + i }, after: { company_ids: [ids[(i + 1) % 3]], fiscal_year: 2000 + i, method: 'headcount' }, userId: admin.id,
      });
    }
    return ids;
  });
  const queries = async (limit: string) => inTenant(tenantId, async (runner) => {
    let count = 0;
    const manager = runner.manager;
    const counting = new Proxy(manager, {
      get(target, property, receiver) {
        if (property === 'query') return (...args: unknown[]) => { count += 1; return (target.query as any)(...args); };
        return Reflect.get(target, property, receiver);
      },
    });
    const page = await service().list({ tenantId, userId: admin.id, manager: counting as EntityManager }, 'budget.allocation-default', 'organization', { limit });
    return { count, page };
  });
  const small = await queries('5');
  const large = await queries('100');
  assert.ok(large.page.items.length >= 80, `the long page holds the 80 rows (${large.page.items.length})`);
  assert.equal(large.count, small.count, `as many queries for 80 entries as for 5 (${small.count}, ${large.count})`);
  const named = large.page.items.filter((item) => item.records && companies.every((id) => !item.records![id] || 'name' in item.records![id]));
  assert.ok(named.length >= 80 && named.every((item) => Object.keys(item.records!).length <= 2), 'each entry names its own companies only');
}

async function testAuditLogFilter(tenantId: string, rows: Seeded[], admin: Person) {
  const people = await seed(tenantId, async (runner) => [
    await writeAuditLog(runner.manager, { table: 'users', recordId: admin.id, action: 'update', before: { first_name: 'A' }, after: { first_name: 'B' }, userId: admin.id }),
    await writeAuditLog(runner.manager, { table: 'roles', recordId: randomUUID(), action: 'update', before: { role_name: 'A' }, after: { role_name: 'B' }, userId: admin.id }),
  ]);
  const listed = await inTenant(tenantId, async (runner) => new AuditLogsService(runner.manager.getRepository(AuditLog)).list(
    { limit: '1000', filters: JSON.stringify({ table_name: { filterType: 'set', values: [SETTINGS_TABLE_FILTER] } }) },
    // An Administrator: the rows of a label closed by a right (the daily rates) are among them.
    { manager: runner.manager, tenantId, reader: { isAdmin: true } },
  ));
  const ids = new Set(((listed as any).items as Array<{ id: string }>).map((item) => item.id));
  assert.ok(rows.every((row) => ids.has(row.id)), 'the Settings filter shows the rows of the settings pages');
  assert.ok(people.every((id) => !ids.has(id!)), 'and not those of users and roles');
  const values = await inTenant(tenantId, async (runner) => new AuditLogsService(runner.manager.getRepository(AuditLog)).listFilterValues(
    { fields: 'table_name' },
    { manager: runner.manager, tenantId, reader: { isAdmin: true } },
  ));
  assert.equal(values.table_name?.[0], SETTINGS_TABLE_FILTER, 'the filter offers Settings first');
}

/**
 * An installation without its Microsoft application: a workspace connected to Microsoft keeps its
 * Authentication page (the screen shows that state), so its history reads and Kad's find_setting
 * leads to it. On site every workspace has the page, where the operator sets the application; in
 * the cloud a workspace never connected has neither, as before.
 */
async function testAuthenticationWithoutApplication(linked: string, neverLinked: string, admin: Person, adminB: Person) {
  setMode('onprem');
  (Features as any).ENTRA_SSO = false;
  try {
    await seed(linked, (runner) => runner.query(`UPDATE tenants SET sso_provider = 'entra', entra_tenant_id = $2 WHERE id = $1`, [linked, randomUUID()]));
    const history = await read(linked, admin, 'org.auth', 'organization');
    assert.ok(history.items.length > 0, 'a connected workspace reads the history of its Authentication page');
    assert.equal(await status(read(neverLinked, adminB, 'org.auth', 'organization')), 200, 'on site the page exists without the application');

    const found = (tenantId: string, person: Person) => inTenant(tenantId, async (runner) => findSettings({
      query: 'Microsoft Entra',
      language: 'en',
      context: settingsAccessContext(await readSettingsAccessSources(policy(), { tenantId, userId: person.id, isPlatformHost: false, manager: runner.manager })),
      features: await workspaceSettingsFeatureFlags(runner.manager, tenantId),
      origin: null,
    }));
    const forLinked = (await found(linked, admin)).items.find((item: any) => item.id === 'org.auth') as any;
    assert.ok(forLinked?.you_can_open, 'Kad leads a connected workspace to its Authentication page');
    assert.equal((await found(neverLinked, adminB)).items.some((item: any) => item.id === 'org.auth'), true, 'on site Kad leads to it too');

    setMode('cloud');
    (Features as any).ENTRA_SSO = false;
    assert.equal(await status(read(neverLinked, adminB, 'org.auth', 'organization')), 404, 'in the cloud a workspace never connected has no Authentication page');
    assert.equal((await found(neverLinked, adminB)).items.some((item: any) => item.id === 'org.auth'), false, 'and Kad does not lead to it');
  } finally {
    await seed(linked, (runner) => runner.query(`UPDATE tenants SET sso_provider = 'none', entra_tenant_id = NULL WHERE id = $1`, [linked]));
    restoreFlags();
  }
}

async function main() {
  await dataSource.initialize();
  const tenantA = await createRaceTenant('settings-history-a');
  const tenantB = await createRaceTenant('settings-history-b');
  try {
    const admin = await seedPersonFor(tenantA, 'Ada', { administrator: true, permissions: {} });
    const nobody = await seedPersonFor(tenantA, 'Nobody', { administrator: false, permissions: {} });
    const adminB = await seedPersonFor(tenantB, 'Bob', { administrator: true, permissions: {} });
    const rows = await seed(tenantA, (runner) => seedRows(runner, tenantA, admin));
    await testPages('cloud', tenantA, tenantB, rows, admin, nobody, adminB);
    await testPages('onprem', tenantA, tenantB, rows, admin, nobody, adminB);
    await testCards(tenantA, rows);
    await testInstallationOnAiPage(tenantA, rows, admin);
    await testLimitedAccess(tenantA);
    await testUnchangedForThePage(tenantA, admin);
    await testCreationsOfAnotherPage(tenantA, admin);
    await testManagedLibrary(tenantA, admin);
    await testEmptyCreationOfOwnLabel(tenantA, admin);
    await testNamedUpdate(tenantA, admin);
    await testReferenceQueries(tenantA, admin);
    await testAuditLogFilter(tenantA, rows, admin);
    await testAuthenticationWithoutApplication(tenantA, tenantB, admin, adminB);
    console.log('settings-history.integration.spec: ok');
  } finally {
    restoreFlags();
    await dropRaceTenant(tenantA).catch(() => undefined);
    await dropRaceTenant(tenantB).catch(() => undefined);
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
