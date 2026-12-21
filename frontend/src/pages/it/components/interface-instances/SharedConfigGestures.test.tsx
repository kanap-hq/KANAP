import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import Gestures from './InstanceGestures.fixture';
import { LEGS, NORD, READ, choices, id, instance, usage } from './pathTestData';

const get = vi.fn();
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'proposed', label: 'Proposed' }] },
    labelFor: (_field: string, code?: string | null) => ({ active: 'Active', proposed: 'Proposed' } as Record<string, string>)[code ?? ''] ?? '',
  }),
}));

// Each change hook of the tab (instances, shared configurations) sees the window only once it asked for one.
const change = vi.hoisted(() => ({
  idle: { open: false, preview: null, loading: false, applying: false, changed: false, blockers: [], error: null, errorCode: null },
  owner: null as unknown,
  state: {} as Record<string, unknown>,
  applied: new Map<unknown, () => void>(),
  requestPreview: vi.fn(), apply: vi.fn(), confirm: vi.fn(), close: vi.fn(),
}));
vi.mock('../../../../components/interface-changes/useInterfaceChange', async () => {
  const { useRef } = await import('react');
  return {
    useInterfaceChange: (onApplied: () => void) => {
      const self = useRef({}).current;
      change.applied.set(self, onApplied);
      return {
        ...(change.owner === self ? change.state : change.idle),
        requestPreview: (command: unknown) => { change.owner = self; change.requestPreview(command); },
        apply: (command: unknown) => { change.owner = self; return change.apply(command); },
        confirm: change.confirm, close: change.close,
      };
    },
  };
});

// The extraction is the half-interface "DPI to EAI movements"; Nord uses its configuration 81, Sud has no extraction, QA a private one.
const LEGS_SHARED = [{ ...LEGS[0], shared_leg_id: id(71), provenance: 'shared', shared_leg_name: 'DPI to EAI movements' }, LEGS[1], LEGS[2]];
const SUD = instance(2, 'Sud', 'prod', [usage(26, 2, 2, ['prod', 'prod'])]);
const QA = instance(3, null, 'qa', [usage(27, 3, 0, ['qa', 'prod'], { outside_interface_instance_environment: true, status: 'proposed' })]);
const DATA = { ...READ, legs: LEGS_SHARED, instances: [NORD, SUD, QA] };
const configuration = (n: number, source: number, target: number, environment: string, extra: object) => ({
  id: id(n), shared_leg_id: id(71), shared_leg_name: 'DPI to EAI movements', requires_definition: false, status: 'active',
  source_instance_id: id(source), target_instance_id: id(target), source_environment: environment, target_environment: environment,
  usage_count: 0, interface_instance_count: 0, interface_count: 0, environments: [] as string[], ...extra,
});
const CONFIGURATIONS = [
  configuration(81, 301, 311, 'prod', { usage_count: 2, interface_instance_count: 2, interface_count: 2, environments: ['prod', 'qa'] }),
  configuration(82, 302, 312, 'qa', { status: 'proposed' }),
];
const USAGES = { items: [{ interface_binding_id: id(42), interface: { id: id(98), interface_reference: 'INT-7', name: 'Stock' },
  interface_instance_id: id(41), interface_instance_name: 'Labo', environment: 'qa' }], unbound_interfaces: [] };
const link = (n: number, connection: number, name: string, owner: string) => ({ id: id(n), connection_id: id(connection), owner,
  shared_config_id: owner === 'shared_config' ? id(81) : null, usage_count: 1, connection: { id: id(connection), name, connection_reference: `CON-${n}` } });
const LINKS: Record<string, unknown> = {
  [id(21)]: { items: [link(63, 65, 'MPLS Sud', 'shared_config')], withheld: null },
  [id(27)]: { items: [link(62, 61, 'VPN Nord', 'binding')], withheld: null },
};
const SCOPE = { interface_ids: [id(98), id(99)], interface_instances: [{ id: id(41), interface_id: id(98), environment: 'qa' }, { id: id(1), interface_id: id(99), environment: 'prod' }],
  environments: ['prod', 'qa'], interface_count: 2, interface_instance_count: 2, environment_count: 2 };
const prodPath = (binding: number) => ({ id: id(binding), interface_leg_id: id(11), source_instance_id: id(301), target_instance_id: id(311), source_environment: 'prod',
  target_environment: 'prod', cross_environment: false, outside_interface_instance_environment: true });

