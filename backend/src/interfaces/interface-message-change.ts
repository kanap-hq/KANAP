import { BadRequestException, ConflictException, HttpStatus, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs } from '../audit/audit.service';
import { takenRefusal } from '../common/duplicate-name';
import { touchUpdatedAt } from '../common/updated-at-trigger';
import { stable } from '../interface-bindings/interface-instance-commands.service';
import { dropMessageJobs } from '../interface-bindings/interface-job-writes';
import { treatmentAccess } from '../interface-bindings/interface-treatments';
import { lockInterfaceWriteScope } from './interface-companies';
import type { MessageEdit } from './interface-editor-command';
import { applyMappingChange, previewMappingChange } from './interface-mapping-change';
import { lockInterfaceInstances } from './interface-instance-write';
import { groupsGone, insertMessageLinks, messageCatalog, messagesFor, ownGroups, type MessageLink } from './interface-messages';
import type { InterfaceImpactAccess } from './interface-usage-impact';
import type { InterfaceMappingsService } from './services/interface-mappings.service';

const invalid = () => new BadRequestException({ code: 'INTERFACE_MAPPING_INVALID_REFERENCE' });
const stale = () => new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' });

/** What a deletion takes away: the rules of the message, and for each output that carries it the rules that fill it
 * and the instances that send it there. `effects` are the inputs an output stops receiving, as the mapping preview gives them;
 * `groups` those people added, `jobs` those linked to the message. */
async function deletionLoss(mg: EntityManager, actor: InterfaceImpactAccess, id: string, message: string, links: MessageLink[],
  ends: Array<{ id: string; leg_type: string }>, bindings: Array<{ interface_instance_id: string; interface_leg_id: string }>) {
  const rules = await mg.query<Array<{ id: string; output_leg_id: string | null }>>(`SELECT r.id,
      (SELECT f.leg_id FROM interface_mapping_fields f WHERE f.tenant_id=r.tenant_id AND f.rule_id=r.id AND f.side='target' LIMIT 1) AS output_leg_id
    FROM interface_mapping_rules r WHERE r.tenant_id=$1 AND r.interface_id=$2 AND r.mapping_set_id=$3 ORDER BY r.order_index, r.id`,
  [actor.tenantId, id, message]);
  const mapping = rules.length ? { interface_id: id, decisions: rules.map(r => ({ rule_id: r.id, remove: true as const })) } : null;
  const preview = mapping && await previewMappingChange(mg, actor, mapping);
  const outputs = ends.flatMap(({ id: leg_id }) => {
    const rule_count = rules.filter(r => r.output_leg_id === leg_id).length;
    if (!rule_count && !links.some(l => l.output_leg_id === leg_id && l.mapping_set_id === message)) return [];
    const instance_ids = [...new Set(bindings.flatMap(b => b.interface_leg_id === leg_id
      && messagesFor(links, leg_id, b.interface_instance_id).includes(message) ? [b.interface_instance_id] : []))];
    return [{ leg_id, rule_count, instance_ids }];
  });
  const own = await ownGroups(mg, actor.tenantId, message);
  const jobs = await mg.query<Array<{ id: string; name: string }>>(`SELECT j.id, j.name FROM interface_job_messages m
      JOIN interface_jobs j ON j.tenant_id=m.tenant_id AND j.id=m.job_id
    WHERE m.tenant_id=$1 AND m.interface_id=$2 AND m.mapping_set_id=$3 ORDER BY lower(j.name), j.id`, [actor.tenantId, id, message]);
  return { mapping, fingerprint: preview?.fingerprint ?? null, own, shown: { rule_count: rules.length, outputs, effects: preview?.effects ?? [],
    groups: own.map(({ id, title }) => ({ id, title })), jobs } };
}

/** The set, its standard groups and the selection are written in one transaction.
 * Only a deletion touches rules: those of the message leave through the mapping command, after its preview. */
