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
import InterfaceWorkspacePage from './InterfaceWorkspacePage';

const post = vi.fn();
const get = vi.fn();
const del = vi.fn();
const patch = vi.mocked(api).patch;
const auth = vi.hoisted(() => ({ admin: true, member: true, profile: null as null | { role: string } }));
vi.mock('../../api', () => ({
  default: {
    get: (...args: any[]) => get(...args),
    post: (...args: any[]) => post(...args),
    patch: vi.fn(),
    delete: (...args: any[]) => del(...args),
  },
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ profile: auth.profile, hasLevel: (_resource: string, level: string) => (level === 'admin' ? auth.admin : level !== 'member' || auth.member) }),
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
vi.mock('./components/InterfaceBindingsMatrix', () => ({ default: () => <div data-testid="environments-matrix" /> }));
// The instance model's switch, and its tab: off by default, as the server answers until the model opens.
const model = vi.hoisted(() => ({ on: false }));
vi.mock('../../config/useInterfaceTargetModel', () => ({ useInterfaceTargetModel: () => model.on }));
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
vi.mock('./components/interface-series/InterfaceSeriesDialog', () => ({ default: () => <div data-testid="series-dialog" /> }));
// The draft's fields: each button fills one, as the real pickers would.
vi.mock('./workspace/InterfaceFlowTab', () => ({
  default: ({ onPatch, missingFields, data, onReplaceLegs }: {
    onPatch: (patch: Record<string, unknown>) => Promise<void>; missingFields?: ReadonlySet<string>;
    data?: { legs?: Array<Record<string, unknown>>; integration_route_type?: string } | null; onReplaceLegs: (legs: Array<Record<string, unknown>>) => Promise<void>;
  }) => (
    <div data-testid="flow-tab">
      <div data-testid="route">{data?.integration_route_type}</div>
      <button type="button" onClick={() => { onPatch(routeFlow.patch).catch((error) => { routeFlow.refusals.push(error); }); }}>change route</button>
      <div data-testid="legs">{(data?.legs ?? []).map((leg) => `${leg.id}:${leg.shared_leg_id ?? 'private'}:${leg.trigger_type}`).join(' ')}</div>
      <button type="button" onClick={() => void onReplaceLegs((data?.legs ?? []).map((leg) => (leg.shared_leg_id ? leg : { ...leg, trigger_type: `${leg.trigger_type}+` })))}>change private leg</button>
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
  return { default: function MappingTab() { useEffect(() => { mappingTab.mounts += 1; }, []); return <div data-testid="mapping-tab" />; } };
});
vi.mock('./workspace/InterfaceMetadataBar', () => ({ default: () => null }));
vi.mock('./workspace/InterfaceOverviewTab', () => ({ default: () => null }));
vi.mock('./workspace/InterfacePropertyPanel', () => ({
  default: ({ onPatch, missingFields }: { onPatch: (patch: Record<string, unknown>) => Promise<void>; missingFields?: ReadonlySet<string> }) => (
    <>
      <div data-creation-field="data_category"><input aria-label="data category" data-missing={String(!!missingFields?.has('data_category'))} /></div>
      <button type="button" onClick={() => void onPatch({ data_category: 'orders' })}>pick category</button>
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
      <h1>{props.title || props.titleFallback}</h1>
      <input
        aria-label="title"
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
  { lang: 'en', texts: ['Overview', 'Flow', 'Environments', 'Data mapping', 'Relations', 'New interface'], create: 'Create', nameRequired: 'Name is required.' },
  { lang: 'fr', texts: ["Vue d'ensemble", 'Flux', 'Environnements', 'Mappage des données', 'Relations', 'Nouvelle interface'], create: 'Créer', nameRequired: 'Le nom est requis.' },
  { lang: 'de', texts: ['Übersicht', 'Fluss', 'Umgebungen', 'Datenzuordnung', 'Beziehungen', 'Neue Schnittstelle'], create: 'Erstellen', nameRequired: 'Name ist erforderlich.' },
  { lang: 'es', texts: ['Vista general', 'Flujo', 'Entornos', 'Mapeo de datos', 'Relaciones', 'Nueva interfaz'], create: 'Crear', nameRequired: 'El nombre es obligatorio.' },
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

function renderNew(path = '/it/interfaces/new/flow') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[{ pathname: path, state: { returnTo: '/start' } }]}>
            <Where />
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

/** Fills the draft: the title, then the applications and the data category. */
async function fillDraft(options: { category?: boolean } = {}) {
  const title = await screen.findByLabelText('title');
  fireEvent.change(title, { target: { value: 'Orders sync' } });
  fireEvent.blur(title);
  fireEvent.click(screen.getByRole('button', { name: 'pick source' }));
  fireEvent.click(screen.getByRole('button', { name: 'pick target' }));
  if (options.category !== false) fireEvent.click(screen.getByRole('button', { name: 'pick category' }));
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
    expect(screen.getByLabelText('data category')).toHaveAttribute('data-missing', 'true');
    expect(screen.getByLabelText('source')).toHaveAttribute('data-missing', 'false');
    // No banner.
    expect(screen.getByTestId('workspace-notices').textContent).toBe('');
    // A field given a value loses its mark.
    fireEvent.click(screen.getByRole('button', { name: 'pick category' }));
    await waitFor(() => expect(screen.getByLabelText('data category')).toHaveAttribute('data-missing', 'false'));
    expect(screen.getByLabelText('target')).toHaveAttribute('data-missing', 'true');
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
      data_category: 'orders',
    }));
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();

    // Done ends the creation: back where it started, the interface kept.
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/start'));
    expect(del).not.toHaveBeenCalled();
  });

  it('creates a complete interface on Create and stays on it with Done, which goes back where the creation started', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: 'pick source' }));
    fireEvent.click(screen.getByRole('button', { name: 'pick target' }));
    fireEvent.click(screen.getByRole('button', { name: 'pick category' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'pick category' }));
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

  it('creates nothing while a required field is missing', async () => {
    renderNew();
    await fillDraft({ category: false });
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

function renderRecord(path = '/it/interfaces/int-1/overview?q=orders') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Where />
            <Routes>
              <Route path="/it/interfaces" element={<div />} />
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

  it('explains the bindings, and deletes the interface once that option is checked', async () => {
    post.mockResolvedValue({ data: { refused: [BINDINGS] } });
    renderRecord();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    const dialog = await screen.findByRole('dialog');
    expect(post).toHaveBeenCalledWith('/interfaces/delete-check', { ids: ['int-1'] });
    expect(within(dialog).getByRole('heading', { name: 'Delete Orders sync?' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('This interface has 2 interface bindings. Delete its bindings with it, or remove them first.');
    expect(dialog).toHaveTextContent('This cannot be undone.');
    expect(within(dialog).getByRole('checkbox', { name: 'Also delete related bindings' })).not.toBeChecked();
    expect(dialog).toHaveTextContent('Interfaces with bindings are then deleted with their bindings. Connections stay.');
    const remove = within(dialog).getByRole('button', { name: 'Delete' });
    expect(remove).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Also delete related bindings' }));
    expect(remove).toBeEnabled();
    fireEvent.click(remove);

    await waitFor(() => expect(del).toHaveBeenCalledWith('/interfaces/int-1', { data: { deleteRelatedBindings: true } }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/interfaces?q=orders'));
  });

  it('walks prev/next and returns to the list under the instance selection, with the interface model only', async () => {
    const path = '/it/interfaces/int-1/overview?q=orders&sort=bindings_count%3ADESC&environment=qa&cross_environment=true&legs_environment=prod';
    post.mockResolvedValue({ data: { refused: [] } });
    navCalls.length = 0;
    const off = renderRecord(path);
    await screen.findByRole('heading', { name: 'Orders sync' });
    // Off: the call of today, whatever the address holds.
    expect(navCalls.every((call) => call.extraParams === undefined && call.sort === 'bindings_count:DESC')).toBe(true);
    off.unmount();

    model.on = true;
    try {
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
    } finally {
      model.on = false;
    }
  });

  it('walks prev/next within the half-interface of the list and returns to its view, with the interface model only', async () => {
    const LEG = '4d8e2a1c-6f3b-4c9d-9e5a-1b2c3d4e5f6a';
    const path = `/it/interfaces/int-1/overview?q=orders&sort=name%3AASC&environment=qa&shared_leg_id=${LEG}&group=half-interface`;
    post.mockResolvedValue({ data: { refused: [] } });
    navCalls.length = 0;
    const off = renderRecord(path);
    await screen.findByRole('heading', { name: 'Orders sync' });
    expect(navCalls.every((call) => call.extraParams === undefined)).toBe(true);
    off.unmount();

    model.on = true;
    try {
      navCalls.length = 0;
      renderRecord(path);
      fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
      expect(navCalls[navCalls.length - 1].extraParams).toEqual({ view: 'usages', environment: 'qa', shared_leg_id: LEG });
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(screen.getByTestId('where'))
        .toHaveTextContent(`/it/interfaces?sort=name%3AASC&q=orders&environment=qa&group=half-interface&shared_leg_id=${LEG}`));
    } finally {
      model.on = false;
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

describe('InterfaceWorkspacePage legs with the interface model', () => {
  const shared = { id: 'leg-s', leg_type: 'load', shared_leg_id: 'def-1', shared_leg_name: 'Hub → Billing', trigger_type: 'realtime', integration_pattern: 'api', data_format: 'json', job_name: null };
  const own = { id: 'leg-p', leg_type: 'extract', trigger_type: 'batch', integration_pattern: 'file', data_format: 'csv', job_name: null };
  let reads = 0;
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    model.on = true;
    reads = 0;
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url !== '/interfaces/int-1') return { data: { items: [] } };
      reads += 1;
      return { data: { ...INTERFACE, legs: [{ ...own, trigger_type: reads > 1 ? `batch${'+'.repeat(reads - 1)}` : 'batch' }, shared] } };
    });
    // The legs route answers the effective values, without naming the definition a leg uses.
    patch.mockImplementation(async (_url: string, data?: unknown) => ({
      data: { items: (data as { items: Array<Record<string, unknown>> }).items.map((item) => (item.id === 'leg-s'
        ? { id: 'leg-s', leg_type: 'load', trigger_type: 'realtime', integration_pattern: 'api', data_format: 'json', job_name: null } : item)) },
    }));
  });
  afterEach(() => { cleanup(); model.on = false; patch.mockReset(); });

  it('reads the interface again after a private leg changes, so the shared leg stays shared and is never sent empty', async () => {
    renderRecord('/it/interfaces/int-1/flow');
    await waitFor(() => expect(screen.getByTestId('legs')).toHaveTextContent('leg-p:private:batch leg-s:def-1:realtime'));
    fireEvent.click(screen.getByRole('button', { name: 'change private leg' }));
    await waitFor(() => expect(screen.getByTestId('legs')).toHaveTextContent('leg-p:private:batch+ leg-s:def-1:realtime'));
    expect(reads).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'change private leg' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    const sent = patch.mock.calls[1][1] as { items: Array<Record<string, unknown>> };
    expect(sent.items.find((item) => item.id === 'leg-s')).toEqual({ id: 'leg-s', trigger_type: 'realtime', integration_pattern: 'api', data_format: 'json', job_name: null });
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
    model.on = true;
    await i18n.changeLanguage('en');
    routeFlow.refusals = [];
    routeFlow.patch = { integration_route_type: 'via_middleware', middleware_application_ids: [HUB] };
    get.mockReset();
    patch.mockReset();
    get.mockImplementation(async (url: string) => (['/interfaces/int-1', '/interfaces/INT-1', `/interfaces/${ID}`].includes(url)
      ? { data: { ...INTERFACE, id: ID } } : { data: { items: [] } }));
  });
  afterEach(() => { cleanup(); model.on = false; patch.mockReset(); });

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

  it('keeps today\'s refusal for any other conflict, and while the model is off', async () => {
    patch.mockRejectedValue({ response: { status: 409, data: { code: 'retry', message: 'An interface changed meanwhile. Reload the page.' } } });
    const view = renderRecord('/it/interfaces/int-1/flow');
    fireEvent.click(await screen.findByRole('button', { name: 'change route' }));
    await waitFor(() => expect(routeFlow.refusals).toHaveLength(1));
    expect(screen.queryByTestId('route-change')).toBeNull();
    view.unmount();

    model.on = false;
    patch.mockRejectedValue(previewRequired);
    renderRecord('/it/interfaces/int-1/flow');
    fireEvent.click(await screen.findByRole('button', { name: 'change route' }));
    await waitFor(() => expect(routeFlow.refusals).toHaveLength(2));
    expect(screen.queryByTestId('route-change')).toBeNull();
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
    model.on = false;
    auth.member = true;
    auth.profile = null;
  });

  it('keeps the environments matrix while the instance model is off, and reads no instance', async () => {
    renderRecord('/it/interfaces/int-1/environments');
    expect(await screen.findByTestId('environments-matrix')).toBeInTheDocument();
    expect(screen.queryByTestId('instances-tab')).toBeNull();
    const includes = get.mock.calls.map(([, config]) => String(config?.params?.include ?? ''));
    expect(includes.filter((include) => /instances|environment_coverage/.test(include))).toEqual([]);
  });

  it('shows the instances once the model is on', async () => {
    model.on = true;
    renderRecord('/it/interfaces/int-1/environments');
    expect(await screen.findByTestId('instances-tab')).toBeInTheDocument();
    expect(screen.queryByTestId('environments-matrix')).toBeNull();
  });

  it('opens the instance of the address, and leaves it behind on another tab', async () => {
    model.on = true;
    const instance = '00000000-0000-4000-8000-000000000012';
    renderRecord(`/it/interfaces/int-1/environments?q=orders&instance=${instance}`);
    expect(await screen.findByTestId('instances-tab')).toHaveAttribute('data-open', instance);
    fireEvent.click(screen.getByRole('button', { name: 'go to flow tab' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/flow?q=orders'));
    expect(screen.getByTestId('where')).not.toHaveTextContent('instance=');
  });

  it('offers a series only once the model is on, to an Applications member', async () => {
    const view = renderRecord();
    expect(await screen.findByRole('heading', { name: 'Orders sync' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create a series' })).toBeNull();
    view.unmount();

    model.on = true;
    auth.member = false;
    const reader = renderRecord();
    expect(await screen.findByRole('heading', { name: 'Orders sync' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create a series' })).toBeNull();
    reader.unmount();

    // A business contributor reads no interface list: no series either.
    auth.member = true;
    auth.profile = { role: 'Business Contributor' };
    const contributor = renderRecord();
    expect(await screen.findByRole('heading', { name: 'Orders sync' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create a series' })).toBeNull();
    contributor.unmount();

    auth.profile = null;
    renderRecord();
    fireEvent.click(await screen.findByRole('button', { name: 'Create a series' }));
    expect(screen.getByTestId('series-dialog')).toBeInTheDocument();
  });
});
