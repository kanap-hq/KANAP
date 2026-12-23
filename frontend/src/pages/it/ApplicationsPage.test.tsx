import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

const grid = vi.hoisted(() => ({ calls: [] as any[] }));
const features = vi.hoisted(() => ({ vulnerabilityFeed: false, isLoading: false }));
const auth = vi.hoisted(() => ({ write: true, reader: true }));
const dialogs = vi.hoisted(() => ({ edit: null as any, delete: null as any }));

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => {} } };
});
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    // Reader is its own flag: a re-render can grant or remove it while the page stays mounted.
    hasLevel: (_area: string, level: string) => (level === 'reader' ? auth.reader : auth.reader && auth.write),
    profile: { id: 'u-1' },
  }),
}));
vi.mock('../../tenant/TenantContext', () => {
  const tenant = { tenantSlug: 'acme' };
  return { useTenant: () => tenant };
});
vi.mock('../../components/PageHeader', () => ({ default: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</> }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: (props: any) => { dialogs.delete = props; return null; } }));
vi.mock('../../components/bulk-edit/BulkEditDialog', () => ({ default: (props: any) => { dialogs.edit = props; return null; } }));
vi.mock('../../components/csv', () => ({ CsvExportDialogV2: () => null, CsvImportDialogV2: () => null }));
vi.mock('../../api', () => ({ default: { get: vi.fn(async () => ({ data: Object.assign([], { items: [] }) })), post: vi.fn(), put: vi.fn() } }));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({ config: { features: { vulnerabilityFeed: features.vulnerabilityFeed } }, isLoading: features.isLoading }),
}));
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: unknown) => {
    grid.calls.push(props);
    return <div data-testid="applications-grid" />;
  },
}));

import api from '../../api';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import ApplicationsPage from './ApplicationsPage';

const lastProps = () => grid.calls[grid.calls.length - 1] as {
  columns: Array<{ field?: string; colId?: string; cellRenderer?: React.FC<any>; sortable?: boolean; filterParams?: any }>;
  onListRequestChange: (request: { params: Record<string, unknown>; total: number }) => void;
  onCellClicked?: (event: unknown) => void;
  refreshKey: number;
  extraParams: Record<string, unknown>;
  initialState?: { filter?: { filterModel?: Record<string, unknown> } };
  onGridApiReady: (api: unknown) => void;
  onColumnStateChange: (state: Array<{ colId: string; hide?: boolean }>) => void;
};

