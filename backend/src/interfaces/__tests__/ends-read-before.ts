import * as assert from 'node:assert/strict';
import type { EntityManager, QueryRunner } from 'typeorm';
import { versionInterfaces } from '../../applications/services/application-version-sharing';
import { compileAgFilterCondition, createParamNameGenerator, isExcludeSetModel } from '../../common/ag-grid-filtering';
import { readEffectiveRiskOfConnections } from '../../connections/services/connections-base.service';
import dataSource from '../../data-source';
import { connectionLinkUsagesSql } from '../../interface-connection-links/connection-link-usages';
import { seed } from '../../spend/__tests__/race-harness';
import { businessEndSql, endNamesSql, routeTypesSql } from '../interface-business';
import { hasOutOfRuleSql, outOfRuleSql, readInterfaceRestrictions } from '../interface-companies';
import { middlewareJoins } from '../interface-middleware';

/** The reads of the sources and targets of the interfaces, and of their links, as their SQL read them joined before (main 0909a975f). */
type Get = (path: string) => Promise<any>;
const RESTRICTION = 'ARRAY(SELECT r.company_id FROM interface_companies r WHERE r.tenant_id = i.tenant_id AND r.interface_id = i.id)';
const RESTRICTION_NAMES = `COALESCE((SELECT string_agg(c.name, ', ' ORDER BY lower(c.name), c.name) FROM companies c
  WHERE c.tenant_id = i.tenant_id AND c.id = ANY(${RESTRICTION})), '')`;

/** The condition of a filter of the list on the interface `i`. */
function filterBefore(field: string, model: any) {
  const nextParam = createParamNameGenerator('old');
  if (field === 'middleware') {
    const { sql, params } = compileAgFilterCondition(model, { expression: 'ma.sequential_id' }, nextParam)!;
    return { sql: `i.id IN (SELECT route.id FROM interfaces route ${middlewareJoins('route').join(' ')} WHERE route.tenant_id = :tenantId AND (${sql}))`, params };
  }
  if (field === 'environment') {
    const { sql, params } = compileAgFilterCondition(model, { expression: 'b.environment' }, nextParam)!;
    return { sql: `EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id AND (${sql}))`, params };
  }
  if (field === 'companies_out_of_rule') {
    const flag = `(${hasOutOfRuleSql('i')})`;
    return compileAgFilterCondition(model, { expression: flag, numericExpression: flag, dataType: 'boolean' }, nextParam)!;
  }
  if (field === 'restricted_companies') {
    if (model.filterType !== 'set') return compileAgFilterCondition(model, { expression: RESTRICTION_NAMES }, nextParam)!;
    const names = model.values.filter(Boolean);
    return { sql: `(EXISTS (SELECT 1 FROM companies c WHERE c.tenant_id = i.tenant_id AND c.id = ANY(${RESTRICTION}) AND c.name = ANY(:names))
      ${model.values.length > names.length ? `OR cardinality(${RESTRICTION}) = 0` : ''})`, params: { names } };
  }
  const positive = model.type === 'notEqual' ? 'equals' : model.type === 'notContains' ? 'contains' : null;
  const exclude = isExcludeSetModel(model);
  const { sql, params } = compileAgFilterCondition(positive ? { ...model, type: positive } : exclude ? { ...model, mode: 'include' } : model,
    { expression: 'opt.name' }, nextParam)!;
  const options = field === 'integration_route_type' ? `unnest(${routeTypesSql}) opt(name)`
    : `unnest(${businessEndSql(field === 'source_application_name' ? 'source' : 'target')}) ids(id)
       LEFT JOIN applications opt ON opt.tenant_id = i.tenant_id AND opt.id = ids.id`;
  return { sql: `${exclude || positive ? 'NOT ' : ''}EXISTS (SELECT 1 FROM ${options} WHERE (${sql}))`, params };
}

