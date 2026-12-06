import type { EntityManager } from 'typeorm';
import { analyticsAxisInSentence } from '../../analytics/analytics-axes.util';
import type { LinkedValueExpectation } from '../../analytics/linked-values';

/**
 * The linked values of one budget line as Kad reads them (`linked_values` of the line's detail), in
 * plain words: for each field a value of the line fills (Run or build, or another dimension), the
 * dimension and value that fill it, the value expected, the line's own and whether it matches; and
 * that the fields that differ are the whole cause of `run_build` and `linked_values` in the line's
 * `to_check`. Dimensions and values are named, never by id. A person who reads a budget line reads
 * its dimensions and their values (the analytics routes admit every budget reader): nothing here is
 * withheld, so an empty list means the values of the line propose nothing.
 */

export type LinkedValueField = {
  /** The check this field belongs to. */
  check: 'run_build' | 'linked_values';
  /** "Run or build", or the name of the dimension filled. */
  field: string;
  /** The dimension and the value of the line that propose it. */
  proposed_by: { dimension: string; value: string };
  /** `run`, `build`, or the name of the value proposed. */
  expected: string;
  /** What the line holds there (`run`, `build`, a value's name), null when empty. */
  line_value: string | null;
  state: 'match' | 'empty' | 'different';
};

export type LinkedValuesForAi = {
  status: 'to_check' | 'conforms' | 'not_expected';
  fields: LinkedValueField[];
  explanation: string;
};

export async function describeLinkedValuesForAi(
  manager: EntityManager,
  tenantId: string,
  entries: readonly LinkedValueExpectation[],
): Promise<LinkedValuesForAi> {
  if (entries.length === 0) {
    return {
      status: 'not_expected',
      fields: [],
      explanation: 'No value of the line proposes a Run or build or a value of another dimension: `to_check` holds neither `run_build` nor `linked_values`.',
    };
  }
  // Names of the dimensions involved and of the values the line holds on the dimensions filled: one query.
  const axisIds = Array.from(new Set(entries.flatMap((entry) => [entry.source_axis_id, entry.target_axis_id]).filter((id): id is string => !!id)));
  const valueIds = Array.from(new Set(entries.filter((entry) => entry.field === 'dimension' && entry.actual).map((entry) => entry.actual!)));
  const rows: Array<{ kind: 'axis' | 'value'; id: string; name: string | null }> = await manager.query(
    `SELECT 'axis' AS kind, a.id, a.name FROM analytics_axes a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])
     UNION ALL
     SELECT 'value' AS kind, c.id, c.name FROM analytics_categories c WHERE c.tenant_id = $1 AND c.id = ANY($3::uuid[])`,
    [tenantId, axisIds, valueIds],
  );
  const axisName = new Map(rows.filter((row) => row.kind === 'axis').map((row) => [row.id, analyticsAxisInSentence({ name: row.name })]));
  const valueName = new Map(rows.filter((row) => row.kind === 'value').map((row) => [row.id, row.name ?? '']));
  const fields: LinkedValueField[] = entries.map((entry) => {
    const dimension = entry.field === 'dimension';
    return {
      check: dimension ? 'linked_values' : 'run_build',
      field: dimension ? axisName.get(entry.target_axis_id!) ?? 'the analytics dimension' : 'Run or build',
      proposed_by: { dimension: axisName.get(entry.source_axis_id) ?? 'the analytics dimension', value: entry.source_category_name },
      expected: dimension ? entry.expected_name ?? '' : entry.expected,
      line_value: entry.actual == null ? null : dimension ? valueName.get(entry.actual) ?? null : entry.actual,
      state: entry.state,
    };
  });
  const differing = fields.filter((field) => field.state !== 'match');
  const sentence = (field: LinkedValueField) => `${field.field}: ${field.proposed_by.dimension} ${field.proposed_by.value} proposes ${field.expected}, `
    + (field.state === 'match' ? 'which the line holds' : field.state === 'empty' ? 'the line holds nothing there' : `the line holds ${field.line_value}`);
  if (differing.length === 0) {
    return {
      status: 'conforms',
      fields,
      explanation: `The line holds every value its values propose (${fields.map(sentence).join('; ')}): \`to_check\` holds neither \`run_build\` nor \`linked_values\`.`,
    };
  }
  return {
    status: 'to_check',
    fields,
    explanation: `${differing.map(sentence).join('; ')}. A linked value is proposed, never imposed: the line is not wrong, it is to check. `
      + 'These fields are the whole cause of `run_build` and `linked_values` in the line\'s `to_check`. '
      + 'To clear them, set the proposed value on the line, or change the value that proposes it.',
  };
}
