import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import { resetCreationStore } from '../../components/workspace/creation/creationStore';
import { clearCreationFieldFocus } from '../../components/workspace/creation/creationFieldFocus';
import NavigationTracker, { resetNavigationTracker } from '../../components/navigation/NavigationTracker';
import api from '../../api';
import { isLeaveGuarded } from '../../hooks/leaveGuard';
import { PAGE_FIELD, pressInto } from '../../test/creationHold';
import InterfaceWorkspacePage from './InterfaceWorkspacePage';

const post = vi.fn();
const get = vi.fn();
const del = vi.fn();
const patch = vi.mocked(api).patch;
const auth = vi.hoisted(() => ({ admin: true, processes: true }));
vi.mock('../../api', () => ({
  default: {
    get: (...args: any[]) => get(...args),
    post: (...args: any[]) => post(...args),
    patch: vi.fn(),
    delete: (...args: any[]) => del(...args),
  },
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => (resource === 'business_processes' ? auth.processes : level !== 'admin' || auth.admin) }),
}));
// What prev/next is asked for, render after render.
const navCalls = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../../hooks/useModuleItemNav', () => ({
  useInterfaceItemNav: (params: Record<string, unknown>) => {
    navCalls.push(params);
    return { total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null };
  },
}));
const recent = vi.hoisted(() => ({ addToRecent: vi.fn() }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => recent }));
vi.mock('./components/interface-instances/InterfaceInstancesTab', () => ({
  default: ({ openInstanceId }: { openInstanceId?: string | null }) => <div data-testid="instances-tab" data-open={openInstanceId ?? ''} />,
}));
// The route change window, as the page opens it: the command it hands it, and its two ends.
vi.mock('./components/interface-changes-route/RouteChangeDialog', () => ({
  default: ({ command, onClose, onApplied }: { command: unknown; onClose: () => void; onApplied: () => void }) => (command ? (
    <div data-testid="route-change">
      <pre data-testid="route-command">{JSON.stringify(command)}</pre>
      <button type="button" onClick={onClose}>cancel route change</button>
      <button type="button" onClick={onApplied}>route changed</button>
    </div>
  ) : null),
}));
const routeFlow = vi.hoisted(() => ({ refusals: [] as unknown[], patch: {} as Record<string, unknown> }));
// The draft's fields: each button fills one, as the real pickers would.
vi.mock('./workspace/InterfaceFlowTab', () => ({
  default: ({ onPatch, missingFields, data }: {
    onPatch: (patch: Record<string, unknown>) => Promise<void>; missingFields?: ReadonlySet<string>;
    data?: { legs?: Array<Record<string, unknown>>; integration_route_type?: string } | null;
  }) => (
    <div data-testid="flow-tab">
      <div data-testid="route">{data?.integration_route_type}</div>
      <button type="button" onClick={() => { onPatch(routeFlow.patch).catch((error) => { routeFlow.refusals.push(error); }); }}>change route</button>
      <div data-creation-field="source"><input aria-label="source" data-missing={String(!!missingFields?.has('source'))} /></div>
      <div data-creation-field="target"><input aria-label="target" data-missing={String(!!missingFields?.has('target'))} /></div>
      <button type="button" onClick={() => void onPatch({ source_application_id: 'app-1' })}>pick source</button>
      <button type="button" onClick={() => void onPatch({ target_application_id: 'app-2' })}>pick target</button>
    </div>
  ),
}));
// The mapping tab keeps its rules in its own state: each mount is a new read of them.
const mappingTab = vi.hoisted(() => ({ mounts: 0 }));
vi.mock('./workspace/InterfaceMappingTab', async () => {
  const { useEffect } = await import('react');
  return { default: function MappingTab({ openRuleId, onDirtyChange }: { openRuleId?: string; onDirtyChange: (v: boolean) => void }) {
    useEffect(() => { mappingTab.mounts += 1; }, []);
    return <div data-testid="mapping-tab" data-open={openRuleId || ''}>
      <button onClick={() => onDirtyChange(true)}>draft a rule</button>
    </div>;
  } };
});
vi.mock('./workspace/InterfaceMetadataBar', () => ({ default: () => null }));
// The draft's editor of the specification and the interface's own are two editors.
vi.mock('./workspace/InterfaceOverviewTab', () => ({
  default: ({ isCreate }: { isCreate: boolean }) => (
    <div data-creation-description=""><textarea key={isCreate ? 'draft' : 'own'} aria-label="specification" /></div>
  ),
}));
vi.mock('./workspace/InterfacePropertyPanel', () => ({
  default: ({ onPatch, refusals }: { onPatch: (patch: Record<string, unknown>) => Promise<void>; refusals?: { interface_id?: string } }) => (
    <>
      <span data-testid="code-refusal">{refusals?.interface_id}</span>
      <button type="button" onClick={() => void onPatch({ interface_type: 'partner', data_category: 'orders' })}>pick type and category</button>
      <button type="button" onClick={() => void onPatch({ specification_markdown: 'One file a day' })}>type a specification</button>
      <button type="button" onClick={() => void onPatch({ owners: [{ user_id: 'user-1', owner_type: 'business' }] as never })}>pick owner</button>
    </>
  ),
}));
vi.mock('./workspace/InterfaceRelationsTab', () => ({ default: () => null }));
// The shell is covered elsewhere; this stub shows what the page hands it.
vi.mock('../portfolio/workspace/PortfolioDetailWorkspaceShell', () => ({
  default: (props: any) => (
    <div>
      <nav>{props.tabs.map((tab: any) => <span key={tab.key}>{tab.label}</span>)}</nav>
      <button type="button" onClick={() => props.onTabChange?.('flow')}>go to flow tab</button>
      <button type="button" onClick={() => props.onTabChange?.('overview')}>go to overview tab</button>
      <h1>{props.title || props.titleFallback}</h1>
      <input
        aria-label="title"
        data-required-message={props.titleRequiredMessage}
        defaultValue={props.title}
        onChange={(event) => props.onTitleDraftChange?.(event.target.value)}
        onBlur={(event) => props.onTitleSave?.(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Tab' || !props.titleOnTab) return;
          props.onTitleSave?.((event.target as HTMLInputElement).value);
          props.titleOnTab();
        }}
      />
      {props.titleError ? <div role="alert">{props.titleError}</div> : null}
      <div>{props.actions}</div>
      <div data-testid="workspace-notices">{props.notices}</div>
      {/* The save state the page hands the top bar, as this stub shows what the page gives it. */}
      <div data-testid="workspace-topbar-status">{props.saveStatus ?? ''}</div>
      <aside>{props.properties}</aside>
      <main>{props.children}</main>
    </div>
  ),
}));

