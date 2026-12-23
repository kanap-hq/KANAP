// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { seedConnection, seedConnectionLink } from '../../interfaces/__tests__/interface-seed-helpers';
import { context, createHarness, mixedSeries, one, seedGraph, seedModel, STALE, three, TOOL, type Harness, type Seed } from './ai-interface-series.fixtures';

// Kad creates new interfaces in series from a model interface (`create_interface_series`), as the "Create in series"
// window does, under the person's approval.
//
// - Three new interfaces end to end: the card (English in full, French in full, German and Spanish), the approval, the
//   database compared with the card (interfaces, legs, instances, bindings, history), the references in the summary.
// - The deployment of each repeated instance: the only one in its environment is taken; none or several refuse the card
//   naming the new interface, the instance and the candidates; a deployment named, in another environment, by a company,
//   or an instance left out, is accepted; companies named with the right on companies only.
// - Refusals and bounds; a second approval of the card answers the first result; the key of a card with another series.
// - Every change between the card and its approval refuses without writing: the model changed, an instance of the model
//   added, an application renamed, a name taken, a deployment deleted.
// - Fifty new interfaces: the card names twenty and counts the rest; the tool's own statements do not grow with the rows.
// - Profiles and


async function ensureConversation(ctx: any) {
  await ctx.manager.query(`INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'Series', 'custom', 'm', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
}

async function card(harness: Harness, ctx: any, input: Record<string, unknown>) {
  await ensureConversation(ctx);
  const preview = await harness.tools.execute(ctx, TOOL, input) as any;
  assert.equal(preview.status, 'pending');
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(JSON.stringify(preview.changes) + preview.summary), 'no raw id on the card');
  return preview;
}

async function rejects(fn: () => Promise<unknown>, pattern: RegExp | string) {
  let thrown: any = null;
  try { await fn(); } catch (error) { thrown = error; }
  assert.ok(thrown, 'expected a refusal');
  if (typeof pattern === 'string') assert.equal(thrown.message, pattern);
  else assert.match(thrown.message, pattern);
  return thrown.message as string;
}

async function withSeed(harness: Harness, test: (runner: QueryRunner, seed: Seed) => Promise<void>, rows = 0) {
  const runner = harness.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await test(runner, await seedGraph(runner, rows));
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

const textOf = (preview: any) => preview.changes.interface_series.to as string;
const storedPreview = async (runner: QueryRunner, seed: Seed, id: string) =>
  runner.manager.getRepository(require('../ai-mutation-preview.entity').AiMutationPreview).findOneByOrFail({ tenant_id: seed.tenantId, id });
/** What a series writes and the history the assistant wrote. */
const counts = async (runner: QueryRunner, seed: Seed) => (await runner.query(
  `SELECT (SELECT count(*)::int FROM interfaces WHERE tenant_id = $1) AS interfaces, (SELECT count(*)::int FROM interface_instances WHERE tenant_id = $1) AS instances,
          (SELECT count(*)::int FROM interface_bindings WHERE tenant_id = $1) AS bindings,
          (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1 AND (source = 'ai_chat' OR table_name = 'interface_series')) AS audited`, [seed.tenantId]))[0];
const label = (seed: Seed, key: string) => `${seed.refs[key]} - ${seed.apps[key]}`;
const esc = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Three new interfaces end to end: the card, the approval, the database, a second approval, the key of another card. */
async function testSeries(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    const preview = await card(harness, ctx, three(seed));
    assert.equal(preview.summary, `Create 3 interfaces from ${seed.model.ref}.`);
    const row = (key: string, name: string, code = '') => `- "${name}"${code} · ${label(seed, key)}: 2 instances, 4 legs, 4 left to complete`;
    assert.equal(textOf(preview), `Model: ${seed.model.label}.\nNew targets of: ${label(seed, 'erp')}.\n\nInterfaces created: 3\n${row('crm', 'CRM link')}\n`
      + `${row('shop', 'Shop link', ` (code SHOP-${seed.t})`)}\n${row('store', 'Store link')}\n\nLifecycle of the new interfaces: Proposed.\n\n`
      + 'Not copied: addresses, transformation, mapping, network links, dependencies.\n\n'
      + 'Nothing is shared: each new interface gets its own copy of the Extract leg of the model.\n\nApproving confirms the changes above.\n\nKad cannot undo this change.');
    const stored = await storedPreview(runner, seed, preview.preview_id);
    const fr = harness.operation.presentPreview(stored, 'fr');
    assert.equal(fr.changes.interface_series.to, `Modèle : ${seed.model.label}.\nNouvelles cibles de : ${label(seed, 'erp')}.\n\nInterfaces créées : 3\n`
      + `- « CRM link » · ${label(seed, 'crm')} : 2 instances, 4 tronçons, 4 à compléter\n- « Shop link » (code SHOP-${seed.t}) · ${label(seed, 'shop')} : 2 instances, 4 tronçons, 4 à compléter\n`
      + `- « Store link » · ${label(seed, 'store')} : 2 instances, 4 tronçons, 4 à compléter\n\nCycle de vie des nouvelles interfaces : Proposé.\n\n`
      + 'Non copié : adresses, transformation, mappage, liens réseau, dépendances.\n\n'
      + "Rien n'est partagé : chaque nouvelle interface reçoit sa propre copie du tronçon Extraction du modèle.\n\n"
      + "L'approbation confirme les changements ci-dessus.\n\nKad ne peut pas annuler cette modification.");
    assert.match(fr.summary, new RegExp(`^Création de 3 interfaces depuis ${seed.model.ref}\\.`));
    assert.match(harness.operation.presentPreview(stored, 'de').changes.interface_series.to,
      new RegExp(`^Modell: .+\\.\\nNeue Ziele von: .+\\.\\n\\nAngelegte Schnittstellen: 3\\n- „CRM link“ · .+: 2 Instanzen, 4 Abschnitte, 4 zu ergänzen\\n[^]+Lebenszyklus der neuen Schnittstellen: Vorgeschlagen\\.`));
    assert.match(harness.operation.presentPreview(stored, 'es').changes.interface_series.to,
      /^Modelo: .+\.\nNuevos destinos de: .+\.\n\nInterfaces creadas: 3\n- «CRM link» · .+: 2 instancias, 4 tramos, 4 por completar\n[^]+Ciclo de vida de las nuevas interfaces: Propuesto\.[^]+tramo Extracción del modelo\./);

    const before = await counts(runner, seed);
    const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(done.status, 'executed', done.error_message);
    const created: Array<{ ref: string; name: string; route: string; lifecycle: string; source: string; target: string; code: string | null; middleware: string[]; legs: unknown }> = await runner.query(
      `SELECT i.interface_reference AS ref, i.name, i.integration_route_type AS route, i.lifecycle, i.source_application_id::text AS source, i.target_application_id::text AS target,
              i.interface_id AS code,
              ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id) AS middleware,
              (SELECT json_agg(json_build_array(l.leg_type, l.trigger_type, l.integration_pattern, l.data_format) ORDER BY l.order_index) FROM interface_legs l
                WHERE l.tenant_id = i.tenant_id AND l.interface_id = i.id) AS legs
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id <> $2 ORDER BY i.name`, [seed.tenantId, seed.model.id]);
    assert.equal(done.summary, `3 interfaces created from ${seed.model.ref}: ${created.map((item) => `${item.ref} - ${item.name}`).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', ')}.`);
    assert.deepEqual(created.map(({ ref: _ref, legs, ...rest }) => [rest, (legs as any[]).map((leg) => leg[0])]), ['crm', 'shop', 'store'].map((key) => [{
      name: `${key === 'crm' ? 'CRM' : key === 'shop' ? 'Shop' : 'Store'} link`, route: 'via_middleware', lifecycle: 'proposed', source: seed.appIds.erp, target: seed.appIds[key],
      code: key === 'shop' ? `SHOP-${seed.t}` : null, middleware: [seed.appIds.hub],
    }, ['extract', 'transform', 'load']]));
    // The kept leg copies the model's values.
    assert.deepEqual((created[0].legs as any[])[0], ['extract', 'scheduled', 'etl_batch', 'xml']);
    const flows = await runner.query(
      `SELECT i.name AS intf, p.environment, p.name, l.leg_type AS leg, b.source_instance_id::text AS source, b.target_instance_id::text AS target
         FROM interface_bindings b JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
         JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
        WHERE b.tenant_id = $1 AND b.interface_id <> $2 ORDER BY i.name, p.environment, l.order_index`, [seed.tenantId, seed.model.id]);
    const d = seed.deployments;
    assert.deepEqual(flows, ['crm', 'shop', 'store'].flatMap((key) => ['prod', 'qa'].flatMap((environment) => ['extract', 'load'].map((leg) => ({
      intf: `${key === 'crm' ? 'CRM' : key === 'shop' ? 'Shop' : 'Store'} link`, environment, name: environment === 'qa' ? 'North' : null, leg,
      source: leg === 'extract' ? d[`erp:${environment}`] : d[`hub:${environment}`], target: leg === 'extract' ? d[`hub:${environment}`] : d[`${key}:${environment}`],
    })))));
    const after = await counts(runner, seed);
    assert.deepEqual([after.interfaces - before.interfaces, after.instances - before.instances, after.bindings - before.bindings], [3, 6, 12]);
    const [series] = await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_series' AND record_id = $2`, [seed.tenantId, preview.preview_id]);
    assert.equal(series.n, 1, 'the series is kept under the card as its key');
    const sources = await runner.query(`SELECT DISTINCT table_name FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat' AND source_ref = $2 ORDER BY 1`, [seed.tenantId, preview.preview_id]);
    assert.ok(['interfaces', 'interface_instances', 'interface_bindings'].every((table) => sources.some((row: any) => row.table_name === table)), JSON.stringify(sources));

    // A second approval of the card: the first result, nothing written again.
    const replay = await harness.previews.executePreview(ctx, preview.preview_id);
    assert.deepEqual([replay.status, replay.summary], ['executed', done.summary]);
    const executed = await storedPreview(runner, seed, preview.preview_id);
    const refs = executed.current_values.created;
    await harness.operation.executePreview(ctx, executed);
    assert.deepEqual([executed.current_values.created, await counts(runner, seed)], [refs, after], 'the same series, written once');
    // The key of that card with another series: refused, nothing written.
    const other = await card(harness, ctx, { ...three(seed), interfaces: [{ application: seed.apps.lab, name: 'Lab link', instances: [{ environment: 'prod', deployment: 'A' },
      { environment: 'qa', leave_out: true }] }] });
    const replayed = Object.assign(await storedPreview(runner, seed, other.preview_id), { id: preview.preview_id });
    await rejects(() => harness.operation.executePreview(ctx, replayed), STALE);
    assert.deepEqual(await counts(runner, seed), after);
  });
}