export async function editMessage(mg: EntityManager, actor: InterfaceImpactAccess, mappings: InterfaceMappingsService,
  command: MessageEdit, fingerprint?: string) {
  const { interface_id: id, change } = command;
  const { tenantId: tenant, userId } = actor;
  await treatmentAccess(mg, actor, true);
  if (!await lockInterfaceWriteScope(mg, tenant, [id])) throw new NotFoundException();
  await lockInterfaceInstances(mg, tenant, [id], { occurrences: true });
  await treatmentAccess(mg, actor, true);
  const versions = await mg.query<Array<{ id: string; revision_number: number }>>(
    'SELECT id, revision_number FROM interface_mapping_sets WHERE tenant_id=$1 AND interface_id=$2 ORDER BY id FOR UPDATE', [tenant, id]);
  const { items, links } = await messageCatalog(mg, tenant, id);
  const route = 'route' in change ? change.route : undefined;
  const output = route?.output_leg_id;
  const instance = route?.interface_instance_id ?? null;
  let key = 'message_id' in change ? change.message_id : null;
  if (key && !items.some(m => m.id === key)) throw invalid();
  // "Default" names the empty message every interface starts with, which no screen shows: reserved, except for a message that has it.
  const wanted = 'name' in change ? change.name.toLowerCase() : null;
  if ('name' in change && (items.some(m => m.id !== key && m.name.toLowerCase() === wanted)
    || (wanted === 'default' && items.find(m => m.id === key)?.name.toLowerCase() !== wanted))) {
    throw takenRefusal(HttpStatus.BAD_REQUEST, 'A mapping set with this name already exists', {
      code: 'INTERFACE_MAPPING_SET_NAME_TAKEN', params: { name: change.name } });
  }
  const ends = await mg.query<Array<{ id: string; leg_type: string }>>(
    'SELECT id, leg_type FROM interface_legs WHERE tenant_id=$1 AND interface_id=$2 ORDER BY id', [tenant, id]);
  const bindings = await mg.query<Array<{ id: string; interface_instance_id: string; interface_leg_id: string }>>(
    'SELECT id, interface_instance_id, interface_leg_id FROM interface_bindings WHERE tenant_id=$1 AND interface_id=$2 ORDER BY id', [tenant, id]);
  if (route && (!ends.some(l => l.id === output && ['load','direct'].includes(l.leg_type))
    || (instance && !bindings.some(b => b.interface_instance_id === instance && b.interface_leg_id === output)))) throw invalid();
  const previous = output ? messagesFor(links, output, instance) : [];
  const own = links.filter(l => l.output_leg_id === output && l.interface_instance_id === instance);
  if ((change.action === 'inherit' && (!instance || !own.length))
    || (change.action === 'unlink' && !previous.includes(change.message_id))
    || (change.action === 'link' && previous.includes(change.message_id))) throw invalid();
  const loss = change.action === 'delete' ? await deletionLoss(mg, actor, id, key!, links, ends, bindings) : null;
  const hash = createHash('sha256').update(stable({ tenant, userId, command, items, versions, links, ends, bindings,
    ...(loss && { mapping: loss.fingerprint, groups: loss.shown.groups, jobs: loss.shown.jobs }) })).digest('hex');
  if (fingerprint === undefined) return { fingerprint: hash, ...loss?.shown };
  if (!fingerprint || hash !== fingerprint) throw stale();

  if (change.action === 'create') {
    const created = await mappings.createSet(id, { name: change.name }, userId, { manager: mg });
    if (!created) throw invalid();
    key = created.id;
  } else if (change.action === 'rename') {
    await mappings.updateSet(change.message_id, { name: change.name }, userId, { manager: mg });
  }
  if (change.action === 'delete') {
    const [before] = await mg.query('SELECT * FROM interface_mapping_sets WHERE tenant_id=$1 AND interface_id=$2 AND id=$3', [tenant, id, key]);
    // An instance whose own list held this message alone keeps a list of its own, now empty.
    const alone = links.filter(l => l.interface_instance_id && l.mapping_set_id === key && !links.some(o => o !== l
      && o.output_leg_id === l.output_leg_id && o.interface_instance_id === l.interface_instance_id));
    const base = { userId, sourceRef: randomUUID() };
    if (loss?.mapping) await applyMappingChange(mg, actor, loss.mapping, loss.fingerprint!, base.sourceRef);
    const unlinked = await dropMessageJobs(mg, tenant, base, before);
    await mg.query('DELETE FROM interface_mapping_sets WHERE tenant_id=$1 AND interface_id=$2 AND id=$3', [tenant, id, key]);
    await insertMessageLinks(mg, tenant, alone.map(l => ({ ...l, mapping_set_id: null })));
    await writeAuditLogs(mg, [...unlinked, ...groupsGone(base, id, loss!.own), { ...base, table: 'interface_mapping_sets', action: 'delete', recordId: key!,
      parent: { table: 'interfaces', id }, before, after: null }]);
  }
  if (output) {
    const next = change.action === 'inherit' ? null
      : change.action === 'unlink' ? previous.filter(i => i !== key) : [...previous, key!];
    await mg.query(`DELETE FROM interface_message_links WHERE tenant_id=$1 AND interface_id=$2 AND output_leg_id=$3
      AND interface_instance_id IS NOT DISTINCT FROM $4::uuid`, [tenant, id, output, instance]);
    const selected = next && next.length === 0 && instance ? [null] : next ?? [];
    await insertMessageLinks(mg, tenant, selected.map(mapping_set_id => ({
      interface_id: id, output_leg_id: output, interface_instance_id: instance, mapping_set_id,
    })));
    const affected = key ? [key] : [...new Set([...previous, ...messagesFor(links, output, null)])];
    if (affected.length) await mg.query(`UPDATE interface_mapping_sets SET revision_number=revision_number+1, updated_at=clock_timestamp()
      WHERE tenant_id=$1 AND interface_id=$2 AND id=ANY($3::uuid[])`, [tenant, id, affected]);
    const sourceRef = randomUUID();
    const row = (ids: string[] | null) => ({ interface_id: id, message_routes: { ...route, ids } });
    await writeAuditLogs(mg, (affected.length ? affected : [instance!]).map(recordId => ({
      table: affected.length ? 'interface_mapping_sets' : 'interface_instances', action: 'update',
      recordId, parent: { table: 'interfaces', id }, userId, sourceRef,
      before: row(instance && !own.length ? null : previous), after: row(next),
    })));
  }
  await touchUpdatedAt(mg, 'interfaces', id);
  return { message_id: change.action === 'delete' ? null : key, fingerprint: hash, ...await messageCatalog(mg, tenant, id) };
}
