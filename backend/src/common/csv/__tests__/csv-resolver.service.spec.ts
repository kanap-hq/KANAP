import * as assert from 'node:assert/strict';
import { CsvResolverService } from '../csv-resolver.service';
import { CsvFieldDefinition, CsvFieldType } from '../csv-field.types';

/**
 * Mock EntityManager for testing
 */
function createMockManager(data: Record<string, any[]>) {
  // Two queries in flight at once are the node-postgres warning
  // (`client.query() when the client is already executing a query`).
  let busy = 0;
  return {
    query: async (sql: string, params: any[]) => {
      if (busy > 0) throw new Error('client.query() when the client is already executing a query');
      busy += 1;
      try {
        await new Promise((resolve) => setImmediate(resolve));
        // Extract table name from query
        const tableMatch = sql.match(/FROM (\w+)/i);
        const tableName = tableMatch?.[1] || '';
        const tenantId = params[0];

        // Return mock data for the table
        return data[tableName]?.filter((row) => row.tenant_id === tenantId) || [];
      } finally {
        busy -= 1;
      }
    },
  } as any;
}

// ===== Tests =====

async function testPreloadResolversLoadsUsers() {
  const service = new CsvResolverService();

  const mockData = {
    users: [
      { id: 'u1', email: 'alice@example.com', tenant_id: 't1' },
      { id: 'u2', email: 'Bob@Example.com', tenant_id: 't1' },
      { id: 'u3', email: 'charlie@other.com', tenant_id: 't2' },
    ],
  };

  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'assignee_email', entityProperty: 'assignee_user_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
  ];

  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));

  assert.ok(cache.has('users'));
  assert.equal(cache.get('users')?.size, 2);
}

async function testResolveWithCaseInsensitiveMatch() {
  const service = new CsvResolverService();

  const mockData = {
    users: [
      { id: 'u1', email: 'Alice@Example.com', tenant_id: 't1' },
    ],
  };

  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'email', entityProperty: 'user_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
  ];

  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));

  // Test various case variations
  assert.equal(service.resolveId('users', 'alice@example.com', cache), 'u1');
  assert.equal(service.resolveId('users', 'ALICE@EXAMPLE.COM', cache), 'u1');
  assert.equal(service.resolveId('users', 'Alice@Example.com', cache), 'u1');
  assert.equal(service.resolveId('users', '  alice@example.com  ', cache), 'u1');
}

async function testResolveReturnsNullForNotFound() {
  const service = new CsvResolverService();

  const mockData = {
    users: [
      { id: 'u1', email: 'alice@example.com', tenant_id: 't1' },
    ],
  };

  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'email', entityProperty: 'user_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
  ];

  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));

  assert.equal(service.resolveId('users', 'notfound@example.com', cache), null);
  assert.equal(service.resolveId('users', '', cache), null);
  assert.equal(service.resolveId('users', null, cache), null);
  assert.equal(service.resolveId('users', undefined, cache), null);
}

async function testResolveSuppliersByName() {
  const service = new CsvResolverService();

  const mockData = {
    suppliers: [
      { id: 's1', name: 'Acme Corp', tenant_id: 't1' },
      { id: 's2', name: 'Big Company', tenant_id: 't1' },
    ],
  };

  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'supplier', entityProperty: 'supplier_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'suppliers' },
  ];

  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));

  assert.equal(service.resolveId('suppliers', 'acme corp', cache), 's1');
  assert.equal(service.resolveId('suppliers', 'ACME CORP', cache), 's1');
  assert.equal(service.resolveId('suppliers', 'Big Company', cache), 's2');
}

async function testReverseResolve() {
  const service = new CsvResolverService();

  const mockData = {
    users: [
      { id: 'u1', email: 'alice@example.com', tenant_id: 't1' },
    ],
  };

  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'email', entityProperty: 'user_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
  ];

  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));

  // Build reverse lookup
  const reverseLookup = service.buildReverseLookup('users', cache);

  assert.equal(reverseLookup.get('u1'), 'alice@example.com');
  assert.equal(reverseLookup.get('u999'), undefined);
}

