import { describe, expect, it } from 'vitest';
import type { InstanceUsage } from '../interface-instances/types';
import { cardLabels, directJobs, legCards, legTransfer, relayBoxes, usageTransfer, type Transfer } from './directGroups';

/** 'SAP>CRM#night@server': a transfer, its job and its place of execution. */
const read = (text: string, i: number): Transfer => {
  const [, source, target, job = '', runner = ''] = /^(\w+)>(\w+)(?:#(\w+))?(?:@(\w+))?$/.exec(text)!;
  return { id: 't' + i, source, target, job, runner };
};
/** Each job, as its boxes: the inputs, then the outputs they feed. */
const drawn = (...texts: string[]) => {
  const last = (key: string) => key.split(' ').slice(-1)[0];
  return directJobs(texts.map(read)).map(job => job.boxes.map(box =>
    box.inputs.map(last).join('+') + ' > ' + box.outputs.map(card => last(card.key)).join('+')));
};

describe('outputs of a middleware drawn together', () => {
  /** 'hub>A<SAP+HR#night': the middleware, the output, its inputs and the jobs run for it. */
  const boxes = (...texts: string[]) => relayBoxes(texts.map((text) => {
    const [, relay, id, inputs, job = ''] = /^(\w+)>(\w+)<([\w+]*)(?:#(\w+))?$/.exec(text)!;
    return { id, relay, inputs: inputs.split('+'), job, runner: '' };
  })).map(ids => ids.join('+'));
  it.each([
    ['one box for all that leaves a middleware', ['hub>A<SAP', 'hub>B<SAP', 'hub>C<SAP'], ['A+B+C']],
    ['one per middleware', ['hub>A<SAP', 'esb>B<SAP', 'hub>C<SAP'], ['A+C', 'B']],
    ['one per set of inputs', ['hub>A<SAP+HR', 'hub>B<SAP', 'hub>C<HR+SAP'], ['A+C', 'B']],
    ['one job name takes the blanks', ['hub>A<SAP#night', 'hub>B<SAP'], ['A+B']],
    ['two job names part', ['hub>A<SAP#night', 'hub>B<SAP#day', 'hub>C<SAP#night'], ['A+C', 'B']],
  ])('%s', (_, texts, expected) => expect(boxes(...texts)).toEqual(expected));
});

describe('direct transfers drawn together', () => {
  it.each([
    ['one source to three targets', ['SAP>A', 'SAP>B', 'SAP>C'], [['SAP > A+B+C']]],
    ['three sources to one target', ['SAP>A', 'HR>A', 'CRM>A'], [['SAP+HR+CRM > A']]],
    ['every source to every target', ['SAP>A', 'SAP>B', 'HR>A', 'HR>B'], [['SAP+HR > A+B']]],
    ['a missing pair, never suggested', ['SAP>A', 'SAP>B', 'HR>B'], [['SAP > A', 'SAP+HR > B']]],
    ['unrelated transfers', ['SAP>A', 'HR>B'], [['SAP > A'], ['HR > B']]],
    ['transfers linked by a later one', ['SAP>A', 'HR>B', 'SAP>B'], [['SAP > A', 'HR+SAP > B']]],
    ['one name takes the blanks', ['SAP>A#night', 'SAP>B', 'SAP>C#night'], [['SAP > A+B+C']]],
    ['two names and a blank', ['SAP>A#night', 'SAP>B#day', 'SAP>C', 'SAP>D'], [['SAP > A'], ['SAP > B'], ['SAP > C+D']]],
    ['one name in two places', ['SAP>A#night@one', 'SAP>B#night@two', 'SAP>C#night'], [['SAP > A'], ['SAP > B'], ['SAP > C']]],
    ['one place takes the blanks', ['SAP>A#night@one', 'SAP>B#night'], [['SAP > A+B']]],
    ['a name met in an unrelated cluster', ['SAP>A#night', 'HR>B#night'], [['SAP > A'], ['HR > B']]],
  ])('%s', (_, texts, expected) => expect(drawn(...texts)).toEqual(expected));

  it('gives each job its own cards and keeps every transfer behind a merged one', () => {
    const jobs = directJobs(['SAP>A#night', 'SAP>B#day', 'HR>B#day'].map(read));
    expect(jobs[0].inputs[0].key).not.toBe(jobs[1].inputs[0].key);
    expect(jobs[1].inputs.map(card => card.ids)).toEqual([['t1'], ['t2']]);
    expect(jobs[1].boxes[0].outputs.map(card => card.ids)).toEqual([['t1', 't2']]);
  });

  it('keeps one card per application whatever the flow labels, and gathers the legs the header names', () => {
    const leg = (id: string, source: string, flow_label: string | null) => ({ id, source_application_id: source, target_application_id: 'crm', flow_label });
    const legs = [leg('a', 'sap', null), leg('b', 'hr', 'Results'), leg('c', 'sap', ' Orders '), leg('d', 'sap', 'Orders')];
    const [job, ...others] = directJobs(legs.map(legTransfer));
    expect(others).toEqual([]);
    expect(job.inputs.map(card => card.ids)).toEqual([['a', 'c', 'd'], ['b']]);
    expect(job.boxes.map(box => box.outputs.map(card => card.ids))).toEqual([[['a', 'b', 'c', 'd']]]);
    expect(cardLabels(legs.map(l => l.flow_label))).toBe('');
    expect(cardLabels(legs.slice(1).map(l => l.flow_label))).toBe('Results, Orders');
    expect(legCards({ source_application_id: null })).toEqual(legCards({}));
  });

  it('reads the job and the place of a usage, and never consolidates a shared configuration', () => {
    const usage = (id: string, extra: object = {}) => usageTransfer({
      id, shared_config_id: null, source_deployment: { id: 'sap' }, target_deployment: { id: 'crm ' + id },
      effective_job_name: null, job_runner_instance_id: null, job_runner_asset_id: null, ...extra,
    } as unknown as InstanceUsage);
    expect(usage('a', { effective_job_name: ' Night ', job_runner_asset_id: 'host' })).toMatchObject({ job: 'Night', runner: 'host' });
    const jobs = directJobs([usage('a'), usage('b', { shared_config_id: 'config' }), usage('c')]);
    expect(jobs.map(job => job.ids)).toEqual([['a', 'c'], ['b']]);
  });
});
