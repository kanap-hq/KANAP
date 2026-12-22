import { instanceRoutes, readExclusions, type ScopeChange } from './interface-instance-scope';
import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { scopedProofs, describeDeliveries, groupBy, readDeliveryRoutes, type LocalLeg } from '../interfaces/interface-deliveries';
import { readBindingSources, sourceKey, type BindingSource } from './interface-delivery-paths';
import type { InterfacePathInput, PathInterface } from './interface-path-rule';
import type { AuditEntry } from '../audit/audit.service';
import { readEffectiveLegs } from '../interfaces/interface-usage-read';

/** Server-side only. Each end names an existing usage or the new:<index> of this command. */
export type OccurrenceOptions = { scope?: ScopeChange[]; sources: Array<{ output_binding_id: string; upstream_binding_id: string }> };
type Input = InterfacePathInput & { legs: LocalLeg[] };
const keyOf = (row: BindingSource) => sourceKey(row.output_binding_id, row.upstream_leg_id);

export async function planOccurrences(
  mg: EntityManager, tenantId: string, instanceId: string | undefined, before: Input, after: Input, options: OccurrenceOptions,
) {
  return occurrencesOf(await readChoices(mg, tenantId, [after.intf.id]), instanceId, before, after, options);
}

/** The routes, chosen upstreams and exclusions of these interfaces, one statement per table. */
async function readChoices(mg: EntityManager, tenantId: string, ids: string[]) {
  const { declarations, steps, proofs } = await readDeliveryRoutes(mg, tenantId, ids);
  return { declarations, steps, proofs, sources: await readBindingSources(mg, tenantId, ids), exclusions: await readExclusions(mg, tenantId, ids) };
}

function occurrencesOf(
  stored: Awaited<ReturnType<typeof readChoices>>, instanceId: string | undefined, before: Input, after: Input, options: OccurrenceOptions,
) {
  const [declarations, steps] = [stored.declarations, stored.steps].map((rows) => rows.filter((row) => row.interface_id === after.intf.id)) as
    [typeof stored.declarations, typeof stored.steps];
  const { proofs } = stored;
  const held = stored.sources.filter((row) => row.interface_instance_id === instanceId)
    .map(({ interface_id, interface_instance_id, ...row }) => row);
  const routes = (input: Input) => describeDeliveries(input.intf, input.legs, declarations, steps, input.bindings, held,
    scopedProofs(proofs, input.intf.id, input.environment, input.bindings, instanceId)).deliveries;
  const previousScope = stored.exclusions.find(x => x.instance_id === instanceId)?.leg_ids ?? [];
  const excluded = new Set(previousScope);
  const scope = options.scope ?? [];
  const invalidScope = () => new BadRequestException({ code: 'INTERFACE_COMMAND_INVALID', message: 'Invalid instance scope.' });
  if (new Set(scope.map(x => x.leg_id)).size !== scope.length) throw invalidScope();
  for (const { leg_id, excluded: skip } of scope) {
    const leg = after.legs.find(l => l.id === leg_id && l.interface_id === after.intf.id);
    if (!leg || leg.leg_type === 'transform' || skip === excluded.has(leg_id)) throw invalidScope();
    if (skip) excluded.add(leg_id);
    else excluded.delete(leg_id);
  }
  if (after.bindings.some(b => excluded.has(b.interface_leg_id))) throw invalidScope();
  const nextScope = [...excluded].sort();
  const deliveries = instanceRoutes(routes(after), nextScope);
  const required = new Map(deliveries.filter((d) => d.route !== 'direct')
    .map((d) => [d.output_leg_id, new Set([...d.input_leg_ids, ...d.step_leg_ids])]));
  const bindings = new Map(after.bindings.map((row) => [row.id, row]));
  const current = new Map(held.map((row) => [keyOf(row), row]));
  const proposed = new Map<string, BindingSource>();
  const invalid = () => new BadRequestException({ code: 'INTERFACE_COMMAND_INVALID', message: 'Invalid source for this delivery.' });
  for (const { output_binding_id, upstream_binding_id } of options.sources) {
    const output = bindings.get(output_binding_id);
    const upstream = bindings.get(upstream_binding_id);
    if (!output || !upstream || !required.get(output.interface_leg_id)?.has(upstream.interface_leg_id)) throw invalid();
    const row = { output_binding_id, upstream_leg_id: upstream.interface_leg_id, upstream_binding_id };
    if (proposed.has(keyOf(row))) throw invalid();
    proposed.set(keyOf(row), row);
  }
  for (const row of held) {
    if (!bindings.has(row.output_binding_id) || proposed.has(keyOf(row))) continue;
    proposed.set(keyOf(row), row.upstream_binding_id && !bindings.has(row.upstream_binding_id)
      ? { ...row, upstream_binding_id: null } : row);
  }

  // Adding a second input cannot disconnect existing deliveries. Conversely, removing
  // one of two candidates cannot turn an unanswered question into a confirmed link.
  const old = groupBy(before.bindings, (row) => row.interface_leg_id);
  const next = groupBy(after.bindings, (row) => row.interface_leg_id);
  const existing = new Set(before.bindings.map((row) => row.id));
  for (const output of after.bindings) {
    for (const leg of required.get(output.interface_leg_id) ?? []) {
      const key = sourceKey(output.id, leg);
      const previous = existing.has(output.id) ? old.get(leg) ?? [] : [];
      if (proposed.has(key) || (previous.length <= 1 && (next.get(leg)?.length ?? 0) <= 1)) continue;
      proposed.set(key, { output_binding_id: output.id, upstream_leg_id: leg,
        upstream_binding_id: previous.length === 1 ? previous[0].id : null });
    }
  }
  const choices = [...proposed.values()].sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  const changes = choices.filter((row) => current.get(keyOf(row))?.upstream_binding_id !== row.upstream_binding_id);
  return {
    before: { deliveries: instanceRoutes(routes(before), previousScope), choices: held, excluded_leg_ids: previousScope },
    after: { deliveries, choices, excluded_leg_ids: nextScope }, changes, scope,
  };
}

