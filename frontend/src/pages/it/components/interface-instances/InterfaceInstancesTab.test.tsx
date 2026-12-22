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
const act = async (gesture: 'Add a transfer' | 'Edit' | 'Delete', name: string) => {
  fireEvent.click(await screen.findByRole('button', { name: gesture + ' · ' + name }));
};
/** The server's answer to a preview: nothing to confirm unless the test says so. */
const effect = (extra: object = {}) => ({ requires_confirmation: false, fingerprint: 'fp', removes: [], blockers: [], ...extra });
const answer = (preview: object) => post.mockImplementation((url: string) => Promise.resolve({
  data: url === '/interfaces/changes/preview' ? preview : { id: null },
}));
const sent = (url: string) => post.mock.calls.filter(([called]) => called === url);

async function editQa() {
  renderTab();
  await act('Edit', 'QA');
  return screen.findByRole('dialog', { name: 'Edit the instance QA' });
}

describe('InterfaceInstancesTab', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    post.mockReset();
    answer(effect());
  });
  afterEach(cleanup);

  it('renames an instance without touching a restriction that holds a company outside the interface', async () => {
    const dialog = await editQa();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: 'Labo' } });
    get.mockClear();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const command = { operation: 'edit_instance', change: { operation: 'update_instance', interface_instance_id: id(3), name: 'Labo' }, sources: [] };
    await waitFor(() => expect(sent('/interfaces/changes/apply')).toEqual([['/interfaces/changes/apply', { command, fingerprint: 'fp' }]]));
    expect(sent('/interfaces/changes/preview')).toEqual([['/interfaces/changes/preview', { command }]]);
    await waitFor(() => expect(interfaceReads()).toBe(1));
  });

  it('empties the name and the restriction of an instance', async () => {
    const dialog = await editQa();
    fireEvent.change(within(dialog).getByPlaceholderText('e.g., North site'), { target: { value: ' ' } });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Limit to these companies' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Fromage Sud' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save', hidden: true }));
    await waitFor(() => expect(sent('/interfaces/changes/apply')).toHaveLength(1));
    expect(sent('/interfaces/changes/preview')[0][1].command.change)
      .toEqual({ operation: 'update_instance', interface_instance_id: id(3), name: null, company_ids: [] });
  });

  it.each([
    ['a duplicate path', 'INTERFACE_INSTANCE_DUPLICATE_PATH',
      'Two instances would be duplicates: same deployments, same companies. Give one of them a different job, or delete one.'],
    ['a transfer the instance already has', 'INTERFACE_INSTANCE_DUPLICATE_BINDING',
      'This instance already has a transfer between these deployments. Choose another deployment, or give each one its own job name.'],
    ['a refusal of the screen', 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', 'The companies of an instance must be among the companies of the interface.'],
    ['a refusal it has no words for', 'INTERFACE_SOMETHING_NEW', 'The change could not be made.'],
  ])('shows %s', async (_, code, text) => {
    const dialog = await editQa();
    answer(effect({ blockers: [{ code }] }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(sent('/interfaces/changes/apply')).toEqual([]);
  });

  it('moves an instance to another environment from its window, on its named preview', async () => {
    renderTab();
    await act('Edit', 'Prod · Sud');
    const edit = within(await screen.findByRole('dialog', { name: 'Edit the instance Prod · Sud' }));
    answer(effect({
      requires_confirmation: true, fingerprint: 'moved',
      mapping_rules: { applicable: [{ title: 'Orders to QA' }], inapplicable: [{ title: 'Orders to Prod' }] },
    }));
    fireEvent.mouseDown(edit.getByRole('combobox', { name: 'Environment' }));
    fireEvent.click(await screen.findByRole('option', { name: 'QA' }));
    fireEvent.click(edit.getByRole('button', { name: 'Save', hidden: true }));
    const command = { operation: 'edit_instance', change: { operation: 'reclassify_instance', interface_instance_id: id(2), environment: 'qa', name: 'Sud' }, sources: [] };
    const dialog = await screen.findByRole('dialog', { name: 'Review changes' });
    expect(sent('/interfaces/changes/preview')).toEqual([['/interfaces/changes/preview', { command }]]);
    expect(dialog).toHaveTextContent('Prod · Sud');
    expect(dialog).toHaveTextContent('Environment: Prod → QA');
    expect(dialog).toHaveTextContent('Mapping rules that now apply: Orders to QA');
    expect(dialog).toHaveTextContent('Mapping rules that no longer apply: Orders to Prod');
    expect(sent('/interfaces/changes/apply')).toEqual([]);
    get.mockClear();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent('/interfaces/changes/apply')).toEqual([['/interfaces/changes/apply', { command, fingerprint: 'moved' }]]));
    await waitFor(() => expect(interfaceReads()).toBe(1));
    noUuid();
  });

  it('deletes an instance on its preview, counting what goes with it', async () => {
    renderTab();
    answer(effect({
      removes: [
        ...[21, 22, 23, 77].map((n) => ({ table: 'interface_bindings', id: id(n) })),
        { table: 'interface_connection_links', id: id(71) }, { table: 'interface_connection_links', id: id(72) },
        { table: 'interface_instances', id: id(1) },
      ],
    }));
    await act('Delete', 'Prod · Nord');
    const command = { operation: 'edit_instance', change: { operation: 'delete_instance', interface_instance_id: id(1) }, sources: [] };
    const dialog = await screen.findByRole('dialog', { name: 'Remove' });
    expect(sent('/interfaces/changes/preview')).toEqual([['/interfaces/changes/preview', { command }]]);
    expect(dialog).toHaveTextContent('Prod · Nord');
    expect(dialog).toHaveTextContent('4 transfers removed');
    expect(dialog).toHaveTextContent('2 links to network connections removed');
    expect(dialog).toHaveTextContent('This also deletes the instance.');
    expect(sent('/interfaces/changes/apply')).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(sent('/interfaces/changes/apply')).toEqual([['/interfaces/changes/apply', { command, fingerprint: 'fp' }]]));
    noUuid();
  });

  it('adds a transfer on any leg in one window, the missing leg first, and no instance without legs', async () => {
    const sides = LEGS.map((leg) => ({ ...leg, source: [], target: [] }));
    renderTab({ ...READ, legs: sides });
    expect(await screen.findByRole('button', { name: 'Add an instance' })).toBeInTheDocument();
    await act('Add a transfer', 'Prod · Sud');
    const form = within(await screen.findByRole('dialog', { name: 'Add a transfer · Prod · Sud' }));
    const transfer = form.getByRole('combobox', { name: 'Transfer' });
    expect(transfer).toHaveTextContent('Transform');
    fireEvent.mouseDown(transfer);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Extract', 'Transform', 'Load']);
    cleanup();
    renderTab({ ...READ, legs: [] });
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /^Add an instance/ })).toBeNull();
  });

  it('offers no gesture on an instance to a reader', async () => {
    renderTab(READ, false);
    await screen.findByRole('button', { name: 'Prod · Sud' });
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Edit|Delete)/ })).toBeNull();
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
    expect(screen.queryByRole('button', { name: /^(Edit|Delete)/ })).toBeNull();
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
