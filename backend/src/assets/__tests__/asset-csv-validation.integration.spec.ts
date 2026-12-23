import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { inRolledBackTransaction, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { assetCsvConfig } from '../asset-csv.config';

// The asset CSV dry run refuses a bad host name, a malformed IP, an unknown catalog value and an
// impossible date, each as a coded row error. Loading that date returns the same error and leaves
// the transaction usable: PostgreSQL used to abort it and the API answered 500.
// A row without a site is a row error (CSV_VALUE_REQUIRED), and so is a new asset in a file without the
// site column (T-I6i: only the columns that find the record are required in the header). An ip_2 address
// with an empty ip_1 cell on a new asset is a row error (asset_ip_gap). A file that simply has no ip_1
// column is left alone. On a stored asset, the clearing rule (D21 of 26.11.9): a blank cell keeps, `-`
// clears without a check of its own, and is refused once on a value that cannot be empty.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const itOpsSettings: any = {
  serverKinds: [{ code: 'vm', label: 'Virtual machine' }],
  lifecycleStates: [{ code: 'active', label: 'Active' }],
  domains: [{ code: 'corp', label: 'Corporate' }],
  adminZones: [{ code: 'tier_0', label: 'Tier 0' }],
  ipAddressTypes: [{ code: 'host', label: 'Host' }],
};

const importer = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());

function file(content: string): Express.Multer.File {
  const text = '﻿' + content;
  return { buffer: Buffer.from(text, 'utf8'), originalname: 'import.csv', mimetype: 'text/csv', size: text.length } as Express.Multer.File;
}

const COLUMNS = ['name', 'location_reference', 'kind', 'environment', 'hostname', 'domain', 'status', 'admin_zone', 'go_live_date', 'ip_1_type', 'ip_1_address', 'ip_2_type', 'ip_2_address'] as const;

function csvRow(name: string, patch: Partial<Record<(typeof COLUMNS)[number], string>>): string {
  const cells = Object.fromEntries(COLUMNS.map((column) => [column, ''])) as Record<string, string>;
  cells.name = name;
  cells.location_reference = 'LOC-1';
  cells.kind = 'vm';
  cells.environment = 'prod';
  Object.assign(cells, patch);
  return COLUMNS.map((column) => cells[column]).join(';');
}

