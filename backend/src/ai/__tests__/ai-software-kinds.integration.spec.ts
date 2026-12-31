import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import {
  application, deploy, install, one, runOn, server, software, track, version, vulnerability, type Harness, type Space,
} from '../../technologies/__tests__/software-types.fixtures';

// The three types of software in the assistant: a technology, a utility and the software an
// application is never pass for one another, the rights are the screens', and what is approved is what
// the card said. The write level of each tool is in `ai-write-levels.spec.ts`.

process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.AI_MCP_ENABLED = 'true';
process.env.VULNERABILITY_FEED_ENABLED = 'true';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= 'test-ai-secret';
process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9000';
process.env.S3_BUCKET ||= 'test-bucket';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Rights = Record<string, 'reader' | 'contributor' | 'member' | 'admin'>;
const ALL: Rights = { ai_chat: 'member', infrastructure: 'admin', applications: 'admin', contracts: 'reader', budget: 'reader', portfolio_projects: 'reader', incidents: 'reader' };

async function openAi(runner: QueryRunner, { tenantId }: Space) {
  const model = await one(runner,
    `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
     VALUES ($1, 'm', 'custom', 'm', 'https://llm.example.test/v1', 'x', true, true, now(), now()) RETURNING id`, [tenantId]);
  await runner.query(
    `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
     VALUES ($1, true, true, false, false, $2, now(), now())`, [tenantId, model]);
  await runner.query(`INSERT INTO item_sequences (tenant_id, entity_type, next_val) VALUES ($1, 'technology', 5000) ON CONFLICT (tenant_id, entity_type) DO UPDATE SET next_val = 5000`, [tenantId]);
}

async function person(runner: QueryRunner, { tenantId }: Space, rights: Rights) {
  const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, `Role ${randomUUID()}`]);
  for (const [resource, level] of Object.entries(rights)) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, role, resource, level]);
  }
  const userId = await one(runner, `INSERT INTO users (tenant_id, email, role_id) VALUES ($1, $2, $3) RETURNING id`, [tenantId, `p-${randomUUID().slice(0, 8)}@example.invalid`, role]);
  const conversationId = await one(runner,
    `INSERT INTO ai_conversations (tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at) VALUES ($1, $2, 'Software', 'custom', 'm', 'custom', now(), now()) RETURNING id`, [tenantId, userId]);
  return { tenantId, userId, conversationId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, manager: runner.manager };
}
type Context = Awaited<ReturnType<typeof person>>;

function assistant(harness: Harness) {
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const tools = harness.get(AiToolRegistry);
  const previews = harness.get(AiMutationPreviewService);
  const run = (ctx: Context, tool: string, input: Record<string, unknown>): Promise<any> => tools.execute(ctx, tool, input);
  const approve = async (ctx: Context, preview: any): Promise<any> => {
    assert.equal(preview.status, 'pending', preview.error_message ?? 'the preview is pending');
    return previews.executePreview(ctx, preview.preview_id);
  };
  const done = async (ctx: Context, preview: any): Promise<any> => {
    const result = await approve(ctx, preview);
    assert.equal(result.status, 'executed', result.error_message);
    return result;
  };
  const undo = async (ctx: Context, preview: any) => done(ctx, await run(ctx, 'undo_preview', { preview_id: preview.preview_id }));
  return { run, approve, done, undo };
}

const kindOf = async (runner: QueryRunner, id: string) => (await runner.query(`SELECT kind FROM technologies WHERE id = $1`, [id]))[0]?.kind ?? null;
const text = (preview: any) => JSON.stringify(preview.changes);
const refOf = async (runner: QueryRunner, id: string, prefix: string) => `${prefix}-${(await runner.query(`SELECT item_number FROM technologies WHERE id = $1`, [id]))[0].item_number}`;

