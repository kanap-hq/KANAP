import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import en from '../../locales/en/it.json';
import fr from '../../locales/fr/it.json';
import de from '../../locales/de/it.json';
import es from '../../locales/es/it.json';
import ConnectionMapPage from './ConnectionMapPage';

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());

const translation = vi.hoisted(() => ({
  t: (key: string) => key,
  i18n: { language: 'en', resolvedLanguage: 'en' },
}));
vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => undefined }, useTranslation: () => translation }));
vi.mock('../../api', () => ({ default: { get, post } }));
const catalog = vi.hoisted(() => ({ data: undefined }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => catalog }));
const enums = vi.hoisted(() => ({
  settings: null,
  byField: {},
  labelFor: (field: string, code?: string | null) => (field === 'networkSegment' && code === 'dmz' ? 'DMZ' : ''),
  entityName: (_code: string, fallback?: string) => fallback ?? '',
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => enums }));
// The graph is a canvas: a button per node stands for a click on it.
vi.mock('./components/ConnectionMapGraph', () => ({
  default: (props: { nodes: Array<{ id: string; name: string }>; onSelectNode: (id: string) => void }) => (
    <div>{props.nodes.map((node) => <button key={node.id} onClick={() => props.onSelectNode(node.id)}>{`node ${node.name}`}</button>)}</div>
  ),
}));

const MAP = {
  environment: 'prod',
  lifecycles: ['active'],
  nodes: [
    { id: 'cl-1', name: 'QA-CL-A', kind: 'cluster', is_cluster: true, environment: 'prod', network_segment: null, hosting_category: null },
    { id: 'srv-1', name: 'QA-VM1', kind: 'server', environment: 'prod', network_segment: null, hosting_category: null },
  ],
  connections: [{
    id: 'c-1', connection_reference: 'CNX-1', name: 'Flow', purpose: null, topology: 'server_to_server', lifecycle: 'active',
    criticality: 'low', data_class: 'internal', contains_pii: false, protocol_codes: [], protocol_labels: [],
    source_asset_id: 'cl-1', source_entity_code: null, destination_asset_id: 'srv-1', destination_entity_code: null, server_ids: ['cl-1', 'srv-1'],
  }],
};

// What the summary of each node lists: a cluster its own rows, a member its own and the ones it inherits.
const APPLICATIONS: Record<string, unknown[]> = {
  'cl-1': [
    { id: 'app-1', name: 'CheeseTrack', environment: 'prod', inherited: false, via_clusters: [] },
    { id: 'app-2', name: 'Sage X3', environment: 'prod', inherited: false, via_clusters: [] },
  ],
  'srv-1': [
    { id: 'app-1', name: 'CheeseTrack', environment: 'prod', inherited: true, via_clusters: [{ id: 'cl-1', name: 'QA-CL-A' }] },
    { id: 'app-3', name: 'Intranet', environment: 'prod', inherited: false, via_clusters: [] },
  ],
};

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname}</div>;
}

function Search() {
  const location = useLocation();
  return <div data-testid="search">{location.search}</div>;
}

