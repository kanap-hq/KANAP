import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api';
import { KanapDialogProvider } from '../components/design';
import { createAppTheme } from '../config/ThemeContext';
import UsersPage from './UsersPage';

const grid = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
const i18n = vi.hoisted(() => ({
  t: (key: string, options?: { count?: number; failed?: number }) => (options?.count === undefined ? key : `${key}|${options.count}|${options.failed ?? 0}`),
  i18n: { language: 'en', resolvedLanguage: 'en' },
}));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => i18n,
}));
vi.mock('../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme', oidcSignIn: null }) }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, tenantAuth: null, profile: { id: 'u-self' } }) }));
vi.mock('../api', () => ({ default: { get: vi.fn(async () => ({ data: { items: [] } })), post: vi.fn() } }));
vi.mock('../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('./users/UserDialog', () => ({ default: () => null }));
vi.mock('../components/ServerDataGrid', () => ({ default: (props: Record<string, any>) => { grid.props = props; return null; } }));
vi.mock('../components/csv/CsvExportDialog', () => ({ default: () => null }));
vi.mock('../components/csv/CsvImportDialog', () => ({ default: () => null }));
vi.mock('../components/DeleteSelectedButton', () => ({ default: () => null }));

const people = (count: number) => Array.from({ length: count }, (_, i) => ({
  id: `u-${i}`, email: `p${i}@example.test`, first_name: 'Person', last_name: String(i), status: 'contact',
}));

/** The page with `count` people ticked, and their invitation confirmed. */
async function inviteSelected(count: number) {
  const rows = people(count);
  const node = (data: { id: string }) => ({ id: data.id, listed: true, selected: true, isSelected() { return this.selected; }, setSelected(value: boolean) { this.selected = value; } });
  const nodes = rows.map(node);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider><MemoryRouter><UsersPage /></MemoryRouter></KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  act(() => {
    grid.props!.onGridApiReady({
      forEachNode: (visit: (node: unknown) => void) => nodes.filter((node) => node.listed).forEach(visit),
      getSelectedNodes: () => nodes.filter((node) => node.selected),
    });
    grid.props!.onSelectionChanged(rows);
  });
  fireEvent.click(screen.getByRole('button', { name: `users.actions.invite|${count}|0` }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'users.actions.sendInvite' }));
  return {
    filterOut: (id: string) => { nodes.find((one) => one.id === id)!.listed = false; },
    tick: (id: string) => { nodes.push(node({ id })); },
    stillSelected: () => nodes.filter((node) => node.selected).map((node) => node.id),
  };
}

const refusal = (status: number, code: string) => Object.assign(new Error(code), { response: { status, data: { code, message: code } } });

// Invite (n): one request a person, a few at a time, and what is left said by name.
describe('UsersPage, inviting the selected people', () => {
  beforeEach(() => { vi.mocked(api.post).mockReset(); });
  afterEach(cleanup);

  it('invites two hundred people, never more than a few requests at once', async () => {
    let open = 0;
    let most = 0;
    vi.mocked(api.post).mockImplementation(async () => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 0));
      open -= 1;
      return { data: {} };
    });
    await inviteSelected(200);
    expect(await screen.findByText('users.messages.inviteSuccess|200|0', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(new Set(vi.mocked(api.post).mock.calls.map(([url]) => url)).size).toBe(200);
    expect(most).toBeLessThanOrEqual(4);
  });

  it('stops at the limit, says how many left and who remains, and keeps those selected', async () => {
    let sent = 0;
    vi.mocked(api.post).mockImplementation(async () => {
      if (sent === 10) throw refusal(429, 'INVITATIONS_RATE_LIMITED');
      sent += 1;
      return { data: {} };
    });
    const { stillSelected } = await inviteSelected(30);
    expect(await screen.findByText('errors:INVITATIONS_RATE_LIMITED')).toBeInTheDocument();
    expect(screen.getByText('users.messages.invitePartialFail|10|20')).toBeInTheDocument();
    expect(screen.getByText('Person 29')).toBeInTheDocument();
    expect(screen.queryByText('Person 0')).not.toBeInTheDocument();
    expect(stillSelected()).toHaveLength(20);
    // The rest is not asked: at most the requests already on their way.
    expect(vi.mocked(api.post).mock.calls.length).toBeLessThanOrEqual(14);
  });

  it('unticks the people invited and nobody else, whatever the list shows once they are', async () => {
    let end = () => {};
    const sending = new Promise<void>((resolve) => { end = resolve; });
    vi.mocked(api.post).mockImplementation(async (url) => {
      await sending;
      if (url === '/users/u-1/invite') throw refusal(400, 'SOME_REFUSAL');
      return { data: {} };
    });
    const { filterOut, tick, stillSelected } = await inviteSelected(3);
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    filterOut('u-0');
    tick('u-later');
    end();
    expect(await screen.findByText('users.messages.invitePartialFail|2|1')).toBeInTheDocument();
    expect(stillSelected()).toEqual(['u-1', 'u-later']);
  });

  it('goes on after another failure, and says who is left and why', async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === '/users/u-1/invite') throw refusal(503, 'INVITATION_EMAIL_NOT_SENT');
      return { data: {} };
    });
    const { stillSelected } = await inviteSelected(3);
    expect(await screen.findByText('users.messages.invitePartialFail|2|1')).toBeInTheDocument();
    expect(screen.getByText('Person 1')).toBeInTheDocument();
    expect(screen.getByText('errors:INVITATION_EMAIL_NOT_SENT')).toBeInTheDocument();
    expect(screen.queryByText('errors:INVITATIONS_RATE_LIMITED')).not.toBeInTheDocument();
    await waitFor(() => expect(stillSelected()).toEqual(['u-1']));
  });
});
