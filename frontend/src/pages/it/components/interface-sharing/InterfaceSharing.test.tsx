import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';

const mocks = vi.hoisted(() => ({ get: vi.fn(), preview: vi.fn(), apply: vi.fn(), model: { on: true }, admin: { on: false } }));
vi.mock('../../../../api', () => ({ default: { get: mocks.get } }));
vi.mock('../../../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../api/endpoints/interfaceChanges')>()),
  previewInterfaceChange: mocks.preview,
  applyInterfaceChange: mocks.apply,
}));
vi.mock('../../../../config/useInterfaceTargetModel', () => ({ useInterfaceTargetModel: () => mocks.model.on }));
vi.mock('../../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (_: string, level: string) => level !== 'admin' || mocks.admin.on }) }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: {}, labelFor: (_field: string, code?: string | null) => code || '' }) }));
vi.mock('../../../../components/fields/ApplicationSelect', () => ({ default: ({ label }: { label: string }) => <input aria-label={label} /> }));
vi.mock('../../../../components/history/RecordHistoryButton', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => <span data-testid="history">{`${table}:${recordId === SHARED ? 'shared' : 'other'}`}</span>,
}));

import InterfaceFlowTab from '../../workspace/InterfaceFlowTab';

const INTF = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const EXTRACT = '33333333-3333-4333-8333-333333333333';
const LOAD = '44444444-4444-4444-8444-444444444444';
const SHARED = '55555555-5555-4555-8555-555555555555';
const CANDIDATE = '66666666-6666-4666-8666-666666666666';
const MIDDLEWARE = '77777777-7777-4777-8777-777777777777';
const OWN_INSTANCE = '88888888-8888-4888-8888-888888888888';
const OTHER_INSTANCE = '99999999-9999-4999-8999-999999999999';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const leg = (id: string, leg_type: string, extra: object = {}) => ({
  id, interface_id: INTF, leg_type, from_role: 'source', to_role: 'middleware', trigger_type: 'batch', integration_pattern: 'file',
  data_format: 'csv', job_name: null, order_index: 0, ...extra,
});
const DATA = {
  id: INTF, interface_reference: 'INT-1', name: 'Orders', integration_route_type: 'via_middleware', middleware_application_ids: [MIDDLEWARE],
  source_application_id: 'app-src', source_application_name: 'ERP', target_application_id: 'app-tgt', target_application_name: 'WMS',
  legs: [leg(EXTRACT, 'extract'), leg(LOAD, 'load', { shared_leg_id: SHARED, shared_leg_name: 'Hub → WMS · Stock' })],
};
const definition = (id: string, name: string) => ({
  id, name, leg_type: 'load', side: 'target', business_application: { id: 'app-tgt', name: 'WMS' }, middleware_application: { id: MIDDLEWARE, name: 'Hub' },
  trigger_type: 'realtime', integration_pattern: 'api', data_format: 'json', job_name: null, interface_count: 2, interface_instance_count: 3,
});
const USAGES = {
  items: [
    { interface_binding_id: 'b1', interface: { id: INTF, interface_reference: 'INT-1', name: 'Orders' }, interface_instance_id: OWN_INSTANCE, interface_instance_name: null, environment: 'prod' },
    { interface_binding_id: 'b2', interface: { id: OTHER, interface_reference: 'INT-2', name: 'Returns' }, interface_instance_id: OTHER_INSTANCE, interface_instance_name: 'Nord', environment: 'prod' },
  ],
  unbound_interfaces: [],
};
const preview = (extra: object = {}) => ({
  command: {}, creates: [], updates: [], removes: [], differences: [], losses: [], gaps: [], links_to_check: [], blockers: [],
  requires_confirmation: true, fingerprint: 'fp-1',
  scope: { interface_ids: [INTF], interface_instances: [{ id: OWN_INSTANCE, interface_id: INTF, environment: 'prod' }], environments: ['prod'],
    interface_count: 1, interface_instance_count: 1, environment_count: 1 },
  ...extra,
});

let candidates: unknown[] = [];
function serve(url: string, options?: { params?: Record<string, unknown> }) {
  const data = (() => {
    if (url === '/applications') return { items: [{ id: MIDDLEWARE, name: 'Hub' }] };
    if (url === '/interface-shared-legs') return { items: options?.params?.side === 'source' && options.params.middleware_application_id === MIDDLEWARE ? candidates : [] };
    if (url === `/interface-shared-legs/${SHARED}`) return definition(SHARED, 'Hub → WMS · Stock');
    if (url === `/interface-shared-legs/${SHARED}/usages`) return USAGES;
    if (url === `/interface-shared-legs/${SHARED}/configurations`) return { items: [] };
    if (url === `/interfaces/${INTF}`) return { instances: [{ id: OWN_INSTANCE, name: null, environment: 'prod' }] };
    throw new Error(`unexpected ${url}`);
  })();
  return Promise.resolve({ data });
}

