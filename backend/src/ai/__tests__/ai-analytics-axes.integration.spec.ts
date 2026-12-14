import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import { AnalyticsCategoriesService } from '../../analytics/analytics-categories.service';
import { AiToolRegistry } from '../ai-tool.registry';
import { AiExecutionContextWithManager } from '../ai.types';
import { AiAggregateExecutor } from '../query/ai-aggregate.executor';
import { AiQueryExecutor } from '../query/ai-query.executor';
import { getAiEntityRegistry, resolveAiEntityRegistry } from '../query/registries';
import { SUMMARY_SCOPES } from '../../spend/spend-summary.builder';
import { budgetReadService } from '../../spend/__tests__/budget-lines.fixtures';
import { CAPEX_NUMBER_OFFSET, captureAudit, assert, inRolledBackTransaction, Kind, runSpecs, seedItem, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Analytics dimensions in the AI layer, on OPEX and CAPEX, against the database:
// - the registry resolved for a tenant lists one `analytics:<code>` field per
//   enabled dimension (set, dynamic, sortable, groupable), in the dimensions'
//   order; a disabled dimension and another tenant's dimensions are absent, and
//   no dimension has a key of its own; the describe tool lists them;
// - a query filters, sorts and carries metadata on `analytics:<code>`, the
//   aggregate groups on it, get_filter_values lists its values; the detail
//   shows it under the AI key, never the engine's per-id keys;
// - a dimension renamed, given a new code or moved is the field of its new code,
//   in its new place;
// - the `analytics_categories` entity carries its dimension (`axis`, `axis_code`)
//   and the lines a value is for (`applies_to`, also a filter);
// - its values come in their dimension's order by default (`sort_order`);
// - a dimension used for one line type only is a field of that type's entity
//   only; a value a line holds on a dimension of the other type stays out of
//   the detail.

const KINDS: Kind[] = ['opex', 'capex'];
const ENTITY: Record<Kind, 'budget_lines'> = { opex: 'budget_lines', capex: 'budget_lines' };
const PER_ID_KEY = /^analytics_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function context(runner: QueryRunner, tenantId: string): AiExecutionContextWithManager {
  return {
    tenantId,
    userId: null as any,
    isPlatformHost: false,
    surface: 'chat',
    authMethod: 'jwt',
    manager: runner.manager,
  } as AiExecutionContextWithManager;
}

const noContracts = { listContractsForSpendItem: async () => ({ items: [] }), listContractsForCapexItem: async () => ({ items: [] }) };

function categoriesService(): any {
  // Every AI call passes the request manager; the repository is never used.
  return new (AnalyticsCategoriesService as any)({}, captureAudit());
}

// Constructor positions (both executors): budgetLines 1, contracts 6, analyticsCategories 15.
function queryExecutor(kind: Kind): AiQueryExecutor {
  const args: any[] = Array.from({ length: 25 }, () => ({}));
  args[1] = budgetReadService();
  args[6] = noContracts;
  args[15] = categoriesService();
  args[23] = { canReadEntityType: async () => true, effectiveAccess: async () => ({ isAdmin: false, permissions: {} }) };
  return new (AiQueryExecutor as any)(...args);
}

function aggregateExecutor(kind: Kind): AiAggregateExecutor {
  const args: any[] = Array.from({ length: 23 }, () => ({}));
  args[1] = budgetReadService();
  args[15] = categoriesService();
  args[21] = { canReadEntityType: async () => true, effectiveAccess: async () => ({ isAdmin: false, permissions: {} }) };
  return new (AiAggregateExecutor as any)(...args);
}

async function insertAxis(runner: QueryRunner, tenantId: string, code: string, name: string, opts: { order?: number; disabled?: boolean } = {}) {
  const [row] = await runner.query(
    `INSERT INTO analytics_axes (tenant_id, code, name, sort_order, status, disabled_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [tenantId, code, name, opts.order ?? 0, opts.disabled ? 'disabled' : 'enabled', opts.disabled ? new Date(Date.now() - 86_400_000) : null],
  );
  return row.id as string;
}

async function insertValue(runner: QueryRunner, tenantId: string, axisId: string, name: string) {
  const [row] = await runner.query(`INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, $3) RETURNING id`, [tenantId, axisId, name]);
  return row.id as string;
}

type Seed = Awaited<ReturnType<typeof seedDimensions>>;

/**
 * Tenant A: Pool (first), Nature (enabled, second) and Archive (disabled);
 * Alpha holds Licences / Subscriptions / Old, Bravo Services / Maintenance,
 * Charlie nothing. Tenant B: its own Pool and Region.
 */
async function seedDimensions(runner: QueryRunner, kind: Kind) {
  const other = await seedTenant(runner, `ai-axes-b-${kind}`);
  const otherPool = await insertAxis(runner, other, 'pool', 'Pool');
  const region = await insertAxis(runner, other, 'region', 'Region', { order: 1 });
  await insertValue(runner, other, otherPool, 'Licences');

  const tenantId = await seedTenant(runner, `ai-axes-a-${kind}`);
  const pool = await insertAxis(runner, tenantId, 'pool', 'Pool');
  const nature = await insertAxis(runner, tenantId, 'nature', 'Nature', { order: 1 });
  const archive = await insertAxis(runner, tenantId, 'archive', 'Archive', { order: 2, disabled: true });
  const licences = await insertValue(runner, tenantId, pool, 'Licences');
  const services = await insertValue(runner, tenantId, pool, 'Services');
  const subscriptions = await insertValue(runner, tenantId, nature, 'Subscriptions');
  const maintenance = await insertValue(runner, tenantId, nature, 'Maintenance');
  const old = await insertValue(runner, tenantId, archive, 'Old');
  const alpha = await seedItem(runner, kind, tenantId, 1, 'Alpha line');
  const bravo = await seedItem(runner, kind, tenantId, 2, 'Bravo line');
  const charlie = await seedItem(runner, kind, tenantId, 3, 'Charlie line');
  const link = SUMMARY_SCOPES[kind].analyticsLink.table;
  for (const [itemId, axisId, categoryId] of [
    [alpha, pool, licences], [alpha, nature, subscriptions], [alpha, archive, old],
    [bravo, pool, services], [bravo, nature, maintenance],
  ]) {
    await runner.query(`INSERT INTO ${link} (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [tenantId, itemId, axisId, categoryId]);
  }
  return { tenantId, other, region, pool, nature, archive, items: { alpha, bravo, charlie } };
}

