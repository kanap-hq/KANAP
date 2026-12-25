import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import ContributorWorkspacePage from './ContributorWorkspacePage';

vi.mock('../../api', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn(), put: vi.fn() },
}));

// Mutable so a case can take a permission away or turn the tenant's SSO on.
// Every member is created once: an identity that changes per render would
// re-create the page's autosave callbacks on every pass.
const auth = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  tenantAuth: null as { sso_provider: string; sso_enabled: boolean } | null,
  denied: new Set<string>(),
  /** When set, the levels held per resource (the others none), in place of `denied`. */
  levels: null as Record<string, string> | null,
  refreshMe: vi.fn(),
}));

const LEVEL_RANK: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };

vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level = 'reader') => (auth.levels
      ? (LEVEL_RANK[auth.levels[resource]] ?? 0) >= (LEVEL_RANK[level] ?? 1)
      : !auth.denied.has(resource)),
    profile: auth.profile,
    tenantAuth: auth.tenantAuth,
    refreshMe: auth.refreshMe,
  }),
}));

vi.mock('react-i18next', () => ({
  // The i18n module is loaded through the history's catalog labels (`useItOpsEnumOptions`).
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts?.count !== undefined ? `${key}:${opts.count}` : key),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../components/reports/ChartCard', () => ({ default: () => <div data-testid="chart" /> }));
vi.mock('./components/ContributorTimeLog', () => ({ default: () => <div data-testid="time-log" /> }));
vi.mock('../../components/fields/CompanySelect', () => ({ default: () => <div data-testid="company-select" /> }));

const theme = createAppTheme('light');
const CONTRIBUTOR_ID = '8c744aca-52d4-4404-8079-763c1ea9a2a7';
const CONTRIBUTOR_REF = 'MEM-12';
// The reference of a contributor before MEM-n (CTR-n is now a contract's).
const LEGACY_REF = 'CTR-12';

function contributor(overrides: Record<string, unknown> = {}) {
  return {
    id: CONTRIBUTOR_ID,
    item_number: 12,
    user_id: 'user-9',
    user_display_name: 'Antoine KANDEL',
    user_email: 'antoine@example.com',
    job_title: 'Cheese buyer',
    external_auth_provider: null,
    areas_of_expertise: [],
    skills: [{ skill_id: 'skill-1', proficiency: 2 }],
    project_availability: '0.0',
    notes: 'Initial notes',
    team_id: null,
    manager_user_id: null,
    manager_source: null,
    manager_name: null,
    employment_type_id: 'type-1',
    employment_type_name: 'Internal',
    default_source_id: null,
    default_category_id: null,
    default_stream_id: null,
    default_company_id: null,
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <div data-testid="location">{location.pathname}</div>
      <div data-testid="navigation-type">{useNavigationType()}</div>
    </>
  );
}

function renderAt(path: string) {
  // Same staleTime as lib/queryClient.tsx: a seeded cache entry must not refetch on mount.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={queryClient}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/portfolio/contributors/me" element={<ContributorWorkspacePage />} />
              <Route path="/portfolio/contributors/me/:tab" element={<ContributorWorkspacePage />} />
              <Route path="/portfolio/contributors/:id" element={<ContributorWorkspacePage />} />
              <Route path="/portfolio/contributors/:id/:tab" element={<ContributorWorkspacePage />} />
            </Routes>
            <LocationProbe />
          </MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const MANAGER = { id: 'mgr-cfg', item_number: 7, user_id: 'user-3', user_display_name: 'Grace HOPPER' };

function mockGets(
  selfConfig: unknown | 'missing' = 'missing',
  opts: { subject?: Record<string, unknown>; listItems?: unknown[] } = {},
) {
  const subject = contributor(opts.subject);
  vi.mocked(api.get).mockImplementation(async (url: string, config?: { params?: unknown }) => {
    if (url === `/portfolio/team-members/${CONTRIBUTOR_ID}` || url === `/portfolio/team-members/${CONTRIBUTOR_REF}` || url === `/portfolio/team-members/${LEGACY_REF}`) return { data: subject };
    if (url === '/portfolio/employment-types') {
      return { data: [
        { id: 'type-1', name: 'Internal', is_active: true },
        { id: 'type-2', name: 'External', is_active: true },
      ] };
    }
    if (url === '/users/lookup') {
      const people = [
        { id: 'user-3', first_name: 'Grace', last_name: 'Hopper' },
        { id: 'user-9', first_name: 'Antoine', last_name: 'Kandel' },
      ];
      const params = config?.params as Record<string, unknown> | undefined;
      const ids = params?.ids ? String(params.ids).split(',') : null;
      return { data: { items: ids ? people.filter((p) => ids.includes(p.id)) : people, has_more: false } };
    }
    if (url === '/portfolio/team-members/me') {
      if (selfConfig === 'missing') {
        const error: any = new Error('Not found');
        error.response = { status: 404 };
        throw error;
      }
      return { data: selfConfig };
    }
    if (url.endsWith('/time-stats')) return { data: { userId: 'user-9', averageProjectDays: 0, monthly: [] } };
    if (url === '/portfolio/teams') return { data: [] };
    if (url === '/portfolio/team-members') return { data: { items: opts.listItems ?? [subject] } };
    if (url === '/portfolio/skills') {
      return { data: { items: [
        { id: 'skill-1', category: 'Business applications', name: 'Office suite', enabled: true },
        { id: 'skill-2', category: 'Data', name: 'Data governance', enabled: true },
      ] } };
    }
    if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
    if (url === '/companies') return { data: { items: [] } };
    return { data: null };
  });
}

function jobTitleField() {
  return screen.findByLabelText('portfolio:workspace.contributor.fields.jobTitle') as Promise<HTMLInputElement>;
}

function notesField() {
  return screen.getByPlaceholderText('portfolio:workspace.contributor.placeholders.notes') as HTMLTextAreaElement;
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.patch).mockReset();
  auth.profile = { id: 'user-1', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' };
  auth.tenantAuth = null;
  auth.denied.clear();
  auth.levels = null;
  auth.refreshMe.mockClear();
  mockGets();
});

describe('a contributor that does not load', () => {
  const refuse = (status: number) => {
    const usual = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => {
      if (url !== '/portfolio/team-members/MEM-999') return usual(url, config);
      throw Object.assign(new Error('refused'), { response: { status } });
    });
  };

  it('opens the not found page for an address without a contributor, never my own record', async () => {
    refuse(404);
    renderAt('/portfolio/contributors/MEM-999');
    expect(await screen.findByText('portfolio:workspace.contributor.states.notFound')).toBeVisible();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/portfolio/contributors');
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
  });

  it('says why another failure leaves the page empty', async () => {
    refuse(500);
    renderAt('/portfolio/contributors/MEM-999');
    expect(await screen.findByRole('alert')).toHaveTextContent('common:messages.loadFailed');
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
    expect(screen.queryByPlaceholderText('portfolio:workspace.contributor.placeholders.notes')).toBeNull();
  });
});

describe('ContributorWorkspacePage autosave', () => {

  it('keeps a zero availability instead of falling back to the default', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const hits = await screen.findAllByText('portfolio:workspace.contributor.values.daysPerMonthShort:0');
    expect(hits.length).toBeGreaterThan(0);
  });

  it('shows the availability a week beside the days a month, in the header and the panel', async () => {
    mockGets('missing', { subject: { project_availability: '10' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findAllByText(/portfolio:workspace\.contributor\.values\.daysPerWeekShort:2\.3/)).not.toHaveLength(0);
  });

  it('leads to the roadmap with the reports, the planning and the projects, and not without the reports', async () => {
    const view = renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByRole('link', { name: 'planning.board.seeInRoadmap' }))
      .toHaveAttribute('href', `/portfolio/planning?view=board&contributor=${CONTRIBUTOR_REF}`);
    view.unmount();
    auth.denied.add('portfolio_reports');
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    await screen.findAllByText('portfolio:workspace.contributor.values.daysPerMonthShort:0');
    expect(screen.queryByRole('link', { name: 'planning.board.seeInRoadmap' })).toBeNull();
  });

  it('an edit made while a save is in flight survives that save', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    vi.mocked(api.patch)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ data: { id: CONTRIBUTOR_ID } });

    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await waitFor(() => notesField());
    fireEvent.change(field, { target: { value: 'first' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(api.patch).toHaveBeenLastCalledWith(`/portfolio/team-members/${CONTRIBUTOR_REF}`, { notes: 'first' });

    // Second edit while the first PATCH is still pending.
    fireEvent.change(notesField(), { target: { value: 'first second' } });
    await act(async () => { resolveFirst({ data: contributor({ notes: 'first' }) }); });

    expect(notesField().value).toBe('first second');
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(api.patch).toHaveBeenLastCalledWith(`/portfolio/team-members/${CONTRIBUTOR_REF}`, { notes: 'first second' });
    expect(notesField().value).toBe('first second');
  });

  it('a failed save shows the error, rolls the cache back and blocks the tab change', async () => {
    vi.mocked(api.patch).mockRejectedValue(new Error('boom'));
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await waitFor(() => notesField());
    const getCallsBefore = vi.mocked(api.get).mock.calls.filter(([url]) => url === `/portfolio/team-members/${CONTRIBUTOR_REF}`).length;

    fireEvent.change(field, { target: { value: 'will fail' } });
    fireEvent.click(screen.getByRole('tab', { name: 'portfolio:workspace.contributor.tabs.skills' }));

    await screen.findByRole('alert');
    expect(screen.getByTestId('location').textContent).toBe(`/portfolio/contributors/${CONTRIBUTOR_REF}/general`);
    await waitFor(() => {
      const refetches = vi.mocked(api.get).mock.calls.filter(([url]) => url === `/portfolio/team-members/${CONTRIBUTOR_REF}`).length;
      expect(refetches).toBeGreaterThan(getCallsBefore);
    });
    await waitFor(() => expect(notesField().value).toBe('Initial notes'));
  });

  it('creates the self-service config on the first save and adopts its id', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { id: 'new-config' } });
    renderAt('/portfolio/contributors/me');
    const field = await waitFor(() => notesField());
    fireEvent.change(field, { target: { value: 'hello' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/portfolio/team-members/me', { notes: 'hello' }), { timeout: 2000 });
    await waitFor(() => {
      expect(vi.mocked(api.get).mock.calls.some(([url]) => url === '/portfolio/team-members/new-config/time-stats')).toBe(true);
    });
  });

  it('shows the MEM reference on the self route once the first save creates the config', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { id: 'new-config', item_number: 3 } });
    renderAt('/portfolio/contributors/me');
    const field = await waitFor(() => notesField());
    expect(screen.queryByText('MEM-3')).toBeNull();
    fireEvent.change(field, { target: { value: 'hello' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/portfolio/team-members/me', { notes: 'hello' }), { timeout: 2000 });
    expect(await screen.findByText('MEM-3')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/portfolio/contributors/me/general');
  });

  it('shows the MEM reference on the self route when the config exists', async () => {
    mockGets(contributor({ user_id: 'user-1' }));
    renderAt('/portfolio/contributors/me');
    expect(await screen.findByText(CONTRIBUTOR_REF)).toBeTruthy();
  });

  it('redirects legacy /defaults links to the general tab', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}/defaults`);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/portfolio/contributors/${CONTRIBUTOR_REF}/general`));
  });

  it('rewrites a legacy UUID URL to the MEM reference, keeping the tab', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_ID}/skills`);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/portfolio/contributors/${CONTRIBUTOR_REF}/skills`));
    // The record loaded by UUID is reused under the reference key: no second fetch.
    const fetches = vi.mocked(api.get).mock.calls.filter(([url]) => url === `/portfolio/team-members/${CONTRIBUTOR_REF}`).length;
    expect(fetches).toBe(0);
    expect(screen.getAllByText(CONTRIBUTOR_REF).length).toBeGreaterThan(0);
  });

  it('opens the former CTR address and replaces it with the MEM one, keeping the tab and the history', async () => {
    renderAt(`/portfolio/contributors/${LEGACY_REF}/skills`);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/portfolio/contributors/${CONTRIBUTOR_REF}/skills`));
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url === `/portfolio/team-members/${LEGACY_REF}`)).toBe(true);
    expect(screen.getAllByText(CONTRIBUTOR_REF).length).toBeGreaterThan(0);
    // `replace`: the former address leaves no entry behind it.
    expect(screen.getByTestId('navigation-type').textContent).toBe('REPLACE');
  });

  it('shows the History tab last and opens the contributor\'s history there', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}/history`);
    await screen.findByRole('tab', { name: 'portfolio:labels.history' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs[tabs.length - 1].textContent).toBe('portfolio:labels.history');
    expect(tabs[tabs.length - 1].getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(vi.mocked(api.get).mock.calls.some(([url]) => url === `/records/portfolio_team_member_configs/${CONTRIBUTOR_ID}/history`)).toBe(true));
  });

  it('shows the History tab on the person\'s own page', async () => {
    auth.levels = { tasks: 'reader' };
    mockGets(contributor({ user_id: 'user-1' }));
    renderAt('/portfolio/contributors/me/history');
    await screen.findByText(CONTRIBUTOR_REF);
    await waitFor(() => expect(vi.mocked(api.get).mock.calls.some(([url]) => url === `/records/portfolio_team_member_configs/${CONTRIBUTOR_ID}/history`)).toBe(true));
  });

  it('shows no History tab on the person\'s own page before its first save, and shows it once saved', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { id: 'new-config', item_number: 3 } });
    renderAt('/portfolio/contributors/me/history');
    const field = await waitFor(() => notesField());
    expect(screen.queryByRole('tab', { name: 'portfolio:labels.history' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'portfolio:workspace.contributor.tabs.general' }).getAttribute('aria-selected')).toBe('true');
    expect(vi.mocked(api.get).mock.calls.some(([url]) => String(url).startsWith('/records/'))).toBe(false);
    fireEvent.change(field, { target: { value: 'hello' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/portfolio/team-members/me', { notes: 'hello' }), { timeout: 2000 });
    expect(await screen.findByRole('tab', { name: 'portfolio:labels.history' })).toBeTruthy();
  });

  it('adds a skill with the chosen level from the header dialog', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { id: CONTRIBUTOR_ID } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}/skills`);
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.contributor.actions.addSkill' }));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Data' } });
    fireEvent.click(await screen.findByText('Data governance'));
    fireEvent.click(within(dialog).getAllByRole('radio')[3]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.add' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(`/portfolio/team-members/${CONTRIBUTOR_REF}`, {
      skills: [{ skill_id: 'skill-1', proficiency: 2 }, { skill_id: 'skill-2', proficiency: 4 }],
    }), { timeout: 2000 });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Data governance')).toBeTruthy();
  });
});

describe('ContributorWorkspacePage monthly effort chart', () => {
  /** The API's 12-month window, zero-filled: what a contributor without time entries comes back with. */
  function zeroMonthly() {
    return Array.from({ length: 12 }, (_, i) => ({
      yearMonth: `2025-${String(i + 1).padStart(2, '0')}`,
      projectDays: 0,
      otherDays: 0,
      totalDays: 0,
    }));
  }

  function mockTimeStats(monthly: unknown[]) {
    const base = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => (
      url.endsWith('/time-stats')
        ? { data: { userId: 'user-9', averageProjectDays: 0, monthly } }
        : base(url, config)
    ) as any);
  }

  it('shows the empty state when the 12 months are all zero, as for an absent series', async () => {
    mockTimeStats(zeroMonthly());
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByText('portfolio:workspace.contributor.states.noTimeData')).toBeTruthy();
    expect(screen.queryByTestId('chart')).toBeNull();
  });

  it('shows the empty state for an absent series', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByText('portfolio:workspace.contributor.states.noTimeData')).toBeTruthy();
    expect(screen.queryByTestId('chart')).toBeNull();
  });

  it('keeps the chart for a fractional day on a single month', async () => {
    mockTimeStats(zeroMonthly().map((m, i) => (i === 5 ? { ...m, projectDays: 0.5, totalDays: 0.5 } : m)));
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByTestId('chart')).toBeTruthy();
    expect(screen.queryByText('portfolio:workspace.contributor.states.noTimeData')).toBeNull();
  });

  it('keeps the chart when the load sits on a single activity', async () => {
    mockTimeStats(zeroMonthly().map((m, i) => (i === 2 ? { ...m, otherDays: 1, totalDays: 1 } : m)));
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByTestId('chart')).toBeTruthy();
    expect(screen.queryByText('portfolio:workspace.contributor.states.noTimeData')).toBeNull();
  });
});

describe('ContributorWorkspacePage manager and employment type', () => {
  beforeEach(() => {
    vi.mocked(api.patch).mockResolvedValue({ data: { id: CONTRIBUTOR_ID } });
  });

  const openEmploymentTypeSelect = async () => {
    fireEvent.mouseDown(await screen.findByText('Internal'));
    return within(await screen.findByRole('listbox'));
  };

  const managerField = () => screen.findByPlaceholderText('portfolio:workspace.contributor.values.noManager') as Promise<HTMLInputElement>;

  it('saves the manager picked in the drawer, excluding the contributor themselves', async () => {
    mockGets();
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await managerField();
    act(() => { field.focus(); });
    fireEvent.mouseDown(field);
    fireEvent.change(field, { target: { value: 'a' } });

    const options = within(await screen.findByRole('listbox'));
    await waitFor(() => expect(options.queryByText('Grace Hopper')).toBeTruthy());
    // user-9 is the contributor under edit: nobody manages themselves.
    expect(options.queryByText('Antoine Kandel')).toBeNull();

    fireEvent.click(options.getByText('Grace Hopper'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      `/portfolio/team-members/${CONTRIBUTOR_REF}`,
      { manager_user_id: 'user-3' },
    ), { timeout: 2000 });
  });

  it('clears the manager as an explicit null', async () => {
    mockGets('missing', { subject: { manager_user_id: 'user-3', manager_source: 'manual', manager_name: 'Grace HOPPER' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await managerField();
    await waitFor(() => expect(field.value).toBe('Grace Hopper'));
    fireEvent.click(screen.getByLabelText('Clear'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      `/portfolio/team-members/${CONTRIBUTOR_REF}`,
      { manager_user_id: null },
    ), { timeout: 2000 });
  });

  it('shows an Entra manager read-only, with no picker', async () => {
    mockGets('missing', { subject: { manager_user_id: 'user-3', manager_source: 'entra', manager_name: 'Grace HOPPER' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByText('portfolio:workspace.contributor.values.fromEntra')).toBeTruthy();
    expect(screen.queryByPlaceholderText('portfolio:workspace.contributor.values.noManager')).toBeNull();
  });

  it('keeps an orphaned Entra manager editable', async () => {
    // The account was deleted: the foreign key nulled the id, the source stayed.
    mockGets('missing', { subject: { manager_user_id: null, manager_source: 'entra' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await managerField()).toBeTruthy();
    expect(screen.queryByText('portfolio:workspace.contributor.values.fromEntra')).toBeNull();
  });

  it('reads the default values for a portfolio settings reader, who may not change them', async () => {
    auth.levels = { portfolio_settings: 'reader' };
    mockGets('missing', { subject: { default_source_id: 'source-1', default_category_id: 'category-1', default_stream_id: 'stream-1' } });
    const base = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => (url === '/portfolio/classification/all'
      ? { data: {
        sources: [{ id: 'source-1', name: 'Strategic plan', is_active: true }],
        categories: [{ id: 'category-1', name: 'Infrastructure', is_active: true }],
        streams: [{ id: 'stream-1', category_id: 'category-1', name: 'Network', is_active: true }],
      } }
      : base(url, config)) as any);
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/portfolio/classification/all'));
    expect(api.get).toHaveBeenCalledWith('/portfolio/teams');
    expect(api.get).toHaveBeenCalledWith('/portfolio/employment-types');
    // The names show, read-only, not only the calls.
    for (const name of ['Strategic plan', 'Infrastructure', 'Network']) {
      const field = await screen.findByDisplayValue(name) as HTMLInputElement;
      expect(field.disabled).toBe(true);
    }
  });

  it('says a default company is set, without asking its name, to a person who cannot read the company lookup', async () => {
    auth.levels = { portfolio_settings: 'reader' };
    mockGets('missing', { subject: { default_company_id: 'company-1' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByText('admin:auditLogs.history.unnamed.company')).toBeTruthy();
    // The picker, which reads `/companies/lookup`, is not drawn.
    expect(screen.queryByTestId('company-select')).toBeNull();
    expect(vi.mocked(api.get).mock.calls.some(([url]) => String(url).startsWith('/companies'))).toBe(false);
  });

  it('keeps the company picker for a person who reads the company lookup', async () => {
    auth.levels = { portfolio_settings: 'reader', tasks: 'reader' };
    mockGets('missing', { subject: { default_company_id: 'company-1' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByTestId('company-select')).toBeTruthy();
    expect(screen.queryByText('admin:auditLogs.history.unnamed.company')).toBeNull();
  });

  it('shows no daily cost and reads no rate below the detailed level of the costs', async () => {
    auth.levels = { portfolio_settings: 'admin', portfolio_costs: 'reader' };
    mockGets();
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByText('Internal')).toBeInTheDocument();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/portfolio/employment-types'));
    expect(screen.queryByRole('textbox', { name: /contributor\.fields\.dailyCost/ })).toBeNull();
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url === '/portfolio/cost-rates')).toBe(false);
  });

  it('shows the daily cost, read-only, to a detailed reader of the costs', async () => {
    auth.levels = { portfolio_settings: 'admin', portfolio_costs: 'contributor' };
    mockGets();
    const base = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => (url === '/portfolio/cost-rates'
      ? { data: { currency: 'EUR', employment_types: [], contributors: [{ contributor_id: CONTRIBUTOR_ID, user_id: 'u-x', daily_rate: 650 }] } }
      : base(url, config)) as any);
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await screen.findByRole('textbox', { name: /contributor\.fields\.dailyCost/ }) as HTMLInputElement;
    expect(field.value).toBe('650');
    expect(field.readOnly).toBe(true);
  });

  it('saves the employment type', async () => {
    mockGets();
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    fireEvent.click((await openEmploymentTypeSelect()).getByText('External'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      `/portfolio/team-members/${CONTRIBUTOR_REF}`,
      { employment_type_id: 'type-2' },
    ), { timeout: 2000 });
  });

  it('offers no empty choice for the contract type', async () => {
    mockGets();
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const options = await openEmploymentTypeSelect();
    expect(options.getAllByRole('option').map((o) => o.textContent)).toEqual(['Internal', 'External']);
  });

  it('saves the job title on blur, and only when it changed', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await jobTitleField();
    // eslint-disable-next-line no-console
    await waitFor(() => expect(field.value).toBe('Cheese buyer'));

    // A blur with nothing typed must cost nothing: the write goes to `users`
    // and would leave an audit row per visit.
    fireEvent.blur(field);
    expect(api.patch).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: '  Head of cheese  ' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      `/portfolio/team-members/${CONTRIBUTOR_REF}`,
      { job_title: 'Head of cheese' },
    ), { timeout: 2000 });
  });

  it('sends an emptied job title as an explicit null', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await jobTitleField();
    await waitFor(() => expect(field.value).toBe('Cheese buyer'));
    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      `/portfolio/team-members/${CONTRIBUTOR_REF}`,
      { job_title: null },
    ), { timeout: 2000 });
  });

  it('locks the job title on an Entra account and says where it comes from', async () => {
    auth.tenantAuth = { sso_provider: 'entra', sso_enabled: true };
    mockGets('missing', { subject: { external_auth_provider: 'entra' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);

    const field = await jobTitleField();
    expect(field.readOnly).toBe(true);
    expect(await screen.findByText('portfolio:workspace.contributor.values.fromEntra')).toBeTruthy();

    fireEvent.change(field, { target: { value: 'Typed by hand' } });
    fireEvent.blur(field);
    await new Promise((resolve) => { setTimeout(resolve, 1200); });
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('leaves an Entra account editable once the tenant no longer signs in through it', async () => {
    // Nothing syncs the column any more, so the value is ours again.
    auth.tenantAuth = { sso_provider: 'entra', sso_enabled: false };
    mockGets('missing', { subject: { external_auth_provider: 'entra' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect((await jobTitleField()).readOnly).toBe(false);
  });

  it('shows someone else\'s job title read-only without users:admin', async () => {
    auth.denied.add('users');
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await jobTitleField();
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe('Cheese buyer');
    // Not an Entra lock: nothing claims the directory owns it.
    expect(screen.queryByText('portfolio:workspace.contributor.values.fromEntra')).toBeNull();
  });

  it('lets a contributor edit their own job title without users:admin', async () => {
    auth.denied.add('users');
    auth.profile = { id: 'user-9', first_name: 'Antoine', last_name: 'Kandel' };
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await jobTitleField();
    expect(field.readOnly).toBe(false);

    fireEvent.change(field, { target: { value: 'Head of cheese' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      `/portfolio/team-members/${CONTRIBUTOR_REF}`,
      { job_title: 'Head of cheese' },
    ), { timeout: 2000 });
    // Their own `users` row changed, so the signed-in profile must catch up.
    await waitFor(() => expect(auth.refreshMe).toHaveBeenCalled());
  });

  it('opens the manager from the metadata bar when they are a contributor', async () => {
    mockGets('missing', {
      subject: { manager_user_id: 'user-3', manager_source: 'manual', manager_name: 'Grace HOPPER' },
      listItems: [contributor(), MANAGER],
    });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const link = await screen.findByRole('button', { name: /metadata\.manager\s*Grace HOPPER/ });
    fireEvent.click(link);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/portfolio/contributors/MEM-7/general'));
  });

  it('leaves a manager who is not a contributor unlinked', async () => {
    mockGets('missing', { subject: { manager_user_id: 'user-3', manager_source: 'manual', manager_name: 'Grace HOPPER' } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    await screen.findAllByText('Grace HOPPER');
    expect(screen.queryByRole('button', { name: /metadata\.manager\s*Grace HOPPER/ })).toBeNull();
  });

  it('shows the address of a manager who has no name, not "no manager"', async () => {
    // The read names such a manager by their address, as the title of the page does for a
    // contributor without one: there is a manager, and the page has something to show.
    mockGets('missing', {
      subject: { manager_user_id: 'user-3', manager_source: 'manual', manager_name: 'nameless.manager@example.test' },
    });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    expect(await screen.findByText('nameless.manager@example.test')).toBeTruthy();
    expect(screen.queryByText('portfolio:workspace.contributor.metadata.noManager')).toBeNull();
  });

  it('hides both fields on the self-service route', async () => {
    mockGets(contributor());
    renderAt('/portfolio/contributors/me');
    await waitFor(() => notesField());
    expect(screen.queryByText('portfolio:workspace.contributor.fields.manager')).toBeNull();
    expect(screen.queryByText('portfolio:workspace.contributor.fields.employmentType')).toBeNull();
  });
});

/** An API error as axios rejects it. */
function apiError(status: number, code: string) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status, data: { code, message: code }, headers: {} } });
}

describe('ContributorWorkspacePage autosave on refused and busy saves', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a conflict is not kept: the stored notes come back and leaving is free', async () => {
    vi.mocked(api.patch).mockRejectedValue(apiError(409, 'parent_gone'));
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await waitFor(() => notesField());
    fireEvent.change(field, { target: { value: 'refused' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(await screen.findByText('errors:parent_gone')).toBeInTheDocument();
    await waitFor(() => expect(notesField().value).toBe('Initial notes'));

    // Nothing kept: the tab change goes through without sending it again.
    fireEvent.click(screen.getByRole('tab', { name: 'portfolio:workspace.contributor.tabs.skills' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/portfolio/contributors/${CONTRIBUTOR_REF}/skills`));
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('a busy save is kept, leaving asks first, and leaving drops it and shows the stored notes again', async () => {
    vi.mocked(api.patch).mockRejectedValue(apiError(503, 'busy'));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await waitFor(() => notesField());
    fireEvent.change(field, { target: { value: 'kept while busy' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1), { timeout: 2000 });
    await act(async () => { await vi.advanceTimersByTimeAsync(8_000); });
    expect(api.patch).toHaveBeenCalledTimes(4);
    expect(await screen.findByText('errors:notSavedYet')).toBeInTheDocument();
    expect(notesField().value).toBe('kept while busy');

    fireEvent.click(screen.getByRole('tab', { name: 'portfolio:workspace.contributor.tabs.skills' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('common:autosave.leaveMessage')).toBeInTheDocument();
    expect(api.patch).toHaveBeenCalledTimes(5);
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:autosave.leaveConfirm' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/portfolio/contributors/${CONTRIBUTOR_REF}/skills`));

    fireEvent.click(screen.getByRole('tab', { name: 'portfolio:workspace.contributor.tabs.general' }));
    await waitFor(() => expect(notesField().value).toBe('Initial notes'));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(api.patch).toHaveBeenCalledTimes(5);
  });
});

describe('ContributorWorkspacePage daily cost save feedback', () => {
  beforeEach(() => {
    vi.mocked(api.put).mockReset();
    auth.levels = { portfolio_settings: 'admin', portfolio_costs: 'admin' };
    mockGets();
    const base = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => (url === '/portfolio/cost-rates'
      ? { data: { currency: 'EUR', employment_types: [], contributors: [] } }
      : base(url, config)) as any);
  });

  /** The shared indicator of the top bar (`SaveStatus`), empty while nothing is said. */
  const saveIndicator = () => document.querySelector('[data-save-status]') as HTMLElement;

  const dailyCostInput = async () => (
    await screen.findByRole('textbox', { name: /contributor\.fields\.dailyCost/ })
  ) as HTMLInputElement;

  it('shows the daily cost save in the top bar: saving, then saved', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const input = await dailyCostInput();
    let resolvePut: (value: unknown) => void = () => undefined;
    vi.mocked(api.put).mockImplementationOnce(() => new Promise((resolve) => { resolvePut = resolve; }));

    fireEvent.change(input, { target: { value: '520' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(`/portfolio/cost-rates/contributors/${CONTRIBUTOR_ID}`, { daily_rate: 520 }));
    expect(saveIndicator()).toHaveTextContent('common:status.saving');
    await act(async () => { resolvePut({ data: {} }); });
    await waitFor(() => expect(saveIndicator()).toHaveTextContent('common:status.saved'));
  });

  it('never shows saved for an answer that is not the last one', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const input = await dailyCostInput();
    const putResolvers: Array<(value: unknown) => void> = [];
    vi.mocked(api.put).mockImplementation(() => new Promise((resolve) => { putResolvers.push(resolve); }));

    fireEvent.change(input, { target: { value: '520' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    // A second rate typed while the first request is still on its way.
    fireEvent.change(input, { target: { value: '640' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(saveIndicator()).toHaveTextContent('common:status.saving');

    // The first (older) answer lands after the newer edit: no success the newer edit has not earned.
    await act(async () => { putResolvers[0]({ data: {} }); });
    expect(saveIndicator()).toHaveTextContent('common:status.saving');
    expect(saveIndicator()).not.toHaveTextContent('common:status.saved');

    await act(async () => { putResolvers[1]({ data: {} }); });
    await waitFor(() => expect(saveIndicator()).toHaveTextContent('common:status.saved'));
  });

  it('never shows saved for a refused save, and takes the refusal back on the next rate', async () => {
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const input = await dailyCostInput();
    vi.mocked(api.put).mockRejectedValueOnce(new Error('boom'));

    fireEvent.change(input, { target: { value: '520' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(saveIndicator()).not.toHaveTextContent('common:status.saved');
    await waitFor(() => expect(saveIndicator()).toHaveTextContent('common:status.notSaved'));
    // The refusal stays under the field, as it always was.
    expect(await screen.findByText('workspace.costs.rate.saveFailed')).toBeInTheDocument();

    // A new rate sent after the refusal takes the indicator back, and the field's refusal goes.
    vi.mocked(api.put).mockResolvedValueOnce({ data: {} });
    fireEvent.change(input, { target: { value: '640' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(saveIndicator()).toHaveTextContent('common:status.saved'));
    await waitFor(() => expect(screen.queryByText('workspace.costs.rate.saveFailed')).toBeNull());
  });

  it('keeps the autosave state of the other fields in the same indicator', async () => {
    // The job title needs `users:admin` on someone else's profile.
    auth.levels = { portfolio_settings: 'admin', portfolio_costs: 'admin', users: 'admin' };
    vi.mocked(api.patch).mockResolvedValue({ data: { id: CONTRIBUTOR_ID } });
    renderAt(`/portfolio/contributors/${CONTRIBUTOR_REF}`);
    const field = await jobTitleField();
    await waitFor(() => expect(field.value).toBe('Cheese buyer'));

    let resolvePatch: (value: unknown) => void = () => undefined;
    vi.mocked(api.patch).mockImplementationOnce(() => new Promise((resolve) => { resolvePatch = resolve; }));
    fireEvent.change(field, { target: { value: 'Head of cheese' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(saveIndicator()).toHaveTextContent('common:status.saving');
    await act(async () => { resolvePatch({ data: { id: CONTRIBUTOR_ID } }); });
    await waitFor(() => expect(saveIndicator()).toHaveTextContent('common:status.saved'));
  });
});
