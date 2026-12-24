import React from 'react';
import { fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const t = (key: string) => key;
  const translation = { t, i18n: { language: 'fr', resolvedLanguage: 'fr' } };
  return { useTranslation: () => translation };
});
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { importXlsx: true } }, isLoading: false }) }));
const agent = vi.hoisted(() => ({ available: true, reasons: [] as string[] }));
vi.mock('../../ai/useAiCapabilities', () => ({
  useAiCapabilities: () => ({ data: { surfaces: { chat: { available: agent.available, reasons: agent.reasons } } } }),
}));

import api from '../../api';
import { takeHandedFile } from '../../ai/fileHandoff';
import CsvImportDialog from './CsvImportDialog';
import CsvImportDialogV2 from './CsvImportDialogV2';

const { get, post } = api as unknown as Record<'get' | 'post', ReturnType<typeof vi.fn>>;
const MISSING = { row: 0, message: 'Missing required columns: name', code: 'CSV_HEADER_MISSING_COLUMNS', params: { missing: 'Nom' } };
const file = new File(['Application;Remarques'], 'Applications.csv', { type: 'text/csv' });

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

async function refuse(dialog: React.ReactElement, check: string, errors: unknown[] = [MISSING]) {
  post.mockResolvedValueOnce({ data: { ok: false, dryRun: true, total: 0, inserted: 0, updated: 0, skipped: 0, errors, warnings: [] } });
  rtlRender(
    <MemoryRouter initialEntries={['/list']}>
      <ThemeProvider theme={createAppTheme('light')}>{dialog}<Where /></ThemeProvider>
    </MemoryRouter>,
  );
  fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
  fireEvent.click(screen.getByRole('button', { name: check }));
  await screen.findAllByText(/CSV_HEADER|CSV_X|csv\.headerError|csv\.rowError/);
}

describe('ImportHeaderHelp', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    agent.available = true;
    agent.reasons = [];
    takeHandedFile();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('gives the refused file to the assistant, with the request of the dialog', async () => {
    const onClose = vi.fn();
    await refuse(<CsvImportDialogV2 open onClose={onClose} endpoint="/applications" title="Import applications" />, 'buttons.validate');
    expect(screen.getByText('csv.headerHelpAgent')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'csv.giveFileToAgent' }));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ai'));
    expect(takeHandedFile()).toEqual({ file, text: 'Import applications' });
    expect(takeHandedFile()).toBeNull();
  });

  it('offers the template where the refusal is', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    await refuse(<CsvImportDialogV2 open onClose={() => undefined} endpoint="/applications" />, 'buttons.validate');
    fireEvent.click(screen.getByRole('button', { name: 'csv.downloadTemplate' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/applications/export', expect.objectContaining({ params: { scope: 'template', language: 'fr' } })));
  });

  it('offers both in the simple dialog too', async () => {
    await refuse(<CsvImportDialog open onClose={() => undefined} endpoint="/contacts" />, 'csv.preflightCheck');
    expect(screen.getByText('csv.headerHelpAgent')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'csv.giveFileToAgent' })).toBeInTheDocument();
  });

  it('offers the assistant while its included model waits for its acceptance', async () => {
    agent.available = false;
    agent.reasons = ['tenant_disabled', 'builtin_not_accepted'];
    await refuse(<CsvImportDialogV2 open onClose={() => undefined} endpoint="/applications" />, 'buttons.validate');
    expect(screen.getByRole('button', { name: 'csv.giveFileToAgent' })).toBeInTheDocument();
  });

  it('names the template alone when the person has no assistant, or when it does not import this list', async () => {
    agent.available = false;
    await refuse(<CsvImportDialogV2 open onClose={() => undefined} endpoint="/applications" />, 'buttons.validate');
    expect(screen.getByText('csv.headerHelp')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'csv.giveFileToAgent' })).toBeNull();
  });

  it('names the template alone for the users file', async () => {
    await refuse(<CsvImportDialog open onClose={() => undefined} endpoint="/users" />, 'csv.preflightCheck');
    expect(screen.getByText('csv.headerHelp')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'csv.giveFileToAgent' })).toBeNull();
  });

  it('says nothing for an error about a row', async () => {
    await refuse(<CsvImportDialogV2 open onClose={() => undefined} endpoint="/applications" />, 'buttons.validate', [{ row: 2, message: 'Bad', code: 'CSV_X' }]);
    expect(screen.queryByText('csv.headerHelp')).toBeNull();
    expect(screen.queryByText('csv.headerHelpAgent')).toBeNull();
  });
});
