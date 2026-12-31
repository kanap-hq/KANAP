import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import en from '../../locales/en/it.json';
import fr from '../../locales/fr/it.json';
import de from '../../locales/de/it.json';
import es from '../../locales/es/it.json';
import InterfaceMapPage from './InterfaceMapPage';

const get = vi.hoisted(() => vi.fn());

const translation = vi.hoisted(() => ({
  t: (key: string) => key,
  i18n: { language: 'en', resolvedLanguage: 'en' },
}));
vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => undefined }, useTranslation: () => translation }));
vi.mock('../../api', () => ({ default: { get } }));
vi.mock('../../auth/AuthContext', async (original) => ({ ...await original<object>(), useAuth: () => ({ hasLevel: () => true }) }));
const catalog = vi.hoisted(() => ({ data: undefined }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => catalog }));
const enums = vi.hoisted(() => ({ settings: null, byField: {}, labelFor: () => '', entityName: (_code: string, fallback?: string) => fallback ?? '' }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => enums }));
// The graph is a canvas: a button per node stands for a click on it, and one span per link
// shows the label the real graph would draw for it, with the label mode the page passed.
vi.mock('./components/InterfaceMapGraph', async () => {
  const actual = await vi.importActual<typeof import('./components/InterfaceMapGraph')>('./components/InterfaceMapGraph');
  return {
    resolveLinkLabel: actual.resolveLinkLabel,
    default: (props: React.ComponentProps<typeof actual.default>) => (
      <div>
        {props.nodes.map((node) => <React.Fragment key={node.id}>
          <button onClick={() => props.onSelectNode?.(node.id)}>{`node ${node.name}`}</button>
          <span data-testid={`node-detail-${node.id}`}>{node.detail}</span>
        </React.Fragment>)}
        {props.links.map((link) => (
          <span key={link.id} data-testid={`link-label-${link.id}`}>
            {actual.resolveLinkLabel(link, props.linkLabelMode ?? 'code')}
          </span>
        ))}
      </div>
    ),
  };
});

// An application no flow reaches is not drawn: this one receives an interface still to complete.
const MAP = {
  environment: 'prod',
  lifecycles: ['active'],
  nodes: [{
    id: 'app-1', name: 'CheeseTrack', lifecycle: 'active', criticality: 'high', external_facing: false,
  }],
  interfaces: [{
    id: 'if-0', interface_id: null as string | null, interface_reference: 'IF-0', name: 'Draft', lifecycle: 'active', criticality: null as string | null, contains_pii: false,
    source_application_ids: [] as string[], target_application_ids: ['app-1'], flows: [] as unknown[], instance_count: 0, instance_environments: [] as string[],
  }],
};

// The servers of the application, as its summary answers: a cluster, the members that inherit it, a server of its own.
const SERVERS = [
  { id: 'cl-1', name: 'PAR-SQL-CL01', environment: 'prod', is_cluster: true, inherited: false, via_clusters: [] },
  { id: 'sql-1', name: 'PAR-SQL-01', environment: 'prod', is_cluster: false, inherited: true, via_clusters: [{ id: 'cl-1', name: 'PAR-SQL-CL01' }] },
  { id: 'sql-2', name: 'PAR-SQL-02', environment: 'prod', is_cluster: false, inherited: true, via_clusters: [{ id: 'cl-1', name: 'PAR-SQL-CL01' }] },
  { id: 'web-1', name: 'PAR-WEB-01', environment: 'prod', is_cluster: false, inherited: false, via_clusters: [] },
];

let servers: Array<(typeof SERVERS)[number] & { asset_reference?: string }> = SERVERS;
let summaryReference: string | undefined;

