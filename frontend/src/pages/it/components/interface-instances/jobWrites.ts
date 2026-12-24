import type { JobFields, JobInput } from '../../../../api/endpoints/interfaceChanges';
import type { Edit, InstanceUsage, InterfaceInstanceRow, Place } from './types';

/** What the fields of a job say: one chosen in the list (`id`), or a name and a place. */
export type JobDraft = { id?: string; name: string; runner: Place | null };
export const NO_JOB: JobDraft = { name: '', runner: null };

export const runnerFields = (place: Place | null): JobFields => ({
  runner_instance_id: place?.kind === 'deployment' ? place.id : null,
  runner_asset_id: place?.kind === 'server' ? place.id : null,
});

/** The job these fields ask for; none without a name. */
export const jobInput = ({ id, name, runner }: JobDraft): JobInput | null =>
  (id ? { id } : name.trim() ? { name: name.trim(), ...(runner && runnerFields(runner)) } : null);
/** `key`: a new job given to several flows at once is one job. */
const sameNew = (job: JobInput, key = 'new'): JobInput => ('name' in job && !('from' in job) && !('id' in job) ? { ...job, key } : job);
/** The list of jobs of a new flow. */
export const firstJob = (draft: JobDraft, key = 'new'): { jobs?: JobInput[] } => {
  const job = jobInput(draft);
  return job ? { jobs: [sameNew(job, key)] } : {};
};

/** Another list of jobs for these flows, written together. */
export function listEdit(instance: InterfaceInstanceRow, flows: InstanceUsage[], next: (ids: string[]) => JobInput[]): Edit {
  const bindings = flows.map((flow) => ({ interface_binding_id: flow.id, jobs: next(flow.job_ids ?? []).map((job) => sameNew(job)) }));
  return bindings.length === 1 ? { operation: 'update_binding', ...bindings[0] }
    : { operation: 'update_bindings', interface_instance_id: instance.id, bindings };
}
/** The same list with one job in the place of another (`null`: removed), or one more at the end. */
export const swapped = (held: ReadonlySet<string>, job: JobInput | null) => (ids: string[]): JobInput[] => (held.size
  ? ids.flatMap((id): JobInput[] => (held.has(id) ? (job ? [job] : []) : [{ id }])) : [...ids.map((id) => ({ id })), ...(job ? [job] : [])]);
