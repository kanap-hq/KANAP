import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import SettingsPage from '../SettingsPage';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('react-i18next', () => {
  const t = (key: string, options?: Record<string, unknown>) => {
    const values = options ? Object.entries(options).filter(([name]) => name !== 'defaultValue') : [];
    return values.length ? `${key} ${JSON.stringify(Object.fromEntries(values))}` : key;
  };
  return {
    initReactI18next: { type: '3rdParty', init: () => undefined },
    useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  };
});
const auth = vi.hoisted(() => ({ dataAccess: undefined as undefined | { available: boolean; mode: 'all' | 'limited'; nodes: unknown[]; modules: string[] } }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, dataAccess: auth.dataAccess }) }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, name: string, extra: Record<string, unknown> = {}) => ({ id: id(n), name, is_active: true, is_system: false, display_order: n, ...extra });

const DATA: Record<string, unknown> = {
  '/portfolio/criteria': [],
  '/portfolio/settings': {},
  '/portfolio/skills': { items: [], grouped: {} },
  '/portfolio/phase-templates': [],
  '/portfolio/classification/all': {
    sources: [item(1, 'Board'), item(2, 'Formerly shipped', { is_system: true })],
    categories: [{ ...item(3, 'Growth'), streams: [{ ...item(4, 'Sales'), category_id: id(3) }] }],
    taskTypes: [item(5, 'Review')],
  },
  '/portfolio/teams': [item(6, 'Apps', { member_count: 2 }), item(7, 'Spare', { member_count: 0 })],
  '/portfolio/employment-types': [
    item(8, 'Contractor', { usage_count: 3 }), item(9, 'Intern', { usage_count: 0 }), item(10, 'Internal', { usage_count: 0, is_system: true }),
  ],
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/portfolio/settings']}>
            <Routes>
              <Route path="/portfolio/settings" element={<SettingsPage />} />
              <Route path="/portfolio/settings/:tab" element={<SettingsPage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** The trash of the row that shows `name`, named after it, once the tab is open. */
async function trashOf(tab: string, name: string) {
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
  return screen.findByRole('button', { name: `common:buttons.delete ${name}` });
}

const refusal = (n: number, name: string, code: string, usages: Array<{ type: string; total: number }>) =>
  ({ data: { refused: [{ id: id(n), name, code, usages }] } });

describe('portfolio SettingsPage deletes', () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
    auth.dataAccess = undefined;
    api.get.mockImplementation(async (url: string) => ({ data: DATA[url] }));
    api.delete.mockResolvedValue({ data: {} });
  });

  it.each([
    ['settings.tabs.classification', 'Board', 1, '/portfolio/classification/sources', 'RECORD_USED_BY'],
    ['settings.tabs.classification', 'Growth', 3, '/portfolio/classification/categories', 'RECORD_USED_BY'],
    ['settings.tabs.classification', 'Sales', 4, '/portfolio/classification/streams', 'RECORD_USED_BY'],
    ['settings.tabs.classification', 'Review', 5, '/portfolio/classification/task-types', 'RECORD_USED_BY'],
    ['settings.tabs.teams', 'Apps', 6, '/portfolio/teams', 'TEAM_NOT_EMPTY'],
    ['settings.tabs.employmentTypes', 'Contractor', 8, '/portfolio/employment-types', 'RECORD_USED_BY'],
  ])('in %s, asks before deleting %s, and a refused one says why with Close only', async (tab, name, n, base, code) => {
    api.post.mockResolvedValue(refusal(n, name, code, [{ type: 'requests', total: 1 }]));
    renderPage();
    const trash = await trashOf(tab, name);
    expect(trash).not.toBeDisabled();
    fireEvent.click(trash);
    const dialog = await screen.findByRole('dialog');
    expect(api.post).toHaveBeenCalledWith(`${base}/delete-check`, { ids: [id(n)] });
    expect(dialog).toHaveTextContent(`common:delete.recordTitle {"name":"${name}"}`);
    expect(dialog).toHaveTextContent(`errors:${code}`);
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent).filter(Boolean)).toEqual(['buttons.close']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.delete).not.toHaveBeenCalled();
  });

  it.each([
    ['settings.tabs.classification', 'Board', 1, '/portfolio/classification/sources'],
    ['settings.tabs.classification', 'Formerly shipped', 2, '/portfolio/classification/sources'],
    ['settings.tabs.teams', 'Spare', 7, '/portfolio/teams'],
    ['settings.tabs.employmentTypes', 'Intern', 9, '/portfolio/employment-types'],
  ])('in %s, confirms the delete of %s by its name, then deletes it', async (tab, name, n, base) => {
    api.post.mockResolvedValue({ data: { refused: [] } });
    renderPage();
    fireEvent.click(await trashOf(tab, name));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(`common:delete.recordTitle {"name":"${name}"}`);
    expect(dialog).not.toHaveTextContent('systemDialogs.confirmTitle');
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(`${base}/${id(n)}`));
  });

  it('shows a built-in contract type as Built-in, without Delete', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'settings.tabs.employmentTypes' }));
    const row = (await screen.findByText('Internal')).closest('.MuiStack-root') as HTMLElement;
    expect(within(row).getByText('settings.labels.system')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'common:buttons.delete Internal' })).toBeNull();
    expect(within(row).getByRole('button', { name: 'common:buttons.edit Internal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common:buttons.delete Intern' })).toBeInTheDocument();
  });

  it('offers a person with limited data access no delete of a classification value, the edits kept', async () => {
    auth.dataAccess = { available: true, mode: 'limited', nodes: [], modules: [] };
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'settings.tabs.classification' }));
    for (const name of ['Board', 'Growth', 'Sales', 'Review']) {
      expect(await screen.findByRole('button', { name: `common:buttons.edit ${name}` })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: `common:buttons.delete ${name}` })).toBeNull();
    }
    // Teams and contract types count no task: their delete stays.
    expect(await trashOf('settings.tabs.teams', 'Spare')).toBeInTheDocument();
  });

  const SWITCHES = [
    ['settings.tabs.employmentTypes', 'Intern', '/portfolio/employment-types/' + id(9)],
    ['settings.tabs.teams', 'Spare', '/portfolio/teams/' + id(7)],
    ['settings.tabs.classification', 'Board', '/portfolio/classification/sources/' + id(1)],
    ['settings.tabs.classification', 'Growth', '/portfolio/classification/categories/' + id(3)],
    ['settings.tabs.classification', 'Sales', '/portfolio/classification/streams/' + id(4)],
    ['settings.tabs.classification', 'Review', '/portfolio/classification/task-types/' + id(5)],
  ];

  it.each(SWITCHES)('in %s, the switch of %s shows the choice, sends it on its route, and a second one after it', async (tab, name, url) => {
    let release: () => void = () => undefined;
    api.patch.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ data: {} }); }));
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: tab }));
    const toggle = await screen.findByLabelText(`settings.labels.offer {"name":"${name}"}`) as HTMLInputElement;
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith(url, { is_active: false });
    expect(screen.getByRole('status')).toHaveTextContent('common:status.saving');
    // Changed again while the first save runs: shown at once, sent once the first is answered.
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(true);
    expect(api.patch).toHaveBeenCalledTimes(1);
    // The first save is still on its way: the state keeps saying so.
    expect(screen.getByRole('status')).toHaveTextContent('common:status.saving');
    release();
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
    expect(api.patch).toHaveBeenLastCalledWith(url, { is_active: true });
    release();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('common:status.saved'));
  });

  it.each(SWITCHES)('in %s, a refused switch of %s shows the stored value again with the refusal', async (tab, name) => {
    api.patch.mockRejectedValue({ response: { status: 400, data: { message: 'Refused by the server' } } });
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: tab }));
    const toggle = await screen.findByLabelText(`settings.labels.offer {"name":"${name}"}`) as HTMLInputElement;
    fireEvent.click(toggle);
    expect(await screen.findByText('Refused by the server')).toBeInTheDocument();
    expect(toggle.checked).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('common:status.notSaved');
  });

  it('names the chevrons of the classification tab, with their tooltip, folded and unfolded', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'settings.tabs.classification' }));
    const chevron = await screen.findByRole('button', { name: /settingsSection\.collapse Growth$/ });
    expect(chevron).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseOver(chevron);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/settingsSection\.collapse$/);
    fireEvent.click(chevron);
    expect(await screen.findByRole('button', { name: /settingsSection\.expand Growth$/ })).toHaveAttribute('aria-expanded', 'false');

    // The sections' own header folds them: a button named after the section, with its state.
    const sources = screen.getByRole('button', { name: 'settings.classification.sections.sources' });
    expect(sources).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseOver(sources.querySelector('.MuiAccordionSummary-expandIconWrapper svg')!);
    expect(await screen.findByText(/settingsSection\.collapse$/, { selector: '.MuiTooltip-tooltip' })).toBeInTheDocument();
    fireEvent.click(sources);
    await waitFor(() => expect(screen.getByRole('button', { name: 'settings.classification.sections.sources' })).toHaveAttribute('aria-expanded', 'false'));
  });

  it('marks no value of the classification and the teams, a formerly shipped one included', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'settings.tabs.classification' }));
    expect(await screen.findByText('Formerly shipped')).toBeInTheDocument();
    expect(screen.queryByText('settings.labels.system')).toBeNull();
  });
});
