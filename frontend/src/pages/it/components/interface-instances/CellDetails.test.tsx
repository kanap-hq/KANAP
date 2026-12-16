import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceInstancesTab from './InterfaceInstancesTab';

const get = vi.fn();
const post = vi.fn();
const remove = vi.fn();
vi.mock('../../../../api', () => ({
  default: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args), delete: (...args: unknown[]) => remove(...args) },
}));
const LABELS: Record<string, string> = { active: 'Active', scheduled: 'Scheduled', etl_batch: 'ETL batch', json: 'JSON' };
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }] }, labelFor: (_field: string, code?: string | null) => LABELS[code ?? ''] ?? '' }),
}));
vi.mock('../../../../components/interface-changes/useInterfaceChange', () => ({
  useInterfaceChange: () => ({ open: false, preview: null, loading: false, applying: false, changed: false, blockers: [], error: null,
    requestPreview: vi.fn(), apply: vi.fn(), confirm: vi.fn(), close: vi.fn() }),
}));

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
    instance(1, 'Nord', [usage(21, 1, 0), usage(22, 1, 1, { out_of_rule: true, out_of_rule_sides: ['target'] })]),
    instance(2, 'Sud', [usage(24, 2, 0, { shared_config_id: id(81), shared_leg_name: 'Movements' })]),
  ],
  unassigned_bindings: [],
};
const link = (n: number, connection: number, name: string, owner: 'binding' | 'shared_config') => ({
  id: id(n), connection_id: id(connection), owner, shared_config_id: owner === 'shared_config' ? id(81) : null, usage_count: 1,
  connection: { id: id(connection), name, connection_reference: `CON-${n}` },
});
const OUT_OF_RULE = "The deployment of Lab serves none of the interface's companies.";

type Links = 'ok' | 'withheld' | 'refused' | 'failed';
let links: Links = 'ok';
function renderTab(canManage = true) {
  get.mockImplementation((url: string) => {
    if (url.endsWith('/connection-links')) {
      if (links === 'refused') return Promise.reject({ response: { status: 403, data: { message: 'Forbidden resource' } } });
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
    return Promise.resolve({ data: READ });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />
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
    get.mockReset();
    post.mockReset();
    remove.mockReset();
  });
  afterEach(cleanup);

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
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove VPN Nord' }));
    expect(remove).toHaveBeenCalledWith(`/interface-bindings/${id(22)}/connection-links/${id(62)}`);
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
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const read = calls('/connection-links').length;
    fireEvent.click(await screen.findByRole('button', { name: 'Add a binding: Load · Prod · Sud' }));
    const empty = await screen.findByRole('dialog', { name: 'Load · Prod · Sud' });
    expect(within(empty).queryByText('Network connections')).toBeNull();
    expect(calls('/connection-links')).toHaveLength(read);
    expect(post).not.toHaveBeenCalled();
  });

  it('opens a cell with a binding read-only for a reader: its values, model, rule and links, nothing to write', async () => {
    renderTab(false);
    let dialog = await openCell('Load · Prod · Nord', 'View');
    expect(within(dialog).getByText('Trigger: Not set · Pattern: Not set · Format: Not set')).toBeInTheDocument();
    expect(within(dialog).getByText(OUT_OF_RULE)).toBeInTheDocument();
    expect(await within(dialog).findByText('VPN Nord')).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Status' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).getAllByRole('textbox').every((field) => (field as HTMLInputElement).disabled)).toBe(true);
    expect(within(dialog).queryByRole('button', { name: /^(Add|Save|Remove)/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    dialog = await openCell('Extract · Prod · Sud', 'View');
    expect(await within(dialog).findByText('MPLS Sud')).toBeInTheDocument();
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
});
