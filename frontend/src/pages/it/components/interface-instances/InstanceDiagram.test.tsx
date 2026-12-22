import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../../components/design';
import InterfaceInstancesTab from './InterfaceInstancesTab';
import { deployment, id, instance, LEGS, usage } from './pathTestData';

const get = vi.fn();
const post = vi.fn();
vi.mock('../../../../api/client', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));
vi.mock('../../../../api', () => ({
  default: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args) },
}));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: {
      lifecycleStatus: [
        { code: 'active', label: 'Active' },
        { code: 'proposed', label: 'Proposed' },
      ],
      interfaceFormat: [{ code: 'csv', label: 'CSV' }, { code: 'xml', label: 'XML' }],
      interfaceTriggerType: [{ code: 'scheduled', label: 'Scheduled' }, { code: 'event_based', label: 'Event' }],
      interfacePattern: [{ code: 'file', label: 'File' }, { code: 'api', label: 'API' }],
    },
    labelFor: (_: string, code: string) => (code === 'active' ? 'Active' : 'Proposed'),
  }),
}));

const source = deployment('source', 'prod');
const relay = deployment('middleware', 'prod');
const target = deployment('target', 'prod');
const load = { ...LEGS[2], data_format: 'csv', source: [relay.id], target: [target.id] };
const extract = { ...LEGS[0], data_format: 'csv', source: [source.id], target: [relay.id] };
const data = {
  id: id(99),
  legs: [extract, load],
  deployments: [source, relay, target],
  deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id], step_leg_ids: [] }],
  treatments: [],
  instances: [],
  middleware: [],
  effective_companies: [],
};
const owner = {
  leg_type: 'extract',
  source_binding_id: id(25),
  produced_format: 'csv',
  env_job_name: 'Night job',
  source_instance_id: source.id,
  target_instance_id: relay.id,
  source_endpoint: '/accounts',
  connections: [{ name: 'Fibre West' }],
  usages: [
    {
      id: id(25),
      interface_instance_id: id(2),
      interface_name: 'Directory',
      interface_reference: 'INT-4',
      instance_name: 'West',
      environment: 'prod',
      status: 'active',
    },
  ],
};
const effect = { requires_confirmation: false, fingerprint: 'checked', removes: [], blockers: [] };
const button = (name: string | RegExp) => screen.findByRole('button', { name });
async function open(input: object = data, canManage = true, add = true) {
  get.mockResolvedValue({ data: input });
  post.mockResolvedValue({ data: effect });
  const result = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider><InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} /></KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  if (add) fireEvent.click(await button('Add an instance'));
  return result;
}
async function pick(label: string, option: RegExp, index = 0) {
  fireEvent.mouseDown(screen.getAllByRole('combobox', { name: label })[index]);
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

describe('Instance diagram', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    post.mockReset();
  });
  afterEach(cleanup);

  it('creates one ordinary direct transfer, with no relay, sharing choice or separate lifecycle', async () => {
    const direct = { ...load, leg_type: 'direct', from_role: 'source', source: [source.id] };
    await open({ ...data, legs: [direct], deliveries: [{ route: 'direct', output_leg_id: load.id }] });
    expect(screen.queryByRole('combobox', { name: 'Middleware' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Lifecycle' })).toBeNull();
    await pick('Status', /Proposed/);
    fireEvent.click(await button('Add'));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1].command.change).toMatchObject({
      operation: 'create_instance',
      bindings: [{ source_instance_id: source.id, target_instance_id: target.id, status: 'proposed' }],
    });
  });

  it('excludes a destination at creation without touching its shared input or creating a status', async () => {
    const training = { ...load, id: id(17), flow_label: 'Training' };
    const scope = [{ leg_id: training.id, excluded: true }];
    await open({
      ...data,
      legs: [extract, load, training],
      deliveries: [...data.deliveries, { ...data.deliveries[0], output_leg_id: training.id }],
    });
    await pick('Destination · Training', /Out of scope/);
    post.mockResolvedValueOnce({ data: { ...effect, scope, requires_confirmation: true } });
    fireEvent.click(await button('Continue'));
    const confirm = await screen.findByRole('dialog', { name: 'Review changes' });
    expect(within(confirm).getByText('Training · Out of scope')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('combobox', { name: 'Destination · Training' })).toHaveTextContent('Out of scope');
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1].command.scope).toEqual(scope);
    expect(post.mock.calls[0][1].command.change.bindings.map((row: any) => row.interface_leg_id)).toEqual([extract.id, load.id]);
  });

  it('shows the two missing states to readers and restores just one instance on confirmation', async () => {
    const north = { ...instance(1, 'North', 'prod', [usage(21, 1, 0, ['prod', 'prod'])]), excluded_leg_ids: [load.id] };
    const south = instance(2, 'South', 'prod', [usage(22, 2, 0, ['prod', 'prod'])]);
    const input = { ...data, instances: [north, south] };
    const reader = await open(input, false, false);
    const northBlock = (await button('Prod · North')).closest('section')!;
    expect(within(northBlock).getByText(/Out of scope/)).toBeInTheDocument();
    expect(within((await button('Prod · South')).closest('section')!).getByText(/To complete/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Out of scope/ })).toBeNull();
    reader.unmount();
    await open(input, true, false);
    const scope = [{ leg_id: load.id, excluded: false }];
    post.mockResolvedValueOnce({ data: { ...effect, scope, requires_confirmation: true } });
    fireEvent.click(await button(/Out of scope/));
    const review = await screen.findByRole('dialog', { name: 'Include in this instance' });
    fireEvent.click(within(review).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1]).toMatchObject({
      command: {
        operation: 'edit_instance',
        scope,
        change: { operation: 'update_instance', interface_instance_id: north.id },
      },
      fingerprint: effect.fingerprint,
    });
  });

  it('keeps the draft on Back, shows compatible results once and submits one mixed creation with its preview fingerprint', async () => {
    await open({ ...data, treatments: [owner, { ...owner, produced_format: 'json', env_job_name: 'Incompatible' }] });
    post.mockResolvedValueOnce({ data: { ...effect, requires_confirmation: true, reuses: [{ after: owner }] } });
    await pick('Status', /Proposed/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'North' } });
    fireEvent.click(await button('Continue'));
    const dialog = await screen.findByRole('dialog', { name: 'Reuse existing processing?' });
    expect(within(dialog).getByText(/Fibre West/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Incompatible/)).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled();
    fireEvent.click(await button('Back'));
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('North');
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(await button('Continue'));
    fireEvent.click(await screen.findByText(/Night job/));
    fireEvent.click(await button('Add'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1]).toMatchObject({
      fingerprint: 'checked',
      command: {
        operation: 'edit_instance',
        change: {
          operation: 'create_instance',
          name: 'North',
          bindings: [
            { source_binding_id: owner.source_binding_id, status: 'proposed' },
            { source_instance_id: relay.id, target_instance_id: target.id, status: 'proposed' },
          ],
        },
      },
    });
  });

  it('keeps a single relay and extraction for four separate destination deployments in one write', async () => {
    const targets = ['North', 'East', 'South', 'West'].map((name, i) => ({
      ...target,
      alone: false,
      id: id(500 + i),
      name,
    }));
    await open({
      ...data,
      legs: [extract, { ...load, target: targets.map((d) => d.id) }],
      deployments: [source, relay, ...targets],
    });
    for (const [i, d] of targets.entries()) {
      if (i) fireEvent.click(await button('Add a destination'));
      await pick('Destination', new RegExp(d.name), i);
    }
    expect(screen.getAllByRole('combobox', { name: 'Middleware' })).toHaveLength(1);
    fireEvent.click(await button('Continue'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].command.change.bindings.map((b: any) => b.target_instance_id)).toEqual([
      relay.id,
      ...targets.map((d) => d.id),
    ]);
  });

  it('names each source when several feed one destination, and leaves a single side plain', async () => {
    const hours = { ...extract, id: id(77), flow_label: 'Hours', order_index: 1 };
    await open({
      ...data,
      legs: [extract, hours, load],
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id, hours.id], step_leg_ids: [] }],
    });
    expect(await screen.findByRole('combobox', { name: 'Source · Hours' })).toBeVisible();
    expect(screen.getAllByRole('combobox', { name: /^Source · / })).toHaveLength(2);
    expect(screen.getByRole('combobox', { name: 'Destination' })).toBeVisible();
  });

  it('puts a doubled destination under the row it doubles', async () => {
    const training = { ...load, id: id(17), flow_label: 'Training' };
    await open({
      ...data,
      legs: [extract, load, training],
      deliveries: [...data.deliveries, { ...data.deliveries[0], output_leg_id: training.id }],
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add a destination' }))[0]);
    const rows = screen.getAllByRole('combobox', { name: /^Destination/ });
    expect(rows).toHaveLength(3);
    expect(rows.indexOf(screen.getByRole('combobox', { name: 'Destination · Training' }))).toBe(2);
  });

  it('lists the inputs of a relay in the order of the drawing', async () => {
    const branch = { output_leg_id: load.id, output_binding_id: id(22), step_binding_ids: [] };
    const hours = { ...extract, id: id(77), flow_label: 'Hours', order_index: 1 };
    const row = { ...instance(1, null, 'qa', [usage(21, 1, 0, ['qa','qa']), usage(22, 1, 2, ['qa','qa'])]),
      provisional: true, effective_companies: [],
      // The server lists the inputs of a delivery by identifier.
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [hours.id, extract.id], step_leg_ids: [] }],
      branches: [{ ...branch, input_leg_id: extract.id, input_binding_id: id(21), continuity: 'continuous' },
        { ...branch, input_leg_id: hours.id, input_binding_id: null, continuity: 'incomplete' }] };
    await open({ ...data, legs: [extract, hours, load], instances: [row] }, true, false);
    fireEvent.click(await button(/^Via EAI/));
    const dialog = within(await screen.findByRole('dialog', { name: /EAI QA/ }));
    const first = dialog.getByText('DPI QA'), second = dialog.getByText('Hours');
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows a shared job in each instance with a shortcut to the exact usage and respects network access', async () => {
    const rows = [1, 2, 3].map((n) =>
      instance(n, 'Site ' + n, 'prod', [usage(n + 20, n, 0, ['prod', 'prod'], { shared_config_id: n < 3 ? id(81) : null })]),
    );
    await open(
      { ...data, instances: rows, treatments: [{ ...owner, shared_config_id: id(81), connections: null }] },
      false,
      false,
    );
    expect(await screen.findAllByText('DPI')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Add an instance' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Missing connection/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^DPI/ })[0]);
    expect(await screen.findByRole('dialog', { name: /Extract.*Prod · Site 1/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(id(81));
  });

  it.each([[1, false], [2, true]])('offers to part from a shared job used %i time(s): %s', async (count, offered) => {
    const row = instance(1, 'Site 1', 'prod', [usage(21, 1, 0, ['prod', 'prod'], { shared_config_id: id(81) })]);
    const usages = [{ ...owner.usages[0], id: id(21), interface_instance_id: row.id }, ...owner.usages].slice(0, count);
    await open({ ...data, instances: [row], treatments: [{ ...owner, source_binding_id: null, shared_config_id: id(81), usages }] }, true, false);
    fireEvent.click(await button(/^DPI/));
    const dialog = within(await screen.findByRole('dialog', { name: /Extract/ }));
    expect(!!dialog.queryByRole('button', { name: 'Make independent' })).toBe(offered);
    expect(!!dialog.queryByText(/apply to this use/)).toBe(offered);
  });

  it('marks the middleware when it runs a job, and opens the job or the relay', async () => {
    const path = (extra: object, more: object = {}) => ({ ...instance(1, null, 'prod',
      [usage(21, 1, 0, ['prod', 'prod'], extra), usage(22, 1, 2, ['prod', 'prod'], more)]),
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id], step_leg_ids: [] }],
      branches: [{ output_leg_id: load.id, output_binding_id: id(22), input_leg_id: extract.id, input_binding_id: id(21),
        step_binding_ids: [], continuity: 'continuous' }] });
    const onRelay = { job_runner_instance_id: relay.id, effective_job_name: 'Pull accounts' };
    const view = await open({ ...data, instances: [path(onRelay)] }, true, false);
    fireEvent.click(await button('Pull accounts · Runs on EAI Prod'));
    expect(await screen.findByRole('dialog', { name: /^Extract/ })).toBeInTheDocument();
    view.unmount();
    const both = await open({ ...data, instances: [path(onRelay, { job_runner_instance_id: relay.id })] }, true, false);
    fireEvent.click(await button('Pull accounts · Runs on EAI Prod, Unnamed job · Runs on EAI Prod'));
    expect(await screen.findByRole('dialog', { name: /EAI Prod/ })).toBeInTheDocument();
    both.unmount();
    await open({ ...data, instances: [path({ job_runner_instance_id: source.id }, { job_runner_asset_id: id(500), effective_job_name: 'Push' })] }, true, false);
    expect(await button('Unnamed job · Runs on DPI Prod')).toBeVisible();
    // A job run on none of the cards is marked on the box.
    expect(await button(/^Push · Runs on/)).toBeVisible();
  });

  it('adds a technical job before an output from its relay, once it has a trigger and a name', async () => {
    const row = { ...instance(1, null, 'prod', [usage(21, 1, 0, ['prod', 'prod']), usage(22, 1, 2, ['prod', 'prod'])]),
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id], step_leg_ids: [] }], branches: [] };
    await open({ ...data, instances: [row] }, true, false);
    fireEvent.click(await button(/^Via EAI/));
    const flow = { legs: [extract, { ...load, target_name: 'Lab', from_relay_id: relay.application_id }], middleware: [], contributions: [], deliveries: [] };
    get.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/flow') ? flow : { ...data, instances: [row] } }));
    fireEvent.click(await button('Add a technical job'));
    const form = within(await screen.findByRole('dialog', { name: 'Add a technical job' }));
    fireEvent.change(form.getByLabelText('Suggested job name'), { target: { value: 'Compute badge' } });
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
    await pick('Trigger type', /^Event$/);
    fireEvent.click(await button('Save'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1]).toEqual(['/interfaces/changes/apply', { fingerprint: 'checked', command: expect.objectContaining({
      operation: 'edit_flow', leg_type: 'transform', output_id: load.id, from_relay_id: relay.application_id, to_relay_id: relay.application_id,
      trigger_type: 'event_based', job_name: 'Compute badge' }) }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('asks for the jobs of a new instance along the flow, whatever the order its legs were added in', async () => {
    await open({ ...data, legs: [load, extract] });
    const form = within(await screen.findByRole('dialog', { name: 'Add an instance' }));
    fireEvent.click(form.getByText('Jobs'));
    expect(form.getAllByLabelText('Job name')).toHaveLength(2);
    const [first, second] = [/Extract/, /Load/].map((name) => within(form.getByText('Jobs').parentElement!).getByText(name));
    expect(first.compareDocumentPosition(second)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('distinguishes an unconfigured input from a broken middleware and opens a relay overview', async () => {
    const branch = { output_leg_id: load.id, output_binding_id: id(22), step_binding_ids: [] };
    const missing = { ...extract, id: id(77), flow_label: 'Hours' };
    const row = { ...instance(1, null, 'qa', [usage(21, 1, 0, ['qa','qa']), usage(22, 1, 2, ['qa','qa'])]),
      provisional: true, effective_companies: [],
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id, missing.id], step_leg_ids: [] }],
      branches: [{ ...branch, input_leg_id: extract.id, input_binding_id: id(21), continuity: 'continuous' },
        { ...branch, input_leg_id: missing.id, input_binding_id: null, continuity: 'incomplete' }] };
    await open({ ...data, legs: [extract, missing, load], instances: [row] }, true, false);
    const relay = await button(/^Via EAI/);
    expect(relay).not.toHaveTextContent('To clarify');
    expect(screen.queryByText('Companies to confirm')).toBeNull();
    expect(await button(/Hours.*To complete/)).toBeVisible();
    fireEvent.click(relay);
    const dialog = within(await screen.findByRole('dialog', { name: /EAI QA/ }));
    expect(dialog.getByText('DPI QA')).toBeVisible();
    expect(dialog.getByText('Lab QA')).toBeVisible();
    fireEvent.click(dialog.getByText('Hours'));
    expect(await button('Exclude from this instance')).toBeVisible();
  });

  it('remembers explicit expansion and saves technical settings only on the current binding', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k), setItem: (k: string, v: string) => storage.set(k, v) });
    try {
      const row = instance(1, null, 'prod', [usage(21, 1, 0, ['prod', 'prod'], { trigger_type: 'scheduled', integration_pattern: 'file', result_name: 'Active accounts' })]);
      await open({ ...data, instances: [row] }, true, false);
      fireEvent.click(await button(/^DPI/));
      const details = () => screen.getByText('Addresses, format and network').closest('details')!;
      expect(details().open).toBe(false);
      fireEvent.click(details().querySelector('summary')!);
      await waitFor(() => expect([...storage.values()]).toContain('open'));
      fireEvent.click(await button('Close'));
      fireEvent.click(await button(/^DPI/));
      expect(details().open).toBe(true);
      expect(screen.getByText('Active accounts')).toBeVisible();
      expect(screen.queryByLabelText('Result')).toBeNull();
      const change = { operation: 'update_binding', interface_binding_id: id(21) };
      for (const [i, [label, option, value]] of ([
        ['Trigger type', /^Event$/, { trigger_type: 'event_based' }],
        ['Pattern', /API/, { integration_pattern: 'api' }],
        ['Output format', /XML/, { produced_format: 'xml' }],
      ] as const).entries()) {
        await pick(label, option);
        await waitFor(() => expect(post).toHaveBeenCalledTimes(2 * i + 2));
        expect(post.mock.calls[2 * i + 1][1].command.change).toMatchObject({ ...change, ...value });
        await screen.findByText('Saved');
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it('reviews a shared address across instances without treating its scope as exclusions', async () => {
    const row = instance(1, 'Site', 'prod', [usage(21, 1, 0, ['prod', 'prod'], { shared_config_id: id(81), source_endpoint: '/accounts' })]);
    const shared = { ...owner, shared_config_id: id(81) };
    await open({ ...data, instances: [row], treatments: [shared] }, true, false);
    fireEvent.click(await button(/^DPI/));
    fireEvent.click(screen.getByText('Addresses, format and network'));
    const address = screen.getByDisplayValue('/accounts');
    fireEvent.change(address, { target: { value: '/new' } });
    post.mockResolvedValueOnce({ data: {
      ...effect, requires_confirmation: true, treatments: [shared], gaps: [],
      scope: { interface_ids: [id(99), id(4)], interface_instances: [], environments: ['prod'] },
      differences: [{ field: 'source_endpoint', before: '/accounts', after: '/new' }, { field: 'job_runner', before: id(500), after: id(390) }],
      runners: { [id(500)]: { kind: 'server', name: 'BATCH-01' }, [id(390)]: { kind: 'deployment', application_name: 'Scheduler', environment: 'prod' } },
    } });
    fireEvent.blur(address);
    const review = await screen.findByRole('dialog', { name: 'Review changes' });
    expect(within(review).getByText(/INT-4/)).toBeInTheDocument();
    expect(within(review).getByText(/\/accounts → \/new/)).toBeInTheDocument();
    expect(within(review).getByText('Runs on · BATCH-01 → Scheduler Prod')).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('requires a new confirmation after a concurrent change and preserves the local status command', async () => {
    const row = instance(1, 'Site', 'prod', [usage(21, 1, 0, ['prod', 'prod'], { shared_config_id: id(81) })]);
    const shared = { ...owner, shared_config_id: id(81) };
    await open({ ...data, instances: [row], treatments: [shared] }, true, false);
    fireEvent.click(await button(/^DPI/));
    const fresh = { ...effect, fingerprint: 'fresh', treatments: [shared] };
    post.mockResolvedValueOnce({ data: effect }).mockRejectedValueOnce({ response: { status: 409, data: { preview: fresh } } });
    await pick('Status', /Proposed/);
    const review = await screen.findByRole('dialog', { name: 'Review changes' });
    expect(within(review).getByText(/INT-4/)).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(2);
    fireEvent.click(within(review).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2][1]).toEqual({
      command: {
        operation: 'edit_instance',
        sources: [],
        change: { operation: 'update_binding', interface_binding_id: id(21), status: 'proposed' },
      },
      fingerprint: 'fresh',
    });
  });
});
