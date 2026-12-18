import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import { NotifyProvider } from '../../../../components/notify/NotifyProvider';
import InterfaceInstancesTab from './InterfaceInstancesTab';
import { outOfRuleText } from './OutOfRule';

const get = vi.fn();
const post = vi.fn();
const remove = vi.fn();
vi.mock('../../../../api', () => ({
  default: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args), delete: (...args: unknown[]) => remove(...args) },
}));
const LABELS: Record<string, string> = { active: 'Active', scheduled: 'Scheduled', etl_batch: 'ETL batch', json: 'JSON' };
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'legacy', label: 'Legacy', deprecated: true }] }, labelFor: (_field: string, code?: string | null) => LABELS[code ?? ''] ?? '' }),
}));
const changes = vi.fn();
vi.mock('../../../../api/client', () => ({ api: { post: (...args: unknown[]) => changes(...args) } }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// The read gives each leg its effective model: the half-interface's for the shared extraction.
const LEGS = [
  { id: id(11), leg_type: 'extract', from_role: 'source', to_role: 'target', order_index: 0, provenance: 'shared', shared_leg_id: id(71),
    shared_leg_name: 'Movements', trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json', job_name: null },
  { id: id(12), leg_type: 'load', from_role: 'source', to_role: 'target', order_index: 1, provenance: 'private', shared_leg_id: null,
    trigger_type: null, integration_pattern: null, data_format: null, job_name: null },
];
const deployment = (n: number) => ({ id: id(n), application_id: id(n + 50), environment: 'prod', name: null, companies: [], shared: true, alone: true });
const usage = (n: number, instance: number, leg: number, extra = {}) => ({
  id: id(n), interface_instance_id: id(instance), interface_leg_id: LEGS[leg].id, environment: 'prod', status: 'active',
  shared_config_id: null, shared_leg_name: null, leg_type: LEGS[leg].leg_type, source_application_name: 'DPI', target_application_name: 'Lab',
  source_environment: 'prod', target_environment: 'prod', source_deployment: deployment(n + 100), target_deployment: deployment(n + 200),
  cross_environment: false, outside_interface_instance_environment: false, out_of_rule: false, out_of_rule_sides: [], ...extra,
});
const instance = (n: number, name: string, usages: ReturnType<typeof usage>[]) => ({
  id: id(n), name, environment: 'prod', lifecycle: 'active', usages, covered_legs: usages.length, total_legs: 2,
  continuity: 'continuous', restriction: [], effective_companies: [],
});
const READ = {
  id: id(99), name: 'Orders', source_application_name: 'DPI', target_application_name: 'Lab', legs: LEGS, effective_companies: [],
  instances: [
    instance(1, 'Nord', [usage(21, 1, 0), usage(22, 1, 1, {
      out_of_rule: true, out_of_rule_sides: ['target'], source_endpoint: 'from-Nord', target_endpoint: 'to-Nord',
    })]),
    instance(2, 'Sud', [usage(24, 2, 0, {
      shared_config_id: id(81), shared_leg_name: 'Movements', source_endpoint: 'from-Sud', target_endpoint: 'to-Sud',
    })]),
  ],
};
const link = (n: number, connection: number, name: string, owner: 'binding' | 'shared_config') => ({
  id: id(n), connection_id: id(connection), owner, shared_config_id: owner === 'shared_config' ? id(81) : null, usage_count: 1,
  connection: { id: id(connection), name, connection_reference: `CON-${n}` },
});
const OUT_OF_RULE = "The deployment of Lab serves none of the interface's companies.";

type Links = 'ok' | 'withheld' | 'refused' | 'disabled' | 'failed';
let links: Links = 'ok';
/** What the interface's read gives: a test changes it to show a binding gone or shared meanwhile. */
let read: object = READ;
/** The links of the whole interface, as its usages read them: one physical link and the bindings it serves. */
const usageLink = (n: number, name: string, bindings: number[], owner: 'binding' | 'shared_config' = 'binding') => ({
  ...link(n, n + 100, name, owner), usages: bindings.map((binding) => ({ interface_binding_id: id(binding) })),
});
let interfaceLinks: 'failed' | 'withheld' | object[] = [];
function renderTab(canManage = true) {
  get.mockImplementation((url: string) => {
    if (url === `/interfaces/${id(99)}/connection-links`) {
      if (interfaceLinks === 'failed') return Promise.reject(new Error('down'));
      return Promise.resolve({ data: interfaceLinks === 'withheld' ? { items: [], withheld: 'infrastructure' } : { items: interfaceLinks, withheld: null } });
    }
    if (url.endsWith('/connection-links')) {
      if (links === 'refused') return Promise.reject({ response: { status: 403, data: { message: 'Forbidden resource' } } });
      if (links === 'disabled') return Promise.reject({ response: { status: 403, data: { code: 'FEATURE_DISABLED', message: 'This feature is disabled.' } } });
      if (links === 'failed') return Promise.reject(new Error('down'));
      if (links === 'withheld') return Promise.resolve({ data: { items: [], withheld: 'infrastructure' } });
      const items = url.includes(id(24)) ? [link(63, 65, 'MPLS Sud', 'shared_config'), link(66, 67, 'Old private', 'binding')]
        : url.includes(id(22)) ? [link(62, 61, 'VPN Nord', 'binding')] : [];
      return Promise.resolve({ data: { items, withheld: null } });
    }
    if (url.endsWith('/binding-deployments')) {
      return Promise.resolve({ data: { environment: 'prod', source: [], target: [], suggested_source_deployment_id: null, suggested_target_deployment_id: null, conflicts: [], configurations: [] } });
    }
    if (url === '/connections') {
      return Promise.resolve({ data: { items: [link(62, 61, 'VPN Nord', 'binding').connection, { id: id(64), name: 'Fibre Ouest', connection_reference: 'CON-2' }], total: 2 } });
    }
    return Promise.resolve(read).then((data) => ({ data }));
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotifyProvider>
          <InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />
        </NotifyProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const calls = (end: string) => get.mock.calls.filter(([url]) => String(url).endsWith(end));
const interfaceReads = () => get.mock.calls.filter(([url]) => String(url) === `/interfaces/${id(99)}`).length;
async function openCell(name: string, item = 'Edit') {
  fireEvent.click(await screen.findByRole('button', { name: `Actions on ${name}` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  return screen.findByRole('dialog', { name });
}

describe('the window of an instance cell', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    links = 'ok';
    read = READ;
    interfaceLinks = [usageLink(62, 'VPN Nord', [22]), usageLink(63, 'MPLS Sud', [24], 'shared_config')];
    get.mockReset();
    post.mockReset();
    changes.mockReset();
    remove.mockReset();
  });
  afterEach(cleanup);

  const share = 'Share this configuration';
  const command = { operation: 'promote_binding', interface_binding_id: id(21) };
  const preview = (fingerprint: string, links: number) => ({
    command, fingerprint, requires_confirmation: true, blockers: [], differences: [], losses: [], gaps: [], links_to_check: [],
    creates: [{ table: 'interface_shared_configs', id: `new:${id(21)}` }], removes: [],
    updates: [{ table: 'interface_bindings', id: id(21) },
      ...Array.from({ length: links }, (_, n) => ({ table: 'interface_connection_links', id: id(80 + n) }))],
    scope: { interface_ids: [READ.id], interface_instances: [{ id: id(1), interface_id: READ.id, environment: 'prod' }],
      environments: ['prod'], interface_count: 1, interface_instance_count: 1, environment_count: 1 },
  });

  it('previews the saved private cell on a shared leg even when no configuration exists, and cancels without writing', async () => {
    links = 'withheld';
    renderTab();
    const cell = await openCell('Extract · Prod · Nord');
    expect(await within(cell).findByText('No compatible shared configuration.')).toBeInTheDocument();
    const button = within(cell).getByRole('button', { name: share });
    const input = within(cell).getAllByRole('textbox')[0];
    fireEvent.change(input, { target: { value: 'New endpoint' } });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(changes).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '' } });
    expect(button).toBeEnabled();
    changes.mockResolvedValueOnce(preview('first', 1));
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: share });
    expect(await within(dialog).findByText('1 network connection link moves to the shared configuration.')).toBeInTheDocument();
    expect(within(dialog).getByText(/configuration of Movements/)).toBeInTheDocument();
    expect(await within(dialog).findByText('Orders')).toBeInTheDocument();
    expect(within(dialog).getByText('Nord · Prod')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Sud|00000000-/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: share })).toBeNull());
    expect(button).toBeEnabled();
    expect(changes.mock.calls.map(([url, body]) => [url, body])).toEqual([['/interfaces/changes/preview', { command }]]);
  });

  it('waits for a private link to finish saving before allowing promotion', async () => {
    renderTab();
    const cell = await openCell('Extract · Prod · Nord');
    let finish!: () => void;
    post.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const promote = within(cell).getByRole('button', { name: share });
    fireEvent.click(await within(cell).findByRole('button', { name: 'Add' }));
    const add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    fireEvent.click(await within(add).findByText('Fibre Ouest · CON-2'));
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    expect(promote).toBeDisabled();
    finish();
    await waitFor(() => expect(promote).toBeEnabled());
  });

  it('names the current definition, deployments, interface and instance even when they changed before the first preview', async () => {
    renderTab();
    const cell = await openCell('Extract · Prod · Nord');
    read = {
      ...READ, name: 'Results', legs: [{ ...LEGS[0], shared_leg_id: id(72), shared_leg_name: 'Nightly' }, LEGS[1]],
      instances: [instance(1, 'East', [usage(21, 1, 0, { source_deployment: { ...deployment(125), name: 'On site' } })])],
    };
    changes.mockResolvedValueOnce(preview('first', 0));
    fireEvent.click(within(cell).getByRole('button', { name: share }));
    const dialog = await screen.findByRole('dialog', { name: share });
    expect(await within(dialog).findByText(/configuration of Nightly/)).toBeInTheDocument();
    expect(within(dialog).getByText(/On site/)).toBeInTheDocument();
    expect(within(dialog).getByText('Results')).toBeInTheDocument();
    expect(within(dialog).getByText('Extract · Prod · East')).toBeInTheDocument();
    expect(within(dialog).getByText('East · Prod')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Nord|Movements|Orders/)).toBeNull();
  });

  it('keeps confirmation disabled if the fresh read fails', async () => {
    renderTab();
    const cell = await openCell('Extract · Prod · Nord');
    get.mockImplementationOnce(() => Promise.reject(new Error('down')));
    changes.mockResolvedValueOnce(preview('first', 0));
    fireEvent.click(within(cell).getByRole('button', { name: share }));
    const dialog = await screen.findByRole('dialog', { name: share });
    expect(await within(dialog).findByText(/interfaces this change reaches could not be read/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Share' })).toBeDisabled();
    expect(within(dialog).queryByText(/Nord|Movements|Orders/)).toBeNull();
  });

  it('requires the refreshed preview after a concurrent write, submits its fingerprint and rereads the cell and its links', async () => {
    renderTab();
    const cell = await openCell('Extract · Prod · Nord');
    changes.mockResolvedValueOnce(preview('first', 0))
      .mockRejectedValueOnce({ response: { status: 409, data: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: preview('second', 2) } } })
      .mockResolvedValueOnce({ creates: [], updates: [], removes: [] });
    fireEvent.click(within(cell).getByRole('button', { name: share }));
    const dialog = await screen.findByRole('dialog', { name: share });
    const confirm = within(dialog).getByRole('button', { name: 'Share' });
    await waitFor(() => expect(confirm).toBeEnabled());
    let finish!: (data: object) => void;
    read = new Promise<object>((resolve) => { finish = resolve; });
    fireEvent.click(confirm);
    expect(await within(dialog).findByText(/situation changed/)).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    expect(within(dialog).queryByText(/Nord|Movements|Orders/)).toBeNull();
    fireEvent.click(confirm);
    expect(changes).toHaveBeenCalledTimes(2);
    finish({
      ...READ, legs: [{ ...LEGS[0], shared_leg_id: id(74), shared_leg_name: 'Returns' }, LEGS[1]],
      instances: [instance(2, '', []), instance(1, '', [usage(21, 1, 0, { target_deployment: { ...deployment(225), name: 'Remote' } })])],
    });
    expect(await within(dialog).findByText('2 network connection links move to the shared configuration.')).toBeInTheDocument();
    expect(within(dialog).getByText('Extract · Prod · No name 2')).toBeInTheDocument();
    expect(within(dialog).getByText('No name 2 · Prod')).toBeInTheDocument();
    expect(within(dialog).getByText(/Remote/)).toBeInTheDocument();
    expect(within(dialog).getByText(/configuration of Returns/)).toBeInTheDocument();
    expect(confirm).toBeEnabled();
    expect(changes).toHaveBeenCalledTimes(2);
    const before = interfaceReads();
    const reads = calls('/connection-links').length;
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(before));
    expect(calls('/connection-links').length).toBeGreaterThan(reads);
    expect(changes.mock.calls.map(([url, body]) => [url, body])).toEqual([
      ['/interfaces/changes/preview', { command }],
      ['/interfaces/changes/apply', { command, fingerprint: 'first' }],
      ['/interfaces/changes/apply', { command, fingerprint: 'second' }],
    ]);
  });

  it.each(['blocked', 'forbidden'])('rereads after a %s promotion and prevents confirmation', async (kind) => {
    renderTab();
    const cell = await openCell('Extract · Prod · Nord');
    const before = interfaceReads();
    if (kind === 'blocked') changes.mockResolvedValueOnce({ ...preview('f', 0),
      blockers: [{ code: 'INTERFACE_SHARING_BINDING_SHARED', message: 'Server text', params: {} }] });
    else changes.mockRejectedValueOnce({ response: { status: 403, data: { code: 'MODULE_RIGHT_REQUIRED', message: 'Server text' } } });
    fireEvent.click(within(cell).getByRole('button', { name: share }));
    const dialog = await screen.findByRole('dialog', { name: share });
    expect(await within(dialog).findByText(kind === 'blocked' ? /already uses a shared configuration/ : /access does not allow sharing/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Server text|00000000-/)).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Share' })).toBeDisabled();
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(before));
  });

  it('drops the preview and reads the interface again when access is refused at confirmation', async () => {
    renderTab();
    const cell = await openCell('Extract · Prod · Nord');
    changes.mockResolvedValueOnce(preview('first', 1))
      .mockRejectedValueOnce({ response: { status: 403, data: { code: 'MODULE_RIGHT_REQUIRED', message: 'Server text' } } });
    fireEvent.click(within(cell).getByRole('button', { name: share }));
    const dialog = await screen.findByRole('dialog', { name: share });
    const confirm = within(dialog).getByRole('button', { name: 'Share' });
    await waitFor(() => expect(confirm).toBeEnabled());
    const before = interfaceReads();
    fireEvent.click(confirm);
    expect(await within(dialog).findByText(/access does not allow sharing/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/configuration of Movements/)).toBeNull();
    expect(confirm).toBeDisabled();
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(before));
  });

  it('offers no promotion to readers or on a private leg or an already shared cell', async () => {
    renderTab(false);
    expect(within(await openCell('Extract · Prod · Nord', 'View')).queryByRole('button', { name: share })).toBeNull();
    cleanup();
    renderTab();
    expect(within(await openCell('Load · Prod · Nord')).queryByRole('button', { name: share })).toBeNull();
    cleanup();
    renderTab();
    expect(within(await openCell('Extract · Prod · Sud', 'View')).queryByRole('button', { name: share })).toBeNull();
    expect(changes).not.toHaveBeenCalled();
  });

  it('marks a cell outside the rule with an icon naming its side, in columns, in rows and in its window', async () => {
    renderTab();
    expect(await screen.findAllByRole('img', { name: OUT_OF_RULE })).toHaveLength(1);
    expect(screen.queryByText(OUT_OF_RULE)).toBeNull();
    const dialog = await openCell('Load · Prod · Nord');
    expect(within(dialog).getByText(OUT_OF_RULE)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rows' }));
    expect(await screen.findAllByRole('img', { name: OUT_OF_RULE })).toHaveLength(1);
  });

  it("gives the leg's technical model in its cell's window only, the half-interface's for a shared leg", async () => {
    renderTab();
    await screen.findByText('2 instances');
    expect(screen.queryByText(/Trigger:/)).toBeNull();
    let dialog = await openCell('Extract · Prod · Nord');
    expect(within(dialog).getByText('Trigger: Scheduled · Pattern: ETL batch · Format: JSON')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    dialog = await openCell('Extract · Prod · Sud', 'View');
    expect(within(dialog).getByText('Trigger: Scheduled · Pattern: ETL batch · Format: JSON')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    dialog = await openCell('Load · Prod · Nord');
    expect(within(dialog).getByText('Trigger: Not set · Pattern: Not set · Format: Not set')).toBeInTheDocument();
  });

  it('lists the network links of a private binding with their usages, adds a chosen connection and removes one', async () => {
    renderTab();
    const dialog = await openCell('Load · Prod · Nord');
    expect(await within(dialog).findByText('VPN Nord')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(`/interface-bindings/${id(22)}/connection-links`, expect.objectContaining({ params: { view: 'usages' } }));
    post.mockResolvedValue({ data: {} });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    const add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    fireEvent.click(await within(add).findByText('Fibre Ouest · CON-2'));
    expect(within(add).queryByText(/VPN Nord/)).toBeNull();
    const read = calls('/connection-links').length;
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    expect(post).toHaveBeenCalledWith(`/interface-bindings/${id(22)}/connection-links`, { connection_id: id(64) });
    await waitFor(() => expect(calls('/connection-links').length).toBeGreaterThan(read));
    remove.mockResolvedValue({ data: { deleted: true } });
    const before = calls('/connection-links').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove VPN Nord' }));
    expect(remove).toHaveBeenCalledWith(`/interface-bindings/${id(22)}/connection-links/${id(62)}`);
    await waitFor(() => expect(calls('/connection-links').length).toBeGreaterThan(before));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Add' })).toBeEnabled());
  });

  it('says a refused or failed write in its own words, and reads the interface again once the binding is gone', async () => {
    renderTab();
    const dialog = await openCell('Load · Prod · Nord');
    await within(dialog).findByText('VPN Nord');
    remove.mockRejectedValueOnce({ response: { status: 403, data: { message: 'Forbidden resource' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove VPN Nord' }));
    expect(await within(dialog).findByText('Your access does not allow changing these network connections.')).toBeInTheDocument();
    remove.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Internal' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove VPN Nord' }));
    expect(await within(dialog).findByText('The change could not be made.')).toBeInTheDocument();
    const reads = interfaceReads();
    remove.mockRejectedValueOnce({ response: { status: 404, data: { message: 'Link not found' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove VPN Nord' }));
    expect(await within(dialog).findByText('This changed meanwhile. The interface now shows its current state.')).toBeInTheDocument();
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(reads));
    post.mockRejectedValueOnce({ response: { status: 400, data: { message: 'Connection not found' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    const add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    fireEvent.click(await within(add).findByText('Fibre Ouest · CON-2'));
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    expect(await within(dialog).findByText('This connection no longer exists. Choose another one.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Forbidden resource|Link not found|Connection not found|Internal/);
  });

  it('says why the links are not shown, withheld, refused or failed with a retry, never none', async () => {
    links = 'withheld';
    renderTab();
    let dialog = await openCell('Load · Prod · Nord');
    expect(await within(dialog).findByText('Reading the network connections requires access to Infrastructure.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Add' })).toBeNull();
    expect(within(dialog).queryByText('No network connection.')).toBeNull();
    cleanup();
    links = 'refused';
    renderTab();
    dialog = await openCell('Load · Prod · Nord');
    expect(await within(dialog).findByText('Your access does not include the network connections of this binding.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Add' })).toBeNull();
    cleanup();
    links = 'failed';
    renderTab();
    dialog = await openCell('Load · Prod · Nord');
    expect(await within(dialog).findByText('The network connections could not be read.')).toBeInTheDocument();
    expect(within(dialog).queryByText('No network connection.')).toBeNull();
    links = 'ok';
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(await within(dialog).findByText('VPN Nord')).toBeInTheDocument();
  });

  it('keeps the links of a shared cell to its configuration, and an empty cell has none to show', async () => {
    renderTab();
    const dialog = await openCell('Extract · Prod · Sud', 'View');
    expect(await within(dialog).findByText('MPLS Sud')).toBeInTheDocument();
    expect(within(dialog).queryByText('Old private')).toBeNull();
    for (const endpoint of ['from-Sud', 'to-Sud']) expect(within(dialog).getByDisplayValue(endpoint)).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const read = calls('/connection-links').length;
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Load · Prod · Sud' }));
    const empty = await screen.findByRole('dialog', { name: 'Load · Prod · Sud' });
    expect(within(empty).queryByText('Network connections')).toBeNull();
    expect(calls('/connection-links')).toHaveLength(read);
    expect(post).not.toHaveBeenCalled();
  });

  it('offers a retired status only to the binding that holds it', async () => {
    for (const status of ['active', 'legacy']) {
      read = { ...READ, instances: [instance(1, 'Nord', [usage(22, 1, 1, { status })])] };
      renderTab();
      const cell = await openCell('Load · Prod · Nord');
      fireEvent.mouseDown(within(cell).getByRole('combobox', { name: 'Status' }));
      const list = within(await screen.findByRole('listbox'));
      expect(list.getByRole('option', { name: 'Active' })).toBeVisible();
      expect(!!list.queryByRole('option', { name: /Legacy/ })).toBe(status === 'legacy');
      cleanup();
    }
  });

  it('opens a cell with a binding read-only for a reader: its values, model, rule and links, nothing to write', async () => {
    renderTab(false);
    let dialog = await openCell('Load · Prod · Nord', 'View');
    expect(within(dialog).getByText('Trigger: Not set · Pattern: Not set · Format: Not set')).toBeInTheDocument();
    expect(within(dialog).getByText(OUT_OF_RULE)).toBeInTheDocument();
    expect(await within(dialog).findByText('VPN Nord')).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Status' })).toHaveAttribute('aria-disabled', 'true');
    for (const endpoint of ['from-Nord', 'to-Nord']) expect(within(dialog).getByDisplayValue(endpoint)).toBeDisabled();
    expect(within(dialog).getAllByRole('textbox').every((field) => (field as HTMLInputElement).disabled)).toBe(true);
    expect(within(dialog).queryByRole('button', { name: /^(Add|Save|Remove)/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    dialog = await openCell('Extract · Prod · Sud', 'View');
    expect(await within(dialog).findByText('MPLS Sud')).toBeInTheDocument();
    for (const endpoint of ['from-Sud', 'to-Sud']) expect(within(dialog).getByDisplayValue(endpoint)).toBeDisabled();
    expect(within(dialog).queryByText('Old private')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /^(Add|Save|Remove|Use)/ })).toBeNull();
    expect(calls('/binding-deployments')).toEqual([]);
    expect(post).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('offers a reader nothing on an empty cell, and says the links withheld', async () => {
    links = 'withheld';
    renderTab(false);
    await screen.findByText('2 instances');
    expect(screen.queryByRole('button', { name: /Load · Prod · Sud/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Actions on Load · Prod · Nord' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['View']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    const dialog = await screen.findByRole('dialog', { name: 'Load · Prod · Nord' });
    expect(await within(dialog).findByText('Reading the network connections requires access to Infrastructure.')).toBeInTheDocument();
  });

  it('names the side outside the rule by the interface when the usage has no application name: source, target, both', () => {
    const t = i18n.t.bind(i18n);
    const roleLabel = (role: string) => ({ source: 'DPI', target: 'Lab' } as Record<string, string>)[role] ?? role;
    const unnamed = (sides: Array<'source' | 'target'>) => ({ ...usage(40, 1, 1), source_application_name: null, target_application_name: null,
      out_of_rule: true, out_of_rule_sides: sides }) as never;
    expect(outOfRuleText(t, unnamed(['source']), roleLabel)).toBe("The deployment of DPI serves none of the interface's companies.");
    expect(outOfRuleText(t, unnamed(['target']), roleLabel)).toBe("The deployment of Lab serves none of the interface's companies.");
    expect(outOfRuleText(t, unnamed(['source', 'target']), roleLabel)).toBe("The deployment of DPI, Lab serves none of the interface's companies.");
  });

  it('closes the window of a binding gone or made shared meanwhile, and says so', async () => {
    renderTab();
    let dialog = await openCell('Load · Prod · Nord');
    await within(dialog).findByText('VPN Nord');
    read = { ...READ, instances: [{ ...READ.instances[0], usages: [READ.instances[0].usages[0]] }, READ.instances[1]] };
    post.mockRejectedValueOnce({ response: { status: 404, data: { message: 'Binding not found' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    let add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    fireEvent.click(await within(add).findByText('Fibre Ouest · CON-2'));
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Load · Prod · Nord' })).toBeNull());
    expect(await screen.findByText('This changed meanwhile. The interface now shows its current state.')).toBeInTheDocument();
    cleanup();
    read = READ;
    renderTab();
    dialog = await openCell('Load · Prod · Nord');
    await within(dialog).findByText('VPN Nord');
    const shared = { ...READ.instances[0].usages[1], shared_config_id: id(81), shared_leg_name: 'Movements' };
    read = { ...READ, instances: [{ ...READ.instances[0], usages: [READ.instances[0].usages[0], shared] }, READ.instances[1]] };
    post.mockRejectedValueOnce({ response: { status: 400, data: { code: 'INTERFACE_BINDING_SHARED', message: 'This binding uses a shared configuration.' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    fireEvent.click(await within(add).findByText('Fibre Ouest · CON-2'));
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Load · Prod · Nord' })).toBeNull());
    expect(document.body.textContent).not.toMatch(/shared configuration\.$|Binding not found/);
  });

  it('says a connection deleted meanwhile on a 409, and a read refused by a turned-off feature as a failure', async () => {
    renderTab();
    const dialog = await openCell('Load · Prod · Nord');
    await within(dialog).findByText('VPN Nord');
    post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'parent_gone', message: 'The connection was deleted meanwhile. Reload the page.' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    const add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    fireEvent.click(await within(add).findByText('Fibre Ouest · CON-2'));
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    expect(await within(dialog).findByText('This connection no longer exists. Choose another one.')).toBeInTheDocument();
    expect(screen.queryByText(/Reload the page/)).toBeNull();
    cleanup();
    links = 'disabled';
    renderTab();
    const failed = await openCell('Load · Prod · Nord');
    expect(await within(failed).findByText('The network connections could not be read.')).toBeInTheDocument();
    expect(within(failed).queryByText('Your access does not include the network connections of this binding.')).toBeNull();
    expect(within(failed).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('offers a reader only the view of a cell in the rows too', async () => {
    renderTab(false);
    await screen.findByText('2 instances');
    fireEvent.click(screen.getByRole('button', { name: 'Rows' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Actions on Load · Prod · Nord' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['View']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    const dialog = await screen.findByRole('dialog', { name: 'Load · Prod · Nord' });
    expect(await within(dialog).findByText('VPN Nord')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^(Add|Save|Remove)/ })).toBeNull();
  });

  it('sums up the links of each cell, its own or its configuration\'s, in columns and rows', async () => {
    interfaceLinks = [usageLink(62, 'VPN Nord', [22]), usageLink(63, 'MPLS Sud', [24], 'shared_config'), usageLink(64, 'Fibre Ouest', [22]), usageLink(65, 'Radio', [22])];
    renderTab();
    expect(await screen.findByText('CON-62 · VPN Nord +2')).toBeInTheDocument();
    expect(screen.getByText('CON-63 · MPLS Sud')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(`/interfaces/${id(99)}/connection-links`, expect.objectContaining({ params: { view: 'usages' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Rows' }));
    expect(await screen.findByText('CON-62 · VPN Nord +2')).toBeInTheDocument();
    expect(screen.getByText('CON-63 · MPLS Sud')).toBeInTheDocument();
  });

  it('marks an active binding without any link, never an inactive one', async () => {
    renderTab();
    expect(await screen.findByText('CON-62 · VPN Nord')).toBeInTheDocument();
    // The extraction of Nord is active and has no link; the others have one.
    expect(screen.getAllByRole('img', { name: 'Missing connection' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Rows' }));
    expect(await screen.findAllByRole('img', { name: 'Missing connection' })).toHaveLength(1);
    cleanup();
    const proposed = { ...READ.instances[0].usages[0], status: 'proposed' };
    read = { ...READ, instances: [{ ...READ.instances[0], usages: [proposed, READ.instances[0].usages[1]] }, READ.instances[1]] };
    renderTab();
    expect(await screen.findByText('CON-62 · VPN Nord')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Missing connection' })).toBeNull();
  });

  it('says the links withheld in each cell without a count or a mark, and says nothing when their read failed', async () => {
    interfaceLinks = 'withheld';
    renderTab();
    expect(await screen.findAllByText('Not readable without Infrastructure access.')).toHaveLength(3);
    expect(screen.queryByRole('img', { name: 'Missing connection' })).toBeNull();
    expect(screen.queryByText(/CON-|\+\d/)).toBeNull();
    cleanup();
    interfaceLinks = 'failed';
    renderTab();
    await screen.findByText('2 instances');
    await waitFor(() => expect(get).toHaveBeenCalledWith(`/interfaces/${id(99)}/connection-links`, expect.anything()));
    expect(screen.queryByText(/CON-|Not readable/)).toBeNull();
    expect(screen.queryByRole('img', { name: 'Missing connection' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    // The tab stays usable, and the window keeps its own read.
    const dialog = await openCell('Load · Prod · Nord');
    expect(await within(dialog).findByText('VPN Nord')).toBeInTheDocument();
  });

  it('reads the summaries again after a link added in a cell window', async () => {
    renderTab();
    const dialog = await openCell('Load · Prod · Nord');
    await within(dialog).findByText('VPN Nord');
    post.mockImplementation(async () => {
      interfaceLinks = [usageLink(62, 'VPN Nord', [22]), usageLink(64, 'Fibre Ouest', [22]), usageLink(63, 'MPLS Sud', [24], 'shared_config')];
      return { data: {} };
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    const add = await screen.findByRole('dialog', { name: 'Add a network connection' });
    fireEvent.click(await within(add).findByText('Fibre Ouest · CON-2'));
    fireEvent.click(within(add).getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('CON-62 · VPN Nord +1')).toBeInTheDocument();
  });
});
