import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import ApplicationDeleteButton from './ApplicationDeleteButton';

const del = vi.fn();
const post = vi.fn();
vi.mock('../../../api', () => ({ default: { delete: (...args: any[]) => del(...args), post: (...args: any[]) => post(...args) } }));

function renderButton() {
  const onDeleted = vi.fn();
  const onError = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={queryClient}>
        <KanapDialogProvider>
          <ApplicationDeleteButton applicationId="app-1" applicationName="Billing hub" onDeleted={onDeleted} onError={onError} />
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { onDeleted, onError, invalidate };
}

async function openConfirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Delete Billing hub?')).toBeInTheDocument();
  expect(within(dialog).getByText('Deleted with it: 2 deployments and its links to other records. This cannot be undone.')).toBeInTheDocument();
  return dialog;
}

describe('ApplicationDeleteButton', () => {
  beforeEach(() => {
    del.mockReset();
    post.mockReset();
    post.mockResolvedValue({ data: { refused: [], removes: [{ type: 'app_instances', total: 2 }] } });
  });

  it('asks the check first: with interfaces, the refusal and why with Close only, and no delete', async () => {
    post.mockResolvedValue({
      data: { refused: [{ id: 'app-1', name: 'Billing hub', code: 'APPLICATION_HAS_INTERFACES', usages: [{ type: 'interfaces', total: 2 }] }], removes: [] },
    });
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(post).toHaveBeenCalledWith('/applications/delete-check', { ids: ['app-1'] });
    expect(within(dialog).getByText('Delete Billing hub?')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('2 interfaces use this application. Disable the application or update the interfaces to stop using it.');
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent).filter(Boolean)).toEqual(['Close']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(del).not.toHaveBeenCalled();
  });

  it('names the description and counts the deployments and managed documents that go with the application, in one list', async () => {
    post.mockResolvedValue({ data: { refused: [], removes: [{ type: 'descriptions', total: 1 }, { type: 'app_instances', total: 2 }, { type: 'documents', total: 1 }] } });
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/^Deleted with it: its description, 2 deployments, 1 document,? and its links to other records\. This cannot be undone\.$/)).toBeInTheDocument();
  });

  it('names only the links, as the list does, when the check answers that nothing else goes', async () => {
    post.mockResolvedValue({ data: { refused: [], removes: [] } });
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete Billing hub?')).toBeInTheDocument();
    expect(within(dialog).getByText('Its links to other records are deleted with it. This cannot be undone.')).toBeInTheDocument();
  });

  it('names the deployments and the links, as the list does, when the check fails, the delete still refusing what it must', async () => {
    post.mockRejectedValue(new Error('offline'));
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Its deployments and its links to other records are deleted with it. This cannot be undone.')).toBeInTheDocument();
  });

  it('deletes the application after confirmation, refreshes the list and hands back', async () => {
    del.mockResolvedValue({ data: undefined });
    const { onDeleted, onError, invalidate } = renderButton();

    const dialog = await openConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(del).toHaveBeenCalledWith('/applications/app-1');
    expect(invalidate).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is cancelled', async () => {
    const { onDeleted } = renderButton();

    const dialog = await openConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(del).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('reports a failed delete in the interface language and stays on the page', async () => {
    del.mockRejectedValue({ response: { status: 404, data: { code: 'not_found', message: 'Application not found' } } });
    const { onDeleted, onError } = renderButton();

    const dialog = await openConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith('This item no longer exists. Reload the page to see the current list.'));
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });
});