const CONNECTION_LINK = {
  id: 'link-1',
  usage: {
    interface_binding_id: 'bind-1', interface_instance_id: 'inst-1', interface_instance_name: 'Orders Dev',
    environment: 'dev', leg_type: 'direct', binding_status: 'active',
  },
  connection: {
    id: 'conn-1',
    connection_reference: 'CN-1',
    name: 'Orders hop',
    topology: 'server_to_server' as const,
    lifecycle: 'planned',
    criticality: 'high',
    data_class: 'internal',
    contains_pii: false,
    risk_mode: 'manual' as const,
    protocol_codes: [],
    source_server_id: 'srv-a',
    destination_server_id: 'srv-b',
    source_server_name: 'PAR-WEB-01',
    destination_server_name: 'PAR-SQL-01',
    server_ids: ['srv-a', 'srv-b'],
  },
};

const FLOW = {
  input_leg_id: 'in-1', output_leg_id: 'out-1', source_application_id: 'app-1', target_application_id: 'app-2', route: 'direct',
  relay_application_ids: [] as string[], messages: [], companies: [],
};
/** The link that draws it. */
const LINK = 'if-1:in-1:out-1';

const LINKED_MAP = {
  ...MAP,
  environment: 'dev',
  nodes: [
    MAP.nodes[0],
    { ...MAP.nodes[0], id: 'app-2', name: 'Billing' },
  ],
  interfaces: [{
    id: 'if-1',
    interface_reference: 'IF-1',
    name: 'Orders',
    source_application_ids: ['app-1'],
    target_application_ids: ['app-2'],
    flows: [FLOW],
    instance_count: 1,
    instance_environments: ['dev'],
    lifecycle: 'active',
    criticality: 'high',
    data_category: 'operational',
    contains_pii: false,
    integration_route_type: 'api',
    bindings_count: 1,
    instances: [{
      interface_instance_id: 'inst-1', name: 'Orders Dev', environment: 'dev', lifecycle: 'active', used_environments: ['dev'],
      continuity: 'continuous', cross_environment: false, outside_interface_instance_environment: false, usage_count: 1, anomalies: [],
    }],
  }],
};

function technical(middleware: string[] = [], named = false) {
  const applications = [LINKED_MAP.nodes[0], ...middleware.map(id => ({ id, name: id })), LINKED_MAP.nodes[1]];
  const nodes = applications.map((app, index) => ({
    id: 'dep-' + app.id, application_id: app.id, application_name: app.name, environment: 'dev',
    name: named && index === 0 ? 'Takeover' : null,
    companies: named && index === 0 ? [{ id: 'c-2', name: 'Kaas BV' }] : [],
    alone: !named || index !== 0, shared: !named || index !== 0,
    roles: [index === 0 ? 'source' : index < applications.length - 1 ? 'middleware' : 'target'],
    internal_usages: [],
  }));
  const edges = nodes.slice(1).map((target, index) => ({
    id: 'edge-' + index, source_deployment_id: nodes[index].id, target_deployment_id: target.id,
    usage: {
      id: 'bind-' + (index + 1), interface_id: 'if-1', interface_instance_id: 'inst-1',
      environment: 'dev', leg_type: middleware.length ? ['extract', 'transform', 'load'][index] : 'direct',
    },
  }));
  return { nodes, edges };
}

const DEPLOYED_MAP = { ...LINKED_MAP, technical: technical() };

function Where() {
  const location = useLocation();
  return (
    <>
      <div data-testid="where">{location.pathname}</div>
      <div data-testid="search">{location.search}</div>
    </>
  );
}

const COMPANIES = [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }];

