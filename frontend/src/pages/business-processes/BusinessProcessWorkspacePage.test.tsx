import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type InitialEntry } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import NavigationTracker, { resetNavigationTracker } from '../../components/navigation/NavigationTracker';
import { resetCreationStore } from '../../components/workspace/creation/creationStore';
import api from '../../api';
import BusinessProcessWorkspacePage from './BusinessProcessWorkspacePage';
import { findCreatedRecordField } from '../../components/workspace/creation/creationFieldFocus';
import { TITLE_FIELD } from '../../test/titleField';

// The business process page on the record shell (lot V7): fields saved one by one, and the
// creation at the title (the name committed in the header creates the process, Create keeps it,
// Cancel deletes it while the person stays).

const translation = {
  t: (key: string, opts?: Record<string, unknown>) => {
    const args = opts ? Object.entries(opts).filter(([k]) => k !== 'defaultValue').map(([k, v]) => `${k}=${v}`).join(',') : '';
    return args ? `${key}(${args})` : key;
  },
  i18n: { language: 'en', resolvedLanguage: 'en' },
};
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
const addToRecent = vi.hoisted(() => vi.fn());
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({
  useRecentlyViewed: () => ({ items: [], addToRecent, clearRecent: vi.fn() }),
}));
vi.mock('../../hooks/useBusinessProcessNav', () => ({
  useBusinessProcessNav: () => ({ total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));
const auth = vi.hoisted(() => ({ level: 'member' as 'reader' | 'member' | 'admin', applications: true, portfolio: true }));
const RANK = { reader: 1, contributor: 2, member: 3, manager: 3, admin: 4 } as const;
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: keyof typeof RANK) => {
      if (resource === 'applications') return auth.applications;
      if (resource === 'portfolio_requests' || resource === 'portfolio_projects') return auth.portfolio;
      return RANK[auth.level] >= RANK[level];
    },
  }),
}));
// The pickers load their own lists: a button stands for each, and picks a value.
vi.mock('../../components/fields/UserSelect', () => ({
  default: ({ label, onChange, disabled }: { label: string; onChange: (id: string | null) => void; disabled?: boolean }) => (
    <button type="button" disabled={disabled} onClick={() => onChange('user-2')}>{`pick ${label}`}</button>
  ),
}));
vi.mock('../../components/fields/BusinessProcessParentSelect', () => ({
  default: ({ onChange, disabled, processId }: { onChange: (id: string | null) => void; disabled?: boolean; processId?: string | null }) => (
    <button type="button" disabled={disabled} onClick={() => onChange('bp-2')}>{`pick parent of ${processId ?? 'none'}`}</button>
  ),
}));
vi.mock('./BusinessProcessApplicationsSection', () => ({ default: () => <div data-testid="applications-section" /> }));
vi.mock('./BusinessProcessPortfolioSection', () => ({ default: () => <div data-testid="portfolio-section" /> }));
vi.mock('../../components/history/RecordHistoryTab', () => ({ default: () => <div data-testid="record-history" /> }));

const mocked = vi.mocked(api);
const TITLE = 'common:buttons.editTitle';
const PROCESS = {
  id: 'bp-1', name: 'Order-to-Cash', description: null, notes: null, status: 'enabled', disabled_at: null,
  owner_user_id: null, it_owner_user_id: null, process_type: null, parent_id: null, parent: null,
};
const CREATED = { ...PROCESS, id: 'bp-new', name: 'Procure-to-Pay', creation_token: 'token-1' };

function Location() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function StartPage() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/master-data/business-processes/new/overview')}>new process</button>;
}

