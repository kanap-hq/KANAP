import { readMessageLinks, messagesFor, type MessageLink } from './interface-messages';
import { mappingRulesApplying, type MappingRuleScope } from './interface-mapping-scope';
import { interfaceLegRoles, type EffectiveBinding, type EffectiveLeg } from './interface-usage-read';
import type { BindingSource } from '../interface-bindings/interface-delivery-paths';
import type { PathInterface } from '../interface-bindings/interface-path-rule';
import type { EntityManager } from 'typeorm';

export type LocalEnds = {
  flow_label: string | null;
  source_application_id: string | null;
  target_application_id: string | null;
  from_relay_id: string | null;
  to_relay_id: string | null;
  sources_confirmed: boolean | null;
};
export type LocalLeg = EffectiveLeg & Partial<LocalEnds>;
export type Declaration = { interface_id: string; input_leg_id: string; output_leg_id: string; historical: boolean };
export type Contribution = { input_leg_id: string | null; output_leg_id: string;
  evidence: 'declared' | 'mapping' | 'historical_pair' | 'unknown'; rule_ids?: string[] };
export type Proof = Pick<MappingRuleScope, 'interface_id' | 'environment_scope' | 'applies_to_leg_id'> & {
  rule_id: string; input_leg_id: string; output_leg_id: string;
  selection?: { shared: boolean; exceptions: string[] };
};

// A rule describes the provenance of a field. It contributes to the route only
// where its parent message is selected. Unlinked messages retain all fields.
export function selectProof(proof: Proof, set: string, links: MessageLink[]): Proof {
  const local = links.filter(l => l.output_leg_id === proof.output_leg_id);
  const shared = messagesFor(local, proof.output_leg_id, null).includes(set);
  const instances = [...new Set(local.flatMap(l => l.interface_instance_id ?? []))];
  const exceptions = instances.filter(id => messagesFor(local, proof.output_leg_id, id).includes(set) !== shared);
  return { ...proof, selection: { shared, exceptions } };
}

export const inFlow = (p: Proof) => p.selection?.shared !== false;

export function scopedProofs(proofs: Proof[], interface_id: string, environment: string,
  bindings: readonly { interface_leg_id: string }[], instance?: string) {
  return mappingRulesApplying(proofs, { interface_id, leg_ids: bindings.map(b => b.interface_leg_id) }, environment)
    .filter(p => inFlow(p) !== !!(instance && p.selection?.exceptions.includes(instance)))
    .map(({ selection, ...proof }) => proof);
}
export type DeliveryStep = { interface_id: string; output_leg_id: string; step_leg_id: string; position: number };

const validRole = (leg: LocalLeg) => {
  const role = interfaceLegRoles[leg.leg_type];
  return role && role[0] === leg.from_role && role[1] === leg.to_role;
};

/** A legacy binary can still insert a simple route. Never infer a pair after a local edit,
 * even when a single potential input remains. No matching by deployment, name or order. */
