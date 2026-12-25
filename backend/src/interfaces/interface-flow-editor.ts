import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs, type AuditEntry } from '../audit/audit.service';
import { initializeInterfaceRoutes } from '../common/interface-route-backfill';
import { UUID_RE } from '../common/relations/relation-target';
import { touchUpdatedAt } from '../common/updated-at-trigger';
import { readConnectionLinks, writeConnectionLinkEffects } from '../interface-bindings/connection-link-effects';
import { assertInstancesFollowFlow } from '../interface-bindings/interface-instance-companies';
import { duplicateAfter, duplicatePath, readDuplicateState } from '../interface-bindings/interface-duplicates';
import { stable } from '../interface-bindings/interface-instance-commands.service';
import { requireNetworkAccess, treatmentAccess, treatmentScope } from '../interface-bindings/interface-treatments';
import { jobRefs, jobsLost, serverJobsGone, watchJobs } from '../interface-bindings/interface-job-writes';
import { readFlowJobs, type InterfaceJob } from './interface-jobs';
import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { assertRestrictionFollowsApplications, lockInterfaceWriteScope } from './interface-companies';
import { describeDeliveries, groupBy, inFlow, readDeliveryRoutes, type Declaration, type DeliveryStep, type LocalLeg } from './interface-deliveries';
import type { FlowEdit, LegRemoval, SettingsEdit } from './interface-editor-command';
import { lockInterfaceInstances } from './interface-instance-write';
import { fieldLegs, insertFieldReferences, readFieldReferences, type FieldReference } from './interface-mapping-fields';
import type { MappingRuleScope } from './interface-mapping-scope';
import { dropUnboundMessageLists, messageCatalog } from './interface-messages';
import { readDeclaredMiddleware } from './interface-middleware';
import { interfaceLegRoles, readEffectiveLegs } from './interface-usage-read';
import type { InterfaceUsageReader } from './services/interfaces-base.service';
import { LEG_VALUE_NOT_SET } from './services/interfaces-base.service';

const invalid = () => new BadRequestException({ code: 'INTERFACE_FLOW_INVALID' });

/** An unfiltered functional view. Never return technical values, connection
 * identifiers or the list of deployments with this projection. */
export async function readFlow(mg: EntityManager, actor: InterfaceUsageReader, id: string) {
  const tenant = actor.tenantId;
  await treatmentAccess(mg, actor, false);
  if (!UUID_RE.test(id)) throw invalid();
  const [header] = await mg.query(`SELECT source_application_id, target_application_id, integration_route_type AS route
    FROM interfaces WHERE tenant_id = $1 AND id = $2`, [tenant, id]);
  if (!header) throw new NotFoundException();
  const local = await readEffectiveLegs(mg, tenant, [id], true);
  const routes = await readDeliveryRoutes(mg, tenant, [id]);
  const usages = await mg.query(`SELECT DISTINCT interface_leg_id
    FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2`, [tenant, id]);
  const graph = describeDeliveries(header, local, routes.declarations, routes.steps, usages, [], routes.proofs);
  const middleware = (await readDeclaredMiddleware(mg, tenant, [id], 'a.name, a.id')).get(id) ?? [];
  const applications = await mg.query<Array<{ id: string; name: string }>>(`SELECT id, name FROM applications
    WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id`, [tenant, [header.source_application_id, header.target_application_id,
    ...local.flatMap(l => [l.source_application_id, l.target_application_id])].filter(Boolean)]);
  const names = new Map(applications.map(a => [a.id, a.name]));
  const legs = local.map(({ sources_confirmed, ...l }) => {
    const source = l.source_application_id ?? (graph.singlePath && l.from_role === 'source' ? header.source_application_id : null);
    const target = l.target_application_id ?? (graph.singlePath && l.to_role === 'target' ? header.target_application_id : null);
    return { ...l, source_application_id: source, target_application_id: target,
      source_name: names.get(source), target_name: names.get(target) };
  });
  return { ...graph, middleware, legs, messages: await messageCatalog(mg, tenant, id, routes.messageLinks) };
}

type Flow = Awaited<ReturnType<typeof readFlow>>;
type Header = { source_application_id: string | null; target_application_id: string | null; integration_route_type: string | null };
type Binding = Record<string, unknown> & { id: string; interface_leg_id: string; interface_instance_id: string;
  environment: string; jobs: InterfaceJob[] };
type AuditContext = Pick<AuditEntry, 'sourceRef' | 'userId'> & { parent: { table: 'interfaces'; id: string } };

