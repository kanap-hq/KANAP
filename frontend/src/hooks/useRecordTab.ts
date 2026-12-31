import { useEffect, useMemo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTenant } from '../tenant/TenantContext';
import { RECORD_PAGES, type RecordPageType } from '../lib/recordTabs';

/** What a stored value must look like to be a tab: the page decides whether it has that tab. */
const TAB_KEY = /^[a-z][a-z-]*$/;

/**
 * The last tab the person used on a type of record, or the last source of the inventory import, in this
 * browser, per workspace and user.
 * `remember` is for a click in the tab bar and nothing else: neither an address nor a move the page
 * makes by itself changes it.
 */
export function useRecordTabMemory(type: RecordPageType | 'agent' | 'user' | 'inventory-import') {
  const { profile } = useAuth();
  const { tenantSlug } = useTenant();
  const storageKey = `kanap-record-tab:${tenantSlug ?? 'unknown'}:${profile?.id ?? 'anon'}:${type}`;

  return useMemo(() => ({
    recall: (): string | null => {
      try {
        const stored = localStorage.getItem(storageKey);
        return stored && TAB_KEY.test(stored) ? stored : null;
      } catch {
        return null;
      }
    },
    remember: (tab: string): void => {
      try {
        localStorage.setItem(storageKey, tab);
      } catch { /* storage full or unavailable: the tab is not remembered */ }
    },
  }), [storageKey]);
}

/**
 * The route parameters of a record page, the tab always among them. An address without a tab opens
 * the last tab used on this type of record, else the default one, from the first render; the
 * address is then completed in place, so reload and Back find the same tab. A tab the page does not
 * have, or the person may not open, is the page's to replace by its default. A new record is left
 * as it is.
 */
export function useRecordTab(type: RecordPageType) {
  const routeParams = useParams();
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const { recall, remember } = useRecordTabMemory(type);

  const isNew = /\/new\/?$/.test(pathname);
  const missing = !routeParams.tab && !isNew;
  const tab = missing ? recall() ?? RECORD_PAGES[type].defaultTab : routeParams.tab;

  useEffect(() => {
    if (!missing) return;
    navigate(`${pathname.replace(/\/+$/, '')}/${tab}${search}${hash}`, { replace: true, state });
  }, [hash, missing, navigate, pathname, search, state, tab]);

  const params = useMemo(() => (missing ? { ...routeParams, tab } : routeParams), [missing, routeParams, tab]);
  return { params, rememberTab: remember };
}
