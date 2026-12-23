import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Keys as text, with the name or count a sentence takes.
vi.mock('react-i18next', () => {
  const t = (key: string, options?: { name?: string; count?: number }) => (
    options?.name !== undefined ? `${key}:${options.name}` : options?.count !== undefined ? `${key}:${options.count}` : key);
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n', () => ({ default: { t: (key: string) => key, language: 'en' }, resolveSupportedLocale: () => 'en' }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, profile: undefined }) }));
vi.mock('../../components/PageHeader', () => ({ default: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</> }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: () => <button type="button">delete selected</button> }));
const get = vi.hoisted(() => vi.fn());
vi.mock('../../api', () => ({ default: { get: (...args: unknown[]) => get(...args), post: vi.fn() } }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => ({ data: { businessCriticalityLevels: [] } }) }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ byField: { lifecycleStatus: [], interfaceType: [], interfaceDataCategory: [] }, labelFor: (_field: string, code: string) => (code === 'active' ? 'Active' : code) }),
}));
const exportFile = vi.hoisted(() => vi.fn());
vi.mock('../../components/csv/serverExport', () => ({ downloadServerExport: (...args: unknown[]) => exportFile(...args) }));
vi.mock('../../components/notify/NotifyProvider', () => ({ useNotify: () => vi.fn() }));
vi.mock('./components/interface-file-import/InterfaceFileImportDialog', () => ({ default: () => null }));
const grid = vi.fn();
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: { toolbarExtras?: React.ReactNode }) => {
    grid(props);
    return <div data-testid="grid">{props.toolbarExtras}</div>;
  },
}));

import { createAppTheme } from '../../config/ThemeContext';
import InterfacesPage from './InterfacesPage';

// Real ids, as the server answers them.
const EXTRACT = '4d8e2a1c-6f3b-4c9d-9e5a-1b2c3d4e5f6a';
const LOAD = '9c3d7f6b-1e8a-4b4c-8d0f-6a7b8c9d0e1f';
const DPI = { id: '5a9b3d2f-7c4e-4f0a-b8d6-2e3f4a5b6c7d', reference: 'APP-1', name: 'DPI' };
const EAI = { id: '4f8a2c1e-6b3d-4e9f-a7c5-1d2e3f4a5b6c', reference: 'APP-3', name: 'EAI' };
const group = (id: string, name: string, legType: string, count: number) => ({
  id, name, leg_type: legType, business_application: DPI, middleware_application: EAI, interface_count: count,
});
const groups = (over: Record<string, unknown> = {}) => ({
  items: [group(EXTRACT, 'DPI movements', 'extract', 30), group(LOAD, 'Lab results', 'load', 1)],
  total: 2, without_half_interface_count: 4, interface_count: 33, limit: 50, offset: 0, ...over,
});
const INT_31 = {
  id: '1a5b9d8f-3c0e-4f6a-8b2d-8e9f0a1b2c3d', interface_reference: 'INT-31', name: 'Movements',
  source_application_name: 'DPI', target_application_name: 'Laboratoire', lifecycle: 'active',
};
const refusal = (status: number, data: Record<string, unknown> = {}) => Object.assign(new Error(`status ${status}`), { response: { status, data } });
const FILTERS = JSON.stringify({ lifecycle: { filterType: 'set', values: ['active'] } });

function Where() {
  const navigate = useNavigate();
  return <><div data-testid="where">{useLocation().search}</div><button type="button" onClick={() => navigate(-1)}>back</button></>;
}
const where = () => new URLSearchParams(screen.getByTestId('where').textContent ?? '');
const renderList = (search = '') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[`/it/interfaces${search}`]}>
      <ThemeProvider theme={createAppTheme('light')}><InterfacesPage /><Where /></ThemeProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);
const reads = (url: string) => get.mock.calls.filter(([called]) => called === url).length;
const callsTo = (url: string) => get.mock.calls.filter(([called]) => called === url).map(([, config]) => (config as { params: unknown }).params);
const lastGrid = () => grid.mock.calls[grid.mock.calls.length - 1][0] as { onSelectionChanged: (rows: typeof INT_31[]) => void; extraParams?: Record<string, string>; renderLoadError: (error: Error) => React.ReactNode };

