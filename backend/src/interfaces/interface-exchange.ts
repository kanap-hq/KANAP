import { instanceRoutes } from '../interface-bindings/interface-instance-scope';
import { mappingFields, type FieldReference } from './interface-mapping-fields';
import { normalizeBindingLifecycle } from '../interface-bindings/interface-bindings.service';
import type { InterfaceInstanceCompanies } from '../interface-bindings/interface-instance-companies';
import { pathBinding, type BindingSource, type OccurrencePaths } from '../interface-bindings/interface-delivery-paths';
import { checkInterfacePath, type PathInterface } from '../interface-bindings/interface-path-rule';
import type { StoredConnectionLink } from '../interface-connection-links/connection-link-usages';
import { scopedProofs, type Proof, describeDeliveries, groupBy, isSinglePath, type Declaration, type DeliveryStep, type LocalLeg } from './interface-deliveries';
import type { InterfaceInstance } from './interface-instance.entity';
import type { InterfaceMappingGroup } from './interface-mapping-group.entity';
import type { InterfaceMappingRule } from './interface-mapping-rule.entity';
import type { InterfaceMappingSet } from './interface-mapping-set.entity';
import { mappingRulesApplying } from './interface-mapping-scope';
import { treatmentOutput } from './interface-treatment';
import { anyTrue, continuity, type EffectiveBinding } from './interface-usage-read';
import { ENVIRONMENTS } from './services/interfaces-base.service';

type Parent = Pick<InterfaceInstance, 'id' | 'interface_id' | 'environment' | 'name' | 'lifecycle'>;
export type ExchangeHeader = PathInterface & { tenant_id: string; lifecycle: string };

/** One authorized tenant. Bindings have already been resolved against their technical owner. */
export type ExchangeRows = {
  interfaces: ExchangeHeader[];
  legs: LocalLeg[];
  fields?: FieldReference[];
  proofs?: Proof[];
  declarations?: Declaration[];
  steps?: DeliveryStep[];
  choices?: Array<BindingSource & { interface_id: string; interface_instance_id: string }>;
  instances: Parent[];
  companies: ReadonlyMap<string, InterfaceInstanceCompanies>;
  company_names: ReadonlyMap<string, string>;
  bindings: EffectiveBinding[];
  links: StoredConnectionLink[] | null;
  mapping_sets: InterfaceMappingSet[];
  groups: InterfaceMappingGroup[];
  rules: InterfaceMappingRule[];
  lifecycle_codes: ReadonlySet<string>;
};

const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
const byOrder = (a: { id: string; order_index: number | null }, b: { id: string; order_index: number | null }) =>
  (a.order_index ?? Infinity) - (b.order_index ?? Infinity) || byId(a, b);
function unique<T>(values: T[]): T | null {
  const distinct = new Set(values);
  return distinct.size === 1 ? values[0] : null;
}

const ofInterface = (row: { interface_id: string }) => row.interface_id;

/** Disambiguate unnamed siblings without changing their stored names. Only use authorized, unique hints. */
function instanceTitles(parents: Parent[], byParent: Map<string, EffectiveBinding[]>, rows: ExchangeRows) {
  const titles = new Map<string, { auto_name?: string; flow_number?: number }>();
  const shortest = (values: Array<string | null>) => values.filter((s): s is string => !!s?.trim())
    .map((s) => s.trim()).sort((a, b) => a.length - b.length || a.localeCompare(b));
  for (const siblings of groupBy(parents, (p) => p.environment).values()) {
    if (siblings.length < 2) continue;
    const counts = new Map<string, number>();
    const choices = siblings.map((p) => {
      const restriction = rows.companies.get(p.id)?.restriction ?? [];
      const company = restriction.length === 1 ? rows.company_names.get(restriction[0]) : null;
      const own = byParent.get(p.id) ?? [];
      const deployments = shortest(own.flatMap((u) => [u.source_deployment?.name ?? null, u.target_deployment?.name ?? null]));
      const jobs = shortest(own.map((u) => u.env_job_name)).filter((job) => !job.includes('/'));
      const hints = [...(company ? [company] : []), ...deployments, ...jobs];
      const keys = new Set([...hints, p.name ?? ''].map((s) => s.trim().toLowerCase()));
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
      return { p, hints };
    });
    let number = 0;
    for (const { p, hints } of choices) {
      if (p.name?.trim()) continue;
      const auto_name = hints.find((hint) => counts.get(hint.toLowerCase()) === 1);
      if (auto_name) titles.set(p.id, { auto_name });
      else {
        do { number++; } while (['flow', 'flux', 'datenfluss', 'flujo'].some((word) => counts.has(`${word} ${number}`)));
        titles.set(p.id, { flow_number: number });
      }
    }
  }
  return titles;
}