function renderPage(entries: InitialEntry[], changes: { fields: number; children: Record<string, number> } = { fields: 0, children: {} }) {
  mocked.get.mockImplementation(async (url: string) => {
    if (url === '/business-processes/bp-1') return { data: PROCESS } as never;
    if (url === '/business-processes/BPR-999') throw { response: { status: 404 } };
    if (url === '/business-processes/bp-new') return { data: { ...CREATED, creation_token: undefined } } as never;
    if (url === '/business-processes/bp-new/creation') return { data: { changes } } as never;
    return { data: { items: [], total: 0 } } as never;
  });
  mocked.post.mockImplementation(async (url: string) => {
    if (url === '/business-processes') return { data: CREATED } as never;
    return { data: {} } as never;
  });
  mocked.patch.mockImplementation(async (url: string, body?: unknown) => (
    { data: { ...(url.endsWith('/bp-new') ? CREATED : PROCESS), creation_token: undefined, ...(body as object) } }
  ) as never);
  mocked.delete.mockResolvedValue({ data: undefined } as never);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={entries}>
            <NavigationTracker />
            <Location />
            <Routes>
              <Route path="/start" element={<StartPage />} />
              <Route path="/master-data/business-processes" element={<div data-testid="process-list" />} />
              <Route path="/master-data/business-processes/:id/:tab" element={<BusinessProcessWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function location() {
  return screen.getByTestId('location').textContent;
}

/** The record page, once the process has loaded. */
async function openRecord() {
  await screen.findByText('Order-to-Cash');
}

async function createProcess() {
  const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
  fireEvent.change(input, { target: { value: 'Procure-to-Pay' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(location()).toBe('/master-data/business-processes/bp-new/overview'));
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetCreationStore();
  resetNavigationTracker();
  auth.level = 'member';
  auth.applications = true;
  auth.portfolio = true;
});

describe('Business process record', () => {
  it('declares its description as the place of the cursor once a process is created', async () => {
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    expect(findCreatedRecordField(document.body)).toBe(screen.getByRole('textbox', { name: 'shared.fields.description' }));
  });

  it('shows the name in the header, the tabs and no Save, and saves the description when it is left', async () => {
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    expect(screen.getByRole('button', { name: TITLE })).toHaveTextContent('Order-to-Cash');
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'shared.labels.overview', 'businessProcesses.tabs.relations', 'shared.labels.history',
    ]);
    expect(screen.queryByRole('button', { name: 'common:buttons.save' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'shared.fields.name' })).toBeNull();

    const description = screen.getByRole('textbox', { name: 'shared.fields.description' });
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: '  From order to cash.  ' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-1', { description: 'From order to cash.' }));
    // Left unchanged: nothing sent.
    fireEvent.focus(screen.getByRole('textbox', { name: 'shared.fields.notes' }));
    fireEvent.blur(screen.getByRole('textbox', { name: 'shared.fields.notes' }));
    expect(mocked.patch).toHaveBeenCalledTimes(1);
  });

  it('remembers the process in recently viewed', async () => {
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    await waitFor(() => expect(addToRecent).toHaveBeenCalledWith('business_process', 'bp-1', 'Order-to-Cash'));
  });

  it('saves the owners, the type and the parent as they are picked, and the status alone from the header', async () => {
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    fireEvent.click(screen.getByRole('button', { name: 'pick businessProcesses.fields.processOwner' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-1', { owner_user_id: 'user-2' }));
    fireEvent.click(screen.getByRole('button', { name: 'pick businessProcesses.fields.itOwner' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-1', { it_owner_user_id: 'user-2' }));
    fireEvent.click(screen.getByRole('button', { name: 'pick parent of bp-1' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-1', { parent_id: 'bp-2' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'businessProcesses.fields.type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'businessProcesses.types.core' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-1', { process_type: 'core' }));

    // Disabling sends the status alone: the server sets the end of validity from its own clock.
    fireEvent.click(screen.getByRole('button', { name: 'common:statuses.enabled' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'common:statuses.disabled' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-1', { status: 'disabled' }));
  });

  it('shows a name another process has under the title', async () => {
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    fireEvent.click(screen.getByRole('button', { name: TITLE }));
    mocked.patch.mockRejectedValueOnce({ response: { status: 409, data: { code: 'duplicate', message: 'Another business process already has this name.' } } });
    const input = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(input, { target: { value: 'Procure-to-Pay' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-1', { name: 'Procure-to-Pay' }));
    expect(await screen.findByText('businessProcesses.fields.nameTaken')).toBeTruthy();
  });

  it('opens read only for a reader: no field to change, no delete', async () => {
    auth.level = 'reader';
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    expect(screen.getByText('common:labels.readOnly')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'shared.fields.description' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'pick businessProcesses.fields.processOwner' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
  });

  it('offers delete to an admin only', async () => {
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    cleanup();
    auth.level = 'admin';
    renderPage(['/master-data/business-processes/bp-1/overview']);
    await openRecord();
    expect(screen.getByRole('button', { name: 'common:buttons.delete' })).toBeTruthy();
  });

  it('holds the applications and the requests and projects in the Relations tab', async () => {
    renderPage(['/master-data/business-processes/bp-1/relations']);
    expect(await screen.findByTestId('applications-section')).toBeTruthy();
    expect(screen.getByTestId('portfolio-section')).toBeTruthy();
  });

  // The sections of the tab sit at the same distance from each other, as the Relations tab of a
  // project does: one container spaces them, and no section carries a margin of its own.
  it('spaces the sections of the Relations tab from one container', async () => {
    renderPage(['/master-data/business-processes/bp-1/relations']);
    const applications = await screen.findByTestId('applications-section');
    const portfolio = screen.getByTestId('portfolio-section');
    const container = applications.parentElement;
    expect(container).toBe(portfolio.parentElement);
    expect(container?.className).toContain('MuiStack-root');
    // The gap of `spacing={3}` on the default spacing unit (8px): every section but the first.
    expect(getComputedStyle(portfolio).marginTop).toBe('24px');
    expect(getComputedStyle(applications).marginTop).toBe('0px');
  });

  // Each section mounts on its own read: nobody waits for a list the server would send back as
  // null, and no request goes out for a section that cannot show.
  it('shows the Relations tab for whoever reads the applications, the requests or the projects', async () => {
    // Applications only: the portfolio section is not mounted, and nothing is read for it.
    auth.portfolio = false;
    renderPage(['/master-data/business-processes/bp-1/relations']);
    await openRecord();
    expect(screen.getByRole('tab', { name: 'businessProcesses.tabs.relations' })).toBeTruthy();
    expect(screen.getByTestId('applications-section')).toBeTruthy();
    expect(screen.queryByTestId('portfolio-section')).toBeNull();

    // The portfolio only: no empty "Applications" section, and no read of the applications.
    cleanup();
    auth.applications = false;
    auth.portfolio = true;
    renderPage(['/master-data/business-processes/bp-1/relations']);
    await openRecord();
    expect(screen.getByRole('tab', { name: 'businessProcesses.tabs.relations' })).toBeTruthy();
    expect(screen.queryByTestId('applications-section')).toBeNull();
    expect(screen.getByTestId('portfolio-section')).toBeTruthy();
    const urls = mocked.get.mock.calls.map(([url]) => String(url));
    expect(urls).not.toContain('/business-processes/bp-1/applications');

    // None of the three: no Relations tab, and the overview shows in its place.
    cleanup();
    auth.portfolio = false;
    renderPage(['/master-data/business-processes/bp-1/relations']);
    await openRecord();
    expect(screen.queryByRole('tab', { name: 'businessProcesses.tabs.relations' })).toBeNull();
    expect(screen.queryByTestId('applications-section')).toBeNull();
    expect(screen.queryByTestId('portfolio-section')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'shared.fields.description' })).toBeTruthy();
  });
});

describe('Business process creation at the title', () => {
  it('opens with the title to type and the process to come dimmed and out of reach', async () => {
    renderPage(['/master-data/business-processes/new/overview']);
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('placeholder', 'businessProcesses.newBusinessProcess');
    expect(screen.getByRole('button', { name: 'common:buttons.create' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'common:buttons.cancel' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'common:buttons.close' })).toBeNull();
    // The metadata, the overview and the properties panel of an empty process.
    const previews = screen.getAllByTestId('creation-preview');
    expect(previews).toHaveLength(3);
    for (const preview of previews) {
      expect(preview).toHaveAttribute('inert');
      expect(within(preview).queryAllByRole('button')).toHaveLength(0);
      expect(within(preview).queryAllByRole('textbox')).toHaveLength(0);
    }
    for (const tab of screen.getAllByRole('tab').slice(1)) expect(tab).toBeDisabled();
    // Nothing read or written for a process that does not exist yet.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const urls = mocked.get.mock.calls.map(([url]) => String(url));
    expect(urls.filter((url) => /undefined|null|\/\/|^\/business-processes\/new\b/.test(url))).toEqual([]);
    expect(mocked.post).not.toHaveBeenCalled();
    expect(addToRecent).not.toHaveBeenCalled();
  });

  it('says a process that does not exist is not there', async () => {
    renderPage(['/master-data/business-processes/BPR-999/overview']);
    expect(await screen.findByText('recordNotFound.message')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toEqual([]);
  });

  it('creates the process when the title is committed, then opens every tab', async () => {
    renderPage(['/master-data/business-processes/new/overview']);
    await createProcess();
    expect(mocked.post).toHaveBeenCalledTimes(1);
    expect(mocked.post).toHaveBeenCalledWith('/business-processes', { name: 'Procure-to-Pay' });
    expect(await screen.findByRole('button', { name: TITLE })).toHaveTextContent('Procure-to-Pay');
    expect(screen.queryByTestId('creation-preview')).toBeNull();
    for (const tab of screen.getAllByRole('tab')) expect(tab).not.toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'shared.fields.description' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'common:buttons.cancel' })).toBeTruthy();
  });

  it('shows a name another process has under the title and creates nothing', async () => {
    renderPage(['/master-data/business-processes/new/overview']);
    mocked.post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'duplicate', message: 'Another business process already has this name.' } } });
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(input, { target: { value: 'Order-to-Cash' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('businessProcesses.fields.nameTaken')).toBeTruthy();
    expect(location()).toBe('/master-data/business-processes/new/overview');
  });

  it('shows the error under the empty title on Create, nothing created', async () => {
    renderPage(['/master-data/business-processes/new/overview']);
    await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('businessProcesses.fields.nameRequired')).toBeTruthy();
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('cancels a creation with only its title at once, back where it started', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new process' }));
    await createProcess();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.cancel' }));
    await waitFor(() => expect(location()).toBe('/start'));
    expect(mocked.get).toHaveBeenCalledWith('/business-processes/bp-new/creation', { params: { token: 'token-1' } });
    expect(mocked.delete).toHaveBeenCalledWith('/business-processes/bp-new/creation', { data: { token: 'token-1' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before cancelling a creation that holds more than its title', async () => {
    renderPage(['/start'], { fields: 1, children: { application: 2 } });
    fireEvent.click(await screen.findByRole('button', { name: 'new process' }));
    await createProcess();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.cancel' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/common:creation\.confirmMessage/).textContent).toContain(
      'changes=common:creation.changes.fields(count=1), common:creation.changes.relations(count=2)',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(location()).toBe('/start'));
    expect(mocked.delete).toHaveBeenCalledWith('/business-processes/bp-new/creation', { data: { token: 'token-1' } });
  });

  it('keeps the process being created and closes it on Done, after the field being typed is saved', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new process' }));
    await createProcess();
    const description = await screen.findByRole('textbox', { name: 'shared.fields.description' });
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'From need to payment.' } });
    fireEvent.blur(description);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.done' }));
    await waitFor(() => expect(location()).toBe('/start'));
    expect(mocked.patch).toHaveBeenCalledWith('/business-processes/bp-new', { description: 'From need to payment.' });
    expect(mocked.delete).not.toHaveBeenCalled();
  });

  it('creates the process on Create clicked just after the title, and keeps it open with Done', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new process' }));
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(input, { target: { value: 'Procure-to-Pay' } });
    // In a browser the press takes the focus from the title, which writes nothing; Create writes the name typed.
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(location()).toBe('/master-data/business-processes/bp-new/overview'));
    expect(await screen.findByRole('button', { name: 'common:buttons.done' })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(location()).toBe('/master-data/business-processes/bp-new/overview');
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('leaves an empty new process on Escape, nothing created', async () => {
    renderPage([{ pathname: '/master-data/business-processes/new/overview', state: { returnTo: '/start' } }]);
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(location()).toBe('/start'));
    expect(mocked.post).not.toHaveBeenCalled();
  });
});
