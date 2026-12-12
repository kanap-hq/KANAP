import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../../data-source';
import { KnowledgeService } from '../../../knowledge/knowledge.service';
import { LOOKUP_MAX_IDS, parseLookupIds, parseLookupRequest, runLookup } from '../reference-lookup';
import { displayName } from '../../display-name';
import {
  BUSINESS_PROCESS_LOOKUP,
  COMPANY_LOOKUP,
  lookupAccounts,
  lookupAnalyticsValues,
  lookupContracts,
  lookupDepartments,
  lookupReference,
  SUPPLIER_LOOKUP,
  USER_LOOKUP,
} from '../reference-lookups';

// The reference lookups behind the pickers (common/lookup): accent and case
// folding, prefix-first order, the tenant predicate, the page size, the
// lifecycle (search offers active rows, ids return any), the scopes (a
// company's chart, a company's departments, a dimension's values), the people
// lookup (names only, the email for a nameless person or a name two accounts
// share), a row far beyond the old 1,000-row cap, the accounts a line type
// may use (`nature`) and the dimension values it may choose (`applies_to`),
// hydration by ids unfiltered.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file in its serial database lane.

const PAST = '2020-06-30T12:00:00Z';

async function insertTenant(runner: QueryRunner, label: string): Promise<string> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `lookup-${label}-${tenantId.slice(0, 8)}`, `Lookup ${label}`],
  );
  return tenantId;
}

async function useTenant(runner: QueryRunner, tenantId: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
}

async function withTenant(fn: (runner: QueryRunner, tenantId: string) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = await insertTenant(runner, 'a');
    await useTenant(runner, tenantId);
    await fn(runner, tenantId);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function insertSuppliers(runner: QueryRunner, tenantId: string, names: string[], extra: { disabled?: boolean; erp?: string } = {}) {
  const rows: Array<{ id: string; name: string }> = await runner.query(
    `INSERT INTO suppliers (tenant_id, name, erp_supplier_id, status, disabled_at)
     SELECT $1, n, $3, $4, $5 FROM unnest($2::text[]) AS n RETURNING id, name`,
    [tenantId, names, extra.erp ?? null, extra.disabled ? 'disabled' : 'enabled', extra.disabled ? PAST : null],
  );
  return new Map(rows.map((row) => [row.name, row.id]));
}

const names = (result: { items: Array<{ name?: unknown }> }) => result.items.map((item) => String(item.name));

async function testAccentAndCaseFolding() {
  await withTenant(async (runner, tenantId) => {
    await insertSuppliers(runner, tenantId, ['Société Générale Informatique', 'Électricité de Lyon', 'Plain supplier']);
    await insertSuppliers(runner, tenantId, ['Hidden ERP match'], { erp: 'ÉRP-4242' });
    const call = { manager: runner.manager, tenantId };
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'societe' })), ['Société Générale Informatique']);
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'GENERALE' })), ['Société Générale Informatique']);
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'electricite' })), ['Électricité de Lyon']);
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'erp-42' })), ['Hidden ERP match'], 'the ERP id is searched, folded');
    // LIKE wildcards are plain text: `%` matches only a `%`.
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: '%' })), []);
  });
  console.log('ok - accents and case folded on both sides, ERP id searched, wildcards literal');
}

async function testPrefixFirstOrder() {
  await withTenant(async (runner, tenantId) => {
    await insertSuppliers(runner, tenantId, ['Alphabeta', 'Zeta Beta', 'Alpha Beta', 'Beta Corp', 'Bêta Systems', 'Unrelated']);
    const call = { manager: runner.manager, tenantId };
    assert.deepEqual(
      names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'beta' })),
      ['Beta Corp', 'Bêta Systems', 'Alpha Beta', 'Zeta Beta', 'Alphabeta'],
      'label starts with the text, then a word starts with it, then the rest; ICU order within each group',
    );
    assert.deepEqual(
      names(await lookupReference(call, SUPPLIER_LOOKUP, {})),
      ['Alpha Beta', 'Alphabeta', 'Beta Corp', 'Bêta Systems', 'Unrelated', 'Zeta Beta'],
      'no text: the first rows in ICU order',
    );
  });
  console.log('ok - prefix matches first, then word starts, then the rest');
}

