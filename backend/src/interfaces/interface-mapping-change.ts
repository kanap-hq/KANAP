import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs, type AuditEntry } from '../audit/audit.service';
import { stable } from '../interface-bindings/interface-instance-commands.service';
import { treatmentAccess, treatmentScope } from '../interface-bindings/interface-treatment-reuse';
import { lockInterfaceWriteScope } from './interface-companies';
import { describeDeliveries, groupBy, scopedProofs, inFlow, selectProof, type Proof } from './interface-deliveries';
import { lockInterfaceInstances } from './interface-instance-write';
import { assignFields, bindingPath, fieldLegs, insertFieldReferences, invalidReference, missesSource, readFieldReferences,
  type FieldLegs, type FieldReference } from './interface-mapping-fields';
import type { MappingEdit } from './interface-editor-command';
import { InterfaceMappingRule } from './interface-mapping-rule.entity';
import { readEffectiveLegs } from './interface-usage-read';
import type { InterfaceImpactAccess } from './interface-usage-impact';
import { ENVIRONMENTS } from './services/interfaces-base.service';

/** Internal only. A complete replacement names the legs for both arrays in order.
 * Assigning existing fields never rewrites their JSON. */
export type MappingDecision = { rule_id: string } & ({ remove: true } | {
  field_legs: FieldLegs;
  /** Multiple results from several origins require an explicit common decision. */
  same_inputs?: true;
  lifecycle?: 'active' | 'proposed' | 'deprecated' | 'retired';
  environment_scope?: string[] | null;
  applies_to_leg_id?: string | null;
});
type MappingChange = { interface_id: string; decisions: MappingDecision[]; edit?: MappingEdit };
type Pair = Pick<Proof, 'input_leg_id' | 'output_leg_id'>;
const pairKey = (p: Pair) => p.input_leg_id + ':' + p.output_leg_id;

function proofsFor(rule: Pick<InterfaceMappingRule, 'id' | 'interface_id' | 'lifecycle' | 'applies_to_leg_id' | 'environment_scope'>, rows: FieldReference[]): Proof[] {
  if (rule.lifecycle !== 'active') return [];
  const output = rows.find(r => r.leg_type === 'load' && r.side === 'target');
  if (!output) return [];
  const inputs = new Set(rows.filter(r => r.side === 'source').map(r => r.leg_id));
  return [...inputs].map(input_leg_id => ({ input_leg_id, output_leg_id: output.leg_id, rule_id: rule.id,
    interface_id: rule.interface_id, applies_to_leg_id: rule.applies_to_leg_id, environment_scope: rule.environment_scope }));
}

