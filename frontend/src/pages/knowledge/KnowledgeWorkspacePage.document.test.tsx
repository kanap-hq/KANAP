import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { NotifyProvider } from '../../components/notify/NotifyProvider';
import { createAppTheme } from '../../config/ThemeContext';
import KnowledgeWorkspacePage from './KnowledgeWorkspacePage';

// The page of a document: its bar, its panel and its tabs, and the ways out of it.

const translation = {
  t: (key: string, opts?: Record<string, unknown>) => (opts?.date ? `${key}(${opts.date})` : key),
  i18n: { language: 'en', resolvedLanguage: 'en' },
};
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' } }) }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => <div data-testid="record-history">{`${table}:${recordId}`}</div>,
}));
// As the editor: it keeps its own text, so a remount shows.
vi.mock('../../components/MarkdownEditor', () => ({
  default: function Editor(props: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
    const [text, setText] = React.useState(props.value);
    const [typed, setTyped] = React.useState(0);
    return (
      <textarea
        aria-label="Document body"
        data-typed={typed}
        readOnly={props.disabled}
        value={text}
        onChange={(event) => { setText(event.target.value); setTyped((n) => n + 1); props.onChange(event.target.value); }}
      />
    );
  },
}));

const mocked = vi.mocked(api);
const DOC_URL = '/knowledge/DOC-9';
const LOCK = { headers: { 'X-Lock-Token': 'tok-1' } };
const LIST = '/knowledge?library=runbooks&allLibraries=0';
const PEOPLE = [
  { id: 'user-1', email: 'ava@acme.test', label: 'Ava Reader' },
  { id: 'user-2', email: 'paul@acme.test', label: 'Paul Martin' },
];

let stored: Record<string, unknown>;

function documentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'doc-9', item_number: 9, item_ref: 'DOC-9', title: 'Runbook', content_markdown: 'Body', revision: 14, status: 'published',
    can_write: true, edit_lock: null, library_id: 'lib-1', library_slug: 'runbooks', library_name: 'Runbooks',
    current_version_number: 2, updated_at: '2026-11-12T10:00:00Z', classifications: [],
    contributors: [{ id: 'c-1', user_id: 'user-1', role: 'owner', is_primary: true, user_name: 'Ava Reader' }],
    relations: { applications: [] }, workflow: null, latest_approved_workflow: null,
    ...overrides,
  };
}

function Location() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="location">{`${location.pathname}${location.search}`}</div>
      <button type="button" onClick={() => navigate(-1)}>browser back</button>
    </>
  );
}
const location = () => screen.getByTestId('location').textContent;
const requested = () => mocked.get.mock.calls.map(([url]) => String(url));

async function openDocument(overrides: Record<string, unknown> = {}, search = '') {
  stored = documentRow(overrides);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotifyProvider>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={['/knowledge/DOC-4', `${DOC_URL}${search}`]} initialIndex={1}>
              <Location />
              <Routes>
                <Route path="/knowledge" element={<div data-testid="document-list" />} />
                <Route path="/knowledge/:id" element={<KnowledgeWorkspacePage />} />
              </Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </NotifyProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await screen.findByLabelText('Document body');
  // The page has taken the document in: its actions carry it.
  await act(async () => undefined);
}

async function write() {
  fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.edit' }));
  await screen.findByRole('button', { name: 'workspace.actions.done' });
}

