import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceInstancesTab from './InterfaceInstancesTab';
import { SUD, READ, choices, deployment, id } from './pathTestData';

const get = vi.fn();
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'proposed', label: 'Proposed' }] },
    labelFor: (_field: string, code?: string | null) => ({ active: 'Active', proposed: 'Proposed' } as Record<string, string>)[code ?? ''] ?? '',
  }),
}));

// The change hook, as the screen sees it: each test sets what the window shows.
const IDLE = { open: false, preview: null, loading: false, applying: false, changed: false, blockers: [], error: null, errorCode: null };
const change = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  onApplied: (() => undefined) as (result?: unknown) => void,
  requestPreview: vi.fn(), apply: vi.fn(), confirm: vi.fn(), close: vi.fn(),
}));
vi.mock('../../../../components/interface-changes/useInterfaceChange', () => ({
  useInterfaceChange: (onApplied: () => void) => {
    change.onApplied = onApplied;
    return { ...change.state, requestPreview: change.requestPreview, apply: change.apply, confirm: change.confirm, close: change.close };
  },
}));

function renderTab(canManage = true, read: object = READ) {
  get.mockImplementation((url: string, config?: { params?: Record<string, string> }) => Promise.resolve({
    data: url.endsWith('/binding-deployments') ? choices(config!.params!) : read,
  }));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
/** The path as `InterfacePath` writes it, over several elements. */
const pathText = (scope: HTMLElement, text: string) => within(scope).getByText((_, node) => node?.tagName === 'P' && node.textContent === text);
const noUuid = () => expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
async function choose(scope: HTMLElement, field: string, option: string) {
  fireEvent.mouseDown(within(scope).getByRole('combobox', { name: field }));
  fireEvent.click(await within(await screen.findByRole('listbox')).findByRole('option', { name: option }));
}
const field = (scope: HTMLElement, name: string) => within(scope).getByRole('combobox', { name });
const choiceCalls = () => get.mock.calls.filter(([url]) => String(url).endsWith('/binding-deployments')).map(([, config]) => config.params);
const interfaceReads = () => get.mock.calls.filter(([url]) => !String(url).endsWith('/binding-deployments')).length;
/** Shows what the change window would show: a preview, a refusal. */
const showChange = (state: Record<string, unknown>) => () => { change.state = { ...IDLE, open: true, ...state }; return Promise.resolve(undefined); };
const preview = (command: object, extra: object = {}) => ({
  command, creates: [], removes: [], usages: [], signals: [], blockers: [], requires_confirmation: true, fingerprint: 'f',
  gaps: { created: [], changed: [], removed: [] }, ...extra,
});
async function openCell(actions: string, item: string, title: string) {
  fireEvent.click(await screen.findByRole('button', { name: actions }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  return screen.findByRole('dialog', { name: title });
}
const toggleOthers = (scope: HTMLElement) => fireEvent.click(within(scope).getByRole('button', { name: 'See the other environments' }));

describe('InterfaceInstancesTab, composing a path', () => {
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
    expect(field(dialog, 'Environment')).toHaveTextContent('Prod');
    expect(field(dialog, 'Leg')).toHaveTextContent('Choose');
    await choose(dialog, 'Leg', 'Extract · DPI → Middleware');
    expect(field(dialog, 'DPI')).toHaveTextContent('Choose a deployment');
    expect(field(dialog, 'Middleware')).toHaveTextContent('Choose a deployment');
    // The server's suggestion, its only candidate, is offered and not taken.
    expect(await within(dialog).findByText('Suggestion: DPI Prod')).toBeInTheDocument();
    expect(add).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use the suggestion for DPI' }));
    await choose(dialog, 'Middleware', 'EAI Prod');
    expect(pathText(dialog, 'Prod instance · DPI Prod → EAI Prod → Missing link')).toBeInTheDocument();
    // Prod already has instances: the name tells this one apart; a name already there is said, not refused.
    expect(add).toBeDisabled();
    const name = within(dialog).getByPlaceholderText('e.g., North site');
    fireEvent.change(name, { target: { value: ' nord ' } });
    expect(within(dialog).getByText(/has the same name/)).toBeInTheDocument();
    expect(add).toBeEnabled();
    fireEvent.change(name, { target: { value: 'Ouest' } });
    expect(within(dialog).queryByText(/has the same name/)).toBeNull();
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

  it('empties both ends when the environment or the leg changes', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add an instance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance' });
    expect(field(dialog, 'Environment')).toHaveTextContent('Choose');
    const pick = async () => {
      await choose(dialog, 'DPI', 'DPI Prod');
      await choose(dialog, 'Middleware', 'EAI Prod');
    };
    await choose(dialog, 'Environment', 'Prod');
    await choose(dialog, 'Leg', 'Extract · DPI → Middleware');
    await within(dialog).findByText('Suggestion: DPI Prod');
    await pick();
    await choose(dialog, 'Environment', 'QA');
    expect(field(dialog, 'DPI')).toHaveTextContent('Choose a deployment');
    expect(field(dialog, 'Middleware')).toHaveTextContent('Choose a deployment');
    await choose(dialog, 'Environment', 'Prod');
    await within(dialog).findByText('Suggestion: DPI Prod');
    await pick();
    await choose(dialog, 'Leg', 'Load · Middleware → Lab');
    expect(field(dialog, 'Middleware')).toHaveTextContent('Choose a deployment');
    expect(field(dialog, 'Lab')).toHaveTextContent('Choose a deployment');
  });

  it('offers every environment on request, keeping the end chosen, and confirms the gap on its preview', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add an instance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance' });
    await choose(dialog, 'Environment', 'QA');
    await choose(dialog, 'Leg', 'Extract · DPI → Middleware');
    await within(dialog).findByText('Suggestion: DPI QA');
    await choose(dialog, 'DPI', 'DPI QA');
    const others = within(dialog).getByRole('button', { name: 'See the other environments' });
    expect(others).toHaveAttribute('aria-pressed', 'false');
    toggleOthers(dialog);
    expect(others).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(choiceCalls().slice(-1)[0]).toEqual({ interface_leg_id: id(11), environment: 'qa', source_environment: 'all', target_environment: 'all' }));
    expect(field(dialog, 'DPI')).toHaveTextContent('DPI QA');
    fireEvent.mouseDown(field(dialog, 'DPI'));
    const list = await screen.findByRole('listbox');
    await within(list).findByRole('option', { name: 'DPI Prod' });
    // Each deployment says its real environment; no heading is read as an option.
    expect(within(list).getAllByRole('option').map((option) => option.textContent)).toEqual(['DPI Prod', 'DPI QA']);
    fireEvent.click(within(list).getByRole('option', { name: 'DPI Prod' }));
    await choose(dialog, 'Middleware', 'EAI Prod');
    expect(pathText(dialog, 'QA instance · DPI Prod → EAI Prod → Missing link')).toBeInTheDocument();
    expect(within(dialog).getByText('Production used outside production')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Labo' } });

    const sent = { operation: 'create_instance', interface_id: id(99), environment: 'qa', name: 'Labo',
      bindings: [{ interface_leg_id: id(11), source_instance_id: id(301), target_instance_id: id(311) }] };
    const after = { id: 'new:0', interface_leg_id: id(11), source_instance_id: id(301), target_instance_id: id(311), source_environment: 'prod',
      target_environment: 'prod', cross_environment: false, outside_interface_instance_environment: true };
    change.apply.mockImplementation(showChange({ preview: preview(sent, { gaps: { created: [{ binding_id: 'new:0', change: 'created', before: null, after }], changed: [], removed: [] } }) }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(change.apply).toHaveBeenCalledWith(sent);
    const window = await screen.findByRole('dialog', { name: 'Add an instance' });
    expect(window).not.toBe(dialog);
    expect(within(window).getByText("Extract: Uses an environment other than the instance's")).toBeInTheDocument();
    expect(within(window).getByText('Extract: Production used outside production')).toBeInTheDocument();
    fireEvent.click(within(window).getByRole('button', { name: 'Add' }));
    expect(change.confirm).toHaveBeenCalled();
    noUuid();
  });

  it('says in words why an end has no deployment, never reading a pending or failed read as none', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add an instance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an instance' });
    await choose(dialog, 'Environment', 'Test');
    await choose(dialog, 'Leg', 'Extract · DPI → Middleware');
    expect(within(dialog).queryByText('No deployment can be chosen in Test.')).toBeNull();
    expect(await within(dialog).findAllByText('No deployment can be chosen in Test.')).toHaveLength(2);
    get.mockImplementation((url: string) => (url.endsWith('/binding-deployments') ? Promise.reject(new Error('down')) : Promise.resolve({ data: READ })));
    await choose(dialog, 'Environment', 'QA');
    expect(await within(dialog).findByText('The deployments could not be read.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/No deployment can be chosen/)).toBeNull();
  });

  it('tells two ends of one name apart, says the relay the adjacent leg requires, and sends the status shown', async () => {
    renderTab();
    const dialog = await openCell('Actions on QA', 'Add a binding: Transform', 'Transform · QA');
    expect(choiceCalls()[0]).toEqual({ interface_leg_id: id(12), environment: 'qa', interface_instance_id: id(3) });
    expect(await within(dialog).findByText('The adjacent leg of the instance requires a deployment from another environment, listed with the other environments.')).toBeInTheDocument();
    // Its only candidate is suggested, not chosen.
    expect(within(dialog).getByText('Suggestion: EAI QA')).toBeInTheDocument();
    expect(field(dialog, 'Middleware · target')).toHaveTextContent('Choose a deployment');
    toggleOthers(dialog);
    await choose(dialog, 'Middleware · source', 'EAI Prod');
    expect(within(dialog).queryByText(/requires a deployment from another environment/)).toBeNull();
    await choose(dialog, 'Middleware · target', 'EAI QA');
    expect(field(dialog, 'Status')).toHaveTextContent('Proposed');
    change.apply.mockResolvedValue(undefined);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(change.apply).toHaveBeenCalledWith({
      operation: 'create_binding', interface_instance_id: id(3), interface_leg_id: id(12), source_instance_id: id(311), target_instance_id: id(312), status: 'proposed',
      // The only middleware of the cell, sent without a field.
      integration_tool_application_id: id(361),
    });
    expect(within(dialog).queryByRole('combobox', { name: 'Integration tool' })).toBeNull();
    noUuid();
  });

  it('asks for the integration tool of a new binding among several middleware applications, and never chooses it', async () => {
    renderTab();
    const esb = { ...deployment('middleware', 'qa'), id: id(371), application_id: id(372), application_name: 'ESB' };
    get.mockImplementation((url: string, config?: { params?: Record<string, string> }) => {
      if (!url.endsWith('/binding-deployments')) return Promise.resolve({ data: READ });
      const listed = choices(config!.params!);
      return Promise.resolve({ data: { ...listed, target: [...listed.target, esb] } });
    });
    const dialog = await openCell('Actions on QA', 'Add a binding: Transform', 'Transform · QA');
    expect(await within(dialog).findByRole('combobox', { name: 'Integration tool' })).toHaveTextContent('Choose');
    toggleOthers(dialog);
    await choose(dialog, 'Middleware · source', 'EAI Prod');
    await choose(dialog, 'Middleware · target', 'EAI QA');
    change.apply.mockResolvedValue(undefined);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(change.apply).toHaveBeenCalledTimes(1);
    expect(change.apply.mock.calls[0][0]).not.toHaveProperty('integration_tool_application_id');
  });

  it('sends a field emptied as null and only the end moved, and names the deployment chosen in a refusal', async () => {
    renderTab();
    const dialog = await openCell('Actions on Extract · Prod · Sud', 'Edit', 'Extract · Prod · Sud');
    expect(field(dialog, 'DPI')).toHaveTextContent('DPI Prod');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByDisplayValue('Kept'), { target: { value: '' } });
    toggleOthers(dialog);
    await waitFor(() => expect(choiceCalls()).toHaveLength(2));
    await choose(dialog, 'DPI', 'DPI QA');
    change.apply.mockImplementation(showChange({ blockers: [{ code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', message: 'The source deployment "Prod"…',
      params: { binding: id(24), side: 'source', deployment: 'QA', companies: 'Fromage Sud' } }] }));
    fireEvent.click(save);
    expect(change.apply).toHaveBeenCalledWith({ operation: 'update_binding', interface_binding_id: id(24), env_notes: null, source_instance_id: id(302) });
    const window = await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' });
    expect(within(window).getByText('Extract: the deployment DPI QA serves none of these companies (Fromage Sud).')).toBeInTheDocument();
  });

  it('shows a stored end the server no longer offers, marked, at its place', async () => {
    const old = { ...SUD.usages[0].source_deployment, id: id(399), name: 'Old' };
    const sud = { ...SUD, usages: [{ ...SUD.usages[0], source_deployment: old }, SUD.usages[1]] };
    renderTab(true, { ...READ, instances: [READ.instances[0], sud, READ.instances[2]] });
    const dialog = await openCell('Actions on Extract · Prod · Sud', 'Edit', 'Extract · Prod · Sud');
    await waitFor(() => expect(field(dialog, 'DPI')).toHaveTextContent('DPI Prod · Old (no longer offered)'));
    fireEvent.mouseDown(field(dialog, 'DPI'));
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').map((option) => option.textContent)).toEqual(['DPI Prod', 'DPI Prod · Old (no longer offered)']);
  });

  it('opens a shared cell with its effective values in read-only fields', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions on Extract · Prod · Nord' }));
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'View' }));
    const shared = await screen.findByRole('dialog', { name: 'Extract · Prod · Nord' });
    expect(within(shared).getByText('Shared configuration of DPI to EAI movements')).toBeInTheDocument();
    for (const select of within(shared).getAllByRole('combobox')) expect(select).toHaveAttribute('aria-disabled', 'true');
    for (const field of within(shared).getAllByRole('textbox')) expect(field).toBeDisabled();
    expect(within(shared).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(choiceCalls()).toEqual([]);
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

  it('says in its own words a refusal of what changed meanwhile, an invalid change and a shared leg, and reads the interface again', async () => {
    renderTab();
    const dialog = await openCell('Actions on Prod · Sud', 'Add a binding: Transform', 'Transform · Prod · Sud');
    await choose(dialog, 'Middleware · source', 'EAI Prod');
    await choose(dialog, 'Middleware · target', 'EAI Prod');
    const reads = interfaceReads();
    change.apply.mockImplementation(showChange({ error: 'Binding not found', errorCode: 'INTERFACE_BINDING_NOT_FOUND' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This changed meanwhile. The interface now shows its current state.')).toBeInTheDocument();
    expect(screen.queryByText('Binding not found')).toBeNull();
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(reads));
    change.apply.mockImplementation(showChange({ error: 'This change is not valid.', errorCode: 'INTERFACE_COMMAND_INVALID' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save', hidden: true }));
    expect(await screen.findByText('The change could not be made.')).toBeInTheDocument();
    change.apply.mockImplementation(showChange({ blockers: [{ code: 'INTERFACE_SHARING_CELL_MIDDLEWARE', message: 'A binding of this step…', params: {} }] }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save', hidden: true }));
    expect(await screen.findByText('A binding of this leg uses another middleware than its half-interface.')).toBeInTheDocument();
  });

  it('offers to add a binding for each empty leg from the instance menu, in both views, and no instance without legs', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Rows' }));
    expect(screen.getByRole('button', { name: 'Add an instance' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions on Prod · Sud' }));
    expect(screen.getAllByRole('menuitem', { name: /^Add a binding/ }).map((item) => item.textContent)).toEqual(['Add a binding: Transform']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add a binding: Transform' }));
    expect(await screen.findByRole('dialog', { name: 'Transform · Prod · Sud' })).toBeInTheDocument();
    cleanup();
    renderTab(true, { ...READ, legs: [] });
    expect(await screen.findByText('3 instances')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add an instance/ })).toBeNull();
  });

  it('keeps a window open while its write runs, Escape and Cancel included', async () => {
    change.state = { ...IDLE, applying: true };
    renderTab();
    const dialog = await openCell('Actions on Extract · Prod · Sud', 'Edit', 'Extract · Prod · Sud');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Extract · Prod · Sud' })).toBeInTheDocument();
  });

  it('reads the deployments of a cell again once a write has gone through', async () => {
    renderTab();
    const dialog = await openCell('Actions on Prod · Sud', 'Add a binding: Transform', 'Transform · Prod · Sud');
    await waitFor(() => expect(choiceCalls()).toHaveLength(1));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    act(() => change.onApplied());
    await openCell('Actions on Prod · Sud', 'Add a binding: Transform', 'Transform · Prod · Sud');
    await waitFor(() => expect(choiceCalls()).toHaveLength(2));
  });

  it('offers no gesture on the path to a reader', async () => {
    renderTab(false);
    expect(await screen.findByText('3 instances')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    // A reader only opens a cell that has a binding: no gesture on an instance, nothing to add.
    expect(screen.getAllByRole('button', { name: /^Actions on/ }).map((button) => button.getAttribute('aria-label'))
      .every((name) => /^Actions on (Extract|Transform|Load) · /.test(name ?? ''))).toBe(true);
    expect(choiceCalls()).toEqual([]);
  });
});
