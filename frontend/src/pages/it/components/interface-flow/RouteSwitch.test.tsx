import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../../components/design';
import InterfaceFlowTab from '../../workspace/InterfaceFlowTab';
import api from '../../../../api';

vi.mock('../../../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../../../components/fields/ApplicationSelect', () => ({
  default: ({ label, value }: { label: string; value: string | null }) => <input aria-label={label} value={value ?? ''} readOnly />,
}));

const leg = (id: string, leg_type: string, more: object = {}) => ({
  id, leg_type, from_role: 'source', to_role: 'target', trigger_type: '', integration_pattern: '', data_format: '', job_name: '',
  order_index: 0, flow_label: null, from_relay_id: null, to_relay_id: null, ...more,
});
type Leg = ReturnType<typeof leg>;
const input = (id: string, name: string, more: object = {}) => leg(id, 'extract', { source_name: name, source_application_id: name.toLowerCase(), ...more });
const output = (id: string, name: string, more: object = {}) => leg(id, 'load', { target_name: name, target_application_id: name.toLowerCase(), ...more });
const direct = leg('out', 'direct', { source_name: 'Directory', source_application_id: 'directory', target_name: 'Phonebook', target_application_id: 'phonebook' });
const hub = [{ id: 'hub', name: 'Hub' }];
const graphOf = (legs: Leg[], fed: Record<string, string[]> = {}, middleware: { id: string; name: string }[] = hub) => ({
  legs, middleware, contributions: [], singlePath: false,
  deliveries: legs.filter(l => l.leg_type !== 'extract').map(l => ({ output_leg_id: l.id, step_leg_ids: [],
    input_leg_ids: l.leg_type === 'direct' ? [l.id] : fed[l.id] ?? [] })),
});

/** The flow as it is, then as the server holds it once a change is applied. */
function open(before: ReturnType<typeof graphOf>, after = before, effects: object = {}) {
  let applied = false;
  vi.mocked(api.get).mockImplementation(async url => ({ data: url.endsWith('/flow') ? (applied ? after : before) : { items: hub } }));
  vi.mocked(api.post).mockImplementation(async url => {
    if (url.endsWith('/apply')) applied = true;
    return { data: url.endsWith('/preview') ? { removed: [], links: 0, rules: [], ...effects, fingerprint: 'fp' } : {} };
  });
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
    <KanapDialogProvider>
      <InterfaceFlowTab canManage data={{ id: 'i-1' } as never} onPatch={vi.fn()} />
    </KanapDialogProvider>
  </ThemeProvider></QueryClientProvider>);
}
const dialog = async () => within(await screen.findByRole('dialog'));
const from = async (name: string | RegExp) => {
  fireEvent.click(await screen.findByText(name));
  return dialog();
};
const route = (name: string) => screen.getByRole('button', { name });
const applied = () => vi.mocked(api.post).mock.calls.filter(([url]) => url.endsWith('/apply')).map(([, body]) => (body as { command: object }).command);
const settled = () => new Promise(done => setTimeout(done, 50));

describe('switching a flow between direct and a middleware', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('keeps the input the change creates, without a question', async () => {
    open(graphOf([direct]), graphOf([input('in', 'Directory'), output('out', 'Phonebook')], { out: ['in'] }));
    const window = await from('Phonebook');
    fireEvent.click(route('Via middleware'));
    const future = window.getByRole('checkbox', { name: 'Directory' });
    expect(future).toBeChecked();
    expect(future).toBeDisabled();
    fireEvent.click(window.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(window.getByRole('checkbox', { name: 'Directory' })).toBeEnabled());
    await settled();
    expect(window.getByRole('checkbox', { name: 'Directory' })).toBeChecked();
    expect(applied()).toEqual([expect.objectContaining({ leg_id: 'out', leg_type: 'load', from_relay_id: 'hub', input_ids: [] })]);
  });

  it('goes back to direct from the input, and the window follows the flow that takes over', async () => {
    open(graphOf([input('in', 'Directory'), output('out', 'Phonebook')], { out: ['in'] }), graphOf([direct], {}, []));
    const window = await from('Directory');
    fireEvent.click(route('Direct'));
    fireEvent.click(window.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(window.getByLabelText('Target application')).toHaveValue('phonebook'));
    await settled();
    expect(route('Direct')).toHaveAttribute('aria-pressed', 'true');
    expect(applied()).toEqual([expect.objectContaining({ leg_id: 'out', leg_type: 'direct', source_application_id: 'directory' })]);
  });

  it('goes back to direct from the box of the middleware', async () => {
    open(graphOf([input('in', 'Directory'), output('out', 'Phonebook')], { out: ['in'] }), graphOf([direct], {}, []));
    const window = await from(/^Via Hub/);
    fireEvent.click(route('Direct'));
    fireEvent.click(window.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(applied()).toEqual([expect.objectContaining({ leg_id: 'out', leg_type: 'direct', source_application_id: 'directory' })]));
    await waitFor(() => expect(window.getByLabelText('Source application')).toHaveValue('directory'));
  });

  it('asks when the settings of an instance would go', async () => {
    open(graphOf([direct]), undefined, { removed: ['prod'], lost_jobs: [{ id: 'j', name: 'EXPORT_ORDERS' }] });
    const window = await from('Phonebook');
    fireEvent.click(route('Via middleware'));
    fireEvent.click(window.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Set up this flow again in the Prod environment.')).toBeInTheDocument();
    expect(screen.getByText(/EXPORT_ORDERS/)).toBeInTheDocument();
    expect(applied()).toEqual([]);
  });

  it('ticks every input of the middleware for a new output', async () => {
    const legs = [input('a', 'Shop', { to_relay_id: 'hub' }), input('b', 'CRM', { to_relay_id: 'hub' }),
      input('c', 'HR', { to_relay_id: 'other' }), output('out', 'ERP', { from_relay_id: 'hub' })];
    open(graphOf(legs, { out: ['a', 'b'] }, [...hub, { id: 'other', name: 'Other' }]));
    fireEvent.click(await screen.findByRole('button', { name: 'Add an output' }));
    const window = await dialog();
    fireEvent.mouseDown(window.getByRole('combobox', { name: 'Middleware' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Hub' }));
    expect(['Shop', 'CRM', 'HR'].map(name => (window.getByRole('checkbox', { name }) as HTMLInputElement).checked)).toEqual([true, true, false]);
  });
});
