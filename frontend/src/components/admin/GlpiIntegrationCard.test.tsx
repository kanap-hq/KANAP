import i18n from '../../i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GlpiIntegrationCard from './GlpiIntegrationCard';
import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../design';

vi.mock('../../api', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const inventory = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock('../../api/client', () => ({ api: inventory }));
vi.mock('../fields/LocationSelect', () => ({
  default: ({ value, label, pending, helperText, onChange }: { value: string | null; label: string; pending?: { name: string }; helperText?: string; onChange: (id: string | null) => void }) => (
    <div role="group" aria-label={label}>
      {value ?? pending?.name ?? 'none'} {helperText}
      <button type="button" onClick={() => onChange('loc-2')}>choose</button>
      <button type="button" onClick={() => onChange(null)}>empty</button>
    </div>
  ),
}));
const access = vi.hoisted(() => ({ infrastructure: true }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => access.infrastructure }) }));
const INVENTORY = { connected: true, enabled: false, auto_sync: false, read_once: false, last: { status: 'never', notices: [] } };

const SETTINGS = {
  chat_enabled: true,
  mcp_enabled: true,
  provider_source: 'builtin',
  glpi_enabled: true,
  glpi_url: 'https://glpi.example.com/',
  has_glpi_user_token: true,
  has_glpi_app_token: false,
  glpi_last_test: null as null | { ok: boolean; tested_at: string; code?: string; latency_ms?: number },
  has_llm_api_key: false,
  provider_secret_writable: true,
  provider_validation_errors: [],
  chat_ready: true,
  created_at: '2026-03-21T10:00:00.000Z',
  updated_at: '2026-03-21T10:00:00.000Z',
};

