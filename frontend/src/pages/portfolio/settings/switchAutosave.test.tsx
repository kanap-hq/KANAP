import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import SettingsPage from '../SettingsPage';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('react-i18next', () => {
  const t = (key: string) => key;
  return {
    initReactI18next: { type: '3rdParty', init: () => undefined },
    useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  };
});
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));

const CRITERION = { id: 'criterion-1', name: 'Impact', enabled: true, inverted: false, weight: '1.00', display_order: 0, values: [] };
const SKILL = { id: 'skill-1', name: 'Kubernetes', category: 'Cloud', enabled: true };

const DATA: Record<string, unknown> = {
  '/portfolio/criteria': [CRITERION],
  '/portfolio/settings': { mandatory_bypass_enabled: false },
  '/portfolio/skills': { items: [SKILL], grouped: { Cloud: [SKILL] } },
};

function renderTab(tab: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[`/portfolio/settings/${tab}`]}>
            <Routes>
              <Route path="/portfolio/settings/:tab" element={<SettingsPage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** The switches of the open tab, in screen order, once loaded. */
async function switches(count: number): Promise<HTMLInputElement[]> {
  await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(count));
  return screen.getAllByRole('checkbox') as HTMLInputElement[];
}

// The criteria tab shows the mandatory bypass switch, then each criterion's.
const CASES: Array<[string, string, number, number, string, Record<string, boolean>]> = [
  ['criteria', 'the mandatory bypass', 2, 0, '/portfolio/settings', { mandatory_bypass_enabled: true }],
  ['criteria', 'a criterion', 2, 1, '/portfolio/criteria/criterion-1', { enabled: false }],
  ['skills', 'a skill', 1, 0, '/portfolio/skills/skill-1', { enabled: false }],
];

describe('portfolio settings switches on the page autosave', () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
    api.get.mockImplementation(async (url: string) => ({ data: DATA[url] ?? [] }));
  });

  it.each(CASES)('in %s, sends %s at once on its route, and says it is saved', async (tab, _what, count, index, url, body) => {
    api.patch.mockResolvedValue({ data: {} });
    renderTab(tab);
    const toggle = (await switches(count))[index];
    const before = toggle.checked;
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(!before);
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith(url, body);
    // The save state, beside the tab's buttons (the criteria's drag and drop has a status region of its own).
    expect(await screen.findByText('common:status.saved')).toHaveAttribute('role', 'status');
  });

  it.each(CASES)('in %s, a refused change of %s shows the stored value again with the refusal', async (tab, _what, count, index) => {
    api.patch.mockRejectedValue({ response: { status: 400, data: { message: 'Refused by the server' } } });
    renderTab(tab);
    const toggle = (await switches(count))[index];
    const before = toggle.checked;
    fireEvent.click(toggle);
    expect(await screen.findByText('Refused by the server')).toBeInTheDocument();
    expect((screen.getAllByRole('checkbox') as HTMLInputElement[])[index].checked).toBe(before);
    expect(screen.getByText('common:status.notSaved')).toHaveAttribute('role', 'status');
  });
});
