import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import type { InterfaceRouteChangeCommand, InterfaceRouteChangePreview } from '../../../../api/endpoints/interfaceChanges';
import { SHARED_LEGS_KEY } from '../interface-sharing/sharedLegs';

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
const EXTRACT = '3c4d5e6f-3333-4eee-afff-000000000001';
const TRANSFORM = '3c4d5e6f-3333-4eee-afff-000000000002';
const LOAD = '3c4d5e6f-3333-4eee-afff-000000000003';
const B_NORTH_EXTRACT = '4d5e6f70-4444-4111-b222-000000000001';
const B_NORTH_LOAD = '4d5e6f70-4444-4111-b222-000000000002';
const B_SOUTH_EXTRACT = '4d5e6f70-4444-4111-b222-000000000003';
const B_SOUTH_LOAD = '4d5e6f70-4444-4111-b222-000000000004';
const LINK = '5e6f7081-5555-4333-c444-000000000001';
const CABLE = '6f708192-6666-4555-d666-000000000001';
const RULES = ['708192a3-7777-4777-e888-000000000001', '708192a3-7777-4777-e888-000000000002', '708192a3-7777-4777-e888-000000000003', '708192a3-7777-4777-e888-000000000004'];
const LATE_RULE = '708192a3-7777-4777-e888-000000000005';
const TITLES: Record<string, string> = { [RULES[0]]: 'Order lines', [RULES[1]]: 'Prices', [RULES[2]]: 'Units', [RULES[3]]: 'Dates', [LATE_RULE]: 'Taxes' };
const CONFIG = '92a3b4c5-9999-4aaa-8111-000000000001';
const DEF_EXTRACT = 'b4c5d6e7-bbbb-4ccc-9333-000000000001';
const DEF_LOAD = 'b4c5d6e7-bbbb-4ccc-9333-000000000002';
const DEPLOYMENTS = { erp: 'a3b4c5d6-aaaa-4bbb-9222-000000000001', hub: 'a3b4c5d6-aaaa-4bbb-9222-000000000002', warehouse: 'a3b4c5d6-aaaa-4bbb-9222-000000000003' };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const deployment = (id: string, application_id: string) => ({ id, application_id, environment: 'prod', name: null, companies: [], alone: true });
const end = (app: 'erp' | 'hub' | 'warehouse') => ({
  name: { erp: 'ERP', hub: 'Hub', warehouse: 'Warehouse' }[app],
  deployment: deployment(DEPLOYMENTS[app], { erp: ERP, hub: HUB, warehouse: WAREHOUSE }[app]),
});
// A usage of `GET /interfaces/:id?include=instances`: an extraction ERP → Hub, or a loading Hub → Warehouse.
const usage = (id: string, instance: string, leg: 'extract' | 'load', config: boolean) => {
  const [source, target] = leg === 'extract' ? [end('erp'), end('hub')] : [end('hub'), end('warehouse')];
  return {
    id, interface_instance_id: instance, interface_leg_id: leg === 'extract' ? EXTRACT : LOAD, environment: 'prod', status: null,
    shared_config_id: config ? CONFIG : null, shared_leg_name: leg === 'extract' ? 'ERP → Hub · Orders' : 'Hub → Warehouse · Orders', leg_type: leg,
    source_application_name: source.name, target_application_name: target.name, source_environment: 'prod', target_environment: 'prod',
    source_deployment: source.deployment, target_deployment: target.deployment, cross_environment: false, outside_interface_instance_environment: false,
  };
};
const instance = (id: string, name: string, usages: unknown[]) => ({
  id, name, environment: 'prod', lifecycle: 'active', usages, covered_legs: 2, total_legs: 3, continuity: 'continuous', restriction: [], effective_companies: [],
});
const leg = (id: string, leg_type: string, definition: string | null, name: string | null) => ({
  id, leg_type, shared_leg_id: definition, shared_leg_name: name, provenance: definition ? 'shared' : 'private',
  trigger_type: 'batch', integration_pattern: 'file', data_format: 'csv', job_name: null,
});
// The interface via its middleware, as `GET /interfaces/:id?include=instances,legs,middleware_applications` answers it:
// half-interfaces on its extraction and its loading, the mapping rules on its transformation.
const READ = {
  id: INT, interface_reference: 'INT-12', name: 'Orders sync', integration_route_type: 'via_middleware',
  source_application_id: ERP, target_application_id: WAREHOUSE, source_application_name: 'ERP', target_application_name: 'Warehouse',
  middleware_application_ids: [HUB], middleware: [{ name: 'Hub', reference: 'APP-3' }],
  legs: [leg(EXTRACT, 'extract', DEF_EXTRACT, 'ERP → Hub · Orders'), leg(TRANSFORM, 'transform', null, null), leg(LOAD, 'load', DEF_LOAD, 'Hub → Warehouse · Orders')],
  instances: [
    instance(NORTH, 'North', [usage(B_NORTH_EXTRACT, NORTH, 'extract', true), usage(B_NORTH_LOAD, NORTH, 'load', false)]),
    instance(SOUTH, 'South', [usage(B_SOUTH_EXTRACT, SOUTH, 'extract', false), usage(B_SOUTH_LOAD, SOUTH, 'load', false)]),
  ],
};

