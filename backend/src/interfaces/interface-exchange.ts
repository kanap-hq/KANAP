import { normalizeBindingLifecycle } from '../interface-bindings/interface-bindings.service';
import type { InterfaceInstanceCompanies } from '../interface-bindings/interface-instance-companies';
import { checkInterfacePath, type PathInterface } from '../interface-bindings/interface-path-rule';
import type { StoredConnectionLink } from '../interface-connection-links/connection-link-usages';
import { describeDeliveries, type Declaration, type DeliveryStep, type LocalLeg } from './interface-deliveries';
import type { InterfaceInstance } from './interface-instance.entity';
import type { InterfaceMappingGroup } from './interface-mapping-group.entity';
import type { InterfaceMappingRule } from './interface-mapping-rule.entity';
import type { InterfaceMappingSet } from './interface-mapping-set.entity';
import { mappingRulesApplying } from './interface-mapping-scope';
import { anyTrue, continuity, type EffectiveBinding, type EffectiveLeg } from './interface-usage-read';
import { ENVIRONMENTS } from './services/interfaces-base.service';

type Parent = Pick<InterfaceInstance, 'id' | 'interface_id' | 'environment' | 'name' | 'lifecycle'>;
export type ExchangeHeader = PathInterface & { tenant_id: string; lifecycle: string };

/** One authorized tenant. Bindings have already been resolved against their technical owner. */
export type ExchangeRows = {
  interfaces: ExchangeHeader[];
  legs: LocalLeg[];
  declarations?: Declaration[];
  steps?: DeliveryStep[];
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

function groupBy<T>(rows: readonly T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  return groups;
}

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

// An absent value must never reach the historical creation default of "active".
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

function pathFacts(intf: ExchangeHeader, legs: EffectiveLeg[], environment: string, usages: EffectiveBinding[]) {
  // The legacy checker chooses one step per type. Do not let it pick an arbitrary occurrence.
  if (new Set(usages.map((u) => u.leg_type)).size !== usages.length) {
    return { continuity: 'incomplete' as const, signals: null, legacy_signals: null, refusals: null };
  }
  const state = continuity(usages);
  // A local relay needs no transfer. Keep the optional definition in the exchange, even when unused here.
  const joined = state === 'continuous' && usages.length === 2 && legs.length === 3
    && legs.some((leg) => leg.leg_type === 'transform')
    && usages[0].leg_type === 'extract' && usages[1].leg_type === 'load';
  const { signals: legacy_signals, refusals } = checkInterfacePath({
    intf, environment, legs,
    bindings: usages.map((u) => ({
      id: u.id, interface_leg_id: u.interface_leg_id,
      source: { id: u.source_instance_id, application_id: u.source_application_id, environment: u.source_environment },
      target: { id: u.target_instance_id, application_id: u.target_application_id, environment: u.target_environment },
    })),
  });
  const signals = joined ? legacy_signals.filter((signal) => signal.code !== 'INTERFACE_PATH_INCOMPLETE') : legacy_signals;
  return { continuity: state, signals, legacy_signals, refusals };
}

/** Keep all occurrences, including a historical orphan. Never infer its parent from an environment. */
export function assembleInterfaceExchanges(rows: ExchangeRows) {
  const definitions = groupBy(rows.legs, ofInterface);
  const declarations = groupBy(rows.declarations ?? [], ofInterface);
  const steps = groupBy(rows.steps ?? [], ofInterface);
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
    const { contributions, deliveries, singlePath } = describeDeliveries(intf, local,
      declarations.get(intf.id) ?? [], steps.get(intf.id) ?? [], bindings.get(intf.id) ?? []);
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
      rules: (rules.get(intf.id) ?? []).sort(byOrder),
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
      // Configurations have a NOT NULL status. A null *effective* value means the owner was not found.
      const missingOwner = binding.shared_config_id !== null && binding.status === null;
      if (missingOwner) issues.add('missing_shared_config');
      else if (!status) issues.add('missing_status');
      else if (!rows.lifecycle_codes.has(status)) issues.add('unknown_status');
      for (const code of issues) anomalies.push({ code, id: binding.id });
      return {
        ...binding, anomalies: [...issues], effective_status: status,
        effective_job_name: missingOwner ? null : binding.env_job_name ?? leg?.job_name ?? null,
        data_format: leg?.data_format ?? null, format_origin: leg?.provenance ?? null,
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
      // The old checker can only describe one path. Do not select one branch of a graph.
      const facts = singlePath
        ? pathFacts(intf, legs, parent.environment, own)
        : { continuity: null, signals: null, legacy_signals: null, refusals: null };
      if (facts.continuity && !facts.signals) anomalies.push({ code: 'ambiguous_steps', id: parent.id });
      const scope = rows.companies.get(parent.id);
      if (!scope) anomalies.push({ code: 'missing_coverage', id: parent.id });
      const used = new Set(own.flatMap((u) => [u.source_environment, u.target_environment]));
      const applicable = mappingRulesApplying(mapping.rules, {
        interface_id: intf.id, leg_ids: [...byLeg.keys()].filter((id) => legById.has(id)),
      }, parent.environment);
      return {
        ...parent, ...titles.get(parent.id), ...facts, ...scope,
        legacy_lifecycle: lifecycle, computed_lifecycle: computedLifecycle(own.map((u) => u.status), rows.lifecycle_codes),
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