function pageTree(client: QueryClient, search: string) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/it/applications${search}`]}><ApplicationsPage /></MemoryRouter>
    </QueryClientProvider>
  );
}

function renderPage(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(pageTree(client, search));
  return { ...view, rerenderPage: () => view.rerender(pageTree(client, search)) };
}

/** The columns of the list's data, without the selection column. */
const dataColumns = () => lastProps().columns.filter((column) => column.colId !== 'select');
const selectColumn = () => lastProps().columns.find((column) => column.colId === 'select');
/** A click in an application's selection cell, as the grid reports it. */
const tick = (row: Record<string, unknown>) => act(() => lastProps().onCellClicked!({
  data: row, node: {}, column: { getColId: () => 'select' }, event: { target: document.createElement('div') },
}));
/** Space on the selection column's header: every application of the filter. */
const tickHeader = () => act(() => {
  (selectColumn() as any).suppressHeaderKeyboardEvent({ event: { key: ' ', type: 'keydown', preventDefault: () => {} } });
});
const listRequest = (params: Record<string, unknown>, total: number) => act(() => lastProps().onListRequestChange({ params, total }));
const editButton = () => screen.queryByRole('button', { name: /^bulkEdit\.title/ });

const includeFlags = () => String(lastProps().extraParams.include ?? '').split(',');

describe('ApplicationsPage', () => {
  beforeEach(() => {
    grid.calls = [];
    features.vulnerabilityFeed = false;
    features.isLoading = false;
    auth.write = true;
    auth.reader = true;
    dialogs.edit = dialogs.delete = null;
  });

  it('asks for the suites whenever the name cell shows them, the suites column hidden', () => {
    renderPage();
    // Before the grid reports its columns, the first request already carries them.
    expect(String(lastProps().extraParams.include ?? '').split(',')).toContain('structure');

    act(() => {
      lastProps().onGridApiReady({ getColumnState: () => [{ colId: 'name' }, { colId: 'suites_count', hide: true }, { colId: 'components_count', hide: true }] });
    });
    expect(String(lastProps().extraParams.include ?? '').split(',')).toContain('structure');

    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'lifecycle' }, { colId: 'suites_count', hide: true }]);
    });
    expect(String(lastProps().extraParams.include ?? '').split(',')).toContain('structure');
  });

  it('shows "Included in" in the name cell while the suites column is hidden', () => {
    renderPage();
    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'suites_count', hide: true }]);
    });
    const Cell = lastProps().columns.find((column) => column.field === 'name')!.cellRenderer!;
    render(
      <MemoryRouter>
        <Cell value="Payroll" data={{ id: 'a-1', name: 'Payroll', suites_count: 2, first_suite_name: 'HR suite' }} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/pages\.applications\.includedIn/).textContent).toContain('HR suite +1');
  });

  it('keeps the "Included in" chip on one line, cut with its full text on hover', () => {
    renderPage();
    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'suites_count', hide: true }]);
    });
    const Cell = lastProps().columns.find((column) => column.field === 'name')!.cellRenderer!;
    render(
      <MemoryRouter>
        <Cell value="Exchange Online" data={{ id: 'a-1', name: 'Exchange Online', suites_count: 1, first_suite_name: 'Microsoft 365' }} />
      </MemoryRouter>,
    );
    // One quiet line under the name (the suite), cut with its full text on hover.
    const chip = screen.getByText(/pages\.applications\.includedIn/).parentElement!;
    expect(chip).toHaveAttribute('aria-description', 'pages.applications.includedIn Microsoft 365');
    const style = window.getComputedStyle(chip);
    expect(style.whiteSpace).toBe('nowrap');
    expect(style.textOverflow).toBe('ellipsis');
  });

  it('leaves the category to its own column: the name cell names only the suite, or nothing else', () => {
    renderPage();
    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'suites_count', hide: true }]);
    });
    const Cell = lastProps().columns.find((column) => column.field === 'name')!.cellRenderer!;
    const { container } = render(
      <MemoryRouter>
        <Cell value="Exchange Online" data={{ id: 'a-1', name: 'Exchange Online', category: 'productivity', suites_count: 1, first_suite_name: 'Microsoft 365' }} />
        <Cell value="Payroll" data={{ id: 'a-2', name: 'Payroll', category: 'lob', suites_count: 0, first_suite_name: null }} />
      </MemoryRouter>,
    );
    const included = screen.getByText(/pages\.applications\.includedIn/).parentElement!;
    expect(included.textContent).toBe('pages.applications.includedIn Microsoft 365');
    expect(container.textContent).not.toMatch(/productivity|lob|·/i);
    // The application outside any suite: its name alone, one line.
    const payroll = screen.getByText('Payroll').parentElement!;
    expect(payroll.children).toHaveLength(1);
  });

  it('shows one dash for an empty value, and explains the derived users column', () => {
    renderPage();
    const columns = lastProps().columns as Array<{ field?: string; headerName?: string; headerTooltip?: string; cellRenderer?: React.ComponentType<any>; valueFormatter?: (p: any) => string }>;
    const derived = columns.find((column) => column.field === 'derived_total_users')!;
    expect(derived.headerName).toBe('pages.applications.columns.derivedUsers');
    expect(derived.headerTooltip).toBe('pages.applications.columns.derivedUsersHelp');
    for (const field of ['cyber_criticality', 'recovery_wave', 'classification_reviewed_at']) {
      expect(columns.find((column) => column.field === field)!.valueFormatter!({ value: null }), field).toBe('');
    }
    const Cell = columns.find((column) => column.field === 'cyber_criticality')!.cellRenderer!;
    render(
      <MemoryRouter>
        <Cell value={null} valueFormatted="" data={{ id: 'a-1', name: 'Payroll' }} colDef={{}} />
      </MemoryRouter>,
    );
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('centres "No active environments" in the row like the environment pills', () => {
    renderPage();
    const Cell = lastProps().columns.find((column) => (column as { colId?: string }).colId === 'environments')!.cellRenderer!;
    render(
      <MemoryRouter>
        <Cell data={{ id: 'a-1', name: 'Payroll', instances: [] }} />
      </MemoryRouter>,
    );
    const container = screen.getByText('pages.applications.noActiveEnvironments').parentElement!;
    const style = window.getComputedStyle(container);
    expect(style.display).toBe('flex');
    expect(style.alignItems).toBe('center');
    expect(style.height).toBe('100%');
  });

  it('keeps an obsolete deployment in the environment pills, greyed and struck through, and hides a retired one', () => {
    renderPage();
    const Cell = lastProps().columns.find((column) => (column as { colId?: string }).colId === 'environments')!.cellRenderer!;
    render(
      <MemoryRouter>
        <Cell
          data={{
            id: 'a-1',
            name: 'Payroll',
            instances: [
              { environment: 'qa', lifecycle: 'deprecated' },
              { environment: 'prod', lifecycle: 'active' },
              { environment: 'dev', lifecycle: 'retired' },
            ],
          }}
        />
      </MemoryRouter>,
    );
    const pills = screen.getAllByText(/^pages\.applications\.environments\..*\.short$/).map((node) => node.textContent);
    expect(pills).toEqual(['pages.applications.environments.prod.short', 'pages.applications.environments.qa.short']);
    const qa = screen.getByText('pages.applications.environments.qa.short').closest('a')!;
    expect(qa.getAttribute('aria-label')).toContain('pages.applications.environments.qa.name');
    // The label is a span inside the link: the grid resets the colour and decoration of every link in a cell.
    const qaLabel = screen.getByText('pages.applications.environments.qa.short');
    const prodLabel = screen.getByText('pages.applications.environments.prod.short');
    // The test theme has no `kanap` palette, so the grey is not checked here; the strike-through is.
    expect(window.getComputedStyle(qaLabel).textDecoration).toContain('line-through');
    expect(window.getComputedStyle(prodLabel).textDecoration).not.toContain('line-through');
  });

  it('shows the vulnerabilities to review after the name while the feed is on, linked to the filtered page', async () => {
    features.vulnerabilityFeed = true;
    renderPage();
    const fields = dataColumns().map((column) => column.field);
    expect(fields.slice(0, 3)).toEqual(['sequential_id', 'name', 'vulnerabilities_to_review']);
    const column = dataColumns()[2];
    expect(column.sortable).not.toBe(false);
    expect(await column.filterParams.getValues()).toEqual([
      { value: 'severe', label: 'pages.technologies.vulnerabilityFilter.severe' },
      { value: 'any', label: 'pages.technologies.vulnerabilityFilter.any' },
      { value: 'none', label: 'pages.technologies.vulnerabilityFilter.none' },
    ]);
    const Cell = column.cellRenderer!;
    const { unmount } = render(<MemoryRouter><Cell data={{ id: 'a-1', sequential_id: 'APP-7', vulnerabilities_to_review: 4, vulnerabilities_severe: 1 }} /></MemoryRouter>);
    expect(screen.getByTestId('vulnerabilities-to-review').getAttribute('href')).toBe('/it/vulnerabilities?application=APP-7');
    expect(screen.getByTestId('vulnerabilities-to-review').textContent).toBe('4 · 1');
    unmount();
    // Out of service (null): an empty cell.
    const { container } = render(<MemoryRouter><Cell data={{ id: 'a-2', sequential_id: 'APP-8', vulnerabilities_to_review: null, vulnerabilities_severe: null }} /></MemoryRouter>);
    expect(container.textContent).toBe('');
  });

  it('asks for the counts only while the column shows', () => {
    features.vulnerabilityFeed = true;
    renderPage();
    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'vulnerabilities_to_review' }]);
    });
    expect(includeFlags()).toContain('vulnerabilities');
    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'vulnerabilities_to_review', hide: true }]);
    });
    expect(includeFlags()).not.toContain('vulnerabilities');
  });

  it('pre-applies ?vulnerabilities= and ?criticality= from the address', () => {
    features.vulnerabilityFeed = true;
    renderPage('?vulnerabilities=severe&criticality=business_critical');
    expect(lastProps().initialState?.filter?.filterModel).toEqual({
      vulnerabilities_to_review: { filterType: 'set', values: ['severe'] },
      criticality: { filterType: 'set', values: ['business_critical'] },
    });
    grid.calls = [];
    renderPage('?vulnerabilities=other');
    expect(lastProps().initialState?.filter?.filterModel?.vulnerabilities_to_review).toBeUndefined();
  });

  it('waits for the features before a vulnerabilities filter, and has no column with the feed off', () => {
    features.isLoading = true;
    renderPage('?vulnerabilities=any');
    expect(grid.calls).toHaveLength(0);
    renderPage('?criticality=high');
    expect(grid.calls.length).toBeGreaterThan(0);
    expect(lastProps().columns.map((column) => column.field)).not.toContain('vulnerabilities_to_review');
  });

  it('says the list is empty in one line, with the creation for someone who may create', () => {
    renderPage();
    const emptyState = (lastProps() as { emptyState?: React.ReactElement }).emptyState;
    render(<ThemeProvider theme={createAppTheme('light')}>{emptyState}</ThemeProvider>);
    expect(screen.getByTestId('applications-empty').textContent).toContain('pages.applications.empty');
    expect(within(screen.getByTestId('applications-empty')).getByRole('button', { name: 'pages.applications.newAppService' })).toBeInTheDocument();
  });

  it('leaves the creation out of the empty list for a reader', () => {
    auth.write = false;
    renderPage();
    const emptyState = (lastProps() as { emptyState?: React.ReactElement }).emptyState;
    render(<ThemeProvider theme={createAppTheme('light')}>{emptyState}</ThemeProvider>);
    expect(screen.getByTestId('applications-empty').textContent).toBe('pages.applications.empty');
    expect(screen.queryByRole('button', { name: 'pages.applications.newAppService' })).toBeNull();
  });
  it('offers the change of the selection to a member: the seven fields, off until an application is chosen', () => {
    renderPage();
    expect(selectColumn()).toBeDefined();
    expect(editButton()).toBeDisabled();
    tick({ id: 'a-1', name: 'Payroll' });
    expect(editButton()).toBeEnabled();
    expect(dialogs.delete.selectedRows).toEqual([{ id: 'a-1', name: 'Payroll' }]);
    fireEvent.click(editButton()!);
    expect(dialogs.edit).toMatchObject({ open: true, endpoint: '/applications/bulk-update', selection: { ids: ['a-1'] } });
    expect(dialogs.edit.fields.map((field: { key: string }) => field.key)).toEqual(['owners_business', 'owners_it', 'companies', 'category', 'lifecycle', 'criticality', 'cyber_criticality']);
    const owners = dialogs.edit.fields[0];
    expect(owners.optional).toBe(true);
    expect(owners.changes('u-1,u-2')).toEqual({ owners_business: ['u-1', 'u-2'] });
    expect(owners.changes(null)).toEqual({ owners_business: [] });
    expect(dialogs.edit.fields[2].changes('c-1,c-2')).toEqual({ companies: ['c-1', 'c-2'] });
    expect(dialogs.edit.fields[2].changes(null)).toEqual({ companies: [] });
    expect(dialogs.edit.fields[3].optional).toBe(false);
    expect(dialogs.edit.fields[4].optional).toBe(false);
    expect(dialogs.edit.fields[5].changes(null)).toEqual({ criticality: null });
    expect(dialogs.edit.fields[6].changes(null)).toEqual({ cyber_criticality: null });
  });

  it('takes every application of the filter, quick search and scope, less the unticked ones', () => {
    renderPage();
    const params = {
      q: 'pay', filters: '{"lifecycle":{"filterType":"set","values":["active"]}}', ownerUserId: 'u-1', include: 'owners', sort: 'name:ASC', page: '1', limit: '100',
    };
    listRequest(params, 42);
    tickHeader();
    expect(dialogs.delete.selectedRows).toEqual([]);
    tick({ id: 'a-2', name: 'Billing' });
    expect(dialogs.edit.selection).toEqual({
      all: true,
      filters: { q: 'pay', filters: '{"lifecycle":{"filterType":"set","values":["active"]}}', ownerUserId: 'u-1', include: 'owners' },
      exclude_ids: ['a-2'],
    });
    // A sort or a column shown keeps the selection; the scope changed clears it.
    listRequest({ ...params, sort: 'lifecycle:DESC', include: 'owners,structure' }, 42);
    expect(dialogs.edit.selection.all).toBe(true);
    listRequest({ ...params, ownerUserId: undefined }, 90);
    expect(dialogs.edit.selection).toEqual({ ids: [] });
  });

  it('after the change: the selection empties and the list reloads', () => {
    renderPage();
    tick({ id: 'a-1', name: 'Payroll' });
    const refreshKey = lastProps().refreshKey;
    act(() => dialogs.edit.onDone({ rows: 1, changed: 1, unchanged: 0, refused: {} }));
    expect(dialogs.edit.selection).toEqual({ ids: [] });
    expect(lastProps().refreshKey).toBe(refreshKey + 1);
  });

  it('copies an application with the lines of both natures in one replacement', async () => {
    const get = api.get as unknown as ReturnType<typeof vi.fn>;
    const post = api.post as unknown as ReturnType<typeof vi.fn>;
    const servedGet = get.getMockImplementation();
    get.mockImplementation(async (url: string) => {
      if (url === '/applications/a-1') return { data: { id: 'a-1', name: 'Payroll' } };
      // The neutral read lists the lines of both natures.
      if (url === '/applications/a-1/budget-lines') return { data: { items: [
        { id: 'bl-1', product_name: 'Payroll run', item_number: 3, nature: 'opex', reference: 'BL-3' },
        { id: 'bl-2', product_name: 'Vat licence', item_number: 4, nature: 'capex', reference: 'BL-4' },
      ] } };
      return { data: Object.assign([], { items: [] }) };
    });
    post.mockImplementation(async (url: string) => (url === '/applications/a-1/copy' ? { data: { id: 'a-2' } } : { data: { ok: true, added: 0, removed: 0 } }));
    try {
      renderPage();
      tick({ id: 'a-1', name: 'Payroll' });
      fireEvent.click(await screen.findByRole('button', { name: 'pages.applications.copyItem' }));
      // One replacement of the lines of both natures: each call of one nature alone would clear the
      // links the other one wrote.
      await waitFor(() => expect(post).toHaveBeenCalledWith('/applications/a-2/budget-lines/bulk-replace', { budget_line_ids: ['bl-1', 'bl-2'] }));
      expect(get).toHaveBeenCalledWith('/applications/a-1/budget-lines');
      // One read of the lines: the neutral one holds both natures.
      expect(get.mock.calls.map(([url]) => url)).not.toContain('/applications/a-1/spend-items');
      const posted = post.mock.calls.map(([url]) => url);
      expect(posted).not.toContain('/applications/a-2/spend-items/bulk-replace');
      expect(posted).not.toContain('/applications/a-2/capex-items/bulk-replace');
    } finally {
      get.mockImplementation(servedGet);
      post.mockReset();
    }
  });

  it('leaves the companies and departments to the copy itself', async () => {
    const get = api.get as unknown as ReturnType<typeof vi.fn>;
    const post = api.post as unknown as ReturnType<typeof vi.fn>;
    const put = api.put as unknown as ReturnType<typeof vi.fn>;
    const servedGet = get.getMockImplementation();
    get.mockImplementation(async (url: string) => {
      if (url === '/applications/a-1') {
        return { data: { id: 'a-1', name: 'Payroll', all_companies: false, companies: [{ company_id: 'co-1' }, { company_id: 'co-2' }], departments: [{ department_id: 'd-1' }] } };
      }
      return { data: Object.assign([], { items: [] }) };
    });
    post.mockImplementation(async (url: string) => (url === '/applications/a-1/copy' ? { data: { id: 'a-2' } } : { data: { ok: true } }));
    put.mockResolvedValue({ data: {} });
    try {
      renderPage();
      tick({ id: 'a-1', name: 'Payroll' });
      fireEvent.click(await screen.findByRole('button', { name: 'pages.applications.copyItem' }));
      await waitFor(() => expect(post).toHaveBeenCalledWith('/applications/a-1/copy', expect.anything()));
      await act(async () => { await Promise.resolve(); });
      expect(put).not.toHaveBeenCalled();
      const posted = post.mock.calls.map(([url]) => url);
      expect(posted).not.toContain('/applications/a-2/companies/bulk-replace');
      expect(posted).not.toContain('/applications/a-2/departments/bulk-replace');
    } finally {
      get.mockImplementation(servedGet);
      post.mockReset();
      put.mockReset();
    }
  });

  it('a reader neither sees the selection nor the change', () => {
    auth.write = false;
    renderPage();
    expect(selectColumn()).toBeUndefined();
    expect(lastProps().onCellClicked).toBeUndefined();
    expect(editButton()).toBeNull();
    expect(dialogs.edit).toBeNull();
  });

  // The page's own useQuery stays real (the team read). A mocked query does not show a hook-count change.
  it('shows the list then the access denied page when read access is granted and removed, and the reverse', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const teamUrl = '/portfolio/team-members/by-user/u-1';
    const teamCalls = () => vi.mocked(api.get).mock.calls.filter((call) => call[0] === teamUrl).length;
    try {
      auth.write = false;
      auth.reader = true;
      vi.mocked(api.get).mockClear();
      const granted = renderPage();
      expect(screen.queryByRole('heading', { name: 'forbidden.title' })).not.toBeInTheDocument();
      expect(screen.getByTestId('applications-grid')).toBeInTheDocument();
      await waitFor(() => expect(teamCalls()).toBeGreaterThan(0));

      auth.reader = false;
      act(() => { granted.rerenderPage(); });
      expect(screen.getByRole('heading', { name: 'forbidden.title' })).toBeInTheDocument();
      expect(screen.queryByTestId('applications-grid')).not.toBeInTheDocument();
      granted.unmount();

      grid.calls = [];
      vi.mocked(api.get).mockClear();
      auth.reader = false;
      const denied = renderPage();
      expect(screen.getByRole('heading', { name: 'forbidden.title' })).toBeInTheDocument();
      expect(screen.queryByTestId('applications-grid')).not.toBeInTheDocument();
      expect(grid.calls).toHaveLength(0);
      expect(teamCalls()).toBe(0);

      auth.reader = true;
      act(() => { denied.rerenderPage(); });
      expect(screen.queryByRole('heading', { name: 'forbidden.title' })).not.toBeInTheDocument();
      expect(screen.getByTestId('applications-grid')).toBeInTheDocument();
      await waitFor(() => expect(teamCalls()).toBeGreaterThan(0));

      expect(errors.mock.calls.flat().join(' ')).not.toMatch(/change in the order of Hooks|Rendered more hooks|Rendered fewer hooks/);
    } finally {
      errors.mockRestore();
    }
  });

  it('shows an empty owners cell and an empty residency cell when the value is not a list', () => {
    renderPage();
    const columns = lastProps().columns;
    const owners = columns.find((column) => column.field === 'owners_business')!.cellRenderer!;
    const ownersIt = columns.find((column) => column.field === 'owners_it')!.cellRenderer!;
    const residency = columns.find((column) => column.field === 'data_residency')!.cellRenderer!;
    expect(ownersIt).toBe(owners);
    const row = { id: 'a-1', name: 'Payroll' };
    const draw = (Cell: React.FC<any>, value: unknown) => render(
      <MemoryRouter><Cell value={value} data={row} /></MemoryRouter>,
    );

    for (const value of ['Ann', 4, { country: 'FR' }]) {
      const drawnOwners = draw(owners, value);
      expect(drawnOwners.getByText('—')).toBeInTheDocument();
      drawnOwners.unmount();
      const drawnResidency = draw(residency, value);
      expect(drawnResidency.getByText('—')).toBeInTheDocument();
      drawnResidency.unmount();
    }

    const listed = draw(owners, ['Ann', 'Bob']);
    expect(listed.getByText('Ann +1')).toBeInTheDocument();
    listed.unmount();
    const countries = draw(residency, ['FR', 'DE', 'US']);
    expect(countries.getByText('FR, DE +1')).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)('draws the dash of every empty cell in the secondary text colour (%s)', (mode) => {
    renderPage();
    const theme = createAppTheme(mode);
    const columns = lastProps().columns;
    const row = { id: 'a-1', name: 'Payroll', supplier_name: null, suites_count: 0, components_count: 0, spend_count: 0 };
    const dashColour = (field: string, value: unknown) => {
      const Cell = columns.find((column) => column.field === field)!.cellRenderer!;
      // Inside a grid cell, under the grid's own rule that makes a cell's links inherit the text colour.
      const drawn = render(
        <ThemeProvider theme={theme}>
          <style>{'.ag-theme-quartz .ag-cell a { color: inherit !important; }'}</style>
          <div className="ag-theme-quartz" style={{ color: 'rgb(1, 2, 3)' }}>
            <div className="ag-cell">
              <MemoryRouter><Cell value={value} data={row} colDef={{ field }} /></MemoryRouter>
            </div>
          </div>
        </ThemeProvider>,
      );
      const colour = window.getComputedStyle(drawn.getByText('—')).color;
      drawn.unmount();
      return colour;
    };

    const supplier = dashColour('supplier_name', null);
    expect(supplier).not.toBe('');
    expect(supplier).not.toBe('rgb(1, 2, 3)');
    for (const [field, value] of [
      ['data_residency', []],
      ['owners_business', []],
      ['owners_it', []],
      ['suites_count', 0],
      ['components_count', 0],
      ['spend_count', 0],
    ] as const) {
      expect([field, dashColour(field, value)]).toEqual([field, supplier]);
    }
  });
});

const LIFECYCLE = [
  { code: 'proposed', label: 'Proposed' },
  { code: 'active', label: 'Active' },
  { code: 'deprecated', label: 'Deprecated' },
  { code: 'retired', label: 'Retired' },
];

function nameLinkFilters(filterModel: Record<string, unknown>) {
  act(() => (lastProps() as any).onQueryStateChange({ sort: 'name:ASC', q: '', filterModel }));
  const Cell = lastProps().columns.find((column) => column.field === 'name')!.cellRenderer!;
  const view = render(
    <MemoryRouter>
      <Cell value="Payroll" data={{ id: 'a-1', sequential_id: 'APP-1', name: 'Payroll' }} />
    </MemoryRouter>,
  );
  const href = view.getByRole('link', { name: 'Payroll' }).getAttribute('href')!;
  view.unmount();
  const filters = new URLSearchParams(href.split('?')[1] ?? '').get('filters');
  return filters ? JSON.parse(filters) : null;
}

describe('ApplicationsPage default lifecycle filter', () => {
  beforeEach(() => {
    grid.calls = [];
    auth.reader = true;
    auth.write = true;
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: { lifecycleStates: LIFECYCLE } } as any;
      return { data: Object.assign([], { items: [] }) } as any;
    });
  });

  async function readyPage(search = '') {
    const view = renderPage(search);
    await waitFor(() => expect((lastProps() as any).defaultFilterModel?.lifecycle?.values).toContain('active'));
    return view;
  }

  it('opens a record with the lifecycle filter cleared, so the list comes back without it', async () => {
    const view = await readyPage();
    expect(nameLinkFilters({})).toEqual({ lifecycle: null });
    view.unmount();
  });

  it('opens a record with the lifecycle filter the person chose, including every state and none', async () => {
    const view = await readyPage();
    const every = { filterType: 'set', values: ['proposed', 'active', 'deprecated', 'retired'] };
    expect(nameLinkFilters({ lifecycle: every }).lifecycle).toEqual(every);
    const none = { filterType: 'set', values: [] as string[] };
    expect(nameLinkFilters({ lifecycle: none }).lifecycle).toEqual(none);
    view.unmount();
  });

  it('does not put the lifecycle default back when the address already cleared it', async () => {
    const setFilterModel = vi.fn();
    const view = await readyPage(`?filters=${encodeURIComponent(JSON.stringify({ lifecycle: null }))}`);
    expect((lastProps() as any).initialState.filter.filterModel.lifecycle).toBeNull();
    act(() => lastProps().onGridApiReady({
      getFilterModel: () => ({}),
      setFilterModel,
      onFilterChanged: () => undefined,
    }));
    await act(async () => undefined);
    expect(setFilterModel).not.toHaveBeenCalled();
    view.unmount();
  });

  it('still applies the lifecycle default when the address names no filter', async () => {
    const setFilterModel = vi.fn();
    const view = renderPage();
    act(() => lastProps().onGridApiReady({
      getFilterModel: () => ({}),
      setFilterModel,
      onFilterChanged: () => undefined,
    }));
    await waitFor(() => expect(setFilterModel).toHaveBeenCalled());
    const model = setFilterModel.mock.calls[0][0];
    expect(model.lifecycle.values).toEqual(['proposed', 'active', 'deprecated']);
    view.unmount();
  });

  it('names by their label the default states that no application has, in the lifecycle filter', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: { lifecycleStates: LIFECYCLE } } as any;
      if (url === '/applications/filter-values') return { data: { lifecycle: ['active'] } } as any;
      return { data: Object.assign([], { items: [] }) } as any;
    });
    const page = await readyPage();
    const column = dataColumns().find((c) => c.field === 'lifecycle')!;
    const model = { lifecycle: (lastProps() as any).defaultFilterModel.lifecycle };
    page.unmount();
    const filterRef = React.createRef<any>();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CheckboxSetFilter
          ref={filterRef}
          {...({
            api: { getFilterModel: () => model, setFilterModel: vi.fn() },
            column: { getColId: () => 'lifecycle' },
            colDef: { field: 'lifecycle' },
            context: { getQueryState: () => ({}) },
            ...column.filterParams,
          } as any)}
        />
      </QueryClientProvider>,
    );
    act(() => { filterRef.current.afterGuiAttached(); });
    expect(await screen.findByRole('checkbox', { name: 'Active' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Proposed' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Deprecated' })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'proposed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'deprecated' })).not.toBeInTheDocument();
  });

  it('gives every set filter of the list that labels its options the same label for a value they omit', async () => {
    await readyPage();
    const labelled = dataColumns().filter((c) => c.filterParams?.getValues && c.filterParams?.labelFormatter);
    expect(labelled.map((c) => c.field ?? c.colId).sort()).toEqual([
      'category', 'classification_review_state', 'companies', 'contains_pii', 'criticality', 'cyber_criticality', 'data_class',
      'data_residency', 'environments', 'external_facing', 'hosting_types', 'lifecycle', 'mfa_supported', 'recovery_wave', 'sso_enabled',
    ]);
    const lifecycle = dataColumns().find((c) => c.field === 'lifecycle')!;
    expect(lifecycle.filterParams.labelFormatter('deprecated')).toBe('Deprecated');
    expect(lifecycle.filterParams.labelFormatter(null)).toBe('common:filters.blank');
    const sso = dataColumns().find((c) => c.field === 'sso_enabled')!;
    expect(sso.filterParams.labelFormatter(false)).toBe('enums.yesNo.no');
  });

  it('offers the supplier, the owners and the data residency with check boxes, one box per country', async () => {
    await readyPage();
    for (const field of ['supplier_name', 'owners_business', 'owners_it', 'data_residency']) {
      expect((dataColumns().find((c) => c.field === field) as any).filter).toBe(CheckboxSetFilter);
    }
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { data_residency: ['DE', 'FR', null] } }) as any);
    const residency = dataColumns().find((c) => c.field === 'data_residency')!;
    const options = await residency.filterParams.getValues({ context: { getQueryState: () => ({}) } });
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/applications/filter-values', expect.objectContaining({ params: expect.objectContaining({ fields: 'data_residency' }) }));
    expect(options.map((option: { value: string | null }) => option.value)).toEqual(expect.arrayContaining(['DE', 'FR', null]));
    expect(options.find((option: { value: string | null }) => option.value === 'DE').label).toMatch(/\(DE\)$/);
    expect(options.find((option: { value: string | null }) => option.value === null).label).toBe('common:filters.blank');
  });

  it('shows the companies of an application: none, one, several, or the whole group', () => {
    renderPage();
    const column = dataColumns().find((c) => c.field === 'companies') as any;
    expect(column.headerName).toBe('pages.applications.columns.companies');
    expect(column.defaultHidden).toBeUndefined();
    const text = (data: Record<string, unknown>) => {
      const value = column.valueGetter({ data });
      const Cell = column.cellRenderer as React.FC<any>;
      const { container, unmount } = render(<MemoryRouter><Cell data={{ id: 'a-1', sequential_id: 'APP-1', ...data }} value={value} /></MemoryRouter>);
      const shown = container.textContent;
      unmount();
      return shown;
    };
    expect(text({ all_companies: false, companies: [] })).toBe('—');
    expect(text({ all_companies: false, companies: ['Fromage SA'] })).toBe('Fromage SA');
    expect(text({ all_companies: false, companies: ['Fromage SA', 'Kaas BV', 'Lait SRL'] })).toBe('Fromage SA +2');
    // The whole group holds a row per company: the word stands in for the list.
    expect(text({ all_companies: true, companies: ['Fromage SA', 'Kaas BV'] })).toBe('workspace.application.ownership.wholeGroup');
  });

  it('filters on the companies by name, the blank value being the whole group, and the departments apart', async () => {
    renderPage();
    const companies = dataColumns().find((c) => c.field === 'companies') as any;
    expect(companies.filter).toBe(CheckboxSetFilter);
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { companies: ['Fromage SA', 'Kaas BV', null] } }) as any);
    const options = await companies.filterParams.getValues({ context: { getQueryState: () => ({}) } });
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/applications/filter-values', expect.objectContaining({ params: expect.objectContaining({ fields: 'companies' }) }));
    expect(options).toEqual([
      { value: 'Fromage SA', label: 'Fromage SA' },
      { value: 'Kaas BV', label: 'Kaas BV' },
      { value: null, label: 'workspace.application.ownership.wholeGroup' },
    ].sort((a, b) => a.label.localeCompare(b.label)));
    // A filter on "None" saved before 26.12.4 reads as the whole group.
    expect(companies.filterParams.labelFormatter(null)).toBe('workspace.application.ownership.wholeGroup');
    // The departments, "Department · Company", are a hidden column of their own.
    const departments = dataColumns().find((c) => c.field === 'departments') as any;
    expect(departments.defaultHidden).toBe(true);
    expect(departments.headerName).toBe('pages.applications.columns.departments');
  });

  it('hides the derived users by default, and asks for the companies and the departments only while they show', () => {
    renderPage();
    expect((dataColumns().find((c) => c.field === 'derived_total_users') as any).defaultHidden).toBe(true);
    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'companies' }, { colId: 'departments', hide: true }]);
    });
    expect(includeFlags()).toContain('companies');
    expect(includeFlags()).not.toContain('departments');
    act(() => {
      lastProps().onColumnStateChange([{ colId: 'name' }, { colId: 'companies', hide: true }, { colId: 'departments' }]);
    });
    expect(includeFlags()).not.toContain('companies');
    expect(includeFlags()).toContain('departments');
  });

  it('opens the link of a supplier saved before the column offered its values on that supplier', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => {
      if (url === '/it-ops/settings') return { data: { lifecycleStates: LIFECYCLE } } as any;
      if (url === '/applications/filter-values') {
        expect(config?.params).toEqual({ fields: 'supplier_name' });
        return { data: { supplier_name: ['Cegid', 'Sage', null] } } as any;
      }
      return { data: Object.assign([], { items: [] }) } as any;
    });
    const filters = { supplier_name: { filterType: 'text', type: 'equals', filter: 'Sage' } };
    renderPage(`?filters=${encodeURIComponent(JSON.stringify(filters))}`);
    await waitFor(() => expect(lastProps().initialState?.filter?.filterModel).toBeTruthy());
    expect(lastProps().initialState!.filter!.filterModel).toEqual({ supplier_name: { filterType: 'set', values: ['Sage'] } });
  });

  it('reads the values of a supplier link under its other filters, retired applications included', async () => {
    const lifecycle = { filterType: 'set', values: ['proposed', 'active', 'deprecated', 'retired'] };
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => {
      if (url === '/it-ops/settings') return { data: { lifecycleStates: LIFECYCLE } } as any;
      if (url === '/applications/filter-values') {
        // The column's own filter stays out; without a lifecycle filter the server hides retired ones.
        expect(config?.params).toEqual({ fields: 'supplier_name', filters: JSON.stringify({ lifecycle }) });
        return { data: { supplier_name: ['Legacy Soft', 'Sage'] } } as any;
      }
      return { data: Object.assign([], { items: [] }) } as any;
    });
    // Every application of this supplier is retired: the link shows every lifecycle.
    const filters = { supplier_name: { filterType: 'text', type: 'equals', filter: 'Legacy Soft' }, lifecycle };
    renderPage(`?filters=${encodeURIComponent(JSON.stringify(filters))}`);
    await waitFor(() => expect(lastProps().initialState?.filter?.filterModel).toBeTruthy());
    expect(lastProps().initialState!.filter!.filterModel).toEqual({
      supplier_name: { filterType: 'set', values: ['Legacy Soft'] },
      lifecycle,
    });
  });

  it('opens a column without the text filter a saved address gave it, and keeps every other filter', async () => {
    const filters = {
      // A supplier the column does not list as such (the case differs): left out.
      supplier_name: { filterType: 'text', type: 'equals', filter: 'sage' },
      // Equal to one country, on a column whose cell holds several: left out.
      data_residency: { filterType: 'text', type: 'equals', filter: 'FR' },
      owners_business: { filterType: 'text', type: 'contains', filter: 'Ana' },
      owners_it: { filterType: 'set', values: ['Ana Martin'] },
      name: { filterType: 'text', type: 'contains', filter: 'erp' },
      lifecycle: { filterType: 'set', values: ['active'] },
    };
    renderPage(`?filters=${encodeURIComponent(JSON.stringify(filters))}`);
    await waitFor(() => expect(lastProps().initialState?.filter?.filterModel).toBeTruthy());
    expect(lastProps().initialState!.filter!.filterModel).toEqual({
      owners_it: { filterType: 'set', values: ['Ana Martin'] },
      name: { filterType: 'text', type: 'contains', filter: 'erp' },
      lifecycle: { filterType: 'set', values: ['active'] },
    });
  });
});
