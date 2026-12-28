import { useCallback, useState, useEffect } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { useTenant } from '../../../tenant/TenantContext';
import { RECENT_VIEWS_CHANGED, RECENT_VIEWS_PREFIX } from '../../../lib/recentViews';

const MAX_ITEMS = 10;
const isBudgetLine = (type: RecentEntityType) => type === 'spend_item' || type === 'capex_item';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Interfaces were once kept under their reference (`INT-4`) in place of their id, without `ref`.
 * Such an entry shows and opens by that reference; the next visit replaces it (`addToRecent`).
 */
function withLegacyReference(item: RecentItem): RecentItem {
  return item.type === 'interface' && !item.ref && typeof item.id === 'string' && !UUID_RE.test(item.id) ? { ...item, ref: item.id } : item;
}

export type RecentEntityType =
  | 'project'
  | 'request'
  | 'application'
  | 'asset'
  | 'interface'
  | 'technology'
  | 'utility'
  | 'connection'
  | 'contract'
  | 'task'
  | 'spend_item'
  | 'capex_item'
  | 'incident'
  | 'location'
  | 'document'
  | 'company'
  | 'department'
  | 'supplier'
  | 'contact'
  | 'business_process';

export interface RecentItem {
  type: RecentEntityType;
  id: string;
  label: string;
  /** Business reference shown in mono before the label (T-4, APP-11, DOC-12). */
  ref?: string;
  viewedAt: number;
}

function getStorageKey(tenantSlug: string, userId: string): string {
  return `${RECENT_VIEWS_PREFIX}${tenantSlug}:${userId}`;
}

function loadFromStorage(storageKey: string): RecentItem[] {
  try {
    const stored = localStorage.getItem(storageKey);
    const parsed = (stored ? (JSON.parse(stored) as RecentItem[]) : []).map(withLegacyReference);
    return parsed.filter((item, index) => !parsed.slice(0, index).some((previous) =>
      previous.id === item.id && (previous.type === item.type || (isBudgetLine(previous.type) && isBudgetLine(item.type)))
    )).slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

function saveToStorage(storageKey: string, items: RecentItem[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(items));
  } catch {
    // localStorage full or unavailable - ignore
  }
}

export function useRecentlyViewed() {
  const { profile } = useAuth();
  const { tenantSlug } = useTenant();

  const userId = profile?.id ?? 'anon';
  const tenantId = tenantSlug ?? 'unknown';
  const storageKey = getStorageKey(tenantId, userId);

  const [items, setItems] = useState<RecentItem[]>(() => loadFromStorage(storageKey));

  // Reload items when tenant/user changes, and when a record leaves the lists (deleted or gone,
  // `lib/recentViews.ts`) or another tab changes them.
  useEffect(() => {
    setItems(loadFromStorage(storageKey));
    const reload = () => setItems(loadFromStorage(storageKey));
    const onStorage = (event: StorageEvent) => { if (event.key === storageKey) reload(); };
    window.addEventListener(RECENT_VIEWS_CHANGED, reload);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(RECENT_VIEWS_CHANGED, reload);
      window.removeEventListener('storage', onStorage);
    };
  }, [storageKey]);

  const addToRecent = useCallback(
    (type: RecentEntityType, id: string, label: string, ref?: string) => {
      setItems((prev) => {
        // Remove existing entry for the same item, and one kept under its reference (`withLegacyReference`).
        const filtered = prev.filter((r) => !(r.id === id && (r.type === type || (isBudgetLine(r.type) && isBudgetLine(type))))
          && !(ref && r.type === type && r.id === ref));
        // Add new entry at the beginning
        const entry: RecentItem = { type, id, label, viewedAt: Date.now(), ...(ref ? { ref } : {}) };
        const updated = [entry, ...filtered].slice(
          0,
          MAX_ITEMS,
        );
        saveToStorage(storageKey, updated);
        return updated;
      });
    },
    [storageKey],
  );

  const clearRecent = useCallback(() => {
    localStorage.removeItem(storageKey);
    setItems([]);
  }, [storageKey]);

  return { items, addToRecent, clearRecent };
}

// Mapping from entity type to route, permission resource, icon and i18n label key (common namespace).
// `ref`: the item's business reference, for the pages that open by it.
export const ENTITY_TYPE_CONFIG: Record<
  RecentEntityType,
  { route: (id: string, ref?: string) => string; resource: string; icon: string; labelKey: string }
