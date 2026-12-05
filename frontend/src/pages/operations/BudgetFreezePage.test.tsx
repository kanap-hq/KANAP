import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string, opts?: {column: string; nature: string}) => key === 'operations.freeze.cell' ? `${opts?.column}, ${opts?.nature}` : key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } };
});
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const auth = vi.hoisted(() => ({ admin: true }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => auth.admin }) }));

// Freeze state of the selected year: the columns frozen for OPEX.
const frozenOpex = vi.hoisted(() => ({ columns: [] as string[] }));
vi.mock('../../hooks/useFreezeState', () => {
  const slot = (frozen: boolean) => ({ frozen, frozenAt: null, frozenBy: null });
  const scope = (frozen: string[]) => Object.fromEntries(['budget', 'revision', 'forecast', 'actual', 'landing'].map((c) => [c, slot(frozen.includes(c))]));
  return {
    useFreezeState: () => ({
      data: { summary: { scopes: { opex: scope(frozenOpex.columns), capex: scope([]), companies: slot(false), departments: slot(false) } } },
      isLoading: false,
      isFetching: false,
      error: null,
    }),
  };
});

// The tenant's column settings, set per test.
const columnsSetting = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../../hooks/useBudgetColumns', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../hooks/useBudgetColumns')>();
  let cache: { settings: unknown; value: ReturnType<typeof mod.resolveBudgetColumns> } | null = null;
  const t = ((key: string) => key) as unknown as Parameters<typeof mod.resolveBudgetColumns>[1];
  return {
    ...mod,
    useBudgetColumns: () => {
      if (!cache || cache.settings !== columnsSetting.current) {
        cache = { settings: columnsSetting.current, value: mod.resolveBudgetColumns(columnsSetting.current as never, t) };
      }
      return cache.value;
    },
  };
});

import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import BudgetFreezePage from './BudgetFreezePage';
import { DEFAULT_BUDGET_COLUMNS } from '../../services/budgetColumns';

const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;

/** The address the page is on, and Back. */
function Address() {
  const location = useLocation();
  const navigate = useNavigate();
  return <button type="button" data-testid="address" onClick={() => navigate(-1)}>{location.search}</button>;
}

function renderPage(path = '/ops/operations/freeze') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <BudgetFreezePage />
            <Address />
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const row = (label: string) => within(screen.getByRole('rowheader', { name: label }).closest('tr')!);
const cell = (label: string, nature: string, rowName = label) => row(rowName).getByRole('button', { name: `${label}, ${nature}` });
const FORECAST = 'ops:operations.budgetColumns.forecast';
const HIDDEN_FORECAST = `${FORECAST}operations.freeze.hidden`;