const reload = vi.fn();
function renderTab({ canManage = true, data = DATA as object } = {}) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceFlowTab canManage={canManage} data={data as never} onPatch={async () => undefined} onReplaceLegs={async () => undefined} onReload={reload} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const sharedCalls = () => mocks.get.mock.calls.filter(([url]) => String(url).startsWith('/interface-shared-legs'));
const dialog = () => screen.getByRole('dialog');
const confirmIn = async (label: string) => {
  const button = within(dialog()).getByRole('button', { name: label });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

describe('Flow tab sharing', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    mocks.get.mockImplementation(serve);
    mocks.apply.mockResolvedValue({ creates: [], updates: [], removes: [] });
    candidates = [definition(CANDIDATE, 'ERP → Hub · Orders')];
    mocks.model.on = true;
    mocks.admin.on = false;
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('keeps today\'s tab while the model is off: every leg editable, no sharing read', async () => {
    mocks.model.on = false;
    renderTab();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/applications', expect.anything()));
    expect(screen.queryByText(/Half-interface/)).toBeNull();
    expect(screen.queryByText('Make independent')).toBeNull();
    expect(screen.getAllByRole('combobox')).toHaveLength(8);
    expect(sharedCalls()).toHaveLength(0);
  });

  it('shows a shared leg read only with its two gestures, and suggests a definition without attaching it', async () => {
    renderTab();
    expect(screen.getByText('Half-interface Hub → WMS · Stock')).toBeInTheDocument();
    expect(screen.getAllByRole('combobox')).toHaveLength(5);
    expect(screen.getByText('Edit for all')).toBeInTheDocument();
    expect(screen.getByText('Make independent')).toBeInTheDocument();
    fireEvent.click(await screen.findByText('Reuse a half-interface'));
    expect(mocks.get).toHaveBeenCalledWith('/interface-shared-legs', { params: expect.objectContaining({ side: 'source', application_id: 'app-src', middleware_application_id: MIDDLEWARE }) });
    expect(within(dialog()).getByText('ERP → Hub · Orders')).toBeInTheDocument();
    expect(within(dialog()).getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(UUID);
  });

  it('names the middleware when several are declared, and offers nothing without a candidate or an application', async () => {
    const second = { ...DATA, middleware_application_ids: [MIDDLEWARE, 'mw-2'] };
    const view = renderTab({ data: second });
    expect(await screen.findByText('Reuse a half-interface via Hub')).toBeInTheDocument();
    view.unmount();
    candidates = [];
    const none = renderTab();
    await waitFor(() => expect(sharedCalls().length).toBeGreaterThan(0));
    expect(screen.queryByText(/Reuse a half-interface/)).toBeNull();
    none.unmount();
    mocks.get.mockClear();
    renderTab({ data: { ...DATA, source_application_id: '' } });
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/applications', expect.anything()));
    expect(sharedCalls()).toHaveLength(0);
  });

  it('offers nothing while the interface is being created', async () => {
    renderTab({ data: { ...DATA, id: undefined } });
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(screen.queryByText('Share this leg')).toBeNull();
    expect(sharedCalls()).toHaveLength(0);
  });

  it('reuses a chosen definition after its preview: values replaced, instances of this interface, then a reload', async () => {
    mocks.preview.mockResolvedValue(preview({ differences: [{ table: 'interface_legs', id: EXTRACT, field: 'trigger_type', before: 'batch', after: 'realtime' }] }));
    renderTab();
    fireEvent.click(await screen.findByText('Reuse a half-interface'));
    fireEvent.click(within(dialog()).getByText('ERP → Hub · Orders'));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith({ operation: 'attach_leg', interface_leg_id: EXTRACT, shared_leg_id: CANDIDATE }, expect.anything()));
    expect(await screen.findByText('Trigger type: batch → realtime')).toBeInTheDocument();
    expect(await screen.findByText('Prod instance')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(UUID);
    await confirmIn('Reuse');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({ operation: 'attach_leg', interface_leg_id: EXTRACT, shared_leg_id: CANDIDATE }, 'fp-1'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('shows a blocker of the preview and keeps the confirmation off', async () => {
    mocks.preview.mockResolvedValue(preview({ blockers: [{ code: 'INTERFACE_SHARING_CELL_MIDDLEWARE', message: 'x', params: { binding: 'b1', side: 'target' } }] }));
    renderTab();
    fireEvent.click(await screen.findByText('Reuse a half-interface'));
    fireEvent.click(within(dialog()).getByText('ERP → Hub · Orders'));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('A binding of this leg uses another middleware than the half-interface.')).toBeInTheDocument();
    expect(within(dialog()).getByRole('button', { name: 'Reuse' })).toBeDisabled();
  });

  it('shares a private leg under the proposed name', async () => {
    mocks.preview.mockResolvedValue(preview({ requires_confirmation: false }));
    renderTab();
    await screen.findByText('Hub');
    fireEvent.click(screen.getByText('Share this leg'));
    expect(within(dialog()).getByDisplayValue('ERP → Hub · Orders')).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    const command = { operation: 'promote_leg', interface_leg_id: EXTRACT, name: 'ERP → Hub · Orders' };
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(command, expect.anything()));
    expect(await screen.findByText('The leg becomes the half-interface ERP → Hub · Orders. No value shown changes.')).toBeInTheDocument();
    await confirmIn('Share');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(command, 'fp-1'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('edits a definition for all, naming each interface and instance it reaches', async () => {
    mocks.preview.mockResolvedValue(preview({
      scope: { interface_ids: [INTF, OTHER], interface_instances: [{ id: OWN_INSTANCE, interface_id: INTF, environment: 'prod' }, { id: OTHER_INSTANCE, interface_id: OTHER, environment: 'prod' }],
        environments: ['prod'], interface_count: 2, interface_instance_count: 2, environment_count: 1 },
    }));
    renderTab();
    fireEvent.click(screen.getByText('Edit for all'));
    expect(within(dialog()).getByRole('button', { name: 'Continue' })).toBeDisabled();
    fireEvent.change(within(dialog()).getByDisplayValue('Hub → WMS · Stock'), { target: { value: 'Stock to WMS' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    const command = { operation: 'update_shared_leg', shared_leg_id: SHARED, name: 'Stock to WMS' };
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(command, expect.anything()));
    expect(await screen.findByText('INT-2 · Returns')).toBeInTheDocument();
    expect(screen.getByText('INT-1 · Orders')).toBeInTheDocument();
    expect(await screen.findByText('Nord · Prod')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(UUID);
    await confirmIn('Save for all');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(command, 'fp-1'));
  });

  it('makes a shared leg independent after saying what its bindings become', async () => {
    mocks.preview.mockResolvedValue(preview({
      updates: [{ table: 'interface_legs', id: LOAD }, { table: 'interface_bindings', id: 'b1' }, { table: 'interface_bindings', id: 'b3' }],
      creates: [{ table: 'interface_connection_links', id: 'new:l1:b1' }],
    }));
    renderTab();
    fireEvent.click(screen.getByText('Make independent'));
    const command = { operation: 'detach_leg', interface_leg_id: LOAD };
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(command, expect.anything()));
    expect(await screen.findByText('The half-interface Hub → WMS · Stock stays for the other interfaces.')).toBeInTheDocument();
    expect(screen.getByText('2 bindings of this leg leave their shared configuration and keep their values.')).toBeInTheDocument();
    expect(screen.getByText('1 connection link is copied to these bindings.')).toBeInTheDocument();
    await confirmIn('Make independent');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(command, 'fp-1'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('asks the confirmation again on the new preview when the situation changed', async () => {
    mocks.preview.mockResolvedValue(preview());
    mocks.apply.mockRejectedValueOnce({ response: { status: 409, data: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: preview({ fingerprint: 'fp-2' }) } } });
    renderTab();
    fireEvent.click(screen.getByText('Make independent'));
    await confirmIn('Make independent');
    expect(await screen.findByText('The situation changed. Check this preview before confirming.')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    await confirmIn('Make independent');
    await waitFor(() => expect(mocks.apply).toHaveBeenLastCalledWith({ operation: 'detach_leg', interface_leg_id: LOAD }, 'fp-2'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('opens the card of a half-interface: usages and history; deletion for an administrator only', async () => {
    renderTab();
    fireEvent.click(screen.getByText('Half-interface Hub → WMS · Stock'));
    expect(await within(dialog()).findByText('INT-2 · Returns')).toBeInTheDocument();
    expect(within(dialog()).getByText('Nord · Prod')).toBeInTheDocument();
    expect(within(dialog()).getByTestId('history')).toHaveTextContent('interface_shared_legs:shared');
    expect(within(dialog()).queryByRole('button', { name: 'Delete' })).toBeNull();
    cleanup();

    mocks.admin.on = true;
    mocks.preview.mockResolvedValue(preview({ blockers: [{ code: 'INTERFACE_SHARED_LEG_IN_USE', message: 'x', params: { interfaces: 2 } }] }));
    renderTab();
    fireEvent.click(screen.getByText('Half-interface Hub → WMS · Stock'));
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith({ operation: 'delete_shared_leg', shared_leg_id: SHARED }, expect.anything()));
    expect(await screen.findByText('2 interfaces still use this half-interface. Make their legs independent first.')).toBeInTheDocument();
  });

  it('lets a reader open the card and nothing else', async () => {
    renderTab({ canManage: false });
    expect(screen.queryByText('Edit for all')).toBeNull();
    expect(screen.queryByText('Share this leg')).toBeNull();
    fireEvent.click(screen.getByText('Half-interface Hub → WMS · Stock'));
    expect(await within(dialog()).findByText('INT-2 · Returns')).toBeInTheDocument();
    expect(sharedCalls().some(([url]) => url === '/interface-shared-legs')).toBe(false);
  });
});
