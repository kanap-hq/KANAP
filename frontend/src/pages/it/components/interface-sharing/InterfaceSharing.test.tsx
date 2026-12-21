import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';

const mocks = vi.hoisted(() => {
  const byField = {
    interfaceTriggerType: [{ code: 'realtime', label: 'Real time' }, { code: 'batch', label: 'Batch' }, { code: 'retired', label: 'Retired', deprecated: true }],
    interfacePattern: [], interfaceFormat: [],
  };
  const labelFor = (_field: string, code?: string | null) => code || '';
  return { get: vi.fn(), post: vi.fn(), preview: vi.fn(), apply: vi.fn(), admin: { on: false }, options: { byField, labelFor } };
});
vi.mock('../../../../api', () => ({ default: { get: mocks.get, post: mocks.post } }));
vi.mock('../../../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../api/endpoints/interfaceChanges')>()),
  previewInterfaceChange: mocks.preview,
  applyInterfaceChange: mocks.apply,
}));
vi.mock('../../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (_: string, level: string) => level !== 'admin' || mocks.admin.on }) }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({ default: () => mocks.options }));
vi.mock('../../../../components/fields/ApplicationSelect', () => ({ default: ({ label }: { label: string }) => <input aria-label={label} /> }));
vi.mock('../../../../components/history/RecordHistoryButton', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => <span data-testid="history">{`${table}:${recordId === SHARED ? 'shared' : 'other'}`}</span>,
}));

import { KanapDialogProvider } from '../../../../components/design';
import TechnicalSettings from '../interface-instances/TechnicalSettings';

