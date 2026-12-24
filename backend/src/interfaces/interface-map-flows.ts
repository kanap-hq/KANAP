import type { EntityManager } from 'typeorm';
import { hasLevel } from '../common/relations/relations-access';
import { readGroupCompanyIds } from './interface-companies';
import { groupBy } from './interface-deliveries';
import { messagesFor, readMessageLinks, type MessageLink } from './interface-messages';
import type { InterfacePath } from './interface-usage-read';
import type { InterfaceUsageReader } from './services/interfaces-base.service';

type Named = { id: string; name: string };
/** What a flow, or an instance, carries through some of its outputs. */
export type InterfaceMapFlow = {
  /** The messages sent, in the order of the interface's own list. */
  messages: Named[];
  /**
   * The companies served, only when a filter bears on them: the map is filtered by company (those come first), or the
   * flow serves some of the companies its applications share. Empty else. Null without the right to read companies.
   */
  companies: Named[] | null;
};

/** The messages these links send, in the order of their interface's own list. */
export async function readFlowMessages(mg: EntityManager, tenant: string, links: MessageLink[]): Promise<Named[]> {
  const sets = [...new Set(links.flatMap((link) => link.mapping_set_id ?? []))];
  return sets.length ? mg.query(`SELECT id, name FROM interface_mapping_sets
    WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY is_default DESC, lower(name), id`, [tenant, sets]) : [];
}

/** The messages and the companies of the outputs of these instances, read once for the whole map, and the companies that make the whole group. */
export async function readMapFlows(mg: EntityManager, reader: InterfaceUsageReader, paths: InterfacePath[], chosen: readonly string[]) {
  const tenant = reader.tenantId;
  const links = groupBy(paths.length ? await readMessageLinks(mg, tenant, [...new Set(paths.map((p) => p.interface_id))]) : [], (l) => l.interface_id);
  const messages = await readFlowMessages(mg, tenant, [...links.values()].flat());
  const served = hasLevel(reader, 'companies', 'reader')
    ? [...new Set(paths.flatMap((p) => p.delivery_coverage?.flatMap((c) => c.effective_company_ids) ?? []))] : [];
  const companies: Named[] | null = !hasLevel(reader, 'companies', 'reader') ? null : !served.length ? []
    : await mg.query('SELECT id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY lower(name), id', [tenant, served]);

  /** `outputs`: the flow by its output leg, or one binding of it. */
  const flowOf = (path: InterfacePath, outputs: ReadonlyArray<{ leg: string; binding?: string }>): InterfaceMapFlow => {
    const own = links.get(path.interface_id) ?? [];
    const sent = new Set(outputs.flatMap((o) => messagesFor(own, o.leg, path.id)));
    const covered = (path.delivery_coverage ?? []).filter((c) => outputs.some((o) =>
      o.leg === c.output_leg_id && (!o.binding || o.binding === c.output_binding_id)));
    const reached = new Set(covered.flatMap((c) => c.effective_company_ids));
    const filtered = chosen.length > 0 || covered.some((c) => c.scope_company_ids.some((id) => !reached.has(id)));
    const named = companies && (filtered ? companies.filter((c) => reached.has(c.id)) : []);
    return { messages: messages.filter((m) => sent.has(m.id)),
      companies: named && [...named.filter((c) => chosen.includes(c.id)), ...named.filter((c) => !chosen.includes(c.id))] };
  };
  return { flowOf, group: served.length ? await readGroupCompanyIds(mg, tenant) : [] };
}
