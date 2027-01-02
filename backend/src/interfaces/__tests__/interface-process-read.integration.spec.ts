import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { AiAggregateExecutor } from '../../ai/query/ai-aggregate.executor';
import { AiQueryExecutor } from '../../ai/query/ai-query.executor';
import { AiBusinessRecordMutationSupportService } from '../../ai/mutation/ai-business-record-mutation-support.service';
import { inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesService } from '../services';
import { services } from './interface-instance.fixtures';
import { seedApps, seedInterface, seedTenant, type SeedApps } from './interface-seed-helpers';

// The Business process column of the interfaces follows the right on the business processes, as the
// Relations tabs: the list, its ids, its filter values, the interface's page and the assistant.
// Three people read the same interfaces: with the right, without it, and an administrator. A write by a
// person who does not see the process keeps it.
// @database-spec: runSpecs opens the data-source, so run-ci-tests.js runs this file in its serial database lane.

process.env.JWT_SECRET ||= 'interface-process-read-spec-secret';

type Who = 'reader' | 'administrator' | 'none';
const WITH_RIGHT: Who[] = ['reader', 'administrator'];
const RIGHTS: Record<Who, { isAdmin: boolean; permissions: Record<string, string> }> = {
  reader: { isAdmin: false, permissions: { applications: 'member', business_processes: 'reader' } },
  administrator: { isAdmin: true, permissions: {} },
  none: { isAdmin: false, permissions: { applications: 'admin' } },
};
type Fixture = { tenantId: string; apps: SeedApps; billing: string; payroll: string; invoices: string; payslips: string; rates: string; users: Record<Who, string> };

