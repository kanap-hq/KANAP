import React from 'react';
import i18n from '../../i18n';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { KanapDialogProvider } from '../../components/design';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveStatus } from '../../components/design/SaveStatus';
import { useSettingsAutosave } from '../../components/settings';
import { NetboxSyncPanel } from './NetboxSyncPage';
import { createAppTheme } from '../../config/ThemeContext';
import { api as apiClient } from '../../api/client';

vi.mock('../../api/client', () => {
  const get = vi.fn();
  return {
    api: {
      get,
      // The asset picker goes through `assetsApi.list`, which delegates to `get`.
      paginated: (url: string, params?: unknown) => get(url, { params }),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
    },
  };
});

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true }),
}));
const enumLabels = vi.hoisted(() => ({ serverKind: {} as Record<string, string> }));
const enumOptions = vi.hoisted(() => {
  const labelFor = (field: string, code?: string | null) => {
    if (!code) return '';
    if (field === 'serverKind' && enumLabels.serverKind[code]) return enumLabels.serverKind[code];
    return code;
  };
  return { settings: null, byField: {}, labelFor, entityName: () => '' };
});
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => enumOptions }));

const STATUS = {
  configured: true,
  enabled: true,
  auto_sync: false,
  sync: {
    status: 'success',
    trigger: 'manual',
    started_at: '2026-09-19T08:00:00.000Z',
    finished_at: '2026-09-19T08:00:12.000Z',
    duration_ms: 12000,
    counts: { create: 2, update: 3, unchanged: 10, ambiguous: 1, skipped: 4, missing: 1, error: 0 },
    error: null,
  },
  records: { linked: 10, ambiguous: 1, missing: 1, ignored: 2, error: 0 },
};

const MAPPING_OPTIONS = {
  roles: [
    // Reserved row the backend synthesises for VMs: counts VMs, label is translated here.
    { slug: 'kanap:virtual-machines', name: 'Virtual machines', device_count: 0, vm_count: 11 },
    { slug: 'switch', name: 'Switch', device_count: 6, vm_count: 0 },
    { slug: 'pdu', name: 'PDU', device_count: 1, vm_count: 0 },
  ],
  sites: [{ slug: 'gouda', name: 'Gouda Server Room', device_count: 4, vm_count: 2 }],
  // Platforms are matched too, but they never filter the import.
  platforms: [
    { slug: 'debian-12', name: 'Debian 12', device_count: 2, vm_count: 5 },
    { slug: 'photon', name: 'Photon OS', device_count: 3, vm_count: 0 },
  ],
  asset_kinds: [{ code: 'virtual_machine', label: 'Virtual machine' }, { code: 'network_switch', label: 'Network switch' }],
  locations: [{ id: 'loc-1', name: 'Gouda Server Room' }],
  operating_systems: [
    { code: 'Debian 12 (bookworm)', label: 'Debian 12 (bookworm)' },
    { code: 'Windows Server 2022', label: 'Windows Server 2022' },
  ],
  role_map: { 'kanap:virtual-machines': 'virtual_machine' },
  site_map: {},
  os_map: { photon: 'Windows Server 2022' },
  suggested_role_map: { switch: 'network_switch' },
  suggested_site_map: {},
  suggested_os_map: {},
};

/** Netbox is less precise than KANAP, so the platform comes with a suggestion. */
const MAPPING_OPTIONS_WITH_OS_SUGGESTION = {
  ...MAPPING_OPTIONS,
  suggested_os_map: { 'debian-12': 'Debian 12 (bookworm)' },
};

/** The settings page: it holds the autosave, and another of its tabs takes the panel away. */
function Settings() {
  const autosave = useSettingsAutosave();
  const [shown, setShown] = React.useState(true);
  const { pathname, search } = useLocation();
  return (
    <>
      <SaveStatus status={autosave.status} />
      {shown && <NetboxSyncPanel autosave={autosave} />}
      <button type="button" onClick={() => setShown(!shown)}>{shown ? 'Another tab' : 'Netbox tab'}</button>
      <div data-testid="location">{`${pathname}${search}`}</div>
    </>
  );
}

