import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const translation = vi.hoisted(() => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }));
vi.mock('react-i18next', () => ({ useTranslation: () => translation }));
const auth = vi.hoisted(() => ({
  grants: {} as Record<string, string>,
  dataAccess: null as null | { mode: 'all' | 'limited' },
  rank: { reader: 1, member: 3, admin: 4 } as Record<string, number>,
}));
vi.mock('./auth/AuthContext', () => ({
  useAuth: () => ({
    token: 'token',
    isAuthenticating: false,
    serverUnavailable: false,
    sessionExpired: false,
    profile: { role: 'Reader', roles: [] },
    claims: { isGlobalAdmin: false, isPlatformAdmin: false, isBillingAdmin: false },
    hasLevel: (resource: string, level: string) => (auth.rank[auth.grants[resource]] ?? 0) >= auth.rank[level],
    hasAnyAccess: true,
    dataAccess: auth.dataAccess,
    subscription: null,
  }),
}));
vi.mock('./tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: false }) }));
vi.mock('./config/FeaturesContext', () => ({
  useFeatures: () => ({ config: { features: { billing: false, aiChat: false, aiSettings: false } } }),
}));
vi.mock('./ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ isLoading: false, isFetching: false, data: undefined }) }));
vi.mock('./pages/PendingAccessPage', () => ({ default: () => null }));

import ProtectedRoute from './components/ProtectedRoute';
import BudgetOperationsLandingPage from './pages/operations/BudgetOperationsLandingPage';
import { createAppTheme } from './config/ThemeContext';
import { LEGACY_BUDGET_REDIRECTS, MERGED_OPERATION_REDIRECTS, legacyBudgetRedirectRoutes } from './legacyBudgetRedirects';

const NEW_ROUTES = [
  '/ops/operations/currency',
  '/ops/operations/master-data-freeze',
  '/ops/operations/metrics-copy',
  '/ops/operations/freeze',
  '/ops/operations/copy-budget',
  '/ops/operations/column-reset',
];

/** The three settings pages of the landing, open read-only to every reader of budget administration (the Budget Member). */
const SETTINGS_ROUTES = ['/ops/operations/currency', '/ops/operations/columns', '/ops/operations/allocation-default'];

/** A page stub that shows its path and query, so a redirect's parameters can be read. */
function PageStub({ route }: { route: string }) {
  const { search } = useLocation();
  return <div>{`page ${route}${search}`}</div>;
}

/** The same layout as App: redirects first, then the protected pages. */
function renderAt(path: string) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {legacyBudgetRedirectRoutes()}
          <Route element={<ProtectedRoute />}>
            <Route path="/ops/operations" element={<BudgetOperationsLandingPage />} />
            {[...NEW_ROUTES, ...SETTINGS_ROUTES].map((route) => (
              <Route key={route} path={route} element={<PageStub route={route} />} />
            ))}
          </Route>
          <Route path="/403" element={<div>forbidden</div>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe('legacy budget redirects', () => {
  beforeEach(() => {
    auth.grants = { budget: 'admin', budget_ops: 'admin' };
    auth.dataAccess = null;
  });

  it('sends /master-data/operations to the administration landing', () => {
    renderAt('/master-data/operations');
    expect(screen.getByRole('heading', { name: 'operations.title' })).toBeInTheDocument();
  });

  it.each([
    ['/master-data/currency', '/ops/operations/currency'],
    ['/master-data/operations/freeze', '/ops/operations/master-data-freeze'],
    ['/master-data/operations/copy', '/ops/operations/metrics-copy'],
  ])('sends %s to %s', (from, to) => {
    renderAt(from);
    expect(screen.getByText(`page ${to}`)).toBeInTheDocument();
  });

  it.each([
    ['/ops/operations/copy-budget-columns', '/ops/operations/copy-budget'],
    ['/ops/operations/column-init', '/ops/operations/copy-budget'],
    ['/ops/operations/copy-allocations', '/ops/operations/copy-budget?amounts=0'],
  ])('sends the former copy page %s to %s', (from, to) => {
    renderAt(from);
    expect(screen.getByText(`page ${to}`)).toBeInTheDocument();
  });

  it('keeps the merged copy closed to a budget member after the redirect', () => {
    auth.grants = BUDGET_MEMBER;
    renderAt('/ops/operations/copy-allocations');
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it('lists the two former copy pages', () => {
    expect(MERGED_OPERATION_REDIRECTS.map((r) => r.from)).toEqual([
      '/ops/operations/copy-budget-columns',
      '/ops/operations/column-init',
      '/ops/operations/copy-allocations',
    ]);
  });

  it('covers every old path', () => {
    expect(LEGACY_BUDGET_REDIRECTS.map((r) => r.from)).toEqual([
      '/master-data/currency',
      '/master-data/operations',
      '/master-data/operations/freeze',
      '/master-data/operations/copy',
    ]);
  });
});

/** The tile links on the landing, in order. */
const tileHrefs = () => screen.getAllByRole('region')
  .flatMap((region) => within(region).getAllByRole('link'))
  .map((link) => link.getAttribute('href'));

const BUDGET_MEMBER = { budget: 'member', budget_ops: 'reader', companies: 'reader', departments: 'member' };
/** The shipped Budget Reader (backend/src/tenants/tenants.service.ts): the budget lines, not their settings. */
const BUDGET_READER = {
  budget: 'reader', contracts: 'reader', analytics: 'reader', reporting: 'reader', tasks: 'reader', companies: 'reader',
  departments: 'reader', cost_centers: 'reader', working_day_profiles: 'reader', suppliers: 'reader', contacts: 'reader', accounts: 'reader',
};

describe('budget administration access', () => {
  beforeEach(() => {
    auth.dataAccess = null;
  });

  it.each(['/ops/operations', '/ops/operations/'])('opens %s to a budget administrator', (path) => {
    auth.grants = { budget_ops: 'admin' };
    renderAt(path);
    expect(screen.getByRole('heading', { name: 'operations.title' })).toBeInTheDocument();
    expect(tileHrefs()).toEqual([
      '/ops/operations/currency',
      '/ops/operations/columns',
      '/ops/operations/allocation-default',
      '/ops/operations/freeze',
      '/ops/operations/master-data-freeze',
      '/ops/operations/metrics-copy',
    ]);
  });

  it('opens the landing to a budget member with only the three settings pages they read', () => {
    auth.grants = BUDGET_MEMBER;
    renderAt('/ops/operations');
    expect(screen.getByRole('heading', { name: 'operations.title' })).toBeInTheDocument();
    expect(tileHrefs()).toEqual(SETTINGS_ROUTES);
  });

  it.each(SETTINGS_ROUTES)('opens %s to a budget member', (route) => {
    auth.grants = BUDGET_MEMBER;
    renderAt(route);
    expect(screen.getByText(`page ${route}`)).toBeInTheDocument();
  });

  it.each(['/ops/operations', ...SETTINGS_ROUTES])('keeps %s closed to a budget lines reader without budget administration', (route) => {
    auth.grants = { budget: 'reader' };
    renderAt(route);
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it.each(['/ops/operations', ...SETTINGS_ROUTES])('keeps %s closed to a budget reader', (route) => {
    auth.grants = BUDGET_READER;
    renderAt(route);
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it.each(['/ops/operations', ...SETTINGS_ROUTES])('keeps %s closed to a person with limited data access', (route) => {
    auth.grants = BUDGET_MEMBER;
    auth.dataAccess = { mode: 'limited' };
    renderAt(route);
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it.each(NEW_ROUTES.filter((route) => !SETTINGS_ROUTES.includes(route)))('keeps %s closed to a budget member', (route) => {
    auth.grants = BUDGET_MEMBER;
    renderAt(route);
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it('keeps the landing closed to a master data administrator without budget access', () => {
    auth.grants = { companies: 'admin', departments: 'admin' };
    renderAt('/ops/operations');
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it('opens the master data pages to a departments administrator with budget access', () => {
    auth.grants = { ...BUDGET_MEMBER, departments: 'admin' };
    renderAt('/ops/operations/master-data-freeze');
    expect(screen.getByText('page /ops/operations/master-data-freeze')).toBeInTheDocument();
  });

  it('keeps the budget settings closed to a budget lines administrator without budget administration', () => {
    auth.grants = { budget: 'admin' };
    renderAt('/ops/operations/currency');
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });
});
