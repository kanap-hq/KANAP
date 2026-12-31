import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import frKnowledge from '../../locales/fr/knowledge.json';
import frCommon from '../../locales/fr/common.json';
import frErrors from '../../locales/fr/errors.json';
import { KanapDialogProvider } from '../../components/design';

// The shipped library and folders show in French; the library and folder columns filter on
// stable keys (library slug, folder system key), whatever the language.
const instance = i18next.createInstance();
void instance.init({
  lng: 'fr',
  resources: { fr: { knowledge: frKnowledge, common: frCommon, errors: frErrors } },
  ns: ['knowledge', 'common', 'errors'],
  defaultNS: 'knowledge',
  interpolation: { escapeValue: false },
});
const translation = vi.hoisted(() => ({ value: null as any }));
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: (ns?: string | string[]) => translation.value(ns),
}));
// One stable `t` per namespace list (a new `t` on each render would loop effects).
const translators = new Map<string, unknown>();
translation.value = (ns?: string | string[]) => {
  const key = JSON.stringify(ns ?? null);
  if (!translators.has(key)) {
    const namespaces = ns ? (Array.isArray(ns) ? ns : [ns]) : undefined;
    translators.set(key, {
      t: (k: string, options?: Record<string, unknown>) => instance.t(k, { ...(namespaces ? { ns: namespaces } : {}), ...options }),
      i18n: { language: 'fr', resolvedLanguage: 'fr' },
    });
  }
  return translators.get(key);
};

const auth = vi.hoisted(() => ({ level: 'admin' as 'admin' | 'member' | 'reader' }));
const scope = vi.hoisted(() => ({ value: 'all' as 'all' | 'my' | 'team', set: vi.fn() }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_area: string, level: string) => auth.level === 'admin' || level === 'reader' || level === auth.level,
    profile: { id: 'user-1' },
  }),
}));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'fr' }));
vi.mock('../../hooks/useGridScopePreference', () => ({ useGridScopePreference: () => [scope.value, scope.set] }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
const moves = vi.hoisted(() => ({ documents: null as null | Record<string, any>, folder: null as null | Record<string, any> }));
vi.mock('./components/KnowledgeMoveDialog', () => ({ default: (props: any) => { moves.documents = props; return null; } }));
vi.mock('./components/KnowledgeFolderMoveDialog', () => ({ default: (props: any) => { moves.folder = props; return null; } }));
vi.mock('./components/KnowledgeTypesManager', () => ({ default: () => null }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: (props: any) => <button data-testid="delete-selected" disabled={props.disabled} /> }));
const grid = vi.hoisted(() => ({ columns: [] as any[], props: null as null | Record<string, any>, navigate: null as null | ((to: string | number) => void), search: '', mounts: 0 }));
vi.mock('../../components/ServerDataGrid', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/ServerDataGrid')>()),
  default: (props: any) => {
    grid.columns = props.columns;
    grid.props = props;
    grid.navigate = useNavigate() as (to: string | number) => void;
    grid.search = useLocation().search;
    React.useEffect(() => { grid.mounts += 1; }, []);
    return props.toolbarExtras;
  },
}));

import api from '../../api';
import KnowledgePage from './KnowledgePage';

const get = vi.mocked(api.get);
const LIBRARIES = [
  { id: 'lib-docs', name: 'Documents', slug: 'documents', is_system: false, display_order: 0, can_write: true, can_manage: true },
  { id: 'lib-templates', name: 'Templates', slug: 'templates', is_system: true, display_order: 1, can_write: true },
  { id: 'lib-managed', name: 'Managed Docs', slug: 'managed-docs', is_system: true, display_order: 2, can_write: true },
  { id: 'lib-sd', name: 'Service Desk Docs', slug: 'service-desk-docs', is_system: false, display_order: 3, can_write: true },
];

function renderPage(url = '/knowledge?library=managed-docs&allLibraries=1') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={queryClient}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[url]}>
            <KnowledgePage />
          </MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const column = (field: string) => grid.columns.find((col) => col.field === field);
const filterOptions = (field: string) => column(field).filterParams.getValues({ context: { getQueryState: () => ({}) } });

