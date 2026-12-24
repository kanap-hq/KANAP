import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { NotifyProvider } from '../../components/notify/NotifyProvider';
import { createAppTheme } from '../../config/ThemeContext';
import { stateOf } from './documentTestSupport';
import KnowledgeWorkspacePage from './KnowledgeWorkspacePage';

// The draft of a published document, its publication, its reviews and what is kept automatically,
// against a server that holds one document and refuses a write whose revisions are not the last ones.

const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
const viewer = vi.hoisted(() => ({ id: 'user-1', member: true }));
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (_resource: string, level: string) => level === 'reader' || viewer.member, profile: { id: viewer.id } }),
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('../../components/history/RecordHistory', () => ({ default: () => <div data-testid="record-history" /> }));
vi.mock('../../components/ExportButton', () => ({
  default: ({ title, getContent }: { title: string; getContent: () => string }) => (
    <button type="button" onClick={(event) => { event.currentTarget.dataset.file = `${title}: ${getContent()}`; }}>export</button>
  ),
}));
// What the editor on screen reports its text to, at each render.
const reports = vi.hoisted(() => [] as Array<(value: string) => void>);
vi.mock('../../components/MarkdownEditor', () => ({
  default: (props: { value: string; onChange: (value: string) => void; disabled?: boolean }) => {
    reports.push(props.onChange);
    return <textarea aria-label="Document body" readOnly={props.disabled} value={props.value} onChange={(event) => props.onChange(event.target.value)} />;
  },
}));

const mocked = vi.mocked(api);
const DOC_URL = '/knowledge/DOC-9';
const LIST = '/knowledge?library=runbooks&allLibraries=0';
const LOCK = { headers: { 'X-Lock-Token': 'tok-1' } };
const CONFLICT = { response: { status: 409, data: { code: 'document_revision_conflict' } } };
const PEOPLE = [
  { id: 'user-1', email: 'ava@acme.test', label: 'Ava Writer' },
  { id: 'user-2', email: 'paul@acme.test', label: 'Paul Martin' },
  { id: 'user-3', email: 'zoe@acme.test', label: 'Zoe Blanc' },
];
const OWNER = { user_id: 'user-1', role: 'owner', is_primary: true, user_name: 'Ava Writer' };
const REVIEWER = { user_id: 'user-2', role: 'reviewer', user_name: 'Paul Martin' };
const DRAFT = { title: 'Runbook, revised', summary: 'New summary', content_markdown: 'Draft body', revision: 700, updated_by_name: 'Ava Writer' };
const IN_REVIEW = {
  id: 'wf-1', is_active: true, current_stage: 'reviewer', requested_by_name: 'Ava Writer',
  participants: [{ id: 'p-1', user_id: 'user-2', user_name: 'Paul Martin', stage: 'reviewer', decision: 'pending' }],
};

type Row = Record<string, any>;
let server: Row;
let versions: Row[];
let activities: Row[];

function openWith(overrides: Row = {}) {
  server = {
    id: 'doc-9', item_number: 9, item_ref: 'DOC-9', title: 'Runbook', summary: 'Summary', content_markdown: 'Body', revision: 14, status: 'published',
    can_write: true, edit_lock: null, library_id: 'lib-1', library_slug: 'runbooks', library_name: 'Runbooks', folder_id: null,
    current_version_number: 2, classifications: [], contributors: [OWNER], relations: { applications: [] },
    workflow: null, latest_approved_workflow: null, last_changes_request: null, draft: null,
    ...overrides,
  };
}