async function testPreloadMultipleEntityTypes() {
  const service = new CsvResolverService();

  const mockData = {
    users: [
      { id: 'u1', email: 'alice@example.com', tenant_id: 't1' },
    ],
    suppliers: [
      { id: 's1', name: 'Acme Corp', tenant_id: 't1' },
    ],
    companies: [
      { id: 'c1', name: 'Test Company', tenant_id: 't1' },
    ],
  };

  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'email', entityProperty: 'user_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
    { csvColumn: 'supplier', entityProperty: 'supplier_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'suppliers' },
    { csvColumn: 'company', entityProperty: 'company_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'companies' },
  ];

  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));

  assert.equal(cache.size, 3);
  assert.ok(cache.has('users'));
  assert.ok(cache.has('suppliers'));
  assert.ok(cache.has('companies'));
}

async function testIsSupportedEntity() {
  const service = new CsvResolverService();

  assert.equal(service.isSupported('users'), true);
  assert.equal(service.isSupported('suppliers'), true);
  assert.equal(service.isSupported('unknown_entity'), false);
}

async function testGetLookupColumn() {
  const service = new CsvResolverService();

  assert.equal(service.getLookupColumn('users'), 'email');
  assert.equal(service.getLookupColumn('suppliers'), 'name');
  assert.equal(service.getLookupColumn('locations'), 'location_reference');
}

// ===== Run tests =====

// A task type the tenant kept as shipped also answers to the name it is shown with in each
// language ("Tâche", "Aufgabe"); a renamed one only to its own name, and a tenant's own type
// named like a translation wins. Exports still write the stored name.
async function testTaskTypesAcceptTheirShownNames() {
  const service = new CsvResolverService();
  const mockData = {
    portfolio_task_types: [
      { id: 'tt-task', name: 'Task', code: 'task', tenant_id: 't1' },
      { id: 'tt-bug', name: 'Defect', code: 'bug', tenant_id: 't1' },
      { id: 'tt-problem', name: 'Problem', code: 'problem', tenant_id: 't1' },
      { id: 'tt-own', name: 'Problème', code: null, tenant_id: 't1' },
    ],
  };
  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'task_type_name', entityProperty: 'task_type_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'portfolio_task_types' },
  ];
  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));
  assert.equal(service.resolveId('portfolio_task_types', 'Task', cache), 'tt-task');
  assert.equal(service.resolveId('portfolio_task_types', 'Tâche', cache), 'tt-task', 'French name of a kept shipped type');
  assert.equal(service.resolveId('portfolio_task_types', 'aufgabe', cache), 'tt-task', 'German name, any case');
  assert.equal(service.resolveId('portfolio_task_types', 'Anomalie', cache), null, 'a renamed type answers to its own name only');
  assert.equal(service.resolveId('portfolio_task_types', 'Defect', cache), 'tt-bug');
  assert.equal(service.resolveId('portfolio_task_types', 'Problème', cache), 'tt-own', 'a tenant type named like a translation wins');
  assert.equal(service.resolveId('portfolio_task_types', 'Problema', cache), 'tt-problem');
  assert.equal(service.reverseResolve('portfolio_task_types', 'tt-task', cache), 'Task', 'exports write the stored name');
}


