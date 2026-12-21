import { describe, expect, it } from 'vitest';
import type { InterfaceInstancesRead } from '../interface-instances/types';
import { indistinctEnvironments, seriesCommand, seriesProposals, type RowDraft, type SeriesSide } from './seriesDraft';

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
function model(route: 'direct' | 'via_middleware', usages: ReturnType<typeof usage>[], extra: object = {}) {
  return {
    id: id(9), source_application_id: APP.source, target_application_id: APP.target, integration_route_type: route,
    middleware_application_ids: route === 'direct' ? [] : [APP.eai], legs: [],
    instances: [{ id: id(40), name: 'Nord', environment: 'prod', lifecycle: 'active', usages, covered_legs: 0, total_legs: 0, continuity: 'continuous', restriction: [], effective_companies: [] }],
    ...extra,
  } as unknown as InterfaceInstancesRead;
}
const row = (target: string | null = 'new'): RowDraft => ({
  applicationId: APP.row, target, name: 'Row', code: '', instances: [{ modelInstanceId: id(40), deploymentId: DEP.row.id, showAll: false }],
});
function command(read: InterfaceInstancesRead, side: SeriesSide, share: boolean) {
  const { proposals } = seriesProposals(read, side);
  return seriesCommand(read, side, share, [row()], new Map(proposals.map((proposal) => [proposal.instance.id, proposal]))).rows[0];
}
const ends = (leg: string, source: { id: string }, target: { id: string }) => ({ leg_type: leg, source_instance_id: source.id, target_instance_id: target.id });

describe('seriesCommand', () => {
  const extract = usage(21, 'extract', DEP.source, DEP.eai);
  const load = usage(22, 'load', DEP.eai, DEP.target);

  it('keeps the model leg by its two deployments without sharing, toward targets and from sources', () => {
    const read = model('via_middleware', [extract, load]);
    expect(command(read, 'targets', false)).toEqual({
      source_application_id: APP.source, target_application_id: APP.row, name: 'Row',
      instances: [{ environment: 'prod', name: 'Nord', bindings: [ends('extract', DEP.source, DEP.eai), ends('load', DEP.eai, DEP.row)] }],
    });
    expect(command(read, 'sources', false)).toEqual({
      source_application_id: APP.row, target_application_id: APP.target, name: 'Row',
      instances: [{ environment: 'prod', name: 'Nord', bindings: [ends('load', DEP.eai, DEP.target), ends('extract', DEP.row, DEP.eai)] }],
    });
  });

  it('joins the kept deployment to the chosen one on a direct route', () => {
    const read = model('direct', [usage(23, 'direct', DEP.source, DEP.target)]);
    expect(command(read, 'targets', false).instances).toEqual([{ environment: 'prod', name: 'Nord', bindings: [ends('direct', DEP.source, DEP.row)] }]);
    expect(command(read, 'sources', false).instances).toEqual([{ environment: 'prod', name: 'Nord', bindings: [ends('direct', DEP.row, DEP.target)] }]);
  });

  it('names the model binding when shared, but sends a binding left private on a leg already shared by its deployments', () => {
    expect(command(model('via_middleware', [extract, load]), 'targets', true).instances?.[0].bindings[0]).toEqual({ leg_type: 'extract', model_binding_id: id(21) });
    const legs = [{ id: id(30), leg_type: 'extract', provenance: 'shared' }];
    expect(command(model('via_middleware', [extract, load], { legs }), 'targets', true).instances?.[0].bindings[0]).toEqual(ends('extract', DEP.source, DEP.eai));
    const configured = usage(24, 'extract', DEP.source, DEP.eai, id(50));
    expect(command(model('via_middleware', [configured, load], { legs }), 'targets', true).instances?.[0].bindings[0]).toEqual({ leg_type: 'extract', model_binding_id: id(24) });
  });

  it('takes the relay from the kept binding with one middleware only', () => {
    expect(seriesProposals(model('via_middleware', [extract]), 'targets').proposals.map((proposal) => proposal.relay)).toEqual([DEP.eai.id]);
    const two = model('via_middleware', [extract], { middleware_application_ids: [APP.eai, id(5)] });
    expect(seriesProposals(two, 'targets')).toMatchObject({ proposals: [], unproposed: [{ id: id(40) }] });
  });
});

describe('indistinctEnvironments', () => {
  it('finds two instances of one environment with the same name or none', () => {
    const read = model('direct', [usage(23, 'direct', DEP.source, DEP.target)]);
    const base = read.instances[0];
    const proposals = new Map([
      [id(41), { instance: { ...base, id: id(41), name: null }, kept: base.usages[0], relay: null }],
      [id(42), { instance: { ...base, id: id(42), name: ' ' }, kept: base.usages[0], relay: null }],
      [id(43), { instance: { ...base, id: id(43), name: 'Sud' }, kept: base.usages[0], relay: null }],
    ]);
    const drafts = [41, 42, 43].map((n) => ({ modelInstanceId: id(n), deploymentId: null, showAll: false }));
    expect(indistinctEnvironments(drafts, proposals)).toEqual(['prod']);
    expect(indistinctEnvironments(drafts.slice(1), proposals)).toEqual([]);
  });
});

it('does not propose a first occurrence or a locally excluded leg', () => {
  const direct = usage(21, 'direct', DEP.source, DEP.target);
  const repeated = model('direct', [direct, { ...direct, id: id(22) }]);
  const excluded = model('direct', [direct]);
  excluded.instances[0].excluded_leg_ids = [direct.interface_leg_id];
  const ambiguous = model('direct', [direct], { legs: [{ leg_type: 'direct' }, { leg_type: 'direct' }] });
  for (const read of [repeated, excluded, ambiguous]) {
    expect(seriesProposals(read, 'targets')).toEqual({ proposals: [], unproposed: read.instances });
  }
});
