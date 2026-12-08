import type { CostCenterNode } from '../services/costCenters';

/**
 * A node of a test's cost center tree: an enabled cost center of `company-1`, at the root (depth 0, its
 * name as its path, its own id). `partial` replaces any of those fields.
 */
export function node(partial: Partial<CostCenterNode> & Pick<CostCenterNode, 'id' | 'code' | 'name'>): CostCenterNode {
  return {
    kind: 'cost_center',
    parent_id: null,
    company_id: 'company-1',
    company_name: 'Company one',
    owner_user_id: null,
    owner_name: null,
    status: 'enabled',
    disabled_at: null,
    sort_order: 0,
    depth: 0,
    path: partial.name,
    path_ids: [partial.id],
    ...partial,
  };
}