/** The deployment of each repeated instance: the only one taken, none or several refused with the candidates, a choice accepted. */
async function testDeployments(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const member = context(seed, runner, seed.users.member);
    const bare = context(seed, runner, seed.users.bare);
    const lab = (instances?: object[]) => ({ interface: seed.model.ref, side: 'targets', interfaces: [{ application: seed.apps.lab, name: 'Lab link', ...(instances ? { instances } : {}) }] });
    const where = esc(`"Lab link" (${label(seed, 'lab')}), instance`);
    const labRe = esc(label(seed, 'lab'));
    for (const ctx of [member, bare]) await ensureConversation(ctx);
    const said = await rejects(() => harness.tools.execute(member, TOOL, lab()), new RegExp(`^Nothing was prepared\\. ${where} Prod: 2 deployments of ${labRe} in prod: `
      + `.*A.*Acme.*; .*B.*Beta.*\\. Ask the person which one, then name it \\(deployment\\) or by a company it serves \\(company\\)\\. ${where} QA "North": no deployment of `
      + `${labRe} in qa; its deployments: .+\\. Name one \\(deployment, deployment_environment\\), or leave the instance out \\(leave_out\\)\\.$`));
    const unnamed = await rejects(() => harness.tools.execute(bare, TOOL, lab()), /Ask the person which one, then name it \(deployment\)\. /);
    assert.ok(said.includes(`Acme ${seed.t}`) && !unnamed.includes('Acme') && !unnamed.includes('Beta'), 'companies named with the right on companies only');
    await rejects(() => harness.tools.execute(bare, TOOL, lab([{ environment: 'prod', company: `Acme ${seed.t}` }])), /right on companies/);
    await rejects(() => harness.tools.execute(member, TOOL, lab([{ environment: 'dev', deployment: 'A' }])),
      new RegExp(`^Nothing was prepared\\. "Lab link" \\(${labRe}\\): the model in dev has no instance\\. `));
    // Named, in another environment, by a company, or left out.
    const gap = await card(harness, member, lab([{ environment: 'prod', deployment: 'A' }, { environment: 'qa', instance_name: 'north', deployment: 'B', deployment_environment: 'prod' }]));
    assert.match(textOf(gap), new RegExp(`- "Lab link" · ${labRe}: 2 instances, 4 legs, 1 environment gap, 4 left to complete\\n`));
    const company = await card(harness, member, lab([{ environment: 'prod', company: `Beta ${seed.t}` }, { environment: 'qa', leave_out: true }]));
    assert.match(textOf(company), /: 1 instance, 2 legs, 3 left to complete\n/);
    const stored = await storedPreview(runner, seed, company.preview_id);
    assert.deepEqual(stored.mutation_input.command.rows[0].instances[0].bindings[1], { leg_type: 'load', source_instance_id: seed.deployments['hub:prod'], target_instance_id: seed.deployments['lab:prod:B'] });
    // The only deployment of the environment taken (CRM, in Prod and in QA), shown by the bindings of the command.
    const taken = await storedPreview(runner, seed, (await card(harness, bare, { ...three(seed), interfaces: [three(seed).interfaces[0]] })).preview_id);
    assert.deepEqual(taken.mutation_input.command.rows[0].instances.map((item: any) => [item.environment, item.bindings[1].target_instance_id]),
      [['prod', seed.deployments['crm:prod']], ['qa', seed.deployments['crm:qa']]]);
    // A model instance that is not repeated: its kept binding has no relay through two middleware applications, and it is said.
    await runner.query('UPDATE applications SET etl_enabled = true WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.appIds.store]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.model.id, seed.appIds.store]);
    await runner.query(`DELETE FROM interface_bindings b USING interface_legs l WHERE b.tenant_id = $1 AND b.interface_id = $2 AND l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.leg_type = 'load'
      AND b.environment = 'qa'`, [seed.tenantId, seed.model.id]);
    const partial = await card(harness, member, { ...three(seed), interfaces: [{ application: seed.apps.crm, name: 'CRM link' }] });
    assert.match(textOf(partial), /: 1 instance, 2 legs, .+\n\n[^]+Instances of the model not repeated \(their kept leg lacks a deployment or its middleware\): QA "North"\.\n\n/);
  });
}

