import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { incidentOwnVectorSql, interfaceOwnVectorSql, lineOwnVectorSql, taskOwnVectorSql } from '../search-index/search-index-readable-vector';

// The search finds a record by the name of a linked record only for a person who reads that linked
// record, as the record's page shows it: a task by its project, budget line, contract or incident,
// an incident by its applications, assets and technologies, a budget line by its contracts, an
// interface by its business process. Everyone who reads the record finds it by its own words: title,
// reference, description, status, people, company, labels, review document, supplier, account.
//
// - The general search and the search of one family (`search_all`), in the chat and over MCP, and
//   the mention picker give the same answer, and the total counts the rows of the answer.
// - The exclusion operator (`-word`), the words between quotes and the order of the results say
//   nothing of an unread name.
// - The former name of a linked record, which the entry holds until the night, neither.
// - The contract of a line and the business process of an interface are left out of the metadata of
//   who does not read them, and the answer says so.
// - The words of the record alone are computed in the query: they stay the ones the index holds. A
//   field or a table added to a function that writes the index fails this spec: a name of another
//   module goes to `search-index-readable-vector.ts`, any other field to its text there.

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
 * their modules whole: tasks alone, tasks and projects, incidents alone, incidents and applications
 * (which read the interfaces too), incidents and infrastructure, budget alone, budget and contracts,
 * applications and business processes.
 */
const PERMISSIONS = {
  berta: { portfolio_projects: 'contributor', tasks: 'contributor', incidents: 'reader', applications: 'reader' },
  tasks: { tasks: 'member' },
  projects: { tasks: 'reader', portfolio_projects: 'reader' },
  incidents: { incidents: 'reader' },
  applications: { incidents: 'reader', applications: 'reader' },
  infrastructure: { incidents: 'reader', infrastructure: 'reader' },
  budget: { budget: 'reader' },
  contracts: { budget: 'reader', contracts: 'reader' },
  processes: { applications: 'reader', business_processes: 'reader' },
  full: {},
} as const;
type Profile = keyof typeof PERMISSIONS;
const PROFILES = Object.keys(PERMISSIONS) as Profile[];

