import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import Gestures from './InstanceGestures.fixture';
import { READ, choices, id } from './pathTestData';

// The real change hook and window; only the two calls of the interface model are simulated.
const get = vi.fn();
const api = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }));
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock('../../../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  previewInterfaceChange: api.preview,
  applyInterfaceChange: api.apply,
}));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ byField: { lifecycleStatus: [{ code: 'proposed', label: 'Proposed' }] }, labelFor: () => '' }),
}));

function renderTab() {
  get.mockImplementation((url: string, config?: { params?: Record<string, string> }) => Promise.resolve({
    data: url.endsWith('/binding-deployments') ? choices(config!.params!) : READ,
  }));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <Gestures interfaceId={id(99)} canManage />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const choiceCalls = () => get.mock.calls.filter(([url]) => String(url).endsWith('/binding-deployments')).length;
const interfaceReads = () => get.mock.calls.length - choiceCalls();
const TITLE = 'Transform · Prod · Sud';
async function fillTransform() {
  fireEvent.click(await screen.findByRole('button', { name: 'Actions on Prod · Sud' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Add a binding' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Add a binding' })).getByRole('button', { name: 'Transform' }));
  const dialog = await screen.findByRole('dialog', { name: TITLE });
  for (const name of ['Middleware · source', 'Middleware · target']) {
    fireEvent.mouseDown(await within(dialog).findByRole('combobox', { name }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'EAI Prod' }));
  }
  return dialog;
}

describe('InterfaceInstancesTab, composing a path with the change hook', { timeout: 20_000 }, () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    api.preview.mockReset();
    api.apply.mockReset();
  });
  afterEach(cleanup);

  it('closes the cell on a write that goes through, reads the interface and the deployments again', async () => {
    renderTab();
    const dialog = await fillTransform();
    const reads = interfaceReads();
    const asked = choiceCalls();
    api.apply.mockResolvedValue({ id: id(2) });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: TITLE })).toBeNull());
    expect(api.apply).toHaveBeenCalledWith(expect.objectContaining({ operation: 'create_binding', interface_instance_id: id(2) }), undefined);
    await waitFor(() => expect(interfaceReads()).toBeGreaterThan(reads));
    await fillTransform();
    expect(choiceCalls()).toBeGreaterThan(asked);
  });

  it('keeps what was typed under a refusal, and keeps both windows open while the write runs', async () => {
    renderTab();
    const dialog = await fillTransform();
    const blocker = { code: 'INTERFACE_PATH_DUPLICATE_CELL', message: 'This step already has a binding in this flow.', params: { binding: 'new:0' } };
    api.apply.mockRejectedValue({ response: { status: 400, data: { ...blocker, blockers: [blocker] } } });
    api.preview.mockResolvedValue({ command: {}, creates: [], removes: [], usages: [], signals: [], blockers: [blocker],
      gaps: { created: [], changed: [], removed: [] }, requires_confirmation: false, fingerprint: 'f' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const window = (await screen.findByText('This leg already has a binding in this instance.')).closest('[role="dialog"]') as HTMLElement;
    expect(window).not.toBe(dialog);
    expect(screen.queryByText('This step already has a binding in this flow.')).toBeNull();
    fireEvent.click(within(window).getByRole('button', { name: 'Cancel' }));
    // Back on the cell, as it was left.
    const kept = dialog;
    await waitFor(() => expect(within(kept).getByRole('combobox', { name: 'Middleware · source' })).toHaveTextContent('EAI Prod'));
    expect(within(kept).getByRole('combobox', { name: 'Middleware · target' })).toHaveTextContent('EAI Prod');

    api.apply.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(within(kept).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(2));
    fireEvent.keyDown(kept, { key: 'Escape' });
    fireEvent.click(within(kept).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: TITLE })).toBeInTheDocument();
  });
});
