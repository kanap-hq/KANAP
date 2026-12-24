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

  it('marks the middleware when it runs a job, and opens its window with each of them', async () => {
    const path = (extra: object, more: object = {}) => ({ ...instance(1, null, 'prod',
      [usage(21, 1, 0, ['prod', 'prod'], extra), usage(22, 1, 2, ['prod', 'prod'], more)]),
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id], step_leg_ids: [] }],
      branches: [{ output_leg_id: load.id, output_binding_id: id(22), input_leg_id: extract.id, input_binding_id: id(21),
        step_binding_ids: [], continuity: 'continuous' }] });
    const onRelay = { job_runner_instance_id: relay.id, effective_job_name: 'Pull accounts' };
    const view = await open({ ...data, instances: [path(onRelay)] }, true, false);
    fireEvent.click(await button('Pull accounts · Runs on EAI Prod'));
    const only = within(await screen.findByRole('dialog', { name: /^EAI Prod/ }));
    // The job of the source, and nothing else to fill.
    expect(only.getAllByRole('textbox')).toHaveLength(1);
    expect(only.getByRole('textbox', { name: 'Job name · DPI' })).toHaveAttribute('placeholder', 'Pull accounts');
    view.unmount();
    const both = await open({ ...data, instances: [path(onRelay, { job_runner_instance_id: relay.id })] }, true, false);
    fireEvent.click(await button('Pull accounts · Runs on EAI Prod, Unnamed job · Runs on EAI Prod'));
    const jobs = within(await screen.findByRole('dialog', { name: /^EAI Prod/ }));
    expect(jobs.getByRole('textbox', { name: '1. Job name · DPI' })).toBeVisible();
    expect(jobs.getByRole('textbox', { name: '2. Job name · Lab' })).toBeVisible();
    fireEvent.click(jobs.getAllByRole('button', { name: /^Addresses, format and network/ })[0]);
    expect(await screen.findByRole('dialog', { name: /^Extract/ })).toBeInTheDocument();
    both.unmount();
    await open({ ...data, instances: [path({ job_runner_instance_id: source.id }, { job_runner_asset_id: id(500), effective_job_name: 'Push' })] }, true, false);
    expect(await button('Unnamed job · Runs on DPI Prod')).toBeVisible();
    // A job run on none of the cards is marked on the box.
    expect(await button(/^Push · Runs on/)).toBeVisible();
  });

  describe('the box of a middleware', () => {
    const training = { ...load, id: id(17), flow_label: 'Training' };
    const STEP = { ...LEGS[1], source: [relay.id], target: [relay.id], source_name: 'EAI', target_name: 'EAI' };
    const NEXT = { ...STEP, id: id(18), order_index: 3 };
    const [IN, OUT, TWIN] = [21, 22, 23].map(id);
    const step = (n: number, name: string | null, leg = STEP) => ({
      ...usage(n, 1, 1, ['prod', 'prod'], { env_job_name: name, effective_job_name: name }), interface_leg_id: leg.id,
    });
    /** One source, two destinations through one middleware, and the jobs on the way of each. */
    const world = (jobs: ReturnType<typeof step>[], onOut = jobs, onTwin = jobs, legs = [STEP]) => {
      const steps = legs.map((l) => l.id);
      const deliveries = [load, training].map((l) => ({ output_leg_id: l.id, input_leg_ids: [extract.id], step_leg_ids: steps }));
      const branch = (output: string, leg: object & { id: string }, run: typeof jobs) => ({ output_leg_id: leg.id, output_binding_id: output,
        input_leg_id: extract.id, input_binding_id: IN, step_binding_ids: run.map((u) => u.id), continuity: 'continuous' });
      const row = { ...instance(1, null, 'prod', [usage(21, 1, 0, ['prod', 'prod']), ...jobs, usage(22, 1, 2, ['prod', 'prod']),
        { ...usage(23, 1, 2, ['prod', 'prod']), interface_leg_id: training.id }]), deliveries,
      branches: [branch(OUT, load, onOut), branch(TWIN, training, onTwin)] };
      return { ...data, legs: [extract, ...legs, load, training], deliveries, instances: [row] };
    };
    const box = () => button(/^Via EAI/);
    const field = (name = 'Job name · 2 flows') => screen.findByRole('textbox', { name });
    const type = async (value: string, name?: string) => {
      const input = await field(name);
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    };
    const applied = () => post.mock.calls.filter(([url]) => url === '/interfaces/changes/apply').map(([, body]) => body.command);
    const both = [OUT, TWIN].map((output) => ({ output_binding_id: output, upstream_binding_id: 'new:0' }));

    it('is one for its destinations, and asks for nothing while it runs no job', async () => {
      await open(world([]), true, false);
      expect(await screen.findAllByRole('button', { name: /^Via EAI/ })).toHaveLength(1);
      expect(screen.queryByText(/To complete/)).toBeNull();
      fireEvent.click(await box());
      expect(await field()).toHaveValue('');
      expect(screen.getByRole('combobox', { name: 'Runs on' })).toBeVisible();
      // What a job unlocks is in its place from the start: nothing moves as the pointer leaves the name.
      const add = screen.getByRole('button', { name: 'Add a job' });
      expect(add).toBeDisabled();
      expect(screen.getByRole('combobox', { name: 'Applies to' })).toHaveAttribute('aria-disabled', 'true');
      fireEvent.change(await field(), { target: { value: 'Compute' } });
      expect(add).toBeEnabled();
    });

    it.each([['a destination', /^Lab Prod/, /^Load/], ['a source', /^DPI Prod/, /^Extract/]])('keeps the place of one more job in the window of %s without any', async (_, card, title) => {
      await open(world([]), true, false);
      fireEvent.click(await button(card));
      const window = within(await screen.findByRole('dialog', { name: title }));
      const add = window.getByRole('button', { name: 'Add a job' });
      expect(add).toBeDisabled();
      fireEvent.change(window.getByRole('textbox', { name: 'Job name' }), { target: { value: 'Local' } });
      expect(add).toBeEnabled();
      expect(window.queryByRole('button', { name: /^Remove · / })).toBeNull();
    });

    it('gives every destination the job named there, in the place the flow has for it', async () => {
      await open(world([]), true, false);
      fireEvent.click(await box());
      get.mockResolvedValue({ data: world([step(31, 'Compute')]) });
      await type('Compute');
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toEqual({ operation: 'edit_instance', sources: both, change: {
        operation: 'create_binding', interface_instance_id: id(1), interface_leg_id: STEP.id, source_instance_id: relay.id, target_instance_id: relay.id,
        status: 'active', env_job_name: 'Compute', job_runner_instance_id: null, job_runner_asset_id: null } });
      // The window stays, and now changes that job.
      await button('Add a job');
      await type('Compute badges');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1].change).toEqual({ operation: 'update_binding', interface_binding_id: id(31), env_job_name: 'Compute badges' });
    });

    it('chains one more job, with a new place in the flow for the destinations of the middleware', async () => {
      const first = step(31, 'Read');
      await open(world([first]), true, false);
      fireEvent.click(await box());
      fireEvent.click(await button('Add a job'));
      post.mockImplementation((_: string, { command }: any) => Promise.resolve({ data: { ...effect, ...(command.operation === 'edit_flow' && { leg_id: NEXT.id }) } }));
      get.mockResolvedValue({ data: world([first, step(32, 'Write', NEXT)], undefined, undefined, [STEP, NEXT]) });
      await type('Write', '2. Job name · 2 flows');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[0]).toMatchObject({ operation: 'edit_flow', leg_id: null, leg_type: 'transform', output_ids: [load.id, training.id],
        from_relay_id: relay.application_id, to_relay_id: relay.application_id });
      expect(applied()[1]).toMatchObject({ sources: both, change: { operation: 'create_binding', interface_leg_id: NEXT.id, env_job_name: 'Write' } });
      expect(await field('1. Job name · 2 flows')).toHaveValue('Read');
      fireEvent.click(await button('Close'));
      expect(await button('Read, Write')).toBeVisible();
    });

    it('takes one destination apart to give it another job, drawn in a box of its own', async () => {
      const shared = step(31, 'Compute');
      await open(world([shared]), true, false);
      fireEvent.click(await box());
      await pick('Destination', /Training/);
      await pick('Applies to', /This flow only/);
      const own = step(32, 'Compute training');
      get.mockResolvedValue({ data: world([shared, own], [shared], [own]) });
      await type('Compute training', 'Job name');
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toMatchObject({ sources: [{ output_binding_id: TWIN, upstream_binding_id: 'new:0' }],
        change: { operation: 'create_binding', interface_leg_id: STEP.id, env_job_name: 'Compute training' } });
      await button('Remove · Compute training');
      // Back with the others: its own job goes, and it runs theirs.
      get.mockResolvedValue({ data: world([shared]) });
      await pick('Applies to', /The 2 flows/);
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Remove' })).getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1]).toEqual({ operation: 'edit_instance', change: { operation: 'delete_binding', interface_binding_id: own.id },
        sources: [{ output_binding_id: TWIN, upstream_binding_id: shared.id }] });
      expect(await field()).toHaveValue('Compute');
    });

    it('gives a destination the job of the others when it takes its name', async () => {
      const [shared, own] = [step(31, 'Compute'), step(32, 'Send')];
      await open(world([shared, own], [shared], [own]), true, false);
      fireEvent.click(await button('Send'));
      get.mockResolvedValue({ data: world([shared]) });
      await type('Compute', 'Job name');
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Remove' })).getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toEqual({ operation: 'edit_instance', change: { operation: 'delete_binding', interface_binding_id: own.id },
        sources: [{ output_binding_id: TWIN, upstream_binding_id: shared.id }] });
      // The window now says whom the job serves.
      expect(await field()).toHaveValue('Compute');
    });

    it('is drawn twice for two jobs, and once for steps of the same name held apart in the flow', async () => {
      const [a, b] = [step(31, 'Compute'), step(32, 'Send', NEXT)];
      const view = await open(world([a, b], [a], [b], [STEP, NEXT]), true, false);
      expect(await screen.findAllByRole('button', { name: /^Via EAI/ })).toHaveLength(2);
      view.unmount();
      const same = step(32, 'Compute', NEXT);
      await open(world([a, same], [a], [same], [STEP, NEXT]), true, false);
      expect(await screen.findAllByRole('button', { name: /^Via EAI/ })).toHaveLength(1);
      fireEvent.click(await button('Compute'));
      await type('Compute all');
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0].change).toEqual({ operation: 'update_bindings', interface_instance_id: id(1),
        bindings: [a, same].map((u) => ({ interface_binding_id: u.id, env_job_name: 'Compute all' })) });
    });

    it('offers every deployment it exchanges with to run a job, and marks the one that does', async () => {
      const offered = async () => {
        fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Runs on' }));
        return screen.findByRole('listbox');
      };
      const job = step(31, 'Compute');
      await open(world([job]), true, false);
      fireEvent.click(await box());
      expect(await offered()).toHaveTextContent(/^This interfaceEAI ProdDPI ProdLab Prod/);
      const onSource = { ...job, job_runner_instance_id: source.id };
      get.mockResolvedValue({ data: world([onSource]) });
      fireEvent.click(screen.getByRole('option', { name: 'DPI Prod' }));
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0].change).toEqual({ operation: 'update_binding', interface_binding_id: job.id, job_runner_instance_id: source.id, job_runner_asset_id: null });
      cleanup();
      // On the card of the source, once, as a direct job; the window of the source holds it.
      await open(world([onSource]), true, false);
      fireEvent.click(await button('Compute · Runs on DPI Prod'));
      const window = within(await screen.findByRole('dialog', { name: /^Extract/ }));
      expect(window.getAllByRole('textbox', { name: /Job/ })).toHaveLength(1);
      expect(window.getByRole('textbox', { name: 'Job name · 2 flows' })).toHaveValue('Compute');
      expect(await offered()).toHaveTextContent(/^This interfaceEAI ProdDPI ProdLab Prod/);
      fireEvent.click(screen.getByRole('option', { name: 'DPI Prod' }));
      // The source takes a job of its own beside it.
      fireEvent.click(await button('Add a job'));
      expect(window.getByRole('textbox', { name: '1. Job name' })).toHaveValue('');
      expect(window.getByRole('textbox', { name: '2. Job name · 2 flows' })).toHaveValue('Compute');
      await type('Compute badges', '2. Job name · 2 flows');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1].change ?? applied()[1]).toEqual({ operation: 'update_binding', interface_binding_id: job.id, env_job_name: 'Compute badges' });
      // The whole window of the job offers the same places.
      fireEvent.click(await button('Addresses, format and network · Compute'));
      await screen.findByRole('dialog', { name: /^Transform/ });
      expect(await offered()).toHaveTextContent(/^This interfaceEAI ProdDPI ProdLab Prod/);
      cleanup();
      // The source runs a job of its own too: one mark for both, and one window.
      const read = world([onSource]);
      Object.assign(read.instances[0].usages[0], { job_runner_instance_id: source.id, effective_job_name: 'Extract badges' });
      await open(read, true, false);
      fireEvent.click(await button('Extract badges · Runs on DPI Prod, Compute · Runs on DPI Prod'));
      const twoJobs = within(await screen.findByRole('dialog', { name: /^Extract/ }));
      expect(twoJobs.getByRole('textbox', { name: '1. Job name' })).toHaveAttribute('placeholder', 'Extract badges');
      expect(twoJobs.getByRole('textbox', { name: '2. Job name · 2 flows' })).toHaveValue('Compute');
    });

    it('adds one more job from the window of a destination that has its own, kept under the cursor once written', async () => {
      const read = world([]);
      const held = [read.instances[0].usages.find((u) => u.id === OUT)!, read.instances[0].usages.find((u) => u.id === IN)!];
      for (const u of held) Object.assign(u, { env_job_name: 'Local', effective_job_name: 'Local' });
      await open(read, true, false);
      fireEvent.click(await button(/^Lab Prod/));
      const window = within(await screen.findByRole('dialog', { name: /^Load/ }));
      expect(window.getByRole('textbox', { name: 'Job name' })).toHaveValue('Local');
      fireEvent.click(window.getByRole('button', { name: 'Add a job' }));
      // It runs before the one that loads, on this destination.
      expect(window.getByRole('textbox', { name: '2. Job name' })).toHaveValue('Local');
      // The button waits in its place, and the new row has the cursor.
      expect(window.getByRole('button', { name: 'Add a job' })).toBeDisabled();
      expect(window.getByRole('textbox', { name: '1. Job name' })).toHaveFocus();
      expect(window.getAllByRole('combobox', { name: 'Runs on' }).map((box) => (box as HTMLInputElement).value)).toEqual(['Lab Prod', '']);
      const input = window.getByRole('textbox', { name: '1. Job name' });
      const job = { ...step(31, 'Check'), job_runner_instance_id: target.id };
      const after = world([job], [job], []);
      for (const u of after.instances[0].usages) if (u.id === OUT) Object.assign(u, { env_job_name: 'Local', effective_job_name: 'Local' });
      Object.assign(after.instances[0], { auto_name: 'Check' });
      const heading = window.getByRole('heading', { level: 2 }).textContent;
      get.mockResolvedValue({ data: after });
      await type('Check', '1. Job name');
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toMatchObject({ sources: [{ output_binding_id: OUT, upstream_binding_id: 'new:0' }],
        change: { operation: 'create_binding', interface_leg_id: STEP.id, env_job_name: 'Check', source_instance_id: relay.id,
          target_instance_id: relay.id, job_runner_instance_id: target.id, job_runner_asset_id: null } });
      expect(await window.findByRole('button', { name: 'Remove · Check' })).toBeVisible();
      expect(window.getByRole('textbox', { name: '1. Job name' })).toBe(input);
      // The instance now named after its job, the window keeps its heading.
      expect(window.getByRole('heading', { level: 2 }).textContent).toBe(heading);
      expect(window.getByRole('button', { name: 'Add a job' })).toBeEnabled();
      expect(applied()).toHaveLength(1);
      // The name of its own job cleared: the row waits for the next one while it is typed.
      const own = window.getByRole('textbox', { name: '2. Job name' });
      fireEvent.change(own, { target: { value: '' } });
      expect(window.getByRole('textbox', { name: '2. Job name' })).toBe(own);
      cleanup();
      // From a source, for all that it feeds.
      await open(read, true, false);
      fireEvent.click(await button(/^DPI Prod/));
      const from = within(await screen.findByRole('dialog', { name: /^Extract/ }));
      fireEvent.click(from.getByRole('button', { name: 'Add a job' }));
      expect(from.getByRole('textbox', { name: '1. Job name' })).toHaveValue('Local');
      expect(from.getByRole('textbox', { name: '2. Job name · 2 flows' })).toHaveValue('');
      await type('Sort', '2. Job name · 2 flows');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1]).toMatchObject({ sources: both, change: { env_job_name: 'Sort', job_runner_instance_id: source.id } });
    });

    it('names the companies served, or the whole group when none is missing', async () => {
      const north = { id: id(91), name: 'North' };
      const south = { id: id(92), name: 'South' };
      for (const [companies, group, shown] of [[[north, south], [north, south], 'Whole group'], [[north], [north, south], 'North'],
        [[north, south], [], 'North, South']] as const) {
        const read = world([]);
        Object.assign(read.instances[0], { name: 'Main', effective_companies: companies, coverage: [{ output_binding_id: OUT, provisional: false, companies }] });
        await open({ ...read, group_company_ids: group.map((company) => company.id) }, true, false);
        expect(await screen.findByText(shown)).toBeVisible();
        fireEvent.click(await button(/^Lab Prod/));
        expect(await screen.findByText('Companies served · ' + shown)).toBeVisible();
        cleanup();
      }
    });

    it('marks two jobs apart, one on the middleware and one on a destination', async () => {
      const run = (job: ReturnType<typeof step>, place: { id: string }) => ({ ...job, job_runner_instance_id: place.id });
      await open(world([run(step(31, 'Read'), relay), run(step(32, 'Write', NEXT), target)], undefined, undefined, [STEP, NEXT]), true, false);
      expect(await button('Read · Runs on EAI Prod')).toBeVisible();
      // The deployment is drawn once for each of its two flows: the job shows wherever its window holds it.
      const marks = screen.getAllByRole('button', { name: 'Write · Runs on Lab Prod' });
      expect(marks).toHaveLength(2);
      fireEvent.click(marks[1]);
      const window = within(await screen.findByRole('dialog', { name: /^Load/ }));
      expect(window.getByRole('textbox', { name: 'Job name · 2 flows' })).toHaveValue('Write');
      expect(window.queryByDisplayValue('Read')).toBeNull();
    });

    it('offers them for the job of a new instance too', async () => {
      await open({ ...world([], [], [], [{ ...STEP, flow_label: 'Compute' }] as never), instances: [] });
      const form = within(await screen.findByRole('dialog', { name: 'Add an instance' }));
      fireEvent.click(form.getByText('Jobs'));
      fireEvent.mouseDown(form.getAllByRole('combobox', { name: 'Runs on' })[1]);
      expect(await screen.findByRole('listbox')).toHaveTextContent(/^This interfaceEAI ProdDPI ProdLab Prod/);
    });

    it('removes a job after a confirmation, and opens the whole window of one', async () => {
      await open(world([step(31, 'Compute')]), true, false);
      fireEvent.click(await box());
      fireEvent.click(await button('Remove · Compute'));
      get.mockResolvedValue({ data: world([]) });
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Remove' })).getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toMatchObject({ sources: [], change: { operation: 'delete_binding', interface_binding_id: id(31) } });
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'Job name · 2 flows' })).toHaveValue(''));
      cleanup();
      await open(world([step(31, 'Compute')]), false, false);
      fireEvent.click(await box());
      expect(await field()).toBeDisabled();
      expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
      fireEvent.click(await button('Addresses, format and network · Compute'));
      expect(await screen.findByRole('dialog', { name: /^Transform/ })).toBeInTheDocument();
    });
  });

  it('feeds a destination with every deployment of a source, until it names some', async () => {
    const north = usage(21, 1, 0, ['prod', 'prod']);
    const annex = { ...north, id: id(24), source_deployment: { ...north.source_deployment, id: id(601), name: 'Annex' as never, alone: false } };
    const reads = (...ids: string[]) => ({ ...instance(1, null, 'prod', [north, annex, usage(22, 1, 2, ['prod', 'prod'])]),
      deliveries: data.deliveries, branches: ids.map((input) => ({ output_leg_id: load.id, output_binding_id: id(22), input_leg_id: extract.id,
        input_binding_id: input, step_binding_ids: [], continuity: 'continuous' })) });
    await open({ ...data, instances: [reads(north.id, annex.id)] }, true, false);
    fireEvent.click(await button(/^Lab/));
    const supplied = await screen.findByRole('combobox', { name: 'Supplied by' });
    expect(supplied.parentElement).toHaveTextContent('All deployments');
    get.mockResolvedValue({ data: { ...data, instances: [reads(annex.id)] } });
    fireEvent.mouseDown(supplied);
    fireEvent.click(await screen.findByRole('option', { name: /Annex/ }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].command).toMatchObject({ sources: [{ output_binding_id: id(22), upstream_binding_id: annex.id }],
      change: { operation: 'update_binding', interface_binding_id: id(22) } });
  });

  it('asks for the jobs of a new instance along the flow, whatever the order its legs were added in', async () => {
    await open({ ...data, legs: [load, extract] });
    const form = within(await screen.findByRole('dialog', { name: 'Add an instance' }));
    fireEvent.click(form.getByText('Jobs'));
    expect(form.getAllByLabelText('Job name')).toHaveLength(2);
    const [first, second] = [/Extract/, /Load/].map((name) => within(form.getByText('Jobs').parentElement!).getByText(name));
    expect(first.compareDocumentPosition(second)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('distinguishes an unconfigured input from a broken middleware', async () => {
    const branch = { output_leg_id: load.id, output_binding_id: id(22), step_binding_ids: [] };
    const missing = { ...extract, id: id(77), flow_label: 'Hours' };
    const row = { ...instance(1, null, 'qa', [usage(21, 1, 0, ['qa','qa']), usage(22, 1, 2, ['qa','qa'])]),
      provisional: true, effective_companies: [{ id: id(90), name: 'North' }],
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id, missing.id], step_leg_ids: [] }],
      branches: [{ ...branch, input_leg_id: extract.id, input_binding_id: id(21), continuity: 'continuous' },
        { ...branch, input_leg_id: missing.id, input_binding_id: null, continuity: 'incomplete' }] };
    await open({ ...data, legs: [extract, missing, load], instances: [row] }, true, false);
    const relay = await button(/^Via EAI/);
    expect(relay).not.toHaveTextContent('To clarify');
    expect(screen.queryByText('Flow without a common company')).toBeNull();
    expect(await button(/Hours.*To complete/)).toBeVisible();
    fireEvent.click(relay);
    const dialog = within(await screen.findByRole('dialog', { name: /EAI QA/ }));
    expect(dialog.getByLabelText('Job name')).toHaveValue('');
    expect(dialog.queryByText(/To complete/)).toBeNull();
    fireEvent.click(await button('Close'));
    fireEvent.click(await button(/Hours.*To complete/));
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

  it('says a value nobody chose is not set, and takes a choice back to it', async () => {
    const legs = data.legs.map((leg) => ({ ...leg, trigger_type: null, integration_pattern: null, data_format: null }));
    const row = instance(1, null, 'prod', [usage(21, 1, 0, ['prod', 'prod'], { trigger_type: null, integration_pattern: 'api', data_format: null })]);
    await open({ ...data, legs, instances: [row] } as unknown as typeof data, true, false);
    fireEvent.click(await button(/^DPI/));
    fireEvent.click(screen.getByText('Addresses, format and network'));
    expect(screen.getByRole('combobox', { name: 'Trigger type' })).toHaveTextContent('Not set');
    expect(screen.getByRole('combobox', { name: 'Output format' })).toHaveTextContent('Not set');
    expect(screen.getByRole('combobox', { name: 'Pattern' })).not.toHaveTextContent('Not set');
    await pick('Pattern', /^Not set$/);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].command.change).toMatchObject({ operation: 'update_binding', interface_binding_id: id(21), integration_pattern: null });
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
