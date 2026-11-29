import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

vi.mock('react-i18next', () => {
  // The key, with the count a sentence carries.
  const t = (key: string, options?: { count?: number }) => (options?.count !== undefined ? `${key}:${options.count}` : key);
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
// The full grid's options, kept for the test that reads its columns.
const grid = vi.hoisted(() => ({ props: undefined as any }));
vi.mock('ag-grid-react', () => ({
  AgGridReact: (props: unknown) => {
    grid.props = props;
    return null;
  },
}));
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../../hooks/useFreezeState', () => ({ useFreezeState: () => ({ data: undefined, isLoading: false }) }));
vi.mock('../../../services/masterDataOperations', () => ({ copyMasterData: vi.fn() }));
vi.mock('../../../components/AgGridBox', () => ({ default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> }));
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

describe('MasterDataCopyPage header', () => {
  beforeEach(() => vi.mocked(copyMasterData).mockReset());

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

describe('MasterDataCopyPage export', () => {
  beforeEach(() => vi.mocked(copyMasterData).mockReset());

  it('offers the server export of the preview, held once the copy has run', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    const exportButton = screen.getByRole('button', { name: 'reports.shared.exportTable' });
    expect(exportButton).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'reports.shared.exportTable' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'reports.shared.exportTable' })).toBeDisabled());
  });
});