/** The card in the three other languages: every text found, none left in English. */
async function assertCardLanguages(harness: Harness, runner: QueryRunner, preview: any, english: RegExp) {
  const { AiMutationOperationRegistry } = require('../mutation/ai-mutation-operation.registry');
  const { AiMutationPreview } = require('../ai-mutation-preview.entity');
  const stored = await runner.manager.findOneByOrFail(AiMutationPreview, { id: preview.preview_id });
  for (const language of ['fr', 'de', 'es']) {
    const card = harness.get(AiMutationOperationRegistry).getOperation(preview.tool_name).presentPreview(stored, language);
    const said = JSON.stringify([card.changes, card.summary]);
    assert.doesNotMatch(said, /softwareType\.|applicationSoftware\.|\{\{/, language);
    assert.doesNotMatch(said, english, language);
  }
}

/** A technology named Sage and a utility named 7-Zip, each beside the software of an application of that name. */
async function seedNames(runner: QueryRunner, { tenantId }: Space) {
  const web = await server(runner, tenantId, 'srv-web');
  const technology = await software(runner, tenantId, 'Sage', { family: 'other' });
  const utility = await software(runner, tenantId, '7-Zip', { kind: 'utility' });
  const own = await software(runner, tenantId, 'Sage', { kind: 'application' });
  const zipOwn = await software(runner, tenantId, '7-Zip', { kind: 'application' });
  const accounts = await application(runner, tenantId, 'Accounts', { sequential_id: 'APP-1' });
  const archive = await application(runner, tenantId, 'Archive', { sequential_id: 'APP-2' });
  await deploy(runner, tenantId, accounts, 'prod', [web]);
  await track(runner, tenantId, accounts, own);
  await track(runner, tenantId, archive, zipOwn);
  const versions = {
    technology: await version(runner, tenantId, technology, '1.0'),
    utility: await version(runner, tenantId, utility, '23.01'),
    own: await version(runner, tenantId, own, '9.0'),
  };
  await install(runner, tenantId, web, technology, versions.technology);
  await install(runner, tenantId, web, utility, versions.utility);
  await install(runner, tenantId, web, own, versions.own);
  await vulnerability(runner, tenantId, technology, versions.technology, 'CVE-2099-10001');
  await vulnerability(runner, tenantId, utility, versions.utility, 'CVE-2099-10002');
  await vulnerability(runner, tenantId, own, versions.own, 'CVE-2099-10003');
  return { web, technology, utility, own, zipOwn, accounts, archive, versions };
}

async function sameNamesAreToldApart(harness: Harness) {
  const { run, done } = assistant(harness);
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ids = await seedNames(runner, space);
    const ctx = await person(runner, space, ALL);
    const names = async (family: string) => (await run(ctx, 'query_entities', { entity_type: family })).items.map((item: any) => item.label ?? item.title ?? item.name);
    const utilities = await run(ctx, 'query_entities', { entity_type: 'utilities' });
    assert.equal(utilities.total, 1, 'the software of an application is no utility');
    assert.equal(utilities.items[0].ref, await refOf(runner, ids.utility, 'UTI'));
    assert.deepEqual(utilities.settings, { recorded_from_inventory: true, in_vulnerability_alerts: false });
    assert.equal((await names('technologies')).length, 1, 'neither a utility nor the software of an application is a technology');

    // Each vulnerability says whose it is, and the software of an application is named by that application.
    const rows = (await run(ctx, 'query_entities', { entity_type: 'vulnerabilities', filters: { alerts: 'all' } })).items;
    const byCve = new Map<string, any>(rows.map((row: any) => [row.ref, row.metadata]));
    assert.equal(byCve.get('CVE-2099-10001').software_type, 'technology');
    assert.equal(byCve.get('CVE-2099-10002').software_type, 'utility');
    assert.equal(byCve.get('CVE-2099-10003').software_type, 'application');
    assert.match(JSON.stringify(byCve.get('CVE-2099-10003').software_of), /APP-1/);

    // An application shows its own software, not the technology of the same name.
    const detail = await run(ctx, 'get_entity_detail', { entity_type: 'applications', entity_id: 'APP-1' });
    assert.equal(detail.data.software.name, 'Sage');
    assert.deepEqual(detail.data.software.versions.map((row: any) => row.version), ['9.0']);

    // A write by name reaches the record of the right type, and nothing else.
    const alerts = await run(ctx, 'set_technology_vulnerability_alerts', { technology: 'Sage', enabled: false });
    assert.equal(alerts.target.entity_type, 'technologies');
    await done(ctx, alerts);
    const state = async (id: string) => (await runner.query(`SELECT vulnerability_alerts FROM technologies WHERE id = $1`, [id]))[0].vulnerability_alerts;
    assert.equal(await state(ids.technology), false);
    assert.equal(await state(ids.own), true, 'the software of the application keeps its alerts');
    await assert.rejects(run(ctx, 'update_technology_people', { technology: '7-Zip', owners: { add: [{ user: 'Somebody', owner_type: 'it' }] } }), /utility/);
    await assert.rejects(run(ctx, 'change_software_type', { records: [{ ref: 'Accounts', type: 'technology' }], to: 'utility' }), /not in this workspace/);

    // An application named as a technology is asked, never guessed.
    await application(runner, space.tenantId, 'Sage', { sequential_id: 'APP-9' });
    await assert.rejects(run(ctx, 'change_software_type', { records: [{ ref: 'Sage' }], to: 'utility' }), /TEC-\d+ - Sage and of APP-9 - Sage/);

    // Handling the flaws of the application's software leaves the technology's to review.
    await done(ctx, await run(ctx, 'change_vulnerability_state', { rows: [{ cve_id: 'CVE-2099-10003', technology: 'APP-1' }], state: 'handled' }));
    const [row] = await runner.query(`SELECT count(*)::int AS n FROM technology_vulnerabilities WHERE tenant_id = $1 AND state = 'to_review'`, [space.tenantId]);
    assert.equal(row.n, 2);
  });
}

