import type { AiExecutionContextWithManager, AiQueryEntityType } from '../ai.types';
import {
  isParticipationScopedAiEntityType,
  participantConditionForAiEntity,
  resolveAiParticipationAccessScope,
} from '../query/ai-query-scope.util';

/**
 * A search entry holds the names of the records linked to its record (`search_index_refresh_*`), so
 * that a word of a project finds its tasks. A person finds a record by those names only when they
 * read the linked record, as the record's page shows it. Where a word of the query is in a name they
 * do not read, the search looks in the record's own words and in the names they read, computed here
 * from the record: title, references and the B-weighted words stay the entry's, the rest is the
 * C-weighted text of the refresh function without the unread names. Everywhere else an unread name
 * changes neither the match nor the rank, and the entry is searched as it is.
 */

/** What a person reads of one family, as a condition on the linked record `rec`. */
type LinkedRead = (family: AiQueryEntityType) => Promise<string>;

const NOT_READ = 'FALSE';
const READ = 'TRUE';
const TASK_LINKS = [
  { type: 'project', family: 'projects', table: 'portfolio_projects', name: 'rec.name' },
  { type: 'spend_item', family: 'budget_lines', table: 'spend_items', name: 'rec.product_name' },
  { type: 'contract', family: 'contracts', table: 'contracts', name: 'rec.name' },
  { type: 'incident', family: 'incidents', table: 'incidents', name: 'rec.title' },
] as const;
const INCIDENT_LINKS = [
  { family: 'assets', link: 'incident_assets', key: 'asset_id', names: 'rec.name, rec.asset_reference, rec.hostname, rec.fqdn' },
  { family: 'applications', link: 'incident_applications', key: 'application_id', names: 'rec.name, rec.sequential_id' },
  {
    family: 'technologies', link: 'incident_technologies', key: 'technology_id',
    names: `rec.name, CASE rec.kind WHEN 'technology' THEN 'TEC-' WHEN 'utility' THEN 'UTI-' END || rec.item_number::text`,
  },
] as const;

const ownVectorSql = (texts: string[]) =>
  `ts_filter(search_index.search_vector, '{a,b}') || search_index_tsv('C', CONCAT_WS(' ', ${texts.join(', ')}))`;

const personNameSql = (alias: string, column: string) =>
  `(SELECT COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.email) FROM users u WHERE u.id = ${alias}.${column} AND u.tenant_id = ${alias}.tenant_id)`;

/** The words of a task without the name of the record it belongs to. */
export function taskOwnVectorSql(alias: string): string {
  return ownVectorSql([
    `${alias}.description`,
    personNameSql(alias, 'assignee_user_id'),
    personNameSql(alias, 'creator_id'),
    `(SELECT co.name FROM companies co WHERE co.id = ${alias}.company_id AND co.tenant_id = ${alias}.tenant_id)`,
    `(SELECT string_agg(lbl, ' ') FROM jsonb_array_elements_text(COALESCE(${alias}.labels, '[]'::jsonb)) lbl)`,
  ]);
}

const incidentLinkSql = (alias: string, { link, key, family }: (typeof INCIDENT_LINKS)[number]) =>
  `FROM ${link} l JOIN ${family} rec ON rec.id = l.${key} AND rec.tenant_id = l.tenant_id WHERE l.incident_id = ${alias}.id AND l.tenant_id = ${alias}.tenant_id`;

/** The words of an incident, its review document included, and the names of its links in `reads`. */
export function incidentOwnVectorSql(alias: string, reads: string[] = []): string {
  return ownVectorSql([
    `${alias}.source_ref`,
    `(SELECT d.content_plain FROM integrated_document_bindings b JOIN documents d ON d.id = b.document_id AND d.tenant_id = b.tenant_id
       WHERE b.tenant_id = ${alias}.tenant_id AND b.source_entity_type = 'incidents' AND b.source_entity_id = ${alias}.id AND b.slot_key = 'review')`,
    ...INCIDENT_LINKS.map((entry, i) =>
      `(SELECT string_agg(CONCAT_WS(' ', ${entry.names}), ' ' ORDER BY rec.id) ${incidentLinkSql(alias, entry)} AND ${reads[i] ?? NOT_READ})`),
  ]);
}

/**
 * The words each family of `types` is searched in, for the families where this person does not read
 * every linked record: empty for a person who reads everything, whose search is the entry's.
 * `tsQuery`: every word the query looks for.
 */
export async function readableSearchVectors(
  context: AiExecutionContextWithManager,
  types: string[],
  canRead: (family: AiQueryEntityType) => Promise<boolean>,
  push: (value: unknown) => string,
  tsQuery: string,
): Promise<Map<string, string>> {
  const vectors = new Map<string, string>();
  // The words of the query, excluded or not, joined by "or": the quoted words of its text form.
  const anyWord = `(SELECT string_agg(word[1], ' | ') FROM regexp_matches((${tsQuery})::text, $w$('(?:[^']|'')*'(?::\\*)?)$w$, 'g') word)::tsquery`;
  const holdsQueryWord = (text: string) => `search_index_tsv('C', ${text}) @@ ${anyWord}`;
  const reads: LinkedRead = async (family) => {
    if (!(await canRead(family))) return NOT_READ;
    const scope = await resolveAiParticipationAccessScope(context, family);
    return scope && isParticipationScopedAiEntityType(family) ? participantConditionForAiEntity(family, 'rec', push(scope.userId)) : READ;
  };
  const add = (type: string, table: string, hidden: string[], own: string) => {
    if (hidden.length === 0) return;
    vectors.set(type, `(SELECT CASE WHEN ${hidden.join(' OR ')} THEN ${own} ELSE search_index.search_vector END
      FROM ${table} src WHERE src.id = search_index.entity_id AND src.tenant_id = search_index.tenant_id)`);
  };

  if (types.includes('tasks')) {
    const hidden: string[] = [];
    for (const { type, family, table, name } of TASK_LINKS) {
      const read = await reads(family);
      if (read === READ) continue;
      hidden.push(`(src.related_object_type = '${type}' AND NOT EXISTS (
        SELECT 1 FROM ${table} rec WHERE rec.id = src.related_object_id AND rec.tenant_id = src.tenant_id
           AND (${read} OR NOT ${holdsQueryWord(name)})))`);
    }
    add('tasks', 'tasks', hidden, taskOwnVectorSql('src'));
  }
  if (types.includes('incidents')) {
    const read: string[] = [];
    for (const { family } of INCIDENT_LINKS) read.push(await reads(family));
    const hidden = INCIDENT_LINKS.flatMap((entry, i) => (read[i] === READ ? [] : [
      `EXISTS (SELECT 1 ${incidentLinkSql('src', entry)} AND NOT ${read[i]} AND ${holdsQueryWord(`CONCAT_WS(' ', ${entry.names})`)})`,
    ]));
    add('incidents', 'incidents', hidden, incidentOwnVectorSql('src', read));
  }
  return vectors;
}