export type OccurrencePlan = Awaited<ReturnType<typeof planOccurrences>>;

/**
 * Before bindings are deleted outside the instance commands (a guided company removal): the outputs kept in
 * an instance that runs one of their legs several times. An output that named a deleted upstream names none
 * any more; one that never said which it takes does not get an answer because a single one is left. Returns
 * the history of these outputs. The locks of the interfaces are the caller's.
 */
export async function releaseUpstreams(mg: EntityManager, tenantId: string, removedIds: string[]): Promise<AuditEntry[]> {
  if (!removedIds.length) return [];
  const touched: Array<{ interface_id: string; interface_instance_id: string }> = await mg.query(
    `SELECT DISTINCT b.interface_id, b.interface_instance_id FROM interface_bindings b
      WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[]) AND (
        EXISTS (SELECT 1 FROM interface_bindings o WHERE o.tenant_id = b.tenant_id AND o.interface_instance_id = b.interface_instance_id
                 AND o.interface_leg_id = b.interface_leg_id AND o.id <> b.id)
        OR EXISTS (SELECT 1 FROM interface_binding_sources s WHERE s.tenant_id = b.tenant_id AND s.interface_id = b.interface_id
                    AND s.upstream_binding_id = b.id))
      ORDER BY 2`, [tenantId, removedIds]);
  if (!touched.length) return [];
  const ids = [...new Set(touched.map((row) => row.interface_id))];
  const stored = await readChoices(mg, tenantId, ids);
  const legs = await readEffectiveLegs(mg, tenantId, ids, true);
  const headers: PathInterface[] = await mg.query(
    `SELECT i.id, i.integration_route_type AS route, i.source_application_id, i.target_application_id, '{}'::text[] AS middleware_application_ids
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, ids]);
  const rows: Array<Record<string, unknown> & { id: string; interface_instance_id: string; interface_leg_id: string; environment: string;
    source_instance_id: string; target_instance_id: string }> = await mg.query(
    'SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = ANY($2::uuid[]) ORDER BY id',
    [tenantId, touched.map((row) => row.interface_instance_id)]);
  // Which delivery takes which leg does not read the deployments: their ids are enough here.
  const end = (id: string) => ({ id, application_id: null, environment: null });
  const removed = new Set(removedIds);
  const entries: AuditEntry[] = [];
  for (const { interface_id, interface_instance_id } of touched) {
    const own = rows.filter((row) => row.interface_instance_id === interface_instance_id);
    const input = (list: typeof own): Input => ({
      intf: headers.find((row) => row.id === interface_id)!, legs: legs.filter((leg) => leg.interface_id === interface_id),
      environment: own[0].environment, bindings: list.map((row) => ({ id: row.id, interface_leg_id: row.interface_leg_id,
        source: end(row.source_instance_id), target: end(row.target_instance_id) })),
    });
    const plan = occurrencesOf(stored, interface_instance_id, input(own), input(own.filter((row) => !removed.has(row.id))), { sources: [] });
    if (!plan.changes.length) continue;
    await writeBindingSources(mg, tenantId, interface_id, interface_instance_id, plan.changes,
      new Map(own.map((row) => [row.id, row.interface_leg_id])), (key) => key);
    const said = (list: BindingSource[], id: string) => {
      const sources = list.filter((row) => row.output_binding_id === id).map((row) => ({ leg: row.upstream_leg_id, binding: row.upstream_binding_id }));
      return sources.length ? { upstream_sources: sources } : {};
    };
    for (const id of new Set(plan.changes.map((row) => row.output_binding_id))) {
      const row = own.find((binding) => binding.id === id)!;
      entries.push({ table: 'interface_bindings', recordId: id, action: 'update', parent: { table: 'interfaces', id: interface_id },
        before: { ...row, ...said(plan.before.choices, id) }, after: { ...row, ...said(plan.after.choices, id) } });
    }
  }
  return entries;
}

export async function writeBindingSources(
  mg: EntityManager, tenantId: string, interfaceId: string, instanceId: string,
  changes: BindingSource[], legById: Map<string, string>, resolve: (key: string) => string,
) {
  if (!changes.length) return;
  await mg.query(`
    INSERT INTO interface_binding_sources
      (tenant_id, interface_id, interface_instance_id, output_leg_id, output_binding_id, upstream_leg_id, upstream_binding_id)
    SELECT $1, $2, $3, x.output_leg_id, x.output_binding_id, x.upstream_leg_id, x.upstream_binding_id
      FROM jsonb_to_recordset($4::jsonb) AS x(output_leg_id uuid, output_binding_id uuid, upstream_leg_id uuid, upstream_binding_id uuid)
    ON CONFLICT (tenant_id, interface_id, interface_instance_id, output_leg_id, output_binding_id, upstream_leg_id)
      DO UPDATE SET upstream_binding_id = EXCLUDED.upstream_binding_id`,
  [tenantId, interfaceId, instanceId, JSON.stringify(changes.map((row) => ({
    ...row, output_leg_id: legById.get(row.output_binding_id), output_binding_id: resolve(row.output_binding_id),
    upstream_binding_id: row.upstream_binding_id && resolve(row.upstream_binding_id),
  })))]);
}