describe('BudgetFreezePage', () => {
  beforeEach(() => {
    columnsSetting.current = { ...DEFAULT_BUDGET_COLUMNS, labels: { ...DEFAULT_BUDGET_COLUMNS.labels, planned: 'A0' } };
    frozenOpex.columns = [];
    auth.admin = true;
    post.mockReset();
    post.mockResolvedValue({ data: { year: 2026, entries: [], summary: { year: 2026, scopes: {} } } });
  });

  it('shows every named column with one state toggle per nature, including hidden columns', () => {
    frozenOpex.columns = ['forecast'];
    renderPage();
    expect(screen.getAllByRole('columnheader').map((el) => el.textContent)).toEqual([
      'operations.freeze.column', 'budget.opex', 'budget.capex', '',
    ]);
    expect(screen.getAllByRole('rowheader')).toHaveLength(5);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getAllByText('operations.freeze.hidden')).toHaveLength(1);
    const forecastOpex = cell(FORECAST, 'budget.opex', HIDDEN_FORECAST);
    expect(forecastOpex).toHaveAttribute('aria-pressed', 'true');
    expect(forecastOpex).toHaveTextContent('operations.freeze.frozen');
    expect(cell(FORECAST, 'budget.capex', HIDDEN_FORECAST)).toHaveTextContent('operations.freeze.open');
    expect(screen.queryByRole('button', { name: 'operations.freeze.freezeData' })).toBeNull();
  });

  it('freezes one open cell with one request and one entry', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: '2027' }));
    fireEvent.click(cell('A0', 'budget.capex'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/freeze-states/freeze', { year: 2027, scopes: [{ scope: 'capex', columns: ['budget'] }] });
  });

  it('unfreezes one frozen cell with one request and one entry', async () => {
    frozenOpex.columns = ['forecast'];
    renderPage();
    fireEvent.click(cell(FORECAST, 'budget.opex', HIDDEN_FORECAST));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/freeze-states/unfreeze', { year: new Date().getFullYear(), scopes: [{ scope: 'opex', columns: ['forecast'] }] });
  });

  it('disables the cell while its request runs', async () => {
    let resolve: (value: unknown) => void = () => {};
    post.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPage();
    fireEvent.click(cell('A0', 'budget.opex'));
    await waitFor(() => expect(cell('A0', 'budget.opex')).toBeDisabled());
    expect(cell('A0', 'budget.capex')).not.toBeDisabled();
    resolve({ data: { year: 2026, entries: [], summary: { year: 2026, scopes: {} } } });
    await waitFor(() => expect(cell('A0', 'budget.opex')).not.toBeDisabled());
  });

  it('freezes both natures of a row with one request, sending only the open one', async () => {
    frozenOpex.columns = ['budget'];
    renderPage();
    expect(row('A0').queryByRole('button', { name: 'operations.freeze.unfreezeBoth' })).toBeNull();
    fireEvent.click(row('A0').getByRole('button', { name: 'operations.freeze.freezeBoth' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/freeze-states/freeze', { year: new Date().getFullYear(), scopes: [
      { scope: 'capex', columns: ['budget'] },
    ] });
  });

  it('freezes two open natures of a row with one request and two entries', async () => {
    renderPage();
    fireEvent.click(row('A0').getByRole('button', { name: 'operations.freeze.freezeBoth' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/freeze-states/freeze', { year: new Date().getFullYear(), scopes: [
      { scope: 'opex', columns: ['budget'] }, { scope: 'capex', columns: ['budget'] },
    ] });
  });

  it('lets a reader see the states without toggling them, and without a notice', () => {
    auth.admin = false;
    frozenOpex.columns = ['budget'];
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('operations.freeze.title');
    expect(screen.queryByText('operations.budgetAdminOnly')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toHaveLength(0);
    // No action column for a reader.
    expect(screen.getAllByRole('columnheader').map((el) => el.textContent)).toEqual(['operations.freeze.column', 'budget.opex', 'budget.capex']);
    expect(screen.getByLabelText('A0, budget.opex: operations.freeze.frozen')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('A0, budget.capex: operations.freeze.open'));
    expect(post).not.toHaveBeenCalled();
  });

  it('opens the history of the page to a reader, from the last button of the header', async () => {
    auth.admin = false;
    const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
    get.mockResolvedValue({
      data: {
        items: [{
          id: 'entry-1', at: '2026-11-30T10:00:00.000Z', action: 'update', actor: { kind: 'user', name: 'Ava Reader' }, table: 'freeze_states',
          before: { budget_year: 2026, scope: 'opex', column: 'budget', is_frozen: false },
          after: { budget_year: 2026, scope: 'opex', column: 'budget', is_frozen: true },
        }],
        nextCursor: null,
      },
    });
    renderPage();
    const header = screen.getByRole('heading', { level: 1 }).parentElement!;
    const buttons = within(header).getAllByRole('button');
    expect(buttons[buttons.length - 1]).toHaveAccessibleName('admin:auditLogs.history.title');
    fireEvent.click(buttons[buttons.length - 1]);
    expect(await screen.findByText('Ava Reader')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/settings/pages/budget.freeze/history', expect.anything());
  });

  it('handles a failed request without an unhandled rejection', async () => {
    post.mockRejectedValue({ response: { status: 500, data: { message: 'offline' } } });
    renderPage();
    fireEvent.click(cell('A0', 'budget.opex'));
    expect(await screen.findByRole('alert')).toHaveTextContent('operations.freeze.freezeError');
    expect(cell('A0', 'budget.opex')).not.toBeDisabled();
    expect(screen.getByText('common:status.notSaved')).toHaveAttribute('role', 'status');
  });

  const notSaved = () => screen.queryAllByRole('status').some((node) => node.textContent === 'common:status.notSaved');
  async function refuseOne() {
    post.mockRejectedValueOnce({ response: { status: 400, data: { message: 'refused' } } });
    renderPage();
    fireEvent.click(cell('A0', 'budget.opex'));
    expect(await screen.findByRole('alert')).toHaveTextContent('refused');
    expect(notSaved()).toBe(true);
  }

  it('no longer says Not saved once another change goes through and the refusal is gone', async () => {
    await refuseOne();
    fireEvent.click(cell('A0', 'budget.capex'));
    expect(await screen.findByText('common:status.saved', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(notSaved()).toBe(false);
  });

  it('no longer says Not saved once the refusal is closed', async () => {
    await refuseOne();
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(notSaved()).toBe(false);
  });

  it('no longer says Not saved once another year is shown', async () => {
    await refuseOne();
    fireEvent.click(screen.getByRole('tab', { name: '2027' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(notSaved()).toBe(false);
  });

  it('says in the header that a change is being saved, then saved', async () => {
    let resolve: (value: unknown) => void = () => {};
    post.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPage();
    fireEvent.click(cell('A0', 'budget.opex'));
    const heading = screen.getByRole('heading', { level: 1 });
    expect(await within(heading.parentElement!).findByText('common:status.saving', {}, { timeout: 2000 })).toHaveAttribute('role', 'status');
    // The year waits for the save: the states on screen are those of the year saved.
    expect(screen.getByRole('tab', { name: '2027' })).toBeDisabled();
    resolve({ data: { year: 2026, entries: [], summary: { year: 2026, scopes: {} } } });
    expect(await within(heading.parentElement!).findByText('common:status.saved', {}, { timeout: 2000 })).toBeInTheDocument();
  });

  it('sends a change again when the server is busy, without a refusal', async () => {
    post.mockRejectedValueOnce({ response: { status: 503, data: { code: 'busy' } } });
    renderPage();
    fireEvent.click(cell('A0', 'budget.opex'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await screen.findByText('common:status.saved', {}, { timeout: 2000 })).toBeInTheDocument();
  });

  it('keeps the page to the settings width', () => {
    renderPage();
    // jsdom lays nothing out: the width is the one the page frame gives its content.
    const frame = screen.getByRole('heading', { level: 1 }).parentElement!.parentElement!;
    expect(getComputedStyle(frame).maxWidth).toBe('880px');
  });

  it('opens on the year of the address', () => {
    const next = new Date().getFullYear() + 1;
    renderPage(`/ops/operations/freeze?year=${next}`);
    expect(screen.getByRole('tab', { name: String(next) })).toHaveAttribute('aria-selected', 'true');
  });

  it('puts the chosen year in the address, and Back returns to the year before', async () => {
    const year = new Date().getFullYear();
    renderPage();
    expect(screen.getByRole('tab', { name: String(year) })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: String(year + 2) }));
    expect(screen.getByTestId('address')).toHaveTextContent(`?year=${year + 2}`);
    expect(screen.getByRole('tab', { name: String(year + 2) })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByTestId('address'));
    await waitFor(() => expect(screen.getByRole('tab', { name: String(year) })).toHaveAttribute('aria-selected', 'true'));
  });
});
