import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { InterfaceMappingRule } from './interface-mapping-rule.entity';
import type { InterfaceLeg } from './interface-leg.entity';
import { interfaceLegRoles } from './interface-usage-read';

export type MappingLeg = Pick<InterfaceLeg, 'id' | 'interface_id' | 'leg_type' | 'from_role' | 'to_role'>;
export type FieldLegs = { source: string[]; target: string[]; place: string | null };
export type FieldReference = {
  interface_id: string; rule_id: string; side: keyof FieldLegs; position: number; leg_id: string; leg_type: string;
};
type Fields = Pick<InterfaceMappingRule, 'id' | 'interface_id' | 'source_bindings' | 'target_bindings'>;

// The mapping editor also recognises these older names. Select the path
// without normalising or rebuilding the binding object.
export const bindingKeys = ['path', 'field', 'name', 'key', 'label', 'source', 'target'];
export function bindingPath(item: Record<string, unknown> | null) {
  for (const key of bindingKeys) {
    const value = item?.[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

const typeKeys = ['type', 'data_type', 'datatype'];
/** The type of a mapped field, read from the same names as the mapping editor. */
export function bindingType(item: Record<string, unknown> | null) {
  const type = typeKeys.map((key) => item?.[key]).find((value) => typeof value === 'string' && value.trim());
  return (type as string | undefined) ?? null;
}

export function readFieldReferences(mg: EntityManager, tenant: string, ids: string[]) {
  return mg.query<FieldReference[]>(`SELECT interface_id, rule_id, side, position, leg_id, leg_type
    FROM interface_mapping_fields WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
    ORDER BY rule_id, side, position`, [tenant, ids]);
}

export function fieldLegs(rows: FieldReference[]): FieldLegs {
  const result: FieldLegs = { source: [], target: [], place: null };
  for (const row of rows) {
    if (row.side === 'place') result.place = row.leg_id;
    else result[row.side][row.position] = row.leg_id;
  }
  return result;
}

/** An input was removed from the interface, and the output of the rule has others: a source waits for one of them. */
export function missesSource(rule: Pick<Fields, 'source_bindings'>, refs: FieldLegs) {
  return rule.source_bindings.some((_, i) => !refs.source[i]);
}

export const invalidReference = () => new BadRequestException({
  code: 'INTERFACE_MAPPING_INVALID_REFERENCE', message: 'Check the mapping fields, scope and application place.',
});
export function requiredId(ids: Map<string, string>, key: string): string {
  const id = ids.get(key);
  if (!id) throw invalidReference();
  return id;
}

/** One decision has one output. Separate decisions with different inputs, even for
 * two fields of that output. A constant has an empty list of sources. */
export function assignFields(rule: Fields, refs: FieldLegs, legs: Map<string, MappingLeg>): FieldReference[] {
  const rows: FieldReference[] = [];
  if (!refs || !Array.isArray(refs.source) || !Array.isArray(refs.target) || !refs.target.length
    || new Set(refs.target).size !== 1) throw invalidReference();
  const add = (side: keyof FieldLegs, position: number, leg_id: string) => {
    const leg = legs.get(leg_id);
    const roles = leg && interfaceLegRoles[leg.leg_type];
    if (!leg || leg.interface_id !== rule.interface_id || !roles || roles[0] !== leg.from_role || roles[1] !== leg.to_role
      || (side === 'source' && leg.from_role !== 'source') || (side === 'target' && leg.to_role !== 'target')) throw invalidReference();
    rows.push({ interface_id: rule.interface_id, rule_id: rule.id, side, position, leg_id, leg_type: leg.leg_type });
  };
  for (const side of ['source', 'target'] as const) {
    const bindings = rule[`${side}_bindings`];
    if (!Array.isArray(bindings) || bindings.length !== refs[side].length) throw invalidReference();
    for (const [i, field] of bindings.entries()) {
      if (!bindingPath(field)) throw invalidReference();
      add(side, i, refs[side][i]);
    }
  }
  if (refs.place !== null) add('place', 0, refs.place);
  const target = legs.get(refs.target[0])!;
  if (refs.source.some(id => target.leg_type === 'direct' ? id !== target.id : legs.get(id)!.leg_type !== 'extract')) {
    throw invalidReference();
  }
  return rows;
}

/** Suggestions for old rows are never persisted or interpreted as declarations. */
export function mappingFields(rule: Fields, rows: FieldReference[] | undefined, legs: MappingLeg[]) {
  if (rows?.length) {
    const refs = fieldLegs(rows);
    return missesSource(rule, refs)
      ? { field_legs: { ...refs, source: rule.source_bindings.map((_, i) => refs.source[i] ?? null) }, origin: 'unresolved' as const }
      : { field_legs: refs, origin: 'assigned' as const };
  }
  const outputs = legs.filter(l => l.leg_type === 'direct' || l.leg_type === 'load');
  const target = outputs.length === 1 ? outputs[0] : null;
  const inputs = target?.leg_type === 'direct' ? [target] : legs.filter(l => l.leg_type === 'extract');
  if (!target || !Array.isArray(rule.target_bindings) || !rule.target_bindings.length || !Array.isArray(rule.source_bindings)
    || !rule.target_bindings.every(bindingPath) || !rule.source_bindings.every(bindingPath)
    || (rule.source_bindings.length && inputs.length !== 1)) return { field_legs: null, origin: 'unresolved' as const };
  return { field_legs: { source: rule.source_bindings.map(() => inputs[0].id), target: rule.target_bindings.map(() => target.id), place: null },
    origin: 'suggested' as const };
}

export async function insertFieldReferences(mg: EntityManager, tenant: string, rows: FieldReference[]) {
  if (!rows.length) return;
  await mg.query(`INSERT INTO interface_mapping_fields (tenant_id, interface_id, rule_id, side, position, leg_id, leg_type)
    SELECT $1, x.* FROM jsonb_to_recordset($2::jsonb) AS x(interface_id uuid, rule_id uuid, side text, position int, leg_id uuid, leg_type text)`,
  [tenant, JSON.stringify(rows)]);
}

/** Until every writer can express the references, never replace a partial projection.
 * A simple edit of the title, notes or group preserves positions. */
export async function guardMappingWrite(mg: EntityManager, tenant: string, id: string, ruleId?: string, setId?: string) {
  const [linked] = await mg.query(`SELECT 1 FROM interface_mapping_fields f
    JOIN interface_mapping_rules r ON r.tenant_id = f.tenant_id AND r.id = f.rule_id
    WHERE f.tenant_id = $1 AND f.interface_id = $2 AND ($3::uuid IS NULL OR r.id = $3)
      AND ($4::uuid IS NULL OR r.mapping_set_id = $4) LIMIT 1`, [tenant, id, ruleId ?? null, setId ?? null]);
  if (linked) throw new ConflictException({ code: 'edit_conflict', message: 'This change needs a mapping preview.' });
}
