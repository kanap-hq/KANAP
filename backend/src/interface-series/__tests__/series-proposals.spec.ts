import * as assert from 'node:assert/strict';
import { indistinctEnvironments, seriesInstance, seriesProposals, type SeriesModel, type SeriesSide } from '../series-proposals';

// The rule of the series window (`frontend/src/pages/it/components/interface-series/seriesDraft.ts`), case by case as its own
// test (`seriesDraft.test.ts`): the server's copy must make the same proposals and the same command rows.

// Real UUIDs (version 4 form), as the server reads them.
const id = (n: number) => `0b8e6d1c-2f3a-4c5b-9d6e-${String(n).padStart(12, '0')}`;
const APP = { source: id(1), target: id(2), eai: id(3), row: id(4) };
const deployment = (n: number, application: string, environment = 'prod') => ({ id: id(n), application_id: application, environment, name: null, companies: [] });
const DEP = { source: deployment(11, APP.source), eai: deployment(12, APP.eai), target: deployment(13, APP.target), row: deployment(14, APP.row) };
const usage = (n: number, leg: string, source: typeof DEP.source, target: typeof DEP.source, sharedConfig: string | null = null) => ({
  id: id(n), interface_instance_id: id(40), interface_leg_id: id(30), environment: 'prod', status: 'active', shared_config_id: sharedConfig,
  shared_leg_name: null, leg_type: leg, source_application_name: null, target_application_name: null, source_environment: 'prod', target_environment: 'prod',
  source_deployment: source, target_deployment: target, cross_environment: false, outside_interface_instance_environment: false,
});
function model(route: 'direct' | 'via_middleware', usages: ReturnType<typeof usage>[], extra: object = {}): SeriesModel {
  return {
    id: id(9), source_application_id: APP.source, target_application_id: APP.target, integration_route_type: route,
    middleware_application_ids: route === 'direct' ? [] : [APP.eai], legs: [],
    instances: [{ id: id(40), name: 'Nord', environment: 'prod', usages }],
    ...extra,
  } as unknown as SeriesModel;
}
/** The row the window sends for one new interface toward `APP.row`, every proposal with `DEP.row` chosen. */
function command(read: SeriesModel, side: SeriesSide, share: boolean) {
  const { proposals } = seriesProposals(read, side);
  return {
    source_application_id: side === 'targets' ? APP.source : APP.row, target_application_id: side === 'targets' ? APP.row : APP.target, name: 'Row',
    instances: proposals.map((proposal) => seriesInstance(read, side, share, proposal, DEP.row.id)),
  };
}
const ends = (leg: string, source: { id: string }, target: { id: string }) => ({ leg_type: leg, source_instance_id: source.id, target_instance_id: target.id });

const extract = usage(21, 'extract', DEP.source, DEP.eai);
const load = usage(22, 'load', DEP.eai, DEP.target);
const cases: Array<[string, () => void]> = [
  ['keeps the model leg by its two deployments without sharing, toward targets and from sources', () => {
    const read = model('via_middleware', [extract, load]);
    assert.deepEqual(command(read, 'targets', false), {
      source_application_id: APP.source, target_application_id: APP.row, name: 'Row',
      instances: [{ environment: 'prod', name: 'Nord', bindings: [ends('extract', DEP.source, DEP.eai), ends('load', DEP.eai, DEP.row)] }],
    });
    assert.deepEqual(command(read, 'sources', false), {
      source_application_id: APP.row, target_application_id: APP.target, name: 'Row',
      instances: [{ environment: 'prod', name: 'Nord', bindings: [ends('load', DEP.eai, DEP.target), ends('extract', DEP.row, DEP.eai)] }],
    });
  }],
  ['joins the kept deployment to the chosen one on a direct route', () => {
    const read = model('direct', [usage(23, 'direct', DEP.source, DEP.target)]);
    assert.deepEqual(command(read, 'targets', false).instances, [{ environment: 'prod', name: 'Nord', bindings: [ends('direct', DEP.source, DEP.row)] }]);
    assert.deepEqual(command(read, 'sources', false).instances, [{ environment: 'prod', name: 'Nord', bindings: [ends('direct', DEP.row, DEP.target)] }]);
  }],
  ['names the model binding when shared, but sends a binding left private on a leg already shared by its deployments', () => {
    assert.deepEqual(command(model('via_middleware', [extract, load]), 'targets', true).instances[0].bindings[0], { leg_type: 'extract', model_binding_id: id(21) });
    const legs = [{ id: id(30), leg_type: 'extract', provenance: 'shared' }];
    assert.deepEqual(command(model('via_middleware', [extract, load], { legs }), 'targets', true).instances[0].bindings[0], ends('extract', DEP.source, DEP.eai));
    const configured = usage(24, 'extract', DEP.source, DEP.eai, id(50));
    assert.deepEqual(command(model('via_middleware', [configured, load], { legs }), 'targets', true).instances[0].bindings[0], { leg_type: 'extract', model_binding_id: id(24) });
  }],
  ['takes the relay from the kept binding with one middleware only', () => {
    assert.deepEqual(seriesProposals(model('via_middleware', [extract]), 'targets').proposals.map((proposal) => proposal.relay), [DEP.eai.id]);
    const two = model('via_middleware', [extract], { middleware_application_ids: [APP.eai, id(5)] });
    const offered = seriesProposals(two, 'targets');
    assert.deepEqual([offered.proposals.length, offered.unproposed.map((one) => one.id)], [0, [id(40)]]);
  }],
  ['distinguishes unnamed proposals by id before one of them is left out', () => {
    const read = model('via_middleware', [extract, load]);
    const base = { ...read.instances[0], name: null };
    read.instances = [{ ...base, id: id(41) }, { ...base, id: id(42) }];
    const { proposals } = seriesProposals(read, 'targets');
    assert.deepEqual(proposals.map((one) => one.instance.id), [id(41), id(42)]);
    assert.deepEqual(indistinctEnvironments(proposals.map((one) => one.instance)), ['prod']);
    assert.deepEqual(indistinctEnvironments(proposals.slice(1).map((one) => one.instance)), []);
  }],
  ['finds two instances of one environment with the same name or none', () => {
    const base = model('direct', [usage(23, 'direct', DEP.source, DEP.target)]).instances[0];
    const instances = [{ ...base, id: id(41), name: null }, { ...base, id: id(42), name: ' ' }, { ...base, id: id(43), name: 'Sud' }];
    assert.deepEqual(indistinctEnvironments(instances), ['prod']);
    assert.deepEqual(indistinctEnvironments(instances.slice(1)), []);
  }],
];

for (const [name, run] of cases) {
  run();
  console.log(`ok - ${name}`);
}
console.log('series-proposals.spec: ok');