// Missing or blank values have no lifecycle.
function effectiveStatus(status: string | null) {
  return status?.trim() ? normalizeBindingLifecycle(status) : null;
}

/** All usages of one instance, before any selection or grouping by configuration. */
export function computedLifecycle(states: readonly (string | null)[], catalog: ReadonlySet<string>): string | null {
  const codes = new Set(states.map(effectiveStatus));
  if (codes.has('active')) return 'active';
  if (!codes.size || codes.has(null)) return null;
  const priority = ['deprecated', 'proposed', 'retired'];
  if (codes.size === 1) {
    const [code] = codes;
    return code && (priority.includes(code) || catalog.has(code)) ? code : null;
  }
  if ([...codes].some((code) => !code || !priority.includes(code))) return null;
  return priority.find((code) => codes.has(code)) ?? null;
}

function pathFacts(intf: ExchangeHeader, legs: LocalLeg[], environment: string, usages: EffectiveBinding[],
  occurrences: OccurrencePaths, singlePath: boolean) {
  const input = { intf, environment, legs, bindings: usages.map(pathBinding) };
  const { paths, signals, refusals } = checkInterfacePath({ ...input, occurrences });
  const legacy = !occurrences.excluded_leg_ids?.length && isSinglePath(singlePath, usages, occurrences.choices);
  return {
    branches: paths!.branches, continuity: legacy ? continuity(usages) : paths!.continuity,
    signals, refusals, legacy_signals: legacy ? checkInterfacePath(input).signals : null,
  };
}