async function run() {
  await dataSource.initialize();
  try {
    await inRolledBackTransaction(async (runner) => {
      const tenantId = await seedTenant(runner, 'asset-csv-validation');
      await runner.query(
        `INSERT INTO locations (id, tenant_id, location_reference, name, hosting_type) VALUES ($1, $2, 'LOC-1', 'Paris', 'on_prem')`,
        [randomUUID(), tenantId],
      );
      const context = { manager: runner.manager, tenantId, userId: null, itOpsSettings };
      const params = { dryRun: true, operation: 'upsert' as const };

      const csv = [
        COLUMNS.join(';'),
        csvRow('Bad host', { hostname: 'qa c4!' }),
        csvRow('Bad octets', { ip_1_type: 'host', ip_1_address: '999.999.1.1' }),
        csvRow('Bad text', { ip_1_type: 'host', ip_1_address: 'not-an-ip' }),
        csvRow('Bad kind', { kind: 'Foo' }),
        csvRow('Bad domain', { domain: 'nosuch' }),
        csvRow('Bad life', { status: 'Nope' }),
        csvRow('Bad zone', { admin_zone: 'Nowhere' }),
        csvRow('Bad euro', { go_live_date: '31/02/2025' }),
        csvRow('Bad iso', { go_live_date: '2025-02-31' }),
        csvRow('Bad gap', { ip_2_type: 'host', ip_2_address: '10.2.2.2' }),
        csvRow('Bad type', { ip_1_type: 'Foo', ip_1_address: '10.3.3.3' }),
        csvRow('No site', { location_reference: '' }),
      ].join('\n');

      const dryRun = await importer.import(assetCsvConfig, file(csv), params, context);
      assert.equal(dryRun.ok, false);
      assert.equal(dryRun.inserted, 0);
      assert.deepEqual(
        dryRun.errors.map((error) => ({
          row: error.row,
          column: error.column,
          code: error.code,
          value: error.params?.value,
          slot: error.params?.slot,
          earlier: error.params?.earlier,
        })),
        [
          { row: 2, column: 'hostname', code: 'asset_hostname_invalid', value: 'qa c4!', slot: undefined, earlier: undefined },
          { row: 3, column: 'ip_1_address', code: 'asset_ip_invalid', value: '999.999.1.1', slot: undefined, earlier: undefined },
          { row: 4, column: 'ip_1_address', code: 'asset_ip_invalid', value: 'not-an-ip', slot: undefined, earlier: undefined },
          { row: 5, column: 'kind', code: 'asset_kind_invalid', value: 'Foo', slot: undefined, earlier: undefined },
          { row: 6, column: 'domain', code: 'asset_domain_invalid', value: 'nosuch', slot: undefined, earlier: undefined },
          { row: 7, column: 'status', code: 'asset_lifecycle_invalid', value: 'Nope', slot: undefined, earlier: undefined },
          { row: 8, column: 'admin_zone', code: 'asset_admin_zone_invalid', value: 'Nowhere', slot: undefined, earlier: undefined },
          { row: 9, column: 'go_live_date', code: 'CSV_DATE_INVALID', value: '31/02/2025', slot: undefined, earlier: undefined },
          { row: 10, column: 'go_live_date', code: 'CSV_DATE_INVALID', value: '2025-02-31', slot: undefined, earlier: undefined },
          { row: 11, column: 'ip_2_address', code: 'asset_ip_gap', value: undefined, slot: 2, earlier: 1 },
          { row: 12, column: 'ip_1_type', code: 'asset_ip_type_invalid', value: 'Foo', slot: undefined, earlier: undefined },
          { row: 13, column: 'location_reference', code: 'CSV_VALUE_REQUIRED', value: undefined, slot: undefined, earlier: undefined },
        ],
      );

      // The load of an impossible date must return, not throw, and write nothing.
      const loaded = await runner.manager.transaction(async (manager) => importer.import(
        assetCsvConfig,
        file('name;location_reference;kind;environment;go_live_date\nDated;LOC-1;vm;prod;31/02/2025'),
        { ...params, dryRun: false },
        { ...context, manager },
      ));
      assert.equal(loaded.ok, false);
      assert.deepEqual(loaded.errors.map((error) => [error.column, error.code, error.params?.value]), [
        ['go_live_date', 'CSV_DATE_INVALID', '31/02/2025'],
      ]);
      const [none] = await runner.query(`SELECT count(*)::int AS n FROM assets WHERE tenant_id = $1`, [tenantId]);
      assert.equal(none.n, 0);

      // Every asset has a site: a new asset in a file without the column is a row error.
      const noColumn = await importer.import(assetCsvConfig, file('name;kind;environment\nNo column;vm;prod'), params, context);
      assert.equal(noColumn.ok, false);
      assert.deepEqual(noColumn.errors.map((error) => [error.row, error.column, error.code]), [
        [2, 'location_reference', 'CSV_VALUE_REQUIRED'],
      ]);

      // The description column under its title, and under the one older German and Spanish exports wrote.
      for (const title of ['Description', 'Beschreibung', 'Notes', 'Notizen', 'Notas']) {
        const titled = await importer.import(assetCsvConfig, file(`name;location_reference;kind;environment;${title}\n${title} host;LOC-1;vm;prod;Rack 4`), params, context);
        assert.deepEqual([titled.ok, titled.errors, titled.warnings], [true, [], []], title);
      }

      const secondOnly = await importer.import(
        assetCsvConfig,
        file('name;location_reference;kind;environment;ip_2_type;ip_2_address\nSecond only;LOC-1;vm;prod;host;10.4.4.4'),
        params,
        context,
      );
      assert.equal(secondOnly.ok, true, JSON.stringify(secondOnly.errors));
      assert.deepEqual(secondOnly.errors.filter((error) => error.code === 'asset_ip_gap'), []);

      const good = await importer.import(
        assetCsvConfig,
        file([
          'name;location_reference;kind;environment;hostname;domain;status;admin_zone;go_live_date;ip_1_type;ip_1_address',
          'Good server;LOC-1;Virtual machine;prod;srv01;Corporate;Active;tier_0;02/09/2026;Host;10.9.9.9',
          'Leap server;LOC-1;vm;prod;srv02;corp;active;tier_0;29/02/2024;host;10.9.9.10',
        ].join('\n')),
        { ...params, dryRun: false },
        context,
      );
      assert.equal(good.ok, true, JSON.stringify(good.errors));
      assert.equal(good.inserted, 2);
      const stored = await runner.query(
        `SELECT name, kind, domain, status, admin_zone, hostname, go_live_date::text AS go_live_date, ip_addresses
           FROM assets WHERE tenant_id = $1 ORDER BY name`,
        [tenantId],
      );
      assert.deepEqual(stored.map((row: any) => ({
        name: row.name,
        kind: row.kind,
        domain: row.domain,
        status: row.status,
        admin_zone: row.admin_zone,
        hostname: row.hostname,
        go_live_date: row.go_live_date,
        ip: row.ip_addresses,
      })), [
        {
          name: 'Good server', kind: 'vm', domain: 'corp', status: 'active', admin_zone: 'tier_0',
          hostname: 'srv01', go_live_date: '2026-09-02',
          ip: [{ type: 'host', ip: '10.9.9.9', subnet_cidr: null }],
        },
        {
          name: 'Leap server', kind: 'vm', domain: 'corp', status: 'active', admin_zone: 'tier_0',
          hostname: 'srv02', go_live_date: '2024-02-29',
          ip: [{ type: 'host', ip: '10.9.9.10', subnet_cidr: null }],
        },
      ]);

      // A stored host name or address an older rule let through does not block the row while the
      // file keeps it; the same value on a new asset, or a changed one, is checked.
      await runner.query(
        `UPDATE assets SET hostname = 'legacy host', ip_addresses = '[{"type":"host","ip":"10.9.9.300","subnet_cidr":null}]'::jsonb
          WHERE tenant_id = $1 AND name = 'Good server'`,
        [tenantId],
      );
      const kept = await importer.import(
        assetCsvConfig,
        file([
          'name;location_reference;kind;environment;hostname;ip_1_type;ip_1_address',
          'Good server;LOC-1;vm;prod;legacy host;host;10.9.9.300',
          'New twin;LOC-1;vm;prod;legacy twin;host;10.9.9.300',
          'Leap server;LOC-1;vm;prod;srv 02;host;10.9.9.301',
        ].join('\n')),
        params,
        context,
      );
      assert.deepEqual(kept.errors.map((error) => [error.row, error.column, error.code]), [
        [3, 'hostname', 'asset_hostname_invalid'],
        [3, 'ip_1_address', 'asset_ip_invalid'],
        [4, 'hostname', 'asset_hostname_invalid'],
        [4, 'ip_1_address', 'asset_ip_invalid'],
      ]);

      await testClearingRule(runner, tenantId, params, context);
      await testRetiredValues(runner, tenantId, params, context);
    });
  } finally {
    await dataSource.destroy();
  }
}