const id = (digit: string) => `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;
const [INTF, OTHER, EXTRACT, LOAD, SHARED, CANDIDATE, MIDDLEWARE, OWN_INSTANCE, OTHER_INSTANCE] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(id);
const [SOURCE_APP, TARGET_APP, CONFIG, MIDDLEWARE_2] = ['a', 'b', 'c', 'd'].map(id);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const leg = (legId: string, leg_type: string, extra: object = {}) => ({
  id: legId, interface_id: INTF, leg_type, from_role: 'source', to_role: 'middleware', trigger_type: 'batch', integration_pattern: 'file',
  data_format: 'csv', job_name: null, order_index: 0, ...extra,
});
const SHARED_LOAD = leg(LOAD, 'load', { shared_leg_id: SHARED, shared_leg_name: 'Hub → WMS · Stock', trigger_type: 'realtime', job_name: 'nightly' });
const DATA = {
  id: INTF, interface_reference: 'INT-1', name: 'Orders', integration_route_type: 'via_middleware', middleware_application_ids: [MIDDLEWARE],
  source_application_id: SOURCE_APP, source_application_name: 'ERP', target_application_id: TARGET_APP, target_application_name: 'WMS',
  legs: [leg(EXTRACT, 'extract'), SHARED_LOAD],
};
const definition = (defId: string, name: string, extra: object = {}) => ({
  id: defId, name, leg_type: 'load', side: 'target', business_application: { id: TARGET_APP, name: 'WMS' }, middleware_application: { id: MIDDLEWARE, name: 'Hub' },
  trigger_type: 'realtime', integration_pattern: 'api', data_format: 'json', job_name: null, leg_count: 2, interface_count: 2, interface_instance_count: 3, ...extra,
});
const USAGES = {
  items: [
    { interface_binding_id: 'b1', interface: { id: INTF, interface_reference: 'INT-1', name: 'Orders' }, interface_instance_id: OWN_INSTANCE, interface_instance_name: null, environment: 'prod' },
    { interface_binding_id: 'b2', interface: { id: OTHER, interface_reference: 'INT-2', name: 'Returns' }, interface_instance_id: OTHER_INSTANCE, interface_instance_name: 'Nord', environment: 'prod' },
  ],
  unbound_interfaces: [],
};
const SCOPE = { interface_ids: [INTF], interface_instances: [{ id: OWN_INSTANCE, interface_id: INTF, environment: 'prod' }], environments: ['prod'],
  interface_count: 1, interface_instance_count: 1, environment_count: 1 };
/** The server answers with the normalized command it was given. */
const answer = (extra: object = {}) => mocks.preview.mockImplementation((command: unknown) => Promise.resolve({
  command, creates: [], updates: [], removes: [], differences: [], losses: [], gaps: [], links_to_check: [], blockers: [],
  requires_confirmation: true, fingerprint: 'fp-1', scope: SCOPE, ...extra,
}));

let candidates: unknown[] = [];
let routes: Record<string, () => Promise<unknown>> = {};
function serve(url: string, options?: { params?: Record<string, unknown> }) {
  if (routes[url]) return routes[url]().then((data) => ({ data }));
  const data = (() => {
    if (url === '/applications') return { items: [{ id: MIDDLEWARE, name: 'Hub' }] };
    if (url === '/interface-shared-legs') {
      return { items: options?.params?.side === 'source' && options.params.middleware_application_id === MIDDLEWARE ? candidates : [] };
    }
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
  const source = data as typeof DATA;
  routes[`/interfaces/${INTF}/flow`] = async () => ({
    singlePath: true, complex_edits: false, contributions: [],
    legs: source.legs.map(l => l.leg_type === 'extract'
      ? { ...l, source_name: 'ERP', source_application_id: SOURCE_APP }
      : { ...l, target_name: 'WMS', target_application_id: TARGET_APP, from_role: 'middleware', to_role: 'target' }),
    middleware: source.middleware_application_ids.map(id => ({ id, name: id === MIDDLEWARE ? 'Hub' : 'Other' })),
    deliveries: [{ output_leg_id: LOAD, input_leg_ids: [EXTRACT], step_leg_ids: [] }],
  });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider><TechnicalSettings canManage={canManage} detail={data as never} onReplaceLegs={async () => undefined} onReload={reload} /></KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const sharedCalls = () => mocks.get.mock.calls.filter(([url]) => String(url).startsWith('/interface-shared-legs'));
const dialog = () => screen.getByRole('dialog');
async function openSpec(leg: 'Extract' | 'Load') {
  fireEvent.click(await screen.findByText('Format and trigger'));
  const select = await screen.findByRole('combobox', { name: 'Leg' });
  if (leg === 'Load') {
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByRole('option', { name: /WMS/ }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Leg' })).toHaveTextContent('WMS'));
  }
}
const gesture = async (leg: 'Extract' | 'Load', item: string) => {
  await openSpec(leg);
  fireEvent.click(screen.getByRole('button', { name: `Actions on the leg ${leg}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const confirmIn = async (label: string) => {
  const button = within(dialog()).getByRole('button', { name: label });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
const chooseCandidate = async () => {
  await openSpec('Extract');
  fireEvent.click(await screen.findByText('Reuse a half-interface'));
  fireEvent.click(await within(dialog()).findByText('ERP → Hub · Orders'));
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
};

describe('Sharing in instance settings', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    mocks.get.mockImplementation(serve);
    mocks.apply.mockResolvedValue({ creates: [], updates: [], removes: [] });
    candidates = [definition(CANDIDATE, 'ERP → Hub · Orders', { leg_type: 'extract', side: 'source', leg_count: 1, interface_count: 0, interface_instance_count: 0 })];
    routes = {};
    mocks.admin.on = false;
    answer();
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('saves only the changed common setting, even before there are any deployments', async () => {
    renderTab();
    const flow = routes[`/interfaces/${INTF}/flow`];
    routes[`/interfaces/${INTF}/flow`] = async () => ({ ...await flow() as object, complex_edits: true });
    mocks.post.mockResolvedValue({ data: { fingerprint: 'settings-preview' } });
    await openSpec('Extract');
    fireEvent.change(screen.getByLabelText('Suggested job name'), { target: { value: 'Night job' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const command = { operation: 'edit_flow', interface_id: INTF, leg_id: EXTRACT, settings: { job_name: 'Night job' } };
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/interfaces/changes/apply', { command, fingerprint: 'settings-preview' }));
    expect(mocks.post).toHaveBeenCalledWith('/interfaces/changes/preview', { command });
  });

  it('keeps transport settings off a processing step on the same relay', async () => {
    renderTab();
    routes[`/interfaces/${INTF}/flow`] = async () => ({
      complex_edits: true, singlePath: false, middleware: [], contributions: [],
      legs: [leg(EXTRACT, 'transform', { from_relay_id: MIDDLEWARE, to_relay_id: MIDDLEWARE, job_name: 'Calculate badge' })],
      deliveries: [{ step_leg_ids: [EXTRACT] }],
    });
    fireEvent.click(screen.getByText('Format and trigger'));
    expect(await screen.findByDisplayValue('Calculate badge')).toBeInTheDocument();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Trigger type' })).toBeVisible();
  });

  it('shows a shared leg read only with its two gestures in its menu, and suggests a definition without attaching it', async () => {
    renderTab();
    await openSpec('Load');
    expect(screen.getByText('Shared specification · Hub → WMS · Stock')).toBeInTheDocument();
    expect(screen.getByDisplayValue('nightly')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Actions on the leg Load' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit for all', 'Make independent']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(await screen.findByText('Cancel'));
    await openSpec('Extract');
    fireEvent.click(await screen.findByText('Reuse a half-interface'));
    expect(mocks.get).toHaveBeenCalledWith('/interface-shared-legs', { signal: expect.any(AbortSignal), params: expect.objectContaining({ side: 'source', application_id: SOURCE_APP, middleware_application_id: MIDDLEWARE }) });
    // Counted by the legs that use it, even without any binding.
    expect(await within(dialog()).findByText(/1 interface · 0 instances/)).toBeInTheDocument();
    expect(within(dialog()).getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(UUID);
  });

  it('names the middleware when several are declared, and offers nothing without a candidate, an application or a middleware', async () => {
    const view = renderTab({ data: { ...DATA, middleware_application_ids: [MIDDLEWARE, MIDDLEWARE_2] } });
    await openSpec('Extract');
    expect(await screen.findByText('Reuse a half-interface via Hub')).toBeInTheDocument();
    view.unmount();
    candidates = [];
    const none = renderTab();
    await openSpec('Extract');
    await waitFor(() => expect(sharedCalls().length).toBeGreaterThan(0));
    expect(screen.queryByText(/Reuse a half-interface/)).toBeNull();
    none.unmount();
    for (const data of [{ ...DATA, source_application_id: '' }, { ...DATA, middleware_application_ids: [] }]) {
      mocks.get.mockClear();
      const view2 = renderTab({ data });
      await openSpec('Extract');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Actions on the leg Extract' })).toBeNull();
      expect(sharedCalls()).toHaveLength(0);
      view2.unmount();
    }
  });

  it('offers nothing while the interface is being created', async () => {
    renderTab({ data: { ...DATA, id: undefined } });
    expect(screen.queryByText('Format and trigger')).toBeNull();
    expect(screen.queryByRole('button', { name: /Actions on the leg/ })).toBeNull();
    expect(sharedCalls()).toHaveLength(0);
  });

  it('reuses a chosen definition after its preview: values replaced, instances of this interface, then a reload', async () => {
    answer({ differences: [{ table: 'interface_legs', id: EXTRACT, field: 'trigger_type', before: 'batch', after: 'realtime' }] });
    renderTab();
    await chooseCandidate();
    const command = { operation: 'attach_leg', interface_leg_id: EXTRACT, shared_leg_id: CANDIDATE };
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(command, expect.anything()));
    expect(await screen.findByText('Trigger type: batch → realtime')).toBeInTheDocument();
    expect(await screen.findByText('Prod instance')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(UUID);
    await confirmIn('Reuse');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(command, 'fp-1'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it.each([
    ['INTERFACE_SHARING_CELL_MIDDLEWARE', 'A binding of this leg uses another middleware than the half-interface.'],
    ['INTERFACE_SHARING_LEG_PRIVATE', 'This leg no longer uses a half-interface.'],
    ['INTERFACE_SHARING_LEG_TYPE', 'Only an extract or a load can use a half-interface.'],
  ])('shows the blocker %s in the screen\'s words and keeps the confirmation off', async (code, words) => {
    answer({ blockers: [{ code, message: 'This step is refused.', params: { binding: 'b1', side: 'target' } }] });
    renderTab();
    await chooseCandidate();
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.queryByText(/step/)).toBeNull();
    expect(within(dialog()).getByRole('button', { name: 'Reuse' })).toBeDisabled();
  });

  it('closes a preview on Escape without writing', async () => {
    renderTab();
    await chooseCandidate();
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: 'Reuse' })).toBeEnabled());
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reuse' })).toBeNull());
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('shares a private leg under the proposed name, a load in its own direction', async () => {
    answer({ requires_confirmation: false });
    renderTab({ data: { ...DATA, legs: [leg(EXTRACT, 'extract'), leg(LOAD, 'load')] } });
    await gesture('Load', 'Share this leg');
    expect(within(dialog()).getByDisplayValue('Hub → WMS · Orders')).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    const command = { operation: 'promote_leg', interface_leg_id: LOAD, name: 'Hub → WMS · Orders' };
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(command, expect.anything()));
    expect(await screen.findByText('The leg becomes the half-interface Hub → WMS · Orders. No value shown changes.')).toBeInTheDocument();
    await confirmIn('Share');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(command, 'fp-1'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('lets the server name a half-interface when the name is left empty', async () => {
    answer({ requires_confirmation: false });
    renderTab();
    await gesture('Extract', 'Share this leg');
    fireEvent.change(within(dialog()).getByDisplayValue('ERP → Hub · Orders'), { target: { value: ' ' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith({ operation: 'promote_leg', interface_leg_id: EXTRACT }, expect.anything()));
    expect(await screen.findByText(/The leg becomes a half-interface, named after its applications and this interface/)).toBeInTheDocument();
  });

  it('edits a definition for all: the new name, and each interface and instance it reaches', async () => {
    answer({ scope: { ...SCOPE, interface_ids: [INTF, OTHER], interface_instances: [...SCOPE.interface_instances, { id: OTHER_INSTANCE, interface_id: OTHER, environment: 'prod' }] } });
    renderTab();
    await gesture('Load', 'Edit for all');
    expect(within(dialog()).getByRole('button', { name: 'Continue' })).toBeDisabled();
    fireEvent.change(within(dialog()).getByDisplayValue('Hub → WMS · Stock'), { target: { value: 'Stock to WMS' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    const command = { operation: 'update_shared_leg', shared_leg_id: SHARED, name: 'Stock to WMS' };
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(command, expect.anything()));
    expect(await screen.findByText('Name: Hub → WMS · Stock → Stock to WMS')).toBeInTheDocument();
    expect(await screen.findByText('INT-2 · Returns')).toBeInTheDocument();
    expect(screen.getByText('INT-1 · Orders')).toBeInTheDocument();
    expect(await screen.findByText('Nord · Prod')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(UUID);
    await confirmIn('Save for all');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(command, 'fp-1'));
  });

  it('offers the catalog and the value held, and sends a cleared job name as null', async () => {
    renderTab();
    await gesture('Load', 'Edit for all');
    fireEvent.mouseDown(within(dialog()).getAllByRole('combobox')[0]);
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual(['Real time', 'Batch']);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Batch' }));
    fireEvent.change(within(dialog()).getByDisplayValue('nightly'), { target: { value: '' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(
      { operation: 'update_shared_leg', shared_leg_id: SHARED, trigger_type: 'batch', job_name: null }, expect.anything()));
  });

  it('makes a shared leg independent after saying what its bindings become', async () => {
    answer({
      requires_confirmation: false, scope: { ...SCOPE, interface_ids: [INTF, OTHER] },
      updates: [{ table: 'interface_legs', id: LOAD }, { table: 'interface_bindings', id: 'b1' }, { table: 'interface_bindings', id: 'b3' }],
      creates: [{ table: 'interface_connection_links', id: 'new:l1:b1' }],
    });
    renderTab();
    await gesture('Load', 'Make independent');
    const command = { operation: 'detach_leg', interface_leg_id: LOAD };
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(command, expect.anything()));
    expect(await screen.findByText('The half-interface Hub → WMS · Stock stays for the other interfaces.')).toBeInTheDocument();
    expect(screen.getByText('2 bindings of this leg leave their shared configuration and keep their values.')).toBeInTheDocument();
    expect(screen.getByText('1 connection link is copied to these bindings.')).toBeInTheDocument();
    await confirmIn('Make independent');
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(command, 'fp-1'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('says the half-interface stays available when no other interface uses it', async () => {
    answer({ requires_confirmation: false });
    renderTab();
    await gesture('Load', 'Make independent');
    expect(await screen.findByText('The half-interface Hub → WMS · Stock stays available, without any interface that uses it.')).toBeInTheDocument();
  });

  it('asks the confirmation again on the new preview when the situation changed', async () => {
    mocks.apply.mockImplementationOnce((command: unknown) => Promise.reject({ response: { status: 409, data: {
      code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: { command, creates: [], updates: [], removes: [], differences: [], losses: [], gaps: [], links_to_check: [],
        blockers: [], requires_confirmation: true, fingerprint: 'fp-2', scope: SCOPE } } } }));
    renderTab();
    await gesture('Load', 'Make independent');
    await confirmIn('Make independent');
    expect(await screen.findByText('The situation changed. Check this preview before confirming.')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    await confirmIn('Make independent');
    await waitFor(() => expect(mocks.apply).toHaveBeenLastCalledWith({ operation: 'detach_leg', interface_leg_id: LOAD }, 'fp-2'));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('opens the card of a half-interface with its usages and history, without deletion while a leg uses it', async () => {
    mocks.admin.on = true;
    renderTab();
    await openSpec('Load');
    fireEvent.click(screen.getByText('Shared specification · Hub → WMS · Stock'));
    expect(await within(dialog()).findByText('INT-2 · Returns')).toBeInTheDocument();
    expect(within(dialog()).getByText('Nord · Prod')).toBeInTheDocument();
    expect(within(dialog()).getByTestId('history')).toHaveTextContent('interface_shared_legs:shared');
    expect(within(dialog()).queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('hides cached usages when reopening a half-interface before and after a refusal', async () => {
    renderTab({ canManage: false });
    await openSpec('Load');
    const open = () => fireEvent.click(screen.getByText('Shared specification · Hub → WMS · Stock'));
    open();
    expect(await within(dialog()).findByText('INT-2 · Returns')).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
    let fail: (reason: unknown) => void = () => undefined;
    routes[`/interface-shared-legs/${SHARED}/usages`] = () => new Promise((_resolve, reject) => { fail = reject; });
    open();
    expect(within(dialog()).queryByText('INT-2 · Returns')).toBeNull();
    fail({ response: { status: 403 } });
    expect(await within(dialog()).findByText('Failed to load data')).toBeInTheDocument();
    expect(within(dialog()).queryByText('Nord · Prod')).toBeNull();
  });

  it('never reads usages loading or refused as none', async () => {
    let fail: (reason: unknown) => void = () => undefined;
    routes[`/interface-shared-legs/${SHARED}/usages`] = () => new Promise((_resolve, reject) => { fail = reject; });
    renderTab({ canManage: false });
    await openSpec('Load');
    fireEvent.click(screen.getByText('Shared specification · Hub → WMS · Stock'));
    expect(await within(dialog()).findByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText('No interface uses this half-interface.')).toBeNull();
    fail(new Error('down'));
    expect(await within(dialog()).findByText('Failed to load data')).toBeInTheDocument();
    expect(screen.queryByText('No interface uses this half-interface.')).toBeNull();
  });

  it('previews the deletion of an unused half-interface for an administrator: configurations by deployments, links', async () => {
    mocks.admin.on = true;
    const end = { id: CONFIG, environment: 'prod', name: null, companies: [], shared: false, alone: true };
    routes[`/interface-shared-legs/${SHARED}`] = async () => definition(SHARED, 'Hub → WMS · Stock', { leg_count: 0 });
    routes[`/interface-shared-legs/${SHARED}/usages`] = async () => ({ items: [], unbound_interfaces: [] });
    routes[`/interface-shared-legs/${SHARED}/configurations`] = async () => ({ items: [{ id: CONFIG, source_deployment: end, target_deployment: end }] });
    answer({ removes: [{ table: 'interface_shared_configs', id: CONFIG }, { table: 'interface_connection_links', id: 'l1' }, { table: 'interface_shared_legs', id: SHARED }] });
    renderTab();
    await openSpec('Load');
    fireEvent.click(screen.getByText('Shared specification · Hub → WMS · Stock'));
    expect(await within(dialog()).findByText('No interface uses this half-interface.')).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith({ operation: 'delete_shared_leg', shared_leg_id: SHARED }, expect.anything()));
    expect(await screen.findByText('Hub (Prod) → WMS (Prod)')).toBeInTheDocument();
    expect(screen.getByText('1 connection link of these configurations is deleted.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(UUID);
  });

  it('lets a reader open the card and nothing else', async () => {
    renderTab({ canManage: false });
    expect(screen.queryByRole('button', { name: /Actions on the leg/ })).toBeNull();
    await openSpec('Load');
    fireEvent.click(screen.getByText('Shared specification · Hub → WMS · Stock'));
    expect(await within(dialog()).findByText('INT-2 · Returns')).toBeInTheDocument();
    expect(sharedCalls().some(([url]) => url === '/interface-shared-legs')).toBe(false);
  });
});