// Lot I3 of 26.11.9: a name of the file finds a record once accents are set aside, for the families
// looked up by name; case aside first, as before; several names answering are an ambiguity.
async function testNamesBeyondAccents() {
  const service = new CsvResolverService();
  const mockData = {
    suppliers: [
      { id: 's1', name: 'Société Générale', item_number: 4, tenant_id: 't1' },
      { id: 's2', name: 'Café', item_number: 7, tenant_id: 't1' },
      { id: 's3', name: 'Cafè', item_number: 8, tenant_id: 't1' },
    ],
    companies: [
      { id: 'c1', name: 'Café', item_number: 1, tenant_id: 't1' },
      { id: 'c2', name: 'Cafe', item_number: 2, tenant_id: 't1' },
    ],
    portfolio_sources: [
      { id: 'p1', name: 'Métier', tenant_id: 't1' },
      { id: 'p2', name: 'Metièr', tenant_id: 't1' },
    ],
  };
  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'supplier_name', entityProperty: 'supplier_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'suppliers' },
    { csvColumn: 'company_name', entityProperty: 'company_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'companies' },
    { csvColumn: 'source_name', entityProperty: 'source_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'portfolio_sources' },
  ];
  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));
  const beyond = { beyondCase: true };

  for (const cell of ['Societe Generale', 'SOCIETE GENERALE']) {
    const found = service.resolveName('suppliers', cell, cache, beyond);
    assert.equal(found.kind, 'one', cell);
    assert.deepEqual(found.kind === 'one' && [found.entry.id, found.how, found.target, found.ref], ['s1', 'accents', 'Société Générale', 'SUP-4'], cell);
  }
  // Case aside first: the same name, no match to list.
  const sameCase = service.resolveName('suppliers', 'société générale', cache, beyond);
  assert.deepEqual(sameCase.kind === 'one' && [sameCase.entry.id, sameCase.how], ['s1', 'case']);
  const exact = service.resolveName('suppliers', 'Société Générale', cache, beyond);
  assert.deepEqual(exact.kind === 'one' && exact.how, 'exact');
  // The case-blind lookup is unchanged: resolveId never sets accents aside.
  assert.equal(service.resolveId('suppliers', 'Societe Generale', cache), null);
  // Not beyond case (the person does not read the family, or the value was undone): not found.
  assert.deepEqual(service.resolveName('suppliers', 'Societe Generale', cache, { beyondCase: false }), { kind: 'none' });

  // "Café" and "Cafe": the file's "cafe" is "Cafe" by case, no match beyond case.
  const cafe = service.resolveName('companies', 'cafe', cache, beyond);
  assert.deepEqual(cafe.kind === 'one' && [cafe.entry.id, cafe.how, cafe.ref], ['c2', 'case', 'COMP-2']);
  // "Café" and "Cafè": the file's "cafe" may be either, named by their references.
  assert.deepEqual(service.resolveName('suppliers', 'cafe', cache, beyond), { kind: 'many', names: ['SUP-7', 'SUP-8'] });
  // A family without references: named by their names.
  assert.deepEqual(service.resolveName('portfolio_sources', 'metier', cache, beyond), { kind: 'many', names: ['Métier', 'Metièr'] });
  console.log('  names beyond accents, case first, ambiguity named: OK');
}

// A site is read by its reference or by its name: a name two sites share is said as such, with their references.
async function testANameTwoSitesShare() {
  const service = new CsvResolverService();
  const cache = await service.preloadResolvers('t1', [
    { csvColumn: 'location_reference', entityProperty: 'location_id', type: CsvFieldType.FK_BY_CODE, fkEntity: 'locations' },
  ], createMockManager({ locations: [
    { id: 'l1', location_reference: 'LOC-1', name: 'Paris', tenant_id: 't1' },
    { id: 'l2', location_reference: 'LOC-2', name: 'Paris', tenant_id: 't1' },
    { id: 'l3', location_reference: 'LOC-3', name: 'Lyon', tenant_id: 't1' },
  ] }));
  assert.deepEqual(service.resolveName('locations', 'paris', cache, { beyondCase: true }), { kind: 'many', names: ['LOC-1', 'LOC-2'] });
  for (const [cell, id] of [['Lyon', 'l3'], ['LOC-2', 'l2']]) {
    const found = service.resolveName('locations', cell, cache, { beyondCase: true });
    assert.equal(found.kind === 'one' && found.entry.id, id, cell);
  }
  console.log('  a name two sites share: OK');
}

