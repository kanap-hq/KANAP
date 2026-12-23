import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import InterfaceFlowTab from './InterfaceFlowTab';
import api from '../../../api';

vi.mock('../../../api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: { items: [] } })), post: vi.fn() } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: {
  interfaceTriggerType: [{ code: 'scheduled' }], interfacePattern: [{ code: 'file' }], interfaceFormat: [{ code: 'csv' }],
}, labelFor: (_field: string, code?: string | null) => code || '' }) }));
vi.mock('../../../components/fields/ApplicationSelect', () => ({
  default: ({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string) => void }) =>
    <input aria-label={label} value={value ?? ''} onChange={event => onChange(event.target.value)} />,
}));
vi.mock('../../../components/fields/ApplicationMultiSelect', () => ({
  default: ({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) =>
    <input aria-label={label} value={value.join(',')} onChange={event => onChange(event.target.value.split(',').filter(Boolean))} />,
}));

const leg = (id: string, leg_type: string) => ({
  id, leg_type, from_role: 'source', to_role: 'target', trigger_type: '', integration_pattern: '', data_format: '', job_name: '', order_index: 0,
});

describe('InterfaceFlowTab steps', () => {
  afterEach(async () => {
    cleanup();
    vi.clearAllMocks();
    vi.mocked(api.get).mockReset();
    await i18n.changeLanguage('en');
  });

  const hub = { id: 'hub', name: 'Hub' };
  const other = { id: 'other', name: 'Other relay' };

  async function openEditor(button: string | RegExp, via = true, middleware = via ? [hub] : [], fed = true) {
    const legs = (via
      ? [{ ...leg('in', 'extract'), source_name: 'Shop', source_application_id: 'shop' }, { ...leg('out', 'load'), target_name: 'ERP', target_application_id: 'erp' }]
      : [{ ...leg('out', 'direct'), source_name: 'Shop', target_name: 'ERP', source_application_id: 'shop', target_application_id: 'erp' }]
    ).filter(l => fed || l.id !== 'in');
    const graph = {
      legs, middleware, contributions: [], singlePath: true,
      deliveries: [{ output_leg_id: 'out', input_leg_ids: fed ? [via ? 'in' : 'out'] : [], step_leg_ids: [] }],
    };
    vi.mocked(api.get).mockImplementation(async url => ({
      data: url.endsWith('/flow') ? graph : { items: url === '/applications' ? [hub, other] : [] },
    }));
    vi.mocked(api.post).mockResolvedValue({ data: { removed: [], rules: [], fingerprint: 'fp' } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <InterfaceFlowTab canManage data={{ id: 'i-1' } as never} onPatch={vi.fn()} />
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: button }));
    return within(await screen.findByRole('dialog'));
  }

  // A new direct output takes one target and several sources, a new direct input the reverse.
  const sourceField = (button: string) => button === 'Add an input' ? 'Source application' : 'Source applications';
  const targetField = (button: string) => button === 'Add an input' ? 'Target applications' : 'Target application';

  it.each(['Add an input', 'Add an output'])('creates one direct transfer from %s and keeps the draft across route changes', async button => {
    const form = await openEditor(button);
    const via = form.getByRole('button', { name: 'Via middleware' });
    const direct = form.getByRole('button', { name: 'Direct' });
    expect(via).toHaveAttribute('aria-pressed', 'true');
    expect(form.getByRole('combobox', { name: 'Middleware' })).toHaveTextContent('Hub');
    fireEvent.click(direct);
    fireEvent.change(form.getByLabelText(sourceField(button), { selector: 'input' }), { target: { value: 'src' } });
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(form.getByLabelText(targetField(button), { selector: 'input' }), { target: { value: 'dst' } });
    fireEvent.click(via);
    expect(form.getByDisplayValue(button === 'Add an input' ? 'src' : 'dst')).toBeInTheDocument();
    expect(form.queryByDisplayValue(button === 'Add an input' ? 'dst' : 'src')).toBeNull();
    fireEvent.click(direct);
    expect(form.queryByText('Middleware')).toBeNull();
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', {
      command: expect.objectContaining({ leg_id: null, leg_type: 'direct', source_application_id: 'src',
        target_application_id: 'dst', from_relay_id: null, to_relay_id: null, input_ids: [] }), fingerprint: 'fp',
    }));
    expect((vi.mocked(api.post).mock.calls[0][1] as { command: object }).command).not.toHaveProperty('also');
  });

  it.each(['Add an input', 'Add an output'])('defaults to Direct on a direct flow and adds the correct middleware leg from %s', async button => {
    const form = await openEditor(button, false);
    expect(form.getByRole('button', { name: 'Direct' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(form.getByLabelText(sourceField(button), { selector: 'input' }), { target: { value: 'src' } });
    fireEvent.change(form.getByLabelText(targetField(button), { selector: 'input' }), { target: { value: 'dst' } });
    fireEvent.click(form.getByRole('button', { name: 'Via middleware' }));
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.mouseDown(form.getByRole('combobox', { name: 'Middleware' }));
    const option = await screen.findByRole('option', { name: 'Hub' });
    expect(screen.getAllByRole('option').map(item => item.textContent)).toEqual(['Hub', 'Other relay']);
    fireEvent.click(option);
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', {
      command: expect.objectContaining(button === 'Add an input'
        ? { leg_type: 'extract', source_application_id: 'src', target_application_id: null, to_relay_id: 'hub' }
        : { leg_type: 'load', source_application_id: null, target_application_id: 'dst', from_relay_id: 'hub' }), fingerprint: 'fp',
    }));
  });

  it.each(['Add an input', 'Add an output'])('creates one direct transfer per pair from %s, the known other side already chosen', async button => {
    const form = await openEditor(button, false);
    const input = button === 'Add an input';
    const many = form.getByLabelText(input ? 'Target applications' : 'Source applications', { selector: 'input' });
    expect(many).toHaveValue(input ? 'erp' : 'shop');
    fireEvent.change(form.getByLabelText(input ? 'Source application' : 'Target application'), { target: { value: 'new' } });
    fireEvent.change(many, { target: { value: input ? 'erp,crm' : 'shop,hr' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', { fingerprint: 'fp',
      command: expect.objectContaining(input
        ? { leg_type: 'direct', source_application_id: 'new', target_application_id: 'erp', also: [{ source_application_id: 'new', target_application_id: 'crm' }] }
        : { leg_type: 'direct', source_application_id: 'shop', target_application_id: 'new', also: [{ source_application_id: 'hr', target_application_id: 'new' }] }),
    }));
  });

  async function renderDirect(canManage: boolean) {
    const legs = ['Salesforce', 'Entra', 'Planon'].map(name => ({ ...leg(name, 'direct'), source_name: 'SAP', target_name: name,
      source_application_id: 'sap', target_application_id: name.toLowerCase(), flow_label: null }));
    const graph = { legs, middleware: [], contributions: [], singlePath: false,
      deliveries: legs.map(l => ({ output_leg_id: l.id, input_leg_ids: [l.id], step_leg_ids: [] })),
      messages: { items: [{ id: 'orders', name: 'Orders', rule_count: 1 }, { id: 'rooms', name: 'Rooms', rule_count: 1 }],
        links: [['Salesforce', 'orders'], ['Planon', 'rooms']].map(([output_leg_id, mapping_set_id]) =>
          ({ output_leg_id, mapping_set_id, interface_instance_id: null })) } };
    vi.mocked(api.get).mockImplementation(async url => ({ data: url.endsWith('/flow') ? graph : { items: [] } }));
    vi.mocked(api.post).mockResolvedValue({ data: { removed: [], rules: [], fingerprint: 'fp' } });
    render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider><InterfaceFlowTab canManage={canManage} data={{ id: 'i' } as never} onPatch={vi.fn()} /></KanapDialogProvider>
    </ThemeProvider></QueryClientProvider>);
    await screen.findByText('Salesforce');
  }

  it('draws one source and one box for the transfers of an interface, and opens one window from the three places', async () => {
    await renderDirect(true);
    expect(screen.getAllByText('SAP')).toHaveLength(1);
    const box = screen.getByRole('button', { name: 'Direct · Salesforce, Entra, Planon' });
    expect(screen.getByRole('button', { name: 'Messages sent · Orders, Rooms' })).toBeVisible();
    for (const [open, transfer] of [[screen.getByText('SAP'), 'SAP → Salesforce'], [box, 'SAP → Salesforce'],
      [screen.getByText('Planon'), 'SAP → Planon']] as const) {
      fireEvent.click(open);
      const form = within(await screen.findByRole('dialog'));
      expect(form.getByRole('combobox', { name: 'Flow' })).toHaveTextContent(transfer);
      fireEvent.click(form.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });

  it('saves each field of the transfer chosen, and the window stays open and usable', async () => {
    await renderDirect(true);
    fireEvent.click(screen.getByText('SAP'));
    const form = within(await screen.findByRole('dialog'));
    expect(form.getByText('Orders')).toBeVisible();
    fireEvent.mouseDown(form.getByRole('combobox', { name: 'Flow' }));
    fireEvent.click(await screen.findByRole('option', { name: 'SAP → Planon' }));
    expect(form.getByLabelText('Target application')).toHaveValue('planon');
    expect(form.getByText('Rooms')).toBeVisible();
    fireEvent.change(form.getByLabelText('Label'), { target: { value: 'Rooms' } });
    // Nothing goes while the text is typed, and nothing waits for it.
    expect(api.post).not.toHaveBeenCalled();
    expect(form.getByRole('combobox', { name: 'Flow', hidden: true })).not.toHaveAttribute('aria-disabled');
    expect(form.queryByRole('button', { name: 'Save', hidden: true })).toBeNull();
    fireEvent.blur(form.getByLabelText('Label'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', { fingerprint: 'fp',
      command: expect.objectContaining({ leg_id: 'Planon', target_application_id: 'planon', flow_label: 'Rooms' }) }));
    expect(await form.findByText('Saved')).toBeVisible();
    expect(form.getByLabelText('Label')).toBeEnabled();
  });

  it('writes one change at a time, and sends what was changed meanwhile next', async () => {
    await renderDirect(true);
    fireEvent.click(screen.getByText('SAP'));
    const form = within(await screen.findByRole('dialog'));
    let answer!: (value: unknown) => void;
    vi.mocked(api.post).mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const label = form.getByLabelText('Label');
    fireEvent.change(label, { target: { value: 'One' } });
    fireEvent.blur(label);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    fireEvent.change(label, { target: { value: 'Two' } });
    fireEvent.blur(label);
    // Closing waits for both.
    fireEvent.click(form.getByRole('button', { name: 'Close' }));
    expect(api.post).toHaveBeenCalledTimes(1);
    answer({ data: { removed: [], rules: [], fingerprint: 'fp' } });
    const applied = () => vi.mocked(api.post).mock.calls.filter(([url]) => url.endsWith('/apply'))
      .map(([, body]) => (body as { command: { flow_label: string } }).command.flow_label);
    await waitFor(() => expect(applied()).toEqual(['One', 'Two']));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('asks before a change that loses something, and puts the fields back when it is given up', async () => {
    const form = await openEditor(/^Shop/);
    vi.mocked(api.post).mockResolvedValue({ data: { removed: ['prod'], rules: [], links: 0, fingerprint: 'fp' } });
    fireEvent.click(form.getByRole('checkbox', { name: 'ERP' }));
    const review = within(await screen.findByRole('dialog', { name: 'Review changes' }));
    fireEvent.click(review.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'ERP' })).toHaveProperty('checked', true));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('keeps a refused value with its reason, and sends it again only once changed or on request', async () => {
    await renderDirect(true);
    fireEvent.click(screen.getByText('SAP'));
    const form = within(await screen.findByRole('dialog'));
    vi.mocked(api.post).mockRejectedValue({ response: { status: 400, data: { code: 'INTERFACE_FLOW_INVALID', message: 'refused' } } });
    fireEvent.change(form.getByLabelText('Label'), { target: { value: 'One' } });
    fireEvent.blur(form.getByLabelText('Label'));
    expect(await form.findByRole('alert')).toBeVisible();
    expect(form.getByLabelText('Label')).toHaveValue('One');
    expect(form.getByText('Not saved')).toBeVisible();
    expect(api.post).toHaveBeenCalledTimes(1);
    vi.mocked(api.post).mockResolvedValue({ data: { removed: [], rules: [], fingerprint: 'fp' } });
    fireEvent.click(form.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(form.queryByRole('alert')).toBeNull());
    expect(api.post).toHaveBeenCalledTimes(3);
  });

  it('lets a reader go from one transfer to another', async () => {
    await renderDirect(false);
    fireEvent.click(screen.getByText('SAP'));
    const form = within(await screen.findByRole('dialog'));
    expect(form.queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.mouseDown(form.getByRole('combobox', { name: 'Flow' }));
    fireEvent.click(await screen.findByRole('option', { name: 'SAP → Entra' }));
    expect(form.getByLabelText('Target application')).toHaveValue('entra');
  });

  it.each(['Add an input', /^Shop/])('links or unlinks the only output from %s without changing the other sources', async button => {
    const form = await openEditor(button);
    expect(form.getByRole('button', { name: 'Via middleware' })).toHaveAttribute('aria-pressed', 'true');
    expect(form.getByRole('button', { name: 'Direct' })).toBeEnabled();
    const add = typeof button === 'string';
    if (add) fireEvent.change(form.getByLabelText('Source application'), { target: { value: 'extra' } });
    const output = form.getByRole('checkbox', { name: 'ERP' });
    // A new input feeds the only output from the start, as a new output takes the only input.
    expect(output).toHaveProperty('checked', true);
    // The box of an existing input saves itself; a new input is saved by its button.
    fireEvent.click(add ? form.getByRole('button', { name: 'Save' }) : output);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', {
      command: expect.objectContaining({ leg_id: add ? null : 'in', leg_type: 'extract', output_ids: add ? ['out'] : [] }),
      fingerprint: 'fp',
    }));
  });

  it('sends a new input through the middleware to the only output, fed or not', async () => {
    const form = await openEditor('Add an input', true, [hub], false);
    expect(form.getByRole('button', { name: 'Via middleware' })).toHaveAttribute('aria-pressed', 'true');
    expect(form.getByRole('checkbox', { name: 'ERP' })).toHaveProperty('checked', true);
    fireEvent.change(form.getByLabelText('Source application'), { target: { value: 'extra' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', {
      command: expect.objectContaining({ leg_id: null, leg_type: 'extract', to_relay_id: 'hub', output_ids: ['out'] }), fingerprint: 'fp',
    }));
  });

  it('switches the delivery to direct from the existing input and keeps the extraction', async () => {
    const form = await openEditor(/^Shop/);
    fireEvent.click(form.getByRole('button', { name: 'Direct' }));
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/preview', {
      command: expect.objectContaining({ leg_id: 'out', leg_type: 'direct', source_application_id: 'shop', target_application_id: 'erp' }),
    }));
  });

  it('uses the only declared middleware when changing a direct delivery', async () => {
    const form = await openEditor(/^ERP/, false, [hub]);
    fireEvent.click(form.getByRole('button', { name: 'Via middleware' }));
    expect(form.getByRole('combobox', { name: 'Middleware' })).toHaveTextContent('Hub');
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/preview', {
      command: expect.objectContaining({ leg_id: 'out', leg_type: 'load', from_relay_id: 'hub' }),
    }));
  });

  it.each([[1, 'Hub'], [2, 'By instance']] as const)('preserves an existing open relay with %i declared middleware applications', async (count, label) => {
    const form = await openEditor(/^Shop/, true, [hub, other].slice(0, count));
    expect(form.getByRole('combobox', { name: 'Middleware' })).toHaveTextContent(label);
    expect(form.queryByText('Format and trigger')).toBeNull();
    fireEvent.change(form.getByLabelText('Label'), { target: { value: 'Accounts' } });
    fireEvent.blur(form.getByLabelText('Label'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/preview', {
      command: expect.objectContaining({ leg_id: 'in', to_relay_id: null }),
    }));
    const { command } = vi.mocked(api.post).mock.calls[0][1] as { command: object };
    for (const key of ['sources_confirmed', 'trigger_type', 'integration_pattern', 'data_format', 'job_name']) {
      expect(command).not.toHaveProperty(key);
    }
  });

  it('opens the block first and navigates to a whole message only on request, even with no rules', async () => {
    const onMapping = vi.fn();
    const graph = {
      legs: [
        ...['Directory', 'HR', 'Payroll'].map(name => ({ ...leg(name, 'extract'), source_name: name, source_application_id: name })),
        { ...leg('step', 'transform'), flow_label: 'Technical process', job_name: 'Night job' },
        { ...leg('access', 'load'), target_name: 'Access', target_application_id: 'access-app', from_relay_id: 'hub' },
        { ...leg('leave', 'direct'), source_name: 'HR', target_name: 'Time' },
      ],
      middleware: [hub], singlePath: false,
      deliveries: [
        { output_leg_id: 'access', input_leg_ids: ['Directory', 'HR'], step_leg_ids: ['step'] },
        { output_leg_id: 'leave', input_leg_ids: ['leave'], step_leg_ids: [] },
      ],
      contributions: ['Directory', 'HR'].map(input_leg_id => ({ input_leg_id, output_leg_id: 'access', rule_ids: ['r'] })),
      messages: {
        items: [{ id: 'rights', name: 'Permissions', rule_count: 1 }, { id: 'request', name: 'Request', rule_count: 2 },
          { id: 'cancel', name: 'Cancellation', rule_count: 0 }],
        links: [['access','rights'], ['leave','request'], ['leave','cancel']].map(([output_leg_id, mapping_set_id]) =>
          ({ output_leg_id, mapping_set_id, interface_instance_id: null })),
      },
      rules: [
        { id: 'r', title: 'Badge', output_leg_id: 'access' },
        { id: 'a', title: 'Start date', output_leg_id: 'leave' },
        { id: 'b', title: 'End date', output_leg_id: 'leave' },
      ],
    };
    vi.mocked(api.get).mockImplementation(async url => ({ data: url.endsWith('/flow') ? graph : { items: [] } }));
    render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider><InterfaceFlowTab canManage data={{ id: 'i' } as never} onPatch={vi.fn()} onMapping={onMapping} /></KanapDialogProvider>
    </ThemeProvider></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Via Hub · Access' }));
    expect(screen.queryByText('Badge')).toBeNull();
    expect(onMapping).not.toHaveBeenCalled();
    const relay = within(await screen.findByRole('dialog', { name: 'Via Hub' }));
    expect(relay.getByText('Access')).toBeVisible();
    expect(relay.getByRole('checkbox', { name: 'HR' })).toBeDisabled();
    fireEvent.click(relay.getByRole('button', { name: /View mapping/ }));
    await waitFor(() => expect(onMapping).toHaveBeenCalledWith({ messageId: 'rights' }));
    fireEvent.click(screen.getByRole('button', { name: 'Direct · Time' }));
    expect(onMapping).toHaveBeenCalledTimes(1);
    const direct = within(await screen.findByRole('dialog'));
    expect(direct.getByText('Cancellation')).toBeVisible();
    fireEvent.click(direct.getAllByRole('button', { name: /View mapping/ })[1]);
    await waitFor(() => expect(onMapping).toHaveBeenCalledWith({ messageId: 'cancel' }));
    expect(screen.queryByText(/Technical process|Night job|Inputs to check/)).toBeNull();
    fireEvent.click(screen.getByText('Directory'));
    const source = within(await screen.findByRole('dialog'));
    expect(source.getByRole('button', { name: 'Direct' })).toBeDisabled();
    expect(source.getByRole('checkbox', { name: 'Access' })).toBeDisabled();
    fireEvent.click(source.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByText('Access'));
    const form = within(await screen.findByRole('dialog'));
    expect(form.getAllByRole('checkbox')).toHaveLength(3);
    expect(form.getByRole('checkbox', { name: 'HR' })).toBeDisabled();
    expect(form.getByRole('checkbox', { name: 'Payroll' })).toBeEnabled();
    expect(form.queryByText(/Format and trigger|Transformation|No other input/)).toBeNull();
    expect(form.queryByText('Permissions')).toBeNull();
    expect(onMapping).toHaveBeenCalledTimes(2);
    fireEvent.click(form.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The mark of a box goes straight to its first message.
    fireEvent.click(screen.getByRole('button', { name: 'Messages sent · Request, Cancellation' }));
    expect(onMapping).toHaveBeenLastCalledWith({ messageId: 'request' });
  });

  it('names each step in the reader\'s language, never as an upper-case code', async () => {
    await i18n.changeLanguage('fr');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceFlowTab
            canManage={false}
            data={{ legs: [leg('l-1', 'extract'), leg('l-2', 'load')] } as never}
            onPatch={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Extraction')).toBeInTheDocument();
    expect(screen.getByText('Chargement')).toBeInTheDocument();
    expect(screen.queryByText('EXTRACT')).toBeNull();
  });

  it('opens the stored flow after a transfer with more than one destination', async () => {
    const legs = ['Access', 'Training'].map(name => ({
      ...leg(name, 'direct'), source_name: 'Directory', target_name: name,
    }));
    vi.mocked(api.get).mockResolvedValueOnce({ data: {
      legs, middleware: [], contributions: [], singlePath: false,
      deliveries: legs.map(l => ({ output_leg_id: l.id, input_leg_ids: [l.id], step_leg_ids: [] })),
    } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceFlowTab
            canManage={false}
            data={{ id: 'i-1', source_application_id: 'directory', target_application_id: null } as never}
            onPatch={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Access')).toBeInTheDocument();
    expect(screen.getByText('Training')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says legs appear once the source and target applications are set', async () => {
    const empty = (
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceFlowTab
            canManage={false}
            data={{ legs: [] } as never}
            onPatch={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>
    );
    const texts: Record<string, string> = {
      en: 'No legs yet. They appear once the source and target applications are set.',
      fr: 'Aucun tronçon pour le moment. Ils apparaissent une fois les applications source et cible définies.',
      de: 'Noch keine Abschnitte. Sie erscheinen, sobald die Quellanwendung und die Zielanwendung festgelegt sind.',
      es: 'Aún no hay tramos. Aparecen en cuanto se definen las aplicaciones de origen y destino.',
    };
    for (const [language, text] of Object.entries(texts)) {
      await i18n.changeLanguage(language);
      const view = render(empty);
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByText(/save the interface route|enregistrez la route|Route der Schnittstelle|ruta de la interfaz/i)).toBeNull();
      view.unmount();
    }
  });
});
