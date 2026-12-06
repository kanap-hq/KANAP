import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProtectedRoute from './ProtectedRoute';

// The resources the person reads; every other right is absent.
const rights = vi.hoisted(() => ({ readers: new Set<string>() }));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    token: 'token',
    isAuthenticating: false,
    serverUnavailable: false,
    sessionExpired: false,
    profile: { role: 'Member', roles: [] },
    claims: { isGlobalAdmin: false, isPlatformAdmin: false, isBillingAdmin: false, permissions: {} },
    hasLevel: (resource: string, level: string) => level === 'reader' && rights.readers.has(resource),
    hasAnyAccess: true,
    subscription: { status: 'active', is_subscription_healthy: true },
  }),
}));
vi.mock('../tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: false }) }));
vi.mock('../config/FeaturesContext', () => ({
  useFeatures: () => ({ config: { deploymentMode: 'multi-tenant', features: { billing: false, aiChat: false, aiSettings: false } } }),
}));
vi.mock('../ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ isLoading: false, isFetching: false, data: undefined }) }));
vi.mock('../pages/PendingAccessPage', () => ({ default: () => null }));

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/portfolio/contributors/me" element={<div>own page</div>} />
          <Route path="/portfolio/contributors/me/:tab" element={<div>own page</div>} />
          <Route path="/portfolio/contributors/:id" element={<div>contributor page</div>} />
          <Route path="/portfolio/contributors/:id/:tab" element={<div>contributor page</div>} />
          <Route path="/403" element={<div>forbidden</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute for a contributor page, as the server serves it', () => {
  beforeEach(() => {
    rights.readers = new Set();
  });

  it('opens one\'s own page to a portfolio settings reader', () => {
    rights.readers = new Set(['portfolio_settings']);
    renderAt('/portfolio/contributors/me');
    expect(screen.getByText('own page')).toBeInTheDocument();
  });

  it('opens another person\'s page to a portfolio settings reader', () => {
    rights.readers = new Set(['portfolio_settings']);
    renderAt('/portfolio/contributors/MEM-2/history');
    expect(screen.getByText('contributor page')).toBeInTheDocument();
  });

  it('opens one\'s own page and its History tab to a portfolio reader without the settings', () => {
    rights.readers = new Set(['portfolio_projects']);
    renderAt('/portfolio/contributors/me/history');
    expect(screen.getByText('own page')).toBeInTheDocument();
  });

  it('refuses another person\'s page to a portfolio reader without the settings', () => {
    rights.readers = new Set(['portfolio_projects']);
    renderAt('/portfolio/contributors/MEM-2');
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it('opens one\'s own page to a person who only reads tasks (a business contributor)', () => {
    rights.readers = new Set(['tasks']);
    renderAt('/portfolio/contributors/me');
    expect(screen.getByText('own page')).toBeInTheDocument();
  });

  it('refuses one\'s own page to a person without any right on the portfolio', () => {
    rights.readers = new Set(['budget']);
    renderAt('/portfolio/contributors/me');
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it('refuses another person\'s page to a person without any right on the portfolio', () => {
    rights.readers = new Set(['budget']);
    renderAt('/portfolio/contributors/MEM-2');
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });
});
