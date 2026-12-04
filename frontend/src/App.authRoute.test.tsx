import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Outlet, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from './config/ThemeContext';
import { KanapDialogProvider } from './components/design';

// An installation without its Microsoft application: the Authentication page exists for a
// workspace connected to Microsoft (it shows that state), and only for it.
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const auth = vi.hoisted(() => ({ provider: 'entra' }));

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
    profile: { role: 'Administrator', roles: [] },
    claims: { isGlobalAdmin: true, isPlatformAdmin: false, isBillingAdmin: true, permissions: {} },
    hasLevel: () => true,
    hasAnyAccess: true,
    subscription: null,
    dataAccess: null,
    tenantAuth: { sso_provider: auth.provider, sso_enabled: auth.provider === 'entra' },
  }),
}));
vi.mock('./tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: false }) }));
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
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[path]}>
            <App />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

describe('App routes: the Authentication page without the Microsoft application', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.post.mockReset();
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

  it('does not exist for a workspace never connected', async () => {
    auth.provider = 'none';
    renderAt('/admin/auth');
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/);
    expect(api.get).not.toHaveBeenCalledWith('/admin/auth/settings');
  });
});