/**
 * The clearing rule on a stored asset (D21 of 26.11.9): `-` clears a host name, a domain, an
 * administration zone and an IP sub-value, without a check of its own; `-` on the type or the lifecycle
 * is refused once, naming the column. A blank IP cell keeps its sub-value, so an earlier address it keeps
 * is no gap; an earlier address `-` clears is one. `-` on the address of an entry takes the entry out,
 * its type and subnet with it, each value counted.
 */
async function testClearingRule(runner: any, tenantId: string, params: { dryRun: boolean; operation: 'upsert' }, context: any) {
  await runner.query(
    `INSERT INTO assets (tenant_id, name, kind, environment, location_id, provider, hostname, domain, admin_zone, ip_addresses)
     SELECT $1, 'Stored', 'vm', 'prod', id, 'on_prem', 'srv09', 'corp', 'tier_0', $2::jsonb FROM locations WHERE tenant_id = $1`,
    [tenantId, JSON.stringify([{ type: 'host', ip: '10.1.1.1', subnet_cidr: '10.1.1.0/24' }, { type: 'host', ip: '10.1.1.2', subnet_cidr: null }])],
  );
  const stored = async () => (await runner.query(
    `SELECT hostname, domain, admin_zone, fqdn, ip_addresses FROM assets WHERE tenant_id = $1 AND name = 'Stored'`, [tenantId],
  ))[0];
  const HEAD = 'name;hostname;domain;admin_zone;status;kind;ip_1_type;ip_1_address;ip_1_subnet_cidr;ip_2_type;ip_2_address;ip_2_subnet_cidr';
  const run = (line: string, dryRun = true) => importer.import(assetCsvConfig, file(`${HEAD}\n${line}`), { ...params, dryRun }, context);
  const counts = (result: any) => [result.ok, result.updated, result.unchanged, result.cleared];
  const codes = (result: any) => result.errors.map((error: any) => [error.column, error.code]).sort();

  // Blank cells keep everything.
  assert.deepEqual(counts(await run('Stored;;;;;;;;;;;')), [true, 0, 1, 0]);
  // A blank ip_1 address keeps the stored one: a new ip_2 address leaves no gap.
  const kept = await run('Stored;;;;;;;;;;10.1.1.3;');
  assert.deepEqual(codes(kept), []);
  assert.deepEqual(counts(kept), [true, 1, 0, 0]);
  // `-` on the type or the lifecycle: one refusal each, no catalog error.
  const refused = await run('Stored;;;;-;-;;;;;;');
  assert.deepEqual(codes(refused), [['kind', 'CSV_VALUE_CANNOT_BE_CLEARED'], ['status', 'CSV_VALUE_CANNOT_BE_CLEARED']]);
  // `-` clears the host name, the domain, the zone and a subnet: four values, no host or catalog check.
  const cleared = 'Stored;-;-;-;;;;;-;;;';
  assert.deepEqual(codes(await run(cleared)), []);
  assert.deepEqual(counts(await run(cleared)), [true, 1, 0, 4]);
  assert.deepEqual(counts(await run(cleared, false)), [true, 1, 0, 4]);
  let now = await stored();
  assert.deepEqual([now.hostname, now.domain, now.admin_zone, now.fqdn], [null, null, null, null]);
  assert.deepEqual(now.ip_addresses, [{ type: 'host', ip: '10.1.1.1', subnet_cidr: null }, { type: 'host', ip: '10.1.1.2', subnet_cidr: null }]);
  // `-` on an address whose type the row keeps: the entry goes, its type with it (two values).
  const address = 'Stored;;;;;;;;;;-;';
  assert.deepEqual(counts(await run(address)), [true, 1, 0, 2]);
  assert.deepEqual(counts(await run(address, false)), [true, 1, 0, 2]);
  now = await stored();
  assert.deepEqual(now.ip_addresses, [{ type: 'host', ip: '10.1.1.1', subnet_cidr: null }]);
  // An earlier address `-` clears while a later one is set: a gap, as an empty cell on a new asset.
  assert.deepEqual(codes(await run('Stored;;;;;;;-;;host;10.1.1.9;')), [['ip_2_address', 'asset_ip_gap']]);
}

