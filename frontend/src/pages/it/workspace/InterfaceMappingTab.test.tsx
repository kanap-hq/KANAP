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
  getFlow: vi.fn(async () => ({ legs: [], deliveries: [], middleware: [], contributions: [], complex_edits: false, singlePath: true })),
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


  it('opens the entire message even with multiple routes and inactive rules', async () => {
    const { interfacesApi } = await import('../../../api/endpoints/interfaces');
    const { getFlow } = await import('../components/interface-flow/flow');
    const target = (id: string, title: string) => ({ id, title, mapping_set_id: 'set-1', output_leg_id: id === 'other' ? 'b' : 'a' });
    const rules = [target('one', 'First rule'), target('two', 'Second rule'), target('other', 'Another output')];
    vi.mocked(getFlow).mockResolvedValueOnce({
      legs: ['a','b'].map(id => ({ id, leg_type: 'direct', target_name: id.toUpperCase() })),
      deliveries: [{ output_leg_id: 'a' }, { output_leg_id: 'b' }], rules, middleware: [], contributions: [],
      messages: { items: [{ id: 'set-1', name: 'Employee', rule_count: 4 }], links: ['a','b'].map(output_leg_id =>
        ({ mapping_set_id: 'set-1', output_leg_id, interface_instance_id: null })) },
    } as never);
    vi.mocked(interfacesApi.listMappingRules).mockResolvedValueOnce({ items: [...rules, target('retired', 'Retired rule')].map(r => ({
      ...r, group_id: 'group-1', source_bindings: [], target_bindings: [{ path: 'name' }], field_legs: { source: [], target: [r.output_leg_id] },
      lifecycle: r.id === 'retired' ? 'retired' : 'active', operation_kind: 'default',
    })) } as never);
    const clear = vi.fn();
    render(<ThemeProvider theme={createAppTheme('light')}><KanapDialogProvider>
      <InterfaceMappingTab outputId="a" onRuleClose={clear} canManage={false} interfaceId="int-1" data={null} />
    </KanapDialogProvider></ThemeProvider>);
    expect(await screen.findByText('First rule')).toBeInTheDocument();
    expect(screen.getByText('Second rule')).toBeInTheDocument();
    expect(screen.getByText('Another output')).toBeVisible();
    expect(screen.getByText('Retired rule')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Employee' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Employee', pressed: true })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers creation without a technical default and shows both empty groups in a new message', async () => {
    const { getFlow } = await import('../components/interface-flow/flow');
    const { interfacesApi } = await import('../../../api/endpoints/interfaces');
    const graph = { complex_edits: true, legs: [], deliveries: [], middleware: [], contributions: [] };
    vi.mocked(getFlow).mockResolvedValueOnce({ ...graph, messages: { items: [], links: [] } } as never);
    const renderTab = (name: string) => <ThemeProvider theme={createAppTheme('light')}><KanapDialogProvider>
      <InterfaceMappingTab messageId={name} canManage interfaceId="int-1" data={null} />
    </KanapDialogProvider></ThemeProvider>;
    const { rerender } = render(renderTab(''));
    expect(await screen.findByText('Create a message')).toBeVisible();
    expect(screen.queryByText('Default')).toBeNull();
    vi.mocked(getFlow).mockResolvedValueOnce({ ...graph, messages: {
      items: [{ id: 'msg', name: 'Return goods', rule_count: 0 }], links: [],
    } } as never);
    vi.mocked(interfacesApi.listMappingGroups).mockResolvedValueOnce({
      items: ['Head','Item'].map((title, order_index) => ({ id: title, title, order_index })),
    } as never);
    rerender(renderTab('msg'));
    expect(await screen.findByRole('heading', { name: 'Return goods' })).toBeVisible();
    expect(screen.getByText('Header')).toBeVisible();
    expect(screen.getByText('Line')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Add rule .* Line/ }));
    const rule = within(await screen.findByRole('dialog'));
    expect(rule.queryByLabelText(i18n.t('it:workspace.interface.exchange.output'))).toBeNull();
    expect(rule.queryByLabelText(i18n.t('it:workspace.interface.exchange.place'))).toBeNull();
    expect(rule.queryByLabelText(i18n.t('it:workspace.interface.mapping.columns.legScope'))).toBeNull();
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
