import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import type { InterfaceRouteChangeCommand, InterfaceRouteChangePreview } from '../../../../api/endpoints/interfaceChanges';
import type { InterfaceDetail } from '../interface-workspace/types';

const mocks = vi.hoisted(() => ({
  get: vi.fn(), preview: vi.fn(), apply: vi.fn(),
  options: { byField: {}, labelFor: (_field: string, code?: string | null) => code || '' },
}));
vi.mock('../../../../api', () => ({ default: { get: mocks.get } }));
vi.mock('../../../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../api/endpoints/interfaceChanges')>()),
  previewInterfaceChange: mocks.preview,
  applyInterfaceChange: mocks.apply,
}));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({ default: () => mocks.options }));

import RouteChangeDialog from './RouteChangeDialog';

const INT = 'b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const ERP = '1a2b3c4d-1111-4aaa-8bbb-000000000001';
const WAREHOUSE = '1a2b3c4d-1111-4aaa-8bbb-000000000002';
const HUB = '1a2b3c4d-1111-4aaa-8bbb-000000000003';
const LAB = '1a2b3c4d-1111-4aaa-8bbb-000000000004';
const NORTH = '2b3c4d5e-2222-4ccc-9ddd-000000000001';
const SOUTH = '2b3c4d5e-2222-4ccc-9ddd-000000000002';
const LEG = '3c4d5e6f-3333-4eee-afff-000000000001';
const B_NORTH = '4d5e6f70-4444-4111-b222-000000000001';
const B_SOUTH = '4d5e6f70-4444-4111-b222-000000000002';
const LINK = '5e6f7081-5555-4333-c444-000000000001';
const CABLE = '6f708192-6666-4555-d666-000000000001';
const RULE = '708192a3-7777-4777-e888-000000000001';
const SET = '8192a3b4-8888-4999-f000-000000000001';
const CONFIG = '92a3b4c5-9999-4aaa-8111-000000000001';
const DEP_ERP = 'a3b4c5d6-aaaa-4bbb-9222-000000000001';
const DEP_WAREHOUSE = 'a3b4c5d6-aaaa-4bbb-9222-000000000002';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const INTERFACE = {
  id: INT, interface_reference: 'INT-12', name: 'Orders sync', integration_route_type: 'direct',
  source_application_id: ERP, target_application_id: WAREHOUSE, source_application_name: 'ERP', target_application_name: 'Warehouse',
  middleware_application_ids: [],
} as unknown as InterfaceDetail;

const deployment = (id: string, application_id: string) => ({ id, application_id, environment: 'prod', name: null, companies: [], alone: true });
const usage = (id: string, instance: string, shared: boolean) => ({
  id, interface_instance_id: instance, interface_leg_id: LEG, environment: 'prod', status: null,
  shared_config_id: shared ? CONFIG : null, shared_leg_name: shared ? 'ERP → Warehouse · Orders' : null, leg_type: 'direct',
  source_application_name: 'ERP', target_application_name: 'Warehouse', source_environment: 'prod', target_environment: 'prod',
  source_deployment: deployment(DEP_ERP, ERP), target_deployment: deployment(DEP_WAREHOUSE, WAREHOUSE),
  cross_environment: false, outside_interface_instance_environment: false,
});
const instance = (id: string, name: string, binding: string, shared: boolean) => ({
  id, name, environment: 'prod', lifecycle: 'active', usages: [usage(binding, id, shared)], covered_legs: 1, total_legs: 1,
  continuity: 'continuous', restriction: [], effective_companies: [],
});
// `GET /interfaces/:id?include=instances,legs`, as the interface's read answers it.
const READ = {
  ...INTERFACE,
  legs: [{ id: LEG, leg_type: 'direct', provenance: 'shared', shared_leg_id: 'b4c5d6e7-bbbb-4ccc-9333-000000000001', shared_leg_name: 'ERP → Hub · Orders' }],
  instances: [instance(NORTH, 'North', B_NORTH, false), instance(SOUTH, 'South', B_SOUTH, true)],
  unassigned_bindings: [],
};

