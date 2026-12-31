import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AiEntityService } from '../ai-entity.service';

function createService(overrides?: { knowledge?: Record<string, unknown> }) {
  return new AiEntityService(
    {
      searchMentionOptions: async () => ({ items: [], total: 0 }),
      listReadableLibraryIdsForUser: async () => null,
      getKnowledgeContextForEntity: async () => ({
        access: 'granted',
        total: 0,
        groups: [],
      }),
      ...(overrides?.knowledge ?? {}),
    } as any,
    {
      listReadableEntityTypes: async (_context: unknown, requested: string[]) => requested,
      adminFamiliesGap: async () => 'right',
      canReadEntityType: async () => false,
      canReadKnowledge: async () => true,
      assertEntityTypeReadAccess: async () => undefined,
    } as any,
  );
}

function createContext(query: (sql: string, params?: unknown[]) => Promise<unknown[]>) {
  return {
    tenantId: randomUUID(),
    userId: randomUUID(),
    isPlatformHost: false,
    surface: 'chat' as const,
    authMethod: 'jwt' as const,
    // The restricted search reads the JIT setting before its statement: off already, nothing to restore.
    manager: { query: async (sql: string, params?: unknown[]) => (sql.includes(`current_setting('jit')`) ? [{ jit: 'off' }] : query(sql, params)) },
  };
}

async function withFlag<T>(value: string | undefined, run: () => Promise<T>): Promise<T> {
  const previous = process.env.AI_SEARCH_INDEX_ENABLED;
  if (value === undefined) {
    delete process.env.AI_SEARCH_INDEX_ENABLED;
  } else {
    process.env.AI_SEARCH_INDEX_ENABLED = value;
  }
  try {
    return await run();
  } finally {
    if (previous === undefined) {
      delete process.env.AI_SEARCH_INDEX_ENABLED;
    } else {
      process.env.AI_SEARCH_INDEX_ENABLED = previous;
    }
  }
}

const isIndexSearch = (sql: string) => sql.includes('FROM search_index');

async function testIndexedSearchAllReadsBothBudgetNatureTypes() {
  const sqlStatements: string[] = [];
  const params: unknown[][] = [];
  const service = createService();
  const context = createContext(async (sql, bound) => {
    sqlStatements.push(sql);
    params.push(bound ?? []);
    return [];
  });

  const result = await service.searchAll(context as any, {
    query: 'billing',
    entity_types: ['budget_lines'],
    limit: 10,
  });

  assert.equal(result.complete, true);
  assert.equal(result.truncated, false);
  assert.deepEqual((result as any).failed_entity_types, []);
  assert.deepEqual((result as any).warnings, []);
  const searchStatements = sqlStatements.filter(isIndexSearch);
  assert.equal(searchStatements.length, 1);
  // The AI family reads the two index types of the budget lines; nothing reads `spend_items` directly.
  const types = params[sqlStatements.indexOf(searchStatements[0])].find((value) => Array.isArray(value)) as string[];
  assert.deepEqual(types, ['spend_items', 'capex_items']);
  assert.equal(sqlStatements.some((sql) => sql.includes('FROM spend_items')), false);
  assert.equal(sqlStatements.some((sql) => sql.includes('SAVEPOINT')), false);
  assert.equal(searchStatements[0].includes(`websearch_to_tsquery('kanap_fr'`), true);
  assert.equal(searchStatements[0].includes('similarity(label,'), true);
}

/** The historical per-nature budget search is gone: with the flag off the family still reads the index. */
async function testNoLegacyBudgetSearch() {
  await withFlag('false', async () => {
    const sqlStatements: string[] = [];
    const service = createService();
    const context = createContext(async (sql) => {
      sqlStatements.push(sql);
      return [];
    });

    await service.searchAll(context as any, {
      query: 'Eva Fried task',
      entity_types: ['budget_lines'],
      limit: 10,
    });

    assert.equal(sqlStatements.some(isIndexSearch), true, 'budget lines read the index');
    assert.equal(sqlStatements.some((sql) => sql.includes('FROM spend_items')), false, 'no legacy budget search');
  });
}