// A typed `SUP-12` finds that supplier exactly, first, as the list's quick search does (lot R3 of
// 26.11.9), and every reference that starts with the text too: `SUP-1` finds SUP-1, ahead of SUP-10
// to SUP-12. Digits alone, or `SUP-013` (an ERP ID), stay text. The rows carry their number.
async function testSupplierReference() {
  await withTenant(async (runner, tenantId) => {
    await insertSuppliers(runner, tenantId, ['Acme', 'Beta Corp', 'Gamma']);
    await insertSuppliers(runner, tenantId, ['ERP holder'], { erp: 'SUP-002' });
    const call = { manager: runner.manager, tenantId };
    const numbers = new Map((await runner.query(`SELECT name, item_number FROM suppliers WHERE tenant_id = $1`, [tenantId]))
      .map((row: any) => [row.name, row.item_number]));
    const beta = numbers.get('Beta Corp');
    const found = await lookupReference(call, SUPPLIER_LOOKUP, { q: `sup-${beta}` });
    assert.deepEqual(found.items.map((row: any) => [row.name, row.item_number]), [['Beta Corp', beta]], 'SUP-n finds the supplier, with its number');
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'SUP-002' })), ['ERP holder'], 'SUP-002 stays text: an ERP ID');
    assert.ok(!names(await lookupReference(call, SUPPLIER_LOOKUP, { q: String(beta) })).includes('Beta Corp'), 'digits alone stay text');
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'SUP-999' })), []);

    // A start of a reference keeps the family, in its own tenant. The eight more suppliers take the
    // numbers 5 to 12 whatever their name.
    await insertSuppliers(runner, tenantId, ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen']);
    const away = await insertTenant(runner, 'b');
    await useTenant(runner, away);
    await insertSuppliers(runner, away, ['Away Acme']);
    await useTenant(runner, tenantId);
    const numbered = async (q: string) => (await lookupReference(call, SUPPLIER_LOOKUP, { q })).items.map((row: any) => Number(row.item_number));
    const start = await lookupReference(call, SUPPLIER_LOOKUP, { q: 'SUP-1' });
    assert.equal(start.items[0].name, 'Acme', 'the supplier the text names stays first');
    assert.deepEqual(
      (await numbered('SUP-1')).sort((a, b) => a - b),
      [1, 10, 11, 12],
      'SUP-1 finds SUP-1, SUP-10 to SUP-12, and no supplier of another tenant numbered the same',
    );
    assert.deepEqual(await numbered('SUP-12'), [12], 'SUP-12 does not find SUP-1');
  });
  console.log('ok - a typed SUP-n finds its supplier, and every reference that starts with it');
}