type Family = 'tasks' | 'incidents' | 'budget_lines' | 'interfaces';
type Seed = { tenantId: string; users: Record<Profile, string>; ids: Record<Family, Record<string, string>>; outside: string };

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
  const supplier = await insert('suppliers', { name: 'Puffin software' });
  const inside = await insert('portfolio_projects', { name: 'Albatross rollout', item_number: 1 });
  const outside = await insert('portfolio_projects', { name: 'Pelican rollout', item_number: 2 });
  await link('portfolio_project_team', { project_id: inside, user_id: users.berta, role: 'member' });
  const chart = await insert('chart_of_accounts', { code: 'CHART', name: 'Chart', country_iso: 'FR' });
  const account = await insert('accounts', { coa_id: chart, account_number: 606100, account_name: 'Stork purchases' });
  const lines: Record<string, string> = {};
  for (const [i, [key, nature, name]] of ([['opex', 'opex', 'Cormorant licence'], ['capex', 'capex', 'Cormorant servers'], ['alone', 'opex', 'Cormorant alone'], ['aloneCapex', 'capex', 'Cormorant alone']] as const).entries()) {
    lines[key] = await insert('spend_items', {
      nature, product_name: name, description: 'Yearly gannet', notes: 'Note plover', currency: 'EUR', effective_start: '2026-01-01', item_number: 1 + i,
      paying_company_id: company, supplier_id: supplier, account_id: account,
    });
  }
  const contract = await insert('contracts', { name: 'Flamingo support', company_id: company, supplier_id: supplier, start_date: '2026-01-01' });
  for (const key of ['opex', 'capex']) await link('contract_spend_items', { contract_id: contract, spend_item_id: lines[key] });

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
  const process = await insert('business_processes', { name: 'Narwhal invoicing' });
  const interfaces: Record<string, string> = {};
  for (const [i, key] of ['linked', 'alone'].entries()) {
    interfaces[key] = await insert('interfaces', {
      name: 'Daily flow', interface_reference: `INT-${i + 1}`, business_purpose: 'Carries dugong', overview_notes: 'Overview manatee',
      source_application_id: mine, target_application_id: other, business_process_id: key === 'linked' ? process : null,
    });
  }
  await link('interface_legs', { interface_id: interfaces.linked, leg_type: 'EXTRACT', from_role: 'SOURCE', to_role: 'TARGET', trigger_type: 'schedule', integration_pattern: 'file', data_format: 'csv', order_index: 1, job_name: 'JOB_WALRUS' });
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
    ['inside', 'project', inside], ['outside', 'project', outside], ['line', 'spend_item', lines.opex],
    ['contract', 'contract', contract], ['incident', 'incident', incidents.source], ['alone', null, null],
  ] as const).entries()) {
    tasks[key] = await insert('tasks', {
      item_number: 11 + i, title: 'Prepare step', description: 'Checklist quokka', status: 'open', related_object_type: type, related_object_id: related,
      labels: JSON.stringify(['wombat']), owner_ids: '[]', viewer_ids: '[]', assignee_user_id: users.berta, creator_id: users.full, company_id: company,
    });
  }
  // The entries hold every link and document written after their record, and are later than them all.
  await runner.query(`SELECT search_index_refresh_tasks($1::uuid, NULL::uuid[]), search_index_refresh_incidents($1::uuid, NULL::uuid[])`, [tenantId]);
  await runner.query(`UPDATE search_index SET indexed_at = now() + interval '1 hour' WHERE tenant_id = $1`, [tenantId]);
  return { tenantId, users, ids: { tasks, incidents, budget_lines: lines, interfaces }, outside };
}

const ctx = (runner: QueryRunner, s: Seed, profile: Profile, surface: 'chat' | 'mcp' = 'chat') => ({
  tenantId: s.tenantId,
  userId: s.users[profile],
  isPlatformHost: false,
  surface,
  authMethod: surface === 'mcp' ? 'api_key' as const : 'jwt' as const,
  manager: runner.manager,
});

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
const LINE_READERS: Profile[] = ['budget', 'contracts', 'full'];
const INTERFACE_READERS: Profile[] = ['applications', 'processes', 'full'];

async function testTasks(h: Harness, runner: QueryRunner, s: Seed) {
  const by = (key: string, query: string, expected: Profile[]) => assertFoundBy(h, runner, s, 'tasks', TASK_READERS, s.ids.tasks[key], query, expected);
  await by('inside', 'Albatross', ['berta', 'projects', 'full']);
  await by('outside', 'Pelican', ['projects', 'full']);
  await by('outside', 'Peli', ['projects', 'full']);
  await by('outside', 'quokka Pelican', ['projects', 'full']);
  await by('line', 'Cormorant', ['full']);
  await by('contract', 'Flamingo', ['full']);
  await by('incident', 'Heron', ['berta', 'full']);
  // Its own words, whatever the task is linked to.
  for (const [i, key] of Object.keys(s.ids.tasks).entries()) {
    for (const query of [`T-${11 + i}`, String(11 + i), 'Prepare step', 'quokka', 'quok', 'berta', 'Fulgence', 'Lemur', 'wombat', 'quokka wombat']) {
      await by(key, query, TASK_READERS);
    }
  }
  await by('outside', 'project', TASK_READERS);
}