/** Two unnamed production instances, each with a different leg. A choice can name one by its title, in any language. */
async function testUnnamed(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const member = context(seed, runner, seed.users.member);
    await ensureConversation(member);
    const id = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      VALUES ($1, $2, 'prod', 'active') RETURNING id`, [seed.tenantId, seed.model.id]);
    await runner.query(`UPDATE interface_bindings b SET interface_instance_id = $3 FROM interface_legs l
      WHERE b.tenant_id = $1 AND b.interface_id = $2 AND b.environment = 'prod'
        AND l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.leg_type = 'load'`, [seed.tenantId, seed.model.id, id]);
    const [first] = await runner.query(`SELECT id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2
      AND environment = 'prod' ORDER BY id`, [seed.tenantId, seed.model.id]);
    const rank = first.id === id ? 2 : 1;
    const input = (instance_name?: string) => ({ ...three(seed), interfaces: [{ ...three(seed).interfaces[0],
      instances: [{ environment: 'prod', instance_name, leave_out: true }] }] });
    await rejects(() => harness.tools.execute(member, TOOL, input()), /No name 1.*No name 2/);
    for (const title of ['No name', 'Sans nom', 'Ohne Namen', 'Sin nombre']) {
      const shown = await card(harness, member, input(`${title} ${rank}`));
      const saved = await storedPreview(runner, seed, shown.preview_id);
      assert.deepEqual(saved.mutation_input.command.rows[0].instances.map((row: any) => row.environment), ['qa']);
    }
    // Give the second production its own extract. Only the instance kept by the person is promoted.
    const extra = await one(runner, "INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Second') RETURNING id",
      [seed.tenantId, seed.appIds.erp]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
      SELECT tenant_id, interface_id, $3, id, 'prod', $4, $5, 'active' FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`,
    [seed.tenantId, seed.model.id, id, extra, seed.deployments['hub:prod']]);
    const cards = [];
    for (const keep of [1, 2]) {
      const shown = await card(harness, member, { ...input(`No name ${3 - keep}`), share_leg: true });
      const stored = await storedPreview(runner, seed, shown.preview_id);
      cards.push(textOf(shown));
      for (const [language, phrase] of [['en', 'No name'], ['fr', 'Sans nom'], ['de', 'Ohne Namen'], ['es', 'Sin nombre']]) {
        const view = harness.operation.presentPreview(stored, language);
        const line = textOf(view).split('\n').find((line) => line.startsWith('- '))!;
        assert.ok(line.includes(`Prod (${phrase} ${keep})`) && !line.includes(`${phrase} ${3 - keep}`), line);
        assert.ok(view.summary.includes(`Prod (${phrase} ${keep})`), view.summary);
      }
      const promoted = shown.summary.split('Shared configurations created with the values of the model’s instances: 2')[1].split('Network links')[0];
      assert.ok(promoted.includes(`Prod (No name ${keep})`) && !promoted.includes(`No name ${3 - keep}`), shown.summary);
    }
    assert.notEqual(cards[0], cards[1]);

  });
}

