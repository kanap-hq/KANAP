import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AddressInfo } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import {
  ActivatedTenant,
  buildServices,
  cleanupTenants,
  countDifferences,
  countTenantRows,
  createActivatedTenant,
  inTenant,
  Services,
} from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { RECOMMENDED_DIMENSIONS } from '../../analytics/recommended-dimensions.seed';
import { BUDGET_NATURES, naturesAnd } from '../../spend/budget-nature';
import { backendPath } from '../../common/__tests__/backend-root';
import { StorageService } from '../../common/storage/storage.service';
import { EmailService } from '../../email/email.service';
import { Features } from '../../config/features';
import { applyHttpMiddleware, applyTenancyAndPipeline } from '../../http-app';
import { DemoDataService, DemoDataState } from '../demo-data.service';
import { localTodayYmd } from '../../portfolio/services/portfolio-timesheet.service';
import type { ProjectCosts } from '../../portfolio/portfolio-cost-baselines.service';
import type { CostRates } from '../../portfolio/portfolio-cost-rates.service';
import type { RecordCosts } from '../../portfolio/portfolio-costs.service';

// What the sample data load specs end to end share (demo-data.e2e*.integration.spec.ts, each run
// on its own): the whole application (AppModule with the HTTP wiring of main.ts, http-app.ts)
// listening on a local port, a trial tenant as activation leaves it, and the real loader
// (fixtures/fromage-co/setup-tenant.mjs --server-mode) calling the API over HTTP with the
// administrator's token and the tenant's Host, and the checks of what it loads. Not a spec itself.
// No storage or mail service is reached: both are doubles.

process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'demo-data-spec';
delete process.env.EMAIL_OVERRIDE;
// No rate source answers. An empty cache directory, so a CSV left by another
// run cannot supply a rate. The loader then stores its manual USD rate.
process.env.WB_BASE_URL = 'http://127.0.0.1:9';
process.env.WB_CSV_URL = 'http://127.0.0.1:9/wb.csv';
process.env.FX_SPOT_BASE_URL = 'http://127.0.0.1:9/latest';
process.env.WB_CACHE_DIR = path.join(os.tmpdir(), 'kanap-1190-wb-empty');
// Retries stay on. One millisecond is the base, so a refused source does not
// sit through the 1.5 s, 2 s and 1 s production delays.
process.env.WB_RETRY_DELAY_MS = '1';

const FIXTURES = backendPath('fixtures', 'fromage-co');

type FixtureAxis = { code: string; name: string; description: string; values: Array<{ key: string; name: string; description: string }> };

function fixtureDimensionsModule(): Promise<{ fixtureDimensions: (language: string) => FixtureAxis[] }> {
  // Compiled CommonJS cannot require() this ESM module. The import stays in a string.
  const importer = new Function('specifier', 'return import(specifier)') as (
    specifier: string,
  ) => Promise<{ fixtureDimensions: (language: string) => FixtureAxis[] }>;
  return importer(pathToFileURL(path.join(FIXTURES, 'fixture-dimensions.mjs')).href);
}

/**
 * Business domain and budget reference after the load: the dimension, its values and the
 * Paris data center line's business domain, in the tenant's language.
 */
export async function assertOwnDimensions(tenantId: string, language: string) {
  const { fixtureDimensions } = await fixtureDimensionsModule();
  const expected = fixtureDimensions(language);
  const stored: Array<{ code: string; name: string; description: string; values: Array<{ name: string; description: string }> }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.code, a.name, a.description,
            coalesce(json_agg(json_build_object('name', c.name, 'description', c.description) ORDER BY c.sort_order, c.name)
              FILTER (WHERE c.id IS NOT NULL), '[]'::json) AS values
       FROM analytics_axes a
       LEFT JOIN analytics_categories c ON c.axis_id = a.id AND c.tenant_id = a.tenant_id
      WHERE a.tenant_id = $1 AND a.code IN ('business_domain', 'reference')
      GROUP BY a.id, a.code, a.name, a.description`, [tenantId]));
  for (const seed of expected) {
    const axis = stored.find((item) => item.code === seed.code);
    assert.ok(axis, `${seed.code} exists`);
    assert.equal(axis.name, seed.name, `${seed.code}: named in ${language}`);
    assert.equal(axis.description, seed.description, `${seed.code}: description in ${language}`);
    assert.deepEqual(
      axis.values,
      seed.values.map((value) => ({ name: value.name, description: value.description })),
      `${seed.code}: values in ${language}`,
    );
  }
  const shared = expected.find((axis) => axis.code === 'business_domain')!.values.find((value) => value.key === 'shared it')!;
  const [line] = await inTenant(tenantId, (m) => m.query(
    `SELECT c.name FROM spend_items s
       JOIN spend_item_analytics_values v ON v.item_id = s.id AND v.tenant_id = s.tenant_id
       JOIN analytics_axes a ON a.id = v.axis_id AND a.tenant_id = v.tenant_id AND a.code = 'business_domain'
       JOIN analytics_categories c ON c.id = v.category_id AND c.tenant_id = v.tenant_id
      WHERE s.tenant_id = $1 AND s.product_name = 'Paris data center — hosting and power'`, [tenantId]));
  assert.equal(line?.name, shared.name, `the file's "Shared IT", in ${language}`);
}

const INCIDENT_REVIEW_HEADINGS = ['Detailed description', 'Impact', 'Root cause', 'Corrective actions', 'Lessons learned'];
const REVIEWED_INCIDENTS = [
  'Cave B humidity readings lost overnight',
  'Phishing campaign against accounts payable',
  'SAP month-end close slowed down by host memory contention',
  'B2B portal down: database disk full',
  'Order confirmations sent to the wrong customers',
  'Lab results cannot be saved in QualityLab LIMS',
];
const B2B_INCIDENT = 'B2B portal down: database disk full';

/** Data rows of a fixture file (`;`-separated, no quoted line breaks in these files). */
export function fixtureRows(name: string): string[] {
  return fs.readFileSync(path.join(FIXTURES, name), 'utf8').split(/\r?\n/).slice(1).filter((line) => line.trim() !== '');
}

/** How many rows of a fixture file have a value in each `analytics:<code>` column (no `;` inside these cells). */
function fixtureDimensionCounts(name: string): Map<string, number> {
  const [header] = fs.readFileSync(path.join(FIXTURES, name), 'utf8').split(/\r?\n/, 1);
  const columns = header.split(';');
  const counts = new Map<string, number>();
  for (const line of fixtureRows(name)) {
    const cells = line.split(';');
    columns.forEach((column, index) => {
      if (!column.startsWith('analytics:')) return;
      const code = column.slice('analytics:'.length);
      counts.set(code, (counts.get(code) ?? 0) + (cells[index]?.trim() ? 1 : 0));
    });
  }
  return counts;
}

/**
 * The dimensions after the load: lines with a value per dimension and nature (printed), the
 * recommended dimensions in the tenant's language with no other value, the data set's own two
 * dimensions in that language too, and every line with a cost pool, an IT tower and a business domain.
 */
export async function checkDimensions(tenantId: string) {
  const files = { opex: '14-spend-items.csv', capex: '15-capex-items.csv' } as const;
  const lines = await inTenant(tenantId, (m) => m.query(
    `SELECT nature, count(*)::int AS n FROM spend_items WHERE tenant_id = $1 GROUP BY nature`, [tenantId]));
  const total = Object.fromEntries(lines.map((row: any) => [row.nature, row.n])) as Record<'opex' | 'capex', number>;
  assert.deepEqual(total, { opex: fixtureRows(files.opex).length, capex: fixtureRows(files.capex).length }, 'every budget line of the files');
  // A new line has a paying company and an account, whatever the door (lot L3a): the sample data too.
  const incomplete = await inTenant(tenantId, (m) => m.query(
    `SELECT nature, count(*) FILTER (WHERE paying_company_id IS NULL)::int AS no_company, count(*) FILTER (WHERE account_id IS NULL)::int AS no_account
       FROM spend_items WHERE tenant_id = $1${naturesAnd(null, BUDGET_NATURES)} GROUP BY nature ORDER BY nature`, [tenantId]));
  assert.deepEqual(incomplete, [
    { nature: 'capex', no_company: 0, no_account: 0 },
    { nature: 'opex', no_company: 0, no_account: 0 },
  ], 'every sample line, of each type, has its company and its account');

  const axes: Array<{ code: string; name: string; values: string[] }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.code, a.name, coalesce(array_agg(c.name ORDER BY c.sort_order, c.name) FILTER (WHERE c.id IS NOT NULL), '{}') AS values
       FROM analytics_axes a LEFT JOIN analytics_categories c ON c.axis_id = a.id AND c.tenant_id = a.tenant_id
      WHERE a.tenant_id = $1 GROUP BY a.id, a.code, a.name ORDER BY a.code`, [tenantId]));
  assert.deepEqual(axes.map((axis) => axis.code), ['business_domain', 'cost_pool', 'it_tower', 'priority', 'purpose', 'recurrence', 'reference'],
    'the recommended dimensions and the data set\'s own two; no cost type, PP&E type or investment type');
  for (const seed of RECOMMENDED_DIMENSIONS.fr) {
    const axis = axes.find((item) => item.code === seed.code)!;
    assert.equal(axis.name, seed.name, `${seed.key}: named in French`);
    assert.deepEqual(axis.values, seed.values.map((value) => value.name), `${seed.key}: the French values only, none added by the load`);
  }
  await assertOwnDimensions(tenantId, 'fr');

  const rows: Array<{ code: string; nature: 'opex' | 'capex'; n: number }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.code, s.nature, count(*)::int AS n
       FROM spend_item_analytics_values v
       JOIN analytics_axes a ON a.id = v.axis_id AND a.tenant_id = v.tenant_id
       JOIN spend_items s ON s.id = v.item_id AND s.tenant_id = v.tenant_id
      WHERE v.tenant_id = $1
      GROUP BY a.code, s.nature`, [tenantId]));
  const actual = (code: string, nature: 'opex' | 'capex') => rows.find((row) => row.code === code && row.nature === nature)?.n ?? 0;
  const expected = { opex: fixtureDimensionCounts(files.opex), capex: fixtureDimensionCounts(files.capex) };
  console.log('demo-data.e2e: lines with a value / lines, per dimension');
  for (const axis of axes) {
    const cells = (['opex', 'capex'] as const).map((nature) => `${nature} ${actual(axis.code, nature)}/${total[nature]}`);
    console.log(`  ${axis.code.padEnd(16)} ${axis.name.padEnd(22)} ${cells.join('  ')}`);
    for (const nature of ['opex', 'capex'] as const) {
      assert.equal(actual(axis.code, nature), expected[nature].get(axis.code) ?? 0, `${axis.code}, ${nature}: the lines the file gives a value`);
    }
  }
  for (const code of ['cost_pool', 'it_tower', 'business_domain']) {
    for (const nature of ['opex', 'capex'] as const) assert.equal(actual(code, nature), total[nature], `${code}: every ${nature} line`);
  }
  for (const code of ['purpose', 'priority']) assert.equal(actual(code, 'capex'), total.capex, `${code}: every CAPEX line`);

  const [dataCenter] = await inTenant(tenantId, (m) => m.query(
    `SELECT c.name FROM spend_items s
       JOIN spend_item_analytics_values v ON v.item_id = s.id AND v.tenant_id = s.tenant_id
       JOIN analytics_axes a ON a.id = v.axis_id AND a.tenant_id = v.tenant_id AND a.code = 'cost_pool'
       JOIN analytics_categories c ON c.id = v.category_id AND c.tenant_id = v.tenant_id
      WHERE s.tenant_id = $1 AND s.product_name = 'Paris data center — hosting and power'`, [tenantId]));
  assert.equal(dataCenter?.name, 'Locaux et énergie', 'the file\'s "Facilities and power", in French');
}

