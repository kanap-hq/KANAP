import React from 'react';
import { fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

const theme = createAppTheme('light');
const render = (ui: React.ReactElement) => rtlRender(ui, {
  wrapper: ({ children }) => <ThemeProvider theme={theme}>{children}</ThemeProvider>,
});

vi.mock('react-i18next', () => {
  const t = (key: string) => key;
  const translation = { t, i18n: { language: 'fr-FR', resolvedLanguage: 'fr' } };
  return { useTranslation: () => translation };
});

vi.mock('../../api', () => ({ default: { get: vi.fn() } }));

import api from '../../api';
import CsvExportDialogV2 from './CsvExportDialogV2';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;

describe('CsvExportDialogV2', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (url: string) => (
      url.endsWith('/csv-fields')
        ? { data: { fields: [{ csvColumn: 'name', exportable: true, importable: true }], presets: [] } }
        : { data: 'name\n', headers: {} }
    ));
    Object.assign(window.URL, { createObjectURL: vi.fn(() => 'blob:export'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const stubStorage = (initial: Record<string, string> = {}) => {
    const store = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    });
    return store;
  };

  it('downloads the file and closes', async () => {
    const onClose = vi.fn();
    render(<CsvExportDialogV2 open onClose={onClose} endpoint="/assets" />);
    expect(await screen.findByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'csv.exportData' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape and on the cross without sending anything', async () => {
    const onClose = vi.fn();
    render(<CsvExportDialogV2 open onClose={onClose} endpoint="/assets" />);
    expect(await screen.findByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'labels.closeDialog' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(get).not.toHaveBeenCalledWith('/assets/export', expect.anything());
  });

  it('does not export on Enter on a choice', async () => {
    stubStorage();
    const onClose = vi.fn();
    render(<CsvExportDialogV2 open onClose={onClose} endpoint="/assets" />);
    expect(await screen.findByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    for (const radio of screen.getAllByRole('radio')) {
      // A prevented Enter is what keeps the browser from submitting the form.
      expect(fireEvent.keyDown(radio, { key: 'Enter' })).toBe(false);
    }
    expect(get).not.toHaveBeenCalledWith('/assets/export', expect.anything());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not export on Enter on a field box', async () => {
    const onClose = vi.fn();
    render(<CsvExportDialogV2 open onClose={onClose} endpoint="/assets" />);
    fireEvent.mouseDown(await screen.findByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'csv.customSelection' }));
    // The field groups start folded: their boxes are in the page, out of sight.
    const boxes = await screen.findAllByRole('checkbox', { hidden: true });
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(false);
    expect(get).not.toHaveBeenCalledWith('/assets/export', expect.anything());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open with the error when the export fails', async () => {
    get.mockImplementation(async (url: string) => {
      if (url.endsWith('/csv-fields')) {
        return { data: { fields: [{ csvColumn: 'name', exportable: true, importable: true }], presets: [] } };
      }
      throw { response: { status: 500, data: { message: 'Boom' } } };
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onClose = vi.fn();
    render(<CsvExportDialogV2 open onClose={onClose} endpoint="/assets" />);
    expect(await screen.findByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'csv.exportData' }));
    expect(await screen.findByText('messages.exportFailed')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('offers the importable application file by default and sends the reading preset only on request', async () => {
    get.mockResolvedValueOnce({ data: {
      fields: [{ csvColumn: 'name', exportable: true, importable: true }],
      presets: [{ name: 'reading', label: 'Companies and deployments (read only)', fields: ['name'] }],
    } });
    const onClose = vi.fn();
    const dialog = (open: boolean) => <CsvExportDialogV2 open={open} onClose={onClose} endpoint="/applications" />;
    const view = render(dialog(true));
    const select = await screen.findByRole('combobox');
    expect(select).toHaveTextContent('csv.presets.applications.full');
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByRole('option', { name: 'Companies and deployments (read only)' }));
    fireEvent.click(screen.getByRole('button', { name: 'csv.exportData' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/applications/export', expect.objectContaining({
      params: expect.objectContaining({ scope: 'data', language: 'fr', preset: 'reading' }),
    })));
    view.rerender(dialog(false));
    view.rerender(dialog(true));
    expect(await screen.findByRole('combobox')).toHaveTextContent('csv.presets.applications.full');
  });

  it('writes the file in the screen language, and says so', async () => {
    render(<CsvExportDialogV2 open onClose={() => undefined} endpoint="/assets" />);
    expect(await screen.findByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    expect(screen.queryByText('csv.exportDescriptionFlexible')).toBeNull();
    expect(screen.getAllByText('csv.exportPreset').length).toBeGreaterThan(0);
    expect(screen.getByText('csv.fieldsSelected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'csv.exportData' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/assets/export', expect.objectContaining({
      params: expect.objectContaining({ scope: 'data', language: 'fr' }),
    })));
  });

  it('sends the filters of the list and says which rows the file holds', async () => {
    render(
      <CsvExportDialogV2
        open
        onClose={() => undefined}
        endpoint="/applications"
        params={{ q: 'erp', filters: '{"lifecycle":{"filterType":"set","values":["active"]}}', ownerUserId: 'u1' }}
        scopeSummary="6 applications, following the filters of the list."
      />,
    );
    expect(await screen.findByText('6 applications, following the filters of the list.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'csv.exportData' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/applications/export', expect.objectContaining({
      params: expect.objectContaining({ q: 'erp', ownerUserId: 'u1', scope: 'data', filters: expect.stringContaining('lifecycle') }),
    })));
  });
  it('offers CSV or Excel, sends the choice and remembers it', async () => {
    const store = stubStorage();
    get.mockImplementation(async (url: string) => (
      url.endsWith('/csv-fields')
        ? { data: { fields: [{ csvColumn: 'name', exportable: true, importable: true }], presets: [] } }
        : { data: new Blob(['xlsx']), headers: {} }
    ));
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
    render(<CsvExportDialogV2 open onClose={() => undefined} endpoint="/portfolio/projects" params={{ rows: 'list', q: 'alpha' }} />);
    expect(await screen.findByText('ops:operations.budgetFile.format')).toBeInTheDocument();
    const csv = screen.getByRole('radio', { name: 'ops:operations.budgetFile.formatCsv' });
    const xlsx = screen.getByRole('radio', { name: 'ops:operations.budgetFile.formatXlsx' });
    expect(csv).toBeChecked();
    // With a format choice, nothing calls the export CSV only. The CSV-file note stays put when Excel is selected.
    expect(screen.queryByText('csv.exportDescription')).toBeNull();
    expect(screen.queryByText('csv.exportDescriptionFlexible')).toBeNull();
    expect(screen.getByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    fireEvent.click(xlsx);
    expect(xlsx).toBeChecked();
    expect(store.get('kanap.exportFormat')).toBe('xlsx');
    expect(screen.getByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    expect(screen.queryByText('csv.exportDescriptionFlexible')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'csv.exportData' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/portfolio/projects/export', expect.objectContaining({
      params: expect.objectContaining({ rows: 'list', q: 'alpha', scope: 'data', format: 'xlsx' }),
    })));
    await waitFor(() => expect(clicked).toEqual(['data.xlsx']));
  });

  it('opens on the format chosen last in any export dialog, and sends no format for CSV', async () => {
    stubStorage({ 'kanap.exportFormat': 'xlsx' });
    render(<CsvExportDialogV2 open onClose={() => undefined} endpoint="/tasks" />);
    expect(await screen.findByRole('radio', { name: 'ops:operations.budgetFile.formatXlsx' })).toBeChecked();
    expect(screen.getByText('csv.csvFileNoteFlexible')).toBeInTheDocument();
    expect(screen.queryByText('csv.exportDescriptionFlexible')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'ops:operations.budgetFile.formatCsv' }));
    fireEvent.click(screen.getByRole('button', { name: 'csv.exportData' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/tasks/export', expect.anything()));
    const exportCall = get.mock.calls.find(([url]) => url === '/tasks/export');
    expect(exportCall?.[1]?.params?.format).toBeUndefined();
  });
});