function renderPage(entry = '/it/interface-map', map: (typeof MAP | typeof LINKED_MAP) & { technical?: ReturnType<typeof technical> } = MAP) {
  get.mockImplementation(async (url: string, config?: { params?: { ids?: string } }) => {
    if (url === '/interfaces/INT-4') return { data: { interface_reference: 'INT-4' } };
    if (url === '/interfaces/INT-2' || url === '/interfaces/INT-3') {
      return { data: { interface_reference: url.split('/').pop(), environment_coverage: { environments: url.endsWith('2') ? [] : [{ environment: 'qa', linked_legs: 1 }] } } };
    }
    if (url === '/interfaces/map') return { data: map };
    if (url === '/companies/lookup') {
      const ids = config?.params?.ids ? config.params.ids.split(',') : null;
      return { data: { items: COMPANIES.filter((company) => !ids || ids.includes(company.id)), has_more: false } };
    }
    if (url === '/interfaces/if-1/connection-links') return { data: { items: [CONNECTION_LINK] } };
    if (url === '/applications/app-1/map-summary') {
      return {
        data: {
          id: 'app-1', reference: summaryReference, name: 'CheeseTrack', description: null, editor: null, criticality: 'high',
          assigned_servers: servers, business_owners: [], it_owners: [], support_contacts: [],
        },
      };
    }
    if (url.endsWith('/instance-editor')) return { data: { jobs: [], instances: [] } };
    return { data: { items: [] } };
  });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/it/interface-map" element={<><InterfaceMapPage /><Where /></>} />
              <Route path="/it/assets/:id" element={<Where />} />
              <Route path="/it/assets/:id/:tab" element={<Where />} />
              <Route path="/it/applications/:id" element={<Where />} />
              <Route path="/it/applications/:id/:tab" element={<Where />} />
              <Route path="/it/connection-map" element={<Where />} />
              <Route path="/it/connections/:id" element={<Where />} />
              <Route path="/it/connections/:id/:tab" element={<Where />} />
              <Route path="/it/interfaces/:id" element={<Where />} />
              <Route path="/it/interfaces/:id/:tab" element={<Where />} />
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

describe('InterfaceMapPage application picker', () => {
  beforeEach(() => { get.mockReset(); });

  it('opens the grouped application list without nesting options inside the group', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      renderPage();
      await screen.findByRole('button', { name: 'node CheeseTrack' });
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.maps.applications' }));
      expect(await screen.findByRole('option', { name: 'CheeseTrack' })).toBeTruthy();
      expect(warned(errors)).not.toContain('validateDOMNesting');
    } finally {
      errors.mockRestore();
    }
  });
});

describe('InterfaceMapPage company filter', () => {
  beforeEach(() => { get.mockReset(); });
  const mapCalls = () => get.mock.calls.filter(([url]) => url === '/interfaces/map').map(([, config]) => config.params);
  const lastMapCall = () => mapCalls()[mapCalls().length - 1];

  it('asks for every company until one is chosen, then sends the ids and keeps them in the address', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'node CheeseTrack' });
    expect(mapCalls()[0]).not.toHaveProperty('companies');
    expect(screen.getByRole('combobox', { name: 'pages.interfaceMap.company' }).textContent).toBe('pages.interfaceMap.allCompanies');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.interfaceMap.company' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    await waitFor(() => expect(lastMapCall()).toMatchObject({ view: 'flows', companies: 'c-2' }));
    expect(screen.getByTestId('search').textContent).toContain('companies=c-2');
  });

  it('opens on the companies of the address, shown by name', async () => {
    renderPage('/it/interface-map?companies=c-1,c-2');
    await waitFor(() => expect(lastMapCall()).toMatchObject({ companies: 'c-1,c-2' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'pages.interfaceMap.company' }).textContent).toBe('Fromage SA, Kaas BV'));
  });
});