const VIA_HUB: InterfaceRouteChangeCommand = {
  operation: 'change_interface_route', interface_id: INT, integration_route_type: 'via_middleware', middleware_application_ids: [HUB],
};
// As `InterfaceRouteChangeService.run` builds it: the server's copy of the command, without its operation.
const routePreview = (extra: Partial<InterfaceRouteChangePreview> = {}): InterfaceRouteChangePreview => ({
  command: { interface_id: INT, integration_route_type: 'via_middleware', middleware_application_ids: [HUB] },
  route_changed: true,
  removes: [
    { table: 'interface_instances', id: NORTH }, { table: 'interface_instances', id: SOUTH },
    { table: 'interface_bindings', id: B_NORTH }, { table: 'interface_bindings', id: B_SOUTH, shared: true },
    { table: 'interface_connection_links', id: LINK },
    { table: 'interface_mapping_rules', id: RULE },
  ],
  updates: [],
  connections_unlinked: { ids: [CABLE], count: 1 },
  blockers: [],
  requires_confirmation: true,
  fingerprint: 'fp-1',
  ...extra,
});
const moved = routePreview({
  command: { interface_id: INT, integration_route_type: 'via_middleware', middleware_application_ids: [HUB], mapping_rule_legs: { [RULE]: 'load' } },
  removes: routePreview().removes.filter((item) => item.table !== 'interface_mapping_rules'),
  updates: [{ table: 'interface_mapping_rules', id: RULE, leg_type: 'load' }],
  fingerprint: 'fp-2',
});

function serve(url: string) {
  if (url === `/interfaces/${INT}`) return { data: READ };
  if (url === `/interfaces/${INT}/mapping-sets`) return { data: { items: [{ id: SET }] } };
  if (url === `/interfaces/mapping-sets/${SET}/rules`) return { data: { items: [{ id: RULE, title: 'Order lines', applies_to_leg_id: LEG }] } };
  if (url === `/interfaces/${INT}/connection-links`) return { data: { items: [{ id: LINK, binding_id: B_NORTH, connection: { id: CABLE, name: 'Cable North' } }] } };
  if (url === `/applications/${HUB}`) return { data: { id: HUB, name: 'Hub' } };
  if (url === `/applications/${LAB}`) return { data: { id: LAB, name: 'Lab' } };
  throw new Error(`unexpected read ${url}`);
}

function renderDialog(command: InterfaceRouteChangeCommand | null = VIA_HUB) {
  const handlers = { onClose: vi.fn(), onApplied: vi.fn() };
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <RouteChangeDialog intf={INTERFACE} command={command} {...handlers} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { ...view, ...handlers };
}

const confirmButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Change the route' });
const chooseRule = (option: string) => {
  fireEvent.mouseDown(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Order lines (Direct)' }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};

describe('RouteChangeDialog', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    mocks.get.mockImplementation(async (url: string) => serve(url));
  });
  afterEach(() => { cleanup(); mocks.get.mockReset(); mocks.preview.mockReset(); mocks.apply.mockReset(); });

  it('asks nothing while no change is asked', () => {
    renderDialog(null);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('previews the command given, and names what goes and what stays, without an id', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview());
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Cable North');
    expect(mocks.preview).toHaveBeenCalledWith(VIA_HUB, expect.anything());
    expect(dialog).toHaveTextContent('INT-12 · Orders sync');
    expect(dialog).toHaveTextContent('Route type: Direct → Via middleware');
    expect(dialog).toHaveTextContent('Middleware applications: Not set → Hub');
    expect(dialog).toHaveTextContent('2 instances removed');
    expect(within(dialog).getByText('Prod · North')).toBeInTheDocument();
    expect(within(dialog).getByText('Prod · South')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('2 bindings removed');
    expect(dialog).toHaveTextContent('Prod · North: Direct · ERP Prod → Warehouse Prod');
    expect(dialog).toHaveTextContent('1 link to a network connection removed');
    expect(dialog).toHaveTextContent('1 network connection left without any interface link');
    expect(dialog).toHaveTextContent('Shared items kept: Half-interface ERP → Hub · Orders, Shared configuration of ERP → Warehouse · Orders');
    expect(dialog).toHaveTextContent('Legs created: Extract, Transform, Load');
    expect(dialog).toHaveTextContent('Mapping rules limited to a removed leg');
    expect(dialog.textContent).not.toMatch(UUID);
    // No choice is made for the person: the confirmation waits for one.
    expect(within(dialog).getByRole('combobox', { name: 'Order lines (Direct)' })).not.toHaveTextContent(/Extract|Transform|Load|Remove the rule/);
    expect(dialog).toHaveTextContent('Choose a leg of the new route, or the removal, for each mapping rule.');
    expect(confirmButton()).toBeDisabled();
  });

  it('counts the connections it may not name, and never reads them as none', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview({ connections_unlinked: { ids: null, count: 2 } }));
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('2 network connections left without any interface link')).toBeInTheDocument();
    expect(mocks.get.mock.calls.map(([url]) => url)).not.toContain(`/interfaces/${INT}/connection-links`);
  });

  it('previews again with the leg chosen for the rule, then confirms that preview with its fingerprint', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview()).mockResolvedValueOnce(moved);
    mocks.apply.mockResolvedValueOnce({ creates: [], updates: moved.updates, removes: moved.removes });
    const { onApplied } = renderDialog();
    await screen.findByText('Cable North');
    await screen.findByRole('combobox', { name: 'Order lines (Direct)' });
    chooseRule('Load');
    const asked = { ...VIA_HUB, mapping_rule_legs: { [RULE]: 'load' } };
    await waitFor(() => expect(mocks.preview).toHaveBeenLastCalledWith(asked, expect.anything()));
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    expect(screen.getByRole('combobox', { name: 'Order lines (Direct)' })).toHaveTextContent('Load');
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(asked, 'fp-2'));
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
  });

  it('keeps the command when the rule is removed, and confirms the preview shown', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview());
    mocks.apply.mockResolvedValueOnce({ creates: [], updates: [], removes: routePreview().removes });
    renderDialog();
    await screen.findByText('Cable North');
    await screen.findByRole('combobox', { name: 'Order lines (Direct)' });
    chooseRule('Remove the rule');
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    expect(mocks.preview).toHaveBeenCalledTimes(1);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith(VIA_HUB, 'fp-1'));
  });

  it('closes on Escape without writing', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview());
    const { onClose } = renderDialog();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Cable North');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('shows a new preview the server sends at confirmation, and asks for the confirmation again', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview());
    mocks.apply.mockRejectedValueOnce({ response: { status: 409, data: {
      code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interface changed since the preview. Check it again.',
      preview: routePreview({ connections_unlinked: { ids: [CABLE], count: 1 }, fingerprint: 'fp-3', removes: routePreview().removes.filter((item) => item.id !== B_SOUTH) }),
    } } });
    renderDialog();
    await screen.findByText('Cable North');
    await screen.findByRole('combobox', { name: 'Order lines (Direct)' });
    chooseRule('Remove the rule');
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    fireEvent.click(confirmButton());
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('The situation changed. Check this preview before confirming.')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('1 binding removed');
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.apply).toHaveBeenLastCalledWith(VIA_HUB, 'fp-3'));
  });

  it('says the blockers of a new application in screen words, never the server\'s', async () => {
    const toLab: InterfaceRouteChangeCommand = { operation: 'change_interface_route', interface_id: INT, target_application_id: LAB };
    mocks.preview.mockResolvedValueOnce({
      command: { interface_id: INT, target_application_id: LAB }, route_changed: false, removes: [], updates: [],
      connections_unlinked: { ids: null, count: 0 }, requires_confirmation: false, fingerprint: 'fp-4',
      blockers: [
        { code: 'INTERFACE_PATH_WRONG_APPLICATION', message: 'The deployment is not of the application of this end.', params: { binding: B_NORTH, side: 'target' } },
        { code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', message: 'A deployment of this binding serves none of the companies of its flow.', params: { binding: B_SOUTH, side: 'source' } },
        { code: 'INTERFACE_SOMETHING_NEW', message: 'Server words.', params: {} },
      ],
    } satisfies InterfaceRouteChangePreview);
    renderDialog(toLab);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Direct: the deployment Warehouse Prod does not belong to the new application.');
    expect(mocks.preview).toHaveBeenCalledWith(toLab, expect.anything());
    expect(dialog).toHaveTextContent('Target application: Warehouse → Lab');
    expect(dialog).toHaveTextContent('Nothing is removed. The instances and their bindings stay.');
    expect(dialog).toHaveTextContent('Direct: the deployment ERP Prod serves none of the companies of its instance.');
    expect(dialog).toHaveTextContent('This change cannot be made on this interface.');
    expect(dialog).not.toHaveTextContent('Server words.');
    expect(dialog).not.toHaveTextContent('of its flow');
    expect(confirmButton()).toBeDisabled();
  });

  it('speaks French', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    mocks.preview.mockResolvedValueOnce(routePreview());
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Cable North');
    expect(dialog).toHaveTextContent('2 instances supprimées');
    expect(dialog).toHaveTextContent('Tronçons créés : Extraction, Transformation, Chargement');
    expect(dialog).toHaveTextContent('Règles de mappage limitées à un tronçon supprimé');
  });
});