describe('KnowledgePage status column', () => {
  beforeEach(() => {
    grid.columns = [];
    grid.props = null;
    auth.level = 'admin';
    scope.value = 'all';
    get.mockReset();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    get.mockImplementation(async (url: string) => {
      if (url === '/knowledge-libraries') return { data: LIBRARIES } as any;
      return { data: {} } as any;
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function renderStatus(value: unknown) {
    const view = render(
      <ThemeProvider theme={createAppTheme('light')}>
        {React.createElement(column('status').cellRenderer, {
          value,
          data: value == null ? undefined : { id: 'doc-1', status: value },
        })}
      </ThemeProvider>,
    );
    const result = { text: view.container.textContent ?? '', html: view.container.innerHTML };
    view.unmount();
    return result;
  }

  it('leaves the status cell empty when the row has no status, and names a real one', async () => {
    renderPage();
    await waitFor(() => expect(column('status')?.cellRenderer).toBeTypeOf('function'));
    for (const value of [undefined, null, '']) {
      const cell = renderStatus(value);
      expect(cell.text).toBe('');
      expect(cell.html).toBe('');
    }
    const published = renderStatus('published');
    expect(published.text).toContain('Publié');
    expect(published.html).not.toBe('');
  });
});

describe('KnowledgePage library and folder names', () => {
  beforeEach(() => {
    grid.columns = [];
    grid.props = null;
    auth.level = 'admin';
    scope.value = 'all';
    get.mockReset();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    get.mockImplementation(async (url: string, config?: any) => {
      if (url === '/knowledge-libraries') return { data: LIBRARIES } as any;
      if (url === '/knowledge/contributor-options') return { data: [] } as any;
      if (url === '/knowledge-libraries/lib-docs') {
        return {
          data: {
            ...LIBRARIES[0],
            can_manage: true,
            is_default: true,
            owner_user_id: 'user-1',
            owner: { id: 'user-1', email: 'me@example.test', label: 'Me' },
            readers: [],
            writers: [],
          },
        } as any;
      }
      if (url === '/knowledge/filter-values') {
        const field = config?.params?.fields;
        if (field === 'folder_key') return { data: { folder_key: ['integrated_requests', 'Requests', null] } } as any;
        if (field === 'library_key') return { data: { library_key: ['managed-docs', 'service-desk-docs'] } } as any;
        if (field === 'status') return { data: { status: ['published', 'draft'] } } as any;
      }
      return { data: {} } as any;
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('shows the shipped libraries in French in the tree, tenant libraries as named', async () => {
    renderPage();
    expect(await screen.findByText('Documents managés')).toBeInTheDocument();
    expect(screen.getByText('Modèles')).toBeInTheDocument();
    expect(screen.getByText('Service Desk Docs')).toBeInTheDocument();
    expect(screen.queryByText('Managed Docs')).not.toBeInTheDocument();
  });

  it('filters the folder column on stable keys and shows the folders in French', async () => {
    renderPage();
    await waitFor(() => expect(column('folder_key')).toBeTruthy());
    expect(column('folder_name')).toBeUndefined();

    const options = await filterOptions('folder_key');
    expect(options).toEqual(expect.arrayContaining([
      { value: 'integrated_requests', label: 'Demandes' },
      { value: 'Requests', label: 'Requests' },
      { value: null, label: frKnowledge.shared.unfiled },
    ]));
    const format = column('folder_key').valueFormatter;
    expect(format({ value: 'integrated_requests', data: { folder_key: 'integrated_requests', folder_system_key: 'integrated_requests', folder_name: 'Requests' } }))
      .toBe('Demandes');
    expect(format({ value: 'Requests', data: { folder_key: 'Requests', folder_system_key: null, folder_name: 'Requests' } }))
      .toBe('Requests');
  });

  it('names by their label the folders and libraries a restored filter selects and no document has', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Documents managés')).toBeInTheDocument());
    await waitFor(() => expect(column('library_key')).toBeTruthy());
    expect(column('folder_key').filterParams.labelFormatter('integrated_requests')).toBe('Demandes');
    expect(column('folder_key').filterParams.labelFormatter(null)).toBe(frKnowledge.shared.unfiled);
    expect(column('library_key').filterParams.labelFormatter('managed-docs')).toBe('Documents managés');
    expect(column('status').filterParams.labelFormatter('in_review')).toBe('En revue');
  });

  it('words the status boxes of the filter as the status cell does, in French', async () => {
    renderPage();
    await waitFor(() => expect(column('status')).toBeTruthy());
    expect(await filterOptions('status')).toEqual([
      { value: 'draft', label: 'Brouillon' },
      { value: 'published', label: 'Publié' },
    ]);
    const cell = render(React.createElement(column('status').cellRenderer, { value: 'draft', data: { id: 'doc-1', status: 'draft' } }));
    expect(cell.container.textContent).toBe('Brouillon');
    cell.unmount();
  });

  it('filters the library column on slugs and shows the libraries in French', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Documents managés')).toBeInTheDocument());
    await waitFor(() => expect(column('library_key')).toBeTruthy());
    expect(column('library_name')).toBeUndefined();

    const options = await filterOptions('library_key');
    expect(options).toEqual([
      { value: 'managed-docs', label: 'Documents managés' },
      { value: 'service-desk-docs', label: 'Service Desk Docs' },
    ]);
    expect(column('library_key').valueFormatter({
      value: 'managed-docs',
      data: { library_key: 'managed-docs', library_slug: 'managed-docs', library_name: 'Managed Docs' },
    })).toBe('Documents managés');
  });

  it('refuses to delete the default library in a single window, with Close only', async () => {
    renderPage('/knowledge?library=documents&allLibraries=0');
    fireEvent.click(await screen.findByRole('button', { name: frKnowledge.libraries.manage }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/knowledge-libraries/lib-docs'));
    await screen.findByDisplayValue('Documents');
    fireEvent.click(screen.getByRole('button', { name: frCommon.buttons.delete }));

    const refusal = await screen.findByText(frErrors.knowledge_default_library);
    const dialog = refusal.closest('[role="dialog"]') as HTMLElement;
    expect(within(dialog).getByRole('button', { name: frCommon.buttons.close })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: frKnowledge.dialogs.deleteLibrary.actions.confirm })).not.toBeInTheDocument();
    expect(screen.queryByText(frKnowledge.confirmations.deleteLibrary)).not.toBeInTheDocument();
  });

  async function showEmpty(url: string) {
    renderPage(url);
    await screen.findByTestId('knowledge-context');
    const emptyState = grid.props?.emptyState as React.ReactElement;
    render(<ThemeProvider theme={createAppTheme('light')}>{emptyState}</ThemeProvider>);
    return screen.getByTestId('knowledge-empty');
  }

  it('says this library is empty, with the creation for someone who may write it', async () => {
    const empty = await showEmpty('/knowledge?library=documents');
    expect(empty.textContent).toContain(frKnowledge.empty.library);
    expect(empty.querySelector('button')?.textContent).toBe(frKnowledge.actions.newDocument);
    expect(grid.props?.extraNarrows).toBe(false);
  });

  it('says this folder is empty when a folder is open', async () => {
    const read = get.getMockImplementation()!;
    get.mockImplementation(async (url: string, config?: any) => (
      url === '/knowledge-folders/tree' ? { data: { items: [{ id: 'fld-1', name: 'Vide' }] } } as any : read(url, config)
    ));
    const empty = await showEmpty('/knowledge?library=documents&folder_id=fld-1');
    expect(empty.textContent).toContain(frKnowledge.empty.folder);
    expect(empty.querySelector('button')?.textContent).toBe(frKnowledge.actions.newDocument);
  });

  it('says there are no documents when every library is in the list', async () => {
    const empty = await showEmpty('/knowledge?library=documents&allLibraries=1');
    expect(empty.textContent).toContain(frKnowledge.empty.all);
  });

  it('keeps My documents on the filtered empty line', async () => {
    scope.value = 'my';
    renderPage('/knowledge?library=documents');
    await screen.findByTestId('knowledge-context');
    expect(grid.props?.extraNarrows).toBe(true);
  });

  it('leaves the creation out for a reader', async () => {
    auth.level = 'reader';
    const empty = await showEmpty('/knowledge?library=documents');
    expect(empty.textContent).toBe(frKnowledge.empty.library);
    expect(empty.querySelector('button')).toBeNull();
  });

  it('leaves the creation out of a library the person cannot write', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/knowledge-libraries') return { data: LIBRARIES.map((lib) => ({ ...lib, can_write: false })) } as any;
      return { data: {} } as any;
    });
    const empty = await showEmpty('/knowledge?library=documents');
    expect(empty.textContent).toBe(frKnowledge.empty.library);
    expect(empty.querySelector('button')).toBeNull();
  });
});

describe('KnowledgePage restricted library access', () => {
  const PEOPLE = [
    { id: 'user-1', email: 'me@example.test', label: 'Me' },
    { id: 'user-2', email: 'wanda@example.test', label: 'Wanda Writer' },
    { id: 'user-3', email: 'rita@example.test', label: 'Rita Reader' },
    { id: 'user-4', email: 'olga@example.test', label: 'Olga Other' },
  ];

  beforeEach(() => {
    grid.columns = [];
    grid.props = null;
    auth.level = 'admin';
    scope.value = 'all';
    get.mockReset();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    get.mockImplementation(async (url: string) => {
      if (url === '/knowledge-libraries') return { data: LIBRARIES } as any;
      if (url === '/knowledge/contributor-options') return { data: PEOPLE } as any;
      if (url === '/knowledge-libraries/lib-docs') {
        return {
          data: {
            ...LIBRARIES[0],
            can_manage: true,
            is_restricted: true,
            owner_user_id: 'user-1',
            owner: PEOPLE[0],
            readers: [PEOPLE[2]],
            writers: [PEOPLE[1]],
          },
        } as any;
      }
      return { data: {} } as any;
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const row = (name: RegExp) => within(screen.getByRole('listbox')).getByRole('option', { name });
  async function close() {
    fireEvent.keyDown(screen.getByRole('combobox', { name: frCommon.selects.multiChoiceSearch }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  }

  it('shows the owner and the writers ticked and inactive among the readers, and saves the readers alone', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { ...LIBRARIES[0] } } as any);
    renderPage('/knowledge?library=documents&allLibraries=0');
    fireEvent.click(await screen.findByRole('button', { name: frKnowledge.libraries.manage }));
    const readers = await screen.findByRole('combobox', { name: frKnowledge.dialogs.editLibrary.fields.readers });
    await waitFor(() => expect(readers).toHaveTextContent('Rita Reader'));

    fireEvent.mouseDown(readers);
    const listed = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    // The chosen reader, then the people who read it anyway, ticked, then the others.
    expect(listed.slice(0, 3)).toEqual([
      'Rita Reader',
      `Me ${frCommon.selects.meSuffix}${frKnowledge.dialogs.editLibrary.fields.owner}`,
      `Wanda Writer${frKnowledge.dialogs.editLibrary.notes.writer}`,
    ]);
    for (const name of [/^Me/, /Wanda Writer/]) {
      expect(row(name)).toHaveAttribute('aria-disabled', 'true');
      expect(row(name)).toHaveAttribute('aria-selected', 'true');
      expect((within(row(name)).getByRole('checkbox', { hidden: true }) as HTMLInputElement).checked).toBe(true);
    }
    expect(row(/Olga Other/)).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(row(/^Me/));
    fireEvent.click(row(/Olga Other/));
    await close();
    // The closed field counts the readers only, as before.
    expect(readers).toHaveTextContent('Rita Reader, Olga Other');

    const writers = screen.getByRole('combobox', { name: frKnowledge.dialogs.editLibrary.fields.writers });
    expect(writers).toHaveTextContent('Wanda Writer');
    expect(writers).not.toHaveTextContent('Me');
    fireEvent.mouseDown(writers);
    expect(row(/^Me/)).toHaveAttribute('aria-disabled', 'true');
    expect(row(/^Me/)).toHaveAttribute('aria-selected', 'true');
    expect(row(/^Me/)).toHaveTextContent(frKnowledge.dialogs.editLibrary.fields.owner);
    expect(row(/Olga Other/)).not.toHaveAttribute('aria-disabled', 'true');
    await close();

    fireEvent.click(screen.getByRole('button', { name: frCommon.buttons.save }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.patch).mock.calls[0][1]).toMatchObject({
      owner_user_id: 'user-1',
      reader_user_ids: ['user-3', 'user-4'],
      writer_user_ids: ['user-2'],
    });
  });
});

describe('KnowledgePage place in the tree', () => {
  const TREES: Record<string, any[]> = {
    'lib-docs': [
      { id: 'fld-ops', name: 'Exploitation', children: [{ id: 'fld-save', name: 'Sauvegardes', children: [] }] },
      { id: 'fld-net', name: 'Réseau', children: [] },
    ],
    'lib-sd': [{ id: 'fld-kb', name: 'Consignes', children: [] }],
  };
  const DOC = { id: 'doc-1', item_ref: 'DOC-1', library_id: 'lib-docs', folder_id: 'fld-net', can_write: true };

  beforeEach(() => {
    Object.assign(grid, { columns: [], props: null, search: '', mounts: 0 });
    Object.assign(moves, { documents: null, folder: null });
    auth.level = 'admin';
    scope.value = 'all';
    get.mockReset();
    vi.mocked(api.post).mockReset().mockResolvedValue({ data: { ok: true } } as any);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    get.mockImplementation(async (url: string, config?: any) => {
      if (url === '/knowledge-libraries') return { data: LIBRARIES } as any;
      if (url === '/knowledge-folders/tree') return { data: { items: TREES[config.params.library_id] ?? [] } } as any;
      return { data: {} } as any;
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const ALL = frKnowledge.scope.allLibraries;
  const UNFILED = frKnowledge.shared.unfiled;
  const row = (name: string) => screen.findByRole('treeitem', { name });
  const choose = async (name: string) => fireEvent.click(await row(name));
  /** The one row chosen. */
  const chosen = () => screen.getAllByRole('treeitem').filter((item) => item.getAttribute('aria-selected') === 'true')
    .map((item) => item.getAttribute('aria-label')).join(' + ');
  const sent = () => grid.props!.extraParams;
  const title = () => screen.getByTestId('knowledge-context').textContent;
  /** The grid writes its search in the address, in the entry it is on. */
  const search = (q: string) => act(() => {
    const sp = new URLSearchParams(grid.search);
    if (q) sp.set('q', q); else sp.delete('q');
    (grid.navigate as any)({ search: sp.toString() }, { replace: true });
  });
  const list = async (url: string, ready = 'Réseau') => {
    const view = renderPage(url);
    await row(ready);
    return view;
  };

  it('opens on every library when the address names none', async () => {
    await list('/knowledge');
    expect(chosen()).toBe(ALL);
    expect(sent()).toEqual({});
  });

  it('lists a library whole: its folders and its unfiled documents', async () => {
    await list('/knowledge?library=documents');
    expect(chosen()).toBe('Documents');
    expect(sent()).toEqual({ library_id: 'lib-docs' });
    act(() => grid.props!.onTotalChange(12));
    expect(title()).toContain(`Documents · ${instance.t('libraries.documentCount', { count: 12 })}`);
    expect(column('library_key').unused).toBe(true);
    expect(column('folder_key').unused).toBeUndefined();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('opens the library it chooses and closes the other one, while its arrow opens without choosing', async () => {
    await list('/knowledge?library=documents');
    const arrow = (await row('Service Desk Docs')).querySelector('[data-toggle]')!;
    fireEvent.click(arrow);
    expect(await row('Consignes')).toBeInTheDocument();
    expect(screen.queryByRole('treeitem', { name: 'Réseau' })).toBeNull();
    expect(sent()).toEqual({ library_id: 'lib-docs' });

    await choose('Service Desk Docs');
    expect(chosen()).toBe('Service Desk Docs');
    expect(sent()).toEqual({ library_id: 'lib-sd' });
    expect(await row('Consignes')).toBeInTheDocument();
  });

  it('lists the unfiled documents of a library, and says so when there are none', async () => {
    await list('/knowledge');
    await choose(UNFILED);
    expect(chosen()).toBe(UNFILED);
    expect(sent()).toEqual({ library_id: 'lib-docs', root_folder: '1' });
    expect(title()).toContain(`Documents / ${UNFILED}`);
    expect(render(grid.props!.emptyState).container.textContent).toContain(instance.t('empty.unfiled'));
  });

  it('lists a folder with those under it', async () => {
    await list('/knowledge');
    await choose('Exploitation');
    expect(chosen()).toBe('Exploitation');
    expect(sent()).toEqual({ library_id: 'lib-docs', folder_id: 'fld-ops', include_subfolders: '1' });
    expect(title()).toContain('Documents / Exploitation');
  });

  it('lists every library, with the library column', async () => {
    await list('/knowledge');
    await choose(ALL);
    expect(chosen()).toBe(ALL);
    expect(sent()).toEqual({});
    expect(column('library_key').unused).toBe(false);
    // `hide` would undo the person's own choice each time the page hands its columns to the grid.
    expect(column('library_key').hide).toBeUndefined();
    // The library stays open in the tree.
    expect(await row('Réseau')).toBeInTheDocument();
  });

  it.each([
    ['/knowledge?library=documents', 'Documents', { library_id: 'lib-docs' }],
    ['/knowledge?library=documents&allLibraries=0&folder_id=fld-save', 'Sauvegardes', { library_id: 'lib-docs', folder_id: 'fld-save', include_subfolders: '1' }],
    ['/knowledge?folder_id=fld-net', 'Réseau', { library_id: 'lib-docs', folder_id: 'fld-net', include_subfolders: '1' }],
    ['/knowledge?allLibraries=1', ALL, {}],
    ['/knowledge?library=documents&allLibraries=1&folder_id=fld-net', ALL, {}],
    ['/knowledge?library=gone&folder_id=fld-net', 'Documents', { library_id: 'lib-docs' }],
    ['/knowledge?library=documents&folder_id=fld-gone', 'Documents', { library_id: 'lib-docs' }],
  ])('leads an address already written to its row: %s', async (url, name, params) => {
    await list(url);
    await waitFor(() => expect(chosen()).toBe(name));
    expect(sent()).toEqual(params);
  });

  it('goes to every library on the first letter, then back to the folder that was open', async () => {
    scope.value = 'my';
    await list('/knowledge?library=documents&folder_id=fld-save');
    await waitFor(() => expect(chosen()).toBe('Sauvegardes'));
    search('s');
    expect(chosen()).toBe(ALL);
    expect(title()).toContain(ALL);
    expect(sent()).toEqual({ ownerUserId: 'user-1' });
    await column('status').filterParams.getValues({ context: { getQueryState: () => ({ q: 's', extraParams: sent() }) } });
    expect(get.mock.lastCall).toEqual(['/knowledge/filter-values', { params: { fields: 'status', ownerUserId: 'user-1', q: 's' } }]);
    search('');
    expect(chosen()).toBe('Sauvegardes');
  });

  it('narrows the search to the place chosen meanwhile, keeps it on another text, and stays there once emptied', async () => {
    await list('/knowledge?library=documents&folder_id=fld-save');
    search('sauv');
    await choose('Réseau');
    expect(chosen()).toBe('Réseau');
    expect(new URLSearchParams(grid.search).get('q')).toBe('sauv');
    expect(sent()).toMatchObject({ folder_id: 'fld-net' });
    search('sauve');
    expect(chosen()).toBe('Réseau');
    search('');
    expect(chosen()).toBe('Réseau');
    // The next search starts on every library again.
    search('n');
    expect(chosen()).toBe(ALL);
    // Every library, chosen during a search, is a choice too.
    await choose(ALL);
    search('');
    expect(chosen()).toBe(ALL);
  });

  it('gives a document the whole view, which its way back opens again', async () => {
    await list('/knowledge?library=documents&folder_id=fld-save');
    search('sauv');
    await choose('Réseau');
    act(() => grid.props!.onQueryStateChange({ sort: 'title:ASC', q: 'sauv', filterModel: {} }));
    const cell = render(<MemoryRouter>{React.createElement(column('title').cellRenderer, { value: 'x', data: DOC })}</MemoryRouter>);
    const href = cell.container.querySelector('a')!.getAttribute('href')!;
    expect(href).toMatch(/^\/knowledge\/DOC-1\?/);
    cell.unmount();
    act(() => grid.navigate!(`/knowledge${href.slice(href.indexOf('?'))}`));
    await waitFor(() => expect(chosen()).toBe('Réseau'));
    expect(new URLSearchParams(grid.search).get('q')).toBe('sauv');
  });

  it('opens the list again on the address Back returns to, and keeps it while places are chosen', async () => {
    await list('/knowledge?library=documents');
    await choose('Réseau');
    search('sauv');
    expect(grid.mounts).toBe(1);
    act(() => grid.navigate!(-1));
    expect(chosen()).toBe('Documents');
    expect(grid.mounts).toBe(2);
  });

  /** The grid as it stands with these column filters, also written in the address. */
  const filterBy = (filterModel: Record<string, unknown>) => {
    const setFilterModel = vi.fn();
    act(() => {
      grid.props!.onGridApiReady({ setFilterModel });
      grid.props!.onQueryStateChange({ sort: 'updated_at:DESC', q: new URLSearchParams(grid.search).get('q') ?? '', filterModel });
      const sp = new URLSearchParams(grid.search);
      sp.set('filters', JSON.stringify(filterModel));
      (grid.navigate as any)({ search: sp.toString() }, { replace: true });
    });
    return setFilterModel;
  };
  const addressFilters = () => JSON.parse(new URLSearchParams(grid.search).get('filters') ?? 'null');
  const status = { filterType: 'set', values: ['draft'] };
  const library_key = { filterType: 'set', values: ['service-desk-docs'] };
  const folder_key = { filterType: 'set', values: ['Consignes'] };

  it('drops the library and folder filters when a place is chosen, keeps the others, and Back gives them again', async () => {
    await list('/knowledge?library=documents&allLibraries=1');
    const setFilterModel = filterBy({ status, library_key, folder_key });
    expect(setFilterModel).not.toHaveBeenCalled();
    // The grid writes its filters in the address it is on: they change once the place has.
    let placeThen: string | null = null;
    setFilterModel.mockImplementation(() => { placeThen = new URLSearchParams(grid.search).get('allLibraries'); });
    await choose('Documents');
    expect(chosen()).toBe('Documents');
    expect(addressFilters()).toEqual({ status });
    expect(setFilterModel.mock.calls).toEqual([[{ status }]]);
    expect(placeThen).toBe('0');
    act(() => grid.navigate!(-1));
    expect(chosen()).toBe(ALL);
    expect(addressFilters()).toEqual({ status, library_key, folder_key });
    expect(setFilterModel).toHaveBeenCalledTimes(1);
  });

  it('keeps a filter set after a click on the place already chosen', async () => {
    await list('/knowledge?library=documents&allLibraries=0');
    await choose('Documents');
    const setFilterModel = filterBy({ folder_key });
    expect(addressFilters()).toEqual({ folder_key });
    expect(setFilterModel).not.toHaveBeenCalled();
    await choose('Documents');
    expect(addressFilters()).toBeNull();
    expect(setFilterModel.mock.calls).toEqual([[{}]]);
  });

  it('drops the library filter of a search when the emptied field goes back to a library, whose column is hidden', async () => {
    await list('/knowledge?library=documents');
    search('s');
    const setFilterModel = filterBy({ status, library_key, folder_key });
    search('');
    expect(chosen()).toBe('Documents');
    expect(setFilterModel.mock.calls).toEqual([[{ status, folder_key }]]);
  });

  it('creates in the chosen folder, and from every library in the first one the person writes', async () => {
    get.mockImplementation(async (url: string, config?: any) => {
      if (url === '/knowledge-libraries') return { data: LIBRARIES.map((lib) => ({ ...lib, can_write: lib.id !== 'lib-docs' })) } as any;
      if (url === '/knowledge-folders/tree') return { data: { items: TREES[config.params.library_id] ?? [] } } as any;
      return { data: {} } as any;
    });
    await list('/knowledge?library=service-desk-docs&folder_id=fld-kb', 'Consignes');
    const create = () => fireEvent.click(screen.getByRole('button', { name: frKnowledge.actions.newDocument }));
    create();
    expect(grid.search).toBe('?library=service-desk-docs&folder_id=fld-kb');
    act(() => grid.navigate!('/knowledge?allLibraries=1'));
    create();
    expect(grid.search).toBe('?library=service-desk-docs');
  });

  const transfer = () => {
    const data = new Map<string, string>();
    return { setData: (type: string, value: string) => data.set(type, value), get types() { return [...data.keys()]; }, effectAllowed: '', dropEffect: '' };
  };
  /** Drags the row's handle (a document) or a folder of the tree onto a row; whether the row takes it. */
  const drag = async (source: string | Record<string, unknown>, target: string) => {
    const dataTransfer = transfer();
    let from: HTMLElement;
    if (typeof source === 'string') from = await row(source);
    else {
      const handle = render(
        <ThemeProvider theme={createAppTheme('light')}>{React.createElement(column('item_ref') && grid.columns[0].cellRenderer, { data: source })}</ThemeProvider>,
      );
      from = handle.container.querySelector('[draggable="true"]') as HTMLElement;
    }
    fireEvent.dragStart(from, { dataTransfer });
    const to = await row(target);
    const taken = !fireEvent.dragOver(to, { dataTransfer });
    fireEvent.drop(to, { dataTransfer });
    fireEvent.dragEnd(from, { dataTransfer });
    return taken;
  };

  it('moves a document at once onto a folder or the unfiled ones of its library', async () => {
    await list('/knowledge');
    expect(await drag(DOC, 'Exploitation')).toBe(true);
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/knowledge/bulk-move', { ids: ['doc-1'], target_library_id: 'lib-docs', target_folder_id: 'fld-ops' }));
    expect(await drag(DOC, UNFILED)).toBe(true);
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/knowledge/bulk-move', { ids: ['doc-1'], target_library_id: 'lib-docs', target_folder_id: null }));
    expect(await drag(DOC, 'Réseau')).toBe(false);
    expect(await drag(DOC, 'Documents')).toBe(false);
    expect(await drag(DOC, ALL)).toBe(false);
  });

  it('asks in the move window before a document goes to another library, on the folder it was dropped on', async () => {
    await list('/knowledge?allLibraries=1');
    expect(await drag(DOC, 'Service Desk Docs')).toBe(true);
    expect(moves.documents).toMatchObject({ open: true, selectedRows: [DOC], initialTargetLibraryId: 'lib-sd', initialTargetFolderId: null });
    fireEvent.click((await row('Service Desk Docs')).querySelector('[data-toggle]')!);
    expect(await drag(DOC, 'Consignes')).toBe(true);
    expect(moves.documents).toMatchObject({ open: true, initialTargetLibraryId: 'lib-sd', initialTargetFolderId: 'fld-kb' });
    expect(await drag(DOC, 'Modèles')).toBe(false);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('takes nothing dragged into the managed documents, and lets a document out of them', async () => {
    await list('/knowledge');
    expect(await drag(DOC, 'Documents managés')).toBe(false);
    expect(await drag('Réseau', 'Documents managés')).toBe(false);
    expect(await drag({ ...DOC, library_id: 'lib-managed' }, 'Documents')).toBe(true);
  });

  it('grays out the handle and Move for a managed document, which Delete still explains', async () => {
    await list('/knowledge');
    const managed = { ...DOC, is_managed_integrated_document: true };
    const handle = render(
      <ThemeProvider theme={createAppTheme('light')}>{React.createElement(grid.columns[0].cellRenderer, { data: managed })}</ThemeProvider>,
    );
    expect(handle.container.querySelector('[draggable="true"]')).toBeNull();
    const move = () => screen.getByRole('button', { name: instance.t('actions.moveCount', { count: 1 }) });
    act(() => grid.props!.onSelectionChanged([DOC]));
    expect(move()).toBeEnabled();
    act(() => grid.props!.onSelectionChanged([managed]));
    expect(move()).toBeDisabled();
    // The delete window names the documents kept, and why.
    expect(screen.getByTestId('delete-selected')).toBeEnabled();
  });

  it('moves a folder inside its library, never under itself, and asks for another library', async () => {
    await list('/knowledge?library=documents&folder_id=fld-save');
    await row('Sauvegardes');
    expect(await drag('Exploitation', 'Sauvegardes')).toBe(false);
    expect(await drag('Exploitation', UNFILED)).toBe(false);
    expect(await drag('Sauvegardes', UNFILED)).toBe(true);
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/knowledge-folders/fld-save/move', { target_library_id: 'lib-docs', target_folder_id: null }));
    expect(chosen()).toBe('Sauvegardes');
    expect(await drag('Réseau', 'Service Desk Docs')).toBe(true);
    expect(moves.folder).toMatchObject({ open: true, folder: { id: 'fld-net', library_id: 'lib-docs', library_name: 'Documents' }, initialTargetLibraryId: 'lib-sd' });
    vi.mocked(api.post).mockClear();
    act(() => moves.folder!.onConfirm({ target_library_id: 'lib-sd', target_folder_id: null }));
    await waitFor(() => expect(new URLSearchParams(grid.search).get('library')).toBe('service-desk-docs'));
    expect(new URLSearchParams(grid.search).get('folder_id')).toBe('fld-net');
  });

  it('keeps a move across libraries to those who administer them', async () => {
    auth.level = 'member';
    await list('/knowledge');
    expect(await drag(DOC, 'Service Desk Docs')).toBe(false);
    expect(await drag('Réseau', 'Service Desk Docs')).toBe(false);
    expect(await drag(DOC, 'Exploitation')).toBe(true);
  });

  it('gives a reader the tree without an action, nor anything to drag', async () => {
    auth.level = 'reader';
    get.mockImplementation(async (url: string, config?: any) => {
      if (url === '/knowledge-libraries') return { data: LIBRARIES.map((lib) => ({ ...lib, can_write: false, can_manage: false })) } as any;
      if (url === '/knowledge-folders/tree') return { data: { items: TREES[config.params.library_id] ?? [] } } as any;
      return { data: {} } as any;
    });
    await list('/knowledge?library=documents&folder_id=fld-net');
    expect(within(screen.getByRole('tree')).queryAllByRole('button', { hidden: true })).toEqual([]);
    expect(screen.queryByRole('button', { name: frKnowledge.libraries.newLibrary })).toBeNull();
    expect((await row('Réseau')).getAttribute('draggable')).toBe('false');
    expect(grid.columns.some((col) => col.colId === '__drag__')).toBe(false);
  });

  it('offers the types on the templates library, to an administrator', async () => {
    await list('/knowledge?library=templates', 'Modèles');
    expect(screen.getByRole('button', { name: frKnowledge.actions.manageTypes })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: frKnowledge.libraries.manage })).toBeNull();
  });
});
