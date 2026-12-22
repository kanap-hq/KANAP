import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  job_runner_instance_id: null, job_runner_label: null, ...extra,
});
const named = (job: string, extra: object = {}) => ({ env_job_name: job, effective_job_name: job, ...extra });
const link = (name: string) => ({ connection_reference: 'CON-1', name });
function reading(usages: ReturnType<typeof usage>[], legs = [leg(1, 0, 1), leg(2, 0, 2), leg(3, 0, 3)], networks: Record<string, object[]> = {}) {
  return {
    id: id(99), legs, middleware: [], effective_companies: [], deployments: APPS.map((_, n) => deployment(n)),
    deliveries: legs.map((l) => ({ route: 'direct', output_leg_id: l.id, input_leg_ids: [l.id], step_leg_ids: [] })),
    treatments: usages.map((u) => ({ leg_type: 'direct', shared_config_id: null, source_binding_id: u.id,
      source_instance_id: u.source_deployment.id, target_instance_id: u.target_deployment.id,
      connections: networks[u.id] ?? [], usages: [{ id: u.id, interface_instance_id: id(1), environment: 'prod', status: u.status }] })),
    messages: { items: [], links: [] },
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
async function open(data: object, canManage = true) {
  get.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/instance-editor') ? data : { items: [] } }));
  post.mockResolvedValue({ data: effect });
  wrap(<InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />);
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
    expect(card('Night · Salesforce, Entra, Planon')).toBeVisible();
    // The job runs on the source: its mark is there, and opens its window.
    fireEvent.click(screen.getByRole('button', { name: 'Night · Runs on SAP Prod' }));
    fireEvent.click((await dialog()).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The three statuses and the three networks are summed up on the source.
    expect(card('SAP')).toHaveTextContent('Several statuses');
    expect(screen.getByRole('button', { name: 'Missing connection, CON-1 · Fibre West, CON-1 · Fibre East · SAP' })).toBeVisible();
  });

  it('names in the box a place that no card shows, and marks the destination that runs its job', async () => {
    await open(reading([usage(1, 0, 1, named('Night', { job_runner_label: 'Batch host' }))], [leg(1, 0, 1)]));
    expect(card('Night · Batch host · Salesforce')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Runs on/ })).toBeNull();
    cleanup();
    await open(reading([usage(1, 0, 1, { job_runner_instance_id: id(301) })], [leg(1, 0, 1)]));
    expect(screen.getByRole('button', { name: 'Unnamed job · Runs on Salesforce Prod' })).toBeVisible();
    expect(card('Direct · Salesforce$')).toBeVisible();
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
    expect(card('Night · Salesforce$')).toBeVisible();
    expect(card('Day · Entra, Planon$')).toBeVisible();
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
      expect(field(form, 'Transfer')).toHaveTextContent(transfer);
      fireEvent.click(form.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });

  it('keeps today\'s window for a transfer alone', async () => {
    await open(reading([usage(1, 0, 1, named('Night'))], [leg(1, 0, 1)]));
    fireEvent.click(card('SAP'));
    const form = await dialog();
    expect(form.queryByRole('combobox', { name: 'Transfer' })).toBeNull();
    expect(form.queryByRole('combobox', { name: 'Applies to' })).toBeNull();
    type(form, 'Job name', 'Day');
    expect(await written()).toEqual({ operation: 'update_binding', interface_binding_id: id(21), env_job_name: 'Day', status: 'active' });
    expect(form.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(form.getByRole('button', { name: 'Close' })).toBeEnabled();
  });

  it('gives a first name to every transfer in one confirmed command, with no scope to choose', async () => {
    await open(reading(three()));
    fireEvent.click(card('Entra'));
    const form = await dialog();
    expect(form.queryByRole('combobox', { name: 'Applies to' })).toBeNull();
    // A refusal stays in the window, beside the value.
    post.mockResolvedValueOnce({ data: { ...effect, blockers: [{ code: 'INTERFACE_INSTANCE_DUPLICATE_PATH' }] } });
    type(form, 'Job name · 3 transfers', 'Dusk');
    expect(await form.findByText(/already uses this path/)).toBeVisible();
    expect(form.getByRole('textbox', { name: 'Job name · 3 transfers' })).toHaveValue('Dusk');
    expect(form.queryByRole('combobox', { name: 'Applies to' })).toBeNull();
    post.mockClear();
    post.mockResolvedValueOnce({ data: { ...effect, requires_confirmation: true } });
    type(form, 'Job name · 3 transfers', 'Night');
    const review = within(await screen.findByRole('dialog', { name: 'Review changes' }));
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(review.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].command.change).toEqual({ operation: 'update_bindings', interface_instance_id: id(1),
      bindings: [21, 22, 23].map((n) => ({ interface_binding_id: id(n), env_job_name: 'Night' })) });
  });

  it('isolates one destination with a job of its own, the others keeping theirs', async () => {
    await open(reading(three(named('Night'), named('Night'), {})));
    fireEvent.click(card('Entra'));
    const form = await dialog();
    expect(field(form, 'Applies to')).toHaveTextContent('The 3 transfers');
    await pick(form, 'Applies to', 'This transfer only');
    // With the same job it is still drawn with the others: its own fields alone are written.
    await pick(form, 'Status', 'Proposed');
    expect(await written()).toEqual({ operation: 'update_binding', interface_binding_id: id(22), status: 'proposed' });
    await form.findByText('Saved');
    type(form, 'Job name', 'Day');
    // The third one had no name: it was drawn in the job of the first, and stays there.
    expect(await written(2)).toEqual({ operation: 'update_bindings', interface_instance_id: id(1), bindings: [
      { interface_binding_id: id(22), env_job_name: 'Day' },
      { interface_binding_id: id(23), env_job_name: 'Night' },
    ] });
  });

  it('writes one binding when only that transfer changes, and joins the others again on request', async () => {
    await open(reading(three(named('Night'), named('Night'), named('Night'))));
    fireEvent.click(card('Entra'));
    const form = await dialog();
    await pick(form, 'Applies to', 'This transfer only');
    type(form, 'Job name', 'Day');
    expect(await written()).toEqual({ operation: 'update_binding', interface_binding_id: id(22), env_job_name: 'Day' });
    await form.findByText('Saved');
    await pick(form, 'Applies to', 'The 3 transfers');
    expect(form.getByRole('textbox', { name: 'Job name · 3 transfers' })).toHaveValue('Night');
  });

  it('saves each transfer as it changes, and the job on all of them', async () => {
    await open(reading(three(named('Night'), named('Night'), named('Night'))));
    fireEvent.click(card('SAP'));
    const form = await dialog();
    await pick(form, 'Status', 'Proposed');
    expect(await written(1)).toEqual({ operation: 'update_binding', interface_binding_id: id(21), status: 'proposed' });
    await form.findByText('Saved');
    await pick(form, 'Transfer', 'SAP Prod → Planon Prod');
    expect(field(form, 'Status')).toHaveTextContent('Active');
    fireEvent.click(form.getByText('Addresses, format and network'));
    type(form, 'Target address', '/rooms');
    expect(await written(2)).toEqual({ operation: 'update_binding', interface_binding_id: id(23), target_endpoint: '/rooms' });
    await form.findByText('Saved');
    await pick(form, 'Runs on', 'SAP Prod');
    const runner = { job_runner_instance_id: id(300), job_runner_label: null };
    expect(await written(3)).toEqual({ operation: 'update_bindings', interface_instance_id: id(1),
      bindings: [21, 22, 23].map((n) => ({ interface_binding_id: id(n), ...runner })) });
  });

  it.each([
    ['a deployment', 'SAP Prod', { job_runner_instance_id: id(300), job_runner_label: null }, [21, 22]],
    ['a free label', 'Other…', { job_runner_instance_id: null, job_runner_label: 'Host 2' }, [21, 22]],
  ])('sends both forms of the place for every binding when the job moves to %s', async (_, option, runner, moved) => {
    // One held a free label, the other a deployment: each refuses the other form unless its own is emptied.
    const usages = [usage(1, 0, 1, { job_runner_label: 'Host 1' }), usage(2, 0, 2, { job_runner_instance_id: id(302) })];
    const data = reading(usages, [leg(1, 0, 1), leg(2, 0, 2)]);
    const onWrite = vi.fn(async () => 'saved' as const);
    get.mockResolvedValue({ data: { items: [] } });
    wrap(<TreatmentDialog data={data as never} cell={{ instance: data.instances[0], leg: data.legs[0], usage: usages[0], job: usages } as never}
      onSave={vi.fn()} onWrite={onWrite} onClose={vi.fn()} saving={false} readOnly={false} network={false} refresh={vi.fn()} />);
    const form = await dialog();
    if (option === 'SAP Prod') await pick(form, 'Runs on', option);
    else type(form, 'Execution host', 'Host 2');
    await waitFor(() => expect(onWrite).toHaveBeenCalledWith({ operation: 'update_bindings', interface_instance_id: id(1),
      bindings: moved.map((n) => ({ interface_binding_id: id(n), ...runner })) }, []));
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
    await pick(form, 'Transfer', 'SAP Prod → Planon Prod');
    expect(field(form, 'Destination')).toHaveTextContent('Planon Prod');
    expect(form.getByRole('textbox', { name: 'Job name · 3 transfers' })).toBeDisabled();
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

  it('writes a place typed by name, and asks for it before adding', async () => {
    const form = await add([leg(1, 0, 1)]);
    await pick(form, 'Runs on', 'Other…');
    expect(form.getByRole('button', { name: 'Add', hidden: true })).toBeDisabled();
    type(form, 'Execution host', 'Batch host');
    const { change } = await created(form);
    expect(change.bindings).toEqual([expect.objectContaining({ job_runner_label: 'Batch host' })]);
    expect(change.bindings[0]).not.toHaveProperty('job_runner_instance_id');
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
