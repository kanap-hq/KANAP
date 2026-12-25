import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { setAccessToken } from '../../auth/accessTokenStore';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import { releaseLockKeepaliveUrl } from '../../lib/releaseLockKeepalive';
import KnowledgeWorkspacePage from './KnowledgeWorkspacePage';
import { classifyKnowledgeLoadError, isKnowledgeDocumentAddress } from './knowledgeLoadError';
import { TITLE_FIELD } from '../../test/titleField';

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock('../../api', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' } }),
}));

vi.mock('../../tenant/TenantContext', () => ({
  useTenant: () => ({ tenantSlug: 'acme' }),
}));

vi.mock('../workspace/hooks/useRecentlyViewed', () => ({
  useRecentlyViewed: () => ({ addToRecent: vi.fn() }),
}));

const theme = createAppTheme('light');
const DOC_URL = '/knowledge/DOC-9';

// jsdom in this setup exposes no localStorage; the workspace persists its
// panel state there.
if (!window.localStorage) {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
    },
    writable: true,
  });
}

function httpError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status } });
}

function workspaceTree(queryClient: QueryClient, path = '/knowledge/DOC-9') {
  return (
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={queryClient}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            {/* `location` drives the match, so the page keeps its instance and
                simply re-renders with the next document id — the situation the
                cache-drop effect has to get right. */}
            <Routes location={path}>
              <Route path="/knowledge/:id" element={<KnowledgeWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

function renderWorkspace(queryClient: QueryClient) {
  return render(workspaceTree(queryClient));
}

const EDIT_TITLE = 'common:buttons.editTitle';

/** Opens the title, types `value` and commits it with Enter. */
async function commitTitle(value: string) {
  fireEvent.click(await screen.findByRole('button', { name: EDIT_TITLE }));
  const input = screen.getByRole('textbox', { name: TITLE_FIELD });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

describe('classifyKnowledgeLoadError', () => {
  it('separates a lost/absent document from a transient failure', () => {
    expect(classifyKnowledgeLoadError(null)).toBeNull();
    expect(classifyKnowledgeLoadError(httpError(404))).toBe('access');
    expect(classifyKnowledgeLoadError(httpError(403))).toBe('access');
    expect(classifyKnowledgeLoadError(httpError(400))).toBe('access');
    expect(classifyKnowledgeLoadError(httpError(500))).toBe('failure');
    expect(classifyKnowledgeLoadError(new Error('Network Error'))).toBe('failure');
  });
});

describe('isKnowledgeDocumentAddress', () => {
  it('accepts an id, a DOC-N reference or a bare number, and refuses other text', () => {
    expect(isKnowledgeDocumentAddress('3f1c2a40-7b2e-4d1a-9c55-0a1b2c3d4e5f')).toBe(true);
    expect(isKnowledgeDocumentAddress('DOC-12')).toBe(true);
    expect(isKnowledgeDocumentAddress('doc-3')).toBe(true);
    expect(isKnowledgeDocumentAddress('12')).toBe(true);
    expect(isKnowledgeDocumentAddress('documents')).toBe(false);
    expect(isKnowledgeDocumentAddress('PRJ-4')).toBe(false);
    expect(isKnowledgeDocumentAddress('')).toBe(false);
  });
});

describe('KnowledgeWorkspacePage — document load errors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === DOC_URL) throw httpError(404);
      return { data: [] } as any;
    });
  });

  it('shows a not-found state, hides the cached document and drops it on the way out', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    // A copy read before access was revoked must never be shown again.
    queryClient.setQueryData(['knowledge', 'DOC-9'], {
      id: 'doc-9',
      title: 'Confidential incident review',
      content_markdown: 'secret',
      item_number: 9,
    });

    renderWorkspace(queryClient);

    await screen.findByText('workspace.errors.notFoundTitle');
    expect(screen.queryByText('Confidential incident review')).not.toBeInTheDocument();
    expect(screen.queryByText('common:buttons.retry')).not.toBeInTheDocument();
    // A real reference that is missing still loads its versions and activities.
    await waitFor(() => {
      const urls = vi.mocked(api.get).mock.calls.map(([url]) => url);
      expect(urls).toContain('/knowledge/DOC-9/versions');
      expect(urls).toContain('/knowledge/DOC-9/activities');
    });

    fireEvent.click(screen.getByText('workspace.errors.backToLibrary'));
    expect(navigateMock).toHaveBeenCalledWith('/knowledge');
    expect(queryClient.getQueryData(['knowledge', 'DOC-9'])).toBeUndefined();
  });

  it('drops the refused document on the way to another one, and only that one', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === DOC_URL) throw httpError(404);
      if (url === '/knowledge/DOC-3') throw httpError(500);
      return { data: [] } as any;
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    for (const id of ['DOC-9', 'DOC-3']) {
      queryClient.setQueryData(['knowledge', id], { id, title: `${id} title`, item_number: 1 });
      queryClient.setQueryData(['knowledge-versions', id], [{ version_number: 1 }]);
      queryClient.setQueryData(['knowledge-activities', id], [{ id: 'a1' }]);
    }

    const view = render(workspaceTree(queryClient));
    await screen.findByText('workspace.errors.notFoundTitle');

    // Navigate DOC-9 (refused) → DOC-3 without unmounting the page.
    view.rerender(workspaceTree(queryClient, '/knowledge/DOC-3'));

    await waitFor(() => expect(queryClient.getQueryData(['knowledge', 'DOC-9'])).toBeUndefined());
    expect(queryClient.getQueryData(['knowledge-versions', 'DOC-9'])).toBeUndefined();
    expect(queryClient.getQueryData(['knowledge-activities', 'DOC-9'])).toBeUndefined();

    expect(queryClient.getQueryData(['knowledge-versions', 'DOC-3'])).toBeDefined();
    expect(queryClient.getQueryData(['knowledge-activities', 'DOC-3'])).toBeDefined();
  });

  it('offers a retry on a network or server failure', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === DOC_URL) throw httpError(500);
      return { data: [] } as any;
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });

    renderWorkspace(queryClient);

    await screen.findByText('workspace.errors.loadFailedTitle');
    const callsBeforeRetry = vi.mocked(api.get).mock.calls.filter(([url]) => url === DOC_URL).length;
    fireEvent.click(screen.getByText('common:buttons.retry'));
    await waitFor(() => {
      const calls = vi.mocked(api.get).mock.calls.filter(([url]) => url === DOC_URL).length;
      expect(calls).toBeGreaterThan(callsBeforeRetry);
    });
  });

  it('shows not found for an address that is not a document, and does not retry', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/knowledge/documents') throw httpError(400);
      return { data: [] } as any;
    });
    window.localStorage.setItem('kanap.knowledge.drawerOpen', 'true');
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });

    render(workspaceTree(queryClient, '/knowledge/documents'));

    await screen.findByText('workspace.errors.notFoundTitle');
    expect(screen.queryByText('workspace.errors.loadFailedTitle')).not.toBeInTheDocument();
    expect(screen.queryByText('common:buttons.retry')).not.toBeInTheDocument();
    expect(screen.getByText('workspace.errors.backToLibrary')).toBeInTheDocument();

    const urls = () => vi.mocked(api.get).mock.calls.map(([url]) => url);
    await waitFor(() => {
      expect(urls().filter((url) => url === '/knowledge/documents')).toHaveLength(1);
    });
    expect(urls()).not.toContain('/knowledge/documents/versions');
    expect(urls()).not.toContain('/knowledge/documents/activities');
  });
});