/** A failing legacy search is reported, not fatal: contracts still use the historical path. */
async function testLegacySearchAllReportsPartialEntityFailures() {
  await withFlag('false', async () => {
    const service = createService();
    const context = createContext(async (sql) => {
      if (sql.includes('FROM contracts c')) {
        throw new Error('invalid input value for enum status_state: ""');
      }
      return [];
    });

    const result = await service.searchAll(context as any, {
      query: 'contract',
      entity_types: ['contracts', 'applications'],
      limit: 10,
    });

    assert.equal(result.complete, false);
    assert.equal(result.truncated, false);
    assert.deepEqual((result as any).failed_entity_types, ['contracts']);
    assert.equal((result as any).warnings[0].entity_type, 'contracts');
  });
}

async function testIndexedSearchAllAppliesParticipationScope() {
  const sqlStatements: string[] = [];
  const service = createService();
  const context = createContext(async (sql) => {
    sqlStatements.push(sql);
    if (sql.includes('assigned_roles')) {
      // Business-contributor-only role assignment → scoped access.
      return [{ role_id: randomUUID(), role_name: 'business contributor', level: null }];
    }
    return [];
  });

  await service.searchAll(context as any, {
    query: 'roadmap',
    entity_types: ['projects', 'requests', 'tasks', 'applications', 'companies'],
    limit: 10,
  });

  const searchSql = sqlStatements.find(isIndexSearch);
  assert.ok(searchSql, 'expected a search_index query');
  assert.equal(searchSql!.includes(`search_index.entity_type <> 'projects' OR EXISTS`), true);
  assert.equal(searchSql!.includes('portfolio_project_team pt_scope'), true);
  assert.equal(searchSql!.includes(`search_index.entity_type <> 'requests' OR EXISTS`), true);
  assert.equal(searchSql!.includes('portfolio_request_team rt_scope'), true);
  assert.equal(searchSql!.includes(`search_index.entity_type <> 'tasks' OR EXISTS`), true);
  assert.equal(searchSql!.includes('assignee_user_id'), true);
  assert.equal(searchSql!.includes(`search_index.entity_type <> 'applications' OR EXISTS`), true);
  assert.equal(searchSql!.includes('application_owners ao_scope'), true);
  // Non-participation-scoped types stay unrestricted.
  assert.equal(searchSql!.includes(`search_index.entity_type <> 'companies'`), false);
}

async function testIndexedSearchAllAppliesDocumentLibraryAcl() {
  const sqlStatements: string[] = [];
  const libraryId = randomUUID();
  const service = createService({
    knowledge: {
      listReadableLibraryIdsForUser: async () => [libraryId],
    },
  });
  const context = createContext(async (sql) => {
    sqlStatements.push(sql);
    return [];
  });

  await service.searchAll(context as any, {
    query: 'runbook',
    entity_types: ['documents', 'tasks'],
    limit: 10,
  });

  const searchSql = sqlStatements.find(isIndexSearch);
  assert.ok(searchSql, 'expected a search_index query');
  assert.equal(searchSql!.includes(`search_index.entity_type <> 'documents' OR EXISTS`), true);
  assert.equal(searchSql!.includes('d_acl.library_id = ANY'), true);
}

