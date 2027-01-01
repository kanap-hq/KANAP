import type { AiExecutionContextWithManager, AiQueryEntityType } from '../ai.types';
import {
  isParticipationScopedAiEntityType,
  participantConditionForAiEntity,
  resolveAiParticipationAccessScope,
} from '../query/ai-query-scope.util';
import type { AiWithheldField } from '../query/ai-filter.types';
import { natureAnd } from '../../spend/budget-nature';

/**
 * A search entry holds the names of the records linked to its record (`search_index_refresh_*`), so
 * that a word of a project finds its tasks. A person finds a record by those names only when they
 * read the linked record, as the record's page shows it. Where a name they do not read may weigh on
 * the answer, the search looks in the record's own words and in the names they read, computed here
 * from the record: title, references and the B-weighted words stay the entry's, the rest is the
 * C-weighted text of the refresh function without the unread names. That is the case when the name
 * holds a word of the query, when the query looks for words at a distance from each other (the name
 * may lie between them), and when the record was changed since the entry was written, which may hold
 * its former name. Everywhere else the entry is searched as it is: the words around an unread name
 * are next to each other in neither text, `GAP` holds its place in the one computed here.
 *
 * A linked record of another module (`LINKED_MODULE_RESOURCES`) or read by participation is declared
 * here: `search-linked-names.integration.spec.ts` compares the deployed functions with this file.
 */

const NOT_READ = 'FALSE';
/** Stands for an unread name while the words take their positions, then leaves the text. */
const GAP = `'zqxunread'`;
const READ = 'TRUE';
const TASK_LINKS = [
  { type: 'project', family: 'projects', table: 'portfolio_projects', name: 'rec.name' },
  { type: 'spend_item', family: 'budget_lines', table: 'spend_items', name: 'rec.product_name' },
  { type: 'contract', family: 'contracts', table: 'contracts', name: 'rec.name' },
  { type: 'incident', family: 'incidents', table: 'incidents', name: 'rec.title' },
] as const;

/** The records `rec` linked to `src`. `followed`: a trigger writes the entry again when one is renamed. */
type Link = { family: AiQueryEntityType; from: (src: string) => string; names: string; followed?: boolean };
const linkTable = (link: string, table: string, key: string, owner: string) => (src: string) =>
  `${link} l JOIN ${table} rec ON rec.id = l.${key} AND rec.tenant_id = l.tenant_id WHERE l.${owner} = ${src}.id AND l.tenant_id = ${src}.tenant_id`;
const INCIDENT_LINKS: Link[] = [
  { family: 'assets', from: linkTable('incident_assets', 'assets', 'asset_id', 'incident_id'), names: 'rec.name, rec.asset_reference, rec.hostname, rec.fqdn', followed: true },
  { family: 'applications', from: linkTable('incident_applications', 'applications', 'application_id', 'incident_id'), names: 'rec.name, rec.sequential_id', followed: true },
  {
    family: 'technologies', from: linkTable('incident_technologies', 'technologies', 'technology_id', 'incident_id'),
    names: `rec.name, CASE rec.kind WHEN 'technology' THEN 'TEC-' WHEN 'utility' THEN 'UTI-' END || rec.item_number::text`, followed: true,
  },
];
const LINE_LINKS: Link[] = [{ family: 'contracts', from: linkTable('contract_spend_items', 'contracts', 'contract_id', 'spend_item_id'), names: 'rec.name' }];
const INTERFACE_LINKS: Link[] = [{
  family: 'business_processes', names: 'rec.name',
  from: (src) => `business_processes rec WHERE rec.id = ${src}.business_process_id AND rec.tenant_id = ${src}.tenant_id`,
}];

const ownVectorSql = (texts: string[]) =>
  `ts_filter(search_index.search_vector, '{a,b}') || ts_delete(search_index_tsv('C', CONCAT_WS(' ', ${texts.join(', ')})), ${GAP})`;

const personNameSql = (alias: string, column: string) =>
  `(SELECT COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.email) FROM users u WHERE u.id = ${alias}.${column} AND u.tenant_id = ${alias}.tenant_id)`;

