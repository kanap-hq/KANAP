import { createHash } from 'node:crypto';
import { anyTrue, differs, interfaceLegRoles } from '../interfaces/interface-usage-read';
import { deliveryPaths, type OccurrencePaths } from './interface-delivery-paths';
import type { BindingSide } from './binding-rule';

/**
 * The path rules of one interface instance (an INT's flow in one attachment environment), computed in
 * memory on the bindings the instance would have after a command: environments per binding, refusals,
 * non-blocking signals, the environment gaps a command creates and its fingerprint. Nothing here reads
 * or writes the database: the caller reads the deployments (application, environment) under its locks.
 */

/** The interface as the path rule reads it. `middleware_application_ids` are the declared middleware applications. */
export type PathInterface = {
  id: string;
  route: string | null;
  source_application_id: string | null;
  target_application_id: string | null;
  middleware_application_ids: readonly string[];
};

/** A leg of the interface (`readEffectiveLegs` rows fit). */
export type PathLeg = { id: string; interface_id: string; leg_type: string; from_role: string; to_role: string;
  source_application_id?: string | null; target_application_id?: string | null;
  from_relay_id?: string | null; to_relay_id?: string | null;
};

/** A deployment as stored: its own application and environment (null for a deployment no longer found). */
export type PathDeployment = { id: string; application_id: string | null; environment: string | null };

/** A binding of the instance: `id` is the binding's id, or a key the caller gives a proposed binding. */
export type PathBinding = { id: string; interface_leg_id: string; source: PathDeployment; target: PathDeployment; invalid?: boolean };

/** An instance's attachment environment and its bindings. */
export type PathState = { environment: string; bindings: readonly PathBinding[] };

export type InterfacePathInput = PathState & { intf: PathInterface; legs: readonly PathLeg[]; occurrences?: OccurrencePaths };

/** Same definitions as `interface-usage-read.ts`: null when an environment is unknown. */
export type PathBindingEnvironments = {
  id: string;
  interface_leg_id: string;
  source_instance_id: string;
  target_instance_id: string;
  source_environment: string | null;
  target_environment: string | null;
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
};

export type PathRefusalCode =
  | 'INTERFACE_PATH_FOREIGN_LEG'
  | 'INTERFACE_PATH_LEG_OUT_OF_ROUTE'
  | 'INTERFACE_PATH_WRONG_APPLICATION'
  | 'INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED'
  | 'INTERFACE_PATH_DUPLICATE_CELL'
  | 'INTERFACE_PATH_CONTRADICTS_STEP';

/**
 * `side` is the position on the binding's leg. A contradiction names the step it contradicts
 * (`with_binding_id`, the transformation) and is reported on the extraction or the loading.
 */
export type PathRefusal = { code: PathRefusalCode; binding_id: string; side?: BindingSide; with_binding_id?: string };

export type PathSignal =
  | { code: 'INTERFACE_PATH_MISSING_RELAY'; binding_ids: [extract: string, load: string] }
  | { code: 'INTERFACE_PATH_SOURCE_UNRESOLVED'; binding_id: string; interface_leg_id: string }
  | { code: 'INTERFACE_PATH_INCOMPLETE'; interface_leg_ids: string[] };

export type InterfacePathCheck = { bindings: PathBindingEnvironments[]; refusals: PathRefusal[]; signals: PathSignal[]; paths?: ReturnType<typeof deliveryPaths> };


export const PATH_MESSAGES: Record<PathRefusal['code'], string> = {
  INTERFACE_PATH_FOREIGN_LEG: 'This step is not a step of the interface.',
  INTERFACE_PATH_LEG_OUT_OF_ROUTE: 'This step does not fit the route of the interface.',
  INTERFACE_PATH_WRONG_APPLICATION: 'This deployment is not a deployment of the application of this end.',
  INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'This deployment is not a deployment of a middleware of the interface.',
  INTERFACE_PATH_DUPLICATE_CELL: 'This step already has a binding in this flow.',
  INTERFACE_PATH_CONTRADICTS_STEP: 'This step does not meet the transformation on the same deployment.',
};
/**
 * A refusal and the deployments it is about: the end on its side, both ends without a side, and for a
 * contradiction the transformation's end it meets. A stored refusal is tolerated while these stay put.
 */
export const refusalKeys = (path: { bindings: readonly RelayStep[] }) => {
  const byId = new Map(path.bindings.map((binding) => [binding.id, binding]));
  return (r: PathRefusal) => {
    const own = byId.get(r.binding_id)!;
    const facing = r.with_binding_id ? byId.get(r.with_binding_id)![r.side === 'target' ? 'source' : 'target'].id : '';
    const ends = r.side ? [own[r.side].id] : [own.source.id, own.target.id];
    return [r.code, r.binding_id, r.side ?? '', r.with_binding_id ?? '', ...ends, facing].join('|');
  };
};