const SEARCH_BEFORE = `i.name ILIKE :q OR i.interface_reference ILIKE :q OR i.interface_id ILIKE :q OR i.business_purpose ILIKE :q
  OR ${endNamesSql('source')} ILIKE :q OR ${endNamesSql('target')} ILIKE :q
  OR EXISTS (SELECT 1 FROM interface_legs fl WHERE fl.tenant_id=i.tenant_id AND fl.interface_id=i.id AND fl.flow_label ILIKE :q)
  OR EXISTS (SELECT 1 FROM interface_middleware_applications im JOIN applications ma ON ma.tenant_id=im.tenant_id AND ma.id=im.application_id
    WHERE im.tenant_id=i.tenant_id AND im.interface_id=i.id AND ma.name ILIKE :q)
  OR EXISTS (SELECT 1 FROM interface_binding_jobs c JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
    WHERE c.tenant_id = i.tenant_id AND c.interface_id = i.id AND j.name ILIKE :q)
  OR EXISTS (SELECT 1 FROM interface_mapping_sets ms WHERE ms.tenant_id=i.tenant_id AND ms.interface_id=i.id AND ms.name ILIKE :q)
  OR EXISTS (SELECT 1 FROM interface_mapping_rules mr WHERE mr.tenant_id=i.tenant_id AND mr.interface_id=i.id
    AND (mr.title ILIKE :q OR EXISTS (SELECT 1 FROM jsonb_array_elements(mr.source_bindings || mr.target_bindings) f WHERE f->>'path' ILIKE :q)))`;

/** The list filtered, searched and sorted on the ends: the same interfaces, total, pages and order. Returns how many each filter keeps. */
export async function listEndsAsBefore(get: Get, tenantId: string, names: string[], searches: string[]): Promise<number[]> {
  const old = async (where: string, params: Record<string, unknown>, order = 'i.name COLLATE "und-x-icu", i.id') => {
    const [sql, values] = dataSource.driver.escapeQueryWithParameters(
      `SELECT i.id FROM interfaces i WHERE i.tenant_id = :tenantId AND (${where}) ORDER BY ${order}`, { ...params, tenantId }, {});
    return (await seed(tenantId, (runner) => runner.query(sql, values))).map((row: { id: string }) => row.id) as string[];
  };
  const same = async (query: string, expected: string[]) => {
    const ids = await get(`/interfaces/ids?${query}`);
    assert.deepEqual([ids.ids, ids.total], [expected, expected.length], `${query}: ids`);
    for (const page of [1, 2]) {
      const body = await get(`/interfaces?limit=3&page=${page}&${query}`);
      assert.deepEqual([body.items.map((row: any) => row.id), body.total], [expected.slice((page - 1) * 3, page * 3), expected.length], `${query}: page ${page}`);
    }
    return expected.length;
  };
  const set = (...values: unknown[]) => ({ filterType: 'set', values });
  const text = (type: string, filter?: string) => ({ filterType: 'text', type, filter });
  const ends = [set(...names), set(null), set(names[0], null), { ...set(names[0]), mode: 'exclude' }, text('contains', names[0].slice(0, 2)),
    text('notContains', names[0].slice(0, 2)), text('notEqual', names[0]), text('blank')];
  const references = (await seed(tenantId, (runner) => runner.query('SELECT sequential_id AS id FROM applications WHERE tenant_id = $1 ORDER BY id', [tenantId])))
    .map((row: { id: string }) => row.id);
  const models: Record<string, any[]> = {
    source_application_name: ends, target_application_name: ends,
    integration_route_type: [set('direct'), set('via_middleware'), { ...set('direct'), mode: 'exclude' }, text('notEqual', 'direct')],
    middleware: [set(...references), set(references[0], null), set(null)], environment: [set('prod'), set('prod', 'qa'), set(null)],
    restricted_companies: [set('Alpha'), set('Alpha', null), set('', 'beta'), set(null), text('contains', 'alpha, b')],
    companies_out_of_rule: [set(true), set(false), set(true, false), { ...set(true), mode: 'exclude' }],
  };
  const kept: number[] = [];
  for (const [field, some] of Object.entries(models)) {
    for (const model of some) {
      const { sql, params } = filterBefore(field, model);
      kept.push(await same(`sort=name:ASC&filters=${encodeURIComponent(JSON.stringify({ [field]: model }))}`, await old(sql, params)));
    }
  }
  for (const q of searches) kept.push(await same(`sort=name:ASC&q=${encodeURIComponent(q)}`, await old(SEARCH_BEFORE, { q: `%${q.replace(/[\\%_]/g, '\\$&')}%` })));
  const keys = { source_application_name: `${endNamesSql('source')} COLLATE "und-x-icu"`, target_application_name: `${endNamesSql('target')} COLLATE "und-x-icu"`,
    integration_route_type: `array_to_string(${routeTypesSql}, ',')` };
  for (const [field, key] of Object.entries(keys)) {
    for (const direction of ['ASC', 'DESC']) await same(`sort=${field}:${direction}`, await old('true', {}, `${key} ${direction} NULLS LAST, i.id`));
  }
  return kept;
}

