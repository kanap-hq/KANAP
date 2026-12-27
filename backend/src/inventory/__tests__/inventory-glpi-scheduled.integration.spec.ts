// @database-spec
import * as assert from 'node:assert/strict';
import { readGlpi, runGlpiSpec, type GlpiWorld } from './glpi.fixtures';
import { asset, linksOf, rowsOf, serverNamed, softwareNamed, technology } from './inventory.fixtures';

// The scheduled reading of GLPI: what a person has already decided is kept up to date, what is new waits.

const task = (world: GlpiWorld) => world.h.get('inventory/glpi/glpi-scheduled-read.service', 'GlpiScheduledReadService');
const run = async (world: GlpiWorld) => { const summary = await task(world).run(); assert.deepEqual(summary.errors, []); return summary; };
const last = async (world: GlpiWorld) => (await world.h.controller.glpiStatus(world.ctx)).last;
const auto = (world: GlpiWorld, on = true) => world.h.controller.saveGlpi({ auto_sync: on }, world.ctx);
const links = async (world: GlpiWorld, assetId: string) => (await linksOf(world, assetId)).filter(({ os }) => !os).map(({ technology, number }) => `${technology} ${number}`);

function server({ glpi }: GlpiWorld, name = 'web-01') {
  const id = glpi.computer(name, { type: 'VMware', os: ['Microsoft Windows Server 2022 Standard', '21H2', '20348.4405'] });
  glpi.install(id, 'Oracle and/or its affiliates', 'Invented Database', '8.4.3');
  return id;
}
const decideDatabase = async (world: GlpiWorld) => world.h.controller.decideSoftware({ ids: [(await softwareNamed(world, 'Invented Database')).id], decision: { action: 'link', target: { kind: 'new', name: 'Invented Database', editor: 'Oracle' } } }, world.ctx);

async function keepsWhatIsDecided(world: GlpiWorld) {
  const { glpi } = world;
  const id = server(world);
  const web = await asset(world, 'web-01');
  const other = await asset(world, 'web-02');
  await readGlpi(world);
  await decideDatabase(world);
  await world.h.controller.apply({}, world.ctx);
  assert.deepEqual(await links(world, web), ['Invented Database 8.4.3']);
  await auto(world);

  // A new number, a new operating system: written. A server and a software nobody decided on: waiting.
  glpi.remove('Item_SoftwareVersion', (row) => row.items_id === id);
  glpi.install(id, 'Oracle and/or its affiliates', 'Invented Database', '8.4.5');
  glpi.install(id, 'Somebody', 'Never Seen Before', '1.0');
  // Recognised by the rules alone: nobody has applied it yet.
  await technology(world, 'Invented Proxy', 'Proxy Makers');
  glpi.install(id, 'Proxy Makers', 'Invented Proxy', '2.0');
  glpi.system(id, ['Microsoft Windows Server 2025 Standard', '24H2', '26100.4349']);
  server(world, 'web-02');
  const summary = await run(world);
  assert.equal(summary.tenantsProcessed, 1);
  assert.deepEqual(await links(world, web), ['Invented Database 8.4.5']);
  assert.equal((await linksOf(world, web)).find(({ os }) => os)?.number, '10.0.26100.4349');
  assert.deepEqual(await linksOf(world, other), [], 'its record is found, and a person says so');
  assert.equal((await serverNamed(world, 'web-02')).state, 'ready');
  assert.equal((await softwareNamed(world, 'Never Seen Before')).state, 'to_decide');
  assert.deepEqual((({ state, reason }) => [state, reason])(await softwareNamed(world, 'Invented Proxy')), ['ready', 'technology_name']);
  const state = await last(world);
  assert.deepEqual([state.status, state.trigger, state.applied], ['success', 'scheduled', 2]);
  // By the application, not by a person.
  const [entry] = await world.mg.query(`SELECT user_id, source, source_ref, after_json->'scope' AS scope FROM audit_log WHERE tenant_id = $1 AND table_name = 'software_inventory' AND action = 'apply' ORDER BY created_at DESC LIMIT 1`, [world.tenantId]);
  assert.deepEqual([entry.user_id, entry.source, entry.source_ref, entry.scope.source, entry.scope.decided], [null, 'system', 'glpi-inventory', 'glpi', true]);

  const before = await rowsOf(world);
  await run(world);
  assert.deepEqual(await rowsOf(world), before);
  assert.equal((await last(world)).applied, 0);
  // The person then applies the rest.
  await world.h.controller.apply({}, world.ctx);
  assert.deepEqual(await links(world, other), ['Invented Database 8.4.3']);
}