const type = (text: string) => fireEvent.change(screen.getByLabelText('Document body'), { target: { value: text } });
/** Holds the next save on its way until `answer` is called. */
function holdSave() {
  const held = { answer: () => undefined as void };
  mocked.patch.mockImplementationOnce(((_url: string, body: any) => new Promise((resolve) => {
    held.answer = () => resolve({ data: { ...stored, ...body, revision: 15 } });
  })) as never);
  return held;
}
const saves = () => mocked.patch.mock.calls.map(([, body]) => body as Record<string, unknown>);
const sending = (count: number) => waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(count), { timeout: 4000 });
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
const openRelations = () => fireEvent.click(screen.getByRole('tab', { name: 'portfolio:labels.relations' }));
const barActions = () => Array.from(screen.getByRole('button', { name: 'share.share' }).parentElement!.querySelectorAll('button')).map((button) => button.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  const storage = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, String(value)); },
      removeItem: (key: string) => { storage.delete(key); },
      clear: () => storage.clear(),
    },
  });
  mocked.get.mockImplementation(async (url: string) => {
    if (url === DOC_URL) return { data: stored } as never;
    if (url === '/knowledge/DOC-4') return { data: documentRow({ id: 'doc-4', item_number: 4, item_ref: 'DOC-4', title: 'Runbook template' }) } as never;
    if (url === `${DOC_URL}/versions`) return { data: [{ id: 'v-1', version_number: 1, created_at: '2026-11-01T10:00:00Z' }] } as never;
    if (url === '/knowledge/contributor-options') return { data: PEOPLE } as never;
    if (url === '/knowledge-folders/tree') {
      return { data: { items: [{ id: 'f-1', name: 'Cellars', children: [{ id: 'f-2', name: 'Sensors' }] }] } } as never;
    }
    return { data: [] } as never;
  });
  mocked.post.mockImplementation(async (url: string) => (
    { data: url.endsWith('/locks') ? { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } : {} }
  ) as never);
  mocked.patch.mockImplementation(async (_url: string, body: any) => ({ data: { ...stored, ...body, revision: 15 } }) as never);
  mocked.delete.mockResolvedValue({ data: undefined } as never);
});

describe('Document page, reading', () => {
  it('leads back to the library and each folder, filtered on them', async () => {
    await openDocument({ folder_id: 'f-2', folder_name: 'Sensors' });
    const breadcrumb = screen.getByRole('navigation', { name: 'common:labels.breadcrumb' });
    await within(breadcrumb).findByText('Cellars');
    expect(within(breadcrumb).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['workspace.breadcrumbs.knowledge', '/knowledge'],
      ['Runbooks', LIST],
      ['Cellars', `${LIST}&folder_id=f-1`],
      ['Sensors', `${LIST}&folder_id=f-2`],
    ]);
    expect(breadcrumb).toHaveTextContent(/DOC-9$/);
  });

  it('says once the reference, the state, the last version, the owner and the last change, not the save count', async () => {
    await openDocument({ is_validated_current_revision: true });
    const header = screen.getByRole('heading', { level: 1 }).parentElement as HTMLElement;
    expect(Array.from(header.children[1].firstElementChild!.children).map((part) => part.textContent)).toEqual([
      'DOC-9', 'validatedBadge.label', 'statuses.published', 'v2', 'Ava Reader', 'common:dashboard.tiles.updated(12 Nov 26)',
    ]);
  });

  it('shows no version number before the first version', async () => {
    await openDocument({ current_version_number: 0 });
    const header = screen.getByRole('heading', { level: 1 }).parentElement as HTMLElement;
    expect(within(header).queryByText(/^v\d/)).toBeNull();
  });

  it('asks for none of the choices while the panel is closed, and still names the owner', async () => {
    window.localStorage.setItem('kanap.knowledge.drawerOpen', 'false');
    await openDocument();
    expect(screen.getByText('Ava Reader')).toBeInTheDocument();
    await write();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requested().filter((url) => /options|knowledge-types|folders/.test(url))).toEqual([]);
  });

  it('says a reader may only read, and the reason on a document its own record manages', async () => {
    await openDocument({ can_write: false, is_managed_integrated_document: true });
    expect(screen.getByText('workspace.messages.managedReadOnly')).toBeInTheDocument();
    expect(screen.queryByText('common:labels.readOnly')).toBeNull();
    expect(screen.queryByRole('button', { name: 'workspace.actions.edit' })).toBeNull();
  });

  it('marks the document read only for a person who cannot write it', async () => {
    await openDocument({ can_write: false });
    expect(screen.getByText('common:labels.readOnly')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'workspace.actions.edit' })).toBeNull();
  });

  it('reads the history when its tab opens, and comments without writing the document', async () => {
    await openDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['shared.document', 'portfolio:labels.relations', 'sidebar.tabs.comments', 'sidebar.tabs.history']);
    expect(screen.queryByTestId('record-history')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.history' }));
    expect(await screen.findByTestId('record-history')).toHaveTextContent('documents:doc-9');

    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.comments' }));
    expect(screen.queryByTestId('record-history')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'sidebar.comments.fields.addComment' }), { target: { value: 'Clear' } });
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.comments.actions.post' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/activities`, { type: 'comment', content: 'Clear' }));
  });
});