/**
 * Rule P7 (lot K2c of 26.12.1): a value the catalog retired is refused on a row whose asset does not
 * hold it (a new asset, or a stored one holding another value), and kept on the asset that holds it.
 */
async function testRetiredValues(runner: any, tenantId: string, params: { dryRun: boolean; operation: 'upsert' }, context: any) {
  const retired = (list: any[], code: string) => [...list, { code, label: `Old ${code}`, deprecated: true }];
  const settings = {
    ...itOpsSettings,
    serverKinds: retired(itOpsSettings.serverKinds, 'old_kind'),
    lifecycleStates: retired(itOpsSettings.lifecycleStates, 'old_status'),
    domains: retired(itOpsSettings.domains, 'old_domain'),
    adminZones: retired(itOpsSettings.adminZones, 'old_zone'),
    ipAddressTypes: retired(itOpsSettings.ipAddressTypes, 'old_ip'),
  };
  await runner.query(
    `INSERT INTO assets (tenant_id, name, kind, environment, location_id, provider, status, domain, admin_zone, ip_addresses)
     SELECT $1, 'Old holder', 'old_kind', 'prod', id, 'on_prem', 'old_status', 'old_domain', 'old_zone', $2::jsonb FROM locations WHERE tenant_id = $1`,
    [tenantId, JSON.stringify([{ type: 'old_ip', ip: '10.7.7.7', subnet_cidr: null }])],
  );
  const head = 'name;location_reference;kind;environment;status;domain;admin_zone;ip_1_type;ip_1_address';
  const result = await importer.import(assetCsvConfig, file([
    head,
    'Old holder;LOC-1;Old old_kind;prod;old_status;old_domain;old_zone;old_ip;10.7.7.7',
    'Fresh;LOC-1;old_kind;prod;old_status;old_domain;old_zone;old_ip;10.7.7.8',
    'Stored;LOC-1;vm;prod;active;old_domain;;;',
  ].join('\n')), params, { ...context, itOpsSettings: settings });
  assert.deepEqual(result.errors.map((error: any) => [error.row, error.column, error.code]), [
    [3, 'kind', 'catalog_value_retired'],
    [3, 'domain', 'catalog_value_retired'],
    [3, 'status', 'catalog_value_retired'],
    [3, 'admin_zone', 'catalog_value_retired'],
    [3, 'ip_1_type', 'catalog_value_retired'],
    [4, 'domain', 'catalog_value_retired'],
  ]);
  const [refusal] = result.errors;
  assert.match(refusal.message, /The asset type "Old old_kind" is retired/);
  assert.equal(refusal.params?.allowed, 'vm (Virtual machine)');
}

run()
  .then(() => console.log('asset csv validation integration tests passed'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