describe('InterfacesPage by half-interface', () => {
  const serve = () => get.mockImplementation(async (url: string) => {
    if (url === '/interfaces/half-interfaces') return { data: groups() };
    if (url === '/interfaces') return { data: { items: [INT_31], total: 30, page: 1, limit: 25 } };
    if (url === `/interface-shared-legs/${LOAD}`) return { data: { id: LOAD, name: 'Lab results', leg_type: 'load' } };
    return { data: [] };
  });
  beforeEach(serve);
  afterEach(() => { get.mockReset(); grid.mockClear(); exportFile.mockReset(); });

  it('drops the selection of a grid that was closed, including through browser history', async () => {
    renderList();
    const duplicate = () => screen.getByRole('button', { name: 'pages.interfaces.duplicateInterface' });
    act(() => lastGrid().onSelectionChanged([INT_31]));
    expect(duplicate()).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.byHalfInterface.byHalfInterface' }));
    await screen.findByText('DPI movements');
    fireEvent.click(screen.getByRole('button', { name: 'back' }));
    await screen.findByTestId('grid');
    expect(duplicate()).toBeDisabled();
  });

  it('switches views in the address, dropping the half-interface filter, and keeps only the actions of the groups', async () => {
    renderList(`?sort=name%3AASC&q=pay&shared_leg_id=${EXTRACT}`);
    expect(screen.getByRole('button', { name: 'pages.interfaces.duplicateInterface' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.byHalfInterface.byHalfInterface' }));
    await waitFor(() => expect(where().get('group')).toBe('half-interface'));
    expect(where().get('shared_leg_id')).toBeNull();
    expect(where().get('q')).toBe('pay');
    expect(screen.queryByTestId('grid')).toBeNull();
    for (const name of ['pages.interfaces.duplicateInterface', 'delete selected']) expect(screen.queryByRole('button', { name })).toBeNull();
    for (const name of ['pages.interfaces.addInterface', 'common:buttons.import', 'common:buttons.export']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.byHalfInterface.byInterface' }));
    await waitFor(() => expect(where().get('group')).toBeNull());
    expect(screen.getByTestId('grid')).toBeInTheDocument();
    // Each change of view is a step back.
    fireEvent.click(screen.getByRole('button', { name: 'back' }));
    await waitFor(() => expect(where().get('group')).toBe('half-interface'));
    fireEvent.click(screen.getByRole('button', { name: 'back' }));
    await waitFor(() => expect(where().get('group')).toBeNull());
    expect(where().get('shared_leg_id')).toBe(EXTRACT);
  });

  it('reads the groups under the search, filters and selection of the list, then the interfaces without any', async () => {
    renderList(`?group=half-interface&q=pay&filters=${encodeURIComponent(FILTERS)}&environment=qa`);
    expect(await screen.findByText('DPI movements')).toBeInTheDocument();
    expect(callsTo('/interfaces/half-interfaces')).toEqual([{ view: 'usages', q: 'pay', filters: FILTERS, environment: 'qa', limit: 50, offset: 0 }]);
    const rows = screen.getAllByRole('row').map((row) => row.textContent);
    expect(rows.slice(1)).toEqual([
      'DPI movementsit:enums.legType.extractDPIEAI30',
      'Lab resultsit:enums.legType.loadDPIEAI1',
      'pages.interfaces.byHalfInterface.without4',
    ]);
    expect(screen.getByText('pages.interfaces.byHalfInterface.count:33')).toBeInTheDocument();
    // The search and the filters are said, and cleared here; the selection stays.
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.clear' }));
    await waitFor(() => expect(where().get('q')).toBeNull());
    expect([where().get('filters'), where().get('environment')]).toEqual([null, 'qa']);
    await waitFor(() => expect(screen.queryByText('pages.interfaces.byHalfInterface.applied')).toBeNull());
  });

  it('unfolds one group at a time into its interfaces, read as the list filtered on it', async () => {
    renderList(`?group=half-interface&sort=name%3AASC&q=pay&environment=qa`);
    const expand = await screen.findByRole('button', { name: 'pages.interfaces.byHalfInterface.details:DPI movements' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(expand);
    expect(expand).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('Movements')).toBeInTheDocument();
    expect(callsTo('/interfaces')).toEqual([{ view: 'usages', q: 'pay', environment: 'qa', shared_leg_id: EXTRACT, sort: 'name:ASC', page: 1, limit: 25 }]);
    const href = new URL(screen.getByRole('link', { name: /INT-31/ }).getAttribute('href') ?? '', 'http://x');
    expect(href.pathname).toBe('/it/interfaces/INT-31/overview');
    expect(Object.fromEntries(href.searchParams)).toEqual({ q: 'pay', environment: 'qa', sort: 'name:ASC', shared_leg_id: EXTRACT, group: 'half-interface' });
    expect(screen.getByText('Active')).toBeInTheDocument();

    // Another line closes the first.
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.byHalfInterface.details:pages.interfaces.byHalfInterface.without' }));
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(callsTo('/interfaces').slice(-1)[0]).toMatchObject({ shared_leg_id: 'none' }));
  });

  it('opens the list on the group with its name, and clears the filter from it', async () => {
    renderList('?group=half-interface&environment=qa');
    fireEvent.click(await screen.findByRole('button', { name: 'pages.interfaces.byHalfInterface.details:DPI movements' }));
    fireEvent.click(await screen.findByRole('button', { name: 'pages.interfaces.byHalfInterface.seeInList:30' }));
    await waitFor(() => expect(where().get('shared_leg_id')).toBe(EXTRACT));
    expect(where().get('group')).toBeNull();
    expect(lastGrid().extraParams).toEqual({ view: 'usages', environment: 'qa', shared_leg_id: EXTRACT });
    expect(screen.getByText('pages.interfaces.byHalfInterface.filter:DPI movements')).toBeInTheDocument();
    expect(callsTo('/interfaces/half-interfaces')).toHaveLength(1);
    expect(reads(`/interface-shared-legs/${EXTRACT}`)).toBe(0);
    fireEvent.click(within(screen.getByTestId('grid')).getByTestId('CancelIcon'));
    await waitFor(() => expect(where().get('shared_leg_id')).toBeNull());
    expect(lastGrid().extraParams).toEqual({ view: 'usages', environment: 'qa' });
    fireEvent.click(screen.getByRole('button', { name: 'back' }));
    await waitFor(() => expect(where().get('group')).toBe('half-interface'));
  });

  it('reads the name of a reload from the half-interface, and clears only an id the server does not know', async () => {
    renderList(`?shared_leg_id=${LOAD}`);
    expect(await screen.findByText('pages.interfaces.byHalfInterface.filter:Lab results')).toBeInTheDocument();
    expect(reads(`/interface-shared-legs/${LOAD}`)).toBe(1);
    expect(where().get('shared_leg_id')).toBe(LOAD);
    cleanup();

    const UNKNOWN = '0f4a8c7e-2b9d-4e5f-9a1c-7d8e9f0a1b2c';
    for (const [search, error] of [
      [`?shared_leg_id=${UNKNOWN}`, refusal(404, { message: 'Half-interface not found' })],
      ['?shared_leg_id=nowhere', refusal(400, { message: 'shared_leg_id takes the id' })],
    ] as const) {
      get.mockImplementation(async (url: string) => { if (url.startsWith('/interface-shared-legs/')) throw error; return { data: [] }; });
      renderList(search);
      expect(await screen.findByText('components.interfaceSelection.halfInterfaceInvalid')).toBeInTheDocument();
      await waitFor(() => expect(where().get('shared_leg_id')).toBeNull());
      expect(screen.queryByText(/not found|takes the id/)).toBeNull();
      // The notice leaves with a change of view.
      fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.byHalfInterface.byHalfInterface' }));
      await waitFor(() => expect(screen.queryByText('components.interfaceSelection.halfInterfaceInvalid')).toBeNull());
      cleanup();
    }

    // Any other failure keeps the filter, its name unread.
    for (const status of [403, 500]) {
      get.mockImplementation(async (url: string) => { if (url.startsWith('/interface-shared-legs/')) throw refusal(status); return { data: [] }; });
      renderList(`?shared_leg_id=${LOAD}`);
      expect(await screen.findByText('pages.interfaces.byHalfInterface.filter:pages.interfaces.byHalfInterface.filterUnread')).toBeInTheDocument();
      expect(where().get('shared_leg_id')).toBe(LOAD);
      expect(screen.queryByText('components.interfaceSelection.halfInterfaceInvalid')).toBeNull();
      cleanup();
    }
  });

  it('words a half-interface the list refuses with a button that clears that filter only', async () => {
    renderList(`?shared_leg_id=nowhere&environment=qa`);
    const refused = refusal(400, { code: 'INTERFACE_QUERY_INVALID', message: 'shared_leg_id takes the id', params: { field: 'shared_leg_id' } });
    const alert = render(<ThemeProvider theme={createAppTheme('light')}>{lastGrid().renderLoadError(refused)}</ThemeProvider>);
    expect(alert.getByText('components.interfaceSelection.halfInterfaceInvalid')).toBeInTheDocument();
    fireEvent.click(alert.getByRole('button', { name: 'pages.interfaces.byHalfInterface.clearFilter' }));
    await waitFor(() => expect(where().get('shared_leg_id')).toBeNull());
    expect(where().get('environment')).toBe('qa');
  });

  it('names the interfaces without a half-interface without any read', () => {
    renderList('?shared_leg_id=none');
    expect(screen.getByText('pages.interfaces.byHalfInterface.without')).toBeInTheDocument();
    expect(lastGrid().extraParams).toEqual({ view: 'usages', shared_leg_id: 'none' });
    expect(get.mock.calls.filter(([url]) => String(url).startsWith('/interface-shared-legs/'))).toEqual([]);
  });

  it('exports under the half-interface filter, and under the settings of the address in the groups', async () => {
    exportFile.mockResolvedValue({ warnings: [] });
    renderList(`?shared_leg_id=none&environment=qa`);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.export' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'ops:reports.shared.exportCsv' }));
    await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1));
    expect(exportFile.mock.calls[0][0].params).toEqual({ file_version: 'auto', environment: 'qa', shared_leg_id: 'none' });
    cleanup();

    renderList(`?group=half-interface&q=pay&filters=${encodeURIComponent(FILTERS)}&environment=qa`);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.export' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'ops:reports.shared.exportCsv' }));
    await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(2));
    expect(exportFile.mock.calls[1][0].params).toEqual({ file_version: 'auto', q: 'pay', filters: FILTERS, environment: 'qa' });
  });

  it('says a read on its way, refused or failed, never "none", and retries a failure', async () => {
    get.mockImplementation(() => new Promise(() => undefined));
    renderList('?group=half-interface');
    expect(screen.getByLabelText('common:selects.loadingEllipsis')).toBeInTheDocument();
    cleanup();

    get.mockImplementation(async () => { throw refusal(403, { message: 'Forbidden resource' }); });
    renderList('?group=half-interface');
    expect(await screen.findByText('pages.interfaces.byHalfInterface.withheld')).toBeInTheDocument();
    cleanup();

    serve().mockImplementationOnce(async () => { throw refusal(500); });
    renderList('?group=half-interface');
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.retry' }));
    expect(await screen.findByText('DPI movements')).toBeInTheDocument();
    for (const text of ['pages.interfaces.byHalfInterface.noMatch', 'pages.interfaces.empty']) expect(screen.queryByText(text)).toBeNull();

    // The unfolded line says its own failure, and retries it.
    get.mockImplementationOnce(async () => { throw refusal(500); });
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.byHalfInterface.details:Lab results' }));
    expect(await screen.findByText('pages.interfaces.byHalfInterface.loadFailed')).toBeInTheDocument();
    expect(screen.queryByText('pages.interfaces.byHalfInterface.noInterface')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.retry' }));
    expect(await screen.findByText('Movements')).toBeInTheDocument();
  });

  it('offers to reset what the server refuses, and says an empty result under settings or without any', async () => {
    get.mockImplementation(async () => { throw refusal(400, { code: 'INTERFACE_QUERY_INVALID', message: 'Invalid environment "x"', params: { field: 'environment' } }); });
    renderList('?group=half-interface&environment=x&q=pay');
    expect(await screen.findByText('components.interfaceSelection.invalid')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.resetFilters' }));
    await waitFor(() => expect(where().toString()).toBe('group=half-interface'));
    cleanup();

    get.mockImplementation(async () => { throw refusal(400, { message: 'Invalid filters' }); });
    renderList('?group=half-interface&q=pay');
    expect(await screen.findByText('pages.interfaces.byHalfInterface.invalid')).toBeInTheDocument();
    expect(screen.queryByText(/Invalid/)).toBeNull();
    cleanup();

    get.mockImplementation(async () => ({ data: groups({ items: [], total: 0, without_half_interface_count: 0, interface_count: 0 }) }));
    renderList('?group=half-interface&q=pay');
    expect(await screen.findByText('pages.interfaces.byHalfInterface.noMatch')).toBeInTheDocument();
    expect(screen.queryByText('pages.interfaces.byHalfInterface.without')).toBeNull();
    cleanup();
    renderList('?group=half-interface');
    // The empty state of the list, with its add action.
    const empty = await screen.findByTestId('interfaces-empty');
    expect(within(empty).getByText('pages.interfaces.empty')).toBeInTheDocument();
    expect(within(empty).getByRole('button', { name: 'pages.interfaces.addInterface' })).toBeInTheDocument();
  });

  it('drops saved filters the server no longer has and says so, instead of a failure', async () => {
    const CTX = '7b2c4d6e-8f0a-4b1c-9d2e-3f4a5b6c7d8e';
    get.mockImplementation(async (url: string, config?: { params: Record<string, unknown> }) => {
      if (config?.params.ctx) throw refusal(400, { code: 'list_context_not_found', message: 'Unknown list context' });
      return url === '/interfaces/half-interfaces' ? { data: groups() } : { data: { items: [INT_31], total: 1 } };
    });
    renderList(`?group=half-interface&ctx=${CTX}&environment=qa`);
    expect(await screen.findByText('common:filters.linkFiltersLost')).toBeInTheDocument();
    await waitFor(() => expect(where().get('ctx')).toBeNull());
    expect(where().get('environment')).toBe('qa');
    expect(await screen.findByText('DPI movements')).toBeInTheDocument();
    expect(screen.queryByText('pages.interfaces.byHalfInterface.loadFailed')).toBeNull();
    expect(callsTo('/interfaces/half-interfaces')).toEqual([
      { view: 'usages', ctx: CTX, environment: 'qa', limit: 50, offset: 0 }, { view: 'usages', environment: 'qa', limit: 50, offset: 0 },
    ]);
  });

  it('hides previous groups and their count on a refused next page', async () => {
    get.mockResolvedValueOnce({ data: groups({ total: 3 }) }).mockRejectedValueOnce(refusal(403));
    renderList('?group=half-interface');
    expect(await screen.findByText('DPI movements')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.loadMore' }));
    expect(await screen.findByText('pages.interfaces.byHalfInterface.withheld')).toBeInTheDocument();
    expect(screen.queryByText('DPI movements')).toBeNull();
    expect(screen.queryByText('pages.interfaces.byHalfInterface.count:33')).toBeNull();
  });

  it('reads more groups by pages of 50, the interfaces without any coming last', async () => {
    const page = (offset: number, count: number) => Array.from({ length: count }, (_, index) => group(
      `${String(offset + index).padStart(8, '0')}-6f3b-4c9d-9e5a-1b2c3d4e5f6a`, `Group ${offset + index}`, 'extract', 1));
    get.mockImplementation(async (_url: string, config: { params: { offset: number } }) => ({
      data: groups({ items: config.params.offset ? page(50, 1) : page(0, 50), total: 51, offset: config.params.offset }),
    }));
    renderList('?group=half-interface');
    expect(await screen.findByText('Group 49')).toBeInTheDocument();
    expect(screen.queryByText('pages.interfaces.byHalfInterface.without')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.loadMore' }));
    expect(await screen.findByText('Group 50')).toBeInTheDocument();
    expect(screen.getByText('pages.interfaces.byHalfInterface.without')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'common:buttons.loadMore' })).toBeNull();
    expect(callsTo('/interfaces/half-interfaces').map((params) => (params as { offset: number }).offset)).toEqual([0, 50]);
  });
});
