import React from 'react';
import i18n from '../../i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ScheduledTasksPage from './ScheduledTasksPage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';

// The installation's scheduled tasks: a task's switch and its schedule save themselves; a value the
// server refuses shows its reason, and the stored value comes back. The run history opens in the
// common dialog.

vi.mock('../../api', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() },
}));

const TASK = {
  id: 'task-1',
  name: 'vulnerability-feed',
  // The server's own sentence, in English: the page writes the one of the person's language.
  description: 'Reads the published vulnerabilities from the NVD',
  cron_expression: '0 3 * * *',
  enabled: true,
  last_run_at: '2026-11-30T03:00:00.000Z',
  last_status: 'success',
  last_duration_ms: 1200,
  created_at: '2026-10-01T00:00:00.000Z',
  updated_at: '2026-11-30T03:00:00.000Z',
};

let task: typeof TASK;

function renderPage(mode: 'light' | 'dark' = 'light') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <ScheduledTasksPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

/** The task's description in the English interface. */
const DESCRIPTION = 'Reads the vulnerabilities published by the NVD and CVE.org, and matches them with each workspace.';

const refusal = (message: string) => ({ response: { status: 400, data: { statusCode: 400, message } } });

describe('ScheduledTasksPage', () => {
  beforeEach(() => {
    task = { ...TASK };
    vi.mocked(api.get).mockReset().mockImplementation((url: string) => {
      if (url === '/admin/scheduled-tasks') return Promise.resolve({ data: [task] });
      if (url === '/admin/scheduled-tasks/vulnerability-feed/runs') {
        return Promise.resolve({ data: { runs: [{ id: 'run-1', task_name: 'vulnerability-feed', status: 'failure', started_at: '2026-11-30T03:00:00.000Z', finished_at: null, duration_ms: 900, summary: null, error: 'Feed unreachable' }], total: 1 } });
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.post).mockReset();
  });

  it.each(['light', 'dark'] as const)('separates the rows with the border of the theme (%s)', async (mode) => {
    renderPage(mode);
    const cell = (await screen.findByText(DESCRIPTION)).closest('td') as HTMLElement;
    const separator = document.createElement('div');
    separator.style.color = createAppTheme(mode).palette.kanap.border.default;
    expect(getComputedStyle(cell).borderBottomColor).toBe(separator.style.color);
    expect(getComputedStyle(screen.getByRole('columnheader', { name: 'Name' })).borderBottomColor).toBe(separator.style.color);
  });

  it('keeps the status on one line in a column wide enough for its longest label', async () => {
    task = { ...TASK, last_run_at: null, last_status: null, last_duration_ms: null } as unknown as typeof TASK;
    renderPage();
    const label = await screen.findByText('Never run');
    expect(getComputedStyle(label).whiteSpace).toBe('nowrap');
    const statusColumn = label.closest('table')!.querySelectorAll('col')[4] as HTMLElement;
    expect(parseInt(statusColumn.style.width, 10)).toBeGreaterThanOrEqual(160);
  });

  it('turns a task off by itself and says it is saved', async () => {
    vi.mocked(api.patch).mockImplementation(async (_url: string, body: any) => {
      task = { ...task, ...body };
      return { data: task };
    });
    renderPage();
    const toggle = await screen.findByRole('checkbox', { name: 'vulnerability-feed enabled' });
    fireEvent.click(toggle);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/scheduled-tasks/vulnerability-feed', { enabled: false }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(toggle).not.toBeChecked();
  });

  it('puts a switch the server refuses back and says why', async () => {
    vi.mocked(api.patch).mockRejectedValue(refusal('Task cannot be disabled'));
    renderPage();
    const toggle = await screen.findByRole('checkbox', { name: 'vulnerability-feed enabled' });
    fireEvent.click(toggle);
    const reason = await screen.findByText('Task cannot be disabled');
    // It reads under the task's name, the widest cell of the row, not in the narrow switch column.
    expect(reason.closest('td')).toBe(screen.getByText(DESCRIPTION).closest('td'));
    expect(toggle.closest('td')).not.toContainElement(reason);
    expect(toggle).toHaveAttribute('aria-describedby', reason.id);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(toggle).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Not saved')).toBeInTheDocument();
  });

  it('saves a schedule when the field is left', async () => {
    vi.mocked(api.patch).mockImplementation(async (_url: string, body: any) => {
      task = { ...task, ...body };
      return { data: task };
    });
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Schedule of vulnerability-feed' });
    expect(screen.getByText('Daily at 3 AM')).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '0 * * * *' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/scheduled-tasks/vulnerability-feed', { cron_expression: '0 * * * *' }));
    expect(await screen.findByText('Every hour')).toBeInTheDocument();
    expect(field).toHaveValue('0 * * * *');
  });

  it('keeps the stored schedule when the server refuses the new one, with its reason', async () => {
    vi.mocked(api.patch).mockRejectedValue(refusal("Invalid cron expression: 'every day'"));
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Schedule of vulnerability-feed' });
    fireEvent.change(field, { target: { value: 'every day' } });
    fireEvent.blur(field);
    expect(await screen.findByText("Invalid cron expression: 'every day'")).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveValue('0 3 * * *'));
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it("says in the person's language that the server cannot read a schedule, and keeps the stored one", async () => {
    vi.mocked(api.patch).mockRejectedValue({
      response: { status: 400, data: { statusCode: 400, code: 'INVALID_CRON_EXPRESSION', message: "Invalid cron expression: 'pas une cadence'" } },
    });
    await i18n.changeLanguage('fr');
    try {
      renderPage();
      const field = await screen.findByRole('textbox', { name: 'Planification de vulnerability-feed' });
      fireEvent.change(field, { target: { value: 'pas une cadence' } });
      fireEvent.blur(field);
      expect(await screen.findByText(/^Cette planification ne peut pas être lue\./)).toBeInTheDocument();
      expect(screen.queryByText(/Invalid cron expression/)).not.toBeInTheDocument();
      await waitFor(() => expect(field).toHaveValue('0 3 * * *'));
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it("describes each task in the person's language, never in the server's English", async () => {
    await i18n.changeLanguage('fr');
    try {
      renderPage();
      expect(await screen.findByText('Lit les vulnérabilités publiées par la NVD et CVE.org, et les rapproche de chaque espace de travail.')).toBeInTheDocument();
      expect(screen.queryByText(TASK.description)).not.toBeInTheDocument();
      expect(screen.queryByText(DESCRIPTION)).not.toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('writes no description for a task the interface does not know', async () => {
    task = { ...TASK, name: 'unknown-task' };
    renderPage();
    expect(await screen.findByText('unknown-task')).toBeInTheDocument();
    expect(screen.queryByText(TASK.description)).not.toBeInTheDocument();
  });

  it('sends no empty schedule', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Schedule of vulnerability-feed' });
    fireEvent.change(field, { target: { value: '  ' } });
    fireEvent.blur(field);
    expect(await screen.findByText('Enter a schedule.')).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('opens the run history in the common dialog and runs a task now', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { message: 'ok' } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Run history of vulnerability-feed' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Run history: vulnerability-feed' }));
    expect(await dialog.findByText('Feed unreachable')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Run vulnerability-feed now' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/scheduled-tasks/vulnerability-feed/trigger'));
  });
});
