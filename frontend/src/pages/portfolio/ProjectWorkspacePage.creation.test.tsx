import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import NavigationTracker, { resetNavigationTracker } from '../../components/navigation/NavigationTracker';
import { resetCreationStore } from '../../components/workspace/creation/creationStore';
import api from '../../api';
import ProjectWorkspacePage from './ProjectWorkspacePage';
import { TITLE_FIELD } from '../../test/titleField';
import { typeOverTitleWhileWritten } from '../../test/titleTypedOver';

// Creation at the title (lot 1b): the name committed in the header creates a fast-track project
// with the classification defaults, the page moves to it with every tab open, and "Cancel
// creation" deletes it while the person stays. The name lives in the header only.

const translation = {
  t: (key: string, opts?: unknown) => {
    const values = opts && typeof opts === 'object' ? opts as Record<string, unknown> : null;
    const args = values ? Object.entries(values).filter(([k]) => k !== 'defaultValue').map(([k, v]) => `${k}=${v}`).join(',') : '';
    return args ? `${key}(${args})` : key;
  },
  i18n: { language: 'en', resolvedLanguage: 'en' },
};
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (_resource: string, level: string) => level !== 'admin', profile: { id: 'user-1', first_name: 'Ada', last_name: 'Lovelace' } }),
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../hooks/useProjectNav', () => ({
  useProjectNav: () => ({ total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));
vi.mock('../../hooks/useClassificationDefaults', () => ({
  useClassificationDefaults: () => ({ data: { source_id: 'src-1', category_id: 'cat-1', stream_id: 'str-1', company_id: 'co-1' }, isLoading: false }),
}));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('./workspace/portfolioRelations', () => ({
  portfolioLinksKey: (entity: string, id: string) => ['portfolio-links', entity, id],
  usePortfolioRelationsBadge: () => 0,
}));
vi.mock('../../components/IntegratedDocumentEditor', () => ({
  default: (props: { disabled?: boolean }) => (
    <textarea data-testid="purpose-editor" aria-label="purpose editor" data-disabled={String(!!props.disabled)} disabled={props.disabled} />
  ),
}));
vi.mock('./workspace/project/ProjectActivityTab', () => ({ default: () => <div data-testid="project-activity" /> }));
vi.mock('../../utils/workspaceTabCounts', () => ({ fetchProjectTasksCount: async () => 0 }));
vi.mock('../../components/workspace/SendLinkButton', () => ({ default: () => null }));
vi.mock('../../components/workspace/MetadataUserPicker', () => ({
  default: (props: { label: string; displayName: string | null }) => <span>{`${props.label}: ${props.displayName ?? ''}`}</span>,
  formatMetadataUserName: (user: { first_name?: string; last_name?: string } | null) => (user ? `${user.first_name} ${user.last_name}` : null),
}));
vi.mock('../../components/fields/UserSelect', () => ({ default: () => null }));
vi.mock('../../components/fields/CompanySelect', () => ({ default: (props: { value: string | null }) => <span>{`company:${props.value}`}</span> }));
vi.mock('../../components/fields/DepartmentSelect', () => ({ default: () => null }));
vi.mock('../../components/fields/TeamMemberMultiSelect', () => ({ default: () => null }));
vi.mock('../../components/history/RecordHistoryTab', () => ({ default: () => null }));

const mocked = vi.mocked(api);
const TITLE = 'common:buttons.editTitle';
const CLASSIFICATION = {
  sources: [{ id: 'src-1', name: 'Business', is_active: true }],
  categories: [{ id: 'cat-1', name: 'Growth', is_active: true }],
  streams: [{ id: 'str-1', name: 'Digital', category_id: 'cat-1', is_active: true }],
};
const created = { id: 'prj-new', item_number: 9, name: 'Data platform', status: 'waiting_list', origin: 'fast_track', creation_token: 'token-1' };
const detail = { ...created, creation_token: undefined, activities: [], source_id: 'src-1', category_id: 'cat-1', stream_id: 'str-1', company_id: 'co-1', can_contribute: true };

function Location() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function StartPage() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/portfolio/projects/new/summary')}>new project</button>;
}

function renderPage(
  entries: string[],
  options: { changes?: { fields: number; children: Record<string, number> }; classification?: Promise<unknown>; staleTime?: number } = {},
) {
  const changes = options.changes ?? { fields: 0, children: {} };
  mocked.get.mockImplementation(async (url: string) => {
    if (url === '/portfolio/classification/all') return { data: await (options.classification ?? Promise.resolve(CLASSIFICATION)) } as never;
    if (url === '/portfolio/projects/PRJ-9' || url === '/portfolio/projects/prj-new') return { data: detail } as never;
    if (url === '/portfolio/projects/prj-new/creation') return { data: { changes } } as never;
    return { data: {} } as never;
  });
  mocked.post.mockImplementation(async (url: string) => (url === '/portfolio/projects' ? { data: created } : { data: {} }) as never);
  mocked.delete.mockResolvedValue({ data: undefined } as never);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: options.staleTime ?? 0 } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={entries}>
            <NavigationTracker />
            <Location />
            <Routes>
              <Route path="/start" element={<StartPage />} />
              <Route path="/portfolio/projects" element={<div data-testid="project-list" />} />
              <Route path="/portfolio/projects/:id/:tab" element={<ProjectWorkspacePage />} />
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

