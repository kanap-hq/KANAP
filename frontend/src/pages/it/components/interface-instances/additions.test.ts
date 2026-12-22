import { describe, expect, it } from 'vitest';
import { additions, sameSources } from './model';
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

  it('takes the source of a flow the instance lacks, not a second deployment that no output would read', () => {
    expect(additions(data(), row([extract, load]), 'source')).toEqual([]);
    const offered = additions(data(), row([load]), 'source');
    expect(ids(offered)).toEqual([SOURCE, SOURCE_2]);
    expect(offered[0].bindings).toEqual([{ interface_leg_id: id(11), source_instance_id: SOURCE, target_instance_id: HUB }]);
    expect(additions(data(), row([load], { excluded_leg_ids: [id(11)] }), 'source')).toEqual([]);
  });

  it('reads what the first destination of the flow reads, only where there is a choice', () => {
    const twin = { ...extract, id: id(31) };
    const branches = [{ output_binding_id: load.id, input_binding_id: twin.id, step_binding_ids: [null] }];
    const { bindings } = additions(data(), row([extract, twin, load]), 'target')[0];
    expect(sameSources(row([extract, twin, load], { branches }), bindings)).toEqual([{ output_binding_id: 'new:0', upstream_binding_id: twin.id }]);
    expect(sameSources(row([twin, load], { branches }), bindings)).toEqual([]);
  });
});