function mockSettings(settings: Partial<typeof SETTINGS> = {}) {
  (api.get as any).mockResolvedValue({
    data: { instance_features: {}, settings: { ...SETTINGS, ...settings }, available_providers: [] },
  });
}

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <KanapDialogProvider>
            <GlpiIntegrationCard />
          </KanapDialogProvider>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('GlpiIntegrationCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    access.infrastructure = true;
    inventory.get.mockResolvedValue(INVENTORY);
    inventory.put.mockImplementation(async (_url: string, body: object) => ({ ...INVENTORY, ...body }));
    mockSettings();
  });

  it('reads the inventory on request only, the automatic update after it, without touching the connection', async () => {
    renderCard();
    const reads = await screen.findByRole('checkbox', { name: 'Read the software inventory' });
    const auto = screen.getByRole('checkbox', { name: 'Update automatically' });
    expect(reads).not.toBeChecked();
    expect(auto).toBeDisabled();
    fireEvent.click(reads);
    fireEvent.click(auto);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(inventory.put).toHaveBeenCalledWith('/inventory/glpi', { enabled: true, auto_sync: true }));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('lists the places of GLPI with their locations, and saves each choice at once', async () => {
    const place = (name: string, site: object | null = null) => ({ place: name, servers: 3, asked: 0, asked_names: [], site, beside: null });
    const items = [
      place('Brest'), place('Lyon', { id: 'loc-1', name: 'Lyon', from: 'name', at: 'Lyon' }), place('Lyon > Room 2', { id: 'loc-1', name: 'Lyon', from: 'name', at: 'Lyon' }),
      place('Nice', { new_location: { name: 'Nice site', hosting_type: 'on_prem' }, name: 'Nice site', from: 'place', at: 'Nice' }), place('Nice > Room 1', { id: 'loc-3', name: 'Nice', from: 'above', at: 'Nice' }),
    ];
    inventory.get.mockImplementation(async (url: string) => (url === '/inventory/places' ? { items } : { ...INVENTORY, enabled: true }));
    inventory.put.mockResolvedValue({ items: [place('Brest', { id: 'loc-2', name: 'Two', from: 'place', at: 'Brest' }), ...items.slice(1)] });
    renderCard();
    const row = (name: string) => screen.getByRole('group', { name: `Location: ${name}` });
    await screen.findByRole('heading', { name: 'Locations in GLPI' });
    expect(['Brest', 'Lyon', 'Lyon > Room 2', 'Nice', 'Nice > Room 1'].map((name) => row(name).textContent!.replace('chooseempty', '').trim())).toEqual([
      'none', 'loc-1 Same name', 'loc-1 Name of Lyon', 'Nice site', 'loc-3 As Nice',
    ]);
    // Nothing to forget where nothing was chosen.
    fireEvent.click(within(row('Lyon')).getByRole('button', { name: 'empty' }));
    fireEvent.click(within(row('Brest')).getByRole('button', { name: 'choose' }));
    await waitFor(() => expect(inventory.put.mock.calls).toEqual([['/inventory/glpi/places', { place: 'Brest', site: { location_id: 'loc-2' } }]]));
    await waitFor(() => expect(row('Brest')).toHaveTextContent('loc-2'));
    fireEvent.click(within(row('Brest')).getByRole('button', { name: 'empty' }));
    await waitFor(() => expect(inventory.put).toHaveBeenLastCalledWith('/inventory/glpi/places', { place: 'Brest', site: null }));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows no inventory choice to a person who does not administer the infrastructure', async () => {
    access.infrastructure = false;
    renderCard();
    await screen.findByLabelText('GLPI URL');
    expect(screen.queryByRole('checkbox', { name: 'Read the software inventory' })).not.toBeInTheDocument();
    expect(inventory.get).not.toHaveBeenCalled();
  });

  it('shows the saved connection: last test, tokens as dots, where to find each value', async () => {
    mockSettings({ glpi_last_test: { ok: true, tested_at: '2026-10-15T10:42:00.000Z' } });
    renderCard();

    expect(await screen.findByText(/^Last test passed on 15 Oct 26 at /)).toBeInTheDocument();
    expect(screen.getByLabelText('GLPI URL')).toHaveValue('https://glpi.example.com/');
    expect(screen.getByLabelText('User token')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Replace User token' })).toBeInTheDocument();
    // No app token saved: an open field.
    expect(screen.getByLabelText('App token')).toBeEnabled();
    for (const name of [/Setup > General > API, Enable Rest API/, /Remote access keys/, /open the API client/]) {
      expect(screen.getByRole('img', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says after a reload what the last test said: the response time, or the cause', async () => {
    mockSettings({ glpi_last_test: { ok: true, tested_at: '2026-10-15T10:42:00.000Z', latency_ms: 41 } });
    renderCard();
    const passed = await screen.findByText(/^Last test passed on 15 Oct/);
    expect(within(passed).getByText(/answered in 41 ms/)).toBeInTheDocument();
  });

  it('says after a reload the cause of the last failed test, from its code', async () => {
    mockSettings({ glpi_last_test: { ok: false, tested_at: '2026-10-16T09:00:00.000Z', code: 'glpi_user_token_invalid' } });
    renderCard();
    const failed = await screen.findByText(/^Last test failed on 16 Oct/);
    expect(within(failed).getByText(/GLPI rejected the user token\./)).toBeInTheDocument();
  });

  it('keeps Test off until the address and the user token are there', async () => {
    mockSettings({ glpi_enabled: false, glpi_url: null as unknown as string, has_glpi_user_token: false });
    renderCard();
    await screen.findByLabelText('GLPI URL');
    const test = screen.getByRole('button', { name: 'Test' });
    expect(test).toBeDisabled();
    fireEvent.change(screen.getByLabelText('GLPI URL'), { target: { value: 'https://glpi.example.com' } });
    expect(test).toBeDisabled();
    // The application token is optional.
    fireEvent.change(screen.getByLabelText('App token'), { target: { value: 'typed-app' } });
    expect(test).toBeDisabled();
    fireEvent.change(screen.getByLabelText('User token'), { target: { value: 'typed-user' } });
    expect(test).toBeEnabled();
  });

  it('lets the saved application token go at a new address without blocking or marking an error', async () => {
    mockSettings({ has_glpi_app_token: true });
    renderCard();
    await screen.findByLabelText('GLPI URL');
    fireEvent.change(screen.getByLabelText('GLPI URL'), { target: { value: 'https://glpi2.example.com' } });
    fireEvent.change(screen.getByLabelText(/^User token/), { target: { value: 'typed-user' } });
    const appToken = screen.getByLabelText('App token');
    expect(appToken).not.toBeRequired();
    expect(appToken).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('The address changed: enter it again.')).not.toBeInTheDocument();
    expect(screen.getByText('The saved value is not sent to the new address. Enter it again to keep it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('says the cause of a failed test in the language of the screen, and keeps the values typed', async () => {
    (api.post as any).mockResolvedValue({
      data: {
        ok: false,
        code: 'glpi_user_token_invalid',
        message: 'GLPI rejected the user token.',
        latency_ms: null,
        tested_at: '2026-10-16T09:00:00.000Z',
        persisted: false,
      },
    });
    renderCard();
    await screen.findByLabelText('GLPI URL');
    fireEvent.click(screen.getByRole('button', { name: 'Replace User token' }));
    fireEvent.change(screen.getByLabelText('User token'), { target: { value: 'typed-token' } });
    try {
      await act(async () => { await i18n.changeLanguage('fr'); });
      fireEvent.click(screen.getByRole('button', { name: 'Tester' }));
      const failed = await screen.findByText(/^Dernier test échoué le 16 oct/);
      expect(within(failed).getByText(/· GLPI a refusé le jeton utilisateur\./)).toBeInTheDocument();
      expect(screen.queryByText('GLPI rejected the user token.')).toBeNull();
      expect((api.post as any).mock.calls[0][1]).toEqual({ glpi_url: 'https://glpi.example.com/', glpi_user_token: 'typed-token' });
      expect(screen.getByLabelText('Jeton utilisateur')).toHaveValue('typed-token');
      expect(api.get).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => { await i18n.changeLanguage('en'); });
    }
  });

  it('removes the connection when the address is emptied, after the same confirmation as the others', async () => {
    (api.patch as any).mockResolvedValue({ data: { settings: { ...SETTINGS, glpi_enabled: false, glpi_url: null, has_glpi_user_token: false } } });
    renderCard();
    await screen.findByLabelText('GLPI URL');
    fireEvent.change(screen.getByLabelText('GLPI URL'), { target: { value: ' ' } });
    expect(screen.getByRole('button', { name: 'Test' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Remove the GLPI connection?')).toBeInTheDocument();
    expect(screen.getByText('Its address and saved tokens are deleted, tickets can no longer be imported and the inventory is no longer read. Imported tickets stay, and so do the records and versions already written.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Remove the GLPI connection?')).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect((api.patch as any).mock.calls[0][1]).toEqual({ glpi_url: null });
  });

  it('tells a secret storage that cannot write', async () => {
    mockSettings({ provider_secret_writable: false });
    renderCard();
    expect(await screen.findByText('Secret storage is not configured on this instance.')).toBeInTheDocument();
  });
});