async function testIncidents(h: Harness, runner: QueryRunner, s: Seed) {
  const by = (query: string, expected: Profile[], key = 'linked') =>
    assertFoundBy(h, runner, s, 'incidents', INCIDENT_READERS, s.ids.incidents[key], query, expected);
  await by('Ocelot', ['berta', 'applications', 'full']);
  await by('APP-41', ['berta', 'applications', 'full']);
  await by('Jaguar', ['applications', 'full']);
  await by('Tapir', ['infrastructure', 'full']);
  await by('tapir01', ['infrastructure', 'full']);
  await by('Okapi', ['infrastructure', 'full']);
  for (const query of ['INC-1', 'Disk alert', 'quokka', 'binturong', 'SRC1', 'quokka binturong']) await by(query, INCIDENT_READERS);
  await by('binturong', INCIDENT_READERS, 'alone');
}

async function testBudgetLines(h: Harness, runner: QueryRunner, s: Seed) {
  const by = (key: string, query: string, expected: Profile[]) => assertFoundBy(h, runner, s, 'budget_lines', LINE_READERS, s.ids.budget_lines[key], query, expected);
  for (const [i, key] of Object.keys(s.ids.budget_lines).entries()) {
    const linked = key === 'opex' || key === 'capex';
    await by(key, 'Flamingo', linked ? ['contracts', 'full'] : []);
    await by(key, 'gannet Flamingo', linked ? ['contracts', 'full'] : []);
    for (const query of [`BL-${1 + i}`, 'Cormorant', 'gannet', 'plover', 'Puffin', 'Lemur', 'Stork', '606100', 'plover Stork']) await by(key, query, LINE_READERS);
  }
}

async function testInterfaces(h: Harness, runner: QueryRunner, s: Seed) {
  const by = (query: string, expected: Profile[], key = 'linked') =>
    assertFoundBy(h, runner, s, 'interfaces', INTERFACE_READERS, s.ids.interfaces[key], query, expected);
  await by('Narwhal', ['processes', 'full']);
  await by('dugong Narwhal', ['processes', 'full']);
  for (const query of ['INT-1', 'Daily flow', 'dugong', 'manatee', 'Ocelot', 'Jaguar', 'JOB_WALRUS']) await by(query, INTERFACE_READERS);
  await by('dugong', INTERFACE_READERS, 'alone');
}

/** The metadata of a result names no unread record, and the answer says that it does not. */
async function testMetadata(h: Harness, runner: QueryRunner, s: Seed) {
  // The entry of a CAPEX line does not name its contract: only who does not read contracts is checked.
  for (const [family, key, query, field, name, profiles, readers] of [
    ['budget_lines', 'opex', 'Cormorant', 'contract', 'Flamingo support', LINE_READERS, ['contracts', 'full']],
    ['budget_lines', 'capex', 'Cormorant', 'contract', 'Flamingo support', ['budget'], []],
    ['interfaces', 'linked', 'dugong', 'business_process', 'Narwhal invoicing', INTERFACE_READERS, ['processes', 'full']],
  ] as Array<[Family, string, string, string, string, Profile[], Profile[]]>) {
    for (const profile of profiles) {
      const result: any = await h.tools.execute(ctx(runner, s, profile), 'search_all', { query, entity_types: [family] });
      const metadata = result.items.find((item: any) => item.id === s.ids[family][key]).metadata;
      const reads = readers.includes(profile);
      assert.equal(metadata[field], reads ? name : undefined, `${profile}, ${family} ${key}: ${field}`);
      assert.equal(field in metadata, reads, `${profile}, ${family} ${key}: left out, not null`);
      assert.deepEqual((result.fields_withheld ?? []).map((note: any) => note.field), reads ? [] : [field], `${profile}, ${family}: said in the answer`);
    }
  }
}

