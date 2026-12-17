import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import ConnectionWorkspacePage from './ConnectionWorkspacePage';
import { CONNECTION_ID, LINKS, LINKS_WITH_UNUSED, LINKS_WITHOUT_HALF_INTERFACE, PRIVATE_BINDING_ID, PRIVATE_LINK_ID, UUID, WITHHELD } from './components/connection-interface-links/connectionInterfaceLinks.testData';

const apiGet = vi.hoisted(() => vi.fn());
const apiDelete = vi.hoisted(() => vi.fn());
const apiPatch = vi.hoisted(() => vi.fn());
const features = vi.hoisted(() => ({ interfaceTargetModel: true }));

vi.mock('../../api', () => ({ default: { get: apiGet, patch: apiPatch, post: vi.fn(), delete: apiDelete } }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features }, isLoading: false }) }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => ({ data: undefined }) }));
vi.mock('../../hooks/useItOpsEnumOptions', () => {
  const value = {
    settings: { connectionTypes: [{ code: 'https', label: 'HTTPS' }], entities: [] },
    byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }], dataClass: [] },
    labelFor: (_field: string, code: string) => code,
  };
  return { default: () => value };
});
vi.mock('../../hooks/useModuleItemNav', () => ({
  useConnectionItemNav: () => ({ total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: vi.fn() }) }));
vi.mock('../../components/workspace/SendLinkButton', () => ({ default: () => null }));
vi.mock('../../components/EntityKnowledgePanel', () => ({ default: () => null }));
vi.mock('../../components/MarkdownEditor', () => ({ default: () => null }));
vi.mock('../../components/fields/MultiChoiceField', () => ({ default: () => null }));
vi.mock('./workspace/ConnectionEndpointPicker', () => ({ default: () => null }));
vi.mock('./workspace/ConnectionProtocolsTable', () => ({ default: () => null }));
// The dialog's own reading is tested apart: here it only says a link was written.
vi.mock('./workspace/ConnectionLinkInterfacesDialog', () => ({
  default: (props: { open: boolean; onLinked: (count: number) => void }) => (
    props.open ? <button type="button" onClick={() => props.onLinked(1)}>linked in the dialog</button> : null
  ),
}));
vi.mock('./workspace/ConnectionPathTab', () => ({ default: () => null }));
vi.mock('./workspace/ConnectionPropertiesDrawer', () => ({
  default: (props: { derivedInterfaceCount: number | null; derivedAvailable: boolean; onLifecycleChange: (next: string) => void }) => (
    <div>
      <div data-testid="drawer">{`count:${String(props.derivedInterfaceCount)} available:${String(props.derivedAvailable)}`}</div>
      <button type="button" onClick={() => props.onLifecycleChange('retired')}>retire</button>
    </div>
  ),
}));
vi.mock('./workspace/ConnectionMetadataBar', () => ({ default: () => null }));
vi.mock('../portfolio/workspace/PortfolioDetailWorkspaceShell', () => ({
  default: (props: { title?: string; actions?: React.ReactNode; properties?: React.ReactNode; children?: React.ReactNode }) => (
    <div>
      <h1>{props.title}</h1>
      <header>{props.actions}</header>
      <aside>{props.properties}</aside>
      <main>{props.children}</main>
    </div>
  ),
}));