describe('Document page, writing', () => {
  it('shows every action as a button, and says a version was created', async () => {
    await openDocument({ contributors: [{ user_id: 'user-1', role: 'owner', is_primary: true }, { user_id: 'user-2', role: 'reviewer' }] });
    expect(barActions()).toEqual(['share.share', 'export.button', 'workspace.actions.requestReview', 'workspace.actions.edit']);
    await write();
    expect(barActions()).toEqual([
      'share.share', 'import.button', 'export.button', 'workspace.actions.requestReview', 'workspace.actions.createVersion', 'workspace.actions.done',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.createVersion' }));
    expect(await screen.findByText('workspace.actions.versionCreated')).toBeInTheDocument();
    expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/versions`, {}, LOCK);
  });

  it('shows the number of the version just created', async () => {
    await openDocument();
    await write();
    const post = mocked.post.getMockImplementation()!;
    mocked.post.mockImplementation((async (url: string) => (url.endsWith('/versions')
      ? { data: { created: true, document: { ...stored, current_version_number: 3 } } }
      : post(url))) as never);
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.createVersion' }));
    expect(await screen.findByText('v3')).toBeInTheDocument();
  });

  it('creates the version once what was typed during a save is saved too', async () => {
    await openDocument();
    await write();
    const held = holdSave();
    type('Heat');
    await sending(1);
    type('Heat the sugar');
    await act(async () => { held.answer(); });
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.createVersion' }));
    expect(await screen.findByText('workspace.actions.versionCreated')).toBeInTheDocument();
    expect(saves().map((body) => [body.content_markdown, body.revision])).toEqual([['Heat', 14], ['Heat the sugar', 15]]);
    const version = mocked.post.mock.calls.findIndex(([url]) => url === `${DOC_URL}/versions`);
    expect(mocked.post.mock.invocationCallOrder[version]).toBeGreaterThan(mocked.patch.mock.invocationCallOrder[1]);
  }, 10000);

  it('keeps the editor and its text behind the other tabs', async () => {
    await openDocument();
    await write();
    type('Heat the sugar');
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.comments' }));
    expect(screen.getByLabelText('Document body')).not.toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'shared.document' }));
    expect(screen.getByLabelText('Document body')).toBeVisible();
    expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
    expect(screen.getByLabelText('Document body')).toHaveAttribute('data-typed', '1');
  });

  it('saves the people of the document', async () => {
    await openDocument();
    await write();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.contributors.fields.reviewers' }));
    fireEvent.click(await screen.findByRole('option', { name: /Paul Martin/ }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/contributors/bulk-replace`, {
      contributors: [
        { user_id: 'user-1', role: 'owner', is_primary: true },
        { user_id: 'user-2', role: 'reviewer', is_primary: false },
      ],
    }));
  });

  it('goes back to a version under the lock', async () => {
    await openDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.history' }));
    await screen.findByText('sidebar.sections.versions');
    expect(screen.queryByRole('button', { name: 'sidebar.versions.actions.revert' })).toBeNull();
    await write();
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.versions.actions.revert' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/revert/1`, null, LOCK));
  });
});