const answer = () => ({ data: structuredClone(server) }) as never;
/** A write that read another text than the one held is refused. */
function check(body: Row) {
  if (body.revision !== server.revision || body.draft_revision !== (server.draft?.revision ?? null)) throw CONFLICT;
}
function patchDocument(body: Row) {
  check(body);
  const { title, summary, content_markdown, revision: _revision, draft_revision: _draft, save_mode: _mode, ...properties } = body;
  const text = content_markdown === undefined ? null : { title, summary, content_markdown };
  const toDraft = server.status === 'published' || !!server.draft;
  if (text && toDraft) server.draft = { ...text, revision: (server.draft?.revision ?? 699) + 1 };
  else server = { ...server, ...text, revision: server.revision + 1 };
  server = { ...server, ...properties };
  return answer();
}
function publishDocument(body: Row) {
  check(body);
  const { revision: _revision, ...text } = server.draft ?? { revision: 0 };
  server = { ...server, ...text, draft: null, status: 'published', revision: server.revision + 1, current_version_number: server.current_version_number + 1 };
  return answer();
}

function Location() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{`${pathname}${search}`}</div>;
}
const location = () => screen.getByTestId('location').textContent;

async function open(overrides: Row = {}) {
  openWith(overrides);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotifyProvider>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={[DOC_URL]}>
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
  await act(async () => undefined);
}

const body = () => screen.getByLabelText('Document body');
const type = (text: string) => fireEvent.change(body(), { target: { value: text } });
const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });
const PUBLISH = 'workspace.actions.publish';
const REQUEST = 'workspace.actions.requestReview';
const BACK = 'workspace.actions.backToPublished';
const UNPUBLISHED = 'workspace.values.unpublishedChanges';
const barActions = () => Array.from(button('share.share').parentElement!.querySelectorAll('button')).map((item) => item.textContent);
/** The writes of the document, in their order: "patch", "publish", "draft", ... with their body. */
let writes: Array<[string, Row]>;
const sent = (kind: string) => writes.filter(([name]) => name === kind).map(([, row]) => row);
const order = () => writes.map(([name]) => name);

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
/** Holds the next answer of a post on `path`: what the server does is done, its answer waits. */
function holdPost(path: string) {
  const held = { release: () => undefined as void };
  const post = mocked.post.getMockImplementation()!;
  mocked.post.mockImplementation((async (url: string, ...rest: any[]) => {
    const result = await (post as any)(url, ...rest);
    if (url === `${DOC_URL}/${path}`) await new Promise<void>((resolve) => { held.release = resolve; });
    return result;
  }) as never);
  return held;
}

// The page saves and gives its lock back as it goes: not in the next test.
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 20));
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(viewer, { id: 'user-1', member: true });
  versions = [{ id: 'v-2', version_number: 2, created_at: '2026-11-08T10:00:00Z' }];
  activities = [];
  writes = [];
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
    if (url === DOC_URL) return answer();
    if (url === `${DOC_URL}/state`) return { data: stateOf(server) } as never;
    if (url === `${DOC_URL}/versions`) return { data: versions } as never;
    if (url === `${DOC_URL}/activities`) return { data: activities } as never;
    if (url === '/knowledge/contributor-options') return { data: PEOPLE } as never;
    return { data: [] } as never;
  });
  mocked.patch.mockImplementation((async (_url: string, row: Row) => { writes.push(['patch', row]); return patchDocument(row); }) as never);
  mocked.post.mockImplementation((async (url: string, row: Row) => {
    const path = url.replace(`${DOC_URL}/`, '');
    if (path === 'locks') return { data: { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } };
    writes.push([path, row]);
    if (path === 'publish') return publishDocument(row);
    if (path === 'workflow/request') {
      check(row);
      server.contributors = [
        ...server.contributors,
        ...row.reviewer_ids.map((user_id: string) => ({ user_id, role: 'reviewer' })),
        ...row.approver_ids.map((user_id: string) => ({ user_id, role: 'validator' })),
      ];
      server.workflow = { ...IN_REVIEW, participants: [] };
    }
    if (path === 'workflow/approve' || path === 'workflow/request-changes') {
      check(row);
      server = { ...server, workflow: null, draft: null };
    }
    if (path.startsWith('revert/')) server.draft = { ...DRAFT, content_markdown: 'Restored body', revision: 900 };
    return answer();
  }) as never);
  mocked.delete.mockImplementation((async (url: string, config: Row) => {
    writes.push([url.replace(`${DOC_URL}/`, ''), config.data]);
    if (url.endsWith('/draft')) {
      if (config.data.draft_revision !== server.draft.revision) throw CONFLICT;
      server.draft = null;
    }
    return answer();
  }) as never);
});