type Served = {
  app: INestApplication;
  port: number;
  demo: DemoDataService;
  delivered: Array<{ to: unknown; subject?: string }>;
  storage: { put: string[]; deleted: string[] };
  loaderEnvs: Array<Record<string, string>>;
};

/**
 * Every contact of the data set has the supplier and contact type of 09b-contact-suppliers.csv,
 * as its supplier and as its one primary supplier link, so each supplier lists its contacts.
 */
export async function checkContactSuppliers(tenantId: string) {
  const expected = fixtureRows('09b-contact-suppliers.csv').map((line) => line.split(';').map((cell) => cell.trim()).join('|')).sort();
  assert.equal(expected.length, fixtureRows('09-contacts.csv').length, 'one supplier per contact of the data set');
  const rows: Array<{ first_name: string; last_name: string; supplier: string; role: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT c.first_name, c.last_name, s.name AS supplier, sc.role::text AS role
       FROM contacts c
       JOIN suppliers s ON s.tenant_id = c.tenant_id AND s.id = c.supplier_id
       JOIN supplier_contacts sc ON sc.tenant_id = c.tenant_id AND sc.contact_id = c.id AND sc.supplier_id = c.supplier_id AND sc.is_primary
      WHERE c.tenant_id = $1`, [tenantId]));
  assert.deepEqual(rows.map((r) => [r.first_name, r.last_name, r.supplier, r.role].join('|')).sort(), expected, 'contacts with their supplier and type');
  const contacts = await tenantCount(tenantId, `SELECT count(*) AS n FROM contacts WHERE tenant_id = $1`);
  const links = await tenantCount(tenantId, `SELECT count(*) AS n FROM supplier_contacts WHERE tenant_id = $1`);
  assert.deepEqual({ contacts, links }, { contacts: expected.length, links: expected.length }, 'one supplier link per contact');
}

/**
 * The deployments per company of the data set (20-app-instances.csv, 22-interface-bindings.csv): Sage
 * X3, of three companies, has a production for each subsidiary, a shared production named
 * Consolidation and a shared QA; La Boutique du Fromage two productions of the parent company told
 * apart by their names, and a shared QA; the Sage X3 database cluster serves both subsidiaries' productions; the two
 * interfaces restricted to a subsidiary are bound to its production; QuickBooks (Fromage & Co Inc.)
 * feeds SAP (Fromage & Co SA), a flow between companies. Every other application keeps one deployment
 * per environment.
 */
export async function checkCompanyDeployments(tenantId: string) {
  const companiesOf = (alias: string) => `COALESCE((SELECT string_agg(c.name, '|' ORDER BY c.name) FROM app_instance_companies l
      JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
     WHERE l.tenant_id = ${alias}.tenant_id AND l.app_instance_id = ${alias}.id), '')`;
  const deployments: Array<{ app: string; environment: string; name: string | null; companies: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.name AS app, d.environment, d.name, ${companiesOf('d')} AS companies
       FROM app_instances d JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id
      WHERE d.tenant_id = $1`, [tenantId]));
  const of = (app: string) => deployments.filter((row) => row.app === app).map((row) => `${row.environment}|${row.name ?? ''}|${row.companies}`).sort();
  assert.deepEqual(of('Sage X3'), ['prod|Consolidation|', 'prod||Formaggio Supremo SRL', 'prod||Kaasmeester BV', 'qa||'],
    'a production per subsidiary, a shared production named Consolidation, a shared QA');
  assert.deepEqual(of('La Boutique du Fromage'), ['prod|Retail|Fromage & Co SA', 'prod|Trade|Fromage & Co SA', 'qa||'], 'two productions of one company, told apart by their names, and a QA');
  const several = new Map<string, number>();
  for (const row of deployments) several.set(`${row.app}|${row.environment}`, (several.get(`${row.app}|${row.environment}`) ?? 0) + 1);
  assert.deepEqual([...several].filter(([, count]) => count > 1).map(([key]) => key).sort(), ['La Boutique du Fromage|prod', 'Sage X3|prod'],
    'the other applications keep one deployment per environment');

  const cluster: Array<{ companies: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT ${companiesOf('d')} AS companies
       FROM app_asset_assignments x
       JOIN assets s ON s.tenant_id = x.tenant_id AND s.id = x.asset_id
       JOIN app_instances d ON d.tenant_id = x.tenant_id AND d.id = x.app_instance_id
       JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id
      WHERE x.tenant_id = $1 AND s.name = 'PAR-SQL-CL01' AND a.name = 'Sage X3'`, [tenantId]));
  assert.deepEqual(cluster.map((row) => row.companies).sort(), ['Formaggio Supremo SRL', 'Kaasmeester BV'], 'one database cluster for both productions');

  const bindings: Array<{ code: string; source: string; restriction: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT i.interface_id AS code, ${companiesOf('d')} AS source,
            COALESCE((SELECT string_agg(c.name, '|' ORDER BY c.name) FROM interface_companies r JOIN companies c ON c.tenant_id = r.tenant_id AND c.id = r.company_id
                       WHERE r.tenant_id = i.tenant_id AND r.interface_id = i.id), '') AS restriction
       FROM interface_bindings b
       JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
       JOIN app_instances d ON d.tenant_id = b.tenant_id AND d.id = b.source_instance_id
      WHERE b.tenant_id = $1 AND i.interface_id IN ('IF-FROMAGE-011', 'IF-FROMAGE-012', 'IF-FROMAGE-013')`, [tenantId]));
  assert.deepEqual(bindings.map((row) => `${row.code}|${row.restriction}|${row.source}`).sort(), [
    'IF-FROMAGE-011|Kaasmeester BV|Kaasmeester BV',
    'IF-FROMAGE-012|Formaggio Supremo SRL|Formaggio Supremo SRL',
    'IF-FROMAGE-013||',
  ], 'each restricted interface on the production of its company; QuickBooks to SAP between two companies');
}

const VMWARE_CLUSTER = 'PAR-VSPHERE-CL01';
const VMWARE_HOSTS = ['PAR-ESX-01', 'PAR-ESX-02', 'PAR-ESX-05'];
const VMWARE_VMS = [
  'PAR-ERP-01', 'PAR-ERP-02', 'PAR-AD-01', 'PAR-SQL-01', 'PAR-VCENTER-01',
  'PAR-DB-01', 'PAR-APP-01', 'PAR-WEB-01', 'PAR-AD-02', 'PAR-SQL-02',
  'PAR-MON-01', 'PAR-BKP-01', 'PAR-HR-01',
];
const VMWARE_APPLICATIONS = [
  'SAP S/4HANA', 'SAP BW/4HANA', 'Fromage B2B Portal', 'QualityLab LIMS', 'CheeseTrack',
  'Sage X3', 'PRTG Network Monitor', 'Veeam Backup & Replication', 'VMware vSphere', 'Legacy HR System',
];
/** The name of the connection whose fixture ref is CONN-FROMAGE-005. */
const VMWARE_CONNECTION = 'Veeam backup of the vSphere cluster';

/**
 * The vSphere landscape the load leaves: one cluster of three hosts, the hosts on the shared
 * storage, the VMs carried by the cluster alone, the two isolated aging hosts, the vSphere server
 * rows and the Veeam connection. Then the impact of the array and of one host, the connection the
 * cluster members inherit, and the placement refusal of a host's `contains`.
 */
