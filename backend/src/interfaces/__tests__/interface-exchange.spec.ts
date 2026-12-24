import * as assert from 'node:assert/strict';
import { assembleInterfaceExchanges, computedLifecycle, type ExchangeRows } from '../interface-exchange';
import { deployedPairs, type BusinessPair } from '../interface-business';
import { interfaceLegRoles, type EffectiveBinding, type EffectiveLeg } from '../interface-usage-read';

const catalog = new Set(['active', 'proposed', 'deprecated', 'retired', 'pilot']);
const decisions: Array<[Array<string | null>, string | null]> = [
  [['active', 'retired', 'proposed'], 'active'], [['proposed', 'retired', 'active'], 'active'],
  [['proposed', 'active', 'proposed'], 'active'], [['active'], 'active'], [['retired', 'retired'], 'retired'],
  [['proposed', 'retired'], 'proposed'], [['deprecated', 'proposed'], 'deprecated'], [[], null],
  [['pilot', 'pilot'], 'pilot'], [['pilot', 'proposed'], null], [['pilot', 'active'], 'active'],
  [[null], null], [[null, 'active'], 'active'],
  [['enabled'], 'active'], [[' PaUsEd '], 'active'], [['  '], null], [['obsolete', 'obsolete'], null],
  [['retired', null], null], [['proposed', 'deprecated', 'retired'], 'deprecated'],
];
for (const [states, expected] of decisions) {
  assert.equal(computedLifecycle(states, catalog), expected, JSON.stringify(states));
  assert.equal(computedLifecycle([...states].reverse(), catalog), expected);
}

const dates = { created_at: new Date(0), updated_at: new Date(0) };
const intf = { id: 'flow', tenant_id: 'tenant', lifecycle: 'retired', route: 'via_middleware',
  source_application_id: 'origin', target_application_id: 'destination', middleware_application_ids: ['hub'] };
function leg(id: string, leg_type: 'extract' | 'load'): EffectiveLeg {
  const [from_role, to_role] = interfaceLegRoles[leg_type];
  return { ...dates, id, tenant_id: intf.tenant_id, interface_id: intf.id, leg_type, from_role, to_role,
    order_index: leg_type === 'extract' ? 1 : 2, provenance: 'private', shared_leg_id: null, shared_leg_name: null,
    business_application_id: null, middleware_application_id: null, job_name: 'Default', trigger_type: 'schedule',
    integration_pattern: 'batch', data_format: 'csv' };
}
const input = leg('in', 'extract'), output = leg('out', 'load');
const parent = { id: 'prod', environment: 'prod', interface_id: intf.id, name: null, lifecycle: 'proposed' };
function usage(id: string, step: EffectiveLeg, target: string, status = 'proposed'): EffectiveBinding {
  const extraction = step === input;
  return { ...dates, id, interface_id: intf.id, interface_instance_id: parent.id, interface_leg_id: step.id,
    interface_instance_name: null, interface_instance_lifecycle: parent.lifecycle, interface_lifecycle: intf.lifecycle,
    leg_type: step.leg_type, from_role: step.from_role, to_role: step.to_role, order_index: step.order_index,
    leg_shared_leg_id: null, shared_leg_name: null, shared_config_id: null, shared_leg_id: null,
    provenance: 'private', configuration_key: `private:${id}`, status, environment: 'prod',
    source_instance_id: extraction ? 'origin-1' : 'hub-1', target_instance_id: target,
    source_application_id: extraction ? 'origin' : 'hub', target_application_id: extraction ? 'hub' : 'destination',
    source_application_name: null, target_application_name: null, source_deployment: null, target_deployment: null,
    source_environment: 'prod', target_environment: 'prod', cross_environment: false, outside_interface_instance_environment: false,
    integration_tool_application_id: null, integration_tool_application_name: null, monitoring_url: null, authentication_mode: null,
    produced_format: null, result_name: null, job_runner_instance_id: null, job_runner_asset_id: null,
    trigger_details: null, env_notes: null, env_job_name: null, source_endpoint: null, target_endpoint: null,
    out_of_rule: false, out_of_rule_sides: [], anomalies: [] };
}
const rows: ExchangeRows = {
  interfaces: [intf], instances: [parent], legs: [input, output], bindings: [], links: [],
  companies: new Map([[parent.id, { restriction: [], effective_company_ids: [], provisional: false, out_of_rule: false }]]),
  mapping_sets: [], groups: [], rules: [], lifecycle_codes: catalog, company_names: new Map(),
};
const extraction = usage('a', input, 'hub-1', 'active');
const loads = [1, 2, 3, 4].map((n) => usage('l' + n, output, 'destination-' + n, n === 1 ? 'active' : 'proposed'));