function renderPage(initialPath = '/it/settings/netbox') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[initialPath]}>
            <Settings />
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('NetboxSyncPanel', () => {
  beforeEach(() => {
    enumLabels.serverKind = {};
    vi.clearAllMocks();
    (apiClient.get as any).mockImplementation((url: string, config?: any) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') return Promise.resolve(MAPPING_OPTIONS);
      throw new Error(`Unexpected GET ${url}`);
    });
  });

  it('translates a failed synchronisation and keeps a message stored without a code', async () => {
    await i18n.changeLanguage('fr');
    const english = 'The synchronisation could not finish. Check the Netbox connection, then try again.';
    const french = 'La synchronisation n\'a pas pu se terminer. Vérifiez la connexion Netbox, puis réessayez.';
    try {
      (apiClient.get as any).mockImplementation((url: string) => {
        if (url === '/netbox/status') {
          return Promise.resolve({
            ...STATUS,
            sync: { ...STATUS.sync, status: 'failure', counts: null, error: english, error_code: 'netbox_sync_failed' },
          });
        }
        throw new Error(`Unexpected GET ${url}`);
      });

      renderPage();
      expect(await screen.findByText(french)).toBeInTheDocument();
      expect(screen.queryByText(english)).not.toBeInTheDocument();

      cleanup();
      (apiClient.get as any).mockImplementation((url: string) => {
        if (url === '/netbox/status') {
          return Promise.resolve({
            ...STATUS,
            sync: {
              ...STATUS.sync,
              status: 'failure',
              counts: null,
              error: 'Netbox refused the request for /api/dcim/devices/ (HTTP 500).',
            },
          });
        }
        throw new Error(`Unexpected GET ${url}`);
      });

      renderPage();
      expect(await screen.findByText('Netbox refused the request for /api/dcim/devices/ (HTTP 500).')).toBeInTheDocument();
      expect(screen.queryByText(french)).not.toBeInTheDocument();
    } finally {
      cleanup();
      await i18n.changeLanguage('en');
    }
  });

  it('translates an interrupted synchronisation', async () => {
    await i18n.changeLanguage('fr');
    const english = 'The previous synchronisation stopped without finishing. Start a new one.';
    const french = 'La synchronisation précédente s\'est arrêtée sans se terminer. Lancez-en une nouvelle.';
    try {
      (apiClient.get as any).mockImplementation((url: string) => {
        if (url === '/netbox/status') {
          return Promise.resolve({
            ...STATUS,
            sync: {
              ...STATUS.sync,
              status: 'failure',
              counts: null,
              error: english,
              error_code: 'netbox_sync_interrupted',
            },
          });
        }
        throw new Error(`Unexpected GET ${url}`);
      });

      renderPage();
      expect(await screen.findByText(french)).toBeInTheDocument();
      expect(screen.queryByText(english)).not.toBeInTheDocument();
    } finally {
      cleanup();
      await i18n.changeLanguage('en');
    }
  });

  it('shows a compact line and a settings link when Netbox is not configured', async () => {
    (apiClient.get as any).mockResolvedValue({ ...STATUS, configured: false });

    renderPage();

    expect(await screen.findByText('Netbox is not connected yet.')).toBeInTheDocument();
    expect(screen.getByText('Open the integration settings')).toBeInTheDocument();
    expect(screen.queryByText('Synchronise now')).not.toBeInTheDocument();
  });

  it('leads to the review, where the objects are, and sends the former links to a list there', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Synchronise now' })).toHaveAttribute('href', '/it/inventory?source=netbox');
    cleanup();
    renderPage('/it/settings/netbox?state=linked');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/it/inventory?source=netbox&list=linked'));
  });

  it('says that objects wait for a review and hold the automatic runs', async () => {
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve({ ...STATUS, review_pending: 830 });
      return Promise.resolve(MAPPING_OPTIONS);
    });
    renderPage();
    expect(await screen.findByText('830 objects are still waiting for review. Automatic synchronisation is on hold until they are reviewed.')).toBeInTheDocument();
  });

  it('counts mapping rows as devices or virtual machines and translates the reserved row', async () => {
    (apiClient.get as any).mockImplementation((url: string, config?: any) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') return Promise.resolve(MAPPING_OPTIONS);
      throw new Error(`Unexpected GET ${url}`);
    });

    renderPage();

    // Reserved row: our label, not the backend's, and counted in virtual machines.
    expect(await screen.findByText('Virtual machines')).toBeInTheDocument();
    expect(screen.getByText('11 virtual machines')).toBeInTheDocument();
    // Real roles only ever count devices.
    expect(screen.getByText('6 devices')).toBeInTheDocument();
    expect(screen.getByText('1 device')).toBeInTheDocument();
    // A site can hold both.
    expect(screen.getByText('4 devices · 2 virtual machines')).toBeInTheDocument();
    // No catalog loaded: the select keeps the label the mapping endpoint sent.
    expect(screen.getByRole('combobox', { name: 'Virtual machines' })).toHaveTextContent('Virtual machine');
    // An unsaved label match is flagged as a suggestion.
    expect(screen.getByText('Suggested')).toBeInTheDocument();
  });

  it('shows the asset type in the catalog language, not the stored English label', async () => {
    enumLabels.serverKind = { virtual_machine: 'Machine virtuelle', network_switch: 'Commutateur' };
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') return Promise.resolve(MAPPING_OPTIONS);
      throw new Error(`Unexpected GET ${url}`);
    });

    renderPage();

    const select = await screen.findByRole('combobox', { name: 'Virtual machines' });
    expect(select).toHaveTextContent('Machine virtuelle');
    expect(select).not.toHaveTextContent('Virtual machine');
    fireEvent.mouseDown(select);
    expect(await screen.findByRole('option', { name: 'Machine virtuelle' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Commutateur' })).toBeInTheDocument();
  });

  it('says that suggestions are not saved, and keeps them from the top through the autosave', async () => {
    let saved = false;
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') {
        return Promise.resolve(saved
          ? { ...MAPPING_OPTIONS, role_map: { ...MAPPING_OPTIONS.role_map, switch: 'network_switch' }, suggested_role_map: {} }
          : MAPPING_OPTIONS);
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    (apiClient.put as any).mockImplementation((url: string, body: any) => {
      if (url !== '/netbox/mapping') throw new Error(`Unexpected PUT ${url}`);
      saved = true;
      return Promise.resolve({ role_map: body.role_map, site_map: body.site_map });
    });

    renderPage();

    // One suggestion pre-fills its row; it looks chosen and is not saved.
    expect(await screen.findByText('1 suggested match is not saved yet. It decides nothing until you keep it.'))
      .toBeInTheDocument();
    // No Save button on the page: the choices save themselves, the suggestions are kept from the notice.
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Keep the suggestions' }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/not saved yet/)).not.toBeInTheDocument());
    expect((apiClient.put as any).mock.calls).toHaveLength(1);
    expect((apiClient.put as any).mock.calls[0][0]).toBe('/netbox/mapping');
    expect((apiClient.put as any).mock.calls[0][1].role_map.switch).toBe('network_switch');
  });

  it('saves a choice as soon as it is made, with the stored matches and without the suggestions', async () => {
    (apiClient.put as any).mockImplementation((_url: string, body: any) => Promise.resolve(body));
    await openMappings(MAPPING_OPTIONS);

    await pick('PDU', 'Network switch');

    await waitFor(() => expect((apiClient.put as any).mock.calls).toHaveLength(1));
    expect((apiClient.put as any).mock.calls[0]).toEqual(['/netbox/mapping', {
      role_map: { 'kanap:virtual-machines': 'virtual_machine', pdu: 'network_switch' },
      site_map: {},
      os_map: { photon: 'Windows Server 2022' },
    }]);
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    // The suggestion is still only a suggestion.
    expect(screen.getByText('1 suggested match is not saved yet. It decides nothing until you keep it.')).toBeInTheDocument();
  });

  /**
   * A server that stores what a PUT sends. An empty value declines the key and
   * drops it from the map; a real value replaces that decline. A key the body
   * does not mention keeps its decline.
   */
  function fakeMappingServer() {
    const stored = {
      role_map: { 'kanap:virtual-machines': 'virtual_machine' } as Record<string, string>,
      site_map: {} as Record<string, string>,
      os_map: { photon: 'Windows Server 2022' } as Record<string, string>,
      declined_roles: [] as string[],
      declined_sites: [] as string[],
      declined_operating_systems: [] as string[],
      declined_clusters: [] as string[],
    };
    const apply = (sent: Record<string, string> | undefined, declined: string[]) => {
      if (!sent) return null;
      const nextDeclined = new Set(declined);
      const map: Record<string, string> = {};
      for (const [key, value] of Object.entries(sent)) {
        const cleanKey = key.trim();
        const cleanValue = String(value ?? '').trim();
        if (!cleanKey) continue;
        if (cleanValue) {
          map[cleanKey] = cleanValue;
          nextDeclined.delete(cleanKey);
        } else {
          nextDeclined.add(cleanKey);
        }
      }
      return { map, declined: [...nextDeclined].sort() };
    };
    const answer = () => ({
      role_map: { ...stored.role_map },
      site_map: { ...stored.site_map },
      os_map: { ...stored.os_map },
      declined_roles: [...stored.declined_roles],
      declined_sites: [...stored.declined_sites],
      declined_operating_systems: [...stored.declined_operating_systems],
      declined_clusters: [...stored.declined_clusters],
    });
    const view = () => ({
      ...MAPPING_OPTIONS,
      ...answer(),
      suggested_role_map: stored.role_map.switch || stored.declined_roles.includes('switch')
        ? {}
        : { switch: 'network_switch' },
    });
    const put = (body: any) => {
      const roles = apply(body.role_map, stored.declined_roles);
      const sites = apply(body.site_map, stored.declined_sites);
      stored.role_map = roles!.map;
      stored.declined_roles = roles!.declined;
      stored.site_map = sites!.map;
      stored.declined_sites = sites!.declined;
      const operatingSystems = apply(body.os_map, stored.declined_operating_systems);
      if (operatingSystems) {
        stored.os_map = operatingSystems.map;
        stored.declined_operating_systems = operatingSystems.declined;
      }
      const clusters = apply(body.cluster_map, stored.declined_clusters);
      if (clusters) stored.declined_clusters = clusters.declined;
      return answer();
    };
    return { stored, view, put };
  }

  async function pick(combo: string, option: string) {
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: combo }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
  }

  async function leaveAndReopenMappings() {
    fireEvent.click(screen.getByRole('button', { name: 'Another tab' }));
    expect(screen.queryByRole('combobox', { name: 'PDU' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Netbox tab' }));
    await screen.findByRole('combobox', { name: 'PDU' });
  }

  const putBodies = () => (apiClient.put as any).mock.calls.map((call: any[]) => call[1]);

  it('keeps a saved choice through a tab round trip while Netbox is read again, without reading it after each choice', async () => {
    const server = fakeMappingServer();
    let reads = 0;
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') {
        reads += 1;
        // The first read answers; the next ones read Netbox live and never end here.
        return reads === 1 ? Promise.resolve(server.view()) : new Promise(() => undefined);
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    (apiClient.put as any).mockImplementation((_url: string, body: any) => Promise.resolve(server.put(body)));
    renderPage();

    await pick('PDU', 'Network switch');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(reads).toBe(1);

    await leaveAndReopenMappings();
    expect(screen.getByRole('combobox', { name: 'PDU' })).toHaveTextContent('Network switch');
    await pick('Gouda Server Room', 'Gouda Server Room');
    await waitFor(() => expect(putBodies()).toHaveLength(2));
    expect(putBodies()[1].role_map.pdu).toBe('network_switch');
    expect(server.stored.role_map.pdu).toBe('network_switch');
    expect(server.stored.site_map).toEqual({ gouda: 'loc-1' });
  });

  it('never sends an empty map when a choice is made while the busy server keeps an earlier one', async () => {
    const server = fakeMappingServer();
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') return Promise.resolve(server.view());
      throw new Error(`Unexpected GET ${url}`);
    });
    let calls = 0;
    (apiClient.put as any).mockImplementation((_url: string, body: any) => {
      calls += 1;
      if (calls === 1) return Promise.reject({ response: { status: 503, data: { code: 'busy' }, headers: { 'retry-after': '1' } } });
      return Promise.resolve(server.put(body));
    });
    renderPage();

    await pick('PDU', 'Network switch');
    await waitFor(() => expect(putBodies()).toHaveLength(1));
    await leaveAndReopenMappings();
    expect(screen.getByRole('combobox', { name: 'Virtual machines' })).toHaveTextContent('Virtual machine');
    expect(screen.getByRole('combobox', { name: 'Photon OS' })).toHaveTextContent('Windows Server 2022');
    await pick('Gouda Server Room', 'Gouda Server Room');

    await waitFor(() => expect(server.stored.role_map.pdu).toBe('network_switch'), { timeout: 10000 });
    await waitFor(() => expect(server.stored.site_map).toEqual({ gouda: 'loc-1' }), { timeout: 10000 });
    expect(server.stored.role_map['kanap:virtual-machines']).toBe('virtual_machine');
    expect(server.stored.os_map).toEqual({ photon: 'Windows Server 2022' });
    for (const body of putBodies()) expect(body.role_map['kanap:virtual-machines']).toBe('virtual_machine');
  }, 15000);

  it('never sends a suggestion that was not kept, after "Do not import" on its row', async () => {
    const server = fakeMappingServer();
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') return Promise.resolve(server.view());
      throw new Error(`Unexpected GET ${url}`);
    });
    (apiClient.put as any).mockImplementation((_url: string, body: any) => Promise.resolve(server.put(body)));
    renderPage();

    await pick('Switch', 'Do not import');
    await waitFor(() => expect(putBodies()).toHaveLength(1));
    expect(putBodies()[0].role_map.switch).toBe('');
    expect(await screen.findByText('Saved')).toBeInTheDocument();

    await leaveAndReopenMappings();
    await pick('PDU', 'Network switch');
    await waitFor(() => expect(putBodies()).toHaveLength(2));
    expect(putBodies()[1].role_map).not.toHaveProperty('switch');
    expect(server.stored.role_map.switch).toBeUndefined();
    expect(server.stored.declined_roles).toEqual(['switch']);
  });

  it('keeps "Do not import" on a suggested row after the save, and leaves it out of the suggestions', async () => {
    const server = fakeMappingServer();
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') {
        return Promise.resolve({
          ...server.view(),
          suggested_os_map: { 'debian-12': 'Debian 12 (bookworm)' },
        });
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    (apiClient.put as any).mockImplementation((_url: string, body: any) => Promise.resolve(server.put(body)));
    renderPage();

    expect(await screen.findByText('2 suggested matches are not saved yet. They decide nothing until you keep them.'))
      .toBeInTheDocument();
    await pick('Switch', 'Do not import');
    expect(await screen.findByText('Saved')).toBeInTheDocument();

    const role = screen.getByRole('combobox', { name: 'Switch' });
    expect(role).toHaveTextContent('Do not import');
    expect(role).not.toHaveTextContent('Network switch');
    expect(screen.getAllByText('Suggested')).toHaveLength(1);
    expect(screen.getByText('1 suggested match is not saved yet. It decides nothing until you keep it.')).toBeInTheDocument();
    expect(server.stored.declined_roles).toEqual(['switch']);
    expect(server.stored.role_map.switch).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Keep the suggestions' }));
    await waitFor(() => expect(putBodies()).toHaveLength(2));
    expect(putBodies()[1].role_map.switch).toBeUndefined();
    expect(putBodies()[1].os_map['debian-12']).toBe('Debian 12 (bookworm)');
    expect(server.stored.role_map.switch).toBeUndefined();
    expect(server.stored.declined_roles).toEqual(['switch']);
    expect(server.stored.os_map['debian-12']).toBe('Debian 12 (bookworm)');
  });

  it('says the choice is not saved, with the translated message, when the server fails', async () => {
    (apiClient.put as any).mockRejectedValue({
      response: { status: 500, data: { message: 'Internal server error', error: 'Internal Server Error' } },
    });
    await openMappings(MAPPING_OPTIONS);

    await pick('PDU', 'Network switch');

    expect(await screen.findByText('The mappings could not be saved.')).toBeInTheDocument();
    expect(screen.getByText('Not saved')).toBeInTheDocument();
    expect(screen.queryByText('Internal server error')).not.toBeInTheDocument();
    // The stored match comes back on screen.
    expect(screen.getByRole('combobox', { name: 'PDU' })).toHaveTextContent('Do not import');
  });

  /** Mounts the page on the Mappings tab with the given mapping options. */
  async function openMappings(options: unknown) {
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') return Promise.resolve(options);
      throw new Error(`Unexpected GET ${url}`);
    });
    renderPage();
  }

  it('shows a translated message when the mapping options fail with a server error', async () => {
    (apiClient.get as any).mockImplementation((url: string) => {
      if (url === '/netbox/status') return Promise.resolve(STATUS);
      if (url === '/netbox/mapping-options') {
        return Promise.reject({ response: { status: 500, data: { message: 'Internal server error', error: 'Internal Server Error' } } });
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    renderPage();

    expect(await screen.findByText('The Netbox roles and sites could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Internal server error')).not.toBeInTheDocument();
    expect(screen.queryByText('Internal Server Error')).not.toBeInTheDocument();
  });

  it('keeps a business error from Netbox as the server wrote it', async () => {
    await openMappings(MAPPING_OPTIONS);
    (apiClient.put as any).mockRejectedValue({
      response: { status: 400, data: { message: 'Set up the Netbox connection first, then save the matches.', error: 'Bad Request' } },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Keep the suggestions' }));

    expect(await screen.findByText('Set up the Netbox connection first, then save the matches.')).toBeInTheDocument();
    expect(screen.getByText('Not saved')).toBeInTheDocument();
    expect(screen.queryByText('The mappings could not be saved.')).not.toBeInTheDocument();
  });

  it('matches each Netbox platform with a KANAP operating system, suggestion included', async () => {
    await openMappings(MAPPING_OPTIONS_WITH_OS_SUGGESTION);

    expect(await screen.findByText('Operating systems')).toBeInTheDocument();
    expect(screen.getByText('A platform without a match is left as it is.')).toBeInTheDocument();
    expect(screen.getByText('Netbox platform')).toBeInTheDocument();
    expect(screen.getByText('2 devices · 5 virtual machines')).toBeInTheDocument();
    // The saved match shows as chosen; the suggestion pre-fills its row and is
    // tagged exactly like an unsaved role or site match.
    expect(screen.getByText('Windows Server 2022')).toBeInTheDocument();
    expect(screen.getByText('Debian 12 (bookworm)')).toBeInTheDocument();
    expect(screen.getAllByText('Suggested')).toHaveLength(2);
    // One unsaved role match plus one unsaved operating system match.
    expect(screen.getByText('2 suggested matches are not saved yet. They decide nothing until you keep them.'))
      .toBeInTheDocument();
  });

  it('saves the operating system matches together with the roles and the sites', async () => {
    (apiClient.put as any).mockImplementation((url: string, body: any) => {
      if (url !== '/netbox/mapping') throw new Error(`Unexpected PUT ${url}`);
      return Promise.resolve(body);
    });

    await openMappings(MAPPING_OPTIONS_WITH_OS_SUGGESTION);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep the suggestions' }));

    await waitFor(() => expect((apiClient.put as any).mock.calls).toHaveLength(1));
    expect((apiClient.put as any).mock.calls[0][1].os_map).toEqual({
      photon: 'Windows Server 2022',
      'debian-12': 'Debian 12 (bookworm)',
    });
  });

  it('keeps the roles and the sites when Netbox refuses to list its platforms', async () => {
    // Netbox grants permissions per object type: the token may read devices,
    // roles and sites and still be refused the platforms.
    await openMappings({ ...MAPPING_OPTIONS, platforms: [], platforms_unavailable: true });

    expect(await screen.findByText('Netbox roles')).toBeInTheDocument();
    expect(screen.getByText('Netbox sites')).toBeInTheDocument();
    expect(screen.getByText('6 devices')).toBeInTheDocument();
    // The section says why, in one line, and offers nothing to match.
    expect(screen.getByText(/Check that the API token can read platforms/)).toBeInTheDocument();
    expect(screen.queryByText(/Netbox lists no platform/)).not.toBeInTheDocument();
    expect(screen.queryByText('Netbox platform')).not.toBeInTheDocument();
  });

  it('still shows the mappings on a server that does not match platforms yet', async () => {
    const { platforms, operating_systems, os_map, suggested_os_map, ...older } = MAPPING_OPTIONS;
    await openMappings(older);

    expect(await screen.findByText('Netbox roles')).toBeInTheDocument();
    // The section stays, as one line, rather than drawing an empty table.
    expect(screen.getByText('Operating systems')).toBeInTheDocument();
    expect(screen.getByText('Netbox lists no platform, so there is nothing to match here.')).toBeInTheDocument();
    expect(screen.queryByText('Netbox platform')).not.toBeInTheDocument();
  });

  /** Clusters are matched by Netbox id with a KANAP cluster asset, never by slug. */
  const MAPPING_OPTIONS_WITH_CLUSTERS = {
    ...MAPPING_OPTIONS,
    clusters: [
      { id: '7', name: 'Paris vSphere', vm_count: 4 },
      { id: '8', name: 'Gouda vSphere', vm_count: 0 },
    ],
    clusters_unavailable: false,
    kanap_clusters: [
      { id: 'cl-gouda', name: 'GOU-VSPHERE-CL01' },
      { id: 'cl-paris', name: 'PAR-VSPHERE-CL01' },
    ],
    // Cluster 9 left Netbox; its saved match keeps a row under the stored name.
    cluster_map: { 7: 'cl-paris', 9: 'cl-gone' },
    cluster_names: { 9: 'Parma vSphere' },
    suggested_cluster_map: { 8: 'cl-gouda' },
  };

  it('matches each Netbox cluster with a KANAP cluster, suggestion included', async () => {
    await openMappings(MAPPING_OPTIONS_WITH_CLUSTERS);

    expect(await screen.findByText('Clusters')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Virtual machines join the chosen cluster; nothing is removed.' })).toBeInTheDocument();
    expect(screen.getByText('Netbox cluster')).toBeInTheDocument();
    expect(screen.getByText('Cluster')).toBeInTheDocument();
    expect(screen.getByText('4 virtual machines')).toBeInTheDocument();
    expect(screen.getByText('PAR-VSPHERE-CL01')).toBeInTheDocument();
    expect(screen.getByText('GOU-VSPHERE-CL01')).toBeInTheDocument();
    // A saved match that no longer names a usable cluster never shows an id.
    expect(screen.getByText('Parma vSphere')).toBeInTheDocument();
    expect(screen.getByText('No longer in Netbox')).toBeInTheDocument();
    expect(screen.getByText('Asset no longer available')).toBeInTheDocument();
    expect(screen.queryByText('cl-gone')).not.toBeInTheDocument();
    // One unsaved role match plus one unsaved cluster match.
    expect(screen.getAllByText('Suggested')).toHaveLength(2);
    expect(screen.getByText('2 suggested matches are not saved yet. They decide nothing until you keep them.'))
      .toBeInTheDocument();
  });

  it('keeps one short help line and puts the site and cluster notes on hint icons', async () => {
    await openMappings(MAPPING_OPTIONS_WITH_CLUSTERS);

    expect(await screen.findByText('Only mapped roles and sites are imported.')).toBeInTheDocument();
    expect(screen.queryByText(/Anything left on/)).not.toBeInTheDocument();

    expect(screen.getByText('A platform without a match is left as it is.')).toBeInTheDocument();
    expect(screen.queryByText(/Choose a technology for each Netbox platform/)).not.toBeInTheDocument();
    expect(screen.queryByText(/does not block the import/)).not.toBeInTheDocument();

    expect(screen.getByRole('img', {
      name: 'Inside a mapped site, top-level Netbox locations become sub-locations, and deeper equipment stays with the one above it.',
    })).toBeInTheDocument();
    expect(screen.queryByText(/Equipment placed deeper is attached/)).not.toBeInTheDocument();
    expect(screen.queryByText(/top-level Netbox locations become sub-locations here/)).not.toBeInTheDocument();

    expect(screen.getByRole('img', {
      name: 'Virtual machines join the chosen cluster; nothing is removed.',
    })).toBeInTheDocument();
    expect(screen.queryByText(/comes back at the next run/)).not.toBeInTheDocument();
    expect(screen.queryByText(/A cluster left without a match/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Choose the KANAP cluster for each Netbox cluster/)).not.toBeInTheDocument();
  });

  it('saves the cluster matches with the Netbox names beside them', async () => {
    (apiClient.put as any).mockImplementation((url: string, body: any) => {
      if (url !== '/netbox/mapping') throw new Error(`Unexpected PUT ${url}`);
      return Promise.resolve(body);
    });

    await openMappings(MAPPING_OPTIONS_WITH_CLUSTERS);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep the suggestions' }));

    await waitFor(() => expect((apiClient.put as any).mock.calls).toHaveLength(1));
    const body = (apiClient.put as any).mock.calls[0][1];
    expect(body.cluster_map).toEqual({ 7: 'cl-paris', 8: 'cl-gouda', 9: 'cl-gone' });
    expect(body.cluster_names).toEqual({ 7: 'Paris vSphere', 8: 'Gouda vSphere' });
  });

  it('says why clusters cannot be matched when Netbox refuses to list them', async () => {
    await openMappings({ ...MAPPING_OPTIONS_WITH_CLUSTERS, clusters: [], clusters_unavailable: true, cluster_map: {} });

    expect(await screen.findByText('Clusters')).toBeInTheDocument();
    expect(screen.getByText(/Check that the API token can read clusters/)).toBeInTheDocument();
    expect(screen.queryByText('Netbox cluster')).not.toBeInTheDocument();
  });

  it('saves the other matches and leaves the cluster ones alone when Netbox refuses to list its clusters', async () => {
    (apiClient.put as any).mockImplementation((_url: string, body: any) => Promise.resolve(body));
    // A saved match on a cluster asset retired since: the backend would refuse it if sent.
    await openMappings({ ...MAPPING_OPTIONS_WITH_CLUSTERS, clusters: [], clusters_unavailable: true });

    expect(await screen.findByText(/Check that the API token can read clusters/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep the suggestions' }));
    await waitFor(() => expect((apiClient.put as any).mock.calls).toHaveLength(1));
    const body = (apiClient.put as any).mock.calls[0][1];
    expect(body).toHaveProperty('role_map');
    expect(body).not.toHaveProperty('cluster_map');
    expect(body).not.toHaveProperty('cluster_names');
  });

  it('keeps a match on a cluster asset no longer available visible, and lets it be removed', async () => {
    (apiClient.put as any).mockImplementation((_url: string, body: any) => Promise.resolve(body));
    await openMappings({ ...MAPPING_OPTIONS_WITH_CLUSTERS, cluster_map: { 7: 'cl-retired' }, cluster_names: {} });

    const stale = await screen.findByText('Asset no longer available');
    fireEvent.mouseDown(stale);
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'No match' }));
    expect(screen.queryByText('Asset no longer available')).not.toBeInTheDocument();

    // The choice saves itself.
    await waitFor(() => expect((apiClient.put as any).mock.calls).toHaveLength(1));
    // An empty choice is how a match is removed: the server drops it.
    // The suggestion of cluster 8 was not kept: it is not sent.
    expect((apiClient.put as any).mock.calls[0][1].cluster_map).toEqual({ 7: '' });
  });

  it('leaves the cluster matches alone on a server that does not match clusters yet', async () => {
    (apiClient.put as any).mockImplementation((_url: string, body: any) => Promise.resolve(body));
    await openMappings(MAPPING_OPTIONS);

    expect(await screen.findByText('Operating systems')).toBeInTheDocument();
    expect(screen.queryByText('Clusters')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep the suggestions' }));
    await waitFor(() => expect((apiClient.put as any).mock.calls).toHaveLength(1));
    expect((apiClient.put as any).mock.calls[0][1]).not.toHaveProperty('cluster_map');
  });

});