/** Set by a test: the configurations offered are gone from the reads that follow. */
let configurationsGone = false;
type Mode = { configurations?: 'pending' | 'failed' | 'none'; links?: 'pending' | 'withheld'; usages?: 'pending' | 'failed'; privateLeg?: boolean };
function renderTab(canManage = true, mode: Mode = {}) {
  const data = mode.privateLeg ? { ...DATA, legs: LEGS } : DATA;
  get.mockImplementation((url: string, config?: { params?: Record<string, string> }) => {
    const params = config?.params ?? {};
    if (url.endsWith('/binding-deployments')) {
      if (params.source_environment === 'all' && mode.configurations === 'pending') return new Promise(() => undefined);
      if (params.source_environment === 'all' && mode.configurations === 'failed') return Promise.reject(new Error('down'));
      // As the server: the configurations whose two deployments the cell may name.
      const answer = choices(params, DATA.instances);
      const named = (side: 'source' | 'target') => new Set(answer[side].map((end) => end.id));
      const configurations = mode.configurations === 'none' || (configurationsGone && params.source_environment === 'all') ? []
        : CONFIGURATIONS.filter((row) => named('source').has(row.source_instance_id) && named('target').has(row.target_instance_id));
      return Promise.resolve({ data: { ...answer, configurations } });
    }
    if (url.endsWith('/connection-links')) {
      if (mode.links === 'pending') return new Promise(() => undefined);
      const bindingId = url.split('/')[2];
      return Promise.resolve({ data: mode.links === 'withheld' ? { items: [], withheld: 'infrastructure' } : LINKS[bindingId] ?? { items: [], withheld: null } });
    }
    if (url.endsWith('/usages')) {
      return mode.usages === 'pending' ? new Promise(() => undefined) : mode.usages === 'failed' ? Promise.reject(new Error('down')) : Promise.resolve({ data: USAGES });
    }
    if (url === '/connections') {
      const items = [link(63, 65, 'MPLS Sud', '').connection, { id: id(64), name: 'Fibre Ouest', connection_reference: 'CON-2' }];
      return Promise.resolve({ data: { items, total: items.length } });
    }
    return Promise.resolve({ data });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <Gestures interfaceId={id(99)} canManage={canManage} />
      </ThemeProvider>
    </QueryClientProvider>
  );
  const result = render(tree());
  /** Draws again what the change hook now shows (a mocked confirmation sets no state of the screen). */
  return { ...result, client, again: () => result.rerender(tree()) };
}

const noUuid = () => expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
const calls = (end: string) => get.mock.calls.filter(([url]) => String(url).endsWith(end));
const interfaceReads = () => get.mock.calls.filter(([url]) => String(url) === `/interfaces/${id(99)}/instance-editor`).length;
/** The window opened last under this name: the windows of a gesture stack. */
const topDialog = async (name: string) => (await screen.findAllByRole('dialog', { name })).slice(-1)[0];
const sharingPreview = (command: object, extra: object = {}) => ({
  command, creates: [], updates: [], removes: [], scope: SCOPE, differences: [], losses: [], gaps: [], links_to_check: [],
  blockers: [], requires_confirmation: true, fingerprint: 'f', ...extra,
});
const showPreview = (preview: object, extra: object = {}) => change.requestPreview.mockImplementation(() => {
  change.state = { ...change.idle, open: true, preview, blockers: (preview as { blockers: unknown[] }).blockers, ...extra };
});
async function openMenu(actions: string, item: string) {
  fireEvent.click(await screen.findByRole('button', { name: actions }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}
async function choose(scope: HTMLElement, field: string, option: string) {
  fireEvent.mouseDown(within(scope).getByRole('combobox', { name: field }));
  fireEvent.click(await within(await screen.findByRole('listbox')).findByRole('option', { name: option }));
}
async function chooser(cellDialog: HTMLElement) {
  const use = await within(cellDialog).findByRole('button', { name: 'Use a shared configuration' });
  await waitFor(() => expect(use).toBeEnabled());
  fireEvent.click(use);
  return topDialog('Use a shared configuration');
}

describe('InterfaceInstancesTab, the shared configuration of a cell', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    change.owner = null;
    configurationsGone = false;
    change.state = { ...change.idle };
    for (const fn of [change.requestPreview, change.apply, change.confirm]) fn.mockReset();
  });
  afterEach(cleanup);

  it('lets an empty cell use a configuration chosen in its list, nothing chosen for the person even alone, and sends the cell by instance and leg', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Extract · Prod · Sud' }));
    const empty = await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' });
    expect(within(empty).queryByRole('button', { name: 'Share this configuration' })).toBeNull();
    const list = await chooser(empty);
    expect(calls('/binding-deployments').map(([, config]) => config.params)).toContainEqual({
      interface_leg_id: id(11), environment: 'prod', interface_instance_id: id(2), source_environment: 'all', target_environment: 'all' });
    expect(within(list).getByText('In Prod')).toBeInTheDocument();
    expect(within(list).queryByText('Other environments')).toBeNull();
    expect(within(list).getByText('Active · 2 interfaces · 2 instances · Used in Prod, QA')).toBeInTheDocument();
    const go = within(list).getByRole('button', { name: 'Continue' });
    expect(go).toBeDisabled();
    fireEvent.click(within(list).getByText('DPI Prod → EAI Prod'));
    const sent = { operation: 'attach_binding', shared_config_id: id(81), interface_instance_id: id(2), interface_leg_id: id(11) };
    showPreview(sharingPreview(sent));
    fireEvent.click(go);
    expect(change.requestPreview).toHaveBeenCalledWith(sent);
    const window = await topDialog('Use a shared configuration');
    expect(within(window).getByText('The binding takes the values of this configuration, with the status Active.')).toBeInTheDocument();
    expect(within(window).getByText('The instance Prod · Sud keeps its lifecycle (Active).')).toBeInTheDocument();
    fireEvent.click(within(window).getByRole('button', { name: 'Use' }));
    expect(change.confirm).toHaveBeenCalled();
    noUuid();
  });

  it('compares a filled private cell with the configuration chosen in another environment, naming what is lost and the status change', async () => {
    renderTab();
    await openMenu('Actions on Extract · QA', 'Edit');
    const list = await chooser(await screen.findByRole('dialog', { name: 'Extract · QA' }));
    // The configurations of the instance's environment first, the others under their own heading.
    const [here, others] = [within(list).getByText('In QA'), within(list).getByText('Other environments')];
    expect(here.compareDocumentPosition(others) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(list).getAllByText(/→/).map((node) => node.textContent)).toEqual(['DPI QA → EAI QA', 'DPI Prod → EAI Prod']);
    fireEvent.click(within(list).getByText('DPI Prod → EAI Prod'));
    const sent = { operation: 'attach_binding', shared_config_id: id(81), interface_binding_id: id(27) };
    showPreview(sharingPreview(sent, {
      differences: [
        { table: 'interface_bindings', id: id(27), field: 'env_notes', before: 'Kept', after: null },
        { table: 'interface_bindings', id: id(27), field: 'status', before: 'proposed', after: 'active' },
        { table: 'interface_bindings', id: id(27), field: 'source_instance_id', before: id(302), after: id(301) },
      ],
      losses: [{ interface_binding_id: id(27), fields: ['env_notes'], connection_ids: [id(61)], connection_count: 1 }],
      gaps: [{ interface_instance_id: id(3), gaps: [{ binding_id: id(27), change: 'changed', before: null, after: prodPath(27) }] }],
    }));
    fireEvent.click(within(list).getByRole('button', { name: 'Continue' }));
    expect(change.requestPreview).toHaveBeenCalledWith(sent);
    const window = await topDialog('Use a shared configuration');
    expect(within(window).getByText('Notes: Kept → Not set')).toBeInTheDocument();
    expect(within(window).getByText('Status: Proposed → Active')).toBeInTheDocument();
    expect(within(window).getByText('DPI: DPI QA → DPI Prod')).toBeInTheDocument();
    expect(within(window).getByText('Values lost with this replacement: Notes')).toBeInTheDocument();
    expect(await within(window).findByText('1 link to a network connection is lost: VPN Nord.')).toBeInTheDocument();
    expect(within(window).getByText('The instance QA keeps its lifecycle (Active).')).toBeInTheDocument();
    expect(within(window).getByText('Changed gaps: Production used outside production')).toBeInTheDocument();
    fireEvent.click(within(window).getByRole('button', { name: 'Replace' }));
    expect(change.confirm).toHaveBeenCalled();
    noUuid();
  });

  it('says in one line that no configuration fits, and never reads a pending or failed read as none', async () => {
    renderTab(true, { configurations: 'none' });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Extract · Prod · Sud' }));
    let dialog = await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' });
    expect(await within(dialog).findByText('No compatible shared configuration.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Use a shared configuration' })).toBeNull();
    cleanup();
    renderTab(true, { configurations: 'pending' });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Extract · Prod · Sud' }));
    dialog = await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' });
    expect(within(dialog).getByRole('button', { name: 'Use a shared configuration' })).toBeDisabled();
    expect(within(dialog).queryByText('No compatible shared configuration.')).toBeNull();
    cleanup();
    renderTab(true, { configurations: 'failed' });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Extract · Prod · Sud' }));
    dialog = await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' });
    expect(await within(dialog).findByText('The shared configurations could not be read.')).toBeInTheDocument();
    expect(within(dialog).queryByText('No compatible shared configuration.')).toBeNull();
  });

  it('makes a shared cell independent, naming the other instances that keep the configuration', async () => {
    renderTab();
    const sent = { operation: 'detach_binding', interface_binding_id: id(21) };
    showPreview(sharingPreview(sent, { creates: [{ table: 'interface_connection_links', id: `new:${id(63)}:${id(21)}` }] }));
    await openMenu('Actions on Extract · Prod · Nord', 'Make independent');
    expect(change.requestPreview).toHaveBeenCalledWith(sent);
    const window = await topDialog('Make independent');
    expect(within(window).getByText('The binding keeps its values, as its own.')).toBeInTheDocument();
    expect(within(window).getByText('1 connection link is copied to this binding.')).toBeInTheDocument();
    expect(await within(window).findByText('INT-7 · Stock')).toBeInTheDocument();
    expect(await within(window).findByText('Labo · QA')).toBeInTheDocument();
    expect(within(window).queryByText('Orders')).toBeNull();
    fireEvent.click(within(window).getByRole('button', { name: 'Make independent' }));
    expect(change.confirm).toHaveBeenCalled();
    noUuid();
  });

  it('edits a configuration for all, naming each interface and instance reached and the gaps it creates', async () => {
    renderTab();
    await openMenu('Actions on Extract · Prod · Nord', 'Edit for all');
    const editor = await screen.findByRole('dialog', { name: 'Edit for all' });
    const go = within(editor).getByRole('button', { name: 'Continue' });
    expect(go).toBeDisabled();
    fireEvent.change(within(editor).getByDisplayValue('Kept'), { target: { value: 'Nightly' } });
    const sent = { operation: 'update_shared_config', shared_config_id: id(81), env_notes: 'Nightly' };
    showPreview(sharingPreview(sent, {
      differences: [21, 42].map((n) => ({ table: 'interface_bindings', id: id(n), field: 'env_notes', before: 'Kept', after: 'Nightly' })),
      gaps: [{ interface_instance_id: id(41), gaps: [{ binding_id: id(42), change: 'created', before: null, after: prodPath(42) }] }],
    }));
    fireEvent.click(go);
    expect(change.requestPreview).toHaveBeenCalledWith(sent);
    const window = await topDialog('Edit for all');
    expect(window).not.toBe(editor);
    expect(within(window).getAllByText('Notes: Kept → Nightly')).toHaveLength(1);
    expect(within(window).getByText('Interfaces and instances that change')).toBeInTheDocument();
    expect(await within(window).findByText('Nord · Prod')).toBeInTheDocument();
    expect(within(window).getByText('Orders')).toBeInTheDocument();
    expect(await within(window).findByText('INT-7 · Stock')).toBeInTheDocument();
    expect(within(window).getByText("Labo · QA · New gaps: Uses an environment other than the instance's · New gaps: Production used outside production")).toBeInTheDocument();
    fireEvent.click(within(window).getByRole('button', { name: 'Save for all' }));
    expect(change.confirm).toHaveBeenCalled();
    noUuid();
  });

  it('lists the network connections of a shared configuration and removes one for every binding, then reads them again', async () => {
    renderTab();
    await openMenu('Actions on Extract · Prod · Nord', 'View');
    const view = await screen.findByRole('dialog', { name: 'Extract · Prod · Nord' });
    expect(within(view).getByText('Network connections')).toBeInTheDocument();
    expect(await within(view).findByText('MPLS Sud')).toBeInTheDocument();
    const sent = { operation: 'delete_shared_link', interface_connection_link_id: id(63) };
    showPreview(sharingPreview(sent));
    fireEvent.click(within(view).getByRole('button', { name: 'Remove MPLS Sud' }));
    expect(change.requestPreview).toHaveBeenCalledWith(sent);
    const window = await topDialog('Remove a network connection');
    expect(within(window).getByText('The link to MPLS Sud is removed for every binding that uses this configuration.')).toBeInTheDocument();
    expect(await within(window).findByText('Labo · QA')).toBeInTheDocument();
    fireEvent.click(within(window).getByRole('button', { name: 'Remove' }));
    expect(change.confirm).toHaveBeenCalled();
    const [links, reads] = [calls('/connection-links').length, interfaceReads()];
    act(() => change.applied.get(change.owner)!());
    await waitFor(() => expect(calls('/connection-links').length).toBeGreaterThan(links));
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(reads));
    // A link changed: the cell's view stays open on its new links.
    expect(screen.getByRole('dialog', { name: 'Extract · Prod · Nord', hidden: true })).toBeInTheDocument();
    noUuid();
  });

  it('adds an existing connection and clears the named preview if access is withdrawn', async () => {
    const mode: Mode = {};
    const { client } = renderTab(true, mode);
    await openMenu('Actions on Extract · Prod · Nord', 'View');
    const view = await screen.findByRole('dialog', { name: 'Extract · Prod · Nord' });
    await within(view).findByText('MPLS Sud');
    fireEvent.click(within(view).getByRole('button', { name: 'Add' }));
    const add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    const option = await within(add).findByText('Fibre Ouest · CON-2');
    expect(within(add).queryByText(/MPLS Sud/)).toBeNull();
    expect(within(add).getByRole('button', { name: 'Continue' })).toBeDisabled();
    fireEvent.click(option);
    const sent = { operation: 'create_shared_link', shared_config_id: id(81), connection_id: id(64) };
    showPreview(sharingPreview(sent));
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    expect(change.requestPreview).toHaveBeenCalledWith(sent);
    const window = await topDialog('Add a network connection');
    expect(within(window).getByText('The link to Fibre Ouest is added for every binding that uses this configuration.')).toBeInTheDocument();
    mode.links = 'withheld';
    await act(async () => { await client.invalidateQueries({ predicate: (query) => query.queryKey[1] === 'links' }); });
    await waitFor(() => expect(document.body).not.toHaveTextContent('Fibre Ouest'));
    expect(document.body).not.toHaveTextContent('MPLS Sud');
  });

  it('says why the connections are not listed: withheld without Infrastructure, or still read, never none', async () => {
    renderTab(true, { links: 'withheld' });
    await openMenu('Actions on Extract · Prod · Nord', 'View');
    let view = await screen.findByRole('dialog', { name: 'Extract · Prod · Nord' });
    expect(await within(view).findByText('Reading the network connections requires access to Infrastructure.')).toBeInTheDocument();
    expect(within(view).queryByRole('button', { name: 'Add' })).toBeNull();
    expect(within(view).queryByText('No network connection.')).toBeNull();
    cleanup();
    renderTab(true, { links: 'pending' });
    await openMenu('Actions on Extract · Prod · Nord', 'View');
    view = await screen.findByRole('dialog', { name: 'Extract · Prod · Nord' });
    expect(within(view).getByText('Loading…')).toBeInTheDocument();
    expect(within(view).queryByText('No network connection.')).toBeNull();
  });

  it('says the refusal of making a cell independent in its own words, and reads the interface again after a change meanwhile', async () => {
    renderTab();
    const sent = { operation: 'detach_binding', interface_binding_id: id(21) };
    showPreview(sharingPreview(sent, { blockers: [{ code: 'INTERFACE_SHARING_BINDING_PRIVATE', message: 'Server text', params: {} }] }));
    await openMenu('Actions on Extract · Prod · Nord', 'Make independent');
    const window = await topDialog('Make independent');
    expect(within(window).getByText('This binding no longer uses a shared configuration.')).toBeInTheDocument();
    expect(within(window).queryByText(/Server text/)).toBeNull();
    expect(within(window).getByRole('button', { name: 'Make independent' })).toBeDisabled();
    cleanup();
    renderTab();
    showPreview(sharingPreview(sent), { error: 'Shared configuration not found', errorCode: 'INTERFACE_SHARED_CONFIG_NOT_FOUND' });
    await screen.findByRole('button', { name: /Actions on Extract · Prod · Nord/ });
    const reads = interfaceReads();
    await openMenu('Actions on Extract · Prod · Nord', 'Make independent');
    expect(await screen.findByText('This changed meanwhile. The interface now shows its current state.')).toBeInTheDocument();
    expect(screen.queryByText('Shared configuration not found')).toBeNull();
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(reads));
  });

  it('says each refusal of an edit for all in its own words, never the server text', async () => {
    renderTab();
    await openMenu('Actions on Extract · Prod · Nord', 'Edit for all');
    const editor = await screen.findByRole('dialog', { name: 'Edit for all' });
    fireEvent.change(within(editor).getByDisplayValue('Kept'), { target: { value: 'Nightly' } });
    showPreview(sharingPreview({ operation: 'update_shared_config', shared_config_id: id(81), env_notes: 'Nightly' }, { blockers: [
      { code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', message: 'Server text', params: { binding: id(21), side: 'source' } },
      { code: 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', message: 'Server text', params: {} },
      { code: 'INTERFACE_PATH_CONTRADICTS_STEP', message: 'Server text', params: { binding: id(21), side: 'target' } },
      { code: 'INTERFACE_SHARING_CONFIGURATION_APPLICATION', message: 'Server text', params: { side: 'source' } },
      { code: 'INTERFACE_SHARING_FORMAT', message: 'Server text', params: {} },
      { code: 'INTERFACE_JOB_RUNNER_MOVED', message: 'Server text', params: {} },
      { code: 'INTERFACE_SOMETHING_NEW', message: 'Server text', params: {} },
    ] }));
    fireEvent.click(within(editor).getByRole('button', { name: 'Continue' }));
    const window = await topDialog('Edit for all');
    expect(within(window).getByText('A deployment of this configuration serves none of the companies of an instance that uses it.')).toBeInTheDocument();
    expect(within(window).getByText('The companies of an instance must be among the companies of the interface.')).toBeInTheDocument();
    expect(within(window).getByText('This deployment differs from the one the adjacent leg of the instance uses.')).toBeInTheDocument();
    expect(within(window).getByText('A deployment of this configuration is not of the application its half-interface requires.')).toBeInTheDocument();
    expect(within(window).getByText('The output format differs from the format this leg expects.')).toBeInTheDocument();
    expect(within(window).getByText('Check where the job runs before replacing this deployment.')).toBeInTheDocument();
    expect(within(window).getByText('The change could not be made.')).toBeInTheDocument();
    expect(within(window).queryByText(/Server text|flow/)).toBeNull();
    expect(within(window).getByRole('button', { name: 'Save for all' })).toBeDisabled();
  });

  it('says a connection or an integration tool gone in its own words, without reading it as a change meanwhile', async () => {
    renderTab();
    await openMenu('Actions on Extract · Prod · Nord', 'View');
    await within(await screen.findByRole('dialog', { name: 'Extract · Prod · Nord' })).findByText('MPLS Sud');
    showPreview(sharingPreview({ operation: 'delete_shared_link', interface_connection_link_id: id(63) }),
      { error: 'Connection not found', errorCode: 'INTERFACE_CONNECTION_NOT_FOUND' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove MPLS Sud' }));
    expect(await screen.findByText('This connection no longer exists. Choose another one.')).toBeInTheDocument();
    expect(screen.queryByText(/changed meanwhile|Connection not found/)).toBeNull();
  });

  it('offers no gesture and reads nothing more for a reader', async () => {
    renderTab(false);
    expect(await screen.findByRole('button', { name: /Actions on Extract · Prod · Nord/ })).toBeInTheDocument();
    // A reader only opens a cell that has a binding: no gesture on an instance, nothing to add.
    expect(screen.getAllByRole('button', { name: /^Actions on/ }).map((button) => button.getAttribute('aria-label'))
      .every((name) => /^Actions on (Extract|Transform|Load) · /.test(name ?? ''))).toBe(true);
    expect(screen.queryByRole('button', { name: /^Add a binding/ })).toBeNull();
    expect(calls('/binding-deployments')).toEqual([]);
    // The tab reads the links of the interface once for its cells; no binding's own links are read.
    expect(calls('/connection-links').map(([url]) => url)).toEqual([]);
  });

  it('shows the new preview the server sends on a confirmation, and asks for it again', async () => {
    const { again } = renderTab();
    const sent = { operation: 'detach_binding', interface_binding_id: id(21) };
    showPreview(sharingPreview(sent));
    await openMenu('Actions on Extract · Prod · Nord', 'Make independent');
    // 409 preview changed: its new preview, said changed.
    const links = [1, 2].map((n) => ({ table: 'interface_connection_links', id: `new:${n}` }));
    change.confirm.mockImplementation(() => { change.state = { ...change.state, preview: sharingPreview(sent, { creates: links }), changed: true }; });
    // The confirmation opens once the scope is named.
    await within(await topDialog('Make independent')).findByText('Labo · QA');
    fireEvent.click(within(await topDialog('Make independent')).getByRole('button', { name: 'Make independent' }));
    again();
    let window = await topDialog('Make independent');
    expect(within(window).getByText('The situation changed. Check this preview before confirming.')).toBeInTheDocument();
    expect(within(window).getByText('2 connection links are copied to this binding.')).toBeInTheDocument();
    expect(within(window).getByRole('button', { name: 'Make independent' })).toBeEnabled();
    // 409 confirmation required: the preview it carries, to confirm.
    change.confirm.mockImplementation(() => { change.state = { ...change.state, preview: sharingPreview(sent), changed: false }; });
    fireEvent.click(within(window).getByRole('button', { name: 'Make independent' }));
    again();
    window = await topDialog('Make independent');
    expect(within(window).queryByText(/situation changed|copied/)).toBeNull();
    expect(within(window).getByRole('button', { name: 'Make independent' })).toBeEnabled();
    expect(change.confirm).toHaveBeenCalledTimes(2);
  });

  it('keeps the chooser, the editor and the preview open while a write runs, Escape and Cancel included', async () => {
    renderTab();
    await openMenu('Actions on Extract · Prod · Nord', 'Edit for all');
    const editor = await screen.findByRole('dialog', { name: 'Edit for all' });
    fireEvent.change(within(editor).getByDisplayValue('Kept'), { target: { value: 'Nightly' } });
    showPreview(sharingPreview({ operation: 'update_shared_config', shared_config_id: id(81), env_notes: 'Nightly' }), { applying: true });
    fireEvent.click(within(editor).getByRole('button', { name: 'Continue' }));
    const window = await topDialog('Edit for all');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(within(editor).getByRole('button', { name: 'Cancel', hidden: true }));
    expect(change.close).not.toHaveBeenCalled();
    expect(document.body.contains(editor)).toBe(true);
    cleanup();
    change.owner = null;
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Extract · Prod · Sud' }));
    const list = await chooser(await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' }));
    fireEvent.click(within(list).getByText('DPI Prod → EAI Prod'));
    showPreview(sharingPreview({ operation: 'attach_binding', shared_config_id: id(81), interface_instance_id: id(2), interface_leg_id: id(11) }), { applying: true });
    fireEvent.click(within(list).getByRole('button', { name: 'Continue' }));
    await topDialog('Use a shared configuration');
    fireEvent.click(within(list).getByRole('button', { name: 'Cancel', hidden: true }));
    expect(document.body.contains(list)).toBe(true);
  });

  it('turns the offer off while the private binding of the cell is being saved', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Extract · Prod · Sud' }));
    const dialog = await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' });
    const use = await within(dialog).findByRole('button', { name: 'Use a shared configuration' });
    await waitFor(() => expect(use).toBeEnabled());
    await choose(dialog, 'DPI', 'DPI Prod');
    await choose(dialog, 'Middleware', 'EAI Prod');
    change.apply.mockImplementation(() => { change.state = { ...change.idle, applying: true }; return new Promise(() => undefined); });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Use a shared configuration' })).toBeDisabled());
  });

  it('counts the links lost for a reader without Infrastructure, without reading them', async () => {
    renderTab();
    await openMenu('Actions on Extract · QA', 'Edit');
    const cell = await screen.findByRole('dialog', { name: 'Extract · QA' });
    // The cell's window reads its own links once; the loss reads none.
    await within(cell).findByText('VPN Nord');
    const read = calls('/connection-links').length;
    const list = await chooser(cell);
    fireEvent.click(within(list).getByText('DPI QA → EAI QA'));
    showPreview(sharingPreview({ operation: 'attach_binding', shared_config_id: id(82), interface_binding_id: id(27) }, {
      losses: [{ interface_binding_id: id(27), fields: [], connection_ids: null, connection_count: 2 }],
    }));
    fireEvent.click(within(list).getByRole('button', { name: 'Continue' }));
    const window = await topDialog('Use a shared configuration');
    expect(within(window).getByText('2 links to network connections are lost.')).toBeInTheDocument();
    expect(calls('/connection-links')).toHaveLength(read);
  });

  it('offers no shared configuration on a private leg', async () => {
    renderTab(true, { privateLeg: true });
    await openMenu('Actions on Extract · QA', 'Edit');
    const dialog = await screen.findByRole('dialog', { name: 'Extract · QA' });
    await waitFor(() => expect(calls('/binding-deployments').length).toBeGreaterThan(0));
    expect(within(dialog).queryByRole('button', { name: 'Use a shared configuration' })).toBeNull();
    expect(calls('/binding-deployments').filter(([, config]) => config.params.source_environment === 'all')).toEqual([]);
  });

  it('closes the confirmation of an empty cell whose configuration is no longer offered, and reads the interface again', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Extract · Prod · Sud' }));
    const list = await chooser(await screen.findByRole('dialog', { name: 'Extract · Prod · Sud' }));
    fireEvent.click(within(list).getByText('DPI Prod → EAI Prod'));
    const reads = interfaceReads();
    configurationsGone = true;
    showPreview(sharingPreview({ operation: 'attach_binding', shared_config_id: id(81), interface_instance_id: id(2), interface_leg_id: id(11) }));
    fireEvent.click(within(list).getByRole('button', { name: 'Continue' }));
    const window = await topDialog('Use a shared configuration');
    expect(await within(window).findByText('This changed meanwhile. The interface now shows its current state.')).toBeInTheDocument();
    expect(within(window).queryByText(/with the status/)).toBeNull();
    expect(within(window).getByRole('button', { name: 'Use' })).toBeDisabled();
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(reads));
  });

  it('names no scope and keeps the confirmation closed while its reads run or once they failed', async () => {
    const sent = { operation: 'detach_binding', interface_binding_id: id(21) };
    renderTab(true, { usages: 'pending' });
    showPreview(sharingPreview(sent));
    await openMenu('Actions on Extract · Prod · Nord', 'Make independent');
    let window = await topDialog('Make independent');
    expect(within(window).getAllByText('Loading…').length).toBeGreaterThan(0);
    expect(within(window).queryByText(/Another interface|Labo/)).toBeNull();
    expect(within(window).getByRole('button', { name: 'Make independent' })).toBeDisabled();
    cleanup();
    change.owner = null;
    renderTab(true, { usages: 'failed' });
    showPreview(sharingPreview(sent));
    await openMenu('Actions on Extract · Prod · Nord', 'Make independent');
    window = await topDialog('Make independent');
    expect((await within(window).findAllByText('The interfaces this change reaches could not be read.')).length).toBeGreaterThan(0);
    expect(within(window).queryByText(/Another interface|Labo/)).toBeNull();
    expect(within(window).getByRole('button', { name: 'Make independent' })).toBeDisabled();
  });

  it('reads a whole preview in French', async () => {
    await i18n.changeLanguage('fr');
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions sur Extraction · Prod · Nord' }));
    expect(await screen.findByRole('menuitem', { name: 'Rendre indépendante' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Modifier pour tous' }));
    const editor = await screen.findByRole('dialog', { name: 'Modifier pour tous' });
    fireEvent.change(within(editor).getByDisplayValue('Kept'), { target: { value: 'Nightly' } });
    showPreview(sharingPreview({ operation: 'update_shared_config', shared_config_id: id(81), env_notes: 'Nightly' }, {
      differences: [{ table: 'interface_bindings', id: id(21), field: 'env_notes', before: 'Kept', after: 'Nightly' }],
      gaps: [{ interface_instance_id: id(41), gaps: [{ binding_id: id(42), change: 'created', before: null, after: prodPath(42) }] }],
      links_to_check: [{ table: 'interface_connection_links', id: id(63) }],
    }));
    fireEvent.click(within(editor).getByRole('button', { name: 'Continuer' }));
    const window = await topDialog('Modifier pour tous');
    expect(within(window).getByText('Notes : Kept → Nightly')).toBeInTheDocument();
    expect(within(window).getByText('1 lien de connexion réseau reste sur la configuration : à vérifier.')).toBeInTheDocument();
    expect(within(window).getByText('Interfaces et instances modifiées')).toBeInTheDocument();
    expect(await within(window).findByText('INT-7 · Stock')).toBeInTheDocument();
    expect(within(window).getByText(/^Labo · QA · Nouveaux écarts : Utilise un environnement hors de son rattachement · Nouveaux écarts : Production utilisée hors production$/)).toBeInTheDocument();
    expect(within(window).getByRole('button', { name: 'Enregistrer pour tous' })).toBeEnabled();
    noUuid();
  });
});
