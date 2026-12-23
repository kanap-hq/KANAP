import { treatmentFields, treatmentOutput } from '../interfaces/interface-treatment';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { groupBy } from '../interfaces/interface-deliveries';
import { effectiveBindingValue, effectiveLegValue, sharedConfigJoin, sharedLegJoin } from '../interfaces/interface-usage-read';
import { keyOf, reaching, readBindingSources, sourceKey, type BindingSource } from './interface-delivery-paths';
import { interfaceInstanceRestrictionSql } from './interface-instance-companies';

export const duplicatePath = {
  code: 'INTERFACE_INSTANCE_DUPLICATE_PATH',
  message: 'Two instances would be duplicates: same deployments, same companies. Give one of them a different job, or delete one.',
  params: {},
};
/** The same refusal with the two instances by id, for a screen that knows their names. */
export const duplicateOf = ({ id, twin_id }: { id: string; twin_id: string }) => ({ ...duplicatePath, params: { instance: id, twin: twin_id } });

/** Two transfers of one instance on the same deployments, with no job to tell them apart. */
export const duplicateTransfer = {
  code: 'INTERFACE_INSTANCE_DUPLICATE_BINDING',
  message: 'This instance already has a transfer between these deployments. Choose another deployment, or give each one its own job name.',
};

type Parent = { id: string; interface_id: string; environment: string; company_ids: string[]; excluded_leg_ids: string[] };
type Usage = Record<string, unknown> & {
  id: string; interface_instance_id: string; interface_leg_id: string; source_instance_id: string; target_instance_id: string;
};
type Leg = { id: string; leg_type?: string; trigger_type?: string | null; integration_pattern?: string | null; job_name: string | null; data_format: string | null };
type Link = { id: string; interface_binding_id: string | null; shared_config_id: string | null; connection_id: string };
type State = { parents: Parent[]; usages: Usage[]; legs: Leg[]; links: Link[]; choices: BindingSource[] };
const otherFields = ['source_endpoint', 'target_endpoint', 'trigger_details',
  'authentication_mode', 'integration_tool_application_id'] as const;
const fields = ['env_job_name', ...treatmentFields, ...otherFields] as const;

/** The caller holds the interface locks. Read even peers outside the current filter, in batches.
 * Values on the technical owner and the definition are kept separate for edits to inherited jobs. */
export async function readDuplicateState(mg: EntityManager, tenant: string, ids: string[], namedConfigs: string[] = []): Promise<State> {
  const read = <T>(sql: string) => mg.query<T[]>(sql, [tenant, ids]);
  const parents = await read<Parent>(`SELECT p.id, p.interface_id, p.environment, ${interfaceInstanceRestrictionSql('p')} AS company_ids,
      ARRAY(SELECT x.interface_leg_id FROM interface_instance_exclusions x
             WHERE x.tenant_id = p.tenant_id AND x.interface_id = p.interface_id AND x.interface_instance_id = p.id
             ORDER BY x.interface_leg_id) AS excluded_leg_ids
    FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[]) ORDER BY p.id`);
  const legs = await read<Leg>(`SELECT l.id, l.leg_type, ${effectiveLegValue('trigger_type')} AS trigger_type,
      ${effectiveLegValue('integration_pattern')} AS integration_pattern, ${effectiveLegValue('job_name')} AS job_name, ${effectiveLegValue('data_format')} AS data_format
    FROM interface_legs l ${sharedLegJoin} WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[]) ORDER BY l.id`);
  const usages = await read<Usage>(`SELECT b.id, b.interface_instance_id, b.interface_leg_id, b.source_instance_id, b.target_instance_id,
      b.shared_config_id, b.trigger_type, b.integration_pattern, ${fields.map((f) => effectiveBindingValue(f) + ' AS ' + f).join(', ')}
    FROM interface_bindings b ${sharedConfigJoin} WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[]) ORDER BY b.id`);
  const links = await mg.query<Link[]>(`SELECT id, interface_binding_id, shared_config_id, connection_id FROM interface_connection_links
    WHERE tenant_id = $1 AND (interface_binding_id = ANY($2::uuid[]) OR shared_config_id = ANY($3::uuid[])) ORDER BY id`,
  [tenant, usages.map((b) => b.id), [...namedConfigs, ...usages.map((b) => b.shared_config_id).filter(Boolean)]]);
  return { parents, legs, usages, links, choices: await readBindingSources(mg, tenant, ids) };
}