> = {
  project: {
    route: (id, ref) => `/portfolio/projects/${ref || id}`,
    resource: 'portfolio_projects',
    icon: 'FolderOpen',
    labelKey: 'dashboard.tiles.entityTypes.project',
  },
  request: {
    route: (id, ref) => `/portfolio/requests/${ref || id}`,
    resource: 'portfolio_requests',
    icon: 'Inbox',
    labelKey: 'dashboard.tiles.entityTypes.request',
  },
  application: {
    route: (id, ref) => `/it/applications/${ref || id}`,
    resource: 'applications',
    icon: 'Apps',
    labelKey: 'dashboard.tiles.entityTypes.application',
  },
  asset: {
    route: (id, ref) => `/it/assets/${ref || id}`,
    resource: 'infrastructure',
    icon: 'Storage',
    labelKey: 'dashboard.tiles.entityTypes.asset',
  },
  interface: {
    route: (id, ref) => `/it/interfaces/${ref || id}`,
    resource: 'applications',
    icon: 'SwapHoriz',
    labelKey: 'dashboard.tiles.entityTypes.interface',
  },
  technology: {
    route: (id, ref) => `/it/technologies/${ref || id}`,
    resource: 'infrastructure',
    icon: 'Layers',
    labelKey: 'dashboard.tiles.entityTypes.technology',
  },
  utility: {
    route: (id, ref) => `/it/utilities/${ref || id}`,
    resource: 'infrastructure',
    icon: 'Handyman',
    labelKey: 'dashboard.tiles.entityTypes.utility',
  },
  connection: {
    route: (id, ref) => `/it/connections/${ref || id}`,
    resource: 'infrastructure',
    icon: 'Cable',
    labelKey: 'dashboard.tiles.entityTypes.connection',
  },
  contract: {
    route: (id, ref) => `/ops/contracts/${ref || id}`,
    resource: 'contracts',
    icon: 'Description',
    labelKey: 'dashboard.tiles.entityTypes.contract',
  },
  task: {
    route: (id, ref) => `/portfolio/tasks/${ref || id}`,
    resource: 'tasks',
    icon: 'Task',
    labelKey: 'dashboard.tiles.entityTypes.task',
  },
  spend_item: {
    route: (id, ref) => `/ops/budget/${ref || id}`,
    resource: 'budget',
    icon: 'Receipt',
    labelKey: 'dashboard.tiles.entityTypes.opexItem',
  },
  capex_item: {
    route: (id, ref) => `/ops/budget/${ref || id}`,
    resource: 'budget',
    icon: 'AccountBalance',
    labelKey: 'dashboard.tiles.entityTypes.capexItem',
  },
  incident: {
    route: (id, ref) => `/it/incidents/${ref || id}`,
    resource: 'incidents',
    icon: 'ReportProblem',
    labelKey: 'dashboard.tiles.entityTypes.incident',
  },
  location: {
    route: (id, ref) => `/it/locations/${ref || id}`,
    resource: 'infrastructure',
    icon: 'Place',
    labelKey: 'dashboard.tiles.entityTypes.location',
  },
  document: {
    route: (id, ref) => `/knowledge/${ref || id}`,
    resource: 'knowledge',
    icon: 'Article',
    labelKey: 'dashboard.tiles.entityTypes.document',
  },
  company: {
    route: (id, ref) => `/master-data/companies/${ref || id}`,
    resource: 'companies',
    icon: 'Business',
    labelKey: 'dashboard.tiles.entityTypes.company',
  },
  department: {
    route: (id, ref) => `/master-data/departments/${ref || id}`,
    resource: 'departments',
    icon: 'AccountTree',
    labelKey: 'dashboard.tiles.entityTypes.department',
  },
  supplier: {
    route: (id, ref) => `/master-data/suppliers/${ref || id}`,
    resource: 'suppliers',
    icon: 'LocalShipping',
    labelKey: 'dashboard.tiles.entityTypes.supplier',
  },
  contact: {
    route: (id, ref) => `/master-data/contacts/${ref || id}`,
    resource: 'contacts',
    icon: 'People',
    labelKey: 'dashboard.tiles.entityTypes.contact',
  },
  business_process: {
    route: (id) => `/master-data/business-processes/${id}`,
    resource: 'business_processes',
    icon: 'AccountTree',
    labelKey: 'dashboard.tiles.entityTypes.businessProcess',
  },
};
