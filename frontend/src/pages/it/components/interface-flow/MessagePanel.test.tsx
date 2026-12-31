import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../../components/design';
import { messageSelection, messagesOf, type Messages } from './flow';
import MessagePanel, { MessageDialog } from './MessagePanel';
import api from '../../../../api';
import '../../../../i18n';

vi.mock('../../../../api', () => ({ default: { post: vi.fn() } }));

const output = 'out';
const items = ['Order', 'Cancellation'].map((name, i) => ({ id: name, name, revision_number: 1, rule_count: i * 2 }));
const catalog: Messages = {
  items,
  links: [
    { output_leg_id: output, interface_instance_id: null, mapping_set_id: 'Order' },
    { output_leg_id: 'other', interface_instance_id: null, mapping_set_id: 'Cancellation' },
    { output_leg_id: output, interface_instance_id: 'qa', mapping_set_id: null },
  ],
};

function panel(instanceId: string, canManage = true) {
  const onOpen = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
    <KanapDialogProvider>
      <MessagePanel interfaceId="int" outputId={output} instanceId={instanceId} catalog={catalog}
        canManage={canManage} onOpen={onOpen} />
    </KanapDialogProvider>
  </ThemeProvider></QueryClientProvider>);
  return onOpen;
}

describe('Delivery messages', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('distinguishes a local empty list, inheritance and another destination', () => {
    expect(messageSelection(catalog, output, 'qa')).toEqual({ selected: [], inherited: false, available: items });
    expect(messageSelection(catalog, output, 'prod')).toEqual({ selected: [items[0]], inherited: true, available: [items[1]] });
  });

  it('lists the messages of a box once each, as its instance sends them', () => {
    const names = (outputs: string[], instance?: string) => messagesOf(catalog, outputs, instance).map(m => m.name);
    expect(names(['other', output])).toEqual(['Order', 'Cancellation']);
    expect(names(['other', output], 'qa')).toEqual(['Cancellation']);
    expect(names(['none'])).toEqual([]);
  });

  it('tells apart two destinations of the same name by their source', () => {
    const flow = (id: string, source_name: string, target_name: string) => ({ id, leg_type: 'direct', source_name, target_name });
    render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <MessageDialog interfaceId="int" catalog={catalog} action="create" onClose={vi.fn()} onApplied={vi.fn()}
          graph={{ legs: [flow('a', 'Shop', 'Sage'), flow('b', 'CRM', 'Sage'), flow('c', 'Shop', 'BI')] } as never} />
      </KanapDialogProvider>
    </ThemeProvider></QueryClientProvider>);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Destination in the flow' }));
    expect(screen.getAllByRole('option').slice(1).map((option) => option.textContent)).toEqual(['Shop → Sage', 'CRM → Sage', 'BI']);
  });

  it('lets a reader open a message without rules and never edits the local list', () => {
    const onOpen = panel('prod', false);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /View mapping .* Order/ }));
    expect(onOpen).toHaveBeenCalledWith('Order');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('previews and confirms the message and local route in a single command', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { fingerprint: 'review' } })
      .mockResolvedValueOnce({ data: { message_id: 'new' } });
    const onOpen = panel('qa');
    fireEvent.click(screen.getByRole('button', { name: 'Create a message' }));
    const dialog = within(await screen.findByRole('dialog'));
    const save = dialog.getByRole('button', { name: 'Create and link' });
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'order' } });
    expect(save).toBeDisabled();
    expect(dialog.getByText('A message is already named order on this interface.')).toBeVisible();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'DEFAULT' } });
    expect(save).toBeDisabled();
    expect(dialog.getByText('A message is already named DEFAULT on this interface.')).toBeVisible();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: ' Update ' } });
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const command = { operation: 'edit_message', interface_id: 'int', change: { action: 'create', name: 'Update',
      route: { output_leg_id: output, interface_instance_id: 'qa' } } };
    expect(api.post).toHaveBeenNthCalledWith(1, '/interfaces/changes/preview', { command });
    expect(api.post).toHaveBeenNthCalledWith(2, '/interfaces/changes/apply', { command, fingerprint: 'review' });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('lets a message that has the reserved name be renamed', () => {
    const kept = { ...items[0], id: 'kept', name: 'default' };
    render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <MessageDialog interfaceId="int" catalog={{ items: [kept], links: [] }} action="rename" message={kept} onClose={vi.fn()} onApplied={vi.fn()} />
      </KanapDialogProvider>
    </ThemeProvider></QueryClientProvider>);
    const name = screen.getByRole('textbox');
    expect(name).not.toBeInvalid();
    fireEvent.change(name, { target: { value: 'Returns' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('counts the rules of an output only when every rule names its output', async () => {
    const graph = { middleware: [], deliveries: [], contributions: [], legs: [
      { id: output, leg_type: 'load', target_name: 'Sage' }, { id: 'other', leg_type: 'load', target_name: 'BI' }] } as never;
    const shown = async (counts: [number, number]) => {
      vi.mocked(api.post).mockResolvedValueOnce({ data: { fingerprint: 'review', rule_count: 2, effects: [], groups: [], jobs: [],
        outputs: [{ leg_id: output, rule_count: counts[0], instance_ids: ['prod'] }, { leg_id: 'other', rule_count: counts[1], instance_ids: [] }] } });
      render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MessageDialog interfaceId="int" catalog={catalog} action="delete" message={items[1]} graph={graph}
            bindings={[{ interface_instance_id: 'prod', interface_leg_id: output, environment: 'prod' }] as never} onClose={vi.fn()} onApplied={vi.fn()} />
        </KanapDialogProvider>
      </ThemeProvider></QueryClientProvider>);
      const dialog = await screen.findByRole('dialog');
      await within(dialog).findByText(/Its 2 mapping rules are deleted with it/);
      const text = dialog.textContent ?? '';
      cleanup();
      return text;
    };
    // Rules written before their fields named an output: the total only.
    for (const counts of [[0, 0], [1, 0]] as Array<[number, number]>) {
      const text = await shown(counts);
      expect(text).toContain('Sage1 instance affected (Prod)');
      expect(text).not.toMatch(/\d rules?(?! are)/);
    }
    expect(await shown([2, 0])).toContain('Sage2 rules1 instance affected (Prod)');
  });

  it('returns to the list of the flow from the words that say the instance has its own', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { fingerprint: 'review' } }).mockResolvedValueOnce({ data: { message_id: null } });
    panel('qa');
    expect(screen.getByText('List specific to this instance')).toBeVisible();
    const back = screen.getByRole('button', { name: "Return to the flow's list" });
    fireEvent.mouseOver(back);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Order');
    fireEvent.click(back);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Use flow messages' })).getByRole('button', { name: 'Save' }));
    const command = { operation: 'edit_message', interface_id: 'int', change: { action: 'inherit',
      route: { output_leg_id: output, interface_instance_id: 'qa' } } };
    await waitFor(() => expect(api.post).toHaveBeenNthCalledWith(2, '/interfaces/changes/apply', { command, fingerprint: 'review' }));
    cleanup();
    panel('qa', false);
    expect(screen.getByText('List specific to this instance')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    panel('prod');
    expect(screen.getByText('Same as Flow')).toBeVisible();
    expect(screen.queryByRole('button', { name: "Return to the flow's list" })).toBeNull();
  });

  it('deletes a message in one confirmation, after what each output loses with its rules', async () => {
    const graph = { middleware: [], deliveries: [], contributions: [], legs: [
      { id: 'in', leg_type: 'extract', source_name: 'Shop' }, { id: output, leg_type: 'load', target_name: 'Sage' }] } as never;
    const show = async (message: Messages['items'][number]) => {
      const onApplied = vi.fn();
      render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MessageDialog interfaceId="int" catalog={catalog} action="delete" message={message} graph={graph}
            bindings={[{ interface_instance_id: 'prod', interface_leg_id: output, environment: 'prod' }] as never}
            onClose={vi.fn()} onApplied={onApplied} />
        </KanapDialogProvider>
      </ThemeProvider></QueryClientProvider>);
      return { onApplied, dialog: within(await screen.findByRole('dialog', { name: `Delete ${message.name}?` })) };
    };
    const command = (message_id: string) => ({ operation: 'edit_message', interface_id: 'int', change: { action: 'delete', message_id } });
    vi.mocked(api.post).mockResolvedValueOnce({ data: { fingerprint: 'review', rule_count: 0, outputs: [], effects: [], groups: [{ id: 'g', title: 'Delivery address' }, { id: 'h', title: 'Totals' }],
      jobs: [{ id: 'j', name: 'Nightly orders' }] } })
      .mockResolvedValueOnce({ data: { message_id: null } });
    const bare = await show(items[0]);
    expect(await bare.dialog.findByText('This message is linked to 1 flow. It leaves it.')).toBeVisible();
    expect(bare.dialog.getByText('Groups deleted with it: Delivery address, Totals')).toBeVisible();
    expect(bare.dialog.getByText('Jobs no longer linked to this message: Nightly orders')).toBeVisible();
    fireEvent.click(bare.dialog.getByRole('button', { name: 'Delete anyway' }));
    await waitFor(() => expect(api.post).toHaveBeenNthCalledWith(2, '/interfaces/changes/apply', { command: command('Order'), fingerprint: 'review' }));
    await waitFor(() => expect(bare.onApplied).toHaveBeenCalledWith(''));
    cleanup();
    vi.mocked(api.post).mockReset();

    const loss = (fingerprint: string, rule_count: number) => ({ data: { fingerprint, rule_count, outputs: [{ leg_id: output, rule_count, instance_ids: ['prod'] }], groups: [], jobs: [],
      effects: [{ instance_id: null, added: [], review: [{ input_leg_id: 'in', output_leg_id: output }] }] } });
    vi.mocked(api.post).mockResolvedValueOnce(loss('first', 2))
      .mockRejectedValueOnce({ response: { status: 409, data: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' } } })
      .mockResolvedValueOnce(loss('second', 3)).mockResolvedValueOnce({ data: { message_id: null } });
    const { dialog, onApplied } = await show(items[1]);
    expect(await dialog.findByText(/Its 2 mapping rules are deleted with it/)).toBeVisible();
    expect(dialog.getByText('Sage')).toBeVisible();
    expect(dialog.getByText('1 instance affected (Prod)')).toBeVisible();
    expect(dialog.getByText('Contribution removed · Shop → Sage')).toBeVisible();
    // A change made meanwhile is shown before a new confirmation.
    fireEvent.click(dialog.getByRole('button', { name: 'Delete anyway' }));
    expect(await dialog.findByText(/Its 3 mapping rules/)).toBeVisible();
    expect(onApplied).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete anyway' }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/interfaces/changes/apply', { command: command('Cancellation'), fingerprint: 'second' }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(''));
  });
});
