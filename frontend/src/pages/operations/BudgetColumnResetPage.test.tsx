import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  // Counted messages come back as `key:count` so the summary can be read.
  // A total the message names comes after the count: `key:count value`. A column title comes with its year: `key year`.
  const t = (key: string, options?: { count?: number; value?: string; year?: number }) => {
    if (typeof options?.count === 'number') return `${key}:${options.count}${options.value !== undefined ? ` ${options.value}` : ''}`;
    return key.endsWith('Header') && options?.year !== undefined ? `${key} ${options.year}` : key;
  };
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});

vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// The grid draws the line cell through the page's renderer, and the type column's text; its
// sizing options are kept for the test that reads them. `grid.real` mounts AG Grid itself instead, for a
// test of what only the real grid does with the lines (their sort).
const grid = vi.hoisted(() => ({ props: undefined as any, real: false }));
// Every drawing of the page, part by part: the panel, its export, the filters by effect, the grid (`operationWait.ts`).
const journal = vi.hoisted(() => ({ entries: [] as any[] }));
vi.mock('ag-grid-react', async (importOriginal) => {
  const { AgGridReact: RealGrid } = await importOriginal<typeof import('ag-grid-react')>();
  return {
  AgGridReact: (props: { rowData: any[]; columnDefs: any[] }) => { grid.props = props; journal.entries.push({ kind: 'grid', props }); if (grid.real) return <RealGrid {...(props as any)} />; const { rowData, columnDefs } = props; return (
    <ul>
      {rowData.map((row) => (
        <li key={row.id} data-testid={`row-${row.id}`}>
          {columnDefs.map((col, i) => {
            const Renderer = col.cellRenderer;
            const value = row[col.field];
            // As AG Grid hands a renderer its value, formatted, and the column's own parameters, in the cell.
            return Renderer
              ? <span key={i} data-col={col.field}><Renderer {...col.cellRendererParams} value={value} valueFormatted={col.valueFormatter ? col.valueFormatter({ value }) : undefined} data={row} colDef={col} /></span>
              : <span key={i} data-col={col.field}>{String(col.valueFormatter ? col.valueFormatter({ value }) : value ?? '')}</span>;
          })}
        </li>
      ))}
    </ul>
  ); },
  };
});
// The grid says it drew an image once it gets it, or when the test lets it (`drawn.held`, `drawn.waiting`).
// `drawn.real` leaves the word to the grid itself (AG Grid's own events), for the tests on the real grid.
const drawn = vi.hoisted(() => ({ held: false, real: false, waiting: [] as Array<() => void> }));
vi.mock('../../components/settings/operationGridDrawn', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../components/settings/operationGridDrawn')>();
  const { useEffect } = await import('react');
  return {
    ...mod,
    useOperationGridDrawn: (args: Parameters<typeof mod.useOperationGridDrawn>[0]) => {
      if (drawn.real) {
        mod.useOperationGridDrawn(args);
        return;
      }
      const { target, onDrawn } = args;
      useEffect(() => {
        if (!target) return;
        const say = () => onDrawn?.(target.key);
        if (drawn.held) drawn.waiting.push(say);
        else say();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [target?.key]);
    },
  };
});
// Each test starts on the stand-in grid; those on the real one say so.
beforeEach(() => {
  grid.real = false;
  drawn.held = false;
  drawn.real = false;
  drawn.waiting = [];
});
vi.mock('../../components/settings/OperationPanel', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../components/settings/OperationPanel')>();
  const OperationPanel = (props: React.ComponentProps<typeof mod.OperationPanel>) => {
    journal.entries.push({ kind: 'panel', disabled: props.action?.disabled, summary: journalSummary(props.summary), result: props.result?.message ?? '' });
    return React.createElement(mod.OperationPanel, props);
  };
  return { ...mod, OperationPanel, default: OperationPanel };
});
vi.mock('../../components/settings/OperationEffectFilters', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../components/settings/OperationEffectFilters')>();
  const Filters = (props: React.ComponentProps<typeof mod.default>) => {
    journal.entries.push({ kind: 'filters', disabled: !!props.disabled, effects: journalFilters(props.effects), value: props.value });
    return React.createElement(mod.default, props);
  };
  return { ...mod, default: Filters };
});
// The theme box, with the classes and the styles the page gives it.
vi.mock('../../components/AgGridBox', () => ({
  default: React.forwardRef<HTMLDivElement, { children?: React.ReactNode; className?: string }>(
    ({ children, className }, ref) => <div ref={ref} className={className} data-testid="grid-box">{children}</div>,
  ),
}));
// The texts here are translation keys: measured, they take no room, and each column keeps the smallest
// width of its kind (`operationGridSizes.test.ts` measures real texts).
vi.mock('../../components/settings/operationGridSizes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/settings/operationGridSizes')>()),
  createOperationTextMetrics: () => ({ measure: () => 0, sortIcon: 0 }),
}));
// The server export the page offers, as the export button receives it.
const layout = vi.hoisted(() => ({ tableExport: undefined as any }));
vi.mock('../../components/reports/ReportExportButton', () => ({
  default: (props: { disabled?: boolean }) => {
    layout.tableExport = props;
    journal.entries.push({ kind: 'export', disabled: props.disabled });
    return <button type="button">export</button>;
  },
}));
vi.mock('../../components/reports/ReportLayout', () => ({
  ReportFilter: ({ label, children }: { label: string; children: React.ReactNode }) => <div><span>{label}</span>{children}</div>,
  reportFilterMenuProps: {},
  reportFilterSelectSx: {},
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true }),
}));
const confirm = vi.fn(async (_options: { title?: string; message: React.ReactNode; intent?: string; confirmLabel?: string }) => true);
vi.mock('../../components/design', () => ({
  useKanapDialogs: () => ({ confirm }),
}));
const frozen = vi.hoisted(() => ({ capex: false }));
vi.mock('../../hooks/useFreezeState', () => {
  const scope = (value: boolean) => ({ budget: { frozen: value }, revision: { frozen: false }, forecast: { frozen: false }, actual: { frozen: false }, landing: { frozen: false } });
  return { useFreezeState: () => ({ data: { summary: { scopes: { opex: scope(false), capex: scope(frozen.capex) } } }, isLoading: false }) };
});
// The server's preview of the clear, read from the lines the aggregate answers: a line holds amounts when
// its total is not zero, or when it is in `offset` (months that add up to zero).
const offset = vi.hoisted(() => ({ ids: new Set<string>(), extra: [] as any[], fail: false }));
vi.mock('../../services/budgetOperations', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../services/budgetOperations')>();
  const reports = await import('../reports/reportAggregates');
  const { AGGREGATE_ENDPOINT } = await import('../reports/useBudgetAggregate');
  const { linesCurrency, withLineCurrency } = await import('./currencyTotals');
  const { default: client } = await import('../../api');
  return {
    ...mod,
    previewClearBudgetColumn: async (scope: 'all' | 'opex' | 'capex', operation: { year: number; column: string }) => {
      const request = withLineCurrency(reports.operationLinesRequest(scope, [operation.year], [{ id: 'current', year: operation.year, metric: operation.column as never }]));
      if (offset.fail) throw new Error('Network Error');
      const { data } = await client.post(AGGREGATE_ENDPOINT[scope], request);
      const currencyOf = linesCurrency(data);
      const results = [...reports.readOperationLines(data, scope).map((line) => ({
        itemId: line.id,
        itemNumber: line.itemNumber,
        itemName: line.name,
        nature: line.nature,
        currency: currencyOf.get(line.id) || 'EUR',
        columnValue: line.values.current ?? 0,
        columnHasAmounts: (line.values.current ?? 0) !== 0 || offset.ids.has(line.id),
      })), ...offset.extra];
      const cleared = results.filter((line) => line.columnHasAmounts).length;
      return { success: true, dryRun: true, summary: { totalItems: results.length, cleared, skipped: results.length - cleared, errors: 0 }, results };
    },
  };
});
// Through the CAPEX routes a line's `item_number` is its CPX number; `line_number` is its own (BL).
const serversRow = { id: 'c-1', description: 'Servers', item_number: 3, line_number: 500003, versions: { [`y${new Date().getFullYear()}`]: { totals: { budget: 5000, revision: 0, follow_up: 0, landing: 0 } } } };
const capexRows = { current: [serversRow] as unknown[] };
const unifiedRows = [
  { id: 'o-1', nature: 'opex', item_number: 12, product_name: 'Licences', versions: { [`y${new Date().getFullYear()}`]: { totals: { budget: 800, revision: 0, follow_up: 0, landing: 0 } } } },
  { id: 'c-1', nature: 'capex', item_number: 500003, product_name: 'Servers', versions: serversRow.versions },
];