describe('Document page, the text of a published document', () => {
  it('shows a reader the published text, and nothing that tells of a draft', async () => {
    viewer.member = false;
    await open({ can_write: false });
    expect(body()).toHaveValue('Body');
    expect(barActions()).toEqual(['share.share', 'export']);
    for (const text of [UNPUBLISHED, 'statuses.in_review', 'sidebar.sections.workflow']) expect(screen.queryByText(text)).toBeNull();
    expect(queryButton(BACK)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.history' }));
    await screen.findByTestId('record-history');
    expect(screen.queryByText('sidebar.versions.automatic.title')).toBeNull();
  });

  it('gives who can write the draft to read, to export and to save, and leaves the published text alone', async () => {
    await open({ draft: DRAFT });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Runbook, revised');
    expect(screen.getByDisplayValue('New summary')).toBeInTheDocument();
    expect(body()).toHaveValue('Draft body');
    expect(screen.getByText(UNPUBLISHED)).toBeInTheDocument();
    fireEvent.click(button('export'));
    expect(button('export')).toHaveAttribute('data-file', 'Runbook, revised: Draft body');

    type('Heat the sugar');
    await waitFor(() => expect(sent('patch')).toHaveLength(1), { timeout: 4000 });
    await settle();
    type('Heat the sugar slowly');
    await waitFor(() => expect(sent('patch')).toHaveLength(2), { timeout: 4000 });
    expect(sent('patch').map((row) => [row.content_markdown, row.revision, row.draft_revision])).toEqual([
      ['Heat the sugar', 14, 700], ['Heat the sugar slowly', 14, 701],
    ]);
    expect(server.content_markdown).toBe('Body');
    expect(body()).toHaveValue('Heat the sugar slowly');
  }, 15000);

  it('opens a draft with the first text written, saying that none was read, and offers to publish it', async () => {
    await open();
    expect(queryButton(PUBLISH)).toBeNull();
    expect(barActions()).toEqual(['share.share', 'import.button', 'export', REQUEST]);
    type('Heat the sugar');
    expect(await screen.findByText(UNPUBLISHED, undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(sent('patch')[0]).toMatchObject({ revision: 14, draft_revision: null });
    expect(barActions()).toEqual(['share.share', 'import.button', 'export', REQUEST, PUBLISH]);
  }, 10000);

  it('opens no draft for a property, whose save carries neither the text nor the status', async () => {
    // Stored with a line the server would trim: sent back, it would read as a change.
    await open({ content_markdown: 'Body\n' });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.fields.status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'statuses.archived' }));
    await waitFor(() => expect(sent('patch')).toHaveLength(1), { timeout: 4000 });
    const [row] = sent('patch');
    expect(row).toMatchObject({ status: 'archived', revision: 14, draft_revision: null });
    expect(Object.keys(row)).not.toContain('content_markdown');
    expect(server.draft).toBeNull();
  }, 10000);

  it('puts the summary typed on the document that changed since it was opened, and says so for a while', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await open({ draft: DRAFT });
      server.draft = { ...DRAFT, title: 'Runbook of Paul', content_markdown: 'Written by Paul', revision: 705 };
      fireEvent.change(screen.getByDisplayValue('New summary'), { target: { value: 'New summary, by Ava' } });
      expect(await screen.findByText('workspace.messages.textMerged')).toBeInTheDocument();
      expect(body()).toHaveValue('Written by Paul');
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(sent('patch')).toHaveLength(1);
      expect(sent('patch')[0]).toMatchObject({ title: 'Runbook of Paul', summary: 'New summary, by Ava', content_markdown: 'Written by Paul', draft_revision: 705 });
      // Its save does not take the message away.
      await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
      expect(screen.getByText('workspace.messages.textMerged')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(8_000); });
      expect(screen.queryByText('workspace.messages.textMerged')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  }, 10000);

  it('goes on with the text being typed when only the title changed since it was opened', async () => {
    await open({ draft: DRAFT });
    server.draft = { ...DRAFT, title: 'Runbook of Paul', revision: 705 };
    type('Heat the sugar');
    await waitFor(() => expect(sent('patch')).toHaveLength(1), { timeout: 4000 });
    expect(sent('patch')[0]).toMatchObject({ title: 'Runbook of Paul', content_markdown: 'Heat the sugar', draft_revision: 705 });
    expect(body()).toHaveValue('Heat the sugar');
  }, 10000);

  it.each([
    ['published', 'draft'],
    ['archived', 'published'],
    ['obsolete', 'published'],
    ['archived', 'draft'],
  ])('asks before a status that shows the unpublished changes to every reader, from "%s" to "%s"', async (from, to) => {
    await open({ draft: DRAFT, status: from });
    const choose = async () => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.fields.status' }));
      fireEvent.click(await screen.findByRole('option', { name: `statuses.${to}` }));
      return within(await screen.findByRole('dialog'));
    };
    const refused = await choose();
    expect(refused.getByText('workspace.messages.showChangesConfirm')).toBeInTheDocument();
    fireEvent.click(refused.getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('combobox', { name: 'sidebar.fields.status' })).toHaveTextContent(`statuses.${from}`);
    expect(mocked.post).not.toHaveBeenCalled();
    fireEvent.click((await choose()).getByRole('button', { name: 'workspace.messages.showChangesAction' }));
    await waitFor(() => expect(sent('patch')).toHaveLength(1), { timeout: 4000 });
    expect(sent('patch')[0]).toMatchObject({ status: to, draft_revision: 700 });
  }, 15000);

  it('asks it for a text typed just before, and not for a status that keeps the changes apart', async () => {
    await open();
    const choose = async (status: string) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.fields.status' }));
      fireEvent.click(await screen.findByRole('option', { name: `statuses.${status}` }));
    };
    type('Heat the sugar');
    await choose('draft');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await choose('archived');
    await act(async () => undefined);
    expect(screen.queryByRole('dialog')).toBeNull();
  }, 10000);

  it('writes nothing over a text just read again with what the editor of the former one still reports', async () => {
    await open({ draft: DRAFT });
    const report = reports[reports.length - 1];
    server.draft = { ...DRAFT, content_markdown: 'Written by Paul', revision: 705 };
    fireEvent.focus(body());
    await waitFor(() => expect(body()).toHaveValue('Written by Paul'));
    // A key pressed as the text was being replaced.
    act(() => { report('Draft body, by Ava'); });
    await settle();
    expect(body()).toHaveValue('Written by Paul');
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('goes on writing when only a property changed since it was opened', async () => {
    await open({ draft: DRAFT });
    server = { ...server, folder_id: 'f-1', revision: 15 };
    type('Heat the sugar');
    await waitFor(() => expect(sent('patch')).toHaveLength(1), { timeout: 4000 });
    expect(sent('patch')[0]).toMatchObject({ content_markdown: 'Heat the sugar', folder_id: 'f-1', revision: 15, draft_revision: 700 });
    expect(screen.queryByRole('alert')).toBeNull();
  }, 10000);

  it('reads the document again as the cursor enters its text, or as the person comes back', async () => {
    await open({ draft: DRAFT });
    server.draft = { ...DRAFT, content_markdown: 'Written by Paul', revision: 705 };
    fireEvent.focus(body());
    await waitFor(() => expect(body()).toHaveValue('Written by Paul'));
    server.draft = { ...DRAFT, content_markdown: 'Written by Zoe', revision: 706 };
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(body()).toHaveValue('Written by Zoe'));
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('keeps a text whose lock was lost, and refuses to write it over the draft of another person', async () => {
    await open({ draft: DRAFT });
    mocked.patch.mockImplementationOnce((async () => {
      server.draft = { ...DRAFT, content_markdown: 'Written by Paul', revision: 705 };
      throw { response: { status: 410, data: {} } };
    }) as never);
    type('Heat the sugar');
    expect(await screen.findByText('workspace.messages.changedWhileWriting', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(server.draft.content_markdown).toBe('Written by Paul');
    expect(body()).toHaveValue('Heat the sugar');
    expect(document.querySelector('[data-save-status]')).toHaveTextContent('common:status.notSaved');
  }, 15000);

  it('gives the lock back, and keeps what was typed, when the document cannot be read again', async () => {
    await open();
    const get = mocked.get.getMockImplementation()!;
    mocked.get.mockImplementation((async (url: string) => {
      if (url === DOC_URL) throw { response: { status: 500, data: {} } };
      return get(url);
    }) as never);
    type('Heat the sugar');
    await waitFor(() => expect(mocked.delete).toHaveBeenCalledWith(`${DOC_URL}/locks`, LOCK));
    expect(await screen.findByText('workspace.messages.saveFailed', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(body()).toHaveValue('Heat the sugar');
  }, 10000);
});

describe('Document page, publishing', () => {
  it.each<[string, Row, boolean]>([
    ['a document never published', { status: 'draft' }, true],
    ['a draft', { draft: DRAFT }, true],
    ['a published text without a draft', {}, false],
    ['a review in progress', { draft: DRAFT, workflow: IN_REVIEW }, false],
    ['an archived document', { status: 'archived', draft: DRAFT }, false],
    ['an obsolete document', { status: 'obsolete', draft: DRAFT }, false],
    ['a document its own record manages', { status: 'draft', is_managed_integrated_document: true }, false],
    ['a document another person writes', { draft: DRAFT, edit_lock: { holder_user_id: 'user-2', holder_name: 'Paul', expires_at: '2099-01-01T00:00:00Z' } }, false],
    ['a person who may only read', { can_write: false, status: 'draft' }, false],
  ])('offers it for %s: %#', async (_name, overrides, offered) => {
    await open(overrides);
    expect(!!queryButton(PUBLISH)).toBe(offered);
    if (offered) expect(button(PUBLISH)).toHaveClass('MuiButton-action-primary');
  });

  it('saves what was just typed, then publishes it, and the person goes on writing', async () => {
    await open({ draft: DRAFT });
    type('Heat the sugar');
    fireEvent.click(button(PUBLISH));
    expect(await screen.findByText('v3')).toBeInTheDocument();
    expect(order()).toEqual(['patch', 'publish']);
    expect(sent('publish')).toEqual([{ revision: 14, draft_revision: 701 }]);
    expect(server).toMatchObject({ content_markdown: 'Heat the sugar', draft: null, status: 'published' });
    await waitFor(() => expect(queryButton(PUBLISH)).toBeNull());
    expect(screen.queryByText(UNPUBLISHED)).toBeNull();
    expect(body()).not.toHaveAttribute('readonly');
    expect(body()).toHaveValue('Heat the sugar');
  });

  it.each(['the next autosave', 'leaving the page'])('keeps what is typed while it publishes for the next draft, saved by %s', async (by) => {
    await open({ status: 'draft' });
    const held = holdPost('publish');
    fireEvent.click(button(PUBLISH));
    await waitFor(() => expect(sent('publish')).toHaveLength(1));
    type('Heat the sugar');
    if (by === 'leaving the page') {
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await settle();
      expect(location()).toBe(DOC_URL);
    }
    expect(order()).toEqual(['publish']);
    await act(async () => { held.release(); });
    await waitFor(() => expect(sent('patch')).toHaveLength(1), { timeout: 4000 });
    // The status it was read with is not sent: it would take the publication back.
    expect(Object.keys(sent('patch')[0])).not.toContain('status');
    expect(sent('patch')[0]).toMatchObject({ content_markdown: 'Heat the sugar', revision: 15, draft_revision: null });
    expect(server).toMatchObject({ status: 'published', content_markdown: 'Body', draft: { content_markdown: 'Heat the sugar' } });
    if (by === 'leaving the page') {
      await waitFor(() => expect(location()).toBe(LIST));
      await waitFor(() => expect(order()).toEqual(['publish', 'patch', 'locks']));
    } else {
      expect(body()).toHaveValue('Heat the sugar');
      expect(await screen.findByText(UNPUBLISHED)).toBeInTheDocument();
    }
  }, 10000);

  it('does not go back to a reading that was on its way when it published', async () => {
    await open({ draft: DRAFT });
    const get = mocked.get.getMockImplementation()!;
    const former = answer();
    let release: () => void = () => undefined;
    mocked.get.mockImplementation((async (url: string) => {
      if (url !== DOC_URL) return get(url);
      await new Promise<void>((resolve) => { release = resolve; });
      return former;
    }) as never);
    const reads = () => mocked.get.mock.calls.filter(([url]) => url === DOC_URL).length;
    const before = reads();
    // The person comes back to the window: the document is read again.
    act(() => { window.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(reads()).toBe(before + 1));
    fireEvent.click(button(PUBLISH));
    expect(await screen.findByText('v3')).toBeInTheDocument();
    await act(async () => { release(); });
    await settle();
    expect(screen.getByText('v3')).toBeInTheDocument();
    expect(queryButton(PUBLISH)).toBeNull();
  });

  it('publishes nothing when the last save is refused, and says why', async () => {
    await open({ draft: DRAFT });
    type('Heat the sugar');
    mocked.patch.mockRejectedValue(CONFLICT);
    fireEvent.click(button(PUBLISH));
    expect(await screen.findByText('workspace.messages.changedWhileWriting')).toBeInTheDocument();
    expect(sent('publish')).toEqual([]);
    expect(body()).toHaveValue('Heat the sugar');
  });

  it.each<[string, unknown, string]>([
    ['another text', CONFLICT, 'errors:document_revision_conflict'],
    ['the lock of another person', { response: { status: 423, data: { lock: { holder_user_id: 'user-2', holder_name: 'Paul', expires_at: '2099-01-01T00:00:00Z' } } } }, 'workspace.messages.lockedByUser'],
    ['no answer', { response: { status: 502 } }, 'workspace.messages.publishFailed'],
  ])('says why the publication is refused, the draft still there: %s', async (_name, refusal, message) => {
    await open({ draft: DRAFT });
    mocked.post.mockRejectedValue(refusal);
    fireEvent.click(button(PUBLISH));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(body()).toHaveValue('Draft body');
    expect(screen.getByText(UNPUBLISHED)).toBeInTheDocument();
  });

  it('publishes a document never published by its status, as the button does', async () => {
    await open({ status: 'draft' });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.fields.status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'statuses.published' }));
    await waitFor(() => expect(sent('publish')).toEqual([{ revision: 14, draft_revision: null }]));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'sidebar.fields.status', hidden: true })).toHaveTextContent('statuses.published'));
    expect(sent('patch')).toEqual([]);
  });
});

