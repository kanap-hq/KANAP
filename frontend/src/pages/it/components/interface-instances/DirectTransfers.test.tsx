import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceInstancesTab from './InterfaceInstancesTab';
import TreatmentDialog from './TreatmentDialog';
import { id, instance } from './pathTestData';

const get = vi.fn();
const post = vi.fn();
vi.mock('../../../../api/client', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args) } }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'proposed', label: 'Proposed' }] },
    labelFor: (_: string, code: string) => ({ active: 'Active', proposed: 'Proposed' } as Record<string, string>)[code] ?? '',
  }),
}));

const APPS = ['SAP', 'Salesforce', 'Entra', 'Planon', 'HR'];
const deployment = (n: number) => ({ id: id(300 + n), application_id: id(400 + n), environment: 'prod', name: null, companies: [],
  shared: true, alone: true, application_name: APPS[n] });
/** The transfer `n`, from an application to another: its leg is 10 + n, its binding 20 + n. */
const leg = (n: number, source: number, target: number) => ({
  id: id(10 + n), leg_type: 'direct', from_role: 'source', to_role: 'target', order_index: n, job_name: null, data_format: 'csv', flow_label: null,
  source_application_id: id(400 + source), target_application_id: id(400 + target), source_name: APPS[source], target_name: APPS[target],
  source: [id(300 + source)], target: [id(300 + target)],
});
const usage = (n: number, source: number, target: number, extra: object = {}) => ({
  id: id(20 + n), interface_instance_id: id(1), interface_leg_id: id(10 + n), environment: 'prod', status: 'active',
  shared_config_id: null, shared_leg_name: null, leg_type: 'direct', source_application_name: APPS[source], target_application_name: APPS[target],
  source_environment: 'prod', target_environment: 'prod', source_deployment: deployment(source), target_deployment: deployment(target),
  cross_environment: false, outside_interface_instance_environment: false, env_job_name: null, effective_job_name: null,
  job_runner_instance_id: null, job_runner_asset_id: null, ...extra,
});
const server = (n: number, name: string) => ({ job_runner_asset_id: id(500 + n), runner: { kind: 'server', name } });
const named = (job: string, extra: object = {}) => ({ env_job_name: job, effective_job_name: job, ...extra });
const link = (name: string) => ({ connection_reference: 'CON-1', name });
function reading(usages: ReturnType<typeof usage>[], legs = [leg(1, 0, 1), leg(2, 0, 2), leg(3, 0, 3)], networks: Record<string, object[]> = {},
  messages: object = { items: [], links: [] }) {
  return {
    id: id(99), legs, middleware: [], effective_companies: [], deployments: APPS.map((_, n) => deployment(n)),
    deliveries: legs.map((l) => ({ route: 'direct', output_leg_id: l.id, input_leg_ids: [l.id], step_leg_ids: [] })),
    treatments: usages.map((u) => ({ leg_type: 'direct', shared_config_id: null, source_binding_id: u.id,
      source_instance_id: u.source_deployment.id, target_instance_id: u.target_deployment.id,
      runner: (u as { runner?: object }).runner, connections: networks[u.id] ?? [], usages: [{ id: u.id, interface_instance_id: id(1), environment: 'prod', status: u.status }] })),
    messages,
    instances: usages.length ? [instance(1, null, 'prod', usages as never)] : [],
  };
}
const three = (...extra: object[]) => [1, 2, 3].map((n, i) => usage(n, 0, n, extra[i]));

const effect = { requires_confirmation: false, fingerprint: 'fp', removes: [], blockers: [] };
const wrap = (node: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ThemeProvider theme={createAppTheme('light')}>{node}</ThemeProvider>
  </QueryClientProvider>,
);
const runners = (q = '') => ({
  deployments: [{ ...deployment(3), id: id(390), application_name: 'Scheduler' }].filter((d) => d.application_name.includes(q)),
  servers: [{ id: id(501), name: 'BATCH-01' }, { id: id(502), name: 'BATCH-02' }].filter((s) => s.name.includes(q)),
});
const served = (data: object) => (url: string, config?: { params?: { q?: string } }) =>
  Promise.resolve({ data: url.endsWith('/instance-editor') ? data : url.endsWith('/job-runners') ? runners(config?.params?.q) : { items: [] } });