async function withDimensions(kind: Kind, fn: (runner: QueryRunner, seed: Seed) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const seed = await seedDimensions(runner, kind);
    await fn(runner, seed);
  });
}

async function testResolvedRegistry(kind: Kind) {
  await withDimensions(kind, async (runner, seed) => {
    const registry = await resolveAiEntityRegistry(context(runner, seed.tenantId), ENTITY[kind]);
    const nature = registry.fields['analytics:nature'];
    assert.deepEqual(
      [nature?.grid, nature?.type, nature?.dynamic, nature?.discoverable, nature?.sortable, nature?.groupable],
      [`analytics_${seed.nature}`, 'set', true, true, true, true],
      `${kind}: an enabled dimension is a field`,
    );
    assert.match(nature.description, /Nature/, `${kind}: described by its name`);
    assert.equal(registry.sortFields['analytics:nature'], `analytics_${seed.nature}`);
    const analyticsKeys = Object.keys(registry.fields).filter((key) => key.startsWith('analytics'));
    assert.deepEqual(analyticsKeys, ['analytics:pool', 'analytics:nature'], `${kind}: every enabled dimension as analytics:<code>, in order; no disabled or other tenant's dimension`);
    assert.deepEqual(Object.keys(registry.sortFields).filter((key) => key.startsWith('analytics')), ['analytics:pool', 'analytics:nature'], `${kind}: the same sort fields`);
    const fixed = getAiEntityRegistry(ENTITY[kind]);
    assert.equal(Object.keys(fixed.fields).some((key) => key.startsWith('analytics')), false, `${kind}: the static registry has no dimension field`);
    assert.equal(Object.keys(fixed.sortFields).some((key) => key.startsWith('analytics')), false, `${kind}: nor a dimension sort`);
    assert.equal(Object.keys(fixed.aggregate.groupFields).some((key) => key.startsWith('analytics')), false, `${kind}: nor a dimension group of its own`);

    await setTenant(runner, seed.other);
    const other = await resolveAiEntityRegistry(context(runner, seed.other), ENTITY[kind]);
    assert.deepEqual(Object.keys(other.fields).filter((key) => key.startsWith('analytics:')), ['analytics:pool', 'analytics:region'], `${kind}: each tenant its own dimensions`);
    await setTenant(runner, seed.tenantId);

    const tasks = await resolveAiEntityRegistry(context(runner, seed.tenantId), 'tasks');
    assert.equal(tasks, getAiEntityRegistry('tasks'), 'other entity types: the static registry');
  });
}