describe('InterfaceMapPage application panel', () => {
  beforeEach(() => { get.mockReset(); });

  it('lists the servers of a deployment with the cluster first and its members under it', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node CheeseTrack' }));
    const cluster = await screen.findByRole('button', { name: 'PAR-SQL-CL01' });
    const names = screen.getAllByRole('button').map((button) => button.textContent).filter((text) => /^PAR-/.test(text ?? ''));
    expect(names).toEqual(['PAR-SQL-CL01', 'PAR-SQL-01', 'PAR-SQL-02', 'PAR-WEB-01']);
    expect(cluster.parentElement?.querySelector('[aria-label="pages.assets.columns.cluster"]')).toBeTruthy();
    expect(screen.getAllByLabelText('pages.assets.columns.cluster').length).toBe(1);
    const member = screen.getByRole('button', { name: 'PAR-SQL-01' }).parentElement as HTMLElement;
    expect(member.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'PAR-WEB-01' }).parentElement?.querySelector('svg')).toBeNull();
  });

  it('shows a server once when it comes with several roles', async () => {
    // The cluster carries two roles: it and each member come twice in the summary.
    servers = [...SERVERS, SERVERS[0], SERVERS[1], SERVERS[2]];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'node CheeseTrack' }));
      await screen.findByRole('button', { name: 'PAR-SQL-CL01' });
      const names = screen.getAllByRole('button').map((button) => button.textContent).filter((text) => /^PAR-/.test(text ?? ''));
      expect(names).toEqual(['PAR-SQL-CL01', 'PAR-SQL-01', 'PAR-SQL-02', 'PAR-WEB-01']);
      expect(errors.mock.calls.some((call) => String(call[0]).includes('same key'))).toBe(false);
    } finally {
      servers = SERVERS;
      errors.mockRestore();
    }
  });

  it('opens the page of a member from its line', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node CheeseTrack' }));
    fireEvent.click(await screen.findByRole('button', { name: 'PAR-SQL-02' }));
    expect(screen.getByTestId('where').textContent).toBe('/it/assets/sql-2');
  });

  it('opens the application workspace from the panel', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node CheeseTrack' }));
    fireEvent.click(await screen.findByRole('button', { name: 'pages.interfaceMap.openApplication' }));
    expect(screen.getByTestId('where').textContent).toBe('/it/applications/app-1');
  });
});

describe('InterfaceMapPage panel addresses', () => {
  beforeEach(() => { get.mockReset(); });
  afterEach(() => { servers = SERVERS; summaryReference = undefined; });

  it('opens a server by its reference', async () => {
    servers = SERVERS.map((server) => (server.id === 'sql-2' ? { ...server, asset_reference: 'SRV-12' } : server));
    summaryReference = 'APP-1';
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node CheeseTrack' }));
    fireEvent.click(await screen.findByRole('button', { name: 'PAR-SQL-02' }));
    expect(screen.getByTestId('where').textContent).toBe('/it/assets/SRV-12');
  });

  it('opens the application by its reference', async () => {
    summaryReference = 'APP-1';
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'node CheeseTrack' }));
    fireEvent.click(await screen.findByRole('button', { name: 'pages.interfaceMap.openApplication' }));
    expect(screen.getByTestId('where').textContent).toBe('/it/applications/APP-1');
  });
});

describe('InterfaceMapPage connection card', () => {
  const maps = [en, fr, de, es];

  beforeEach(() => { get.mockReset(); });

  it('says Open connection in the four languages, with the connection map wording', () => {
    expect(maps.map((locale) => locale.pages.interfaceMap.openConnection)).toEqual([
      'Open connection',
      'Ouvrir la connexion',
      'Verbindung öffnen',
      'Abrir conexión',
    ]);
    expect(maps.map((locale) => locale.pages.interfaceMap.openConnection)).toEqual(
      maps.map((locale) => locale.pages.connectionMap.openConnection),
    );
  });

  it('opens the interface card by business reference', async () => {
    renderPage('/it/interface-map?environment=dev&focusInterfaceId=INT-1', {
      ...DEPLOYED_MAP, interfaces: LINKED_MAP.interfaces.map((row) => ({ ...row, interface_reference: 'INT-1' })),
    });
    expect(await screen.findByRole('button', { name: 'pages.interfaceMap.openConnection' })).toBeVisible();
  });

  it.each([['INT-2', 'interfaceMap.noBindings'], ['INT-3', 'maps.filtered'], ['INT-4', 'interfaceMap.unavailable']])('explains why %s is absent even with other routes', async (ref, reason) => {
    renderPage('/it/interface-map?environment=dev&focusInterfaceId=' + ref, DEPLOYED_MAP);
    expect(await screen.findByText('pages.' + reason)).toBeVisible();
    expect(screen.queryByText('pages.interfaceMap.empty')).toBeNull();
  });

  it('opens the connection workspace from the card', async () => {
    renderPage('/it/interface-map?environment=dev&focusInterfaceId=if-1', DEPLOYED_MAP);
    fireEvent.click(await screen.findByRole('button', { name: 'pages.interfaceMap.openConnection' }));
    expect(screen.queryByRole('button', { name: 'common:buttons.edit' })).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('/it/connections/CN-1');
  });
});

