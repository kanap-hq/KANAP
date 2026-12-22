import { instanceRoutes, readExclusions, type ScopeChange } from './interface-instance-scope';
import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { scopedProofs, describeDeliveries, groupBy, readDeliveryRoutes, type LocalLeg } from '../interfaces/interface-deliveries';
import { defaultSources, keepSources, keyOf, readBindingSources, sourceKey, type BindingSource } from './interface-delivery-paths';
import type { InterfacePathInput, PathBinding, PathInterface } from './interface-path-rule';
import type { AuditEntry } from '../audit/audit.service';
import { readEffectiveLegs } from '../interfaces/interface-usage-read';

/** Server-side only. Each end names an existing usage or the new:<index> of this command. The sources of an output
 * on one leg are given together: they replace those it had, and all of them is the default. */
export type OccurrenceOptions = { scope?: ScopeChange[]; sources: Array<{ output_binding_id: string; upstream_binding_id: string }> };
type Input = InterfacePathInput & { legs: LocalLeg[] };
/** The whole answer of one output on one leg: none is the default, a null alone an open question or no job. */
type SourceChange = { output_binding_id: string; upstream_leg_id: string; upstream_binding_ids: Array<string | null> };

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
  rows: Awaited<ReturnType<typeof readChoices>>, instanceId: string | undefined, before: Input, after: Input, options: OccurrenceOptions,
) {
  const [declarations, steps] = [rows.declarations, rows.steps].map((list) => list.filter((row) => row.interface_id === after.intf.id)) as
    [typeof rows.declarations, typeof rows.steps];
  const { proofs } = rows;
  const held = rows.sources.filter((row) => row.interface_instance_id === instanceId)
    .map(({ interface_id, interface_instance_id, ...row }) => row);
  const routes = (input: Input) => describeDeliveries(input.intf, input.legs, declarations, steps, input.bindings, held,
    scopedProofs(proofs, input.intf.id, input.environment, input.bindings, instanceId)).deliveries;
  const previousScope = rows.exclusions.find(x => x.instance_id === instanceId)?.leg_ids ?? [];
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
  const jobs = new Set(after.legs.filter((l) => l.leg_type === 'transform').map((l) => l.id));
  const old = groupBy(before.bindings, (row) => row.interface_leg_id);
  const next = groupBy(after.bindings, (row) => row.interface_leg_id);
  const current = groupBy(held, keyOf);
  const proposed = new Map<string, BindingSource[]>();
  const invalid = () => new BadRequestException({ code: 'INTERFACE_COMMAND_INVALID', message: 'Invalid source for this delivery.' });
  for (const { output_binding_id, upstream_binding_id } of options.sources) {
    const output = bindings.get(output_binding_id);
    const upstream = bindings.get(upstream_binding_id);
    if (!output || !upstream || !required.get(output.interface_leg_id)?.has(upstream.interface_leg_id)) throw invalid();
    const row = { output_binding_id, upstream_leg_id: upstream.interface_leg_id, upstream_binding_id };
    const said = proposed.get(keyOf(row)) ?? [];
    if (said.length && (jobs.has(row.upstream_leg_id) || said.some((other) => other.upstream_binding_id === upstream_binding_id))) throw invalid();
    proposed.set(keyOf(row), [...said, row]);
  }
  const named = new Set([...proposed.values()].map(([row]) => row.upstream_leg_id));
  for (const [key, [{ output_binding_id, upstream_leg_id }]] of proposed) {
    const all = defaultSources(bindings.get(output_binding_id)!, next.get(upstream_leg_id)!);
    const said = new Set(proposed.get(key)!.map((row) => row.upstream_binding_id));
    if (!jobs.has(upstream_leg_id) && all.length === said.size && all.every((row) => said.has(row.id))) proposed.set(key, []);
  }
  for (const [key, rows] of current) {
    if (bindings.has(rows[0].output_binding_id) && !proposed.has(key)) proposed.set(key, keepSources(rows, (id) => bindings.has(id)));
  }

  // A job goes on serving the deliveries it served. One a delivery has no word on yet is that of the deployment it
  // leaves from, unless the command says which deliveries take a job there. A new job where none leaves from is for all.
  const stored = new Map(before.bindings.map((row) => [row.id, row]));
  const only = <T>(rows: T[]) => (rows.length === 1 ? rows[0] : null);
  const jobOf = (output: PathBinding, leg: string) => {
    const job = only(defaultSources(output, next.get(leg) ?? []));
    const was = stored.get(output.id);
    const had = was && only(defaultSources(was, old.get(leg) ?? []));
    if (had) return bindings.has(had.id) ? had.id : null;
    if (!job || named.has(leg)) return null;
    const near = (row: PathBinding) => row.source.id === job.target.id;
    const apart = old.has(leg) || after.bindings.some((row) => near(row) && required.get(row.interface_leg_id)?.has(leg));
    return near(output) || !apart ? job.id : null;
  };
  for (const output of after.bindings) {
    for (const leg of required.get(output.interface_leg_id) ?? []) {
      const key = sourceKey(output.id, leg);
      if (!jobs.has(leg) || !next.has(leg) || proposed.has(key)) continue;
      const job = jobOf(output, leg);
      if (job && job === only(defaultSources(output, next.get(leg)!))?.id) continue;
      proposed.set(key, [{ output_binding_id: output.id, upstream_leg_id: leg, upstream_binding_id: job }]);
    }
  }
  const choices = [...proposed.values()].flat().sort((a, b) => keyOf(a).localeCompare(keyOf(b))
    || (a.upstream_binding_id ?? '').localeCompare(b.upstream_binding_id ?? ''));
  const idsOf = (rows: BindingSource[] = []) => rows.map((row) => row.upstream_binding_id).sort();
  const changes: SourceChange[] = [...proposed].flatMap(([key, rows]) => {
    const was = current.get(key), ids = idsOf(rows);
    if (JSON.stringify(ids) === JSON.stringify(idsOf(was))) return [];
    const { output_binding_id, upstream_leg_id } = (rows[0] ?? was![0]);
    return [{ output_binding_id, upstream_leg_id, upstream_binding_ids: ids }];
  }).sort((a, b) => a.output_binding_id.localeCompare(b.output_binding_id) || a.upstream_leg_id.localeCompare(b.upstream_leg_id));
  return {
    before: { deliveries: instanceRoutes(routes(before), previousScope), choices: held, excluded_leg_ids: previousScope },
    after: { deliveries, choices, excluded_leg_ids: nextScope }, changes, scope,
  };
}