async function testDescribeListsDimensions(kind: Kind) {
  await withDimensions(kind, async (runner, seed) => {
    const args: any[] = Array.from({ length: 9 }, () => undefined);
    args[2] = { assertEntityTypeReadAccess: async () => undefined, adminFamiliesGap: async () => 'right', canReadEntityType: async () => true };
    args[8] = { listOperations: () => [] };
    const describe = (new (AiToolRegistry as any)(...args) as any).definitions.get('describe_entity_filters');
    const result = await describe.execute(context(runner, seed.tenantId), { entity_type: ENTITY[kind] });
    const fields = result.fields.map((field: any) => field.field);
    assert.ok(fields.includes('analytics:nature'), `${kind}: describe lists the dimension`);
    assert.equal(fields.includes('analytics:archive'), false, `${kind}: not the disabled one`);
    const nature = result.fields.find((field: any) => field.field === 'analytics:nature');
    assert.deepEqual([nature.type, nature.discoverable, nature.groupable, nature.sortable], ['set', true, true, true]);
  });
}

async function testQueryAggregateAndValues(kind: Kind) {
  await withDimensions(kind, async (runner, seed) => {
    const ctx = context(runner, seed.tenantId);
    const entityType = ENTITY[kind];
    const query = queryExecutor(kind);

    const filtered: any = await query.execute(ctx, { entity_type: entityType, filters: { 'analytics:nature': ['Maintenance'] } });
    assert.deepEqual(filtered.items.map((item: any) => item.label), ['Bravo line'], `${kind}: filter on a dimension`);
    assert.deepEqual(filtered.filters_applied, ['analytics:nature']);
    const blanks: any = await query.execute(ctx, { entity_type: entityType, filters: { 'analytics:nature': [null] } });
    assert.deepEqual(blanks.items.map((item: any) => item.label), ['Charlie line'], `${kind}: filter on a line without value`);

    const sorted: any = await query.execute(ctx, { entity_type: entityType, sort: { field: 'analytics:nature', direction: 'asc' } });
    assert.deepEqual(sorted.items.map((item: any) => item.label), ['Bravo line', 'Alpha line', 'Charlie line'], `${kind}: sort on a dimension, blanks last`);
    const alpha = sorted.items.find((item: any) => item.label === 'Alpha line').metadata;
    assert.equal(alpha['analytics:nature'], 'Subscriptions', `${kind}: metadata under the AI key`);
    assert.equal(alpha['analytics:pool'], 'Licences', `${kind}: the first dimension like the others`);
    assert.equal('analytics_category' in alpha, false, `${kind}: no key outside analytics:<code>`);
    assert.equal(Object.keys(alpha).some((key) => key === 'analytics:archive' || PER_ID_KEY.test(key)), false, `${kind}: no disabled dimension, no per-id key`);

    const disabled: any = await query.execute(ctx, { entity_type: entityType, filters: { 'analytics:archive': ['Old'] } });
    assert.equal(disabled.status, 'invalid_filter', `${kind}: a disabled dimension is not a field`);
    assert.deepEqual(disabled.filters_ignored, ['analytics:archive']);

    const values: any = await query.executeFilterValues(ctx, { entity_type: entityType, fields: ['analytics:nature', 'analytics:pool'] });
    assert.deepEqual(values.values['analytics:nature'], ['Maintenance', 'Subscriptions', null], `${kind}: filter values of a dimension`);
    assert.deepEqual(values.values['analytics:pool'], ['Licences', 'Services', null], `${kind}: and of the first one, from the links`);

    const aggregate = aggregateExecutor(kind);
    const grouped: any = await aggregate.execute(ctx, { entity_type: entityType, group_by: 'analytics:nature', function: 'count' });
    const counts = (result: any) => Object.fromEntries(result.groups.map((group: any) => [group.key ?? '(none)', group.count]));
    assert.deepEqual(counts(grouped), { Maintenance: 1, Subscriptions: 1, '(none)': 1 }, `${kind}: group by a dimension`);
    assert.equal(grouped.complete, true);
    const narrowed: any = await aggregate.execute(ctx, {
      entity_type: entityType, group_by: 'analytics:pool', function: 'count', filters: { 'analytics:nature': ['Subscriptions', 'Maintenance'] },
    });
    assert.deepEqual(counts(narrowed), { Licences: 1, Services: 1 }, `${kind}: filter on a dimension, group by another`);
    await assert.rejects(
      () => aggregate.execute(ctx, { entity_type: entityType, group_by: 'analytics:archive', function: 'count' }),
      /Unsupported group_by field/,
      `${kind}: no grouping on a disabled dimension`,
    );

    const detail: any = await query.executeDetail(ctx, { entity_type: entityType, entity_id: seed.items.alpha });
    assert.equal(detail.entity.metadata['analytics:nature'], 'Subscriptions', `${kind}: detail metadata`);
    assert.equal(detail.data['analytics:nature'], 'Subscriptions', `${kind}: detail data under the AI key`);
    assert.equal(detail.data['analytics:pool'], 'Licences');
    const empty: any = await query.executeDetail(ctx, { entity_type: entityType, entity_id: seed.items.charlie });
    assert.equal(empty.data['analytics:nature'], null, 'an empty cell has an explicit null');
    assert.equal('analytics:archive' in empty.data, false, 'a dimension outside the registry stays absent');
    assert.equal('analytics_category_name' in detail.data, false, `${kind}: no name outside analytics:<code>`);
    for (const data of [detail.data, detail.data.financial_summary]) {
      assert.equal(Object.keys(data).some((key) => PER_ID_KEY.test(key) || key === 'analytics_value_ids'), false, `${kind}: no per-id key in the detail`);
    }
  });
}

