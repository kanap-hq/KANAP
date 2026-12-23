import React from 'react';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

const theme = createAppTheme('light');
const render = (ui: React.ReactElement) => rtlRender(ui, {
  wrapper: ({ children }) => <ThemeProvider theme={theme}>{children}</ThemeProvider>,
});

vi.mock('react-i18next', () => {
  // A stable `t` that returns the key, so the tests read which string is shown.
  const t = (key: string) => key;
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});

vi.mock('../../ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ data: undefined }) }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const features = vi.hoisted(() => ({ importXlsx: false }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features }, isLoading: false }) }));

import api from '../../api';
import CsvImportDialogV2 from './CsvImportDialogV2';

const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;

function renderDialog(onClose: () => void = () => undefined) {
  const view = render(<CsvImportDialogV2 open onClose={onClose} endpoint="/portfolio/projects" />);
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['name'], 'projects.csv', { type: 'text/csv' })] } });
  return view;
}

const ENCODING_ERROR = 'This file is not UTF-8 or Windows-1252.';

describe('CsvImportDialogV2', () => {
  beforeEach(() => {
    post.mockReset();
    get.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('offers the application file syntax next to the template', () => {
    render(<CsvImportDialogV2 open onClose={vi.fn()} endpoint="/applications" />);
    expect(screen.getByRole('img', { name: 'csv.applicationsTemplateHint' })).toBeInTheDocument();
  });

  it('shows the server message when the validation request is refused', async () => {
    post.mockRejectedValueOnce({ response: { status: 400, data: { statusCode: 400, message: ENCODING_ERROR } } });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(ENCODING_ERROR);
  });

  it('closes on Escape and on the cross without sending anything, a file chosen', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'labels.closeDialog' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(post).not.toHaveBeenCalled();
  });

  it('still closes on Escape while the check is under way', () => {
    post.mockReturnValueOnce(new Promise(() => undefined));
    const onClose = vi.fn();
    renderDialog(onClose);
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    expect(screen.getByRole('button', { name: 'buttons.validate' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not check the file on Enter on a workflow choice', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const radios = screen.getAllByRole('radio');
    expect(radios.length).toBeGreaterThan(0);
    for (const radio of radios) {
      // A prevented Enter is what keeps the browser from submitting the form.
      expect(fireEvent.keyDown(radio, { key: 'Enter' })).toBe(false);
    }
    expect(post).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('goes back to the file from the check, and loads from the main action', async () => {
    post.mockResolvedValue({
      data: { ok: true, dryRun: true, total: 1, inserted: 1, updated: 0, skipped: 0, errors: [], warnings: [] },
    });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    fireEvent.click(await screen.findByRole('button', { name: 'buttons.back' }));
    expect(screen.getByText('csv.importWorkflow')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    fireEvent.click(await screen.findByRole('button', { name: 'buttons.import' }));
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2][2].params).toEqual(expect.objectContaining({ dryRun: false, operation: 'upsert', language: 'en' }));
  });

  it('shows a fallback when the request fails without a message', async () => {
    post.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('messages.importFailed');
  });

  it('shows the server message when the template download fails', async () => {
    // A 403 without a code reads as the missing-right sentence (apiErrorMessage): a 400 keeps the server words.
    const body = new Blob([JSON.stringify({ statusCode: 400, message: 'Insufficient permission' })], { type: 'application/json' });
    get.mockRejectedValueOnce({ response: { status: 400, data: body } });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'csv.downloadTemplate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Insufficient permission');
  });

  it('sends the screen language with the file', async () => {
    post.mockResolvedValueOnce({
      data: { ok: true, dryRun: true, total: 0, inserted: 0, updated: 0, skipped: 0, errors: [], warnings: [] },
    });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    expect(await screen.findByRole('button', { name: 'buttons.import' })).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith(
      '/portfolio/projects/import',
      expect.any(FormData),
      { params: expect.objectContaining({ language: 'en', dryRun: true, operation: 'upsert' }) },
    );
    // One clearing rule (D21 of 26.11.9): no mode to send.
    expect(post.mock.calls[0][2].params).not.toHaveProperty('mode');
  });

  it('sends the operation of the preset chosen', async () => {
    post.mockResolvedValueOnce({
      data: { ok: true, dryRun: true, total: 0, inserted: 0, updated: 0, skipped: 0, errors: [], warnings: [] },
    });
    renderDialog();
    fireEvent.click(screen.getByText('csv.workflowPresets.updateOnly.label'));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    expect(await screen.findByRole('button', { name: 'buttons.import' })).toBeInTheDocument();
    expect(post.mock.calls[0][2].params).toEqual(expect.objectContaining({ operation: 'update_only' }));
  });

  it.each(['/applications', '/assets', '/tasks', '/incidents', '/portfolio/projects', '/portfolio/requests'])(
    'states the clearing rule in a tooltip beside the title of the %s import',
    (endpoint) => {
      render(<CsvImportDialogV2 open onClose={() => undefined} endpoint={endpoint} />);
      const hint = screen.getByRole('img', { name: 'csv.clearingRule' });
      expect(hint.closest('h2')).toHaveTextContent('csv.importTitle');
    },
  );

  it('says how many stored values the check clears', async () => {
    post.mockResolvedValueOnce({
      data: { ok: true, dryRun: true, total: 2, inserted: 0, updated: 2, skipped: 0, cleared: 3, errors: [], warnings: [] },
    });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    expect(await screen.findByText('csv.valuesWillBeClearedSentence')).toBeInTheDocument();
  });

  it('names the workflow presets and the validate step buttons through i18n', async () => {
    post.mockResolvedValueOnce({
      data: {
        ok: false,
        dryRun: true,
        total: 1,
        inserted: 0,
        updated: 0,
        skipped: 0,
        errors: [{ row: 2, message: 'Name is required' }],
        warnings: [],
      },
    });
    renderDialog();
    expect(screen.getByText('csv.importWorkflow')).toBeInTheDocument();
    expect(screen.getByText('csv.workflowPresets.merge.label')).toBeInTheDocument();
    expect(screen.getByText('csv.workflowPresets.insertOnly.label')).toBeInTheDocument();
    // The full replace preset and the advanced options are gone (T-I6h).
    expect(screen.queryByText('csv.workflowPresets.fullReplace.label')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'csv.advancedOptions' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'buttons.validate' }));
    expect(await screen.findByText('csv.validationFailed')).toBeInTheDocument();
    expect(screen.getByText('csv.rowPrefix')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'buttons.cancel' })).toBeInTheDocument();
  });

  it('takes CSV files only while the server reads no workbook, and both while it does', () => {
    const { unmount } = render(<CsvImportDialogV2 open onClose={() => undefined} endpoint="/portfolio/projects" />);
    expect((document.querySelector('input[type="file"]') as HTMLInputElement).accept).toBe('.csv,text/csv');
    expect(screen.getByText('csv.importTitle')).toBeInTheDocument();
    unmount();
    features.importXlsx = true;
    try {
      render(<CsvImportDialogV2 open onClose={() => undefined} endpoint="/portfolio/projects" />);
      const accept = (document.querySelector('input[type="file"]') as HTMLInputElement).accept;
      expect(accept.split(',')).toEqual(expect.arrayContaining(['.csv', '.xlsx']));
      expect(screen.getByText('buttons.import')).toBeInTheDocument();
      expect(screen.getByText('csv.uploadDescriptionFlexibleWorkbook')).toBeInTheDocument();
      expect(screen.getByText('csv.dragDropFileOrClick')).toBeInTheDocument();
    } finally {
      features.importXlsx = false;
    }
  });
});