export type RelayStep = { id: string; source: { id: string }; target: { id: string } };

/** A recorded transformation must meet its neighbouring deployments on both sides. */
export function relayConflicts(steps: ReadonlyMap<string, RelayStep | undefined>): PathRefusal[] {
  const refusals: PathRefusal[] = [];
  const [extract, transform, load] = ['extract', 'transform', 'load'].map((type) => steps.get(type));
  if (transform) {
    if (extract && extract.target.id !== transform.source.id) {
      refusals.push({ code: 'INTERFACE_PATH_CONTRADICTS_STEP', binding_id: extract.id, side: 'target', with_binding_id: transform.id });
    }
    if (load && load.source.id !== transform.target.id) {
      refusals.push({ code: 'INTERFACE_PATH_CONTRADICTS_STEP', binding_id: load.id, side: 'source', with_binding_id: transform.id });
    }
  }
  return refusals;
}

/** The environments of a binding and its two flags, read against the instance's attachment `environment`. */
export function bindingEnvironments(environment: string, binding: PathBinding): PathBindingEnvironments {
  const { source, target } = binding;
  return {
    id: binding.id, interface_leg_id: binding.interface_leg_id,
    source_instance_id: source.id, target_instance_id: target.id,
    source_environment: source.environment, target_environment: target.environment,
    cross_environment: differs(source.environment, target.environment),
    outside_interface_instance_environment: anyTrue([differs(source.environment, environment), differs(target.environment, environment)]),
  };
}

/**
 * The proposed path of an instance. Refused: a leg foreign to the INT or out of its route, a deployment
 * whose application does not fit its end (business end: the INT's source or target application; relay
 * end: a declared middleware application), repeated bindings for legacy clients, or a step whose
 * relay differs from the transformation's end once both are known. Signalled: an extraction and a
 * loading meeting two different relays without a transformation, and the legs left empty.
 * The environments of the two ends are free, between them and against the attachment.
 */
export function checkInterfacePath(input: InterfacePathInput): InterfacePathCheck {
  const { intf } = input;
  const legs = new Map(input.legs.filter((leg) => leg.interface_id === intf.id).map((leg) => [leg.id, leg]));
  const middleware = new Set<string | null>(intf.middleware_application_ids);
  const refusals: PathRefusal[] = [];
  const signals: PathSignal[] = [];
  const cells = new Map<string, PathBinding[]>();
  const steps = new Map<string, PathBinding | undefined>();
  for (const binding of input.bindings) {
    const leg = legs.get(binding.interface_leg_id);
    if (!leg) {
      refusals.push({ code: 'INTERFACE_PATH_FOREIGN_LEG', binding_id: binding.id });
      continue;
    }
    if (!cells.has(leg.id)) cells.set(leg.id, []);
    cells.get(leg.id)!.push(binding);
    const local = input.occurrences && (leg.source_application_id || leg.target_application_id || leg.from_relay_id || leg.to_relay_id);
    const roles = Object.hasOwn(interfaceLegRoles, leg.leg_type)
      ? interfaceLegRoles[leg.leg_type as keyof typeof interfaceLegRoles] : null;
    if (!roles || roles[0] !== leg.from_role || roles[1] !== leg.to_role
        || (!local && intf.route !== (leg.leg_type === 'direct' ? 'direct' : 'via_middleware'))) {
      refusals.push({ code: 'INTERFACE_PATH_LEG_OUT_OF_ROUTE', binding_id: binding.id });
      continue;
    }
    const ends: Array<[BindingSide, string, PathDeployment]> = [['source', leg.from_role, binding.source], ['target', leg.to_role, binding.target]];
    for (const [side, role, deployment] of ends) {
      if (role === 'middleware') {
        const relay = local && (side === 'source' ? leg.from_relay_id : leg.to_relay_id);
        if (!middleware.has(deployment.application_id) || (relay && relay !== deployment.application_id)) refusals.push({ code: 'INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED', binding_id: binding.id, side });
      } else if (deployment.application_id !== (role === 'source' ? leg.source_application_id ?? intf.source_application_id : leg.target_application_id ?? intf.target_application_id)) {
        refusals.push({ code: 'INTERFACE_PATH_WRONG_APPLICATION', binding_id: binding.id, side });
      }
    }
    if (!input.occurrences) steps.set(leg.leg_type, steps.has(leg.leg_type) ? undefined : binding);
  }
  if (input.occurrences) {
    const paths = deliveryPaths(input.occurrences, cells, refusals, signals);
    const excluded = input.occurrences.excluded_leg_ids ?? [];
    const steps = new Set(input.occurrences.deliveries.flatMap(d => d.step_leg_ids));
    const empty = [...legs.values()].filter(leg => !cells.has(leg.id) && !excluded.includes(leg.id)
      && (leg.leg_type !== 'transform' || (paths.continuity !== 'continuous' && (!excluded.length || steps.has(leg.id)))))
      .map(leg => leg.id);
    if (empty.length) signals.push({ code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: empty });
    return { bindings: input.bindings.map((b) => bindingEnvironments(input.environment, b)), refusals, signals, paths };
  }
  for (const cell of cells.values()) {
    if (cell.length > 1) for (const binding of cell) refusals.push({ code: 'INTERFACE_PATH_DUPLICATE_CELL', binding_id: binding.id });
  }
  refusals.push(...relayConflicts(steps));
  const extract = steps.get('extract'), load = steps.get('load');
  if (!steps.has('transform') && extract && load && extract.target.id !== load.source.id) {
    // Keep the partial entry: no passage between the two relays is assumed.
    signals.push({ code: 'INTERFACE_PATH_MISSING_RELAY', binding_ids: [extract.id, load.id] });
  }
  const empty = [...legs.keys()].filter((id) => !cells.has(id));
  if (empty.length) signals.push({ code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: empty });
  return { bindings: input.bindings.map((binding) => bindingEnvironments(input.environment, binding)), refusals, signals };
}