function renderPage(entry = '/it/connection-map', map: typeof MAP = MAP, summaries: Record<string, Record<string, unknown>> = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === '/connections/map') return { data: map };
    if (url === '/applications/with-server-assignments') {
      return { data: { items: [{ id: 'app-1', name: 'Orders', lifecycle: 'active', environments: ['qa', 'prod'] }, { id: 'app-2', name: 'Lab', lifecycle: 'active', environments: ['dev'] }] } };
    }
    if (url === '/connections/conn-9') return { data: { connection_reference: 'CONN-9' } };
    if (url === '/connections/gone') throw new Error('not found');
    if (url.endsWith('/map-summary')) {
      const id = url.split('/')[2];
      return { data: { id, name: id, kind: 'vm', environment: 'prod', operating_system: null, ip_addresses: null, network_segment: null, clusters: [], location_reference: null, location_name: null, assigned_applications: APPLICATIONS[id] ?? [], is_cluster: id === 'cl-1', ...summaries[id] } };
    }
    return { data: { items: [] } };
  });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/it/connection-map" element={<><ConnectionMapPage /><Search /></>} />
              <Route path="/it/assets/:id" element={<Where />} />
              <Route path="/it/assets/:id/:tab" element={<Where />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

function warned(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.map((call) => call.map((part) => String(part)).join(' ')).join('\n');
}


describe('ConnectionMapPage server picker', () => {
  beforeEach(() => { get.mockReset(); translation.t = (key: string) => key; });

  it('opens the grouped server list without nesting options inside the group', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      renderPage();
      await screen.findByRole('button', { name: 'node QA-CL-A' });
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.connectionMap.servers' }));
      expect(await screen.findByRole('option', { name: 'QA-VM1' })).toBeTruthy();
      expect(warned(errors)).not.toContain('validateDOMNesting');
      // React reports the attribute once per load, on the first render of this filter.
      expect(warned(errors)).not.toContain('notched');
    } finally {
      errors.mockRestore();
    }
  });

  it('reads the chosen starts as text, and lists them first, checked, with their groups below', async () => {
    const map = {
      ...MAP,
      nodes: [
        ...MAP.nodes,
        { id: 'srv-2', name: 'QA-VM2', kind: 'server' as const, environment: 'prod', network_segment: null, hosting_category: null },
      ],
    };
    renderPage('/it/connection-map?rootIds=cl-1,srv-2', map);
    await screen.findByRole('button', { name: 'node QA-CL-A' });
    const field = screen.getByRole('combobox', { name: 'pages.connectionMap.servers' });
    expect(field.textContent).toBe('QA-CL-A, QA-VM2');
    expect(document.querySelector('.MuiChip-root')).toBeNull();
    fireEvent.mouseDown(field);
    const listbox = await screen.findByRole('listbox');
    const options = within(listbox).getAllByRole('option');
    expect(options[0].textContent).toBe('pages.connectionMap.allServers');
    expect(options.slice(1, 3).map((option) => [option.textContent, option.getAttribute('aria-selected')])).toEqual([
      ['QA-CL-A', 'true'],
      ['QA-VM2', 'true'],
    ]);
    expect(within(listbox).getByText('it:pages.connectionMap.nodeGroups.server')).toBeTruthy();
    expect(listbox.querySelectorAll('[data-multi-choice-separator]')).toHaveLength(2);
  });
});

