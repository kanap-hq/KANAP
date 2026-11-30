import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

vi.mock('react-i18next', () => {
  // The key, with the count a sentence carries (and how many it replaces).
  const t = (key: string, options?: { count?: number; replaced?: number }) => (options?.count !== undefined
    ? `${key}:${options.count}${options.replaced !== undefined ? `/${options.replaced}` : ''}`
    : key);
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
// The full grid's options, kept for the test that reads its columns.
// Each drawing's options too (`frames`), for a test that no drawing shows what it should not.
// `grid.real` mounts AG Grid itself instead, for the keyboard through its titles.
const grid = vi.hoisted(() => ({ props: undefined as any, frames: [] as any[], real: false }));
// Every drawing of the page, part by part: the panel, the filters by effect, the grid (`operationWait.ts`).
const journal = vi.hoisted(() => ({ entries: [] as any[] }));
vi.mock('ag-grid-react', async (importOriginal) => {
  const { AgGridReact: RealGrid } = await importOriginal<typeof import('ag-grid-react')>();
  return {
    AgGridReact: (props: unknown) => {
      grid.props = props;
      grid.frames.push(props);
      journal.entries.push({ kind: 'grid', props });
      return grid.real ? <RealGrid {...(props as any)} /> : null;
    },
  };
});
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// The rights of the person: every one, less the resources named here.
const denied = vi.hoisted(() => new Set<string>());
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (resource: string) => !denied.has(resource) }) }));
// The freeze of the destination year: read, or still being read (`freezeState.loading`).
const freezeState = vi.hoisted(() => ({ loading: false }));
vi.mock('../../../hooks/useFreezeState', () => ({ useFreezeState: () => ({ data: undefined, isLoading: freezeState.loading }) }));
vi.mock('../../../services/masterDataOperations', () => ({ copyMasterData: vi.fn() }));
// The grid says it drew an image once it gets it, or when the test lets it (`drawn.held`, `drawn.waiting`).
// `drawn.real` leaves the word to the grid itself (AG Grid's own events), for the tests on the real grid.
const drawn = vi.hoisted(() => ({ held: false, real: false, waiting: [] as Array<() => void> }));
vi.mock('../../../components/settings/operationGridDrawn', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../components/settings/operationGridDrawn')>();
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
vi.mock('../../../components/settings/OperationPanel', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../components/settings/OperationPanel')>();
  const OperationPanel = (props: React.ComponentProps<typeof mod.OperationPanel>) => {
    journal.entries.push({ kind: 'panel', disabled: props.action?.disabled, summary: journalSummary(props.summary), result: props.result?.message ?? '' });
    return React.createElement(mod.OperationPanel, props);
  };
  return { ...mod, OperationPanel, default: OperationPanel };
});
vi.mock('../../../components/settings/OperationEffectFilters', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../components/settings/OperationEffectFilters')>();
  const Filters = (props: React.ComponentProps<typeof mod.default>) => {
    journal.entries.push({ kind: 'filters', disabled: !!props.disabled, effects: journalFilters(props.effects), value: props.value });
    return React.createElement(mod.default, props);
  };
  return { ...mod, default: Filters };
});
vi.mock('../../../components/AgGridBox', () => ({
  default: React.forwardRef<HTMLDivElement, { children?: React.ReactNode }>(({ children }, ref) => <div ref={ref}>{children}</div>),
}));
// The texts here are translation keys: measured, they take no room, and each column keeps the smallest
// width of its kind (`operationGridSizes.test.ts` measures real texts).
vi.mock('../../../components/settings/operationGridSizes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../components/settings/operationGridSizes')>()),
  createOperationTextMetrics: () => ({ measure: () => 0, sortIcon: 0 }),
}));
import deMasterData from '../../../locales/de/master-data.json';
import deOps from '../../../locales/de/ops.json';
import enMasterData from '../../../locales/en/master-data.json';
import enOps from '../../../locales/en/ops.json';
import esMasterData from '../../../locales/es/master-data.json';
import esOps from '../../../locales/es/ops.json';
import frMasterData from '../../../locales/fr/master-data.json';
import frOps from '../../../locales/fr/ops.json';
import { copyMasterData } from '../../../services/masterDataOperations';
import { KanapDialogProvider } from '../../../components/design';
import { walkGridHeader } from '../../../test/gridKeyboard';
import { expectEmptyWhileWaiting, expectStillWhileWaiting, journalFilters, journalSummary, lastDrawing, operationDrawings } from '../../../test/operationWait';
import MasterDataCopyPage, { copyEntityLabel, copyResultMessage, copyStatusLabel } from './MasterDataCopyPage';

function opsT(ops: { reports: { shared: { unknownDepartment: string; unknownCompany: string } } }) {
  return (key: string) => {
    if (key === 'ops:reports.shared.unknownDepartment') return ops.reports.shared.unknownDepartment;
    if (key === 'ops:reports.shared.unknownCompany') return ops.reports.shared.unknownCompany;
    return key;
  };
}

function statusT(masterData: { admin: { copy: { status: {
  noDataForSourceYear: string;
  failedToCopyMetrics: string;
  skipped: string;
  readyToCopy: string;
} } } }) {
  const status = masterData.admin.copy.status;
  return (key: string) => {
    if (key === 'admin.copy.status.noDataForSourceYear') return status.noDataForSourceYear;
    if (key === 'admin.copy.status.failedToCopyMetrics') return status.failedToCopyMetrics;
    if (key === 'admin.copy.status.skipped') return status.skipped;
    if (key === 'admin.copy.status.readyToCopy') return status.readyToCopy;
    return key;
  };
}

