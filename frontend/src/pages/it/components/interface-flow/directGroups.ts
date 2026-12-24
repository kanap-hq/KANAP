import { jobKey, jobsIn } from '../interface-instances/model';
import type { DiagramData, InstanceUsage } from '../interface-instances/types';

/**
 * Each direct transfer is stored alone, on its own leg and binding. On screen, the transfers that have a
 * job in common share their cards and one box, as the exchanges of a middleware do. Nothing here is written.
 */
export type Transfer = {
  id: string;
  /** The input and the output card of the transfer. */
  source: string; target: string;
  /** Its jobs, by name and place. */
  jobs: string[];
};
export type Card = { key: string; ids: string[] };
/** The outputs one job feeds from exactly the same inputs: a box never suggests a transfer that does not exist. */
export type Box = { key: string; ids: string[]; inputs: string[]; outputs: Card[] };
export type DirectJob = { key: string; ids: string[]; inputs: Card[]; boxes: Box[] };

type LegEnds = {
  source_application_id?: string | null; target_application_id?: string | null;
  source_name?: string; target_name?: string;
};

/** One card per application, whatever the labels. A leg without one is the only one of a simple interface: the header names its two ends. */
export const legCards = (leg: LegEnds) => ({
  source: leg.source_application_id ?? leg.source_name ?? '',
  target: leg.target_application_id ?? leg.target_name ?? '',
});

/** A transfer of the flow: jobs belong to the instances. */
export const legTransfer = (leg: LegEnds & { id: string }): Transfer => ({ id: leg.id, ...legCards(leg), jobs: [] });

/** A transfer of an instance. */
export const usageTransfer = (data: DiagramData, usage: InstanceUsage): Transfer => ({
  id: usage.id,
  source: usage.source_deployment?.id || usage.id,
  target: usage.target_deployment?.id || usage.id,
  jobs: jobsIn(data, usage).map(jobKey),
});

/** The labels of the transfers that share a card, when each has one: a single label would seem to speak for the others. */
export const cardLabels = (labels: Array<string | null | undefined>) => {
  const given = labels.map(l => l?.trim() ?? '');
  return given.includes('') ? '' : [...new Set(given)].join(', ');
};

/** Groups in the order of their first item. */
function by<T>(items: T[], keyOf: (item: T, index: number) => string | number): T[][] {
  const groups = new Map<string | number, T[]>();
  items.forEach((item, i) => {
    const key = keyOf(item, i);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  });
  return [...groups.values()];
}

/** The transfers connected by a shared input or output card. */
function clusters(transfers: Transfer[]) {
  const cluster = transfers.map((_, i) => i);
  transfers.forEach((a, i) => transfers.slice(0, i).forEach((b, j) => {
    if (a.source !== b.source && a.target !== b.target) return;
    const [kept, joined] = [cluster[i], cluster[j]].sort((x, y) => x - y);
    cluster.forEach((key, k) => { if (key === joined) cluster[k] = kept; });
  }));
  return by(transfers, (_, i) => cluster[i]);
}

/** The rows that have a job in common, step by step. One such group takes the rows without a job with it; several part, and those stay together. */
export function splitJobs<T extends Pick<Transfer, 'jobs'>>(rows: T[]): T[][] {
  const group = rows.map((_, i) => i);
  rows.forEach((a, i) => rows.slice(0, i).forEach((b, j) => {
    if (!a.jobs.some((job) => b.jobs.includes(job))) return;
    const [kept, joined] = [group[i], group[j]].sort((x, y) => x - y);
    group.forEach((key, k) => { if (key === joined) group[k] = kept; });
  }));
  const several = new Set(rows.flatMap((row, i) => (row.jobs.length ? [group[i]] : []))).size > 1;
  return several ? by(rows, (row, i) => (row.jobs.length ? group[i] : 'none')) : [rows];
}

/** An output, the middleware it leaves, the inputs that feed it there and the jobs the middleware runs for it. */
export type Relayed = Pick<Transfer, 'id' | 'jobs'> & { relay: string; inputs: string[] };
/** One box per middleware, on the same rules: several jobs part, and a box never suggests an exchange that does not exist. */
export const relayBoxes = (outputs: Relayed[]): string[][] => by(outputs, o => o.relay).flatMap(splitJobs)
  .flatMap(rows => by(rows, o => [...o.inputs].sort().join('\n'))).map(rows => rows.map(o => o.id));

export function directJobs(transfers: Transfer[]): DirectJob[] {
  return clusters(transfers).flatMap(splitJobs).map(job => {
    // Two jobs that read the same source each draw their own card.
    const key = 'job ' + job[0].id;
    const card = (side: 'source' | 'target') => (items: Transfer[]) => ({ key: key + ' ' + items[0][side], ids: items.map(t => t.id) });
    const fed = by(by(job, t => t.target), items => [...new Set(items.map(t => t.source))].sort().join('\n'));
    return {
      key, ids: job.map(t => t.id),
      inputs: by(job, t => t.source).map(card('source')),
      boxes: fed.map(outputs => ({
        key: key + ' box ' + outputs[0][0].id,
        ids: outputs.flat().map(t => t.id),
        inputs: [...new Set(outputs[0].map(t => key + ' ' + t.source))],
        outputs: outputs.map(card('target')),
      })),
    };
  });
}