async function testDimensionsFollowLineType(kind: Kind) {
  await withDimensions(kind, async (runner, seed) => {
    const ctx = context(runner, seed.tenantId);
    const other: Kind = kind === 'opex' ? 'capex' : 'opex';
    const own = await insertAxis(runner, seed.tenantId, 'own', 'Own type', { order: 3 });
    const recurrence = await insertAxis(runner, seed.tenantId, 'recurrence', 'Recurrence', { order: 4 });
    await runner.query(`UPDATE analytics_axes SET applies_to = $2 WHERE tenant_id = $1 AND id = $3`, [seed.tenantId, kind, own]);
    await runner.query(`UPDATE analytics_axes SET applies_to = $2 WHERE tenant_id = $1 AND id = $3`, [seed.tenantId, other, recurrence]);
    // Alpha holds a value on Recurrence from before it was given to the other type.
    const monthly = await insertValue(runner, seed.tenantId, recurrence, 'Monthly');
    await runner.query(
      `INSERT INTO ${SUMMARY_SCOPES[kind].analyticsLink.table} (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`,
      [seed.tenantId, seed.items.alpha, recurrence, monthly],
    );

    // One family: a dimension of either nature is a field, and its description says which.
    const registry = await resolveAiEntityRegistry(ctx, ENTITY[kind]);
    const analyticsKeys = Object.keys(registry.fields).filter((key) => key.startsWith('analytics'));
    assert.deepEqual(
      analyticsKeys,
      ['analytics:pool', 'analytics:nature', 'analytics:own', 'analytics:recurrence'],
      `${kind}: the dimensions of both natures, in their order`,
    );
    assert.match(registry.fields['analytics:own'].description, new RegExp(`${kind.toUpperCase()} lines only`), `${kind}: own-type dimension scope`);
    assert.match(registry.fields['analytics:recurrence'].description, new RegExp(`${other.toUpperCase()} lines only`), `${kind}: other-type dimension scope`);
    assert.match(registry.fields['analytics:nature'].description, /both natures/, `${kind}: a shared dimension says so`);

    // The detail of a line of this nature filters out a value held on the other nature's dimension.
    const detail: any = await queryExecutor(kind).executeDetail(ctx, { entity_type: ENTITY[kind], entity_id: seed.items.alpha });
    assert.equal('analytics:recurrence' in detail.data, false, `${kind}: no hidden dimension key in the detail`);
    assert.equal('analytics:recurrence' in detail.entity.metadata, false, `${kind}: nor in its metadata`);
    const held = (detail.data.analytics_values ?? []).map((value: any) => value.axis_code).sort();
    assert.deepEqual(held, ['archive', 'nature', 'pool'], `${kind}: the hidden value stays out of the detail's values`);

    // The list reads the same link as the detail: the stale value of the other nature's
    // dimension keeps the line out of a query on that dimension.
    const filtered: any = await queryExecutor(kind).execute(ctx, { entity_type: ENTITY[kind], filters: { 'analytics:recurrence': ['Monthly'] } });
    assert.deepEqual(filtered.items.map((item: any) => item.label), [], `${kind}: no line answers on the other nature's dimension`);
  });
}