const CONNECTION = {
  id: CONNECTION_ID, connection_reference: 'CONN-4', name: 'App to DB', description: null, topology: 'server_to_server',
  source_asset_id: null, source_entity_code: null, destination_asset_id: null, destination_entity_code: null,
  source_server: null, destination_server: null, servers: [], protocol_codes: ['https'], protocols: [{ code: 'https', port_override: null }],
  lifecycle: 'active', criticality: '', data_class: '', contains_pii: false, risk_mode: 'derived',
  effective_criticality: 'high', effective_data_class: 'internal', effective_contains_pii: false,
  derived_interface_count: 2, derived_interface_instance_count: 4, derived_usage_count: 4, derived_link_count: 2,
  derived_counts_withheld: false, legs: [], created_at: '2026-12-01T08:00:00.000Z', updated_at: '2026-12-01T08:00:00.000Z',
};
const WITHHELD_CONNECTION = {
  ...CONNECTION, derived_interface_count: null, derived_interface_instance_count: null, derived_usage_count: null,
  derived_link_count: null, derived_counts_withheld: true,
};
const HISTORICAL_ROW = {
  id: PRIVATE_LINK_ID, binding_id: PRIVATE_BINDING_ID, interface_id: '6a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c01',
  interface_reference: 'INT-1', interface_code: 'ORDERS', interface_name: 'Orders', environment: 'prod', leg_type: 'direct',
  source_endpoint: null, target_endpoint: null, pattern: '', binding_status: 'enabled', interface_criticality: 'high',
  interface_data_class: 'internal', interface_contains_pii: false,
};

function InterfaceTab() {
  const { id, tab } = useParams();
  return <p>{`interface ${id} ${tab}`}</p>;
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[`/it/connections/${CONNECTION_ID}/overview`]}>
            <Routes>
              <Route path="/it/connections/:id/:tab" element={<ConnectionWorkspacePage />} />
              <Route path="/it/interfaces/:id/:tab" element={<InterfaceTab />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function answer(record: unknown, links: () => Promise<unknown>) {
  apiGet.mockImplementation(async (url: string) => {
    if (url === `/connections/${CONNECTION_ID}`) return { data: record };
    if (url === `/connections/${CONNECTION_ID}/interface-links`) return { data: await links() };
    return { data: { items: [] } };
  });
}

const callsTo = (url: string) => apiGet.mock.calls.filter((call) => call[0] === url);
const usageReads = () => callsTo(`/connections/${CONNECTION_ID}/interface-links`)
  .filter((call) => (call[1] as { params?: { view?: string } } | undefined)?.params?.view === 'usages').length;
// Label and text queries: role queries over the whole tab are too slow for jsdom.
const deleteDialog = async (name = 'Delete') => {
  fireEvent.click(screen.getAllByLabelText(name)[0]);
  return waitFor(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) throw new Error('no dialog yet');
    return dialog as HTMLElement;
  });
};
const confirmButton = (dialog: HTMLElement, name = 'Delete') =>
  within(dialog).getAllByText(name).map((node) => node.closest('button')!).find(Boolean)!;