describe('KnowledgeWorkspacePage — relation options', () => {
  it('loads none of the relation options when a document opens', async () => {
    vi.clearAllMocks();
    window.localStorage.setItem('kanap.knowledge.drawerOpen', 'true');
    vi.mocked(api.get).mockImplementation(async (url: string) => (url === DOC_URL
      ? { data: { id: 'doc-9', item_number: 9, title: 'Runbook', content_markdown: 'Body', revision: 1, can_write: true, edit_lock: null } }
      : { data: [] }) as any);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    renderWorkspace(queryClient);
    const urls = () => vi.mocked(api.get).mock.calls.map(([url]) => String(url));
    await waitFor(() => expect(urls()).toContain('/knowledge/contributor-options'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(urls().filter((url) => url.startsWith('/knowledge/relation-options/'))).toEqual([]);
  });
});

describe('KnowledgeWorkspacePage — edit lock', () => {
  const LOCKS_URL = '/knowledge/DOC-9/locks';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === DOC_URL) {
        return {
          data: {
            id: 'doc-9',
            item_number: 9,
            title: 'Runbook',
            content_markdown: 'Body',
            revision: 1,
            can_write: true,
            edit_lock: null,
          },
        } as any;
      }
      return { data: [] } as any;
    });
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url === LOCKS_URL) return { data: { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } } as any;
      return { data: {} } as any;
    });
    vi.mocked(api.delete).mockResolvedValue({ data: {} } as any);
  });

  it('releases the lock once when leaving edit mode with Done', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    const view = renderWorkspace(queryClient);
    const releaseCalls = () => vi.mocked(api.delete).mock.calls.filter(([url]) => url === LOCKS_URL);

    fireEvent.click(await screen.findByText('workspace.actions.edit'));
    fireEvent.click(await screen.findByText('workspace.actions.done'));

    await screen.findByText('workspace.actions.edit');
    await waitFor(() => expect(releaseCalls()).toHaveLength(1));
    expect(releaseCalls()[0][1]).toEqual({ headers: { 'X-Lock-Token': 'tok-1' } });

    // Leaving the page afterwards has no lock left to release.
    view.unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(releaseCalls()).toHaveLength(1);
  });

  it('releases the lock on pagehide so a reload does not keep it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('access-1', Date.now() + 60_000);
    try {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
      const view = renderWorkspace(queryClient);

      fireEvent.click(await screen.findByText('workspace.actions.edit'));
      await screen.findByText('workspace.actions.done');
      expect(api.delete).not.toHaveBeenCalled();

      await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(releaseLockKeepaliveUrl(LOCKS_URL));
      expect(init).toMatchObject({
        method: 'DELETE',
        keepalive: true,
        credentials: 'include',
        headers: {
          'X-Lock-Token': 'tok-1',
          Authorization: 'Bearer access-1',
        },
      });
      // The page is no longer editing, and the spent token is not released again.
      await screen.findByText('workspace.actions.edit');
      expect(api.delete).not.toHaveBeenCalled();

      window.dispatchEvent(new Event('pagehide'));
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // The same user comes back and takes a fresh lock. Leaving then releases that one.
      fireEvent.click(screen.getByText('workspace.actions.edit'));
      await screen.findByText('workspace.actions.done');
      expect(vi.mocked(api.post).mock.calls.filter(([url]) => url === LOCKS_URL)).toHaveLength(2);
      view.unmount();
      await waitFor(() => expect(vi.mocked(api.delete).mock.calls.filter(([url]) => url === LOCKS_URL)).toHaveLength(1));
    } finally {
      setAccessToken(null);
      vi.unstubAllGlobals();
    }
  });

  it('does not release on pagehide when the document is not being edited', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
      renderWorkspace(queryClient);
      await screen.findByText('workspace.actions.edit');

      window.dispatchEvent(new Event('pagehide'));

      expect(fetchMock).not.toHaveBeenCalled();
      expect(api.delete).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends the keepalive release on pagehide when the axios release is still in flight', async () => {
    vi.mocked(api.delete).mockReturnValue(new Promise(() => {}) as any);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
      renderWorkspace(queryClient);

      fireEvent.click(await screen.findByText('workspace.actions.edit'));
      fireEvent.click(await screen.findByText('workspace.actions.done'));
      await waitFor(() => expect(api.delete).toHaveBeenCalledWith(
        LOCKS_URL,
        { headers: { 'X-Lock-Token': 'tok-1' } },
      ));

      await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        method: 'DELETE',
        keepalive: true,
        headers: { 'X-Lock-Token': 'tok-1' },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('KnowledgeWorkspacePage — autosave', () => {
  const documentRow = (title: string, revision: number) => ({
    id: 'doc-9',
    item_number: 9,
    title,
    content_markdown: 'Body',
    revision,
    can_write: true,
    edit_lock: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url: string) => (
      url === DOC_URL ? { data: documentRow('Runbook', 1) } as any : { data: [] } as any
    ));
    vi.mocked(api.post).mockImplementation(async (url: string) => (
      url === '/knowledge/DOC-9/locks'
        ? { data: { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } } as any
        : { data: {} } as any
    ));
    vi.mocked(api.delete).mockResolvedValue({ data: {} } as any);
    vi.mocked(api.patch).mockImplementation(async (_url: string, body: any) => ({ data: documentRow(body.title, 2) }) as any);
  });

  it('waits for a new modification after a document refused as too complex', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
      renderWorkspace(queryClient);
      fireEvent.click(await screen.findByText('workspace.actions.edit'));
      await screen.findByText('workspace.actions.done');
      const saves = () => vi.mocked(api.patch).mock.calls.filter(([url]) => url === DOC_URL);
      vi.mocked(api.patch).mockRejectedValueOnce(Object.assign(new Error('Request failed'), {
        response: { status: 400, data: { code: 'MARKDOWN_TOO_COMPLEX', message: 'content_markdown is too complex.' } },
      }));

      await commitTitle('Runbook, refused');
      for (let second = 0; second < 10; second += 1) {
        // eslint-disable-next-line no-await-in-loop
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
      }
      // Sent once: the same document is not sent again on every autosave delay.
      expect(saves()).toHaveLength(1);

      await commitTitle('Runbook, changed');
      for (let second = 0; second < 3; second += 1) {
        // eslint-disable-next-line no-await-in-loop
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
      }
      expect(saves()).toHaveLength(2);
      expect(saves()[1][1]).toMatchObject({ title: 'Runbook, changed', save_mode: 'autosave' });
    } finally {
      vi.useRealTimers();
    }
  });
  it('says the document changed elsewhere when an autosave meets a newer revision, and keeps what was typed', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    renderWorkspace(queryClient);
    fireEvent.click(await screen.findByText('workspace.actions.edit'));
    await screen.findByText('workspace.actions.done');
    vi.mocked(api.patch).mockRejectedValue(Object.assign(new Error('Request failed'), {
      response: { status: 409, data: { code: 'document_revision_conflict', message: 'Document revision conflict' } },
    }));

    const readsBefore = vi.mocked(api.get).mock.calls.filter(([url]) => url === DOC_URL).length;
    await commitTitle('Runbook, typed during an import');

    expect(await screen.findByText('errors:document_revision_conflict', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByText('Document revision conflict')).not.toBeInTheDocument();
    expect(vi.mocked(api.patch).mock.calls.filter(([url]) => url === DOC_URL)).toHaveLength(1);
    // The page stays in edit mode, its document not read again: what was typed is kept.
    expect(screen.getByText('workspace.actions.done')).toBeInTheDocument();
    expect(vi.mocked(api.get).mock.calls.filter(([url]) => url === DOC_URL).length).toBe(readsBefore);
  });
});