function renderPage() {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <MasterDataCopyPage />
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

const row = (name: string, metric: string, destinationValue: number | null, extra: Record<string, unknown> = {}) => ({
  entityType: 'company', entityId: name, entityName: name, metric, sourceValue: 10, destinationValue, newValue: 10, skipped: false, ...extra,
});

/** A dry run of seven company lines: two replace a value, three write a new one, two are skipped. */
const PREVIEW = {
  success: true,
  dryRun: true,
  summary: { totalItems: 7, processed: 5, skipped: 2, errors: 0 },
  results: [
    row('Alpha', 'headcount', 8),
    row('Alpha', 'it_users', null),
    row('Beta', 'headcount', 12),
    row('Beta', 'it_users', null),
    row('Gamma', 'headcount', null),
    row('Delta', 'headcount', 4, { skipped: true, sourceValue: null, newValue: null, reason: 'no_data_for_source_year' }),
    row('Delta', 'it_users', null, { skipped: true, sourceValue: null, newValue: null, reason: 'no_data_for_source_year' }),
  ],
  errors: [],
};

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

describe('MasterDataCopyPage header', () => {
  beforeEach(() => { vi.mocked(copyMasterData).mockReset(); vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never); });

  it('shows its title alone, with no breadcrumb', () => {
    const { container } = renderPage();
    expect(container.querySelector('nav[aria-label="breadcrumb"]')).toBeNull();
    expect(screen.getByText('admin.copy.title')).toBeTruthy();
    expect(screen.queryByText('admin.copy.subtitle')).toBeNull();
    // The charte's `TextField select`: each picker keeps its label as its accessible name.
    expect(screen.getByRole('combobox', { name: 'admin.copy.dataSources' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'admin.copy.companyMetrics' })).toBeTruthy();
  });
});

/** Picks a year in one of the year selects. */
/** The wait is written once, in the summary line in place of its sentence (a live line), never over the grid. */
function expectWaitWord() {
  expect(grid.props.loading).toBe(true);
  expect(grid.props.overlayLoadingTemplate).toBeUndefined();
  const words = screen.getAllByText('ops:operations.calculating');
  expect(words.map((el) => el.getAttribute('aria-live'))).toEqual(['polite']);
}
async function pickYear(name: string, year: number) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }));
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: String(year) }));
}
const copyButton = () => screen.getByRole('button', { name: 'admin.copy.copyDataBtn' });
const exportButton = () => screen.getByRole('button', { name: 'reports.shared.exportTable' });
const BILAN = 'admin.copy.bilan.writeReplacing:5/2 admin.copy.bilan.notCopied:2 admin.copy.bilan.undo';