describe('InterfaceMapPage deployments in the view by instance', () => {
  beforeEach(() => { get.mockReset(); });

  it('names the deployments a binding joins when their environment holds several', async () => {
    renderPage('/it/interface-map?environment=dev&focusInterfaceId=if-1&focusBindingId=bind-1', { ...LINKED_MAP, technical: technical([], true) });
    expect(await screen.findByTestId('node-detail-dep-app-1')).toHaveTextContent('Takeover · Kaas BV');
  });

  it('gives the environment alone when it suffices', async () => {
    renderPage('/it/interface-map?environment=dev&focusInterfaceId=if-1&focusBindingId=bind-1', { ...LINKED_MAP, technical: technical() });
    expect(await screen.findByTestId('node-detail-dep-app-1')).toHaveTextContent(/enums.environment.dev$/);
    expect(screen.getByTestId('node-detail-dep-app-2')).toHaveTextContent(/enums.environment.dev$/);
  });
});

describe('InterfaceMapPage connection map link', () => {
  beforeEach(() => { get.mockReset(); });

  it('opens the connection map on every environment, where the connection shows whatever its ends', async () => {
    renderPage('/it/interface-map?environment=dev&focusInterfaceId=if-1', DEPLOYED_MAP);
    fireEvent.click(await screen.findByRole('button', { name: 'pages.interfaceMap.viewInConnectionMap' }));
    expect(screen.getByTestId('where').textContent).toBe('/it/connection-map');
    const params = new URLSearchParams(screen.getByTestId('search').textContent || '');
    expect(params.get('environment')).toBe('all');
    expect(params.get('lifecycles')).toBe('planned');
    expect(params.get('focusConnectionId')).toBe('conn-1');
    expect(params.get('depth')).toBe('1');
    expect(params.get('rootIds')).toBe('srv-a,srv-b');
    expect(get).toHaveBeenCalledWith('/interfaces/if-1/connection-links', { params: { environment: 'dev', view: 'usages' }, signal: expect.any(AbortSignal) });
  });
});

describe('InterfaceMapPage lifecycle filter', () => {
  const field = () => screen.getByRole('combobox', { name: 'common.lifecycle', hidden: true });
  const mapCalls = () => get.mock.calls.filter(([url]) => url === '/interfaces/map').map(([, config]) => config.params.lifecycles);

  it('reads the lifecycles of the address, asks the map for them, and falls back on active', async () => {
    get.mockReset();
    renderPage('/it/interface-map?lifecycles=active,planned');
    await waitFor(() => expect(mapCalls()).toContain('active,planned'));
    expect(field().textContent).toBe('pages.maps.active, planned');
    fireEvent.mouseDown(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'planned' }));
    await waitFor(() => expect(mapCalls()[mapCalls().length - 1]).toBe('active'));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'pages.maps.active' }));
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'pages.maps.active' })).toHaveAttribute('aria-selected', 'true');
    expect(mapCalls()[mapCalls().length - 1]).toBe('active');
  });
});

