import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import FolderTreePanel from './FolderTreePanel';
import type { KnowledgePlace } from './knowledgePlace';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('react-i18next', () => {
  const t = (key: string, options?: Record<string, unknown>) => {
    const values = options ? Object.entries(options).filter(([name]) => name !== 'defaultValue') : [];
    return values.length ? `${key} ${JSON.stringify(Object.fromEntries(values))}` : key;
  };
  return {
    initReactI18next: { type: '3rdParty', init: () => undefined },
    useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  };
});
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'me' } }) }));
vi.mock('../../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));

const OPS = '11111111-1111-4111-8111-111111111111';
const EMPTY = '22222222-2222-4222-8222-222222222222';

const LIBRARIES = [
  { id: 'lib', name: 'Docs', slug: 'docs', can_write: true },
  { id: 'lib-2', name: 'Private', slug: 'private', can_write: true, is_restricted: true },
];
const onChoose = vi.fn();
const onNewLibrary = vi.fn();
const manage = vi.fn();

function renderPanel(place: KnowledgePlace = { library: 'docs', folder: null }) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <FolderTreePanel
            libraries={LIBRARIES}
            place={place}
            onChoose={onChoose}
            addressLibraryId="lib"
            canManage
            onNewLibrary={onNewLibrary}
            libraryActions={(library) => [{ label: `manage ${library.name}`, icon: <span />, onClick: () => manage(library.id) }]}
            onFoldersChanged={() => undefined}
            onFolderDrag={() => undefined}
            canDrop={() => false}
            onDrop={() => undefined}
          />
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const row = (name: string) => screen.findByRole('treeitem', { name });
/** An action of a row: it shows once the row has the focus. */
const action = async (name: string, label: string) => {
  const item = await row(name);
  act(() => item.focus());
  return within(item).getByRole('button', { name: label });
};

async function deleteFolder(name: string) {
  fireEvent.click(await action(name, 'common:buttons.delete'));
  return screen.findByRole('dialog');
}

const TREE = { items: [{ id: OPS, name: 'Ops', children: [{ id: 'night', name: 'Night' }] }, { id: EMPTY, name: 'Empty' }] };

describe('FolderTreePanel delete', () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
    api.get.mockResolvedValue({ data: TREE });
  });

  it('asks first, and a folder with subfolders gets the refusal and why, with Close only', async () => {
    api.post.mockResolvedValue({ data: { refused: [{ id: OPS, name: 'Ops', code: 'KNOWLEDGE_FOLDER_HAS_SUBFOLDERS', usages: [{ type: 'sub_folders', total: 1 }] }] } });
    renderPanel();
    const dialog = await deleteFolder('Ops');
    expect(api.post).toHaveBeenCalledWith('/knowledge-folders/delete-check', { ids: [OPS] });
    expect(dialog).toHaveTextContent('common:delete.recordTitle {"name":"Ops"}');
    expect(dialog).toHaveTextContent('errors:KNOWLEDGE_FOLDER_HAS_SUBFOLDERS');
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent).filter(Boolean)).toEqual(['buttons.close']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('confirms the delete of a folder it can delete, naming it, and deletes it', async () => {
    api.post.mockResolvedValue({ data: { refused: [] } });
    api.delete.mockResolvedValue({ data: { ok: true } });
    renderPanel();
    const dialog = await deleteFolder('Empty');
    expect(dialog).toHaveTextContent('common:delete.recordTitle {"name":"Empty"}');
    expect(dialog).toHaveTextContent('folderTree.confirmations.deleteFolder {"name":"Empty"}');
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/knowledge-folders/${EMPTY}`));
  });

  it('says what happens to the documents, and nothing about subfolders, in each language', async () => {
    for (const lang of ['en', 'fr', 'de', 'es']) {
      const knowledge = (await import(`../../../locales/${lang}/knowledge.json`)).default as any;
      const text: string = knowledge.folderTree.confirmations.deleteFolder;
      expect(text, lang).toContain('{{name}}');
      expect(text, lang).not.toMatch(/subfolder|sous-dossier|Unterordner|subcarpeta/i);
    }
  });
});

describe('FolderTreePanel tree', () => {
  beforeEach(() => {
    for (const fn of [...Object.values(api), onChoose, onNewLibrary, manage]) fn.mockReset();
    api.get.mockResolvedValue({ data: TREE });
    api.post.mockResolvedValue({ data: {} });
    api.patch.mockResolvedValue({ data: {} });
  });
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  const focused = () => document.activeElement?.getAttribute('aria-label');

  it('walks with the arrows, opens and closes with them, and chooses with Enter', async () => {
    renderPanel();
    await row('Ops');
    const docs = await row('Docs');
    expect(docs).toHaveAttribute('aria-selected', 'true');
    expect(docs).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('treeitem').filter((item) => item.tabIndex === 0)).toEqual([docs]);

    docs.focus();
    press('ArrowDown');
    expect(focused()).toBe('shared.unfiled');
    press('ArrowDown');
    expect(focused()).toBe('Ops');
    expect(await row('Ops')).toHaveAttribute('aria-expanded', 'false');
    press('ArrowRight');
    press('ArrowRight');
    expect(focused()).toBe('Night');
    expect(document.activeElement).toHaveAttribute('aria-level', '3');
    expect(onChoose).not.toHaveBeenCalled();
    press('Enter');
    expect(onChoose).toHaveBeenLastCalledWith({ library: 'docs', folder: 'night' });
    press('ArrowLeft');
    expect(focused()).toBe('Ops');
    press('ArrowLeft');
    expect(screen.queryByRole('treeitem', { name: 'Night' })).toBeNull();
    press('Home');
    expect(focused()).toBe('scope.allLibraries');
    press(' ');
    expect(onChoose).toHaveBeenLastCalledWith({ library: null, folder: null });
    press('End');
    expect(focused()).toBe('Private, libraries.restrictedAccess');
  });

  it('shows the chosen folder, the ones above it open', async () => {
    renderPanel({ library: 'docs', folder: 'night' });
    expect(await row('Night')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('treeitem').filter((item) => item.getAttribute('aria-selected') === 'true')).toHaveLength(1);
  });

  it('gives each row its actions as buttons, which do not choose the row', async () => {
    renderPanel();
    await row('Ops');
    fireEvent.click(screen.getByRole('button', { name: 'libraries.newLibrary' }));
    expect(onNewLibrary).toHaveBeenCalled();
    fireEvent.click(await action('Private, libraries.restrictedAccess', 'manage Private'));
    expect(manage).toHaveBeenCalledWith('lib-2');
    expect(within(await row('shared.unfiled')).queryAllByRole('button', { hidden: true })).toEqual([]);

    fireEvent.click(await action('Ops', 'folderTree.actions.rename'));
    const name = await screen.findByRole('textbox', { name: 'folderTree.fields.folderName' });
    expect(name).toHaveValue('Ops');
    fireEvent.change(name, { target: { value: 'Operations' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(`/knowledge-folders/${OPS}`, { name: 'Operations' }));
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('creates a folder under the row it was asked on: a library, open or not, or a folder', async () => {
    renderPanel();
    const create = async (rowName: string, label: string) => {
      fireEvent.click(await action(rowName, label));
      const dialog = await screen.findByRole('dialog');
      fireEvent.change(within(dialog).getByPlaceholderText('folderTree.fields.folderName'), { target: { value: 'New' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.create' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      return api.post.mock.lastCall;
    };
    expect(await create('Ops', 'folderTree.actions.newSubfolder')).toEqual(['/knowledge-folders', { name: 'New', parent_id: OPS, library_id: 'lib' }]);
    expect(await create('Private, libraries.restrictedAccess', 'folderTree.actions.newTopLevelFolder'))
      .toEqual(['/knowledge-folders', { name: 'New', parent_id: null, library_id: 'lib-2' }]);
  });

  it('folds and unfolds on a phone', async () => {
    renderPanel();
    await row('Ops');
    const fold = screen.getByRole('button', { name: 'libraries.label', hidden: true });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(fold);
    expect(fold).toHaveAttribute('aria-expanded', 'true');
  });
});
