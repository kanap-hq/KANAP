import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  // Messages with options come back as `key {options}` so the page's choices can be read.
  const t = (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key);
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const localeState = vi.hoisted(() => ({ value: 'en' }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => localeState.value }));
// The grid draws its header and every cell as the page defines them (value getters, formatters,
// renderers); its sizing and sorting options are kept for the test that reads them.
const grid = vi.hoisted(() => ({ props: undefined as any }));
vi.mock('ag-grid-react', () => ({
  AgGridReact: (props: { rowData: any[]; columnDefs: any[] }) => {
    grid.props = props;
    const { rowData } = props;
    // The leaf columns, their groups opened.
    const columnDefs = props.columnDefs.flatMap((col) => col.children ?? [col]);
    return (
      <table data-testid="grid">
        <thead><tr>{columnDefs.map((col, i) => <th key={i}>{col.headerName}</th>)}</tr></thead>
        <tbody>
          {rowData.map((row) => (
            <tr key={row.id} data-testid={`row-${row.id}`}>
              {columnDefs.map((col, i) => {
                const value = col.valueGetter ? col.valueGetter({ data: row }) : row[col.field];
                const shown = col.valueFormatter ? col.valueFormatter({ value, data: row }) : value;
                const Renderer = col.cellRenderer;
                return (
                  <td key={i} data-col={col.colId ?? col.field}>
                    {Renderer ? <Renderer value={value} data={row} colDef={col} /> : String(shown ?? '')}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    );
  },
}));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../components/AgGridBox', () => ({ default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> }));
// The texts here are translation keys: measured, they take no room, and each column keeps the smallest
// width of its kind (`operationGridSizes.test.ts` measures real texts).
vi.mock('../../components/settings/operationGridSizes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/settings/operationGridSizes')>()),
  createOperationTextMetrics: () => ({ measure: () => 0, sortIcon: 0 }),
}));
// The server export the page offers, as the export button receives it.
const exportButton = vi.hoisted(() => ({ props: undefined as any }));
vi.mock('../../components/reports/ReportExportButton', () => ({
  default: (props: unknown) => {
    exportButton.props = props;
    return <button type="button">export</button>;
  },
}));
vi.mock('../../components/reports/ReportLayout', () => ({
  ReportFilter: ({ label, children }: { label: string; children: React.ReactNode }) => <div><span>{label}</span>{children}</div>,
  reportFilterMenuProps: {},
  reportFilterSelectSx: {},
}));
// The page asks its questions through the operation panel's confirmation, and never opens a message dialog.
const alert = vi.fn(async (_message: unknown) => undefined);
const confirm = vi.fn(async (_options: { title?: string; message: React.ReactNode; intent?: string; confirmLabel?: string; cancelLabel?: string }) => true);
vi.mock('../../components/design', () => ({ useKanapDialogs: () => ({ alert, confirm }) }));
// The hooks that read the settings: answered here, or by the real hooks through the API (`hooks.real`).
const hooks = vi.hoisted(() => ({ real: false }));
const frozen = vi.hoisted(() => ({ capex: false, failed: false }));
const freezeSummary = (capex: boolean) => {
  const slot = (value: boolean) => ({ frozen: value });
  const scope = (value: boolean) => ({ budget: slot(value), revision: slot(false), forecast: slot(false), actual: slot(false), landing: slot(false) });
  return { summary: { scopes: { opex: scope(false), capex: scope(capex) } } };
};
vi.mock('../../hooks/useFreezeState', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../hooks/useFreezeState')>();
  return {
    useFreezeState: (year: number) => {
      if (hooks.real) return mod.useFreezeState(year);
      if (frozen.failed) return { data: undefined, isLoading: false, isError: true };
      return { data: freezeSummary(frozen.capex), isLoading: false, isError: false };
    },
  };
});
const columnsState = vi.hoisted(() => ({ failed: false }));
vi.mock('../../hooks/useBudgetColumns', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../hooks/useBudgetColumns')>();
  const { DEFAULT_BUDGET_COLUMNS } = await import('../../services/budgetColumns');
  const t = ((key: string) => key) as never;
  const value = mod.resolveBudgetColumns(DEFAULT_BUDGET_COLUMNS as never, t);
  const failed = mod.resolveBudgetColumns(DEFAULT_BUDGET_COLUMNS as never, t, true, new Error('network down'));
  return { ...mod, useBudgetColumns: () => (hooks.real ? mod.useBudgetColumns() : columnsState.failed ? failed : value) };
});

import api from '../../api';
import { DEFAULT_BUDGET_COLUMNS } from '../../services/budgetColumns';
import { fakeAggregate } from '../../test/fakeBudgetAggregate';
import CopyBudgetPage from './CopyBudgetPage';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
const Y = new Date().getFullYear();
const COPY_URL = '/budget-lines/budget-operations/copy';
const RULE = { fiscal_year: Y, mode: 'auto', method: 'headcount', source: 'standard', standard_mode: 'auto', standard_method: 'headcount' };

const slot = (year: number, budget: number) => ({ year, totals: { budget, revision: 0, forecast: 0, follow_up: 0, landing: 0 } });
/** The lines the server holds: the unified list reads both natures and the line's own number (`item_number`). */
const opexLine = { id: 'o-1', nature: 'opex', item_number: 1, line_number: 1, product_name: 'Licences', versions: { [`y${Y}`]: slot(Y, 1200) } };
const capexLine = {
  id: 'c-1', nature: 'capex', item_number: 500001, line_number: 500001, product_name: 'Servers',
  versions: { [`y${Y}`]: slot(Y, 9000), [`y${Y + 1}`]: slot(Y + 1, 300) },
};
/** The same line through the CAPEX routes: its title is `description`, its `item_number` the CPX number. */
const capexAliasLine = { ...capexLine, item_number: 7, description: 'Servers', product_name: undefined };

/** A preview of both parts: Licences copied (its automatic allocation replaced), Servers kept on both sides. */
const preview = (dryRun = true) => ({
  success: true,
  dryRun,
  scope: 'all',
  summary: {
    lines: 2,
    amounts: { totalItems: 2, processed: 1, skipped: 1, errors: 0 },
    allocations: { totalItems: 2, processed: 1, skipped: 1, errors: 0 },
  },
  results: [
    {
      itemId: 'o-1', itemNumber: 1, reference: 'BL-1', nature: 'opex', itemName: 'Licences',
      amounts: { sourceValue: 1200, currentDestinationValue: 0, newValue: 1200, skipped: false, skip: null, prorated: true, fromLines: false, calendarIssues: [] },
      allocations: {
        sourceMethod: 'headcount', sourceMethodLabel: 'Headcount', destinationMethod: 'it_users', destinationMethodLabel: 'IT users',
        resultMethod: 'headcount', resultMethodLabel: 'Headcount', sourceAllocationsCount: 2, destinationAllocationsCount: 0, action: 'copy',
      },
    },
    {
      itemId: 'c-1', itemNumber: 500001, reference: 'BL-500001', nature: 'capex', itemName: 'Servers',
      amounts: { sourceValue: 9000, currentDestinationValue: 300, newValue: 300, skipped: true, skip: 'destination_filled', prorated: false, fromLines: false, calendarIssues: [] },
      allocations: {
        sourceMethod: 'manual_pct', sourceMethodLabel: 'Manual', destinationMethod: 'manual_pct', destinationMethodLabel: 'Manual',
        resultMethod: 'manual_pct', resultMethodLabel: 'Manual', sourceAllocationsCount: 1, destinationAllocationsCount: 1, action: 'skip_destination_has_data',
      },
    },
  ],
});

/**
 * The answer of the real copy: what it did, distinct from the preview so a test sees which one the page
 * shows. Licences got 1,260 (a value the preview never had) and its allocation has no "Replaces".
 */
const done = () => {
  const answer = preview(false);
  answer.results[0].amounts.newValue = 1260;
  answer.results[0].allocations = { ...answer.results[0].allocations, destinationMethod: null as never, destinationMethodLabel: '' };
  answer.summary.amounts = { totalItems: 2, processed: 1, skipped: 1, errors: 0 };
  return answer;
};

/** The copy calls (the page's lines come from the aggregate routes). */
const operation = vi.fn();
const copyCalls = () => operation.mock.calls.filter(([url]) => url === COPY_URL).map(([, body]) => body);
const aggregateUrls = () => post.mock.calls.map(([url]) => url as string).filter((url) => url.endsWith('/summary/aggregate'));

function renderPage(path = '/ops/operations/copy-budget') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter initialEntries={[path]}>
          <CopyBudgetPage />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.getByRole('button', { name: `operations.copyBudget.${name}` });
const checkbox = (name: string) => screen.queryByRole('checkbox', { name: `operations.copyBudget.${name}` });
/** The result written beside the Copy pill. */
const result = () => screen.getByRole('status');
/** The lines are in: the preview can run. */
const linesLoaded = () => waitFor(() => expect(button('preview')).toBeEnabled());
/** The preview has answered: Copy can run. */
const previewed = async () => {
  fireEvent.click(button('preview'));
  await waitFor(() => expect(button('copy')).toBeEnabled());
};
/** The full grid, below the panel, opened by its link. */
const openGrid = (count: number) => fireEvent.click(screen.getByRole('button', { name: `operations.copyBudget.showAllLines {"count":${count}}` }));
/** The first lines of the panel, before the full grid opens. */
const panelLines = () => within(screen.getAllByRole('table').find((table) => table.dataset.testid !== 'grid')!);
const cell = (row: HTMLElement, col: string) => row.querySelector(`[data-col="${col}"]`)?.textContent;
/** The tooltip of a line's cell in the full grid. */
const tooltip = (id: string, col: string) => {
  const data = grid.props.rowData.find((line: any) => line.id === id);
  const def = gridById()[col];
  return def.tooltipValueGetter?.({ data, value: def.valueGetter?.({ data }) });
};

/** The room the full grid has in the content area, as measured in a 1,440 and a 1,024 px window. */
const GRID_AT_1440 = 1178;
const GRID_AT_1024 = 752;
/** The page's 880 px frame: its title, its options and its panel. */
const pageFrame = () => screen.getByRole('heading', { level: 1 }).parentElement!.parentElement!;
/** The full grid's columns, each with the grid's defaults. */
const gridColumns = (): any[] => grid.props.columnDefs
  .flatMap((col: any) => col.children ?? [col])
  .map((col: any) => ({ ...grid.props.defaultColDef, ...col }));
/** The grid's first header row: a column out of any group by its id, a group by its title and its columns. */
const gridGroups = () => grid.props.columnDefs.map((col: any) => (col.children
  ? { group: col.headerName, columns: col.children.map((child: any) => child.colId ?? child.field) }
  : col.colId ?? col.field));
const gridById = () => Object.fromEntries(gridColumns().map((col) => [col.colId ?? col.field, col]));
const gridIds = () => gridColumns().map((col) => col.colId ?? col.field);
/** The smallest width the columns hold together, with the grid's two borders. */
const gridMinWidth = () => gridColumns().reduce((sum, col) => sum + col.minWidth, 0) + 2;
/**
 * Every column fits: the smallest widths the columns' texts need and the grid's two borders hold within
 * the grid, and every header may wrap instead of widening its column.
 */
function expectColumnsFit(gridWidth: number) {
  expect(gridMinWidth()).toBeLessThanOrEqual(gridWidth);
  for (const col of gridColumns()) expect(col).toMatchObject({ wrapHeaderText: true, autoHeaderHeight: true });
}
/** These columns wrap their text onto a second line; the others (a status among them) hold on one. */
function expectTextsWrap(ids: string[]) {
  for (const col of gridColumns()) {
    if (ids.includes(col.colId ?? col.field)) expect(col).toMatchObject({ wrapText: true, autoHeight: true });
    else expect(col.wrapText).toBeUndefined();
  }
}

async function pickYear(label: 'sourceYear' | 'destinationYear', year: number) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: `operations.copyBudget.${label}` }));
  fireEvent.click(await screen.findByRole('option', { name: String(year) }));
}