export async function checkVmwareLandscape(port: number, tenantId: string, host: string, token: string) {
  const clusterId = await vmwareAssetId(tenantId, VMWARE_CLUSTER);
  const idOf = (name: string) => vmwareAssetId(tenantId, name);

  const members: Array<{ name: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.name
       FROM asset_cluster_members m
       JOIN assets a ON a.tenant_id = m.tenant_id AND a.id = m.asset_id
      WHERE m.tenant_id = $1 AND m.cluster_id = $2
      ORDER BY a.name`, [tenantId, clusterId]));
  assert.deepEqual(members.map((row) => row.name), VMWARE_HOSTS, 'the three hosts of the vSphere cluster');

  const relations: Array<{ source: string; type: string; target: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT s.name AS source, r.relation_type AS type, t.name AS target
       FROM asset_relations r
       JOIN assets s ON s.tenant_id = r.tenant_id AND s.id = r.asset_id
       JOIN assets t ON t.tenant_id = r.tenant_id AND t.id = r.related_asset_id
      WHERE r.tenant_id = $1
      ORDER BY s.name, r.relation_type, t.name`, [tenantId]));
  const contains = relations.filter((row) => row.type === 'contains');
  const dependsOn = relations.filter((row) => row.type === 'depends_on');
  assert.deepEqual(
    dependsOn.map((row) => `${row.source}|${row.target}`),
    VMWARE_HOSTS.map((name) => `${name}|PAR-SAN-01`),
    'each cluster host depends on the shared array; the aging hosts depend on nothing',
  );
  assert.deepEqual(
    contains.filter((row) => row.source === VMWARE_CLUSTER).map((row) => row.target),
    [...VMWARE_VMS].sort(),
    'the 13 VMs of the vSphere cluster are contained by the cluster',
  );
  for (const member of VMWARE_HOSTS) {
    assert.deepEqual(contains.filter((row) => row.source === member), [], `${member} contains no VM`);
  }
  assert.deepEqual(contains.filter((row) => row.source === 'PAR-ESX-03').map((row) => row.target), ['PAR-ETL-01']);
  assert.deepEqual(contains.filter((row) => row.source === 'PAR-ESX-04').map((row) => row.target), ['PAR-ERP-QA-01']);

  const doubles: Array<{ asset: string; containers: string[] }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.name AS asset, array_agg(c.name ORDER BY c.name) AS containers
       FROM asset_relations r
       JOIN assets c ON c.tenant_id = r.tenant_id AND c.id = r.asset_id AND c.status <> 'retired'
       JOIN assets a ON a.tenant_id = r.tenant_id AND a.id = r.related_asset_id
      WHERE r.tenant_id = $1 AND r.relation_type = 'contains'
      GROUP BY a.id, a.name
     HAVING count(*) > 1`, [tenantId]));
  assert.deepEqual(doubles, [], 'no asset of the tenant has two containers in service');

  const vsphereRows: Array<{ asset: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.name AS asset
       FROM app_asset_assignments x
       JOIN assets a ON a.tenant_id = x.tenant_id AND a.id = x.asset_id
       JOIN app_instances i ON i.tenant_id = x.tenant_id AND i.id = x.app_instance_id
       JOIN applications ap ON ap.tenant_id = i.tenant_id AND ap.id = i.application_id
      WHERE x.tenant_id = $1 AND ap.name = 'VMware vSphere'
      ORDER BY a.name`, [tenantId]));
  assert.deepEqual(
    vsphereRows.map((row) => row.asset),
    ['PAR-ESX-03', 'PAR-ESX-04', 'PAR-VCENTER-01', VMWARE_CLUSTER].sort(),
    'VMware vSphere runs on the cluster, the vCenter appliance and the two aging hosts, never on the cluster hosts',
  );

  const technologyRows: Array<{ asset: string; technology: string; version: string | null; operating_system: boolean }> = await inTenant(tenantId, (m) => m.query(
    `SELECT a.name AS asset, t.name AS technology, v.label AS version, x.is_operating_system AS operating_system
       FROM asset_technologies x
       JOIN assets a ON a.tenant_id = x.tenant_id AND a.id = x.asset_id
       JOIN technologies t ON t.tenant_id = x.tenant_id AND t.id = x.technology_id
       LEFT JOIN technology_versions v ON v.tenant_id = x.tenant_id AND v.id = x.technology_version_id
      WHERE x.tenant_id = $1 AND a.name = ANY($2::text[])
      ORDER BY a.name, t.name, version`, [tenantId, [...VMWARE_HOSTS, 'PAR-VCENTER-01']]));
  const installations = (name: string) => technologyRows
    .filter((row) => row.technology === name)
    .map((row) => `${row.asset}|${row.version ?? ''}|${row.operating_system}`);
  assert.deepEqual(
    [installations('VMware vCenter Server'), installations('VMware vSphere')],
    [['PAR-VCENTER-01|8.0|false'], []],
    'VMware vCenter Server is a technology installed on the vCenter appliance only',
  );
  assert.deepEqual(
    installations('VMware ESXi'),
    VMWARE_HOSTS.map((name) => `${name}|8.0|true`),
    'the cluster hosts carry ESXi as their operating system',
  );

  const connectionRows: Array<{ source: string; destination: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT sa.name AS source, da.name AS destination
       FROM connections c
       LEFT JOIN assets sa ON sa.tenant_id = c.tenant_id AND sa.id = c.source_asset_id
       LEFT JOIN assets da ON da.tenant_id = c.tenant_id AND da.id = c.destination_asset_id
      WHERE c.tenant_id = $1 AND c.name = $2`, [tenantId, VMWARE_CONNECTION]));
  assert.deepEqual(connectionRows, [{ source: 'PAR-BKP-01', destination: VMWARE_CLUSTER }],
    'the Veeam connection links the backup server to the cluster');

  const impact = async (name: string) => {
    const answer = await request(port, { method: 'GET', path: `/assets/${await idOf(name)}/impact`, host, token });
    assert.equal(answer.status, 200, `impact of ${name}: ${JSON.stringify(answer.body)}`);
    return answer.body;
  };

  const san = await impact('PAR-SAN-01');
  assert.equal(san.totals.assets, 16, 'the three hosts and the 13 VMs fall with the array');
  assert.equal(san.totals.clusters, 2);
  assert.equal(san.totals.applications, VMWARE_APPLICATIONS.length);
  assert.deepEqual(
    san.clusters.map((row: any) => `${row.name}|${row.state}`).sort(),
    ['PAR-SQL-CL01|down', 'PAR-VSPHERE-CL01|down'],
    'both clusters lose every member',
  );
  const sanVsphere = san.clusters.find((row: any) => row.name === VMWARE_CLUSTER);
  assert.deepEqual([sanVsphere.members, sanVsphere.fallen_members], [3, 3]);
  assert.deepEqual(
    san.applications.map((row: any) => row.name).sort(),
    [...VMWARE_APPLICATIONS].sort(),
    'the applications of the 13 VMs and of the two clusters',
  );
  // The hosts carry ESXi: the array's fall takes vCenter Server with its appliance, which the
  // cluster contains, and not with the three hosts.
  const esxiImpact = san.technologies.find((row: any) => row.name === 'VMware ESXi');
  assert.ok(esxiImpact, 'the fallen hosts still carry ESXi');
  assert.deepEqual(esxiImpact.via.map((row: any) => row.name).sort(), [...VMWARE_HOSTS].sort());
  const vcenterImpact = san.technologies.find((row: any) => row.name === 'VMware vCenter Server');
  assert.ok(vcenterImpact, 'the vCenter appliance falls with the cluster and still carries its technology');
  assert.deepEqual(
    vcenterImpact.via.map((row: any) => row.name),
    ['PAR-VCENTER-01'],
    'vCenter Server falls with its appliance only',
  );
  assert.deepEqual(
    san.assets.filter((row: any) => row.depth > 0).map((row: any) => row.name).sort(),
    [...VMWARE_HOSTS, ...VMWARE_VMS].sort(),
  );
  for (const name of ['PAR-ESX-03', 'PAR-ESX-04', 'PAR-ETL-01', 'PAR-ERP-QA-01']) {
    assert.ok(!san.assets.some((row: any) => row.name === name), `${name} stays out of the array impact`);
  }

  const esx = await impact('PAR-ESX-01');
  assert.equal(esx.totals.assets, 0, 'one host falling takes no VM: the cluster carries them');
  assert.equal(esx.clusters.length, 1);
  assert.deepEqual(
    esx.clusters.map((row: any) => `${row.name}|${row.state}|${row.members}|${row.fallen_members}`),
    [`${VMWARE_CLUSTER}|degraded|3|1`],
  );
  assert.deepEqual(esx.applications, [], 'no application runs on the host itself');

  const esx01 = await idOf('PAR-ESX-01');
  const byServer = await request(port, { method: 'GET', path: `/connections/by-server/${esx01}`, host, token });
  assert.equal(byServer.status, 200, JSON.stringify(byServer.body));
  const connection = (byServer.body.items as any[]).find((item) => item.name === VMWARE_CONNECTION);
  assert.ok(connection, 'the Veeam connection is on PAR-ESX-01 through its cluster');
  assert.equal(connection.inherited, true);
  assert.deepEqual(connection.via_clusters.map((via: any) => via.name), [VMWARE_CLUSTER]);

  const erp01 = await idOf('PAR-ERP-01');
  const refused = await request(port, {
    method: 'POST',
    path: `/assets/${esx01}/relations`,
    host,
    token,
    body: { relations: [{ related_asset_id: erp01, relation_type: 'contains' }] },
  });
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(refused.body.code, 'placement_inherited', 'a host cannot take a VM its cluster contains');
}

async function vmwareAssetId(tenantId: string, name: string): Promise<string> {
  const [row] = await inTenant(tenantId, (m) => m.query(
    `SELECT id FROM assets WHERE tenant_id = $1 AND name = $2`, [tenantId, name]));
  assert.ok(row?.id, `asset '${name}' exists`);
  return String(row.id);
}

const OLD_CLUSTER_NOTES = 'vSphere cluster of PAR-ESX-01 and PAR-ESX-02 — HA and DRS';
const OLD_SAN_NOTES = 'NetApp FAS2750 — 50TB usable, primary SAN for all VMs';
const NEW_CLUSTER_NOTES = 'Paris vSphere cluster (HA and DRS), managed by PAR-VCENTER-01 — its VMs move between the hosts';
const NEW_SAN_NOTES = 'NetApp FAS2750 — 50TB usable, shared storage of the Paris vSphere cluster hosts';

/**
 * After a load, every currency in use has a rate, and USD of years N-1 through
 * N+2 carries the documented manual rate (the sources are closed in this spec).
 * N+2 is the last year contract amounts are read for.
 */
export async function checkExchangeRates(port: number, host: string, token: string) {
  const year = new Date().getFullYear();
  const missing = await request(port, { method: 'GET', path: '/currency/rates/missing', host, token });
  assert.equal(missing.status, 200, JSON.stringify(missing.body));
  assert.deepEqual(missing.body?.items, [], 'no amount is left out for lack of an exchange rate');

  const matrix = await request(port, { method: 'GET', path: '/currency/rates', host, token });
  assert.equal(matrix.status, 200, JSON.stringify(matrix.body));
  for (const fiscalYear of [year - 1, year, year + 1, year + 2]) {
    const row = (matrix.body?.rates ?? []).find((item: { fiscalYear?: number }) => item.fiscalYear === fiscalYear);
    assert.ok(row, `a rate set for ${fiscalYear}`);
    assert.equal(row.rates?.USD, 0.9, `USD ${fiscalYear} uses the documented manual rate`);
    assert.equal(row.rateSources?.USD, 'manual', `USD ${fiscalYear} was stored by hand`);
  }
}

/** The two notes the fixture replaces: only the old value is overwritten. */
export async function checkVmwareNotes(tenantId: string) {
  const rows: Array<{ name: string; notes: string | null }> = await inTenant(tenantId, (m) => m.query(
    `SELECT name, notes FROM assets
      WHERE tenant_id = $1 AND name IN ('PAR-VSPHERE-CL01', 'PAR-SAN-01')
      ORDER BY name`, [tenantId]));
  assert.deepEqual(Object.fromEntries(rows.map((row) => [row.name, row.notes])), {
    'PAR-SAN-01': NEW_SAN_NOTES,
    'PAR-VSPHERE-CL01': NEW_CLUSTER_NOTES,
  }, 'the notes of the cluster and the array are the new ones');
}

/** The state of a tenant built before this lot: no third host, old notes, a host link to a VM of the cluster, vSphere on the hosts, no dependency. */
export async function simulateOlderVmwareState(tenantId: string) {
  await inTenant(tenantId, async (m) => {
    await m.query(`DELETE FROM assets WHERE tenant_id = $1 AND name = 'PAR-ESX-05'`, [tenantId]);
    await m.query(`DELETE FROM connections WHERE tenant_id = $1 AND name = $2`, [tenantId, VMWARE_CONNECTION]);
    await m.query(`UPDATE assets SET notes = $2 WHERE tenant_id = $1 AND name = 'PAR-VSPHERE-CL01'`, [tenantId, OLD_CLUSTER_NOTES]);
    await m.query(`UPDATE assets SET notes = $2 WHERE tenant_id = $1 AND name = 'PAR-SAN-01'`, [tenantId, OLD_SAN_NOTES]);
    await m.query(
      `INSERT INTO asset_relations (tenant_id, asset_id, related_asset_id, relation_type)
       SELECT $1, h.id, v.id, 'contains'
         FROM assets h, assets v
        WHERE h.tenant_id = $1 AND h.name = 'PAR-ESX-01' AND v.tenant_id = $1 AND v.name = 'PAR-ERP-01'`,
      [tenantId],
    );
    // The fixture used to install vSphere, one entry of the catalog then, on the cluster hosts and the
    // vCenter appliance; the loader removes those links.
    await m.query(`UPDATE technologies SET catalog_key = 'vsphere', name = 'VMware vSphere' WHERE tenant_id = $1 AND catalog_key = 'vcenter'`, [tenantId]);
    await m.query(
      `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, source)
       SELECT $1, h.id, link.technology_id, link.technology_version_id, 'manual'
         FROM assets h
         JOIN assets vc ON vc.tenant_id = $1 AND vc.name = 'PAR-VCENTER-01'
         JOIN asset_technologies link ON link.tenant_id = $1 AND link.asset_id = vc.id
         JOIN technologies t ON t.tenant_id = $1 AND t.id = link.technology_id AND t.catalog_key = 'vsphere'
        WHERE h.tenant_id = $1 AND h.name IN ('PAR-ESX-01', 'PAR-ESX-02')`,
      [tenantId],
    );
    await m.query(`DELETE FROM asset_relations WHERE tenant_id = $1 AND relation_type = 'depends_on'`, [tenantId]);
  });
}

/**
 * The loader run as a child of this process: a synchronous spawn would block the API that serves it.
 * The demo service's own spawn is left alone, so the captured loader environment stays the one of
 * the first load.
 */
export function runLoader(env: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(FIXTURES, 'setup-tenant.mjs'), '--server-mode'], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`the loader did not end in ten minutes\n${stdout}\n${stderr}`));
    }, 600_000);
    child.stdout!.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr!.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`the loader ended with code ${code}\n${stdout}\n${stderr}`));
    });
  });
}

/** What a second load must leave alone, compared by names, with the audit rows of the relations and memberships. */
export async function vmwareSnapshot(tenantId: string) {
  return inTenant(tenantId, async (m) => {
    const relations: Array<{ source: string; type: string; target: string }> = await m.query(
      `SELECT s.name AS source, r.relation_type AS type, t.name AS target
         FROM asset_relations r
         JOIN assets s ON s.tenant_id = r.tenant_id AND s.id = r.asset_id
         JOIN assets t ON t.tenant_id = r.tenant_id AND t.id = r.related_asset_id
        WHERE r.tenant_id = $1
        ORDER BY s.name, r.relation_type, t.name`, [tenantId]);
    const members: Array<{ cluster: string; member: string }> = await m.query(
      `SELECT c.name AS cluster, a.name AS member
         FROM asset_cluster_members x
         JOIN assets c ON c.tenant_id = x.tenant_id AND c.id = x.cluster_id
         JOIN assets a ON a.tenant_id = x.tenant_id AND a.id = x.asset_id
        WHERE x.tenant_id = $1
        ORDER BY c.name, a.name`, [tenantId]);
    const assignments: Array<{ asset: string; application: string; environment: string; role: string }> = await m.query(
      `SELECT a.name AS asset, ap.name AS application, i.environment, x.role
         FROM app_asset_assignments x
         JOIN assets a ON a.tenant_id = x.tenant_id AND a.id = x.asset_id
         JOIN app_instances i ON i.tenant_id = x.tenant_id AND i.id = x.app_instance_id
         JOIN applications ap ON ap.tenant_id = i.tenant_id AND ap.id = i.application_id
        WHERE x.tenant_id = $1
        ORDER BY a.name, ap.name, i.environment, x.role`, [tenantId]);
    const technologies: Array<{ asset: string; technology: string; version: string }> = await m.query(
      `SELECT a.name AS asset, t.name AS technology, coalesce(v.label, '') AS version
         FROM asset_technologies x
         JOIN assets a ON a.tenant_id = x.tenant_id AND a.id = x.asset_id
         JOIN technologies t ON t.tenant_id = x.tenant_id AND t.id = x.technology_id
         LEFT JOIN technology_versions v ON v.tenant_id = x.tenant_id AND v.id = x.technology_version_id
        WHERE x.tenant_id = $1
        ORDER BY a.name, t.name, version`, [tenantId]);
    const connections: Array<{ name: string; source: string; destination: string }> = await m.query(
      `SELECT c.name, coalesce(sa.name, c.source_entity_code, '') AS source,
              coalesce(da.name, c.destination_entity_code, '') AS destination
         FROM connections c
         LEFT JOIN assets sa ON sa.tenant_id = c.tenant_id AND sa.id = c.source_asset_id
         LEFT JOIN assets da ON da.tenant_id = c.tenant_id AND da.id = c.destination_asset_id
        WHERE c.tenant_id = $1
        ORDER BY c.name, source, destination`, [tenantId]);
    const audit: Array<{ table_name: string; n: number }> = await m.query(
      `SELECT table_name, count(*)::int AS n
         FROM audit_log
        WHERE tenant_id = $1 AND table_name IN ('asset_relations', 'asset_cluster_members')
        GROUP BY table_name
        ORDER BY table_name`, [tenantId]);
    return {
      relations: relations.map((row) => `${row.source}|${row.type}|${row.target}`),
      members: members.map((row) => `${row.cluster}|${row.member}`),
      assignments: assignments.map((row) => `${row.asset}|${row.application}|${row.environment}|${row.role}`),
      technologies: technologies.map((row) => `${row.asset}|${row.technology}|${row.version}`),
      connections: connections.map((row) => `${row.name}|${row.source}|${row.destination}`),
      audit: audit.map((row) => `${row.table_name}:${row.n}`),
    };
  });
}

/**
 * The incident register of the data set: ten rows in their order, six reviews on the five
 * headings of the model, the journal of the B2B portal, the SAP close and the LIMS signed by
 * their people and backdated, the three corrective tasks, and no incident on a cluster.
 */
/**
 * The year the loader gives the incidents: the current one once their last day (19 October) is
 * past, the previous one before, so that they never lie in the future.
 */
function incidentYear(): number {
  const year = new Date().getFullYear();
  return localTodayYmd() > `${year}-10-19` ? year : year - 1;
}

export async function checkIncidents(tenantId: string) {
  const incidents: Array<{ item_number: number; title: string; status: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT item_number, title, status FROM incidents WHERE tenant_id = $1 ORDER BY item_number`,
    [tenantId],
  ));
  assert.equal(incidents.length, 10, 'ten incidents, no row added or removed');
  const [last] = await inTenant(tenantId, (m) => m.query(
    `SELECT GREATEST(
              (SELECT max(GREATEST(started_at, detected_at, resolved_at, closed_at, authority_notified_at)) FROM incidents WHERE tenant_id = $1),
              (SELECT max(occurred_at) FROM incident_entries WHERE tenant_id = $1)) AS at`,
    [tenantId],
  ));
  assert.ok(new Date(last.at).getTime() < Date.now(), `the incidents lie in the past (last event ${new Date(last.at).toISOString()})`);
  assert.equal(incidents[3]?.title, B2B_INCIDENT, 'INC-4 is the B2B portal');
  assert.equal(incidents[3]?.status, 'closed');
  assert.equal(incidents[8]?.title, 'Lab results cannot be saved in QualityLab LIMS', 'INC-9 is the LIMS');
  assert.equal(incidents[8]?.status, 'in_progress');

  const reviews: Array<{ title: string; content_markdown: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT i.title, d.content_markdown
       FROM incidents i
       JOIN integrated_document_bindings b
         ON b.tenant_id = i.tenant_id AND b.source_entity_type = 'incidents'
        AND b.source_entity_id = i.id AND b.slot_key = 'review'
       JOIN documents d ON d.id = b.document_id AND d.tenant_id = b.tenant_id
      WHERE i.tenant_id = $1 AND i.title = ANY($2::text[])`,
    [tenantId, REVIEWED_INCIDENTS],
  ));
  const headings = (markdown: string) =>
    markdown.split(/\r?\n/).filter((line) => /^##\s+/.test(line)).map((line) => line.replace(/^##\s+/, '').trim());
  for (const title of REVIEWED_INCIDENTS) {
    const review = reviews.find((row) => row.title === title);
    assert.ok(review, `${title}: the review is filled`);
    assert.deepEqual(headings(review.content_markdown), INCIDENT_REVIEW_HEADINGS, `${title}: the five headings of the model`);
    assert.ok(!/^##\s+(Summary|Actions)\s*$/m.test(review.content_markdown), `${title}: no four-part heading`);
  }
  assert.match(reviews.find((row) => row.title === REVIEWED_INCIDENTS[5])!.content_markdown, /Under investigation/, 'the LIMS root cause is still under investigation');

  const entries: Array<{
    item_number: number;
    title: string;
    kind: string;
    content: string | null;
    occurred_paris: string;
    author_email: string | null;
    changed_fields: any;
  }> = await inTenant(tenantId, (m) => m.query(
    `SELECT i.item_number, i.title, e.kind, e.content,
            to_char(e.occurred_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD HH24:MI') AS occurred_paris,
            lower(u.email) AS author_email, e.changed_fields
       FROM incident_entries e
       JOIN incidents i ON i.id = e.incident_id AND i.tenant_id = e.tenant_id
       LEFT JOIN users u ON u.id = e.author_id AND u.tenant_id = e.tenant_id
      WHERE e.tenant_id = $1
        AND i.title = ANY($2::text[])
        AND e.kind IN ('note', 'status_change', 'severity_change')
      ORDER BY i.item_number, e.occurred_at, e.created_at`,
    [tenantId, ['B2B portal down: database disk full', 'SAP month-end close slowed down by host memory contention', 'Lab results cannot be saved in QualityLab LIMS']],
  ));
  const journal = fixtureRows('32-incident-journal.csv');
  assert.equal(entries.length, journal.length, 'every journal row imported');
  // The entries are backdated: each keeps its journal time, moved with the incidents, not the load time.
  const yearShift = incidentYear() - 2026;
  const journalTimes = journal.map((line) => {
    const at = line.split(';')[2].trim();
    return `${Number(at.slice(0, 4)) + yearShift}${at.slice(4)}`;
  });
  assert.deepEqual(entries.map((entry) => entry.occurred_paris).sort(), journalTimes.sort(), 'the entries keep the journal times');
  const knownAuthors = new Set(fixtureRows('10-users.csv').map((line) => line.split(';')[0].trim().toLowerCase()));
  for (const entry of entries) {
    assert.ok(knownAuthors.has(String(entry.author_email)), `${entry.title}: ${entry.author_email} is one of the incident people`);
  }
  const b2b = entries.filter((entry) => entry.item_number === 4);
  assert.ok(b2b.some((entry) => entry.kind === 'note' && entry.author_email === 'isabelle.moreau@fromage-co.example'), 'the reporter wrote a note');
  assert.ok(b2b.some((entry) => entry.kind === 'note' && entry.author_email === 'amelie.rousseau@fromage-co.example'), 'the application owner wrote a note');
  assert.deepEqual(
    b2b.filter((entry) => entry.kind === 'status_change').map((entry) => `${entry.changed_fields.status.from}->${entry.changed_fields.status.to}`),
    ['open->in_progress', 'in_progress->resolved'],
    'the B2B status story',
  );
  assert.deepEqual(b2b.find((entry) => entry.kind === 'severity_change')?.changed_fields, { severity: { from: 'major', to: 'critical' } });
  assert.ok(entries.some((entry) => entry.item_number === 3 && entry.kind === 'severity_change' && entry.author_email === 'pierre.martin@fromage-co.example'));
  assert.ok(entries.some((entry) => entry.item_number === 9 && entry.kind === 'status_change' && entry.changed_fields.status.to === 'in_progress'));

  const tasks: Array<{
    item_number: number;
    title: string;
    status: string;
    due_date: string;
    assignee_email: string | null;
    related_object_type: string;
  }> = await inTenant(tenantId, (m) => m.query(
    `SELECT i.item_number, t.title, t.status, to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
            lower(u.email) AS assignee_email, t.related_object_type
       FROM tasks t
       JOIN incidents i ON i.id = t.related_object_id AND i.tenant_id = t.tenant_id
       LEFT JOIN users u ON u.id = t.assignee_user_id AND u.tenant_id = t.tenant_id
      WHERE t.tenant_id = $1 AND t.related_object_type = 'incident'
      ORDER BY i.item_number`,
    [tenantId],
  ));
  assert.deepEqual(tasks.map((task) => task.item_number), [2, 3, 4], 'the phishing, SAP and B2B corrective tasks');
  assert.deepEqual(tasks.map((task) => task.assignee_email), [
    'lucas.bernard@fromage-co.example',
    'pierre.martin@fromage-co.example',
    'marc.petit@fromage-co.example',
  ]);
  const year = incidentYear();
  assert.deepEqual(tasks.map((task) => task.due_date), [`${year}-04-30`, `${year}-11-30`, `${year}-12-31`]);
  assert.deepEqual(tasks.map((task) => task.status), ['done', 'in_progress', 'open']);

  const clusters = await tenantCount(
    tenantId,
    `SELECT count(*) AS n
       FROM incident_assets ia
       JOIN assets a ON a.id = ia.asset_id AND a.tenant_id = ia.tenant_id
      WHERE ia.tenant_id = $1 AND a.is_cluster`,
  );
  assert.equal(clusters, 0, 'no incident linked to a cluster');
}

/** The Costs tabs as the trial administrator reads them, also after a repeat load. */
async function checkPortfolioCosts(port: number, host: string, token: string, language: string) {
  const get = async <T>(path: string): Promise<T> => {
    const result = await request(port, { method: 'GET', path: `/portfolio/${path}`, host, token });
    assert.equal(result.status, 200, `${language}: ${path} (${result.status})`);
    return result.body;
  };
  const rates = await get<CostRates>('cost-rates');
  assert.equal(rates.employment_types.length, 4);
  assert.equal(rates.contributors.length, 2);

  const workday = await get<ProjectCosts>('projects/PRJ-5/costs');
  const store = await get<ProjectCosts>('projects/PRJ-3/costs');
  const grading = await get<RecordCosts>('requests/REQ-1/costs');
  assert.equal(workday.lines.length, 4);
  const external = workday.employment_types.find((type) => type.name === 'External');
  const contractors = workday.blocks.find((block) => block.employment_type_id === external?.id)?.people ?? [];
  assert.equal(contractors.length, 2);
  const year = new Date().getFullYear();
  for (const [name, rate, lineNumber] of [['Jan', 880, 111], ['Luca', 1050, 112]] as const) {
    const person = contractors.find((p) => p.first_name === name);
    const line = workday.lines.find((entry) => entry.item_number === lineNumber);
    assert.ok(person?.covered && person.rate_origin === 'contributor');
    assert.equal(person.daily_rate, rate);
    assert.ok(line);
    assert.deepEqual(line.covered_user_ids, [person.user_id]);
    const preview = await request(port, {
      method: 'POST', host, token, body: { user_id: person.user_id },
      path: `/portfolio/projects/PRJ-5/costs/lines/${line.id}/effort/preview`,
    });
    assert.equal(preview.status, 201);
    assert.equal(preview.body.funded_days, 48);
    assert.equal(line.years.find(row => row.year === year - 1)?.line_amount, name === 'Jan' ? 180000 : 152000);
    for (const row of preview.body.years) {
      assert.equal(row.funded_days, row.year === year - 1 ? 16 : row.year === year ? 32 : 0);
    }
    assert.ok(Math.abs(person.years.reduce((sum, row) => sum + row.estimate_days, 0) - 48) < 0.02);
    for (const row of line.years) {
      const days = row.year === year - 1 ? 16 : row.year === year ? 32 : 0;
      assert.deepEqual(row.share, days ? { amount: days * rate } : { pct: 0 });
    }
    assert.equal(line.years.reduce((sum, row) => sum + row.amount, 0), 48 * rate);
    for (const measure of ['estimate', 'at_completion'] as const) {
      const time: number = person.years.reduce((sum, row) => sum + row[measure], 0);
      const rest: number = line.years.reduce((sum, row) => sum + (row.counted?.[measure] ?? row.amount), 0);
      // The service rounds each year's time to whole euros before subtracting it from the line.
      assert.ok(Math.abs(time - 48 * rate) <= 1, `${name}: forty-eight days in ${measure}`);
      assert.equal(time + rest, Math.max(time, 48 * rate), `${name}: no double counting in ${measure}`);
    }
  }
  const shared = store.lines[0];
  assert.equal(grading.lines[0].id, shared.id);
  assert.ok(grading.lines[0].years.some((row) => row.pct === 5 && row.amount === 21000));
  assert.equal(grading.totals.reduce((sum, row) => sum + row.estimate, 0), 90 * 480 + 21000);
  assert.ok(shared.years.some((row) => row.pct === 30 && row.amount > 0));
  const staff = workday.lines.find((line) => line.id === shared.id);
  assert.ok(staff);
  assert.ok(staff.years.some((row) => row.pct === 10 && row.amount > 0));
  assert.ok(staff.years.some((row) => row.amount === 30000));

  assert.equal(workday.budget.state, 'frozen');
  assert.equal(workday.budget.incomplete, null);
  // HCM, shared staffing, 82 internal days and 48 days per contractor. Up to one euro per person
  // from rounding their time over the project's two or three fiscal years.
  const budget = 230000 + 72000 + 82 * 480 + 48 * (880 + 1050);
  assert.ok(Math.abs(workday.budget.baseline.total - budget) <= 4);
  assert.ok(Math.abs(workday.totals.reduce((sum, row) => sum + row.at_completion, 0) - (budget + 12000)) <= 4);
  assert.deepEqual(workday.items.map((item) => item.label), [await datasetText(language, 'Workday payroll training')]);
  assert.ok(workday.items[0].category_id);
  assert.ok(workday.budget.variance?.causes.some((cause) => cause.kind === 'item' && cause.amount === 12000));
  const time = await get<Array<{ logged_at: string }>>('projects/PRJ-5/time-entries');
  // The month of the load has no time yet on its first days.
  assert.ok(new Set(time.map((entry) => entry.logged_at.slice(0, 7))).size >= 5);
  assert.equal(workday.totals.reduce((sum, row) => sum + row.actual, 0), 30 * (880 + 1050) + 42 * 480);

  const cave = await get<ProjectCosts>('projects/PRJ-16/costs');
  const demand = await get<RecordCosts>('requests/REQ-3/costs');
  assert.equal(cave.budget.state, 'frozen');
  assert.equal(cave.budget.baseline.kind, 'first');
  assert.equal(cave.budget.incomplete, null);
  assert.equal(cave.budget.baseline.lines[0].id, demand.lines[0].id);
  assert.ok(cave.budget.baseline.total > 65000, 'the frozen budget includes the line and estimated time');
  assert.equal(cave.totals.reduce((sum, row) => sum + row.actual, 0), 108 * 480);
}

/** Counts that a second load of the portfolio story must leave unchanged. */
export async function portfolioFingerprint(tenantId: string): Promise<Record<string, number | string>> {
  const [row] = await inTenant(tenantId, (m) => m.query(
    `SELECT
       (SELECT count(*)::int FROM portfolio_requests WHERE tenant_id = $1) AS requests,
       (SELECT count(*)::int FROM portfolio_request_projects WHERE tenant_id = $1) AS links,
       (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1 AND name = 'Cave Climate Digital Twin') AS cave_projects,
       (SELECT count(*)::int FROM tasks t
          JOIN portfolio_projects p ON p.id = t.related_object_id AND p.tenant_id = t.tenant_id
         WHERE t.tenant_id = $1 AND t.related_object_type = 'project' AND p.name = 'Cave Climate Digital Twin') AS cave_tasks,
       (SELECT count(*)::int FROM portfolio_project_phases ph
          JOIN portfolio_projects p ON p.id = ph.project_id AND p.tenant_id = ph.tenant_id
         WHERE ph.tenant_id = $1 AND p.name = 'Cave Climate Digital Twin') AS cave_phases,
       (SELECT count(*)::int FROM portfolio_project_time_entries e
          JOIN portfolio_projects p ON p.id = e.project_id AND p.tenant_id = e.tenant_id
         WHERE e.tenant_id = $1 AND p.name = 'Cave Climate Digital Twin') AS project_time,
       (SELECT count(*)::int FROM task_time_entries e
          JOIN tasks t ON t.id = e.task_id AND t.tenant_id = e.tenant_id
          JOIN portfolio_projects p ON p.id = t.related_object_id AND p.tenant_id = t.tenant_id
         WHERE t.tenant_id = $1 AND t.related_object_type = 'project' AND p.name = 'Cave Climate Digital Twin') AS task_time,
       (SELECT count(*)::int FROM portfolio_team_member_configs WHERE tenant_id = $1) AS contributors,
       (SELECT COALESCE(sum(project_availability), 0)::float FROM portfolio_team_member_configs WHERE tenant_id = $1) AS availability,
       (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1 AND priority_score IS NOT NULL) AS scored_projects,
       (SELECT count(*)::int FROM portfolio_project_dependencies WHERE tenant_id = $1) AS dependencies,
       (SELECT count(*)::int FROM portfolio_project_team WHERE tenant_id = $1) AS project_team,
       (SELECT count(*)::int FROM portfolio_request_team WHERE tenant_id = $1) AS request_team,
       (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1) AS projects,
       (SELECT count(*)::int FROM portfolio_project_time_entries WHERE tenant_id = $1)
         + (SELECT count(*)::int FROM task_time_entries WHERE tenant_id = $1) AS time_entries,
       (SELECT count(*)::int FROM portfolio_project_milestones WHERE tenant_id = $1) AS milestones,
       (SELECT count(*)::int FROM portfolio_skills WHERE tenant_id = $1) AS skills,
       (SELECT count(*)::int FROM portfolio_roadmap_versions WHERE tenant_id = $1) AS roadmap_versions,
       (SELECT string_agg(item_number || ' ' || planned_start || ' ' || planned_end, ', ' ORDER BY item_number)
          FROM portfolio_projects WHERE tenant_id = $1) AS project_dates,
       (SELECT count(*)::int FROM department_metrics WHERE tenant_id = $1) AS department_headcounts`,
    [tenantId],
  ));
  return row;
}

/**
 * The portfolio first steps: every request scored and contrasted, the best one
 * converted into a full project, and a contributor profile behind every capacity line.
 * The roadmap's inputs: every open project scored and in the default mode (together), four
 * dependencies, two deadlines and a "not before", people named on two requests, and one
 * contributor card left at the default availability, without a team.
 */
/**
 * The board, the version in force and a simulation nobody changed give every project the same dates,
 * whatever the day of the load. Two promised ends are earlier than the version holds: E-invoicing
 * 2026 (three weeks) and Endpoint Compliance Automation (five).
 */
async function checkRoadmapInForce(port: number, host: string, token: string) {
  const call = async (method: string, path: string, body?: unknown) => {
    const result = await request(port, { method, path: `/portfolio/planning/roadmap${path}`, host, token, body });
    assert.ok(result.status === 200 || result.status === 201, `${path || 'the board'} (${result.status} ${JSON.stringify(result.body)})`);
    return result.body;
  };
  type Dated = { id: string; ref: string; start: string; end: string };
  const board: Array<Dated & { plannedStart: string; plannedEnd: string; againstCurrent: { code: string; weeks: number } }> = (await call('GET', '')).projects;
  const { versions, snapshot }: { versions: Array<{ number: number }>; snapshot: { projects: Dated[] } } = await call('GET', '/versions?version=2');
  const simulated: Dated[] = (await call('POST', '/propose', {})).projects;
  assert.deepEqual(versions.map((version) => version.number), [2, 1, 0], 'two saved versions, and the state before');
  assert.equal(board.length, 19, 'the open projects');
  const ends = (rows: Dated[]) => Object.fromEntries(rows.map((row) => [row.id, row.end]));
  const inForce = new Map(snapshot.projects.map((project) => [project.id, project]));
  assert.deepEqual(ends(simulated), ends(snapshot.projects), 'a simulation nobody changed ends as the version in force');
  assert.deepEqual(ends(board), ends(snapshot.projects), 'the board calculates the ends of the version in force');
  for (const project of board) assert.equal(project.plannedStart, inForce.get(project.id)?.start, `${project.ref} starts as in the version in force`);
  assert.deepEqual(
    board.filter((project) => project.plannedEnd !== inForce.get(project.id)?.end).map((project) => [project.ref, project.againstCurrent.code, project.againstCurrent.weeks]).sort(),
    [['PRJ-14', 'late', 5], ['PRJ-15', 'late', 3]],
    'the two promised ends, and no other, differ from the version in force',
  );
}

/** The two projects that ended before the budget years have a past: phases, milestones, time and costs. */
async function checkPastProjects(tenantId: string) {
  const rows = await inTenant(tenantId, (m) => m.query(
    `SELECT p.item_number AS number, p.actual_effort_it::float AS it, p.actual_effort_business::float AS business,
            (SELECT count(*)::int FROM portfolio_project_phases x WHERE x.tenant_id = p.tenant_id AND x.project_id = p.id AND x.status = 'completed') AS phases,
            (SELECT count(*)::int FROM portfolio_project_milestones x WHERE x.tenant_id = p.tenant_id AND x.project_id = p.id AND x.status = 'achieved') AS milestones,
            (SELECT count(*)::int FROM portfolio_cost_items x WHERE x.tenant_id = p.tenant_id AND x.project_id = p.id) AS costs,
            (SELECT count(*)::int FROM portfolio_project_time_entries e WHERE e.tenant_id = p.tenant_id AND e.project_id = p.id
                AND (e.logged_at::date < p.actual_start OR e.logged_at::date > p.actual_end)) AS outside
       FROM portfolio_projects p WHERE p.tenant_id = $1 AND p.item_number <= 2 ORDER BY 1`,
    [tenantId],
  ));
  assert.deepEqual(rows, [
    { number: 1, it: 100, business: 30, phases: 3, milestones: 2, costs: 1, outside: 0 },
    { number: 2, it: 45, business: 20, phases: 2, milestones: 1, costs: 1, outside: 0 },
  ]);
  const linked = await tenantCount(tenantId, `SELECT count(DISTINCT project_id) AS n FROM application_projects WHERE tenant_id = $1`);
  assert.equal(linked, 20, 'every project but two is linked to the applications it changes');
}

export async function checkPortfolioStory(port: number, host: string, token: string, tenantId: string): Promise<Record<string, number | string>> {
  const requests: Array<{ name: string; status: string; priority_score: string | null; criteria: number }> = await inTenant(tenantId, (m) => m.query(
    `SELECT name, status, priority_score::text AS priority_score,
            (SELECT count(*)::int FROM jsonb_object_keys(COALESCE(criteria_values, '{}'::jsonb))) AS criteria
       FROM portfolio_requests
      WHERE tenant_id = $1
      ORDER BY name`,
    [tenantId],
  ));
  assert.deepEqual(requests.map((row) => row.name), [
    'AI Cheese Grading',
    'Automated Warehouse Inventory',
    'Cave Climate Digital Twin',
    'Smart Packaging Automation',
  ]);
  const scores = requests.map((row) => Number(row.priority_score));
  assert.ok(scores.every((score) => Number.isFinite(score)), `a request has no priority score (${JSON.stringify(requests)})`);
  assert.equal(new Set(scores).size, scores.length, `the scores are not contrasted (${scores.join(', ')})`);
  for (const row of requests) assert.equal(row.criteria, 8, `${row.name} has ${row.criteria} criteria`);
  const cave = requests.find((row) => row.name === 'Cave Climate Digital Twin')!;
  assert.equal(cave.status, 'converted');
  assert.ok(scores.every((score) => Number(cave.priority_score) >= score), 'the converted request is the best scored');

  // The day the project route checks time entries against, not the database clock.
  const today = localTodayYmd();
  const [project] = await inTenant(tenantId, (m) => m.query(
    `SELECT p.id, p.status,
            p.estimated_effort_it::float AS estimated_it,
            p.estimated_effort_business::float AS estimated_business,
            p.actual_effort_it::float AS actual_it,
            p.actual_effort_business::float AS actual_business,
            (SELECT count(*)::int FROM portfolio_request_projects rp WHERE rp.project_id = p.id AND rp.tenant_id = p.tenant_id) AS links,
            (SELECT count(*)::int FROM tasks t WHERE t.tenant_id = p.tenant_id AND t.related_object_type = 'project' AND t.related_object_id = p.id) AS tasks,
            (SELECT count(*)::int FROM tasks t WHERE t.tenant_id = p.tenant_id AND t.related_object_type = 'project' AND t.related_object_id = p.id
               AND t.status NOT IN ('done', 'cancelled') AND t.due_date < $2::date) AS overdue,
            (SELECT count(*)::int FROM portfolio_project_phases ph WHERE ph.project_id = p.id AND ph.tenant_id = p.tenant_id) AS phases,
            (SELECT count(*)::int FROM portfolio_project_team tm WHERE tm.project_id = p.id AND tm.tenant_id = p.tenant_id AND tm.role = 'it_team') AS it_team,
            (SELECT count(*)::int FROM portfolio_project_team tm WHERE tm.project_id = p.id AND tm.tenant_id = p.tenant_id AND tm.role = 'business_team') AS business_team,
            (SELECT count(*)::int FROM application_projects ap WHERE ap.project_id = p.id AND ap.tenant_id = p.tenant_id) AS applications,
            (SELECT count(*)::int FROM portfolio_project_opex o WHERE o.project_id = p.id AND o.tenant_id = p.tenant_id) AS budget_lines,
            (SELECT count(*)::int FROM portfolio_project_time_entries e WHERE e.project_id = p.id AND e.tenant_id = p.tenant_id) AS project_time,
            (SELECT count(*)::int FROM task_time_entries e
               JOIN tasks t ON t.id = e.task_id AND t.tenant_id = e.tenant_id
              WHERE t.related_object_id = p.id AND t.related_object_type = 'project' AND t.tenant_id = p.tenant_id) AS task_time
       FROM portfolio_projects p
      WHERE p.tenant_id = $1 AND p.name = 'Cave Climate Digital Twin'`,
    [tenantId, today],
  ));
  assert.ok(project, 'the converted request has its project');
  assert.equal(project.links, 1);
  assert.equal(project.status, 'in_progress');
  assert.ok(project.estimated_it > 0 && project.estimated_business > 0, 'planned effort');
  assert.ok(project.actual_it > 0 && project.actual_business > 0, 'consumed effort');
  assert.ok(project.tasks >= 6, `${project.tasks} tasks`);
  // The portfolio is dated from the week of the load: 'Model cave airflow and temperature' was due
  // ten days before it.
  assert.ok(project.overdue >= 1, 'one task is overdue');
  assert.ok(project.phases >= 4, `${project.phases} phases`);
  assert.ok(project.it_team >= 1 && project.business_team >= 1, 'both teams');
  assert.ok(project.applications >= 1, 'an application');
  assert.ok(project.budget_lines >= 1, 'a budget line');
  assert.ok(project.project_time >= 1 && project.task_time >= 1, 'time on the project and on its tasks');

  const [roadmap] = await inTenant(tenantId, (m) => m.query(
    `SELECT
       (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1 AND status NOT IN ('done', 'cancelled') AND priority_score IS NULL) AS unscored,
       (SELECT count(*)::int FROM portfolio_project_dependencies WHERE tenant_id = $1) AS dependencies,
       (SELECT count(DISTINCT request_id)::int FROM portfolio_request_team WHERE tenant_id = $1) AS requests_with_people,
       (SELECT count(*)::int FROM portfolio_team_member_configs WHERE tenant_id = $1 AND project_availability = 5) AS at_default,
       (SELECT count(*)::int FROM portfolio_team_member_configs WHERE tenant_id = $1 AND team_id IS NULL) AS without_team,
       (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1 AND deadline IS NOT NULL) AS deadlines,
       (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1 AND not_before IS NOT NULL) AS not_before,
       (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1 AND scheduling_mode <> 'collaborative') AS not_together`,
    [tenantId],
  ));
  assert.deepEqual(roadmap, {
    unscored: 0, dependencies: 4, requests_with_people: 2, at_default: 1, without_team: 1, deadlines: 2, not_before: 1, not_together: 0,
  }, 'the roadmap inputs');

  const heatmap = await request(port, { method: 'GET', path: '/portfolio/reports/capacity-heatmap', host, token });
  assert.equal(heatmap.status, 200, `capacity report (${JSON.stringify(heatmap.body)})`);
  const contributors = heatmap.body?.contributors ?? [];
  assert.ok(contributors.length > 0, 'the capacity report has lines');
  const withoutProfile = contributors.filter((row: { hasContributorProfile?: boolean; contributorName?: string }) => row.hasContributorProfile === false);
  assert.deepEqual(withoutProfile.map((row: { contributorName?: string }) => row.contributorName), [], 'every capacity line has a contributor profile');

  await checkPortfolioCosts(port, host, token, 'en');
  await checkRoadmapInForce(port, host, token);
  await checkPastProjects(tenantId);
  return portfolioFingerprint(tenantId);
}

export async function serve(): Promise<Served> {
  // Loaded after the environment above: the modules read it when they load.
  const { AppModule } = require('../../app.module');
  // The demo data adopts catalog technologies: with the vulnerability feed on, each new CPE product
  // would be read from the real NVD and stored in the shared cache that later specs read.
  (Features as any).VULNERABILITY_FEED_ENABLED = false;
  const app: INestApplication = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  applyHttpMiddleware(app);
  applyTenancyAndPipeline(app, app.get(DataSource));
  await app.listen(0, '127.0.0.1');

  const port = (app.getHttpServer().address() as AddressInfo).port;
  const demo = app.get(DemoDataService);
  demo.config.apiUrl = `http://127.0.0.1:${port}`;
  const loaderEnvs: Served['loaderEnvs'] = [];
  const realSpawn = demo.config.spawn;
  demo.config.spawn = ((command: string, args: string[], options: any) => {
    loaderEnvs.push({ ...options.env });
    return realSpawn(command, args, options);
  }) as any;

  const delivered: Served['delivered'] = [];
  (app.get(EmailService) as any).transport = {
    name: 'spec',
    defaultMinIntervalMs: 0,
    async send(options: any) { delivered.push({ to: options.to, subject: options.subject }); },
    getRetryDelayMs: () => null,
  };
  const storage = { put: [] as string[], deleted: [] as string[] };
  const store = app.get(StorageService) as any;
  store.putObject = async (params: { key: string }) => { storage.put.push(params.key); };
  store.deleteObject = async (key: string) => { storage.deleted.push(key); };
  return { app, port, demo, delivered, storage, loaderEnvs };
}

export function request(port: number, opts: { method: string; path: string; host: string; token?: string; body?: unknown }) {
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : Buffer.from(JSON.stringify(opts.body));
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: opts.method,
      path: opts.path,
      headers: {
        Host: opts.host,
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': String(payload.length) } : {}),
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let body: any = text;
        try { body = text ? JSON.parse(text) : null; } catch { /* text */ }
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

export async function waitForEnd(demo: DemoDataService, tenantId: string, timeoutMs = 240_000): Promise<DemoDataState> {
  const until = Date.now() + timeoutMs;
  const steps = new Set<string>();
  for (;;) {
    const state = await demo.getStatus(tenantId);
    if (state.step) steps.add(state.step);
    if (state.status !== 'loading' && state.status !== 'resetting') return state;
    if (Date.now() > until) assert.fail(`the load did not end: ${JSON.stringify(state)}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

export async function tenantCount(tenantId: string, sql: string): Promise<number> {
  const [row] = await inTenant(tenantId, (manager) => manager.query(sql, [tenantId]));
  return Number(row.n);
}

/**
 * A loader that fails half-way: it runs the real loader behind a small proxy that answers 500
 * to the contracts import (after the companies, users, suppliers, applications... were written).
 * The proxy and the loader end before it exits.
 */
export function writeFailingLoader(dir: string): string {
  const file = path.join(dir, 'failing-loader.mjs');
  fs.writeFileSync(file, `
import http from 'node:http';
import { spawn } from 'node:child_process';
const target = new URL(process.env.KANAP_DEMO_API_URL);
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/contracts/import')) {
    req.resume();
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ statusCode: 500, message: 'injected failure' }));
    return;
  }
  const upstream = http.request({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(upstream);
});
server.listen(0, '127.0.0.1', () => {
  const env = { ...process.env, KANAP_DEMO_API_URL: 'http://127.0.0.1:' + server.address().port };
  const child = spawn(process.execPath, [${JSON.stringify(path.join(FIXTURES, 'setup-tenant.mjs'))}, '--server-mode'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  child.on('close', (code) => { server.close(); process.exit(code ?? 1); });
});
`, { mode: 0o644 });
  return file;
}

/** The runner's translation of an English text of the data set, in `language`. */
async function datasetText(language: string, text: string): Promise<string> {
  const importer = new Function('specifier', 'return import(specifier)') as (
    specifier: string,
  ) => Promise<{ datasetTranslator: (language: string) => (text: string) => string }>;
  const { datasetTranslator } = await importer(pathToFileURL(path.join(FIXTURES, 'translations', 'translate.mjs')).href);
  return datasetTranslator(language)(text);
}

/** Two shop deployments share one SAP extract and each has a private load. */
/** One interface shows a mapping: its message, sent to its destination, and six rules in the two groups of every message. */
export async function checkCustomerMapping(tenantId: string, language: string) {
  const rows: Array<{ message: string; group: string; rules: string; destinations: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT s.name AS message, g.title AS "group", count(r.id)::text AS rules,
            (SELECT count(*) FROM interface_message_links l WHERE l.tenant_id = s.tenant_id AND l.mapping_set_id = s.id)::text AS destinations
       FROM interfaces i
       JOIN interface_mapping_sets s ON s.tenant_id = i.tenant_id AND s.interface_id = i.id
       JOIN interface_mapping_groups g ON g.tenant_id = s.tenant_id AND g.mapping_set_id = s.id
       JOIN interface_mapping_rules r ON r.tenant_id = g.tenant_id AND r.group_id = g.id
      WHERE i.tenant_id = $1 AND i.interface_id = 'IF-FROMAGE-001'
      GROUP BY s.tenant_id, s.id, s.name, g.title ORDER BY g.title`, [tenantId]));
  const message = await datasetText(language, 'Customer');
  assert.deepEqual(rows, [
    { message, group: 'Head', rules: '4', destinations: '1' }, { message, group: 'Item', rules: '2', destinations: '1' },
  ]);
}

export async function checkShopPrices(tenantId: string, language: string) {
  const title = await datasetText(language, 'Shop prices');
  const rows: Array<{ id: string; flow: string; instance: string; store: string; hub: string; extract: string; delivery: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT i.id, p.id AS flow, p.name AS instance, d.name AS store, e.target_instance_id AS hub, e.id AS extract, l.id AS delivery
       FROM interfaces i
       JOIN interface_instances p ON p.tenant_id = i.tenant_id AND p.interface_id = i.id AND p.environment = 'prod'
       JOIN interface_bindings e ON e.tenant_id = p.tenant_id AND e.interface_instance_id = p.id
       JOIN interface_legs el ON el.tenant_id = e.tenant_id AND el.id = e.interface_leg_id AND el.leg_type = 'extract'
       JOIN interface_bindings l ON l.tenant_id = p.tenant_id AND l.interface_instance_id = p.id AND l.source_instance_id = e.target_instance_id
       JOIN interface_legs ll ON ll.tenant_id = l.tenant_id AND ll.id = l.interface_leg_id AND ll.leg_type = 'load'
       JOIN app_instances d ON d.tenant_id = l.tenant_id AND d.id = l.target_instance_id
      WHERE i.tenant_id = $1 AND i.interface_id = 'IF-FROMAGE-014' AND i.name = $2
      ORDER BY p.name`, [tenantId, title]));
  const names = [await datasetText(language, 'Retail'), await datasetText(language, 'Trade')].sort();
  assert.deepEqual(rows.map((row) => row.instance).sort(), names);
  assert.ok(rows.every((row) => row.instance === row.store));
  assert.equal(rows[0].hub, rows[1].hub, 'both instances go through the same deployment');
  return rows;
}

/**
 * The landscape added by the runner: an interface of each type, one with two sources and one with two
 * destinations; the addresses of the main assets; a project on five ends of support,
 * PostgreSQL 13 included; the software of three servers written on their records, three utilities
 * among it, with a few programs left to decide; a server for each deployment of the online shop and
 * of the old payroll.
 */
export async function checkLandscapeStory(tenantId: string) {
  const count = (sql: string) => tenantCount(tenantId, sql);
  const several = (column: string) => count(
    `SELECT count(*) AS n FROM (SELECT l.interface_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.leg_type = '${column === 'source' ? 'extract' : 'load'}'
      GROUP BY l.interface_id HAVING count(DISTINCT l.${column}_application_id) > 1) x`);
  assert.deepEqual({
    interfaceTypes: await count(`SELECT count(DISTINCT interface_type) AS n FROM interfaces WHERE tenant_id = $1`),
    twoSources: await several('source'),
    twoDestinations: await several('target'),
    addressed: await count(`SELECT count(*) AS n FROM assets WHERE tenant_id = $1 AND jsonb_array_length(COALESCE(ip_addresses, '[]'::jsonb)) > 0`),
    deadlineProjects: await count(`SELECT count(*) AS n FROM end_of_support_actions WHERE tenant_id = $1`),
    utilities: await count(`SELECT count(*) AS n FROM technologies WHERE tenant_id = $1 AND kind = 'utility'`),
    installations: await count(`SELECT count(*) AS n FROM inventory_installations WHERE tenant_id = $1`),
    linkedInstallations: await count(`SELECT count(*) AS n FROM inventory_installations WHERE tenant_id = $1 AND link_id IS NOT NULL`),
    toDecide: await count(`SELECT count(*) AS n FROM inventory_software WHERE tenant_id = $1 AND state = 'to_decide'`),
    withoutServer: await count(`SELECT count(*) AS n FROM app_instances d JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id
      WHERE d.tenant_id = $1 AND a.name IN ('La Boutique du Fromage', 'Legacy HR System')
        AND NOT EXISTS (SELECT 1 FROM app_asset_assignments x WHERE x.tenant_id = d.tenant_id AND x.app_instance_id = d.id)`),
  }, { interfaceTypes: 8, twoSources: 1, twoDestinations: 1, addressed: 46, deadlineProjects: 5, utilities: 3, installations: 20, linkedInstallations: 12, toDecide: 4, withoutServer: 0 });
}

/** The contracts that cover an application are linked to it, by the contract's translated name. */
async function assertContractApplications(tenantId: string, language: string) {
  const rows: Array<{ contract: string; application: string }> = await inTenant(tenantId, (m) => m.query(
    `SELECT c.name AS contract, a.name AS application
       FROM application_contracts ac
       JOIN contracts c ON c.id = ac.contract_id AND c.tenant_id = ac.tenant_id
       JOIN applications a ON a.id = ac.application_id AND a.tenant_id = ac.tenant_id
      WHERE ac.tenant_id = $1
      ORDER BY 1, 2`,
    [tenantId],
  ));
  const sap = await datasetText(language, 'SAP Maintenance & Support');
  const vmware = await datasetText(language, 'Broadcom VMware ELA');
  const nearshore = await datasetText(language, 'Nearshore Digital — development');
  const expected = [
    { contract: sap, application: 'SAP BW/4HANA' },
    { contract: sap, application: 'SAP Concur' },
    { contract: sap, application: 'SAP S/4HANA' },
    { contract: vmware, application: 'VMware vSphere' },
    { contract: nearshore, application: 'Cornerstone OnDemand' },
    { contract: await datasetText(language, 'Banque Montclar: payment services'), application: 'Montclar Connect' },
    { contract: await datasetText(language, 'Factuvallon: electronic invoices'), application: 'Factuvallon' },
    { contract: await datasetText(language, 'Frigolane: refrigerated transport'), application: 'Frigolane Tracking' },
    { contract: await datasetText(language, 'Salariane: payroll services'), application: 'Salariane Payroll' },
  ];
  const key = (row: { contract: string; application: string }) => `${row.contract} > ${row.application}`;
  assert.deepEqual(rows.map(key).sort(), expected.map(key).sort(), `${language}: contracts linked to applications`);
}

/** The converted cave project started with its first phase: its dates fall within its phases. */
async function assertCaveProjectDates(tenantId: string, name: string, language: string) {
  const [row] = await inTenant(tenantId, (m) => m.query(
    `SELECT p.planned_start::text AS planned_start, p.planned_end::text AS planned_end,
            p.actual_start::text AS actual_start,
            min(ph.planned_start)::text AS first_phase, max(ph.planned_end)::text AS last_phase
       FROM portfolio_projects p
       JOIN portfolio_project_phases ph ON ph.project_id = p.id AND ph.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1 AND p.name = $2
      GROUP BY p.id`,
    [tenantId, name],
  ));
  assert.ok(row, `${language}: the cave project has phases`);
  assert.ok(row.actual_start, `${language}: the cave project has an actual start`);
  assert.notEqual(row.actual_start, localTodayYmd(), `${language}: the actual start is not the day of the load`);
  assert.ok(
    row.first_phase <= row.actual_start && row.actual_start <= row.last_phase,
    `${language}: actual start ${row.actual_start} within the phases ${row.first_phase}..${row.last_phase}`,
  );
  assert.ok(
    row.planned_start <= row.first_phase && row.last_phase <= row.planned_end,
    `${language}: planned ${row.planned_start}..${row.planned_end} covers the phases ${row.first_phase}..${row.last_phase}`,
  );
}

// The sample data in a language, next to the English set: a tenant activated in each of the two
// languages loads its own set (the administrator's load takes the tenant's seed language). The load
// ends `loaded`, which proves every record the loader looks up by name was found (a name not found
// is a warning, and a warning fails the load); every table holds as many rows as after the English
// load; the project converted from the best-scored demand carries the translated name and is dated
// by its phases; the contracts that cover an application are linked to it.
export async function checkLanguageNextToEnglish(other: 'fr' | 'de' | 'es') {
  const svc: Services = buildServices();
  const served = await serve();
  const tenants: ActivatedTenant[] = [];
  try {
    const counts = new Map<string, Record<string, number>>();
    for (const language of ['en', other] as const) {
      const t = await createActivatedTenant(svc, { tag: `e2e-${language}`, orgName: `Fromage E2E ${language}`, signup: true, language });
      tenants.push(t);
      await served.demo.load({ tenantId: t.tenantId, actorId: t.ownerId, host: `${t.slug}.lvh.me` });
      const loaded = await waitForEnd(served.demo, t.tenantId);
      assert.equal(loaded.status, 'loaded', `${language}: the load ended ${JSON.stringify(loaded)}`);
      assert.equal(loaded.language, language);
      assert.equal(served.loaderEnvs[served.loaderEnvs.length - 1].KANAP_DEMO_LANGUAGE, language);
      counts.set(language, await countTenantRows(t.tenantId));
      const cave = await datasetText(language, 'Cave Climate Digital Twin');
      const [row] = await inTenant(t.tenantId, (m) => m.query(
        `SELECT count(*)::int AS n FROM portfolio_projects WHERE tenant_id = $1 AND name = $2`, [t.tenantId, cave]));
      assert.equal(row.n, 1, `${language}: the converted project is "${cave}"`);
      if (language !== 'en') assert.notEqual(cave, 'Cave Climate Digital Twin', `${language}: the name is translated`);
      await checkShopPrices(t.tenantId, language);
      await checkCustomerMapping(t.tenantId, language);
      await assertContractApplications(t.tenantId, language);
      await assertCaveProjectDates(t.tenantId, cave, language);
      await checkPortfolioCosts(served.port, `${t.slug}.lvh.me`, served.loaderEnvs.at(-1)!.KANAP_DEMO_TOKEN, language);
    }
    assert.deepEqual(countDifferences(counts.get('en')!, counts.get(other)!, ['audit_log']), [], `${other}: the rows of the English load`);
  } finally {
    served.demo.stop();
    await served.app.close();
    await cleanupTenants(tenants.map((t) => t.tenantId));
  }
}