/** A binding whose environments cross a boundary or leave the attachment, created, changed or removed by a command. */
export type EnvironmentGap = {
  binding_id: string;
  change: 'created' | 'changed' | 'removed';
  before: PathBindingEnvironments | null;
  after: PathBindingEnvironments | null;
};

export type EnvironmentGaps = { gaps: EnvironmentGap[]; requires_confirmation: boolean };

// An unknown environment proves no equality: it counts as a gap.
const hasGap = (row: PathBindingEnvironments | null) => !!row
  && (row.cross_environment !== false || row.outside_interface_instance_environment !== false);
const samePath = (a: PathBindingEnvironments, b: PathBindingEnvironments) => a.interface_leg_id === b.interface_leg_id
  && a.source_instance_id === b.source_instance_id && a.target_instance_id === b.target_instance_id
  && a.source_environment === b.source_environment && a.target_environment === b.target_environment;

/**
 * The environment gaps of an instance before and after a command, by binding. A confirmation is due
 * when the command creates or changes a binding with a gap (a crossing between environments or a use
 * outside the attachment), or moves an instance already in use to another attachment. A correction
 * that leaves every path unchanged needs none, nor does the removal of a gap.
 */
export function environmentGaps(before: PathState, after: PathState): EnvironmentGaps {
  const read = (state: PathState) => new Map(state.bindings.map((b) => [b.id, bindingEnvironments(state.environment, b)]));
  const old = read(before);
  const next = read(after);
  const gaps: EnvironmentGap[] = [];
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    const was = old.get(id) ?? null;
    const now = next.get(id) ?? null;
    const change = !hasGap(was) ? (hasGap(now) ? 'created' : null)
      : !hasGap(now) ? 'removed'
        : samePath(was!, now!) && was!.outside_interface_instance_environment === now!.outside_interface_instance_environment ? null : 'changed';
    if (change) gaps.push({ binding_id: id, change, before: was, after: now });
  }
  const moved = before.environment !== after.environment && before.bindings.length > 0;
  return { gaps, requires_confirmation: moved || gaps.some((gap) => gap.change !== 'removed') };
}

/** What the fingerprint of an interface change covers. `operation` is the operation and its normalized intent, as one stable string. */
export type InterfaceChangeParts = {
  tenant_id: string;
  user_id: string | null;
  operation: string;
  usages: ReadonlyArray<{ id: string; updated_at: Date | string }>;
  deployments: ReadonlyArray<{ id: string; environment: string | null }>;
  company_ids: readonly string[];
  /** The network links a removal takes with its bindings. */
  link_ids?: readonly string[];
  /** The shared definitions and configurations a sharing command concerns, with their versions. */
  shared?: ReadonlyArray<{ id: string; updated_at: Date | string }>;
};

/** sha256 of a sorted, stable shape (the `fingerprintOf` method of the guided company removal). */
export function interfaceChangeFingerprint(parts: InterfaceChangeParts): string {
  const version = (value: Date | string) => (value instanceof Date ? value.toISOString() : String(value));
  const sorted = (rows: string[]) => Array.from(new Set(rows)).sort();
  const shape = {
    tenant: parts.tenant_id,
    user: parts.user_id,
    operation: parts.operation,
    usages: sorted(parts.usages.map((usage) => `${usage.id}|${version(usage.updated_at)}`)),
    deployments: sorted(parts.deployments.map((deployment) => `${deployment.id}|${deployment.environment}`)),
    companies: sorted([...parts.company_ids]),
    links: sorted([...(parts.link_ids ?? [])]),
    // Absent without sharing, so that the fingerprints of the other commands stay as they were.
    ...(parts.shared?.length ? { shared: sorted(parts.shared.map((row) => `${row.id}|${version(row.updated_at)}`)) } : {}),
  };
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex').slice(0, 32);
}