describe('Document page, back to the published text', () => {
  const confirm = async () => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: BACK }));

  it('asks first, and drops nothing on Cancel', async () => {
    await open({ draft: DRAFT });
    fireEvent.click(button(BACK));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes).toEqual([]);
    expect(body()).toHaveValue('Draft body');
  });

  it('saves what was just typed, which the history keeps, then shows the published text and says so', async () => {
    await open({ draft: DRAFT });
    type('Heat the sugar');
    fireEvent.click(button(BACK));
    await confirm();
    expect(await screen.findByText('workspace.messages.backToPublishedDone')).toBeInTheDocument();
    expect(order()).toEqual(['patch', 'draft']);
    expect(sent('draft')).toEqual([{ draft_revision: 701 }]);
    await waitFor(() => expect(body()).toHaveValue('Body'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Runbook$/);
    expect(screen.queryByText(UNPUBLISHED)).toBeNull();
    // Nothing of the former draft is written again.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 2000)); });
    expect(order()).toEqual(['patch', 'draft']);
  }, 10000);

  it('keeps the draft when it is refused', async () => {
    await open({ draft: DRAFT });
    mocked.delete.mockRejectedValue({ response: { status: 500 } });
    fireEvent.click(button(BACK));
    await confirm();
    expect(await screen.findByText('workspace.messages.backToPublishedFailed')).toBeInTheDocument();
    expect(screen.queryByText('workspace.messages.backToPublishedDone')).toBeNull();
    expect(body()).toHaveValue('Draft body');
  });
});

