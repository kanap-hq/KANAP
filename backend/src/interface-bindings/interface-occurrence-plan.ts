import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { scopedProofs, describeDeliveries, groupBy, readDeliveryRoutes, type LocalLeg } from '../interfaces/interface-deliveries';
import { readBindingSources, sourceKey, type BindingSource } from './interface-delivery-paths';
import type { InterfacePathInput } from './interface-path-rule';

/** Server-side only. Each end names an existing usage or the new:<index> of this command. */
export type OccurrenceOptions = { sources: Array<{ output_binding_id: string; upstream_binding_id: string }> };
type Input = InterfacePathInput & { legs: LocalLeg[] };
const keyOf = (row: BindingSource) => sourceKey(row.output_binding_id, row.upstream_leg_id);

export async function planOccurrences(
  mg: EntityManager, tenantId: string, instanceId: string | undefined, before: Input, after: Input, options: OccurrenceOptions,
) {
  const ids = [after.intf.id];
  const { declarations, steps, proofs } = await readDeliveryRoutes(mg, tenantId, ids);
  const held = (await readBindingSources(mg, tenantId, ids)).filter((row) => row.interface_instance_id === instanceId)
    .map(({ interface_id, interface_instance_id, ...row }) => row);
  const routes = (input: Input) => describeDeliveries(input.intf, input.legs, declarations, steps, input.bindings, held,
    scopedProofs(proofs, input.intf.id, input.environment, input.bindings)).deliveries;
  const deliveries = routes(after);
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
  return { before: { deliveries: routes(before), choices: held }, after: { deliveries, choices }, changes };
}

export type OccurrencePlan = Awaited<ReturnType<typeof planOccurrences>>;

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