describe('KnowledgeWorkspacePage — title', () => {
  const documentRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'doc-9',
    item_number: 9,
    title: 'Runbook',
    content_markdown: 'Body',
    revision: 1,
    can_write: true,
    edit_lock: null,
    ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.post).mockImplementation(async (url: string) => (
      url === '/knowledge/DOC-9/locks'
        ? { data: { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } } as any
        : { data: {} } as any
    ));
    vi.mocked(api.delete).mockResolvedValue({ data: {} } as any);
    vi.mocked(api.patch).mockImplementation(async (_url: string, body: any) => ({ data: documentRow({ title: body.title, revision: 2 }) }) as any);
  });

  it('saves a committed title with the lock, in edit mode', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => (
      url === DOC_URL ? { data: documentRow() } as any : { data: [] } as any
    ));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    renderWorkspace(queryClient);
    // Not editing: the title is shown, not offered for edit.
    expect(await screen.findByText('Runbook')).toBeTruthy();
    expect(screen.queryByRole('button', { name: EDIT_TITLE })).toBeNull();

    fireEvent.click(await screen.findByText('workspace.actions.edit'));
    await commitTitle('Runbook v2');
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      DOC_URL,
      expect.objectContaining({ title: 'Runbook v2', revision: 1, save_mode: 'autosave' }),
      { headers: { 'X-Lock-Token': 'tok-1' } },
    ), { timeout: 4000 });
  });

  it('shows the title read-only without the right to write the document', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => (
      url === DOC_URL ? { data: documentRow({ can_write: false }) } as any : { data: [] } as any
    ));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    renderWorkspace(queryClient);
    expect(await screen.findByText('Runbook')).toBeTruthy();
    expect(screen.queryByText('workspace.actions.edit')).toBeNull();
    expect(screen.queryByRole('button', { name: EDIT_TITLE })).toBeNull();
    expect(screen.queryByRole('textbox', { name: TITLE_FIELD })).toBeNull();
  });
});

