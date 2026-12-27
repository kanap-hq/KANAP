import { EntityManager } from 'typeorm';
import type { AuditService } from '../audit/audit.service';
import { markLinkedEnds } from '../common/relations/linked-ends';

/** A link table of a project or a request: the owner's column and the linked record's column. */
export interface OwnerLinkTable {
  table: string;
  owner: string;
  target: string;
}

/** The ids a replacement really removed and added, lower case. */
export interface WrittenLinks {
  removed: string[];
  added: string[];
}

const ids = (rows: Array<{ id: string }>): string[] => rows.map((row) => String(row.id).toLowerCase());

/**
 * Removes then adds links of one owner, and returns the ids it really wrote. A link the other end
 * removed or stored meanwhile (this transaction waited on it) is not among them: the caller writes
 * its activity and its audit row for these ids only, and a caller that expected a change refuses.
 * Both writes are counted through a CTE (a DELETE through the query runner returns `[rows, count]`).
 * Table and column names come from the callers' constants only.
 */
export async function writeOwnerLinks(
  manager: EntityManager,
  t: OwnerLinkTable,
  tenantId: string,
  ownerId: string,
  removed: string[],
  added: string[],
): Promise<WrittenLinks> {
  const gone: Array<{ id: string }> = removed.length === 0 ? [] : await manager.query(
    `WITH gone AS (
       DELETE FROM ${t.table} WHERE tenant_id = $1 AND ${t.owner} = $2 AND ${t.target} = ANY($3::uuid[])
       RETURNING ${t.target} AS id
     ) SELECT id FROM gone`,
    [tenantId, ownerId, removed],
  );
  const put: Array<{ id: string }> = added.length === 0 ? [] : await manager.query(
    `WITH put AS (
       INSERT INTO ${t.table} (tenant_id, ${t.owner}, ${t.target})
       SELECT $1, $2, target_id FROM unnest($3::uuid[]) AS target_id
       ON CONFLICT DO NOTHING
       RETURNING ${t.target} AS id
     ) SELECT id FROM put`,
    [tenantId, ownerId, added],
  );
  return { removed: ids(gone), added: ids(put) };
}

/** `before` (lower case) less the ids really removed, plus those really added, sorted. */
export function appliedLinks(before: string[], written: WrittenLinks): string[] {
  const gone = new Set(written.removed);
  const kept = before.map((id) => String(id).toLowerCase()).filter((id) => !gone.has(id));
  return Array.from(new Set([...kept, ...written.added])).sort();
}

/** Whether the replacement wrote anything: the activity and the audit row follow it. */
export function wroteLinks(written: WrittenLinks): boolean {
  return written.removed.length + written.added.length > 0;
}

export const REQUEST_APPLICATION_LINKS = { table: 'portfolio_request_applications', owner: 'request_id', target: 'application_id' } as const;
export const REQUEST_ASSET_LINKS = { table: 'portfolio_request_assets', owner: 'request_id', target: 'asset_id' } as const;
export const PROJECT_APPLICATION_LINKS = { table: 'application_projects', owner: 'project_id', target: 'application_id' } as const;
export const PROJECT_ASSET_LINKS = { table: 'asset_projects', owner: 'project_id', target: 'asset_id' } as const;

/** What each conversion hands over: a task to its request, a request to its project. */
const CONVERSIONS = {
  task: [
    { from: { table: 'task_applications', owner: 'task_id' }, to: REQUEST_APPLICATION_LINKS, end: 'application' },
    { from: { table: 'task_assets', owner: 'task_id' }, to: REQUEST_ASSET_LINKS, end: 'asset' },
  ],
  request: [
    { from: REQUEST_APPLICATION_LINKS, to: PROJECT_APPLICATION_LINKS, end: 'application' },
    { from: REQUEST_ASSET_LINKS, to: PROJECT_ASSET_LINKS, end: 'asset' },
  ],
} as const;

/**
 * The applications and the assets of a converted record follow into the record it becomes. The two
 * sets live apart from here on. Each is one row of the new record's History, and of each application's
 * and asset's (`common/relations/linked-ends.ts`); the activity feed starts with the conversion alone.
 */
export async function copyConvertedLinks(args: {
  manager: EntityManager;
  audit: Pick<AuditService, 'log'>;
  tenantId: string;
  userId: string | null;
  from: { type: keyof typeof CONVERSIONS; id: string };
  to: string;
}): Promise<void> {
  const { manager, audit, tenantId, userId, to } = args;
  for (const step of CONVERSIONS[args.from.type]) {
    const stored: Array<{ id: string }> = await manager.query(
      `SELECT ${step.to.target} AS id FROM ${step.from.table} WHERE tenant_id = $1 AND ${step.from.owner} = $2`,
      [tenantId, args.from.id],
    );
    const written = await writeOwnerLinks(manager, step.to, tenantId, to, [], ids(stored));
    if (!wroteLinks(written)) continue;
    await audit.log(
      { table: step.to.table, recordId: to, action: 'update', before: { ids: [] }, after: { ids: appliedLinks([], written) }, userId },
      { manager },
    );
    await markLinkedEnds({ manager, audit, table: step.to.table, end: step.end, from: to, tenantId, written, userId });
  }
}