/** The Flow tab's write of a direct route: the middleware goes with it. */
const TO_DIRECT: InterfaceRouteChangeCommand = { operation: 'change_interface_route', interface_id: INT, integration_route_type: 'direct', middleware_application_ids: [] };
const ruleItems = (ids: readonly string[]) => ids.map((id) => ({ table: 'interface_mapping_rules' as const, id }));
// As `InterfaceRouteChangeService.run` builds it: the server's copy of the command, without its operation.
const routePreview = (rules: readonly string[] = RULES, extra: Partial<InterfaceRouteChangePreview> = {}): InterfaceRouteChangePreview => ({
  command: { interface_id: INT, integration_route_type: 'direct', middleware_application_ids: [] },
  route_changed: true,
  removes: [
    { table: 'interface_instances', id: NORTH }, { table: 'interface_instances', id: SOUTH },
    { table: 'interface_bindings', id: B_NORTH_EXTRACT, shared: true }, { table: 'interface_bindings', id: B_NORTH_LOAD },
    { table: 'interface_bindings', id: B_SOUTH_EXTRACT }, { table: 'interface_bindings', id: B_SOUTH_LOAD },
    { table: 'interface_connection_links', id: LINK },
    ...ruleItems(rules),
  ],
  updates: [],
  connections_unlinked: { ids: [CABLE], count: 1 },
  blockers: [],
  requires_confirmation: true,
  fingerprint: 'fp-1',
  ...extra,
});
/** The preview once rules are moved: they leave `removes` for `updates`, with their leg type. */
const movedPreview = (rules: readonly string[], legs: Record<string, string>, fingerprint: string) => {
  const shown = routePreview(rules.filter((id) => !legs[id]), { fingerprint });
  return { ...shown, command: { ...shown.command, mapping_rule_legs: legs }, updates: Object.entries(legs).map(([id, leg_type]) => ({ table: 'interface_mapping_rules' as const, id, leg_type })) };
};

const reads = { interface: true, rules: true, connections: true };
function serve(url: string) {
  const refused = (status: number) => Promise.reject({ response: { status, data: { message: 'Forbidden resource' } } });
  if (url === `/interfaces/${INT}`) return reads.interface ? Promise.resolve({ data: READ }) : refused(500);
  const rule = url.match(/^\/interfaces\/mapping-rules\/(.+)$/)?.[1];
  if (rule) return reads.rules ? Promise.resolve({ data: { id: rule, title: TITLES[rule], applies_to_leg_id: TRANSFORM } }) : refused(403);
  if (url === `/interfaces/${INT}/connection-links`) {
    return reads.connections ? Promise.resolve({ data: { withheld: null, items: [{
      id: LINK, owner: 'binding', usages: [{ interface_binding_id: B_NORTH_EXTRACT }], connection: { id: CABLE, name: 'Cable North' },
    }] } }) : refused(403);
  }
  if (url === `/applications/${LAB}`) return Promise.resolve({ data: { id: LAB, name: 'Lab' } });
  if (url === `/applications/${HUB}`) return Promise.resolve({ data: { id: HUB, name: 'Hub' } });
  return Promise.reject(new Error(`unexpected read ${url}`));
}
const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};