// Lot N2: a run of inner spaces is one space, as the common rule of the imports folds it: a cell
// written `Acme  Corp` (a copy-paste, a spreadsheet concatenation) finds the supplier `Acme Corp`,
// and the ranking stays `exact`, `case` or `translation`: a name that differs only by its spaces is
// no translation, and the name the record holds is never rewritten.
async function testNamesWithDoubledInnerSpaces() {
  const service = new CsvResolverService();
  const mockData = {
    suppliers: [
      { id: 's1', name: 'Acme Corp', item_number: 1, tenant_id: 't1' },
      { id: 's2', name: 'Bertie Supplies', item_number: 2, tenant_id: 't1' },
    ],
    departments: [
      { id: 'd1', name: 'New  York', company_id: 'c1', item_number: 1, tenant_id: 't1' },
      { id: 'd2', name: 'New York', company_id: 'c2', item_number: 2, tenant_id: 't1' },
      { id: 'd3', name: 'Finance', company_id: 'c1', item_number: 3, tenant_id: 't1' },
    ],
  };
  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'supplier_name', entityProperty: 'supplier_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'suppliers' },
    { csvColumn: 'department_name', entityProperty: 'department_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'departments' },
  ];
  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));
  const beyond = { beyondCase: true };

  // The case-blind lookup folds them too: the record the name holds.
  assert.equal(service.resolveId('suppliers', 'Acme  Corp', cache), 's1');
  assert.equal(service.resolveId('suppliers', '  ACME   Corp ', cache), 's1');
  const found = service.resolveName('suppliers', 'Acme  Corp', cache, beyond);
  assert.deepEqual(found.kind === 'one' && [found.entry.id, found.how, found.target, found.ref], ['s1', 'case', 'Acme Corp', 'SUP-1']);
  // A name written as the record holds it is still the exact one, and a name of no record is none.
  const written = service.resolveName('suppliers', 'Acme Corp', cache, beyond);
  assert.deepEqual(written.kind === 'one' && [written.entry.id, written.how], ['s1', 'exact']);
  assert.deepEqual(service.resolveName('suppliers', 'Acme  Works', cache, beyond), { kind: 'none' });

  // A family whose names several records may share: two records of one name, however they write it.
  const several = service.resolveName('departments', 'New York', cache, beyond);
  assert.deepEqual(
    several.kind === 'many' && [several.names, several.scoped?.how, several.scoped?.entries.map((entry) => entry.id)],
    [['DEPT-1', 'DEPT-2'], 'case', ['d1', 'd2']],
  );
  const doubled = service.resolveName('departments', 'New  York', cache, beyond);
  assert.deepEqual(doubled.kind === 'many' && doubled.names, ['DEPT-1', 'DEPT-2']);
  // One record of the name is still found, spaces aside.
  const one = service.resolveName('departments', 'Finance  ', cache, beyond);
  assert.deepEqual(one.kind === 'one' && [one.entry.id, one.how], ['d3', 'exact']);
  console.log('  a run of inner spaces finds the record, two names of one are several: OK');
}

