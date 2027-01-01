import '../../i18n';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The page on the real grid (AG Grid under jsdom): the filters of an address, the columns a reader has,
// a row opened by a click or by Enter, and the "+" of a cell, which opens its list alone.
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, profile: { id: 'u-1' } }) }));
vi.mock('../../config/ThemeContext', async (original) => ({ ...(await original() as any), useThemeMode: () => ({ resolvedMode: 'light' }) }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'test' }) }));

import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import { flushAgGridTimers } from '../../test/agGridTimers';
import { stubOffsetParent } from '../../test/jsdomOffsetParent';
import EndOfSupportReportPage, { type DeadlineRow } from './EndOfSupportReportPage';

const get = vi.mocked(api.get);
const LIST = '/technologies/reports/end-of-support';
const ROW: DeadlineRow = {
  key: 'hardware:end_of_life:asset-9', type: 'hardware', item_id: 'asset-9', item_name: 'ESX-09', item_reference: 'AST-9', version: null, milestone: 'end_of_life',
  date: '2027-01-31', standard_support_end: null, extended_support_end: null, state: 'upcoming', server_count: 1, servers: [{ id: 'asset-9', name: 'ESX-09', reference: 'AST-9' }],
  application_count: 0, applications: [], actions: [], hidden_actions: 0, other_actions: [], action_state: 'none', uncovered_servers: null,
};
const settle = (ms = 800) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const Address = () => <div data-testid="address">{useLocation().search}</div>;

let wait: Promise<unknown> = Promise.resolve();
async function open(path: string, types: string[], applicationsVisible = true) {
  get.mockImplementation(async (url: string) => (url === LIST && !(await wait.catch(() => { throw new Error('down'); }))
    ? { data: { items: [ROW], total: 1, page: 1, limit: 50, applications_visible: applicationsVisible, action_types: types } }
    : { data: { items: [], total: 0 } }) as any);
  const { container } = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}><EndOfSupportReportPage /><Address /></MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  await settle();
  return {
    headers: () => Array.from(container.querySelectorAll('.ag-header-row-column .ag-header-cell')).map((header) => header.getAttribute('col-id')),
    cell: (id: string) => container.querySelector(`.ag-row:not(.ag-row-pinned) .ag-cell[col-id="${id}"]`) as HTMLElement,
    asked: () => get.mock.calls.filter(([url]) => url === LIST).map(([, config]) => (config as any).params),
  };
}

