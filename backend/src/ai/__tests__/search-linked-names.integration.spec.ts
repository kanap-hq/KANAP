import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { incidentOwnVectorSql, taskOwnVectorSql } from '../search-index/search-index-readable-vector';

// The search finds a record by the name of a linked record only for a person who reads that linked
// record, as the record's page shows it: a task by its project, budget line, contract or incident,
// an incident by its applications, assets and technologies. Everyone who reads the record finds it
// by its own words: title, reference, description, status, people, company, labels, review document.
//
// - The general search and the search of one family (`search_all`), in the chat and over MCP, and
//   the mention picker give the same answer, and the total counts the rows of the answer.
// - The exclusion operator (`-word`) and the order of the results say nothing of an unread name.
// - The words of the record alone are computed in the query: they stay the ones the index holds.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'search-linked-names-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; entities: any; tools: any };

/**
 * Berta is a Business Contributor who takes part in one project and one application. The others read
 * their modules whole: tasks alone, tasks and projects, incidents alone, incidents and applications,
 * incidents and infrastructure.
 */
const PERMISSIONS = {
  berta: { portfolio_projects: 'contributor', tasks: 'contributor', incidents: 'reader', applications: 'reader' },
  tasks: { tasks: 'member' },
  projects: { tasks: 'reader', portfolio_projects: 'reader' },
  incidents: { incidents: 'reader' },
  applications: { incidents: 'reader', applications: 'reader' },
  infrastructure: { incidents: 'reader', infrastructure: 'reader' },
  full: {},
} as const;
type Profile = keyof typeof PERMISSIONS;
const PROFILES = Object.keys(PERMISSIONS) as Profile[];

type Seed = { tenantId: string; users: Record<Profile, string>; tasks: Record<string, string>; incidents: Record<string, string> };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for search-linked-names.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiEntityService } = require('../ai-entity.service');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  // The surface checks (tenant AI settings, provider, subscription) are not what this spec tests.
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), entities: app.get(AiEntityService), tools: app.get(AiToolRegistry) };
}

