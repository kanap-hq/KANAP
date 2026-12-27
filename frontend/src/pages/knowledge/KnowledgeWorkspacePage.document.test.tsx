import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { NotifyProvider } from '../../components/notify/NotifyProvider';
import { createAppTheme } from '../../config/ThemeContext';
import { stateOf } from './documentTestSupport';
import KnowledgeWorkspacePage from './KnowledgeWorkspacePage';

// The page of a document: its bar, its panel and its tabs, and the ways out of it.

const translation = {
  t: (key: string, opts?: Record<string, unknown>) => {
    if (opts?.reason) return `${key}(${opts.document}: ${opts.reason})`;
    return opts?.date ? `${key}(${opts.date})` : key;
  },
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
const importDocument = vi.hoisted(() => vi.fn());
vi.mock('../../api/endpoints/import', () => ({ importDocument }));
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

const HOLDER = { holder_user_id: 'user-2', holder_name: 'Paul Martin', expires_at: '2099-01-01T00:00:00Z' };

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
                <Route path="/knowledge/:id/:tab" element={<KnowledgeWorkspacePage />} />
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
const locks = () => mocked.post.mock.calls.filter(([url]) => String(url).endsWith('/locks')).map(([url]) => url);
const releases = () => mocked.delete.mock.calls.filter(([url]) => String(url).endsWith('/locks'));
const sending = (count: number) => waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(count), { timeout: 4000 });
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
const openRelations = () => fireEvent.click(screen.getByRole('tab', { name: 'portfolio:labels.relations' }));
const barActions = () => Array.from(screen.getByRole('button', { name: 'share.share' }).parentElement!.querySelectorAll('button')).map((button) => button.textContent);

// The page saves and gives its lock back as it goes: not in the next test.
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 20));
});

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
    if (url === `${DOC_URL}/state`) return { data: stateOf(stored) } as never;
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

