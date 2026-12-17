import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceInstancesTab from './InterfaceInstancesTab';

const get = vi.fn();
const post = vi.fn();
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args) } }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'proposed', label: 'Proposed' }] },
    labelFor: (_field: string, code?: string | null) => ({ active: 'Active', proposed: 'Proposed' } as Record<string, string>)[code ?? ''] ?? '',
  }),
}));

// The change hook, as the screen sees it: each test sets what the window shows.
const IDLE = { open: false, preview: null, loading: false, applying: false, changed: false, blockers: [], error: null };
const change = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  onApplied: undefined as undefined | ((result: unknown) => void),
  requestPreview: vi.fn(), apply: vi.fn(), confirm: vi.fn(), close: vi.fn(),
}));
vi.mock('../../../../components/interface-changes/useInterfaceChange', () => ({
  useInterfaceChange: (onApplied: (result: unknown) => void) => {
    change.onApplied = onApplied;
    return { ...change.state, requestPreview: change.requestPreview, apply: change.apply, confirm: change.confirm, close: change.close };
  },
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LEGS = [
  { id: id(11), leg_type: 'extract', from_role: 'source', to_role: 'middleware', order_index: 0 },
  { id: id(12), leg_type: 'transform', from_role: 'middleware', to_role: 'middleware', order_index: 1 },
  { id: id(13), leg_type: 'load', from_role: 'middleware', to_role: 'target', order_index: 2 },
];
const deployment = (n: number, environment: string) => ({ id: id(n), application_id: id(n + 50), environment, name: null, companies: [], shared: true, alone: true });
const APPS = { extract: ['DPI', 'EAI'], transform: ['EAI', 'EAI'], load: ['EAI', 'Lab'] } as const;
function usage(n: number, instance: number | null, leg: number, environment: string, ends: [string, string] = [environment, environment], extra = {}) {
  const type = LEGS[leg].leg_type as keyof typeof APPS;
  return {
    id: id(n), interface_instance_id: instance ? id(instance) : null, interface_leg_id: LEGS[leg].id, environment, status: 'active',
    shared_config_id: null, shared_leg_name: null, leg_type: type,
    source_application_name: APPS[type][0], target_application_name: APPS[type][1],
    source_environment: ends[0], target_environment: ends[1],
    source_deployment: deployment(n + 100, ends[0]), target_deployment: deployment(n + 200, ends[1]),
    cross_environment: ends[0] !== ends[1], outside_interface_instance_environment: ends.some((end) => end !== environment),
    ...extra,
  };
}
const instance = (n: number, name: string | null, environment: string, usages: ReturnType<typeof usage>[], extra = {}) => ({
  id: id(n), name, environment, lifecycle: 'active', usages, covered_legs: usages.length, total_legs: 3,
  continuity: 'continuous', restriction: [], effective_companies: [{ id: id(91), name: 'Fromage Nord' }, { id: id(92), name: 'Fromage Sud' }], ...extra,
});
const NORD = instance(1, 'Nord', 'prod', [
  usage(21, 1, 0, 'prod', undefined, { shared_config_id: id(81), shared_leg_name: 'DPI to EAI movements' }), usage(22, 1, 1, 'prod'), usage(23, 1, 2, 'prod'),
]);
const SUD = instance(2, 'Sud', 'prod', [usage(24, 2, 0, 'prod'), usage(26, 2, 2, 'prod')], { lifecycle: 'proposed', continuity: 'incomplete' });
// Restricted to one company of the interface and one outside it; its deployments serve another one.
const QA = instance(3, null, 'qa', [usage(27, 3, 0, 'qa', ['prod', 'prod']), usage(28, 3, 1, 'qa', ['prod', 'qa']), usage(29, 3, 2, 'qa')], {
  continuity: 'discontinuous', restriction: [id(92), id(93)], effective_companies: [{ id: id(91), name: 'Fromage Nord' }],
});
const READ = {
  id: id(99), name: 'Orders', source_application_name: 'DPI', target_application_name: 'Lab', legs: LEGS,
  effective_companies: [{ id: id(91), name: 'Fromage Nord' }, { id: id(92), name: 'Fromage Sud' }],
  instances: [NORD, SUD, QA], unassigned_bindings: [usage(30, null, 0, 'test')],
};

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
function renderTab(read: object = READ, canManage = true, client = newClient()) {
  get.mockResolvedValue({ data: read });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const noUuid = () => expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
/** The reads of the interface itself; the tab also reads its network links once. */
const interfaceReads = () => get.mock.calls.filter(([url]) => url === `/interfaces/${id(99)}`).length;
const linkReads = () => get.mock.calls.filter(([url]) => url === `/interfaces/${id(99)}/connection-links`).length;
const openMenu = async (name: string) => fireEvent.click(await screen.findByRole('button', { name: `Actions on ${name}` }));
/** Shows what the change window would show: a preview, a refusal or a new preview. */
const showChange = (state: Record<string, unknown>) => () => { change.state = { ...IDLE, open: true, ...state }; return Promise.resolve(undefined); };
const bodyRows = () => screen.getAllByRole('row', { hidden: true }).length - 1;

async function editQa() {
  renderTab();
  await openMenu('QA');
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  change.apply.mockImplementation(showChange({}));
  return screen.findByRole('dialog', { name: 'Edit the instance QA' });
}

describe('InterfaceInstancesTab', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    post.mockReset();
    change.state = { ...IDLE };
    change.requestPreview.mockReset();
    change.apply.mockReset();
    change.confirm.mockReset();
  });
  afterEach(cleanup);

  it('puts each instance in its column, grouped by environment, with its own coverage and gaps in words', async () => {
    renderTab();
    expect(await screen.findByText('3 instances')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(`/interfaces/${id(99)}`, expect.objectContaining({ params: { include: 'instances,legs' } }));
    const [groups, columns] = screen.getAllByRole('row').slice(0, 2);
    // Two production instances side by side under one group; the QA one, alone there, does not repeat its group.
    expect(within(groups).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Leg', 'Prod', 'QA']);
    expect(within(groups).getByText('Prod').closest('th')).toHaveAttribute('colspan', '2');
    expect(within(columns).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'NordActive3 of 3 legs',
      'SudProposed2 of 3 legs',
      "ActiveRestricted to Fromage Sud and 1 company outside the interface's scope3 of 3 legsDiscontinuous path",
    ]);
    expect(screen.queryByText(/of 6 legs/)).toBeNull();
    // The incomplete instance misses a binding; only the discontinuous one says so.
    expect(screen.getAllByText('Missing binding')).toHaveLength(1);
    expect(screen.getAllByText('Discontinuous path')).toHaveLength(1);
    expect(screen.getByText('Shared configuration of DPI to EAI movements')).toBeInTheDocument();
    expect(screen.getAllByText('Production used outside production')).toHaveLength(2);
    expect(screen.getAllByText('Joins two different environments')).toHaveLength(1);
    expect(screen.getByText('1 binding to attach to an instance')).toBeInTheDocument();
    expect(screen.getByText('Test · Extract · DPI Test → EAI Test')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'View' })).toBeInTheDocument();
    noUuid();
  });

  it('reads a binding without status as configured, and counts the bindings outside the route', async () => {
    const sud = { ...SUD, usages: [{ ...SUD.usages[0], status: null }, SUD.usages[1], usage(31, 2, 0, 'prod', undefined, { interface_leg_id: null, leg_type: null })] };
    renderTab({ ...READ, instances: [NORD, sud, QA], unassigned_bindings: [] });
    expect(await screen.findByText('Configured')).toBeInTheDocument();
    expect(screen.getByText('1 binding outside the route')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rows' }));
    expect(bodyRows()).toBe(8);
    expect(screen.getByText('1 binding outside the route')).toBeInTheDocument();
    expect([...document.querySelectorAll('p, li, td')].map((node) => node.textContent ?? '').filter((text) => /^\s*[·:]/.test(text))).toEqual([]);
  });

  it('tells two instances without a name apart, in their headers and their menus', async () => {
    renderTab({ ...READ, instances: [{ ...NORD, name: null }, { ...SUD, name: null }, QA] });
    expect(await screen.findByText('No name 1')).toBeInTheDocument();
    expect(screen.getByText('No name 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions on Prod · No name 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions on QA' })).toBeInTheDocument();
  });

  it('reads the interface again each time the tab opens, and keeps what it shows when a read fails', async () => {
    const client = newClient();
    const first = renderTab(READ, true, client);
    expect(await screen.findByText('3 instances')).toBeInTheDocument();
    first.unmount();
    renderTab(READ, true, client);
    await waitFor(() => expect(interfaceReads()).toBe(2));
    expect(await screen.findByText('3 instances')).toBeInTheDocument();
    get.mockRejectedValue(new Error('offline'));
    change.onApplied?.(null);
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load interface');
    expect(screen.getByText('3 instances')).toBeInTheDocument();
  });

  it('hides the instance and its open editor on a refusal after a successful read', async () => {
    await editQa();
    expect(document.body).toHaveTextContent('Nord');
    get.mockRejectedValue({ response: { status: 403, data: { code: 'MODULE_RIGHT_REQUIRED' } } });
    change.onApplied?.(null);
    await screen.findByRole('alert');
    expect(document.body).not.toHaveTextContent('Nord');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says when the interface cannot be read', async () => {
    get.mockRejectedValue(new Error('offline'));
    render(
      <QueryClientProvider client={newClient()}>
        <ThemeProvider theme={createAppTheme('light')}><InterfaceInstancesTab interfaceId={id(99)} canManage /></ThemeProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load interface');
  });

  it('says when the interface has no instance yet', async () => {
    renderTab({ ...READ, instances: [], unassigned_bindings: [] });
    expect(await screen.findByText('No instance yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('lists the bindings in rows with each instance summed up, filtered by environment and company, filters kept across views', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Rows' }));
    expect(bodyRows()).toBe(8);
    const table = screen.getByRole('table');
    expect(within(table).getByText('2 of 3 legs')).toBeInTheDocument();
    expect(within(table).getByText('Discontinuous path')).toBeInTheDocument();
    expect(within(table).getByText("Restricted to Fromage Sud and 1 company outside the interface's scope")).toBeInTheDocument();
    const choose = async (field: string, option: string) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
    };
    await choose('Environment', 'QA');
    expect(bodyRows()).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: 'Columns', hidden: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Rows', hidden: true }));
    expect(bodyRows()).toBe(3);
    cleanup();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Rows' }));
    await choose('Companies', 'Fromage Sud');
    expect(bodyRows()).toBe(5);
  });

  it('shows the rows first beyond eight instances', async () => {
    const many = Array.from({ length: 9 }, (_, n) => instance(40 + n, `Site ${n + 1}`, 'prod', [usage(60 + n, 40 + n, 0, 'prod')]));
    renderTab({ ...READ, instances: many });
    expect(await screen.findByRole('button', { name: 'Rows' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('columnheader', { name: 'Instance' })).toBeInTheDocument();
  });

  it('offers a reader no gesture but the view of a cell', async () => {
    renderTab(READ, false);
    expect(await screen.findByText('3 instances')).toBeInTheDocument();
    // A reader only opens a cell that has a binding: no gesture on an instance, nothing to add.
    expect(screen.getAllByRole('button', { name: /^Actions on/ }).map((button) => button.getAttribute('aria-label'))
      .every((name) => /^Actions on (Extract|Transform|Load) · /.test(name ?? ''))).toBe(true);
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
  });

  it('renames an instance without touching a restriction that holds a company outside the interface', async () => {
    const dialog = await editQa();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Labo' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(change.apply).toHaveBeenCalledWith({ operation: 'update_instance', interface_instance_id: id(3), name: 'Labo', lifecycle: 'active' });
    get.mockClear();
    change.onApplied?.(null);
    await waitFor(() => expect(interfaceReads()).toBe(1));
    // The instance's links may have changed with it: the cells' summaries are read again.
    await waitFor(() => expect(linkReads()).toBeGreaterThan(0));
  });

  it('empties the name and the restriction of an instance', async () => {
    const dialog = await editQa();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: ' ' } });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Companies' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Fromage Sud' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save', hidden: true }));
    expect(change.apply).toHaveBeenCalledWith({ operation: 'update_instance', interface_instance_id: id(3), name: null, lifecycle: 'active', company_ids: [] });
  });

  it.each([
    ['a refusal of the screen', { code: 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', message: 'flow', params: {} },
      'The companies of an instance must be among the companies of the interface.'],
    ['a deployment out of rule, named from the read', { code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', message: 'flow',
      params: { binding: id(27), side: 'source', deployment: 'prod-technical', companies: 'Fromage Sud' } },
    'Extract: the deployment DPI Prod serves none of these companies (Fromage Sud).'],
    ['an unknown refusal', { code: 'INTERFACE_SOMETHING_NEW', message: 'Something new stops this change.', params: {} },
      'Something new stops this change.'],
  ])('shows %s', async (_, blocker, text) => {
    const dialog = await editQa();
    change.apply.mockImplementation(showChange({ blockers: [blocker] }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('prod-technical');
  });

  it('moves an instance to another environment on its named preview, and says when the preview changed', async () => {
    renderTab();
    await openMenu('Prod · Sud');
    const command = { operation: 'reclassify_instance', interface_instance_id: id(2), environment: 'qa' };
    change.requestPreview.mockImplementation(showChange({ changed: true, preview: {
      command, blockers: [], requires_confirmation: true, fingerprint: 'f', creates: [], removes: [], usages: [],
      signals: [{ code: 'INTERFACE_INSTANCE_LABEL_AMBIGUOUS', interface_instance_ids: [id(2), id(3)] }],
      gaps: { created: [{ binding_id: id(24), change: 'created', before: null, after: { ...usage(24, 2, 0, 'qa', ['prod', 'prod']), interface_leg_id: LEGS[0].id } }], changed: [], removed: [] },
      mapping_rules: { applicable: [{ title: 'Orders to QA' }], inapplicable: [{ title: 'Orders to Prod' }] },
    } }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'QA' }));
    expect(change.requestPreview).toHaveBeenCalledWith(command);
    const dialog = await screen.findByRole('dialog', { name: 'Change the environment of the instance Prod · Sud' });
    expect(dialog).toHaveTextContent('The situation changed. Check this preview before confirming.');
    expect(dialog).toHaveTextContent('Environment: Prod → QA');
    expect(dialog).toHaveTextContent('Mapping rules that now apply: Orders to QA');
    expect(dialog).toHaveTextContent('Mapping rules that no longer apply: Orders to Prod');
    expect(dialog).toHaveTextContent('Another instance of this environment has the same name.');
    expect(within(dialog).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      "Extract: Uses an environment other than the instance's", 'Extract: Production used outside production',
    ]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    expect(change.confirm).toHaveBeenCalledTimes(1);
    get.mockClear();
    change.onApplied?.(null);
    await waitFor(() => expect(interfaceReads()).toBe(1));
    noUuid();
  });

  it('adds an instance for a company from the copy plan of an instance, then goes through the change preview', async () => {
    renderTab();
    await openMenu('Prod · Nord');
    // The plan of a copy for Fromage Sud limited to Nord, as the server gives it: two bindings taken, one left out.
    const planBinding = (n: number, leg: number, copied: boolean, extra = {}) => ({
      binding_id: id(n), interface_instance_id: id(1), environment: 'prod', interface_leg_id: LEGS[leg].id, leg_type: LEGS[leg].leg_type,
      // The company's deployments, of the applications the binding names.
      order_index: leg, copied, reason: null, side: null, source: copied ? { ...deployment(n + 300, 'prod'), application_id: id(n + 150) } : null,
      target: copied ? { ...deployment(n + 400, leg === 0 ? 'qa' : 'prod'), application_id: id(n + 250) } : null, candidates: [], ...extra,
    });
    post.mockResolvedValue({ data: {
      company: { id: id(92), name: 'Fromage Sud' },
      interface_instances: [{ id: id(1), name: 'Nord', environment: 'prod', selected: true, copied: true }],
      bindings: [planBinding(21, 0, true), planBinding(22, 1, true), planBinding(23, 2, false, { reason: 'tie', side: 'target' })],
    } });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add an instance for a company' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance for a company from Prod · Nord' });
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toBeDisabled();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Company' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage Sud' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith(`/interfaces/${id(99)}/duplicate/preview`,
      { company_id: id(92), interface_instance_ids: [id(1)] }, expect.objectContaining({ signal: expect.anything() })));
    expect(await within(dialog).findByText(/Extract · DPI/)).toHaveTextContent('Extract · DPI Prod → EAI QA');
    expect(dialog).toHaveTextContent('Transform · EAI Prod → EAI Prod');
    expect(dialog).toHaveTextContent('Load · not copied, several deployments of Lab serve the company');
    expect(dialog).toHaveTextContent('The new bindings are private. Shared configuration of DPI to EAI movements stays with the instances that use it.');
    expect(dialog).not.toHaveTextContent('already restricted');
    // A name tells it apart from Nord, in the same environment.
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toBeDisabled();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Sud bis' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(change.requestPreview).toHaveBeenCalledWith({
      operation: 'create_instance', interface_id: id(99), environment: 'prod', name: 'Sud bis', company_ids: [id(92)],
      bindings: [
        { interface_leg_id: LEGS[0].id, source_instance_id: id(321), target_instance_id: id(421) },
        { interface_leg_id: LEGS[1].id, source_instance_id: id(322), target_instance_id: id(422) },
      ],
    });
    expect(change.apply).not.toHaveBeenCalled();
    noUuid();
  });

  it('says once which legs another instance of the environment holds, and comes back to its choices on Cancel', async () => {
    const client = newClient();
    const view = renderTab(READ, true, client);
    await openMenu('Prod · Nord');
    post.mockResolvedValue({ data: {
      company: { id: id(92), name: 'Fromage Sud' },
      interface_instances: [{ id: id(1), name: 'Nord', environment: 'prod', selected: true, copied: true }],
      bindings: [0, 1].map((leg) => ({ binding_id: id(22 + leg), interface_instance_id: id(1), environment: 'prod', interface_leg_id: LEGS[leg + 1].id,
        leg_type: LEGS[leg + 1].leg_type, order_index: leg + 1, copied: true, reason: null, side: null,
        source: { ...deployment(330 + leg, 'prod'), application_id: id(172 + leg) }, target: { ...deployment(430 + leg, 'prod'), application_id: id(272 + leg) }, candidates: [] })),
    } });
    // As the server refuses it while the former unique key stands: one blocker per binding of the command.
    const taken = (n: number) => ({ code: 'INTERFACE_BINDING_TAKEN', message: 'Binding already exists for this leg and environment', params: { binding: `new:${n}`, environment: 'prod' } });
    change.requestPreview.mockImplementation((command: unknown) => {
      change.state = { ...IDLE, open: true, blockers: [taken(0), taken(1)], preview: {
        command, blockers: [taken(0), taken(1)], requires_confirmation: false, fingerprint: 'f', creates: [], removes: [], usages: [], signals: [],
        gaps: { created: [], changed: [], removed: [] },
      } };
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add an instance for a company' }));
    let dialog = await screen.findByRole('dialog', { name: 'Add an instance for a company from Prod · Nord' });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Company' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage Sud' }));
    await within(dialog).findByText(/Transform · EAI/);
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Sud bis' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    const preview = await screen.findByRole('dialog', { name: 'Add an instance for a company' });
    expect(within(preview).getAllByRole('listitem').map((item) => item.textContent))
      .toEqual(['Another instance of this environment already holds these legs: Transform, Load.']);
    expect(screen.queryByRole('dialog', { name: /from Prod · Nord/ })).toBeNull();

    // Cancel of the preview: the window comes back with the company and the name chosen.
    change.state = { ...IDLE };
    view.rerender(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}><InterfaceInstancesTab interfaceId={id(99)} canManage /></ThemeProvider>
      </QueryClientProvider>,
    );
    dialog = await screen.findByRole('dialog', { name: 'Add an instance for a company from Prod · Nord' });
    expect(within(dialog).getByRole('combobox', { name: 'Company' })).toHaveTextContent('Fromage Sud');
    expect(within(dialog).getByPlaceholderText('e.g., North site')).toHaveValue('Sud bis');
  });

  it('offers no company the instance is restricted to, and names another instance of its environment restricted to the one chosen', async () => {
    const sud = { ...SUD, restriction: [id(92)] };
    renderTab({ ...READ, instances: [NORD, sud, QA] });
    post.mockResolvedValue({ data: { company: { id: id(92), name: 'Fromage Sud' }, interface_instances: [], bindings: [] } });
    await openMenu('Prod · Sud');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add an instance for a company' }));
    let dialog = await screen.findByRole('dialog', { name: 'Add an instance for a company from Prod · Sud' });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Company' }));
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Fromage Nord']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await openMenu('Prod · Nord');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add an instance for a company' }));
    dialog = await screen.findByRole('dialog', { name: 'Add an instance for a company from Prod · Nord' });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Company' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage Sud' }));
    expect(await within(dialog).findByText('Prod · Sud is already restricted to this company.')).toBeInTheDocument();
  });

  it('offers no instance for a company when the copy takes none of its bindings', async () => {
    renderTab();
    await openMenu('QA');
    post.mockResolvedValue({ data: {
      company: { id: id(91), name: 'Fromage Nord' },
      interface_instances: [{ id: id(3), name: null, environment: 'qa', selected: true, copied: false }],
      bindings: [{ binding_id: id(27), interface_instance_id: id(3), environment: 'qa', interface_leg_id: LEGS[0].id, leg_type: 'extract',
        order_index: 0, copied: false, reason: 'no_deployment', side: 'source', source: null, target: null, candidates: [] }],
    } });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add an instance for a company' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance for a company from QA' });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Company' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage Nord' }));
    expect(await within(dialog).findByText('None of its bindings can be copied: this instance is not created.')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Extract · not copied, no deployment of DPI serves the company');
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Labo bis' } });
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  it('deletes an instance in one write, counting from the preview and naming what the read knows', async () => {
    renderTab();
    await openMenu('Prod · Nord');
    const command = { operation: 'delete_instance', interface_instance_id: id(1) };
    change.requestPreview.mockImplementation(showChange({ preview: {
      command, blockers: [], requires_confirmation: false, fingerprint: 'f', creates: [], usages: [], signals: [],
      removes: [
        ...[21, 22, 23, 77].map((n) => ({ table: 'interface_bindings', id: id(n) })),
        { table: 'interface_connection_links', id: id(71) }, { table: 'interface_connection_links', id: id(72) },
        { table: 'interface_instances', id: id(1) },
      ],
      gaps: { created: [], changed: [], removed: [] },
    } }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(change.requestPreview).toHaveBeenCalledTimes(1);
    expect(change.requestPreview).toHaveBeenCalledWith(command);
    const dialog = await screen.findByRole('dialog', { name: 'Delete the instance Prod · Nord?' });
    expect(dialog).toHaveTextContent('Active');
    expect(dialog).toHaveTextContent('4 bindings removed:');
    expect(dialog).toHaveTextContent('Extract · DPI Prod → EAI Prod');
    expect(dialog).toHaveTextContent('and 1 other');
    expect(dialog).toHaveTextContent('2 links to network connections removed');
    expect(dialog).toHaveTextContent('Shared items kept: Shared configuration of DPI to EAI movements');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(change.confirm).toHaveBeenCalledTimes(1);
    noUuid();
  });
});

describe('InterfaceInstancesTab opened on an instance', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
  });
  afterEach(cleanup);

  function renderOpened(openInstanceId: string) {
    get.mockResolvedValue({ data: READ });
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) { scrolled.push(this); };
    render(
      <QueryClientProvider client={newClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceInstancesTab interfaceId={id(99)} canManage={false} openInstanceId={openInstanceId} />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    return scrolled;
  }
  const opened = () => document.querySelectorAll('[aria-current="true"]');

  it('marks the instance of the address and brings it into view', async () => {
    const scrolled = renderOpened(id(2));
    await screen.findByText('3 instances');
    expect([...opened()].map((cell) => cell.textContent)).toEqual(['SudProposed2 of 3 legs']);
    expect(scrolled).toEqual([opened()[0]]);
    fireEvent.click(screen.getByRole('button', { name: 'Rows' }));
    expect([...opened()].map((cell) => cell.textContent)).toEqual(['SudProposed2 of 3 legs']);
  });

  it('opens the tab as usual on an instance it does not hold', async () => {
    const scrolled = renderOpened(id(55));
    await screen.findByText('3 instances');
    expect(opened()).toHaveLength(0);
    expect(scrolled).toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