// The tenant's column settings, set per test.
const columnsSetting = vi.hoisted(() => ({ current: null as unknown, failed: false }));
vi.mock('../../hooks/useBudgetColumns', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../hooks/useBudgetColumns')>();
  let cache: { settings: unknown; value: ReturnType<typeof mod.resolveBudgetColumns> } | null = null;
  const t = ((key: string) => key) as unknown as Parameters<typeof mod.resolveBudgetColumns>[1];
  return {
    ...mod,
    useBudgetColumns: () => {
      if (columnsSetting.failed) return mod.resolveBudgetColumns(columnsSetting.current as never, t, true, new Error('network down'));
      if (!cache || cache.settings !== columnsSetting.current) {
        cache = { settings: columnsSetting.current, value: mod.resolveBudgetColumns(columnsSetting.current as never, t) };
      }
      return cache.value;
    },
  };
});

import api from '../../api';
import { fakeAggregate } from '../../test/fakeBudgetAggregate';
import { walkGridHeader } from '../../test/gridKeyboard';
import { expectEmptyWhileWaiting, expectStillWhileWaiting, journalFilters, journalSummary, lastDrawing, operationDrawings } from '../../test/operationWait';
import BudgetColumnResetPage from './BudgetColumnResetPage';
import { DEFAULT_BUDGET_COLUMNS } from '../../services/budgetColumns';

const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
/** The budget operation calls (the page's lines come from the aggregate route). */
const operation = vi.fn();

/** Picks a column in the column select (the second select, after the year). */
/** The title of the grid's amount column. */
const amountHeader = () => grid.props.columnDefs.find((col: any) => col.field === 'currentValue')?.headerName;

/** The wait is written once, in the summary line in place of its sentence (a live line), never over the grid. */
function expectWaitWord() {
  expect(grid.props.loading).toBe(true);
  expect(grid.props.overlayLoadingTemplate).toBeUndefined();
  const words = screen.getAllByText('operations.calculating');
  expect(words.map((el) => el.getAttribute('aria-live'))).toEqual(['polite']);
}
/**
 * Clicks a button the page's wait disables, once it is enabled: under load the page may still wait when
 * the button appears, and a click on a disabled button is lost.
 */
async function clickWhenEnabled(name: string) {
  await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name }));
}