const second = { ...parent, id: 'other' };
const common = { ...extraction, shared_config_id: 'config', configuration_key: 'shared:config', provenance: 'shared' } as const;
const link = { id: 'link', connection_id: 'network', shared_config_id: 'config', interface_binding_id: null, notes: null };
const shared: ExchangeRows = {
  ...rows, instances: [parent, second], links: [link], companies: new Map([...rows.companies, [second.id, rows.companies.get(parent.id)!]]),
  bindings: [common, loads[0], { ...common, id: 'b', interface_instance_id: second.id }, { ...loads[1], interface_instance_id: second.id }],
};
const [reused] = assembleInterfaceExchanges(shared);
assert.deepEqual(assembleInterfaceExchanges({ ...shared, instances: [second, parent], bindings: [...shared.bindings].reverse() }), [reused]);
assert.equal(reused.usages_by_id.size, 4);
assert.equal(new Set([...reused.usages_by_id.values()].map((u) => u.configuration_key)).size, 3);
assert.equal(reused.usages_by_id.get('a')!.links, reused.usages_by_id.get('b')!.links);
assert.deepEqual(reused.usages_by_id.get('a')!.links, [link]);
assert.equal(reused.contributions.length, 1);

// C02 and C09 cannot be inserted under the historical unique constraint.
for (const bindings of [[extraction, ...loads], [extraction, usage('b', input, 'hub-1', 'active'), ...loads.slice(0, 2)]]) {
  const [flow] = assembleInterfaceExchanges({ ...rows, bindings });
  const reversed = assembleInterfaceExchanges({ ...rows, bindings: [...bindings].reverse(), legs: [output, input] });
  assert.deepEqual(reversed, [flow]);
  assert.equal(flow.contributions.length, 1);
  assert.equal(flow.usages_by_id.size, bindings.length);
  const [instance] = flow.instances;
  assert.equal(instance.computed_lifecycle, 'active');
  assert.equal(new Set(instance.usages.map((u) => u.configuration_key)).size, bindings.length);
  for (const step of [input, output]) {
    const ids = bindings.filter((b) => b.interface_leg_id === step.id).map((b) => b.id);
    assert.deepEqual(instance.usages_by_leg.get(step.id)?.map((u) => u.id), ids);
  }
  assert.deepEqual(flow.anomalies, []);
  assert.equal(instance.continuity, 'continuous');
  assert.equal(instance.branches.length, 4);
  const inputs = bindings.length === 4 ? ['a', 'b'] : ['a'];
  assert.deepEqual([...new Set(instance.branches.map((b) => b.input_binding_id))], inputs, 'every deployment of an input feeds every output');
  assert.deepEqual(instance.signals, []);
}

