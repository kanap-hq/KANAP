import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import AdminTenantsPage from './AdminTenantsPage';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { NotifyProvider } from '../../components/notify/NotifyProvider';

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock('../../components/PageHeader', () => ({
  default: ({ title }: { title: string }) => <div>{title}</div>,
}));

const TENANT_ID = 'tenant-1';

function tenant(plan: Record<string, unknown>) {
  return {
    id: TENANT_ID,
    slug: 'demo',
    name: 'Demo company',
    status: 'active',
    is_system_tenant: false,
    created_at: '2026-09-01T10:00:00.000Z',
    updated_at: '2026-09-20T10:00:00.000Z',
    stats: {
      companies: 1, headcount: 10, departments: 2, suppliers: 3, opexEntries: 4, capexEntries: 5,
      users: { total: 2, enabled: 2 },
    },
    plan: {
      plan_name: 'Trial',
      seat_limit: null,
      seats_used: 2,
      active_seats: 0,
      subscription_type: 'monthly',
      payment_mode: 'card',
      next_payment_at: null,
      status: 'trialing',
      trial_end: '2026-09-15T08:30:00.000Z',
      stripe_subscription_id: null,
      ...plan,
    },
  };
}

const expiredTrial = tenant({});
const internal = tenant({
  plan_name: 'Internal',
  status: 'active',
  trial_end: null,
  payment_mode: 'bank_transfer',
});

let current: ReturnType<typeof tenant>;

function renderPage(mode: 'light' | 'dark' = 'light') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <QueryClientProvider client={client}>
        <NotifyProvider>
          <KanapDialogProvider>
            <AdminTenantsPage />
          </KanapDialogProvider>
        </NotifyProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { invalidate };
}

async function openDetail() {
  fireEvent.click(await screen.findByRole('button', { name: 'View' }));
  await screen.findByText('Tenant detail');
  await screen.findByRole('button', { name: 'Save plan' });
}

