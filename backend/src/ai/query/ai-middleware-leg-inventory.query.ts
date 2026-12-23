import { BadRequestException } from '@nestjs/common';
import { readMiddlewareLegInventory, type MiddlewareLegLine } from '../../interfaces/interface-application-read';
import type { AiEntitySummaryDto } from '../ai.types';
import type { AiSharedLegOpts } from './ai-interface-shared-legs.query';
import { AI_TEXT_CUT, cutText } from './ai-interface-treatment';

/**
 * The inventory of a middleware for Kad and the MCP server: the list of `interface_shared_legs` given `inventory_of`
 * reads the "Legs" tab of the application's page through its service (`readMiddlewareLegInventory`), with the
 * tab's filters (direction, business application, search) and its order, a page at a time: the same rows and the
 * same total as the tab for the same person. A private leg is named by its interface (INT-n and name), never an id.
 */

export const AI_LEG_INVENTORY_NOTE = 'The inventory of a middleware, as the Legs tab of its application page: a row per half-interface of the '
  + 'middleware (kind definition, those no interface uses included) and per private leg (kind private_leg: the extract or load leg of one '
  + 'interface, not shared, that its usages run through a deployment of the middleware, or whose interface declares it alone as its middleware). '
  + 'A private leg row is named by its interface (ref INT-n, label its name) and has no detail of its own: get_entity_detail on interfaces '
  + 'reads it; a half-interface row has its detail by its id. Counts are those of the usages of the row; flow_count counts the interfaces\' '
  + 'legs that use it. The rows come in the order of the tab: by business application, then direction, then name.';

/** The filters that narrow an inventory, as the tab: the others are refused in words. */
const INVENTORY_FILTERS = new Set(['inventory_of', 'leg_type', 'business_application']);
/**
 * The rows of an inventory page. Every text of a row is cut to a fixed length (names, references), so a row has a bounded
 * size: 30 of the largest possible stay under 40,000 characters as the MCP server writes them (measured by the spec).
 */
export const AI_INVENTORY_MAX_LIMIT = 30;
/** The characters a reference keeps (an INT-n, an APP-n): generated, a few characters in practice. */
const REFERENCE_CUT = 40;
const APP_REFERENCE = /^APP-\d+$/i;

type Application = { id: string; name: string; reference: string | null };

/** The one application a filter names, by APP-n or by its exact name; null when none does, refused when two do. */
async function oneApplication(opts: AiSharedLegOpts, field: string, value: string): Promise<Application | null> {
  const byReference = APP_REFERENCE.test(value);
  const rows: Application[] = await opts.manager.query(
    `SELECT id::text AS id, name, sequential_id AS reference FROM applications
      WHERE tenant_id = $1 AND (CASE WHEN $3 THEN upper(sequential_id) = upper($2) ELSE lower(name) = lower($2) END)
      ORDER BY sequential_id, id LIMIT 6`,
    [opts.reader.tenantId, value, byReference],
  );
  if (rows.length > 1) {
    throw new BadRequestException(`${field} "${value}" names ${rows.length > 5 ? 'more than 5' : rows.length} applications: `
      + `${rows.slice(0, 5).map((row) => `${row.name} (${row.reference})`).join(', ')}. Ask the person which one, and give its APP-n.`);
  }
  return rows[0] ?? null;
}

const text = (filter: any) => String(filter?.filter ?? '').trim();

/**
 * The designation of a private leg: its interface, and the middleware on the side the leg reaches it from, with no code
 * (`INT-12 → middleware` for an extract, `middleware → INT-12` for a load).
 */
export function privateLegDesignation(reference: string, side: 'source' | 'target'): string {
  return side === 'source' ? `${reference} → middleware` : `middleware → ${reference}`;
}

/**
 * A row of the inventory as a list item: the definition by its id, a private leg by its interface. The names are cut
 * to a fixed length, said in the row (`names_cut`): a row never outgrows a page.
 */
