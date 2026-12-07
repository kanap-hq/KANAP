import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import SettingsPage from '../SettingsPage';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn(), put: vi.fn() }));
const costsLevel = vi.hoisted(() => ({ value: null as null | 'reader' | 'contributor' | 'admin' }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('react-i18next', () => {
  const t = (key: string, options?: Record<string, unknown>) => (options && typeof options === 'object' ? `${key} ${JSON.stringify(options)}` : key);
  return {
    initReactI18next: { type: '3rdParty', init: () => undefined },
    useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  };
});
const RANK = { reader: 1, contributor: 2, member: 3, admin: 4 } as const;
vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: keyof typeof RANK) => (resource === 'portfolio_costs'
      ? !!costsLevel.value && RANK[costsLevel.value] >= RANK[level]
      : true),
  }),
}));

const TYPES = [
  { id: 'internal', name: 'Internal team', is_system: false, is_active: true, usage_count: 3 },
  { id: 'external', name: 'Contractors', is_system: false, is_active: true, usage_count: 1 },
];

function renderTab() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/portfolio/settings/contract-types']}>
            <Routes>
              <Route path="/portfolio/settings/:tab" element={<SettingsPage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const rateOf = (name: string) => screen.findByRole('textbox', { name: `settings.employmentTypes.dailyCostOf {"name":"${name}"}` }) as Promise<HTMLInputElement>;

describe('the daily cost of the contract types', () => {
  beforeEach(() => {
    api.get.mockReset().mockImplementation(async (url: string) => {
      if (url === '/portfolio/employment-types') return { data: TYPES };
      if (url === '/portfolio/cost-rates') return { data: { currency: 'EUR', employment_types: [{ employment_type_id: 'internal', daily_rate: 480 }], contributors: [] } };
      return { data: [] };
    });
    api.put.mockReset().mockResolvedValue({ data: {} });
    api.delete.mockReset().mockResolvedValue({ data: {} });
  });

  it('has no column, and reads no rate, without the detailed level of the costs', async () => {
    costsLevel.value = 'reader';
    renderTab();
    expect(await screen.findByText('Internal team')).toBeInTheDocument();
    expect(screen.queryByText(/dailyCostColumn/)).toBeNull();
    expect(screen.queryByRole('textbox', { name: /dailyCostOf/ })).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith('/portfolio/cost-rates');
  });

  it('shows each type its cost, read-only, to a detailed reader', async () => {
    costsLevel.value = 'contributor';
    renderTab();
    const internal = await rateOf('Internal team');
    expect(internal.value).toBe('480');
    expect(internal.readOnly).toBe(true);
    expect((await rateOf('Contractors')).value).toBe('');
    expect(screen.getByText('settings.employmentTypes.dailyCostColumn {"currency":"EUR"}')).toBeInTheDocument();
  });

  it('lets the administrator of the costs set a cost and clear one, each saved on leaving the field', async () => {
    costsLevel.value = 'admin';
    renderTab();
    const external = await rateOf('Contractors');
    expect(external.readOnly).toBe(false);
    fireEvent.change(external, { target: { value: '800' } });
    fireEvent.blur(external);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/portfolio/cost-rates/employment-types/external', { daily_rate: 800 }));
    const internal = await rateOf('Internal team');
    fireEvent.change(internal, { target: { value: '' } });
    fireEvent.blur(internal);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/portfolio/cost-rates/employment-types/internal'));
  });
});