// Companies, departments and contracts (issue 1851): the rows carry their number, and a typed
// COMP-n, DEPT-n or CTR-n (any case) finds that row first, ahead of a name that starts with the
// same text. A name search stays a name search. A disabled row is not offered. A department stays
// inside its company, a contract inside its vendor. Companies and departments have no data-access
// policy (the company picker filters on the client); a contract outside a limited person's
// companies is not returned, even by its reference.
async function testCompanyDepartmentContractReference() {
  await withTenant(async (runner, tenantId) => {
    const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0];
    const company = async (name: string, disabled = false) => one(
      `INSERT INTO companies (tenant_id, name, country_iso, city, status, disabled_at)
       VALUES ($1, $2, 'FR', 'Lyon', $3, $4) RETURNING id, item_number`,
      [tenantId, name, disabled ? 'disabled' : 'enabled', disabled ? PAST : null],
    );
    const target = await company('Alpha Works');
    const decoy = await company('Other Works');
    const retired = await company('Retired Works', true);
    const otherCompany = await company('Beta Works');
    await runner.query(`UPDATE companies SET name = $2 WHERE id = $1`, [decoy.id, `COMP-${target.item_number} Holdings`]);
    const call = { manager: runner.manager, tenantId };

    const byRef = await lookupReference(call, COMPANY_LOOKUP, { q: `comp-${target.item_number}` });
    assert.deepEqual(
      byRef.items.map((row: any) => [row.name, Number(row.item_number)]),
      [['Alpha Works', Number(target.item_number)], [`COMP-${target.item_number} Holdings`, Number(decoy.item_number)]],
      'COMP-n finds that company first, with its number, ahead of a name that starts with the text',
    );
    assert.deepEqual(names(await lookupReference(call, COMPANY_LOOKUP, { q: `COMP-${target.item_number}` })), byRef.items.map((row: any) => row.name));
    assert.deepEqual(names(await lookupReference(call, COMPANY_LOOKUP, { q: 'alpha' })), ['Alpha Works'], 'a name search is unchanged');
    assert.deepEqual(names(await lookupReference(call, COMPANY_LOOKUP, { q: `COMP-${retired.item_number}` })), [], 'a disabled company is not offered');
    assert.deepEqual(names(await lookupReference(call, COMPANY_LOOKUP, { q: `COMP-0${target.item_number}` })), [], 'a padded number stays text');
    assert.ok(
      !names(await lookupReference(call, COMPANY_LOOKUP, { q: String(target.item_number) })).includes('Alpha Works'),
      'digits alone stay text',
    );

    const department = async (companyId: string, name: string, disabled = false) => one(
      `INSERT INTO departments (tenant_id, company_id, name, status, disabled_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, item_number`,
      [tenantId, companyId, name, disabled ? 'disabled' : 'enabled', disabled ? PAST : null],
    );
    const payroll = await department(target.id, 'Payroll');
    const sameCompanyDecoy = await department(target.id, 'Later renamed');
    const elsewhere = await department(otherCompany.id, 'Payroll elsewhere');
    const closedDept = await department(target.id, 'Closed payroll', true);
    await runner.query(`UPDATE departments SET name = $2 WHERE id = $1`, [sameCompanyDecoy.id, `DEPT-${payroll.item_number} shadow`]);

    const deptByRef = await lookupDepartments(call, { company_id: target.id, q: `dept-${payroll.item_number}` });
    assert.deepEqual(
      deptByRef.items.map((row: any) => [row.name, Number(row.item_number)]),
      [['Payroll', Number(payroll.item_number)], [`DEPT-${payroll.item_number} shadow`, Number(sameCompanyDecoy.item_number)]],
      'DEPT-n finds that department first, inside its company',
    );
    assert.deepEqual(
      names(await lookupDepartments(call, { company_id: otherCompany.id, q: `DEPT-${payroll.item_number}` })),
      [],
      "another company's department is not found by the reference",
    );
    assert.deepEqual(names(await lookupDepartments(call, { company_id: target.id, q: 'pay' })), ['Payroll'], 'a name search stays inside the company');
    assert.deepEqual(names(await lookupDepartments(call, { company_id: target.id, q: `DEPT-${closedDept.item_number}` })), [], 'a disabled department is not offered');
    assert.equal(Number(elsewhere.item_number) > 0, true);

    const supplier = async (name: string) => one(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
    const cisco = await supplier('Cisco');
    const forti = await supplier('Fortinet');
    const contract = async (name: string, companyId: string, supplierId: string, disabled = false) => one(
      `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date, status, disabled_at)
       VALUES ($1, $2, $3, $4, '2026-01-01', $5, $6) RETURNING id, item_number`,
      [tenantId, name, companyId, supplierId, disabled ? 'disabled' : 'enabled', disabled ? PAST : null],
    );
    const care = await contract('Cisco Care', target.id, cisco.id);
    const careDecoy = await contract('Later contract', target.id, cisco.id);
    const otherVendor = await contract('Forti Care', target.id, forti.id);
    const closedContract = await contract('Closed care', target.id, cisco.id, true);
    await runner.query(`UPDATE contracts SET name = $2 WHERE id = $1`, [careDecoy.id, `CTR-${care.item_number} shadow`]);

    const contractByRef = await lookupContracts(call, { supplier_id: cisco.id, q: `ctr-${care.item_number}` });
    assert.deepEqual(
      contractByRef.items.map((row: any) => [row.name, Number(row.item_number)]),
      [['Cisco Care', Number(care.item_number)], [`CTR-${care.item_number} shadow`, Number(careDecoy.item_number)]],
      'CTR-n finds that contract first, with its number, inside its vendor',
    );
    assert.deepEqual(
      names(await lookupContracts(call, { supplier_id: forti.id, q: `CTR-${care.item_number}` })),
      [],
      "another vendor's contract is not found by the reference",
    );
    assert.deepEqual(names(await lookupContracts(call, { supplier_id: cisco.id, q: 'care' })), ['Cisco Care'], 'a name search is unchanged');
    assert.deepEqual(names(await lookupContracts(call, { q: `CTR-${closedContract.item_number}` })), [], 'a disabled contract is not offered');
    assert.equal(otherVendor.id.length > 0, true);

    const [rolePresent] = await runner.query(`SELECT to_regrole('kanap_data_limited') IS NOT NULL AS present`);
    if (rolePresent.present !== true) {
      if (process.env.CI) throw new Error('the role kanap_data_limited is missing');
      console.log('company/department/contract reference: limited-access part skipped (no kanap_data_limited role)');
      return;
    }
    const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Lookup limited') RETURNING id`, [tenantId]);
    const userId = randomUUID();
    await runner.query(
      `INSERT INTO users (id, tenant_id, email, role_id, status, data_access_mode) VALUES ($1, $2, $3, $4, 'enabled', 'limited')`,
      [userId, tenantId, `lookup-limited-${userId.slice(0, 8)}@example.invalid`, role.id],
    );
    await runner.query(
      `INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'read')`,
      [tenantId, userId, target.id],
    );
    const hidden = await contract('Hidden care', otherCompany.id, cisco.id);
    await runner.query(`SELECT data_access_apply($1)`, [userId]);
    assert.deepEqual(
      names(await lookupContracts(call, { q: `CTR-${hidden.item_number}` })),
      [],
      'a limited person does not find a contract outside their companies, even by its reference',
    );
    assert.deepEqual(
      (await lookupContracts(call, { q: `ctr-${care.item_number}` })).items.map((row: any) => row.name),
      ['Cisco Care', `CTR-${care.item_number} shadow`],
      'a contract of a company they read is still found by its reference',
    );
    // Companies and departments carry no data-access policy: the same person still finds them.
    assert.equal(
      (await lookupReference(call, COMPANY_LOOKUP, { q: `COMP-${otherCompany.item_number}` })).items.length,
      1,
      'companies stay visible: the picker filters them on the client',
    );
  });
  console.log('ok - COMP-n, DEPT-n and CTR-n find their row first; a contract outside a limited access stays hidden');
}