const VERSION_BEFORE = `SELECT i.id, i.name, i.interface_reference, i.interface_id, i.lifecycle,
      ${endNamesSql('source')} AS source_app_name, ${endNamesSql('target')} AS target_app_name,
      CASE WHEN r.source AND r.target THEN 'both' WHEN r.source THEN 'source'
        WHEN r.target THEN 'target' WHEN r.relay THEN 'via_middleware' ELSE 'runner' END AS app_role
    FROM interfaces i CROSS JOIN LATERAL (
      SELECT $2 = ANY((${businessEndSql('source')})::uuid[]) AS source, $2 = ANY((${businessEndSql('target')})::uuid[]) AS target,
        (EXISTS (SELECT 1 FROM interface_middleware_applications m WHERE m.tenant_id=i.tenant_id AND m.interface_id=i.id AND m.application_id=$2)
        OR EXISTS (SELECT 1 FROM interface_legs l WHERE l.tenant_id=i.tenant_id AND l.interface_id=i.id AND $2 IN (l.from_relay_id,l.to_relay_id))) AS relay
    ) r WHERE i.tenant_id=$1 AND ($3::uuid[] IS NULL OR i.id=ANY($3)) AND (r.source OR r.target OR r.relay
      OR EXISTS (SELECT 1 FROM interface_binding_jobs c JOIN interface_jobs j ON j.tenant_id=c.tenant_id AND j.id=c.job_id
        JOIN app_instances d ON d.tenant_id=j.tenant_id AND d.application_id=$2 AND d.id=j.runner_instance_id
        WHERE c.tenant_id=i.tenant_id AND c.interface_id=i.id)
    ) ORDER BY i.name,i.id`;