async function testIndexedRowsMapToTheBudgetLineFamily(applicationClassifications: Record<string, string | number> = {}) {
  const updatedAt = new Date('2026-06-01T08:00:00.000Z');
  const service = createService();
  const context = createContext(async (sql) => {
    if (!isIndexSearch(sql)) return [];
    return [
      {
        entity_type: 'tasks',
        entity_id: 'task-1',
        ref_prefix: 'T',
        ref_number: 42,
        label: 'Patch servers',
        summary: 'Apply June updates',
        status: 'open',
        extra_json: { assignee: 'Eva Fried', creator: null },
        source_updated_at: updatedAt,
        total_count: 4,
        score: 4,
      },
      {
        entity_type: 'applications',
        entity_id: 'app-1',
        ref_prefix: 'APP',
        ref_number: 7,
        label: 'Billing App',
        summary: null,
        status: 'active',
        extra_json: { item_ref: 'APP-7', lifecycle: 'production', criticality: null, ...applicationClassifications },
        source_updated_at: updatedAt,
        total_count: 4,
        score: 3,
      },
      {
        entity_type: 'spend_items',
        entity_id: 'spend-1',
        ref_prefix: 'BL',
        ref_number: 9,
        label: 'License renewal',
        summary: null,
        status: 'active',
        extra_json: { supplier: 'ACME', paying_company: null, account: null, contract: null, analytics: 'Nature: Licences' },
        source_updated_at: updatedAt,
        total_count: 4,
        score: 2,
      },
      {
        entity_type: 'capex_items',
        entity_id: 'capex-1',
        ref_prefix: 'BL',
        ref_number: 3,
        label: 'Server refresh',
        summary: null,
        status: 'active',
        extra_json: null,
        source_updated_at: updatedAt,
        total_count: 4,
        score: 1,
      },
    ];
  });

  const result = await service.searchAll(context as any, {
    query: 'whatever',
    entity_types: ['tasks', 'applications', 'budget_lines'],
    limit: 10,
  });

  assert.equal(result.total, 4);
  const [task, app, spend, capex] = result.items as any[];

  assert.equal(task.type, 'tasks');
  assert.equal(task.ref, 'T-42');
  assert.equal(task.label, 'Patch servers');
  assert.equal(task.match_context, 'Apply June updates');
  assert.equal(task.updated_at, '2026-06-01T08:00:00.000Z');
  assert.deepEqual(task.metadata, { assignee: 'Eva Fried', creator: null });
  assert.equal('_score' in task, false);

  // applications take their text ref from the source sequential_id…
  assert.equal(app.ref, 'APP-7');
  assert.deepEqual(app.metadata, {
    lifecycle: 'production',
    criticality: null,
    cyber_criticality: null,
    recovery_wave: null,
    rto_minutes: null,
    rpo_minutes: null,
    category: null,
    hosting_model: null,
    data_class: null,
    version: null,
    supplier: null,
    business_owner: null,
    it_owner: null,
    ...applicationClassifications,
  });

  // …while budget lines, both natures, are the one AI family, each with its nature.
  assert.equal(spend.type, 'budget_lines');
  assert.equal(capex.type, 'budget_lines');
  assert.equal(spend.ref, 'BL-9');
  assert.equal(capex.ref, 'BL-3');
  assert.deepEqual(spend.metadata, {
    supplier: 'ACME',
    paying_company: null,
    account: null,
    contract: null,
    analytics: 'Nature: Licences',
    nature: 'opex',
  });
  // A line without an indexed analytics value has no `analytics` key in extra_json: null.
  assert.deepEqual(capex.metadata, { supplier: null, paying_company: null, account: null, contract: null, analytics: null, nature: 'capex' });
}

async function testOverflowNumberBindsNullInt() {
  const bound: unknown[][] = [];
  const service = createService();
  const context = createContext(async (sql, params) => {
    if (isIndexSearch(sql)) bound.push(params ?? []);
    return [];
  });

  const overflow = await service.searchAll(context as any, {
    query: '8149356107',
    entity_types: ['budget_lines'],
    limit: 10,
  });
  assert.deepEqual(overflow.failed_entity_types, []);
  assert.equal(bound.length, 1);
  assert.equal(bound[0][4], null, 'an int4 overflow is not bound as the record number');
  assert.equal(bound[0][5], '8149356107', 'the digits stay a text prefix');

  bound.length = 0;
  const prefixed = await service.searchAll(context as any, {
    query: 'T-8149356107',
    entity_types: ['budget_lines'],
    limit: 10,
  });
  assert.deepEqual(prefixed.failed_entity_types, []);
  assert.equal(bound[0][4], null);
  assert.equal(bound[0][5], '8149356107');
  assert.equal(bound[0][6], 'T');

  bound.length = 0;
  await service.searchAll(context as any, {
    query: '12',
    entity_types: ['budget_lines'],
    limit: 10,
  });
  assert.equal(bound[0][4], 12, 'a record number that fits is still matched exactly');
}