describe('Document page, asking for a review', () => {
  const field = (role: string) => within(screen.getByRole('dialog')).getByRole('combobox', { name: `sidebar.contributors.fields.${role}` });
  const ask = () => within(screen.getByRole('dialog')).getByRole('button', { name: REQUEST });
  async function openWindow() {
    fireEvent.click(button(REQUEST));
    await screen.findByRole('dialog');
  }
  async function tick(role: string, name: RegExp) {
    fireEvent.mouseDown(field(role));
    fireEvent.click(await screen.findByRole('option', { name }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  }

  it('asks nobody by itself on a document without a reviewer, and Escape cancels', async () => {
    await open();
    await openWindow();
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/knowledge/contributor-options'));
    expect(ask()).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes).toEqual([]);
  });

  it('starts from the people of the document; one is taken off, one is added and joins the document', async () => {
    await open({ draft: DRAFT, contributors: [OWNER, REVIEWER] });
    type('Heat the sugar');
    await openWindow();
    await waitFor(() => expect(field('reviewers')).toHaveTextContent('Paul Martin'));
    await tick('reviewers', /Paul Martin/);
    expect(ask()).toBeDisabled();
    await tick('approvers', /Zoe Blanc/);
    fireEvent.click(ask());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // What was typed goes first: the server gives the lock back with the request.
    expect(order()).toEqual(['patch', 'workflow/request']);
    expect(sent('workflow/request')).toEqual([{ revision: 14, draft_revision: 701, reviewer_ids: [], approver_ids: ['user-3'] }]);
    expect(await screen.findByText('workspace.messages.inReview')).toBeInTheDocument();
    expect(body()).toHaveAttribute('readonly');
    // The person taken off the window stays on the document.
    expect(screen.getByText('sidebar.contributors.fields.approvers').parentElement).toHaveTextContent('Zoe Blanc');
    expect(screen.getByText('sidebar.contributors.fields.reviewers').parentElement).toHaveTextContent('Paul Martin');
    expect(body()).toHaveValue('Heat the sugar');
  }, 15000);

  it('leaves out a person whose account is disabled', async () => {
    await open({ contributors: [OWNER, REVIEWER, { user_id: 'gone', role: 'reviewer', user_name: 'Former Colleague' }] });
    await openWindow();
    await waitFor(() => expect(field('reviewers')).toHaveTextContent('Paul Martin'));
    fireEvent.click(ask());
    await waitFor(() => expect(sent('workflow/request')).toEqual([{ revision: 14, draft_revision: null, reviewer_ids: ['user-2'], approver_ids: [] }]));
  });

  it('says in the window why the request is refused, the choices still there and the lock kept', async () => {
    await open({ contributors: [OWNER, REVIEWER] });
    await openWindow();
    await waitFor(() => expect(ask()).toBeEnabled());
    mocked.post.mockRejectedValue({ response: { status: 500 } });
    fireEvent.click(ask());
    expect(await within(screen.getByRole('dialog')).findByText('workspace.messages.requestReviewFailed')).toBeInTheDocument();
    expect(field('reviewers')).toHaveTextContent('Paul Martin');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(body()).not.toHaveAttribute('readonly'));
  });

  it('asks for nothing when the last save is refused', async () => {
    await open({ contributors: [OWNER, REVIEWER] });
    type('Heat the sugar');
    mocked.patch.mockRejectedValue(CONFLICT);
    await openWindow();
    await waitFor(() => expect(ask()).toBeEnabled());
    fireEvent.click(ask());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('workspace.messages.changedWhileWriting')).toBeInTheDocument();
    expect(sent('workflow/request')).toEqual([]);
    expect(body()).toHaveValue('Heat the sugar');
  });
});