/** The interfaces a new version of each application may take, the restrictions, and the risk each connection derives. */
export async function endsAsBefore(mg: EntityManager, tenantId: string) {
  const roles = new Set<string>();
  for (const { id } of await mg.query('SELECT id FROM applications WHERE tenant_id = $1', [tenantId])) {
    const found = await versionInterfaces(mg, tenantId, id);
    assert.deepEqual(found, await mg.query(VERSION_BEFORE, [tenantId, id, null]), `interfaces of the version of ${id}`);
    const some = found.slice(1).map((row) => row.id);
    assert.deepEqual(await versionInterfaces(mg, tenantId, id, some), await mg.query(VERSION_BEFORE, [tenantId, id, some]), `chosen for ${id}`);
    for (const row of found) roles.add(row.app_role);
  }
  const ids = (await mg.query('SELECT id FROM interfaces WHERE tenant_id = $1', [tenantId])).map((row: { id: string }) => row.id);
  const restrictions = new Map<string, object[]>(ids.map((id: string) => [id, []]));
  for (const { interface_id, ...link } of await mg.query(`SELECT r.interface_id, r.company_id, c.name, ${outOfRuleSql('r', 'i')} AS out_of_rule
      FROM interface_companies r JOIN interfaces i ON i.tenant_id = r.tenant_id AND i.id = r.interface_id
      JOIN companies c ON c.tenant_id = r.tenant_id AND c.id = r.company_id
     WHERE r.tenant_id = $1 ORDER BY lower(c.name), c.name, c.id`, [tenantId])) restrictions.get(interface_id)!.push(link);
  assert.deepEqual(await readInterfaceRestrictions(mg, tenantId, ids), restrictions, 'restrictions');

  const catalog = { businessCriticalityLevels: [{ code: 'low', rank: 1 }, { code: 'high', rank: 2 }], dataClasses: [{ code: 'public', rank: 1 }, { code: 'internal', rank: 2 }] } as any;
  const connections = (await mg.query('SELECT id FROM connections WHERE tenant_id = $1', [tenantId])).map((row: { id: string }) => row.id);
  const risks = await readEffectiveRiskOfConnections(mg, tenantId, connections, catalog);
  for (const row of await mg.query(`SELECT c.id, c.risk_mode, count(DISTINCT i.id)::int AS interfaces, count(DISTINCT u.interface_instance_id)::int AS instances,
        count(DISTINCT u.interface_binding_id)::int AS usages, count(DISTINCT u.link_id)::int AS links,
        (array_agg(i.criticality ORDER BY array_position(ARRAY['high','low'], i.criticality)) FILTER (WHERE i.criticality IN ('high','low')))[1] AS criticality,
        (array_agg(i.data_class ORDER BY array_position(ARRAY['internal','public'], i.data_class)) FILTER (WHERE i.data_class IN ('internal','public')))[1] AS data_class,
        bool_or(i.contains_pii) AS pii
      FROM connections c LEFT JOIN (${connectionLinkUsagesSql('$1')}) u ON u.connection_id = c.id
      LEFT JOIN interfaces i ON i.tenant_id = u.tenant_id AND i.id = u.interface_id
     WHERE c.tenant_id = $1 GROUP BY c.id`, [tenantId])) {
    const risk = risks.get(row.id)!;
    assert.deepEqual([risk.derived_interface_count, risk.interface_instance_count, risk.usage_count, risk.link_count],
      [row.interfaces, row.instances, row.usages, row.links], `counts of the connection ${row.id}`);
    if (row.risk_mode === 'derived' && row.interfaces) {
      assert.deepEqual([risk.effective_criticality, risk.effective_data_class, risk.effective_contains_pii], [row.criticality, row.data_class, row.pii], `risk of ${row.id}`);
    }
  }
  return { roles: [...roles].sort(), restricted: [...restrictions.values()].filter((links) => links.length).length };
}

const OPTIONS_BEFORE = `SELECT b.id FROM interface_bindings b
    JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
    JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
   WHERE b.tenant_id = $2 AND b.id NOT IN (SELECT x.interface_binding_id FROM interface_connection_links x WHERE x.tenant_id = $2 AND x.connection_id = $1)
     AND ($3::text IS NULL OR i.name ILIKE $3 OR i.interface_reference ILIKE $3 OR i.interface_id ILIKE $3 OR b.environment ILIKE $3 OR l.leg_type ILIKE $3
       OR b.id IN (SELECT u.id FROM interface_bindings u JOIN app_instances d ON d.tenant_id = u.tenant_id AND d.id IN (u.source_instance_id, u.target_instance_id)
           JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id
          WHERE u.tenant_id = $2 AND (a.name ILIKE $3 OR a.sequential_id ILIKE $3))
       OR b.id IN (SELECT c.binding_id FROM interface_jobs j JOIN interface_binding_jobs c ON c.tenant_id = j.tenant_id AND c.job_id = j.id
          WHERE j.tenant_id = $2 AND (j.source_addresses ILIKE $3 OR j.target_addresses ILIKE $3)))
   ORDER BY i.name ASC, b.environment ASC, l.order_index ASC, b.id ASC LIMIT $4`;

/** The usages offered to a connection, without a text and with each of `searches`: the same, in the same order. */
export async function linkOptionsAsBefore(get: Get, tenantId: string, connection: string, searches: string[]): Promise<number[]> {
  const sizes: number[] = [];
  for (const q of ['', ...searches]) {
    for (const limit of [2, 200]) {
      const expected = (await seed(tenantId, (runner: QueryRunner) => runner.query(OPTIONS_BEFORE, [connection, tenantId, q ? `%${q}%` : null, limit])))
        .map((row: { id: string }) => row.id);
      const { items } = await get(`/connections/${connection}/interface-link-options?limit=${limit}&q=${encodeURIComponent(q)}`);
      assert.deepEqual(items.map((item: any) => item.binding_id), expected, `link options of ${connection} for "${q}", ${limit} at most`);
      if (limit === 200) sizes.push(expected.length);
    }
  }
  return sizes;
}