describe('ConnectionWorkspacePage, interface links by usage', () => {
  beforeEach(async () => {
    apiGet.mockReset();
    apiDelete.mockReset();
    apiPatch.mockReset();
    features.interfaceTargetModel = true;
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('model closed: the calls, table and delete message of today', async () => {
    features.interfaceTargetModel = false;
    answer({ ...CONNECTION, derived_interface_count: 1 }, async () => ({ items: [HISTORICAL_ROW] }));
    renderPage();
    expect((await screen.findAllByText('PROD')).length).toBeGreaterThan(0);
    expect(callsTo(`/connections/${CONNECTION_ID}`)).toEqual([[`/connections/${CONNECTION_ID}`, { params: { include: 'legs' } }]]);
    expect(callsTo(`/connections/${CONNECTION_ID}/interface-links`)).toEqual([[`/connections/${CONNECTION_ID}/interface-links`]]);
    expect(screen.queryByText(/Shared configuration/)).toBeNull();
    expect(screen.getByTestId('drawer')).toHaveTextContent('count:1 available:true');
    const dialog = await deleteDialog();
    expect(within(dialog).getByText(
      'This will permanently delete this connection and unlink it from 1 interface binding. The interfaces themselves are not deleted.',
    )).toBeInTheDocument();
  });

  it('lists each link with its usages: a private one to unlink, a shared one read only, QA on Prod marked', async () => {
    answer(CONNECTION, async () => LINKS);
    renderPage();
    expect(await screen.findByText('Shared configuration · half-interface Orders extract (Extract) · 3 usages')).toBeInTheDocument();
    expect(callsTo(`/connections/${CONNECTION_ID}`)[0][1]).toEqual({ params: { include: 'legs', view: 'usages' } });
    expect(callsTo(`/connections/${CONNECTION_ID}/interface-links`)[0][1]).toEqual({ params: { view: 'usages' }, signal: expect.any(AbortSignal) });
    expect(screen.getByText('Linked interfaces (2)')).toBeInTheDocument();
    // One instance named, the others by their attachment; the QA instance on the EAI's Prod deployment is marked.
    expect(screen.getByText('North')).toBeInTheDocument();
    expect(screen.getByText('South')).toBeInTheDocument();
    // The QA instance runs on two Prod deployments: each is marked.
    expect(screen.getAllByLabelText('Environment QA, uses this Prod deployment')).toHaveLength(2);
    expect(screen.getAllByText('EAI · Prod')).toHaveLength(1);
    // Only the private link unlinks; the shared one leads to the Environments tab of its interface.
    expect(screen.getAllByLabelText('Unlink interface binding')).toHaveLength(1);
    expect(screen.getAllByLabelText("Change in the interface's Environments tab")).toHaveLength(3);
    // The risk derivation stays one line per interface.
    const derivation = screen.getByText('Risk derivation (2 interfaces)').parentElement!.parentElement!;
    expect(derivation.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(UUID);
    expect(screen.getByTestId('drawer')).toHaveTextContent('count:2 available:true');

    const dialog = await deleteDialog();
    expect(await within(dialog).findByText(
      'This will permanently delete this connection and unlink it from 4 interface usages (2 interfaces). The interfaces themselves are not deleted.',
    )).toBeInTheDocument();
    await waitFor(() => expect(confirmButton(dialog)).toBeEnabled());
  });

  it('withdraws the risk sources and their count on a refused read even when the connection still holds a count', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    answer(CONNECTION, async () => LINKS);
    renderPage(client);
    await screen.findByText('Risk derivation (2 interfaces)');
    expect(screen.getByTestId('drawer')).toHaveTextContent('count:2 available:true');
    fireEvent.click(screen.getByText('Link existing'));
    await screen.findByText('linked in the dialog');
    answer(CONNECTION, async () => { throw { response: { status: 403, data: { code: 'MODULE_RIGHT_REQUIRED' } } }; });
    await act(async () => { await client.invalidateQueries({ queryKey: ['connection-interface-links'] }); });
    await waitFor(() => expect(screen.getByTestId('drawer')).toHaveTextContent('count:null available:false'));
    expect(document.body).not.toHaveTextContent('Orders');
    expect(document.body).not.toHaveTextContent('Risk derivation');
    expect(screen.queryByText('linked in the dialog')).toBeNull();
    expect(document.querySelectorAll('table')).toHaveLength(0);
  });

  it('unlinks a private link by its binding and opens a shared usage on its interface Environments tab', async () => {
    answer(CONNECTION, async () => LINKS);
    apiDelete.mockResolvedValue({ data: {} });
    renderPage();
    fireEvent.click(await screen.findByLabelText('Unlink interface binding'));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith(`/interface-bindings/${PRIVATE_BINDING_ID}/connection-links/${PRIVATE_LINK_ID}`));
    // The links are read again by their usages after the unlink, then after a link written in the dialog.
    await waitFor(() => expect(usageReads()).toBe(2));
    fireEvent.click(screen.getByText('Link existing'));
    fireEvent.click(await screen.findByText('linked in the dialog'));
    await waitFor(() => expect(usageReads()).toBe(3));
    // The last 'Stock' is in the links table (the risk derivation lists it first).
    const stock = screen.getAllByText('Stock');
    fireEvent.click(stock[stock.length - 1]);
    expect(await screen.findByText('interface INT-2 environments')).toBeInTheDocument();
  });

  it('names a shared configuration no instance uses, on a line with nothing to do', async () => {
    answer(CONNECTION, async () => LINKS_WITH_UNUSED);
    renderPage();
    expect(await screen.findByText('Shared configuration · half-interface Stock load (Load) · unused')).toBeInTheDocument();
    expect(screen.getAllByLabelText("Change in the interface's Environments tab")).toHaveLength(3);
    expect(screen.queryByText(/0 usages/)).toBeNull();
  });

  it('without the half-interface in the answer, a shared configuration keeps its plain line', async () => {
    answer(CONNECTION, async () => LINKS_WITHOUT_HALF_INTERFACE);
    renderPage();
    expect(await screen.findByText('Shared configuration · 3 usages')).toBeInTheDocument();
    expect(screen.getByText('Shared configuration · unused')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/undefined|half-interface|\{\{/);
  });

  it('without Applications, a write keeps the counts withheld (its answer is read without view)', async () => {
    answer(WITHHELD_CONNECTION, async () => WITHHELD);
    // `PATCH /connections/:id` answers without `view`: the count of every interface, and no withheld flag.
    const { derived_interface_instance_count: _i, derived_usage_count: _u, derived_link_count: _l, derived_counts_withheld: _w, ...historical } = CONNECTION;
    apiPatch.mockResolvedValue({ data: { ...historical, lifecycle: 'retired', derived_interface_count: 2 } });
    renderPage();
    expect(await screen.findByText('Interfaces not readable with your access.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('retire'));
    await waitFor(() => expect(apiPatch).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('drawer')).toHaveTextContent('count:null available:false'));
  });

  it('without Applications: not readable, never none, and nothing counted', async () => {
    answer(WITHHELD_CONNECTION, async () => WITHHELD);
    renderPage();
    expect(await screen.findByText('Interfaces not readable with your access.')).toBeInTheDocument();
    expect(screen.queryByText(/No interface bindings/)).toBeNull();
    expect(screen.queryByText(/Link existing/)).toBeNull();
    expect(screen.getByText('Linked interfaces')).toBeInTheDocument();
    expect(screen.getByTestId('drawer')).toHaveTextContent('count:null available:false');
    const dialog = await deleteDialog();
    expect(await within(dialog).findByText(
      'This will permanently delete this connection. Interfaces not readable with your access: any links to them are removed too.',
    )).toBeInTheDocument();
  });

  it('a reading in progress or failed is never none, and closes the delete confirmation', async () => {
    answer(CONNECTION, () => new Promise(() => undefined));
    const { unmount } = renderPage();
    expect(await screen.findByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText(/No interface bindings/)).toBeNull();
    let dialog = await deleteDialog();
    expect(confirmButton(dialog)).toBeDisabled();
    unmount();

    answer(CONNECTION, async () => { throw new Error('Internal server error'); });
    renderPage();
    expect(await screen.findByText('Failed to load linked interfaces')).toBeInTheDocument();
    expect(screen.queryByText(/No interface bindings/)).toBeNull();
    expect(screen.queryByText('Internal server error')).toBeNull();
    expect(document.querySelector('table')).toBeNull();
    dialog = await deleteDialog();
    await waitFor(() => expect(confirmButton(dialog)).toBeDisabled());
  });

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    answer(CONNECTION, async () => LINKS);
    renderPage();
    expect(await screen.findByText('Configuration partagée · demi-interface Orders extract (Extraction) · 3 usages')).toBeInTheDocument();
    const headers = Array.from(document.querySelectorAll('thead th')).map((cell) => cell.textContent);
    expect(headers).toEqual(expect.arrayContaining(['Tronçon', 'Instance', 'Rattachement', 'Déploiements']));
    expect(screen.getAllByLabelText('Rattachement QA, utilise ce déploiement Prod')).toHaveLength(2);
    const dialog = await deleteDialog('Supprimer');
    expect(await within(dialog).findByText(
      "Cette connexion sera définitivement supprimée et détachée de 4 usages d'interface (2 interfaces). Les interfaces elles-mêmes ne sont pas supprimées.",
    )).toBeInTheDocument();
  });
});