describe('Document page, the review of a published document', () => {
  const note = () => within(screen.getByText('sidebar.workflow.fields.decisionNote').parentElement!).getByRole('textbox');

  beforeEach(() => { Object.assign(viewer, { id: 'user-2', member: false }); });

  it('gives a participant who may only read the draft, and says it is both published and in review', async () => {
    await open({ can_write: false, draft: DRAFT, workflow: IN_REVIEW });
    expect(body()).toHaveValue('Draft body');
    const header = screen.getByRole('heading', { level: 1 }).parentElement as HTMLElement;
    expect(header.textContent).toContain('statuses.publishedstatuses.in_review');
    expect(queryButton(BACK)).toBeNull();
    expect(barActions()).toEqual(['share.share', 'export']);

    // Their decision ends the review: the draft leaves the page with it.
    fireEvent.click(button('sidebar.workflow.actions.approve'));
    await waitFor(() => expect(body()).toHaveValue('Body'));
    expect(sent('workflow/approve')).toEqual([{ comment: undefined, revision: 14, draft_revision: 700 }]);
    expect(screen.queryByText(UNPUBLISHED)).toBeNull();
    expect(screen.queryByText('statuses.in_review')).toBeNull();
  });

  it('shows the text again before a decision on another one, the note kept', async () => {
    await open({ can_write: false, draft: DRAFT, workflow: IN_REVIEW });
    fireEvent.change(note(), { target: { value: 'Add the contacts' } });
    // The review was cancelled, the text changed, and another review asked for.
    server.draft = { ...DRAFT, content_markdown: 'Changed since', revision: 701 };
    server.workflow = { ...IN_REVIEW, id: 'wf-2' };
    fireEvent.click(button('sidebar.workflow.actions.requestChanges'));
    expect(await screen.findByText('workspace.messages.textChangedBeforeDecision')).toBeInTheDocument();
    await waitFor(() => expect(body()).toHaveValue('Changed since'));
    expect(note()).toHaveValue('Add the contacts');
    fireEvent.click(button('sidebar.workflow.actions.requestChanges'));
    await waitFor(() => expect(sent('workflow/request-changes')).toHaveLength(2));
    expect(sent('workflow/request-changes')[1]).toEqual({ comment: 'Add the contacts', revision: 14, draft_revision: 701 });
  });
});

