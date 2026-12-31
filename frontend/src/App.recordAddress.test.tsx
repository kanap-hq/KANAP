import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

// `GET /interfaces/map`, `/applications/ids` and the like answer 200 with something else than a
// record: an address that names no record says so instead of opening an empty page.

const t = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'en' } }),
}));
vi.mock('./auth/AuthContext', () => ({
  useAuth: () => ({
    token: 'token', isAuthenticating: false, serverUnavailable: false, sessionExpired: false,
    profile: { role: 'Administrator', roles: [] },
    claims: { isGlobalAdmin: true, isPlatformAdmin: false, isBillingAdmin: false, permissions: {} },
    hasLevel: () => true, hasAnyAccess: true, subscription: null,
  }),
}));
vi.mock('./tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: false }) }));
vi.mock('./config/FeaturesContext', () => ({
  FeaturesProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useFeatures: () => ({
    isLoading: false,
    config: { deploymentMode: 'multi-tenant', features: { billing: false, email: false, sso: false, aiChat: false, aiSettings: false } },
  }),
}));
vi.mock('./ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ isLoading: false, isFetching: false, data: undefined }) }));
vi.mock('./pages/PendingAccessPage', () => ({ default: () => null }));
vi.mock('./components/Layout', () => ({ default: () => <Outlet /> }));
vi.mock('./pages/it/InterfaceWorkspacePage', () => ({ default: () => <div>interface page</div> }));
vi.mock('./pages/it/ApplicationWorkspacePage', () => ({ default: () => <div>application page</div> }));
vi.mock('./pages/it/InterfaceMapPage', () => ({ default: () => <div>interface map</div> }));
vi.mock('./pages/it/ConnectionMapPage', () => ({ default: () => <div>connection map</div> }));

import App from './App';

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /><Where /></MemoryRouter>);

describe('App routes: the address of a record', () => {
  it.each(['/it/interfaces/ids', '/it/interfaces/job-runners/overview', '/it/interfaces/JOBS', '/it/applications/ids'])('says that %s is no record', async (path) => {
    open(path);
    expect(await screen.findByText('recordNotFound.message')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'recordNotFound.backToList' })).toHaveAttribute('href', path.split('/').slice(0, 3).join('/'));
    expect(screen.queryByText(/ page$/)).toBeNull();
  });

  // A new record, a reference, a uuid, and the free code an old link may name an interface by, in any case.
  it.each(['new', 'INT-12', 'int-12-billing', '3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c01', 'SAP-ORDERS', 'sap-orders', 'crm'])('opens /it/interfaces/%s', async (id) => {
    open(`/it/interfaces/${id}/overview`);
    expect(await screen.findByText('interface page')).toBeInTheDocument();
  });

  it.each([['/it/interfaces/map', 'interface map', '/it/interface-map'], ['/it/connections/map', 'connection map', '/it/connection-map']])('%s leads to the map', async (path, page, target) => {
    open(path);
    expect(await screen.findByText(page)).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(target);
  });
});