describe('Document page, relations', () => {
  const relations = {
    applications: [{ id: 'app-1', name: 'CheeseTrack' }],
    projects: [{ id: 'prj-1', name: 'PRJ-3 - Cellar sensors' }],
    incidents: [],
  };

  it('has no such tab for a person who reads none of the families', async () => {
    await openDocument({ relations: {} });
    expect(screen.queryByRole('tab', { name: 'portfolio:labels.relations' })).toBeNull();
  });

  it('lists the linked records by family, each a link to its page, without the families the person cannot read', async () => {
    await openDocument({ relations });
    openRelations();
    expect(screen.getAllByRole('region').map((family) => family.getAttribute('aria-label'))).toEqual([
      'sidebar.relations.labels.applications', 'sidebar.relations.labels.projects', 'sidebar.relations.labels.incidents',
    ]);
    expect(screen.getByRole('link', { name: 'CheeseTrack' })).toHaveAttribute('href', '/it/applications/app-1/overview');
    expect(screen.getByRole('link', { name: 'Cellar sensors' })).toHaveAttribute('href', '/portfolio/projects/PRJ-3');
    expect(screen.getByText('PRJ-3')).toBeInTheDocument();
    expect(screen.getByText('it:workspace.technology.relations.empty.incidents')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /relations.labels/ })).toBeNull();
  });

  it('gives a selector by family while writing, whose options load once it opens', async () => {
    await openDocument({ relations });
    await write();
    openRelations();
    const optionReads = () => requested().filter((url) => url.includes('relation-options'));
    expect(screen.getAllByRole('combobox', { name: /relations.labels/ })).toHaveLength(3);
    expect(optionReads()).toEqual([]);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.relations.labels.applications' }));
    await waitFor(() => expect(optionReads()).toEqual(['/knowledge/relation-options/applications']));
  });

  it.each(['CheeseTrack', 'sidebar.relations.labels.applications'])('keeps the links of a managed document read only, and saves before one opens: %s', async (target) => {
    await openDocument({ relations, is_managed_integrated_document: true });
    await write();
    type('Heat the sugar');
    openRelations();
    expect(screen.queryByRole('combobox', { name: /relations.labels/ })).toBeNull();
    expect(screen.getAllByRole('img', { name: 'sidebar.tooltips.managedRelations' })).toHaveLength(3);
    // The name, then the rest of its row.
    fireEvent.click(target === 'CheeseTrack' ? screen.getByRole('link', { name: target }) : within(screen.getByRole('table', { name: target })).getAllByRole('cell')[0]);
    await waitFor(() => expect(location()).toBe('/it/applications/app-1/overview'));
    expect(saves().map((body) => body.content_markdown)).toEqual(['Heat the sugar']);
  });
});