async function testLegacyOverflowNumberBindsNullInt() {
  await withFlag('false', async () => {
    const bound: unknown[][] = [];
    const service = createService();
    const context = createContext(async (sql, params) => {
      if (sql.includes('i.item_number = $1')) bound.push(params ?? []);
      return [];
    });
    const result = await service.searchAll(context as any, {
      query: 'INC-8149356107',
      entity_types: ['incidents'],
      limit: 10,
    });
    assert.deepEqual(result.failed_entity_types, [], JSON.stringify(result.warnings));
    assert.equal(bound.length, 1);
    assert.equal(bound[0][0], null);
    assert.equal(bound[0][1], '8149356107');
  });
}

async function testIndexedBudgetLineReferences() {
  const service = createService();
  const context = createContext(async (sql) => {
    if (!isIndexSearch(sql)) return [];
    const row = { label: 'Line', summary: null, status: 'active', extra_json: null, source_updated_at: null, total_count: 2, score: 3 };
    return [
      { ...row, entity_type: 'spend_items', entity_id: 'spend-1', ref_prefix: 'BL', ref_number: 12 },
      { ...row, entity_type: 'capex_items', entity_id: 'capex-1', ref_prefix: 'BL', ref_number: 4 },
    ];
  });

  const result = await service.searchAll(context as any, {
    query: 'Line',
    entity_types: ['budget_lines'],
    limit: 10,
  });

  assert.deepEqual((result.items as any[]).map((item) => [item.type, item.ref]), [
    ['budget_lines', 'BL-12'],
    ['budget_lines', 'BL-4'],
  ]);
}

/**
 * The five families numbered in lot R1 of 26.11.9: a query that is one of their references asks the
 * index for that number with that prefix (ranked first), and each row comes back with its reference.
 * `CTR-2` is a contract.
 */
async function testIndexedBusinessReferences() {
  const cases: Array<[string, string, string]> = [
    ['SUP-3', 'suppliers', 'SUP'],
    ['comp-1', 'companies', 'COMP'],
    ['CTCT-2', 'contacts', 'CTCT'],
    ['DEPT-4', 'departments', 'DEPT'],
    ['CTR-2', 'contracts', 'CTR'],
  ];
  for (const [query, entityType, prefix] of cases) {
    const number = Number(query.split('-')[1]);
    let asked: unknown[] = [];
    const service = createService();
    const context = createContext(async (sql, params) => {
      if (!isIndexSearch(sql)) return [];
      asked = params ?? [];
      return [{
        entity_type: entityType, entity_id: `${entityType}-1`, ref_prefix: prefix, ref_number: number,
        label: 'Record', summary: null, status: 'enabled', extra_json: null, source_updated_at: null, total_count: 1, score: 4,
      }];
    });
    const result = await withFlag(undefined, () => service.searchAll(context as any, { query, limit: 10 }));
    assert.ok(asked.includes(number), `${query}: the index is asked for number ${number}`);
    assert.ok(asked.includes(prefix), `${query}: ranked on the prefix ${prefix}`);
    assert.deepEqual((result.items as any[]).map((item) => [item.type, item.ref]), [[entityType, `${prefix}-${number}`]], query);
  }
  // A number written with a leading zero is no reference (SUP-013, an ERP ID): a text search.
  for (const query of ['SUP-013', 'CTR-07']) {
    let asked: unknown[] = [];
    const service = createService();
    const context = createContext(async (sql, params) => {
      if (isIndexSearch(sql)) asked = params ?? [];
      return [];
    });
    await withFlag(undefined, () => service.searchAll(context as any, { query, limit: 10 }));
    const number = Number(query.split('-')[1]);
    assert.ok(asked.includes(query), `${query}: searched as text`);
    assert.ok(!asked.includes(number), `${query}: no reference number asked`);
    assert.ok(!asked.includes(query.split('-')[0]), `${query}: no reference prefix asked`);
  }
}