// The same name held by several records (two departments "Finance" of two companies). A family whose
// records belong to a parent (a department to its company, a stream to its category) answers "several"
// at every tier, with the records, for the import to look the name up in the row's parent (P12, lot I7a
// of 26.12.1): the first record read no longer wins. Accents aside, a name answering several records is
// refused, naming them, even when their names are the same (T-I3a, lot I3 of 26.11.9, fixes D).
async function testSameNameOfSeveralRecordsBeyondAccents() {
  const service = new CsvResolverService();
  const mockData = {
    departments: [
      { id: 'd1', name: 'Finance', company_id: 'c1', item_number: 1, tenant_id: 't1' },
      { id: 'd2', name: 'Finance', company_id: 'c2', item_number: 2, tenant_id: 't1' },
      { id: 'd3', name: 'Études', company_id: 'c1', item_number: 3, tenant_id: 't1' },
      { id: 'd4', name: 'études', company_id: 'c2', item_number: 4, tenant_id: 't1' },
      { id: 'd5', name: 'Ventes', company_id: 'c1', item_number: 5, tenant_id: 't1' },
    ],
  };
  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'department_name', entityProperty: 'department_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'departments' },
  ];
  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));
  const beyond = { beyondCase: true };
  const several = (lookup: ReturnType<typeof service.resolveName>) =>
    lookup.kind === 'many' && [lookup.names, lookup.scoped?.how, lookup.scoped?.entries.map((entry) => [entry.id, entry.company_id])];
  assert.equal(service.parentOf('departments')?.column, 'company_id');
  assert.equal(service.parentOf('portfolio_streams')?.column, 'category_id');
  // Exactly and case aside: the records of that name, to look up in the row's company.
  assert.deepEqual(several(service.resolveName('departments', 'Finance', cache, beyond)), [['DEPT-1', 'DEPT-2'], 'case', [['d1', 'c1'], ['d2', 'c2']]]);
  assert.deepEqual(several(service.resolveName('departments', 'ÉTUDES', cache, beyond)), [['DEPT-3', 'DEPT-4'], 'case', [['d3', 'c1'], ['d4', 'c2']]]);
  // Accents aside: the same, found by its accents.
  assert.deepEqual(several(service.resolveName('departments', 'Fînance', cache, beyond)), [['DEPT-1', 'DEPT-2'], 'accents', [['d1', 'c1'], ['d2', 'c2']]]);
  assert.deepEqual(several(service.resolveName('departments', 'Etudes', cache, beyond)), [['DEPT-3', 'DEPT-4'], 'accents', [['d3', 'c1'], ['d4', 'c2']]]);
  // One record accents aside: found, as before.
  const one = service.resolveName('departments', 'Véntes', cache, beyond);
  assert.deepEqual(one.kind === 'one' && [one.entry.id, one.how, one.ref], ['d5', 'accents', 'DEPT-5']);
  console.log('  a name of several records answers them all, to settle by their parent: OK');
}

// A shipped task type found by its name in another language is a translation; e-mails and site
// references are never looked up beyond case.
async function testTranslationsAndCodesBeyondCase() {
  const service = new CsvResolverService();
  const mockData = {
    portfolio_task_types: [{ id: 'tt-task', name: 'Task', code: 'task', tenant_id: 't1' }],
    users: [{ id: 'u1', email: 'josé@example.com', first_name: 'José', last_name: 'Ruiz', tenant_id: 't1' }],
    locations: [{ id: 'l1', location_reference: 'LOC-É1', name: 'Siège', tenant_id: 't1' }],
  };
  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'task_type_name', entityProperty: 'task_type_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'portfolio_task_types' },
    { csvColumn: 'assignee_email', entityProperty: 'assignee_user_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
    { csvColumn: 'location_reference', entityProperty: 'location_id', type: CsvFieldType.FK_BY_CODE, fkEntity: 'locations' },
  ];
  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));
  const beyond = { beyondCase: true };
  const translated = service.resolveName('portfolio_task_types', 'Tâche', cache, beyond);
  assert.deepEqual(translated.kind === 'one' && [translated.entry.id, translated.how, translated.target, translated.ref], ['tt-task', 'translation', 'Task', null]);
  const shown = service.resolveName('portfolio_task_types', 'tache', cache, beyond);
  assert.deepEqual(shown.kind === 'one' && [shown.entry.id, shown.how], ['tt-task', 'translation']);
  const own = service.resolveName('portfolio_task_types', 'TASK', cache, beyond);
  assert.deepEqual(own.kind === 'one' && own.how, 'case');
  assert.deepEqual(service.resolveName('users', 'jose@example.com', cache, beyond), { kind: 'none' });
  assert.deepEqual(service.resolveName('locations', 'LOC-E1', cache, beyond), { kind: 'none' });
  assert.equal(service.matchesBeyondCase('users', { isAdmin: true }), false);
  assert.equal(service.matchesBeyondCase('locations', { isAdmin: true }), false);
  console.log('  translations noted, e-mails and site references never beyond case: OK');
}

