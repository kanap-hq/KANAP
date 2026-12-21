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
function usage(n: number, instance: number, leg: number, environment: string, ends: [string, string] = [environment, environment], extra = {}) {
  const type = LEGS[leg].leg_type as keyof typeof APPS;
  return {
    id: id(n), interface_instance_id: id(instance), interface_leg_id: LEGS[leg].id, environment, status: 'active',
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
  treatments: [], deployments: [], deliveries: [], middleware: [], id: id(99), name: 'Orders', source_application_name: 'DPI', target_application_name: 'Lab', legs: LEGS,
  effective_companies: [{ id: id(91), name: 'Fromage Nord' }, { id: id(92), name: 'Fromage Sud' }],
  instances: [NORD, SUD, QA],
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
const interfaceReads = () => get.mock.calls.filter(([url]) => url === `/interfaces/${id(99)}/instance-editor`).length;
const openMenu = async (name: string) => {
  fireEvent.click(await screen.findByRole('button', { name: 'Actions on ' + name }));
};
/** Shows what the change window would show: a preview, a refusal or a new preview. */
const showChange = (state: Record<string, unknown>) => () => { change.state = { ...IDLE, open: true, ...state }; return Promise.resolve(undefined); };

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

  it('renames an instance without touching a restriction that holds a company outside the interface', async () => {
    const dialog = await editQa();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Labo' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(change.apply).toHaveBeenCalledWith({ operation: 'update_instance', interface_instance_id: id(3), name: 'Labo' });
    get.mockClear();
    change.onApplied?.(null);
    await waitFor(() => expect(interfaceReads()).toBe(1));
  });

  it('empties the name and the restriction of an instance', async () => {
    const dialog = await editQa();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: ' ' } });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Limit to these companies' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Fromage Sud' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save', hidden: true }));
    expect(change.apply).toHaveBeenCalledWith({ operation: 'update_instance', interface_instance_id: id(3), name: null, company_ids: [] });
  });

  it.each([
    ['a duplicate path', { code: 'INTERFACE_INSTANCE_DUPLICATE_PATH', message: 'flow', params: {} },
      'An instance already uses this path for the same companies in this environment. Specify a different job or endpoint for a parallel transfer.'],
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
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Change the environment' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Change the environment of the instance Prod · Sud' })).getByRole('button', { name: 'QA' }));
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
    render(
      <QueryClientProvider client={newClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceInstancesTab interfaceId={id(99)} canManage={false} openInstanceId={openInstanceId} />
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }
  it('keeps every instance open on a legacy deep link and collapses just one section on request', async () => {
    renderOpened(id(2));
    const south = await screen.findByRole('button', { name: 'Prod · Sud' });
    expect(screen.queryByRole('combobox', { name: 'Instance' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Actions on Prod/ })).toBeNull();
    const diagrams = () => screen.getAllByRole('region', { name: 'Dependencies between inputs and outputs' });
    expect(diagrams()).toHaveLength(3);
    fireEvent.click(south);
    expect(south).toHaveAttribute('aria-expanded', 'false');
    expect(diagrams()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'QA' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(south);
    expect(diagrams()).toHaveLength(3);
    noUuid();
  });
  it('keeps all instances for an unknown instance', async () => {
    renderOpened(id(55));
    expect(await screen.findAllByRole('region', { name: 'Dependencies between inputs and outputs' })).toHaveLength(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