export function describeDeliveries(
  intf: Pick<PathInterface, 'route'>, legs: LocalLeg[], declarations: Declaration[], steps: DeliveryStep[],
  usages: readonly Pick<EffectiveBinding, 'interface_leg_id'>[], choices: readonly BindingSource[] = [], proofs: Proof[] = [],
) {
  const inputs = legs.filter((leg) => leg.leg_type === 'extract');
  const outputs = legs.filter((leg) => leg.leg_type === 'load');
  const transforms = legs.filter((leg) => leg.leg_type === 'transform');
  const simpleVia = intf.route === 'via_middleware' && inputs.length === 1 && outputs.length === 1
    && transforms.length <= 1 && legs.length === 2 + transforms.length && legs.every(validRole);
  const untouched = !declarations.length && !steps.length && legs.every((leg) =>
    leg.source_application_id == null && leg.target_application_id == null && leg.from_relay_id == null
    && leg.to_relay_id == null && leg.flow_label == null && leg.sources_confirmed == null);
  const legacy = simpleVia && untouched;
  const documented = new Set(usages.map((u) => u.interface_leg_id));
  // An output that says which job it takes, or that it takes none, documents the step, even of a historical template.
  for (const choice of choices) documented.add(choice.upstream_leg_id);
  for (const step of transforms) if (step.job_name || step.flow_label) documented.add(step.id);
  const byOutput = new Map<string, Declaration[]>();
  for (const pair of declarations) {
    if (!byOutput.has(pair.output_leg_id)) byOutput.set(pair.output_leg_id, []);
    byOutput.get(pair.output_leg_id)!.push(pair);
  }
  // The same input may be declared and used by many fields or rules. Keep its origin and all proofs.
  const evidence = new Map<string, Set<string>>();
  const key = (pair: Pick<Proof, 'input_leg_id' | 'output_leg_id'>) => pair.input_leg_id + ':' + pair.output_leg_id;
  if (legacy) byOutput.set(outputs[0].id, [{ interface_id: outputs[0].interface_id,
    input_leg_id: inputs[0].id, output_leg_id: outputs[0].id, historical: true }]);
  const declared = new Set(declarations.map(key));
  for (const proof of proofs) {
    if (!inFlow(proof)) continue;
    const id = key(proof);
    if (!evidence.has(id) && !declared.has(id) && !legacy) {
      const pairs = byOutput.get(proof.output_leg_id) ?? [];
      pairs.push({ ...proof, historical: false });
      byOutput.set(proof.output_leg_id, pairs);
    }
    if (!evidence.has(id)) evidence.set(id, new Set());
    evidence.get(id)!.add(proof.rule_id);
  }
  const via = new Map<string, string[]>();
  for (const step of steps.sort((a, b) => a.position - b.position)) {
    if (!via.has(step.output_leg_id)) via.set(step.output_leg_id, []);
    via.get(step.output_leg_id)!.push(step.step_leg_id);
  }
  const deliveries = legs.filter((leg) => leg.leg_type === 'direct' || leg.leg_type === 'load').map((leg) => {
    const direct = leg.leg_type === 'direct';
    const pairs = byOutput.get(leg.id) ?? [];
    const historical = legacy || pairs.some((p) => p.historical);
    const path = legacy ? transforms.map((t) => t.id) : via.get(leg.id) ?? [];
    return {
      output_leg_id: leg.id,
      route: direct ? 'direct' as const : 'via_middleware' as const,
      input_leg_ids: direct ? [leg.id] : legacy ? [inputs[0].id] : pairs.map((p) => p.input_leg_id).sort(),
      // An unused historical transformation is only a template.
      step_leg_ids: historical ? path.filter((id) => documented.has(id)) : path,
      historical,
    };
  });
  const contributions = outputs.flatMap((leg): Contribution[] => {
    const pairs = byOutput.get(leg.id) ?? [];
    if (!pairs.length) return [{
      input_leg_id: null, output_leg_id: leg.id, evidence: 'unknown',
    }];
    return pairs.sort((a, b) => a.input_leg_id.localeCompare(b.input_leg_id)).map((p) => ({
      input_leg_id: p.input_leg_id, output_leg_id: p.output_leg_id,
      evidence: p.historical ? 'historical_pair' : declared.has(key(p)) ? 'declared' : 'mapping',
      ...(evidence.has(key(p)) ? { rule_ids: [...evidence.get(key(p))!].sort() } : {}),
    }));
  });
  const singlePath = (simpleVia && deliveries[0].historical) || !deliveries.length
    || (legs.length === 1 && legs[0].leg_type === 'direct' && intf.route === 'direct');
  return { deliveries, contributions, singlePath };
}

/** The legacy projection only has an ordering for a single chain. */
export function isSinglePath(singleRoute: boolean, usages: EffectiveBinding[], choices: readonly BindingSource[]) {
  return singleRoute && !choices.length && new Set(usages.map((u) => u.leg_type)).size === usages.length;
}

export type Delivery = ReturnType<typeof describeDeliveries>['deliveries'][number];

export async function readDeliveryRoutes(mg: EntityManager, tenantId: string, ids: string[]) {
  const messageLinks = await readMessageLinks(mg, tenantId, ids);
  const pairs = await mg.query<(Proof & { mapping_set_id: string })[]>(`SELECT p.*, r.mapping_set_id
      FROM interface_mapping_pairs($1, $2::uuid[]) p JOIN interface_mapping_rules r
        ON r.tenant_id=$1 AND r.interface_id=p.interface_id AND r.id=p.rule_id
      ORDER BY p.interface_id, p.output_leg_id, p.input_leg_id, p.rule_id`, [tenantId, ids]);
  const byOutput = groupBy(messageLinks, l => l.output_leg_id);
  return {
    messageLinks,
    proofs: pairs.map(({ mapping_set_id, ...p }) => selectProof(p, mapping_set_id, byOutput.get(p.output_leg_id) ?? [])),
    declarations: await mg.query<Declaration[]>(`SELECT interface_id, input_leg_id, output_leg_id, historical
      FROM interface_leg_contributions WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`, [tenantId, ids]),
    steps: await mg.query<DeliveryStep[]>(`SELECT interface_id, output_leg_id, step_leg_id, position
      FROM interface_delivery_steps WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`, [tenantId, ids]),
  };
}

export function groupBy<T>(rows: readonly T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  return groups;
}