// A site is found by its reference, and by its name when one site alone has it; a reference comes
// first, and the export writes the reference.
async function testSitesByReferenceThenName() {
  const service = new CsvResolverService();
  const site = (id: string, location_reference: string, name: string) => ({ id, location_reference, name, tenant_id: 't1' });
  const mockData = { locations: [
    site('l1', 'LOC-1', 'Datacenter  Rennes'), site('l2', 'LOC-2', 'Siège'), site('l3', 'LOC-3', 'siège'), site('l4', 'LOC-4', 'LOC-1'),
  ] };
  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'location_reference', entityProperty: 'location_id', type: CsvFieldType.FK_BY_CODE, fkEntity: 'locations' },
  ];
  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));
  assert.equal(service.resolveId('locations', 'datacenter rennes', cache), 'l1');
  const byName = service.resolveName('locations', 'Datacenter Rennes', cache, { beyondCase: false });
  assert.deepEqual(byName.kind === 'one' && [byName.entry.id, byName.target], ['l1', 'LOC-1']);
  assert.equal(service.resolveId('locations', 'LOC-1', cache), 'l1', 'a reference before the same name of another site');
  assert.equal(service.resolveId('locations', 'Siège', cache), null, 'a name two sites share finds none');
  assert.equal(service.reverseResolve('locations', 'l1', cache), 'LOC-1');
  console.log('  sites by reference, then by a name of their own: OK');
}

// Beyond case only for a family whose module the person reads.
async function testBeyondCaseFollowsReadRights() {
  const service = new CsvResolverService();
  assert.equal(service.matchesBeyondCase('suppliers', { isAdmin: true }), true);
  assert.equal(service.matchesBeyondCase('suppliers', { permissions: { suppliers: 'reader' } }), true);
  assert.equal(service.matchesBeyondCase('suppliers', { permissions: { applications: 'admin' } }), false);
  assert.equal(service.matchesBeyondCase('suppliers', null), false, 'no access given: case-blind as before');
  assert.equal(service.matchesBeyondCase('portfolio_sources', { permissions: { tasks: 'reader' } }), true);
  assert.equal(service.matchesBeyondCase('portfolio_task_types', { permissions: { portfolio_projects: 'admin' } }), false);
  assert.equal(service.matchesBeyondCase('portfolio_project_phases', { permissions: { portfolio_projects: 'reader' } }), true);
  console.log('  beyond case for the families the person reads: OK');
}

// A list of references (numbered owner columns: `ARRAY` with `fkEntity`) loads its family like a
// single reference does: without it, every name of the list read as unknown (lot I3 of 26.11.9).
async function testListOfReferencesPreloadsItsFamily() {
  const service = new CsvResolverService();
  const mockData = { users: [{ id: 'u1', email: 'alice@example.com', tenant_id: 't1' }] };
  const fields: CsvFieldDefinition[] = [
    { csvColumn: 'owner_email_1', entityProperty: 'owner_ids', type: CsvFieldType.ARRAY, fkEntity: 'users' },
  ];
  const cache = await service.preloadResolvers('t1', fields, createMockManager(mockData));
  assert.ok(cache.has('users'), 'the list preloads its family');
  assert.equal(service.resolveId('users', 'Alice@example.com', cache), 'u1');
  console.log('  a list of references preloads its family: OK');
}

(async () => {
  await testPreloadResolversLoadsUsers();
  await testResolveWithCaseInsensitiveMatch();
  await testResolveReturnsNullForNotFound();
  await testResolveSuppliersByName();
  await testReverseResolve();
  await testPreloadMultipleEntityTypes();
  await testIsSupportedEntity();
  await testGetLookupColumn();
  await testTaskTypesAcceptTheirShownNames();
  await testNamesBeyondAccents();
  await testANameTwoSitesShare();
  await testNamesWithDoubledInnerSpaces();
  await testSameNameOfSeveralRecordsBeyondAccents();
  await testTranslationsAndCodesBeyondCase();
  await testSitesByReferenceThenName();
  await testBeyondCaseFollowsReadRights();
  await testListOfReferencesPreloadsItsFamily();

  console.log('CSV resolver service tests passed.');
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
