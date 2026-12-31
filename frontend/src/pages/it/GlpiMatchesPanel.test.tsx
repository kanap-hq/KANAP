import '../../i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsAutosave } from '../../components/settings';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import { GlpiMatchesPanel } from './GlpiMatchesPanel';

const client = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
vi.mock('../../api/client', () => ({ api: client }));
vi.mock('../../ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ data: { surfaces: { settings: { available: true } } } }) }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { aiSettings: true } } }) }));
vi.mock('../../hooks/useLocationOptions', () => ({
  useLocationOptions: () => ({ data: [{ id: 'loc-1', name: 'Lyon' }, { id: 'loc-2', name: 'Two' }, { id: 'loc-3', name: 'Nice' }] }),
}));

const LAST = { status: 'success', trigger: 'manual', started_at: '2026-12-29T09:55:13Z', finished_at: '2026-12-29T09:55:16Z', applied: null, notices: [], error_code: null };
const GLPI = { connected: true, enabled: true, auto_sync: false, read_once: true, last: LAST };
const place = (name: string, site: object | null = null) => ({ place: name, servers: 3, asked: 0, asked_names: [], site, beside: null });
const PLACES = [
  place('Brest'),
  place('Lyon', { id: 'loc-1', name: 'Lyon', from: 'name', at: 'Lyon' }),
  place('Lyon > Room 2', { id: 'loc-1', name: 'Lyon', from: 'name', at: 'Lyon' }),
  place('Nice', { new_location: { name: 'Nice site', hosting_type: 'on_prem' }, name: 'Nice site', from: 'place', at: 'Nice' }),
  place('Nice > Room 1', { id: 'loc-3', name: 'Nice', from: 'above', at: 'Nice' }),
];
const serve = (glpi: object, items: object[] = []) => client.get.mockImplementation(async (url: string) => (url === '/inventory/places' ? { items } : glpi));

function Panel() {
  return <GlpiMatchesPanel autosave={useSettingsAutosave()} />;
}
function renderPanel() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider><MemoryRouter><Panel /></MemoryRouter></KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const row = (name: string) => screen.getAllByRole('cell', { name })[0].closest('tr')!;
const choices = async (name: string) => {
  fireEvent.mouseDown(within(row(name)).getByRole('combobox'));
  return within(await screen.findByRole('listbox')).getAllByRole('option');
};

describe('the matches of GLPI', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('lists each place with its servers, its location and how it was found', async () => {
    serve(GLPI, PLACES);
    renderPanel();
    await screen.findByRole('table');
    expect(screen.getAllByRole('row').slice(1).map((tr) => within(tr).getAllByRole('cell').map((cell) => cell.textContent!.replace('\u200b', '')))).toEqual([
      ['Brest', '3', 'No match'], ['Lyon', '3', 'LyonSame name'], ['Lyon > Room 2', '3', 'LyonFrom Lyon'],
      ['Nice', '3', 'Nice site (new)'], ['Nice > Room 1', '3', 'NiceAs Nice'],
    ]);
    expect(screen.getByText('3 seconds')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Inventory import' })).toHaveAttribute('href', '/it/inventory?source=glpi');
  });

  it('saves each choice at once, and takes one back', async () => {
    serve(GLPI, PLACES);
    client.put.mockResolvedValue({ items: [place('Brest', { id: 'loc-2', name: 'Two', from: 'place', at: 'Brest' }), ...PLACES.slice(1)] });
    renderPanel();
    await screen.findByRole('table');
    // Nothing to take back where nothing was chosen.
    expect((await choices('Lyon')).map((option) => option.textContent)).toEqual(['Lyon', 'Two', 'Nice']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());

    fireEvent.click((await choices('Brest')).find((option) => option.textContent === 'Two')!);
    await waitFor(() => expect(client.put.mock.calls).toEqual([['/inventory/glpi/places', { place: 'Brest', site: { location_id: 'loc-2' } }]]));
    await waitFor(() => expect(within(row('Brest')).getByRole('combobox')).toHaveTextContent('Two'));
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    client.put.mockResolvedValue({ items: PLACES });
    fireEvent.click((await choices('Brest')).find((option) => option.textContent === 'No match')!);
    await waitFor(() => expect(client.put).toHaveBeenLastCalledWith('/inventory/glpi/places', { place: 'Brest', site: null }));
    await waitFor(() => expect(within(row('Brest')).getByRole('combobox')).toHaveTextContent('No match'));
  });

  it('keeps the match it had when a choice is refused, and says so', async () => {
    serve(GLPI, PLACES);
    client.put.mockRejectedValue({ response: { status: 400, data: { message: 'Unknown location.' } } });
    renderPanel();
    await screen.findByRole('table');
    fireEvent.click((await choices('Brest')).find((option) => option.textContent === 'Two')!);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(within(row('Brest')).getByRole('combobox')).toHaveTextContent('No match');
  });

  it('says what to do before the first reading, and reads from here', async () => {
    serve({ ...GLPI, read_once: false, last: { ...LAST, status: 'never', trigger: null, started_at: null, finished_at: null } });
    client.post.mockResolvedValue({ ...GLPI, last: { ...LAST, status: 'running', finished_at: null } });
    renderPanel();
    expect(await screen.findByText('Matches appear here after the first reading of GLPI.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Read now' }));
    await waitFor(() => expect(client.post).toHaveBeenCalledWith('/inventory/glpi/read', {}));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Read now' })).toBeDisabled());
  });

  it('says that GLPI gives no location', async () => {
    serve(GLPI);
    renderPanel();
    expect(await screen.findByText(/^GLPI gives no location for your servers\./)).toBeInTheDocument();
  });

  it('leads to the connection while the inventory is not read', async () => {
    serve({ ...GLPI, enabled: false });
    renderPanel();
    expect(await screen.findByRole('link', { name: 'Open the integration settings' })).toHaveAttribute('href', '/admin/integrations');
    expect(client.get).not.toHaveBeenCalledWith('/inventory/places', expect.anything());
  });
});