describe('ConnectionMapPage node panel', () => {
  beforeEach(() => { get.mockReset(); });

  it('opens a cluster at the top of the Operations tab, with no help line', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-CL-A' }));
    fireEvent.click(await screen.findByRole('button', { name: 'pages.connectionMap.viewCluster' }));
    expect(screen.getByTestId('where').textContent).toBe('/it/assets/cl-1/operations');
  });

  it('shows no line about managing the members of a cluster', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-CL-A' }));
    await screen.findByRole('button', { name: 'pages.connectionMap.viewCluster' });
    expect(screen.queryByText('pages.connectionMap.clusterHint')).toBeNull();
  });

  it('keeps the overview for a server', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-VM1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'pages.connectionMap.openServer' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/it/assets/srv-1'));
  });

  it('distinguishes hidden applications from an empty assignment list', async () => {
    renderPage('/it/connection-map', MAP, {
      'cl-1': { assigned_applications_withheld: true },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-CL-A' }));
    expect(await screen.findByText('workspace.technology.applications.noAccess')).toBeTruthy();
    expect(screen.queryByText('pages.connectionMap.noApplications')).toBeNull();
    expect(screen.queryByText('CheeseTrack')).toBeNull();
  });

  it('lists the applications of a cluster in its panel', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-CL-A' }));
    expect(await screen.findByRole('button', { name: 'CheeseTrack' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sage X3' })).toBeTruthy();
    expect(screen.queryByText('components.clusterAssignment.via')).toBeNull();
  });

  it('shows the IP addresses, the network segment and the clusters of a member', async () => {
    renderPage('/it/connection-map', MAP, {
      'srv-1': {
        ip_addresses: [
          { type: 'host', ip: '10.1.2.3', subnet_cidr: '10.1.2.0/24' },
          { type: 'management', ip: '  ', subnet_cidr: null },
          { type: 'iscsi', ip: '10.9.0.4', subnet_cidr: null },
        ],
        network_segment: 'dmz',
        clusters: [{ id: 'cl-9', name: 'QA-CL-Z' }],
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-VM1' }));
    const ipLine = () => screen.getByText('pages.connectionMap.ipAddress').parentElement?.textContent ?? '';
    await waitFor(() => expect(ipLine()).toContain('10.1.2.3, 10.9.0.4'));
    expect(ipLine()).not.toMatch(/10\.1\.2\.3,\s*,/);
    const segment = screen.getByText('pages.connectionMap.networkSegment');
    expect(segment.parentElement?.textContent).toContain('DMZ');
    const cluster = screen.getByText('pages.connectionMap.clusterLine');
    const link = cluster.parentElement?.querySelector('a');
    expect(link?.textContent).toBe('QA-CL-Z');
    expect(link?.getAttribute('href')).toBe('/it/assets/cl-9');
  });

  it('shows a dash for the IP and the cluster when neither is known', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-VM1' }));
    const ip = await screen.findByText('pages.connectionMap.ipAddress');
    expect(ip.parentElement?.textContent).toContain('—');
    expect(ip.parentElement?.textContent).not.toContain('10.');
    const cluster = screen.getByText('pages.connectionMap.clusterLine');
    expect(cluster.parentElement?.textContent).toContain('—');
    expect(cluster.parentElement?.querySelector('a')).toBeNull();
  });

  it('lists the applications of a member with the ones it inherits, through their cluster', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node QA-VM1' }));
    const inheritedApp = await screen.findByRole('button', { name: 'CheeseTrack' });
    expect(screen.getByRole('button', { name: 'Intranet' })).toBeTruthy();
    const line = inheritedApp.parentElement as HTMLElement;
    expect(line.textContent).toBe('CheeseTrackcomponents.clusterAssignment.via QA-CL-A');
    expect(screen.getAllByText('components.clusterAssignment.via').length).toBe(1);
    expect(line.querySelector('a')?.getAttribute('href')).toBe('/it/assets/cl-1');
  });
});

describe('map panel open labels', () => {
  const maps = [en, fr, de, es];

  it('says Open for the four panel buttons, in every language, and keeps View cluster', () => {
    expect(maps.map((locale) => locale.pages.connectionMap.openServer)).toEqual([
      'Open server',
      'Ouvrir le serveur',
      'Server öffnen',
      'Abrir servidor',
    ]);
    expect(maps.map((locale) => locale.pages.connectionMap.openConnection)).toEqual([
      'Open connection',
      'Ouvrir la connexion',
      'Verbindung öffnen',
      'Abrir conexión',
    ]);
    expect(maps.map((locale) => locale.pages.interfaceMap.openApplication)).toEqual([
      'Open application',
      "Ouvrir l'application",
      'Anwendung öffnen',
      'Abrir aplicación',
    ]);
    expect(maps.map((locale) => locale.pages.interfaceMap.openInterface)).toEqual([
      'Open interface',
      "Ouvrir l'interface",
      'Schnittstelle öffnen',
      'Abrir interfaz',
    ]);
    expect(maps.map((locale) => locale.pages.interfaceMap.openConnection)).toEqual(
      maps.map((locale) => locale.pages.connectionMap.openConnection),
    );
    expect(maps.map((locale) => locale.pages.connectionMap.viewCluster)).toEqual([
      'View cluster',
      'Voir le cluster',
      'Cluster anzeigen',
      'Ver clúster',
    ]);
    for (const locale of maps) {
      expect(locale.pages.connectionMap).not.toHaveProperty('editServer');
      expect(locale.pages.connectionMap).not.toHaveProperty('more');
      expect(locale.pages.connectionMap).not.toHaveProperty('removeServer');
      expect(locale.pages.connectionMap).not.toHaveProperty('editConnection');
      expect(locale.pages.interfaceMap).not.toHaveProperty('editApplication');
      expect(locale.pages.interfaceMap).not.toHaveProperty('editInterface');
    }
  });
});

describe('ConnectionMapPage lifecycle filter', () => {
  beforeEach(() => { get.mockReset(); translation.t = (key: string) => key; });

  const field = () => screen.getByRole('combobox', { name: 'common.lifecycle', hidden: true });
  const mapCalls = () => get.mock.calls.filter(([url]) => url === '/connections/map').map(([, config]) => config.params.lifecycles);

  it('reads the lifecycles of the address as text and asks the map for them', async () => {
    renderPage('/it/connection-map?lifecycles=active,planned');
    await screen.findByRole('button', { name: 'node QA-CL-A' });
    expect(field().textContent).toBe('pages.maps.active, planned');
    expect(mapCalls()).toEqual(['active,planned']);
  });

  it('ticks a lifecycle, writes the address, and falls back on active when the last one is unticked', async () => {
    enums.byField = { lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'planned', label: 'Planned' }] } as never;
    try {
      renderPage();
      await screen.findByRole('button', { name: 'node QA-CL-A' });
      expect(field().textContent).toBe('Active');
      fireEvent.mouseDown(field());
      const listbox = screen.getByRole('listbox');
      expect(within(listbox).getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected')])).toEqual([
        ['Active', 'true'],
        ['Planned', 'false'],
      ]);
      fireEvent.click(within(listbox).getByRole('option', { name: 'Planned' }));
      await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?lifecycles=active%2Cplanned'));
      await waitFor(() => expect(mapCalls()).toContain('active,planned'));
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Planned' }));
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Active' }));
      await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?lifecycles=active'));
      expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Active' })).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'selects.multiChoiceSearch' }), { key: 'Escape' });
      expect(field().textContent).toBe('Active');
    } finally {
      enums.byField = {};
    }
  });
});