describe('Document page, what is kept automatically', () => {
  it('lists it apart in the history, with its author, and restores it by its id once the text typed is saved', async () => {
    versions = [
      { id: 'auto-1', version_number: null, created_at: '2026-11-12T10:00:00Z', created_by: 'user-2', change_note: 'Before editing' },
      ...versions,
    ];
    await open({ draft: DRAFT });
    // The panel names the numbered versions only.
    expect(screen.getByText('columns.version').parentElement).not.toHaveTextContent('beforeEditing');
    type('Heat the sugar');
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.history' }));
    const section = (await screen.findByText('sidebar.versions.automatic.title')).parentElement as HTMLElement;
    expect(section).toHaveTextContent(/12 Nov 26.*Paul Martin - sidebar\.versions\.automatic\.beforeEditing/);
    fireEvent.click(within(section).getByRole('button', { name: 'sidebar.versions.actions.revert' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/revert/auto-1`, null, LOCK));
    expect(order()).toEqual(['patch', 'revert/auto-1']);
    await waitFor(() => expect(body()).toHaveValue('Restored body'));
    // The next save follows the revision of the text restored.
    type('Restored body, completed');
    await waitFor(() => expect(sent('patch')).toHaveLength(2), { timeout: 4000 });
    expect(sent('patch')[1]).toMatchObject({ content_markdown: 'Restored body, completed', draft_revision: 900 });
  }, 10000);
});