/** Refusals at the card: names, applications, the bounds, a business code taken (a blocker of the command, named by its interface). */
async function testRefusals(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    await ensureConversation(ctx);
    const execute = (input: Record<string, unknown>) => harness.tools.execute(ctx, TOOL, input);
    const base = three(seed);
    const rows = (...interfaces: object[]) => ({ ...base, interfaces });
    await rejects(() => execute(rows({ application: seed.apps.wh, name: 'Back' })), `${label(seed, 'wh')} is already an end of the model interface: choose other applications; nothing was prepared.`);
    await rejects(() => execute(rows({ application: seed.apps.crm, name: 'One' }, { application: seed.refs.crm, name: 'Two' })),
      `${label(seed, 'crm')} is named twice: one new interface per application; nothing was prepared.`);
    await rejects(() => execute(rows({ application: seed.apps.crm, name: 'Same' }, { application: seed.apps.shop, name: 'same' })),
      'Two new interfaces are named "same": give each its own name; nothing was prepared.');
    await rejects(() => execute(rows({ application: seed.apps.crm, name: seed.model.label.split(' - ')[1] })),
      `These names are already taken: ${seed.model.label}. Give the new interfaces other names; nothing was prepared.`);
    await rejects(() => execute(rows({ application: `Nobody ${seed.t}`, name: 'X' })), `No applications found matching "Nobody ${seed.t}".`);
    await runner.query('INSERT INTO applications (tenant_id, name) VALUES ($1, $2)', [seed.tenantId, seed.refs.store]);
    const ambiguous = await rejects(() => execute(rows({ application: seed.refs.store, name: 'X' })), /^Multiple applications matched/);
    assert.ok(ambiguous.includes(label(seed, 'store')) && ambiguous.includes(` - ${seed.refs.store}`));
    const tooLarge = 'This series cannot be made: A series takes 50 interfaces, 10 instances per interface and 100 instances in all, at most. Nothing was prepared.';
    await rejects(() => execute(rows(...Array.from({ length: 51 }, (_, k) => ({ application: seed.apps.crm, name: `N${k}` })))), tooLarge);
    // A business code another interface holds: the command's blocker, said for its new interface.
    await runner.query('UPDATE interfaces SET interface_id = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.model.id, `SHOP-${seed.t}`]);
    await rejects(() => execute(base), `This change cannot be made. "Shop link" (${label(seed, 'shop')}): Its business code is already used by another interface: give another code, or none. `
      + 'Nothing was prepared.');
    assert.equal(require('../ai-write-texts').interfaceChangeRefusalText('fr', { kind: 'series_code_taken', subject: '« Shop link » (APP-5 - Shop)' }),
      "L'interface ne permet plus cette modification : rien n'a été modifié. « Shop link » (APP-5 - Shop) : Son code métier est déjà employé par une autre interface : donnez un autre code, ou aucun.");
  });
}

