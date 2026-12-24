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
  order_index: 0, flow_label: null, ...more,
});
const input = (id: string, name: string) => leg(id, 'extract', { source_name: name, source_application_id: id });
const output = (id: string, name: string) => leg(id, 'load', { target_name: name, target_application_id: id });
const transfer = (id: string, name: string) => leg(id, 'direct',
  { source_name: 'SAP', target_name: name, source_application_id: 'sap', target_application_id: id });
const relayed = [input('shop', 'Shop'), input('crm', 'CRM'), output('erp', 'ERP'), output('bi', 'BI')];
const transfers = [transfer('entra', 'Entra'), transfer('planon', 'Planon')];
const nothing = { removed: [], links: 0, rules: [], messages: [], unfed: [], unused: [], emptied: [] };

function open(legs: ReturnType<typeof leg>[], { canManage = true, effects = {} } = {}) {
  const graph = {
    legs, middleware: [{ id: 'hub', name: 'Hub' }], contributions: [], singlePath: false,
    deliveries: legs.filter(l => l.leg_type !== 'extract').map(l => ({ output_leg_id: l.id, step_leg_ids: [],
      input_leg_ids: l.leg_type === 'direct' ? [l.id] : legs.filter(i => i.leg_type === 'extract').map(i => i.id) })),
  };
  vi.mocked(api.get).mockImplementation(async url => ({ data: url.endsWith('/flow') ? graph : { items: [] } }));
  vi.mocked(api.post).mockImplementation(async url => ({
    data: url.endsWith('/preview') ? { ...nothing, ...effects, fingerprint: 'fp' } : {},
  }));
  const onReload = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
    <KanapDialogProvider>
      <InterfaceFlowTab canManage={canManage} data={{ id: 'i-1' } as never} onPatch={vi.fn()} onReload={onReload} />
    </KanapDialogProvider>
  </ThemeProvider></QueryClientProvider>);
  return onReload;
}

async function dialogFrom(name: string | RegExp) {
  fireEvent.click(await screen.findByText(name));
  return within(await screen.findByRole('dialog'));
}

const removeButton = (dialog: Awaited<ReturnType<typeof dialogFrom>>) => dialog.queryByRole('button', { name: 'Remove' });

async function confirmation(from: string) {
  const form = await dialogFrom(from);
  fireEvent.click(removeButton(form)!);
  return within(await screen.findByRole('dialog', { name: /^Remove .*\?$/ }));
}

const removalOf = (leg_id: string) => ({ operation: 'edit_flow', interface_id: 'i-1', leg_id, remove: true });