describe('InterfaceMapPage link labels', () => {
  beforeEach(() => { get.mockReset(); });
  const select = () => screen.getByRole('combobox', { name: 'pages.maps.linkLabel' });
  const labelOf = (id: string) => screen.getByTestId(`link-label-${id}`).textContent;
  const choose = async (optionName: string) => {
    fireEvent.mouseDown(select());
    fireEvent.click(await screen.findByRole('option', { name: optionName }));
  };

  // The same interface with its business code, next to LINKED_MAP which has none.
  const CODED_MAP = {
    ...LINKED_MAP,
    interfaces: [{ ...LINKED_MAP.interfaces[0], interface_id: 'IF-CODE-9' }],
  };

  it('offers the code, the reference and the name, the code first', async () => {
    renderPage('/it/interface-map?focusInterfaceId=if-1', CODED_MAP);
    await screen.findByRole('button', { name: 'node CheeseTrack' });
    expect(select().textContent).toBe('pages.interfaces.columns.interfaceCode');
    fireEvent.mouseDown(select());
    expect(await screen.findByRole('option', { name: 'pages.interfaces.columns.interfaceCode' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'pages.interfaces.columns.reference' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'common.name' })).toBeTruthy();
  });

  it('labels the links of both views with the chosen field, and keeps the choice', async () => {
    const middleware = ['mw-1', 'mw-2'];
    renderPage('/it/interface-map?focusInterfaceId=if-1', {
      ...CODED_MAP, technical: technical(middleware),
      nodes: [...CODED_MAP.nodes, ...middleware.map(id => ({ ...MAP.nodes[0], id, name: id }))],
    });
    await screen.findByRole('button', { name: 'node CheeseTrack' });
    expect(labelOf(LINK)).toBe('IF-CODE-9');
    await choose('pages.interfaces.columns.reference');
    expect(labelOf(LINK)).toBe('IF-1');
    await choose('common.name');
    expect(labelOf(LINK)).toBe('Orders');

    // By instance: the legs of the interface carry the same fields.
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.interface.tabs.environments' }));
    const segments = ['edge-0', 'edge-1', 'edge-2'];
    const field = (id: string) => labelOf(id)?.split(' · ')[0];
    await screen.findByTestId('link-label-edge-0');
    expect(segments.map(field)).toEqual(['Orders', 'Orders', 'Orders']);
    await choose('pages.interfaces.columns.interfaceCode');
    expect(segments.map(field)).toEqual(['IF-CODE-9', 'IF-CODE-9', 'IF-CODE-9']);
    await choose('pages.interfaces.columns.reference');

    // A filter change keeps the choice too.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.interfaceMap.company' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    await waitFor(() => expect(segments.map(field)).toEqual(['IF-1', 'IF-1', 'IF-1']));
  });

  it('falls back on the reference when the interface has no code', async () => {
    renderPage('/it/interface-map?focusInterfaceId=if-1', LINKED_MAP);
    await screen.findByRole('button', { name: 'node CheeseTrack' });
    expect(labelOf(LINK)).toBe('IF-1');
    await choose('common.name');
    expect(labelOf(LINK)).toBe('Orders');
  });

  it('names the interface in the panel even when two share a name, whatever the choice', async () => {
    const twins = {
      ...LINKED_MAP,
      nodes: [...LINKED_MAP.nodes, { ...LINKED_MAP.nodes[1], id: 'app-3', name: 'Warehouse' }],
      interfaces: [
        { ...LINKED_MAP.interfaces[0], id: 'if-1', interface_id: 'CODE-1', interface_reference: 'IF-1', name: 'Orders sync' },
        { ...LINKED_MAP.interfaces[0], id: 'if-2', interface_id: 'CODE-2', interface_reference: 'IF-2', name: 'Orders sync', source_application_ids: ['app-2'], target_application_ids: ['app-3'], flows: [{ ...FLOW, source_application_id: 'app-2', target_application_id: 'app-3' }] },
      ],
    };
    renderPage('/it/interface-map?focusInterfaceId=if-2', twins);
    await screen.findByRole('button', { name: 'node CheeseTrack' });

    // Both links show the same name, the choice of the person.
    await choose('common.name');
    expect(labelOf(LINK)).toBe('Orders sync');
    expect(labelOf('if-2:in-1:out-1')).toBe('Orders sync');

    // The panel keeps the identity of the interface: its code, unique per tenant, and the
    // button joins the right record even when two interfaces share a name.
    expect(await screen.findByRole('heading', { name: 'CODE-2' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaceMap.openInterface' }));
    expect(screen.getByTestId('where').textContent).toBe('/it/interfaces/IF-2');
  });
});