describe('MasterDataCopyPage preview and copy', () => {
  beforeEach(() => vi.mocked(copyMasterData).mockReset());

  it('calculates the preview by itself on opening, with no dry run button, and shows every line at once', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    expect(screen.queryByRole('button', { name: /dryRun/ })).toBeNull();
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true })));
    // One sentence beside the pill: the values written, those replaced, the lines left aside.
    const summary = await screen.findByText(BILAN);
    expect(summary).toHaveAttribute('aria-live', 'polite');
    expect(summary.parentElement!.parentElement).toContainElement(copyButton());
    expect(copyButton()).toBeEnabled();
    expect(screen.queryByRole('table')).toBeNull();
    expect(grid.props.rowData).toHaveLength(7);
    // A value left as it is (skipped) reads in grey; every value that changes in bold, a first one included.
    const style = (data: any) => grid.props.getRowStyle({ data, node: {} });
    expect(style(PREVIEW.results[5])).toMatchObject({ color: expect.any(String) });
    expect(style(PREVIEW.results[0])).toBeUndefined();
    const newValue = grid.props.columnDefs.find((col: any) => col.field === 'newValue');
    expect(newValue.cellStyle({ data: PREVIEW.results[0] })).toMatchObject({ fontWeight: '500' });
    expect(newValue.cellStyle({ data: PREVIEW.results[1] })).toMatchObject({ fontWeight: '500' });
    expect(newValue.cellStyle({ data: PREVIEW.results[5] })).toMatchObject({ fontWeight: '400' });
    expect(newValue.cellStyle({ data: row('Alpha', 'turnover', 10) })).toMatchObject({ fontWeight: '400' });
  });

  it('filters the lines by effect, each filter named with its count', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    expect(screen.getByRole('button', { name: 'ops:operations.effects.all 7' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.effects.replace 2' }));
    expect(grid.props.rowData.map((r: any) => r.entityName)).toEqual(['Alpha', 'Beta']);
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.effects.skip 2' }));
    expect(grid.props.rowData.map((r: any) => r.entityName)).toEqual(['Delta', 'Delta']);
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.effects.copy 3' }));
    expect(grid.props.rowData).toHaveLength(3);
  });

  it('calculates again on each option change and ignores an answer that comes after a change', async () => {
    const thisYear = new Date().getFullYear();
    let late!: (value: unknown) => void;
    vi.mocked(copyMasterData).mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }) as never);
    vi.mocked(copyMasterData).mockResolvedValueOnce({ ...PREVIEW, results: PREVIEW.results.slice(0, 1) } as never);
    renderPage();
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(1));
    // While it calculates, the grid says so; the options stay open.
    expect(grid.props.loading).toBe(true);
    expectWaitWord();
    await pickYear('admin.copy.destinationYear', thisYear + 1);
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(2));
    expect(copyMasterData).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: true, destinationYear: thisYear + 1 }));
    await waitFor(() => expect(grid.props.rowData).toHaveLength(1));
    // The first answer, for the former year, arrives last: it is not shown.
    await act(async () => { late(PREVIEW); });
    expect(grid.props.rowData).toHaveLength(1);
    expect(grid.props.loading).toBe(false);
  });

  it('says a failed preview in place of the summary, and tries again', async () => {
    vi.mocked(copyMasterData).mockRejectedValueOnce(new Error('network'));
    renderPage();
    const retry = await screen.findByRole('button', { name: 'common:buttons.retry' });
    // It says what could not be read; no export of a grid without lines.
    expect(screen.getByText(/admin\.copy\.previewFailed/)).toBeInTheDocument();
    expect(copyButton()).toBeDisabled();
    expect(exportButton()).toBeDisabled();
    vi.mocked(copyMasterData).mockResolvedValueOnce(PREVIEW as never);
    fireEvent.click(retry);
    expect(await screen.findByText(BILAN)).toBeInTheDocument();
    expect(copyMasterData).toHaveBeenCalledTimes(2);
  });

  it('asks for a metric, without a preview, when none is chosen', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'admin.copy.companyMetrics' }));
    const listbox = within(await screen.findByRole('listbox'));
    for (const name of ['admin.copy.metrics.headcount', 'admin.copy.metrics.itUsers', 'admin.copy.metrics.turnover']) fireEvent.click(listbox.getByRole('option', { name }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(await screen.findByText('admin.copy.selectMetricWarning')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(copyButton()).toBeDisabled();
    // One preview on opening, one for each of the two metrics left; none once no metric is chosen.
    expect(copyMasterData).toHaveBeenCalledTimes(3);
    expect(grid.props.rowData).toEqual([]);
  });

  it('sends the metrics and the data sources ticked, two of each', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    const tick = async (field: string, names: string[]) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
      const listbox = within(await screen.findByRole('listbox'));
      for (const name of names) fireEvent.click(listbox.getByRole('option', { name }));
      fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    };
    // The three metrics untaken, then two taken back.
    await tick('admin.copy.companyMetrics', ['admin.copy.metrics.headcount', 'admin.copy.metrics.itUsers', 'admin.copy.metrics.turnover', 'admin.copy.metrics.turnover', 'admin.copy.metrics.headcount']);
    await waitFor(() => expect(copyMasterData).toHaveBeenLastCalledWith(expect.objectContaining({ companyMetrics: ['turnover', 'headcount'] })));
    await tick('admin.copy.dataSources', ['admin.freeze.scopeDepartments']);
    await waitFor(() => expect(copyMasterData).toHaveBeenLastCalledWith(expect.objectContaining({
      dryRun: true, includeCompanies: true, includeDepartments: true, companyMetrics: ['turnover', 'headcount'],
    })));
  });

  // A person who administers one source only: the other stays in the list, inactive with its reason, and
  // never goes to the server; the field starts on the source the person administers.
  it.each([
    { administers: 'companies', other: 'departments', otherName: 'admin.freeze.scopeDepartments', name: 'admin.freeze.scopeCompanies' },
    { administers: 'departments', other: 'companies', otherName: 'admin.freeze.scopeCompanies', name: 'admin.freeze.scopeDepartments' },
  ])('keeps the source a person does not administer inactive and out of the preview ($administers only)', async ({ administers, other, otherName, name }) => {
    denied.add(other).add('budget_ops');
    try {
      vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
      renderPage();
      const sent = { includeCompanies: administers === 'companies', includeDepartments: administers === 'departments' };
      await waitFor(() => expect(copyMasterData).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: true, ...sent })));
      const field = screen.getByRole('combobox', { name: 'admin.copy.dataSources' });
      expect(field.textContent).toBe(name);
      fireEvent.mouseDown(field);
      const listbox = within(await screen.findByRole('listbox'));
      const locked = listbox.getByRole('option', { name: new RegExp(otherName) });
      expect(locked).toHaveAttribute('aria-disabled', 'true');
      expect(locked).toHaveAttribute('aria-selected', 'false');
      expect(locked).toHaveTextContent('admin.copy.noAdminAccess');
      expect(listbox.getByRole('option', { name: new RegExp(name) })).not.toHaveTextContent('admin.copy.noAdminAccess');
      const calls = vi.mocked(copyMasterData).mock.calls.length;
      fireEvent.click(locked);
      expect(locked).toHaveAttribute('aria-selected', 'false');
      fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      expect(field.textContent).toBe(name);
      expect(vi.mocked(copyMasterData).mock.calls.length).toBe(calls);
      expect(vi.mocked(copyMasterData).mock.calls.every(([payload]) => payload.includeCompanies === sent.includeCompanies && payload.includeDepartments === sent.includeDepartments)).toBe(true);
    } finally {
      denied.clear();
    }
  });

  it('holds every column of the grid within the grid of a 1,280 px window, outside the page frame, and keeps the name in view in a narrower one', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await waitFor(() => expect(grid.props?.rowData).toHaveLength(7));
    const columns = (): any[] => grid.props.columnDefs.map((col: any) => ({ ...grid.props.defaultColDef, ...col }));
    const byField = () => Object.fromEntries(columns().map((col) => [col.field, col]));
    // The smallest widths the columns' texts need and the grid's two borders, in the 1,018 px the content area has in a 1,280 px window.
    const smallest = columns().reduce((sum, col) => sum + col.minWidth, 0) + 2;
    expect(smallest).toBeLessThanOrEqual(1018);
    const frame = screen.getByRole('heading', { level: 1 }).parentElement!.parentElement!;
    expect(frame).toContainElement(copyButton());
    expect(frame).not.toContainElement(screen.getByRole('button', { name: 'ops:operations.effects.all 7' }));
    // The widths come from the texts: the name's 220 px, a value's 88 px at least; no column flexes.
    expect(byField().entityName.minWidth).toBe(220);
    for (const field of ['sourceValue', 'destinationValue', 'newValue']) expect(byField()[field].minWidth).toBeGreaterThanOrEqual(88);
    for (const col of columns()) expect(col.flex).toBeUndefined();
    expect(grid.props.columnDefs.some((col: any) => col.children)).toBe(false);
    for (const col of columns()) expect(col).toMatchObject({ wrapHeaderText: true, autoHeaderHeight: true });
    // The metric and the status wrap onto a second line; the type and the values hold on one.
    for (const field of ['metric', 'reason']) expect(byField()[field]).toMatchObject({ wrapText: true, autoHeight: true });
    for (const field of ['entityName', 'entityType', 'sourceValue']) expect(byField()[field].wrapText).toBeUndefined();
    expect(grid.props.domLayout).toBe('autoHeight');
    // The name comes first, as the line on the budget copy, whether the grid fits or not.
    expect(columns().map((col) => col.field)).toEqual(['entityName', 'entityType', 'metric', 'sourceValue', 'destinationValue', 'newValue', 'reason']);

    act(() => grid.props.onGridSizeChanged({ clientWidth: smallest - 1, clientHeight: 0 }));
    expect(byField().entityName).toMatchObject({ pinned: 'left' });
    expect(columns()[0].field).toBe('entityName');
    expect(grid.props.domLayout).toBe('normal');
  });

  it('copies once confirmed, then shows what it did in the grid until an option changes', async () => {
    const thisYear = new Date().getFullYear();
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    fireEvent.click(copyButton());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('admin.copy.confirmTitle')).toBeInTheDocument();
    expect(within(dialog).getByText(BILAN)).toBeInTheDocument();
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, dryRun: false } as never);
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    await waitFor(() => expect(copyMasterData).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: false })));
    // The values written, then the lines left aside with their reason, beside the pill.
    expect(await screen.findByText('admin.copy.copyDone:5 admin.copy.copySkipped:2')).toHaveAttribute('role', 'status');
    expect(screen.queryByText(BILAN)).toBeNull();
    // The grid shows what the copy did; no second copy from it, no export of a preview gone.
    const status = grid.props.columnDefs.find((col: any) => col.field === 'reason');
    expect(status.valueGetter({ data: PREVIEW.results[0] })).toBe('admin.copy.status.copied');
    expect(status.valueGetter({ data: PREVIEW.results[5] })).toBe('admin.copy.status.noDataForSourceYear');
    expect(screen.getByRole('button', { name: 'admin.copy.effects.copyDone 3' })).toBeInTheDocument();
    expect(copyButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'reports.shared.exportTable' })).toBeDisabled();
    // Another option: the result goes, and a new preview comes.
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    await pickYear('admin.copy.destinationYear', thisYear + 1);
    expect(await screen.findByText(BILAN)).toBeInTheDocument();
    expect(screen.queryByText(/admin\.copy\.copyDone/)).toBeNull();
    expect(screen.getByRole('button', { name: 'reports.shared.exportTable' })).toBeEnabled();
  });

  it('shows what the copy did whole under the wait, never again as done, once the options come back to those of the copy', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    fireEvent.click(copyButton());
    const dialog = await screen.findByRole('dialog');
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, dryRun: false } as never);
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    expect(await screen.findByText('admin.copy.copyDone:5 admin.copy.copySkipped:2')).toBeInTheDocument();
    // The same year on both sides: no preview runs, then back to the year of the copy.
    const source = Number(screen.getByRole('combobox', { name: 'admin.copy.sourceYear' }).textContent);
    const destination = Number(screen.getByRole('combobox', { name: 'admin.copy.destinationYear' }).textContent);
    await pickYear('admin.copy.destinationYear', source);
    expect(await screen.findByText('admin.copy.sameYear')).toBeInTheDocument();
    let answer: (value: unknown) => void = () => undefined;
    vi.mocked(copyMasterData).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }) as never);
    grid.frames = [];
    await pickYear('admin.copy.destinationYear', destination);
    // The last complete image, what the copy did, stays whole under "Calculating…" for the new preview, and
    // no drawing shows it as the answer of these options.
    const status = (frame: any) => frame.columnDefs.find((col: any) => col.field === 'reason').valueGetter({ data: PREVIEW.results[0] });
    expect(grid.frames.length).toBeGreaterThan(0);
    expect(grid.frames.filter((frame) => !frame.loading)).toEqual([]);
    expect(grid.frames.filter((frame) => status(frame) !== 'admin.copy.status.copied')).toEqual([]);
    expect(screen.getByRole('button', { name: /admin\.copy\.effects\.copyDone/ })).toBeDisabled();
    expect(screen.queryByText('admin.copy.copyDone:5 admin.copy.copySkipped:2')).toBeNull();
    await act(async () => { answer(PREVIEW); });
    expect(await screen.findByText(BILAN)).toBeInTheDocument();
    expect(copyButton()).toBeEnabled();
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    fireEvent.click(copyButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common:buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(copyMasterData).toHaveBeenCalledTimes(1);
  });

  it('says there is nothing to copy when the preview answers no line', async () => {
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, summary: { totalItems: 0, processed: 0, skipped: 0, errors: 0 }, results: [] } as never);
    renderPage();
    expect(await screen.findByText('admin.copy.nothingToCopy')).toBeInTheDocument();
    expect(copyButton()).toBeDisabled();
  });

  it('does not count a value the copy leaves as it is among the values it replaces', async () => {
    // Beta's headcount already holds the source's value.
    const same = { ...PREVIEW, results: PREVIEW.results.map((r) => (r.entityName === 'Beta' && r.metric === 'headcount' ? { ...r, destinationValue: 10 } : r)) };
    vi.mocked(copyMasterData).mockResolvedValue(same as never);
    renderPage();
    expect(await screen.findByText('admin.copy.bilan.writeReplacing:5/1 admin.copy.bilan.notCopied:2 admin.copy.bilan.undo')).toBeInTheDocument();
  });

  it('says a copy that writes over nothing, and a refusal of the server beside the pill', async () => {
    const fresh = { ...PREVIEW, results: PREVIEW.results.map((r) => ({ ...r, destinationValue: null })) };
    vi.mocked(copyMasterData).mockResolvedValueOnce(fresh as never);
    renderPage();
    expect(await screen.findByText('admin.copy.bilan.write:5 admin.copy.bilan.notCopied:2 admin.copy.bilan.undo')).toBeInTheDocument();
    // One effect among the values written: the filters still name the lines left aside.
    expect(screen.queryByRole('button', { name: /admin\.copy\.effects\.replace/ })).toBeNull();
    vi.mocked(copyMasterData).mockRejectedValueOnce({ response: { status: 403, data: { code: 'DATA_FROZEN_ACTION', message: 'Copy not allowed', params: {} } } });
    fireEvent.click(copyButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/.+/));
  });
  it('shows every line again when the chosen effect has no line in a new preview', async () => {
    const thisYear = new Date().getFullYear();
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.effects.replace 2' }));
    expect(grid.props.rowData).toHaveLength(2);
    // The next preview replaces nothing.
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, results: PREVIEW.results.map((r) => ({ ...r, destinationValue: null })) } as never);
    await pickYear('admin.copy.destinationYear', thisYear + 1);
    expect(await screen.findByText('admin.copy.bilan.write:5 admin.copy.bilan.notCopied:2 admin.copy.bilan.undo')).toBeInTheDocument();
    expect(grid.props.rowData).toHaveLength(7);
  });

  it('judges the same year on both sides on screen: nothing is sent, one sentence says why', async () => {
    const thisYear = new Date().getFullYear();
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    await pickYear('admin.copy.destinationYear', thisYear - 1);
    expect(await screen.findByText('admin.copy.sameYear')).toBeInTheDocument();
    expect(copyButton()).toBeDisabled();
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(copyMasterData).toHaveBeenCalledTimes(1);
  });

  it('never shows the server sentence of a refused preview, and offers no retry of a refusal', async () => {
    vi.mocked(copyMasterData).mockRejectedValueOnce({ response: { status: 400, data: { statusCode: 400, message: 'Unsupported company metric x' } } });
    renderPage();
    expect(await screen.findByText('ops:operations.previewRefused')).toBeInTheDocument();
    expect(screen.queryByText(/Unsupported/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.retry' })).toBeNull();
  });

  it('keeps the lines under Calculating while a new preview runs and while the freeze of a new year is read', async () => {
    const thisYear = new Date().getFullYear();
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    let answer: (value: unknown) => void = () => undefined;
    vi.mocked(copyMasterData).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }) as never);
    await pickYear('admin.copy.destinationYear', thisYear + 1);
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(2));
    expect(grid.props.rowData).toHaveLength(7);
    expect(grid.props.loading).toBe(true);
    expect(screen.queryByText(BILAN)).toBeNull();
    expect(copyButton()).toBeDisabled();
    // The filters keep their place, inactive, until the answer.
    expect(screen.getByRole('button', { name: 'ops:operations.effects.all 7' })).toBeDisabled();
    // The former lines answer other options: no export of them.
    expect(exportButton()).toBeDisabled();
    await act(async () => { answer(PREVIEW); });
    expect(await screen.findByText(BILAN)).toBeInTheDocument();
    expect(exportButton()).toBeEnabled();
    // The freeze of another year is being read: the grid stays, under "Calculating…".
    freezeState.loading = true;
    try {
      grid.props = undefined;
      await pickYear('admin.copy.destinationYear', thisYear + 2);
      expect(grid.props?.rowData).toHaveLength(7);
      expect(grid.props.loading).toBe(true);
      expect(copyButton()).toBeDisabled();
    } finally {
      freezeState.loading = false;
    }
  });


  it('keeps the value the copy replaced beside the one it wrote, once copied', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    await screen.findByText(BILAN);
    // The server reads the destination before it writes: its answer names the value replaced.
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, dryRun: false } as never);
    fireEvent.click(copyButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    await screen.findByText('admin.copy.copyDone:5 admin.copy.copySkipped:2');
    const alpha = grid.props.rowData.find((line: any) => line.entityName === 'Alpha' && line.metric === 'headcount');
    expect(alpha).toMatchObject({ destinationValue: 8, newValue: 10 });
    const newValue = grid.props.columnDefs.find((col: any) => col.field === 'newValue');
    expect(newValue.cellStyle({ data: alpha })).toMatchObject({ fontWeight: '500' });
  });


  it('takes the answer of the last preview only, when the options come back to former ones', async () => {
    const thisYear = new Date().getFullYear();
    const deferred = () => { let resolve!: (value: unknown) => void; let reject!: (error: unknown) => void; const promise = new Promise((ok, ko) => { resolve = ok; reject = ko; }); return { promise, resolve, reject }; };
    const first = deferred();
    const last = deferred();
    vi.mocked(copyMasterData)
      .mockImplementationOnce(() => first.promise as never)
      .mockResolvedValueOnce(PREVIEW as never)
      .mockImplementationOnce(() => last.promise as never);
    renderPage();
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(1));
    const destination = screen.getByRole('combobox', { name: 'admin.copy.destinationYear' }).textContent!;
    const other = Number(destination) === thisYear + 1 ? thisYear + 2 : thisYear + 1;
    await pickYear('admin.copy.destinationYear', other);
    await waitFor(() => expect(grid.props.rowData).toHaveLength(7));
    await pickYear('admin.copy.destinationYear', Number(destination));
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(3));
    // The first preview, for the same options, answers late: the page waits for the last one.
    await act(async () => { first.resolve({ ...PREVIEW, results: PREVIEW.results.slice(0, 2) }); });
    expect(grid.props.loading).toBe(true);
    expect(copyButton()).toBeDisabled();
    await act(async () => { last.resolve(PREVIEW); });
    await waitFor(() => expect(grid.props.loading).toBe(false));
    expect(grid.props.rowData).toHaveLength(7);
  });

  it('drops a failure of a former preview that answers beside a fresh one', async () => {
    const thisYear = new Date().getFullYear();
    let fail!: (error: unknown) => void;
    vi.mocked(copyMasterData)
      .mockImplementationOnce(() => new Promise((_ok, ko) => { fail = ko; }) as never)
      .mockResolvedValueOnce(PREVIEW as never)
      .mockResolvedValueOnce(PREVIEW as never);
    renderPage();
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(1));
    const destination = screen.getByRole('combobox', { name: 'admin.copy.destinationYear' }).textContent!;
    const other = Number(destination) === thisYear + 1 ? thisYear + 2 : thisYear + 1;
    await pickYear('admin.copy.destinationYear', other);
    await screen.findByText(BILAN);
    await pickYear('admin.copy.destinationYear', Number(destination));
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(3));
    await screen.findByText(BILAN);
    await act(async () => { fail(new Error('network')); });
    expect(screen.queryByText(/admin\.copy\.previewFailed/)).toBeNull();
    expect(screen.getByText(BILAN)).toBeInTheDocument();
    expect(copyButton()).toBeEnabled();
  });


  it('shows no line of the former options when the preview of new ones fails', async () => {
    const thisYear = new Date().getFullYear();
    vi.mocked(copyMasterData).mockResolvedValueOnce(PREVIEW as never).mockRejectedValueOnce(new Error('network'));
    renderPage();
    await screen.findByText(BILAN);
    expect(grid.props.rowData).toHaveLength(7);
    const destination = Number(screen.getByRole('combobox', { name: 'admin.copy.destinationYear' }).textContent);
    await pickYear('admin.copy.destinationYear', destination === thisYear + 1 ? thisYear + 2 : thisYear + 1);
    expect(await screen.findByText(/admin\.copy\.previewFailed/)).toBeInTheDocument();
    expect(grid.props.rowData).toEqual([]);
    expect(copyButton()).toBeDisabled();
    expect(exportButton()).toBeDisabled();
  });

});