const CASES = [
  { lang: 'en', texts: ['Overview', 'Flow', 'Instances', 'Data mapping', 'Relations', 'New interface'], create: 'Create', nameRequired: 'Name is required.' },
  { lang: 'fr', texts: ["Vue d'ensemble", 'Flux', 'Instances', 'Mappage des données', 'Relations', 'Nouvelle interface'], create: 'Créer', nameRequired: 'Le nom est requis.' },
  { lang: 'de', texts: ['Übersicht', 'Fluss', 'Instanzen', 'Datenzuordnung', 'Beziehungen', 'Neue Schnittstelle'], create: 'Erstellen', nameRequired: 'Name ist erforderlich.' },
  { lang: 'es', texts: ['Vista general', 'Flujo', 'Instancias', 'Mapeo de datos', 'Relaciones', 'Nueva interfaz'], create: 'Crear', nameRequired: 'El nombre es obligatorio.' },
];

function renderCreate() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/it/interfaces/new/overview']}>
            <Routes>
              <Route path="/it/interfaces/:id/:tab" element={<InterfaceWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

it('says an interface that does not exist is not there, without its empty page', async () => {
  await i18n.changeLanguage('fr');
  get.mockRejectedValueOnce({ response: { status: 404, data: { message: 'Interface not found' } } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/it/interfaces/INT-999/overview']}>
            <Routes>
              <Route path="/it/interfaces/:id/:tab" element={<InterfaceWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Cette fiche n'existe pas, ou vous ne pouvez pas la voir.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Retour à la liste' })).toHaveAttribute('href', '/it/interfaces');
  expect(screen.queryByText('Mappage des données')).toBeNull();
  cleanup();
  await i18n.changeLanguage('en');
});

describe('InterfaceWorkspacePage (create)', () => {
  beforeEach(() => {
    auth.admin = true;
    post.mockReset();
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it.each(CASES)('shows the tabs and the name check in $lang', async (c) => {
    await i18n.changeLanguage(c.lang);
    renderCreate();

    for (const text of c.texts) expect(screen.getByText(text)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: c.create }));
    expect(await screen.findByText(c.nameRequired)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('drops the name error while the header title is typed', async () => {
    await i18n.changeLanguage('en');
    renderCreate();

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Name is required.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('title'), { target: { value: 'Billing to ledger' } });
    expect(screen.queryByText('Name is required.')).toBeNull();

    fireEvent.change(screen.getByLabelText('title'), { target: { value: ' ' } });
    expect(screen.queryByText('Name is required.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Name is required.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});

function GoTo({ path }: { path: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(path)}>go elsewhere</button>;
}

function renderNew(path = '/it/interfaces/new/flow', extra: ReactNode = null) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[{ pathname: path, state: { returnTo: '/start' } }]}>
            <Where />
            {extra}
            <Routes>
              <Route path="/start" element={<div />} />
              <Route path="/it/interfaces" element={<div />} />
              <Route path="/it/interfaces/:id/:tab" element={<InterfaceWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const CREATED = { id: 'int-9', interface_reference: 'INT-9', creation_token: 'tok-9' };

/** Fills the draft: the title, then the two applications, all it requires. */
async function fillDraft(options: { target?: boolean } = {}) {
  const title = await screen.findByLabelText('title');
  fireEvent.change(title, { target: { value: 'Orders sync' } });
  fireEvent.blur(title);
  fireEvent.click(screen.getByRole('button', { name: 'pick source' }));
  if (options.target !== false) fireEvent.click(screen.getByRole('button', { name: 'pick target' }));
}

describe('InterfaceWorkspacePage (draft)', () => {
  beforeEach(async () => {
    auth.admin = true;
    await i18n.changeLanguage('en');
    post.mockReset();
    get.mockReset();
    del.mockReset();
    resetCreationStore();
    post.mockImplementation(async (url: string) => (url === '/interfaces' ? { data: CREATED } : { data: {} }));
    get.mockImplementation(async (url: string) => {
      if (url === '/interfaces/INT-9' || url === '/interfaces/int-9') {
        return { data: { ...INTERFACE, id: 'int-9', interface_reference: 'INT-9', data_category: 'orders' } };
      }
      if (url === '/interfaces/int-9/creation') return { data: { changes: { fields: 0, children: {} } } };
      return { data: { items: [] } };
    });
    del.mockResolvedValue({ data: undefined });
  });

  afterEach(async () => {
    cleanup();
    // A record written here opens on no record page: the cursor it awaits is dropped.
    clearCreationFieldFocus();
    await i18n.changeLanguage('en');
  });

  it('keeps an open interface in the recent records by its id, with its reference', async () => {
    recent.addToRecent.mockClear();
    renderNew('/it/interfaces/INT-9/overview');
    await waitFor(() => expect(recent.addToRecent).toHaveBeenCalledWith('interface', 'int-9', INTERFACE.name, 'INT-9'));
  });

  it('opens a new interface on Flow', async () => {
    renderNew('/it/interfaces/new/environments');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/new/flow'));
    expect(screen.getByTestId('flow-tab')).toBeInTheDocument();
  });

  it('marks what the draft lacks on Create, focuses the first field and writes nothing', async () => {
    renderNew();
    const title = await screen.findByLabelText('title');
    fireEvent.change(title, { target: { value: 'Orders sync' } });
    fireEvent.blur(title);
    fireEvent.click(screen.getByRole('button', { name: 'pick source' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.getByLabelText('target')).toHaveFocus());
    expect(screen.getByLabelText('target')).toHaveAttribute('data-missing', 'true');
    expect(screen.getByLabelText('source')).toHaveAttribute('data-missing', 'false');
    // No banner.
    expect(screen.getByTestId('workspace-notices').textContent).toBe('');
    expect(post).not.toHaveBeenCalled();
  });

  it('creates the interface once its required fields are filled, and opens it with Done and Cancel', async () => {
    renderNew();
    await fillDraft();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-9/flow'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/interfaces', expect.objectContaining({
      name: 'Orders sync',
      source_application_id: 'app-1',
      target_application_id: 'app-2',
      interface_type: null,
      data_category: null,
    }));
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    // A name emptied while the interface was written is still asked for.
    expect(screen.getByLabelText('title')).toHaveAttribute('data-required-message', 'Name is required.');

    // Done ends the creation: back where it started, the interface kept.
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/start'));
    expect(del).not.toHaveBeenCalled();
  });

  it('saves on the new interface what was typed while it was being written', async () => {
    let answer: (value: unknown) => void = () => undefined;
    post.mockImplementation((url: string) => {
      if (url === '/interfaces') return new Promise((resolve) => { answer = resolve; });
      return Promise.resolve({ data: url.endsWith('/locks') ? { lock_token: 'lock-1' } : {} });
    });
    renderNew();
    await fillDraft();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    // The answer is slow: a type and a category are chosen, and a text is typed, meanwhile.
    fireEvent.click(screen.getByRole('button', { name: 'pick type and category' }));
    fireEvent.click(screen.getByRole('button', { name: 'type a specification' }));
    // The specification is on Overview: the interface opens on the tab the person is on.
    fireEvent.click(screen.getByRole('button', { name: 'go to overview tab' }));
    pressInto(screen.getByLabelText('specification', { selector: PAGE_FIELD }));
    await act(async () => { answer({ data: CREATED }); });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-9/overview'));
    // The cursor waits for the interface's own editor: the next keys are kept for it.
    expect(document.activeElement).toHaveAttribute('data-creation-hold');
    expect(patch).toHaveBeenCalledWith('/interfaces/int-9', { interface_type: 'partner', data_category: 'orders' });
    expect(patch).toHaveBeenCalledWith(
      '/interfaces/int-9/integrated-documents/specification',
      expect.objectContaining({ content_markdown: 'One file a day' }),
      { headers: { 'X-Lock-Token': 'lock-1' } },
    );
    expect(del).toHaveBeenCalledWith('/interfaces/int-9/integrated-documents/specification/locks', { headers: { 'X-Lock-Token': 'lock-1' } });
    expect(post.mock.calls.filter(([url]) => url === '/interfaces')).toHaveLength(1);
  });

  it('opens the interface it wrote when its owners are refused, and says so', async () => {
    post.mockImplementation(async (url: string) => {
      if (url === '/interfaces') return { data: CREATED };
      throw { response: { status: 400, data: { message: 'Owner refused' } } };
    });
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: 'pick owner' }));
    await fillDraft();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-9/flow'));
    expect(screen.getByTestId('workspace-notices')).toHaveTextContent('Owner refused');
    // Create is Done now: no second interface.
    expect(screen.queryByRole('button', { name: 'Create' })).toBeNull();
    expect(post.mock.calls.filter(([url]) => url === '/interfaces')).toHaveLength(1);
  });

  it('keeps the specification typed meanwhile when another field is refused', async () => {
    patch.mockReset();
    patch.mockImplementation(async (url: string) => {
      if (url === '/interfaces/int-9') throw { response: { status: 400, data: { message: 'Category refused' } } };
      return { data: {} } as never;
    });
    let answer: (value: unknown) => void = () => undefined;
    post.mockImplementation((url: string) => {
      if (url === '/interfaces') return new Promise((resolve) => { answer = resolve; });
      return Promise.resolve({ data: url.endsWith('/locks') ? { lock_token: 'lock-1' } : {} });
    });
    renderNew();
    await fillDraft();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'pick type and category' }));
    fireEvent.click(screen.getByRole('button', { name: 'type a specification' }));
    await act(async () => { answer({ data: CREATED }); });
    await waitFor(() => expect(screen.getByTestId('workspace-notices')).toHaveTextContent('Category refused'));
    expect(patch).toHaveBeenCalledWith(
      '/interfaces/int-9/integrated-documents/specification',
      expect.objectContaining({ content_markdown: 'One file a day' }),
      { headers: { 'X-Lock-Token': 'lock-1' } },
    );
    patch.mockReset();
  });

  it('saves the category given with a type the interface refuses', async () => {
    patch.mockReset();
    patch.mockImplementation(async (url: string, body?: unknown) => {
      if (url === '/interfaces/int-9' && 'interface_type' in (body as object)) throw { response: { status: 400, data: { message: 'Type refused' } } };
      return { data: {} } as never;
    });
    let answer: (value: unknown) => void = () => undefined;
    post.mockImplementation((url: string) => (url === '/interfaces' ? new Promise((resolve) => { answer = resolve; }) : Promise.resolve({ data: {} })));
    renderNew();
    await fillDraft();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'pick type and category' }));
    await act(async () => { answer({ data: CREATED }); });
    await waitFor(() => expect(screen.getByTestId('workspace-notices')).toHaveTextContent('Type refused'));
    expect(patch).toHaveBeenCalledWith('/interfaces/int-9', { data_category: 'orders' });
    patch.mockReset();
  });

  it('says under the code of the draft that another interface has it, and writes nothing', async () => {
    post.mockImplementation(async (url: string) => {
      if (url === '/interfaces') throw { response: { status: 409, data: { code: 'duplicate', message: 'This record already exists.' } } };
      return { data: {} };
    });
    renderNew();
    await fillDraft();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('code-refusal')).toHaveTextContent('Another interface already has this code.'));
    expect(screen.getByTestId('workspace-notices')).not.toHaveTextContent('already exists');
  });

  it('leaves the draft it is writing alone when the person opens another interface', async () => {
    patch.mockReset();
    let answer: (value: unknown) => void = () => undefined;
    const answerPost = post.getMockImplementation()!;
    post.mockImplementation((url: string) => (url === '/interfaces' ? new Promise((resolve) => { answer = resolve; }) : answerPost(url)));
    const answerGet = get.getMockImplementation()!;
    get.mockImplementation(async (url: string) => (url === '/interfaces/INT-5'
      ? { data: { ...INTERFACE, id: 'int-5', interface_reference: 'INT-5', name: 'Payroll' } }
      : answerGet(url)));
    renderNew('/it/interfaces/new/flow', <GoTo path="/it/interfaces/INT-5/overview" />);
    await fillDraft({ target: false });
    expect(isLeaveGuarded()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'pick target' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    // The interface is being written, and is kept: leaving asks nothing about a draft.
    expect(isLeaveGuarded()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'go elsewhere' }));
    expect(await screen.findByRole('heading', { name: 'Payroll' })).toBeInTheDocument();
    await act(async () => { answer({ data: CREATED }); });
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 50); }); });
    // The interface written holds what was sent, and the page still shows the other one.
    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Payroll' })).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-5/overview');
  });

  it('creates a complete interface on Create and stays on it with Done, which goes back where the creation started', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: 'pick source' }));
    fireEvent.click(screen.getByRole('button', { name: 'pick target' }));
    const title = screen.getByLabelText('title');
    fireEvent.change(title, { target: { value: 'Orders sync' } });
    // In a browser the click's mousedown blurs the title first, which puts the name in the draft.
    fireEvent.blur(title);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-9/flow'));
    const done = await screen.findByRole('button', { name: 'Done' });
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(done);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/start'));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('deletes the interface on Cancel once created, and goes back where the creation started', async () => {
    renderNew();
    await fillDraft();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-9/flow'));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/start'));
    expect(del).toHaveBeenCalledWith('/interfaces/int-9/creation', { data: { token: 'tok-9' } });
  });

  /** A new interface opened from the list on Overview, its draft then completed on Flow. */
  async function createAcrossTabs() {
    resetNavigationTracker();
    function Back() {
      const navigate = useNavigate();
      return <button type="button" onClick={() => navigate(-1)}>browser back</button>;
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={['/it/interfaces', '/it/interfaces/new/overview']} initialIndex={1}>
              <NavigationTracker />
              <Where />
              <Back />
              <Routes>
                <Route path="/it/interfaces" element={<div />} />
                <Route path="/it/interfaces/:id/:tab" element={<InterfaceWorkspacePage />} />
              </Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const title = await screen.findByLabelText('title');
    fireEvent.change(title, { target: { value: 'Orders sync' } });
    fireEvent.blur(title);
    fireEvent.click(screen.getByRole('button', { name: 'go to flow tab' }));
    fireEvent.click(await screen.findByRole('button', { name: 'pick source' }));
    fireEvent.click(screen.getByRole('button', { name: 'pick target' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-9/flow'), { timeout: 2000 });
    expect(post).toHaveBeenCalledTimes(1);
  }

  it('goes back to the list on Done, after the new page moved from one tab to another', async () => {
    await createAcrossTabs();
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/it/interfaces'), { timeout: 2000 });
    resetNavigationTracker();
  });

  it('keeps the draft one place in the history: the way back from the created interface is the list', async () => {
    await createAcrossTabs();
    fireEvent.click(screen.getByRole('button', { name: 'browser back' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/it/interfaces'), { timeout: 2000 });
    expect(post).toHaveBeenCalledTimes(1);
    resetNavigationTracker();
  });

  // The shell then moves the focus to the source (PortfolioDetailWorkspaceShell.test.tsx).
  it('opens Flow on Tab from the title, where the applications to give first sit', async () => {
    renderNew('/it/interfaces/new/overview');
    const title = await screen.findByLabelText('title');
    fireEvent.change(title, { target: { value: 'Orders sync' } });
    fireEvent.keyDown(title, { key: 'Tab' });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/new/flow'));
    expect(screen.getByTestId('flow-tab')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('creates the interface with the type and the category given on the draft', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: 'pick type and category' }));
    await fillDraft();
    await waitFor(() => expect(post).toHaveBeenCalledWith('/interfaces', expect.objectContaining({ interface_type: 'partner', data_category: 'orders' })));
  });

  it('creates nothing while a required field is missing', async () => {
    renderNew();
    await fillDraft({ target: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/new/flow');
  });

  it('asks before Cancel drops a draft that holds something, and leaves an empty one at once', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: 'pick source' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/start'));
    expect(post).not.toHaveBeenCalled();

    cleanup();
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/start'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

const INTERFACE = {
  id: 'int-1',
  interface_reference: 'INT-1',
  interface_id: null,
  name: 'Orders sync',
  lifecycle: 'active',
  criticality: null,
  classification_incomplete: false,
  source_application_id: 'app-1',
  target_application_id: 'app-2',
  source_application_name: 'Ledger',
  target_application_name: 'Billing',
  integration_route_type: 'direct',
  data_class: null,
  contains_pii: false,
  middleware_application_ids: [],
  legs: [],
  dependencies: [],
  links: [],
  attachments: [],
};

const BINDINGS = {
  id: 'int-1',
  name: 'Orders sync',
  code: 'INTERFACE_HAS_BINDINGS',
  usages: [{ type: 'interface_bindings', total: 2 }],
};

function Where() {
  const location = useLocation();
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>;
}

function OtherInterfaceLink() {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/it/interfaces/INT-2?q=orders')}>Open the other interface</button>;
}

function renderRecord(path = '/it/interfaces/int-1/overview?q=orders') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Where />
            <OtherInterfaceLink />
            <Routes>
              <Route path="/it/interfaces" element={<div />} />
              <Route path="/it/interfaces/:id" element={<InterfaceWorkspacePage />} />
              <Route path="/it/interfaces/:id/:tab" element={<InterfaceWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('InterfaceWorkspacePage delete', () => {
  beforeEach(async () => {
    auth.admin = true;
    await i18n.changeLanguage('en');
    get.mockReset();
    post.mockReset();
    del.mockReset();
    del.mockResolvedValue({ data: { deleted: true } });
    get.mockImplementation(async (url: string) => (
      url === '/interfaces/int-1' ? { data: INTERFACE } : { data: { items: [] } }
    ));
  });

  it('resolves a link without a tab against the new interface and keeps its query', async () => {
    get.mockImplementation(async (url: string) => ({ data: url === '/interfaces/INT-2'
      ? { ...INTERFACE, id: 'int-2', interface_reference: 'INT-2', name: 'Other destination' } : INTERFACE }));
    renderRecord();
    await screen.findByDisplayValue('Orders sync');
    fireEvent.click(screen.getByText('Open the other interface'));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/INT-2/overview?q=orders'));
    expect(await screen.findByDisplayValue('Other destination')).toBeInTheDocument();
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('shows the delete icon to an applications admin only', async () => {
    const view = renderRecord();
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeInTheDocument();
    view.unmount();

    auth.admin = false;
    renderRecord();
    expect(await screen.findByRole('heading', { name: 'Orders sync' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('explains the instances, and deletes the interface once that option is checked', async () => {
    post.mockResolvedValue({ data: { refused: [BINDINGS] } });
    renderRecord();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    const dialog = await screen.findByRole('dialog');
    expect(post).toHaveBeenCalledWith('/interfaces/delete-check', { ids: ['int-1'] });
    expect(within(dialog).getByRole('heading', { name: 'Delete Orders sync?' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('This interface still has instances. Delete them with it, or remove them first.');
    expect(dialog).toHaveTextContent('This cannot be undone.');
    expect(within(dialog).getByRole('checkbox', { name: 'Also delete the instances' })).not.toBeChecked();
    expect(dialog).toHaveTextContent('Connections stay.');
    const remove = within(dialog).getByRole('button', { name: 'Delete' });
    expect(remove).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Also delete the instances' }));
    expect(remove).toBeEnabled();
    fireEvent.click(remove);

    await waitFor(() => expect(del).toHaveBeenCalledWith('/interfaces/int-1', { data: { deleteRelatedBindings: true } }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces?q=orders'));
  });

  it('walks prev/next and returns to the list under the instance selection', async () => {
    const path = '/it/interfaces/int-1/overview?q=orders&sort=bindings_count%3ADESC&environment=qa&cross_environment=true&legs_environment=prod';
    post.mockResolvedValue({ data: { refused: [] } });
    navCalls.length = 0;
    renderRecord(path);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(navCalls[navCalls.length - 1].extraParams).toEqual({ view: 'usages', environment: 'qa', cross_environment: 'true' });
    // The column of today sorts on the counter the server sorts the list by.
    expect(navCalls[navCalls.length - 1].sort).toBe('usage_count:DESC');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    // Back on the list with its search and its selection, not the state of another screen.
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces?sort=bindings_count%3ADESC&q=orders&environment=qa&cross_environment=true'));
    expect(screen.getByTestId('where')).not.toHaveTextContent('legs_');
  });

  it('walks prev/next on the filters the list keeps: the process only for its readers', async () => {
    const process = { business_process_id: { filterType: 'set', values: ['bp-1'] } };
    const lifecycle = { lifecycle: { filterType: 'set', values: ['active'] } };
    const filtersOf = (model: object) => JSON.stringify(model);
    try {
      for (const [processes, model, expected] of [
        [true, { ...process, ...lifecycle }, filtersOf({ ...process, ...lifecycle })],
        [false, { ...process, ...lifecycle }, filtersOf(lifecycle)],
        [false, process, null],
        [false, lifecycle, filtersOf(lifecycle)],
      ] as Array<[boolean, object, string | null]>) {
        auth.processes = processes;
        navCalls.length = 0;
        renderRecord(`/it/interfaces/int-1/overview?filters=${encodeURIComponent(filtersOf(model))}`);
        await screen.findByRole('button', { name: 'Delete' });
        expect(navCalls[navCalls.length - 1].filters, filtersOf(model)).toBe(expected);
        cleanup();
      }
    } finally {
      auth.processes = true;
    }
  });

  it('deletes an interface with no bindings and returns to the list', async () => {
    post.mockResolvedValue({ data: { refused: [] } });
    renderRecord();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(dialog).toHaveTextContent('This cannot be undone.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/interfaces/int-1'));
    expect(del).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces?q=orders'));
  });

  it('stays on the record when the delete fails, and says so', async () => {
    post.mockResolvedValue({ data: { refused: [] } });
    del.mockRejectedValue(new Error('offline'));
    renderRecord();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Failed to delete interface')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces/int-1/overview?q=orders');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it('keeps a refusal the bindings option does not lift', async () => {
    post.mockResolvedValue({
      data: { refused: [{ id: 'int-1', name: 'Orders sync', code: 'RECORD_USED_BY', usages: [{ type: 'tasks', total: 1 }] }] },
    });
    renderRecord();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent).filter(Boolean)).toEqual(['Close']);
    expect(del).not.toHaveBeenCalled();
  });
});

describe('InterfaceWorkspacePage save state', () => {
  beforeEach(async () => {
    auth.admin = true;
    await i18n.changeLanguage('en');
    get.mockReset();
    post.mockReset();
    del.mockReset();
    patch.mockReset();
    get.mockImplementation(async (url: string) => (
      url === '/interfaces/int-1' ? { data: INTERFACE } : { data: { items: [] } }
    ));
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  /** Holds the write, so the test sees the state while it is on its way and chooses its end. */
  function holdPatch() {
    let settleLand: (value: unknown) => void = () => undefined;
    patch.mockImplementation(() => new Promise((resolve) => {
      settleLand = () => resolve({ data: INTERFACE });
    }));
    return { land: (value: unknown) => settleLand(value) };
  }

  /** Leaves the header title on a new name: one field, one write. */
  async function renameTo(name: string) {
    const title = await screen.findByLabelText('title');
    fireEvent.change(title, { target: { value: name } });
    fireEvent.blur(title);
  }

  it('says Saving, then Saved, in the top bar when a rename saves', async () => {
    const write = holdPatch();
    renderRecord();
    await renameTo('Orders sync II');
    expect(await screen.findByText('saving')).toBeInTheDocument();
    await act(async () => write.land(undefined));
    expect(await screen.findByText('saved')).toBeInTheDocument();
    expect(screen.queryByText('saving')).toBeNull();
  });

  it('takes Saved back when a second rename starts before it goes quiet', async () => {
    const write = holdPatch();
    renderRecord();
    await renameTo('Orders sync II');
    expect(await screen.findByText('saving')).toBeInTheDocument();
    await act(async () => write.land(undefined));
    expect(await screen.findByText('saved')).toBeInTheDocument();

    await renameTo('Orders sync III');
    expect(await screen.findByText('saving')).toBeInTheDocument();
    expect(screen.queryByText('saved')).toBeNull();
  });
});

describe('InterfaceWorkspacePage route change', () => {
  const ID = 'b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
  const HUB = '1a2b3c4d-1111-4aaa-8bbb-000000000003';
  // The interface's own reads, by its id or by the address the page shows (`INT-1` once loaded).
  const reads = () => get.mock.calls.filter(([url]) => [`/interfaces/${ID}`, '/interfaces/int-1', '/interfaces/INT-1'].includes(url)).length;
  // As `applicationConflict` answers it from the field write (`interfaces-crud.service.ts`).
  const previewRequired = {
    response: { status: 409, data: { code: 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED', message: 'This change reaches shared or several flows of the interface. Preview it before applying it.' } },
  };
  beforeEach(async () => {
    auth.admin = true;
    await i18n.changeLanguage('en');
    routeFlow.refusals = [];
    routeFlow.patch = { integration_route_type: 'via_middleware', middleware_application_ids: [HUB] };
    get.mockReset();
    patch.mockReset();
    get.mockImplementation(async (url: string) => (['/interfaces/int-1', '/interfaces/INT-1', `/interfaces/${ID}`].includes(url)
      ? { data: { ...INTERFACE, id: ID } } : { data: { items: [] } }));
  });
  afterEach(() => { cleanup(); patch.mockReset(); });

  it('writes a route the server takes as today, without a preview', async () => {
    patch.mockResolvedValue({ data: {} });
    renderRecord('/it/interfaces/int-1/flow');
    fireEvent.click(await screen.findByRole('button', { name: 'change route' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith(`/interfaces/${ID}`, routeFlow.patch));
    await waitFor(() => expect(reads()).toBe(2));
    expect(screen.queryByTestId('route-change')).toBeNull();
    expect(routeFlow.refusals).toEqual([]);
  });

  it('opens the preview of the values just given on the refusal that asks for it, and shows the interface as the server holds it', async () => {
    patch.mockRejectedValue(previewRequired);
    renderRecord('/it/interfaces/int-1/flow');
    await screen.findByRole('heading', { name: 'Orders sync' });
    // What the server holds meanwhile: the read after the refusal shows it, not the state kept before the write.
    get.mockImplementation(async (url: string) => (url === '/interfaces/int-1' || url === `/interfaces/${ID}`
      ? { data: { ...INTERFACE, id: ID, name: 'Orders sync II' } } : { data: { items: [] } }));
    fireEvent.click(screen.getByRole('button', { name: 'change route' }));
    expect(JSON.parse((await screen.findByTestId('route-command')).textContent ?? '')).toEqual({
      operation: 'change_interface_route', interface_id: ID, integration_route_type: 'via_middleware', middleware_application_ids: [HUB],
    });
    expect(await screen.findByRole('heading', { name: 'Orders sync II' })).toBeInTheDocument();
    expect(screen.getByTestId('route')).toHaveTextContent('direct');
    expect(reads()).toBe(2);
    expect(screen.getByTestId('workspace-topbar-status')).not.toHaveTextContent('saved');
    expect(routeFlow.refusals).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'cancel route change' }));
    await waitFor(() => expect(screen.queryByTestId('route-change')).toBeNull());
    expect(patch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('route')).toHaveTextContent('direct');
  });

  it('asks for the route, then the middleware, as the Flow tab writes them one at a time', async () => {
    patch.mockRejectedValue(previewRequired);
    routeFlow.patch = { integration_route_type: 'via_middleware' };
    renderRecord('/it/interfaces/int-1/flow');
    fireEvent.click(await screen.findByRole('button', { name: 'change route' }));
    expect(JSON.parse((await screen.findByTestId('route-command')).textContent ?? '')).toEqual({
      operation: 'change_interface_route', interface_id: ID, integration_route_type: 'via_middleware',
    });
    fireEvent.click(screen.getByRole('button', { name: 'cancel route change' }));
    await waitFor(() => expect(screen.queryByTestId('route-change')).toBeNull());

    routeFlow.patch = { middleware_application_ids: [HUB] };
    fireEvent.click(screen.getByRole('button', { name: 'change route' }));
    expect(JSON.parse((await screen.findByTestId('route-command')).textContent ?? '')).toEqual({
      operation: 'change_interface_route', interface_id: ID, middleware_application_ids: [HUB],
    });
  });

  it('keeps the rule on a legacy URL and a pending edit when leaving its tab', async () => {
    renderRecord('/it/interfaces/int-1/mapping?rule=one');
    expect(await screen.findByTestId('mapping-tab')).toHaveAttribute('data-open', 'one');
    fireEvent.click(screen.getByText('draft a rule'));
    const mounted = mappingTab.mounts;
    fireEvent.click(screen.getByRole('button', { name: 'go to flow tab' }));
    await screen.findByRole('button', { name: 'change route' });
    expect(screen.getByTestId('mapping-tab')).not.toBeVisible();
    expect(mappingTab.mounts).toBe(mounted);
  });

  it('reads the interface again once the change is written, the mapping tab having left with its tab', async () => {
    patch.mockRejectedValue(previewRequired);
    renderRecord('/it/interfaces/int-1/data-mapping');
    await screen.findByRole('heading', { name: 'Orders sync' });
    await waitFor(() => expect(mappingTab.mounts).toBeGreaterThan(0));
    const mounted = mappingTab.mounts;
    fireEvent.click(screen.getByRole('button', { name: 'go to flow tab' }));
    fireEvent.click(await screen.findByRole('button', { name: 'change route' }));
    fireEvent.click(await screen.findByRole('button', { name: 'route changed' }));
    await waitFor(() => expect(reads()).toBe(3));
    expect(screen.queryByTestId('route-change')).toBeNull();
    // The mapping tab left with its tab: it is mounted again, and reads its rules, when it opens next.
    expect(screen.queryByTestId('mapping-tab')).toBeNull();
    expect(mappingTab.mounts).toBe(mounted);
  });

  it('says a change it cannot preview from here, and shows the interface as the server holds it', async () => {
    patch.mockRejectedValue(previewRequired);
    routeFlow.patch = { source_application_id: '' };
    renderRecord('/it/interfaces/int-1/flow');
    fireEvent.click(await screen.findByRole('button', { name: 'change route' }));
    expect(await screen.findByText('This interface keeps a source and a target application: choose another one rather than leaving it empty.')).toBeInTheDocument();
    await waitFor(() => expect(reads()).toBe(2));
    expect(screen.queryByTestId('route-change')).toBeNull();
    expect(routeFlow.refusals).toEqual([]);
  });

  it('keeps the refusal for any other conflict', async () => {
    patch.mockRejectedValue({ response: { status: 409, data: { code: 'retry', message: 'An interface changed meanwhile. Reload the page.' } } });
    const view = renderRecord('/it/interfaces/int-1/flow');
    fireEvent.click(await screen.findByRole('button', { name: 'change route' }));
    await waitFor(() => expect(routeFlow.refusals).toHaveLength(1));
    expect(screen.queryByTestId('route-change')).toBeNull();
    view.unmount();
  });
});

describe('InterfaceWorkspacePage environments tab', () => {
  beforeEach(async () => {
    auth.admin = true;
    await i18n.changeLanguage('en');
    get.mockReset();
    get.mockImplementation(async (url: string) => (url === '/interfaces/int-1' ? { data: INTERFACE } : { data: { items: [] } }));
  });

  afterEach(async () => {
    cleanup();
  });

  it('shows the instances on the environments tab', async () => {
    renderRecord('/it/interfaces/int-1/environments');
    expect(await screen.findByTestId('instances-tab')).toBeInTheDocument();
  });

  it('opens Instances for a flow without a single source or destination in its header', async () => {
    get.mockImplementation(async (url: string) => url === '/interfaces/int-1'
      ? { data: { ...INTERFACE, source_application_id: null, target_application_id: null } }
      : { data: { items: [] } });
    renderRecord('/it/interfaces/int-1/environments');
    expect(await screen.findByTestId('instances-tab')).toBeInTheDocument();
  });

  it('opens the instance of the address, and leaves it behind on another tab', async () => {
    const instance = '00000000-0000-4000-8000-000000000012';
    renderRecord(`/it/interfaces/int-1/environments?q=orders&instance=${instance}`);
    expect(await screen.findByTestId('instances-tab')).toHaveAttribute('data-open', instance);
    fireEvent.click(screen.getByRole('button', { name: 'go to flow tab' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/flow?q=orders'));
    expect(screen.getByTestId('where')).not.toHaveTextContent('instance=');
  });
});