/** Application, asset, request, project and task context each read several rows on one connection. */
async function testEntityContextsDoNotOverlapQueries() {
  const service = createService();
  let busy = 0;
  let maxBusy = 0;
  const context = createContext(async (sql: string) => {
    if (busy > 0) throw new Error('client.query() when the client is already executing a query');
    busy += 1;
    maxBusy = Math.max(maxBusy, busy);
    try {
      await new Promise((resolve) => setImmediate(resolve));
      const row = { id: randomUUID(), status: 'active', updated_at: null, item_number: 4 };
      if (sql.includes('cyber_criticality') && sql.includes('LIMIT 1')) return [{ ...row, name: 'Billing', sequential_id: 1 }];
      if (sql.includes('a.region') && sql.includes('LIMIT 1')) return [{ ...row, name: 'Host', asset_reference: 'AST-1' }];
      if (sql.includes('origin_task_ref')) return [{ ...row, name: 'Need' }];
      if (sql.includes('execution_progress')) return [{ ...row, name: 'Rollout' }];
      if (sql.includes('converted_request_id')) return [{ ...row, title: 'Do it', item_number: 8 }];
      return [];
    } finally {
      busy -= 1;
    }
  });

  const labels: Record<string, string> = {
    applications: 'Billing',
    assets: 'Host',
    requests: 'Need',
    projects: 'Rollout',
    tasks: 'Do it',
  };
  for (const entityType of Object.keys(labels)) {
    const result = await service.getEntityContext(context as any, {
      entity_type: entityType as any,
      entity_id: randomUUID(),
    });
    assert.equal(result.entity.label, labels[entityType], entityType);
  }
  assert.equal(maxBusy, 1);
}