describe('ConnectionMapPage filters', () => {
  beforeEach(() => { get.mockReset(); post.mockReset(); translation.t = (key: string) => key; });

  const node = (id: string, environment: string | null = 'prod', kind = 'server') => ({ id, name: id.toUpperCase(), kind, environment, network_segment: null, hosting_category: null });
  const connection = (id: string, source: string, destination: string, hops: Array<string | null> = []) => ({
    ...MAP.connections[0], id, connection_reference: id.toUpperCase(), name: `Flow ${id}`, source_asset_id: source, destination_asset_id: destination, server_ids: [source, destination],
    legs: hops.map((hop, index) => ({ id: `${id}-hop-${index}`, order_index: index + 1, equipment_asset_id: hop, equipment_entity_code: null, protocol_codes: [], port_override: null, function_code: null, notes: null })),
  });
  // Two connections cross the same firewall: a > fw > b, and c > fw > d. A third one leaves b.
  const CROSSED = {
    ...MAP,
    nodes: ['a', 'b', 'c', 'd', 'e', 'fw'].map((id) => node(id)),
    connections: [connection('conn-1', 'a', 'b', ['fw']), connection('conn-2', 'c', 'd', ['fw']), connection('conn-3', 'b', 'e')],
  } as unknown as typeof MAP;
  const shown = () => screen.queryAllByRole('button', { name: /^node /, hidden: true }).map((button) => button.textContent!.slice(5));
  const params = () => new URLSearchParams(screen.getByTestId('search').textContent ?? '');
  const mapCalls = () => get.mock.calls.filter(([url]) => url === '/connections/map').map(([, config]) => config.params);
  const choose = (field: string, option: string | RegExp) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  it('asks for Prod, then for the environment chosen, which the address keeps', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'node QA-CL-A' });
    expect(mapCalls()).toEqual([{ environment: 'prod', lifecycles: 'active' }]);
    expect(screen.queryByRole('combobox', { name: 'pages.connectionMap.appEnv' })).toBeNull();
    choose('components.interfaceSelection.environment', 'components.interfaceSelection.allEnvironments');
    await waitFor(() => expect(mapCalls()).toContainEqual({ environment: 'all', lifecycles: 'active' }));
    expect(params().get('environment')).toBe('all');
  });

  it('keeps a connection whole within the depth, and leads nowhere through the equipment it crosses', async () => {
    renderPage('/it/connection-map?rootIds=a&depth=1', CROSSED);
    await waitFor(() => expect(shown()).toEqual(['A', 'B', 'FW']));
  });

  it('draws the path past a hop whose equipment is still to give', async () => {
    renderPage('/it/connection-map', { ...CROSSED, connections: [connection('conn-1', 'a', 'b', ['fw', null])] } as unknown as typeof MAP);
    await waitFor(() => expect(shown()).toEqual(['A', 'B', 'FW']));
  });

  it('opens every connection of an equipment taken as a start', async () => {
    renderPage('/it/connection-map?rootIds=fw&depth=1', CROSSED);
    await waitFor(() => expect(shown()).toEqual(['A', 'B', 'C', 'D', 'FW']));
  });

  it('filters on an application alone, through its servers in the environment shown, and keeps it in the address', async () => {
    post.mockResolvedValue({ data: { items: [{ id: 'c' }] } });
    renderPage('/it/connection-map', CROSSED);
    await screen.findByRole('button', { name: 'node A' });
    expect(screen.getByRole('combobox', { name: 'pages.maps.depth' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.maps.applications' }));
    // One without a server in Prod leads nowhere there.
    expect(screen.queryByRole('option', { name: /Lab/ })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /Orders/ }));
    await waitFor(() => expect(shown()).toEqual(['C', 'D', 'FW']));
    expect(post).toHaveBeenCalledWith('/app-server-assignments/servers-by-apps', { applicationIds: ['app-1'], environments: ['prod'] }, expect.anything());
    expect(screen.getByRole('combobox', { name: 'pages.connectionMap.servers', hidden: true }).textContent).toBe('pages.connectionMap.applicationServers');
    await waitFor(() => expect(Object.fromEntries(params())).toEqual({ applicationIds: 'app-1', depth: '1' }));
  });

  it('says so when no server of the application is on the map, instead of showing every connection', async () => {
    post.mockResolvedValue({ data: { items: [] } });
    renderPage('/it/connection-map?applicationIds=app-1&depth=1', CROSSED);
    expect(await screen.findByText('pages.connectionMap.empty')).toBeTruthy();
    expect(shown()).toEqual([]);
  });

  it('keeps the servers and the depth in the address, and leaves it when none is chosen', async () => {
    renderPage('/it/connection-map', CROSSED);
    await screen.findByRole('button', { name: 'node A' });
    choose('pages.connectionMap.servers', 'E');
    await waitFor(() => expect(Object.fromEntries(params())).toEqual({ rootIds: 'e', depth: '1' }));
    expect(shown()).toEqual(['B', 'E']);
    fireEvent.click(screen.getByRole('option', { name: 'pages.connectionMap.allServers' }));
    await waitFor(() => expect(Object.fromEntries(params())).toEqual({}));
  });

  it('chooses the connection of the address by its reference, names its points, and keeps it across the layers', async () => {
    renderPage('/it/connection-map?focusConnectionId=conn-1', CROSSED);
    expect(await screen.findByText('A → FW → B')).toBeTruthy();
    await waitFor(() => expect(params().get('focusConnectionId')).toBe('CONN-1'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'pages.connectionMap.showLayers' }));
    expect(await screen.findByText('A → B')).toBeTruthy();
    expect(params().get('focusConnectionId')).toBe('CONN-1');
  });

  it('explains a connection the filters hide, and one that is not there', async () => {
    renderPage('/it/connection-map?focusConnectionId=conn-9', CROSSED);
    expect(await screen.findByText('pages.maps.filtered')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'node A' }));
    await waitFor(() => expect(screen.queryByText('pages.maps.filtered')).toBeNull());
    cleanup();
    renderPage('/it/connection-map?focusConnectionId=gone', CROSSED);
    expect(await screen.findByText('pages.connectionMap.unavailable')).toBeTruthy();
  });

  it('names the type of an entity in the language of the person', async () => {
    renderPage('/it/connection-map', { ...MAP, nodes: [...MAP.nodes, node('entity:wan', null, 'entity')],
      connections: [{ ...MAP.connections[0], source_asset_id: null, source_entity_code: 'wan' }] } as unknown as typeof MAP);
    fireEvent.click(await screen.findByRole('button', { name: 'node ENTITY:WAN' }));
    expect(screen.getByText('pages.connectionMap.type').parentElement?.textContent).toBe('pages.connectionMap.type workspace.connection.picker.entity');
  });
});