async function plan(mg: EntityManager, actor: InterfaceImpactAccess, command: MappingChange) {
  const tenant = actor.tenantId, id = command.interface_id;
  await treatmentAccess(mg, actor, true);
  if (!await lockInterfaceWriteScope(mg, tenant, [id])) throw new NotFoundException();
  await lockInterfaceInstances(mg, tenant, [id], { occurrences: true });
  await treatmentAccess(mg, actor, true);
  const local = await readEffectiveLegs(mg, tenant, [id], true);
  const legs = new Map(local.map(l => [l.id, l]));
  const rules = await mg.query<InterfaceMappingRule[]>(`SELECT * FROM interface_mapping_rules
    WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id FOR UPDATE`, [tenant, id]);
  const byId = new Map(rules.map(rule => [rule.id, rule]));
  const fields = await readFieldReferences(mg, tenant, [id]);
  const byRule = groupBy(fields, f => f.rule_id);
  const edit = command.edit;
  if (edit) {
    const [set] = await mg.query(`SELECT revision_number FROM interface_mapping_sets
      WHERE tenant_id = $1 AND interface_id = $2 AND id = $3 FOR UPDATE`, [tenant, id, edit.mapping_set_id]);
    if (!set || (edit.rule_id && byId.get(edit.rule_id)?.mapping_set_id !== edit.mapping_set_id)) throw invalidReference();
    if (edit.revision !== set.revision_number) throw new ConflictException({ code: 'edit_conflict' });
    const group = edit.value?.group_id;
    if (group && !(await mg.query(`SELECT id FROM interface_mapping_groups
        WHERE tenant_id = $1 AND interface_id = $2 AND mapping_set_id = $3 AND id = $4 FOR SHARE`,
    [tenant, id, edit.mapping_set_id, group])).length) throw invalidReference();
    if (!edit.rule_id && !edit.value) throw invalidReference();
  }
  const changed = new Set(command.decisions.map(d => d.rule_id));
  if (!changed.size || changed.size !== command.decisions.length) throw invalidReference();
  const updates = command.decisions.map(d => {
    const rule = byId.get(d.rule_id) ?? (edit && !edit.rule_id && edit.value
      ? { ...edit.value, id: d.rule_id, tenant_id: tenant, interface_id: id, mapping_set_id: edit.mapping_set_id }
      : null);
    if (!rule) throw invalidReference();
    const before = { ...rule, field_legs: fieldLegs(byRule.get(rule.id) ?? []) };
    if ('remove' in d) {
      if (d.remove !== true) throw invalidReference();
      return { before, after: null, rows: [] };
    }
    const after = { ...rule, ...edit?.value, field_legs: d.field_legs };
    if (d.lifecycle !== undefined) after.lifecycle = d.lifecycle;
    if (d.environment_scope !== undefined) after.environment_scope = d.environment_scope;
    if (d.applies_to_leg_id !== undefined) after.applies_to_leg_id = d.applies_to_leg_id;
    if (!['active', 'proposed', 'deprecated', 'retired'].includes(after.lifecycle)
      || (after.environment_scope !== null && (!Array.isArray(after.environment_scope) || !after.environment_scope.length
        || after.environment_scope.some(env => !ENVIRONMENTS.some(e => e === env))))
      || (after.applies_to_leg_id !== null && !legs.has(after.applies_to_leg_id))) throw invalidReference();
    if (edit?.value) {
      // A route belongs to the message. Keep legacy provenance on edits, but never
      // choose a middleware or restrict the rule to a new leg from this editor.
      if ((after.applies_to_leg_id && after.applies_to_leg_id !== byId.get(rule.id)?.applies_to_leg_id)
        || (d.field_legs.place && d.field_legs.place !== before.field_legs.place)) throw invalidReference();
      if (!edit.field_legs) {
        const held = byRule.get(rule.id);
        // A rule that waits for an input can be renamed before somebody chooses it. Its references hold by position.
        const paths = (r: typeof after) => [r.source_bindings, r.target_bindings].map(fields => fields.map(bindingPath));
        if (held && (!missesSource(before, before.field_legs) || stable(paths(before)) !== stable(paths(after)))) throw invalidReference();
        if (!after.target_bindings.length || ![...after.source_bindings, ...after.target_bindings].every(bindingPath)) throw invalidReference();
        return { before, after: { ...after, field_legs: held ? before.field_legs : after.field_legs }, rows: held ?? [] };
      }
    }
    const rows = assignFields(after, d.field_legs, legs);
    if (d.field_legs.target.length > 1 && new Set(d.field_legs.source).size > 1 && !d.same_inputs) {
      throw new BadRequestException('Split targets that use different sources into separate rules.');
    }
    return { before, after, rows };
  });
  const scope = await treatmentScope(mg, tenant, [id]);
  const instances = await mg.query<Array<{ id: string; environment: string; legs: string[] }>>(`
    SELECT p.id, p.environment, array_agg(DISTINCT b.interface_leg_id ORDER BY b.interface_leg_id) AS legs
      FROM interface_instances p LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
     WHERE p.tenant_id = $1 AND p.interface_id = $2 GROUP BY p.id ORDER BY p.id`, [tenant, id]);
  // A pre-upgrade, untouched route may still carry an implicit historical pair.
  const [intf] = await mg.query('SELECT integration_route_type AS route FROM interfaces WHERE tenant_id = $1 AND id = $2', [tenant, id]);
  const { contributions } = describeDeliveries(intf, local, scope.declarations, scope.steps, []);
  const declared = new Set(contributions.flatMap(p => p.input_leg_id ? [pairKey({ ...p, input_leg_id: p.input_leg_id })] : []));
  if (edit?.value && edit.field_legs) {
    const target = edit.field_legs.target[0];
    if (target !== updates[0].before.field_legs.target[0]
      && !scope.messageLinks.some(l => l.mapping_set_id === edit.mapping_set_id && l.output_leg_id === target)) throw invalidReference();
  }
  const next = [...scope.proofs.filter(p => !changed.has(p.rule_id)),
    ...updates.flatMap(u => u.after ? proofsFor(u.after, u.rows).map(p => selectProof(p, u.before.mapping_set_id, scope.messageLinks)) : [])];
  function difference(previous: Proof[], current: Proof[]) {
    const held = new Set(previous.map(pairKey));
    return current.filter(pair => {
      const key = pairKey(pair);
      if (declared.has(key) || held.has(key)) return false;
      held.add(key);
      return true;
    }).map(({ input_leg_id, output_leg_id }) => ({ input_leg_id, output_leg_id }));
  }
  const effects = [null, ...instances].map(instance => {
    const applicable = (pairs: Proof[]) => instance ? scopedProofs(pairs, id, instance.environment,
      instance.legs.map(interface_leg_id => ({ interface_leg_id })), instance.id) : pairs.filter(inFlow);
    const was = applicable(scope.proofs), now = applicable(next);
    const added = difference(was, now), review = difference(now, was);
    return { instance_id: instance?.id ?? null, added, review };
  }).filter(e => e.added.length || e.review.length);
  const fingerprint = createHash('sha256').update(stable({
    tenant, user: actor.userId, command, intf, scope, local, fields, rules, instances,
  })).digest('hex');
  return { preview: { fingerprint, effects, rules: updates.map(u => ({ id: u.before.id, title: u.before.title })) }, updates };
}