/** Search and the application list send the classification labels the detail already sends. */
async function testApplicationSearchAndListCarryClassificationLabels() {
  const service = createService();
  const tenantReads: string[] = [];
  const codeReads: string[] = [];
  const indexed = createContext(async (sql) => {
    if (sql.includes('FROM tenants')) {
      tenantReads.push(sql);
      return [{ metadata: {} }];
    }
    if (sql.includes('ANY($2::uuid[])')) {
      codeReads.push(sql);
      return [{
        id: 'app-1',
        criticality: 'business_critical',
        cyber_criticality: 'critical',
        data_class: 'confidential',
        recovery_wave: 'vital',
      }];
    }
    if (!isIndexSearch(sql)) return [];
    return [{
      entity_type: 'applications',
      entity_id: 'app-1',
      ref_prefix: 'APP',
      ref_number: 7,
      label: 'Billing App',
      summary: null,
      status: 'enabled',
      // As the index stores it: the business criticality code, and an older data class.
      extra_json: {
        item_ref: 'APP-7',
        lifecycle: 'production',
        criticality: 'business_critical',
        data_class: 'internal',
      },
      source_updated_at: null,
      total_count: 1,
      score: 3,
    }];
  });

  const searched = await service.searchAll(indexed as any, {
    query: 'billing',
    entity_types: ['applications'],
    limit: 10,
  });
  const metadata = (searched.items[0] as any).metadata;
  assert.equal(metadata.criticality, 'business_critical');
  assert.equal(metadata.business_criticality_label, 'Critical');
  assert.equal(metadata.business_criticality_rank, 4);
  assert.equal(metadata.cyber_criticality, 'critical', 'the code the index does not store');
  assert.equal(metadata.cyber_criticality_label, 'Critical');
  assert.equal(metadata.cyber_criticality_rank, 4);
  assert.equal(metadata.data_class, 'confidential', 'the code read with the labels');
  assert.equal(metadata.data_class_label, 'Confidential');
  assert.equal(metadata.data_class_rank, 3);
  assert.equal(metadata.recovery_wave, 'vital');
  assert.equal(metadata.recovery_wave_label, 'V1 — Vital activities');
  assert.equal(metadata.recovery_wave_order, 1);
  assert.equal(tenantReads.length, 1, 'the catalog is read once per search');
  assert.equal(codeReads.length, 1, 'the codes are read once for the page');

  await withFlag('false', async () => {
    const legacyCatalogReads: string[] = [];
    const legacy = createContext(async (sql) => {
      if (sql.includes('FROM tenants')) {
        legacyCatalogReads.push(sql);
        return [{ metadata: {} }];
      }
      if (sql.includes('FROM applications a')) {
        return [{
          id: 'app-1',
          item_ref: 'APP-7',
          label: 'Billing App',
          summary: null,
          status: 'enabled',
          updated_at: null,
          lifecycle: 'production',
          criticality: 'high',
          cyber_criticality: 'moderate',
          recovery_wave: 'priority',
          rto_minutes: 60,
          rpo_minutes: 0,
          category: null,
          hosting_model: null,
          data_class: 'internal',
          version: '1',
          supplier_name: null,
          business_owner_names: '',
          it_owner_names: '',
          total_count: 1,
          score: 3,
        }];
      }
      return [];
    });
    const result = await service.searchAll(legacy as any, {
      query: 'billing',
      entity_types: ['applications'],
      limit: 10,
    });
    assert.deepEqual((result as any).failed_entity_types, []);
    const legacyMetadata = (result.items[0] as any).metadata;
    assert.equal(legacyMetadata.criticality, 'high');
    assert.equal(legacyMetadata.business_criticality_label, 'High');
    assert.equal(legacyMetadata.business_criticality_rank, 3);
    assert.equal(legacyMetadata.cyber_criticality_label, 'Moderate');
    assert.equal(legacyMetadata.cyber_criticality_rank, 2);
    assert.equal(legacyMetadata.recovery_wave_label, 'V2 — Priority activities');
    assert.equal(legacyMetadata.recovery_wave_order, 2);
    assert.equal(legacyMetadata.data_class_label, 'Internal');
    assert.equal(legacyCatalogReads.length, 1, 'the legacy search reads the catalog once');

    const listed = await service.listEntities(legacy as any, { entity_type: 'applications' });
    const listedMetadata = (listed.items[0] as any).metadata;
    assert.equal(listedMetadata.business_criticality_label, 'High');
    assert.equal(listedMetadata.cyber_criticality_label, 'Moderate');
    assert.equal(listedMetadata.recovery_wave_order, 2);
    assert.equal(legacyCatalogReads.length, 2, 'the list reads the catalog once, on its own call');
  });
}

async function run() {
  await testIndexedSearchAllReadsBothBudgetNatureTypes();
  await testNoLegacyBudgetSearch();
  await testLegacySearchAllReportsPartialEntityFailures();
  await testIndexedSearchAllAppliesParticipationScope();
  await testIndexedSearchAllAppliesDocumentLibraryAcl();
  await testIndexedRowsMapToTheBudgetLineFamily();
  await testApplicationSearchAndListCarryClassificationLabels();
  await testIndexedRowsMapToTheBudgetLineFamily({
    criticality: 'business_custom',
    cyber_criticality: 'cyber_custom',
    recovery_wave: 'wave_custom',
    data_class: 'confidentiality_custom',
    rto_minutes: 60,
    rpo_minutes: 0,
  });
  await testIndexedBudgetLineReferences();
  await testIndexedBusinessReferences();
  await testOverflowNumberBindsNullInt();
  await testLegacyOverflowNumberBindsNullInt();
  await testEntityContextsDoNotOverlapQueries();
}

void run();