/** Excluding a word, ranking by it or joining it to a phrase says nothing of a name the person does not read. */
async function testNoTraceOfTheName(h: Harness, runner: QueryRunner, s: Seed) {
  // `phrase`: the last word before the unread name and the first one after it, or before a read one.
  for (const [profile, family, name, own, phrase] of [
    ['tasks', 'tasks', 'Pelican', 'quokka', 'holding wombat'], ['berta', 'tasks', 'Pelican', 'quokka', 'holding wombat'],
    ['incidents', 'incidents', 'Tapir', 'quokka', 'cause binturong'], ['berta', 'incidents', 'Jaguar', 'quokka', 'cause binturong'],
    ['applications', 'incidents', 'Tapir', 'quokka', 'binturong ocelot'], ['budget', 'budget_lines', 'Flamingo', 'gannet', 'note plover'],
    ['applications', 'interfaces', 'Narwhal', 'dugong', 'jaguar portal'],
  ] as Array<[Profile, Family, string, string, string]>) {
    for (const query of [
      (word: string) => `${own} -${word} -zzyzx`, (word: string) => `${own} or ${word}`,
      (word: string) => `"${phrase}" or ${word}`, (word: string) => `"${phrase} ${word}"`, (word: string) => `${own} -"${phrase}" or ${word}`,
      // The two words at a distance of three, as around a name of two words.
      (word: string) => `"${phrase.replace(' ', ' of the ')}" or ${word}`,
    ]) {
      assert.deepEqual(
        await found(h, runner, s, profile, family, query(name)),
        await found(h, runner, s, profile, family, query('unknownword')),
        `${profile}, "${query(name)}": as with a word nothing holds`,
      );
    }
  }
  assert.equal((await found(h, runner, s, 'full', 'tasks', 'quokka -Pelican -zzyzx')).includes(s.ids.tasks.outside), false, 'full: the word excludes the task');
  // The words around "Pelican rollout" are three apart for who reads it, and not for the others.
  for (const profile of TASK_READERS) {
    const ids = await found(h, runner, s, profile, 'tasks', '"holding of the wombat" or unknownword');
    assert.equal(ids.includes(s.ids.tasks.outside), ['projects', 'full'].includes(profile), `${profile}: the length of an unread name`);
  }
}

/** A record renamed since the entry was written: its former name, still in the entry, is not a word for who does not read it. */
async function testFormerName(h: Harness, runner: QueryRunner, s: Seed) {
  await runner.query('SAVEPOINT former_name');
  // `written`: when the entry was, against the rename: long before it, or while its transaction was open.
  const rename = async (table: string, column: string, from: string, written: string) => {
    await runner.query(`UPDATE search_index SET indexed_at = now() + $2::interval WHERE tenant_id = $1`, [s.tenantId, written]);
    await runner.query(`UPDATE ${table} SET ${column} = 'Renamed' WHERE tenant_id = $1 AND ${column} LIKE $2`, [s.tenantId, `${from}%`]);
  };
  for (const [table, column, name, family, key, readers, expected] of [
    ['portfolio_projects', 'name', 'Pelican', 'tasks', 'outside', TASK_READERS, ['projects', 'full']],
    ['contracts', 'name', 'Flamingo', 'tasks', 'contract', TASK_READERS, ['full']],
    ['incidents', 'title', 'Heron', 'tasks', 'incident', TASK_READERS, ['berta', 'full']],
    ['contracts', 'name', 'Flamingo', 'budget_lines', 'opex', LINE_READERS, ['contracts', 'full']],
    ['business_processes', 'name', 'Narwhal', 'interfaces', 'linked', INTERFACE_READERS, ['processes', 'full']],
  ] as Array<[string, string, string, Family, string, Profile[], Profile[]]>) {
    for (const written of ['-1 hour', '30 seconds']) {
      await rename(table, column, name, written);
      await assertFoundBy(h, runner, s, family, readers, s.ids[family][key], name, expected);
      await runner.query('ROLLBACK TO SAVEPOINT former_name');
    }
  }
  // The names an incident holds are written again at once, and those of a line whose contract leaves it.
  await rename('technologies', 'name', 'Okapi', '-1 hour');
  await assertFoundBy(h, runner, s, 'incidents', INCIDENT_READERS, s.ids.incidents.linked, 'Okapi', []);
  await runner.query('ROLLBACK TO SAVEPOINT former_name');
  await runner.query('DELETE FROM contract_spend_items WHERE tenant_id = $1', [s.tenantId]);
  for (const key of ['opex', 'capex']) await assertFoundBy(h, runner, s, 'budget_lines', LINE_READERS, s.ids.budget_lines[key], 'Flamingo', []);
  await runner.query('ROLLBACK TO SAVEPOINT former_name');
}