/** Everything a change of the legs reads, under the locks of the interface. */
async function lockFlow(mg: EntityManager, actor: InterfaceUsageReader, id: string, applicationIds: string[] = []) {
  const tenant = actor.tenantId;
  if (!await lockInterfaceWriteScope(mg, tenant, [id], { applicationIds })) throw new NotFoundException();
  const lock = await lockInterfaceInstances(mg, tenant, [id], { occurrences: true, checkDuplicates: true, lockLinks: true });
  const network = await treatmentAccess(mg, actor, true);
  const graph = await readFlow(mg, actor, id);
  const scope = await treatmentScope(mg, tenant, [id]);
  const [before] = await mg.query<Header[]>(`SELECT source_application_id, target_application_id, integration_route_type
    FROM interfaces WHERE tenant_id=$1 AND id=$2`, [tenant, id]);
  const fields = await readFieldReferences(mg, tenant, [id]);
  const jobs = await readFlowJobs(mg, tenant, [id]);
  const bindings = (await mg.query<Binding[]>('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [tenant, id]))
    .map(b => ({ ...b, jobs: jobs.get(b.id) ?? [] }));
  return { lock, network, graph, scope, before, fields, bindings };
}

type Ends = { leg_type: string; source_application_id?: string | null; target_application_id?: string | null };
const endsOf = (legs: Ends[]) => legs.flatMap(l => [l.source_application_id ?? null, l.target_application_id ?? null]);

/** Keep the historical header usable for a single delivery. Never select
 * a representative among several applications or several routes. */
function flowHeader(legs: Ends[]): Header {
  const only = (values: (string | null | undefined)[]) => {
    const distinct = [...new Set(values.filter((v): v is string => !!v))];
    return distinct.length === 1 ? distinct[0] : null;
  };
  const route = only(legs.map(l => l.leg_type).filter(type => type === 'load' || type === 'direct'));
  return {
    source_application_id: only(legs.map(l => l.source_application_id)),
    target_application_id: only(legs.map(l => l.target_application_id)),
    integration_route_type: route && (route === 'direct' ? 'direct' : 'via_middleware'),
  };
}

async function writeHeader(mg: EntityManager, tenant: string, before: Header, after: Header, audit: AuditContext,
  dropped: string[]): Promise<AuditEntry[]> {
  const { id } = audit.parent;
  const changed = stable(before) !== stable(after);
  if (changed) await mg.query(`UPDATE interfaces SET source_application_id=$3, target_application_id=$4, integration_route_type=$5
    WHERE tenant_id=$1 AND id=$2`, [tenant, id, after.source_application_id, after.target_application_id, after.integration_route_type]);
  return changed || dropped.length ? [{ ...audit, table: 'interfaces', recordId: id, action: 'update',
    before: dropped.length ? { ...before, middleware_application_ids: dropped } : before,
    after: dropped.length ? { ...after, middleware_application_ids: [] } : after }] : [];
}

/** Once nothing goes through a middleware, a declared one would still be counted and offered. A
 * transformation left without an output goes nowhere, but keeps the relay it names. */
async function dropUnusedMiddleware(mg: EntityManager, tenant: string, id: string): Promise<string[]> {
  const [{ dropped }] = await mg.query(`WITH dropped AS (DELETE FROM interface_middleware_applications m
    WHERE m.tenant_id = $1 AND m.interface_id = $2 AND NOT EXISTS (SELECT 1 FROM interface_legs l
      WHERE l.tenant_id = m.tenant_id AND l.interface_id = m.interface_id
        AND (l.leg_type IN ('extract','load') OR l.from_relay_id IS NOT NULL OR l.to_relay_id IS NOT NULL)) RETURNING m.application_id)
    SELECT COALESCE(array_agg(application_id ORDER BY application_id), '{}') AS dropped FROM dropped`, [tenant, id]);
  return dropped;
}

/** The stored steps that only this output uses. The view leaves out the unused transformation of an old template. */
function ownSteps(steps: DeliveryStep[], output: string) {
  const elsewhere = new Set(steps.filter(s => s.output_leg_id !== output).map(s => s.step_leg_id));
  return steps.filter(s => s.output_leg_id === output && !elsewhere.has(s.step_leg_id)).map(s => s.step_leg_id);
}

/** The recorded inputs of each output. A pair only a rule proves stays with its rule. */
const declaredPairs = (graph: Flow, id: string): Declaration[] => graph.contributions.flatMap(p => p.input_leg_id && p.evidence !== 'mapping'
  ? [{ interface_id: id, input_leg_id: p.input_leg_id, output_leg_id: p.output_leg_id, historical: p.evidence === 'historical_pair' }] : []);

/** The steps every output of a middleware goes through: one more output goes through them too. */
function relaySteps(graph: Flow, relay: string | null, except: string | null): string[] {
  const only = graph.middleware.length === 1 ? graph.middleware[0].id : null;
  const loads = new Set(graph.legs.filter(l => l.leg_type === 'load' && l.id !== except
    && (l.from_relay_id ?? only) === relay).map(l => l.id));
  const paths = graph.deliveries.filter(d => loads.has(d.output_leg_id)).map(d => d.step_leg_ids);
  return paths.length ? paths[0].filter(step => paths.every(steps => steps.includes(step))) : [];
}

/** An output that leaves its historical pairs keeps the steps it showed. The transformation of the
 * old template that nothing names, binds or chooses was never one of them: it goes with those pairs,
 * unless a rule still names it. */
async function dropTemplateSteps(mg: EntityManager, tenant: string, id: string, deliveries: Flow['deliveries']) {
  const inherited = deliveries.filter(d => d.historical);
  if (!inherited.length) return;
  const dropped = await mg.query<Array<{ id: string }>>(`WITH dropped AS (DELETE FROM interface_delivery_steps s
    WHERE s.tenant_id = $1 AND s.interface_id = $2 AND s.output_leg_id = ANY($3::uuid[]) AND NOT (s.step_leg_id = ANY($4::uuid[]))
      AND NOT EXISTS (SELECT 1 FROM interface_leg_contributions c WHERE c.tenant_id = s.tenant_id
        AND c.interface_id = s.interface_id AND c.output_leg_id = s.output_leg_id AND c.historical)
      AND NOT EXISTS (SELECT 1 FROM interface_binding_sources b WHERE b.tenant_id = s.tenant_id
        AND b.interface_id = s.interface_id AND b.upstream_leg_id = s.step_leg_id) RETURNING s.step_leg_id)
    SELECT DISTINCT step_leg_id AS id FROM dropped`, [tenant, id, inherited.map(d => d.output_leg_id), inherited.flatMap(d => d.step_leg_ids)]);
  if (dropped.length) await mg.query(`DELETE FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.id = ANY($3::uuid[])
    AND NOT EXISTS (SELECT 1 FROM interface_delivery_steps s WHERE s.tenant_id = l.tenant_id AND s.interface_id = l.interface_id AND s.step_leg_id = l.id)
    AND NOT EXISTS (SELECT 1 FROM interface_mapping_rules r WHERE r.tenant_id = l.tenant_id AND r.interface_id = l.interface_id AND r.applies_to_leg_id = l.id)
    AND NOT EXISTS (SELECT 1 FROM interface_mapping_fields f WHERE f.tenant_id = l.tenant_id AND f.interface_id = l.interface_id AND f.leg_id = l.id)`,
  [tenant, id, dropped.map(s => s.id)]);
}

/** A rule limited to a leg that goes is limited to none. */
const clearRuleLimits = (mg: EntityManager, tenant: string, id: string, gone: Set<string>) => mg.query(`UPDATE interface_mapping_rules
  SET applies_to_leg_id = NULL WHERE tenant_id = $1 AND interface_id = $2 AND applies_to_leg_id = ANY($3::uuid[])`, [tenant, id, [...gone]]);

/** The message of a rule whose references changed is a new revision. One history entry per rule. */
async function reviseRules(mg: EntityManager, tenant: string, audit: AuditContext,
  changes: { before: MappingRuleScope; after: MappingRuleScope }[], fields: FieldReference[], next: FieldReference[]): Promise<AuditEntry[]> {
  if (!changes.length) return [];
  await mg.query(`UPDATE interface_mapping_sets SET revision_number=revision_number+1, updated_at=clock_timestamp()
    WHERE tenant_id=$1 AND interface_id=$2 AND id=ANY($3::uuid[])`, [tenant, audit.parent.id, changes.map(c => c.before.mapping_set_id)]);
  const [was, now] = [fields, next].map(rows => groupBy(rows, f => f.rule_id));
  return changes.map(({ before, after }) => ({ ...audit, table: 'interface_mapping_rules', recordId: before.id, action: 'update',
    before: { ...before, field_legs: fieldLegs(was.get(before.id) ?? []) }, after: { ...after, field_legs: fieldLegs(now.get(before.id) ?? []) } }));
}

function legsEntry(audit: AuditContext, before: Flow, after: Flow): AuditEntry {
  const legs = (view: Flow) => view.legs.map(l => ({ ...l,
    flow_inputs: view.contributions.filter(p => p.output_leg_id === l.id && p.input_leg_id && p.evidence !== 'mapping').map(p => p.input_leg_id),
    flow_steps: view.deliveries.find(d => d.output_leg_id === l.id)?.step_leg_ids }));
  return { ...audit, table: 'interface_legs', recordId: audit.parent.id, action: 'update', before: legs(before), after: legs(after) };
}

// Common settings can change without rewriting a route, its contributions or its bindings.
export async function editSettings(mg: EntityManager, actor: InterfaceUsageReader, command: SettingsEdit,
  settings: ItOpsSettingsService, fingerprint?: string) {
  const tenant = actor.tenantId, id = command.interface_id;
  await treatmentAccess(mg, actor, true);
  const catalog = await settings.getSettingsForWrite(tenant, mg);
  if (!await lockInterfaceWriteScope(mg, tenant, [id])) throw new NotFoundException();
  const legs = await readEffectiveLegs(mg, tenant, [id], true);
  const leg = legs.find(l => l.id === command.leg_id);
  if (!leg || !Object.keys(command.settings).length) throw invalid();
  const catalogs = { trigger_type: catalog.interfaceTriggerTypes, integration_pattern: catalog.interfacePatterns, data_format: catalog.interfaceFormats };
  const next = { ...leg, ...command.settings };
  for (const k of Object.keys(catalogs) as (keyof typeof catalogs)[]) {
    if (next[k] !== leg[k] && !catalogs[k].some(o => o.code === next[k] && (!o.deprecated || legs.some(l => l[k] === o.code)))) throw invalid();
  }
  const preview = { fingerprint: createHash('sha256').update(stable({ tenant, user: actor.userId, command, leg })).digest('hex') };
  if (fingerprint === undefined) return preview;
  if (fingerprint !== preview.fingerprint) throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' });
  await mg.query(`UPDATE interface_legs SET trigger_type=$4, integration_pattern=$5, data_format=$6, job_name=$7
    WHERE tenant_id=$1 AND interface_id=$2 AND id=$3`,
  [tenant, id, leg.id, next.trigger_type, next.integration_pattern, next.data_format, next.job_name]);
  await touchUpdatedAt(mg, 'interfaces', id);
  await writeAuditLogs(mg, [{ table: 'interface_legs', recordId: id, action: 'update',
    parent: { table: 'interfaces', id }, userId: actor.userId, sourceRef: randomUUID(),
    before: legs, after: legs.map(l => l.id === next.id ? next : l) }]);
  return preview;
}

/** A local edit keeps the identity of the output. Only its incompatible
 * occurrences are retired. All other inputs, outputs and instances survive. */
export async function editFlow(mg: EntityManager, actor: InterfaceUsageReader, edit: FlowEdit,
  settings: ItOpsSettingsService, fingerprint?: string) {
  const tenant = actor.tenantId, id = edit.interface_id;
  const { leg_type: type, leg_id: key, source_application_id: source, target_application_id: target,
    from_relay_id: from, to_relay_id: to, input_ids: inputs } = edit;
  const also = edit.also ?? [];
  const pairs = [{ source_application_id: source, target_application_id: target }, ...also];
  await treatmentAccess(mg, actor, true);
  const catalog = await settings.getSettingsForWrite(tenant, mg);
  const apps = [...new Set([...pairs.flatMap(p => [p.source_application_id, p.target_application_id]), from, to].filter((x): x is string => !!x))];
  const { lock, network, graph, scope, before, fields, bindings } = await lockFlow(mg, actor, id, apps);
  const legs = new Map(graph.legs.map(l => [l.id, l]));
  const held = key ? legs.get(key) : undefined;
  const delivery = graph.deliveries.find(d => d.output_leg_id === key);
  const [left, right] = interfaceLegRoles[type];
  const changedRoute = held && held.leg_type !== type;
  if ((key && !held) || (changedRoute && (!delivery || right !== 'target'))
      || (left === 'source') !== !!source || (right === 'target') !== !!target
      || (left !== 'middleware' && from) || (right !== 'middleware' && to)
      || (edit.also && (key || type !== 'direct'))
      || (type !== 'load' && inputs.length) || new Set(inputs).size !== inputs.length
      || inputs.some(i => legs.get(i)?.leg_type !== 'extract')
      || (type === 'transform' && !!held === !!edit.output_ids)) throw invalid();
  // Editing the inverse side changes only the links of this extraction. A mapping
  // is already evidence for an input and must never become a manual declaration.
  const currentOutputs = new Set(graph.deliveries.filter(d => key && d.input_leg_ids.includes(key)).map(d => d.output_leg_id));
  if (edit.output_ids && (!['extract', 'transform'].includes(type) || (type === 'transform' && !edit.output_ids.length)
    || new Set(edit.output_ids).size !== edit.output_ids.length
    || edit.output_ids.some(o => legs.get(o)?.leg_type !== 'load'))) throw invalid();
  const outputs = type === 'extract' ? edit.output_ids : undefined;
  if (outputs && scope.proofs.some(p => inFlow(p) && p.input_leg_id === key && !outputs.includes(p.output_leg_id))) throw invalid();
  const catalogs = { trigger_type: catalog.interfaceTriggerTypes, integration_pattern: catalog.interfacePatterns, data_format: catalog.interfaceFormats };
  // A route edit leaves existing settings alone. A new leg has only those given: nothing is chosen for the person.
  const value = (key: keyof typeof catalogs) => {
    const kept = held?.[key] ?? LEG_VALUE_NOT_SET;
    const chosen = edit[key] ?? kept;
    if (chosen !== kept && !catalogs[key].some(o => o.code === chosen && !o.deprecated)) throw invalid();
    return chosen;
  };
  const spec = [value('trigger_type'), value('integration_pattern'), value('data_format'),
    edit.job_name === undefined ? held?.job_name ?? null : edit.job_name];
  const eligible = await mg.query<Array<{ id: string; etl_enabled: boolean }>>(`SELECT id, etl_enabled FROM applications
    WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id`, [tenant, apps]);
  const relays = [...new Set([from, to].filter((x): x is string => !!x))];
  if (eligible.length !== apps.length || eligible.some(a => relays.includes(a.id) && !a.etl_enabled)) throw invalid();
  const label = edit.flow_label?.trim() || null;
  if (new Set(pairs.map(p => `${p.source_application_id}:${p.target_application_id}`)).size !== pairs.length
    || graph.legs.some(l => l.id !== key && l.leg_type === type && type !== 'transform' && (l.flow_label ?? null) === label
      && pairs.some(p => l.source_application_id === p.source_application_id && l.target_application_id === p.target_application_id))) throw invalid();
  const switching = !!held && (changedRoute || source !== held.source_application_id || target !== held.target_application_id
    || from !== held.from_relay_id || to !== held.to_relay_id);
  // An output that becomes direct leaves the processing that only it used, and the input that fed it alone.
  const gone = new Set(!changedRoute ? [] : [...ownSteps(scope.steps, key!), ...(type !== 'direct' ? [] : delivery!.input_leg_ids
    .filter(i => !graph.deliveries.some(d => d.output_leg_id !== key && d.input_leg_ids.includes(i))))]);
  const next: Ends[] = [...graph.legs.filter(l => l.id !== key && !gone.has(l.id)), ...pairs.map(p => ({ ...p, leg_type: type })),
    // The input this output gets when it leaves its direct route.
    ...(held && changedRoute && type === 'load' ? [{ leg_type: 'extract', source_application_id: held.source_application_id }] : [])];
  const header = flowHeader(next);
  if (switching) await assertRestrictionFollowsApplications(mg, tenant, id, before, header,
    { before: endsOf(graph.legs), after: endsOf(next) });
  const affected = new Set(fields.filter(f => f.leg_id === key && f.side === 'target').map(f => f.rule_id));
  const proofIds = new Set(scope.proofs.filter(p => inFlow(p) && p.output_leg_id === key).map(p => p.input_leg_id));
  if (type === 'load' && [...proofIds].some(i => !inputs.includes(i))) throw invalid();
  const addInput = changedRoute && type === 'load' && !inputs.length;
  if (changedRoute) {
    // A many-to-one calculation cannot silently become a direct copy.
    if (type === 'direct' && (delivery!.input_leg_ids.length > 1 || delivery!.input_leg_ids.some(i =>
      legs.get(i)?.source_application_id !== source))) throw invalid();
    if (type === 'load') {
      const matching = graph.legs.filter(l => l.leg_type === 'extract' && l.source_application_id === held.source_application_id);
      if (addInput ? matching.length || !held.source_application_id : inputs.length !== 1 || !matching.some(l => l.id === inputs[0])) throw invalid();
    }
    for (const f of fields) {
      if (f.side === 'place' && (f.leg_id === key || (affected.has(f.rule_id) && delivery!.step_leg_ids.includes(f.leg_id) && !gone.has(f.leg_id)))) throw invalid();
      if (affected.has(f.rule_id) && f.side === 'source' && type === 'direct' && legs.get(f.leg_id)?.source_application_id !== source) throw invalid();
    }
  }
  const removed = bindings.filter(b => (switching && b.interface_leg_id === key) || gone.has(b.interface_leg_id));
  if (removed.some(b => b.interface_leg_id === key
    && scope.choices.some(c => c.upstream_binding_id === b.id))) throw invalid();
  if (switching) {
    const local = { ...held, leg_type: type, from_role: left, to_role: right, source_application_id: source, target_application_id: target };
    const added = { ...held, id: 'new', leg_type: 'extract', from_role: 'source', to_role: 'middleware', target_application_id: null };
    const pairsLeft = declaredPairs(graph, id).filter(p => !gone.has(p.input_leg_id)
      && (type === 'load' ? p.output_leg_id !== key : !outputs || p.input_leg_id !== key));
    const pair = (input_leg_id: string, output_leg_id: string) => ({ interface_id: id, input_leg_id, output_leg_id, historical: false });
    await assertInstancesFollowFlow(mg, tenant, { id, route: header.integration_route_type,
      source_application_id: header.source_application_id, target_application_id: header.target_application_id,
      proofs: scope.proofs.filter(p => !gone.has(p.input_leg_id)),
      legs: [...graph.legs.filter(l => l.id !== key && !gone.has(l.id)), local, ...(addInput ? [added] : [])] as LocalLeg[],
      declarations: [...pairsLeft, ...(type === 'load' ? (addInput ? ['new'] : inputs).map(i => pair(i, key!)) : []), ...(outputs ?? []).map(o => pair(key!, o))],
    }, { bindings: new Set(removed.map(b => b.id)), instances: new Set() });
  }
  const links = await readConnectionLinks(mg, tenant, { bindingIds: removed.map(b => b.id) });
  requireNetworkAccess(network, links.length > 0 || await serverJobsGone(mg, tenant, droppedJobs(removed)));
  const limited = (r: MappingRuleScope) => !!r.applies_to_leg_id && gone.has(r.applies_to_leg_id);
  const moved = changedRoute ? scope.rules.filter(r => affected.has(r.id) || limited(r) || fields.some(f => f.rule_id === r.id && gone.has(f.leg_id))) : [];
  const movedIds = new Set(moved.map(r => r.id));
  const lost = await jobsLost(mg, tenant, droppedJobs(removed, graph.legs), new Set());
  const preview = {
    fingerprint: createHash('sha256').update(stable({ tenant, user: actor.userId, edit, before, graph, scope, fields, bindings, links, lost })).digest('hex'),
    removed: removed.map(b => b.environment), links: links.length, rules: moved.map(r => r.title),
    ...(lost.length ? { lost_jobs: lost } : {}),
  };
  if (fingerprint === undefined) return preview;
  if (!fingerprint) throw invalid();
  if (fingerprint !== preview.fingerprint) throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' });
  const legId = key ?? randomUUID();
  const audit = { sourceRef: randomUUID(), userId: actor.userId, parent: { table: 'interfaces' as const, id } };
  const entries: AuditEntry[] = removed.map(b => ({ ...audit, table: 'interface_bindings', recordId: b.id, action: 'delete', before: { ...b, jobs: jobRefs(b.jobs) }, after: null }));
  const released = await watchJobs(mg, tenant, { bindingIds: removed.map(b => b.id) });
  await initializeInterfaceRoutes(mg, tenant, [id]);
  if (removed.length) {
    await mg.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])',
      [tenant, id, removed.map(b => b.id)]);
    entries.push(...await released({ userId: actor.userId, sourceRef: audit.sourceRef }));
    await dropUnboundMessageLists(mg, tenant, [id]);
  }
  if (changedRoute) {
    await mg.query('DELETE FROM interface_delivery_steps WHERE tenant_id = $1 AND interface_id = $2 AND output_leg_id = $3', [tenant, id, key]);
    await mg.query('DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND interface_id = $2 AND rule_id = ANY($3::uuid[])', [tenant, id, [...movedIds]]);
    if (gone.size) {
      await clearRuleLimits(mg, tenant, id, gone);
      await mg.query('DELETE FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])', [tenant, id, [...gone]]);
    }
  }
  const sameInputs = type === 'load' && delivery && !changedRoute
    && stable([...inputs].sort()) === stable([...delivery.input_leg_ids].sort());
  if (held?.leg_type === 'load' && !sameInputs) await mg.query(`DELETE FROM interface_leg_contributions
    WHERE tenant_id = $1 AND interface_id = $2 AND output_leg_id = $3`, [tenant, id, key]);
  if (relays.length) await mg.query(`INSERT INTO interface_middleware_applications(tenant_id, interface_id, application_id)
    SELECT $1, $2, unnest($3::uuid[]) ON CONFLICT DO NOTHING`, [tenant, id, relays]);
  const nextOrder = Math.max(0, ...graph.legs.map(l => l.order_index)) + 1;
  const selected = addInput ? [randomUUID()] : inputs;
  if (addInput) {
    // The original direct transfer provided its own source. Split it once,
    // keeping the delivery id and every field reference on that delivery.
    await mg.query(`INSERT INTO interface_legs(tenant_id, interface_id, id, leg_type, from_role, to_role,
      source_application_id, to_relay_id, trigger_type, integration_pattern, data_format, order_index)
      VALUES ($1,$2,$3,'extract','source','middleware',$4,$5,$6,$7,$8,$9)`, [tenant, id, selected[0],
      held.source_application_id, from, held.trigger_type, held.integration_pattern, held.data_format, nextOrder]);
  }
  const values = [tenant, id, legId, type, left, right, source, target, from, to, label,
    // The existing database constraint still requires a non-null marker on local loads.
    type === 'load' ? false : null, ...spec];
  if (held) {
    await mg.query(`UPDATE interface_legs SET leg_type=$4, from_role=$5, to_role=$6,
      source_application_id=$7, target_application_id=$8, from_relay_id=$9, to_relay_id=$10, flow_label=$11,
      sources_confirmed=$12, trigger_type=$13, integration_pattern=$14, data_format=$15, job_name=$16
      WHERE tenant_id=$1 AND interface_id=$2 AND id=$3`, values);
  } else {
    await mg.query(`INSERT INTO interface_legs(tenant_id, interface_id, id, leg_type, from_role, to_role, source_application_id,
      target_application_id, from_relay_id, to_relay_id, flow_label, sources_confirmed, trigger_type, integration_pattern, data_format, job_name, order_index)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, [...values, nextOrder]);
    // The other pairs copy the leg just written: same label, same settings, next positions.
    if (also.length) await mg.query(`INSERT INTO interface_legs(tenant_id, interface_id, leg_type, from_role, to_role, source_application_id,
      target_application_id, flow_label, trigger_type, integration_pattern, data_format, job_name, order_index)
      SELECT l.tenant_id, l.interface_id, l.leg_type, l.from_role, l.to_role, p.source, p.target,
        l.flow_label, l.trigger_type, l.integration_pattern, l.data_format, l.job_name, l.order_index + p.position
        FROM interface_legs l CROSS JOIN unnest($4::uuid[], $5::uuid[]) WITH ORDINALITY AS p(source, target, position)
       WHERE l.tenant_id=$1 AND l.interface_id=$2 AND l.id=$3`,
    [tenant, id, legId, also.map(p => p.source_application_id), also.map(p => p.target_application_id)]);
  }
  // An input checked only because a rule uses it stays evidence, not a declaration.
  const declared = selected.filter(i => !proofIds.has(i) || scope.declarations.some(d => d.input_leg_id === i && d.output_leg_id === key));
  if (!sameInputs && declared.length) await mg.query(`INSERT INTO interface_leg_contributions(tenant_id, interface_id, output_leg_id, input_leg_id)
    SELECT $1,$2,$3,unnest($4::uuid[])`, [tenant, id, legId, declared]);
  if (outputs) {
    const dropped = [...currentOutputs].filter(o => !outputs.includes(o));
    const added = outputs.filter(o => !currentOutputs.has(o));
    if (dropped.length) await mg.query(`DELETE FROM interface_leg_contributions
      WHERE tenant_id=$1 AND interface_id=$2 AND input_leg_id=$3 AND output_leg_id=ANY($4::uuid[])`,
    [tenant, id, legId, dropped]);
    if (added.length) await mg.query(`INSERT INTO interface_leg_contributions(tenant_id, interface_id, input_leg_id, output_leg_id)
      SELECT $1,$2,$3,unnest($4::uuid[])`, [tenant, id, legId, added]);
  }
  await dropTemplateSteps(mg, tenant, id, graph.deliveries);
  if (type === 'transform' && edit.output_ids) await mg.query(`INSERT INTO interface_delivery_steps(tenant_id, interface_id, output_leg_id, step_leg_id, position)
    SELECT $1,$2,o,$4,(SELECT coalesce(max(position),-1)+1 FROM interface_delivery_steps
      WHERE tenant_id=$1 AND interface_id=$2 AND output_leg_id=o) FROM unnest($3::uuid[]) o`, [tenant, id, edit.output_ids, legId]);
  const joined = type === 'load' && (!held || changedRoute) ? relaySteps(graph, from, key) : [];
  if (joined.length) await mg.query(`INSERT INTO interface_delivery_steps(tenant_id, interface_id, output_leg_id, step_leg_id, position)
    SELECT $1,$2,$3,step,position-1 FROM unnest($4::uuid[]) WITH ORDINALITY AS s(step, position)`, [tenant, id, legId, joined]);
  if (moved.length) {
    const references = fields.filter(f => movedIds.has(f.rule_id)
      && (!gone.has(f.leg_id) || (f.side === 'source' && affected.has(f.rule_id)))).map(f => f.side === 'place' || !affected.has(f.rule_id) ? f :
      f.side === 'source' && type === 'load' ? { ...f, leg_type: 'extract', leg_id: selected[0] } : { ...f, leg_type: type, leg_id: legId });
    await insertFieldReferences(mg, tenant, references);
    entries.push(...await reviseRules(mg, tenant, audit, moved.map(r => ({ before: r, after: limited(r) ? { ...r, applies_to_leg_id: null } : r })), fields, references));
  }
  const middlewareDropped = changedRoute && type === 'direct' ? await dropUnusedMiddleware(mg, tenant, id) : [];
  entries.push(...await writeHeader(mg, tenant, before, header, audit, middlewareDropped));
  await lock.checkDuplicates();
  await touchUpdatedAt(mg, 'interfaces', id);
  entries.push(legsEntry(audit, graph, await readFlow(mg, actor, id)));
  await writeAuditLogs(mg, entries);
  if (links.length) await writeConnectionLinkEffects(mg, tenant, { removed: links }, actor.userId, audit);
  return { ...preview, leg_id: legId };
}

/** The jobs that the flows removed leave, with the leg of each flow. */
const droppedJobs = (removed: Binding[], legs: Flow['legs'] = []) =>
  removed.map(b => ({ id: b.id, leg: legs.find(l => l.id === b.interface_leg_id), dropped: b.jobs }));

/** An input or an output the interface no longer has, with what only it used. Everything else stays: the
 * inputs it consumed, the outputs it fed, the messages and their rules, a shared definition and its
 * configurations. A rule is no longer assigned to anything, unless its output has another input. */
export async function removeLeg(mg: EntityManager, actor: InterfaceUsageReader, command: LegRemoval, fingerprint?: string) {
  const tenant = actor.tenantId, id = command.interface_id;
  await treatmentAccess(mg, actor, true);
  const { lock, network, graph, scope, before, fields, bindings } = await lockFlow(mg, actor, id);
  // An old interface can name its applications in the header alone: they are the ends of its legs.
  const legs = graph.legs.map(l => ({ ...l,
    source_application_id: l.source_application_id ?? (l.from_role === 'source' ? before.source_application_id : null),
    target_application_id: l.target_application_id ?? (l.to_role === 'target' ? before.target_application_id : null) }));
  const held = legs.find(l => l.id === command.leg_id);
  if (!held || !['extract', 'load', 'direct'].includes(held.leg_type)) throw invalid();
  const gone = new Set([held.id, ...ownSteps(scope.steps, held.id)]);
  const rest = legs.filter(l => !gone.has(l.id));
  if (!['extract', 'load'].every(end => rest.some(l => l.leg_type === end || l.leg_type === 'direct'))) {
    throw new BadRequestException({ code: 'INTERFACE_FLOW_LAST_END' });
  }
  const header = flowHeader(rest);
  await assertRestrictionFollowsApplications(mg, tenant, id, before, header, { before: endsOf(legs), after: endsOf(rest) });

  const removed = bindings.filter(b => gone.has(b.interface_leg_id));
  const removedIds = new Set(removed.map(b => b.id));
  const links = await readConnectionLinks(mg, tenant, { bindingIds: [...removedIds] });
  requireNetworkAccess(network, links.length > 0 || await serverJobsGone(mg, tenant, droppedJobs(removed)));
  const state = await readDuplicateState(mg, tenant, [id]);
  if (duplicateAfter(state, {
    ...state,
    parents: state.parents.map(p => ({ ...p, excluded_leg_ids: p.excluded_leg_ids.filter(l => !gone.has(l)) })),
    usages: state.usages.filter(b => !removedIds.has(b.id)),
    links: state.links.filter(l => !l.interface_binding_id || !removedIds.has(l.interface_binding_id)),
    choices: state.choices.filter(c => !removedIds.has(c.output_binding_id) && !gone.has(c.upstream_leg_id)),
  })) throw new BadRequestException(duplicatePath);
  const instances = await mg.query<Array<{ id: string; environment: string; name: string | null }>>(
    'SELECT * FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [tenant, id]);
  const excluded = new Map(scope.exclusions.map(x => [x.instance_id, x.leg_ids]));
  const kept = (legIds: string[]) => legIds.filter(l => !gone.has(l));
  // As `cleanup` decides below: a last binding went, and nothing says what the instance leaves out.
  const emptied = instances.filter(p => removed.some(b => b.interface_instance_id === p.id)
    && !bindings.some(b => b.interface_instance_id === p.id && !removedIds.has(b.id)) && !kept(excluded.get(p.id) ?? []).length);
  const byRule = groupBy(fields, f => f.rule_id);
  const named = (r: MappingRuleScope, side?: FieldReference['side']) => !!byRule.get(r.id)?.some(f => gone.has(f.leg_id) && (!side || f.side === side));
  const limited = (r: MappingRuleScope) => !!r.applies_to_leg_id && gone.has(r.applies_to_leg_id);
  const fed = new Set(graph.deliveries.filter(d => d.input_leg_ids.some(i => !gone.has(i))).map(d => d.output_leg_id));
  const unfedRule = (r: MappingRuleScope) => named(r, 'source') && !byRule.get(r.id)!.some(f => f.side === 'target' && fed.has(f.leg_id));
  const rules = scope.rules.filter(r => named(r) || limited(r));
  // Without its output, its limit or any input, a rule keeps no reference. Else only the source removed is missing.
  const unassigned = new Set(rules.filter(r => limited(r) || named(r, 'target') || unfedRule(r)).map(r => r.id));
  const references = fields.filter(f => !gone.has(f.leg_id) && !unassigned.has(f.rule_id));
  await assertInstancesFollowFlow(mg, tenant, { id, route: header.integration_route_type,
    source_application_id: header.source_application_id, target_application_id: header.target_application_id, legs: rest,
    declarations: declaredPairs(graph, id).filter(p => !gone.has(p.input_leg_id) && !gone.has(p.output_leg_id)),
    proofs: scope.proofs.filter(p => !unassigned.has(p.rule_id) && !gone.has(p.input_leg_id)),
  }, { bindings: removedIds, instances: new Set(emptied.map(p => p.id)) });
  const carried = (links: typeof graph.messages.links) => new Set(links.map(l => l.mapping_set_id));
  const carriedBefore = carried(graph.messages.links), carriedAfter = carried(graph.messages.links.filter(l => !gone.has(l.output_leg_id)));
  const via = graph.deliveries.filter(d => d.route !== 'direct');
  const others = via.filter(d => d.output_leg_id !== held.id);
  const was = new Set(via.flatMap(d => d.input_leg_ids)), now = new Set(others.flatMap(d => d.input_leg_ids));
  const lost = await jobsLost(mg, tenant, droppedJobs(removed, graph.legs), new Set());
  const preview = {
    fingerprint: createHash('sha256').update(stable({ tenant, user: actor.userId, command, before, graph, scope, fields, bindings, links,
      state, instances, lost })).digest('hex'),
    removed: removed.map(b => b.environment), links: links.length,
    ...(lost.length ? { lost_jobs: lost } : {}),
    // The rules of a removed output are not listed: their message says it.
    rules: rules.filter(r => limited(r) || (named(r, 'source') && !named(r, 'target'))).map(r => r.title),
    messages: graph.messages.items.filter(m => carriedBefore.has(m.id) && !carriedAfter.has(m.id)).map(m => m.name),
    unfed: others.filter(d => d.input_leg_ids.length && d.input_leg_ids.every(i => i === held.id)).map(d => d.output_leg_id),
    unused: rest.filter(l => was.has(l.id) && !now.has(l.id)).map(l => l.id),
    emptied: emptied.map(p => ({ id: p.id, environment: p.environment, name: p.name })),
  };
  if (fingerprint === undefined) return preview;
  if (!fingerprint) throw invalid();
  if (fingerprint !== preview.fingerprint) throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' });

  const audit = { sourceRef: randomUUID(), userId: actor.userId, parent: { table: 'interfaces' as const, id } };
  await mg.query(`DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND interface_id = $2
    AND (leg_id = ANY($3::uuid[]) OR rule_id = ANY($4::uuid[]))`, [tenant, id, [...gone], [...unassigned]]);
  await clearRuleLimits(mg, tenant, id, gone);
  // The bindings, their jobs, network links, contributions, steps, choices, exclusions and message links follow their leg by key.
  const released = await watchJobs(mg, tenant, { bindingIds: [...removedIds] });
  await mg.query('DELETE FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])', [tenant, id, [...gone]]);
  await dropTemplateSteps(mg, tenant, id, others);
  const middlewareDropped = await dropUnusedMiddleware(mg, tenant, id);

  const withSources = (b: Binding, choices: typeof scope.choices) => {
    const sources = choices.filter(c => c.output_binding_id === b.id).map(c => ({ leg: c.upstream_leg_id, binding: c.upstream_binding_id }));
    return { ...b, jobs: jobRefs(b.jobs), ...(sources.length ? { upstream_sources: sources } : {}) };
  };
  const unanswered = new Set(scope.choices.filter(c => gone.has(c.upstream_leg_id)).map(c => c.output_binding_id));
  const entries: AuditEntry[] = [
    ...removed.map(b => ({ ...audit, table: 'interface_bindings', recordId: b.id, action: 'delete', before: withSources(b, scope.choices), after: null })),
    ...await released({ userId: actor.userId, sourceRef: audit.sourceRef }),
    // A choice belongs to the output that made it.
    ...bindings.filter(b => unanswered.has(b.id) && !removedIds.has(b.id)).map(b => ({ ...audit, table: 'interface_bindings', recordId: b.id, action: 'update',
      before: withSources(b, scope.choices), after: withSources(b, scope.choices.filter(c => !gone.has(c.upstream_leg_id))) })),
    ...instances.filter(p => !emptied.includes(p) && excluded.get(p.id)?.some(l => gone.has(l))).map(p => ({ ...audit, table: 'interface_instances', recordId: p.id, action: 'update',
      before: { ...p, excluded_leg_ids: excluded.get(p.id)! }, after: { ...p, excluded_leg_ids: kept(excluded.get(p.id)!) } })),
    ...await reviseRules(mg, tenant, audit, rules.map(r => ({ before: r, after: limited(r) ? { ...r, applies_to_leg_id: null } : r })), fields, references),
    ...await writeHeader(mg, tenant, before, header, audit, middlewareDropped),
  ];
  await lock.cleanup(actor.userId, 'leg_removed', { sourceRef: audit.sourceRef });
  await touchUpdatedAt(mg, 'interfaces', id);
  entries.push(legsEntry(audit, graph, await readFlow(mg, actor, id)));
  await writeAuditLogs(mg, entries);
  if (links.length) await writeConnectionLinkEffects(mg, tenant, { removed: links }, actor.userId, audit);
  return preview;
}