async function testRenameAndReorder(kind: Kind) {
  await withDimensions(kind, async (runner, seed) => {
    await runner.query(
      `UPDATE analytics_axes SET name = 'Catégorie analytique', code = 'categorie', sort_order = 5 WHERE tenant_id = $1 AND id = $2`,
      [seed.tenantId, seed.pool],
    );
    await runner.query(`UPDATE analytics_axes SET sort_order = 0 WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.nature]);
    const ctx = context(runner, seed.tenantId);
    const registry = await resolveAiEntityRegistry(ctx, ENTITY[kind]);
    assert.deepEqual(Object.keys(registry.fields).filter((key) => key.startsWith('analytics')), ['analytics:nature', 'analytics:categorie'], `${kind}: the new code, in the new place`);
    assert.match(registry.fields['analytics:categorie'].description, /Catégorie analytique/, `${kind}: the new name`);

    const grouped: any = await aggregateExecutor(kind).execute(ctx, { entity_type: ENTITY[kind], group_by: 'analytics:categorie', function: 'count' });
    const counts = Object.fromEntries(grouped.groups.map((group: any) => [group.key ?? '(none)', group.count]));
    assert.deepEqual(counts, { Licences: 1, Services: 1, '(none)': 1 }, `${kind}: grouped under its new code`);
    const filtered: any = await queryExecutor(kind).execute(ctx, { entity_type: ENTITY[kind], filters: { 'analytics:categorie': ['Licences'] } });
    assert.deepEqual(filtered.items.map((item: any) => item.label), ['Alpha line'], `${kind}: and filtered on it`);
    const former: any = await queryExecutor(kind).execute(ctx, { entity_type: ENTITY[kind], filters: { 'analytics:pool': ['Licences'] } });
    assert.deepEqual(former.filters_ignored, ['analytics:pool'], `${kind}: the former code is no field`);
  });
}

// A listed line and its detail carry the native business reference (BL-n), so
// the model can name the line it read.
async function testLinesCarryTheirReference(kind: Kind) {
  await withDimensions(kind, async (runner, seed) => {
    const offset = kind === 'opex' ? 0 : CAPEX_NUMBER_OFFSET;
    const ctx = context(runner, seed.tenantId);
    const listed: any = await queryExecutor(kind).execute(ctx, { entity_type: ENTITY[kind] });
    const refs = Object.fromEntries(listed.items.map((item: any) => [item.label, item.ref]));
    assert.deepEqual(refs, { 'Alpha line': `BL-${offset + 1}`, 'Bravo line': `BL-${offset + 2}`, 'Charlie line': `BL-${offset + 3}` }, `${kind}: each listed line has its reference`);
    const detail: any = await queryExecutor(kind).executeDetail(ctx, { entity_type: ENTITY[kind], entity_id: seed.items.bravo });
    assert.equal(detail.entity.ref, `BL-${offset + 2}`, `${kind}: the detail has the line's reference`);
  });
}

async function testCategoriesEntityCarriesDimension() {
  await withDimensions('opex', async (runner, seed) => {
    const ctx = context(runner, seed.tenantId);
    const registry = getAiEntityRegistry('analytics_categories');
    assert.deepEqual([registry.fields.axis?.type, registry.fields.axis?.discoverable, registry.fields.axis?.groupable], ['set', true, true]);
    assert.deepEqual([registry.fields.axis_code?.type, registry.fields.axis_code?.discoverable, registry.fields.axis_code?.groupable], ['set', true, true]);
    assert.ok(registry.aggregate.groupFields.axis.joins!.every((join) => join.includes('ax.tenant_id = ac.tenant_id')), 'the dimension joined on the tenant');

    const values: any = await queryExecutor('opex').executeFilterValues(ctx, { entity_type: 'analytics_categories', fields: ['axis', 'axis_code'] });
    assert.deepEqual(values.values.axis, ['Archive', 'Nature', 'Pool'], 'dimension names');
    assert.deepEqual(values.values.axis_code, ['archive', 'nature', 'pool']);

    await runner.query(`UPDATE analytics_categories SET applies_to = 'opex' WHERE tenant_id = $1 AND name = 'Maintenance'`, [seed.tenantId]);
    const listed: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', sort: { field: 'name', direction: 'asc' } });
    const metadata = Object.fromEntries(listed.items.map((item: any) => [item.label, [item.metadata.axis, item.metadata.axis_code, item.metadata.applies_to]]));
    assert.deepEqual(metadata.Maintenance, ['Nature', 'nature', 'opex'], 'a value carries its dimension and the lines it is for');
    assert.deepEqual(metadata.Licences, ['Pool', 'pool', null]);
    const opexOnly: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', filters: { applies_to: ['opex'] }, sort: { field: 'name', direction: 'asc' } });
    assert.deepEqual(opexOnly.items.map((item: any) => item.label), ['Maintenance'], 'filtered on applies_to');

    const labels = (result: any) => result.items.map((item: any) => item.label);
    const ofNature: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', filters: { axis: ['Nature'] }, sort: { field: 'name', direction: 'asc' } });
    assert.deepEqual(labels(ofNature), ['Maintenance', 'Subscriptions'], 'the values of one dimension, by name');
    const ofPool: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', filters: { axis_code: ['pool'] }, sort: { field: 'name', direction: 'asc' } });
    assert.deepEqual(labels(ofPool), ['Licences', 'Services'], 'the values of one dimension, by code');

    const grouped: any = await aggregateExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', group_by: 'axis_code', function: 'count' });
    const counts = Object.fromEntries(grouped.groups.map((group: any) => [group.key, group.count]));
    assert.deepEqual(counts, { pool: 2, nature: 2, archive: 1 }, 'values grouped by dimension');
    const narrowed: any = await aggregateExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', group_by: 'axis', function: 'count', filters: { axis_code: ['nature', 'archive'] } });
    assert.deepEqual(Object.fromEntries(narrowed.groups.map((group: any) => [group.key, group.count])), { Nature: 2, Archive: 1 }, 'filtered and grouped by dimension');
  });
}

// Without a sort, the values come in their dimension's order (the position an admin sets, then
// the name); `sort_order` is a sort field and `name` still sorts by name.
async function testCategoriesFollowTheDimensionOrder() {
  await withDimensions('opex', async (runner, seed) => {
    const ctx = context(runner, seed.tenantId);
    const registry = getAiEntityRegistry('analytics_categories');
    assert.deepEqual(registry.defaultSort, { field: 'sort_order', direction: 'asc' });
    assert.equal(registry.sortFields.sort_order, 'sort_order');
    await runner.query(
      `UPDATE analytics_categories SET sort_order = CASE name WHEN 'Subscriptions' THEN 1 ELSE 2 END
        WHERE tenant_id = $1 AND name IN ('Subscriptions', 'Maintenance')`,
      [seed.tenantId],
    );
    const labels = (result: any) => result.items.map((item: any) => item.label);
    const byDefault: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', filters: { axis: ['Nature'] } });
    assert.deepEqual(labels(byDefault), ['Subscriptions', 'Maintenance'], 'the default sort is the dimension order');
    assert.deepEqual(byDefault.items.map((item: any) => item.metadata.sort_order), [1, 2], 'items carry their position');
    // Without a dimension filter: the dimensions in their order (Pool 0, Nature 1, Archive 2), never interleaved.
    const everything: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories' });
    assert.deepEqual(labels(everything), ['Licences', 'Services', 'Subscriptions', 'Maintenance', 'Old'], 'dimension by dimension');
    const reversed: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', filters: { axis: ['Nature'] }, sort: { field: 'sort_order', direction: 'desc' } });
    assert.deepEqual(labels(reversed), ['Maintenance', 'Subscriptions'], 'sort_order sorts');
    const byName: any = await queryExecutor('opex').execute(ctx, { entity_type: 'analytics_categories', filters: { axis: ['Nature'] }, sort: { field: 'name', direction: 'asc' } });
    assert.deepEqual(labels(byName), ['Maintenance', 'Subscriptions'], 'name still sorts by name');
  });
}

// The detail of a line asked by its business reference (OPX-1, CPX-1) loads
// the same line, deep detail included. Lines 10 and 11 make the reference's
// search ambiguous, so the reference itself reaches the detail (as in a tenant
// with many lines).
async function testDetailByReference(kind: Kind) {
  await withDimensions(kind, async (runner, seed) => {
    await seedItem(runner, kind, seed.tenantId, 10, 'Delta line');
    await seedItem(runner, kind, seed.tenantId, 11, 'Echo line');
    const native = `BL-${kind === 'opex' ? 1 : CAPEX_NUMBER_OFFSET + 1}`;
    const legacy = `${kind === 'opex' ? 'OPX' : 'CPX'}-1`;
    await runner.query(`UPDATE spend_items SET legacy_number = $2 WHERE id = $1`, [seed.items.alpha, legacy]);
    for (const ref of [legacy, native]) {
      const detail: any = await queryExecutor(kind).executeDetail(context(runner, seed.tenantId), { entity_type: ENTITY[kind], entity_id: ref });
      assert.equal(detail.entity.id, seed.items.alpha, `${kind}: ${ref} is the alpha line`);
      assert.equal(detail.entity.ref, native, `${kind}: legacy input yields the native reference`);
      assert.equal(detail.data['analytics:nature'], 'Subscriptions', `${kind}: the detail by reference carries the line's values`);
      assert.ok(detail.data.financial_summary, `${kind}: the deep detail is loaded`);
    }
  });
}

void runSpecs('ai-analytics-axes.integration.spec', [
  ...KINDS.flatMap((kind): Array<[string, () => Promise<void>]> => [
    [`lines carry their reference (${kind})`, () => testLinesCarryTheirReference(kind)],
    [`resolved registry (${kind})`, () => testResolvedRegistry(kind)],
    [`describe lists the dimensions (${kind})`, () => testDescribeListsDimensions(kind)],
    [`query, aggregate and values on a dimension (${kind})`, () => testQueryAggregateAndValues(kind)],
    [`a dimension renamed and moved (${kind})`, () => testRenameAndReorder(kind)],
    [`dimensions follow the line type (${kind})`, () => testDimensionsFollowLineType(kind)],
    [`detail by business reference (${kind})`, () => testDetailByReference(kind)],
  ]),
  ['analytics_categories carries its dimension', testCategoriesEntityCarriesDimension],
  ['analytics_categories follow the dimension order', testCategoriesFollowTheDimensionOrder],
]).catch((err) => {
  console.error(err);
  process.exit(1);
});