/** The words of the record alone, as the query computes them, are the ones the index holds, and no other stands for an unread name. */
async function testSameWordsAsTheIndex(runner: QueryRunner, s: Seed) {
  for (const [family, table, vectorSql, id] of [
    ['tasks', 'tasks', taskOwnVectorSql('src'), s.ids.tasks.alone],
    ['incidents', 'incidents', incidentOwnVectorSql('src'), s.ids.incidents.alone],
    ['spend_items', 'spend_items', lineOwnVectorSql('src'), s.ids.budget_lines.alone],
    ['capex_items', 'spend_items', lineOwnVectorSql('src'), s.ids.budget_lines.aloneCapex],
    ['interfaces', 'interfaces', interfaceOwnVectorSql('src'), s.ids.interfaces.alone],
  ]) {
    const [row] = await runner.query(
      `SELECT search_index.search_vector::text AS stored, (${vectorSql})::text AS computed
         FROM search_index JOIN ${table} src ON src.id = search_index.entity_id AND src.tenant_id = search_index.tenant_id
        WHERE search_index.tenant_id = $1 AND search_index.entity_type = $2 AND search_index.entity_id = $3`,
      [s.tenantId, family, id],
    );
    assert.ok(row.stored.length > 0, `${family}: the entry has words`);
    assert.equal(row.computed, row.stored, `${family}: the words of a record without links`);
    const [{ lexemes }] = await runner.query(
      `SELECT array_agg(DISTINCT w.lexeme) FILTER (WHERE w.lexeme <> ALL (tsvector_to_array(search_index.search_vector))) AS lexemes
         FROM search_index JOIN ${table} src ON src.id = search_index.entity_id AND src.tenant_id = search_index.tenant_id, unnest(${vectorSql}) w
        WHERE search_index.tenant_id = $1 AND search_index.entity_type = $2`,
      [s.tenantId, family],
    );
    assert.equal(lexemes, null, `${family}: a record with links has no word its entry does not hold`);
  }
}