describe('Document page, following the document', () => {
  const STATE_URL = `${DOC_URL}/state`;
  const count = (url: string) => requested().filter((address) => address === url).length;
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); });

  it('asks every ten seconds whether it changed, and reads it again only then', async () => {
    await openDocument({ can_write: false });
    expect([count(STATE_URL), count(DOC_URL)]).toEqual([0, 1]);
    await wait(20_500);
    expect([count(STATE_URL), count(DOC_URL)]).toEqual([2, 1]);
    // A new text published by another person.
    stored = { ...stored, content_markdown: 'Published by Paul', revision: 15 };
    await wait(10_000);
    expect([count(STATE_URL), count(DOC_URL)]).toEqual([3, 2]);
    expect(screen.getByLabelText('Document body')).toHaveValue('Published by Paul');
    await wait(10_000);
    expect([count(STATE_URL), count(DOC_URL)]).toEqual([4, 2]);
  });

  it('says who writes it, then opens it again, without a gesture', async () => {
    await openDocument();
    stored = { ...stored, edit_lock: HOLDER };
    await wait(10_500);
    expect(screen.getByText('workspace.messages.lockedByUser')).toBeInTheDocument();
    expect(screen.getByLabelText('Document body')).toHaveAttribute('readonly');
    // The lock goes on: nothing to read again.
    stored = { ...stored, edit_lock: { ...HOLDER, expires_at: '2099-02-01T00:00:00Z' } };
    await wait(10_000);
    expect(count(DOC_URL)).toBe(2);
    stored = { ...stored, edit_lock: null };
    await wait(10_000);
    expect(screen.queryByText('workspace.messages.lockedByUser')).toBeNull();
    expect(screen.getByLabelText('Document body')).not.toHaveAttribute('readonly');
  });

  it('asks nothing while a change is pending, nor out of sight', async () => {
    await openDocument();
    const held = holdSave();
    type('Heat');
    await wait(20_500);
    expect(count(STATE_URL)).toBe(0);
    await act(async () => { held.answer(); });
    cleanup();
    await wait(50);
    await openDocument();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await wait(20_500);
    expect(count(STATE_URL)).toBe(0);
    visibility.mockRestore();
    await wait(10_000);
    expect(count(STATE_URL)).toBe(1);
  });

  it('says that it may no longer be read', async () => {
    await openDocument();
    mocked.get.mockRejectedValue({ response: { status: 404 } });
    await wait(10_500);
    expect(screen.getByText('workspace.errors.notFoundTitle')).toBeInTheDocument();
  });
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
    type('Heat');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requested().filter((url) => /options|knowledge-types|folders/.test(url))).toEqual([]);
  });

  it('says a reader may only read, and the reason on a document its own record manages', async () => {
    await openDocument({ can_write: false, is_managed_integrated_document: true });
    expect(screen.getByText('workspace.messages.managedReadOnly')).toBeInTheDocument();
    expect(screen.queryByText('common:labels.readOnly')).toBeNull();
    expect(screen.getByLabelText('Document body')).toHaveAttribute('readonly');
  });

  it('marks the document read only for a person who cannot write it', async () => {
    await openDocument({ can_write: false });
    expect(screen.getByText('common:labels.readOnly')).toBeInTheDocument();
    expect(screen.getByLabelText('Document body')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'common:buttons.editTitle' })).toBeNull();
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
  it('shows every action as a button, the same before and while writing', async () => {
    await openDocument();
    const actions = ['share.share', 'import.button', 'export.button', 'workspace.actions.requestReview'];
    expect(barActions()).toEqual(actions);
    type('Heat');
    await sending(1);
    expect(barActions()).toEqual(actions);
  });

  it('takes the lock at the first change, once, and says what becomes of the text', async () => {
    await openDocument();
    const state = () => document.querySelector('[data-save-status]')!.firstChild!.textContent;
    fireEvent.focus(screen.getByLabelText('Document body'));
    fireEvent.click(screen.getByLabelText('Document body'));
    await settle();
    expect(locks()).toEqual([]);
    const held = holdSave();
    type('Heat');
    type('Heat the sugar');
    await settle();
    expect(locks()).toEqual([`${DOC_URL}/locks`]);
    await sending(1);
    expect(state()).toBe('common:status.saving');
    await act(async () => { held.answer(); });
    await waitFor(() => expect(state()).toBe('common:status.saved'));
    expect(saves()[0]).toMatchObject({ content_markdown: 'Heat the sugar', revision: 14 });
  });

  it('saves at once on Ctrl+S, the title being typed included', async () => {
    await openDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.editTitle' }));
    const title = screen.getByRole('textbox', { name: 'common:buttons.editTitle' });
    fireEvent.change(title, { target: { value: 'Caramel' } });
    fireEvent.keyDown(title, { key: 's', ctrlKey: true });
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]).toMatchObject({ title: 'Caramel' });
  });

  it('sends nothing for a change undone before its save', async () => {
    await openDocument();
    type('Heat');
    type('Body');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await settle();
    expect(saves()).toEqual([]);
  });

  it('gives the lock back after two minutes without a change, and takes it again for the next one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openDocument();
      type('Heat');
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(saves()).toHaveLength(1);
      stored = { ...stored, ...saves()[0], revision: 15 };
      await act(async () => { await vi.advanceTimersByTimeAsync(98_000); });
      expect(saves()).toHaveLength(1);
      expect(releases()).toEqual([]);
      await act(async () => { await vi.advanceTimersByTimeAsync(21_000); });
      expect(releases()).toEqual([[`${DOC_URL}/locks`, LOCK]]);
      type('Heat the sugar');
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(locks()).toHaveLength(2);
      expect(saves()[1]).toMatchObject({ content_markdown: 'Heat the sugar', revision: 15 });
      // Neither the release nor the new lock touched the text.
      expect(screen.getByLabelText('Document body')).toHaveAttribute('data-typed', '2');
    } finally {
      vi.useRealTimers();
    }
  }, 10000);

  it('publishes once what was typed during a save is saved too', async () => {
    await openDocument({ status: 'draft' });
    const held = holdSave();
    type('Heat');
    await sending(1);
    type('Heat the sugar');
    await act(async () => { held.answer(); });
    const post = mocked.post.getMockImplementation()!;
    mocked.post.mockImplementation((async (url: string) => (url.endsWith('/publish')
      ? { data: { ...stored, content_markdown: 'Heat the sugar', status: 'published', revision: 16, current_version_number: 3 } }
      : post(url))) as never);
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.publish' }));
    expect(await screen.findByText('v3')).toBeInTheDocument();
    expect(saves().map((body) => [body.content_markdown, body.revision])).toEqual([['Heat', 14], ['Heat the sugar', 15]]);
    const publication = mocked.post.mock.calls.findIndex(([url]) => url === `${DOC_URL}/publish`);
    expect(mocked.post.mock.calls[publication][1]).toEqual({ revision: 15, draft_revision: null });
    expect(mocked.post.mock.invocationCallOrder[publication]).toBeGreaterThan(mocked.patch.mock.invocationCallOrder[1]);
  }, 10000);

  it('keeps the editor and its text behind the other tabs', async () => {
    await openDocument();
    type('Heat the sugar');
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.comments' }));
    expect(screen.getByLabelText('Document body')).not.toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'shared.document' }));
    expect(screen.getByLabelText('Document body')).toBeVisible();
    expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
    expect(screen.getByLabelText('Document body')).toHaveAttribute('data-typed', '1');
  });

  it('keeps the tab in the address: the way back from a linked record leads to it', async () => {
    await openDocument({ relations: { applications: [{ id: 'app-1', name: 'CheeseTrack' }] } });
    openRelations();
    expect(location()).toBe(`${DOC_URL}/relations`);
    fireEvent.click(screen.getByRole('link', { name: 'CheeseTrack' }));
    await waitFor(() => expect(location()).toBe('/it/applications/app-1/overview'));
    fireEvent.click(screen.getByText('browser back'));
    expect(await screen.findByRole('link', { name: 'CheeseTrack' })).toBeInTheDocument();
  });

  it('saves the people of the document, without its lock', async () => {
    await openDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.contributors.fields.reviewers' }));
    fireEvent.click(await screen.findByRole('option', { name: /Paul Martin/ }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/contributors/bulk-replace`, {
      contributors: [
        { user_id: 'user-1', role: 'owner', is_primary: true },
        { user_id: 'user-2', role: 'reviewer', is_primary: false },
      ],
    }));
    expect(locks()).toEqual([]);
  });

  it('goes back to a version under the lock', async () => {
    await openDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.history' }));
    await screen.findByText('sidebar.sections.versions');
    expect(locks()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.versions.actions.revert' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/revert/1`, null, LOCK));
  });

  it('saves what was typed before an import, which says that it replaces a text', async () => {
    await openDocument();
    type('Heat the sugar');
    importDocument.mockImplementation(async () => {
      expect(saves().map((body) => body.content_markdown)).toEqual(['Heat the sugar']);
      return { markdown: 'Imported', warnings: [] };
    });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'a.docx')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'buttons.continue' }));
    await waitFor(() => expect(saves()).toHaveLength(2), { timeout: 1500 });
    expect(saves()[0]).not.toHaveProperty('replaces_text');
    expect(saves()[1]).toMatchObject({ content_markdown: 'Imported', replaces_text: true, save_mode: 'autosave' });
    // What is typed next goes on the imported text.
    await settle();
    type('Imported, then more');
    await sending(3);
    expect(saves()[2]).not.toHaveProperty('replaces_text');
  }, 10000);

  it('imports a file under the lock, in place of the text', async () => {
    await openDocument();
    importDocument.mockResolvedValue({ markdown: 'Imported', warnings: [] });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'runbook.docx')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'buttons.continue' }));
    await waitFor(() => expect(screen.getByLabelText('Document body')).toHaveValue('Imported'));
    expect(locks()).toHaveLength(1);
    expect(importDocument).toHaveBeenCalledWith(`${DOC_URL}/import`, expect.any(File), LOCK);
    await sending(1);
    expect(saves()[0]).toMatchObject({ content_markdown: 'Imported', revision: 14 });
  }, 10000);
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
  });

  const add = (family: string) => within(screen.getByRole('region', { name: `sidebar.relations.labels.${family}` })).getByRole('button', { name: /relations\.add/ });
  const unlink = (family: string) => within(screen.getByRole('region', { name: `sidebar.relations.labels.${family}` })).getByRole('button', { name: /relations\.remove/ });

  it('links and unlinks one record at a time, whose choices are read once the picker opens', async () => {
    await openDocument({ relations });
    const get = mocked.get.getMockImplementation()!;
    mocked.get.mockImplementation((async (url: string) => (url.includes('relation-options')
      ? { data: { items: [{ id: 'prj-1', label: 'PRJ-3 - Cellar sensors' }, { id: 'prj-2', label: 'PRJ-8 - Labels' }] } }
      : get(url))) as never);
    openRelations();
    expect(requested().filter((url) => url.includes('relation-options'))).toEqual([]);
    fireEvent.click(add('projects'));
    // A record already linked is not offered.
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['PRJ-8 - Labels']);
    fireEvent.click(screen.getByRole('option'));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/relations/projects/items/prj-2`));
    expect(await screen.findByRole('link', { name: 'Labels', hidden: true })).toHaveAttribute('href', '/portfolio/projects/PRJ-8');
    fireEvent.click(unlink('applications'));
    await waitFor(() => expect(mocked.delete).toHaveBeenCalledWith(`${DOC_URL}/relations/applications/items/app-1`));
    await settle();
    expect(screen.queryByText('CheeseTrack')).toBeNull();
    expect(screen.getByText('Labels')).toBeInTheDocument();
    expect(location()).toBe(`${DOC_URL}/relations`);
    expect(locks()).toEqual([]);
  });

  it('puts a link back when another person writes the document, and says who', async () => {
    await openDocument({ relations });
    openRelations();
    mocked.delete.mockRejectedValue({ response: { status: 423, data: { lock: { holder_user_id: 'user-2', holder_name: 'Paul Martin', expires_at: '2099-01-01T00:00:00Z' } } } });
    fireEvent.click(unlink('applications'));
    expect(await screen.findByText('workspace.messages.lockedByUser')).toBeInTheDocument();
    expect(screen.getByText('CheeseTrack')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /relations\.(add|remove)/ })).toBeNull();
  });

  it.each(['CheeseTrack', 'sidebar.relations.labels.applications'])('keeps the links of a managed document read only, and saves before one opens: %s', async (target) => {
    await openDocument({ relations, is_managed_integrated_document: true });
    type('Heat the sugar');
    openRelations();
    expect(screen.queryByRole('button', { name: /relations\.(add|remove)/ })).toBeNull();
    expect(screen.getAllByRole('img', { name: 'sidebar.tooltips.managedRelations' })).toHaveLength(3);
    // The name, then the rest of its row.
    fireEvent.click(target === 'CheeseTrack' ? screen.getByRole('link', { name: target }) : within(screen.getByRole('table', { name: target })).getAllByRole('cell')[0]);
    await waitFor(() => expect(location()).toBe('/it/applications/app-1/overview'));
    expect(saves().map((body) => body.content_markdown)).toEqual(['Heat the sugar']);
  });
});

describe('Document page, leaving while writing', () => {
  it.each([
    ['Escape', () => { fireEvent.keyDown(document.body, { key: 'Escape' }); }, LIST],
    ['the breadcrumb', () => { fireEvent.click(screen.getByRole('link', { name: 'Runbooks' })); }, LIST],
  ])('saves, releases the lock, then leaves by %s', async (_name, leave, destination) => {
    await openDocument();
    type('Heat the sugar');
    leave();
    await waitFor(() => expect(location()).toBe(destination));
    expect(mocked.patch).toHaveBeenCalledWith(DOC_URL, expect.objectContaining({ content_markdown: 'Heat the sugar' }), LOCK);
    await waitFor(() => expect(releases()).toEqual([[`${DOC_URL}/locks`, LOCK]]));
  });

  it('stays on the page with the message when the save is refused', async () => {
    await openDocument();
    type('Heat the sugar');
    mocked.patch.mockRejectedValue({ response: { status: 409, data: { code: 'document_revision_conflict' } } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByText('workspace.messages.changedWhileWriting')).toBeInTheDocument();
    expect(location()).toBe(DOC_URL);
    expect(releases()).toEqual([]);
    expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
  });

  it.each([
    ['typed during a save already answered', 'Heat the sugar', true, ['Heat', 'Heat the sugar']],
    ['typed during a save still on its way', 'Heat the sugar', false, ['Heat', 'Heat the sugar']],
    ['nothing more than the save on its way', 'Heat', false, ['Heat']],
  ])('leaves with everything saved: %s', async (_name, last, answered, sent) => {
    await openDocument();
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
    await waitFor(() => expect(releases()).toHaveLength(1));
  }, 10000);

  it('goes back to the list as it was left, its search included', async () => {
    const search = '?sort=updated_at%3ADESC&q=syrup&library=runbooks&allLibraries=0&folder_id=f-2';
    await openDocument({}, search);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(location()).toBe(`/knowledge${search}`));
  });

  it('takes an expired lock again without a word, and saves', async () => {
    await openDocument();
    type('Heat the sugar');
    mocked.patch.mockRejectedValueOnce({ response: { status: 410, data: {} } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(location()).toBe(LIST));
    expect(locks()).toHaveLength(2);
    expect(saves().map((body) => body.content_markdown)).toEqual(['Heat the sugar', 'Heat the sugar']);
  });

  it('stays on the page with the text when its lock is refused again', async () => {
    await openDocument();
    type('Heat the sugar');
    mocked.patch.mockRejectedValue({ response: { status: 423, data: { message: 'Invalid lock token' } } });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByText('workspace.messages.saveFailed')).toBeInTheDocument();
    expect(location()).toBe(DOC_URL);
    expect(saves()).toHaveLength(2);
    expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
  });

  it.each<[string, { lock?: typeof HOLDER }, boolean]>([
    ['expired', {}, false],
    ['is held by another person', { lock: HOLDER }, true],
  ])('says nothing of a lock that %s during a rest, unless somebody writes', async (_name, data, read) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openDocument();
      type('Heat');
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      const post = mocked.post.getMockImplementation()!;
      mocked.post.mockImplementation((async (url: string) => {
        if (url.endsWith('/heartbeat')) throw { response: { status: 423, data } };
        return post(url);
      }) as never);
      if (data.lock) stored = { ...stored, edit_lock: data.lock };
      await act(async () => { await vi.advanceTimersByTimeAsync(46_000); });
      expect(!!screen.queryByText('workspace.messages.lockedByUser')).toBe(read);
      expect(screen.queryAllByRole('alert')).toHaveLength(read ? 1 : 0);
      expect((screen.getByLabelText('Document body') as HTMLTextAreaElement).readOnly).toBe(read);
    } finally {
      vi.useRealTimers();
    }
  }, 10000);

  it('keeps a text another person stopped, then saves it by itself once the document is free', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openDocument();
      type('Heat the sugar');
      await settle();
      const post = mocked.post.getMockImplementation()!;
      const refusal = { response: { status: 423, data: { lock: HOLDER } } };
      mocked.patch.mockRejectedValueOnce(refusal);
      mocked.post.mockRejectedValue(refusal);
      stored = { ...stored, edit_lock: HOLDER };
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(await screen.findByText('workspace.messages.lockedByUser')).toBeInTheDocument();
      expect(location()).toBe(DOC_URL);
      expect(screen.getByLabelText('Document body')).toHaveValue('Heat the sugar');
      expect(screen.getByLabelText('Document body')).toHaveAttribute('readonly');

      stored = { ...stored, edit_lock: null };
      mocked.post.mockImplementation(post);
      await act(async () => { await vi.advanceTimersByTimeAsync(16_000); });
      expect(screen.queryByText('workspace.messages.lockedByUser')).toBeNull();
      expect(screen.getByLabelText('Document body')).not.toHaveAttribute('readonly');
      expect(saves().map((body) => body.content_markdown)).toEqual(['Heat the sugar', 'Heat the sugar']);
    } finally {
      vi.useRealTimers();
    }
  }, 10000);

  it('takes back the first word typed when another person writes, and says who', async () => {
    await openDocument();
    mocked.post.mockRejectedValue({ response: { status: 423, data: { lock: HOLDER } } });
    type('Heat');
    expect(await screen.findByText('workspace.messages.lockedByUser')).toBeInTheDocument();
    expect(screen.getByLabelText('Document body')).toHaveValue('Body');
    expect(screen.getByLabelText('Document body')).toHaveAttribute('readonly');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(location()).toBe(LIST));
    expect(saves()).toEqual([]);
  });

  it('does not go back to a reading from before the lock of another person', async () => {
    await openDocument();
    const get = mocked.get.getMockImplementation()!;
    let release: () => void = () => undefined;
    mocked.get.mockImplementation((async (url: string) => {
      if (url === DOC_URL) await new Promise<void>((resolve) => { release = resolve; });
      return get(url);
    }) as never);
    fireEvent.focus(screen.getByLabelText('Document body'));
    mocked.post.mockRejectedValue({ response: { status: 423, data: { lock: HOLDER } } });
    type('Heat');
    await screen.findByText('workspace.messages.lockedByUser');
    await act(async () => { release(); });
    await settle();
    expect(screen.getByText('workspace.messages.lockedByUser')).toBeInTheDocument();
    expect(screen.getByLabelText('Document body')).toHaveAttribute('readonly');
  });

  it('shows the review asked for meanwhile in place of the first word typed', async () => {
    await openDocument();
    mocked.post.mockRejectedValue({ response: { status: 409, data: { message: 'Document is currently in review.' } } });
    stored = { ...stored, workflow: { id: 'wf-1', is_active: true, current_stage: 'reviewer', participants: [] } };
    type('Heat');
    expect(await screen.findByText('workspace.messages.inReview')).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByLabelText('Document body')).toHaveValue('Body');
  });

  it('keeps what was typed when the server gives no answer, and saves it later', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openDocument();
      mocked.post.mockRejectedValueOnce({ isAxiosError: true }).mockRejectedValueOnce({ isAxiosError: true });
      type('Heat');
      await act(async () => { await vi.advanceTimersByTimeAsync(1_900); });
      expect(screen.getByText('workspace.messages.saveFailed')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(saves().map((body) => body.content_markdown)).toEqual(['Heat']);
      expect(screen.queryByText('workspace.messages.saveFailed')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  }, 10000);

  it('saves, then gives the lock back, on a way out the page does not hold', async () => {
    await openDocument();
    type('Heat the sugar');
    fireEvent.click(screen.getByText('browser back'));
    expect(await screen.findByText('Runbook template')).toBeInTheDocument();
    await waitFor(() => expect(releases()).toHaveLength(1));
    expect(saves().map((body) => body.content_markdown)).toEqual(['Heat the sugar']);
    expect(mocked.delete.mock.invocationCallOrder[0]).toBeGreaterThan(mocked.patch.mock.invocationCallOrder[0]);
  });

  it('names the document whose save was refused once it is left', async () => {
    await openDocument();
    mocked.patch.mockRejectedValue({ response: { status: 409, data: { code: 'document_revision_conflict' } } });
    type('Heat the sugar');
    fireEvent.click(screen.getByText('browser back'));
    expect(await screen.findByText('workspace.messages.leftUnsaved(DOC-9: errors:document_revision_conflict)')).toBeInTheDocument();
    expect(screen.getByLabelText('Document body')).toHaveValue('Body');
    expect(releases()).toHaveLength(1);
  });

  it('writes nothing over a document that changed before the lock of a person already gone', async () => {
    await openDocument();
    stored = { ...stored, content_markdown: 'Written by Paul', revision: 20 };
    mocked.patch.mockImplementation((async (_url: string, body: any) => {
      if (body.revision !== stored.revision) throw { response: { status: 409, data: { code: 'document_revision_conflict' } } };
      return { data: stored };
    }) as never);
    type('Heat');
    fireEvent.click(screen.getByText('browser back'));
    expect(await screen.findByText(/leftUnsaved\(DOC-9/)).toBeInTheDocument();
    expect(saves().map((body) => body.revision)).toEqual([14]);
  });

  it('saves at once when the window is hidden, and asks before it closes on a text not saved', async () => {
    await openDocument();
    const closes = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return !event.defaultPrevented;
    };
    expect(closes()).toBe(true);
    const held = holdSave();
    type('Heat');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 500 });
    expect(closes()).toBe(false);
    await act(async () => { held.answer(); });
    vi.restoreAllMocks();
    expect(closes()).toBe(true);
  });

  it('sends the people once when the page is left while they are being saved', async () => {
    await openDocument();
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
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.contributors.fields.reviewers' }));
    fireEvent.click(await screen.findByRole('option', { name: /Paul Martin/ }));
    fireEvent.click(screen.getByRole('button', { name: 'workspace.closeProperties', hidden: true }));
    mocked.post.mockRejectedValue({ response: { status: 500, data: {} } });
    fireEvent.click(screen.getByRole('link', { name: 'Runbooks', hidden: true }));
    expect(await screen.findByText('workspace.messages.saveContributorsFailed')).toBeInTheDocument();
    expect(location()).toBe(DOC_URL);
  });

  it('opens the template, the document it was opened from saved and released', async () => {
    await openDocument({ template_document_id: 'doc-4', template_document_item_number: 4, template_document_title: 'Runbook template' });
    type('Heat the sugar');
    fireEvent.click(screen.getByRole('link', { name: 'Runbook template' }));
    await waitFor(() => expect(location()).toBe('/knowledge/DOC-4'));
    await waitFor(() => expect(releases()).toHaveLength(1));
    expect(mocked.patch).toHaveBeenCalledTimes(1);
  });
});

describe('Document page, an answer that comes once another document is shown', () => {
  /** The browser's Back, to DOC-4. */
  async function goBack() {
    fireEvent.click(screen.getByText('browser back'));
    await screen.findByText('Runbook template');
    await act(async () => undefined);
  }
  const shownReference = () => screen.getByRole('navigation', { name: 'common:labels.breadcrumb' }).textContent;

  it.each(['saved', 'refused'])('leaves the document on screen as it is: the text of the other was %s', async (outcome) => {
    await openDocument();
    let answer: () => void = () => undefined;
    mocked.patch.mockImplementationOnce(((_url: string, body: any) => new Promise((resolve, reject) => {
      answer = () => (outcome === 'saved'
        ? resolve({ data: { ...stored, ...body, revision: 40 } })
        : reject({ response: { status: 410, data: {} } }));
    })) as never);
    type('Heat');
    await sending(1);
    await goBack();
    await act(async () => { answer(); });
    await settle();
    expect(shownReference()).toMatch(/DOC-4$/);
    expect(screen.getByText('Runbook template')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    mocked.patch.mockClear();
    type('Cool');
    await sending(1);
    expect(mocked.patch.mock.calls[0][0]).toBe('/knowledge/DOC-4');
    expect(saves()[0]).toMatchObject({ title: 'Runbook template', content_markdown: 'Cool', revision: 14 });
  }, 10000);

  it.each(['saved', 'refused'])('leaves the document on screen as it is: the people of the other were %s', async (outcome) => {
    await openDocument();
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
    await goBack();
    expect(screen.queryByText('Paul Martin')).toBeNull();
    await act(async () => { answer!(); });
    await settle();
    expect(screen.queryByText('Paul Martin')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Document page, review', () => {
  const underReview = {
    status: 'in_review',
    workflow: {
      id: 'wf-1', is_active: true, current_stage: 'reviewer', requested_by_name: 'Paul Martin',
      participants: [{ id: 'p-1', user_id: 'user-1', user_name: 'Ava Reader', stage: 'reviewer', decision: 'pending' }],
    },
  };
  const note = () => within(screen.getByText('sidebar.workflow.fields.decisionNote').parentElement!).getByRole('textbox');

  it('shows the changes a review asked for, and leads from the versions to the history', async () => {
    await openDocument({ status: 'draft', last_changes_request: { note: 'Add the contacts', author_id: 'user-2', author_name: 'Paul Martin', requested_at: '2026-11-12T10:00:00Z' } });
    expect(await screen.findByText('Add the contacts')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.tabs.history' }));
    expect(await screen.findByTestId('record-history')).toBeInTheDocument();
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
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/workflow/approve`, { comment: 'Clear', revision: 14, draft_revision: null }));
    await waitFor(() => expect(note()).toHaveValue(''));
  });

  it('shows the draft the server made of it once the review is cancelled to edit', async () => {
    await openDocument(underReview);
    const post = mocked.post.getMockImplementation()!;
    mocked.post.mockImplementation((async (url: string) => {
      if (url.endsWith('/workflow/cancel')) stored = documentRow({ status: 'draft' });
      return post(url);
    }) as never);
    expect(screen.getByLabelText('Document body')).toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.cancelReviewAndEdit' }));
    await waitFor(() => expect(screen.getByLabelText('Document body')).not.toHaveAttribute('readonly'));
    expect(screen.queryAllByText('statuses.in_review')).toEqual([]);
    expect(screen.getAllByText('statuses.draft').length).toBeGreaterThan(0);
  });

  it('asks for changes once a note says which', async () => {
    await openDocument(underReview);
    const request = screen.getByRole('button', { name: 'sidebar.workflow.actions.requestChanges' });
    expect(request).toBeDisabled();
    fireEvent.change(note(), { target: { value: 'Add the contacts' } });
    fireEvent.click(request);
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/workflow/request-changes`, { comment: 'Add the contacts', revision: 14, draft_revision: null }));
  });
});