async function testTenantPredicate() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantA = await insertTenant(runner, 'a');
    const tenantB = await insertTenant(runner, 'b');
    await useTenant(runner, tenantA);
    await insertSuppliers(runner, tenantA, ['Shared name A']);
    await useTenant(runner, tenantB);
    await insertSuppliers(runner, tenantB, ['Shared name B']);
    // The session is on tenant B, so RLS lets B's rows through: only the
    // statement's own tenant predicate can keep them out of A's lookup.
    const asA = await runLookup(runner.manager, tenantA, SUPPLIER_LOOKUP, { q: 'shared' });
    assert.deepEqual(asA.items, [], 'a lookup for tenant A never returns tenant B rows, whatever the session');
    const asB = await runLookup(runner.manager, tenantB, SUPPLIER_LOOKUP, { q: 'shared' });
    assert.deepEqual(names(asB), ['Shared name B']);
    const byIdsAsA = await runLookup(runner.manager, tenantA, SUPPLIER_LOOKUP, { ids: [String(asB.items[0] && (asB.items[0] as any).id)] });
    assert.deepEqual(byIdsAsA.items, [], 'ids of another tenant return nothing');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
  console.log('ok - every statement carries its tenant predicate besides RLS');
}

async function testLimitAndCap() {
  await withTenant(async (runner, tenantId) => {
    await runner.query(
      `INSERT INTO suppliers (tenant_id, name) SELECT $1, 'Bulk supplier ' || lpad(g::text, 4, '0') FROM generate_series(1, 1100) g`,
      [tenantId],
    );
    const call = { manager: runner.manager, tenantId };
    const first = await lookupReference(call, SUPPLIER_LOOKUP, { q: 'bulk' });
    assert.equal(first.items.length, 30, 'default page: 30 rows');
    assert.equal(first.has_more, true);
    assert.equal((await lookupReference(call, SUPPLIER_LOOKUP, { q: 'bulk', limit: '5' })).items.length, 5);
    assert.equal((await lookupReference(call, SUPPLIER_LOOKUP, { q: 'bulk', limit: '1000' })).items.length, 50, 'capped at 50');
    const far = await lookupReference(call, SUPPLIER_LOOKUP, { q: 'supplier 1099' });
    assert.deepEqual(names(far), ['Bulk supplier 1099'], 'a row beyond the first 1,000 is found by typing');
    assert.equal(far.has_more, false);
  });
  console.log('ok - page of 30 by default, capped at 50, the 1,099th row findable');
}

async function testLifecycleAndIds() {
  await withTenant(async (runner, tenantId) => {
    const active = await insertSuppliers(runner, tenantId, ['Open vendor']);
    const closed = await insertSuppliers(runner, tenantId, ['Closed vendor'], { disabled: true });
    const call = { manager: runner.manager, tenantId };
    assert.deepEqual(names(await lookupReference(call, SUPPLIER_LOOKUP, { q: 'vendor' })), ['Open vendor'], 'search offers active rows');
    const ids = [closed.get('Closed vendor')!, active.get('Open vendor')!];
    const byIds = await lookupReference(call, SUPPLIER_LOOKUP, { ids: ids.join(','), q: 'nothing matches this' });
    assert.deepEqual(names(byIds).sort(), ['Closed vendor', 'Open vendor'], 'ids return any lifecycle and ignore the text');
    const repeated = await lookupReference(call, SUPPLIER_LOOKUP, { ids: [ids[0], 'not-a-uuid'] });
    assert.deepEqual(names(repeated), ['Closed vendor'], 'repeated ids parameter, malformed ids dropped');
    assert.deepEqual((await lookupReference(call, SUPPLIER_LOOKUP, { ids: 'not-a-uuid' })).items, []);
  });
  console.log('ok - search offers active rows; ids return chosen rows of any lifecycle');
}