async function open(data: object, canManage = true, onMapping = vi.fn()) {
  get.mockImplementation(served(data));
  post.mockResolvedValue({ data: effect });
  wrap(<InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} onMapping={onMapping} />);
  await screen.findByRole('button', { name: canManage ? 'Add an instance' : 'Prod' });
}
const card = (name: string) => screen.getByRole('button', { name: new RegExp('^' + name) });
const dialog = async () => within(await screen.findByRole('dialog'));
const field = (form: Awaited<ReturnType<typeof dialog>>, name: string) => form.getByRole('combobox', { name, hidden: true });
async function pick(form: Awaited<ReturnType<typeof dialog>>, name: string, option: string | RegExp) {
  fireEvent.mouseDown(field(form, name));
  fireEvent.click(await screen.findByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}
/** A text typed, then its field left: that is when it is saved. */
const type = (form: Awaited<ReturnType<typeof dialog>>, name: string, value: string) => {
  const box = form.getByRole('textbox', { name, hidden: true });
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
};
const writes = () => post.mock.calls.filter(([url]) => url.endsWith('/apply')).map(([, body]) => body.command.change);
const written = async (count = 1) => {
  await waitFor(() => expect(writes()).toHaveLength(count));
  return writes()[count - 1];
};

describe('Direct transfers in the instances', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    post.mockReset();
  });
  afterEach(cleanup);

  it('draws one job that feeds three destinations with one source and one box', async () => {
    await open(reading(three(named('Night', { job_runner_instance_id: id(300) }), {}, { status: 'proposed' }), undefined,
      { [id(21)]: [link('Fibre West')], [id(22)]: [link('Fibre East')] }));
    expect(screen.getAllByText('SAP')).toHaveLength(1);
    // The box keeps its word: a name there would read as a middleware.
    expect(card('Direct · Salesforce, Entra, Planon$')).toBeVisible();
    // The job runs on the source: its mark is there, and opens its window.
    fireEvent.click(screen.getByRole('button', { name: 'Night · Runs on SAP Prod' }));
    fireEvent.click((await dialog()).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The three statuses and the three networks are summed up on the source.
    expect(card('SAP')).toHaveTextContent('Several statuses');
    expect(screen.getByRole('button', { name: 'Missing connection, CON-1 · Fibre West, CON-1 · Fibre East · SAP' })).toBeVisible();
  });

  it('marks a job on the card that runs it, else on the box, with its place when it is known and readable', async () => {
    for (const [extra, mark] of [
      [server(1, 'BATCH-01'), 'Night · Runs on BATCH-01'],
      [{}, 'Night'],
      [{ job_runner_asset_id: undefined, job_runner_withheld: true }, 'Night · Server hidden without access to Infrastructure'],
    ] as const) {
      await open(reading([usage(1, 0, 1, named('Night', extra))], [leg(1, 0, 1)]));
      expect(card('Direct · Salesforce$')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: mark }));
      const form = await dialog();
      expect(field(form, 'Runs on')).toHaveValue(mark.endsWith('BATCH-01') ? 'BATCH-01' : '');
      if (mark.includes('hidden')) expect(field(form, 'Runs on')).toBeDisabled();
      cleanup();
    }
    await open(reading([usage(1, 0, 1, { job_runner_instance_id: id(301) })], [leg(1, 0, 1)]));
    expect(screen.getByRole('button', { name: 'Unnamed job · Runs on Salesforce Prod' })).toBeVisible();
    expect(card('Direct · Salesforce$')).toBeVisible();
  });

  it('marks the messages of a box, names them on hover and opens their mapping', async () => {
    const messages = { items: [{ id: 'orders', name: 'Orders', rule_count: 1 }, { id: 'rooms', name: 'Rooms', rule_count: 0 }],
      links: [[id(11), 'rooms'], [id(12), 'orders']].map(([output_leg_id, mapping_set_id]) =>
        ({ output_leg_id, mapping_set_id, interface_instance_id: null })) };
    const onMapping = vi.fn();
    await open(reading(three(), undefined, undefined, messages), false, onMapping);
    const mark = screen.getByRole('button', { name: 'Messages sent · Orders, Rooms' });
    fireEvent.mouseOver(mark);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Orders\nRooms');
    fireEvent.click(mark);
    expect(onMapping).toHaveBeenCalledWith('orders');
    cleanup();
    await open(reading(three()));
    expect(screen.queryByRole('button', { name: /Messages/ })).toBeNull();
  });

  it('offers the connections of the servers of both deployments, then every one on request', async () => {
    await open(reading([usage(1, 0, 1)], [leg(1, 0, 1)]));
    const near = [{ id: 'near', name: 'ERP link', connection_reference: 'CON-1' }];
    const far = [...near, { id: 'far', name: 'Printer link', connection_reference: 'CON-2' }];
    const reads = (nearby: object[]) => get.mockImplementation((url: string, config?: { params?: { deployments?: string } }) => {
      if (url !== '/connections') return Promise.resolve({ data: { items: [], withheld: null } });
      const items = config?.params?.deployments ? nearby : far;
      return Promise.resolve({ data: { items, total: items.length } });
    });
    reads(near);
    const choose = async () => {
      fireEvent.click(screen.getByRole('button', { name: /Missing connection · SAP/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
      return within(await screen.findByRole('dialog', { name: 'Add a network connection' }));
    };
    const picker = await choose();
    expect(await picker.findByText('ERP link · CON-1')).toBeVisible();
    expect(picker.queryByText('Printer link · CON-2')).toBeNull();
    expect(get.mock.calls.find(([url]) => url === '/connections')![1].params.deployments).toBe([id(300), id(301)].join(','));
    fireEvent.click(picker.getByRole('checkbox', { name: 'Servers of these deployments only' }));
    expect(await picker.findByText('Printer link · CON-2')).toBeVisible();
    cleanup();
    // Deployments with no server, or none with a connection: every connection, without a box that would empty the list.
    await open(reading([usage(1, 0, 1)], [leg(1, 0, 1)]));
    reads([]);
    const all = await choose();
    expect(await all.findByText('Printer link · CON-2')).toBeVisible();
    expect(all.queryByRole('checkbox')).toBeNull();
  });

  it('draws two job names as two rows, and a pair that does not exist as two boxes', async () => {
    await open(reading(three(named('Night'), named('Day'), named('Day'))));
    expect(screen.getAllByText('SAP')).toHaveLength(2);
    expect(card('Direct · Salesforce$')).toBeVisible();
    expect(card('Direct · Entra, Planon$')).toBeVisible();
    // Nobody said where they run: their marks name them on the boxes.
    expect(card('Night$')).toBeVisible();
    expect(card('Day$')).toBeVisible();
    cleanup();
    await open(reading([usage(1, 0, 1), usage(2, 0, 2), usage(3, 4, 2)], [leg(1, 0, 1), leg(2, 0, 2), leg(3, 4, 2)]));
    expect(card('Direct · Salesforce$')).toBeVisible();
    expect(card('Direct · Entra$')).toBeVisible();
    expect(screen.getAllByText('SAP')).toHaveLength(1);
  });

  it('opens the same window from the source, the box and the destination', async () => {
    await open(reading(three()));
    for (const [place, transfer] of [['SAP', 'SAP Prod → Salesforce Prod'], ['Direct', 'SAP Prod → Salesforce Prod'], ['Planon', 'SAP Prod → Planon Prod']]) {
      fireEvent.click(card(place));
      const form = await dialog();
      expect(field(form, 'Flow')).toHaveTextContent(transfer);
      fireEvent.click(form.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });

  it('keeps today\'s window for a transfer alone', async () => {
    await open(reading([usage(1, 0, 1, named('Night'))], [leg(1, 0, 1)]));
    fireEvent.click(card('SAP'));
    const form = await dialog();
    expect(form.queryByRole('combobox', { name: 'Flow' })).toBeNull();
    expect(form.queryByRole('combobox', { name: 'Applies to' })).toBeNull();
    type(form, 'Job name', 'Day');
    expect(await written()).toEqual({ operation: 'update_binding', interface_binding_id: id(21), env_job_name: 'Day', status: 'active' });
    expect(form.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(form.getByRole('button', { name: 'Close' })).toBeEnabled();
  });

  it.each([[1, 2], [2, 1]])('names the two instances a cleared job would leave alike (%i, %i)', async (one, two) => {
    const qa = [1, 2].map((n) => ({ ...usage(1, 0, 1, named(n === 1 ? 'job-qa' : 'job2')), id: id(20 + n), interface_instance_id: id(n) }));
    await open({ ...reading(qa, [leg(1, 0, 1)]),
      instances: qa.map((u, i) => ({ ...instance(i + 1, null, 'qa', [u] as never), auto_name: u.env_job_name })) });
    fireEvent.click(screen.getAllByRole('button', { name: /^SAP/ })[1]);
    const form = await dialog();
    post.mockResolvedValue({ data: { ...effect, blockers: [{ code: 'INTERFACE_INSTANCE_DUPLICATE_PATH', params: { instance: id(one), twin: id(two) } }] } });
    type(form, 'Job name', '');
    expect(await form.findByText('This instance and QA · job-qa would be duplicates: same deployments, same companies. Give one of them a different job, or delete one.')).toBeVisible();
    expect(post.mock.calls[0][1].command.change).toMatchObject({ interface_binding_id: id(22), env_job_name: null });
    expect(writes()).toEqual([]);
    // The name just cleared does not come back in grey, as a default would.
    expect(form.getByRole('textbox', { name: 'Job name' })).toHaveValue('');
    expect(form.getByRole('textbox', { name: 'Job name' })).not.toHaveAttribute('placeholder', 'job2');
  });

  it('keeps in grey the job a transfer takes from its flow', async () => {
    await open(reading([usage(1, 0, 1, named('Night'))], [{ ...leg(1, 0, 1), job_name: 'Nightly' as never }]));
    fireEvent.click(card('SAP'));
    const form = await dialog();
    fireEvent.change(form.getByRole('textbox', { name: 'Job name' }), { target: { value: '' } });
    expect(form.getByRole('textbox', { name: 'Job name' })).toHaveAttribute('placeholder', 'Nightly');
  });

  it('gives a first name to every transfer in one confirmed command, with no scope to choose', async () => {
    await open(reading(three()));
    fireEvent.click(card('Entra'));
    const form = await dialog();
    const scope = () => form.getByRole('combobox', { name: 'Applies to' });
    expect(scope()).toHaveAttribute('aria-disabled', 'true');
    // A refusal stays in the window, beside the value.
    post.mockResolvedValueOnce({ data: { ...effect, blockers: [{ code: 'INTERFACE_INSTANCE_DUPLICATE_PATH' }] } });
    type(form, 'Job name · 3 flows', 'Dusk');
    expect(await form.findByText(/^Two instances would be duplicates/)).toBeVisible();
    expect(form.getByRole('textbox', { name: 'Job name · 3 flows' })).toHaveValue('Dusk');
    expect(scope()).toHaveAttribute('aria-disabled', 'true');
    post.mockClear();
    post.mockResolvedValueOnce({ data: { ...effect, requires_confirmation: true } });
    type(form, 'Job name · 3 flows', 'Night');
    const review = within(await screen.findByRole('dialog', { name: 'Review changes' }));
    expect(post).toHaveBeenCalledTimes(1);
    // The refusal leaves with the answer, not as the field is left.
    expect(screen.getByText(/^Two instances would be duplicates/)).toBeInTheDocument();
    fireEvent.click(review.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].command.change).toEqual({ operation: 'update_bindings', interface_instance_id: id(1),
      bindings: [21, 22, 23].map((n) => ({ interface_binding_id: id(n), env_job_name: 'Night' })) });
    await waitFor(() => expect(screen.queryByText(/^Two instances would be duplicates/)).toBeNull());
  });

  it('isolates one destination with a job of its own, the others keeping theirs', async () => {
    await open(reading(three(named('Night'), named('Night'), {})));
    fireEvent.click(card('Entra'));
    const form = await dialog();
    expect(field(form, 'Applies to')).toHaveTextContent('The 2 flows');
    await pick(form, 'Applies to', 'This flow only');
    await pick(form, 'Status', 'Proposed');
    expect(await written()).toEqual({ operation: 'update_binding', interface_binding_id: id(22), status: 'proposed' });
    await form.findByText('Saved');
    type(form, 'Job name', 'Day');
    // The third one, drawn with the first, has no job: nothing is written on it.
    expect(await written(2)).toEqual({ operation: 'update_binding', interface_binding_id: id(22), env_job_name: 'Day' });
  });

  it('shows a transfer without a job as such beside the job of another, and gives it that job on request', async () => {
    const first = named('Night', { job_runner_instance_id: id(300) });
    await open(reading(three(first, {}, {})));
    fireEvent.click(card('Entra'));
    const form = await dialog();
    // The two without a job share the field: a name typed is theirs, never that of the first.
    expect(form.getByRole('textbox', { name: 'Job name · 2 flows' })).toHaveValue('');
    expect(field(form, 'Runs on')).toHaveValue('');
    await pick(form, 'Applies to', 'This flow only');
    expect(form.getByRole('textbox', { name: 'Job name' })).toHaveValue('');
    // A name half typed that is the one of another transfer does not take it in.
    fireEvent.change(form.getByRole('textbox', { name: 'Job name' }), { target: { value: 'Night' } });
    get.mockImplementation(served(reading(three(first, named('Nightly'), {}))));
    type(form, 'Job name', 'Nightly');
    expect(await written()).toEqual({ operation: 'update_binding', interface_binding_id: id(22), env_job_name: 'Nightly' });
    await form.findByText('Saved');
    await pick(form, 'Flow', 'SAP Prod → Planon Prod');
    expect(form.getByRole('textbox', { name: 'Job name' })).toHaveValue('');
    await pick(form, 'Applies to', 'The 2 flows');
    const night = { env_job_name: 'Night', job_runner_instance_id: id(300), job_runner_asset_id: null };
    expect((await written(2))).toMatchObject({ interface_binding_id: id(23), ...night });
  });

  it('writes one binding when only that transfer changes, and joins the others again on request', async () => {
    await open(reading(three(named('Night'), named('Night'), named('Night'))));
    fireEvent.click(card('Entra'));
    const form = await dialog();
    await pick(form, 'Applies to', 'This flow only');
    type(form, 'Job name', 'Day');
    expect(await written()).toEqual({ operation: 'update_binding', interface_binding_id: id(22), env_job_name: 'Day' });
    await form.findByText('Saved');
    await pick(form, 'Applies to', 'The 3 flows');
    expect(form.getByRole('textbox', { name: 'Job name · 3 flows' })).toHaveValue('Night');
  });

  it('saves each transfer as it changes, and the job on all of them', async () => {
    await open(reading(three(named('Night'), named('Night'), named('Night'))));
    fireEvent.click(card('SAP'));
    const form = await dialog();
    await pick(form, 'Status', 'Proposed');
    expect(await written(1)).toEqual({ operation: 'update_binding', interface_binding_id: id(21), status: 'proposed' });
    await form.findByText('Saved');
    await pick(form, 'Flow', 'SAP Prod → Planon Prod');
    expect(field(form, 'Status')).toHaveTextContent('Active');
    fireEvent.click(form.getByText('Addresses, format and network'));
    type(form, 'Target address', '/rooms');
    expect(await written(2)).toEqual({ operation: 'update_binding', interface_binding_id: id(23), target_endpoint: '/rooms' });
    await form.findByText('Saved');
    await pick(form, 'Runs on', 'SAP Prod');
    const runner = { job_runner_instance_id: id(300), job_runner_asset_id: null };
    expect(await written(3)).toEqual({ operation: 'update_bindings', interface_instance_id: id(1),
      bindings: [21, 22, 23].map((n) => ({ interface_binding_id: id(n), ...runner })) });
  });

  it.each([
    ['a deployment of the interface', 'SAP Prod', { job_runner_instance_id: id(300), job_runner_asset_id: null }],
    ['a scheduler', 'Scheduler Prod', { job_runner_instance_id: id(390), job_runner_asset_id: null }],
    ['a server', 'BATCH-02', { job_runner_instance_id: null, job_runner_asset_id: id(502) }],
  ])('sends both kinds of place for every binding when the job moves to %s', async (_, option, runner) => {
    // Each holds a server: it refuses a deployment unless its own place is emptied.
    const usages = [usage(1, 0, 1, server(1, 'BATCH-01')), usage(2, 0, 2, server(1, 'BATCH-01'))];
    const data = reading(usages, [leg(1, 0, 1), leg(2, 0, 2)]);
    const onWrite = vi.fn(async () => 'saved' as const);
    get.mockImplementation(served({}));
    wrap(<TreatmentDialog data={data as never} cell={{ instance: data.instances[0], leg: data.legs[0], usage: usages[0], job: usages } as never}
      onSave={vi.fn()} onWrite={onWrite} onClose={vi.fn()} saving={false} readOnly={false} network={false} refresh={vi.fn()} onOpen={vi.fn()} />);
    const form = await dialog();
    await pick(form, 'Runs on', option);
    await waitFor(() => expect(onWrite).toHaveBeenCalledWith({ operation: 'update_bindings', interface_instance_id: id(1),
      bindings: [21, 22].map((n) => ({ interface_binding_id: id(n), ...runner })) }, []));
  });

  it('removes the selected transfer only, named in the confirmation', async () => {
    const data = reading(three(named('Night'), named('Night'), named('Night')));
    await open(data);
    fireEvent.click(card('Planon'));
    const form = await dialog();
    post.mockResolvedValueOnce({ data: { ...effect, removes: [{ table: 'interface_bindings' }], removed_treatments: [data.treatments[2]] } });
    fireEvent.click(form.getByRole('button', { name: 'Remove' }));
    const confirm = within(await screen.findByRole('dialog', { name: 'Remove' }));
    expect(confirm.getByText('SAP Prod → Planon Prod')).toBeVisible();
    fireEvent.click(confirm.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].command.change).toEqual({ operation: 'delete_binding', interface_binding_id: id(23) });
  });

  it('shows a reader the same window, transfer by transfer', async () => {
    await open(reading(three(named('Night'), {}, {})), false);
    fireEvent.click(card('SAP'));
    const form = await dialog();
    await pick(form, 'Flow', 'SAP Prod → Planon Prod');
    expect(field(form, 'Destination')).toHaveTextContent('Planon Prod');
    expect(form.getByRole('textbox', { name: 'Job name · 2 flows' })).toBeDisabled();
    expect(form.queryByRole('combobox', { name: 'Applies to' })).toBeNull();
    expect(form.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(form.queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});

describe('Direct transfers of a new instance', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    post.mockReset();
  });
  afterEach(cleanup);

  async function add(legs?: ReturnType<typeof leg>[]) {
    await open(reading([], legs));
    fireEvent.click(screen.getByRole('button', { name: 'Add an instance' }));
    return dialog();
  }
  const labels = (form: Awaited<ReturnType<typeof dialog>>) => form.getAllByRole('combobox', { name: /^(Source|Destination)/, hidden: true })
    .map((box) => box.getAttribute('aria-label'));
  const created = async (form: Awaited<ReturnType<typeof dialog>>) => {
    fireEvent.click(form.getByRole('button', { name: 'Add', hidden: true }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    return post.mock.calls[1][1].command;
  };

  it('asks for one source and three destinations, and one job for all', async () => {
    const form = await add();
    expect(labels(form)).toEqual(['Source · SAP', 'Destination · Salesforce', 'Destination · Entra', 'Destination · Planon']);
    type(form, 'Job name', 'Night');
    await pick(form, 'Runs on', 'SAP Prod');
    const { change } = await created(form);
    expect(change.bindings).toEqual([[11, 301], [12, 302], [13, 303]].map(([key, target]) => ({ interface_leg_id: id(key),
      source_instance_id: id(300), target_instance_id: id(target), status: 'active', env_job_name: 'Night', job_runner_instance_id: id(300) })));
  });

  it('offers the environments of the applications, the first one without an instance chosen', async () => {
    const data = reading(three());
    await open({ ...data, deployments: [...data.deployments, { ...deployment(0), id: id(350), environment: 'qa' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Add an instance' }));
    const form = await dialog();
    expect(field(form, 'Environment')).toHaveTextContent('QA');
    fireEvent.mouseDown(field(form, 'Environment'));
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Prod', 'QA']);
  });

  it('creates the deployment an application lacks in the environment, and chooses it', async () => {
    const lacking = reading([], [{ ...leg(1, 0, 1), target: [] }]);
    const without = { ...lacking, deployments: lacking.deployments.filter((d) => d.id !== id(301)) };
    await open(without);
    fireEvent.click(screen.getByRole('button', { name: 'Add an instance' }));
    const form = await dialog();
    expect(field(form, 'Destination')).toHaveTextContent('No compatible deployment');
    expect(form.getByRole('button', { name: 'Add' })).toBeDisabled();
    // SAP has its own there: nothing to create.
    fireEvent.mouseDown(field(form, 'Source'));
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).not.toContain('+ Create the Prod deployment');
    fireEvent.click(screen.getByRole('option', { name: 'SAP Prod' }));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    post.mockRejectedValueOnce(new Error('offline'));
    await pick(form, 'Destination', '+ Create the Prod deployment');
    expect(await form.findByRole('alert')).toBeVisible();
    post.mockResolvedValueOnce({ data: { id: id(301) } });
    get.mockImplementation(served(reading([], [leg(1, 0, 1)])));
    await pick(form, 'Destination', '+ Create the Prod deployment');
    await waitFor(() => expect(field(form, 'Destination')).toHaveTextContent('Salesforce Prod'));
    expect(post).toHaveBeenLastCalledWith(`/applications/${id(401)}/deployments`, { environment: 'prod' });
    expect(form.queryByRole('alert')).toBeNull();
    expect(form.getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it('offers the deployments of the interface, then the other applications and the servers, and searches them', async () => {
    const form = await add([leg(1, 0, 1)]);
    act(() => field(form, 'Runs on').focus());
    fireEvent.mouseDown(field(form, 'Runs on'));
    await screen.findByRole('option', { name: 'BATCH-01' });
    expect(screen.getByRole('listbox')).toHaveTextContent('This interfaceSAP ProdSalesforce ProdApplicationsScheduler ProdServersBATCH-01BATCH-02');
    fireEvent.change(field(form, 'Runs on'), { target: { value: 'BATCH-02' } });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/interfaces/job-runners', expect.objectContaining({ params: { environment: 'prod', q: 'BATCH-02' } })));
    await waitFor(() => expect(screen.getByRole('listbox')).toHaveTextContent(/^ServersBATCH-02$/));
    fireEvent.click(await screen.findByRole('option', { name: 'BATCH-02' }));
    await waitFor(() => expect(field(form, 'Runs on')).toHaveValue('BATCH-02'));
    const { change } = await created(form);
    expect(change.bindings).toEqual([expect.objectContaining({ job_runner_asset_id: id(502) })]);
    expect(change.bindings[0]).not.toHaveProperty('job_runner_instance_id');
  });

  it('names the instance a new one would duplicate', async () => {
    await open(reading([usage(1, 0, 1, named('Night'))], [leg(1, 0, 1)]));
    fireEvent.click(screen.getByRole('button', { name: 'Add an instance' }));
    const form = await dialog();
    post.mockResolvedValue({ data: { ...effect, blockers: [{ code: 'INTERFACE_INSTANCE_DUPLICATE_PATH', params: { instance: 'new', twin: id(1) } }] } });
    fireEvent.click(form.getByRole('button', { name: 'Add', hidden: true }));
    expect(await screen.findByText(/^This instance and Prod would be duplicates/)).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it('tells apart two transfers alike, so that the right one is removed', async () => {
    await open(reading([usage(1, 0, 1, named('Night')), { ...usage(1, 0, 1), id: id(150) }], [leg(1, 0, 1)]));
    fireEvent.click(screen.getByRole('button', { name: /^Direct/ }));
    const form = await dialog();
    fireEvent.mouseDown(field(form, 'Flow'));
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(
      ['SAP Prod → Salesforce Prod · Night · 1', 'SAP Prod → Salesforce Prod · 2']);
    fireEvent.click(screen.getByRole('option', { name: /· 2$/ }));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    fireEvent.click(form.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1].command.change).toEqual({ operation: 'delete_binding', interface_binding_id: id(150) });
  });

  it('adds a destination with all that feeds the ones of its application, and no gesture without a free deployment', async () => {
    const north = { ...deployment(1), id: id(350), name: 'North' };
    const legs = [leg(1, 0, 1), leg(2, 4, 1)].map((l) => ({ ...l, target: [id(301), id(350)] }));
    const data = reading([usage(1, 0, 1), usage(2, 4, 1)], legs);
    await open({ ...data, deployments: [...data.deployments, north] });
    // SAP and HR have one deployment each, both there already.
    expect(screen.queryByRole('button', { name: /^Add a source/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add a destination · Prod' }));
    const form = await dialog();
    expect(field(form, 'Destination')).toHaveTextContent('Salesforce Prod · North');
    expect(form.getByText('SAP Prod, HR Prod')).toBeVisible();
    type(form, 'Job name', 'Night');
    fireEvent.click(form.getByRole('button', { name: 'Add', hidden: true }));
    const common = { target_instance_id: id(350), status: 'active', env_job_name: 'Night' };
    expect(await written()).toEqual({ operation: 'create_bindings', interface_instance_id: id(1), bindings: [
      { interface_leg_id: id(11), source_instance_id: id(300), ...common }, { interface_leg_id: id(12), source_instance_id: id(304), ...common }] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('chooses nothing by itself between two free deployments', async () => {
    const more = ['North', 'South'].map((name, i) => ({ ...deployment(1), id: id(350 + i), name }));
    const data = reading([usage(1, 0, 1)], [{ ...leg(1, 0, 1), target: [id(301), id(350), id(351)] }]);
    await open({ ...data, deployments: [...data.deployments, ...more] });
    fireEvent.click(screen.getByRole('button', { name: 'Add a destination · Prod' }));
    const form = await dialog();
    expect(form.getByRole('button', { name: 'Add' })).toBeDisabled();
    fireEvent.mouseDown(field(form, 'Destination'));
    expect((await screen.findAllByRole('option')).slice(1).map((option) => option.textContent)).toEqual(
      ['Salesforce Prod · North', 'Salesforce Prod · South']);
  });

  it('excludes the transfers of one card, and leaves one to complete without blocking the others', async () => {
    const form = await add();
    await pick(form, 'Destination · Entra', 'Out of scope');
    expect(field(form, 'Source · SAP')).toHaveTextContent('SAP Prod');
    await pick(form, 'Destination · Planon', 'To complete');
    const { change, scope } = await created(form);
    expect(change.bindings.map((b: { interface_leg_id: string }) => b.interface_leg_id)).toEqual([id(11)]);
    expect(scope).toEqual([{ leg_id: id(12), excluded: true }]);
  });

  it('refuses a source that serves no complete transfer, and empties it with its last destination', async () => {
    const form = await add([leg(1, 0, 1), leg(2, 4, 1)]);
    expect(labels(form)).toEqual(['Source · SAP', 'Source · HR', 'Destination · Salesforce']);
    await pick(form, 'Source · SAP', 'To complete');
    // HR still feeds the shared destination.
    expect(field(form, 'Destination · Salesforce')).toHaveTextContent('Salesforce Prod');
    expect(form.getByRole('button', { name: 'Add', hidden: true })).toBeEnabled();
    await pick(form, 'Source · HR', 'To complete');
    expect(field(form, 'Destination · Salesforce')).toHaveTextContent('To complete');
    expect(form.getByRole('button', { name: 'Add', hidden: true })).toBeDisabled();
    await pick(form, 'Destination · Salesforce', 'Salesforce Prod');
    expect(field(form, 'Source · SAP')).toHaveTextContent('SAP Prod');
    expect(field(form, 'Source · HR')).toHaveTextContent('HR Prod');
  });

  it('deploys a destination twice from the same source', async () => {
    const form = await add();
    fireEvent.click(form.getAllByRole('button', { name: 'Add a destination' })[0]);
    expect(labels(form)).toHaveLength(5);
    const twin = form.getAllByRole('combobox', { name: 'Destination · Salesforce' })[1];
    expect(twin).toHaveTextContent('To complete');
    fireEvent.mouseDown(twin);
    fireEvent.click(await screen.findByRole('option', { name: 'Salesforce Prod' }));
    const { change } = await created(form);
    expect(change.bindings.map((b: { target_instance_id: string }) => b.target_instance_id)).toEqual([301, 301, 302, 303].map(id));
  });
});