/** Keep all occurrences, including a historical orphan. Never infer its parent from an environment. */
export function assembleInterfaceExchanges(rows: ExchangeRows) {
  const definitions = groupBy(rows.legs, ofInterface);
  const references = groupBy(rows.fields ?? [], r => r.rule_id);
  const proofs = groupBy(rows.proofs ?? [], ofInterface);
  const declarations = groupBy(rows.declarations ?? [], ofInterface);
  const steps = groupBy(rows.steps ?? [], ofInterface);
  const byInterface = groupBy(rows.choices ?? [], ofInterface);
  const choices = groupBy(rows.choices ?? [], (row) => row.interface_instance_id);
  const parents = groupBy(rows.instances, ofInterface);
  const bindings = groupBy(rows.bindings, ofInterface);
  const sets = groupBy(rows.mapping_sets, ofInterface);
  const groups = groupBy(rows.groups, ofInterface);
  const rules = groupBy(rows.rules, ofInterface);
  const links = rows.links && groupBy([...rows.links].sort(byId), (link) =>
    link.shared_config_id ? `shared:${link.shared_config_id}` : `private:${link.interface_binding_id}`);

  return [...rows.interfaces].sort(byId).map((intf) => {
    const anomalies: Array<{ code: string; id: string }> = [];
    const local = (definitions.get(intf.id) ?? []).sort(byOrder);
    const evidence = proofs.get(intf.id) ?? [];
    const routes = (pairs: Proof[]) => describeDeliveries(intf, local,
      declarations.get(intf.id) ?? [], steps.get(intf.id) ?? [], bindings.get(intf.id) ?? [], byInterface.get(intf.id), pairs);
    const { contributions, deliveries, singlePath } = routes(evidence);
    const legs = local.map((leg) => {
      if (leg.shared_leg_id && leg.shared_leg_name == null) anomalies.push({ code: 'missing_shared_definition', id: leg.id });
      // Local choices take precedence. An open end may be fixed by a shared definition.
      const { from_relay_id, to_relay_id, sources_confirmed, flow_label, ...values } = leg;
      return {
        ...values, flow_label: flow_label ?? null,
        source_application_id: leg.from_role === 'source' ? leg.source_application_id ?? intf.source_application_id
          : from_relay_id ?? leg.middleware_application_id,
        target_application_id: leg.to_role === 'target' ? leg.target_application_id ?? intf.target_application_id
          : to_relay_id ?? leg.middleware_application_id,
      };
    });
    const legById = new Map(legs.map((leg) => [leg.id, leg]));
    const mapping = {
      sets: (sets.get(intf.id) ?? []).sort(byId),
      groups: (groups.get(intf.id) ?? []).sort(byOrder),
      rules: (rules.get(intf.id) ?? []).sort(byOrder).map(rule => ({
        ...rule, ...mappingFields(rule, references.get(rule.id), local),
      })),
    };
    for (const rule of mapping.rules) {
      if (rule.applies_to_leg_id && !legById.has(rule.applies_to_leg_id)) {
        anomalies.push({ code: 'missing_mapping_leg', id: rule.id });
      }
    }

    const usages = (bindings.get(intf.id) ?? []).sort(byOrder).map((binding) => {
      const leg = legById.get(binding.interface_leg_id);
      const status = effectiveStatus(binding.status);
      const issues = new Set(binding.anomalies);
      if (!leg) issues.add('missing_leg');
      const missingOwner = issues.has('missing_shared_config');
      if (!status && !missingOwner) issues.add('missing_status');
      else if (status && !rows.lifecycle_codes.has(status)) issues.add('unknown_status');
      for (const code of issues) anomalies.push({ code, id: binding.id });
      return {
        ...binding, anomalies: [...issues], effective_status: status,
        ...treatmentOutput(binding, leg),
        format_origin: missingOwner ? null : binding.produced_format != null ? binding.provenance : leg?.provenance ?? null,
        links: links ? links.get(binding.configuration_key) ?? [] : null,
      };
    });
    const byParent = groupBy(usages, (u) => u.interface_instance_id);
    const ordered = (parents.get(intf.id) ?? []).sort(byId);
    const titles = instanceTitles(ordered, byParent, rows);
    const instances = ordered.map(({ lifecycle, ...parent }) => {
      const own = byParent.get(parent.id) ?? [];
      byParent.delete(parent.id);
      const byLeg = groupBy(own, (u) => u.interface_leg_id);
      const scoped = routes(scopedProofs(evidence, intf.id, parent.environment, own));
      const scope = rows.companies.get(parent.id);
      const excluded = scope?.excluded_leg_ids ?? [];
      const deliveries = instanceRoutes(scoped.deliveries, excluded);
      const facts = pathFacts(intf, local, parent.environment, own,
        { deliveries, choices: choices.get(parent.id) ?? [], excluded_leg_ids: excluded }, singlePath);
      if (!scope) anomalies.push({ code: 'missing_coverage', id: parent.id });
      const used = new Set(own.flatMap((u) => [u.source_environment, u.target_environment]));
      const applicable = mappingRulesApplying(mapping.rules, {
        interface_id: intf.id, leg_ids: [...byLeg.keys()].filter((id) => legById.has(id)),
      }, parent.environment);
      const computed = computedLifecycle(own.map((u) => u.status), rows.lifecycle_codes);
      return {
        ...parent, ...titles.get(parent.id), ...facts, ...scope,
        legacy_lifecycle: lifecycle, computed_lifecycle: computed, lifecycle_differs: lifecycle !== computed,
        contributions: scoped.contributions.filter(c => !excluded.includes(c.output_leg_id)
          && !excluded.includes(c.input_leg_id ?? '')), deliveries,
        usages: own, usages_by_leg: byLeg, mapping_rule_ids: applicable.map((rule) => rule.id),
        used_environments: ENVIRONMENTS.filter((env) => used.has(env)),
        cross_environment: anyTrue(own.map((u) => u.cross_environment)),
        outside_interface_instance_environment: anyTrue(own.map((u) => u.outside_interface_instance_environment)),
      };
    });
    const unassigned = [...byParent.values()].flat();
    for (const usage of unassigned) anomalies.push({ code: 'missing_instance', id: usage.id });
    return {
      ...intf,
      source_application_id: !legs.length ? intf.source_application_id : unique(legs.filter((leg) => leg.from_role === 'source').map((leg) => leg.source_application_id)),
      target_application_id: !legs.length ? intf.target_application_id : unique(legs.filter((leg) => leg.to_role === 'target').map((leg) => leg.target_application_id)),
      route: deliveries.length ? unique(deliveries.map((d) => d.route)) : intf.route,
      legs, contributions, deliveries, instances, unassigned, mapping, anomalies,
      usages_by_id: new Map(usages.map((usage) => [usage.id, usage])),
      withheld: links ? null : 'infrastructure' as const,
    };
  });
}
