import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

// The last tab used on a type of record (`useRecordTab`), on a real page: an address without a tab
// opens on it, a click in the tab bar alone changes it.

const stableT = vi.hoisted(() => (key: string) => key);
const access = vi.hoisted(() => ({ admin: true }));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' }, dataAccess: null }),
}));
vi.mock('../../auth/dataAccess', () => ({ useDataAccessAdmin: () => access.admin }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../hooks/useCompanyNav', () => ({
  useCompanyNav: () => ({ ids: ['co-5', 'co-6'], index: 0, total: 2, hasPrev: false, hasNext: true, prevId: null, nextId: 'COMP-6' }),
}));
vi.mock('./CompanyMetricsTab', () => ({ default: () => <div>metrics tab</div> }));
vi.mock('./CompanyAccessTab', () => ({ default: () => <div>access tab</div> }));

import api from '../../api';
import CompanyWorkspacePage from './CompanyWorkspacePage';

const mocked = api as unknown as Record<'get', ReturnType<typeof vi.fn>>;
const KEY = 'kanap-record-tab:acme:user-1:company';
let store: Record<string, string>;

function Where() {
  const location = useLocation();
  return (
    <>
      <div data-testid="where">{`${location.pathname}${location.search}`}</div>
      <Link to="/master-data/companies/COMP-6?sort=name">other company</Link>
      <Link to="/master-data/companies/COMP-6/overview">shared link</Link>
    </>
  );
}
const where = () => screen.getByTestId('where').textContent;
const tab = (name: string) => screen.getByRole('tab', { name });

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Where />
            <Routes>
              <Route path="/master-data/companies/:id" element={<CompanyWorkspacePage />} />
              <Route path="/master-data/companies/:id/:tab" element={<CompanyWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('CompanyWorkspacePage last tab used', () => {
  beforeEach(() => {
    access.admin = true;
    store = {};
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key in store ? store[key] : null),
      setItem: (key: string, value: string) => { store[key] = String(value); },
      removeItem: (key: string) => { delete store[key]; },
    });
    mocked.get.mockImplementation(async (url: string) => {
      const n = /^\/companies\/(?:co|COMP)-(\d)$/.exec(url)?.[1];
      return { data: n ? { id: `co-${n}`, item_number: Number(n), name: `Company ${n}`, status: 'enabled', city: 'Paris', country_iso: 'FR', base_currency: 'EUR', coa_id: null } : { items: [] } };
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('the next company opens on the tab clicked on this one, its list context kept', async () => {
    renderAt('/master-data/companies/COMP-5/overview');
    fireEvent.click(await screen.findByRole('tab', { name: 'shared.labels.details' }));
    expect(await screen.findByText('metrics tab')).toBeInTheDocument();
    expect(store[KEY]).toBe('details');
    fireEvent.click(screen.getByText('other company'));
    await waitFor(() => expect(where()).toBe('/master-data/companies/COMP-6/details?sort=name'));
    expect(tab('shared.labels.details')).toHaveAttribute('aria-selected', 'true');
  });

  it('a link that names its tab, a shared one, is followed and changes nothing', async () => {
    store[KEY] = 'details';
    renderAt('/master-data/companies/COMP-5');
    await screen.findByText('metrics tab');
    fireEvent.click(screen.getByText('shared link'));
    await waitFor(() => expect(where()).toBe('/master-data/companies/COMP-6/overview'));
    expect(store[KEY]).toBe('details');
  });

  it('the next company of the list keeps the tab on screen, whatever the memory', async () => {
    store[KEY] = 'access';
    renderAt('/master-data/companies/COMP-5/details');
    await screen.findByText('metrics tab');
    fireEvent.click(screen.getByRole('button', { name: 'companies.next' }));
    await waitFor(() => expect(where()).toBe('/master-data/companies/COMP-6/details'));
    expect(store[KEY]).toBe('access');
  });

  it('a remembered tab the person may no longer open gives the overview, and stays in memory', async () => {
    store[KEY] = 'access';
    access.admin = false;
    renderAt('/master-data/companies/COMP-5?sort=name');
    await waitFor(() => expect(where()).toBe('/master-data/companies/COMP-5/overview?sort=name'));
    expect(tab('shared.labels.overview')).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('access tab')).toBeNull();
    expect(store[KEY]).toBe('access');
  });

  it('a new company opens on its overview, and remembers nothing', async () => {
    store[KEY] = 'details';
    renderAt('/master-data/companies/new');
    expect(await screen.findByRole('tab', { name: 'shared.labels.overview' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(tab('shared.labels.overview'));
    expect(where()).toBe('/master-data/companies/new');
    expect(store[KEY]).toBe('details');
  });
});
