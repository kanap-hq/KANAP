import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { ThemeModeProvider, createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import InterfaceMappingTab from './InterfaceMappingTab';

/** This jsdom build ships no Storage; the theme mode reads one. */
if (!window.localStorage) {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      get length() { return store.size; },
    },
  });
}

vi.mock('../components/interface-flow/flow', async importOriginal => ({
  ...await importOriginal<typeof import('../components/interface-flow/flow')>(),
  getFlow: async () => ({ legs: [], deliveries: [], middleware: [], contributions: [], complex_edits: false, singlePath: true }),
}));

vi.mock('../../../api/endpoints/interfaces', () => ({
  interfacesApi: {
    listMappingSets: vi.fn(async () => ({
      items: [{ id: 'set-1', interface_id: 'int-1', name: 'Default', is_default: true, revision_number: 1 }],
    })),
    getBindings: vi.fn(async () => ({ items: [] })),
    listMappingGroups: vi.fn(async () => ({
      items: [{ id: 'group-1', interface_id: 'int-1', mapping_set_id: 'set-1', title: 'Customer', order_index: 1 }],
    })),
    listMappingRules: vi.fn(async () => ({ items: [] })),
  },
}));

describe('InterfaceMappingTab', () => {
  it('reads every usage when opening the mappings of a restored interface', async () => {
    const { api } = await import('../../../api/client');
    const { interfacesApi } = await vi.importActual<typeof import('../../../api/endpoints/interfaces')>('../../../api/endpoints/interfaces');
    const get = vi.spyOn(api, 'get').mockResolvedValue({ items: [] });
    try {
      await interfacesApi.getBindings('int-1');
      expect(get).toHaveBeenCalledWith('/interfaces/int-1/bindings', { params: { view: 'usages' } });
    } finally {
      get.mockRestore();
    }
  });


  it('names the edit and delete buttons of each group in the group manager', async () => {
    render(
      <ThemeModeProvider>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider><InterfaceMappingTab canManage interfaceId="int-1" data={null} /></KanapDialogProvider>
        </ThemeProvider>
      </ThemeModeProvider>,
    );
    const manage = (await screen.findByText(i18n.t('it:workspace.interface.mapping.manageGroups'))).closest('button') as HTMLElement;
    await waitFor(() => expect(manage).toBeEnabled());
    fireEvent.click(manage);

    const title = await screen.findByText(i18n.t('it:workspace.interface.mapping.manageGroupsTitle'));
    const dialog = title.closest('[role="dialog"]') as HTMLElement;
    const row = within(dialog).getByText('Customer').closest('li') as HTMLElement;
    expect(within(row).getByRole('button', { name: i18n.t('common:buttons.edit') })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: i18n.t('common:buttons.delete') })).toBeInTheDocument();
  }, 15000);
});
