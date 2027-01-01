// The landscape of the Fromage story: the interfaces written by the runner, the network of each site,
// the projects that deal with the ends of support and the software of three servers. Each one names
// records of the CSV files: a name that is not there would leave a hole in a loaded workspace.
//
//   node --test backend/fixtures/fromage-co/__tests__/landscape-story.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATASET_YEAR, parseCsv, portfolioWeekShift, shiftFixtureText, shiftIsoDateByWeeks } from '../../../scripts/lib/fixture-csv.mjs';
import { ASSET_ADDRESSES, networkSubnets } from '../network-plan.mjs';
import { interfaceMessages, partnerInterfaces } from '../interface-story.mjs';
import { DEADLINE_PROJECTS, SERVER_SOFTWARE, inventoryCsv } from '../lifecycle-story.mjs';
import { PROJECT_APPLICATIONS } from '../portfolio-story.mjs';
import { projectPhases } from '../project-timeline.mjs';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = (name) => readFileSync(path.join(DIR, name), 'utf8');
const read = (name) => parseCsv(text(name));
const names = (name, column = 'name') => new Set(read(name).map((row) => row[column]));
const english = (value) => value;

const INTERFACE_TYPES = ['internal', 'intragroup', 'customer', 'supplier', 'bank', 'regulatory', 'provider', 'technical'];

test('every type of interface has one, one interface has two sources and one two destinations', () => {
  const written = partnerInterfaces(english);
  const types = new Set([...read('21-interfaces.csv').map((row) => row.interface_type), ...written.map((row) => row.interface_type)]);
  assert.deepEqual([...types].sort(), [...INTERFACE_TYPES].sort());
  assert.deepEqual(written.filter((row) => row.sources.length === 2).map((row) => row.code), ['IF-FROMAGE-015']);
  assert.deepEqual(written.filter((row) => row.targets.length === 2).map((row) => row.code), ['IF-FROMAGE-017']);
});

test('an interface written by the runner has its deployments, its connections and its message', () => {
  const applications = names('12-applications.csv');
  const processes = names('11-business-processes.csv');
  const connections = names('23-connections.csv', 'ref');
  const deployments = new Set(read('20-app-instances.csv').map((row) => `${row.application_name}|${row.environment}`));
  const messages = interfaceMessages(english);
  const codes = new Set(read('21-interfaces.csv').map((row) => row.interface_id));
  for (const spec of partnerInterfaces(english)) {
    assert.ok(!codes.has(spec.code), `${spec.code} used twice`);
    codes.add(spec.code);
    assert.ok(processes.has(spec.process), `${spec.code}: process ${spec.process}`);
    for (const app of [...spec.sources, ...spec.targets]) assert.ok(applications.has(app), `${spec.code}: application ${app}`);
    assert.ok(spec.instances.some((instance) => instance.environment === 'prod'), `${spec.code}: no production`);
    for (const instance of spec.instances) {
      assert.equal(instance.flows.length, spec.flows.length, `${spec.code} ${instance.environment}: each flow is set up`);
      for (const flow of instance.flows) {
        for (const app of [flow.from, flow.to]) assert.ok(deployments.has(`${app}|${instance.environment}`), `${spec.code}: ${app} in ${instance.environment}`);
        for (const ref of flow.over ?? []) assert.ok(connections.has(ref), `${spec.code}: connection ${ref}`);
      }
    }
    for (const target of spec.targets) {
      assert.ok(messages.some(([code, , receiver]) => code === spec.code && receiver === target), `${spec.code}: message to ${target}`);
    }
  }
  for (const [code, name, , rules] of messages) assert.ok((codes.has(code) || code === 'IF-FROMAGE-014') && rules.length >= 2, `${code} ${name}`);
});

test('a connection of an interface exists, and its path goes through known equipment', () => {
  const connections = names('23-connections.csv', 'ref');
  const assets = names('18-assets.csv');
  for (const row of read('25-interface-connection-links.csv')) assert.ok(connections.has(row.connection_ref), `${row.interface_id}: ${row.connection_ref}`);
  for (const row of read('24-connection-legs.csv')) {
    assert.ok(connections.has(row.connection_ref), row.connection_ref);
    if (row.equipment_asset_name) assert.ok(assets.has(row.equipment_asset_name), row.equipment_asset_name);
  }
  for (const row of read('23-connections.csv')) {
    for (const asset of [row.source_asset_name, row.destination_asset_name].filter(Boolean)) assert.ok(assets.has(asset), `${row.ref}: ${asset}`);
  }
});

const toNumber = (address) => address.split('.').reduce((value, byte) => value * 256 + Number(byte), 0);
const inSubnet = (address, cidr) => {
  const [base, bits] = cidr.split('/');
  const size = 2 ** (32 - Number(bits));
  return Math.floor(toNumber(address) / size) === Math.floor(toNumber(base) / size);
};

