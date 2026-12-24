/**
 * Test data of the path tests: an interface DPI → EAI → Lab with three instances, and the deployments
 * a cell may name as `GET /interfaces/:id/binding-deployments` computes them (`leg-deployment-choices.ts`).
 */
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const LEGS = [
  { id: id(11), leg_type: 'extract', from_role: 'source', to_role: 'middleware', order_index: 0, job_name: null },
  { id: id(12), leg_type: 'transform', from_role: 'middleware', to_role: 'middleware', order_index: 1, job_name: null },
  { id: id(13), leg_type: 'load', from_role: 'middleware', to_role: 'target', order_index: 2, job_name: null },
];
type Role = 'source' | 'middleware' | 'target';
const APPLICATIONS: Record<Role, [string, number]> = { source: ['DPI', 301], middleware: ['EAI', 311], target: ['Lab', 321] };
const ENVIRONMENTS = ['prod', 'qa'];

/** A deployment as the server names it: the only one of its environment, so its label is its environment. */
export function deployment(role: Role, environment: string) {
  const [application, n] = APPLICATIONS[role];
  return { id: id(n + ENVIRONMENTS.indexOf(environment)), application_id: id(n + 50), environment, name: null, companies: [], shared: true,
    alone: true, application_name: application, application_reference: 'APP-1' };
}
type Usage = ReturnType<typeof usage>;
export function usage(n: number, instance: number, leg: number, ends: [string, string], extra: object = {}) {
  const [from, to] = [LEGS[leg].from_role as Role, LEGS[leg].to_role as Role];
  const { application_name: sourceName, ...source } = deployment(from, ends[0]);
  const { application_name: targetName, ...target } = deployment(to, ends[1]);
  return {
    id: id(n), interface_instance_id: id(instance), interface_leg_id: LEGS[leg].id, environment: ends[0], status: 'active',
    leg_type: LEGS[leg].leg_type,
    source_application_name: sourceName, target_application_name: targetName, source_environment: ends[0], target_environment: ends[1],
    source_deployment: source, target_deployment: target, cross_environment: ends[0] !== ends[1], outside_interface_instance_environment: false, ...extra,
  };
}
export const instance = (n: number, name: string | null, environment: string, usages: Usage[]) => ({
  id: id(n), name, environment, lifecycle: 'active', usages, covered_legs: usages.length, total_legs: 3,
  continuity: 'continuous', restriction: [], effective_companies: [{ id: id(91), name: 'Fromage Nord' }],
});
/** A job as a test says it, on the flow that runs it (`runs`). */
export type Run = { name: string; runner_instance_id?: string | null; runner_asset_id?: string | null; runner_withheld?: boolean; [field: string]: unknown };
/** The id of a job of these tests: its name, and the end of the id of its place. */
export const jobId = (name: string, place?: string | null) => 'job ' + name + (place ? '@' + place.slice(-3) : '');
/** The read with the jobs its flows say they run: one per name and place, as the server gives them. */
export function withJobs<T extends { instances: Array<{ usages: Array<{ id: string }> }> }>(read: T, extra: Record<string, object> = {}) {
  const jobs = new Map<string, { id: string; used_by: Array<{ id: string; interface_reference: string; name: string; flows: number }> }>();
  /** Its place in words, from the deployments of the read. */
  const runnerOf = (place?: string | null) => {
    const at = (read as { deployments?: Array<{ id: string; application_name: string; environment: string }> }).deployments?.find((d) => d.id === place);
    return at ? { kind: 'deployment', application_name: at.application_name, environment: at.environment, name: null } : null;
  };
  const instances = read.instances.map((row) => ({ ...row, usages: row.usages.map((flow) => {
    const { runs = [], ...rest } = flow as { id: string; runs?: Run[] };
    return { ...rest, job_ids: runs.map((run) => {
      const key = jobId(run.name, run.runner_instance_id ?? run.runner_asset_id);
      const held = jobs.get(key) ?? { id: key, roles: [], runner_instance_id: null, runner: runnerOf(run.runner_instance_id), trigger_type: null, trigger_details: null, integration_pattern: null,
        data_format: null, authentication_mode: null, monitoring_url: null, source_addresses: null, target_addresses: null, notes: null, message_ids: [],
        used_by: [{ id: id(99), interface_reference: 'INT-38', name: 'Orders', flows: 0 }], ...run, ...extra[key] };
      held.used_by[0].flows += 1;
      jobs.set(key, held);
      return key;
    }) };
  }) }));
  return { network_links: [], ...read, instances, jobs: [...jobs.values()] };
}
const PROD: [string, string] = ['prod', 'prod'];
export const NORD = instance(1, 'Nord', 'prod', [
  usage(21, 1, 0, PROD), usage(22, 1, 1, PROD), usage(23, 1, 2, PROD),
]);
export const SUD = instance(2, 'Sud', 'prod', [usage(24, 2, 0, PROD), usage(26, 2, 2, PROD)]);
/** A QA instance whose extraction already reaches the production EAI. */
export const QA = instance(3, null, 'qa', [usage(27, 3, 0, ['qa', 'prod'], { outside_interface_instance_environment: true })]);
export const READ = {
  id: id(99), name: 'Orders', lifecycle: 'active', source_application_name: 'DPI', target_application_name: 'Lab', legs: LEGS,
  effective_companies: [{ id: id(91), name: 'Fromage Nord' }, { id: id(92), name: 'Fromage Sud' }],
  instances: [NORD, SUD, QA],
};

/**
 * The server's answer for a cell: the deployments of its environment (of every one with `all`; none in
 * Test), only the relay an adjacent binding of the instance requires, its conflicts, and a suggestion
 * when one deployment of the environment asked is left.
 */
export function choices(params: Record<string, string>, instances = READ.instances) {
  const leg = LEGS.find((row) => row.id === params.interface_leg_id)!;
  const environment = params.environment;
  const listed = (role: Role) => (environment === 'test' ? []
    : (params.source_environment === 'all' ? ENVIRONMENTS : [environment]).map((env) => deployment(role, env)));
  const steps = instances.find((row) => row.id === params.interface_instance_id)?.usages ?? [];
  const step = (type: string) => steps.find((row) => row.leg_type === type);
  const previous = leg.leg_type === 'load' && step('transform') ? step('transform') : step('extract');
  const next = leg.leg_type === 'extract' && step('transform') ? step('transform') : step('load');
  const required = {
    source: leg.from_role === 'middleware' ? previous?.target_deployment.id : undefined,
    target: leg.to_role === 'middleware' ? next?.source_deployment.id : undefined,
  };
  const conflicts: Array<{ side: string; code: string }> = [];
  const side = (key: 'source' | 'target', role: string) => {
    const options = listed(role as Role).filter((option) => !required[key] || option.id === required[key]);
    if (!options.length) conflicts.push({ side: key, code: required[key] ? 'path_conflict' : 'no_deployment' });
    return options;
  };
  const source = side('source', leg.from_role);
  const target = side('target', leg.to_role);
  const suggestion = (options: typeof source, key: 'source' | 'target') => {
    const match = options.find((option) => option.id === (required[key] ?? (options.length === 1 ? options[0].id : null)));
    return match && match.environment === environment ? match.id : null;
  };
  return {
    environment, interface_leg_id: leg.id, from_role: leg.from_role, to_role: leg.to_role, source, target,
    suggested_source_deployment_id: suggestion(source, 'source'), suggested_target_deployment_id: suggestion(target, 'target'),
    conflicts,
  };
}
