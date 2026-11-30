import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
// The grid draws its header, every cell as the page defines them (value getters, formatters,
// renderers) and its totals at the foot; its sizing and sorting options are kept for the tests that read them.
// `grid.real` mounts AG Grid itself instead, for a test of what only the real grid does with the columns.
// Each drawing's options are kept too (`frames`), for a test that no drawing shows what it should not.
const grid = vi.hoisted(() => ({ props: undefined as any, real: false, frames: [] as any[] }));
// Every drawing of the page, part by part in the order React draws them: the panel, its export, the filters
// by effect, the grid. A drawing starts with the panel (`drawings`).
const journal = vi.hoisted(() => ({ entries: [] as any[] }));
vi.mock('ag-grid-react', async (importOriginal) => {
  const { AgGridReact: RealGrid } = await importOriginal<typeof import('ag-grid-react')>();
  return {
  AgGridReact: (props: { rowData: any[]; columnDefs: any[]; pinnedBottomRowData?: any[] }) => {
    grid.props = props;
    grid.frames.push(props);
    journal.entries.push({ kind: 'grid', props });
    if (grid.real) return <RealGrid {...(props as any)} />;
    const { rowData } = props;
    // The leaf columns, their groups opened.
    const columnDefs = props.columnDefs.flatMap((col) => col.children ?? [col]);
    const line = (row: any, node: any, testId: string) => (
      <tr key={row.id} data-testid={testId}>
        {columnDefs.map((col, i) => {
          const value = col.valueGetter ? col.valueGetter({ data: row, node }) : row[col.field];
          const shown = col.valueFormatter ? col.valueFormatter({ value, data: row, node }) : value;
          const Renderer = col.cellRenderer;
          return (
            <td key={i} data-col={col.colId ?? col.field}>
              {/* As AG Grid hands a renderer its value, formatted, and the column's own parameters. */}
              {Renderer ? <Renderer {...col.cellRendererParams} value={value} valueFormatted={col.valueFormatter ? shown : undefined} data={row} colDef={col} node={node} /> : String(shown ?? '')}
            </td>
          );
        })}
      </tr>
    );
    return (
      <table data-testid="grid">
        <thead><tr>{columnDefs.map((col, i) => <th key={i}>{col.headerName}</th>)}</tr></thead>
        <tbody>{rowData.map((row) => line(row, {}, `row-${row.id}`))}</tbody>
        <tfoot>{(props.pinnedBottomRowData ?? []).map((row) => line(row, { rowPinned: 'bottom' }, row.id))}</tfoot>
      </table>
    );
  },
  };
});
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
// Each drawing of the panel and the state of its action: a frame with Copy on over options not previewed shows here.
const panelFrames = vi.hoisted(() => ({ current: [] as Array<boolean | undefined> }));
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
    panelFrames.current.push(props.action?.disabled);
    journal.entries.push({ kind: 'panel', disabled: props.action?.disabled, summary: journalSummary(props.summary), result: props.result?.message ?? '' });
    return React.createElement(mod.OperationPanel, props);
  };
  return { ...mod, OperationPanel, default: OperationPanel };
});
// The filters by effect as the page draws them: their effects and counts, and whether they are inactive.
vi.mock('../../components/settings/OperationEffectFilters', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../components/settings/OperationEffectFilters')>();
  const Filters = (props: React.ComponentProps<typeof mod.default>) => {
    journal.entries.push({ kind: 'filters', disabled: !!props.disabled, effects: journalFilters(props.effects), value: props.value });
    return React.createElement(mod.default, props);
  };
  return { ...mod, default: Filters };
});
vi.mock('../../components/AgGridBox', () => ({
  default: React.forwardRef<HTMLDivElement, { children?: React.ReactNode; className?: string }>(
    ({ children, className }, ref) => <div ref={ref} className={className}>{children}</div>,
  ),
}));
// The texts here are translation keys: measured, they take no room, and each column keeps the smallest
// width of its kind (`operationGridSizes.test.ts` measures real texts).
vi.mock('../../components/settings/operationGridSizes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/settings/operationGridSizes')>()),
  createOperationTextMetrics: () => ({ measure: () => 0, sortIcon: 0 }),
}));
// The server export the page offers, as the export button receives it.
const exportButton = vi.hoisted(() => ({ props: undefined as any }));
vi.mock('../../components/reports/ReportExportButton', () => ({
  default: (props: { disabled?: boolean }) => {
    exportButton.props = props;
    journal.entries.push({ kind: 'export', disabled: props.disabled });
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
import { walkGridHeader } from '../../test/gridKeyboard';
import { expectEmptyWhileWaiting, expectStillWhileWaiting, journalFilters, journalSummary, lastDrawing, operationDrawings } from '../../test/operationWait';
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
      amounts: { sourceValue: 1200, currentDestinationValue: 0, destinationHasAmounts: false, newValue: 1200, skipped: false, skip: null, prorated: true, fromLines: false, calendarIssues: [] },
      allocations: {
        sourceMethod: 'headcount', sourceMethodLabel: 'Headcount', destinationMethod: 'it_users', destinationMethodLabel: 'IT users',
        resultMethod: 'headcount', resultMethodLabel: 'Headcount', sourceAllocationsCount: 2, destinationAllocationsCount: 0, action: 'copy',
      },
    },
    {
      itemId: 'c-1', itemNumber: 500001, reference: 'BL-500001', nature: 'capex', itemName: 'Servers',
      amounts: { sourceValue: 9000, currentDestinationValue: 300, destinationHasAmounts: true, newValue: 300, skipped: true, skip: 'destination_filled', prorated: false, fromLines: false, calendarIssues: [] },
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
const lastCopyCall = () => copyCalls()[copyCalls().length - 1];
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
/** The result written under the summary, beside the Copy pill. */
const result = () => screen.getByRole('status');
/** The preview has answered by itself: Copy can run. */
const previewed = () => waitFor(() => expect(button('copy')).toBeEnabled());
/** The summary of the preview, as the test's `t` writes it. */
const sentence = (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key);
const budgetColumn = 'ops:operations.budgetColumns.budget';
/** The default preview: Licences writes its amount (none there) and replaces its automatic allocation, Servers keeps both. */
const BILAN = [
  sentence('operations.copyBudget.bilan.amounts', { count: 1, replaced: 0, column: budgetColumn, year: Y + 1 }),
  sentence('operations.copyBudget.bilan.allocationsReplacing', { count: 1, replaced: 1, year: Y + 1 }),
  sentence('operations.copyBudget.bilan.notCopied', { count: 1 }),
  'operations.copyBudget.confirmUndoWarning',
].join(' ');
/** A filter by effect, named with its count. */
const filter = (name: string) => screen.getByRole('button', { name });
const cell = (row: HTMLElement, col: string) => row.querySelector(`[data-col="${col}"]`)?.textContent;
/** The tooltip of a line's cell in the grid. */
const tooltip = (id: string, col: string) => {
  const data = grid.props.rowData.find((line: any) => line.id === id);
  const def = gridById()[col];
  return def.tooltipValueGetter?.({ data, value: def.valueGetter?.({ data }) });
};
/** The style of a line, as the grid would ask it. */
const rowStyle = (id: string) => grid.props.getRowStyle({ data: grid.props.rowData.find((line: any) => line.id === id), node: {} });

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

/** The wait is written once, in the summary line in place of its sentence (a live line), never over the grid. */
function expectWaitWord() {
  expect(grid.props.loading).toBe(true);
  expect(grid.props.overlayLoadingTemplate).toBeUndefined();
  const words = screen.getAllByText('operations.calculating');
  expect(words.map((el) => el.getAttribute('aria-live'))).toEqual(['polite']);
  expect(screen.getByTestId('grid').parentElement!.contains(words[0])).toBe(false);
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

describe('CopyBudgetPage', () => {
  beforeEach(() => {
    localeState.value = 'en';
    hooks.real = false;
    frozen.capex = false;
    frozen.failed = false;
    columnsState.failed = false;
    grid.props = undefined;
    grid.real = false;
    grid.frames = [];
    journal.entries = [];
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

  it('opens on all lines, with both parts ticked between two years, and previews them by itself', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'operations.copyBudget.title' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['operations.scope.all', 'operations.scope.opex', 'operations.scope.capex']);
    expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
    expect(checkbox('amounts')).toBeChecked();
    expect(checkbox('allocations')).toBeChecked();
    // No preview button: the preview runs as soon as the options are complete.
    expect(screen.queryByRole('button', { name: /operations\.copyBudget\.preview/ })).toBeNull();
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
    expect(aggregateUrls()).toContain('/budget-lines/summary/aggregate');
    await previewed();
  });

  it('opens with the real grid and its group titles, and keeps them when a part leaves the grid', async () => {
    grid.real = true;
    // The settings come from the API, as on screen: the grid's columns change once they are read.
    hooks.real = true;
    get.mockImplementation(async (url: string) => {
      if (url === '/budget-columns') return { data: DEFAULT_BUDGET_COLUMNS };
      if (url === '/freeze-states') return { data: freezeSummary(false) };
      return { data: RULE };
    });
    const { container } = renderPage();
    await previewed();
    const titles = () => [...container.querySelectorAll('.ag-header-group-text')].map((title) => title.textContent).filter(Boolean);
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(titles()[0]).toContain('operations.copyBudget.grid.amountsSameColumn');
    expect(titles()[1]).toContain('operations.copyBudget.grid.allocations');
    // The grid's columns change: AG Grid draws its header rows again.
    fireEvent.click(checkbox('allocations')!);
    await waitFor(() => expect(titles()).toHaveLength(1));
    await previewed();
  });

  it('lets the keyboard go through every title of the real grid with Tab and Shift+Tab, groups included', async () => {
    grid.real = true;
    hooks.real = true;
    get.mockImplementation(async (url: string) => {
      if (url === '/budget-columns') return { data: DEFAULT_BUDGET_COLUMNS };
      if (url === '/freeze-states') return { data: freezeSummary(false) };
      return { data: RULE };
    });
    // A window where every column fits: nothing pinned, as at 1,380 px.
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1300 });
    try {
      const { container } = renderPage();
      await previewed();
      await waitFor(() => expect(container.querySelectorAll('.ag-header-group-cell-with-group')).toHaveLength(2));
      expect(container.querySelectorAll('.ag-pinned-left-header .ag-header-cell')).toHaveLength(0);
      // The rows of titles and of totals scroll with the lines, never on their own: a browser puts a box
      // that scrolls by itself in the Tab order, and Tab from that box fails in AG Grid's header.
      for (const box of container.querySelectorAll('.ag-header-viewport, .ag-floating-top-viewport, .ag-floating-bottom-viewport')) {
        expect(getComputedStyle(box).overflowX).toBe('hidden');
      }
      const walk = walkGridHeader(container);
      expect(walk.errors).toEqual([]);
      expect(walk.reached).toBeGreaterThan(10);
    } finally {
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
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
    await previewed();
    expect([...new Set(get.mock.calls.map(([url]) => url))].sort()).toEqual(['/allocation-rules/active', '/budget-columns', '/freeze-states']);
    expect(get.mock.calls.filter(([url]) => url === '/allocation-rules/active')).toHaveLength(2);
    expect([...new Set(post.mock.calls.map(([url]) => url))].sort()).toEqual([COPY_URL, '/budget-lines/summary/aggregate']);
    expect(copyCalls()).toHaveLength(1);
  });

  it('hides and unticks the allocations within one year, and ticks them again between two years', async () => {
    renderPage();
    await previewed();
    fireEvent.click(checkbox('allocations')!);
    expect(checkbox('allocations')).not.toBeChecked();
    // Within one year, the copy goes to another column.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'operations.copyBudget.sourceColumn' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ops:operations.budgetColumns.followUp' }));
    await pickYear('destinationYear', Y);
    expect(checkbox('allocations')).toBeNull();
    await waitFor(() => expect(lastCopyCall()).toMatchObject({ sourceYear: Y, destinationYear: Y, allocations: false }));

    await pickYear('destinationYear', Y + 2);
    expect(checkbox('allocations')).toBeChecked();
  });

  it('opens with the amounts unticked from the former allocation copy, and previews the allocations only', async () => {
    renderPage('/ops/operations/copy-budget?amounts=0');
    expect(checkbox('amounts')).not.toBeChecked();
    expect(checkbox('allocations')).toBeChecked();
    expect(screen.queryByRole('combobox', { name: 'operations.copyBudget.sourceColumn' })).toBeNull();
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(copyCalls()[0]).toMatchObject({ scope: 'all', amounts: null, allocations: true });
    // The page's order, the allocations alone.
    await previewed();
    expect(within(screen.getByTestId('grid')).getAllByRole('row').slice(1).map((row) => row.dataset.testid)).toEqual(['row-c-1', 'row-o-1']);
    expect(screen.getByText([
      sentence('operations.copyBudget.bilan.allocationsReplacing', { count: 1, replaced: 1, year: Y + 1 }),
      sentence('operations.copyBudget.bilan.notCopied', { count: 1 }),
      'operations.copyBudget.confirmUndoWarning',
    ].join(' '))).toBeInTheDocument();
  });

  it('asks for a part in place of the summary when none is ticked, and keeps Copy off', async () => {
    renderPage('/ops/operations/copy-budget?amounts=0');
    await previewed();
    await pickYear('destinationYear', Y);
    expect(screen.getByText('operations.copyBudget.chooseParts')).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
    expect(screen.queryByTestId('grid')).toBeNull();
    expect(copyCalls()).toHaveLength(1);
  });

  it('says in one sentence beside the pill what the copy will do, the lines left aside included', async () => {
    renderPage();
    const summary = await screen.findByText(BILAN);
    expect(summary).toHaveAttribute('aria-live', 'polite');
    expect(summary.parentElement!.parentElement).toContainElement(button('copy'));
    expect(screen.queryByRole('table', { name: /preview/i })).toBeNull();
    // No blocks of numbers, no banner for what the filters and the lines say.
    expect(screen.queryByText(/totalLines|amountsToCopy|existingAmounts|existingAllocations|methodsReplaced/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows every line at once with the same columns from the first load, and says it calculates without moving', async () => {
    let answer: (value: unknown) => void = () => undefined;
    operation.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    renderPage();
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
    const ids = [
      'name', 'nature', 'sourceValue', 'destinationValue', 'afterValue', 'amountsStatus',
      'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus',
    ];
    expect(gridIds()).toEqual(ids);
    expect(grid.props.loading).toBe(true);
    // No image yet: the lines come with the copy's answer on them, never without it.
    expect(grid.props.rowData).toEqual([]);
    expectWaitWord();
    expect(button('copy')).toBeDisabled();
    await act(async () => { answer({ data: preview() }); });
    await previewed();
    expect(gridIds()).toEqual(ids);
    expect(grid.props.loading).toBe(false);
    expect(grid.props.rowData).toHaveLength(2);
    expect(cell(screen.getByTestId('row-c-1'), 'afterValue')).toBe('300');
  });

  it('filters the lines by effect, each filter a pressed button named with its count, an empty group hidden', async () => {
    renderPage();
    await screen.findByText(BILAN);
    expect(filter('operations.effects.all 2')).toHaveAttribute('aria-pressed', 'true');
    // Licences replaces its automatic allocation; Servers is left as it is; none is only copied, none fails.
    expect(screen.queryByRole('button', { name: /effects\.copy / })).toBeNull();
    expect(screen.queryByRole('button', { name: /effects\.error / })).toBeNull();
    fireEvent.click(filter('operations.copyBudget.effects.replace 1'));
    expect(filter('operations.copyBudget.effects.replace 1')).toHaveAttribute('aria-pressed', 'true');
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['o-1']);
    fireEvent.click(filter('operations.copyBudget.effects.skip 1'));
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['c-1']);
    fireEvent.click(filter('operations.effects.all 2'));
    expect(grid.props.rowData).toHaveLength(2);
  });

  it('gives each line its effect: the reason of a line left aside on the line, in grey, a changed value in bold', async () => {
    renderPage();
    await previewed();
    const licences = screen.getByTestId('row-o-1');
    const servers = screen.getByTestId('row-c-1');
    await waitFor(() => expect(within(licences).getByText('operations.copyBudget.prorated')).toBeInTheDocument());
    const link = within(licences).getByRole('link', { name: 'Licences' });
    expect(link).toHaveAttribute('href', '/ops/budget/BL-1');
    expect(link).toHaveAttribute('target', '_blank');
    // The line's own number, never the CPX number the CAPEX list shows.
    expect(within(servers).getByRole('link', { name: 'Servers' })).toHaveAttribute('href', '/ops/budget/BL-500001');
    expect(cell(servers, 'nature')).toBe('operations.scope.capex');
    // The reason in a few words on the line, its sentence in a tooltip.
    expect(cell(licences, 'amountsStatus')).toBe('operations.copyBudget.gridStatus.toCopy');
    expect(cell(servers, 'amountsStatus')).toBe('operations.copyBudget.gridStatus.destinationFilled');
    expect(tooltip('c-1', 'amountsStatus')).toBe('operations.copyBudget.status.destinationFilled');
    expect(cell(licences, 'allocationSource')).toBe('ops:opex.allocations.headcount');
    expect(cell(licences, 'allocationCurrent')).toBe('ops:opex.allocations.itUsers');
    expect(cell(licences, 'allocationAfter')).toBe('ops:opex.allocations.headcount');
    expect(cell(servers, 'allocationSource')).toBe('ops:opex.allocations.manualByPct');
    expect(tooltip('o-1', 'allocationsStatus')).toBe('operations.copyBudget.status.replaces {"method":"ops:opex.allocations.itUsers"}');
    expect(cell(servers, 'allocationsStatus')).toBe(`operations.copyBudget.gridStatus.destinationAllocation {"year":${Y + 1}}`);
    expect(tooltip('c-1', 'allocationsStatus')).toBe(`operations.copyBudget.status.destinationAllocation {"year":${Y + 1}}`);
    // The line left as it is in grey; the value the copy changes in bold, the one it keeps not.
    expect(rowStyle('c-1')).toMatchObject({ color: expect.any(String) });
    expect(rowStyle('o-1')).toBeUndefined();
    const after = gridById().afterValue;
    const data = (id: string) => grid.props.rowData.find((row: any) => row.id === id);
    expect(after.cellStyle({ data: data('o-1') })).toMatchObject({ fontWeight: 500 });
    expect(after.cellStyle({ data: data('c-1') })).toMatchObject({ fontWeight: 400 });
  });

  it('counts a line the copy leaves out as not copied, says why on the line, and counts it in the result', async () => {
    // A line ended before the destination year: the table lists it, the copy does not answer it.
    const endedLine = { id: 'o-2', nature: 'opex', item_number: 2, line_number: 2, product_name: 'Old support', versions: { [`y${Y}`]: slot(Y, 500) } };
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([opexLine, capexLine, endedLine], body) };
      return operation(url, body);
    });
    renderPage();
    await previewed();
    const ended = await screen.findByTestId('row-o-2');
    await waitFor(() => expect(cell(ended, 'amountsStatus')).toBe(`operations.copyBudget.gridStatus.notValid {"year":${Y + 1}}`));
    expect(screen.getByText(new RegExp(`bilan\\.notCopied \\{"count":2\\}`))).toBeInTheDocument();
    expect(filter('operations.copyBudget.effects.skip 2')).toBeInTheDocument();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toContain(`operations.copyBudget.summary.leftOut {"count":1,"year":${Y + 1}}`));
    expect(result().textContent).toContain('operations.copyBudget.summary.done {"count":3}');
  });

  it('says the amounts written over others, and the line that replaces them', async () => {
    operation.mockImplementation(async (_url: string, body: any) => {
      const answer = preview(body.dryRun);
      // With Overwrite, Servers is copied over its 300.
      answer.summary.amounts = { totalItems: 2, processed: 2, skipped: 0, errors: 0 };
      Object.assign(answer.results[1].amounts, { skipped: false, skip: null, newValue: 9000 });
      Object.assign(answer.results[1].allocations, { action: 'copy' });
      return { data: answer };
    });
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await previewed();
    expect(screen.getByText(new RegExp(`^operations\\.copyBudget\\.bilan\\.amountsReplacing \\{"count":2,"replaced":1,`))).toBeInTheDocument();
    expect(cell(screen.getByTestId('row-c-1'), 'amountsStatus')).toBe('operations.copyBudget.gridStatus.replaces');
    expect(tooltip('c-1', 'amountsStatus')).toBeUndefined();
    // Both lines replace something: one effect, no filters.
    expect(screen.queryByRole('button', { name: /operations\.copyBudget\.effects\./ })).toBeNull();

    fireEvent.click(button('copy'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    const shown = render(<>{confirm.mock.calls[0][0].message}</>);
    expect(shown.getByText('operations.copyBudget.confirmAmounts {"count":2}')).toBeInTheDocument();
    expect(shown.getByText('operations.copyBudget.confirmAllocations {"count":2}')).toBeInTheDocument();
    expect(shown.getByText('operations.copyBudget.confirmReplaced {"count":1}')).toBeInTheDocument();
    expect(shown.getByText('operations.copyBudget.confirmUndoWarning')).toBeInTheDocument();
  });

  it('totals the amounts per currency at the foot of the grid, never adding two currencies, and follows the filter', async () => {
    const eur = { ...opexLine, currency: 'EUR', versions: { [`y${Y}`]: slot(Y, 1204.8) } };
    const usd = { ...capexLine, currency: 'USD' };
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([eur, usd], body) };
      return operation(url, body);
    });
    localeState.value = 'fr';
    let answer: (value: unknown) => void = () => undefined;
    operation.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    renderPage();
    const totals = () => [...screen.getByTestId('grid').querySelectorAll('tfoot tr')].map((row) => (
      ['name', 'sourceValue', 'destinationValue', 'afterValue'].map((col) => row.querySelector(`[data-col="${col}"]`)?.textContent)
    ));
    // Before the preview answers, no line and no total: they come with the answer.
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(totals()).toEqual([]);
    await act(async () => { answer({ data: preview() }); });
    await previewed();
    expect(totals()).toEqual([
      ['operations.footerTotal {"currency":"EUR"}', '1 204,80', '0', '1 200'],
      ['operations.footerTotal {"currency":"USD"}', '9 000', '300', '300'],
    ]);
    // The totals of the lines the filter keeps.
    fireEvent.click(filter('operations.copyBudget.effects.skip 1'));
    expect(totals()).toEqual([['operations.footerTotal {"currency":"USD"}', '9 000', '300', '300']]);
    // A total is no line: no status, no method, no grey.
    const foot = screen.getByTestId('grid').querySelector('tfoot tr')!;
    expect(cell(foot as HTMLElement, 'amountsStatus')).toBe('');
    expect(cell(foot as HTMLElement, 'allocationSource')).toBe('');
  });

  it('calculates again on each option change, waits for a pause in the percentage, and ignores an answer that comes late', async () => {
    localeState.value = 'fr';
    let late: (value: unknown) => void = () => undefined;
    operation.mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }));
    renderPage();
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    expect(copyCalls()[1]).toMatchObject({ overwrite: true, dryRun: true });
    await previewed();
    // The first answer, for the former options, arrives last: it is not shown.
    const changed = preview();
    changed.results[0].amounts.newValue = 4242;
    await act(async () => { late({ data: changed }); });
    expect(cell(screen.getByTestId('row-o-1'), 'afterValue')).toBe('1 200');

    // Typed in French, one character at a time: one preview, once the typing pauses.
    const input = screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement;
    typeOver(input, '12,5');
    expect(input).toHaveValue('12,5');
    expect(button('copy')).toBeDisabled();
    await waitFor(() => expect(copyCalls()).toHaveLength(3));
    expect(copyCalls()[2]).toMatchObject({ amounts: { percentageIncrease: 12.5 } });
    await previewed();
    expect(copyCalls()).toHaveLength(3);
  });

  it('says a failed preview in place of the summary, and tries again', async () => {
    operation.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
    renderPage();
    const retry = await screen.findByRole('button', { name: 'common:buttons.retry' });
    expect(screen.getByText(/operations\.copyBudget\.previewFailed/)).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
    expect(result().textContent).toBe('');
    fireEvent.click(retry);
    expect(await screen.findByText(BILAN)).toBeInTheDocument();
    expect(copyCalls()).toHaveLength(2);
    expect(alert).not.toHaveBeenCalled();
  });

  it('ignores a failed preview that answers after an option changed', async () => {
    let fail: (error: unknown) => void = () => undefined;
    operation.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    renderPage();
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    await act(async () => { fail(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' })); });
    await previewed();
    expect(screen.queryByText(/previewFailed/)).toBeNull();
  });

  it('copies after confirmation, then shows what it did in the grid until an option changes', async () => {
    renderPage();
    await previewed();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    // The question names what is copied, and its button repeats the verb in the danger colour.
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toMatchObject({
      title: `operations.copyBudget.confirmTitleWithAllocations {"sourceColumn":"${budgetColumn}","sourceYear":${Y},"destinationColumn":"${budgetColumn}","destinationYear":${Y + 1}}`,
      confirmLabel: 'operations.copyBudget.copy',
      cancelLabel: 'common:buttons.cancel',
      intent: 'danger',
    });
    expect(button('copy').className).toMatch(/danger/i);
    expect(copyCalls()[1]).toMatchObject({ scope: 'all', dryRun: false, allocations: true, amounts: { acceptCalendarChanges: false } });
    // The result under the summary, beside the pill; the grid as the copy answered it.
    await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
    expect(result().textContent).not.toContain('bulkEdit.toCheck');
    expect(result().parentElement!.parentElement).toContainElement(button('copy'));
    expect(screen.queryByText(BILAN)).toBeNull();
    const after = screen.getByTestId('row-o-1');
    expect(cell(after, 'amountsStatus')).toBe('operations.copyBudget.gridStatus.copied');
    expect(cell(after, 'afterValue')).toBe('1 260');
    expect(cell(after, 'allocationsStatus')).toBe('operations.copyBudget.gridStatus.copied');
    expect(filter('operations.copyBudget.effects.copyDone 1')).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
    // The table shows what the copy did: no preview runs over it, and its export (a preview) is held.
    expect(exportButton.props.disabled).toBe(true);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(copyCalls()).toHaveLength(2);
    expect(alert).not.toHaveBeenCalled();

    // Another option: the result goes and a new preview comes.
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await waitFor(() => expect(copyCalls()).toHaveLength(3));
    await previewed();
    expect(result().textContent).toBe('');
    expect(cell(screen.getByTestId('row-o-1'), 'amountsStatus')).toBe('operations.copyBudget.gridStatus.toCopy');
  });

  it('names the amounts only, or the allocations only, in the question', async () => {
    renderPage('/ops/operations/copy-budget?amounts=0');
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
    await previewed();
    // The preview writes nothing: it never says it.
    expect(screen.queryByText(/bulkEdit\.toCheck/)).toBeNull();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toContain('common:bulkEdit.toCheck {"count":2}'));
  });

  it('hands the server export the parameters of the preview, beside the options', async () => {
    renderPage();
    await previewed();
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

  it('turns the controls off while the copy runs', async () => {
    let finish: (value: unknown) => void = () => undefined;
    renderPage();
    await previewed();
    operation.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'operations.copyBudget.processing' })).toBeDisabled());
    for (const tab of screen.getAllByRole('tab')) expect(tab).toBeDisabled();
    for (const name of ['sourceYear', 'destinationYear', 'sourceColumn', 'destinationColumn']) {
      expect(screen.getByRole('combobox', { name: `operations.copyBudget.${name}` })).toHaveAttribute('aria-disabled', 'true');
    }
    expect(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' })).toBeDisabled();
    for (const name of ['amounts', 'allocations', 'overwrite']) {
      expect(screen.getByRole('checkbox', { name: `operations.copyBudget.${name}` })).toBeDisabled();
    }
    await act(async () => { finish({ data: done() }); });
    await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
    expect(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' })).toBeEnabled();
  });

  it('writes the server refusal beside the pill, in the danger colour, and keeps the preview', async () => {
    renderPage();
    await previewed();
    operation.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 409'), {
      isAxiosError: true,
      response: { status: 409, data: { statusCode: 409, error: 'Conflict', code: 'operation_running', message: 'Another budget operation is running.' } },
    }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toMatch(/^errors:operation_running /));
    expect(result().textContent).not.toContain('copyUnknown');
    // The preview stays: nothing was written.
    expect(screen.getByText(BILAN)).toBeInTheDocument();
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

  it('says the result is unknown after a timeout, reads the budget again and previews it again', async () => {
    renderPage();
    await previewed();
    const aggregatesBefore = aggregateUrls().length;
    operation.mockRejectedValueOnce(Object.assign(new Error('timeout of 120000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toBe('operations.copyBudget.copyUnknown'));
    // The budget is read again (the copy may have been saved), and a new preview runs on it.
    await waitFor(() => expect(aggregateUrls().length).toBeGreaterThan(aggregatesBefore));
    await waitFor(() => expect(copyCalls()).toHaveLength(3));
    expect(copyCalls()[2]).toMatchObject({ dryRun: true });
    await previewed();
    expect(result().textContent).toBe('operations.copyBudget.copyUnknown');

    // A 5xx without the server's refusal is no better known.
    operation.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 524'), { isAxiosError: true, response: { status: 524, data: '' } }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(copyCalls()).toHaveLength(5));
    expect(result().textContent).toBe('operations.copyBudget.copyUnknown');
    expect(alert).not.toHaveBeenCalled();
  });

  it('says the copy is done without its table when the options changed meanwhile', async () => {
    let finish: (value: unknown) => void = () => undefined;
    renderPage();
    await previewed();
    operation.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('copy'));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    // The percentage changes before the answer comes back, and the pause passes.
    typeOver(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement, '5');
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    await act(async () => { finish({ data: done() }); });
    await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
    expect(result().textContent).not.toContain('leftOut');
    // The grid belongs to the new options: it shows their preview, not the copy.
    await waitFor(() => expect(lastCopyCall()).toMatchObject({ dryRun: true, amounts: { percentageIncrease: 5 } }));
    await previewed();
    expect(cell(screen.getByTestId('row-o-1'), 'amountsStatus')).toBe('operations.copyBudget.gridStatus.toCopy');
  });

  it('reads and previews the CAPEX lines alone from the CAPEX tab, without the type column', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await waitFor(() => expect(aggregateUrls()).toContain('/capex-items/summary/aggregate'));
    expect(await screen.findByRole('link', { name: 'Servers' })).toHaveAttribute('href', '/ops/budget/BL-500001');
    expect(screen.queryByRole('columnheader', { name: 'budget.type' })).toBeNull();
    await waitFor(() => expect(lastCopyCall()).toMatchObject({ scope: 'capex' }));
  });

  it('names the frozen type in All, previews nothing and keeps the copy off', async () => {
    frozen.capex = true;
    renderPage();
    expect(await screen.findByText(/operations\.copyBudget\.frozenNatureError .*"nature":"operations\.scope\.capex"/)).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
    expect(exportButton.props.disabled).toBe(true);
    expect(screen.queryByText('operations.calculating')).toBeNull();
    expect(copyCalls()).toHaveLength(0);
    // OPEX alone is not frozen.
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.opex' }));
    await waitFor(() => expect(copyCalls()).toHaveLength(1));
    expect(copyCalls()[0]).toMatchObject({ scope: 'opex' });
  });

  it('asks to confirm a calendar change before the copy', async () => {
    const withIssue = preview();
    withIssue.results[0].amounts.calendarIssues = [{ line: 'Consultant', lineNumber: 1, calendar: 'Custom', kind: 'missing' }] as never;
    operation.mockResolvedValueOnce({ data: withIssue });
    renderPage();
    const accept = await screen.findByRole('checkbox', { name: 'operations.copyBudget.acceptCalendarChanges' });
    expect(button('copy')).toBeDisabled();
    fireEvent.click(accept);
    expect(button('copy')).toBeEnabled();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    expect(copyCalls()[1]).toMatchObject({ amounts: { acceptCalendarChanges: true } });
  });

  it('holds the calendar question inactive while the page waits, until the grid has drawn the next image', async () => {
    operation.mockImplementation(async (_url: string, body: any) => {
      const answer = preview(body.dryRun);
      answer.results[0].amounts.calendarIssues = [{ line: 'Consultant', lineNumber: 1, calendar: 'Custom', kind: 'missing' }] as never;
      return { data: answer };
    });
    let answer: (value: unknown) => void = () => undefined;
    renderPage();
    const accept = () => screen.getByRole('checkbox', { name: 'operations.copyBudget.acceptCalendarChanges' });
    await waitFor(() => expect(accept()).toBeEnabled());
    const read = operation.getMockImplementation()!;
    operation.mockImplementationOnce((url: string, body: any) => new Promise((resolve) => { answer = () => resolve(read(url, body)); }));
    drawn.held = true;
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    // The preview is read: the question of the image before stays, inactive.
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    expect(accept()).toBeDisabled();
    // The answer is there, the grid has not drawn it yet: still inactive.
    await act(async () => { answer(undefined); });
    await waitFor(() => expect(drawn.waiting.length).toBeGreaterThan(0));
    expect(grid.props.loading).toBe(true);
    expect(accept()).toBeDisabled();
    drawn.held = false;
    await act(async () => { drawn.waiting.splice(0).forEach((say) => say()); });
    await waitFor(() => expect(accept()).toBeEnabled());
  });

  it('refuses a preview whose allocation rules refuse lines, says so above the summary and filters them', async () => {
    operation.mockImplementationOnce(async () => {
      const answer = preview();
      Object.assign(answer.results[0].allocations, { action: 'error', error: 'Rule refused' });
      return { data: answer };
    });
    renderPage();
    expect(await screen.findByText('operations.copyBudget.summary.errors {"count":1}')).toBeInTheDocument();
    expect(filter('operations.copyBudget.effects.error 1')).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
  });

  it('offers nothing when the budget columns cannot be read', () => {
    columnsState.failed = true;
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('operations.copyBudget.loadError');
    expect(screen.queryByRole('button', { name: 'operations.copyBudget.copy' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('offers nothing when the freeze of the destination year cannot be read', () => {
    frozen.failed = true;
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('operations.copyBudget.loadError');
    expect(screen.queryByRole('button', { name: 'operations.copyBudget.copy' })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('gives the line type tabs the height of a field, so their label lines up with the others', async () => {
    renderPage();
    await previewed();
    const tabs = screen.getByRole('tablist').closest('.MuiTabs-root') as HTMLElement;
    expect(getComputedStyle(tabs.parentElement!).height).toBe('32px');
  });

  it('gives the line name the free width of the grid and sorts it first by the source amount on the column', async () => {
    renderPage();
    fireEvent.click(checkbox('allocations')!);
    await previewed();
    expect(gridIds()).toEqual(['name', 'nature', 'sourceValue', 'destinationValue', 'afterValue', 'amountsStatus']);
    act(() => grid.props.onGridSizeChanged({ clientWidth: 880, clientHeight: 0 }));
    const defs = gridById();
    // The type and the amounts keep the width their texts need; the line takes the room left.
    for (const id of ['nature', 'sourceValue', 'destinationValue', 'afterValue']) expect(defs[id].width).toBe(defs[id].minWidth);
    expect(defs.sourceValue.minWidth).toBe(88);
    expect(gridColumns().reduce((sum, col) => sum + col.width, 0) + 2).toBe(880);
    expect(defs.name.width).toBeGreaterThan(200);
    // The first sort is the column's own, as a grid `initialState` would not follow the columns' widths.
    expect(defs.sourceValue).toMatchObject({ initialSort: 'desc' });
    expect(grid.props.initialState).toBeUndefined();
    expect(grid.props.autoSizeStrategy).toBeUndefined();
  });

  it('holds every column of the grid within the content area, from the first load to the copy', async () => {
    renderPage();
    await previewed();
    // Both parts, both types: the ten columns of the worst case.
    expect(gridIds()).toEqual([
      'name', 'nature', 'sourceValue', 'destinationValue', 'afterValue', 'amountsStatus',
      'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus',
    ]);
    expectColumnsFit(GRID_AT_1440);
    expectTextsWrap(['allocationSource', 'allocationCurrent', 'allocationAfter']);
    // The grid and its filters take the content area's width, outside the page's frame.
    expect(pageFrame()).toContainElement(button('copy'));
    expect(pageFrame()).not.toContainElement(screen.getByTestId('grid'));
    expect(pageFrame()).not.toContainElement(filter('operations.effects.all 2'));
    // The smallest widths come from the texts: the line's 200 px, an amount's 88 px at least.
    const before = gridById();
    expect(before.name.minWidth).toBe(200);
    for (const id of ['sourceValue', 'destinationValue', 'afterValue']) expect(before[id].minWidth).toBeGreaterThanOrEqual(88);
    // Two groups; under them the titles drop the words of their group.
    expect(gridGroups()).toEqual([
      'name', 'nature',
      { group: `operations.copyBudget.grid.amountsSameColumn {"column":"${budgetColumn}","sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['sourceValue', 'destinationValue', 'afterValue', 'amountsStatus'] },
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
    // Two columns: the group names both.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'operations.copyBudget.sourceColumn' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ops:operations.budgetColumns.followUp' }));
    await waitFor(() => expect(grid.props.columnDefs[2].headerName).toBe(
      `operations.copyBudget.grid.amountsOtherColumn {"sourceColumn":"ops:operations.budgetColumns.followUp","sourceYear":${Y},"destinationColumn":"${budgetColumn}","destinationYear":${Y + 1}}`,
    ));
    await previewed();
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
    expect(gridIds()).toHaveLength(10);
    expectColumnsFit(GRID_AT_1440);
  });

  it('holds the columns of one part within the grid of a 1,024 px window, with or without the type', async () => {
    renderPage();
    // The amounts alone.
    fireEvent.click(checkbox('allocations')!);
    await previewed();
    expect(gridIds()).toEqual(['name', 'nature', 'sourceValue', 'destinationValue', 'afterValue', 'amountsStatus']);
    expectColumnsFit(GRID_AT_1024);
    expectTextsWrap([]);
    expect(gridGroups()).toEqual([
      'name', 'nature',
      { group: `operations.copyBudget.grid.amountsSameColumn {"column":"${budgetColumn}","sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['sourceValue', 'destinationValue', 'afterValue', 'amountsStatus'] },
    ]);

    // The allocations alone.
    fireEvent.click(checkbox('allocations')!);
    fireEvent.click(checkbox('amounts')!);
    await waitFor(() => expect(gridIds()).toEqual(['name', 'nature', 'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus']));
    await previewed();
    expectColumnsFit(GRID_AT_1024);
    expectTextsWrap(['allocationSource', 'allocationCurrent', 'allocationAfter']);
    expect(gridGroups()).toEqual([
      'name', 'nature',
      { group: `operations.copyBudget.grid.allocations {"sourceYear":${Y},"destinationYear":${Y + 1}}`, columns: ['allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus'] },
    ]);

    // One type: no type column.
    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await waitFor(() => expect(aggregateUrls()).toContain('/capex-items/summary/aggregate'));
    await screen.findByRole('link', { name: 'Servers' });
    expect(gridIds()).toEqual(['name', 'allocationSource', 'allocationCurrent', 'allocationAfter', 'allocationsStatus']);
    expectColumnsFit(GRID_AT_1024);
  });

  it('keeps the line name on the left and the grid within the screen when its columns do not fit', async () => {
    renderPage();
    await previewed();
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
  it('shows every line again when the chosen effect has no line left after a copy whose result is unknown', async () => {
    renderPage();
    await previewed();
    fireEvent.click(filter('operations.copyBudget.effects.replace 1'));
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['o-1']);
    operation.mockRejectedValueOnce(Object.assign(new Error('timeout of 120000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' }));
    // The copy was saved after all: Licences now holds the copied amount and its allocation.
    operation.mockImplementation(async (_url: string, body: any) => {
      const answer = preview(body.dryRun);
      Object.assign(answer.results[0].amounts, { currentDestinationValue: 1200, destinationHasAmounts: true, newValue: 1200, skipped: true, skip: 'destination_filled' });
      Object.assign(answer.results[0].allocations, { action: 'skip_destination_has_data' });
      return { data: answer };
    });
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toBe('operations.copyBudget.copyUnknown'));
    expect(await screen.findByText('operations.copyBudget.bilan.nothing')).toBeInTheDocument();
    expect(grid.props.rowData).toHaveLength(2);
  });

  it('judges a column copied onto itself on screen: nothing is sent, one sentence says why, the lines stay', async () => {
    renderPage();
    await previewed();
    await pickYear('destinationYear', Y);
    expect(await screen.findByText('operations.copyBudget.sameColumn')).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'common:buttons.retry' })).toBeNull();
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(copyCalls()).toHaveLength(1);
    expect(grid.props.rowData).toHaveLength(2);
    expect(cell(screen.getByTestId('row-o-1'), 'amountsStatus')).toBe('');
  });

  it('judges a percentage of -100 or less on screen, as the server does', async () => {
    renderPage();
    await previewed();
    typeOver(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement, '-100');
    expect(await screen.findByText('operations.copyBudget.percentageTooLow')).toBeInTheDocument();
    expect(button('copy')).toBeDisabled();
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    expect(copyCalls()).toHaveLength(1);
    // Above -100, the preview runs once the pause is over, and only for the value typed: no refused value is sent.
    typeOver(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement, '-99,5');
    expect(screen.queryByText('operations.copyBudget.percentageTooLow')).toBeNull();
    expectWaitWord();
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    await previewed();
    expect(copyCalls().map((call: any) => call.amounts.percentageIncrease)).toEqual([0, -99.5]);
  });

  it('never shows the server sentence of a refused preview, and offers no retry of a refusal', async () => {
    operation.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 400'), {
      isAxiosError: true,
      response: { status: 400, data: { statusCode: 400, message: 'sourceColumn must be one of budget, revision.' } },
    }));
    renderPage();
    expect(await screen.findByText('operations.previewRefused')).toBeInTheDocument();
    expect(screen.queryByText(/must be one of/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.retry' })).toBeNull();
    expect(button('copy')).toBeDisabled();
  });

  it('keeps the lines under Calculating while another year is read and previewed, with their titles, and holds the summary and Copy meanwhile', async () => {
    renderPage();
    await previewed();
    const titles = () => gridGroups().map((col: any) => col.group).filter(Boolean);
    const before = titles();
    expect(before.join(' ')).toContain(`"destinationYear":${Y + 1}`);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    post.mockImplementation(async (url: string, body: any) => {
      await gate;
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([opexLine, capexLine], body) };
      return operation(url, body);
    });
    await pickYear('destinationYear', Y + 2);
    await waitFor(() => expect(post.mock.calls.some(([url, body]) => url === COPY_URL && body.destinationYear === Y + 2)).toBe(true));
    // The lines of the former year stay, without their effect, under "Calculating…".
    expect(grid.props.rowData.map((row: any) => row.id).sort()).toEqual(['c-1', 'o-1']);
    expect(grid.props.loading).toBe(true);
    expectWaitWord();
    expect(screen.queryByText(BILAN)).toBeNull();
    // The group titles name the years of the lines shown, and change with them.
    expect(titles()).toEqual(before);
    // The filters keep their place, inactive, until the answer.
    expect(filter('operations.effects.all 2')).toBeDisabled();
    expect(button('copy')).toBeDisabled();
    // The former lines answer other options: no export of them.
    expect(exportButton.props.disabled).toBe(true);
    await act(async () => { release(); });
    await previewed();
    expect(grid.props.loading).toBe(false);
    expect(exportButton.props.disabled).toBe(false);
    expect(titles().join(' ')).toContain(`"destinationYear":${Y + 2}`);
  });


  it('keeps the last complete image, titles included, until the next one, the allocations tick too', async () => {
    renderPage();
    await previewed();
    const groupsOf = (columnDefs: any[]) => columnDefs.filter((col: any) => col.children).map((col: any) => col.headerName.split(' ')[0]);
    const groups = () => groupsOf(grid.props.columnDefs);
    expect(groups()).toEqual(['operations.copyBudget.grid.amountsSameColumn', 'operations.copyBudget.grid.allocations']);
    // Ticked or not, the allocations need no new read of the lines; the image on screen stays, entire, under
    // the wait, until the preview of these options answers.
    const reads = aggregateUrls().length;
    fireEvent.click(checkbox('allocations')!);
    expect(grid.props.loading).toBe(true);
    expect(groups()).toEqual(['operations.copyBudget.grid.amountsSameColumn', 'operations.copyBudget.grid.allocations']);
    expect(aggregateUrls()).toHaveLength(reads);
    await previewed();
    expect(groups()).toEqual(['operations.copyBudget.grid.amountsSameColumn']);
    // The same year on both sides ticks the allocations again; the lines of that year are read meanwhile.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    post.mockImplementation(async (url: string, body: any) => {
      await gate;
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([opexLine, capexLine], body) };
      return operation(url, body);
    });
    grid.frames = [];
    await pickYear('destinationYear', Y);
    // The same column in the same year: refused on screen, nothing to wait for; the lines kept are those of
    // two years without their allocations, so no allocations group over them.
    expect(await screen.findByText('operations.copyBudget.sameColumn')).toBeInTheDocument();
    expect(grid.props.loading).toBe(false);
    expect(groups()).toEqual(['operations.copyBudget.grid.amountsSameColumn']);
    await act(async () => { release(); });
    expect(grid.frames.map((frame) => groupsOf(frame.columnDefs)).filter((frame) => frame.includes('operations.copyBudget.grid.allocations'))).toEqual([]);
    expect(groups()).toEqual(['operations.copyBudget.grid.amountsSameColumn']);
  });

  it('keeps the former image entire while the lines of new options are read, when the preview answers first', async () => {
    renderPage();
    await previewed();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    // Only the lines wait: the preview of the new year answers at once.
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') {
        await gate;
        return { data: fakeAggregate([opexLine, capexLine], body) };
      }
      return operation(url, body);
    });
    await pickYear('destinationYear', Y + 2);
    await waitFor(() => expect(post.mock.calls.some(([url, body]) => url === COPY_URL && body.destinationYear === Y + 2)).toBe(true));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
    expect(grid.props.loading).toBe(true);
    // The former image stays whole, its answer on its own lines and under its own titles: no answer of the
    // new options goes over them.
    const amountsTitle = () => grid.props.columnDefs.find((col: any) => col.groupId === 'amounts').headerName;
    expect(amountsTitle()).toContain(`"destinationYear":${Y + 1}`);
    const row = grid.props.rowData.find((line: any) => line.id === 'o-1');
    expect(row.answered).toBe(true);
    expect(gridById().amountsStatus.valueGetter({ data: row })).not.toBe('');
    expect(gridById().afterValue.valueGetter({ data: row })).toBe(1200);
    await act(async () => { release(); });
    await previewed();
    expect(amountsTitle()).toContain(`"destinationYear":${Y + 2}`);
  });

  it('shows the amounts before and after the copy it just did, once the budget is read again', async () => {
    renderPage();
    await previewed();
    // The budget read after the copy holds the copied amount.
    const copied = { ...opexLine, versions: { ...opexLine.versions, [`y${Y + 1}`]: slot(Y + 1, 1260) } };
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') return { data: fakeAggregate([copied, capexLine], body) };
      return operation(url, body);
    });
    const reads = aggregateUrls().length;
    fireEvent.click(button('copy'));
    await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
    expect(aggregateUrls().length).toBeGreaterThan(reads);
    // "Current" stays what the copy replaced, "After" what it wrote, in bold.
    const row = grid.props.rowData.find((line: any) => line.id === 'o-1');
    expect(row.destinationValue).toBe(0);
    expect(gridById().afterValue.cellStyle({ data: row }).fontWeight).toBe(500);
    const total = grid.props.pinnedBottomRowData[0];
    expect(total.destinationValue).toBe(300);
    expect(total.afterTotal).toBe(1560);
  });


  it('never draws Copy on over options it has not previewed, after a change or the pause in the percentage', async () => {
    renderPage();
    await previewed();
    // Off from the first drawing after the change until the new preview answers, never on in between.
    const offThenOn = () => {
      const frames = panelFrames.current.map((disabled) => (disabled ? 'off' : 'on'));
      expect(frames[0]).toBe('off');
      expect(frames.slice(frames.indexOf('on'))).not.toContain('off');
    };
    panelFrames.current = [];
    fireEvent.click(checkbox('overwrite')!);
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    await previewed();
    offThenOn();
    panelFrames.current = [];
    typeOver(screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }) as HTMLInputElement, '5');
    await waitFor(() => expect(copyCalls()).toHaveLength(3), { timeout: 2000 });
    await previewed();
    offThenOn();
  });


  it('counts as replaced a destination whose months add up to zero, as the server judges it', async () => {
    operation.mockImplementation(async (_url: string, body: any) => {
      const answer = preview(body.dryRun);
      // Licences holds +100 and -100 in two months of the destination: a total of 0, amounts all the same.
      Object.assign(answer.results[0].amounts, { currentDestinationValue: 0, destinationHasAmounts: true });
      answer.results[0].allocations = { ...answer.results[0].allocations, destinationMethod: null as never, destinationMethodLabel: '' };
      return { data: answer };
    });
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
    await previewed();
    fireEvent.click(filter('operations.copyBudget.effects.replace 1'));
    expect(grid.props.rowData.map((row: any) => row.id)).toEqual(['o-1']);
    expect(cell(screen.getByTestId('row-o-1'), 'amountsStatus')).toBe('operations.copyBudget.gridStatus.replaces');
    // Before and after as the server answers them: 0, then the amount written.
    expect(grid.props.rowData[0]).toMatchObject({ destinationValue: 0 });
    expect(cell(screen.getByTestId('row-o-1'), 'afterValue')).toBe('1 200');
    expect(screen.queryByRole('button', { name: /operations\.copyBudget\.effects\.copy / })).toBeNull();
  });


  it('empties the grid and holds Copy when the lines of other years cannot be read, and reads them again', async () => {
    renderPage();
    await previewed();
    const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate' && JSON.stringify(body).includes(String(Y + 2))) throw new Error('Network Error');
      return read(url, body);
    });
    await pickYear('destinationYear', Y + 2);
    expect(await screen.findByText('operations.linesLoadFailed')).toBeInTheDocument();
    expect(grid.props.rowData).toEqual([]);
    expect(grid.props.loading).toBe(false);
    expect(screen.queryByText(BILAN)).toBeNull();
    expect(button('copy')).toBeDisabled();
    post.mockImplementation(read);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.retry' }));
    await previewed();
    expect(grid.props.rowData.length).toBeGreaterThan(0);
  });

  it('empties the grid when the preview fails', async () => {
    renderPage();
    await previewed();
    operation.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
    fireEvent.click(checkbox('overwrite')!);
    expect(await screen.findByText(/operations\.copyBudget\.previewFailed/)).toBeInTheDocument();
    expect(grid.props.rowData).toEqual([]);
    expect(button('copy')).toBeDisabled();
  });

  it('keeps its filters in place, inactive, while the lines of other years are read', async () => {
    renderPage();
    await previewed();
    expect(screen.getByRole('button', { name: /^operations\.effects\.all/ })).toBeInTheDocument();
    const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate') await gate;
      return read(url, body);
    });
    await pickYear('destinationYear', Y + 2);
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
    // The preview answered; the lines are still read: the filters keep their place, inactive, with the
    // counts they had, until the lines and the answer agree.
    expect(screen.getByRole('button', { name: /^operations\.effects\.all/ })).toBeDisabled();
    await act(async () => { release(); });
    await waitFor(() => expect(screen.getByRole('button', { name: /^operations\.effects\.all/ })).toBeEnabled());
  });


  it('holds Copy while the lines of other years wait for the network', async () => {
    renderPage();
    await previewed();
    onlineManager.setOnline(false);
    try {
      await pickYear('destinationYear', Y + 2);
      await waitFor(() => expect(copyCalls()).toHaveLength(2));
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
      expect(button('copy')).toBeDisabled();
      expectWaitWord();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('says it reads the lines again after Retry, without the failure, with Copy held', async () => {
    renderPage();
    await previewed();
    const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
    post.mockImplementation(async (url: string, body: any) => {
      if (url === '/budget-lines/summary/aggregate' && JSON.stringify(body).includes(String(Y + 2))) throw new Error('Network Error');
      return read(url, body);
    });
    await pickYear('destinationYear', Y + 2);
    await screen.findByText('operations.linesLoadFailed');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    post.mockImplementation(async (url: string, body: any) => { if (url === '/budget-lines/summary/aggregate') await gate; return read(url, body); });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.retry' }));
    await waitFor(() => expect(screen.queryByText('operations.linesLoadFailed')).toBeNull());
    expectWaitWord();
    expect(button('copy')).toBeDisabled();
    await act(async () => { release(); });
    await previewed();
  });


  // The effect chosen stays chosen from one option to the next: under the wait, then at the answer while it
  // has lines there; with none of its lines in the new image, every line shows again.
  const allCopied = () => {
    const answer = preview();
    answer.results[1].amounts = { ...answer.results[1].amounts, newValue: 9000, skipped: false, skip: null as never };
    answer.results[1].allocations = { ...answer.results[1].allocations, action: 'copy' };
    return answer;
  };
  it.each([
    { issue: 'kept at the answer, which has its lines', next: () => preview(), lines: 1, pressed: 'operations.copyBudget.effects.skip 1' },
    { issue: 'every line again, the answer having none of its lines', next: allCopied, lines: 2, pressed: null },
  ])('keeps the effect chosen across an option change: $issue', async ({ next, lines, pressed }) => {
    renderPage();
    await previewed();
    fireEvent.click(filter('operations.copyBudget.effects.skip 1'));
    expect(grid.props.rowData).toHaveLength(1);
    let answer: (value: unknown) => void = () => undefined;
    operation.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await pickYear('destinationYear', Y + 2);
    await waitFor(() => expect(copyCalls()).toHaveLength(2));
    // Under the wait: still chosen, inactive, its lines kept.
    expect(grid.props.loading).toBe(true);
    expect(filter('operations.copyBudget.effects.skip 1')).toHaveAttribute('aria-pressed', 'true');
    expect(filter('operations.copyBudget.effects.skip 1')).toBeDisabled();
    expect(grid.props.rowData).toHaveLength(1);
    await act(async () => { answer({ data: next() }); });
    await waitFor(() => expect(grid.props.loading).toBe(false));
    expect(grid.props.rowData).toHaveLength(lines);
    if (pressed) expect(filter(pressed)).toHaveAttribute('aria-pressed', 'true');
    else expect(screen.queryByRole('button', { name: /^operations\.copyBudget\.effects\.skip/ })).toBeNull();
    // Gone once, it does not come back by itself with a later image that has its lines.
    if (!pressed) {
      fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
      await previewed();
      expect(filter('operations.effects.all 2')).toHaveAttribute('aria-pressed', 'true');
      expect(grid.props.rowData).toHaveLength(2);
    }
  });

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

    it('at the first opening', async () => {
      renderPage();
      await waitFor(() => expect(button('copy')).toBeEnabled(), { timeout: 3000 });
      await settled();
      expect(grid.props.rowData).toHaveLength(2);
    });

    it('with no line to show', async () => {
      post.mockImplementation(async (url: string, body: any) => (url.endsWith('/summary/aggregate')
        ? { data: fakeAggregate([], body) }
        : operation(url, body)));
      operation.mockImplementation(async (_url: string, body: any) => ({ data: { ...preview(body.dryRun), results: [] } }));
      renderPage();
      await waitFor(() => expect(copyCalls().length).toBeGreaterThan(0));
      await settled();
      expect(grid.props.rowData).toEqual([]);
    });

    it('after a failed preview', async () => {
      operation.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
      renderPage();
      await screen.findByText(/operations\.copyBudget\.previewFailed/);
      await settled();
    });

    it('back to the lines of a year already read', async () => {
      renderPage();
      await waitFor(() => expect(button('copy')).toBeEnabled(), { timeout: 3000 });
      await pickYear('destinationYear', Y + 2);
      await waitFor(() => expect(copyCalls()).toHaveLength(2));
      await settled();
      await pickYear('destinationYear', Y + 1);
      await waitFor(() => expect(copyCalls()).toHaveLength(3));
      await settled();
      expect(button('copy')).toBeEnabled();
    });

    it('when the page goes during a wait', async () => {
      const view = renderPage();
      await waitFor(() => expect(button('copy')).toBeEnabled(), { timeout: 3000 });
      operation.mockImplementationOnce(() => new Promise(() => undefined));
      await pickYear('destinationYear', Y + 2);
      expect(grid.props.loading).toBe(true);
      view.unmount();
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    });
  });

  /**
   * The page waits from the first drawing after a change, whatever the change: every drawing until the
   * answer keeps the filters in place, inactive, with their counts, the grid under its wait with its
   * columns at least as wide, and Copy and the export off. One line per option and way the lines come.
   */
  describe('waits from the first drawing after a change', () => {
        /** The preview is on screen with its filters, active. */
    const answered = async () => {
      await previewed();
      await waitFor(() => {
        const last = lastDrawing(journal.entries);
        expect(last.grid?.props.loading).toBe(false);
        expect(last.filters).toMatchObject({ disabled: false });
        expect(last.filters!.effects.length).toBeGreaterThanOrEqual(2);
      });
    };
    type Change = () => Promise<() => void>;
    const select = (label: string, name: string): Change => async () => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: `operations.copyBudget.${label}` }));
      const option = await screen.findByRole('option', { name });
      return () => fireEvent.click(option);
    };
    const click = (role: 'tab' | 'checkbox' | 'button', name: string): Change => async () => () => fireEvent.click(screen.getByRole(role, { name }));
    const percentage = (text: string): Change => async () => () => fireEvent.change(
      screen.getByRole('textbox', { name: 'operations.copyBudget.percentageIncrease' }),
      { target: { value: text } },
    );
    const followUp = 'ops:operations.budgetColumns.followUp';
    const budget = 'ops:operations.budgetColumns.budget';
    /** Each option: the change, and the change back (whose lines come from the cache) when the change reads other lines. */
    const OPTIONS: Record<string, { to: Change; back?: Change; reads: boolean }> = {
      'line type': { to: click('tab', 'operations.scope.opex'), back: click('tab', 'operations.scope.all'), reads: true },
      'source year': { to: select('sourceYear', String(Y - 1)), back: select('sourceYear', String(Y)), reads: true },
      'destination year': { to: select('destinationYear', String(Y + 2)), back: select('destinationYear', String(Y + 1)), reads: true },
      'source column': { to: select('sourceColumn', followUp), back: select('sourceColumn', budget), reads: true },
      'destination column': { to: select('destinationColumn', followUp), back: select('destinationColumn', budget), reads: true },
      amounts: { to: click('checkbox', 'operations.copyBudget.amounts'), back: click('checkbox', 'operations.copyBudget.amounts'), reads: true },
      allocations: { to: click('checkbox', 'operations.copyBudget.allocations'), reads: false },
      percentage: { to: percentage('5'), reads: false },
      overwrite: { to: click('checkbox', 'operations.copyBudget.overwrite'), reads: false },
    };
    type Case = { option: string; lines: string; steps: Change[]; shown?: number };
    const CASES: Case[] = Object.entries(OPTIONS).flatMap<Case>(([option, { to, back, reads }]) => (reads
      ? [{ option, lines: 'read again', steps: [to] }, { option, lines: 'from the cache', steps: [to, back!] }]
      : [{ option, lines: 'not read again', steps: [to] }]))
      // Ticked again, the allocations come back on the lines of the image before, never on the columns of the next.
      .concat([{ option: 'allocations ticked again', lines: 'not read again', steps: [OPTIONS.allocations.to, OPTIONS.allocations.to] }])
      // A filter chosen before the change keeps its lines under the wait.
      .concat([{ option: 'overwrite, the lines left aside chosen', lines: 'not read again', shown: 1, steps: [
        click('button', 'operations.copyBudget.effects.skip 1'), OPTIONS.overwrite.to,
      ] }]);

    beforeEach(() => {
      // Two OPEX lines, so the OPEX lines have two effects and their filters, as all lines do.
      const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
      post.mockImplementation(async (url: string, body: any) => (url === '/spend-items/summary/aggregate'
        ? { data: fakeAggregate([opexLine, { ...capexLine, nature: 'opex' }], body) }
        : read(url, body)));
    });

    it('after a failed preview, from the first drawing after a change', async () => {
      operation.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
      renderPage();
      await screen.findByText(/operations\.copyBudget\.previewFailed/);
      const start = journal.entries.length;
      fireEvent.click(screen.getByRole('checkbox', { name: 'operations.copyBudget.overwrite' }));
      await answered();
      const after = operationDrawings(journal.entries, start);
      const end = after.findIndex((drawing) => drawing.grid && !drawing.grid.props.loading);
      expect(end).toBeGreaterThan(0);
      for (const drawing of after.slice(0, end)) expect(drawing.grid?.props.loading).toBe(true);
    });

    // Each case again with the grid slow to draw the answer: nothing outside it moves before it has.
    it.each(CASES.flatMap((entry) => [{ ...entry, late: '' }, { ...entry, late: '(drawn late)' }]))('$option, lines $lines $late', async ({ steps, shown, late }) => {
      renderPage();
      await answered();
      for (const step of steps.slice(0, -1)) {
        (await step())();
        await answered();
      }
      const change = await steps[steps.length - 1]();
      const before = lastDrawing(journal.entries);
      if (shown) expect(before.grid!.props.rowData).toHaveLength(shown);
      const start = journal.entries.length;
      if (late) await drawnLate(change);
      else change();
      await answered();
      expectStillWhileWaiting(journal.entries, start, before, { drawnLate: !!late });
    });

    // The preview and the lines of another year both late, answering in either order: the image before stays
    // whole, its filters' counts and every cell included, until both are there.
    it.each(['the preview', 'the lines'])('destination year, the preview and the lines late, %s first', async (first) => {
      renderPage();
      await answered();
      const before = lastDrawing(journal.entries);
      const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
      let releaseLines: () => void = () => undefined;
      const linesGate = new Promise<void>((resolve) => { releaseLines = resolve; });
      post.mockImplementation(async (url: string, body: any) => {
        if (url.endsWith('/summary/aggregate')) await linesGate;
        return read(url, body);
      });
      let answer: (value: unknown) => void = () => undefined;
      operation.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
      const change = await select('destinationYear', String(Y + 2))();
      const start = journal.entries.length;
      change();
      await waitFor(() => expect(copyCalls()).toHaveLength(2));
      const previewAnswers = async () => act(async () => { answer({ data: preview() }); });
      const linesAnswer = async () => act(async () => { releaseLines(); });
      for (const step of first === 'the preview' ? [previewAnswers, linesAnswer] : [linesAnswer, previewAnswers]) {
        await step();
        await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
      }
      await answered();
      expectStillWhileWaiting(journal.entries, start, before);
    });

    // A failure lets go of every image held: the next wait shows an empty grid, then the new image.
    it('after the lines failed, then another option', async () => {
      renderPage();
      await answered();
      const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
      let failing = true;
      post.mockImplementation(async (url: string, body: any) => {
        if (failing && url.endsWith('/summary/aggregate') && JSON.stringify(body).includes(String(Y + 2))) throw new Error('Network Error');
        return read(url, body);
      });
      await pickYear('destinationYear', Y + 2);
      await screen.findByText('operations.linesLoadFailed');
      failing = false;
      const change = await select('sourceYear', String(Y - 1))();
      const start = journal.entries.length;
      change();
      await answered();
      expectEmptyWhileWaiting(journal.entries, start);
    });

    it.each(['allocations', 'source year'])('after a failed preview, then %s', async (next) => {
      renderPage();
      await answered();
      operation.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
      (await OPTIONS.overwrite.to())();
      await screen.findByText(/operations\.copyBudget\.previewFailed/);
      const change = await OPTIONS[next].to();
      const start = journal.entries.length;
      change();
      await answered();
      expectEmptyWhileWaiting(journal.entries, start);
    });

    // What the copy did stays whole under the wait; its result goes with the change.
    it.each(['overwrite', 'source year'])('after a copy done, then %s', async (next) => {
      renderPage();
      await answered();
      fireEvent.click(button('copy'));
      await waitFor(() => expect(result().textContent).toMatch(/^operations\.copyBudget\.summary\.done /));
      await waitFor(() => expect(lastDrawing(journal.entries).grid?.props.loading).toBe(false));
      const change = await OPTIONS[next].to();
      const before = lastDrawing(journal.entries);
      expect(before.grid!.props.rowData.length).toBeGreaterThan(0);
      const start = journal.entries.length;
      change();
      expect(result().textContent).toBe('');
      await answered();
      expectStillWhileWaiting(journal.entries, start, before);
    });

    // The preview that follows a copy whose result is unknown waits for the budget read again: its image
    // never joins the lines read before the copy.
    it('after a copy whose result is unknown, while the budget is read again', async () => {
      renderPage();
      await answered();
      const before = lastDrawing(journal.entries);
      const read = post.getMockImplementation()! as (url: string, body: any) => Promise<any>;
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      post.mockImplementation(async (url: string, body: any) => {
        if (url.endsWith('/summary/aggregate')) await gate;
        return read(url, body);
      });
      let fail: () => void = () => undefined;
      operation.mockImplementationOnce(() => new Promise((_resolve, reject) => {
        fail = () => reject(Object.assign(new Error('timeout of 120000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' }));
      }));
      const clicked = journal.entries.length;
      fireEvent.click(button('copy'));
      await waitFor(() => expect(copyCalls()).toHaveLength(2));
      // While the copy runs, the image of before stays, without a wait.
      for (const drawing of operationDrawings(journal.entries, clicked)) {
        if (!drawing.grid) continue;
        expect(drawing.grid.props.loading).toBe(false);
        expect(drawing.grid.props.rowData).toEqual(before.grid!.props.rowData);
      }
      // The wait starts on the first drawing after the copy's failure: every one of them is read.
      const start = journal.entries.length;
      await act(async () => { fail(); });
      // The new preview answers while the lines are still read: the page keeps waiting.
      await waitFor(() => expect(copyCalls()).toHaveLength(3));
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
      expect(lastDrawing(journal.entries).grid?.props.loading).toBe(true);
      const held = operationDrawings(journal.entries, start).length;
      await act(async () => { release(); });
      await answered();
      // Every drawing until the answer, the budget read again, keeps the image of before the copy whole.
      expect(expectStillWhileWaiting(journal.entries, start, before)).toBeGreaterThanOrEqual(held);
      expect(result().textContent).toBe('operations.copyBudget.copyUnknown');
    });
  });
});