async function chooseColumn(name: string) {
  fireEvent.mouseDown(screen.getAllByRole('combobox')[1]);
  fireEvent.click(await screen.findByRole('option', { name }));
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <BudgetColumnResetPage />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/**
 * Holds the grid's word that it drew the next image while `change` runs and the page answers, then lets
 * it go: until then, the page keeps everything outside the grid as it was.
 */
async function drawnLate(change: () => void) {
  drawn.held = true;
  change();
  await waitFor(() => expect(drawn.waiting.length).toBeGreaterThan(0));
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
  expect(lastDrawing(journal.entries).grid?.props.loading).toBe(true);
  drawn.held = false;
  await act(async () => { drawn.waiting.splice(0).forEach((say) => say()); });
}

describe('BudgetColumnResetPage', () => {
  beforeEach(() => {
    columnsSetting.current = DEFAULT_BUDGET_COLUMNS;
    columnsSetting.failed = false;
    grid.real = false;
    journal.entries = [];
    post.mockReset();
    operation.mockReset();
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/capex-items/summary/aggregate') return { data: fakeAggregate(capexRows.current as any[], body) };
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate(unifiedRows as any[], body) };
      if (url === '/spend-items/summary/aggregate') return { data: fakeAggregate([], body) };
      return operation(url, body);
    });
    confirm.mockClear();
    capexRows.current = [serversRow];
    frozen.capex = false;
    offset.ids.clear();
    offset.extra = [];
    offset.fail = false;
  });

  it('offers the server export of the grid once a column is chosen', async () => {
    layout.tableExport = undefined;
    renderPage();
    expect(screen.queryByRole('button', { name: 'export' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await waitFor(() => expect(layout.tableExport).toMatchObject({
      url: '/budget-lines/budget-operations/clear-column/export',
      params: { scope: 'capex', year: new Date().getFullYear(), column: 'budget' },
    }));
  });

  it('clears the CAPEX column after confirmation and reports the lines cleared, not those without an amount', async () => {
    operation.mockResolvedValue({ data: { success: true, summary: { totalItems: 3, cleared: 1, skipped: 2, errors: 0 } } });
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await clickWhenEnabled('operations.columnReset.clearColumn');

    await waitFor(() => expect(operation).toHaveBeenCalledTimes(1));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'operations.columnReset.confirmMessage',
      confirmLabel: 'operations.columnReset.clearColumn',
      intent: 'danger',
    }));
    expect(operation.mock.calls[0][1]).toEqual({ scope: 'capex', year: new Date().getFullYear(), column: 'budget' });
    expect(operation.mock.calls[0][0]).toBe('/budget-lines/budget-operations/clear-column');
    // The result is written beside the pill.
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('operations.columnReset.clearDone:1'));
    const result = screen.getByRole('status');
    expect(result).toHaveAttribute('role', 'status');
    // Under the summary, beside the pill.
    expect(result.parentElement!.parentElement).toContainElement(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' }));
  });

  it('says no line held an amount when the clear cleared none, without counting the lines it passed over', async () => {
    // The 2027 case: lines of the year without a version, none with an amount; the server passes over every line of the type.
    capexRows.current = [{ id: 'c-2', description: 'Storage', versions: {} }];
    operation.mockResolvedValue({ data: { success: true, summary: { totalItems: 15, cleared: 0, skipped: 15, errors: 0 } } });
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.revision');
    await clickWhenEnabled('operations.columnReset.clearColumn');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('operations.columnReset.clearDoneNoAmount'));
    expect(screen.getByRole('status').textContent).not.toMatch(/skipped|15/);
  });

  it('gives the line name the free width of the full grid, the type and the amount keeping theirs', async () => {
    renderPage();
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-o-1');
    // In the page frame, the type and the amount keep the width their texts need; the name takes the rest.
    act(() => grid.props.onGridSizeChanged({ clientWidth: 880, clientHeight: 0 }));
    const defs = Object.fromEntries(grid.props.columnDefs.map((col: any) => [col.field, col]));
    // The type's title is one word, as on the list of budget lines: it leaves the room to the name.
    expect(defs.nature).toMatchObject({ headerName: 'budget.type', width: defs.nature.minWidth });
    expect(defs.currentValue).toMatchObject({ width: 88, minWidth: 88, initialSort: 'desc' });
    expect(defs.product_name).toMatchObject({ minWidth: 220, width: 880 - 2 - defs.nature.width - 88 });
    // The first sort is the amount column's own `initialSort`: a grid `initialState` would not follow the widths.
    expect(grid.props.initialState).toBeUndefined();
    expect(grid.props.autoSizeStrategy).toBeUndefined();
  });

  it('keeps its three columns in the page frame, in a positioned grid box', async () => {
    renderPage();
    await chooseColumn('ops:operations.budgetColumns.budget');
    const row = await screen.findByTestId('row-o-1');
    const frame = screen.getByRole('heading', { level: 1 }).parentElement!.parentElement!;
    expect(frame).toContainElement(row);
    // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the page and lengthen it.
    expect(getComputedStyle(screen.getByTestId('grid-box')).position).toBe('relative');
  });

  it('reads another operation running as a refusal beside the pill', async () => {
    operation.mockRejectedValue(Object.assign(new Error('Conflict'), {
      response: { status: 409, data: { code: 'operation_running', message: 'Another budget operation is running.' } },
    }));
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await clickWhenEnabled('operations.columnReset.clearColumn');
    // The result region is there from the start: wait for the refusal to be written in it.
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/operation_running|Another budget operation/));
  });

  it('shows every line at once, the summary beside the pill, a filter per effect and the totals at the foot', async () => {
    const year = `y${new Date().getFullYear()}`;
    capexRows.current = [100, 0, -900, 300].map((amount, i) => ({
      id: `c-${i}`, description: `Asset ${i}`, item_number: i + 1, line_number: 500100 + i,
      versions: { [year]: { totals: { budget: amount, revision: 0, follow_up: 0, landing: 0 } } },
    }));
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    // One sentence, announced, the pill on its right; no numbers, no five lines.
    const summary = await screen.findByText('operations.columnReset.clearWarning:3');
    expect(summary).toHaveAttribute('aria-live', 'polite');
    expect(summary.parentElement!.parentElement).toContainElement(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('operations.columnReset.itemsWithData')).toBeNull();
    // Every line in the grid, the largest amount first by its column's sort.
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['c-0', 'c-1', 'c-2', 'c-3']);
    expect(grid.props.columnDefs.find((col: any) => col.field === 'currentValue').initialSort).toBe('desc');
    // The total of the lines at the foot, in their currency.
    expect(grid.props.pinnedBottomRowData).toEqual([expect.objectContaining({ product_name: 'operations.footerTotal', currentValue: -500 })]);
    // A line without an amount reads in grey.
    const style = (data: any) => grid.props.getRowStyle({ data, node: {} });
    expect(style(grid.props.rowData[1])).toMatchObject({ color: expect.any(String) });
    expect(style(grid.props.rowData[0])).toBeUndefined();
    // The filters, by effect, with their counts: a click keeps those lines and their total.
    const all = screen.getByRole('button', { name: 'operations.effects.all 4' });
    expect(all).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.effects.none 1' }));
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['c-1']);
    expect(grid.props.pinnedBottomRowData[0].currentValue).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.effects.clear 3' }));
    expect(grid.props.rowData).toHaveLength(3);
    // An option change keeps the effect chosen, its lines being in the new image.
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.opex' }));
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await waitFor(() => expect(grid.props.loading).toBe(false));
    expect(screen.getByRole('button', { name: 'operations.columnReset.effects.clear 3' })).toHaveAttribute('aria-pressed', 'true');
    expect(grid.props.rowData).toHaveLength(3);
  });

  it('gives the line type tabs the height of a field, so their label lines up with the others', () => {
    renderPage();
    const tabs = screen.getByRole('tablist').closest('.MuiTabs-root') as HTMLElement;
    expect(getComputedStyle(tabs.parentElement!).height).toBe('32px');
  });

  it('offers nothing when the budget columns cannot be read', () => {
    columnsSetting.failed = true;
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('operations.columnReset.loadError');
    expect(screen.queryByRole('button', { name: 'operations.columnReset.clearColumn' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('does nothing when the confirmation is cancelled', async () => {
    confirm.mockResolvedValueOnce(false);
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await clickWhenEnabled('operations.columnReset.clearColumn');
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(operation).not.toHaveBeenCalled();
  });

  it('still clears a column without amounts, saying only its periods go', async () => {
    capexRows.current = [{ id: 'c-2', description: 'Storage', versions: {} }];
    operation.mockResolvedValue({ data: { success: true, summary: { totalItems: 1, cleared: 1, skipped: 0, errors: 0 } } });
    const { container } = renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.revision');
    const clear = await screen.findByRole('button', { name: 'operations.columnReset.clearColumn' });
    expect(clear).toBeEnabled();
    fireEvent.click(clear);

    await waitFor(() => expect(operation).toHaveBeenCalledTimes(1));
    const { message } = confirm.mock.calls[0][0];
    const { getByText } = render(<>{message}</>, { container: container.appendChild(document.createElement('div')) });
    expect(getByText('operations.columnReset.confirmPeriodsOnly')).toBeInTheDocument();
  });

  it('preselects no column: Clear stays off until a column is chosen', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    expect(screen.getByText('operations.columnReset.chooseColumn')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
    // The summary says what to choose; the lines are there, without an amount column yet.
    expect(screen.getByText('operations.columnReset.chooseColumnFirst')).toBeInTheDocument();
    await screen.findByTestId('row-c-1');
    expect(grid.props.columnDefs.map((col: any) => col.field)).toEqual(['product_name']);
    await chooseColumn('ops:operations.budgetColumns.landing');
    await waitFor(() => expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeEnabled());
    expect(screen.queryByText('operations.columnReset.chooseColumnFirst')).not.toBeInTheDocument();
    // No amount in the column: one sentence; one effect, so no filter.
    expect(screen.getByText('operations.columnReset.noDataInfo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /operations\.effects\.all/ })).toBeNull();
  });

  it('draws the lines of a chosen column in the real grid sorted by amount from their first drawing, and after another year', async () => {
    grid.real = true;
    const Y = new Date().getFullYear();
    const totals = (budget: number) => ({ totals: { budget, revision: 0, follow_up: 0, landing: 0 } });
    const line = (id: string, name: string, budget: number, next: number) => ({ id, nature: 'opex', item_number: Number(id.slice(2)), product_name: name, versions: { [`y${Y}`]: totals(budget), [`y${Y + 1}`]: totals(next) } });
    // The server answers in its own order: the smallest amount first this year, the largest next year.
    const lines = [line('o-1', 'Small', 100, 1000), line('o-2', 'Large', 900, 50), line('o-3', 'Medium', 500, 300)];
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate(lines as any[], body) };
      return operation(url, body);
    });
    const { container } = renderPage();
    // What each drawing shows once the amount column is there: the amounts, top to bottom.
    const drawn = () => {
      if (!container.querySelector('.ag-header-cell[col-id="currentValue"]')) return null;
      return [...container.querySelectorAll('.ag-row')]
        .map((row) => ({ index: Number(row.getAttribute('row-index')), cell: row.querySelector('[col-id="currentValue"]') }))
        .filter((row): row is { index: number; cell: Element } => !!row.cell && !Number.isNaN(row.index))
        .sort((a, b) => a.index - b.index)
        .map((row) => Number((row.cell.textContent ?? '').replace(/[^\d.-]/g, '')));
    };
    const drawings: number[][] = [];
    const observer = new MutationObserver(() => {
      const amounts = drawn();
      if (amounts && amounts.length > 0) drawings.push(amounts);
    });
    observer.observe(container, { subtree: true, childList: true, attributes: true, characterData: true });
    await waitFor(() => expect(container.querySelectorAll('.ag-row').length).toBeGreaterThan(0));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await waitFor(() => expect(drawn()).toEqual([900, 500, 100]));
    // Other lines arrive under the same column: they take its sort as they are drawn.
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: String(Y + 1) }));
    await waitFor(() => expect(drawn()).toEqual([1000, 300, 50]));
    observer.disconnect();
    expect(drawings.length).toBeGreaterThan(0);
    for (const amounts of drawings) expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  });

  it('lets the keyboard go through every title of the real grid with Tab and Shift+Tab', async () => {
    grid.real = true;
    const { container } = renderPage();
    await chooseColumn('ops:operations.budgetColumns.budget');
    await waitFor(() => expect(container.querySelectorAll('.ag-header-cell[col-id="currentValue"]')).toHaveLength(1));
    const walk = walkGridHeader(container);
    expect(walk.errors).toEqual([]);
    expect(walk.reached).toBeGreaterThanOrEqual(3);
  });

  it('offers the shown columns only, Forecast when it is shown, and clears it', async () => {
    const listed = async () => {
      fireEvent.mouseDown(screen.getAllByRole('combobox')[1]);
      return (await screen.findAllByRole('option')).map((o) => o.textContent);
    };
    const { unmount } = renderPage();
    expect(await listed()).not.toContain('ops:operations.budgetColumns.forecast');
    unmount();

    columnsSetting.current = { ...DEFAULT_BUDGET_COLUMNS, enabled: { ...DEFAULT_BUDGET_COLUMNS.enabled, forecast: true, committed: false } };
    operation.mockResolvedValue({ data: { success: true, summary: { totalItems: 1, cleared: 1, skipped: 0, errors: 0 } } });
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    expect(await listed()).toEqual([
      'ops:operations.budgetColumns.budget', 'ops:operations.budgetColumns.forecast',
      'ops:operations.budgetColumns.followUp', 'ops:operations.budgetColumns.landing',
    ]);
    fireEvent.click(await screen.findByRole('option', { name: 'ops:operations.budgetColumns.forecast' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' }));
    await waitFor(() => expect(operation).toHaveBeenCalledTimes(1));
    expect(operation.mock.calls[0][1]).toMatchObject({ column: 'forecast' });
  });
  it('shows every line again when the chosen effect has no line left after the clear', async () => {
    const year = `y${new Date().getFullYear()}`;
    const totals = (budget: number) => ({ [year]: { totals: { budget, revision: 0, follow_up: 0, landing: 0 } } });
    capexRows.current = [100, 0, 300].map((amount, i) => ({ id: `c-${i}`, description: `Asset ${i}`, item_number: i + 1, line_number: 500100 + i, versions: totals(amount) }));
    operation.mockImplementation(async () => {
      // The column is cleared: the lines read again hold no amount.
      capexRows.current = capexRows.current.map((row: any) => ({ ...row, versions: totals(0) }));
      return { data: { success: true, summary: { totalItems: 3, cleared: 2, skipped: 1, errors: 0 } } };
    });
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await clickWhenEnabled('operations.columnReset.effects.clear 2');
    expect(grid.props.rowData).toHaveLength(2);
    const before = post.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('operations.columnReset.clearDone:2'));
    // The lines are read again after the clear.
    await waitFor(() => expect(post.mock.calls.length).toBeGreaterThanOrEqual(before + 2));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
    expect(grid.props.rowData.length).toBeGreaterThan(0);
  });

  it('keeps the lines under Calculating while another year is read, with their title, and holds Clear meanwhile', async () => {
    const year = new Date().getFullYear();
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-1');
    expect(amountHeader()).toBe(`operations.columnReset.currentHeader ${year}`);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    post.mockImplementation(async (url: string, body: any) => {
      await gate;
      return { data: fakeAggregate(capexRows.current as any[], body) };
    });
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: String(new Date().getFullYear() + 1) }));
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['c-1']);
    expect(grid.props.loading).toBe(true);
    // The title names the year of the lines shown, and changes with them.
    expect(amountHeader()).toBe(`operations.columnReset.currentHeader ${year}`);
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
    // The former lines answer other options: no export of them.
    expect(layout.tableExport.disabled).toBe(true);
    await act(async () => { release(); });
    await waitFor(() => expect(grid.props.loading).toBe(false));
    expect(layout.tableExport.disabled).toBe(false);
    expect(amountHeader()).toBe(`operations.columnReset.currentHeader ${year + 1}`);
  });


  it('keeps its filters in place, inactive, while another year is read', async () => {
    const year = `y${new Date().getFullYear()}`;
    capexRows.current = [100, 0, 300].map((amount, i) => ({
      id: `c-${i}`, description: `Asset ${i}`, item_number: i + 1, line_number: 500100 + i,
      versions: { [year]: { totals: { budget: amount, revision: 0, follow_up: 0, landing: 0 } } },
    }));
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    expect(await screen.findByRole('button', { name: 'operations.effects.all 3' })).toBeEnabled();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
    post.mockImplementation(async (url: string, body: any) => { await gate; return read(url, body); });
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: String(new Date().getFullYear() + 1) }));
    expectWaitWord();
    expect(screen.getByRole('button', { name: 'operations.effects.all 3' })).toBeDisabled();
    await act(async () => { release(); });
    await waitFor(() => expect(grid.props.loading).toBe(false));
  });

  it('keeps what it cleared readable in the grid until an option changes, and holds Clear meanwhile', async () => {
    const year = `y${new Date().getFullYear()}`;
    const totals = (budget: number) => ({ [year]: { totals: { budget, revision: 0, follow_up: 0, landing: 0 } } });
    capexRows.current = [100, 0, 300].map((amount, i) => ({ id: `c-${i}`, description: `Asset ${i}`, item_number: i + 1, line_number: 500100 + i, versions: totals(amount) }));
    operation.mockImplementation(async () => {
      capexRows.current = capexRows.current.map((row: any) => ({ ...row, versions: totals(0) }));
      return { data: { success: true, summary: { totalItems: 3, cleared: 2, skipped: 1, errors: 0 } } };
    });
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-2');
    const before = post.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('operations.columnReset.clearDone:2'));
    await waitFor(() => expect(post.mock.calls.length).toBeGreaterThanOrEqual(before + 2));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
    // The amounts the clear removed, under a header that says so; the effect says it is done.
    const amounts = () => Object.fromEntries(grid.props.rowData.map((row: any) => [row.id, row.currentValue]));
    expect(amounts()).toEqual({ 'c-0': 100, 'c-1': 0, 'c-2': 300 });
    expect(amountHeader()).toMatch(/^operations\.columnReset\.clearedHeader /);
    expect(screen.getByRole('button', { name: 'operations.columnReset.effects.clearDone 2' })).toBeInTheDocument();
    expect(screen.queryByText(/operations\.columnReset\.clearWarning/)).toBeNull();
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
    // The grid shows what the clear removed, not the lines read now: no export of it.
    expect(layout.tableExport.disabled).toBe(true);
    // Another year: the lines as they are read for it.
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: String(new Date().getFullYear() + 1) }));
    await waitFor(() => expect(amounts()).toEqual({ 'c-0': 0, 'c-1': 0, 'c-2': 0 }));
    expect(amountHeader()).toMatch(/^operations\.columnReset\.currentHeader /);
  });

  it('reads the lines again when the options come back to those of the clear, without what it cleared', async () => {
    const year = new Date().getFullYear();
    const totals = (budget: number) => ({ [`y${year}`]: { totals: { budget, revision: 0, follow_up: 0, landing: 0 } } });
    capexRows.current = [100, 300].map((amount, i) => ({ id: `c-${i}`, description: `Asset ${i}`, item_number: i + 1, line_number: 500100 + i, versions: totals(amount) }));
    operation.mockImplementation(async () => {
      capexRows.current = capexRows.current.map((row: any) => ({ ...row, versions: totals(0) }));
      return { data: { success: true, summary: { totalItems: 2, cleared: 2, skipped: 0, errors: 0 } } };
    });
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-1');
    await clickWhenEnabled('operations.columnReset.clearColumn');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('operations.columnReset.clearDone:2'));
    const pick = async (name: string) => {
      fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
      fireEvent.click(await screen.findByRole('option', { name }));
    };
    // Another year, then back to the year of the clear.
    await pick(String(year + 1));
    await waitFor(() => expect(amountHeader()).toBe(`operations.columnReset.currentHeader ${year + 1}`));
    await pick(String(year));
    // The lines as they are read now: the column is empty, nothing to clear, no result of the former clear.
    const amounts = () => Object.fromEntries(grid.props.rowData.map((row: any) => [row.id, row.currentValue]));
    await waitFor(() => expect(amounts()).toEqual({ 'c-0': 0, 'c-1': 0 }));
    await waitFor(() => expect(grid.props.loading).toBe(false));
    expect(amountHeader()).toBe(`operations.columnReset.currentHeader ${year}`);
    expect(screen.queryByText('operations.columnReset.clearDone:2')).toBeNull();
    expect(screen.queryByRole('button', { name: /operations\.columnReset\.effects\.clearDone/ })).toBeNull();
    expect(screen.getByText('operations.columnReset.noDataInfo')).toBeInTheDocument();
    expect(layout.tableExport.disabled).toBe(false);
    // A column without amounts can still be cleared of its spread periods.
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeEnabled();
  });


  it('says a frozen column in the banner alone: no summary, Clear off', async () => {
    frozen.capex = true;
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-1');
    expect(screen.getByText('operations.columnReset.columnFrozenError')).toBeInTheDocument();
    expect(screen.queryByText(/operations\.columnReset\.clearWarning/)).toBeNull();
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
  });


  it('counts as to clear a line whose months add up to zero, as the server judges it', async () => {
    const year = `y${new Date().getFullYear()}`;
    const totals = (budget: number) => ({ [year]: { totals: { budget, revision: 0, follow_up: 0, landing: 0 } } });
    capexRows.current = [100, 0, 0].map((amount, i) => ({ id: `c-${i}`, description: `Asset ${i}`, item_number: i + 1, line_number: 500100 + i, versions: totals(amount) }));
    // Asset 1 holds +100 and -100 in two months: a total of 0, amounts the clear removes.
    offset.ids.add('c-1');
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    expect(await screen.findByText('operations.columnReset.clearWarning:2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.effects.clear 2' }));
    expect(grid.props.rowData.map((row: any) => row.id).sort()).toEqual(['c-0', 'c-1']);
    fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.effects.none 1' }));
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['c-2']);
    // Its zero reads as an amount the clear removes, in weight, beside the other ones.
    const amount = grid.props.columnDefs.find((col: any) => col.field === 'currentValue');
    const row = (id: string) => ({ id, currentValue: 0, hasAmounts: id === 'c-1' });
    expect(amount.cellStyle({ data: row('c-1'), value: 0 })).toMatchObject({ fontWeight: 500 });
    expect(amount.cellStyle({ data: row('c-2'), value: 0 })).toMatchObject({ fontWeight: 400 });
  });


  it('empties the grid and holds Clear when the lines of another year cannot be read, and reads them again', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-1');
    const next = String(new Date().getFullYear() + 1);
    const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/capex-items/summary/aggregate' && JSON.stringify(body).includes(next)) throw new Error('Network Error');
      return read(url, body);
    });
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: next }));
    expect(await screen.findByText('operations.linesLoadFailed')).toBeInTheDocument();
    expect(grid.props.rowData).toEqual([]);
    expect(grid.props.loading).toBe(false);
    expect(screen.queryByText(/operations\.columnReset\.clearWarning/)).toBeNull();
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
    expect(layout.tableExport.disabled).toBe(true);
    post.mockImplementation(read);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.retry' }));
    await screen.findByTestId('row-c-1');
    expect(screen.queryByText('operations.linesLoadFailed')).toBeNull();
  });

  it('empties the grid and holds Clear when the preview of the clear fails', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-1');
    offset.fail = true;
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: String(new Date().getFullYear() + 1) }));
    expect(await screen.findByText('operations.columnReset.previewFailed')).toBeInTheDocument();
    expect(grid.props.rowData).toEqual([]);
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
    expect(layout.tableExport.disabled).toBe(true);
  });

  it('offers a tooltip on the zero of a line whose months add up to zero, and on it only', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-1');
    const amount = grid.props.columnDefs.find((col: any) => col.field === 'currentValue');
    expect(amount.cellRenderer).toBeDefined();
    const tip = (data: any) => amount.tooltipValueGetter({ data, value: data.currentValue });
    expect(tip({ id: 'a', currentValue: 0, hasAmounts: true })).toBe('operations.columnReset.offsetTooltip');
    expect(tip({ id: 'b', currentValue: 100, hasAmounts: true })).toBeUndefined();
    expect(tip({ id: 'c', currentValue: 0, hasAmounts: false })).toBeUndefined();
  });


  it('holds Clear while the lines of another year wait for the network', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await waitFor(() => expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeEnabled());
    onlineManager.setOnline(false);
    try {
      fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
      fireEvent.click(await screen.findByRole('option', { name: String(new Date().getFullYear() + 1) }));
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
      expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
      expect(grid.props.loading).toBe(true);
      expectWaitWord();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('says it reads again after Retry, without the failure, with Clear held', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    await screen.findByTestId('row-c-1');
    const next = String(new Date().getFullYear() + 1);
    const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/capex-items/summary/aggregate' && JSON.stringify(body).includes(next)) throw new Error('Network Error');
      return read(url, body);
    });
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: next }));
    await screen.findByText('operations.linesLoadFailed');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    post.mockImplementation(async (url: string, body: any) => { await gate; return read(url, body); });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.retry' }));
    await waitFor(() => expect(screen.queryByText('operations.linesLoadFailed')).toBeNull());
    expectWaitWord();
    expect(screen.queryByRole('button', { name: 'common:buttons.retry' })).toBeNull();
    expect(grid.props.loading).toBe(true);
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
    await act(async () => { release(); });
    await screen.findByTestId('row-c-1');
  });

});


