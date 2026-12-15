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
const QA = instance(3, null, 'qa', [usage(27, 3, 0, 'qa', ['prod', 'prod']), usage(28, 3, 1, 'qa', ['prod', 'qa']), usage(29, 3, 2, 'qa')], {
  continuity: 'discontinuous', restriction: [id(92)], effective_companies: [{ id: id(92), name: 'Fromage Sud' }],
});
const READ = {
  id: id(99), name: 'Orders', source_application_name: 'DPI', target_application_name: 'Lab', legs: LEGS,
  effective_companies: [{ id: id(91), name: 'Fromage Nord' }, { id: id(92), name: 'Fromage Sud' }],
  instances: [NORD, SUD, QA], unassigned_bindings: [usage(30, null, 0, 'test')],
};

function renderTab(read: object = READ, canManage = true) {
  get.mockResolvedValue({ data: read });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const noUuid = () => expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
const openMenu = async (name: string) => fireEvent.click(await screen.findByRole('button', { name: `Actions on ${name}` }));

describe('InterfaceInstancesTab', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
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
    // Two production instances side by side under one group, then the QA one named by its environment.
    expect(within(groups).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Leg', 'Prod', 'QA']);
    expect(within(groups).getByText('Prod').closest('th')).toHaveAttribute('colspan', '2');
    const headers = within(columns).getAllByRole('columnheader');
    expect(headers.map((cell) => cell.textContent)).toEqual([
      expect.stringMatching(/^NordActive3 of 3 legs$/),
      expect.stringMatching(/^SudProposed2 of 3 legs$/),
      expect.stringMatching(/^QAActiveRestricted to Fromage Sud3 of 3 legsDiscontinuous path$/),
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
    noUuid();
  });

  it('says when the interface cannot be read', async () => {
    get.mockRejectedValue(new Error('offline'));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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

  it('lists the bindings in rows, filtered by environment and by company', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Rows' }));
    const rows = () => screen.getAllByRole('row', { hidden: true }).slice(1).map((row) => within(row).getAllByRole('cell', { hidden: true })[0].textContent);
    expect(rows()).toEqual(['Nord', 'Nord', 'Nord', 'Sud', 'Sud', 'QA', 'QA', 'QA']);
    const choose = async (field: string, option: string) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
    };
    await choose('Environment', 'QA');
    expect(rows()).toEqual(['QA', 'QA', 'QA']);
    cleanup();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Rows' }));
    await choose('Companies', 'Fromage Nord');
    expect(rows()).toEqual(['Nord', 'Nord', 'Nord', 'Sud', 'Sud']);
  });

  it('shows the rows first beyond eight instances', async () => {
    const many = Array.from({ length: 9 }, (_, n) => instance(40 + n, `Site ${n + 1}`, 'prod', [usage(60 + n, 40 + n, 0, 'prod')]));
    renderTab({ ...READ, instances: many });
    expect(await screen.findByRole('button', { name: 'Rows' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('columnheader', { name: 'Instance' })).toBeInTheDocument();
  });

  it('offers no gesture to a reader', async () => {
    renderTab(READ, false);
    expect(await screen.findByText('3 instances')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Actions on/ })).toBeNull();
  });

  it('edits an instance through the change hook, reads the interface again, and shows a refusal', async () => {
    renderTab();
    await openMenu('Prod · Nord');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Prod · Nord' });
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Nord 2' } });
    change.apply.mockImplementation(() => {
      change.state = { ...IDLE, open: true, blockers: [{ code: 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', message: 'flow', params: {} }] };
      return Promise.resolve(undefined);
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(change.apply).toHaveBeenCalledWith({ operation: 'update_instance', interface_instance_id: id(1), name: 'Nord 2', lifecycle: 'active' });
    expect(await screen.findByText('The companies of an instance must be among the companies of the interface.')).toBeInTheDocument();
    get.mockClear();
    change.onApplied?.(null);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });

  it('moves an instance to another environment on its named preview', async () => {
    renderTab();
    await openMenu('Prod · Sud');
    const command = { operation: 'reclassify_instance', interface_instance_id: id(2), environment: 'qa' };
    change.requestPreview.mockImplementation(() => {
      change.state = { ...IDLE, open: true, preview: {
        command, blockers: [], requires_confirmation: true, fingerprint: 'f', creates: [], removes: [], usages: [],
        signals: [{ code: 'INTERFACE_INSTANCE_LABEL_AMBIGUOUS', interface_instance_ids: [id(2), id(3)] }],
        gaps: { created: [{ binding_id: id(24), change: 'created', before: null, after: { ...usage(24, 2, 0, 'qa', ['prod', 'prod']), interface_leg_id: LEGS[0].id } }], changed: [], removed: [] },
        mapping_rules: { applicable: [{ title: 'Orders to QA' }], inapplicable: [{ title: 'Orders to Prod' }] },
      } };
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'QA' }));
    expect(change.requestPreview).toHaveBeenCalledWith(command);
    const dialog = await screen.findByRole('dialog', { name: 'Move Prod · Sud to QA' });
    expect(dialog).toHaveTextContent('Environment: Prod → QA');
    expect(dialog).toHaveTextContent('Mapping rules that now apply: Orders to QA');
    expect(dialog).toHaveTextContent('Mapping rules that no longer apply: Orders to Prod');
    expect(dialog).toHaveTextContent('Another instance of this environment has the same name.');
    expect(dialog).toHaveTextContent('Extract: Uses an environment other than the instance\'s, Production used outside production');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    expect(change.confirm).toHaveBeenCalledTimes(1);
    get.mockClear();
    change.onApplied?.(null);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    noUuid();
  });

  it('deletes an instance in one write, naming the bindings and links it removes and what stays shared', async () => {
    renderTab();
    await openMenu('Prod · Nord');
    const command = { operation: 'delete_instance', interface_instance_id: id(1) };
    change.requestPreview.mockImplementation(() => {
      change.state = { ...IDLE, open: true, preview: {
        command, blockers: [], requires_confirmation: false, fingerprint: 'f', creates: [], usages: [], signals: [],
        removes: [
          ...[21, 22, 23].map((n) => ({ table: 'interface_bindings', id: id(n) })),
          { table: 'interface_connection_links', id: id(71) }, { table: 'interface_connection_links', id: id(72) },
          { table: 'interface_instances', id: id(1) },
        ],
        gaps: { created: [], changed: [], removed: [] },
      } };
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(change.requestPreview).toHaveBeenCalledTimes(1);
    expect(change.requestPreview).toHaveBeenCalledWith(command);
    const dialog = await screen.findByRole('dialog', { name: 'Delete Prod · Nord?' });
    expect(dialog).toHaveTextContent('Active');
    expect(dialog).toHaveTextContent('3 bindings removed:');
    expect(dialog).toHaveTextContent('Extract · DPI Prod → EAI Prod');
    expect(dialog).toHaveTextContent('2 links to network connections removed');
    expect(dialog).toHaveTextContent('Shared items kept: Shared configuration of DPI to EAI movements');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(change.confirm).toHaveBeenCalledTimes(1);
    noUuid();
  });
});
