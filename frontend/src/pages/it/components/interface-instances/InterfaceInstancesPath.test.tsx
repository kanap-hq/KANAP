import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceInstancesTab from './InterfaceInstancesTab';

const get = vi.fn();
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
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
  requestPreview: vi.fn(), apply: vi.fn(), confirm: vi.fn(), close: vi.fn(),
}));
vi.mock('../../../../components/interface-changes/useInterfaceChange', () => ({
  useInterfaceChange: () => ({ ...change.state, requestPreview: change.requestPreview, apply: change.apply, confirm: change.confirm, close: change.close }),
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LEGS = [
  { id: id(11), leg_type: 'extract', from_role: 'source', to_role: 'middleware', order_index: 0, job_name: null },
  { id: id(12), leg_type: 'transform', from_role: 'middleware', to_role: 'middleware', order_index: 1, job_name: null },
  { id: id(13), leg_type: 'load', from_role: 'middleware', to_role: 'target', order_index: 2, job_name: null },
];
const APPLICATIONS = { source: ['DPI', 301], middleware: ['EAI', 311], target: ['Lab', 321] } as const;
const ENVIRONMENTS = ['prod', 'qa'];
/** A deployment as the server names it: the only one of its environment, so its label is its environment. */
const deployment = (role: keyof typeof APPLICATIONS, environment: string) => {
  const [application, n] = APPLICATIONS[role];
  return { id: id(n + ENVIRONMENTS.indexOf(environment)), application_id: id(n + 50), environment, name: null, companies: [], shared: true, alone: true,
    application_name: application, application_reference: 'APP-1' };
};
type Role = keyof typeof APPLICATIONS;
function usage(n: number, instance: number, leg: number, environment: string, extra = {}) {
  const [from, to] = [LEGS[leg].from_role as Role, LEGS[leg].to_role as Role];
  const { application_name: sourceName, ...source } = deployment(from, environment);
  const { application_name: targetName, ...target } = deployment(to, environment);
  return {
    id: id(n), interface_instance_id: id(instance), interface_leg_id: LEGS[leg].id, environment, status: 'active',
    shared_config_id: null, shared_leg_name: null, leg_type: LEGS[leg].leg_type, source_application_name: sourceName, target_application_name: targetName,
    source_environment: environment, target_environment: environment, source_deployment: source, target_deployment: target,
    cross_environment: false, outside_interface_instance_environment: false, source_endpoint: null, target_endpoint: null, env_notes: 'Kept', ...extra,
  };
}
const instance = (n: number, name: string | null, environment: string, usages: ReturnType<typeof usage>[]) => ({
  id: id(n), name, environment, lifecycle: 'active', usages, covered_legs: usages.length, total_legs: 3,
  continuity: 'continuous', restriction: [], effective_companies: [{ id: id(91), name: 'Fromage Nord' }],
});
const NORD = instance(1, 'Nord', 'prod', [
  usage(21, 1, 0, 'prod', { shared_config_id: id(81), shared_leg_name: 'DPI to EAI movements' }), usage(22, 1, 1, 'prod'), usage(23, 1, 2, 'prod'),
]);
const SUD = instance(2, 'Sud', 'prod', [usage(24, 2, 0, 'prod'), usage(26, 2, 2, 'prod')]);
const READ = {
  id: id(99), name: 'Orders', lifecycle: 'active', source_application_name: 'DPI', target_application_name: 'Lab', legs: LEGS,
  effective_companies: [{ id: id(91), name: 'Fromage Nord' }, { id: id(92), name: 'Fromage Sud' }],
  instances: [NORD, SUD], unassigned_bindings: [],
};

/** The deployments the server offers a cell: its environment's, every one with `all`; none in Test. */
function choices(params: Record<string, string>) {
  const leg = LEGS.find((row) => row.id === params.interface_leg_id)!;
  const offered = (role: Role) => (params.environment === 'test' ? []
    : (params.source_environment === 'all' ? ENVIRONMENTS : [params.environment]).map((environment) => deployment(role, environment)));
  const [source, target] = [offered(leg.from_role as Role), offered(leg.to_role as Role)];
  return {
    environment: params.environment, interface_leg_id: leg.id, from_role: leg.from_role, to_role: leg.to_role, source, target,
    suggested_source_deployment_id: source[0]?.id ?? null, suggested_target_deployment_id: null,
    conflicts: params.environment === 'test' ? [{ side: 'source', code: 'no_deployment' }, { side: 'target', code: 'no_deployment' }]
      : leg.leg_type === 'transform' ? [{ side: 'target', code: 'path_conflict' }] : [],
    configurations: [],
  };
}

function renderTab(canManage = true) {
  get.mockImplementation((url: string, config?: { params?: Record<string, string> }) => Promise.resolve({
    data: url.endsWith('/binding-deployments') ? choices(config!.params!) : READ,
  }));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
/** The path as `InterfacePath` writes it, over several elements. */
const pathText = (scope: HTMLElement, text: string) => within(scope).getByText((_, node) => node?.tagName === 'P' && node.textContent === text);
const noUuid = () => expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
async function choose(scope: HTMLElement, field: string, option: string, index = 0) {
  fireEvent.mouseDown(within(scope).getAllByRole('combobox', { name: field })[index]);
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
}
const choiceCalls = () => get.mock.calls.filter(([url]) => String(url).endsWith('/binding-deployments')).map(([, config]) => config.params);
/** Shows what the change window would show: a preview, with its command. */
const showChange = (state: Record<string, unknown>) => () => { change.state = { ...IDLE, open: true, ...state }; return Promise.resolve(undefined); };
const preview = (command: object, extra: object = {}) => ({
  command, creates: [], removes: [], usages: [], signals: [], blockers: [], requires_confirmation: true, fingerprint: 'f',
  gaps: { created: [], changed: [], removed: [] }, ...extra,
});

describe('InterfaceInstancesTab, composing a path', { timeout: 20_000 }, () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    change.state = { ...IDLE };
    for (const fn of [change.requestPreview, change.apply, change.confirm]) fn.mockReset();
  });
  afterEach(cleanup);

  it('adds a second production instance with its name, companies and first binding, nothing chosen for the person', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add an instance in Prod' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance' });
    const add = within(dialog).getByRole('button', { name: 'Add' });
    expect(within(dialog).getByRole('combobox', { name: 'Environment' })).toHaveTextContent('Prod');
    await choose(dialog, 'Leg', 'Extract · DPI → Middleware');
    expect(within(dialog).getByRole('combobox', { name: 'DPI' })).toHaveTextContent('Choose a deployment');
    expect(within(dialog).getByRole('combobox', { name: 'Middleware' })).toHaveTextContent('Choose a deployment');
    // The server's suggestion is offered, not taken.
    expect(await within(dialog).findByText('Suggestion: DPI Prod')).toBeInTheDocument();
    expect(add).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use the suggestion for DPI' }));
    await choose(dialog, 'Middleware', 'EAI Prod');
    expect(pathText(dialog, 'Prod instance · DPI Prod → EAI Prod → Missing link')).toBeInTheDocument();
    // Prod already has instances: the name tells this one apart.
    expect(add).toBeDisabled();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Ouest' } });
    await choose(dialog, 'Companies', 'Fromage Sud');
    change.apply.mockResolvedValue(undefined);
    fireEvent.click(add);
    expect(change.apply).toHaveBeenCalledWith({
      operation: 'create_instance', interface_id: id(99), environment: 'prod', name: 'Ouest', company_ids: [id(92)],
      bindings: [{ interface_leg_id: id(11), source_instance_id: id(301), target_instance_id: id(311) }],
    });
    expect(choiceCalls()[0]).toEqual({ interface_leg_id: id(11), environment: 'prod' });
    noUuid();
  });

  it('offers the deployments of every environment on request, each with its real environment, and confirms the gap on its preview', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add an instance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance' });
    expect(within(dialog).getByRole('combobox', { name: 'Environment' })).not.toHaveTextContent(/\w/);
    await choose(dialog, 'Environment', 'QA');
    await choose(dialog, 'Leg', 'Extract · DPI → Middleware');
    await within(dialog).findByText('Suggestion: DPI QA');
    fireEvent.click(within(dialog).getByRole('button', { name: 'See the other environments' }));
    await waitFor(() => expect(choiceCalls().slice(-1)[0]).toEqual({ interface_leg_id: id(11), environment: 'qa', source_environment: 'all', target_environment: 'all' }));
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'DPI' }));
    const list = await screen.findByRole('listbox');
    await within(list).findByRole('option', { name: 'DPI Prod' });
    // Grouped under their real environment.
    expect(within(list).getAllByRole('option').map((option) => option.textContent)).toEqual(['Prod', 'DPI Prod', 'QA', 'DPI QA']);
    fireEvent.click(within(list).getByRole('option', { name: 'DPI Prod' }));
    await choose(dialog, 'Middleware', 'EAI Prod');
    expect(pathText(dialog, 'QA instance · DPI Prod → EAI Prod → Missing link')).toBeInTheDocument();
    expect(within(dialog).getByText('Production used outside production')).toBeInTheDocument();

    const sent = { operation: 'create_instance', interface_id: id(99), environment: 'qa',
      bindings: [{ interface_leg_id: id(11), source_instance_id: id(301), target_instance_id: id(311) }] };
    const after = { id: 'new:0', interface_leg_id: id(11), source_instance_id: id(301), target_instance_id: id(311), source_environment: 'prod',
      target_environment: 'prod', cross_environment: false, outside_interface_instance_environment: true };
    change.apply.mockImplementation(showChange({ preview: preview(sent, { gaps: { created: [{ binding_id: 'new:0', change: 'created', before: null, after }], changed: [], removed: [] } }) }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(change.apply).toHaveBeenCalledWith(sent);
    const confirmation = await screen.findAllByRole('dialog', { name: 'Add an instance' });
    const window = confirmation[confirmation.length - 1];
    expect(within(window).getByText("Extract: Uses an environment other than the instance's")).toBeInTheDocument();
    expect(within(window).getByText('Extract: Production used outside production')).toBeInTheDocument();
    fireEvent.click(within(window).getByRole('button', { name: 'Add' }));
    expect(change.confirm).toHaveBeenCalled();
    noUuid();
  });

  it('says in words why an end has no deployment, and never reads a pending read as none', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add an instance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance' });
    await choose(dialog, 'Environment', 'Test');
    await choose(dialog, 'Leg', 'Extract · DPI → Middleware');
    expect(within(dialog).queryByText('No deployment can be chosen in Test.')).toBeNull();
    expect(await within(dialog).findAllByText('No deployment can be chosen in Test.')).toHaveLength(2);
  });

  it('adds the binding of an empty cell to its instance, the path conflict said beside its end', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Transform · Prod · Sud' }));
    const dialog = await screen.findByRole('dialog', { name: 'Transform · Prod · Sud' });
    expect(await within(dialog).findByText('The adjacent leg of the instance uses a deployment this end cannot take.')).toBeInTheDocument();
    expect(choiceCalls()[0]).toEqual({ interface_leg_id: id(12), environment: 'prod', interface_instance_id: id(2) });
    await choose(dialog, 'Middleware', 'EAI Prod', 0);
    await choose(dialog, 'Middleware', 'EAI Prod', 1);
    expect(pathText(dialog, 'Prod instance · DPI Prod → EAI Prod → Lab Prod')).toBeInTheDocument();
    change.apply.mockResolvedValue(undefined);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(change.apply).toHaveBeenCalledWith({
      operation: 'create_binding', interface_instance_id: id(2), interface_leg_id: id(12), source_instance_id: id(311), target_instance_id: id(311),
    });
    noUuid();
  });

  it('saves only the field changed on a private cell, and opens a shared one without any field', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions on Extract · Prod · Sud' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' });
    expect(within(dialog).getByRole('combobox', { name: 'DPI' })).toHaveTextContent('DPI Prod');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getAllByPlaceholderText('File path, URL, queue name')[0], { target: { value: '/in' } });
    change.apply.mockResolvedValue(undefined);
    fireEvent.click(save);
    expect(change.apply).toHaveBeenCalledWith({ operation: 'update_binding', interface_binding_id: id(24), source_endpoint: '/in' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Extract · Prod · Sud' })).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Actions on Extract · Prod · Nord' }));
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'View' }));
    const shared = await screen.findByRole('dialog', { name: 'Extract · Prod · Nord' });
    expect(within(shared).getByText('Shared configuration of DPI to EAI movements')).toBeInTheDocument();
    expect(within(shared).queryByRole('combobox')).toBeNull();
    expect(within(shared).queryByRole('textbox')).toBeNull();
    expect(within(shared).queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('removes a binding on its preview, naming the binding, the links and the instance that goes with its last binding', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions on Load · Prod · Nord' }));
    const sent = { operation: 'delete_binding', interface_binding_id: id(23) };
    change.requestPreview.mockImplementation(showChange({ preview: preview(sent, { removes: [
      { table: 'interface_bindings', id: id(23) }, { table: 'interface_connection_links', id: id(70) }, { table: 'interface_instances', id: id(1) },
    ] }) }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    expect(change.requestPreview).toHaveBeenCalledWith(sent);
    const dialog = await screen.findByRole('dialog', { name: 'Remove the binding Load · Prod · Nord?' });
    expect(within(dialog).getByText('1 binding removed:')).toBeInTheDocument();
    expect(within(dialog).getByText('Load · EAI Prod → Lab Prod')).toBeInTheDocument();
    expect(within(dialog).getByText('1 link to a network connection removed')).toBeInTheDocument();
    expect(within(dialog).getByText('The instance Prod · Nord is removed with its last binding.')).toBeInTheDocument();
    expect(within(dialog).getByText('Active')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(change.confirm).toHaveBeenCalled();
    noUuid();
  });

  it('offers no gesture on the path to a reader', async () => {
    renderTab(false);
    expect(await screen.findByText('2 instances')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Actions on/ })).toBeNull();
    expect(choiceCalls()).toEqual([]);
  });
});