async function seed(runner: QueryRunner): Promise<Seed> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  const insert = async (table: string, row: Record<string, unknown>): Promise<string> => {
    const columns = Object.keys({ tenant_id: null, ...row });
    const rows = await runner.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      [tenantId, ...Object.values(row)],
    );
    return rows[0].id;
  };
  const link = (table: string, row: Record<string, unknown>) => runner.query(
    `INSERT INTO ${table} (tenant_id, ${Object.keys(row).join(', ')}) VALUES ($1, ${Object.keys(row).map((_, i) => `$${i + 2}`).join(', ')})`,
    [tenantId, ...Object.values(row)],
  );
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `search-linked-${tag}`, `search-linked-${tag}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);

  const users = {} as Record<Profile, string>;
  for (const profile of PROFILES) {
    const name = profile === 'full' ? 'Administrator' : profile === 'berta' ? 'Business Contributor' : `Reader ${profile}`;
    const role = await insert('roles', { role_name: name, role_description: name });
    for (const [resource, level] of Object.entries(PERMISSIONS[profile])) await link('role_permissions', { role_id: role, resource, level });
    users[profile] = await insert('users', {
      email: `${profile}-${tag}@example.test`, first_name: profile === 'full' ? 'Fulgence' : profile, last_name: 'Tester', role_id: role, status: 'enabled',
    });
  }

  const company = await insert('companies', { name: 'Lemur Holding', country_iso: 'FR', city: 'Paris' });
  const supplier = await insert('suppliers', { name: 'Supplier' });
  const inside = await insert('portfolio_projects', { name: 'Albatross rollout', item_number: 1 });
  const outside = await insert('portfolio_projects', { name: 'Pelican rollout', item_number: 2 });
  await link('portfolio_project_team', { project_id: inside, user_id: users.berta, role: 'member' });
  const line = await insert('spend_items', {
    nature: 'opex', product_name: 'Cormorant licence', currency: 'EUR', effective_start: '2026-01-01', item_number: 1, paying_company_id: company,
  });
  const contract = await insert('contracts', { name: 'Flamingo support', company_id: company, supplier_id: supplier, start_date: '2026-01-01' });

  const incidents: Record<string, string> = {};
  const incident = async (key: string, number: number, title: string, description: string) => {
    incidents[key] = await insert('incidents', { title, description, item_number: number, severity: 'minor', source_ref: `SRC${number}` });
  };
  await incident('linked', 1, 'Disk alert', 'Checklist quokka');
  await incident('alone', 2, 'Fan alert', 'Checklist quokka');
  await incident('source', 3, 'Heron outage', '');
  const mine = await insert('applications', { name: 'Ocelot portal', sequential_id: 'APP-41', status: 'enabled' });
  const other = await insert('applications', { name: 'Jaguar portal', sequential_id: 'APP-42', status: 'enabled' });
  await link('application_owners', { application_id: mine, user_id: users.berta, owner_type: 'business' });
  const asset = await insert('assets', { name: 'Tapir server', hostname: 'tapir01', kind: 'server', environment: 'prod' });
  const technology = await insert('technologies', { name: 'Okapi database', item_number: 1 });
  for (const application of [mine, other]) await link('incident_applications', { incident_id: incidents.linked, application_id: application });
  await link('incident_assets', { incident_id: incidents.linked, asset_id: asset });
  await link('incident_technologies', { incident_id: incidents.linked, technology_id: technology });
  const library = await insert('document_libraries', { name: 'Library', slug: `library-${tag}` });
  for (const [i, key] of ['linked', 'alone'].entries()) {
    const review = await insert('documents', { library_id: library, title: 'Review', item_number: i + 1, status: 'published', content_plain: 'Cause binturong' });
    await link('integrated_document_bindings', { source_entity_type: 'incidents', source_entity_id: incidents[key], slot_key: 'review', document_id: review });
  }

  const tasks: Record<string, string> = {};
  for (const [i, [key, type, related]] of ([
    ['inside', 'project', inside], ['outside', 'project', outside], ['line', 'spend_item', line],
    ['contract', 'contract', contract], ['incident', 'incident', incidents.source], ['alone', null, null],
  ] as const).entries()) {
    tasks[key] = await insert('tasks', {
      item_number: 11 + i, title: 'Prepare step', description: 'Checklist quokka', status: 'open', related_object_type: type, related_object_id: related,
      labels: JSON.stringify(['wombat']), owner_ids: '[]', viewer_ids: '[]', assignee_user_id: users.berta, creator_id: users.full, company_id: company,
    });
  }
  // The entries hold every link and document written after their record.
  await runner.query(`SELECT search_index_refresh_tasks($1::uuid, NULL::uuid[]), search_index_refresh_incidents($1::uuid, NULL::uuid[])`, [tenantId]);
  return { tenantId, users, tasks, incidents };
}

const ctx = (runner: QueryRunner, s: Seed, profile: Profile, surface: 'chat' | 'mcp' = 'chat') => ({
  tenantId: s.tenantId,
  userId: s.users[profile],
  isPlatformHost: false,
  surface,
  authMethod: surface === 'mcp' ? 'api_key' as const : 'jwt' as const,
  manager: runner.manager,
});

type Family = 'tasks' | 'incidents';

/** The ids of the family found by every path of the search, which agree and count their rows. */
async function found(h: Harness, runner: QueryRunner, s: Seed, profile: Profile, family: Family, query: string): Promise<string[]> {
  const paths: Array<[string, () => Promise<any>]> = [];
  for (const surface of ['chat', 'mcp'] as const) {
    paths.push([`${surface}, every family`, () => h.tools.execute(ctx(runner, s, profile, surface), 'search_all', { query })]);
    paths.push([`${surface}, one family`, () => h.tools.execute(ctx(runner, s, profile, surface), 'search_all', { query, entity_types: [family] })]);
  }
  paths.push(['mention picker', () => h.entities.searchMentionCandidates(ctx(runner, s, profile), { query, limit: 100 })]);
  paths.push(['mention picker, one family', () => h.entities.searchMentionCandidates(ctx(runner, s, profile), { query, entity_types: [family], limit: 100 })]);
  let first: string[] | null = null;
  for (const [path, run] of paths) {
    const result = await run();
    const label = `${profile}, "${query}", ${path}`;
    assert.equal(result.total, result.items.length, `${label}: the total counts the rows`);
    const ids = result.items.filter((item: any) => item.type === family).map((item: any) => item.id);
    first ??= ids;
    assert.deepEqual([...ids].sort(), [...first!].sort(), `${label}: as the general search`);
  }
  return first!;
}

/** `expected`: the profiles that find `id` by `query`; the other readers of the family do not. */
async function assertFoundBy(h: Harness, runner: QueryRunner, s: Seed, family: Family, readers: Profile[], id: string, query: string, expected: Profile[]) {
  const by: Profile[] = [];
  for (const profile of readers) if ((await found(h, runner, s, profile, family, query)).includes(id)) by.push(profile);
  assert.deepEqual(by.sort(), [...expected].sort(), `${family} found by "${query}"`);
}

const TASK_READERS: Profile[] = ['berta', 'tasks', 'projects', 'full'];
const INCIDENT_READERS: Profile[] = ['berta', 'incidents', 'applications', 'infrastructure', 'full'];

async function testTasks(h: Harness, runner: QueryRunner, s: Seed) {
  const by = (key: string, query: string, expected: Profile[]) => assertFoundBy(h, runner, s, 'tasks', TASK_READERS, s.tasks[key], query, expected);
  await by('inside', 'Albatross', ['berta', 'projects', 'full']);
  await by('outside', 'Pelican', ['projects', 'full']);
  await by('outside', 'Peli', ['projects', 'full']);
  await by('outside', 'quokka Pelican', ['projects', 'full']);
  await by('line', 'Cormorant', ['full']);
  await by('contract', 'Flamingo', ['full']);
  await by('incident', 'Heron', ['berta', 'full']);
  // Its own words, whatever the task is linked to.
  for (const [i, key] of Object.keys(s.tasks).entries()) {
    for (const query of [`T-${11 + i}`, String(11 + i), 'Prepare step', 'quokka', 'quok', 'berta', 'Fulgence', 'Lemur', 'wombat', 'quokka wombat']) {
      await by(key, query, TASK_READERS);
    }
  }
  await by('outside', 'project', TASK_READERS);
}

async function testIncidents(h: Harness, runner: QueryRunner, s: Seed) {
  const by = (query: string, expected: Profile[], key = 'linked') =>
    assertFoundBy(h, runner, s, 'incidents', INCIDENT_READERS, s.incidents[key], query, expected);
  await by('Ocelot', ['berta', 'applications', 'full']);
  await by('APP-41', ['berta', 'applications', 'full']);
  await by('Jaguar', ['applications', 'full']);
  await by('Tapir', ['infrastructure', 'full']);
  await by('tapir01', ['infrastructure', 'full']);
  await by('Okapi', ['infrastructure', 'full']);
  for (const query of ['INC-1', 'Disk alert', 'quokka', 'binturong', 'SRC1', 'quokka binturong']) await by(query, INCIDENT_READERS);
  await by('binturong', INCIDENT_READERS, 'alone');
}

/** Excluding a word, or ranking by it, says nothing of a name the person does not read. */
async function testNoTraceOfTheName(h: Harness, runner: QueryRunner, s: Seed) {
  for (const [profile, family, name] of [
    ['tasks', 'tasks', 'Pelican'], ['berta', 'tasks', 'Pelican'], ['incidents', 'incidents', 'Tapir'], ['berta', 'incidents', 'Jaguar'],
  ] as Array<[Profile, Family, string]>) {
    for (const query of [(word: string) => `quokka -${word} -zzyzx`, (word: string) => `quokka or ${word}`]) {
      assert.deepEqual(
        await found(h, runner, s, profile, family, query(name)),
        await found(h, runner, s, profile, family, query('unknownword')),
        `${profile}, "${query(name)}": as with a word nothing holds`,
      );
    }
  }
  assert.equal((await found(h, runner, s, 'full', 'tasks', 'quokka -Pelican -zzyzx')).includes(s.tasks.outside), false, 'full: the word excludes the task');
}

/** The words of the record alone, as the query computes them, are the ones the index holds. */
async function testSameWordsAsTheIndex(runner: QueryRunner, s: Seed) {
  for (const [family, table, vectorSql, id] of [
    ['tasks', 'tasks', taskOwnVectorSql('src'), s.tasks.alone],
    ['incidents', 'incidents', incidentOwnVectorSql('src'), s.incidents.alone],
  ]) {
    const [row] = await runner.query(
      `SELECT search_index.search_vector::text AS stored, (${vectorSql})::text AS computed
         FROM search_index JOIN ${table} src ON src.id = search_index.entity_id AND src.tenant_id = search_index.tenant_id
        WHERE search_index.tenant_id = $1 AND search_index.entity_type = $2 AND search_index.entity_id = $3`,
      [s.tenantId, family, id],
    );
    assert.ok(row.stored.length > 0, `${family}: the entry has words`);
    assert.equal(row.computed, row.stored, `${family}: the words of a record without links`);
  }
}

async function run() {
  const h = await createHarness();
  const failures: string[] = [];
  try {
    const runner = h.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const s = await seed(runner);
      for (const [name, test] of [
        ['tasks', () => testTasks(h, runner, s)],
        ['incidents', () => testIncidents(h, runner, s)],
        ['no trace of the name', () => testNoTraceOfTheName(h, runner, s)],
        ['same words as the index', () => testSameWordsAsTheIndex(runner, s)],
      ] as Array<[string, () => Promise<void>]>) {
        await test().then(() => console.log(`ok - ${name}`), (error) => {
          failures.push(name);
          console.error(`not ok - ${name}\n`, error);
        });
      }
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  } finally {
    await h.app.close();
  }
  if (failures.length) throw new Error(`search-linked-names.integration.spec: ${failures.join(', ')}`);
  console.log('search-linked-names.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