/** The words of a task without the name of the record it belongs to. */
export function taskOwnVectorSql(alias: string): string {
  return ownVectorSql([
    `${alias}.description`,
    personNameSql(alias, 'assignee_user_id'),
    personNameSql(alias, 'creator_id'),
    `(SELECT co.name FROM companies co WHERE co.id = ${alias}.company_id AND co.tenant_id = ${alias}.tenant_id)`,
    `CASE WHEN ${alias}.related_object_id IS NOT NULL THEN ${GAP} END`,
    `(SELECT string_agg(lbl, ' ') FROM jsonb_array_elements_text(COALESCE(${alias}.labels, '[]'::jsonb)) lbl)`,
  ]);
}

/** The names of the linked records `reads` lets through, link by link, and `GAP` for each of the others. */
const readNamesSql = (links: Link[], alias: string, reads: string[]) => links.map((link, i) =>
  `(SELECT string_agg(CASE WHEN ${reads[i] ?? NOT_READ} THEN CONCAT_WS(' ', ${link.names}) ELSE ${GAP} END, ' ' ORDER BY rec.id) FROM ${link.from(alias)})`);

/** The words of an incident, its review document included, and the names of its links in `reads`. */
export function incidentOwnVectorSql(alias: string, reads: string[] = []): string {
  return ownVectorSql([
    `${alias}.source_ref`,
    `(SELECT d.content_plain FROM integrated_document_bindings b JOIN documents d ON d.id = b.document_id AND d.tenant_id = b.tenant_id
       WHERE b.tenant_id = ${alias}.tenant_id AND b.source_entity_type = 'incidents' AND b.source_entity_id = ${alias}.id AND b.slot_key = 'review')`,
    ...readNamesSql(INCIDENT_LINKS, alias, reads),
  ]);
}

const nameSql = (table: string, alias: string, column: string) =>
  `(SELECT x.name FROM ${table} x WHERE x.id = ${alias}.${column} AND x.tenant_id = ${alias}.tenant_id)`;

/** The words of a budget line, of either nature, and the names of its contracts in `reads`. */
export function lineOwnVectorSql(alias: string, reads: string[] = []): string {
  return ownVectorSql([
    `${alias}.description`,
    nameSql('suppliers', alias, 'supplier_id'),
    nameSql('companies', alias, 'paying_company_id'),
    `(SELECT CONCAT_WS(' ', acc.account_name, acc.account_number::text) FROM accounts acc WHERE acc.id = ${alias}.account_id AND acc.tenant_id = ${alias}.tenant_id)`,
    `${alias}.notes`,
    ...readNamesSql(LINE_LINKS, alias, reads),
  ]);
}

/** The words of an interface, its two applications included, and its business process when in `reads`. */
export function interfaceOwnVectorSql(alias: string, reads: string[] = []): string {
  return ownVectorSql([
    `${alias}.business_purpose`,
    `${alias}.overview_notes`,
    nameSql('applications', alias, 'source_application_id'),
    nameSql('applications', alias, 'target_application_id'),
    ...readNamesSql(INTERFACE_LINKS, alias, reads),
  ]);
}

/** The entry's `extra_json` also names one linked record of these types, by this key. */
const NAMED_IN_METADATA: Record<string, { key: string; family: AiQueryEntityType; of: string; one: string; several: string }> = {
  spend_items: { key: 'contract', family: 'contracts', of: 'budget line', one: 'contract', several: 'contracts' },
  capex_items: { key: 'contract', family: 'contracts', of: 'budget line', one: 'contract', several: 'contracts' },
  interfaces: { key: 'business_process', family: 'business_processes', of: 'interface', one: 'business process', several: 'business processes' },
};

export type ReadableSearch = {
  /** The words each index type is searched in, for the types that hold names this person does not read. */
  vectors: Map<string, string>;
  /** What an entry of these types meets when it may answer the query without the unread names. */
  candidate: string;
  /** By index type, the key of the metadata that names an unread record, with what the answer says of it. */
  withheld: Map<string, AiWithheldField>;
};

/**
 * What this person searches in and is shown, for the index types of `types` whose linked records they
 * do not all read: empty for a person who reads everything, whose search is the entry's.
 * `tsQuery`: every word the query looks for.
 */
