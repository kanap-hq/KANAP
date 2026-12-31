import type { EntityManager } from 'typeorm';
import { HttpStatus } from '@nestjs/common';
import type { AuditEntry } from '../audit/audit.service';
import { takenRefusal } from '../common/duplicate-name';

export type MessageLink = {
  interface_id: string;
  output_leg_id: string;
  interface_instance_id: string | null;
  mapping_set_id: string | null;
};
export type Message = { id: string; name: string; revision_number: number; rule_count: number };

export function readMessageLinks(mg: EntityManager, tenant: string, ids: string[]) {
  return mg.query<MessageLink[]>(`SELECT interface_id, output_leg_id, interface_instance_id, mapping_set_id
      FROM interface_message_links WHERE tenant_id=$1 AND interface_id=ANY($2::uuid[])
     ORDER BY interface_id, output_leg_id, interface_instance_id, mapping_set_id`, [tenant, ids]);
}

/** A local list replaces the whole list for this output. A single null row means
 * no messages, even if a colleague later adds another one in Flow. */
export function messagesFor(links: MessageLink[], output: string, instance: string | null) {
  const local = links.filter(l => l.output_leg_id === output);
  const own = instance && local.some(l => l.interface_instance_id === instance) ? instance : null;
  return local.flatMap(l => l.interface_instance_id === own && l.mapping_set_id ? [l.mapping_set_id] : []);
}

/** Collect each message once when several deliveries carry it. */
export function instanceMessages(links: MessageLink[], instance: string, outputs: Iterable<string>) {
  const active = new Set(outputs);
  const own = new Set(links.filter(l => l.interface_instance_id === instance).map(l => l.output_leg_id));
  return new Set(links.flatMap(l => active.has(l.output_leg_id) && l.mapping_set_id
    && l.interface_instance_id === (own.has(l.output_leg_id) ? instance : null) ? [l.mapping_set_id] : []));
}

export async function messageCatalog(mg: EntityManager, tenant: string, id: string, links?: MessageLink[]) {
  // The legacy reader provisions an empty Default set on first visit. A technical
  // placeholder must not appear as a business message.
  const items = await mg.query<Message[]>(`SELECT s.id, s.name, s.revision_number, count(r.id)::int AS rule_count
    FROM interface_mapping_sets s LEFT JOIN interface_mapping_rules r
      ON r.tenant_id=s.tenant_id AND r.interface_id=s.interface_id AND r.mapping_set_id=s.id
   WHERE s.tenant_id=$1 AND s.interface_id=$2
   GROUP BY s.id HAVING NOT (s.is_default AND s.name='Default' AND count(r.id)=0)
      OR EXISTS (SELECT 1 FROM interface_message_links a WHERE a.tenant_id=$1 AND a.mapping_set_id=s.id)
      OR EXISTS (SELECT 1 FROM interface_mapping_groups g WHERE g.tenant_id=$1 AND g.mapping_set_id=s.id AND g.title NOT IN ('Head','Item'))
   ORDER BY s.is_default DESC, lower(s.name), s.id`, [tenant,id]);
  return { items, links: links ?? await readMessageLinks(mg, tenant, [id]) };
}

/** Refuses a name another message of the interface has, whatever its case. "Default" names the empty message every
 * interface starts with, which no screen shows: reserved too. The message `key` may keep the name it has. */
export async function assertMessageName(mg: EntityManager, tenant: string, interfaceId: string, name: string, key: string | null) {
  const sets = await mg.query<Array<{ id: string; name: string }>>(
    'SELECT id, name FROM interface_mapping_sets WHERE tenant_id=$1 AND interface_id=$2', [tenant, interfaceId]);
  const held = sets.find(s => s.id === key)?.name;
  const wanted = name.toLowerCase();
  if (held === name || (!sets.some(s => s.id !== key && s.name.toLowerCase() === wanted)
    && (wanted !== 'default' || held?.toLowerCase() === wanted))) return;
  throw takenRefusal(HttpStatus.BAD_REQUEST, 'A mapping set with this name already exists', {
    code: 'INTERFACE_MAPPING_SET_NAME_TAKEN', params: { name } });
}

/** The groups people added to a message, besides the two every message has. */
export function ownGroups(mg: EntityManager, tenant: string, message: string) {
  return mg.query<Array<{ id: string; title: string }>>(`SELECT * FROM interface_mapping_groups WHERE tenant_id=$1 AND mapping_set_id=$2
    AND lower(btrim(title)) NOT IN ('head','item') ORDER BY order_index, id`, [tenant, message]);
}

/** The database deletes the groups of a message with it: this is their history. */
export const groupsGone = (base: Pick<AuditEntry, 'userId' | 'sourceRef'>, interfaceId: string, groups: Array<{ id: string }>): AuditEntry[] => groups.map(before => ({
  ...base, table: 'interface_mapping_groups', action: 'delete', recordId: before.id, parent: { table: 'interfaces', id: interfaceId }, before, after: null }));

/** A list of its own belongs to an instance that runs the output: it goes with the last binding there. */
export function dropUnboundMessageLists(mg: EntityManager, tenant: string, ids: string[]) {
  return mg.query(`DELETE FROM interface_message_links a WHERE a.tenant_id=$1 AND a.interface_id=ANY($2::uuid[])
    AND a.interface_instance_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM interface_bindings b
      WHERE b.tenant_id=a.tenant_id AND b.interface_instance_id=a.interface_instance_id AND b.interface_leg_id=a.output_leg_id)`,
  [tenant, ids]);
}

export async function insertMessageLinks(mg: EntityManager, tenant: string, rows: MessageLink[]) {
  if (!rows.length) return;
  await mg.query(`INSERT INTO interface_message_links
    (tenant_id, interface_id, output_leg_id, output_type, interface_instance_id, mapping_set_id)
    SELECT $1, x.interface_id, x.output_leg_id, l.leg_type, x.interface_instance_id, x.mapping_set_id
      FROM jsonb_to_recordset($2::jsonb) AS x(interface_id uuid, output_leg_id uuid, interface_instance_id uuid, mapping_set_id uuid)
      JOIN interface_legs l ON l.tenant_id=$1 AND l.interface_id=x.interface_id AND l.id=x.output_leg_id`,
  [tenant,JSON.stringify(rows)]);
}
