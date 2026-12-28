import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Outlet, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from './config/ThemeContext';
import { KanapDialogProvider } from './components/design';

// An installation without its Microsoft application: the Authentication page exists for every
// workspace (its own OpenID Connect server is set there), connected to Microsoft or not.
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
// `ready`: the session is read (`/auth/me` answered); before, the profile, claims and connection are unknown.
const auth = vi.hoisted(() => ({ provider: 'entra', ready: true }));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('./auth/AuthContext', () => ({
  useAuth: () => ({
    token: 'token',
    isAuthenticating: false,
    serverUnavailable: false,
    sessionExpired: false,
    profile: auth.ready ? { role: 'Administrator', roles: [] } : null,
    claims: auth.ready ? { isGlobalAdmin: true, isPlatformAdmin: false, isBillingAdmin: true, permissions: {} } : null,
    hasLevel: () => auth.ready,
    hasAnyAccess: auth.ready,
    subscription: null,
    dataAccess: null,
    tenantAuth: auth.ready ? { sso_provider: auth.provider, sso_enabled: auth.provider === 'entra' } : null,
  }),
}));
vi.mock('./tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: false, oidcSignIn: null, refreshTenantInfo: async () => undefined }) }));
// The card has its own test (OidcSignInCard.test.tsx).
vi.mock('./components/admin/OidcSignInCard', () => ({ default: () => null, AUTH_SETTINGS_QUERY_KEY: ['admin-auth-settings'], OIDC_QUERY_KEY: ['oidc'], returnedOidcTest: () => null }));
vi.mock('./config/FeaturesContext', () => ({
  FeaturesProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useFeatures: () => ({
    isLoading: false,
    config: { deploymentMode: 'single-tenant', features: { billing: false, email: false, sso: false, aiChat: false, aiSettings: false } },
  }),
}));
vi.mock('./api', () => ({ default: api }));
vi.mock('./i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('./components/history/SettingsHistoryButton', () => ({ SettingsHistoryButton: () => null }));
vi.mock('./ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ isLoading: false, isFetching: false, data: undefined }) }));
vi.mock('./pages/PendingAccessPage', () => ({ default: () => null }));
vi.mock('./components/Layout', () => ({ default: () => <Outlet /> }));
vi.mock('./pages/workspace', () => ({ WorkspaceDashboardPage: () => <div>home page</div> }));
vi.mock('./pages/LoginPage', () => ({ default: () => <div>login page</div> }));

import App from './App';

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[path]}>
            <App />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>
      </KanapDialogProvider>
    </ThemeProvider>
  );
  const view = render(tree());
  return { ...view, rerenderApp: () => view.rerender(tree()) };
}

const LINKED_SETTINGS = {
  data: {
    sso_provider: 'entra',
    entra_tenant_id: 'directory',
    sso_enabled: true,
    entra_metadata: null,
    directory_sync: null,
    disconnect: { keep_password: 1, need_password: 0, password_required: false },
  },
};

describe('App routes: the Authentication page without the Microsoft application', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.post.mockReset();
    auth.ready = true;
  });

  // A reload or a typed address: the routes are drawn before `/auth/me` says the workspace is connected.
  it('opens on a reload, once the session is read', async () => {
    auth.provider = 'entra';
    auth.ready = false;
    api.get.mockResolvedValue(LINKED_SETTINGS);
    const { rerenderApp } = renderAt('/admin/auth');
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/auth');
    auth.ready = true;
    rerenderApp();
    expect(await screen.findByText('auth.entra.appMissing')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/auth');
  });

  it('opens for a workspace connected to Microsoft, on its error state', async () => {
    auth.provider = 'entra';
    api.get.mockResolvedValue({
      data: {
        sso_provider: 'entra',
        entra_tenant_id: 'directory',
        sso_enabled: true,
        entra_metadata: null,
        directory_sync: null,
        disconnect: { keep_password: 1, need_password: 0, password_required: false },
      },
    });
    renderAt('/admin/auth');
    expect(await screen.findByText('auth.entra.appMissing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'auth.actions.disconnect' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'auth.actions.reconnect' })).toBeNull();
    expect(api.get).toHaveBeenCalledWith('/admin/auth/settings');
  });

  it('opens for a workspace never connected', async () => {
    auth.provider = 'none';
    api.get.mockResolvedValue({ data: { ...LINKED_SETTINGS.data, sso_provider: 'none', entra_tenant_id: null, sso_enabled: false, disconnect: null } });
    renderAt('/admin/auth');
    expect(await screen.findByText('auth.entra.appMissing')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/auth');
    expect(screen.queryByRole('button', { name: 'auth.actions.disconnect' })).toBeNull();
  });
});
