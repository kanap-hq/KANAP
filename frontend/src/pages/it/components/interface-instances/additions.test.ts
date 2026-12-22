import { describe, expect, it } from 'vitest';
import { additions, fedByAdded, supply } from './model';
import { id, instance, usage } from './pathTestData';
import type { DiagramData, InterfaceInstanceRow } from './types';

const PROD: [string, string] = ['prod', 'prod'];
/** The source, the middleware and the destination in production, then a second deployment of each end. */
const [SOURCE, HUB, TARGET, SOURCE_2, TARGET_2, TARGET_QA] = [301, 311, 321, 351, 352, 322].map(id);
const deployments = [SOURCE, HUB, TARGET, SOURCE_2, TARGET_2].map((key) => ({ id: key, environment: 'prod', companies: [] }))
  .concat({ id: TARGET_QA, environment: 'qa', companies: [] });
const leg = (n: number, leg_type: string, source: string[], target: string[]) => ({
  id: id(n), leg_type, source, target, from_role: leg_type === 'extract' ? 'source' : 'middleware', to_role: leg_type === 'load' ? 'target' : 'middleware',
});
const EXTRACT = leg(11, 'extract', [SOURCE, SOURCE_2], [HUB]);
const LEGS = [EXTRACT, leg(12, 'transform', [HUB], [HUB]), leg(13, 'load', [HUB], [TARGET, TARGET_2, TARGET_QA])];
const data = (legs: object[] = LEGS) => ({ legs, deployments }) as unknown as DiagramData;
const row = (usages: object[], extra: object = {}) => ({ ...instance(1, null, 'prod', usages as never), ...extra }) as unknown as InterfaceInstanceRow;
const extract = usage(21, 1, 0, PROD), load = usage(23, 1, 2, PROD);
const ids = (rows: ReturnType<typeof additions>) => rows.map((o) => o.deployment.id);

describe('What an instance through a middleware can still take', () => {
  it('goes straight to the destination, whatever optional step the instance lacks', () => {
    const [first, ...others] = additions(data(), row([extract, load]), 'target');
    expect(first.bindings).toEqual([{ interface_leg_id: id(13), source_instance_id: HUB, target_instance_id: TARGET_2 }]);
    expect(ids(others)).toEqual([TARGET_QA]);
  });

  it('takes the source of a flow the instance lacks, or one more deployment of a source it has', () => {
    const [second, ...others] = additions(data(), row([extract, load]), 'source');
    expect(second.bindings).toEqual([{ interface_leg_id: id(11), source_instance_id: SOURCE_2, target_instance_id: HUB }]);
    expect(others).toEqual([]);
    const offered = additions(data(), row([load]), 'source');
    expect(ids(offered)).toEqual([SOURCE, SOURCE_2]);
    expect(offered[0].bindings).toEqual([{ interface_leg_id: id(11), source_instance_id: SOURCE, target_instance_id: HUB }]);
    expect(additions(data(), row([load], { excluded_leg_ids: [id(11)] }), 'source')).toEqual([]);
  });

  const twin = { ...extract, id: id(31) }, other = { ...load, id: id(33) };
  const deliveries = [{ output_leg_id: id(13), input_leg_ids: [id(11)], step_leg_ids: [] }];
  /** What each output reads. */
  const reads = (read: Record<string, string[]>) => row([extract, twin, load, other], { deliveries,
    branches: Object.entries(read).flatMap(([output, inputs]) => inputs.map((input) => ({ output_binding_id: output, input_binding_id: input || null, step_binding_ids: [] }))) });

  it('tells an output fed by everything from one that names its sources, or lost them', () => {
    const { options, all, open } = supply(reads({ [load.id]: [extract.id, twin.id] }), load as never, id(11));
    expect([options.map((u) => u.id), all, open]).toEqual([[extract.id, twin.id], true, false]);
    expect(supply(reads({ [load.id]: [twin.id] }), load as never, id(11))).toMatchObject({ all: false, open: false });
    expect(supply(reads({ [load.id]: [''] }), load as never, id(11))).toMatchObject({ all: false, open: true });
  });

  it('feeds with a new source the outputs that take them all, or every one when each names its own', () => {
    const added = [{ interface_leg_id: id(11), source_instance_id: SOURCE_2, target_instance_id: HUB }];
    const fed = (read: Record<string, string[]>) => fedByAdded(reads(read), added).map((s) => [s.output_binding_id, s.upstream_binding_id]);
    expect(fed({ [load.id]: [extract.id, twin.id], [other.id]: [twin.id] }))
      .toEqual([[load.id, extract.id], [load.id, twin.id], [load.id, 'new:0']]);
    expect(fed({ [load.id]: [extract.id], [other.id]: [twin.id] }))
      .toEqual([[load.id, extract.id], [load.id, 'new:0'], [other.id, twin.id], [other.id, 'new:0']]);
    expect(fed({ [load.id]: [''], [other.id]: [twin.id] })).toEqual([[load.id, 'new:0']]);
  });
});