async function utilityWrites(harness: Harness) {
  const { run, done, undo } = assistant(harness);
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ids = await seedNames(runner, space);
    const ctx = await person(runner, space, ALL);
    const created = await done(ctx, await run(ctx, 'create_business_record', { entity_type: 'utilities', fields: { name: 'House archiver', editor: 'Us', from_catalog: false } }));
    assert.match(created.target.ref, /^UTI-\d+$/);
    assert.equal(await kindOf(runner, created.target.entity_id), 'utility');
    // One software has one record, whichever of the two types it has; the software of an application is apart.
    await assert.rejects(run(ctx, 'create_business_record', { entity_type: 'technologies', fields: { name: 'House archiver', family: 'other', from_catalog: false } }), /A utility with this name already exists: UTI-\d+/);
    await assert.rejects(run(ctx, 'create_business_record', { entity_type: 'utilities', fields: { name: 'Bad', family: 'database', from_catalog: false } }), /family/i);

    const ref = await refOf(runner, ids.utility, 'UTI');
    const renamed = await done(ctx, await run(ctx, 'update_business_record', { entity_type: 'utilities', ref, fields: { notes: 'On every server', editor: 'Igor Pavlov' } }));
    assert.equal((await runner.query(`SELECT editor FROM technologies WHERE id = $1`, [ids.utility]))[0].editor, 'Igor Pavlov');
    await undo(ctx, renamed);
    assert.equal((await runner.query(`SELECT editor FROM technologies WHERE id = $1`, [ids.utility]))[0].editor, null);

    // The tracking writes of the technologies take it, by its reference.
    await done(ctx, await run(ctx, 'update_technology_versions', { technology: ref, add: [{ label: '24.08' }] }));
    const link = await done(ctx, await run(ctx, 'update_technology_links', { technology: ref, applications: { add: [{ application: 'APP-2', version: '24.08' }] } }));
    assert.equal(link.target.entity_type, 'utilities');
    const declared = () => runner.query(`SELECT v.label FROM application_technologies l JOIN technology_versions v ON v.id = l.technology_version_id WHERE l.application_id = $1 AND l.technology_id = $2`, [ids.archive, ids.utility]);
    assert.deepEqual(await declared(), [{ label: '24.08' }]);
    await undo(ctx, link);
    assert.deepEqual(await declared(), []);

    const removal = await run(ctx, 'delete_record', { entity_type: 'utilities', ref });
    assert.match(text(removal), /Servers it is on/);
    await done(ctx, removal);
    assert.equal(await kindOf(runner, ids.utility), null);
    assert.equal(await kindOf(runner, ids.zipOwn), 'application', 'the software of the same name stays');
  });
}

