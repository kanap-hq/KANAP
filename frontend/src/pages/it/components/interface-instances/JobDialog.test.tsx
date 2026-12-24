import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceInstancesTab from './InterfaceInstancesTab';
import { deployment, id, instance, jobId, usage, withJobs, type Run } from './pathTestData';

const get = vi.fn();
const post = vi.fn();
vi.mock('../../../../api/client', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args) } }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: { lifecycleStatus: [{ code: 'active', label: 'Active' }], interfaceTriggerType: [{ code: 'scheduled', label: 'Scheduled' }],
      interfaceFormat: [{ code: 'csv', label: 'CSV' }], interfacePattern: [{ code: 'file', label: 'File' }], interfaceAuthMode: [{ code: 'certificate', label: 'Certificate' }] },
    labelFor: (_: string, code: string) => code,
  }),
}));

const [source, target] = [deployment('source', 'prod'), deployment('target', 'prod')];
const LEG = { id: id(11), leg_type: 'direct', from_role: 'source', to_role: 'target', order_index: 0, job_name: null, source: [source.id], target: [target.id],
  source_application_id: source.application_id, target_application_id: target.application_id, source_name: 'DPI', target_name: 'Lab' };
const effect = { requires_confirmation: false, fingerprint: 'fp', removes: [], blockers: [] };
const USED_BY = [{ id: id(99), interface_reference: 'INT-38', name: 'Orders', flows: 1 }, { id: id(98), interface_reference: 'INT-34', name: 'Stock', flows: 2 }];
/** One direct flow with these jobs; the first is used by another interface too. */
const read = (runs: Run[], message_ids: string[] = []) => {
  const flow = { ...usage(21, 1, 0, ['prod', 'prod'], { runs }), leg_type: 'direct', target_application_name: 'Lab', target_deployment: target };
  return withJobs({ id: id(99), name: 'Orders', legs: [LEG], deployments: [source, target], middleware: [], effective_companies: [],
    deliveries: [{ route: 'direct', output_leg_id: LEG.id, input_leg_ids: [LEG.id], step_leg_ids: [] }],
    messages: { items: [{ id: 'orders', name: 'Order', rule_count: 1 }, { id: 'bills', name: 'Bill', rule_count: 0 }], links: [] },
    instances: [instance(1, null, 'prod', [flow])] }, runs[0] && { [jobId(runs[0].name)]: { used_by: USED_BY, message_ids, runner_withheld: runs[0].runner_withheld } });
};
const serve = (data: object, items: object[] = []) => get.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/instance-editor') ? data
  : url.endsWith('/interfaces/jobs') ? { items } : url.endsWith('/job-runners') ? { deployments: [], servers: [] } : { items: [] } }));
const onMapping = vi.fn();
async function open(data: object, canManage = true, items: object[] = []) {
  serve(data, items);
  post.mockResolvedValue({ data: effect });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}><InterfaceInstancesTab interfaceId={id(99)} canManage={canManage} onMapping={onMapping} /></ThemeProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^DPI/ }));
}
const openJob = async (name: string) => {
  fireEvent.click(await screen.findByRole('button', { name: 'Open the job · ' + name }));
  return within(await screen.findByRole('dialog', { name: new RegExp('^' + name) }));
};
const applied = () => post.mock.calls.filter(([url]) => url.endsWith('/apply')).map(([, body]) => body.command);
const leave = (box: HTMLElement, value: string) => { fireEvent.focus(box); fireEvent.change(box, { target: { value } }); fireEvent.blur(box); };