const value = (field: unknown) => typeof field === 'string' ? field.trim() : '';
function identities(state: State, previous?: State | null) {
  const old = new Map(previous?.usages.map((b) => [b.id, b]));
  const legs = new Map(state.legs.map((l) => [l.id, l]));
  const usages = groupBy(state.usages, (b) => b.interface_instance_id);
  const links = groupBy(state.links, (l) => l.shared_config_id ?? l.interface_binding_id!);
  const choices = groupBy(state.choices, keyOf);
  return state.parents.map((p) => {
    const rows = usages.get(p.id) ?? [];
    const upstreams = [...groupBy(rows, (b) => b.interface_leg_id)]
      .filter(([leg]) => ['extract', 'transform'].includes(legs.get(leg)?.leg_type ?? '')).sort(([a], [b]) => a.localeCompare(b));
    const cells = rows.map((b) => {
      const leg = legs.get(b.interface_leg_id);
      const connections = links.get(value(b.shared_config_id) || b.id) ?? [];
      const output = treatmentOutput(b, leg);
      // A new or cleared private override cannot distinguish itself by omission.
      // Selecting a configuration explicitly selects that owner's output.
      const prior = old.get(b.id);
      const omitted = ['env_job_name', 'produced_format'].map((field) =>
        !b.shared_config_id && !value(b[field]) && (!prior || !!value(prior[field])));
      const job = value(output.effective_job_name);
      const runner = b.job_runner_instance_id ? 'deployment:' + b.job_runner_instance_id : value(b.job_runner_asset_id) && 'server:' + b.job_runner_asset_id;
      return {
        id: b.id, key: [b.interface_leg_id, b.source_instance_id, b.target_instance_id].join('/'),
        // A direct transfer is drawn with the others of its job: only the job and its place part them.
        apart: leg?.leg_type === 'direct' ? [job, runner] : null,
        omitted, values: [job, value(output.data_format), value(b.result_name),
          value(b.trigger_type ?? leg?.trigger_type), value(b.integration_pattern ?? leg?.integration_pattern), runner,
          ...otherFields.map((f) => value(b[f])), connections.map((c) => c.connection_id).sort().join(',')],
        // What feeds an output, named or by default. Null: nobody knows, the chosen input is gone or two jobs could serve it.
        sources: leg?.leg_type !== 'load' ? [] : upstreams.map(([leg, own]) => {
          const said = choices.get(sourceKey(b.id, leg));
          const ids = (said ? said.flatMap((c) => c.upstream_binding_id ?? [])
            : reaching(b.source_instance_id, own, (row) => row.target_instance_id).map((row) => row.id)).sort();
          const known = legs.get(leg)!.leg_type === 'transform' ? !!said || ids.length === 1 : ids.length > 0;
          return { leg, ids: known ? ids : null };
        }),
      };
    });
    const key = JSON.stringify([p.interface_id, p.environment, [...p.company_ids].sort(), p.excluded_leg_ids, cells.map((b) => b.key).sort()]);
    return { parent: p, key, cells };
  });
}
type Identity = ReturnType<typeof identities>[number];

/** One bijection for all occurrences and all edges. Two individually compatible deliveries
 * cannot independently claim the same upstream occurrence. Unknowns prove no distinction. */
function matches(next: Identity, peer: Identity, bothChanged: boolean, historical = false) {
  const candidates = groupBy(peer.cells, (row) => row.key);
  const pairs = next.cells.map((row) => ({
    row, options: candidates.get(row.key)!.filter((other) =>
      row.values.every((v, i) => !v || (bothChanged && !other.values[i]) || v === other.values[i]
        || (!historical && (row.omitted[i] || (bothChanged && other.omitted[i]))))),
  })).sort((a, b) => a.options.length - b.options.length);
  const assigned = new Map<string, string>();
  const taken = new Set<string>();
  type Cell = Identity['cells'][number];
  // Same deployments on each side, so the same legs in the same order.
  const compatible = (a: Cell, b: Cell) => a.sources.every(({ ids: mine }, i) => {
    const theirs = b.sources[i].ids;
    if (!mine || !theirs) return true;
    if (mine.length !== theirs.length) return false;
    const mapped = mine.flatMap((id) => assigned.get(id) ?? []);
    return mapped.every((id) => theirs.includes(id)) && theirs.filter((id) => taken.has(id)).length === mapped.length;
  });
  const consistent = () => pairs.every(({ row, options }) => {
    const id = assigned.get(row.id);
    return !id || compatible(row, options.find((opt) => opt.id === id)!);
  });
  function match(i: number): boolean {
    if (i === pairs.length) return true;
    const { row, options } = pairs[i];
    for (const other of options) {
      if (taken.has(other.id)) continue;
      assigned.set(row.id, other.id);
      taken.add(other.id);
      if (consistent() && match(i + 1)) return true;
      taken.delete(other.id);
      assigned.delete(row.id);
    }
    return false;
  }
  return match(0);
}

/** Every value the first holds is that of the second, whatever the change. */
const within = (a: Identity, b: Identity) => matches(a, b, false, true);
const twins = (a: Identity, b: Identity) => within(a, b) && within(b, a);

