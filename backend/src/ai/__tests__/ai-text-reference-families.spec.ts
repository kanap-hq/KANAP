import * as assert from 'node:assert/strict';
import { AiEntityService } from '../ai-entity.service';
import { withAiPageUrls } from '../ai-page-urls';
import { AiQueryExecutor } from '../query/ai-query.executor';

// Interfaces, sites and connections keep their reference as text on the record (`INT-3`, `LOC-2`,
// `CONN-4`), and their pages open by it. Kad and the MCP server give it as `ref` wherever they read
// these records: the @-mention search (the search index, which holds its prefix and number),
// query_entities and the details. The composer then links the reference, and the `page_url` of a
// site or a connection names it. A reference the record does not write as its prefix and number
// (`LOC-007`, a lower-case one) is not rebuilt: the id stays.

const ID = '11111111-1111-4111-8111-111111111111';

function testSearchIndexRows() {
  const service = Object.create(AiEntityService.prototype) as any;
  const summary = (entityType: string, refPrefix: string | null, refNumber: number | null, label: string) => service
    .searchIndexRowToSummary({ entity_type: entityType, entity_id: ID, ref_prefix: refPrefix, ref_number: refNumber, label, summary: null, status: null, extra_json: null, score: 1 });
  assert.equal(summary('locations', 'LOC', 2, 'LOC-2 · Lyon').ref, 'LOC-2', 'a site by its reference');
  assert.equal(summary('connections', 'CONN', 4, 'CONN-4 - VPN Lyon').ref, 'CONN-4', 'a connection by its reference');
  assert.equal(summary('interfaces', 'INT', 3, 'INT-3 - Orders').ref, 'INT-3', 'an interface by its reference');
  assert.equal(summary('locations', 'LOC', 7, 'LOC-007 · Lille').ref, null, 'a reference written otherwise is not rebuilt');
  assert.equal(summary('locations', null, null, 'Paris').ref, null, 'a site without a reference');
  assert.equal(summary('connections', 'CONN', 4, 'conn-4 - VPN').ref, null, 'a reference in another case is not rebuilt');
  console.log('  search index rows: sites, connections and interfaces carry their reference: OK');
}

function testQueryReads() {
  const executor = Object.create(AiQueryExecutor.prototype) as any;
  assert.equal(executor.mapConnection({ id: ID, connection_reference: 'CONN-4', name: 'VPN' }).ref, 'CONN-4', 'query_entities: a connection by its reference');
  assert.equal(executor.mapInterface({ id: ID, interface_reference: 'INT-3', name: 'Orders' }, undefined, new Map()).ref, 'INT-3', 'query_entities: an interface by its reference');
  assert.equal(executor.mapLocation({ id: ID, location_reference: 'LOC-2', name: 'Lyon' }).ref, 'LOC-2', 'query_entities: a site by its reference');
  assert.equal(executor.mapConnection({ id: ID, connection_reference: null, name: 'VPN' }).ref, null, 'a connection without a reference');
  console.log('  query_entities: connections, interfaces and sites carry their reference: OK');
}

async function testPageUrls() {
  const result = await withAiPageUrls({
    items: [
      { type: 'connections', id: ID, ref: 'CONN-4', label: 'CONN-4 - VPN' },
      { type: 'locations', id: ID, ref: 'LOC-2', label: 'LOC-2 · Lyon' },
      { type: 'connections', id: ID, ref: null, label: 'VPN' },
    ],
  }, { readableResources: async (resources) => new Set(resources), origin: async () => 'https://acme.example.com' });
  assert.deepEqual(result.items.map((item: any) => item.page_url), [
    'https://acme.example.com/it/connections/CONN-4/overview',
    'https://acme.example.com/it/locations/LOC-2/overview',
    `https://acme.example.com/it/connections/${ID}/overview`,
  ], 'MCP: a site and a connection by their reference, the id without one');
  console.log('  page_url (MCP): sites and connections by their reference: OK');
}

async function run() {
  testSearchIndexRows();
  testQueryReads();
  await testPageUrls();
  console.log('ai-text-reference-families.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