describe('MasterDataCopyPage preview and copy', () => {
  beforeEach(() => vi.mocked(copyMasterData).mockReset());

  it('previews in three numbers, the skipped lines with their reason, and the first five lines in the page order', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    expect(screen.getByText('admin.copy.dryRunHint')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    await screen.findByText('admin.copy.summary.totalRows');
    expect(copyMasterData).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }));
    expect(screen.getByText('admin.copy.summary.readyToCopy').nextSibling).toHaveTextContent('5');
    expect(screen.getByText('admin.copy.summary.skipped').nextSibling).toHaveTextContent('2admin.copy.status.noDataForSourceYear: 2');
    expect(screen.queryByText('admin.copy.summary.errors')).toBeNull();
    const table = screen.getByRole('table');
    const names = within(table).getAllByRole('row').slice(1, 6).map((tr) => tr.querySelector('td')?.textContent);
    expect(names).toEqual(['Alpha', 'Alpha', 'Beta', 'Beta', 'Gamma']);
    expect(within(table).getByText('common:operationPanel.moreLines:2')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'admin.copy.showAllLines:7' })).toBeInTheDocument();
    // Two of the five values written replace one the destination holds.
    expect(screen.getByText('admin.copy.replaceWarning:2')).toBeInTheDocument();
  });

  it('holds every column of the full grid within the grid of a 1,280 px window, outside the page frame, and keeps the name in view in a narrower one', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    fireEvent.click(await screen.findByRole('button', { name: 'admin.copy.showAllLines:7' }));
    await waitFor(() => expect(grid.props?.rowData).toHaveLength(7));
    const columns = (): any[] => grid.props.columnDefs.map((col: any) => ({ ...grid.props.defaultColDef, ...col }));
    const byField = () => Object.fromEntries(columns().map((col) => [col.field, col]));
    // The smallest widths the columns' texts need and the grid's two borders, in the 1,018 px the content area has in a 1,280 px window.
    const smallest = columns().reduce((sum, col) => sum + col.minWidth, 0) + 2;
    expect(smallest).toBeLessThanOrEqual(1018);
    const frame = screen.getByRole('heading', { level: 1 }).parentElement!.parentElement!;
    expect(frame).toContainElement(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    expect(frame).not.toContainElement(screen.getByRole('heading', { name: 'admin.copy.allLinesTitle' }));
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

  it('copies once confirmed, the confirmation saying how many values it replaces', async () => {
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('admin.copy.confirmTitle')).toBeInTheDocument();
    expect(within(dialog).getByText('admin.copy.replaceWarning:2')).toBeInTheDocument();
    expect(copyMasterData).toHaveBeenCalledTimes(1);
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, dryRun: false } as never);
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    await waitFor(() => expect(copyMasterData).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: false })));
    expect(await screen.findByText(/^admin\.copy\.copyDone:5/, {}, { timeout: 2000 })).toHaveAttribute('role', 'status');
    // What the copy did, no longer a preview: no second copy from it.
    expect(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' })).toBeDisabled();
  });

  it('shows what the copy wrote in place of the preview, until an option changes', async () => {
    const thisYear = new Date().getFullYear();
    vi.mocked(copyMasterData).mockResolvedValue(PREVIEW as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' })).toBeEnabled());
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, dryRun: false } as never);
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    // The values written, then the lines left aside with their reason.
    expect(await screen.findByText('admin.copy.copyDone:5 admin.copy.copySkipped:2', {}, { timeout: 2000 })).toHaveAttribute('role', 'status');
    // The preview described the destination before the copy: it goes, with its numbers and its warning.
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('admin.copy.summary.totalRows')).toBeNull();
    expect(screen.queryByText(/admin\.copy\.(replace|write)Warning/)).toBeNull();
    expect(screen.queryByText('admin.copy.dryRunHint')).toBeNull();
    // The copy just read the source's metrics: nothing says there are none.
    expect(screen.queryByText('admin.copy.nothingToCopy')).toBeNull();
    expect(screen.queryByText('admin.copy.copyCompleted')).toBeNull();
    // Another option: the result goes.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'admin.copy.destinationYear' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: String(thisYear + 1) }));
    expect(await screen.findByText('admin.copy.dryRunHint')).toBeInTheDocument();
    expect(screen.queryByText(/admin\.copy\.copyDone/)).toBeNull();
  });

  it('says there is nothing to copy when a dry run answers no line', async () => {
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, summary: { totalItems: 0, processed: 0, skipped: 0, errors: 0 }, results: [] } as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    expect(await screen.findByText('admin.copy.nothingToCopy', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' })).toBeDisabled();
  });

  it('does not count a value the copy leaves as it is among the values it replaces', async () => {
    // Beta's headcount already holds the source's value.
    const same = { ...PREVIEW, results: PREVIEW.results.map((r) => (r.entityName === 'Beta' && r.metric === 'headcount' ? { ...r, destinationValue: 10 } : r)) };
    vi.mocked(copyMasterData).mockResolvedValue(same as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    expect(await screen.findByText('admin.copy.replaceWarning:1')).toBeInTheDocument();
  });

  it('keeps the options as they are while the preview runs: the numbers confirmed are those of the years shown', async () => {
    const thisYear = new Date().getFullYear();
    let answer!: (value: unknown) => void;
    vi.mocked(copyMasterData).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }) as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    await waitFor(() => expect(copyMasterData).toHaveBeenCalledTimes(1));
    expect(copyMasterData).toHaveBeenCalledWith(expect.objectContaining({ sourceYear: thisYear - 1, destinationYear: thisYear }));
    // The destination changed before the answer: refused, the year stays.
    const destination = screen.getByRole('combobox', { name: 'admin.copy.destinationYear' });
    expect(destination).toHaveAttribute('aria-disabled', 'true');
    fireEvent.mouseDown(destination);
    const listbox = screen.queryByRole('listbox');
    if (listbox) fireEvent.click(within(listbox).getByRole('option', { name: String(thisYear + 1) }));
    for (const name of ['admin.copy.sourceYear', 'admin.copy.dataSources', 'admin.copy.companyMetrics']) {
      expect(screen.getByRole('combobox', { name })).toHaveAttribute('aria-disabled', 'true');
    }
    answer(PREVIEW);
    await waitFor(() => expect(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' })).toBeEnabled());
    expect(destination).toHaveTextContent(String(thisYear));
    vi.mocked(copyMasterData).mockResolvedValue({ ...PREVIEW, dryRun: false } as never);
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    await waitFor(() => expect(copyMasterData).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: false, destinationYear: thisYear })));
  });

  it('says a copy that writes over nothing, and a refusal of the server beside the pill', async () => {
    const fresh = { ...PREVIEW, results: PREVIEW.results.map((r) => ({ ...r, destinationValue: null })) };
    vi.mocked(copyMasterData).mockResolvedValueOnce(fresh as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.dryRunBtn' }));
    expect(await screen.findByText('admin.copy.writeWarning:5')).toBeInTheDocument();
    vi.mocked(copyMasterData).mockRejectedValueOnce({ response: { status: 403, data: { code: 'DATA_FROZEN_ACTION', message: 'Copy not allowed', params: {} } } });
    fireEvent.click(screen.getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'admin.copy.copyDataBtn' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/.+/);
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
