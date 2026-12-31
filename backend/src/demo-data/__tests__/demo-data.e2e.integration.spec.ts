import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import dataSource from '../../data-source';
import {
  ActivatedTenant,
  baselineSnapshot,
  buildServices,
  cleanupTenants,
  countDifferences,
  countTenantRows,
  createActivatedTenant,
  runSpecs,
  Services,
} from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { TENANT_RESETTING_CODE } from '../../common/tenancy/request-tenancy.middleware';
import {
  checkCompanyDeployments,
  checkLandscapeStory,
  checkContactSuppliers,
  checkDimensions,
  checkExchangeRates,
  checkIncidents,
  checkPortfolioStory,
  checkCustomerMapping,
  checkShopPrices,
  checkVmwareLandscape,
  checkVmwareNotes,
  fixtureRows,
  portfolioFingerprint,
  request,
  runLoader,
  serve,
  simulateOlderVmwareState,
  tenantCount,
  vmwareSnapshot,
  waitForEnd,
  writeFailingLoader,
} from './demo-data-e2e-helpers';

// The sample data load end to end (demo-data-e2e-helpers.ts): the whole application listening on a
// local port, a trial tenant as activation leaves it, and the real loader calling the API. Then:
// - the load ends `loaded`, with the landscape (instances, interfaces, bindings, connections)
//   and the `.example` users of the data set, and no e-mail sent; the deployments per company of
//   the data set, again after a second load;
// - USD has a rate for years N-1 through N+2 and no currency in use is missing one.
//   The rate sources are pointed at a closed port, so that rate is the loader's
//   documented manual fallback, not a fetch;
// - the tenant is French (activated from a French browser) and loads the English set: its budget lines carry the
//   recommended dimensions in French ("Matériel" for the files' "Hardware"), no English value is
//   added next to them, and every line has a cost pool, an IT tower and a business domain;
//   business domain and budget reference are named in French too ("IT partagée" for "Shared IT");
// - every contact has the supplier and contact type of 09b-contact-suppliers.csv;
// - every portfolio request has a priority score, the scores differ, Cave Climate
//   Digital Twin is converted into its project, and the capacity report has a
//   contributor profile on every line;
// - the loader's token is refused (401) on another tenant's host, accepted on its own;
// - the reset brings the tenant back to the state of activation, table by table;
// - a loader that fails half-way (an injected server error on the contracts import) ends
//   `failed`, the tenant back to the state of activation;
// - while a tenant is being reset its writes get 409 tenant_resetting, its reads go on, and
//   another tenant is not affected.