/** Every change between the card and its approval refuses, nothing written; each case in its own savepoint. */
async function testDrift(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    const input = { ...three(seed), interfaces: [{ application: seed.refs.crm, name: 'CRM link' }] };
    const cases: Array<[string, () => Promise<unknown>, string?]> = [
      ['the model changed', () => runner.query(`UPDATE interfaces SET business_purpose = 'Other', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.model.id])],
      ['the model renamed', () => runner.query("UPDATE interfaces SET name = 'Other' WHERE tenant_id = $1 AND id = $2", [seed.tenantId, seed.model.id])],
      ['an instance of the model removed', async () => {
        await runner.query("DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND environment = 'qa'", [seed.tenantId, seed.model.id]);
        await runner.query("DELETE FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 AND environment = 'qa'", [seed.tenantId, seed.model.id]);
      }],
      ['an instance of the model added', async () => {
        const [legs] = await runner.query(`SELECT max(id::text) FILTER (WHERE leg_type = 'extract') AS extract FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2`, [seed.tenantId, seed.model.id]);
        const instance = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'test', 'active') RETURNING id`, [seed.tenantId, seed.model.id]);
        await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
          VALUES ($1, $2, $3, $4, 'test', $5, $6, 'active')`, [seed.tenantId, seed.model.id, instance, legs.extract, seed.deployments['erp:test'], seed.deployments['hub:test']]);
      }],
      ['an application renamed', () => runner.query('UPDATE applications SET name = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.appIds.crm, `CRM renamed ${seed.t}`])],
      ['the name taken', () => runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
        VALUES ($1, 'crm LINK', 'Stock', $2, $3, 'transactional', 'direct', 'active')`, [seed.tenantId, seed.appIds.erp, seed.appIds.store])],
      ['a deployment deleted', () => runner.query('DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.deployments['crm:qa']]),
        `The interface no longer allows this change, so nothing was changed. "CRM link" (${label(seed, 'crm')}): A deployment of these legs no longer exists.`],
    ];
    for (const [name, change, error = STALE] of cases) {
      await runner.query('SAVEPOINT drift');
      const preview = await card(harness, ctx, input);
      await change();
      const before = await counts(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.deepEqual([failed.status, failed.error_message], ['failed', error], name);
      assert.deepEqual(await counts(runner, seed), before, `${name}: nothing written nor audited`);
      await runner.query('ROLLBACK TO SAVEPOINT drift');
    }
  });
}

/** Profiles: a reader and a restricted Business Contributor are refused, the right lost before the approval. */
async function testRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    for (const [user, refusal] of [[seed.users.reader, /^You need the right to /], [seed.users.contributor, 'You do not have the rights for this action.']] as const) {
      const ctx = context(seed, runner, user);
      await ensureConversation(ctx);
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'not offered');
      const message = await rejects(() => harness.previews.createPreview(ctx, TOOL, three(seed)), refusal);
      assert.ok(!message.includes(seed.apps.crm) && !message.includes('Movements'), message);
    }
    const bare = context(seed, runner, seed.users.bare);
    assert.ok((await harness.tools.listAvailableTools(bare)).some((tool: any) => tool.name === TOOL), 'offered to an applications member');
    const prepared = await card(harness, bare, three(seed));
    const kept = await counts(runner, seed);
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.bare]);
    await rejects(() => harness.previews.executePreview(bare, prepared.preview_id), /^You need the right to /);
    const history = () => harness.previews.listConversationPreviews(bare, bare.conversationId);
    assert.equal((await history())[0].target.ref, prepared.target.ref, 'a reader still sees the card');
    await runner.query("DELETE FROM role_permissions WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'", [seed.tenantId, seed.roles.bare]);
    const [hidden] = await history();
    assert.deepEqual(hidden.changes, {});
    assert.equal(hidden.target.ref, null);
    assert.deepEqual(hidden.actions, []);
    assert.deepEqual(await counts(runner, seed), kept, 'nothing written');
  });
}

/**
 * Fifty new interfaces: the card names twenty and counts the rest. The tool's own statements of a card (every statement of
 * its preparation except those of the server's series preview, which composes each row by itself) are the same for three
 * and for fifty rows. A hundred and two instances in all are refused.
 */