async function commitTitle() {
  const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
  fireEvent.change(input, { target: { value: 'Data platform' } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

async function createDataPlatform() {
  await commitTitle();
  await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-9/summary'));
}

describe('Project creation at the title', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    resetCreationStore();
    resetNavigationTracker();
  });

  it('opens with the title to type and the project to come dimmed, without its name field', async () => {
    renderPage(['/portfolio/projects/new/summary']);
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('placeholder', 'portfolio:workspace.project.title.new');
    // Create and Cancel in place of the close button.
    expect(screen.getByRole('button', { name: 'common:buttons.create' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'common:buttons.cancel' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'common:buttons.close' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'portfolio:labels.timeline' })).toBeDisabled();

    // The metadata, the summary and the properties panel of an empty project.
    const previews = screen.getAllByTestId('creation-preview');
    expect(previews).toHaveLength(3);
    expect(previews.some((preview) => within(preview).queryByTestId('purpose-editor'))).toBe(true);
    const panel = previews.find((preview) => within(preview).queryByText('workspace.project.fields.source'));
    expect(panel).toBeTruthy();
    // The panel shows the defaults the project will take.
    await waitFor(() => expect(panel).toHaveTextContent('company:co-1'));
    expect(screen.queryByText('workspace.project.fields.projectName')).toBeNull();
    for (const preview of previews) {
      expect(preview).toHaveAttribute('inert');
      expect(preview).toHaveAttribute('aria-hidden', 'true');
      expect(within(preview).queryAllByRole('textbox')).toHaveLength(0);
      expect(within(preview).queryAllByRole('combobox')).toHaveLength(0);
    }
    // Nothing read or written for a project that does not exist yet.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const urls = mocked.get.mock.calls.map(([url]) => String(url));
    expect(urls.filter((url) => /undefined|null|\/\/|\/portfolio\/projects\/new\b/.test(url))).toEqual([]);
    expect(mocked.post).not.toHaveBeenCalled();
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('reads the created project in full, so its purpose opens for typing right away', async () => {
    // The app keeps a read fresh for 30 s (lib/queryClient): the header the creation shows at once
    // must not stand for the project, whose read says whether this person may write its purpose.
    renderPage(['/portfolio/projects/new/summary'], { staleTime: 30_000 });
    await createDataPlatform();
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/portfolio/projects/PRJ-9', expect.anything()));
    await waitFor(() => expect(screen.getByTestId('purpose-editor')).toHaveAttribute('data-disabled', 'false'));
  });

  it('puts the cursor in the purpose of the project its title created', async () => {
    renderPage(['/portfolio/projects/new/summary']);
    await createDataPlatform();
    await waitFor(() => expect(screen.getByLabelText('purpose editor')).toHaveFocus());
  });

  it('saves on the new project the title given while it was written', async () => {
    renderPage(['/portfolio/projects/new/summary']);
    await typeOverTitleWhileWritten(mocked.post, commitTitle, 'Another name');
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-9/summary'));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/portfolio/projects/PRJ-9', expect.objectContaining({ name: 'Another name' })));
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('keeps showing that title when the project read on arrival answers late, with the one sent', async () => {
    renderPage(['/portfolio/projects/new/summary']);
    const read = mocked.get.getMockImplementation()!;
    let late: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => { late = resolve; });
    let saved = false;
    mocked.patch.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      saved = true;
      return { data: {} } as never;
    });
    mocked.get.mockImplementation(async (url: string) => {
      if (url !== '/portfolio/projects/PRJ-9') return read(url);
      if (saved) return { data: { ...detail, name: 'Another name' } } as never;
      await answered;
      return { data: detail } as never;
    });
    await typeOverTitleWhileWritten(mocked.post, commitTitle, 'Another name');
    await waitFor(() => expect(saved).toBe(true));
    await act(async () => { late(); await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(screen.getByRole('button', { name: TITLE })).toHaveTextContent('Another name');
  });

  it('asks for a title when it is emptied while the project is written, and keeps the one sent', async () => {
    renderPage(['/portfolio/projects/new/summary']);
    await typeOverTitleWhileWritten(mocked.post, commitTitle, '');
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-9/summary'));
    await screen.findByText('common:creation.titleRequired');
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('takes Ctrl+S as Create: the empty title is asked for, nothing created', async () => {
    renderPage(['/portfolio/projects/new/summary']);
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.keyDown(input, { key: 's', ctrlKey: true });
    expect(await screen.findByText('common:creation.titleRequired')).toBeTruthy();
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('creates a fast-track project with the classification defaults, then opens every tab', async () => {
    renderPage(['/portfolio/projects/new/summary']);
    await createDataPlatform();
    expect(mocked.post).toHaveBeenCalledTimes(1);
    expect(mocked.post).toHaveBeenCalledWith('/portfolio/projects', {
      name: 'Data platform', origin: 'fast_track', source_id: 'src-1', category_id: 'cat-1', stream_id: 'str-1', company_id: 'co-1',
    });
    expect(await screen.findByRole('button', { name: TITLE })).toHaveTextContent('Data platform');
    for (const tab of screen.getAllByRole('tab')) expect(tab).not.toBeDisabled();
    expect(screen.queryByTestId('creation-preview')).toBeNull();
    expect(screen.queryByText('workspace.project.fields.projectName')).toBeNull();
    expect(screen.getByRole('button', { name: 'common:buttons.cancel' })).toBeTruthy();
  });

  it('waits for the classification defaults before creating', async () => {
    let release: (value: unknown) => void = () => undefined;
    const classification = new Promise((resolve) => { release = resolve; });
    renderPage(['/portfolio/projects/new/summary'], { classification });
    await commitTitle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocked.post).not.toHaveBeenCalled();
    release(CLASSIFICATION);
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    expect(mocked.post.mock.calls[0][1]).toMatchObject({ name: 'Data platform', category_id: 'cat-1', stream_id: 'str-1' });
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-9/summary'));
  });

  it('cancels a creation with only its title at once, and goes back where it started', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new project' }));
    await createDataPlatform();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.cancel' }));
    await waitFor(() => expect(location()).toBe('/start'));
    expect(mocked.get).toHaveBeenCalledWith('/portfolio/projects/prj-new/creation', { params: { token: 'token-1' } });
    expect(mocked.delete).toHaveBeenCalledWith('/portfolio/projects/prj-new/creation', { data: { token: 'token-1' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before cancelling a creation that holds more than its title', async () => {
    renderPage(['/portfolio/projects/new/summary'], { changes: { fields: 0, children: { document: 1, time_entry: 2 } } });
    await createDataPlatform();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.cancel' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/common:creation\.confirmMessage/).textContent).toContain(
      'changes=common:creation.changes.documents(count=1), common:creation.changes.timeEntries(count=2)',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    // No previous address in this tab: the list.
    await waitFor(() => expect(location()).toBe('/portfolio/projects'));
    expect(mocked.delete).toHaveBeenCalledWith('/portfolio/projects/prj-new/creation', { data: { token: 'token-1' } });
  });

  it('leaves an empty new project on Escape, to the previous address', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new project' }));
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(location()).toBe('/start'));
    expect(mocked.post).not.toHaveBeenCalled();
  });
  it('shows the error under the empty title on Create and gives it the focus, nothing created', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new project' }));
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('common:creation.titleRequired')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('textbox', { name: TITLE_FIELD })).toHaveFocus());
    expect(input).toBeTruthy();
    expect(mocked.post).not.toHaveBeenCalled();
    expect(location()).not.toBe('/start');
  });

  it('keeps the record being created and closes it on Done, back where the creation started', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new project' }));
    await createDataPlatform();
    expect(screen.queryByRole('button', { name: 'common:buttons.close' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.done' }));
    await waitFor(() => expect(location()).toBe('/start'));
    expect(mocked.delete).not.toHaveBeenCalled();
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('creates the project on Create clicked just after the title, and keeps it open with Done', async () => {
    renderPage(['/start']);
    fireEvent.click(await screen.findByRole('button', { name: 'new project' }));
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(input, { target: { value: 'Data platform' } });
    // In a browser the press takes the focus from the title, which writes nothing; Create writes the name typed.
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-9/summary'));
    expect(await screen.findByRole('button', { name: 'common:buttons.done' })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(location()).toBe('/portfolio/projects/PRJ-9/summary');
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('waits on Escape while the committed title writes the project, then opens it', async () => {
    let answer: (value: unknown) => void = () => undefined;
    renderPage(['/start']);
    fireEvent.click(screen.getByRole('button', { name: 'new project' }));
    mocked.post.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }) as never);
    const input = await screen.findByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(input, { target: { value: 'Data platform' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    // The project is being written: Escape leaves nothing, as Cancel waits.
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(location()).toBe('/portfolio/projects/new/summary');
    answer({ data: created });
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-9/summary'));
    expect(screen.getByRole('button', { name: 'common:buttons.done' })).toBeTruthy();
  });
});