async function testLoadResetAndFailure() {
  const started = Date.now();
  const lap = (label: string) => console.log(`demo-data.e2e: ${label} at ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const svc: Services = buildServices();
  const served = await serve();
  lap('application listening');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-data-e2e-'));
  let a: ActivatedTenant | undefined;
  let b: ActivatedTenant | undefined;
  try {
    a = await createActivatedTenant(svc, { tag: 'e2e-a', orgName: 'Fromage E2E', signup: true, language: 'fr' });
    b = await createActivatedTenant(svc, { tag: 'e2e-b', orgName: 'Neighbour E2E', signup: true });
    const hostA = `${a.slug}.lvh.me`;
    const hostB = `${b.slug}.lvh.me`;
    const initialCounts = await countTenantRows(a.tenantId);
    const initialSnapshot = await baselineSnapshot(a.tenantId);
    const neighbourCounts = await countTenantRows(b.tenantId);

    // ── Load ──
    // The English set: the checks below name its records in English.
    const claimed = await served.demo.loadDemoData(a.tenantId, { language: 'en', actorId: a.ownerId, host: hostA });
    assert.equal(claimed.status, 'loading');
    const loaded = await waitForEnd(served.demo, a.tenantId);
    lap('load ended');
    assert.equal(loaded.status, 'loaded', `the load ended ${JSON.stringify(loaded)}`);
    assert.equal(loaded.error_code, null);

    const expected = {
      app_instances: fixtureRows('20-app-instances.csv').length,
      interfaces: fixtureRows('21-interfaces.csv').length + 6, // Shop prices and the five of interface-story.mjs
      interface_bindings: fixtureRows('22-interface-bindings.csv').length + 16, // Shop prices: 4 in production, 2 in QA; the five others: 3, 2, 3, 1 and 1
      connections: fixtureRows('23-connections.csv').length,
      users: fixtureRows('10-users.csv').length,
    };
    const actual = {
      app_instances: await tenantCount(a.tenantId, `SELECT count(*) AS n FROM app_instances WHERE tenant_id = $1`),
      interfaces: await tenantCount(a.tenantId, `SELECT count(*) AS n FROM interfaces WHERE tenant_id = $1`),
      interface_bindings: await tenantCount(a.tenantId, `SELECT count(*) AS n FROM interface_bindings WHERE tenant_id = $1`),
      connections: await tenantCount(a.tenantId, `SELECT count(*) AS n FROM connections WHERE tenant_id = $1`),
      users: await tenantCount(a.tenantId, `SELECT count(*) AS n FROM users WHERE tenant_id = $1 AND lower(email) LIKE '%.example'`),
    };
    assert.deepEqual(actual, expected, 'the landscape and the sample users of the data set');
    assert.ok(expected.app_instances > 0 && expected.interfaces > 0 && expected.connections > 0 && expected.users > 0);
    assert.equal(await tenantCount(a.tenantId, `SELECT count(*) AS n FROM users WHERE tenant_id = $1 AND lower(email) LIKE '%.example' AND password_hash IS NOT NULL`), 0,
      'the sample users have no password');
    assert.deepEqual(served.delivered, [], 'no e-mail sent');
    assert.deepEqual(countDifferences(neighbourCounts, await countTenantRows(b.tenantId)), [], 'the neighbour tenant is untouched');
    await checkDimensions(a.tenantId);
    await checkContactSuppliers(a.tenantId);
    await checkIncidents(a.tenantId);
    const portfolio = await checkPortfolioStory(served.port, hostA, served.loaderEnvs[0].KANAP_DEMO_TOKEN, a.tenantId);
    lap('portfolio story checked');

    const token = served.loaderEnvs[0].KANAP_DEMO_TOKEN;
    await checkExchangeRates(served.port, hostA, token);
    await checkVmwareLandscape(served.port, a.tenantId, hostA, token);
    await checkVmwareNotes(a.tenantId);
    await checkCompanyDeployments(a.tenantId);
    const prices = await checkShopPrices(a.tenantId, 'en');
    await checkCustomerMapping(a.tenantId, 'en');
    const detail = await request(served.port, { method: 'GET', path: `/interfaces/${prices[0].id}?include=instances`, host: hostA, token });
    assert.equal(detail.status, 200);
    const production = detail.body.instances.filter((flow: { environment: string }) => flow.environment === 'prod');
    assert.deepEqual(production.map((flow: { id: string }) => flow.id).sort(), prices.map((row) => row.flow).sort());
    await checkLandscapeStory(a.tenantId);
    const exported = await request(served.port, { method: 'GET', path: '/interface-files/export?format=csv&language=en&q=Shop%20prices', host: hostA, token });
    assert.equal(exported.status, 200);
    for (const value of ['IF-FROMAGE-014', 'SAP_PRICES', 'Retail', 'Trade']) {
      assert.ok(exported.body.includes(value), `shop export includes ${value}`);
    }
    lap('VMware landscape, company deployments and shared shop prices checked');

    // A tenant built before this lot: no third host, old notes, a host link to a VM of the
    // cluster, no dependency. A full loader run brings it back in line.
    await simulateOlderVmwareState(a.tenantId);
    await runLoader(served.loaderEnvs[0]);
    lap('convergence load ended');
    await checkVmwareLandscape(served.port, a.tenantId, hostA, token);
    await checkVmwareNotes(a.tenantId);

    // A second full run changes nothing, audit rows of relations and memberships included.
    const snapshot = await vmwareSnapshot(a.tenantId);
    await runLoader(served.loaderEnvs[0]);
    lap('idempotence load ended');
    assert.deepEqual(await vmwareSnapshot(a.tenantId), snapshot, 'a second load changes nothing');
    await checkCompanyDeployments(a.tenantId);
    await checkLandscapeStory(a.tenantId);
    assert.deepEqual(await checkShopPrices(a.tenantId, 'en'), prices, 'the same bindings after both replays');
    await checkCustomerMapping(a.tenantId, 'en');
    assert.deepEqual(await portfolioFingerprint(a.tenantId), portfolio, 'a second load changes nothing in the portfolio story');
    await checkPortfolioStory(served.port, hostA, token, a.tenantId);
    await checkExchangeRates(served.port, hostA, token);

    // ── The loader's token: refused on another tenant's host, accepted on its own ──
    assert.equal(served.loaderEnvs.length, 1);
    assert.equal((await request(served.port, { method: 'GET', path: '/companies', host: hostA, token })).status, 200);

    // The journal import is closed outside a load: 409 with its code, and no new entry.
    const journalTenantId = a.tenantId;
    const journalCount = () => tenantCount(
      journalTenantId,
      `SELECT count(*) AS n FROM incident_entries WHERE tenant_id = $1 AND kind IN ('note', 'status_change', 'severity_change')`,
    );
    const beforeJournalRefusal = await journalCount();
    const refusedJournal = await request(served.port, { method: 'POST', path: '/incidents/import-journal', host: hostA, token });
    assert.equal(refusedJournal.status, 409, `the journal import outside a load (${JSON.stringify(refusedJournal.body)})`);
    assert.equal(refusedJournal.body?.code, 'SAMPLE_DATA_LOAD_ONLY');
    assert.equal(await journalCount(), beforeJournalRefusal, 'the refused import wrote nothing');

    const foreign = await request(served.port, { method: 'GET', path: '/companies', host: hostB, token });
    assert.equal(foreign.status, 401, 'the loader token on another tenant');
    const foreignWrite = await request(served.port, { method: 'POST', path: '/suppliers', host: hostB, token, body: { name: 'Not here' } });
    assert.equal(foreignWrite.status, 401);

    // ── Reset ──
    const reset = await served.demo.reset({ tenantId: a.tenantId, actorId: a.ownerId });
    lap('reset ended');
    assert.equal(reset.status, 'idle');
    assert.deepEqual(countDifferences(initialCounts, await countTenantRows(a.tenantId), ['audit_log']), [], 'every table as at activation');
    assert.deepEqual(await baselineSnapshot(a.tenantId), initialSnapshot, 'the starting state');
    assert.deepEqual(served.storage.deleted, [], 'the data set stores no file');

    // ── A load that fails half-way ──
    served.demo.config.scriptPath = writeFailingLoader(tmp);
    await served.demo.load({ tenantId: a.tenantId, actorId: a.ownerId, host: hostA });
    const failed = await waitForEnd(served.demo, a.tenantId);
    lap('failed load ended');
    assert.equal(failed.status, 'failed', JSON.stringify(failed));
    assert.equal(failed.error_code, 'load_failed');
    assert.deepEqual(countDifferences(initialCounts, await countTenantRows(a.tenantId), ['audit_log']), [], 'every table as at activation');
    assert.deepEqual(await baselineSnapshot(a.tenantId), initialSnapshot);
    const resets = await tenantCount(a.tenantId, `SELECT count(*) AS n FROM audit_log WHERE tenant_id = $1 AND source_ref = 'demo-reset'`);
    assert.equal(resets, 2, 'the manual reset and the automatic one');
    assert.deepEqual(served.delivered, [], 'no e-mail sent');

    // ── Writes refused while the tenant is being reset ──
    const adminToken = svc.auth.signToken({ id: a.ownerId, email: a.ownerEmail, tenant_id: a.tenantId }).access_token;
    const neighbourToken = svc.auth.signToken({ id: b.ownerId, email: b.ownerEmail, tenant_id: b.tenantId }).access_token;
    await dataSource.query(
      `UPDATE tenants SET metadata = metadata || jsonb_build_object('demo', metadata->'demo' || '{"status":"resetting"}'::jsonb) WHERE id = $1`,
      [a.tenantId],
    );
    try {
      const write = await request(served.port, { method: 'POST', path: '/suppliers', host: hostA, token: adminToken, body: { name: 'During reset' } });
      assert.equal(write.status, 409);
      assert.equal(write.body?.code, TENANT_RESETTING_CODE);
      const read = await request(served.port, { method: 'GET', path: '/companies', host: hostA, token: adminToken });
      assert.equal(read.status, 200, 'reads go on');
      const neighbourWrite = await request(served.port, { method: 'POST', path: '/suppliers', host: hostB, token: neighbourToken, body: { name: 'Neighbour supplier' } });
      assert.ok(neighbourWrite.status === 201 || neighbourWrite.status === 200, `another tenant writes (${neighbourWrite.status} ${JSON.stringify(neighbourWrite.body)})`);
      assert.equal(await tenantCount(a.tenantId, `SELECT count(*) AS n FROM suppliers WHERE tenant_id = $1`), 0);
    } finally {
      await dataSource.query(
        `UPDATE tenants SET metadata = metadata || jsonb_build_object('demo', metadata->'demo' || '{"status":"failed"}'::jsonb) WHERE id = $1`,
        [a.tenantId],
      );
    }
    lap('done');
  } finally {
    served.demo.stop();
    await served.app.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    await cleanupTenants([a?.tenantId, b?.tenantId]);
  }
}

runSpecs('demo-data.e2e.integration.spec', [testLoadResetAndFailure]).catch((err) => {
  console.error(err);
  process.exit(1);
});