describe('Document page, leaving while writing', () => {
  const releases = () => mocked.delete.mock.calls.filter(([url]) => url === `${DOC_URL}/locks`);

  it.each([
    ['Escape', () => { fireEvent.keyDown(document.body, { key: 'Escape' }); }, LIST],
    ['the breadcrumb', () => { fireEvent.click(screen.getByRole('link', { name: 'Runbooks' })); }, LIST],
  ])('saves, releases the lock, then leaves by %s', async (_name, leave, destination) => {
    await openDocument();
    await write();
    type('Heat the sugar');
    leave();
    await waitFor(() => expect(location()).toBe(destination));
    expect(mocked.patch).toHaveBeenCalledWith(DOC_URL, expect.objectContaining({ content_markdown: 'Heat the sugar' }), LOCK);
    expect(releases()).toEqual([[`${DOC_URL}/locks`, LOCK]]);
  });

  it('stays on the page with the message when the save is refused', async () => {
    await openDocument();
    await write();
    type('Heat the sugar');
    mocked.patch.mockRejectedValue({ response: { status: 409, data: { code: 'document_revision_conflict' } } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByText('errors:document_revision_conflict')).toBeInTheDocument();
    expect(location()).toBe(DOC_URL);
    expect(releases()).toEqual([]);
    expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
  });

  it('says the lock expired when that is why the save is refused', async () => {
    await openDocument();
    await write();
    type('Heat the sugar');
    mocked.patch.mockRejectedValue({ response: { status: 410, data: {} } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByText('workspace.messages.lockExpired')).toBeInTheDocument();
    expect(location()).toBe(DOC_URL);
  });

  it.each([
    ['typed during a save already answered', 'Heat the sugar', true, ['Heat', 'Heat the sugar']],
    ['typed during a save still on its way', 'Heat the sugar', false, ['Heat', 'Heat the sugar']],
    ['nothing more than the save on its way', 'Heat', false, ['Heat']],
  ])('leaves with everything saved: %s', async (_name, last, answered, sent) => {
    await openDocument();
    await write();
    const held = holdSave();
    type('Heat');
    await sending(1);
    type(last);
    if (answered) await act(async () => { held.answer(); });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    if (!answered) {
      await settle();
      expect(location()).toBe(DOC_URL);
      await act(async () => { held.answer(); });
    }
    await waitFor(() => expect(location()).toBe(LIST));
    expect(saves().map((body) => body.content_markdown)).toEqual(sent);
    expect(releases()).toHaveLength(1);
  }, 10000);

  it('goes back to the list as it was left, its search included', async () => {
    const search = '?sort=updated_at%3ADESC&q=syrup&library=runbooks&allLibraries=0&folder_id=f-2';
    await openDocument({}, search);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(location()).toBe(`/knowledge${search}`));
  });

  it('stays on the page once the lock has expired, with the text not saved', async () => {
    await openDocument();
    await write();
    type('Heat the sugar');
    mocked.patch.mockRejectedValueOnce({ response: { status: 410, data: {} } });
    await screen.findByText('workspace.messages.lockExpired', undefined, { timeout: 4000 });
    // The server refuses a save without a lock, and names nobody.
    mocked.patch.mockRejectedValue({ response: { status: 423, data: { message: 'Missing lock token' } } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await sending(2);
    await settle();
    expect(location()).toBe(DOC_URL);
    expect(screen.getByText('workspace.messages.lockExpired')).toBeInTheDocument();
    expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
  }, 10000);

  it('says the lock expired when the document was last read with the lock of the person', async () => {
    await openDocument();
    await write();
    type('Heat the sugar');
    const edit_lock = { holder_user_id: 'user-1', holder_name: 'Me', expires_at: '2099-01-01T00:00:00Z' };
    mocked.patch.mockImplementationOnce(async (_url: string, body: any) => ({ data: { ...stored, ...body, revision: 15, edit_lock } }) as never);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1), { timeout: 4000 });
    await settle();
    type('Pour');
    mocked.patch.mockRejectedValue({ response: { status: 410, data: {} } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByText('workspace.messages.lockExpired')).toBeInTheDocument();
  }, 10000);

  it('saves the text kept from an expired lock once the document is edited again', async () => {
    await openDocument();
    await write();
    type('Heat the sugar');
    mocked.patch.mockRejectedValueOnce({ response: { status: 410, data: {} } });
    await screen.findByText('workspace.messages.lockExpired', undefined, { timeout: 4000 });
    await write();
    await sending(2);
    expect(saves()[1].content_markdown).toBe('Heat the sugar');
    expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
  }, 10000);

  it.each([
    ['the lock has expired', {}, 'workspace.messages.lockExpired'],
    ['another person holds it', { lock: { holder_user_id: 'user-2', holder_name: 'Paul Martin', expires_at: '2099-01-01T00:00:00Z' } }, 'workspace.messages.lockedByUser'],
  ])('says why the document is no longer edited when its lock is refused: %s', async (_name, data, message) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openDocument();
      await write();
      mocked.post.mockRejectedValue({ response: { status: 423, data } });
      await act(async () => { await vi.advanceTimersByTimeAsync(46_000); });
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(screen.queryByRole('button', { name: 'workspace.actions.done' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  }, 10000);

  it('names the person who holds the lock when a save is refused for it', async () => {
    await openDocument();
    await write();
    type('Heat the sugar');
    mocked.patch.mockRejectedValue({ response: { status: 423, data: { lock: { holder_user_id: 'user-2', holder_name: 'Paul Martin', expires_at: '2099-01-01T00:00:00Z' } } } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByText('workspace.messages.lockedByUser')).toBeInTheDocument();
    expect(screen.queryByText('workspace.messages.lockExpired')).toBeNull();

    // Leaving tries the save again, without a lock: the server names nobody, the page still does.
    mocked.patch.mockClear();
    mocked.patch.mockRejectedValue({ response: { status: 423, data: { message: 'Missing lock token' } } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(mocked.patch).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('workspace.messages.lockedByUser')).toBeInTheDocument());
    expect(screen.queryByText('workspace.messages.lockExpired')).toBeNull();
    expect(location()).toBe(DOC_URL);

    // Free again: the text is saved, and nobody is named any more.
    mocked.patch.mockImplementation(async (_url: string, body: any) => ({ data: { ...stored, ...body, revision: 15 } }) as never);
    fireEvent.click(screen.getAllByRole('button', { name: 'workspace.actions.retryLock' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'workspace.actions.done' }));
    await screen.findByRole('button', { name: 'workspace.actions.edit' });
    expect(saves()[1].content_markdown).toBe('Heat the sugar');
    expect(screen.queryByText('workspace.messages.lockedByUser')).toBeNull();
  });

  it('sends the people once when the page is left while they are being saved', async () => {
    await openDocument();
    await write();
    const answers: Array<() => void> = [];
    const post = mocked.post.getMockImplementation()!;
    mocked.post.mockImplementation(((url: string) => (url.includes('/contributors/')
      ? new Promise((resolve) => { answers.push(() => resolve({ data: {} })); })
      : post(url))) as never);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.contributors.fields.reviewers' }));
    fireEvent.click(await screen.findByRole('option', { name: /Paul Martin/ }));
    await waitFor(() => expect(answers).toHaveLength(1));
    fireEvent.click(screen.getByRole('link', { name: 'Runbooks', hidden: true }));
    await settle();
    expect(location()).toBe(DOC_URL);
    answers[0]();
    await waitFor(() => expect(location()).toBe(LIST));
    expect(answers).toHaveLength(1);
  });

  it('says what the closed panel could not save', async () => {
    await openDocument();
    await write();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.contributors.fields.reviewers' }));
    fireEvent.click(await screen.findByRole('option', { name: /Paul Martin/ }));
    fireEvent.click(screen.getByRole('button', { name: 'workspace.closeProperties', hidden: true }));
    mocked.post.mockRejectedValue({ response: { status: 500, data: {} } });
    fireEvent.click(screen.getByRole('link', { name: 'Runbooks', hidden: true }));
    expect(await screen.findByText('workspace.messages.saveContributorsFailed')).toBeInTheDocument();
    expect(location()).toBe(DOC_URL);
  });

  it('opens the template read only, the document it was opened from saved and released', async () => {
    await openDocument({ template_document_id: 'doc-4', template_document_item_number: 4, template_document_title: 'Runbook template' });
    await write();
    type('Heat the sugar');
    fireEvent.click(screen.getByRole('link', { name: 'Runbook template' }));
    await waitFor(() => expect(location()).toBe('/knowledge/DOC-4'));
    expect(await screen.findByRole('button', { name: 'workspace.actions.edit' })).toBeInTheDocument();
    expect(mocked.patch).toHaveBeenCalledTimes(1);
    expect(releases()).toHaveLength(1);
  });
});

describe('Document page, an answer that comes once another document is shown', () => {
  /** The browser's Back, to DOC-4, which is then edited. */
  async function goBackAndWrite() {
    fireEvent.click(screen.getByText('browser back'));
    await screen.findByText('Runbook template');
    await act(async () => undefined);
    await write();
  }
  const shownReference = () => screen.getByRole('navigation', { name: 'common:labels.breadcrumb' }).textContent;

  it.each(['saved', 'refused'])('leaves the document on screen as it is: the text of the other was %s', async (outcome) => {
    await openDocument();
    await write();
    let answer: () => void = () => undefined;
    mocked.patch.mockImplementationOnce(((_url: string, body: any) => new Promise((resolve, reject) => {
      answer = () => (outcome === 'saved'
        ? resolve({ data: { ...stored, ...body, revision: 40 } })
        : reject({ response: { status: 410, data: {} } }));
    })) as never);
    type('Heat');
    await sending(1);
    await goBackAndWrite();
    await act(async () => { answer(); });
    await settle();
    expect(shownReference()).toMatch(/DOC-4$/);
    expect(screen.getByText('Runbook template')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'workspace.actions.done' })).toBeInTheDocument();
    type('Cool');
    await sending(2);
    expect(mocked.patch.mock.calls[1][0]).toBe('/knowledge/DOC-4');
    expect(saves()[1]).toMatchObject({ title: 'Runbook template', content_markdown: 'Cool', revision: 14 });
  }, 10000);

  it.each(['saved', 'refused'])('leaves the document on screen as it is: the people of the other were %s', async (outcome) => {
    await openDocument();
    await write();
    let answer: (() => void) | undefined;
    const post = mocked.post.getMockImplementation()!;
    mocked.post.mockImplementation(((url: string) => (url.includes('/contributors/')
      ? new Promise((resolve, reject) => {
        answer = () => (outcome === 'saved' ? resolve({ data: {} }) : reject({ response: { status: 500, data: {} } }));
      })
      : post(url))) as never);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.contributors.fields.reviewers' }));
    fireEvent.click(await screen.findByRole('option', { name: /Paul Martin/ }));
    await waitFor(() => expect(answer).toBeDefined());
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await goBackAndWrite();
    expect(screen.queryByText('Paul Martin')).toBeNull();
    await act(async () => { answer!(); });
    await settle();
    expect(screen.queryByText('Paul Martin')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Document page, review', () => {
  const REVIEWER = { id: 'c-2', user_id: 'user-2', role: 'reviewer', is_primary: false, user_name: 'Paul Martin' };
  const underReview = {
    status: 'in_review',
    workflow: {
      id: 'wf-1', is_active: true, current_stage: 'reviewer', requested_by_name: 'Paul Martin',
      participants: [{ id: 'p-1', user_id: 'user-1', user_name: 'Ava Reader', stage: 'reviewer', decision: 'pending' }],
    },
  };
  const note = () => within(screen.getByText('sidebar.workflow.fields.decisionNote').parentElement!).getByRole('textbox');

  it('shows the changes a review asked for, and leads from the versions to the history', async () => {
    const get = mocked.get.getMockImplementation()!;
    mocked.get.mockImplementation((async (url: string) => (url === `${DOC_URL}/activities`
      ? { data: [{ id: 'a-1', type: 'decision', content: 'Changes requested by reviewer: Add the contacts', author_name: 'Paul Martin' }] }
      : get(url))) as never);
    await openDocument({ status: 'draft' });
    expect(await screen.findByText('Add the contacts')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.tabs.history' }));
    expect(await screen.findByTestId('record-history')).toBeInTheDocument();
  });

  it('asks for a review of the revision on screen', async () => {
    const owner = (documentRow().contributors as unknown[])[0];
    await openDocument({ contributors: [owner, REVIEWER] });
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.requestReview' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/workflow/request`, { revision: 14 }));
  });

  it('approves with the note, which a closed panel does not lose', async () => {
    await openDocument(underReview);
    expect(screen.getByText('workspace.messages.inReview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'workspace.actions.cancelReviewAndEdit' })).toBeInTheDocument();
    fireEvent.change(note(), { target: { value: 'Clear' } });
    fireEvent.click(screen.getByRole('button', { name: 'workspace.closeProperties' }));
    fireEvent.click(screen.getByRole('button', { name: 'workspace.openProperties' }));
    expect(note()).toHaveValue('Clear');
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.workflow.actions.approve' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/workflow/approve`, { comment: 'Clear' }));
    await waitFor(() => expect(note()).toHaveValue(''));
  });

  it('shows the draft the server made of it once the review is cancelled to edit', async () => {
    await openDocument(underReview);
    const post = mocked.post.getMockImplementation()!;
    mocked.post.mockImplementation((async (url: string) => {
      if (url.endsWith('/workflow/cancel')) stored = documentRow({ status: 'draft' });
      return post(url);
    }) as never);
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.cancelReviewAndEdit' }));
    await screen.findByRole('button', { name: 'workspace.actions.done' });
    expect(screen.queryAllByText('statuses.in_review')).toEqual([]);
    expect(screen.getAllByText('statuses.draft').length).toBeGreaterThan(0);
  });

  it('asks for changes once a note says which', async () => {
    await openDocument(underReview);
    const request = screen.getByRole('button', { name: 'sidebar.workflow.actions.requestChanges' });
    expect(request).toBeDisabled();
    fireEvent.change(note(), { target: { value: 'Add the contacts' } });
    fireEvent.click(request);
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/workflow/request-changes`, { comment: 'Add the contacts' }));
  });
});
