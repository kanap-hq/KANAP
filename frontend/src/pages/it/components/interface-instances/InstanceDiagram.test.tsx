import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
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
      interfaceFormat: [],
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
  complex_edits: true,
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
        <InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} />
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
    await open({ ...data, complex_edits: false, legs: [direct], deliveries: [{ route: 'direct', output_leg_id: load.id }] });
    expect(screen.queryByRole('combobox', { name: 'Relay' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Lifecycle' })).toBeNull();
    await pick('Initial leg status', /Proposed/);
    fireEvent.click(await button('Add'));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1].command).toMatchObject({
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
    expect(await screen.findByText(/North.*Out of scope/)).toBeInTheDocument();
    expect(screen.getByText(/South.*To complete/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Out of scope/ })).toBeNull();
    reader.unmount();
    await open(input, true, false);
    const scope = [{ leg_id: load.id, excluded: false }];
    post.mockResolvedValueOnce({ data: { ...effect, scope, requires_confirmation: true } });
    fireEvent.click(await button(/North.*Out of scope/));
    const review = await screen.findByRole('dialog', { name: 'Review changes' });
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
    await pick('Initial leg status', /Proposed/);
    fireEvent.click(screen.getByText('Name and exceptions'));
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
    expect(screen.getAllByRole('combobox', { name: 'Relay' })).toHaveLength(1);
    fireEvent.click(await button('Continue'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].command.change.bindings.map((b: any) => b.target_instance_id)).toEqual([
      relay.id,
      ...targets.map((d) => d.id),
    ]);
  });

  it('keeps distinct private jobs on identical deployments, groups only actual sharing and shows which network details are withheld', async () => {
    const rows = [1, 2, 3].map((n) =>
      instance(n, 'Site ' + n, 'prod', [usage(n + 20, n, 0, ['prod', 'prod'], { shared_config_id: n < 3 ? id(81) : null })]),
    );
    await open(
      { ...data, instances: rows, treatments: [{ ...owner, shared_config_id: id(81), connections: null }] },
      false,
      false,
    );
    expect(await screen.findAllByText('DPI')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Add an instance' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Missing connection/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^DPI/ })[0]);
    expect(within(await screen.findByRole('dialog')).getByText(/Prod · Site 1/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(id(81));
  });

  it('reviews a shared address across instances without treating its scope as exclusions', async () => {
    const row = instance(1, 'Site', 'prod', [usage(21, 1, 0, ['prod', 'prod'], { shared_config_id: id(81), source_endpoint: '/accounts' })]);
    const shared = { ...owner, shared_config_id: id(81) };
    await open({ ...data, instances: [row], treatments: [shared] }, true, false);
    fireEvent.click(await button(/^DPI/));
    fireEvent.click(screen.getByText('Addresses, format and network'));
    fireEvent.change(screen.getByDisplayValue('/accounts'), { target: { value: '/new' } });
    post.mockResolvedValueOnce({ data: {
      ...effect, requires_confirmation: true, treatments: [shared], gaps: [],
      scope: { interface_ids: [id(99), id(4)], interface_instances: [], environments: ['prod'] },
      differences: [{ field: 'source_endpoint', before: '/accounts', after: '/new' }],
    } });
    fireEvent.click(await button('Save'));
    const review = await screen.findByRole('dialog', { name: 'Review changes' });
    expect(within(review).getByText(/INT-4/)).toBeInTheDocument();
    expect(within(review).getByText(/\/accounts → \/new/)).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('requires a new confirmation after a concurrent change and preserves the local status command', async () => {
    const row = instance(1, 'Site', 'prod', [usage(21, 1, 0, ['prod', 'prod'], { shared_config_id: id(81) })]);
    const shared = { ...owner, shared_config_id: id(81) };
    await open({ ...data, instances: [row], treatments: [shared] }, true, false);
    fireEvent.click(await button(/^DPI/));
    await pick('Status', /Proposed/);
    const fresh = { ...effect, fingerprint: 'fresh', treatments: [shared] };
    post.mockResolvedValueOnce({ data: effect }).mockRejectedValueOnce({ response: { status: 409, data: { preview: fresh } } });
    fireEvent.click(await button('Save'));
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