describe('AdminTenantsPage internal tenant', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    current = expiredTrial;
    (api.get as any).mockImplementation((url: string) => {
      if (url === '/admin/tenants') return Promise.resolve({ data: { items: [current], total: 1, page: 1, limit: 10 } });
      if (url === `/admin/tenants/${TENANT_ID}`) return Promise.resolve({ data: current });
      throw new Error(`Unexpected GET ${url}`);
    });
  });

  it.each(['light', 'dark'] as const)('separates the rows of the list with the border of the theme (%s)', async (mode) => {
    renderPage(mode);
    const cell = (await screen.findByText('Demo company')).closest('td')!;
    const separator = document.createElement('div');
    separator.style.color = createAppTheme(mode).palette.kanap.border.default;
    expect(getComputedStyle(cell).borderBottomColor).toBe(separator.style.color);
  });

  it('marks the tenant as internal after confirmation and refreshes it', async () => {
    (api.post as any).mockImplementation((url: string) => {
      current = internal;
      return Promise.resolve({ data: internal, url });
    });
    const { invalidate } = renderPage();
    await openDetail();

    fireEvent.click(screen.getByRole('button', { name: 'Mark as internal tenant' }));
    const title = await screen.findByText('Mark as internal tenant?');
    const confirm = within(title.closest('[role="dialog"]') as HTMLElement);
    expect(confirm.getByText(/Nothing is sent to Stripe/)).toBeInTheDocument();
    fireEvent.click(confirm.getByRole('button', { name: 'Mark as internal' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/admin/tenants/${TENANT_ID}/mark-internal`));
    expect(await screen.findByText('Tenant marked as internal.')).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin-tenants'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin-tenant', TENANT_ID] });
    expect(await screen.findByText('This tenant is already internal.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as internal tenant' })).not.toBeInTheDocument();
  });

  it('does not call the API when the confirmation is cancelled', async () => {
    renderPage();
    await openDetail();

    fireEvent.click(screen.getByRole('button', { name: 'Mark as internal tenant' }));
    const title = await screen.findByText('Mark as internal tenant?');
    fireEvent.click(within(title.closest('[role="dialog"]') as HTMLElement).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Mark as internal tenant?')).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();
  });

  it('offers no action on a tenant that is already internal', async () => {
    current = internal;
    renderPage();
    await openDetail();
    expect(await screen.findByText('This tenant is already internal.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as internal tenant' })).not.toBeInTheDocument();
  });

  it('hides the action on a tenant with a Stripe subscription', async () => {
    current = tenant({ plan_name: 'Hosted KANAP', status: 'active', stripe_subscription_id: 'sub_123' });
    renderPage();
    await openDetail();
    expect(await screen.findByText('This tenant has a Stripe subscription, so it cannot become internal.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as internal tenant' })).not.toBeInTheDocument();
  });

  it('has no seat limit, sends none, and leaves status and trial end alone when they are not edited', async () => {
    current = tenant({ seat_limit: 25, seats_used: 7 });
    (api.patch as any).mockResolvedValue({ data: current });
    renderPage();
    // The list counts the seats used, without a limit.
    const row = (await screen.findByText('Demo company')).closest('tr') as HTMLElement;
    expect(row).not.toHaveTextContent('/25');
    expect(row).not.toHaveTextContent('∞');
    expect(row).toHaveTextContent('7');
    await openDetail();

    expect(screen.queryByLabelText('Seat limit')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Active seats')).toBeInTheDocument();
    expect(screen.getByLabelText('Subscription status')).toHaveTextContent('Trial');
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    const [url, payload] = (api.patch as any).mock.calls[0];
    expect(url).toBe(`/admin/tenants/${TENANT_ID}/plan`);
    expect(payload).not.toHaveProperty('seat_limit');
    expect(payload).not.toHaveProperty('status');
    expect(payload).not.toHaveProperty('trial_end');
    expect(await screen.findByText('Plan updated.')).toBeInTheDocument();
  });

  it('sends the edited status', async () => {
    (api.patch as any).mockResolvedValue({ data: expiredTrial });
    renderPage();
    await openDetail();

    fireEvent.mouseDown(screen.getByLabelText('Subscription status'));
    fireEvent.click(await screen.findByRole('option', { name: 'Active' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    const [, payload] = (api.patch as any).mock.calls[0];
    expect(payload.status).toBe('active');
    expect(payload).not.toHaveProperty('trial_end');
  });
});

/** The confirmation that opened over the fiche, found by its title. */
async function confirmation(title: string) {
  const heading = await screen.findByText(title);
  return within(heading.closest('[role="dialog"]') as HTMLElement);
}

describe('AdminTenantsPage lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    current = tenant({});
    (api.get as any).mockImplementation((url: string) => {
      if (url === '/admin/tenants') return Promise.resolve({ data: { items: [current], total: 1, page: 1, limit: 10 } });
      if (url === `/admin/tenants/${TENANT_ID}`) return Promise.resolve({ data: current });
      throw new Error(`Unexpected GET ${url}`);
    });
  });

  it('freezes only once confirmed', async () => {
    (api.post as any).mockImplementation(() => {
      current = { ...tenant({}), status: 'frozen' };
      return Promise.resolve({ data: current });
    });
    renderPage();
    await openDetail();

    fireEvent.click(screen.getByRole('button', { name: 'Freeze' }));
    let dialog = await confirmation('Freeze Demo company?');
    expect(dialog.getByText(/data, users and subscription are kept/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Freeze Demo company?')).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Freeze' }));
    dialog = await confirmation('Freeze Demo company?');
    fireEvent.click(dialog.getByRole('button', { name: 'Freeze' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/admin/tenants/${TENANT_ID}/freeze`, {}));
    expect(await screen.findByText('Tenant frozen.')).toBeInTheDocument();
  });

  it('unfreezes only once confirmed', async () => {
    current = { ...tenant({}), status: 'frozen' };
    (api.post as any).mockImplementation(() => {
      current = tenant({});
      return Promise.resolve({ data: current });
    });
    renderPage();
    await openDetail();

    fireEvent.click(screen.getByRole('button', { name: 'Unfreeze' }));
    const dialog = await confirmation('Unfreeze Demo company?');
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Unfreeze' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/admin/tenants/${TENANT_ID}/unfreeze`));
  });

  it('deletes after the slug is typed and the deletion confirmed, then shows the purge report', async () => {
    (api.post as any).mockImplementation(() => {
      current = { ...tenant({}), status: 'deleted' };
      return Promise.resolve({ data: { tenant: current, purgeReport: [{ table: 'users', deleted: 2 }] } });
    });
    renderPage();
    await openDetail();

    const remove = screen.getByRole('button', { name: 'Delete tenant' });
    expect(remove).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Type the tenant slug to confirm'), { target: { value: 'demo' } });
    fireEvent.change(screen.getByLabelText('Reason (optional)'), { target: { value: 'Asked by the customer' } });
    fireEvent.click(remove);

    const dialog = await confirmation('Delete Demo company?');
    expect(dialog.getByText(/cannot be undone/)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete tenant' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/admin/tenants/${TENANT_ID}/delete`, {
      confirmSlug: 'demo',
      reason: 'Asked by the customer',
    }));
    expect(await screen.findByText('Deletion summary')).toBeInTheDocument();
    expect(screen.getByText('users')).toBeInTheDocument();
  });

  it('keeps a refusal in the fiche', async () => {
    (api.post as any).mockRejectedValue({ response: { status: 400, data: { message: 'Tenant already deleted' } } });
    renderPage();
    await openDetail();
    fireEvent.click(screen.getByRole('button', { name: 'Freeze' }));
    fireEvent.click((await confirmation('Freeze Demo company?')).getByRole('button', { name: 'Freeze' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tenant already deleted');
  });
});