async function testFiftyRows(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    await ensureConversation(ctx);
    const rowApps: Array<{ id: string; ref: string; name: string }> = await runner.query(
      `SELECT id, sequential_id AS ref, name FROM applications WHERE tenant_id = $1 AND name LIKE 'Row %' ORDER BY name`, [seed.tenantId]);
    // Give each application a distinct company to exercise the batched lookup as well.
    await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city)
      SELECT tenant_id, name, 'FR', 'Paris' FROM applications WHERE tenant_id = $1 AND name LIKE 'Row %'`, [seed.tenantId]);
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id)
      SELECT a.tenant_id, a.id, c.id FROM applications a JOIN companies c ON c.tenant_id = a.tenant_id AND c.name = a.name
       WHERE a.tenant_id = $1 AND a.name LIKE 'Row %'`, [seed.tenantId]);
    const input = (count: number) => ({ ...three(seed), interfaces: rowApps.slice(0, count).map((app, k) => ({
      application: app.ref, name: `Series ${k + 1}`, instances: [{ environment: 'prod', company: app.name, ...(k === 20 ? { deployment_environment: 'qa' } : {}) }],
    })) });
    const tool = async (count: number) => {
      const query = runner.query.bind(runner);
      const preview = harness.changes.preview;
      let statements = 0;
      let paused = false;
      (runner as any).query = (...args: any[]) => { if (!paused) statements += 1; return (query as any)(...args); };
      harness.changes.preview = async (...args: any[]) => { paused = true; try { return await preview.apply(harness.changes, args); } finally { paused = false; } };
      try {
        await harness.operation.prepareCreatePreview(ctx, input(count));
      } finally {
        (runner as any).query = query;
        harness.changes.preview = preview;
      }
      return statements;
    };
    assert.equal(await tool(50), await tool(3), 'the tool\'s statements do not grow with the rows');
    const fifty = await card(harness, ctx, input(50));
    assert.match(textOf(fifty), /\n\nInterfaces created: 50\n(?:- "Series \d+" · APP-\d+ - Row \d+ \w+: 2 instances, 4 legs, 4 left to complete\n){20}- and 30 more: 60 instances, 120 legs, 1 environment gap, 120 left to complete\n\n/);
    const snapshot = await storedPreview(runner, seed, fifty.preview_id);
    for (const [language, phrase] of [['fr', "1 écart d'environnement"], ['de', '1 Umgebungsabweichung'], ['es', '1 diferencia de entorno']]) {
      assert.ok(textOf(harness.operation.presentPreview(snapshot, language)).includes(phrase), language);
    }
    assert.ok(textOf(fifty).length < 3000, `a card of bounded size: ${textOf(fifty).length}`);
    const mixed = await mixedSeries(runner, seed);
    const hidden = await card(harness, ctx, { ...mixed.input, interfaces: [...input(20).interfaces, { ...mixed.input.interfaces[0],
      instances: [{ environment: 'qa', deployment_environment: 'prod' }] }] });
    assert.ok(!textOf(hidden).includes(mixed.existing.label));
    assert.match(textOf(hidden), /Interfaces created: 20 · Interfaces completed: 1/);
    assert.match(textOf(hidden), /and 1 more: 1 instance, 2 legs, 1 environment gap, .*Existing instances: 1, Local values replaced: 2, New instances using a shared configuration: 1/);
    // Even the last target, identified by its reference and beyond the first twenty, must still have its name at approval.
    await runner.query("UPDATE applications SET name = 'Last renamed' WHERE tenant_id = $1 AND id = $2", [seed.tenantId, rowApps[49].id]);
    const before = await counts(runner, seed);
    const failed = await harness.previews.executePreview(ctx, fifty.preview_id);
    assert.deepEqual([failed.status, failed.error_message, await counts(runner, seed)], ['failed', STALE, before]);
    // Six instances, one per environment, through seventeen new interfaces: 102 instances.
    for (const environment of ['pre_prod', 'dev', 'sandbox']) {
      for (const key of ['erp', 'hub']) {
        seed.deployments[`${key}:${environment}`] = await one(runner, 'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id',
          [seed.tenantId, seed.appIds[key], environment]);
      }
    }
    const wide = await seedModel(runner, seed.tenantId, `Wide ${seed.t}`, seed.appIds, seed.deployments,
      ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'].map((environment): [string, null] => [environment, null]), false);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input(17), interface: wide.ref }),
      'This series cannot be made: A series takes 50 interfaces, 10 instances per interface and 100 instances in all, at most. Nothing was prepared.');
  }, 50);
}

