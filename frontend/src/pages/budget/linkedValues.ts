import api from '../../api';

/**
 * The linked fields of a budget line's values (lot B3 of 26.12.2), as `POST /budget-lines/linked-values`
 * evaluates them: per linked field of a value the line holds, the value it expects and what the line
 * holds. A linked value is a proposal: it fills an empty field and never replaces what the person gave.
 */
export type LinkedValueExpectation = {
  field: 'run_build' | 'dimension';
  target_axis_id: string | null;
  source_axis_id: string;
  expected: string;
  state: 'match' | 'empty' | 'different';
};

type LinkedLine = { run_build: string; analytics_values: Record<string, string | null | undefined> };
export type LinkedPatch = { run_build?: 'run' | 'build'; analytics_values?: Record<string, string> };

/** The linked fields of the line's values; none when the evaluation fails (the server fills on write). */
export async function evaluateLinkedValues(nature: string, line: LinkedLine): Promise<LinkedValueExpectation[]> {
  const values = Object.fromEntries(Object.entries(line.analytics_values).filter(([, id]) => !!id));
  if (Object.keys(values).length === 0) return [];
  try {
    const res = await api.post<{ items?: LinkedValueExpectation[] }>('/budget-lines/linked-values', {
      nature, run_build: line.run_build || null, analytics_values: values,
    });
    return Array.isArray(res.data?.items) ? res.data.items : [];
  } catch {
    return [];
  }
}

/**
 * The fields the value of `sourceAxisId` proposes, in `state` (`empty`: the fields to fill;
 * `different`: those that hold another value). The first linked field of a target wins; null when none.
 */
export function linkedPatch(items: LinkedValueExpectation[], sourceAxisId: string, state: 'empty' | 'different'): { patch: LinkedPatch; count: number } | null {
  const patch: LinkedPatch = {};
  const seen = new Set<string>();
  for (const item of items) {
    const key = item.field === 'run_build' ? 'run_build' : item.target_axis_id;
    if (item.source_axis_id !== sourceAxisId || !key || seen.has(key)) continue;
    seen.add(key);
    if (item.state !== state) continue;
    if (key === 'run_build') patch.run_build = item.expected as 'run' | 'build';
    else patch.analytics_values = { ...patch.analytics_values, [key]: item.expected };
  }
  const count = (patch.run_build ? 1 : 0) + Object.keys(patch.analytics_values ?? {}).length;
  return count > 0 ? { patch, count } : null;
}
