import type { EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';
import { projectParticipantCondition, resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { hasLevel } from '../../common/relations/relations-access';

export type ProjectVisibility = 'all' | 'none' | { userId: string };
export type BudgetReader = Parameters<typeof hasLevel>[0] & { userId?: string | null };
export type ProjectReader = (manager: EntityManager, tenantId: string) => Promise<ProjectVisibility>;

/** One resolver per list request. Rows, filters, totals and file exports use the
 * same portfolio permission and the same Business Contributor participation. */
export function projectReader(ctx?: BudgetReader | null): ProjectReader | undefined {
  if (!ctx || !hasLevel(ctx, 'portfolio_projects', 'reader')) return undefined;
  if (ctx.isAdmin) return async () => 'all';
  const userId = ctx.userId;
  if (!userId || !isUUID(userId, '4')) return undefined;
  let previous: { manager: EntityManager; tenantId: string; scope: Promise<ProjectVisibility> } | undefined;
  return (manager, tenantId) => {
    if (previous?.manager !== manager || previous.tenantId !== tenantId) {
      const scope = resolveBusinessContributorScopeForUser({ manager, tenantId, userId }, 'portfolio_projects')
        .then((limited): ProjectVisibility => limited ? { userId } : 'all');
      previous = { manager, tenantId, scope };
    }
    return previous.scope;
  };
}

export function visibleProject(visibility: ProjectVisibility = 'none', bind: (id: string) => string) {
  if (visibility === 'none') return 'FALSE';
  if (visibility === 'all') return 'TRUE';
  return projectParticipantCondition('p', bind(visibility.userId));
}