describe('KnowledgeWorkspacePage — library and folder names', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === DOC_URL) {
        return {
          data: {
            id: 'doc-9',
            item_number: 9,
            title: 'Purpose',
            content_markdown: 'Body',
            revision: 1,
            can_write: true,
            edit_lock: null,
            library_id: 'lib-managed',
            library_slug: 'managed-docs',
            library_name: 'Managed Docs',
            folder_id: 'folder-requests',
            folder_name: 'Requests',
            folder_system_key: 'integrated_requests',
          },
        } as any;
      }
      return { data: [] } as any;
    });
  });

  it('names the shipped library in the reader language in the breadcrumb', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    renderWorkspace(queryClient);
    // The test `t` returns the key: the breadcrumb goes through the translation, not the stored name.
    expect(await screen.findByText('knowledge:systemNames.libraries.managedDocs')).toBeInTheDocument();
    expect(screen.queryByText('Managed Docs')).not.toBeInTheDocument();
  });
});

describe('KnowledgeWorkspacePage — linked records the person cannot read', () => {
  // The API leaves out the families whose module the person does not read: here only tasks.
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === DOC_URL) {
        return {
          data: {
            id: 'doc-9',
            item_number: 9,
            title: 'Runbook',
            content_markdown: 'Body',
            revision: 1,
            can_write: true,
            edit_lock: null,
            relations: { tasks: [{ id: 'task-1', name: 'T-1 - Visible task' }] },
          },
        } as any;
      }
      return { data: [] } as any;
    });
    vi.mocked(api.post).mockImplementation(async (url: string) => (
      url === '/knowledge/DOC-9/locks'
        ? { data: { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } } as any
        : { data: {} } as any
    ));
    vi.mocked(api.delete).mockResolvedValue({ data: {} } as any);
  });

  it('shows only the families the document came with, and writes no other', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    renderWorkspace(queryClient);
    fireEvent.click(await screen.findByRole('tab', { name: 'portfolio:labels.relations' }));
    expect(await screen.findByText('Visible task')).toBeInTheDocument();
    fireEvent.click(screen.getByText('workspace.actions.edit'));
    const tasks = await screen.findByRole('combobox', { name: 'sidebar.relations.labels.tasks' });
    for (const family of ['applications', 'assets', 'projects', 'requests', 'incidents']) {
      expect(screen.queryByText(`sidebar.relations.labels.${family}`)).not.toBeInTheDocument();
    }

    fireEvent.mouseDown(tasks);
    fireEvent.click(await screen.findByRole('option', { name: /Visible task/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/knowledge/DOC-9/relations/tasks/bulk-replace', { task_ids: [] }));
    expect(vi.mocked(api.post).mock.calls.filter(([url]) => String(url).includes('/relations/'))).toHaveLength(1);
  });
});