export async function readableSearch(
  context: AiExecutionContextWithManager,
  types: string[],
  canRead: (family: AiQueryEntityType) => Promise<boolean>,
  push: (value: unknown) => string,
  tsQuery: string,
): Promise<ReadableSearch> {
  const vectors: ReadableSearch['vectors'] = new Map();
  const withheld: ReadableSearch['withheld'] = new Map();
  // The words of the query, excluded or not, joined by "or": the quoted words of its text form.
  const anyWord = `(SELECT string_agg(word[1], ' | ') FROM regexp_matches((${tsQuery})::text, $w$('(?:[^']|'')*'(?::\\*)?)$w$, 'g') word)::tsquery`;
  // The query with "and" for "next to each other": an entry that does not answer it, with every name,
  // does not answer the query without them either, unless the query excludes words.
  const anywhere = `regexp_replace((${tsQuery})::text, '<(-|[0-9]+)>', '&', 'g')::tsquery`;
  const candidate = `((${tsQuery})::text LIKE '%!%' OR search_index.search_vector @@ ${anywhere})`;
  // A change is dated at the start of its transaction, an entry written before its end may be later:
  // hence the minute. `<N>`: a distance, which the quoted words of the query keep over a short word.
  const weighs = (names: string, followed = false) =>
    `(((${tsQuery})::text ~ '<[0-9]+>' AND ${candidate}) OR search_index_tsv('C', CONCAT_WS(' ', ${names})) @@ ${anyWord}`
    + `${followed ? '' : ` OR rec.updated_at >= search_index.indexed_at - interval '1 minute'`})`;
  /** What the person reads of a family, as a condition on the linked record `rec`. */
  const readOf = async (family: AiQueryEntityType): Promise<string> => {
    if (!(await canRead(family))) return NOT_READ;
    const scope = await resolveAiParticipationAccessScope(context, family);
    return scope && isParticipationScopedAiEntityType(family) ? participantConditionForAiEntity(family, 'rec', push(scope.userId)) : READ;
  };
  const add = (type: string, table: string, hidden: string[], own: string, and = '') => {
    if (hidden.length === 0) return;
    vectors.set(type, `(SELECT CASE WHEN ${hidden.join(' OR ')} THEN ${own} ELSE search_index.search_vector END
      FROM ${table} src WHERE src.id = search_index.entity_id AND src.tenant_id = search_index.tenant_id${and})`);
  };
  const addLinked = async (type: string, table: string, links: Link[], own: (alias: string, reads: string[]) => string, and = '') => {
    if (!types.includes(type)) return;
    const reads: string[] = [];
    for (const { family } of links) reads.push(await readOf(family));
    const hidden = links.flatMap((link, i) => (reads[i] === READ ? [] : [
      `EXISTS (SELECT 1 FROM ${link.from('src')} AND NOT ${reads[i]} AND ${weighs(link.names, link.followed)})`,
    ]));
    add(type, table, hidden, own('src', reads), and);
  };

  if (types.includes('tasks')) {
    const hidden: string[] = [];
    for (const { type, family, table, name } of TASK_LINKS) {
      const read = await readOf(family);
      if (read === READ) continue;
      // A project deleted since is no longer there to be compared: its name may still be in the entry.
      hidden.push(`(src.related_object_type = '${type}' AND NOT EXISTS (
        SELECT 1 FROM ${table} rec WHERE rec.id = src.related_object_id AND rec.tenant_id = src.tenant_id
           AND (${read} OR NOT ${weighs(name)})))`);
    }
    add('tasks', 'tasks', hidden, taskOwnVectorSql('src'));
  }
  await addLinked('incidents', 'incidents', INCIDENT_LINKS, incidentOwnVectorSql);
  await addLinked('spend_items', 'spend_items', LINE_LINKS, lineOwnVectorSql, natureAnd('src', 'opex'));
  await addLinked('capex_items', 'spend_items', LINE_LINKS, lineOwnVectorSql, natureAnd('src', 'capex'));
  await addLinked('interfaces', 'interfaces', INTERFACE_LINKS, interfaceOwnVectorSql);

  for (const [type, { key, family, of, one, several }] of Object.entries(NAMED_IN_METADATA)) {
    if (!types.includes(type) || (await canRead(family))) continue;
    withheld.set(type, {
      field: key,
      reason: `This person does not read ${several}: the ${one} of each ${of} is left out here, which does not mean there is none.`,
    });
  }
  return { vectors, candidate, withheld };
}
