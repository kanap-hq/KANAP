import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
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

const auth = vi.hoisted(() => ({ level: 'admin' as 'admin' | 'reader' }));
const scope = vi.hoisted(() => ({ value: 'all' as 'all' | 'my' | 'team', set: vi.fn() }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_area: string, level: string) => auth.level === 'admin' || level === 'reader',
    profile: { id: 'user-1' },
  }),
}));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'fr' }));
vi.mock('../../hooks/useGridScopePreference', () => ({ useGridScopePreference: () => [scope.value, scope.set] }));
vi.mock('./components/FolderTreePanel', () => ({ default: () => <div data-testid="folder-tree" />, ROOT_FOLDER_DROP_TARGET: '__root__' }));
vi.mock('./components/KnowledgeMoveDialog', () => ({ default: () => null }));
vi.mock('./components/KnowledgeFolderMoveDialog', () => ({ default: () => null }));
vi.mock('./components/KnowledgeTypesManager', () => ({ default: () => null }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: () => null }));
const grid = vi.hoisted(() => ({ columns: [] as any[], props: null as null | Record<string, any>, navigate: null as null | ((to: string) => void) }));
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: any) => {
    grid.columns = props.columns;
    grid.props = props;
    grid.navigate = useNavigate();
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

  it('shows the shipped libraries in French in the library bar, tenant libraries as named', async () => {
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
    fireEvent.click(await screen.findByText(frKnowledge.libraries.manage));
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

  it('searches every library and folder, then gives back the folder that was open', async () => {
    scope.value = 'my';
    const folder = '/knowledge?library=documents&allLibraries=0&folder_id=fld-1';
    // As the grid sends them: the page's parameters, then those of a search.
    const sent = (q: string) => JSON.parse(JSON.stringify({ ...grid.props!.extraParams, ...(q ? grid.props!.searchParams(q) : {}) }));
    const allLibraries = () => screen.getByRole('checkbox', { name: frKnowledge.scope.allLibraries });
    const open = { ownerUserId: 'user-1', library_id: 'lib-docs', folder_id: 'fld-1' };
    renderPage(folder);
    await screen.findByTestId('folder-tree');
    expect(sent('')).toEqual(open);

    act(() => grid.navigate!(`${folder}&q=DOC-110`));
    expect(sent('DOC-110')).toEqual({ ownerUserId: 'user-1' });
    expect(screen.queryByTestId('folder-tree')).toBeNull();
    expect(allLibraries()).toBeChecked();
    expect(allLibraries()).toBeDisabled();
    expect(column('library_key').hide).toBe(false);
    expect(column('folder_key').hide).toBeUndefined();
    await column('status').filterParams.getValues({ context: { getQueryState: () => ({ q: 'DOC-110', extraParams: grid.props!.extraParams }) } });
    expect(JSON.parse(JSON.stringify(get.mock.lastCall))).toEqual(['/knowledge/filter-values', { params: { fields: 'status', ownerUserId: 'user-1', q: 'DOC-110' } }]);

    act(() => grid.navigate!(folder));
    expect(sent('')).toEqual(open);
    expect(screen.getByTestId('folder-tree')).toBeInTheDocument();
    expect(allLibraries()).not.toBeChecked();
    expect(allLibraries()).toBeEnabled();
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
    fireEvent.click(await screen.findByText(frKnowledge.libraries.manage));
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