describe('The window of a job', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); get.mockReset(); post.mockReset(); onMapping.mockReset(); });
  afterEach(cleanup);

  it('says who uses the job, and saves each setting alone for all of them', async () => {
    await open(read([{ name: 'Night' }]));
    const window = await openJob('Night');
    expect(window.getByText('Used by INT-38, INT-34')).toBeVisible();
    leave(window.getByRole('textbox', { name: 'Source addresses' }), ' /out/a.csv \n\n/out/b.csv\n/out/a.csv');
    await waitFor(() => expect(applied()).toHaveLength(1));
    // One address per line, each once.
    expect(applied()[0]).toEqual({ operation: 'edit_job', interface_id: id(99), job_id: jobId('Night'),
      change: { action: 'update', fields: { source_addresses: '/out/a.csv\n/out/b.csv' } } });
    fireEvent.click(window.getByRole('checkbox', { name: 'Load' }));
    await waitFor(() => expect(applied()).toHaveLength(2));
    expect(applied()[1].change).toEqual({ action: 'update', fields: { roles: ['load'] } });
    // The name last: refused, it holds back nothing else, and stays with its reason.
    post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'INTERFACE_JOB_TAKEN', params: { job: 'Day' } } } });
    leave(window.getByRole('textbox', { name: 'Job name' }), 'Day');
    expect(await window.findByText('Another job is already named Day at this place.')).toBeVisible();
    expect(applied()).toHaveLength(2);
    // A job keeps a name.
    leave(window.getByRole('textbox', { name: 'Job name' }), '');
    expect(window.getByRole('textbox', { name: 'Job name' })).toHaveValue('Night');
  });

  it('links and unlinks the messages of the open interface by hand, and opens their mapping', async () => {
    await open(read([{ name: 'Night' }]));
    const window = await openJob('Night');
    expect(window.getByText('Messages in INT-38')).toBeVisible();
    expect(window.getByText('No linked message')).toBeVisible();
    fireEvent.click(window.getByRole('button', { name: 'Link a message' }));
    serve(read([{ name: 'Night' }], ['orders']));
    fireEvent.click(await screen.findByRole('option', { name: 'Order' }));
    await waitFor(() => expect(applied()).toHaveLength(1));
    expect(applied()[0].change).toEqual({ action: 'link', message_id: 'orders' });
    fireEvent.click(await window.findByRole('button', { name: 'Unlink · Order' }));
    await waitFor(() => expect(applied()).toHaveLength(2));
    expect(applied()[1].change).toEqual({ action: 'unlink', message_id: 'orders' });
    fireEvent.click(window.getByRole('button', { name: /^View mapping · Order/ }));
    await waitFor(() => expect(onMapping).toHaveBeenCalledWith('orders'));
  });

  it('shows a reader everything, and a job on a server they may not read without its name', async () => {
    await open(read([{ name: 'Night', runner_withheld: true, runner: { kind: 'server', withheld: true } }], ['orders']), false);
    const window = await openJob('Night');
    expect(window.getByRole('textbox', { name: 'Source addresses' })).toBeDisabled();
    expect(window.getByRole('combobox', { name: 'Runs on' })).toHaveAttribute('placeholder', 'A server');
    expect(window.getByText('Order')).toBeVisible();
    expect(window.queryByRole('button', { name: /^Unlink|^Link/ })).toBeNull();
  });

  it('offers the existing jobs while a name is typed, with their place and their interfaces, and takes the one chosen', async () => {
    const nightly = { id: 'job Nightly', name: 'Nightly', roles: [], runner_instance_id: source.id, runner: { kind: 'deployment', application_name: 'DPI', environment: 'prod' }, used_by: USED_BY };
    await open(read([]), true, [nightly]);
    const box = screen.getByRole('combobox', { name: 'Job name' });
    fireEvent.change(box, { target: { value: 'Nig' } });
    const option = await screen.findByRole('option', { name: /Nightly/ });
    expect(option).toHaveTextContent('DPI Prod');
    expect(option).toHaveTextContent('INT-38, INT-34');
    fireEvent.click(option);
    await waitFor(() => expect(applied()).toHaveLength(1));
    expect(applied()[0].change).toEqual({ operation: 'update_binding', interface_binding_id: id(21), jobs: [{ id: 'job Nightly' }] });
  });

  it('offers the jobs of the deployments of the box first, finds the others by their interface, and never names a job after a reference', async () => {
    const offer = (name: string, related: boolean, reference: string) => ({ id: jobId(name), name, roles: [], runner_instance_id: null, runner: null, related,
      used_by: [{ id: id(97), interface_reference: reference, name: 'Other', flows: 1 }] });
    await open(read([]), true, [{ ...offer('Far', false, 'INT-33'), environments: ['qa', 'prod'] }, offer('Close', true, 'INT-34')]);
    const box = await screen.findByRole('combobox', { name: 'Job name' });
    fireEvent.mouseDown(box);
    const list = await screen.findByRole('listbox');
    expect(list).toHaveTextContent(/^Linked to these deployments.*Close.*Other jobs.*Far/);
    const [, asked] = get.mock.calls.find(([url]) => url.endsWith('/interfaces/jobs'))!;
    expect(asked.params.deployments.split(',').sort()).toEqual([source.id, target.id].sort());
    fireEvent.change(box, { target: { value: 'int-33' } });
    await waitFor(() => expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option')).toHaveTextContent('FarProd, QA · INT-33');
    fireEvent.blur(box);
    expect(box).toHaveValue('');
    expect(applied()).toEqual([]);
  });
});