/** The locale file's sentence for a key and its count, with its values put in. */
function sentenceT(masterData: { admin: { copy: Record<string, unknown> } }) {
  return (key: string, options: Record<string, unknown> = {}) => {
    const name = key.replace('admin.copy.', '');
    const copy = masterData.admin.copy as Record<string, string>;
    const text = copy[`${name}_${options.count === 1 ? 'one' : 'other'}`] ?? copy[name] ?? key;
    return text.replace(/{{(\w+)}}/g, (_, value: string) => String(options[value]));
  };
}

/**
 * The page waits from the first drawing after a change: filters in place and inactive with their counts,
 * the grid under its wait with its columns at least as wide, Copy off. One line per option: each asks
 * for a new preview.
 */
describe('MasterDataCopyPage waits from the first drawing after a change', () => {
  const Y = new Date().getFullYear();
    const answered = () => waitFor(() => {
    const last = lastDrawing(journal.entries);
    expect(last.grid?.props.loading).toBe(false);
    expect(last.filters).toMatchObject({ disabled: false });
    expect(last.filters!.effects.length).toBeGreaterThanOrEqual(2);
  });
  /** Opens a select and returns the click on one of its options. */
  const option = (select: string, name: string) => async () => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: select }));
    const choice = within(await screen.findByRole('listbox')).getByRole('option', { name });
    return () => fireEvent.click(choice);
  };
  const CASES = [
    { option: 'source year', change: option('admin.copy.sourceYear', String(Y + 1)) },
    { option: 'destination year', change: option('admin.copy.destinationYear', String(Y + 1)) },
    { option: 'data sources', change: option('admin.copy.dataSources', 'admin.freeze.scopeDepartments') },
    { option: 'metrics', change: option('admin.copy.companyMetrics', 'admin.copy.metrics.turnover') },
  ];

  beforeEach(() => {
    journal.entries = [];
    vi.mocked(copyMasterData).mockReset();
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
  });

  it('after a failed preview, from the first drawing after a change', async () => {
    vi.mocked(copyMasterData).mockRejectedValueOnce(new Error('network'));
    renderPage();
    await screen.findByText(/admin\.copy\.previewFailed/);
    const act = await option('admin.copy.destinationYear', String(Y + 1))();
    const start = journal.entries.length;
    act();
    await answered();
    const after = operationDrawings(journal.entries, start);
    const end = after.findIndex((drawing) => drawing.grid && !drawing.grid.props.loading);
    expect(end).toBeGreaterThan(0);
    for (const drawing of after.slice(0, end)) expect(drawing.grid?.props.loading).toBe(true);
  });

  // Each case again with the grid slow to draw the answer: nothing outside it moves before it has.
  it.each(CASES.flatMap((entry) => [{ ...entry, late: '' }, { ...entry, late: '(drawn late)' }]))('$option $late', async ({ change, late }) => {
    renderPage();
    await answered();
    const apply = await change();
    const before = lastDrawing(journal.entries);
    const start = journal.entries.length;
    if (late) await drawnLate(apply);
    else apply();
    await answered();
    expectStillWhileWaiting(journal.entries, start, before, { drawnLate: !!late });
  });

  // The grid itself says when it drew an answer (AG Grid's events): no wait is left without an end.
  describe('on the real grid, the wait ends', () => {
    beforeEach(() => {
      grid.real = true;
      drawn.real = true;
    });
    afterEach(() => {
      grid.real = false;
    });
    const settled = async () => {
      await waitFor(() => expect(grid.props.loading).toBe(false), { timeout: 3000 });
      expect(screen.queryByText('ops:operations.calculating')).toBeNull();
    };

    it('at the first opening', async () => {
      renderPage();
      await waitFor(() => expect(copyButton()).toBeEnabled(), { timeout: 3000 });
      await settled();
    });

    it('with no line to show', async () => {
      vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, results: [], summary: { totalItems: 0, processed: 0, skipped: 0, errors: 0 } } as never);
      renderPage();
      await screen.findByText(/admin\.copy\.nothingToCopy/);
      await settled();
    });

    it('after a failed preview', async () => {
      vi.mocked(copyMasterData).mockRejectedValueOnce(new Error('network'));
      renderPage();
      await screen.findByText(/admin\.copy\.previewFailed/);
      await settled();
    });

    it('with the very lines of the former answer under other options', async () => {
      renderPage();
      await waitFor(() => expect(copyButton()).toBeEnabled(), { timeout: 3000 });
      (await option('admin.copy.destinationYear', String(Y + 1))())();
      await settled();
      (await option('admin.copy.destinationYear', String(Y + 2))())();
      await settled();
      expect(copyButton()).toBeEnabled();
    });

    it('when the page goes during a wait', async () => {
      const view = renderPage();
      await waitFor(() => expect(copyButton()).toBeEnabled(), { timeout: 3000 });
      vi.mocked(copyMasterData).mockImplementationOnce(() => new Promise(() => undefined) as never);
      (await option('admin.copy.destinationYear', String(Y + 1))())();
      view.unmount();
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    });
  });

  // A failure lets go of the image held: the next wait shows an empty grid, then the new image.
  it.each([CASES[2], CASES[3]])('after a failed preview, then $option', async ({ change }) => {
    renderPage();
    await answered();
    vi.mocked(copyMasterData).mockRejectedValueOnce(new Error('network'));
    (await option('admin.copy.destinationYear', String(Y + 1))())();
    await screen.findByText(/admin\.copy\.previewFailed/);
    const act = await change();
    const start = journal.entries.length;
    act();
    await answered();
    expectEmptyWhileWaiting(journal.entries, start);
  });

  // What the copy did stays whole under the wait; its result goes with the change.
  it.each([CASES[1], CASES[3]])('after a copy done, then $option', async ({ change }) => {
    renderPage();
    await answered();
    fireEvent.click(copyButton());
    const dialog = await screen.findByRole('dialog');
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, dryRun: false } as never);
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    await screen.findByText('admin.copy.copyDone:5 admin.copy.copySkipped:2');
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const act = await change();
    const before = lastDrawing(journal.entries);
    expect(before.filters!.effects).toEqual(journalFilters([{ id: 'copy', count: 3 }, { id: 'replace', count: 2 }, { id: 'skip', count: 2 }]));
    const start = journal.entries.length;
    act();
    expect(screen.queryByText('admin.copy.copyDone:5 admin.copy.copySkipped:2')).toBeNull();
    await answered();
    expectStillWhileWaiting(journal.entries, start, before);
  });

  // The effect chosen stays chosen under the wait, and at the answer while it has lines there.
  it('keeps the effect chosen across an option change, its lines being in the new image', async () => {
    renderPage();
    await answered();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.effects.replace 2' }));
    let answer: (value: unknown) => void = () => undefined;
    vi.mocked(copyMasterData).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }) as never);
    (await option('admin.copy.destinationYear', String(Y + 1))())();
    expect(grid.props.loading).toBe(true);
    expect(screen.getByRole('button', { name: 'admin.copy.effects.replace 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'admin.copy.effects.replace 2' })).toBeDisabled();
    expect(grid.props.rowData).toHaveLength(2);
    await act(async () => { answer(PREVIEW); });
    await answered();
    expect(screen.getByRole('button', { name: 'admin.copy.effects.replace 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(grid.props.rowData).toHaveLength(2);
  });
});

describe('MasterDataCopyPage keyboard', () => {
  beforeEach(() => {
    vi.mocked(copyMasterData).mockReset();
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
  });

  it('lets the keyboard go through every title of the real grid with Tab and Shift+Tab', async () => {
    grid.real = true;
    try {
      const { container } = renderPage();
      await screen.findByText(BILAN);
      await waitFor(() => expect(container.querySelectorAll('.ag-header-cell').length).toBeGreaterThan(3));
      const walk = walkGridHeader(container);
      expect(walk.errors).toEqual([]);
      expect(walk.reached).toBeGreaterThan(3);
    } finally {
      grid.real = false;
    }
  });
});

describe('copyResultMessage', () => {
  it('says the values written into the destination year, then the lines skipped with their reason', () => {
    const done = { written: 5, year: 2027, skipped: 2, reasons: 'No data for source year: 2' };
    expect(copyResultMessage(sentenceT(enMasterData), done)).toBe('5 values written into 2027. 2 lines skipped (No data for source year: 2).');
    expect(copyResultMessage(sentenceT(enMasterData), { ...done, written: 1, skipped: 0 })).toBe('1 value written into 2027.');
    expect(copyResultMessage(sentenceT(frMasterData), { ...done, reasons: "Aucune donnée pour l'année source : 2" }))
      .toBe("5 valeurs écrites dans 2027. 2 lignes ignorées (Aucune donnée pour l'année source : 2).");
    for (const masterData of [deMasterData, esMasterData]) {
      expect(copyResultMessage(sentenceT(masterData), { ...done, skipped: 1 })).toMatch(/^5 .*2027.*\. 1 .+\(No data for source year: 2\)\.$/);
    }
  });
});

describe('copyEntityLabel', () => {
  it('words a department with no name in each language', () => {
    const row = { entityType: 'department' as const, entityName: null };
    expect(copyEntityLabel(opsT(frOps), row)).toBe('Département inconnu');
    expect(copyEntityLabel(opsT(deOps), row)).toBe('Unbekannte Abteilung');
    expect(copyEntityLabel(opsT(esOps), row)).toBe('Departamento desconocido');
    expect(copyEntityLabel(opsT(enOps), row)).toBe('Unknown department');
    expect(copyEntityLabel(opsT(frOps), { entityType: 'department', entityName: '  ' })).toBe('Département inconnu');
    expect(copyEntityLabel(opsT(enOps), { entityType: 'department', entityName: 'Finance (Fromage)' })).toBe('Finance (Fromage)');
    expect(copyEntityLabel(opsT(enOps), { entityType: 'company', entityName: 'Fromage' })).toBe('Fromage');
  });

  it('words a company with no name in each language', () => {
    const row = { entityType: 'company' as const, entityName: null };
    expect(copyEntityLabel(opsT(frOps), row)).toBe('Société inconnue');
    expect(copyEntityLabel(opsT(deOps), row)).toBe('Unbekanntes Unternehmen');
    expect(copyEntityLabel(opsT(esOps), row)).toBe('Empresa desconocida');
    expect(copyEntityLabel(opsT(enOps), row)).toBe('Unknown company');
    expect(copyEntityLabel(opsT(frOps), { entityType: 'company', entityName: '  ' })).toBe('Société inconnue');
    expect(copyEntityLabel(opsT(frOps), row)).not.toBe('Unknown company');
  });
});

describe('copyStatusLabel', () => {
  it('words skip reasons in French and keeps the English sentences out', () => {
    const t = statusT(frMasterData);
    const noData = copyStatusLabel(t, 'no_data_for_source_year');
    const failed = copyStatusLabel(t, 'failed_to_copy_metrics');
    expect(noData).toBe("Aucune donnée pour l'année source");
    expect(failed).toBe('Échec de la copie des indicateurs');
    expect(frMasterData.admin.copy.status.noDataForSourceYear).toBe(noData);
    expect(frMasterData.admin.copy.status.failedToCopyMetrics).toBe(failed);
    expect(noData).not.toBe('No data for source year');
    expect(failed).not.toBe('Failed to copy metrics');
    expect(noData).not.toContain('No data');
    expect(failed).not.toContain('Failed to copy');
    expect(copyStatusLabel(t, 'No data for source year')).toBe('Ignoré');
    expect(copyStatusLabel(t, 'Failed to copy metrics')).toBe('Ignoré');
    expect(copyStatusLabel(t, null)).toBe('Ignoré');
  });

  it('words the same codes in German, Spanish and English', () => {
    expect(copyStatusLabel(statusT(deMasterData), 'no_data_for_source_year')).toBe('Keine Daten für das Quelljahr');
    expect(copyStatusLabel(statusT(deMasterData), 'failed_to_copy_metrics')).toBe('Die Kennzahlen konnten nicht kopiert werden');
    expect(copyStatusLabel(statusT(esMasterData), 'no_data_for_source_year')).toBe('No hay datos para el año de origen');
    expect(copyStatusLabel(statusT(esMasterData), 'failed_to_copy_metrics')).toBe('No se pudieron copiar los indicadores');
    expect(copyStatusLabel(statusT(enMasterData), 'no_data_for_source_year')).toBe('No data for source year');
    expect(copyStatusLabel(statusT(enMasterData), 'failed_to_copy_metrics')).toBe('Failed to copy metrics');
    expect(deMasterData.admin.copy.status.noDataForSourceYear).not.toBe(enMasterData.admin.copy.status.noDataForSourceYear);
    expect(esMasterData.admin.copy.status.failedToCopyMetrics).not.toBe(enMasterData.admin.copy.status.failedToCopyMetrics);
  });
});