/** The fields each function puts in the words of an entry it is computed again from (`search-index-readable-vector.ts`). */
const FIELDS: Record<string, string> = {
  tasks: 'co.name pc.name ps.name rel_ct.name rel_inc.confidential rel_inc.title rel_proj.name rel_si.product_name t.description '
    + 't.item_number t.labels t.priority_level t.related_object_type t.status t.title tt.name u_assign.email u_assign.first_name '
    + 'u_assign.last_name u_creator.email u_creator.first_name u_creator.last_name',
  incidents: 'a.asset_reference a.fqdn a.hostname a.id a.name a.tenant_id app.id app.name app.sequential_id app.tenant_id d.content_plain '
    + 'i.description i.id i.item_number i.source_ref i.tenant_id i.title ia.asset_id ia.incident_id ia.tenant_id iap.application_id '
    + 'iap.incident_id iap.tenant_id it.incident_id it.technology_id it.tenant_id tec.id tec.item_number tec.kind tec.name tec.tenant_id',
  spend_items: 'acc.account_name acc.account_number c.id c.name c.tenant_id comp.name csi.contract_id csi.spend_item_id la.analytics_text '
    + 'si.currency si.description si.id si.item_number si.legacy_number si.notes si.product_name si.tenant_id sup.name',
  capex_items: 'acc.account_name acc.account_number c.id c.name c.tenant_id ci.currency ci.description ci.id ci.item_number ci.legacy_number '
    + 'ci.notes ci.product_name ci.tenant_id comp.name csi.contract_id csi.spend_item_id la.analytics_text sup.name',
  interfaces: 'bp.name i.business_purpose i.criticality i.data_category i.data_class i.interface_id i.interface_reference i.lifecycle i.name '
    + 'i.overview_notes sa.name ta.name',
};
/** The tables each function reads. */
const TABLES: Record<string, string> = {
  accounts: 'accounts chart_of_accounts search_index',
  analytics_categories: 'analytics_categories search_index',
  applications: 'application_owners applications search_index suppliers users',
  assets: 'assets search_index',
  budget_lines: 'spend_items',
  business_processes: 'business_processes search_index',
  capex_items: 'accounts companies contract_spend_items contracts search_index search_index_line_analytics spend_items suppliers',
  chart_of_accounts: 'chart_of_accounts search_index',
  companies: 'companies search_index',
  connections: 'assets connection_protocols connections search_index',
  contacts: 'contacts search_index suppliers',
  contracts: 'companies contracts search_index suppliers',
  departments: 'companies departments search_index',
  documents: 'documents search_index',
  incidents: 'applications assets documents incident_applications incident_assets incident_technologies incidents integrated_document_bindings '
    + 'search_index technologies',
  interfaces: 'applications business_processes interfaces search_index',
  locations: 'location_sub_items locations search_index',
  projects: 'companies departments portfolio_categories portfolio_project_team portfolio_projects portfolio_streams search_index users',
  requests: 'companies departments portfolio_categories portfolio_request_team portfolio_requests portfolio_streams search_index users',
  spend_items: 'accounts companies contract_spend_items contracts search_index search_index_line_analytics spend_items suppliers',
  suppliers: 'search_index suppliers',
  tasks: 'companies contracts incidents jsonb_array_elements_text portfolio_categories portfolio_projects portfolio_streams '
    + 'portfolio_task_types search_index spend_items tasks users',
  technologies: 'search_index technologies',
  users: 'companies departments jsonb_array_elements_text portfolio_team_member_configs portfolio_teams roles search_index users',
};

/** The deployed functions hold what this file and `search-index-readable-vector.ts` know, and nothing else. */
async function testNothingElseInTheIndex(runner: QueryRunner) {
  const rows: Array<{ family: string; body: string }> = await runner.query(
    `SELECT replace(proname::text, 'search_index_refresh_', '') AS family, pg_get_functiondef(oid) AS body
       FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'search\\_index\\_refresh\\_%'`,
  );
  const sorted = (values: Iterable<string>) => [...new Set(values)].sort().join(' ');
  const tables: Record<string, string> = {};
  const fields: Record<string, string> = {};
  for (const { family, body } of rows) {
    tables[family] = sorted([...body.matchAll(/\b(?:FROM|JOIN)\s+(?:LATERAL\s+)?([a-z_]+)[\s(]/gi)].map((match) => match[1]));
    if (!(family in FIELDS)) continue;
    const words = /search_index_tsv\('A'[\s\S]*?(?=,\s*\w+\.updated_at,\s*now\(\))/.exec(body);
    assert.ok(words, `${family}: the words of the entry`);
    fields[family] = sorted([...words[0].matchAll(/\b([a-z_]\w*\.[a-z_]\w*)\b/g)].map((match) => match[1]));
  }
  const review = 'the deployed function changed: see the head of this spec';
  assert.deepEqual(tables, TABLES, review);
  assert.deepEqual(fields, FIELDS, review);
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
        ['budget lines', () => testBudgetLines(h, runner, s)],
        ['interfaces', () => testInterfaces(h, runner, s)],
        ['metadata', () => testMetadata(h, runner, s)],
        ['no trace of the name', () => testNoTraceOfTheName(h, runner, s)],
        ['former name', () => testFormerName(h, runner, s)],
        ['same words as the index', () => testSameWordsAsTheIndex(runner, s)],
        ['nothing else in the index', () => testNothingElseInTheIndex(runner)],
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