async function rightsAndTenants(harness: Harness) {
  const { run, approve } = assistant(harness);
  let other = '';
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ids = await seedNames(runner, space);
    const ref = await refOf(runner, ids.utility, 'UTI');

    // Without the module, the family is refused: it does not read as empty.
    const outsider = await person(runner, space, { ai_chat: 'member', applications: 'reader' });
    await assert.rejects(run(outsider, 'query_entities', { entity_type: 'utilities' }));
    // Without the applications, the software is there and its application is not named.
    const infrastructure = await person(runner, space, { ai_chat: 'member', infrastructure: 'member' });
    const rows = (await run(infrastructure, 'query_entities', { entity_type: 'vulnerabilities', filters: { alerts: 'all' } })).items;
    const own = rows.find((row: any) => row.ref === 'CVE-2099-10003');
    assert.equal(own.metadata.software_of, null);
    assert.doesNotMatch(JSON.stringify(rows), /Accounts|APP-1\b/);
    await assert.rejects(run(infrastructure, 'set_application_software', { application: 'APP-1', in_house: true }));
    await assert.rejects(run(infrastructure, 'change_software_type', { records: [{ ref }], to: 'application' }));
    await assert.rejects(run(infrastructure, 'delete_record', { entity_type: 'utilities', ref }));

    // An application becomes something else for its administrator only, at the approval too.
    const admin = await person(runner, space, ALL);
    const redis = await software(runner, space.tenantId, 'Redis', { family: 'database' });
    const member = await person(runner, space, { ...ALL, applications: 'member' });
    await assert.rejects(run(member, 'change_software_type', { records: [{ ref: 'APP-2' }], to: 'technology', family: 'other' }));
    const toApplication = await run(member, 'change_software_type', { records: [{ ref: 'Redis' }], to: 'application' });
    assert.match(text(toApplication), /You will not be able to undo this change/);
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND resource = 'applications' AND role_id = (SELECT role_id FROM users WHERE id = $2)`, [space.tenantId, member.userId]);
    const refused = await approve(member, toApplication).catch((error: Error) => ({ status: 'failed', error }));
    assert.notEqual(refused.status, 'executed');
    assert.equal(await kindOf(runner, redis), 'technology');

    // Another workspace: its utility is not found, by reference or by id.
    other = randomUUID();
    await runner.query(`INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at) VALUES ($1, $2, 'Other', 'active', '{}'::jsonb, '{}'::jsonb, now(), now())`, [other, `other-${other.slice(0, 8)}`]);
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [other]);
    const foreign = await software(runner, other, 'Foreign tool', { kind: 'utility', item_number: 7777 });
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [space.tenantId]);
    for (const reference of ['UTI-7777', foreign, 'Foreign tool']) {
      await assert.rejects(run(admin, 'get_entity_detail', { entity_type: 'utilities', entity_id: reference }), /not found|No utilit/i);
      await assert.rejects(run(admin, 'change_software_type', { records: [{ ref: reference }], to: 'technology' }), /not found|not in this workspace|was found/i);
      await assert.rejects(run(admin, 'set_technology_vulnerability_alerts', { technology: reference, enabled: false }), /not in this workspace/);
    }
    // By its id, a utility of the workspace is written.
    assert.equal((await run(admin, 'set_technology_vulnerability_alerts', { technology: ids.utility, enabled: true, versions: [{ version: '23.01', alerts: false }] })).status, 'pending');
  });
}

async function typeChange(harness: Harness) {
  const { run, approve, done, undo } = assistant(harness);
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ctx = await person(runner, space, ALL);
    const web = await server(runner, space.tenantId, 'srv-web');
    const grafana = await software(runner, space.tenantId, 'Grafana', { family: 'other', description: 'Dashboards' });
    const nginx = await software(runner, space.tenantId, 'nginx', { family: 'web_server' });
    await install(runner, space.tenantId, web, grafana, await version(runner, space.tenantId, grafana, '11.0'));
    const ref = await refOf(runner, grafana, 'TEC');

    // Technology to utility, the list of the two, and back.
    const card = await run(ctx, 'change_software_type', { records: [{ ref }, { ref: 'nginx' }], to: 'utility' });
    assert.match(text(card), /Grafana/);
    assert.match(text(card), /description/, 'what a utility does not show is said');
    await assertCardLanguages(harness, runner, card, /Kept|Lost|Records|Reference"|becomes/);
    const changed = await done(ctx, card);
    assert.deepEqual([await kindOf(runner, grafana), await kindOf(runner, nginx)], ['utility', 'utility']);
    // Its former reference says where it is.
    await assert.rejects(run(ctx, 'get_entity_detail', { entity_type: 'technologies', entity_id: ref }), (error: any) => /UTI-\d+/.test(JSON.stringify([error.message, error.response])));
    await undo(ctx, changed);
    assert.deepEqual([await kindOf(runner, grafana), await kindOf(runner, nginx)], ['technology', 'technology']);

    // To an application: it is created, followed, and the target of the card is the application.
    const promoted = await done(ctx, await run(ctx, 'change_software_type', { records: [{ ref }], to: 'application' }));
    assert.match(promoted.target.ref, /^APP-/);
    assert.equal(promoted.target.entity_type, 'applications');
    assert.equal(await kindOf(runner, grafana), 'application');
    const audited = await runner.query(`SELECT DISTINCT source FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND source = 'ai_chat'`, [space.tenantId, grafana]);
    assert.equal(audited.length, 1);

    // And from it: the application goes, and that is said and not undone.
    const demotion = await run(ctx, 'change_software_type', { records: [{ ref: promoted.target.ref }], to: 'utility' });
    assert.match(text(demotion), /The application is deleted: this change cannot be undone/);
    const demoted = await done(ctx, demotion);
    assert.equal(await kindOf(runner, grafana), 'utility');
    await assert.rejects(run(ctx, 'undo_preview', { preview_id: demoted.preview_id }), /cannot be undone/);

    // A refusal is said before, and what the card said must still be true at the approval.
    const mail = await application(runner, space.tenantId, 'Mail', { sequential_id: 'APP-40' });
    const pending = await run(ctx, 'change_software_type', { records: [{ ref: 'nginx' }], to: 'application' });
    await track(runner, space.tenantId, mail, nginx);
    const stale = await approve(ctx, pending);
    assert.equal(stale.status, 'failed');
    assert.equal(await kindOf(runner, nginx), 'technology');
    await assert.rejects(run(ctx, 'change_software_type', { records: [{ ref: 'nginx' }], to: 'application' }), /1 application declares it: remove this link first/);
    // An application without a family asks for one instead of choosing it.
    await assert.rejects(run(ctx, 'change_software_type', { records: [{ ref: 'APP-40' }], to: 'technology' }), /needs a family/);
  });
}

async function applicationSoftware(harness: Harness) {
  const { run, approve, done, undo } = assistant(harness);
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ctx = await person(runner, space, ALL);
    const web = await server(runner, space.tenantId, 'srv-web');
    const accounts = await application(runner, space.tenantId, 'Accounts', { sequential_id: 'APP-1' });
    await deploy(runner, space.tenantId, accounts, 'prod', [web]);
    const read = async () => (await run(ctx, 'get_entity_detail', { entity_type: 'applications', entity_id: 'APP-1' })).data;

    const inHouse = await done(ctx, await run(ctx, 'set_application_software', { application: 'APP-1', in_house: true }));
    assert.equal((await read()).software_state, 'in_house');
    await undo(ctx, inHouse);
    assert.equal((await read()).software_state, 'none');

    // A name nothing publishes is refused, then followed when the person agrees.
    await assert.rejects(run(ctx, 'set_application_software', { application: 'APP-1', software: 'House ledger 4000' }), /as_typed/);
    const followed = await done(ctx, await run(ctx, 'set_application_software', {
      application: 'APP-1', software: 'House ledger 4000', as_typed: true, versions: [{ server: 'srv-web', version: '6.5.2' }],
    }));
    let data = await read();
    assert.equal(data.software_state, 'tracked');
    assert.equal(data.software.versions[0].server.name, 'srv-web');
    assert.match(JSON.stringify(data.software.versions[0]), /6\.5\.2/);
    await assert.rejects(run(ctx, 'set_application_software', { application: 'APP-1', versions: [{ server: 'srv-other', version: '1' }] }), /not a deployment server/);

    const updated = await done(ctx, await run(ctx, 'set_application_software', { application: 'APP-1', alerts: false, versions: [{ server: 'srv-web', version: '7.0' }] }));
    data = await read();
    assert.equal(data.software.vulnerability_alerts, false);
    assert.equal(data.software.versions.length, 1);
    await undo(ctx, updated);
    data = await read();
    assert.equal(data.software.vulnerability_alerts, true);
    assert.match(JSON.stringify(data.software.versions), /6\.5\.2/);

    // The state moved since the card: nothing is written.
    const pending = await run(ctx, 'set_application_software', { application: 'APP-1', software: null });
    assert.match(text(pending), /cannot be undone/);
    await assertCardLanguages(harness, runner, pending, /Tracked software|undone|Removed|version of/);
    await runner.query(`UPDATE technologies SET vulnerability_alerts = false WHERE tenant_id = $1 AND kind = 'application'`, [space.tenantId]);
    assert.equal((await approve(ctx, pending)).status, 'failed');
    assert.equal((await read()).software_state, 'tracked');

    // Leaving a software removes its versions: no undo is offered.
    const left = await done(ctx, await run(ctx, 'set_application_software', { application: 'APP-1', software: null }));
    assert.equal((await read()).software_state, 'none');
    await assert.rejects(run(ctx, 'undo_preview', { preview_id: left.preview_id }), /cannot be undone/);
    await assert.rejects(run(ctx, 'undo_preview', { preview_id: followed.preview_id }));
  });
}

/** Two applications that are one software: each named on its own server, one record once they change type together. */
async function oneSoftwareForTwo(harness: Harness) {
  const { run, done } = assistant(harness);
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ctx = await person(runner, space, ALL);
    const wordpress = await software(runner, space.tenantId, 'WordPress', { kind: 'application' });
    const place = async (name: string, reference: string, on: string, label: string, cve: string) => {
      const app = await application(runner, space.tenantId, name, { sequential_id: reference });
      const asset = await server(runner, space.tenantId, on);
      const installed = await version(runner, space.tenantId, wordpress, label);
      await deploy(runner, space.tenantId, app, 'prod', [asset]);
      await install(runner, space.tenantId, asset, wordpress, installed);
      await track(runner, space.tenantId, app, wordpress);
      await vulnerability(runner, space.tenantId, wordpress, installed, cve);
    };
    await place('Public site', 'APP-51', 'srv-web-1', '6.5', 'CVE-2099-10011');
    await place('Intranet', 'APP-52', 'srv-web-2', '6.4', 'CVE-2099-10012');
    const { items } = await run(ctx, 'query_entities', { entity_type: 'vulnerabilities' });
    const named = new Map(items.map((item: any) => [JSON.stringify(item).match(/CVE-2099-\d+/)![0], JSON.stringify(item)]));
    assert.match(named.get('CVE-2099-10011') as string, /APP-51/);
    assert.doesNotMatch(named.get('CVE-2099-10011') as string, /APP-52/, 'the other application has it in another version');

    const card = await run(ctx, 'change_software_type', { records: [{ ref: 'APP-51' }, { ref: 'APP-52' }], to: 'utility' });
    assert.match(text(card), /Public site, Intranet are the same software and become one record: UTI-\d+/);
    assert.match(text(card), /Public site becomes WordPress, Intranet becomes WordPress/);
    assert.match(text(card), /2 versions, 2 servers/, 'what stays on the record is counted once');
    await assertCardLanguages(harness, runner, card, /same software|becomes|One record/);
    await done(ctx, card);
    assert.equal(await kindOf(runner, wordpress), 'utility');
    assert.equal(Number((await runner.query(`SELECT count(*) AS n FROM technologies WHERE tenant_id = $1`, [space.tenantId]))[0].n), 1);
  });
}

/** A technology of the name of an application: the card names the application it joins, which gets what is known of it. */
async function joinsAnApplication(harness: Harness) {
  const { run, done } = assistant(harness);
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ctx = await person(runner, space, ALL);
    const veeam = await software(runner, space.tenantId, 'Veeam');
    const installed = await version(runner, space.tenantId, veeam, '12.1');
    await install(runner, space.tenantId, await server(runner, space.tenantId, 'srv-bck-1'), veeam, installed);
    await vulnerability(runner, space.tenantId, veeam, installed, 'CVE-2099-10021');
    const app = await application(runner, space.tenantId, 'Veeam', { sequential_id: 'APP-61' });
    const card = await run(ctx, 'change_software_type', { records: [{ ref: 'Veeam', type: 'technology' }], to: 'application' });
    assert.match(text(card), /APP-61 - Veeam, which has this name and keeps its own fields/);
    assert.match(text(card), /The application is already there: this change cannot be undone/);
    await assertCardLanguages(harness, runner, card, /which has this name|already there|Joins/);
    await done(ctx, card);
    assert.equal(await kindOf(runner, veeam), 'application');
    const { items } = await run(ctx, 'query_entities', { entity_type: 'vulnerabilities' });
    assert.match(JSON.stringify(items), /APP-61/);
    assert.equal(Number((await runner.query(`SELECT count(*) AS n FROM application_technologies WHERE tenant_id = $1 AND application_id = $2`, [space.tenantId, app]))[0].n), 1);
  });
}

/** The application follows the product already, under another name: Kad reads the duplicate, and the card says the merge. */
async function mergesTheDuplicate(harness: Harness) {
  const { run, done } = assistant(harness);
  await harness.inSpace(async (runner, space) => {
    await openAi(runner, space);
    const ctx = await person(runner, space, ALL);
    const first = await server(runner, space.tenantId, 'srv-mon-1');
    const app = await application(runner, space.tenantId, 'Watch', { sequential_id: 'APP-26' });
    const own = await software(runner, space.tenantId, 'PRTG', { kind: 'application', catalog_key: 'prtg' });
    await track(runner, space.tenantId, app, own);
    await deploy(runner, space.tenantId, app, 'prod', [first]);
    await install(runner, space.tenantId, first, own, await version(runner, space.tenantId, own, '24.1'));
    const twin = await software(runner, space.tenantId, 'PRTG Network Monitor', { item_number: 43, catalog_key: 'prtg' });
    await install(runner, space.tenantId, await server(runner, space.tenantId, 'srv-mon-2'), twin, await version(runner, space.tenantId, twin, '25.2'));

    const read = async (who: any) => run(who, 'get_entity_detail', { entity_type: 'applications', entity_id: 'APP-26' });
    assert.deepEqual((await read(ctx)).data.software.same_product, { type: 'technology', reference: 'TEC-43', name: 'PRTG Network Monitor', servers: 1 });
    // Who does not read the infrastructure is told it is not read, never that there is none.
    const apart = await read(await person(runner, space, { ai_chat: 'member', applications: 'admin' }));
    assert.equal(apart.data.software.same_product, null);
    assert.ok(apart.fields_withheld.some(({ field }: any) => field === 'software.same_product'));

    const card = await run(ctx, 'change_software_type', { records: [{ ref: 'TEC-43' }], to: 'application', application: 'APP-26' });
    assert.match(text(card), /APP-26 - Watch, which already tracks this software and keeps its own fields/);
    assert.match(text(card), /1 version, 1 server/);
    assert.match(text(card), /this change cannot be undone/);
    await assertCardLanguages(harness, runner, card, /already tracks|already there|Joins|Added/);
    await done(ctx, card);
    assert.equal((await runner.query(`SELECT 1 FROM technologies WHERE tenant_id = $1`, [space.tenantId])).length, 1);
    const { data } = await read(ctx);
    assert.deepEqual([data.software.same_product, data.software.versions.length], [null, 2]);
  });
}

void runOn('ai-software-kinds.integration.spec', [
  ['a technology, a utility and a tracked software of one name are told apart', sameNamesAreToldApart],
  ['a utility is created, changed, tracked, linked and deleted', utilityWrites],
  ['the rights and the workspace hold', rightsAndTenants],
  ['the type of a software changes as the card said', typeChange],
  ['the software of an application', applicationSoftware],
  ['one software for two applications', oneSoftwareForTwo],
  ['a technology joins the application of its name', joinsAnApplication],
  ['a technology is merged into the application that is the same product', mergesTheDuplicate],
]);