test('each address is private, given once, and in a subnet of its site', () => {
  const siteOf = new Map(read('18-assets.csv').map((row) => [row.name, row.location_code]));
  const subnets = networkSubnets(english);
  const cidrs = Object.values(subnets).flat().map(([cidr]) => cidr);
  assert.equal(new Set(cidrs).size, cidrs.length);
  for (const cidr of cidrs) assert.ok(inSubnet(cidr.split('/')[0], '10.0.0.0/8'), cidr);
  const given = new Set();
  for (const [asset, addresses] of Object.entries(ASSET_ADDRESSES)) {
    assert.ok(siteOf.has(asset), `asset ${asset}`);
    for (const [address] of addresses) {
      assert.ok(!given.has(address), `${address} given twice`);
      given.add(address);
      assert.ok((subnets[siteOf.get(asset)] ?? []).some(([cidr]) => inSubnet(address, cidr)), `${asset}: ${address} in no subnet of ${siteOf.get(asset)}`);
    }
  }
});

test('the software inventory names servers of the data set, and three of its programs are utilities', () => {
  const servers = new Map(read('18-assets.csv').map((row) => [row.name, row]));
  for (const [server, { fqdn, system }] of Object.entries(SERVER_SOFTWARE)) {
    assert.equal(servers.get(server)?.hostname, fqdn, server);
    assert.equal(servers.get(server)?.operating_system, system, server);
  }
  const software = Object.values(SERVER_SOFTWARE).flatMap((server) => server.software);
  assert.equal(inventoryCsv().trim().split(/\r?\n/).length, software.length + 1);
  for (const utility of ['7-Zip', 'Notepad++', 'PuTTY']) assert.ok(software.some(([, name]) => name === utility), utility);
});

// The loader moves the landscape by whole years and the portfolio by whole weeks.
for (const day of ['2027-01-15', '2027-06-10', '2027-12-06']) {
  test(`loaded on ${day}, the partners are in service and the projects on the ends of support still run`, () => {
    const shift = { years: Number(day.slice(0, 4)) - DATASET_YEAR, weeks: portfolioWeekShift(day) };
    const rows = (name) => parseCsv(shiftFixtureText(name, text(name), shift));
    const partners = new Set(partnerInterfaces(english).flatMap((spec) => [...spec.sources, ...spec.targets]));
    const inService = new Set([...partners, 'La Boutique du Fromage']);
    for (const app of rows('12-applications.csv').filter((row) => inService.has(row.name))) assert.ok(app.go_live_date && app.go_live_date < day, `${app.name}: ${app.go_live_date}`);
    const suppliers = new Set(rows('12-applications.csv').slice(-4).map((row) => row.supplier_name));
    for (const contract of rows('13-contracts.csv').filter((row) => suppliers.has(row.supplier_name))) assert.ok(contract.start_date < day, `${contract.name}: ${contract.start_date}`);
    const projects = new Map([...rows('16-portfolio-projects.csv'), ...rows('16b-portfolio-projects-next.csv')].map((row) => [row.name, row]));
    const assets = new Map(rows('18-assets.csv').map((row) => [row.name, row]));
    const inThreeYears = `${Number(day.slice(0, 4)) + 3}${day.slice(4)}`;
    for (const { item, project, servers } of DEADLINE_PROJECTS) {
      assert.ok(projects.has(project), project);
      assert.ok(!['done', 'cancelled'].includes(projects.get(project).status), `${project}: ${projects.get(project).status}`);
      for (const server of servers) assert.ok(assets.has(server), server);
      if (assets.has(item)) assert.ok(assets.get(item).end_of_life_date <= inThreeYears, `${item}: read by the report on three years`);
    }
  });
}

test('the invoicing platform is chosen before its contract starts, whatever the day of the load', () => {
  const [, , chosen] = projectPhases(english)['E-invoicing 2026'].find(([name]) => name === 'Platform selection');
  for (const day of ['2026-12-31', '2027-01-01', '2027-01-15', '2027-06-10', '2027-12-06', '2027-12-31']) {
    const shift = { years: Number(day.slice(0, 4)) - DATASET_YEAR, weeks: portfolioWeekShift(day) };
    const contract = parseCsv(shiftFixtureText('13-contracts.csv', text('13-contracts.csv'), shift)).find((row) => row.name === 'Factuvallon: electronic invoices');
    const end = shiftIsoDateByWeeks(chosen, shift.weeks);
    assert.ok(end < contract.start_date, `${day}: chosen on ${end}, contract from ${contract.start_date}`);
  }
});

test('the applications of a project are in the set', () => {
  const applications = new Map(read('12-applications.csv').map((row) => [row.name, row]));
  const projects = new Set([...names('16-portfolio-projects.csv'), ...names('16b-portfolio-projects-next.csv'), 'Cave Climate Digital Twin']);
  for (const [project, linked] of Object.entries(PROJECT_APPLICATIONS)) {
    assert.ok(projects.has(project), project);
    // The loader finds an application by name in the list, which leaves the retired ones out.
    for (const name of linked) assert.ok(applications.has(name) && applications.get(name).lifecycle !== 'retired', `${project}: ${name}`);
  }
});