async function seed(runner: QueryRunner): Promise<Fixture> {
  const tenantId = await seedTenant(runner, 'process-read');
  const apps = await seedApps(runner, tenantId);
  const process = async (name: string) => (await runner.query(`INSERT INTO business_processes (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]))[0].id as string;
  const [billing, payroll] = [await process('Billing'), await process('Payroll')];
  const users = {} as Record<Who, string>;
  for (const who of Object.keys(RIGHTS) as Who[]) {
    const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, who === 'administrator' ? 'Administrator' : `Role ${who}`]);
    for (const [resource, level] of Object.entries(RIGHTS[who].permissions)) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, role.id, resource, level]);
    }
    const [user] = await runner.query(`INSERT INTO users (tenant_id, role_id, email, first_name, last_name, status) VALUES ($1, $2, $3, 'Process', $4, 'enabled') RETURNING id`,
      [tenantId, role.id, `${who}-${randomUUID()}@example.invalid`, who]);
    users[who] = user.id;
  }
  return {
    tenantId, apps, billing, payroll, users,
    invoices: (await seedInterface(runner, tenantId, apps, { name: 'Invoices', business_process_id: payroll })).id,
    payslips: (await seedInterface(runner, tenantId, apps, { name: 'Payslips', business_process_id: billing })).id,
    rates: (await seedInterface(runner, tenantId, apps, { name: 'Rates' })).id,
  };
}

function service(runner: QueryRunner) {
  const f = services(runner.manager);
  return new InterfacesService(f.list, f.crud, f.management, {} as any);
}
const withFixture = (fn: (runner: QueryRunner, f: Fixture) => Promise<void>) => () => inRolledBackTransaction(async (runner) => fn(runner, await seed(runner)));
const person = (runner: QueryRunner, f: Fixture, who: Who) => ({ tenantId: f.tenantId, userId: f.users[who], manager: runner.manager, ...RIGHTS[who] }) as any;
const routes = (runner: QueryRunner) => new (InterfacesController as any)(service(runner), {}, {}, {}, {}) as InterfacesController;
const filters = (model: Record<string, unknown>) => ({ filters: JSON.stringify(model) });

/** The list as the page reads it, with the usage projection, and as an API client does. */
const VIEWS = [{ view: 'usages' }, {}];

async function testList(runner: QueryRunner, f: Fixture) {
  const http = routes(runner);
  for (const view of VIEWS) {
    for (const who of WITH_RIGHT) {
      const { items } = await http.list({ ...view, sort: 'business_process_id:ASC' } as any, person(runner, f, who)) as any;
      assert.deepEqual(items.map((row: any) => [row.name, row.business_process_id, row.business_process_name, row.business_process_hidden]), [
        ['Payslips', f.billing, 'Billing', undefined], ['Invoices', f.payroll, 'Payroll', undefined], ['Rates', null, null, undefined],
      ], who);
    }
    const { items } = await http.list({ ...view, sort: 'name:ASC' } as any, person(runner, f, 'none')) as any;
    assert.deepEqual(items.map((row: any) => [row.name, row.business_process_id, row.business_process_name, row.business_process_hidden]), [
      ['Invoices', null, null, true], ['Payslips', null, null, true], ['Rates', null, null, undefined],
    ], 'an interface with a process says it has one the person does not read');
  }
}

async function testSortFiltersAndValues(runner: QueryRunner, f: Fixture) {
  const http = routes(runner);
  for (const view of VIEWS) {
    const ids = async (who: Who, query: Record<string, unknown>) => (await http.listIds({ ...view, sort: 'name:ASC', ...query } as any, person(runner, f, who)) as any).ids;
    const named: Array<[string, Record<string, unknown>]> = [
      ['an id', filters({ business_process_id: { filterType: 'set', values: [f.billing] } })],
      ['a name', filters({ business_process_name: { filterType: 'set', values: ['Billing'] } })],
      ['a text', filters({ business_process_name: { filterType: 'text', type: 'contains', filter: 'bill' } })],
    ];
    for (const [label, query] of named) {
      for (const who of WITH_RIGHT) assert.deepEqual(await ids(who, query), [f.payslips], `${who}: ${label}`);
      assert.deepEqual(await ids('none', query), [], `without the right, ${label} finds nothing`);
    }
    for (const who of WITH_RIGHT) assert.deepEqual(await ids(who, { sort: 'business_process_id:DESC' }), [f.invoices, f.payslips, f.rates], who);
    // The sort falls to the references, whose order is the creation's.
    assert.deepEqual(await ids('none', { sort: 'business_process_id:ASC' }), [f.invoices, f.payslips, f.rates]);
  }
  for (const who of WITH_RIGHT) {
    assert.deepEqual(await http.businessProcessFilterValues(person(runner, f, who)), [
      { value: null, label: null }, { value: f.billing, label: 'Billing' }, { value: f.payroll, label: 'Payroll' },
    ], who);
  }
  assert.deepEqual(await http.businessProcessFilterValues(person(runner, f, 'none')), []);
}

async function testPageAndWrites(runner: QueryRunner, f: Fixture) {
  const http = routes(runner);
  const stored = async (id: string) => (await runner.query('SELECT business_process_id AS id FROM interfaces WHERE tenant_id = $1 AND id = $2', [f.tenantId, id]))[0].id;
  for (const query of [{}, { include: 'relations,instances' }]) {
    for (const who of WITH_RIGHT) {
      const row = await http.get(f.invoices, query, person(runner, f, who)) as any;
      assert.deepEqual([row.business_process_id, row.business_process_name, row.business_process_hidden], [f.payroll, 'Payroll', undefined], who);
    }
    const hidden = await http.get(f.invoices, query, person(runner, f, 'none')) as any;
    assert.deepEqual([hidden.business_process_id, hidden.business_process_name, hidden.business_process_hidden], [null, null, true]);
    assert.equal((await http.get(f.rates, query, person(runner, f, 'none')) as any).business_process_hidden, undefined);
  }

  // A write that leaves the process out keeps it.
  const saved = await http.update(f.invoices, { overview_notes: 'One' } as any, person(runner, f, 'none')) as any;
  assert.deepEqual([saved.overview_notes, saved.business_process_id, saved.business_process_hidden], ['One', null, true]);
  // One that names it is refused with the same answer, be it the stored process, another, an unknown one or none.
  const refused = (error: any) => error.getStatus?.() === 403 && error.getResponse().code === 'LINKED_MODULE_NOT_READABLE';
  for (const next of [f.payroll, f.billing, randomUUID(), null]) {
    await assert.rejects(async () => http.update(f.invoices, { overview_notes: 'Two', business_process_id: next } as any, person(runner, f, 'none')), refused, String(next));
  }
  assert.equal(await stored(f.invoices), f.payroll);
  const draft = { name: 'New', business_purpose: 'New', source_application_id: f.apps.source, target_application_id: f.apps.target };
  await assert.rejects(http.create({ ...draft, business_process_id: f.billing } as any, person(runner, f, 'none')), refused);
  assert.equal((await http.create({ ...draft, business_process_id: null } as any, person(runner, f, 'none')) as any).business_process_id, null);

  // With the right: set, then cleared, as before.
  for (const next of [f.billing, null]) {
    const saved = await http.update(f.invoices, { business_process_id: next } as any, person(runner, f, 'reader')) as any;
    assert.deepEqual([saved.business_process_id, await stored(f.invoices)], [next, next]);
  }

  const preview = await http.previewCopy(f.payslips, person(runner, f, 'none')) as any;
  assert.doesNotMatch(JSON.stringify(preview), /Billing/);
  const copy = await http.duplicate(f.payslips, { fingerprint: preview.fingerprint }, person(runner, f, 'none')) as any;
  assert.deepEqual([copy.business_process_id, copy.business_process_hidden], [null, true]);
  assert.equal(await stored(copy.id), f.billing, 'a copy carries the process without naming it');
}

async function testAssistant(runner: QueryRunner, f: Fixture) {
  const executors = (who: Who) => {
    const policy = {
      canReadEntityType: async (_context: unknown, type: string) => RIGHTS[who].isAdmin || type === 'interfaces' || !!RIGHTS[who].permissions[type],
      effectiveAccess: async () => RIGHTS[who],
    };
    const args = (length: number) => Array.from({ length }, () => ({})) as any[];
    const query = args(24);
    query[18] = service(runner);
    query[23] = policy;
    return new (AiQueryExecutor as any)(...query) as AiQueryExecutor;
  };
  const context = (who: Who) => ({ tenantId: f.tenantId, userId: f.users[who], manager: runner.manager, isPlatformHost: false, surface: 'chat', authMethod: 'jwt', conversationId: randomUUID() }) as any;
  const list = (who: Who, input: Record<string, unknown> = {}) => executors(who).execute(context(who), { entity_type: 'interfaces', ...input } as any) as Promise<any>;
  const noted = (answer: any) => (answer.fields_withheld ?? []).some((entry: any) => entry.field === 'business_process');
  for (const who of WITH_RIGHT) {
    const all = await list(who);
    assert.equal(all.items.find((item: any) => item.label.includes('Invoices')).metadata.business_process, 'Payroll', who);
    assert.equal(noted(all), false, `${who}: list`);
    const detail = await executors(who).executeDetail(context(who), { entity_type: 'interfaces', entity_id: f.invoices } as any) as any;
    assert.match(JSON.stringify(detail), /Payroll/, `${who}: detail`);
    assert.equal(noted(detail), false, `${who}: detail`);
  }
  const blind = await list('none');
  assert.equal(blind.items.length, 3);
  assert.doesNotMatch(JSON.stringify(blind), /Billing|Payroll/);
  assert.ok(noted(blind), 'the list says the processes are not read');
  const filtered = await list('none', { filters: { business_process: 'Billing' } });
  assert.deepEqual([filtered.status, filtered.filters_ignored], ['invalid_filter', ['business_process']]);
  const detail = await executors('none').executeDetail(context('none'), { entity_type: 'interfaces', entity_id: f.invoices } as any) as any;
  assert.doesNotMatch(JSON.stringify(detail), /Billing|Payroll/);
  assert.ok(noted(detail), 'the detail says it has one');
  assert.equal(noted(await executors('none').executeDetail(context('none'), { entity_type: 'interfaces', entity_id: f.rates } as any)), false, 'nothing to say of an interface without a process');

  const aggregate = (who: Who) => {
    const args = Array.from({ length: 22 }, () => ({})) as any[];
    args[18] = service(runner);
    args[21] = (executors(who) as any).policy;
    return (new (AiAggregateExecutor as any)(...args) as AiAggregateExecutor)
      .execute(context(who), { entity_type: 'interfaces', group_by: 'business_process', function: 'count' } as any)
      .then((answer) => JSON.stringify(answer), (error) => String(error));
  };
  for (const who of WITH_RIGHT) assert.match(await aggregate(who), /Payroll/);
  assert.doesNotMatch(await aggregate('none'), /Billing|Payroll/);

  // A card that sets or clears the process shows its name: refused before any is read.
  const writes: any = Object.create(AiBusinessRecordMutationSupportService.prototype);
  const value = (who: Who, next: unknown) => {
    const { name, config } = writes.getFieldConfig('interfaces', 'business_process');
    return writes.normalizeFieldValue(context(who), 'interfaces', name, config, next, {});
  };
  for (const who of WITH_RIGHT) assert.deepEqual(await value(who, 'Billing'), { value: f.billing, displayValue: 'Billing' }, who);
  for (const next of ['Billing', 'Nothing like it', null]) {
    await assert.rejects(value('none', next), (error: any) => error.getResponse?.().code === 'LINKED_MODULE_NOT_READABLE', String(next));
  }
}

void runSpecs('interface-process-read', [
  ['the list names a process to its readers, and says when one is not read', withFixture(testList)],
  ['sort, filters and values', withFixture(testSortFiltersAndValues)],
  ['the page of an interface and its writes', withFixture(testPageAndWrites)],
  ['the assistant', withFixture(testAssistant)],
]);