async function waitsForAPersonFirst(world: GlpiWorld) {
  server(world);
  await auto(world);
  // The history of the settings page names the switch, and nothing is written for a choice already made.
  await auto(world);
  const changes = await world.mg.query(`SELECT after_json->>'glpi_inventory_enabled' AS enabled, after_json->>'glpi_inventory_auto_sync' AS auto FROM audit_log WHERE tenant_id = $1 AND table_name = 'ai_adapter_configs' ORDER BY created_at`, [world.tenantId]);
  assert.deepEqual(changes, [{ enabled: 'true', auto: 'false' }, { enabled: 'true', auto: 'true' }]);
  assert.equal((await run(world)).tenantsProcessed, 0, 'nobody has read this GLPI yet');
  assert.deepEqual(world.glpi.requests, []);
  await readGlpi(world);
  assert.equal((await run(world)).tenantsProcessed, 1);
  await auto(world, false);
  assert.equal((await run(world)).tenantsProcessed, 0);
  await auto(world);
  // Another GLPI: a person reads it first again.
  await world.mg.query(`UPDATE ai_settings SET glpi_url = 'https://other-glpi.example.test' WHERE tenant_id = $1`, [world.tenantId]);
  assert.equal((await run(world)).tenantsProcessed, 0);
}

async function skipsAFrozenTenant(world: GlpiWorld) {
  server(world);
  await readGlpi(world);
  await auto(world);
  const service = task(world);
  const stripe = service.stripeConfig;
  service.stripeConfig = { isConfigured: () => true };
  try {
    assert.equal((await run(world)).tenantsProcessed, 0, 'no subscription is a frozen one');
    await world.mg.query(`INSERT INTO subscriptions (tenant_id, status, trial_end) VALUES ($1, 'trialing', now() + interval '3 days')`, [world.tenantId]);
    assert.equal((await run(world)).tenantsProcessed, 1);
    await world.mg.query(`UPDATE subscriptions SET trial_end = now() - interval '1 day' WHERE tenant_id = $1`, [world.tenantId]);
    assert.equal((await run(world)).tenantsProcessed, 0);
  } finally { service.stripeConfig = stripe; }
}

async function takesItsTurn(world: GlpiWorld) {
  server(world);
  await readGlpi(world);
  await auto(world);
  const { takeTenantRunLock, INVENTORY_RUN } = require('../../common/tenant-run-lock');
  const lock = await takeTenantRunLock(world.h.dataSource, INVENTORY_RUN, world.tenantId);
  assert.equal((await run(world)).tenantsProcessed, 0);
  await lock.release();
  assert.equal((await run(world)).tenantsProcessed, 1);
  // Another process that ends without a word leaves no lock behind.
  const held = await takeTenantRunLock(Object.create(world.h.dataSource), INVENTORY_RUN, world.tenantId);
  assert.ok(held);
  assert.equal((await run(world)).tenantsProcessed, 0);
  await world.mg.query(`SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1 AND pid <> pg_backend_pid() AND objid::bigint = (hashtext($1)::bigint & 4294967295)`, [`${INVENTORY_RUN}:${world.tenantId}`]);
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  assert.equal((await run(world)).tenantsProcessed, 1);
}

async function aFailureIsSaid(world: GlpiWorld) {
  server(world);
  await readGlpi(world);
  await auto(world);
  world.glpi.token = 'revoked';
  const summary = await task(world).run();
  assert.deepEqual(summary.errors, [`Tenant ${world.tenantId}: glpi_user_token_invalid`]);
  assert.deepEqual((({ status, error_code, trigger }) => [status, error_code, trigger])(await last(world)), ['failure', 'glpi_user_token_invalid', 'scheduled']);
}

async function oneSourceAlone(world: GlpiWorld) {
  const { h: { controller, reading }, ctx, mg, tenantId, userId } = world;
  server(world);
  await readGlpi(world);
  await asset(world, 'web-01');
  await asset(world, 'by-file');
  await reading.read('file', [{ host: { external_id: 'f', name: 'by-file' }, os: { name: 'Debian GNU/Linux 12', version: '12' }, software: [] }], { manager: mg, tenantId, userId }, { complete: true });
  await readGlpi(world);
  const ready = async (source?: string) => (await controller.summary(ctx, source)).servers.ready;
  assert.deepEqual([await ready('glpi'), await ready('file'), await ready()], [1, 1, 2]);
  await controller.apply({ source: 'glpi' }, ctx);
  assert.deepEqual([await ready('glpi'), await ready('file')], [0, 1]);
  await assert.rejects(controller.apply({ source: 'netbox' }, ctx), (error: any) => error.getStatus() === 400);
}

void runGlpiSpec('inventory-glpi-scheduled', [keepsWhatIsDecided, waitsForAPersonFirst, skipsAFrozenTenant, takesItsTurn, aFailureIsSaid, oneSourceAlone]);