describe('EndOfSupportReportPage on the real grid', () => {
  beforeEach(() => {
    stubOffsetParent();
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); }, removeItem: (key: string) => { stored.delete(key); } });
    get.mockReset();
    wait = Promise.resolve();
  });
  afterEach(async () => {
    cleanup();
    await flushAgGridTimers();
    vi.unstubAllGlobals();
  });

  it('opens an old address on its filters, then a row by click and by Enter', async () => {
    const { cell, asked, headers } = await open('/it/technologies/end-of-support?type=hardware&handling=none&horizon=24', ['project']);
    const filters = { subject_type: { filterType: 'set', values: ['hardware'] }, action_state: { filterType: 'set', values: ['none'] } };
    const [first] = asked();
    expect({ ...first, filters: JSON.parse(first.filters) }).toEqual({ page: 1, limit: 50, sort: 'date:ASC', horizon_months: 24, filters });
    expect(headers()).toEqual(expect.arrayContaining(['subject_type', 'subject_name', 'action_state']));
    expect(headers()).not.toContain('servers');

    fireEvent.click(within(cell('action_state')).getByRole('button', { name: 'Attach a project, a request or a task' }));
    expect(await screen.findByRole('listbox')).toBeTruthy();
    expect(screen.queryByRole('region')).toBeNull();
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await settle();

    const before = asked().length;
    fireEvent.click(cell('subject_name'));
    fireEvent.click(within(await screen.findByRole('region', { name: 'ESX-09' })).getByRole('button', { name: 'Close' }));
    await settle(400);
    expect(screen.queryByRole('region')).toBeNull();
    fireEvent.keyDown(cell('subject_name'), { key: 'Enter' });
    expect(await screen.findByRole('region', { name: 'ESX-09' })).toBeTruthy();
    // Neither opening nor closing asked the list again.
    expect(asked()).toHaveLength(before);
  }, 20_000);

  it('exports once the list asked for is on screen, and not after it failed', async () => {
    const exportButton = () => screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement;
    const held = () => { let free!: () => void; let fail!: () => void; wait = new Promise<void>((resolve, reject) => { free = resolve; fail = reject; }); return { free, fail }; };
    const horizon = async (months: number) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Horizon' }));
      fireEvent.click(await screen.findByRole('option', { name: `${months} months` }));
      await settle(400);
    };
    const first = held();
    const { cell } = await open('/it/technologies/end-of-support?horizon=24&type=hardware', ['project']);
    expect(exportButton().disabled).toBe(true);
    first.free();
    await settle(200);
    expect(exportButton().disabled).toBe(false);

    const next = held();
    await horizon(36);
    expect(exportButton().disabled).toBe(true);
    next.free();
    await settle(200);
    expect(exportButton().disabled).toBe(false);

    const sorted = held();
    fireEvent.click(document.querySelector('.ag-header-cell[col-id="subject_name"] .ag-header-cell-label')!);
    await settle(400);
    expect(exportButton().disabled).toBe(true);
    sorted.free();
    await settle(200);
    expect(exportButton().disabled).toBe(false);

    const refused = held();
    await horizon(6);
    refused.fail();
    await settle(200);
    expect(exportButton().disabled).toBe(true);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(cell('subject_name')).toBeNull();
    wait = Promise.resolve();
    await horizon(12);
    expect(exportButton().disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  }, 30_000);

  it('shows the hidden column an address filters on', async () => {
    const filters = encodeURIComponent(JSON.stringify({ servers: { filterType: 'text', type: 'contains', filter: 'ESX' } }));
    const { headers } = await open(`/it/technologies/end-of-support?filters=${filters}`, ['project']);
    expect(headers()).toContain('servers');
    expect(headers()).not.toContain('applications');
  }, 20_000);

  it('takes away the column of what the reader does not read, and its filter', async () => {
    const { headers, asked } = await open('/it/technologies/end-of-support?handling=none', []);
    await settle();
    expect(headers()).not.toContain('action_state');
    expect(headers()).toContain('application_count');
    expect(asked()[asked().length - 1].filters).toBeUndefined();
    expect(new URLSearchParams(screen.getByTestId('address').textContent!).get('filters')).toBeNull();
  }, 20_000);

  // The level lets through, the first answer says less (a Business Contributor): the filter goes with the choice.
  it('drops the filter on a choice the first answer takes away, without a word from the grid', async () => {
    const warn = vi.spyOn(console, 'warn');
    const { headers, asked, cell } = await open('/it/technologies/end-of-support?type=application&handling=none&horizon=24', [], false);
    await settle();
    expect(headers()).not.toContain('action_state');
    expect(asked()[asked().length - 1].filters).toBeUndefined();
    expect(Object.fromEntries(new URLSearchParams(screen.getByTestId('address').textContent!))).toEqual({ sort: 'date:ASC', horizon: '24' });
    expect(screen.queryByText(/selected/)).toBeNull();
    expect(cell('subject_name')).toBeTruthy();
    expect(warn.mock.calls.flat().join(' ')).not.toContain('no column found');
  }, 20_000);

  it('keeps the total when the first column is hidden', async () => {
    const { headers } = await open('/it/technologies/end-of-support', ['project']);
    const total = () => Array.from(document.querySelectorAll('.ag-floating-bottom .ag-cell')).map((shown) => [shown.getAttribute('col-id'), shown.textContent]);
    expect(total()).toEqual([['subject_type', 'Total (1)']]);
    fireEvent.click(screen.getByRole('button', { name: /choose columns/i }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Type' }));
    await settle();
    expect(headers()).not.toContain('subject_type');
    expect(total()).toEqual([['subject_name', 'Total (1)']]);
  }, 20_000);
});
