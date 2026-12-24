import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../../components/design';
import InterfaceInstancesTab from './InterfaceInstancesTab';
import { deployment, id, instance, jobId, LEGS, usage, withJobs, type Run } from './pathTestData';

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
  instances: [] as ReturnType<typeof instance>[],
  middleware: [],
  effective_companies: [],
};
const effect = { requires_confirmation: false, fingerprint: 'checked', removes: [], blockers: [] };
/** What the server gives from now on: the jobs of the flows, none to recall. */
type ReadInput = Parameters<typeof withJobs>[0] & Record<string, unknown>;
const serve = (input: ReadInput) => get.mockImplementation((url: string) =>
  Promise.resolve({ data: url.endsWith('/instance-editor') ? withJobs(input) : url.endsWith('/job-runners') ? { deployments: [], servers: [] } : { items: [] } }));
const button = (name: string | RegExp) => screen.findByRole('button', { name });
async function open(input: ReadInput = data, canManage = true, add = true) {
  serve(input);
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

  it('creates one ordinary direct transfer, with no relay or separate lifecycle', async () => {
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

  it('excludes a destination at creation without touching its input or creating a status', async () => {
    const training = { ...load, id: id(17), flow_label: 'Training' };
    const scope = [{ leg_id: training.id, excluded: true }];
    await open({
      ...data,
      legs: [extract, load, training],
      deliveries: [...data.deliveries, { ...data.deliveries[0], output_leg_id: training.id }],
    });
    await pick('Destination · Training', /Out of scope/);
    post.mockResolvedValueOnce({ data: { ...effect, scope, requires_confirmation: true } });
    fireEvent.click(await button('Add'));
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

  it('creates an instance through its middleware in one write, whatever the jobs already known', async () => {
    await open({ ...data, instances: [instance(1, 'South', 'prod', [usage(21, 1, 0, ['prod', 'prod'], { runs: [{ name: 'Night job' }] })])] });
    await pick('Status', /Proposed/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'North' } });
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
            { source_instance_id: source.id, target_instance_id: relay.id, status: 'proposed' },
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
    fireEvent.click(await button('Add'));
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

  it('shows a job in each instance with a shortcut to the exact usage and respects network access', async () => {
    const rows = [1, 2, 3].map((n) =>
      instance(n, 'Site ' + n, 'prod', [usage(n + 20, n, 0, ['prod', 'prod'], { runs: [{ name: 'Night job' }] })]),
    );
    await open(
      { ...data, instances: rows, network_links: null } as never,
      false,
      false,
    );
    expect(await screen.findAllByText('DPI')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Add an instance' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Missing connection/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^DPI/ })[0]);
    expect(await screen.findByRole('dialog', { name: /Extract.*Prod · Site 1/ })).toBeInTheDocument();
  });

  it('marks the middleware when it runs a job, and opens its window with each of them', async () => {
    const path = (extra: object, more: object = {}) => ({ ...instance(1, null, 'prod',
      [usage(21, 1, 0, ['prod', 'prod'], extra), usage(22, 1, 2, ['prod', 'prod'], more)]),
      deliveries: [{ output_leg_id: load.id, input_leg_ids: [extract.id], step_leg_ids: [] }],
      branches: [{ output_leg_id: load.id, output_binding_id: id(22), input_leg_id: extract.id, input_binding_id: id(21),
        step_binding_ids: [], continuity: 'continuous' }] });
    const at = (name: string, place: { runner_instance_id?: string; runner_asset_id?: string; runner?: object }) => ({ runs: [{ name, ...place }] });
    const pull = at('Pull accounts', { runner_instance_id: relay.id });
    const view = await open({ ...data, instances: [path(pull)] }, true, false);
    fireEvent.click(await button('Pull accounts · Runs on EAI Prod'));
    const only = within(await screen.findByRole('dialog', { name: /^EAI Prod/ }));
    // The job of the source, and no other to fill.
    expect(only.getAllByRole('combobox', { name: /Job name/ })).toHaveLength(1);
    expect(only.getByRole('combobox', { name: 'Job name · DPI' })).toHaveValue('Pull accounts');
    view.unmount();
    const both = await open({ ...data, instances: [path(pull, at('Push', { runner_instance_id: relay.id }))] }, true, false);
    fireEvent.click(await button('Pull accounts · Runs on EAI Prod, Push · Runs on EAI Prod'));
    const jobs = within(await screen.findByRole('dialog', { name: /^EAI Prod/ }));
    expect(jobs.getByRole('combobox', { name: '1. Job name · DPI' })).toBeVisible();
    expect(jobs.getByRole('combobox', { name: '2. Job name · Lab' })).toBeVisible();
    fireEvent.click(jobs.getByRole('button', { name: 'Open the job · Pull accounts' }));
    expect(await screen.findByRole('dialog', { name: /^Pull accounts/ })).toBeInTheDocument();
    both.unmount();
    await open({ ...data, instances: [path(at('Pull', { runner_instance_id: source.id }), at('Push', { runner_asset_id: id(500), runner: { kind: 'server', name: 'BATCH-01' } }))] }, true, false);
    expect(await button('Pull · Runs on DPI Prod')).toBeVisible();
    // A job run on none of the cards is marked on the box.
    expect(await button('Push · Runs on BATCH-01')).toBeVisible();
  });

  describe('the box of a middleware', () => {
    const training = { ...load, id: id(17), flow_label: 'Training' };
    const STEP = { ...LEGS[1], source: [relay.id], target: [relay.id], source_name: 'EAI', target_name: 'EAI' };
    const NEXT = { ...STEP, id: id(18), order_index: 3 };
    const [IN, OUT, TWIN] = [21, 22, 23].map(id);
    const step = (n: number, name: string | null, leg = STEP) => ({
      ...usage(n, 1, 1, ['prod', 'prod'], { runs: name ? [{ name }] : [] }) as ReturnType<typeof usage> & { runs: Run[] }, interface_leg_id: leg.id,
    });
    /** The same step, its job run there. */
    const on = (job: ReturnType<typeof step>, place: { id: string }) => ({ ...job, runs: job.runs.map((run) => ({ ...run, runner_instance_id: place.id })) });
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
    const field = (name = 'Job name · 2 flows') => screen.findByRole('combobox', { name });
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
      fireEvent.change(window.getByRole('combobox', { name: 'Job name' }), { target: { value: 'Local' } });
      expect(add).toBeEnabled();
      expect(window.queryByRole('button', { name: /^Remove · / })).toBeNull();
    });

    it('gives every destination the job named there, in the place the flow has for it', async () => {
      await open(world([]), true, false);
      fireEvent.click(await box());
      serve(world([step(31, 'Compute')]));
      await type('Compute');
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toEqual({ operation: 'edit_instance', sources: both, change: {
        operation: 'create_binding', interface_instance_id: id(1), interface_leg_id: STEP.id, source_instance_id: relay.id, target_instance_id: relay.id,
        status: 'active', jobs: [{ name: 'Compute' }] } });
      // The window stays, and now changes that job.
      await button('Add a job');
      await type('Compute badges');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1]).toEqual({ operation: 'edit_job', interface_id: id(99), job_id: jobId('Compute'), change: { action: 'rename', fields: { name: 'Compute badges' } } });
    });

    it('chains one more job, with a new place in the flow for the destinations of the middleware', async () => {
      const first = step(31, 'Read');
      await open(world([first]), true, false);
      fireEvent.click(await box());
      fireEvent.click(await button('Add a job'));
      post.mockImplementation((_: string, { command }: any) => Promise.resolve({ data: { ...effect, ...(command.operation === 'edit_flow' && { leg_id: NEXT.id }) } }));
      serve(world([first, step(32, 'Write', NEXT)], undefined, undefined, [STEP, NEXT]));
      await type('Write', '2. Job name · 2 flows');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[0]).toMatchObject({ operation: 'edit_flow', leg_id: null, leg_type: 'transform', output_ids: [load.id, training.id],
        from_relay_id: relay.application_id, to_relay_id: relay.application_id });
      expect(applied()[1]).toMatchObject({ sources: both, change: { operation: 'create_binding', interface_leg_id: NEXT.id, jobs: [{ name: 'Write' }] } });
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
      serve(world([shared, own], [shared], [own]));
      await type('Compute training', 'Job name');
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toMatchObject({ sources: [{ output_binding_id: TWIN, upstream_binding_id: 'new:0' }],
        change: { operation: 'create_binding', interface_leg_id: STEP.id, jobs: [{ from: jobId('Compute'), name: 'Compute training' }] } });
      await button('Remove · Compute training');
      // Back with the others: its own job goes, and it runs theirs.
      serve(world([shared]));
      await pick('Applies to', /The 2 flows/);
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1]).toEqual({ operation: 'edit_instance', change: { operation: 'delete_binding', interface_binding_id: own.id },
        sources: [{ output_binding_id: TWIN, upstream_binding_id: shared.id }] });
      expect(await field()).toHaveValue('Compute');
    });

    it('draws a destination with the others once its job takes the name and the place of theirs', async () => {
      const [shared, own] = [on(step(31, 'Compute'), relay), on(step(32, 'Send'), relay)];
      await open(world([shared, own], [shared], [own]), true, false);
      fireEvent.click(await button('Send · Runs on EAI Prod'));
      const same = on(step(32, 'Compute'), relay);
      serve(world([shared, same], [shared], [same]));
      await type('Compute', 'Job name');
      await waitFor(() => expect(applied()).toHaveLength(1));
      // The server says which job it is.
      expect(applied()[0]).toMatchObject({ operation: 'edit_job', job_id: jobId('Send', relay.id), change: { action: 'rename', fields: { name: 'Compute' } } });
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
      expect(applied()[0]).toMatchObject({ operation: 'edit_job', job_id: jobId('Compute'), change: { action: 'rename', fields: { name: 'Compute all' } } });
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
      const onSource = on(job, source);
      serve(world([onSource]));
      fireEvent.click(screen.getByRole('option', { name: 'DPI Prod' }));
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toMatchObject({ operation: 'edit_job', job_id: jobId('Compute'), change: { action: 'rename', fields: { runner_instance_id: source.id, runner_asset_id: null } } });
      cleanup();
      // On the card of the source, once, as a direct job; the window of the source holds it.
      await open(world([onSource]), true, false);
      fireEvent.click(await button('Compute · Runs on DPI Prod'));
      const window = within(await screen.findByRole('dialog', { name: /^Extract/ }));
      expect(window.getAllByRole('combobox', { name: /Job/ })).toHaveLength(1);
      expect(window.getByRole('combobox', { name: 'Job name · 2 flows' })).toHaveValue('Compute');
      expect(await offered()).toHaveTextContent(/^This interfaceEAI ProdDPI ProdLab Prod/);
      fireEvent.click(screen.getByRole('option', { name: 'DPI Prod' }));
      // The source takes a job of its own beside it.
      fireEvent.click(await button('Add a job'));
      expect(window.getByRole('combobox', { name: '1. Job name' })).toHaveValue('');
      expect(window.getByRole('combobox', { name: '2. Job name · 2 flows' })).toHaveValue('Compute');
      await type('Compute badges', '2. Job name · 2 flows');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1]).toMatchObject({ job_id: jobId('Compute', source.id), change: { action: 'rename', fields: { name: 'Compute badges' } } });
      // The whole window of the job offers the same places.
      fireEvent.click(await button('Open the job · Compute'));
      await screen.findByRole('dialog', { name: /^Compute/ });
      expect(await offered()).toHaveTextContent(/^This interfaceEAI ProdDPI ProdLab Prod/);
      cleanup();
      // The source runs a job of its own too: one mark for both, and one window.
      const read = world([onSource]);
      Object.assign(read.instances[0].usages[0], { runs: [{ name: 'Extract badges', runner_instance_id: source.id }] });
      await open(read, true, false);
      fireEvent.click(await button('Extract badges · Runs on DPI Prod, Compute · Runs on DPI Prod'));
      const twoJobs = within(await screen.findByRole('dialog', { name: /^Extract/ }));
      expect(twoJobs.getByRole('combobox', { name: '1. Job name' })).toHaveValue('Extract badges');
      expect(twoJobs.getByRole('combobox', { name: '2. Job name · 2 flows' })).toHaveValue('Compute');
    });

    it('adds one more job to a destination or a source, in its own flow, kept under the cursor once written', async () => {
      /** The jobs of the destination and of the source, no step in the middleware. */
      const holding = (out: string[], into: string[], extra: object = {}) => {
        const read = world([]);
        const give = (key: string, names: string[]) => Object.assign(read.instances[0].usages.find((u) => u.id === key)!, { runs: names.map((name) => ({ name })) });
        give(OUT, out);
        give(IN, into);
        Object.assign(read.instances[0], extra);
        return read;
      };
      const read = holding(['Local'], ['Pick']);
      await open(read, true, false);
      fireEvent.click(await button(/^Lab Prod/));
      const window = within(await screen.findByRole('dialog', { name: /^Load/ }));
      expect(window.getByRole('combobox', { name: 'Job name' })).toHaveValue('Local');
      const add = window.getByRole('button', { name: 'Add a job' });
      fireEvent.click(add);
      expect(window.getByRole('combobox', { name: '1. Job name' })).toHaveValue('Local');
      // The button waits in its place, and the new row has the cursor.
      expect(add).toBeDisabled();
      const input = window.getByRole('combobox', { name: '2. Job name' });
      expect(input).toHaveFocus();
      const heading = window.getByRole('heading', { level: 2 }).textContent;
      serve(holding(['Local', 'Check'], ['Pick'], { auto_name: 'Check' }));
      fireEvent.change(input, { target: { value: 'Check' } });
      expect(add).toBeEnabled();
      // Its field left for the button: the job is written, then the next row comes.
      fireEvent.blur(input);
      fireEvent.click(add);
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0].change).toEqual({ operation: 'update_binding', interface_binding_id: OUT, jobs: [{ id: jobId('Local') }, { name: 'Check', key: 'new' }] });
      expect(await window.findByRole('button', { name: 'Remove · Check' })).toBeVisible();
      expect(window.getByRole('combobox', { name: '2. Job name' })).toBe(input);
      expect(await window.findByRole('combobox', { name: '3. Job name' })).toHaveValue('');
      // The instance now named after its job, the window keeps its heading.
      expect(window.getByRole('heading', { level: 2 }).textContent).toBe(heading);
      cleanup();
      // A job both flows have: its row says so, for a new name reaches both.
      await open(holding(['Local'], ['Local']), true, false);
      fireEvent.click(await button(/^Lab Prod/));
      expect(within(await screen.findByRole('dialog', { name: /^Load/ })).getByRole('combobox', { name: 'Job name · 2 flows' })).toHaveValue('Local');
      cleanup();
      await open(read, true, false);
      fireEvent.click(await button(/^DPI Prod/));
      const from = within(await screen.findByRole('dialog', { name: /^Extract/ }));
      fireEvent.click(from.getByRole('button', { name: 'Add a job' }));
      await type('Sort', '2. Job name');
      await waitFor(() => expect(applied()).toHaveLength(2));
      expect(applied()[1].change).toEqual({ operation: 'update_binding', interface_binding_id: IN, jobs: [{ id: jobId('Pick') }, { name: 'Sort', key: 'new' }] });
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
      await open(world([on(step(31, 'Read'), relay), on(step(32, 'Write', NEXT), target)], undefined, undefined, [STEP, NEXT]), true, false);
      expect(await button('Read · Runs on EAI Prod')).toBeVisible();
      // The deployment is drawn once for each of its two flows: the job shows wherever its window holds it.
      const marks = screen.getAllByRole('button', { name: 'Write · Runs on Lab Prod' });
      expect(marks).toHaveLength(2);
      fireEvent.click(marks[1]);
      const window = within(await screen.findByRole('dialog', { name: /^Load/ }));
      expect(window.getByRole('combobox', { name: 'Job name · 2 flows' })).toHaveValue('Write');
      expect(window.queryByDisplayValue('Read')).toBeNull();
    });

    it('offers them for the job of a new instance too', async () => {
      await open({ ...world([], [], [], [{ ...STEP, flow_label: 'Compute' }] as never), instances: [] });
      const form = within(await screen.findByRole('dialog', { name: 'Add an instance' }));
      fireEvent.click(form.getByText('Jobs'));
      fireEvent.change(form.getAllByRole('combobox', { name: 'Job name' })[1], { target: { value: 'Compute' } });
      fireEvent.mouseDown(form.getAllByRole('combobox', { name: 'Runs on' })[1]);
      expect(await screen.findByRole('listbox')).toHaveTextContent(/^This interfaceEAI ProdDPI ProdLab Prod/);
    });

    it('removes a job, after a confirmation when its settings go with it, and opens the whole window of one', async () => {
      await open(world([step(31, 'Compute')]), true, false);
      fireEvent.click(await box());
      post.mockResolvedValueOnce({ data: { ...effect, lost_jobs: [{ id: jobId('Compute'), name: 'Compute' }] } });
      fireEvent.click(await button('Remove · Compute'));
      serve(world([]));
      const confirm = within(await screen.findByRole('dialog', { name: 'Remove' }));
      expect(confirm.getByText('The job Compute and its settings will be deleted.')).toBeVisible();
      fireEvent.click(confirm.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(applied()).toHaveLength(1));
      expect(applied()[0]).toMatchObject({ sources: [], change: { operation: 'delete_binding', interface_binding_id: id(31) } });
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Job name · 2 flows' })).toHaveValue(''));
      cleanup();
      await open(world([step(31, 'Compute')]), false, false);
      fireEvent.click(await box());
      expect(await field()).toBeDisabled();
      expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
      fireEvent.click(await button('Open the job · Compute'));
      expect(await screen.findByRole('dialog', { name: /^Compute/ })).toBeInTheDocument();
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
    serve({ ...data, instances: [reads(annex.id)] });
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

  it('requires a new confirmation after a concurrent change and preserves the local status command', async () => {
    const row = instance(1, 'Site', 'prod', [usage(21, 1, 0, ['prod', 'prod'])]);
    await open({ ...data, instances: [row] }, true, false);
    fireEvent.click(await button(/^DPI/));
    const fresh = { ...effect, fingerprint: 'fresh', updates: [], removes: [{ table: 'interface_connection_links' }] };
    post.mockResolvedValueOnce({ data: effect }).mockRejectedValueOnce({ response: { status: 409, data: { preview: fresh } } });
    await pick('Status', /Proposed/);
    const review = await screen.findByRole('dialog', { name: 'Review changes' });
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
