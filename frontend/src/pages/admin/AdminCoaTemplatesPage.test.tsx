import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import AdminCoaTemplatesPage from './AdminCoaTemplatesPage';
import api from '../../api';

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../../components/PageHeader', () => ({
  default: ({ title, actions }: { title: string; actions?: React.ReactNode }) => <div><div>{title}</div>{actions}</div>,
}));

// The grid: its props, read by the spec (the refresh key, the selection callback).
const grid = vi.hoisted(() => ({ props: {} as Record<string, any> }));
vi.mock('../../components/ServerDataGrid', () => ({
  default: function GridStub(props: Record<string, any>) {
    grid.props = props;
    return <div data-testid="grid" />;
  },
}));

const TEMPLATE = {
  id: 'tpl-1',
  country_iso: 'FR',
  template_code: 'FR-PCG',
  template_name: 'Plan comptable général',
  version: '2026',
  is_global: false,
  loaded_by_default: false,
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <KanapDialogProvider>
          <AdminCoaTemplatesPage />
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  act(() => grid.props.onSelectionChanged([TEMPLATE]));
}

async function askDelete() {
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const title = await screen.findByText('Delete the template FR-PCG 2026?');
  return within(title.closest('[role="dialog"]') as HTMLElement);
}

describe('AdminCoaTemplatesPage', () => {
  beforeEach(() => {
    vi.mocked(api.delete).mockReset();
    vi.mocked(api.post).mockReset();
    grid.props = {};
  });

  it('deletes a template only once confirmed, then refreshes the list', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: null });
    renderPage();
    const refreshBefore = grid.props.refreshKey;

    let dialog = await askDelete();
    expect(dialog.getByText(/all its accounts are deleted/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete the template FR-PCG 2026?')).not.toBeInTheDocument());
    expect(api.delete).not.toHaveBeenCalled();

    dialog = await askDelete();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/admin/coa-templates/tpl-1'));
    await waitFor(() => expect(grid.props.refreshKey).toBe(refreshBefore + 1));
  });

  it('shows the refusal when the server does not delete the template', async () => {
    vi.mocked(api.delete).mockRejectedValue({ response: { status: 404, data: { message: 'Template not found' } } });
    renderPage();
    const refreshBefore = grid.props.refreshKey;

    fireEvent.click((await askDelete()).getByRole('button', { name: 'Delete' }));
    const title = await screen.findByText('Template FR-PCG 2026 not deleted');
    expect(within(title.closest('[role="dialog"]') as HTMLElement).getByText('Template not found')).toBeInTheDocument();
    expect(grid.props.refreshKey).toBe(refreshBefore);
  });

  it('creates a template in the common dialog and keeps a refusal in it', async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 409, data: { message: 'Template already exists' } } });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    const title = await screen.findByText('New CoA template');
    const dialog = within(title.closest('[role="dialog"]') as HTMLElement);
    fireEvent.change(dialog.getByLabelText(/^Code/), { target: { value: 'IFRS' } });
    fireEvent.change(dialog.getByLabelText(/^Name/), { target: { value: 'IFRS accounts' } });
    fireEvent.change(dialog.getByLabelText(/^Version/), { target: { value: '2026' } });
    fireEvent.click(dialog.getByText('Save'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/coa-templates', expect.objectContaining({ template_code: 'IFRS', is_global: true })));
    expect(await dialog.findByText('Template already exists')).toBeInTheDocument();
  });
});