describe('removing an input or an output in Flow', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it.each([['Shop', relayed], ['ERP', relayed], ['Entra', transfers]] as const)('offers it from %s', async (name, legs) => {
    open(legs.slice());
    expect(removeButton(await dialogFrom(name))).toBeEnabled();
  });

  it.each([
    ['the only input', 'Shop', [input('shop', 'Shop'), output('erp', 'ERP'), output('bi', 'BI')]],
    ['the only output', 'ERP', [input('shop', 'Shop'), input('crm', 'CRM'), output('erp', 'ERP')]],
    ['the only transfer', 'Entra', [transfer('entra', 'Entra')]],
  ])('does not offer it for %s', async (_, name, legs) => {
    open(legs);
    expect(removeButton(await dialogFrom(name))).toBeNull();
  });

  it('does not offer it to a reader', async () => {
    open(relayed, { canManage: false });
    expect(removeButton(await dialogFrom('Shop'))).toBeNull();
  });

  it('does not offer it in the window of the relay box', async () => {
    open(relayed);
    const box = (await screen.findAllByRole('button', { name: /^Via Hub/ }))[0];
    fireEvent.click(box);
    expect(removeButton(within(await screen.findByRole('dialog')))).toBeNull();
  });

  it('does not offer it while adding', async () => {
    open(relayed);
    fireEvent.click(await screen.findByRole('button', { name: 'Add an input' }));
    expect(removeButton(within(await screen.findByRole('dialog')))).toBeNull();
  });

  it('adds an input towards the destinations the interface already has', async () => {
    open(transfers);
    const read = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url, ...rest) => url === '/applications'
      ? { data: { items: [{ id: 'entra', name: 'Entra' }, { id: 'planon', name: 'Planon' }] } } : read(url, ...rest));
    fireEvent.click(await screen.findByRole('button', { name: 'Add an input' }));
    const dialog = within(await screen.findByRole('dialog'));
    const field = dialog.getByRole('combobox', { name: 'Target applications' });
    await waitFor(() => expect(field.parentElement).toHaveTextContent('Entra, Planon'));
  });

  it('stays available while a field changes, and waits for its save', async () => {
    open(relayed);
    const form = await dialogFrom('Shop');
    fireEvent.change(form.getByLabelText('Label'), { target: { value: 'Accounts' } });
    expect(removeButton(form)).toBeEnabled();
    fireEvent.blur(form.getByLabelText('Label'));
    fireEvent.click(removeButton(form)!);
    await screen.findByRole('dialog', { name: 'Remove Shop?' });
    const commands = vi.mocked(api.post).mock.calls.map(([url, body]) => [url.split('/').pop(), (body as { command: object }).command]);
    expect(commands.slice(1)).toEqual([['apply', expect.objectContaining({ flow_label: 'Accounts' })], ['preview', removalOf('shop')]]);
  });

  it('lists what goes, goes back, then removes with the fingerprint and reads again', async () => {
    const onReload = open(relayed, { effects: {
      removed: ['qa', 'prod', 'prod'], links: 2, rules: ['One', 'Two', 'Three', 'Four', 'Five'], messages: ['Orders', 'Prices'], unfed: ['bi'], unused: ['crm'],
      emptied: [{ id: 'a', environment: 'qa', name: 'North' }, { id: 'b', environment: 'dev', name: null }],
    } });
    let dialog = await confirmation('ERP');
    expect(screen.getByRole('dialog', { name: 'Remove ERP?' })).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/interfaces/changes/preview', { command: removalOf('erp') });
    for (const line of [
      '3 configurations removed: Prod (2), QA',
      '2 network links will be removed.',
      '2 instances deleted because they would be empty: QA · North, Dev',
      'Left without an input: BI',
      'Left without an output: CRM',
      'Messages left without a destination: Orders, Prices',
      'Mapping rules to review:',
    ]) expect(dialog.getByText(line)).toBeInTheDocument();
    expect(dialog.getByText('One, Two, Three, Four, Five').closest('details')).not.toBeNull();
    expect(dialog.queryByText('This cannot be undone.')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Back' }));
    const form = within(await screen.findByRole('dialog', { name: 'ERP' }));
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(removeButton(form)!);
    dialog = within(await screen.findByRole('dialog', { name: 'Remove ERP?' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).toHaveBeenLastCalledWith('/interfaces/changes/apply', { command: removalOf('erp'), fingerprint: 'fp' });
    expect(onReload).toHaveBeenCalled();
    expect(vi.mocked(api.get).mock.calls.filter(([url]) => url.endsWith('/flow'))).toHaveLength(2);
  });

  it('asks even when nothing else goes, and says it cannot be undone', async () => {
    open(relayed, { effects: { rules: [] } });
    const dialog = await confirmation('Shop');
    expect(dialog.getByText('This cannot be undone.')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('removes a leg attached to a shared half-interface', async () => {
    open(relayed.map(l => l.id === 'shop' ? { ...l, shared_leg_id: 'half', shared_leg_name: 'Orders' } : l));
    const dialog = await confirmation('Shop');
    fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/interfaces/changes/apply',
      { command: removalOf('shop'), fingerprint: 'fp' }));
  });

  it('removes only the transfer chosen among the grouped ones', async () => {
    open(transfers);
    const form = await dialogFrom('SAP');
    fireEvent.mouseDown(form.getByRole('combobox', { name: 'Flow' }));
    fireEvent.click(await screen.findByRole('option', { name: 'SAP → Planon' }));
    fireEvent.click(removeButton(form)!);
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove SAP → Planon?' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/interfaces/changes/apply',
      { command: removalOf('planon'), fingerprint: 'fp' }));
  });

  it.each([
    [409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'The interface changed. Review the changes again.'],
    [400, 'INTERFACE_FLOW_LAST_END', 'An interface keeps at least one input and one output. Add another one first, or delete the interface.'],
  ])('returns to the window on a %i %s and says why', async (status, code, text) => {
    const onReload = open(relayed);
    const dialog = await confirmation('Shop');
    vi.mocked(api.post).mockRejectedValueOnce({ response: { status, data: { code, message: 'refused' } } });
    fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
    const form = within(await screen.findByRole('dialog', { name: 'Shop' }));
    expect(await form.findByRole('alert')).toHaveTextContent(text);
    expect(removeButton(form)).toBeEnabled();
    expect(onReload).not.toHaveBeenCalled();
  });
});