describe('BudgetColumnResetPage on all lines', () => {
  beforeEach(() => {
    columnsSetting.current = DEFAULT_BUDGET_COLUMNS;
    post.mockReset();
    operation.mockReset();
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate(unifiedRows as any[], body) };
      if (url === '/capex-items/summary/aggregate') return { data: fakeAggregate([serversRow] as any[], body) };
      if (url === '/spend-items/summary/aggregate') return { data: fakeAggregate([], body) };
      return operation(url, body);
    });
    confirm.mockClear();
    frozen.capex = false;
    offset.extra = [];
    offset.fail = false;
  });

  it('opens on All, offers All, OPEX and CAPEX, and clears all lines in one request', async () => {
    operation.mockResolvedValue({ data: { success: true, scope: 'all', summary: { totalItems: 2, cleared: 2, skipped: 0, errors: 0 } } });
    renderPage();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['operations.scope.all', 'operations.scope.opex', 'operations.scope.capex']);
    expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
    await chooseColumn('ops:operations.budgetColumns.budget');
    await clickWhenEnabled('operations.columnReset.clearColumn');
    await waitFor(() => expect(operation).toHaveBeenCalledTimes(1));
    expect(operation.mock.calls[0]).toEqual(['/budget-lines/budget-operations/clear-column', { scope: 'all', year: new Date().getFullYear(), column: 'budget' }]);
  });

  it('totals the column per currency, at the foot of the grid and in the confirmation, never adding two currencies', async () => {
    const year = `y${new Date().getFullYear()}`;
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') {
        return { data: fakeAggregate([
          { ...unifiedRows[0], currency: 'EUR', versions: { [year]: { totals: { budget: 1204.8, revision: 0, follow_up: 0, landing: 0 } } } },
          { ...unifiedRows[1], currency: 'USD', versions: { [year]: { totals: { budget: 9000, revision: 0, follow_up: 0, landing: 0 } } } },
        ] as any[], body) };
      }
      return operation(url, body);
    });
    operation.mockResolvedValue({ data: { success: true, scope: 'all', summary: { totalItems: 2, cleared: 2, skipped: 0, errors: 0 } } });
    renderPage();
    await chooseColumn('ops:operations.budgetColumns.budget');
    // One total per currency at the grid's foot.
    await waitFor(() => expect(grid.props.pinnedBottomRowData).toEqual([
      expect.objectContaining({ id: 'total-EUR', currentValue: 1204.8 }),
      expect.objectContaining({ id: 'total-USD', currentValue: 9000 }),
    ]));
    await clickWhenEnabled('operations.columnReset.clearColumn');
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    const shown = render(<>{confirm.mock.calls[0][0].message}</>);
    expect(shown.getByText('operations.columnReset.confirmAffected:2 1 204.80 EUR and 9 000 USD')).toBeInTheDocument();
  });

  it('links each line to its BL page in a new tab and shows its type, in the full grid', async () => {
    renderPage();
    await chooseColumn('ops:operations.budgetColumns.budget');
    const licences = await screen.findByRole('link', { name: 'Licences' });
    expect(licences).toHaveAttribute('href', '/ops/budget/BL-12');
    expect(licences).toHaveAttribute('target', '_blank');
    expect(within(screen.getByTestId('row-c-1')).getByText('operations.scope.capex')).toBeInTheDocument();
  });

  it('links a CAPEX line by its own number on the CAPEX tab, never its CPX number', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await chooseColumn('ops:operations.budgetColumns.budget');
    expect(await screen.findByRole('link', { name: 'Servers' })).toHaveAttribute('href', '/ops/budget/BL-500003');
    expect(screen.queryByText('operations.scope.capex', { selector: '[data-col="nature"]' })).toBeNull();
  });

  it('names the frozen type in All and keeps Clear off', async () => {
    frozen.capex = true;
    renderPage();
    await chooseColumn('ops:operations.budgetColumns.budget');
    expect(await screen.findByText('operations.columnReset.columnFrozenNatureError')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeDisabled();
  });

  it('totals every line to clear in its own currency, a line ended before the year included, at the foot and in the confirmation', async () => {
    const year = `y${new Date().getFullYear()}`;
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') {
        return { data: fakeAggregate([{ ...unifiedRows[1], currency: 'EUR', versions: { [year]: { totals: { budget: 5000, revision: 0, follow_up: 0, landing: 0 } } } }] as any[], body) };
      }
      return operation(url, body);
    });
    // A line ended before the year, in USD: the grid's lines do not hold it, the clear empties it.
    offset.extra = [{ itemId: 'x-1', itemNumber: 9, itemName: 'Ended', nature: 'opex', currency: 'USD', columnValue: 570, columnHasAmounts: true }];
    renderPage();
    await chooseColumn('ops:operations.budgetColumns.budget');
    await waitFor(() => expect(grid.props.rowData.map((row: any) => row.id).sort()).toEqual(['c-1', 'x-1']));
    expect(grid.props.pinnedBottomRowData).toEqual([
      expect.objectContaining({ id: 'total-EUR', currentValue: 5000 }),
      expect.objectContaining({ id: 'total-USD', currentValue: 570 }),
    ]);
    await clickWhenEnabled('operations.columnReset.clearColumn');
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    const shown = render(<>{confirm.mock.calls[0][0].message}</>);
    expect(shown.getByText(/^operations\.columnReset\.confirmAffected:2 /).textContent).toMatch(/EUR.*570\sUSD/);
  });


  /**
   * The page waits from the first drawing after a change: filters in place and inactive with their counts,
   * the grid under its wait with its columns at least as wide, Clear and the export off. One line per option
   * and way the lines come.
   */
  // The grid itself says when it drew an image (AG Grid's events): no wait is left without an end.
  describe('on the real grid, the wait ends', () => {
    beforeEach(() => {
      grid.real = true;
      drawn.real = true;
    });
    const settled = async () => {
      await waitFor(() => expect(grid.props.loading).toBe(false), { timeout: 3000 });
      expect(screen.queryByText('operations.calculating')).toBeNull();
    };
    const pickYear = async (year: number) => {
      fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
      fireEvent.click(await screen.findByRole('option', { name: String(year) }));
    };
    const Y = new Date().getFullYear();

    it('at the first opening, then once a column is chosen', async () => {
      renderPage();
      await settled();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await waitFor(() => expect(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' })).toBeEnabled(), { timeout: 3000 });
      await settled();
    });

    it('with no line to show', async () => {
      post.mockImplementation(async (url: string, body: any) => (url.endsWith('/summary/aggregate') ? { data: fakeAggregate([], body) } : operation(url, body)));
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await settled();
      expect(grid.props.rowData).toEqual([]);
    });

    it('after a failed preview', async () => {
      offset.fail = true;
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await screen.findByText('operations.columnReset.previewFailed');
      await settled();
    });

    it('back to the lines of a year already read', async () => {
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await settled();
      await pickYear(Y + 1);
      await settled();
      await pickYear(Y);
      await settled();
    });

    it('when the page goes during a wait', async () => {
      const view = renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await settled();
      await pickYear(Y + 1);
      view.unmount();
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    });
  });

  describe('waits from the first drawing after a change', () => {
    const Y = new Date().getFullYear();
        const answered = () => waitFor(() => {
      const last = lastDrawing(journal.entries);
      expect(last.grid?.props.loading).toBe(false);
      expect(last.filters).toMatchObject({ disabled: false });
      expect(last.filters!.effects.length).toBeGreaterThanOrEqual(2);
    });
    type Change = () => Promise<() => void>;
    const select = (index: number, name: string): Change => async () => {
      fireEvent.mouseDown(screen.getAllByRole('combobox')[index]);
      const option = await screen.findByRole('option', { name });
      return () => fireEvent.click(option);
    };
    const tab = (name: string): Change => async () => () => fireEvent.click(screen.getByRole('tab', { name }));
    const OPTIONS: Record<string, { to: Change; back: Change }> = {
      'line type': { to: tab('operations.scope.opex'), back: tab('operations.scope.all') },
      year: { to: select(0, String(Y + 1)), back: select(0, String(Y)) },
      column: { to: select(1, 'ops:operations.budgetColumns.landing'), back: select(1, 'ops:operations.budgetColumns.budget') },
    };
    // Back to options read before, the lines and the clear's preview both come from the cache: their image
    // may show from the first drawing. Every other case waits one drawing at least.
    const FROM_CACHE = ['line type, lines from the cache', 'year, lines from the cache', 'column, lines from the cache'];
    const CASES = Object.entries(OPTIONS).flatMap(([option, { to, back }]) => [
      { option, lines: 'read again', steps: [to] },
      { option, lines: 'from the cache', steps: [to, back] },
    ]).map((entry) => ({ ...entry, fromCache: FROM_CACHE.includes(`${entry.option}, lines ${entry.lines}`) }));

    beforeEach(() => {
      // Two lines, one with amounts in each year and column, one without: two effects everywhere.
      const totals = (amount: number) => ({ totals: { budget: amount, revision: 0, follow_up: 0, landing: amount } });
      const lines = [
        { id: 'o-1', nature: 'opex', item_number: 1, product_name: 'Licences', versions: { [`y${Y}`]: totals(800), [`y${Y + 1}`]: totals(900) } },
        { id: 'o-2', nature: 'opex', item_number: 2, product_name: 'Support', versions: { [`y${Y}`]: totals(0), [`y${Y + 1}`]: totals(0) } },
      ];
      post.mockImplementation(async (url: string, body: any) => (url.endsWith('/summary/aggregate')
        ? { data: fakeAggregate(lines as any[], body) }
        : operation(url, body)));
    });

    // Each case again with the grid slow to draw the answer: nothing outside it moves before it has.
    it.each(CASES.flatMap((entry) => [{ ...entry, late: '' }, { ...entry, late: '(drawn late)' }]))('$option, lines $lines $late', async ({ steps, fromCache, late }) => {
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await answered();
      for (const step of steps.slice(0, -1)) {
        (await step())();
        await answered();
      }
      const change = await steps[steps.length - 1]();
      const before = lastDrawing(journal.entries);
      const start = journal.entries.length;
      if (late) await drawnLate(change);
      else change();
      await answered();
      expectStillWhileWaiting(journal.entries, start, before, { fromCache, drawnLate: !!late });
    });

    // A failure lets go of every image held: the next wait shows an empty grid, then the new image.
    it('after the lines failed, then another option', async () => {
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await answered();
      const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
      let failing = true;
      post.mockImplementation(async (url: string, body: any) => {
        if (failing && url.endsWith('/summary/aggregate') && JSON.stringify(body).includes(String(Y + 1))) throw new Error('Network Error');
        return read(url, body);
      });
      (await OPTIONS.year.to())();
      await screen.findByText('operations.linesLoadFailed');
      failing = false;
      const change = await OPTIONS.column.to();
      const start = journal.entries.length;
      change();
      await answered();
      expectEmptyWhileWaiting(journal.entries, start);
    });

    it.each(['year', 'line type'])('after a failed preview, then %s', async (next) => {
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await answered();
      offset.fail = true;
      (await OPTIONS.column.to())();
      await screen.findByText('operations.columnReset.previewFailed');
      offset.fail = false;
      const change = await OPTIONS[next].to();
      const start = journal.entries.length;
      change();
      await answered();
      expectEmptyWhileWaiting(journal.entries, start);
    });

    // What the clear removed stays whole under the wait; its result goes with the change.
    it.each(['year', 'line type'])('after a clear done, then %s', async (next) => {
      operation.mockImplementation(async () => ({ data: { success: true, summary: { totalItems: 2, cleared: 1, skipped: 1, errors: 0 } } }));
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await answered();
      fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.clearColumn' }));
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe('operations.columnReset.clearDone:1'));
      await waitFor(() => expect(lastDrawing(journal.entries).panel?.disabled).toBe(true));
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
      const change = await OPTIONS[next].to();
      const before = lastDrawing(journal.entries);
      expect(before.grid!.props.columnDefs.find((col: any) => col.field === 'currentValue').headerName).toMatch(/clearedHeader/);
      const start = journal.entries.length;
      change();
      expect(screen.getByRole('status').textContent).toBe('');
      await answered();
      expectStillWhileWaiting(journal.entries, start, before);
    });

    // The effect chosen stays chosen under the wait and at the answer while it has lines there; else every
    // line shows again.
    it.each([
      { issue: 'kept, the new year has its lines', amount: 0, lines: 1, kept: true },
      { issue: 'every line again, the new year has none of its lines', amount: 50, lines: 2, kept: false },
    ])('keeps the effect chosen across a year change: $issue', async ({ amount, lines, kept }) => {
      const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
      post.mockImplementation(async (url: string, body: any) => {
        const data = (await read(url, body)).data;
        if (!url.endsWith('/summary/aggregate') || !JSON.stringify(body).includes(String(Y + 1))) return { data };
        const totals = (value: number) => ({ totals: { budget: value, revision: 0, follow_up: 0, landing: value } });
        const rows = [
          { id: 'o-1', nature: 'opex', item_number: 1, product_name: 'Licences', versions: { [`y${Y + 1}`]: totals(900) } },
          { id: 'o-2', nature: 'opex', item_number: 2, product_name: 'Support', versions: { [`y${Y + 1}`]: totals(amount) } },
        ];
        return { data: fakeAggregate(rows as any[], body) };
      });
      renderPage();
      await chooseColumn('ops:operations.budgetColumns.budget');
      await answered();
      fireEvent.click(screen.getByRole('button', { name: 'operations.columnReset.effects.none 1' }));
      expect(grid.props.rowData).toHaveLength(1);
      const change = await OPTIONS.year.to();
      change();
      // Under the wait: still chosen, inactive, its lines kept.
      expect(grid.props.loading).toBe(true);
      expect(screen.getByRole('button', { name: 'operations.columnReset.effects.none 1' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: 'operations.columnReset.effects.none 1' })).toBeDisabled();
      expect(grid.props.rowData).toHaveLength(1);
      await waitFor(() => expect(grid.props.loading).toBe(false));
      expect(grid.props.rowData).toHaveLength(lines);
      if (kept) expect(screen.getByRole('button', { name: 'operations.columnReset.effects.none 1' })).toHaveAttribute('aria-pressed', 'true');
      else expect(screen.queryByRole('button', { name: /^operations\.columnReset\.effects\.none/ })).toBeNull();
    });
  });
});