export type OccurrencePlan = Awaited<ReturnType<typeof planOccurrences>>;

/**
 * What bindings deleted outside the instance commands (a guided company removal) leave to the outputs kept in
 * an instance that runs one of their legs several times. An output that named a deleted upstream keeps the others
 * it named, or none any more.
 */
export async function upstreamsLeft(mg: EntityManager, tenantId: string, removedIds: string[]) {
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
  return touched.map(({ interface_id, interface_instance_id }) => {
    const own = rows.filter((row) => row.interface_instance_id === interface_instance_id);
    const input = (list: typeof own): Input => ({
      intf: headers.find((row) => row.id === interface_id)!, legs: legs.filter((leg) => leg.interface_id === interface_id),
      environment: own[0].environment, bindings: list.map((row) => ({ id: row.id, interface_leg_id: row.interface_leg_id,
        source: end(row.source_instance_id), target: end(row.target_instance_id) })),
    });
    const plan = occurrencesOf(stored, interface_instance_id, input(own), input(own.filter((row) => !removed.has(row.id))), { sources: [] });
    return { interface_id, interface_instance_id, own, plan };
  });
}

/** Before these bindings are deleted: writes what they leave. Returns the history of the outputs. The locks of the interfaces are the caller's. */
export async function releaseUpstreams(mg: EntityManager, tenantId: string, removedIds: string[]): Promise<AuditEntry[]> {
  const entries: AuditEntry[] = [];
  for (const { interface_id, interface_instance_id, own, plan } of await upstreamsLeft(mg, tenantId, removedIds)) {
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
  changes: SourceChange[], legById: Map<string, string>, resolve: (key: string) => string,
) {
  if (!changes.length) return;
  const rows = changes.map((row) => ({ output_leg_id: legById.get(row.output_binding_id), output_binding_id: resolve(row.output_binding_id),
    upstream_leg_id: row.upstream_leg_id, upstream_binding_ids: row.upstream_binding_ids.map((id) => id && resolve(id)) }));
  await mg.query(`DELETE FROM interface_binding_sources s USING jsonb_to_recordset($4::jsonb) AS x(output_binding_id uuid, upstream_leg_id uuid)
    WHERE s.tenant_id = $1 AND s.interface_id = $2 AND s.interface_instance_id = $3
      AND s.output_binding_id = x.output_binding_id AND s.upstream_leg_id = x.upstream_leg_id`,
  [tenantId, interfaceId, instanceId, JSON.stringify(rows)]);
  await mg.query(`
    INSERT INTO interface_binding_sources
      (tenant_id, interface_id, interface_instance_id, output_leg_id, output_binding_id, upstream_leg_id, upstream_binding_id)
    SELECT $1, $2, $3, x.output_leg_id, x.output_binding_id, x.upstream_leg_id, upstream.id
      FROM jsonb_to_recordset($4::jsonb) AS x(output_leg_id uuid, output_binding_id uuid, upstream_leg_id uuid, upstream_binding_ids uuid[])
      CROSS JOIN LATERAL unnest(x.upstream_binding_ids) AS upstream(id)`,
  [tenantId, interfaceId, instanceId, JSON.stringify(rows)]);
}
