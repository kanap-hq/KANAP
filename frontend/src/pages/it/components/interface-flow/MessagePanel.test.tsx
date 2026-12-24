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
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: ' Update ' } });
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const command = { operation: 'edit_message', interface_id: 'int', change: { action: 'create', name: 'Update',
      route: { output_leg_id: output, interface_instance_id: 'qa' } } };
    expect(api.post).toHaveBeenNthCalledWith(1, '/interfaces/changes/preview', { command });
    expect(api.post).toHaveBeenNthCalledWith(2, '/interfaces/changes/apply', { command, fingerprint: 'review' });
    expect(onOpen).not.toHaveBeenCalled();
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

  it('deletes a message without rules after saying its routes, and keeps one that holds rules', async () => {
    const show = (message: Messages['items'][number]) => {
      const onApplied = vi.fn();
      render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MessageDialog interfaceId="int" catalog={catalog} action="delete" message={message} onClose={vi.fn()} onApplied={onApplied} />
        </KanapDialogProvider>
      </ThemeProvider></QueryClientProvider>);
      return onApplied;
    };
    vi.mocked(api.post).mockResolvedValueOnce({ data: { fingerprint: 'review' } }).mockResolvedValueOnce({ data: { message_id: null } });
    const onApplied = show(items[0]);
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete Order?' }));
    expect(dialog.getByText('This message is linked to 1 route. It leaves it.')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete anyway' }));
    const command = { operation: 'edit_message', interface_id: 'int', change: { action: 'delete', message_id: 'Order' } };
    await waitFor(() => expect(api.post).toHaveBeenNthCalledWith(2, '/interfaces/changes/apply', { command, fingerprint: 'review' }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(''));
    cleanup();
    vi.mocked(api.post).mockClear();
    show(items[1]);
    const kept = within(await screen.findByRole('dialog', { name: 'Delete Cancellation?' }));
    expect(kept.getByText('This message holds 2 rules. Delete them first.')).toBeVisible();
    expect(kept.queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
});