function inventoryItem(line: MiddlewareLegLine, references: Map<string, string | null>): AiEntitySummaryDto {
  const legType = line.side === 'source' ? 'extract' : 'load';
  const reference = cutText(line.interface?.interface_reference ?? null, REFERENCE_CUT).text;
  const label = cutText(line.kind === 'definition' ? line.shared_leg_name ?? ''
    : line.kind === 'configuration' ? line.business_application?.name ?? '' : line.interface?.name ?? '');
  const business = cutText(line.business_application?.name ?? null);
  const cut = [...(label.cut ? ['label'] : []), ...(business.cut ? ['business_application'] : [])];
  return {
    type: 'interface_shared_legs',
    id: line.shared_leg_id ?? privateLegDesignation(reference ?? label.text ?? '', line.side),
    ref: line.kind === 'private_leg' ? reference : null,
    label: label.text ?? '',
    status: null,
    summary: null,
    created_at: null,
    updated_at: null,
    metadata: {
      kind: line.kind,
      leg_type: legType,
      ...(line.kind === 'private_leg' ? { interface_reference: reference } : {}),
      business_application: business.text,
      business_application_reference: line.business_application
        ? cutText(references.get(line.business_application.id) ?? null, REFERENCE_CUT).text : null,
      interface_count: line.interface_count,
      interface_instance_count: line.interface_instance_count,
      usage_count: line.usage_count,
      flow_count: line.flow_count,
      ...(line.kind !== 'private_leg' || line.configurations.length ? { configuration_count: line.configurations.length } : {}),
      ...(cut.length ? { names_cut: `${cut.join(' and ')} cut to their first ${AI_TEXT_CUT} characters: the full name is on the screen.` } : {}),
    },
  };
}

/**
 * One page of the inventory of the middleware `inventory_of` names, of at most `AI_INVENTORY_MAX_LIMIT` rows: a larger
 * limit is brought down to it, said in `limit_note` (and `limit_capped`), the page counted in pages of that size.
 */
export async function listAiMiddlewareLegInventory(opts: AiSharedLegOpts, query: Record<string, any>, sorted: boolean) {
  const filters: Record<string, any> = query.filters ?? {};
  const others = Object.keys(filters).filter((key) => !INVENTORY_FILTERS.has(key));
  if (others.length || sorted) {
    throw new BadRequestException(`With inventory_of, the rows are those of the Legs tab, in its order: only leg_type, business_application and q `
      + `narrow them. Drop ${[...others, ...(sorted ? ['sort'] : [])].join(', ')}; nothing was searched.`);
  }
  const q = String(query.q ?? '').trim();
  if (q.includes('\u0000')) throw new BadRequestException('q cannot hold a null character.');
  const unknown: string[] = [];
  const middleware = await oneApplication(opts, 'inventory_of', text(filters.inventory_of));
  if (!middleware) unknown.push(`inventory_of (${text(filters.inventory_of)})`);
  const business = filters.business_application ? await oneApplication(opts, 'business_application', text(filters.business_application)) : null;
  if (filters.business_application && !business) unknown.push(`business_application (${text(filters.business_application)})`);
  const page = Math.max(Number(query.page) || 1, 1);
  const asked = Math.max(Number(query.limit) || 25, 1);
  const limit = Math.min(asked, AI_INVENTORY_MAX_LIMIT);
  if (!middleware || unknown.length) {
    return { items: [], total: 0, page, limit, unmatched_note: `No application has the reference or the exact name given in ${unknown.join(' and ')}: `
      + 'nothing was listed. search_all finds an application by a part of its name.' };
  }
  const legTypes = [...new Set<string>(filters.leg_type?.values ?? [])];
  const side = legTypes.length === 1 ? (legTypes[0] === 'extract' ? 'source' : 'target') : null;
  const offset = (page - 1) * limit;
  const { items: lines, total } = await readMiddlewareLegInventory(opts.manager, opts.reader.tenantId, opts.reader, middleware.id,
    { limit, offset }, { side, businessApplicationId: business?.id ?? null, q: q || null });
  const ids = [...new Set(lines.flatMap((line) => line.business_application?.id ?? []))];
  const references = new Map<string, string | null>(ids.length ? (await opts.manager.query(
    'SELECT id::text AS id, sequential_id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [opts.reader.tenantId, ids],
  )).map((row: { id: string; sequential_id: string | null }) => [row.id, row.sequential_id]) : []);
  const items = lines.map((line) => inventoryItem(line, references));
  const narrowed = !!side || !!business || !!q;
  return {
    inventory: { middleware: cutText(middleware.name).text, middleware_reference: middleware.reference },
    inventory_note: AI_LEG_INVENTORY_NOTE,
    ...(total === 0 ? { empty_note: narrowed
      ? `No row of the inventory of ${middleware.reference ?? 'this application'} matches these filters.`
      : `No leg runs through ${middleware.reference ?? 'this application'} as a middleware: no half-interface of it, no private leg through it.` } : {}),
    items,
    total,
    page,
    limit,
    ...(asked > limit ? { limit_note: `An inventory page holds at most ${limit} rows: this is page ${page} of ${limit} rows, `
      + `and the next pages are read with limit ${limit}.` } : {}),
  };
}
