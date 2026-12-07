import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import ProjectPropertyPanel from './ProjectPropertyPanel';

const stableT = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
const get = vi.hoisted(() => vi.fn());
vi.mock('../../../../api', () => ({ default: { get, patch: vi.fn(), post: vi.fn() } }));
// The signed-in person, so the user pickers lead their list with it (`withMeFirst`).
vi.mock('../../../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: () => true,
    profile: { id: 'me-1', first_name: 'Me', last_name: 'Self', email: 'me@kanap.test' },
  }),
}));

const apiGet = get as unknown as ReturnType<typeof vi.fn>;

const USERS = [
  { id: 'user-1', first_name: 'Bo', last_name: 'Sponsor', email: null },
  { id: 'user-2', first_name: 'Ci', last_name: 'Lead', email: null },
  { id: 'user-3', first_name: 'Di', last_name: 'Sponsor', email: null },
  { id: 'user-4', first_name: 'Ed', last_name: 'Lead', email: null },
];
const COMPANIES = [{ id: 'comp-1', name: 'Fromage & Co SA', item_number: 1 }];
const DEPARTMENTS = [{ id: 'dept-1', name: 'Production', company_id: 'comp-1', item_number: 2 }];

const rowsOf = (params: Record<string, unknown> | undefined, table: Array<{ id: string }>) => {
  const ids = String(params?.ids ?? '').split(',').filter(Boolean);
  return table.filter((row) => ids.includes(row.id));
};

/**
 * The project sheet as it opens: every value there, every lookup answer held back until the
 * test releases it. The lookups are what the pickers read the labels of the chosen values with.
 */
function renderPanelWithLateOptions() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = () => resolve(); });
  apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
    const params = config?.params;
    if (url === '/users/lookup' || url === '/companies/lookup' || url === '/departments/lookup') {
      await gate;
      const table = url === '/users/lookup' ? USERS : url === '/companies/lookup' ? COMPANIES : DEPARTMENTS;
      return { data: { items: rowsOf(params, table), has_more: false } };
    }
    throw new Error(`unexpected ${url}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <ProjectPropertyPanel
            canManage
            categories={[]}
            form={{
              id: 'proj-1',
              status: 'in_progress',
              origin: 'standard',
              company_id: 'comp-1',
              department_id: 'dept-1',
              business_sponsor_id: 'user-1',
              business_lead_id: 'user-2',
              it_sponsor_id: 'user-3',
              it_lead_id: 'user-4',
              business_team: [{ user_id: 'user-5', user_display_name: 'Fi Member' }],
              it_team: [],
              source_requests: [],
            }}
            onCategoryChange={() => {}}
            onCompanyChange={() => {}}
            onLocalUpdate={() => {}}
            onPlannedEndChange={() => {}}
            onPlannedStartChange={() => {}}
            onRefetch={async () => undefined}
            onSourceChange={() => {}}
            onStatusChange={() => {}}
            onStreamChange={() => {}}
            onUpdate={() => {}}
            originLabels={{}}
            sources={[]}
            statusOptions={[{ value: 'in_progress', label: 'In progress' }]}
            streams={[]}
          />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { ...result, release: () => release() };
}

describe('the project property panel, its selectors with their values before their options', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
    apiGet.mockReset();
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  const muiWarnings = () => [...warn.mock.calls, ...error.mock.calls]
    .map((call) => String(call[0]))
    .filter((text) => /out-of-range|MUI/.test(text));

  // The sheet opens with the project in hand and the lookups on their way: each picker holds
  // its value as "…" until its label arrives. What this proves is the four person selectors:
  // the user list leads with the signed-in person, so their options were never empty while
  // pending, and MUI warned on every render about a value no option matches. Company and
  // department prove nothing: while their labels load, their lists hold the value's own
  // placeholder and nothing else, so MUI has no mismatch to warn about there.
  it('keeps the console clean while the values wait for their labels, and shows them after', async () => {
    const { release } = renderPanelWithLateOptions();
    await waitFor(() => expect(screen.getAllByDisplayValue('…')).toHaveLength(6));
    expect(muiWarnings()).toEqual([]);
    release();
    for (const name of ['Bo Sponsor', 'Ci Lead', 'Di Sponsor', 'Ed Lead', 'Fromage & Co SA', 'Production']) {
      await waitFor(() => expect(screen.getByDisplayValue(name)).toBeTruthy());
    }
    expect(screen.queryAllByDisplayValue('…')).toHaveLength(0);
    expect(muiWarnings()).toEqual([]);
  });
});