/** Types as if the current text were selected, one character at a time. */
function typeOver(input: HTMLInputElement, text: string) {
  fireEvent.change(input, { target: { value: text[0] ?? '' } });
  for (const ch of text.slice(1)) fireEvent.change(input, { target: { value: input.value + ch } });
}

describe('CopyBudgetPage', () => {
  beforeEach(() => {
    localeState.value = 'en';
    hooks.real = false;
    frozen.capex = false;
    frozen.failed = false;
    columnsState.failed = false;
    grid.props = undefined;
    exportButton.props = undefined;
    alert.mockClear();
    confirm.mockReset();
    confirm.mockResolvedValue(true);
    operation.mockReset();
    operation.mockImplementation(async (_url: string, body: any) => ({ data: body.dryRun ? preview() : done() }));
    get.mockReset();
    get.mockResolvedValue({ data: RULE });
    post.mockReset();
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([opexLine, capexLine], body) };
      if (url === '/spend-items/summary/aggregate') return { data: fakeAggregate([opexLine], body) };
      if (url === '/capex-items/summary/aggregate') return { data: fakeAggregate([capexAliasLine], body) };
      return operation(url, body);
    });
  });

  it('opens on all lines, with the amounts and the allocations ticked between two years', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'operations.copyBudget.title' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['operations.scope.all', 'operations.scope.opex', 'operations.scope.capex']);
    expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
    expect(checkbox('amounts')).toBeChecked();
    expect(checkbox('allocations')).toBeChecked();
    await linesLoaded();
    expect(aggregateUrls()).toContain('/budget-lines/summary/aggregate');

    fireEvent.click(button('preview'));
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(copyCalls()[0]).toEqual({
      scope: 'all',
      sourceYear: Y,
      destinationYear: Y + 1,
      amounts: { sourceColumn: 'budget', destinationColumn: 'budget', percentageIncrease: 0 },
      allocations: true,
      overwrite: false,
      dryRun: true,
    });
  });

  it('calls only the routes its reader may read when it opens', async () => {
    hooks.real = true;
    get.mockImplementation(async (url: string) => {
      if (url === '/budget-columns') return { data: DEFAULT_BUDGET_COLUMNS };
      if (url === '/freeze-states') return { data: freezeSummary(false) };
      if (url === '/allocation-rules/active') return { data: RULE };
      throw new Error(`unexpected GET ${url}`);
    });
    renderPage();
    await linesLoaded();
    expect([...new Set(get.mock.calls.map(([url]) => url))].sort()).toEqual(['/allocation-rules/active', '/budget-columns', '/freeze-states']);
    expect(get.mock.calls.filter(([url]) => url === '/allocation-rules/active')).toHaveLength(2);
    expect([...new Set(post.mock.calls.map(([url]) => url))]).toEqual(['/budget-lines/summary/aggregate']);
  });

  it('hides and unticks the allocations within one year, and ticks them again between two years', async () => {
    renderPage();
    await linesLoaded();
    fireEvent.click(checkbox('allocations')!);
    expect(checkbox('allocations')).not.toBeChecked();
    await pickYear('destinationYear', Y);
    expect(checkbox('allocations')).toBeNull();
    await linesLoaded();
    fireEvent.click(button('preview'));
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(copyCalls()[0]).toMatchObject({ sourceYear: Y, destinationYear: Y, allocations: false });

    await pickYear('destinationYear', Y + 2);
    expect(checkbox('allocations')).toBeChecked();
  });

  it('opens with the amounts unticked from the former allocation copy, and copies the allocations only', async () => {
    renderPage('/ops/operations/copy-budget?amounts=0');
    expect(checkbox('amounts')).not.toBeChecked();
    expect(checkbox('allocations')).toBeChecked();
    expect(screen.queryByRole('combobox', { name: 'operations.copyBudget.sourceColumn' })).toBeNull();
    await linesLoaded();
    fireEvent.click(button('preview'));
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(copyCalls()[0]).toMatchObject({ scope: 'all', amounts: null, allocations: true });
  });

  it('asks for a part when none is ticked and keeps the buttons off', async () => {
    renderPage('/ops/operations/copy-budget?amounts=0');
    await linesLoaded();
    await pickYear('destinationYear', Y);
    expect(screen.getByText('operations.copyBudget.chooseParts')).toBeInTheDocument();
    expect(button('preview')).toBeDisabled();
    expect(button('copy')).toBeDisabled();
  });

  it('invites to run the preview, then gives its summary as the consequence, with no way back', async () => {
    renderPage();
    await linesLoaded();
    expect(screen.getByText('operations.copyBudget.previewPrompt')).toBeInTheDocument();
    await previewed();
    expect(screen.queryByText('operations.copyBudget.previewPrompt')).toBeNull();
    const consequence = screen.getByText(/^operations\.copyBudget\.summary\.preview /);
    expect(consequence.textContent).toContain('operations.copyBudget.summary.amounts {"processed":1,"skipped":1}');
    expect(consequence.textContent).toMatch(/operations\.copyBudget\.confirmUndoWarning$/);
  });

  it('counts every line of the table in the summary, and says how many the copy leaves out', async () => {
    // A line ended before the destination year: the table lists it, the copy does not answer it.
    const endedLine = { id: 'o-2', nature: 'opex', item_number: 2, line_number: 2, product_name: 'Old support', versions: { [`y${Y}`]: slot(Y, 500) } };
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([opexLine, capexLine, endedLine], body) };
      return operation(url, body);
    });
    renderPage();
    await linesLoaded();
    await previewed();
    openGrid(3);

    const ended = await screen.findByTestId('row-o-2');
    // The year is in the group's title: the grid says the short word, and the whole sentence in a tooltip.
    await waitFor(() => expect(cell(ended, 'amountsStatus')).toBe('operations.copyBudget.gridStatus.notValid'));
    expect(tooltip('o-2', 'amountsStatus')).toBe(`operations.copyBudget.status.notValid {"year":${Y + 1}}`);
    const summary = screen.getByText(/^operations\.copyBudget\.summary\.preview /);
    expect(summary.textContent).toContain('operations.copyBudget.summary.preview {"count":3}');
    expect(summary.textContent).toContain(`operations.copyBudget.summary.leftOut {"count":1,"year":${Y + 1}}`);
  });

  it('shows the numbers, the five lines with the largest source amounts, the rest counted, and opens the grid from its link', async () => {
    const lines = [100, -900, 300, 50, 700, 0, 200].map((amount, i) => ({
      id: `o-${i + 10}`, nature: 'opex', item_number: i + 10, line_number: i + 10, product_name: `Line ${i}`, versions: { [`y${Y}`]: slot(Y, amount) },
    }));
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate(lines, body) };
      return operation(url, body);
    });
    renderPage();
    await linesLoaded();
    const table = panelLines();
    expect(table.getAllByRole('row').slice(1, 6).map((row) => row.firstElementChild?.textContent)).toEqual(['Line 1', 'Line 4', 'Line 2', 'Line 6', 'Line 0']);
    expect(table.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'operations.copyBudget.line', 'operations.scope.label', `operations.copyBudget.sourceHeader {"column":"ops:operations.budgetColumns.budget","year":${Y}}`,
    ]);
    expect(table.getByText('common:operationPanel.moreLines {"count":2}')).toBeInTheDocument();
    // Before the preview, an estimate from the totals.
    expect(screen.getByText('operations.copyBudget.totalLines')).toBeInTheDocument();
    expect(screen.getByText('operations.copyBudget.amountsToCopy')).toBeInTheDocument();
    expect(screen.getByText('operations.copyBudget.sourceTotal')).toBeInTheDocument();
    expect(screen.getByText('operations.copyBudget.currentTotal')).toBeInTheDocument();
    expect(screen.queryByText('operations.copyBudget.afterTotal')).toBeNull();

    // The full grid, closed until asked for.
    expect(screen.queryByTestId('grid')).toBeNull();
    fireEvent.click(table.getByRole('button', { name: 'operations.copyBudget.showAllLines {"count":7}' }));
    expect(screen.getByTestId('row-o-10')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'operations.copyBudget.allLinesTitle' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'operations.copyBudget.hideAllLines {"count":7}' }));
    expect(screen.queryByTestId('grid')).toBeNull();
  });

  it('gives the after amount and the status of the amounts in the five lines once the preview is read', async () => {
    renderPage();
    await linesLoaded();
    await previewed();
    const table = panelLines();
    expect(table.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'operations.copyBudget.line',
      'operations.scope.label',
      `operations.copyBudget.sourceHeader {"column":"ops:operations.budgetColumns.budget","year":${Y}}`,
      `operations.copyBudget.afterHeader {"column":"ops:operations.budgetColumns.budget","year":${Y + 1}}`,
      'operations.copyBudget.amountsStatus',
    ]);
    const rows = table.getAllByRole('row').slice(1, 3).map((row) => [...row.children].map((td) => td.textContent));
    expect(rows).toEqual([
      ['Servers', 'operations.scope.capex', '9 000', '300', 'operations.copyBudget.status.destinationFilled'],
      ['Licences', 'operations.scope.opex', '1 200', '1 200', 'operations.copyBudget.status.toCopy'],
    ]);
    expect(screen.getByText('operations.copyBudget.afterTotal')).toBeInTheDocument();
    expect(screen.getByText('operations.copyBudget.allocationsToCopy')).toBeInTheDocument();
  });

  it('lists the first five lines in the page order with their allocation status when only the allocations are copied', async () => {
    renderPage('/ops/operations/copy-budget?amounts=0');
    await linesLoaded();
    expect(panelLines().getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['operations.copyBudget.line', 'operations.scope.label']);
    await previewed();
    const table = panelLines();
    expect(table.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'operations.copyBudget.line', 'operations.scope.label', 'operations.copyBudget.allocationsStatus',
    ]);
    expect(table.getAllByRole('row').slice(1, 3).map((row) => [...row.children].map((td) => td.textContent))).toEqual([
      ['Servers', 'operations.scope.capex', `operations.copyBudget.status.destinationAllocation {"year":${Y + 1}}`],
      ['Licences', 'operations.scope.opex', 'operations.copyBudget.status.replaces {"method":"ops:opex.allocations.itUsers"}'],
    ]);
    // The order of the full grid.
    openGrid(2);
    expect(within(screen.getByTestId('grid')).getAllByRole('row').slice(1).map((row) => row.dataset.testid)).toEqual(['row-c-1', 'row-o-1']);
  });

  it('gives the line name the free width of the full grid and sorts it first by the source amount on the column', async () => {
    renderPage();
    await linesLoaded();
    openGrid(2);
    await screen.findByTestId('row-o-1');
    // Four columns keep to the 880 px of the page frame: the line takes what the type and the amounts leave,
    // as they keep the width their texts need.
    act(() => grid.props.onGridSizeChanged({ clientWidth: 880, clientHeight: 0 }));
    const defs = gridById();
    for (const id of ['nature', 'sourceValue', 'destinationValue']) expect(defs[id].width).toBe(defs[id].minWidth);
    expect(defs.sourceValue.minWidth).toBe(88);
    expect(defs.name).toMatchObject({ width: 880 - 2 - defs.nature.width - defs.sourceValue.width - defs.destinationValue.width, minWidth: 200 });
    // The first sort is the column's own, as a grid `initialState` would not follow the columns' widths.
    expect(defs.sourceValue).toMatchObject({ initialSort: 'desc' });
    expect(grid.props.initialState).toBeUndefined();
    expect(grid.props.autoSizeStrategy).toBeUndefined();
  });

  it('holds every column of the full grid within the content area, before the preview, after it and once copied', async () => {
    renderPage();
    await linesLoaded();
    openGrid(2);
    await screen.findByTestId('row-o-1');
    expect(gridIds()).toEqual(['name', 'nature', 'sourceValue', 'destinationValue']);
    expectColumnsFit(GRID_AT_1024);
    // The grid and its title take the content area's width, outside the page's frame.
    expect(pageFrame()).toContainElement(button('preview'));
    expect(pageFrame()).not.toContainElement(screen.getByTestId('grid'));
    expect(pageFrame()).not.toContainElement(screen.getByRole('heading', { name: 'operations.copyBudget.allLinesTitle' }));
    // One group, the amounts, beside the line and its type.
    expect(gridGroups()).toEqual(['name', 'nature', { group: `operations.copyBudget.grid.amountsSameColumn {"column":"ops:operations.budgetColumns.budget","sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['sourceValue', 'destinationValue'] }]);
    // Under a group, the titles are short: the group's title names the columns and the years.
    expect(gridColumns().slice(2).map((col) => col.headerName)).toEqual(['operations.copyBudget.grid.source', 'operations.copyBudget.grid.current']);
    // Two columns: the group names both.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'operations.copyBudget.sourceColumn' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ops:operations.budgetColumns.followUp' }));
    await waitFor(() => expect(grid.props.columnDefs[2].headerName).toBe(
      `operations.copyBudget.grid.amountsOtherColumn {"sourceColumn":"ops:operations.budgetColumns.followUp","sourceYear":${Y},"destinationColumn":"ops:operations.budgetColumns.budget","destinationYear":${Y + 1}}`,
    ));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'operations.copyBudget.sourceColumn' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ops:operations.budgetColumns.budget' }));
    await linesLoaded();

    await previewed();
    // Both parts, both types: the ten columns of the worst case.
    expect(gridIds()).toEqual([
      'name', 'nature', 'sourceValue', 'destinationValue', 'afterValue', 'amountsStatus',
      'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus',
    ]);
    expectColumnsFit(GRID_AT_1440);
    expectTextsWrap(['allocationSource', 'allocationCurrent', 'allocationAfter']);
    // The smallest widths come from the texts: the line's 200 px, an amount's 88 px at least.
    const before = gridById();
    expect(before.name.minWidth).toBe(200);
    for (const id of ['sourceValue', 'destinationValue', 'afterValue']) expect(before[id].minWidth).toBeGreaterThanOrEqual(88);
    // Two groups; under them the titles drop the words of their group.
    expect(gridGroups()).toEqual([
      'name', 'nature',
      { group: `operations.copyBudget.grid.amountsSameColumn {"column":"ops:operations.budgetColumns.budget","sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['sourceValue', 'destinationValue', 'afterValue', 'amountsStatus'] },
      { group: `operations.copyBudget.grid.allocations {"sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus'] },
    ]);
    expect(gridColumns().map((col) => col.headerName)).toEqual([
      'operations.copyBudget.line', 'budget.type',
      'operations.copyBudget.grid.source', 'operations.copyBudget.grid.current', 'operations.copyBudget.grid.after', 'operations.copyBudget.grid.status',
      'operations.copyBudget.grid.source', 'operations.copyBudget.grid.currentAllocation', 'operations.copyBudget.grid.after', 'operations.copyBudget.grid.status',
    ]);
    // The room beyond them goes to the line and the methods; the amounts and the type keep theirs.
    act(() => grid.props.onGridSizeChanged({ clientWidth: 1338, clientHeight: 0 }));
    const wide = gridById();
    expect(gridColumns().reduce((sum, col) => sum + col.width, 0) + 2).toBe(1338);
    for (const id of ['nature', 'sourceValue', 'destinationValue', 'afterValue']) expect(wide[id].width).toBe(wide[id].minWidth);
    expect(wide.name.width).toBeGreaterThan(200);
    for (const id of ['amountsStatus', 'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus']) {
      expect(wide[id].width).toBeGreaterThanOrEqual(wide[id].minWidth);
    }

    fireEvent.click(button('copy'));
    expect(await screen.findByRole('heading', { name: 'operations.copyBudget.resultTitle' })).toBeInTheDocument();
    expect(gridIds()).toHaveLength(10);
    expectColumnsFit(GRID_AT_1440);
  });

  it('holds the columns of one part within the grid of a 1,024 px window, with or without the type', async () => {
    renderPage();
    await linesLoaded();
    // The amounts alone.
    fireEvent.click(checkbox('allocations')!);
    await linesLoaded();
    await previewed();
    openGrid(2);
    await screen.findByTestId('row-o-1');
    expect(gridIds()).toEqual(['name', 'nature', 'sourceValue', 'destinationValue', 'afterValue', 'amountsStatus']);
    expectColumnsFit(GRID_AT_1024);
    expectTextsWrap([]);
    expect(gridGroups()).toEqual([
      'name', 'nature',
      { group: `operations.copyBudget.grid.amountsSameColumn {"column":"ops:operations.budgetColumns.budget","sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['sourceValue', 'destinationValue', 'afterValue', 'amountsStatus'] },
    ]);

    // The allocations alone.
    fireEvent.click(checkbox('allocations')!);
    fireEvent.click(checkbox('amounts')!);
    await linesLoaded();
    await previewed();
    await screen.findByTestId('row-o-1');
    expect(gridIds()).toEqual(['name', 'nature', 'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus']);
    expectColumnsFit(GRID_AT_1024);
    expectTextsWrap(['allocationSource', 'allocationCurrent', 'allocationAfter']);
    // One part, one group.
    expect(gridGroups()).toEqual([
      'name', 'nature',
      { group: `operations.copyBudget.grid.allocations {"sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus'] },
    ]);

    // One type: no type column.
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await waitFor(() => expect(aggregateUrls()).toContain('/capex-items/summary/aggregate'));
    await linesLoaded();
    await previewed();
    await screen.findByRole('link', { name: 'Servers' });
    expect(gridIds()).toEqual(['name', 'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus']);
    expectColumnsFit(GRID_AT_1024);
  });

  it('keeps the line name on the left and the grid within the screen when its columns do not fit', async () => {
    renderPage();
    await linesLoaded();
    await previewed();
    openGrid(2);
    await screen.findByTestId('row-o-1');
    const nameColumn = () => grid.props.columnDefs.find((col: any) => col.field === 'name');
    expect(grid.props.domLayout).toBe('autoHeight');

    // Ten columns in a grid narrower than their texts need: the name stays in view, and the grid's own scrollbar with it.
    act(() => grid.props.onGridSizeChanged({ clientWidth: gridMinWidth() - 1, clientHeight: 0 }));
    expect(nameColumn()).toMatchObject({ pinned: 'left' });
    expect(grid.props.domLayout).toBe('normal');

    act(() => grid.props.onGridSizeChanged({ clientWidth: GRID_AT_1440, clientHeight: 0 }));
    expect(nameColumn()).toMatchObject({ pinned: null });
    expect(nameColumn().width).toBeGreaterThan(200);
    expect(grid.props.domLayout).toBe('autoHeight');
  });

  it('previews both parts line by line, with BL links in a new tab and the type, then copies after confirmation', async () => {
    renderPage();
    await linesLoaded();
    expect(button('copy')).toBeDisabled();
    await previewed();
    openGrid(2);

    const licences = await screen.findByTestId('row-o-1');
    await waitFor(() => expect(within(licences).getByText('operations.copyBudget.prorated')).toBeInTheDocument());
    const link = within(licences).getByRole('link', { name: 'Licences' });
    expect(link).toHaveAttribute('href', '/ops/budget/BL-1');
    expect(link).toHaveAttribute('target', '_blank');
    const servers = screen.getByTestId('row-c-1');
    // The line's own number, never the CPX number the CAPEX list shows.
    expect(within(servers).getByRole('link', { name: 'Servers' })).toHaveAttribute('href', '/ops/budget/BL-500001');
    expect(cell(servers, 'nature')).toBe('operations.scope.capex');
    // Each status in a word or two on one line, its whole sentence in a tooltip.
    expect(cell(licences, 'amountsStatus')).toBe('operations.copyBudget.gridStatus.toCopy');
    expect(cell(servers, 'amountsStatus')).toBe('operations.copyBudget.gridStatus.skipped');
    expect(tooltip('c-1', 'amountsStatus')).toBe('operations.copyBudget.status.destinationFilled');
    // An automatic allocation counts as empty: the preview says its method is replaced.
    expect(cell(licences, 'allocationSource')).toBe('ops:opex.allocations.headcount');
    expect(cell(licences, 'allocationCurrent')).toBe('ops:opex.allocations.itUsers');
    expect(cell(licences, 'allocationAfter')).toBe('ops:opex.allocations.headcount');
    expect(cell(servers, 'allocationSource')).toBe('ops:opex.allocations.manualByPct');
    expect(cell(licences, 'allocationsStatus')).toBe('operations.copyBudget.gridStatus.replaces');
    expect(tooltip('o-1', 'allocationsStatus')).toBe('operations.copyBudget.status.replaces {"method":"ops:opex.allocations.itUsers"}');
    expect(cell(servers, 'allocationsStatus')).toBe('operations.copyBudget.gridStatus.skipped');
    expect(tooltip('c-1', 'allocationsStatus')).toBe(`operations.copyBudget.status.destinationAllocation {"year":${Y + 1}}`);
    expect(cell(servers, 'afterValue')).toBe('300');
    expect(screen.getByText(`operations.copyBudget.methodsReplaced {"count":1,"year":${Y + 1}}`)).toBeInTheDocument();
    expect(screen.getByText(`operations.copyBudget.existingAllocations {"count":1,"year":${Y + 1}}`)).toBeInTheDocument();

    fireEvent.click(button('copy'));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    // The question names what is copied, and its button repeats the verb in the danger colour.
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toMatchObject({
      title: `operations.copyBudget.confirmTitleWithAllocations {"sourceColumn":"ops:operations.budgetColumns.budget","sourceYear":${Y},"destinationColumn":"ops:operations.budgetColumns.budget","destinationYear":${Y + 1}}`,
      confirmLabel: 'operations.copyBudget.copy',
      cancelLabel: 'common:buttons.cancel',
      intent: 'danger',
    });
    expect(button('copy').className).toMatch(/danger/i);
    expect(copyCalls()[1]).toMatchObject({ scope: 'all', dryRun: false, allocations: true, amounts: { acceptCalendarChanges: false } });
    // The result stays on screen, line by line, as the copy answered it; its summary is beside the pill.
    expect(await screen.findByRole('heading', { name: 'operations.copyBudget.resultTitle' })).toBeInTheDocument();
    const after = screen.getByTestId('row-o-1');
    expect(cell(after, 'amountsStatus')).toBe('operations.copyBudget.gridStatus.copied');
    expect(cell(after, 'afterValue')).toBe('1 260');
    expect(cell(after, 'allocationsStatus')).toBe('operations.copyBudget.gridStatus.copied');
    expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /);
    expect(result().textContent).not.toContain('bulkEdit.toCheck');
    expect(result().parentElement).toContainElement(button('copy'));
    expect(screen.getByText('operations.copyBudget.amountsCopied')).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
    // The table now shows what the copy did: its export (a preview) is held.
    expect(exportButton.props.disabled).toBe(true);
    expect(alert).not.toHaveBeenCalled();
  });

  it('says in numbers what the copy writes and replaces, and that it cannot be undone', async () => {
    renderPage();
    await linesLoaded();
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    operation.mockImplementation(async (_url: string, body: any) => {
      const answer = preview(body.dryRun);
      // With Overwrite, Servers is copied over its 300.
      answer.summary.amounts = { totalItems: 2, processed: 2, skipped: 0, errors: 0 };
      Object.assign(answer.results[1].amounts, { skipped: false, skip: null, newValue: 9000 });
      Object.assign(answer.results[1].allocations, { action: 'copy' });
      return { data: answer };
    });
    await previewed();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    const { message } = confirm.mock.calls[0][0];
    const shown = render(<>{message}</>);
    expect(shown.getByText('operations.copyBudget.confirmAmounts {"count":2}')).toBeInTheDocument();
    expect(shown.getByText('operations.copyBudget.confirmAllocations {"count":2}')).toBeInTheDocument();
    expect(shown.getByText('operations.copyBudget.confirmReplaced {"count":1}')).toBeInTheDocument();
    expect(shown.getByText('operations.copyBudget.confirmUndoWarning')).toBeInTheDocument();
  });

  it('names the amounts only, or the allocations only, in the question', async () => {
    renderPage('/ops/operations/copy-budget?amounts=0');
    await linesLoaded();
    await previewed();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0].title).toBe(`operations.copyBudget.confirmTitleAllocations {"sourceYear":${Y},"destinationYear":${Y + 1}}`);
    const shown = render(<>{confirm.mock.calls[0][0].message}</>);
    expect(shown.queryByText(/confirmAmounts/)).toBeNull();
    expect(shown.queryByText(/confirmReplaced/)).toBeNull();
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    confirm.mockResolvedValue(false);
    renderPage();
    await linesLoaded();
    await previewed();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(copyCalls()).toHaveLength(1);
    expect(copyCalls()[0]).toMatchObject({ dryRun: true });
    expect(result().textContent).toBe('');
    expect(button('copy')).toBeEnabled();
  });

  it('says how many lines the copy left to check, and nothing when it left none', async () => {
    operation.mockImplementation(async (_url: string, body: any) => {
      if (body.dryRun) return { data: preview() };
      const answer: any = done();
      answer.summary.toCheck = { rows: 2, checks: { quantity_price: 2 } };
      return { data: answer };
    });
    renderPage();
    await linesLoaded();
    await previewed();
    // The preview writes nothing: it never says it.
    expect(screen.queryByText(/summary\.preview .*bulkEdit\.toCheck/)).toBeNull();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toContain('common:bulkEdit.toCheck {"count":2}'));
  });

  it('hands the server export the parameters of the preview, beside the options', async () => {
    renderPage();
    await linesLoaded();
    expect(exportButton.props).toMatchObject({
      url: '/budget-lines/budget-operations/copy/export',
      params: {
        scope: 'all', sourceYear: Y, destinationYear: Y + 1, amounts: 'true', allocations: 'true',
        sourceColumn: 'budget', destinationColumn: 'budget', percentageIncrease: 0, overwrite: 'false',
      },
      fileBase: `copy-budget-all-${Y}-${Y + 1}`,
      disabled: false,
    });
    expect(screen.getByRole('button', { name: 'export' })).toBeInTheDocument();
  });

  it('drops the preview when a parameter changes, so Copy runs only what was previewed', async () => {
    renderPage();
    await linesLoaded();
    await previewed();
    openGrid(2);
    expect(screen.getByTestId('row-o-1').querySelector('[data-col="amountsStatus"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await waitFor(() => expect(button('copy')).toBeDisabled());
    expect(screen.getByTestId('row-o-1').querySelector('[data-col="amountsStatus"]')).toBeNull();
    expect(screen.getByText('operations.copyBudget.previewPrompt')).toBeInTheDocument();
    expect(screen.queryByText(/^operations\.copyBudget\.summary\.preview /)).toBeNull();
  });

  it('types 12,5 in French and previews an increase of 12.5', async () => {
    localeState.value = 'fr';
    renderPage();
    await linesLoaded();
    const input = screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement;
    typeOver(input, '12,5');
    expect(input).toHaveValue('12,5');
    fireEvent.click(button('preview'));
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(copyCalls()[0]).toMatchObject({ amounts: { percentageIncrease: 12.5 } });
  });

  it('turns the controls off while the copy runs', async () => {
    let finish: (value: unknown) => void = () => undefined;
    renderPage();
    await linesLoaded();
    await previewed();
    operation.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'operations.copyBudget.processing' })).toHaveLength(2));
    for (const action of screen.getAllByRole('button', { name: 'operations.copyBudget.processing' })) expect(action).toBeDisabled();
    for (const tab of screen.getAllByRole('tab')) expect(tab).toBeDisabled();
    for (const name of ['sourceYear', 'destinationYear', 'sourceColumn', 'destinationColumn']) {
      expect(screen.getByRole('combobox', { name: `operations.copyBudget.${name}` })).toHaveAttribute('aria-disabled', 'true');
    }
    expect(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' })).toBeDisabled();
    for (const name of ['amounts', 'allocations', 'overwrite']) {
      expect(screen.getByRole('checkbox', { name: `operations.copyBudget.${name}` })).toBeDisabled();
    }
    finish({ data: done() });
    await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
    expect(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' })).toBeEnabled();
  });

  it('writes the server refusal beside the pill, in the danger colour, and keeps the preview', async () => {
    renderPage();
    await linesLoaded();
    await previewed();
    operation.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 409'), {
      isAxiosError: true,
      response: { status: 409, data: { statusCode: 409, error: 'Conflict', code: 'operation_running', message: 'Another budget operation is running.' } },
    }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toMatch(/^errors:operation_running /));
    expect(result().textContent).not.toContain('copyUnknown');
    // The preview stays: nothing was written.
    expect(screen.getByText(/^operations\.copyBudget\.summary\.preview /)).toBeInTheDocument();
    expect(button('copy')).toBeEnabled();

    // A frozen column, refused with its own sentence.
    operation.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 400'), {
      isAxiosError: true,
      response: { status: 400, data: { statusCode: 400, message: 'The column is frozen.' } },
    }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toBe('The column is frozen.'));
    expect(alert).not.toHaveBeenCalled();
  });

  it('says the result is unknown after a timeout, and asks for a new preview', async () => {
    renderPage();
    await linesLoaded();
    await previewed();
    const aggregatesBefore = aggregateUrls().length;
    operation.mockRejectedValueOnce(Object.assign(new Error('timeout of 120000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toBe('operations.copyBudget.copyUnknown'));
    expect(button('copy')).toBeDisabled();
    expect(screen.getByText('operations.copyBudget.previewPrompt')).toBeInTheDocument();
    // The budget is read again: the copy may have been saved.
    await waitFor(() => expect(aggregateUrls().length).toBeGreaterThan(aggregatesBefore));

    // A 5xx without the server's refusal is no better known.
    await previewed();
    expect(result().textContent).toBe('');
    operation.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 524'), { isAxiosError: true, response: { status: 524, data: '' } }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toBe('operations.copyBudget.copyUnknown'));
    expect(alert).not.toHaveBeenCalled();
  });

  it('says the copy is done without its table when the options changed meanwhile', async () => {
    let finish: (value: unknown) => void = () => undefined;
    renderPage();
    await linesLoaded();
    await previewed();
    openGrid(2);
    operation.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    // The percentage changes before the answer comes back.
    typeOver(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement, '5');
    finish({ data: done() });
    await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
    expect(result().textContent).not.toContain('leftOut');
    // The table and the numbers belong to the new options: no result in them.
    expect(screen.queryByRole('heading', { name: 'operations.copyBudget.resultTitle' })).toBeNull();
    expect(screen.getByTestId('row-o-1').querySelector('[data-col="amountsStatus"]')).toBeNull();
    expect(screen.getByText('operations.copyBudget.previewPrompt')).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
  });

  it('writes a failed preview beside the pill', async () => {
    renderPage();
    await linesLoaded();
    operation.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
    fireEvent.click(button('preview'));
    await waitFor(() => expect(result().textContent).toBe('operations.copyBudget.previewFailed'));
    expect(button('copy')).toBeDisabled();
    expect(alert).not.toHaveBeenCalled();
  });

  it('reads and copies the CAPEX lines alone from the CAPEX tab, without the type column', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await waitFor(() => expect(aggregateUrls()).toContain('/capex-items/summary/aggregate'));
    await linesLoaded();
    expect(screen.queryByRole('columnheader', { name: 'operations.scope.label' })).toBeNull();
    openGrid(1);
    expect(await screen.findByRole('link', { name: 'Servers' })).toHaveAttribute('href', '/ops/budget/BL-500001');
    expect(screen.queryByRole('columnheader', { name: 'budget.type' })).toBeNull();
    fireEvent.click(button('preview'));
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(copyCalls()[0]).toMatchObject({ scope: 'capex' });
  });

  it('names the frozen type in All and keeps the copy off', async () => {
    frozen.capex = true;
    renderPage();
    expect(await screen.findByText(/operations\.copyBudget\.frozenNatureError .*"nature":"operations\.scope\.capex"/)).toBeInTheDocument();
    expect(button('preview')).toBeDisabled();
    expect(button('copy')).toBeDisabled();
    expect(exportButton.props.disabled).toBe(true);
    // OPEX alone is not frozen.
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.opex' }));
    await linesLoaded();
  });

  it('asks to confirm a calendar change before the copy', async () => {
    const withIssue = preview();
    withIssue.results[0].amounts.calendarIssues = [{ line: 'Consultant', lineNumber: 1, calendar: 'Custom', kind: 'missing' }] as never;
    operation.mockResolvedValueOnce({ data: withIssue });
    renderPage();
    await linesLoaded();
    fireEvent.click(button('preview'));
    const accept = await screen.findByRole('checkbox', { name: 'operations.copyBudget.acceptCalendarChanges' });
    expect(button('copy')).toBeDisabled();
    fireEvent.click(accept);
    expect(button('copy')).toBeEnabled();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    expect(copyCalls()[1]).toMatchObject({ amounts: { acceptCalendarChanges: true } });
  });

  it('refuses a preview whose allocation rules refuse lines, and says so above the consequence', async () => {
    operation.mockImplementationOnce(async () => {
      const answer = preview();
      Object.assign(answer.results[0].allocations, { action: 'error', error: 'Rule refused' });
      return { data: answer };
    });
    renderPage();
    await linesLoaded();
    fireEvent.click(button('preview'));
    expect(await screen.findByText('operations.copyBudget.summary.errors {"count":1}')).toBeInTheDocument();
    expect(screen.getByText(/^operations\.copyBudget\.summary\.preview /).textContent).not.toContain('summary.errors');
    expect(button('copy')).toBeDisabled();
  });

  it('offers nothing when the budget columns cannot be read', () => {
    columnsState.failed = true;
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('operations.copyBudget.loadError');
    expect(screen.queryByRole('button', { name: 'operations.copyBudget.copy' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('totals the amounts per currency, never adding two currencies together', async () => {
    const eur = { ...opexLine, currency: 'EUR', versions: { [`y${Y}`]: slot(Y, 1204.8) } };
    const usd = { ...capexLine, currency: 'USD' };
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([eur, usd], body) };
      return operation(url, body);
    });
    localeState.value = 'fr';
    renderPage();
    await linesLoaded();
    const total = (label: string) => screen.getByText(`operations.copyBudget.${label}`).nextElementSibling as HTMLElement;
    expect([...total('sourceTotal').querySelectorAll('span span')].map((span) => span.textContent)).toEqual(['1 204,80 EUR', '9 000 USD']);
    // Only the USD line has an amount in the destination column.
    expect([...total('currentTotal').querySelectorAll('span span')].map((span) => span.textContent)).toEqual(['300 USD']);
    expect(total('sourceTotal').textContent).not.toContain('10 204');
    await previewed();
    expect([...total('afterTotal').querySelectorAll('span span')].map((span) => span.textContent)).toEqual(['1 200 EUR', '300 USD']);
  });

  it('names the full grid after the lines until a preview is read, then after the preview and the result', async () => {
    renderPage();
    await linesLoaded();
    openGrid(2);
    expect(screen.getByRole('heading', { name: 'operations.copyBudget.allLinesTitle' })).toBeInTheDocument();
    await previewed();
    expect(screen.getByRole('heading', { name: 'operations.copyBudget.previewTitle' })).toBeInTheDocument();
    // An option changes: the preview is dropped, and so is its title.
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'operations.copyBudget.allLinesTitle' })).toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'operations.copyBudget.previewTitle' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await previewed();
    fireEvent.click(button('copy'));
    expect(await screen.findByRole('heading', { name: 'operations.copyBudget.resultTitle' })).toBeInTheDocument();
  });

  it('ignores a failed preview that answers after an option changed', async () => {
    let fail: (error: unknown) => void = () => undefined;
    renderPage();
    await linesLoaded();
    operation.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    fireEvent.click(button('preview'));
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    typeOver(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement, '5');
    fail(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
    await waitFor(() => expect(button('preview')).toBeEnabled());
    expect(result().textContent).toBe('');
  });

  it('gives the line type tabs the height of a field, so their label lines up with the others', async () => {
    renderPage();
    await linesLoaded();
    const tabs = screen.getByRole('tablist').closest('.MuiTabs-root') as HTMLElement;
    expect(getComputedStyle(tabs.parentElement!).height).toBe('32px');
  });

  it('offers nothing when the freeze of the destination year cannot be read', () => {
    frozen.failed = true;
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('operations.copyBudget.loadError');
    expect(screen.queryByRole('button', { name: 'operations.copyBudget.preview' })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });
});