function renderDialog(command: InterfaceRouteChangeCommand | null = TO_DIRECT) {
  const handlers = { onClose: vi.fn(), onApplied: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const view = render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <RouteChangeDialog command={command} {...handlers} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { ...view, ...handlers, invalidate, client };
}

const dialog = () => screen.getByRole('dialog');
const confirmButton = (name = 'Change the route') => within(dialog()).getByRole('button', { name });
const ruleNames = () => within(dialog()).getAllByRole('combobox').map((element) => element.getAttribute('aria-label'));
const choose = (combobox: string, option: string) => {
  fireEvent.mouseDown(within(dialog()).getByRole('combobox', { name: combobox }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
};
const ruleName = (id: string) => `${TITLES[id]} (Transform)`;
const ready = async () => { await screen.findByText('Cable North'); await screen.findByRole('combobox', { name: ruleName(RULES[0]) }); };

describe('RouteChangeDialog', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    Object.assign(reads, { interface: true, rules: true, connections: true });
    mocks.get.mockImplementation((url: string) => serve(url));
  });
  afterEach(() => { cleanup(); mocks.get.mockReset(); mocks.preview.mockReset(); mocks.apply.mockReset(); });

  it('asks nothing while no change is asked', () => {
    renderDialog(null);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('previews a direct route for an interface via its middleware: what goes, what stays, the rules to place, and no id', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview());
    renderDialog();
    await ready();
    expect(mocks.preview).toHaveBeenCalledWith(TO_DIRECT, expect.anything());
    const shown = dialog();
    expect(within(shown).getByRole('heading', { name: 'Change the route' })).toBeInTheDocument();
    expect(shown).toHaveTextContent('INT-12 · Orders sync');
    expect(shown).toHaveTextContent('Route type: Via middleware → Direct');
    expect(shown).toHaveTextContent('Middleware applications: Hub → Not set');
    expect(shown).toHaveTextContent('2 instances removed');
    expect(shown).toHaveTextContent('4 configurations removed');
    expect(shown).toHaveTextContent('Prod · North: Extract · ERP Prod → Hub Prod');
    expect(shown).toHaveTextContent('Prod · South: Load · Hub Prod → Warehouse Prod');
    expect(shown).toHaveTextContent('1 link to a network connection removed');
    expect(shown).toHaveTextContent('1 network connection left without any interface link');
    expect(shown).toHaveTextContent('Shared items kept: Half-interface ERP → Hub · Orders, Half-interface Hub → Warehouse · Orders, Shared configuration of ERP → Hub · Orders');
    expect(shown).toHaveTextContent('The current legs, with their trigger type, pattern, format and job name, are replaced by the legs of the new route: Direct.');
    expect(ruleNames()).toEqual(['For every rule without a choice', ...RULES.map(ruleName)]);
    expect(shown.textContent).not.toMatch(UUID);
    // Each rule is read alone, once; the mapping set routes, which write, are never called.
    const urls = mocks.get.mock.calls.map(([url]) => String(url));
    expect(urls.filter((url) => url.includes('/mapping-sets'))).toEqual([]);
    expect(urls.filter((url) => url.includes('/mapping-rules/')).sort()).toEqual(RULES.map((id) => `/interfaces/mapping-rules/${id}`).sort());
    // No choice is made for the person: the confirmation waits for one on each rule.
    expect(within(shown).getByRole('combobox', { name: ruleName(RULES[0]) })).not.toHaveTextContent(/Direct|Remove the rule/);
    expect(shown).toHaveTextContent('Choose a leg of the new route, or the removal, for each mapping rule.');
    expect(confirmButton()).toBeDisabled();
  });

  it('keeps the rules in place while they are chosen one by one, and the last preview greyed while the next one loads', async () => {
    const next = deferred<InterfaceRouteChangePreview>();
    const legs = { [RULES[0]]: 'direct', [RULES[2]]: 'direct' };
    mocks.preview.mockResolvedValueOnce(routePreview()).mockReturnValueOnce(next.promise);
    mocks.apply.mockResolvedValueOnce({ creates: [], updates: [], removes: [] });
    const { onApplied, invalidate } = renderDialog();
    await ready();
    const order = ruleNames();
    choose(ruleName(RULES[0]), 'Direct');
    choose(ruleName(RULES[1]), 'Remove the rule');
    choose(ruleName(RULES[2]), 'Direct');
    expect(ruleNames()).toEqual(order);
    expect(mocks.preview).toHaveBeenCalledTimes(1);
    choose(ruleName(RULES[3]), 'Remove the rule');
    await waitFor(() => expect(mocks.preview).toHaveBeenLastCalledWith({ ...TO_DIRECT, mapping_rule_legs: legs }, expect.anything()));
    // Meanwhile the last preview stays, with every choice, and nothing can be confirmed.
    expect(dialog()).toHaveTextContent('Cable North');
    expect(within(dialog()).getByRole('combobox', { name: ruleName(RULES[0]) })).toHaveTextContent('Direct');
    expect(confirmButton()).toBeDisabled();
    await act(async () => next.resolve(movedPreview(RULES, legs, 'fp-2')));
    expect(ruleNames()).toEqual(order);
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({ ...TO_DIRECT, mapping_rule_legs: legs }, 'fp-2'));
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [SHARED_LEGS_KEY] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['interface-instances', INT] });
  });

  it('gives one choice to every rule still without one, on its button only', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview()).mockResolvedValueOnce(movedPreview(RULES, { [RULES[0]]: 'direct' }, 'fp-2'));
    renderDialog();
    await ready();
    choose(ruleName(RULES[0]), 'Direct');
    choose('For every rule without a choice', 'Remove the rule');
    expect(within(dialog()).getByRole('combobox', { name: ruleName(RULES[1]) })).not.toHaveTextContent('Remove the rule');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Apply' }));
    for (const id of RULES.slice(1)) expect(within(dialog()).getByRole('combobox', { name: ruleName(id) })).toHaveTextContent('Remove the rule');
    expect(within(dialog()).getByRole('combobox', { name: ruleName(RULES[0]) })).toHaveTextContent('Direct');
    await waitFor(() => expect(mocks.preview).toHaveBeenLastCalledWith({ ...TO_DIRECT, mapping_rule_legs: { [RULES[0]]: 'direct' } }, expect.anything()));
  });

  it('reads current titles and flow names before confirming a changed preview', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview([RULES[0]]));
    mocks.apply.mockRejectedValueOnce({ response: { status: 409, data: {
      code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: routePreview([RULES[0]], { fingerprint: 'fp-new' }),
    } } });
    renderDialog();
    await ready();
    choose(ruleName(RULES[0]), 'Remove the rule');
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    const next = deferred<{ data: typeof READ }>();
    mocks.get.mockImplementation((url: string) => {
      if (url === `/interfaces/${INT}`) return next.promise;
      if (url.endsWith(RULES[0])) return Promise.resolve({ data: { id: RULES[0], title: 'Revised', applies_to_leg_id: TRANSFORM } });
      return serve(url);
    });
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.get.mock.calls.filter(([url]) => url === `/interfaces/${INT}`)).toHaveLength(2));
    expect(confirmButton()).toBeDisabled();
    expect(screen.queryByRole('combobox', { name: ruleName(RULES[0]) })).toBeNull();
    await act(async () => next.resolve({ data: READ }));
    expect(await screen.findByRole('combobox', { name: 'Revised (Transform)' })).toBeInTheDocument();
    await waitFor(() => expect(confirmButton()).toBeEnabled());
  });

  it('puts a rule that appears with a new preview after the others, and waits for its choice', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview(RULES.slice(0, 1)));
    mocks.apply.mockRejectedValueOnce({ response: { status: 409, data: {
      code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interface changed since the preview. Check it again.',
      preview: routePreview([RULES[0], LATE_RULE], { fingerprint: 'fp-3' }),
    } } }).mockResolvedValueOnce({ creates: [], updates: [], removes: [] });
    renderDialog();
    await ready();
    choose(ruleName(RULES[0]), 'Remove the rule');
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    fireEvent.click(confirmButton());
    expect(await within(dialog()).findByText('The situation changed. Check this preview before confirming.')).toBeInTheDocument();
    await waitFor(() => expect(ruleNames()).toEqual([ruleName(RULES[0]), ruleName(LATE_RULE)]));
    expect(confirmButton()).toBeDisabled();
    choose(ruleName(LATE_RULE), 'Remove the rule');
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.apply).toHaveBeenLastCalledWith(TO_DIRECT, 'fp-3'));
  });

  it('reads the preview again once when a rule went meanwhile, without its leg, and confirms that one', async () => {
    const two = RULES.slice(0, 2);
    mocks.preview.mockResolvedValueOnce(routePreview(two))
      .mockResolvedValueOnce(movedPreview(two, { [RULES[0]]: 'direct' }, 'fp-2'))
      .mockResolvedValueOnce(routePreview([RULES[1]], { fingerprint: 'fp-3' }));
    mocks.apply.mockRejectedValueOnce({ response: { status: 404, data: { code: 'INTERFACE_MAPPING_RULE_NOT_FOUND', message: 'Mapping rule not found' } } })
      .mockResolvedValueOnce({ creates: [], updates: [], removes: [] });
    renderDialog();
    await ready();
    choose(ruleName(RULES[0]), 'Direct');
    choose(ruleName(RULES[1]), 'Remove the rule');
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.preview).toHaveBeenLastCalledWith(TO_DIRECT, expect.anything()));
    expect(await within(dialog()).findByText('The situation changed. Check this preview before confirming.')).toBeInTheDocument();
    await waitFor(() => expect(ruleNames()).toEqual([ruleName(RULES[1])]));
    expect(dialog()).not.toHaveTextContent('Mapping rule not found');
    await waitFor(() => expect(confirmButton()).toBeEnabled());
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mocks.apply).toHaveBeenLastCalledWith(TO_DIRECT, 'fp-3'));
    expect(mocks.apply).toHaveBeenCalledTimes(2);
    expect(mocks.preview).toHaveBeenCalledTimes(3);
  });

  it('stops on a second refusal of the same removal, in screen words, and says an invalid command in its own', async () => {
    const toLab: InterfaceRouteChangeCommand = { operation: 'change_interface_route', interface_id: INT, target_application_id: LAB };
    mocks.preview.mockRejectedValue({ response: { status: 400, data: { code: 'INTERFACE_APPLICATION_NOT_FOUND', message: 'Application not found' } } });
    const view = renderDialog(toLab);
    expect(await within(await screen.findByRole('dialog')).findByText('An application, a mapping rule or the interface itself was removed meanwhile.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocks.preview).toHaveBeenCalledTimes(2);
    expect(dialog()).not.toHaveTextContent('Application not found');
    expect(confirmButton('Change the applications')).toBeDisabled();
    view.unmount();

    mocks.preview.mockReset();
    mocks.preview.mockRejectedValue({ response: { status: 400, data: { code: 'INTERFACE_COMMAND_INVALID', message: 'Invalid command field: target_application_id' } } });
    renderDialog(toLab);
    expect(await within(await screen.findByRole('dialog')).findByText('This change cannot be made on this interface.')).toBeInTheDocument();
    expect(dialog()).not.toHaveTextContent('Invalid command field');
    expect(mocks.preview).toHaveBeenCalledTimes(1);
  });

  it('forgets network names on a refusal after a successful read', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview());
    const { client } = renderDialog();
    await ready();
    expect(mocks.get).toHaveBeenCalledWith(`/interfaces/${INT}/connection-links`, { params: { view: 'usages' }, signal: expect.any(AbortSignal) });
    reads.connections = false;
    await act(async () => { await client.invalidateQueries({ queryKey: ['interface-route-change', INT, 'connections'] }); });
    expect(await screen.findByText('The names of these network connections cannot be read with your access.')).toBeInTheDocument();
    expect(screen.queryByText('Cable North')).toBeNull();
  });

  it('never reads a read in progress or failed as nothing: the interface keeps the confirmation closed, rules and connections say they cannot be read', async () => {
    const held = deferred<{ data: typeof READ }>();
    mocks.get.mockImplementation((url: string) => (url === `/interfaces/${INT}` ? held.promise : serve(url)));
    mocks.preview.mockResolvedValue(routePreview(RULES.slice(0, 1)));
    const view = renderDialog();
    await screen.findByRole('dialog');
    await waitFor(() => expect(mocks.preview).toHaveBeenCalled());
    expect(within(dialog()).getByRole('status')).toBeInTheDocument();
    expect(dialog()).not.toHaveTextContent('removed');
    expect(confirmButton()).toBeDisabled();
    view.unmount();

    mocks.get.mockImplementation((url: string) => serve(url));
    reads.interface = false;
    const failed = renderDialog();
    expect(await within(await screen.findByRole('dialog')).findByText('Failed to load interface')).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
    failed.unmount();

    Object.assign(reads, { interface: true, rules: false, connections: false });
    renderDialog();
    const shown = await screen.findByRole('dialog');
    expect(await within(shown).findByText('The titles of these mapping rules cannot be read with your access: they are numbered.')).toBeInTheDocument();
    expect(await within(shown).findByText('The names of these network connections cannot be read with your access.')).toBeInTheDocument();
    expect(shown).toHaveTextContent('1 network connection left without any interface link');
    expect(within(shown).getByRole('combobox', { name: 'Mapping rule 1' })).toBeInTheDocument();
  });

  it('names what changes in its title and says the blockers of a new application in screen words', async () => {
    const toLab: InterfaceRouteChangeCommand = { operation: 'change_interface_route', interface_id: INT, target_application_id: LAB };
    mocks.preview.mockResolvedValueOnce({
      command: { interface_id: INT, target_application_id: LAB }, route_changed: false, removes: [], updates: [],
      connections_unlinked: { ids: null, count: 0 }, requires_confirmation: false, fingerprint: 'fp-4',
      blockers: [
        { code: 'INTERFACE_PATH_WRONG_APPLICATION', message: 'The deployment is not of the application of this end.', params: { binding: B_NORTH_LOAD, side: 'target' } },
        { code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', message: 'A deployment of this binding serves none of the companies of its flow.', params: { binding: B_SOUTH_EXTRACT, side: 'source' } },
        { code: 'INTERFACE_PATH_CONTRADICTS_STEP', message: 'Server words about a step.', params: { binding: B_SOUTH_LOAD } },
        { code: 'INTERFACE_SOMETHING_NEW', message: 'Server words.', params: {} },
      ],
    } satisfies InterfaceRouteChangePreview);
    renderDialog(toLab);
    const shown = await screen.findByRole('dialog');
    await within(shown).findByText('Load: the deployment Warehouse Prod does not belong to the new application.');
    expect(within(shown).getByRole('heading', { name: 'Change the applications' })).toBeInTheDocument();
    expect(shown).toHaveTextContent('Target application: Warehouse → Lab');
    expect(shown).toHaveTextContent('Nothing is removed. The instances and their configurations stay.');
    expect(shown).toHaveTextContent('Extract: the deployment ERP Prod serves none of the companies of its instance.');
    expect(shown).toHaveTextContent('A configuration of this interface does not fit this change.');
    expect(shown).toHaveTextContent('This change cannot be made on this interface.');
    expect(shown).not.toHaveTextContent(/Server words|of its flow|new route/);
    expect(confirmButton('Change the applications')).toBeDisabled();
  });

  it('names a change of middleware alone in its title', async () => {
    const LAB_AS_HUB: InterfaceRouteChangeCommand = { operation: 'change_interface_route', interface_id: INT, middleware_application_ids: [LAB] };
    mocks.preview.mockResolvedValueOnce({ ...routePreview([], { route_changed: false, removes: [], connections_unlinked: { ids: null, count: 0 } }), command: { interface_id: INT, middleware_application_ids: [LAB] } });
    renderDialog(LAB_AS_HUB);
    const shown = await screen.findByRole('dialog');
    expect(await within(shown).findByText('Middleware applications: Hub → Lab')).toBeInTheDocument();
    expect(within(shown).getByRole('heading', { name: 'Change the middleware applications' })).toBeInTheDocument();
  });

  it('closes on Escape without writing', async () => {
    mocks.preview.mockResolvedValueOnce(routePreview());
    const { onClose } = renderDialog();
    await ready();
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('speaks French', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    mocks.preview.mockResolvedValueOnce(routePreview());
    renderDialog();
    const shown = await screen.findByRole('dialog');
    await within(shown).findByText('Cable North');
    expect(shown).toHaveTextContent('2 instances supprimées');
    expect(shown).toHaveTextContent('Règles de mappage limitées à un tronçon supprimé');
    expect(within(shown).getByRole('heading', { name: 'Changer la route' })).toBeInTheDocument();
  });
});