/** Only an actual change to a technical identity can introduce a collision. Unrelated
 * edits and incomplete historical parents stay possible, with no automatic merging. */
export function duplicateAfter(before: State | null, after: State) {
  const previous = new Map(before && identities(before, before).map((p) => [p.parent.id, p]));
  const groups = groupBy(identities(after, before).filter((p) => p.cells.length), (p) => p.key);
  for (const peers of groups.values()) {
    if (peers.length < 2) continue;
    const changed = new Set(peers.filter((p) => JSON.stringify(previous.get(p.parent.id)) !== JSON.stringify(p)));
    for (const path of changed) {
      for (const peer of peers) {
        if (path === peer || !matches(path, peer, changed.has(peer))) continue;
        const old = previous.get(path.parent.id), other = previous.get(peer.parent.id);
        // Keep a pair that was already so: identical, or told apart by the values of one alone, as it still is.
        if (old && other && old.key === other.key && (twins(old, other) || ((within(old, other) || within(other, old)) && !twins(path, peer)))) continue;
        return { ...path.parent, twin_id: peer.parent.id };
      }
    }
  }
  return null;
}

/**
 * A change that leaves two transfers of one instance alike: same leg, same deployments, and nothing to tell
 * them apart. Two direct ones need two jobs, or two places. The others each have their own card: any
 * difference is enough, but a value left blank or cleared by the change is none. Pairs already alike stay.
 */
export function repeatsTransfer(before: State, after: State, instanceId: string) {
  const cellsOf = (state: State) => identities(state, before).find((p) => p.parent.id === instanceId)?.cells ?? [];
  const old = new Map(cellsOf(before).map((cell) => [cell.id, cell]));
  type Cell = Identity['cells'][number];
  const upstream = (cell: Cell) => JSON.stringify(cell.sources);
  const alike = (a: Cell, b: Cell, blank: (cell: Cell, i: number) => boolean) => a.key === b.key && (a.apart
    ? a.apart.every((v, i) => !v || !b.apart?.[i] || v === b.apart[i])
    : upstream(a) === upstream(b) && a.values.every((v, i) => v === b.values[i] || blank(a, i) || blank(b, i)));
  const blankNow = (cell: Cell, i: number) => !cell.values[i] && (!old.has(cell.id) || !!old.get(cell.id)!.values[i]);
  const cells = cellsOf(after);
  return cells.some((a, n) => cells.slice(0, n).some((b) => {
    if (!alike(a, b, blankNow)) return false;
    const [was, peer] = [old.get(a.id), old.get(b.id)];
    return !was || !peer || !alike(was, peer, () => false);
  }));
}

export async function assertDistinctInstances(mg: EntityManager, tenant: string, ids: string[], before: State | null = null) {
  if (ids.length && duplicateAfter(before, await readDuplicateState(mg, tenant, ids))) throw new BadRequestException(duplicatePath);
}

/** Private network edits also change the technical path. Lock the parents before the
 * bindings and connections, in the same order as instance and sharing commands. */
export async function lockLinkPaths(mg: EntityManager, tenant: string, bindings: string[]) {
  const rows = await mg.query<Array<{ id: string }>>(`
    SELECT id FROM interfaces WHERE tenant_id = $1 AND id IN (
      SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])
    ) ORDER BY id FOR UPDATE`, [tenant, bindings]);
  const ids = rows.map((r) => r.id);
  const before = await readDuplicateState(mg, tenant, ids);
  return () => assertDistinctInstances(mg, tenant, ids, before);
}

/** Deleting a connection can erase the last distinction between two paths. A
 * concurrent link may expand the selection while we wait for the connection. */
export async function lockConnectionPaths(mg: EntityManager, connections: string[]) {
  const scope = (lock: boolean) => mg.query<Array<{ id: string; tenant_id: string }>>(`
    SELECT id, tenant_id FROM interfaces WHERE tenant_id = app_current_tenant() AND id IN (
      SELECT b.interface_id FROM interface_bindings b
       WHERE b.tenant_id = app_current_tenant() AND EXISTS (
         SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = b.tenant_id AND l.connection_id = ANY($1::uuid[])
           AND (l.interface_binding_id = b.id OR l.shared_config_id = b.shared_config_id))
    ) ORDER BY id ${lock ? 'FOR UPDATE' : ''}`, [connections]);
  const ids = new Set((await scope(true)).map((r) => r.id));
  return async () => {
    const current = await scope(false);
    if (current.some((r) => !ids.has(r.id))) throw new ConflictException({ code: 'retry', message: 'The links changed. Try again.' });
    if (!current.length) return;
    const before = await readDuplicateState(mg, current[0].tenant_id, current.map((r) => r.id));
    const links = before.links.filter((l) => !connections.includes(l.connection_id));
    if (duplicateAfter(before, { ...before, links })) throw new BadRequestException(duplicatePath);
  };
}