async function run() {
  const harness = await createHarness();
  try {
    for (const [name, test] of [['mixed sharing', testSharing], ['completion', testCompletion], ['series', testSeries], ['deployments', testDeployments], ['unnamed', testUnnamed], ['refusals', testRefusals], ['drift', testDrift],
      ['rights', testRights], ['fifty rows', testFiftyRows]] as const) {
      await test(harness);
      console.log(`ok - ${name}`);
    }
  } finally {
    await harness.app.close();
  }
  console.log('ai-interface-series.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});

async function testSharing(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const { tenantId } = seed;
    const ctx = context(seed, runner, seed.users.bare);
    const { input, existing } = await mixedSeries(runner, seed);
    const modelBinding = await one(runner, `SELECT b.id FROM interface_bindings b JOIN interface_legs l ON b.tenant_id = l.tenant_id AND b.interface_leg_id = l.id
      WHERE b.tenant_id = $1 AND b.interface_id = $2 AND b.environment = 'qa' AND l.leg_type = 'extract'`, [tenantId, seed.model.id]);
    const connection = await seedConnection(runner, tenantId, 'Restricted connection');
    const linkId = await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: modelBinding }, 'Restricted notes');
    const prod = () => runner.query(`SELECT b.*, to_jsonb(p) AS instance FROM interface_bindings b
      JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
      WHERE b.tenant_id = $1 AND b.interface_id = $2 AND p.environment = 'prod' ORDER BY b.id`, [tenantId, existing.id]);
    await runner.query("INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'qa', 'Secondary')", [tenantId, seed.appIds.erp]);
    const before = await prod();
    await rejects(() => card(harness, ctx, input), 'You do not have the rights for this action.');
    await runner.query("INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1,$2,'infrastructure','reader')", [tenantId, seed.roles.bare]);
    const shown = await card(harness, ctx, input);
    const stored = await storedPreview(runner, seed, shown.preview_id);
    assert.deepEqual(stored.mutation_input.command.rows.map((row: any) => row.instances.map((flow: any) => flow.environment)), [['qa'], ['qa']]);
    assert.deepEqual(stored.mutation_input.command.rows.map((row: any) => row.instances[0].bindings[0].model_binding_id), [modelBinding, modelBinding]);
    assert.ok(!JSON.stringify(stored.current_values).includes('Restricted'));
    for (const [language, half, complete] of [['fr', 'Nouvelle demi-interface', 'Interfaces complétées'], ['de', 'Neue Halbschnittstelle', 'Ergänzte Schnittstellen'],
      ['es', 'Nueva media interfaz', 'Interfaces completadas'], ['en', 'New half-interface', 'Interfaces completed']]) {
      const view = harness.operation.presentPreview(stored, language);
      const text = textOf(view);
      assert.ok(text.includes(half) && text.includes(complete) && view.summary.includes(half), text);
      assert.ok(text.includes(existing.label) && text.includes(`${seed.apps.erp} → ${seed.apps.hub} · Movements ${seed.t}`), text);
      assert.match(text, /Prior job → /);
      assert.doesNotMatch(text + view.summary, /Restricted|job_name|data_format|[0-9a-f]{8}-[0-9a-f]{4}-/);
    }
    assert.match(textOf(shown), /Network links moved with their notes: 1/);
    assert.match(textOf(shown), /Shared configurations created with the values of the model’s instances: 1/);
    assert.match(textOf(shown), /Existing instances: 1/);
    assert.match(textOf(shown), /Instances of this interface touched: Prod/);
    assert.match(textOf(shown), /Shared configurations created with the values of the model’s instances: 1 \(QA "North"\)/);
    assert.ok(!textOf(shown).includes('Nothing is shared'));
    const drift = async (cardId: string, sql: string, id: string) => {
      await runner.query('SAVEPOINT series_change');
      await runner.query(sql, [tenantId, id]);
      const old = await counts(runner, seed);
      const failed = await harness.previews.executePreview(ctx, cardId);
      assert.deepEqual([failed.status, failed.error_message], ['failed', STALE], sql);
      assert.deepEqual(await counts(runner, seed), old);
      await runner.query('ROLLBACK TO SAVEPOINT series_change');
    };
    for (const id of [existing.id, seed.model.id]) {
      await drift(shown.preview_id, "UPDATE interfaces SET name = 'Renamed' WHERE tenant_id = $1 AND id = $2", id);
    }
    await drift(shown.preview_id, `UPDATE interface_bindings SET source_instance_id = (SELECT id FROM app_instances WHERE tenant_id = $1 AND name = 'Secondary')
       WHERE tenant_id = $1 AND id = $2`, modelBinding);
    await drift(shown.preview_id, "UPDATE applications SET name = 'New relay' WHERE tenant_id = $1 AND id = $2", seed.appIds.hub);
    await drift(shown.preview_id, "UPDATE interface_connection_links SET notes = 'Changed' WHERE tenant_id = $1 AND id = $2", linkId);
    await drift(shown.preview_id, "UPDATE interface_legs SET job_name = 'Changed' WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'", existing.id);
    const result = await harness.previews.executePreview(ctx, shown.preview_id);
    assert.equal(result.status, 'executed', result.error_message);
    assert.match(result.summary, /1 created, 1 completed/);
    assert.ok(result.summary.includes(existing.label) && /INT-\d+ - New shop/.test(result.summary), result.summary);
    assert.deepEqual(await prod(), before, 'the existing Prod instance keeps both bindings and their values');
    const rows = await runner.query(`SELECT b.environment, b.shared_config_id, l.shared_leg_id FROM interface_bindings b
      JOIN interface_legs l ON b.tenant_id = l.tenant_id AND b.interface_leg_id = l.id
      WHERE b.tenant_id = $1 AND l.leg_type = 'extract' ORDER BY b.environment`, [tenantId]);
    assert.deepEqual(rows.map((one: any) => one.environment), ['prod', 'prod', 'qa', 'qa', 'qa']);
    assert.ok(rows.every((one: any) => one.shared_leg_id && one.shared_leg_id === rows[0].shared_leg_id));
    const config = rows[2].shared_config_id;
    assert.ok(config);
    assert.deepEqual(rows.map((one: any) => one.shared_config_id), [null, null, config, config, config]);
    assert.deepEqual(await runner.query('SELECT interface_binding_id, shared_config_id, notes FROM interface_connection_links WHERE tenant_id = $1 AND id = $2',
      [tenantId, linkId]), [{ interface_binding_id: null, shared_config_id: config, notes: 'Restricted notes' }]);
    const after = await counts(runner, seed);
    await harness.operation.executePreview(ctx, stored);
    assert.deepEqual(await counts(runner, seed), after);
    // Reuse the half-interface: QA reuses the configuration, Prod gets its own private binding.
    const reuse = await card(harness, ctx, { ...input, interfaces: [{ application: seed.apps.store, name: 'Store link' }] });
    assert.match(textOf(reuse), /Shared configurations reused: 1/);
    assert.match(textOf(reuse), /Network links kept on these configurations: 1/);
    assert.match(textOf(reuse), /New instances with a private configuration of this leg: 1 · Prod/);
    assert.match(textOf(reuse), /New instances using a shared configuration: 1 · QA "North"/);
    await drift(reuse.preview_id, "UPDATE interface_shared_legs SET name = 'Renamed' WHERE tenant_id = $1 AND id = $2", rows[0].shared_leg_id);
    assert.equal((await harness.previews.executePreview(ctx, reuse.preview_id)).status, 'executed');
    const added = await runner.query(`SELECT b.environment, b.shared_config_id FROM interface_bindings b
      JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
      JOIN interface_legs l ON b.tenant_id = l.tenant_id AND b.interface_leg_id = l.id
      WHERE b.tenant_id = $1 AND i.name = 'Store link' AND l.leg_type = 'extract' ORDER BY b.environment`, [tenantId]);
    assert.deepEqual(added, [{ environment: 'prod', shared_config_id: null }, { environment: 'qa', shared_config_id: config }]);
  });
}

