import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../../data-source';
import { CsvImportService } from '../csv-import.service';
import { CsvResolverService } from '../csv-resolver.service';
import { CsvJsonValidators } from '../csv-json-validators';
import { applicationCsvConfig } from '../../../applications/application-csv.config';
import { AuditLog } from '../../../audit/audit.entity';
import { DEFAULT_CLASSIFICATION_CATALOG } from '../../../it-ops-settings/classification-catalog';
import { inRolledBackTransaction, seedTenant } from '../../../spend/__tests__/round-inputs.fixtures';

// A CSV import that updates existing records and creates one writes its updates one after the other
// on the request's connection. TypeORM ran the updates of a single `save` in parallel
// (`SubjectExecutor.executeUpdateOperations`), and node-postgres deprecates a `client.query()`
// issued while the client already runs one: `pg@9.0` refuses it. The rows the file creates stay one
// grouped insert, a large file of new records is not slowed down. What the import writes does not
// change: the same rows, in the file's order, the same values the base gives back, and the same
// journal (one entry per row, `entitiesToSave` and `persistedRows` still read by position).
// Three updates at least: node-postgres empties its queue as soon as the first query is submitted,
// so two in flight do not warn. The test runs in a transaction rolled back.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const itOpsSettings: any = {
  ...DEFAULT_CLASSIFICATION_CATALOG,
  serverKinds: [{ code: 'vm', label: 'Virtual machine' }],
  lifecycleStates: [{ code: 'active', label: 'Active' }, { code: 'retired', label: 'Retired' }],
  domains: [{ code: 'corp', label: 'Corporate' }],
  adminZones: [{ code: 'tier_0', label: 'Tier 0' }],
  ipAddressTypes: [{ code: 'mgmt', label: 'Management' }],
  applicationCategories: [{ code: 'erp', label: 'Enterprise planning' }],
  accessMethods: [{ code: 'web', label: 'Web browser' }],
  incidentCategories: [{ code: 'outage', label: 'Service outage' }],
};

const importer = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());

function file(content: string): Express.Multer.File {
  const text = '﻿' + content;
  return { buffer: Buffer.from(text, 'utf8'), originalname: 'import.csv', mimetype: 'text/csv', size: text.length } as Express.Multer.File;
}

async function seedApplication(runner: QueryRunner, tenantId: string, name: string, description: string): Promise<string> {
  const id = randomUUID();
  await runner.query(
    `INSERT INTO applications (id, tenant_id, name, description, category, lifecycle, access_methods, external_facing, notes, contains_pii)
     VALUES ($1, $2, $3, $4, 'erp', 'active', $5, true, 'Kept notes', false)`,
    [id, tenantId, name, description, ['web']],
  );
  return id;
}

async function stored(runner: QueryRunner, name: string, tenantId: string): Promise<any> {
  const [row] = await runner.query(`SELECT * FROM applications WHERE tenant_id = $1 AND name = $2`, [tenantId, name]);
  return row;
}

/**
 * The import of a file that updates three stored applications and creates a fourth: no query in
 * flight on the connection, the four rows as the file says them, and the journal the batch `save`
 * wrote, entry by entry and in the file's order.
 */
async function testSequentialUpdates() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'csv-sequential');
    const ids = new Map<string, string>();
    ids.set('Ledger', await seedApplication(runner, tenantId, 'Ledger', 'Books'));
    ids.set('Dash', await seedApplication(runner, tenantId, 'Dash', 'Charts'));
    ids.set('Cave', await seedApplication(runner, tenantId, 'Cave', 'Aging'));
    const nameOfId = new Map([...ids].map(([name, id]) => [id, name]));

    // The journal the import hands to `writeAuditLogs`, in order: the rows of `audit_log` carry a
    // random id and one timestamp for the statement, so the order is read from the write itself.
    const journal: any[] = [];
    const base = runner.manager;
    const manager: any = Object.create(base);
    manager.getRepository = (target: any) => {
      const repository = base.getRepository(target);
      if (target !== AuditLog) return repository;
      const spy: any = Object.create(repository);
      spy.insert = async (rows: any) => {
        journal.push(...(Array.isArray(rows) ? rows : [rows]));
        return repository.insert(rows);
      };
      return spy;
    };

    const warnings: string[] = [];
    const onWarning = (warning: Error) => warnings.push(`${warning.name}: ${warning.message}`);
    process.on('warning', onWarning);
    let result;
    try {
      result = await importer.import(
        applicationCsvConfig,
        file('name;description\nLedger;Books, revised\nDash;Charts, revised\nCave;Aging, revised\nCellar;Fresh cellars'),
        { dryRun: false, operation: 'upsert' },
        { manager, tenantId, userId: null, isAdmin: true, itOpsSettings },
      );
    } finally {
      process.off('warning', onWarning);
    }

    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual([result.inserted, result.updated], [1, 3]);

    // The three stored rows carry the file's text and keep what it leaves out; the new one is there.
    for (const [name, description] of [['Ledger', 'Books, revised'], ['Dash', 'Charts, revised'], ['Cave', 'Aging, revised']] as const) {
      const row = await stored(runner, name, tenantId);
      assert.deepEqual([row.description, row.notes, row.category], [description, 'Kept notes', 'erp'], name);
      assert.equal(row.id, ids.get(name), `${name}: the import wrote another row`);
    }
    const created = await stored(runner, 'Cellar', tenantId);
    assert.equal(created.description, 'Fresh cellars');
    assert.equal(created.tenant_id, tenantId);
    assert.equal(ids.has(created.id), false, 'the new row reused a stored id');

    // One entry per row of the file, in the file's order, each with the record it held before.
    assert.deepEqual(
      journal.map((row) => ({
        table: row.table_name,
        record: nameOfId.get(row.record_id) ?? 'Cellar',
        action: row.action,
        before: row.before_json?.name ?? null,
        after: row.after_json?.name ?? null,
        description: row.after_json?.description ?? null,
        source: row.source,
      })),
      [
        { table: 'applications', record: 'Ledger', action: 'update', before: 'Ledger', after: 'Ledger', description: 'Books, revised', source: 'system' },
        { table: 'applications', record: 'Dash', action: 'update', before: 'Dash', after: 'Dash', description: 'Charts, revised', source: 'system' },
        { table: 'applications', record: 'Cave', action: 'update', before: 'Cave', after: 'Cave', description: 'Aging, revised', source: 'system' },
        { table: 'applications', record: 'Cellar', action: 'create', before: null, after: 'Cellar', description: 'Fresh cellars', source: 'system' },
      ],
    );

    assert.deepEqual(
      warnings.filter((warning) => /already executing a query/.test(warning)),
      [],
      'the import wrote two queries at once on its connection',
    );
  });
}

async function main() {
  await dataSource.initialize();
  let failed = false;
  try {
    for (const test of [testSequentialUpdates]) {
      try {
        await test();
        console.log(`${test.name}: ok`);
      } catch (err) {
        failed = true;
        console.error(`${test.name}:`, err);
      }
    }
  } finally {
    await dataSource.destroy();
  }
  if (failed) process.exit(1);
  console.log('csv-import-sequential-updates.integration.spec: ok');
}

void main();