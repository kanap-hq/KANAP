import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs, type AuditEntry } from '../audit/audit.service';
import { moduleRightRequired } from '../auth/module-right-required';
import { initializeInterfaceRoutes } from '../common/interface-route-backfill';
import { UUID_RE } from '../common/relations/relation-target';
import { touchUpdatedAt } from '../common/updated-at-trigger';
import { readConnectionLinks, writeConnectionLinkEffects } from '../interface-bindings/connection-link-effects';
import { stable } from '../interface-bindings/interface-instance-commands.service';
import { treatmentAccess, treatmentScope } from '../interface-bindings/interface-treatment-reuse';
import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { assertRestrictionFollowsApplications, lockInterfaceWriteScope } from './interface-companies';
import { describeDeliveries, groupBy, inFlow, readDeliveryRoutes } from './interface-deliveries';
import type { FlowEdit, SettingsEdit } from './interface-editor-command';
import { lockInterfaceInstances } from './interface-instance-write';
import { fieldLegs, insertFieldReferences, readFieldReferences } from './interface-mapping-fields';
import { dropUnboundMessageLists, messageCatalog } from './interface-messages';
import { readDeclaredMiddleware } from './interface-middleware';
import { interfaceLegRoles, readEffectiveLegs } from './interface-usage-read';
import type { InterfaceUsageReader } from './services/interfaces-base.service';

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
  const usages = await mg.query(`SELECT interface_leg_id, bool_or(shared_config_id IS NOT NULL) AS reused
    FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 GROUP BY interface_leg_id`, [tenant, id]);
  const reused = new Set(usages.filter((b: { reused: boolean }) => b.reused).map((b: { interface_leg_id: string }) => b.interface_leg_id));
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
      source_name: names.get(source), target_name: names.get(target), reused: reused.has(l.id) };
  });
  return { ...graph, middleware, legs, messages: await messageCatalog(mg, tenant, id, routes.messageLinks) };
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
  if (!leg || leg.shared_leg_id || !Object.keys(command.settings).length) throw invalid();
  const catalogs = { trigger_type: catalog.interfaceTriggerTypes, integration_pattern: catalog.interfacePatterns, data_format: catalog.interfaceFormats };
  const next = { ...leg, ...command.settings };
  for (const k of Object.keys(catalogs) as (keyof typeof catalogs)[]) {
    if (next[k] !== leg[k] && !catalogs[k].some(o => o.code === next[k] && (!o.deprecated || legs.some(l => l[k] === o.code)))) throw invalid();
  }
  const preview = { fingerprint: createHash('sha256').update(stable({ tenant, user: actor.userId, command, leg })).digest('hex') };
  if (fingerprint === undefined) return preview;
  if (fingerprint !== preview.fingerprint) throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' });
  await mg.query(`UPDATE interface_legs SET trigger_type=$4, integration_pattern=$5, data_format=$6, job_name=$7
    WHERE tenant_id=$1 AND interface_id=$2 AND id=$3 AND shared_leg_id IS NULL`,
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
  if (!await lockInterfaceWriteScope(mg, tenant, [id], { applicationIds: apps })) throw new NotFoundException();
  const lock = await lockInterfaceInstances(mg, tenant, [id], { occurrences: true, checkDuplicates: true, lockLinks: true });
  const network = await treatmentAccess(mg, actor, true);
  const graph = await readFlow(mg, actor, id);
  const scope = await treatmentScope(mg, tenant, [id]);
  const legs = new Map(graph.legs.map(l => [l.id, l]));
  const held = key ? legs.get(key) : undefined;
  const delivery = graph.deliveries.find(d => d.output_leg_id === key);
  const [left, right] = interfaceLegRoles[type];
  const changedRoute = held && held.leg_type !== type;
  if ((key && !held) || held?.shared_leg_id || (changedRoute && (!delivery || right !== 'target'))
      || (left === 'source') !== !!source || (right === 'target') !== !!target
      || (left !== 'middleware' && from) || (right !== 'middleware' && to)
      || (edit.also && (key || type !== 'direct'))
      || (type !== 'load' && inputs.length) || new Set(inputs).size !== inputs.length
      || inputs.some(i => legs.get(i)?.leg_type !== 'extract')
      || (type === 'transform' && !held && (!edit.output_id || legs.get(edit.output_id)?.leg_type !== 'load'))
      || (edit.output_id && (held || type !== 'transform'))) throw invalid();
  // Editing the inverse side changes only the links of this extraction. A mapping
  // is already evidence for an input and must never become a manual declaration.
  const currentOutputs = new Set(graph.deliveries.filter(d => key && d.input_leg_ids.includes(key)).map(d => d.output_leg_id));
  const outputs = edit.output_ids;
  if (outputs && (type !== 'extract' || new Set(outputs).size !== outputs.length
    || outputs.some(o => legs.get(o)?.leg_type !== 'load')
    || scope.proofs.some(p => inFlow(p) && p.input_leg_id === key && !outputs.includes(p.output_leg_id))
    || graph.legs.some(l => l.leg_type === 'load' && l.shared_leg_id && currentOutputs.has(l.id) !== outputs.includes(l.id)))) {
    throw invalid();
  }
  const catalogs = { trigger_type: catalog.interfaceTriggerTypes, integration_pattern: catalog.interfacePatterns, data_format: catalog.interfaceFormats };
  // A route edit leaves existing settings alone. New transfers use the catalog defaults.
  const value = (key: keyof typeof catalogs) => {
    const local = type === 'transform' && from === to && key !== 'trigger_type';
    const options = catalogs[key].filter(o => !o.deprecated);
    const na = local ? options.find(o => /^n\/?a$/i.test(o.code) || /^n\/a$/i.test(o.label)) : undefined;
    const chosen = edit[key] ?? held?.[key] ?? na?.code ?? options[0]?.code;
    if (!chosen || (chosen !== held?.[key] && !catalogs[key].some(o => o.code === chosen && !o.deprecated))) throw invalid();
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
  // Keep the historical header usable for a single delivery. Never select
  // a representative among several applications or several routes.
  const [before] = await mg.query(`SELECT source_application_id, target_application_id, integration_route_type
    FROM interfaces WHERE tenant_id=$1 AND id=$2`, [tenant, id]);
  const unchanged = graph.legs.filter(l => l.id !== key);
  const sources = new Set([...pairs.map(p => p.source_application_id), ...unchanged.map(l => l.source_application_id)].filter(Boolean));
  if (type === 'load' && changedRoute) sources.add(held.source_application_id);
  const targets = new Set([...pairs.map(p => p.target_application_id), ...unchanged.map(l => l.target_application_id)].filter(Boolean));
  const routes = new Set([...unchanged.map(l => l.leg_type), type].filter(k => k === 'load' || k === 'direct'));
  const header = {
    source_application_id: sources.size === 1 ? [...sources][0] : null,
    target_application_id: targets.size === 1 ? [...targets][0] : null,
    integration_route_type: routes.size !== 1 ? null : routes.has('direct') ? 'direct' : 'via_middleware',
  };
  const changeHeader = stable(before) !== stable(header);
  if (switching) await assertRestrictionFollowsApplications(mg, tenant, id, before, header, {
    before: graph.legs.flatMap(l => [l.source_application_id, l.target_application_id]),
    after: [...sources, ...targets],
  });
  const fields = await readFieldReferences(mg, tenant, [id]);
  const grouped = groupBy(fields, f => f.rule_id);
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
      if (f.side === 'place' && (f.leg_id === key || (affected.has(f.rule_id) && delivery!.step_leg_ids.includes(f.leg_id)))) throw invalid();
      if (affected.has(f.rule_id) && f.side === 'source' && type === 'direct' && legs.get(f.leg_id)?.source_application_id !== source) throw invalid();
    }
  }
  const bindings = await mg.query<Array<{ id: string; interface_leg_id: string; shared_config_id: string | null; environment: string }>>(
    'SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [tenant, id]);
  const removed = bindings.filter(b => switching && b.interface_leg_id === key);
  if (removed.some(b => b.shared_config_id || scope.choices.some(c => c.upstream_binding_id === b.id))) throw invalid();
  const links = await readConnectionLinks(mg, tenant, { bindingIds: removed.map(b => b.id) });
  if (links.length && !network) throw moduleRightRequired('infrastructure', 'reader');
  const moved = changedRoute ? scope.rules.filter(r => affected.has(r.id)) : [];
  const preview = {
    fingerprint: createHash('sha256').update(stable({ tenant, user: actor.userId, edit, before, graph, scope, fields, bindings, links })).digest('hex'),
    removed: removed.map(b => b.environment), links: links.length, rules: moved.map(r => r.title),
    route_changed: !!switching, adds_input: !!addInput,
  };
  if (fingerprint === undefined) return preview;
  if (!fingerprint) throw invalid();
  if (fingerprint !== preview.fingerprint) throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' });
  const legId = key ?? randomUUID();
  const audit = { sourceRef: randomUUID(), userId: actor.userId, parent: { table: 'interfaces' as const, id } };
  const entries: AuditEntry[] = removed.map(b => ({ ...audit, table: 'interface_bindings', recordId: b.id, action: 'delete', before: b, after: null }));
  await initializeInterfaceRoutes(mg, tenant, [id]);
  if (removed.length) {
    await mg.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])',
      [tenant, id, removed.map(b => b.id)]);
    await dropUnboundMessageLists(mg, tenant, [id]);
  }
  if (changedRoute) {
    await mg.query('DELETE FROM interface_delivery_steps WHERE tenant_id = $1 AND interface_id = $2 AND output_leg_id = $3', [tenant, id, key]);
    await mg.query('DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND interface_id = $2 AND rule_id = ANY($3::uuid[])', [tenant, id, [...affected]]);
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
  // An output that leaves its historical pairs keeps the steps it showed. The transformation of the
  // old template that nothing names, binds or chooses was never one of them: it goes with those pairs.
  const inherited = graph.deliveries.filter(d => d.historical);
  if (inherited.length) await mg.query(`DELETE FROM interface_delivery_steps s
    WHERE s.tenant_id = $1 AND s.interface_id = $2 AND s.output_leg_id = ANY($3::uuid[]) AND NOT (s.step_leg_id = ANY($4::uuid[]))
      AND NOT EXISTS (SELECT 1 FROM interface_leg_contributions c WHERE c.tenant_id = s.tenant_id
        AND c.interface_id = s.interface_id AND c.output_leg_id = s.output_leg_id AND c.historical)
      AND NOT EXISTS (SELECT 1 FROM interface_binding_sources b WHERE b.tenant_id = s.tenant_id
        AND b.interface_id = s.interface_id AND b.upstream_leg_id = s.step_leg_id)`,
  [tenant, id, inherited.map(d => d.output_leg_id), inherited.flatMap(d => d.step_leg_ids)]);
  if (edit.output_id) await mg.query(`INSERT INTO interface_delivery_steps(tenant_id, interface_id, output_leg_id, step_leg_id, position)
    SELECT $1,$2,$3,$4,coalesce(max(position),-1)+1 FROM interface_delivery_steps
      WHERE tenant_id=$1 AND interface_id=$2 AND output_leg_id=$3`, [tenant, id, edit.output_id, legId]);
  if (moved.length) {
    const next = fields.filter(f => affected.has(f.rule_id)).map(f => f.side === 'place' ? f :
      f.side === 'source' && type === 'load' ? { ...f, leg_type: 'extract', leg_id: selected[0] } : { ...f, leg_type: type, leg_id: legId });
    await insertFieldReferences(mg, tenant, next);
    const byRule = groupBy(next, f => f.rule_id);
    await mg.query(`UPDATE interface_mapping_sets SET revision_number=revision_number+1, updated_at=clock_timestamp()
      WHERE tenant_id=$1 AND interface_id=$2 AND id=ANY($3::uuid[])`, [tenant, id, moved.map(r => r.mapping_set_id)]);
    for (const r of moved) entries.push({ ...audit, table: 'interface_mapping_rules', recordId: r.id, action: 'update',
      before: { ...r, field_legs: fieldLegs(grouped.get(r.id)!) }, after: { ...r, field_legs: fieldLegs(byRule.get(r.id)!) } });
  }
  if (changeHeader) {
    await mg.query(`UPDATE interfaces SET source_application_id=$3, target_application_id=$4, integration_route_type=$5
      WHERE tenant_id=$1 AND id=$2`, [tenant, id, header.source_application_id, header.target_application_id, header.integration_route_type]);
    entries.push({ ...audit, table: 'interfaces', recordId: id, action: 'update', before, after: header });
  }
  await lock.checkDuplicates();
  await touchUpdatedAt(mg, 'interfaces', id);
  const result = await readFlow(mg, actor, id);
  const auditLegs = (view: typeof graph) => view.legs.map(l => ({ ...l,
    flow_inputs: view.contributions.filter(p => p.output_leg_id === l.id && p.input_leg_id && p.evidence !== 'mapping').map(p => p.input_leg_id),
    flow_steps: view.deliveries.find(d => d.output_leg_id === l.id)?.step_leg_ids }));
  entries.push({ ...audit, table: 'interface_legs', recordId: id, action: 'update', before: auditLegs(graph), after: auditLegs(result) });
  await writeAuditLogs(mg, entries);
  if (links.length) await writeConnectionLinkEffects(mg, tenant, { removed: links }, actor.userId, audit);
  return preview;
}