const [ambiguous] = assembleInterfaceExchanges({ ...rows, legs: [...rows.legs, leg('other', 'extract')] });
assert.deepEqual(ambiguous.contributions, [{ input_leg_id: null, output_leg_id: 'out', evidence: 'unknown' }]);
const [foreign] = assembleInterfaceExchanges({ ...rows, legs: [input], bindings: [extraction, loads[0]] });
assert.deepEqual(foreign.instances[0].refusals, [{ code: 'INTERFACE_PATH_FOREIGN_LEG', binding_id: 'l1' }]);
assert.deepEqual(foreign.anomalies, [{ code: 'missing_leg', id: 'l1' }]);
assert.equal(foreign.instances[0].continuity, 'incomplete');
const [titles] = assembleInterfaceExchanges({
  ...rows, instances: [parent, { ...parent, id: 'named', name: 'Flux 1' }],
  bindings: [{ ...extraction, env_job_name: '/private/path', source_endpoint: 'private' }],
});
assert.equal(titles.instances.find((p) => p.id === parent.id)!.flow_number, 2);
const [broken] = assembleInterfaceExchanges({ ...rows, bindings: [
  { ...extraction, shared_config_id: 'lost', anomalies: ['missing_shared_config'], configuration_key: 'shared:lost', provenance: 'shared', status: null },
  { ...loads[0], interface_instance_id: 'unknown' },
] });
assert.deepEqual(broken.anomalies, [{ code: 'missing_shared_config', id: 'a' }, { code: 'missing_instance', id: 'l1' }]);
assert.equal(broken.instances[0].computed_lifecycle, null);
assert.equal(broken.instances[0].usages[0].effective_job_name, null);
assert.equal(broken.unassigned[0].id, 'l1');

// Four extractions of the same application can have independent results. Their identical
// deployment pair and the order of the rows are not evidence of any additional contribution.
const four = [0, 1, 2, 3];
const inputs = four.map((i) => ({ ...input, id: 'in' + i, source_application_id: 'origin', flow_label: 'Result ' + i }));
const outputs = four.map((i) => ({ ...output, id: 'out' + i, target_application_id: 'target' + i, sources_confirmed: true }));
const declarations = four.map((i) => ({
  interface_id: intf.id, input_leg_id: inputs[i].id, output_leg_id: outputs[i].id, historical: false,
}));
for (const independent of [false, true]) {
  const cases: ExchangeRows = {
    ...rows, instances: [], bindings: [], legs: [...(independent ? inputs : [inputs[0]]), ...outputs],
    declarations: declarations.map((pair) => independent ? pair : { ...pair, input_leg_id: inputs[0].id }),
  };
  const [delivery] = assembleInterfaceExchanges(cases);
  assert.deepEqual(delivery.deliveries.map((d) => d.input_leg_ids), four.map((i) => [inputs[independent ? i : 0].id]));
  assert.equal(delivery.contributions.length, 4);
  assert.deepEqual(assembleInterfaceExchanges({ ...cases, legs: [...cases.legs].reverse(), declarations: [...cases.declarations!].reverse() }), [delivery]);
}
const [unknown] = assembleInterfaceExchanges({ ...rows, legs: [inputs[0], outputs[0]], bindings: [] });
assert.ok(!('sources_confirmed' in unknown.deliveries[0]));
assert.deepEqual(unknown.deliveries[0].input_leg_ids, []);
assert.equal(unknown.contributions[0].evidence, 'unknown');

// The map draws what is deployed: a flow deployed nowhere never, one whose other end is still to complete when nothing
// else shows its deployed end.
const pair = (input_leg_id: string, output_leg_id: string): BusinessPair => ({ input_leg_id, output_leg_id, route: 'via_middleware',
  source_application_id: 'app ' + input_leg_id, target_application_id: 'app ' + output_leg_id });
const drawn = (pairs: BusinessPair[], ...used: string[]) => {
  const { pairs: kept, legs } = deployedPairs(pairs, used.map((interface_leg_id) => ({ interface_leg_id })));
  return [kept.map((p) => `${p.input_leg_id}>${p.output_leg_id}`), [...legs].sort()];
};
const fan = [pair('in', 'one'), pair('in', 'two')];
assert.deepEqual(drawn(fan), [[], []]);
assert.deepEqual(drawn(fan, 'in', 'one'), [['in>one'], ['in', 'one']]);
assert.deepEqual(drawn(fan, 'in'), [['in>one', 'in>two'], ['in', 'one', 'two']]);
assert.deepEqual(drawn(fan, 'one'), [['in>one'], ['in', 'one']]);
assert.deepEqual(drawn([pair('direct', 'direct'), pair('other', 'other')], 'direct'), [['direct>direct'], ['direct']]);
console.log('Interface exchanges: lifecycle, repeated steps, declared sources and incomplete reads OK');