async function testCompletion(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const { tenantId } = seed;
    const ctx = context(seed, runner, seed.users.member);
    await ensureConversation(ctx);
    const { name, existing, input } = await mixedSeries(runner, seed);
    const complete = { application: seed.refs.crm, complete_interface: name };
    const prepare = (row: object) => harness.tools.execute(ctx, TOOL, { ...input, interfaces: [row] });
    await rejects(() => prepare({ application: seed.apps.crm }), /either a new name/);
    await rejects(() => prepare({ ...complete, name }), /either a new name/);
    await rejects(() => prepare({ ...complete, business_code: 'B' }), /either a new name/);
    await rejects(() => prepare({ ...complete, complete_interface: 'INT-9999999' }), /No interface found/);
    await rejects(() => prepare({ ...complete, application: seed.refs.shop }), /incompatible/);
    await rejects(() => prepare({ ...complete, instances: [{ environment: 'prod', deployment_environment: 'qa' }] }), /already exists/);
    await runner.query('SAVEPOINT incompatible');
    await runner.query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', [tenantId, existing.id]);
    await rejects(() => prepare(complete), /incompatible/);
    await runner.query('ROLLBACK TO SAVEPOINT incompatible');
    await runner.query("UPDATE interfaces SET integration_route_type = 'direct' WHERE tenant_id = $1 AND id = $2", [tenantId, seed.model.id]);
    await rejects(() => prepare(complete), /cannot preserve the interface routes/);
    await runner.query('ROLLBACK TO SAVEPOINT incompatible');
    await seedModel(runner, tenantId, existing.ref, seed.appIds, seed.deployments, []);
    const message = await rejects(() => prepare({ ...complete, complete_interface: existing.ref }), /Multiple interfaces matched/);
    assert.ok(message.includes(existing.label));
    await runner.query('ROLLBACK TO SAVEPOINT incompatible');
    const shown = await card(harness, ctx, { ...input, share_leg: false, interfaces: [complete] });
    assert.match(textOf(shown), /No new sharing/);
    assert.equal((await harness.previews.executePreview(ctx, shown.preview_id)).status, 'executed');
    assert.deepEqual(await runner.query("SELECT job_name, shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'",
      [tenantId, existing.id]), [{ job_name: 'Prior job', shared_leg_id: null }]);
    // The other direction keeps Load, from Hub toward Warehouse.
    const reverse = await card(harness, ctx, { ...input, side: 'sources', interfaces: [{ application: seed.apps.store, name: 'Reverse' }] });
    assert.ok(textOf(reverse).includes(`${seed.apps.hub} → ${seed.apps.wh} ·`), textOf(reverse));
    assert.equal((await harness.previews.executePreview(ctx, reverse.preview_id)).status, 'executed');
    assert.deepEqual(await runner.query(`SELECT leg_type, count(*)::int AS n FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id IS NOT NULL GROUP BY 1`,
      [tenantId]), [{ leg_type: 'load', n: 2 }]);
  });
}