export async function previewMappingChange(mg: EntityManager, actor: InterfaceImpactAccess, change: MappingChange) {
  return (await plan(mg, actor, change)).preview;
}

export async function applyMappingChange(mg: EntityManager, actor: InterfaceImpactAccess, change: MappingChange, fingerprint: string) {
  const { preview, updates } = await plan(mg, actor, change);
  if (!fingerprint) throw new BadRequestException('Confirm the mapping preview first.');
  if (fingerprint !== preview.fingerprint) throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' });
  const tenant = actor.tenantId, id = change.interface_id;
  const edit = change.edit;
  const creating = edit && !edit.rule_id;
  if (edit?.value) {
    if (creating) {
      const row = mg.create(InterfaceMappingRule, { ...edit.value, tenant_id: tenant, interface_id: id, mapping_set_id: edit.mapping_set_id });
      const { id: created } = await mg.save(row);
      const update = updates[0];
      update.before.id = created;
      update.after!.id = created;
      for (const field of update.rows) field.rule_id = created;
    } else {
      await mg.save(InterfaceMappingRule, { ...edit.value, id: edit.rule_id!, tenant_id: tenant,
        interface_id: id, mapping_set_id: edit.mapping_set_id, updated_at: new Date() });
    }
  }
  const ids = updates.map(u => u.before.id);
  await mg.query('DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND interface_id = $2 AND rule_id = ANY($3::uuid[])',
    [tenant, id, ids]);
  const removed = updates.filter(u => !u.after).map(u => u.before.id);
  if (removed.length) await mg.query('DELETE FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])',
    [tenant, id, removed]);
  const kept = updates.flatMap(u => u.after ? [{ id: u.after.id, lifecycle: u.after.lifecycle,
    applies_to_leg_id: u.after.applies_to_leg_id, environment_scope: u.after.environment_scope }] : []);
  if (!edit && kept.length) await mg.query(`UPDATE interface_mapping_rules r SET lifecycle = x.lifecycle, applies_to_leg_id = x.applies_to_leg_id,
    environment_scope = x.environment_scope, updated_at = clock_timestamp()
    FROM jsonb_to_recordset($3::jsonb) AS x(id uuid, lifecycle text, applies_to_leg_id uuid, environment_scope text[])
    WHERE r.tenant_id = $1 AND r.interface_id = $2 AND r.id = x.id`, [tenant, id, JSON.stringify(kept)]);
  await insertFieldReferences(mg, tenant, updates.flatMap(u => u.rows));
  await mg.query(`UPDATE interface_mapping_sets SET revision_number = revision_number + 1, updated_at = clock_timestamp()
    WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])`, [tenant, id, updates.map(u => u.before.mapping_set_id)]);
  const sourceRef = randomUUID();
  const audit = { parent: { table: 'interfaces' as const, id }, sourceRef, userId: actor.userId };
  const entries: AuditEntry[] = updates.map(({ before, after }) => ({
    ...audit, table: 'interface_mapping_rules', recordId: before.id, action: creating ? 'create' : after ? 'update' : 'delete', before: creating ? null : before, after,
  }));
  await writeAuditLogs(mg, entries);
  return preview;
}

/** The editor submits a single complete rule. A temporary identity is local to
 * planning only. PostgreSQL generates the real identity after confirmation. */
export function editMapping(mg: EntityManager, actor: InterfaceImpactAccess, edit: MappingEdit, fingerprint?: string) {
  const rule_id = edit.rule_id ?? 'new';
  const decision: MappingDecision = edit.value
    ? { rule_id, field_legs: edit.field_legs ?? { source: [], target: [], place: null }, same_inputs: edit.same_inputs }
    : { rule_id, remove: true };
  const change = { interface_id: edit.interface_id, decisions: [decision], edit };
  return fingerprint === undefined ? previewMappingChange(mg, actor, change) : applyMappingChange(mg, actor, change, fingerprint);
}