function testParsing() {
  assert.equal(parseLookupIds(undefined), null);
  assert.equal(parseLookupIds(''), null);
  const id = randomUUID();
  assert.deepEqual(parseLookupIds(`${id.toUpperCase()}, ${id}`), [id], 'deduplicated, lower-cased');
  assert.throws(() => parseLookupIds(Array.from({ length: LOOKUP_MAX_IDS + 1 }, () => randomUUID()).join(',')), /At most 100 ids/);
  const long = parseLookupRequest({ q: `  ${'x'.repeat(300)}  ` });
  assert.equal(long.q?.length, 100, 'the text is trimmed and cut at 100 characters');
  assert.equal(parseLookupRequest({ limit: '-3' }).limit, null);
  console.log('ok - request parsing: ids, text, limit');
}

async function testUsersByNameOnly() {
  await withTenant(async (runner, tenantId) => {
    const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Lookup role') RETURNING id`, [tenantId]);
    const user = async (first: string | null, last: string | null, email: string, status = 'enabled') => (await runner.query(
      `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, role.id, first, last, email, status],
    ))[0].id as string;
    await user('Hélène', 'Dupré', 'hdupre@example.invalid');
    await user('Marc', 'Zola', 'helene.fake@example.invalid');
    await user('Albert', 'Dupont', 'adupont@example.invalid');
    const nameless = await user(null, null, 'noname@example.invalid');
    await user('Helene', 'Gone', 'gone@example.invalid', 'disabled');
    const call = { manager: runner.manager, tenantId };
    const found = await lookupReference(call, USER_LOOKUP, { q: 'helene' });
    assert.deepEqual(found.items.map((u: any) => displayName(u)), ['Hélène Dupré'], 'names only: an email is not searched, disabled people are not offered');
    assert.equal((found.items[0] as any).email, null, 'no email for a person with a name');
    assert.deepEqual((await lookupReference(call, USER_LOOKUP, { q: 'dupre helene' })).items.length, 1, '"last first" is searched too');
    const all = await lookupReference(call, USER_LOOKUP, {});
    assert.deepEqual(all.items.map((u: any) => u.last_name ?? u.email), ['Dupont', 'Dupré', 'noname@example.invalid', 'Zola'], 'sorted by last name (email when no name)');
    const byEmail = await lookupReference(call, USER_LOOKUP, { q: 'noname' });
    assert.deepEqual(byEmail.items.map((u: any) => u.id), [nameless], 'a person without a name is found and shown by email');
    assert.equal((byEmail.items[0] as any).email, 'noname@example.invalid');
    assert.deepEqual((await lookupReference(call, USER_LOOKUP, { q: 'dup' })).items.map((u: any) => u.last_name), ['Dupont', 'Dupré'], 'a last name start ranks first');
  });
  console.log('ok - people: names only, last name order, email only for a nameless person');
}

async function testUsersSharingAName() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = await insertTenant(runner, 'a');
    const otherTenant = await insertTenant(runner, 'b');
    const insertUsers = async (tenant: string, rows: Array<[string | null, string | null, string, string?]>) => {
      await useTenant(runner, tenant);
      const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Lookup role') RETURNING id`, [tenant]);
      const ids = new Map<string, string>();
      for (const [first, last, email, status] of rows) {
        const [row] = await runner.query(
          `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [tenant, role.id, first, last, email, status ?? 'enabled'],
        );
        ids.set(email, row.id);
      }
      return ids;
    };
    // The twin in the other tenant shares Unique Person's name: it must not count.
    await insertUsers(otherTenant, [['Unique', 'Person', 'unique.elsewhere@example.invalid']]);
    const ids = await insertUsers(tenantId, [
      ['Ana', 'Diaz', 'ana.user@example.invalid'],
      [' ana', 'diaz ', 'ana.admin@example.invalid'],
      ['Unique', 'Person', 'unique@example.invalid'],
      [null, null, 'nameless@example.invalid'],
      // A disabled account still makes a name shared: its stored assignments read the same everywhere.
      ['Bob', 'Martin', 'bob@example.invalid'],
      ['Bob', 'Martin', 'bob.old@example.invalid', 'disabled'],
    ]);
    const call = { manager: runner.manager, tenantId };
    const emailOf = new Map(
      (await lookupReference(call, USER_LOOKUP, { ids: Array.from(ids.values()).join(',') })).items.map((u: any) => [u.id, u.email]),
    );
    assert.equal(emailOf.get(ids.get('ana.user@example.invalid')!), 'ana.user@example.invalid', 'a shared name (case and spaces ignored) shows the email');
    assert.equal(emailOf.get(ids.get('ana.admin@example.invalid')!), 'ana.admin@example.invalid');
    assert.equal(emailOf.get(ids.get('unique@example.invalid')!), null, 'a unique name keeps no email, whatever another tenant holds');
    assert.equal(emailOf.get(ids.get('nameless@example.invalid')!), 'nameless@example.invalid', 'a nameless person keeps its email');
    assert.equal(emailOf.get(ids.get('bob@example.invalid')!), 'bob@example.invalid', 'a disabled twin makes the name shared');
    assert.equal(emailOf.get(ids.get('bob.old@example.invalid')!), 'bob.old@example.invalid', 'the disabled twin reads its email when hydrated');

    const byTwinEmail = await lookupReference(call, USER_LOOKUP, { q: 'ana.admin@' });
    assert.deepEqual(byTwinEmail.items.map((u: any) => u.id), [ids.get('ana.admin@example.invalid')], 'the email shown finds its account');
    assert.deepEqual((await lookupReference(call, USER_LOOKUP, { q: 'unique@example' })).items, [], 'a unique name is still not found by email');
    assert.deepEqual(
      (await lookupReference(call, USER_LOOKUP, { q: 'ana diaz' })).items.map((u: any) => u.email).sort(),
      ['ana.admin@example.invalid', 'ana.user@example.invalid'],
      'both twins are found by their name, each with its email',
    );

    // The knowledge contributor options label the same people the same way (enabled only).
    const knowledge = Object.create(KnowledgeService.prototype) as KnowledgeService;
    const options = await knowledge.listContributorOptions({ manager: runner.manager });
    const labels = new Map(options.map((option) => [option.email, option.label]));
    assert.equal(labels.get('ana.user@example.invalid'), 'ana.user@example.invalid');
    assert.equal(labels.get('ana.admin@example.invalid'), 'ana.admin@example.invalid');
    assert.equal(labels.get('bob@example.invalid'), 'bob@example.invalid', 'a disabled twin counts for the contributor options too');
    assert.equal(labels.get('unique@example.invalid'), 'Unique Person');
    assert.equal(labels.get('nameless@example.invalid'), 'nameless@example.invalid');
    assert.equal(labels.has('unique.elsewhere@example.invalid'), false);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
  console.log('ok - people sharing a name show (and are found by) their email; unique names stay names only');
}

async function testScopes() {
  await withTenant(async (runner, tenantId) => {
    const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;
    const chartA = await one(`INSERT INTO chart_of_accounts (tenant_id, code, name, country_iso) VALUES ($1, 'LKA', 'Chart A', 'FR') RETURNING id`, [tenantId]);
    const chartB = await one(`INSERT INTO chart_of_accounts (tenant_id, code, name, country_iso, is_global_default) VALUES ($1, 'LKB', 'Chart B', 'FR', true) RETURNING id`, [tenantId]);
    const companyA = await one(`INSERT INTO companies (tenant_id, name, country_iso, city, coa_id) VALUES ($1, 'Company A', 'FR', 'Lyon', $2) RETURNING id`, [tenantId, chartA]);
    const companyNoChart = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Company without chart', 'FR', 'Lyon') RETURNING id`, [tenantId]);
    for (const [chart, number, name] of [[chartA, 6100, 'Software licences'], [chartA, 2610, 'Hardware 61'], [chartA, 6200, 'Logiciels réseau'], [chartB, 6100, 'Other chart licences']] as const) {
      await runner.query(`INSERT INTO accounts (tenant_id, coa_id, account_number, account_name) VALUES ($1, $2, $3, $4)`, [tenantId, chart, number, name]);
    }
    const call = { manager: runner.manager, tenantId };
    const chartAAccounts = await lookupAccounts(call, { companyId: companyA });
    assert.deepEqual(chartAAccounts.items.map((a: any) => Number(a.account_number)), [2610, 6100, 6200], "the company's chart only, by number");
    assert.deepEqual((await lookupAccounts(call, { companyId: companyA, q: '61' })).items.map((a: any) => a.account_name), ['Software licences', 'Hardware 61'], 'a number start ranks first');
    assert.deepEqual((await lookupAccounts(call, { companyId: companyA, q: 'logiciels reseau' })).items.length, 1);
    assert.deepEqual((await lookupAccounts(call, { companyId: companyNoChart })).items.map((a: any) => a.account_name), ['Other chart licences'], 'no chart: the global default chart');
    await assert.rejects(() => lookupAccounts(call, { companyId: 'nope' }), /companyId must be a uuid/);

    await runner.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Finance A'), ($1, $3, 'Finance B')`, [tenantId, companyA, companyNoChart]);
    assert.deepEqual(names(await lookupDepartments(call, { company_id: companyA, q: 'fin' })), ['Finance A'], "one company's departments");
    assert.deepEqual(names(await lookupDepartments(call, { company_ids: `${companyA},${companyNoChart}`, q: 'fin' })).sort(), ['Finance A', 'Finance B'], 'several companies');
    assert.deepEqual(names(await lookupDepartments(call, { company_ids: [companyNoChart], q: 'fin' })), ['Finance B'], 'a list of ids');
    await assert.rejects(() => lookupDepartments(call, { company_ids: 'nope' }), /company_ids must be a uuid/);

    const supplierA = await one(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Cisco') RETURNING id`, [tenantId]);
    const supplierB = await one(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Fortinet') RETURNING id`, [tenantId]);
    const ciscoCare = await one(
      `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date) VALUES ($1, 'Cisco Care', $2, $3, '2026-01-01') RETURNING id`,
      [tenantId, companyA, supplierA],
    );
    const fortiCare = await one(
      `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date) VALUES ($1, 'FortiCare', $2, $3, '2026-01-01') RETURNING id`,
      [tenantId, companyA, supplierB],
    );
    assert.deepEqual(names(await lookupContracts(call, { supplier_id: supplierA, q: 'care' })), ['Cisco Care'], "one vendor's contracts");
    assert.deepEqual(
      names(await lookupContracts(call, { supplier_id: supplierA, ids: `${ciscoCare},${fortiCare}` })).sort(),
      ['Cisco Care', 'FortiCare'],
      'ids hydrate a contract of another vendor',
    );
    await assert.rejects(() => lookupContracts(call, { supplier_id: 'nope' }), /supplier_id must be a uuid/);

    const axis1 = await one(`INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'lk1', 'Axis 1') RETURNING id`, [tenantId]);
    const axis2 = await one(`INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'lk2', 'Axis 2') RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, 'Réseau'), ($1, $3, 'Réseau bis')`, [tenantId, axis1, axis2]);
    assert.deepEqual(names(await lookupAnalyticsValues(call, { axis_id: axis1, q: 'reseau' })), ['Réseau'], "one dimension's values");
  });
  console.log("ok - scopes: a company's chart (global default without one), a company's departments, a dimension's values");
}

async function testAccountNature() {
  await withTenant(async (runner, tenantId) => {
    const [chart] = await runner.query(`INSERT INTO chart_of_accounts (tenant_id, code, name, country_iso) VALUES ($1, 'LKN', 'Chart N', 'FR') RETURNING id`, [tenantId]);
    const ids: Record<string, string> = {};
    for (const [number, name, nature] of [[6100, 'Licences', 'opex'], [2100, 'Servers', 'capex'], [6900, 'Shared', null]] as const) {
      const [row] = await runner.query(
        `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name, nature) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, chart.id, number, name, nature],
      );
      ids[name] = row.id;
    }
    const call = { manager: runner.manager, tenantId };
    const offered = async (query: Record<string, unknown>) => (await lookupAccounts(call, { coaId: chart.id, ...query })).items.map((a: any) => `${a.account_name}:${a.nature ?? 'both'}`);
    assert.deepEqual(await offered({}), ['Servers:capex', 'Licences:opex', 'Shared:both'], 'no nature: every account, with its nature');
    assert.deepEqual(await offered({ nature: 'opex' }), ['Licences:opex', 'Shared:both'], 'OPEX lines: OPEX accounts and accounts for both');
    assert.deepEqual(await offered({ nature: 'capex' }), ['Servers:capex', 'Shared:both'], 'CAPEX lines: CAPEX accounts and accounts for both');
    assert.deepEqual(await offered({ nature: 'capex', q: 'lic' }), [], 'the search stays within the nature');
    const hydrated = await lookupAccounts(call, { nature: 'capex', ids: ids.Licences });
    assert.deepEqual(hydrated.items.map((a: any) => a.account_name), ['Licences'], 'ids hydrate an account of the other type');
    await assert.rejects(() => lookupAccounts(call, { nature: 'both' }), /nature must be 'opex' or 'capex'/);
  });
  console.log('ok - account nature: the accounts a line type may use, ids unfiltered');
}

async function testValueAppliesTo() {
  await withTenant(async (runner, tenantId) => {
    const [axis] = await runner.query(`INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'lkv', 'Nature') RETURNING id`, [tenantId]);
    const [otherAxis] = await runner.query(`INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'lkw', 'Other') RETURNING id`, [tenantId]);
    const ids: Record<string, string> = {};
    for (const [name, appliesTo] of [['Abonnements SaaS', 'opex'], ['Matériel', 'capex'], ['Licences', null]] as const) {
      const [row] = await runner.query(
        `INSERT INTO analytics_categories (tenant_id, axis_id, name, applies_to) VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenantId, axis.id, name, appliesTo],
      );
      ids[name] = row.id;
    }
    await runner.query(`INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, 'Elsewhere')`, [tenantId, otherAxis.id]);
    const call = { manager: runner.manager, tenantId };
    const offered = async (query: Record<string, unknown>) =>
      (await lookupAnalyticsValues(call, { axis_id: axis.id, ...query })).items.map((v: any) => `${v.name}:${v.applies_to ?? 'both'}`);
    assert.deepEqual(await offered({}), ['Abonnements SaaS:opex', 'Licences:both', 'Matériel:capex'], 'no type: every value, with its type');
    assert.deepEqual(await offered({ applies_to: 'opex' }), ['Abonnements SaaS:opex', 'Licences:both'], 'OPEX lines: OPEX values and values for both');
    assert.deepEqual(await offered({ applies_to: 'capex' }), ['Licences:both', 'Matériel:capex'], 'CAPEX lines: CAPEX values and values for both');
    assert.deepEqual(await offered({ applies_to: 'capex', q: 'abon' }), [], 'the search stays within the type');
    assert.deepEqual(await offered({ applies_to: 'opex', q: 'abon' }), ['Abonnements SaaS:opex']);
    assert.deepEqual(await offered({ applies_to: '' }), ['Abonnements SaaS:opex', 'Licences:both', 'Matériel:capex'], 'blank is no filter');
    const hydrated = await lookupAnalyticsValues(call, { applies_to: 'capex', ids: ids['Abonnements SaaS'] });
    assert.deepEqual(hydrated.items.map((v: any) => [v.name, v.applies_to]), [['Abonnements SaaS', 'opex']], 'ids hydrate a value of the other type');
    await assert.rejects(() => lookupAnalyticsValues(call, { axis_id: axis.id, applies_to: 'both' }), /applies_to must be 'opex' or 'capex'\./);
  });
  console.log('ok - value applies_to: the values a line type may choose, ids unfiltered');
}

async function testBusinessProcessPath() {
  await withTenant(async (runner, tenantId) => {
    const one = async (name: string, parentId: string | null) => (await runner.query(
      `INSERT INTO business_processes (tenant_id, name, parent_id) VALUES ($1, $2, $3) RETURNING id`,
      [tenantId, name, parentId],
    ))[0].id as string;
    const production = await one('Production', null);
    const aging = await one('Aging', production);
    await one('Caves', aging);
    const call = { manager: runner.manager, tenantId };
    const byName = await lookupReference(call, BUSINESS_PROCESS_LOOKUP, { q: 'aging' });
    assert.deepEqual(
      byName.items.map((row: any) => [row.name, row.path]),
      [['Aging', 'Production › Aging'], ['Caves', 'Production › Aging › Caves']],
      'a name match and a path match both return the path; the name that starts with the text ranks first',
    );
    const byParent = await lookupReference(call, BUSINESS_PROCESS_LOOKUP, { q: 'production' });
    assert.deepEqual(
      byParent.items.map((row: any) => row.path).sort(),
      ['Production', 'Production › Aging', 'Production › Aging › Caves'],
      'part of a parent name finds the parent and the processes under it',
    );
    const hydrated = await lookupReference(call, BUSINESS_PROCESS_LOOKUP, { ids: aging });
    assert.deepEqual(
      hydrated.items.map((row: any) => [row.name, row.path]),
      [['Aging', 'Production › Aging']],
      'ids return the path too',
    );
  });
  console.log('ok - business process lookup returns the path and finds a child by its parent');
}

/**
 * The picker shows the path of a process, so the list orders the tree and not the names: a parent,
 * then its sub-processes under it, then the next process. Ordered by their own name, the children
 * would come out around their parent ("Cheese Aging…" above "Cheese Production Management",
 * "Quality…" far below it).
 */
async function testBusinessProcessTreeOrder() {
  await withTenant(async (runner, tenantId) => {
    const one = async (name: string, parentId: string | null) => (await runner.query(
      `INSERT INTO business_processes (tenant_id, name, parent_id) VALUES ($1, $2, $3) RETURNING id`,
      [tenantId, name, parentId],
    ))[0].id as string;
    const management = await one('Cheese Production Management', null);
    await one('Cheese Aging & Maturation', management);
    await one('Quality Control & Certification', management);
    await one('Sales', null);

    const call = { manager: runner.manager, tenantId };
    assert.deepEqual(
      names(await lookupReference(call, BUSINESS_PROCESS_LOOKUP, {})),
      ['Cheese Production Management', 'Cheese Aging & Maturation', 'Quality Control & Certification', 'Sales'],
      'a parent comes before its sub-processes, whatever their own name',
    );
  });
  console.log('ok - business process lookup orders the tree: a parent, then its sub-processes');
}

async function main() {
  await dataSource.initialize();
  try {
    testParsing();
    await testAccentAndCaseFolding();
    await testPrefixFirstOrder();
    await testSupplierReference();
    await testCompanyDepartmentContractReference();
    await testTenantPredicate();
    await testLimitAndCap();
    await testLifecycleAndIds();
    await testUsersByNameOnly();
    await testUsersSharingAName();
    await testScopes();
    await testAccountNature();
    await testValueAppliesTo();
    await testBusinessProcessPath();
    await testBusinessProcessTreeOrder();
    console.log('reference-lookup.integration.spec: ok');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
