import { loadLinkedReads } from '../../common/relations/linked-reads';
import type { TaskReadOptions } from '../../spend/tasks.service';
import type { AiExecutionContextWithManager, AiQueryEntityType } from '../ai.types';
import { hasEmailOrUuidFilterValue } from './ai-filter-description.util';
import type { AiFilterValue } from './ai-filter.types';
import { resolveAiIncidentViewer, resolveAiParticipationAccessScope } from './ai-query-scope.util';

/** Task person filters match the display name used by the task list. */
export async function normalizeTaskPersonFilters(
  context: AiExecutionContextWithManager,
  entityType: AiQueryEntityType,
  filters?: Record<string, AiFilterValue>,
): Promise<Record<string, AiFilterValue> | undefined> {
  if (entityType !== 'tasks' || !filters) return filters;

  const normalized = { ...filters };
  for (const field of ['assignee', 'creator'] as const) {
    const value = filters[field];
    const values = typeof value === 'string' ? [value] : value;
    if (!Array.isArray(values) || !hasEmailOrUuidFilterValue(values)) continue;

    // Keep the order, unknown names and null (unassigned) in a mixed selection.
    const inputs = values.flatMap((entry) => {
      if (entry === null) return [null];
      return typeof entry === 'string' && entry.trim() ? [entry.trim()] : [];
    });
    const rows: Array<{ display_name: string | null }> = await context.manager.query(
      `SELECT COALESCE((
         SELECT COALESCE(NULLIF(TRIM(CONCAT(first_name, ' ', last_name)), ''), email)
         FROM users WHERE tenant_id = $1 AND (lower(email) = lower(input) OR id::text = input)
         LIMIT 1
       ), input) AS display_name
       FROM unnest($2::text[]) WITH ORDINALITY AS lookup(input, position)
       ORDER BY position`,
      [context.tenantId, inputs],
    );
    normalized[field] = Array.isArray(value) ? rows.map((row) => row.display_name) : rows[0]?.display_name ?? value;
  }
  return normalized;
}

export async function aiTaskReadOptions(context: AiExecutionContextWithManager, accessScope: TaskReadOptions['accessScope']) {
  return {
    manager: context.manager,
    tenantId: context.tenantId,
    accessScope,
    viewer: await resolveAiIncidentViewer(context),
    linkedReads: await loadLinkedReads(context.manager, context.userId, context.tenantId),
    linkedScopes: {
      projects: await resolveAiParticipationAccessScope(context, 'projects'),
      requests: await resolveAiParticipationAccessScope(context, 'requests'),
      applications: await resolveAiParticipationAccessScope(context, 'applications'),
    },
  } satisfies TaskReadOptions;
}
