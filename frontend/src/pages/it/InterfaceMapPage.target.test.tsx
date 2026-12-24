import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import InterfaceMapPage from './InterfaceMapPage';

const get = vi.hoisted(() => vi.fn());
// The key, then the values it receives, so a test reads what the sentence names.
const translation = vi.hoisted(() => ({
  t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
  i18n: { language: 'en', resolvedLanguage: 'en' },
}));
vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => undefined }, useTranslation: () => translation }));
vi.mock('../../api', () => ({ default: { get } }));
const catalog = vi.hoisted(() => ({ data: undefined }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => catalog }));
const enums = vi.hoisted(() => ({ settings: null, byField: { interfaceType: [{ code: 'partner', label: 'Partner' }, { code: 'internal', label: 'Internal' }] }, labelFor: () => '', entityName: (_code: string, fallback?: string) => fallback ?? '' }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => enums }));
// The graph is a canvas: a button per node, and a button per link naming its two ends.
vi.mock('./components/InterfaceMapGraph', async () => {
  const actual = await vi.importActual<typeof import('./components/InterfaceMapGraph')>('./components/InterfaceMapGraph');
  return {
    resolveLinkLabel: actual.resolveLinkLabel,
    default: (props: React.ComponentProps<typeof actual.default>) => (
      <div data-testid="map" data-paths={props.selectedPaths?.join(' ') ?? ''}>
        {props.nodes.map((node) => (
          <button key={node.id} data-testid="node" data-detail={node.detail ?? ''} onClick={() => props.onSelectNode?.(node.id)}>{node.name}</button>
        ))}
        {props.links.map((link) => (
          <button key={link.id} data-testid="link" data-label={actual.resolveLinkLabel(link, props.linkLabelMode ?? 'code')}
            onClick={() => props.onSelectLink?.(link.id)}>
            {`${String(link.source)}>${String(link.target)}`}
          </button>
        ))}
      </div>
    ),
  };
});

// The shapes of `GET /interfaces/map?view=usages` (`interface-map-read.ts`), on the cases of its spec.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RECORDS = id(1), LAB = id(2), PHARMACY = id(3), HUB_A = id(4), HUB_B = id(5), BILLING = id(6);
const app = (appId: string, name: string) => ({ id: appId, name, lifecycle: 'active', criticality: 'high', external_facing: false });
const instance = (n: number, environment: string, extra: Record<string, unknown> = {}) => ({
  interface_instance_id: id(n), environment, name: null, lifecycle: 'active', used_environments: [environment],
  cross_environment: false, outside_interface_instance_environment: false, usage_count: 2, continuity: 'continuous', anomalies: [], ...extra,
});
const route = (n: number, name: string, instances: unknown[]) => ({
  id: id(100 + n), interface_id: `MOV-${n}`, interface_reference: `INT-${n}`, name,
  lifecycle: 'active', criticality: 'high', classification_incomplete: false, interface_type: null, data_category: 'operational', contains_pii: false,
  integration_route_type: 'via_middleware', bindings_count: 2, instances,
});
// The QA instance of Movements uses the extraction of Prod.
const QA_ON_PROD = instance(12, 'qa', {
  name: 'Lab QA', used_environments: ['prod', 'qa'], cross_environment: true, outside_interface_instance_environment: true, continuity: 'discontinuous',
});
const MOVEMENTS = route(1, 'Movements', [instance(11, 'prod'), QA_ON_PROD]);
const PRESCRIPTIONS = route(2, 'Prescriptions', [instance(21, 'prod')]);
const NODES = [app(RECORDS, 'Records'), app(LAB, 'Lab'), app(PHARMACY, 'Pharmacy'), app(HUB_A, 'Hub A'), app(HUB_B, 'Hub B')];

// The shapes of `GET /interfaces/map?view=flows` (`interface-flow-map.ts`).
const flow = (n: number, source: string, target: string, relays: string[] = [], extra: Record<string, unknown> = {}) => ({
  input_leg_id: id(700 + n), output_leg_id: id(750 + n), source_application_id: source, target_application_id: target,
  relay_application_ids: relays, route: relays.length ? 'via_middleware' : 'direct', messages: [], companies: [], ...extra,
});
const described = (n: number, name: string, flows: ReturnType<typeof flow>[], environments: string[] = ['prod'], extra: Record<string, unknown> = {}) => ({
  id: id(100 + n), interface_id: `MOV-${n}`, interface_reference: `INT-${n}`, name, lifecycle: 'active', criticality: 'high', contains_pii: false,
  source_application_ids: [...new Set(flows.map((f) => f.source_application_id))], target_application_ids: [...new Set(flows.map((f) => f.target_application_id))],
  flows, instance_count: environments.length, instance_environments: environments, ...extra,
});
const F_MOVEMENTS = described(1, 'Movements', [flow(1, RECORDS, LAB, [HUB_A, HUB_B], { messages: [{ id: id(801), name: 'Orders' }], companies: [{ id: id(811), name: 'North' }] })], ['prod', 'qa']);
const F_PRESCRIPTIONS = described(2, 'Prescriptions', [flow(2, RECORDS, PHARMACY, [], { route: 'via_middleware' })], []);
// Hub A relays Movements and is the source of its own report.
const F_REPORT = described(3, 'Relay report', [flow(3, HUB_A, LAB)], ['qa']);
const flowMap = (interfaces: unknown[]) => ({ lifecycles: ['active'], interface_types: [], companies: [], group_company_ids: [], nodes: NODES, interfaces });
const FLOWS = flowMap([F_MOVEMENTS, F_PRESCRIPTIONS, F_REPORT]);
function Where() {
  const location = useLocation();
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(entry: string, answer: (params: Record<string, unknown>) => Promise<unknown> | unknown,
  other: (url: string) => Promise<unknown> | unknown = () => ({ items: [], withheld: null })) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  get.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
    if (url === '/interfaces/map') return { data: await answer(config?.params ?? {}) };
    return { data: await other(url) };
  });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/it/interface-map" element={<><InterfaceMapPage /><Where /></>} />
            <Route path="/it/interfaces/:id/:tab" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return client;
}

const mapCalls = () => get.mock.calls.filter(([url]) => url === '/interfaces/map').map(([, config]) => config.params);
const lastCall = () => mapCalls()[mapCalls().length - 1];
const pairs = () => screen.queryAllByTestId('link').map((link) => link.textContent).sort();
const where = () => screen.getByTestId('where').textContent ?? '';
const refusal = { response: { status: 400, data: { code: 'INTERFACE_QUERY_INVALID', params: { field: 'used_environment' } } } };

describe('InterfaceMapPage, the view by flow', () => {
  beforeEach(() => { get.mockReset(); });
  const drawn = [`${HUB_A}>${LAB}`, `${RECORDS}>${LAB}`, `${RECORDS}>${PHARMACY}`].sort();
  const tab = (name: 'flow' | 'environments') => screen.getByRole('tab', { name: `workspace.interface.tabs.${name}` });

  it('opens on every described flow, without any filter on the instances', async () => {
    renderPage('/it/interface-map', () => FLOWS);
    await waitFor(() => expect(pairs()).toEqual(drawn));
    expect(mapCalls()).toEqual([{ view: 'flows', lifecycles: 'active' }]);
    expect(tab('flow')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByTestId('node').map((node) => node.textContent)).toEqual(['Records', 'Lab', 'Pharmacy', 'Hub A']);
    for (const name of ['environment', 'deployments']) expect(screen.queryByRole('combobox', { name: `components.interfaceSelection.${name}` })).toBeNull();
    // The depth counts from chosen applications: none is chosen yet.
    expect(screen.getByRole('combobox', { name: 'pages.maps.depth' })).toHaveAttribute('aria-disabled', 'true');
    expect(where()).toBe('/it/interface-map');
  });

  it('goes through the middleware on demand, and keeps the choice in the address', async () => {
    renderPage('/it/interface-map', () => FLOWS);
    await waitFor(() => expect(pairs()).toHaveLength(3));
    fireEvent.click(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' }));
    await waitFor(() => expect(pairs()).toEqual([`${HUB_A}>${LAB}`, `${HUB_A}>${HUB_B}`, `${HUB_B}>${LAB}`, `${RECORDS}>${HUB_A}`, `${RECORDS}>${PHARMACY}`].sort()));
    // A flow that does not say its middleware says that it has one.
    expect(screen.getByRole('button', { name: `${RECORDS}>${PHARMACY}` })).toHaveAttribute('data-label', 'MOV-2 · it:enums.routeType.viaMiddleware');
    expect(mapCalls()).toHaveLength(1);
    expect(where()).toBe('/it/interface-map?middleware=1');
  });

  it('says the route, the middleware and what a flow carries, and gives access to its instances', async () => {
    renderPage('/it/interface-map', (params) => (params.view === 'flows' ? FLOWS : TECHNICAL));
    fireEvent.click(await screen.findByRole('button', { name: `${RECORDS}>${LAB}` }));
    expect(screen.getByText('Records → Lab')).toBeVisible();
    expect(screen.getByText('Movements')).toBeVisible();
    expect(screen.getByText('pages.interfaceMap.middlewareValue {"value":"Hub A → Hub B"}')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Orders' })).toHaveAttribute('href', `/it/interfaces/INT-1/data-mapping?message=${id(801)}`);
    expect(screen.getByText(/North/)).toBeVisible();
    expect(linkCalls()).toHaveLength(0);
    await waitFor(() => expect(where()).toContain('focusInterfaceId=INT-1'));

    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaceMap.seeInstances {"count":2}' }));
    // The first leg of its instances opens, its own path highlighted.
    await waitFor(() => expect(where()).toContain(`focusBindingId=${id(401)}`));
    expect(mapCalls()[mapCalls().length - 1]).toEqual({ view: 'usages', environment: 'prod', lifecycles: 'active' });
    expect(where()).toContain('view=instances');
    expect(tab('environments')).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getByTestId('map').dataset.paths).toBe(id(11)));
    expect(await screen.findAllByRole('button', { name: 'INT-1 · Movements' })).toHaveLength(3);
  });

  it('opens the instances in every environment when none is in the one shown, and offers none without instance', async () => {
    renderPage('/it/interface-map', (params) => (params.view === 'flows' ? FLOWS : TECHNICAL));
    fireEvent.click(await screen.findByRole('button', { name: `${RECORDS}>${PHARMACY}` }));
    expect(screen.queryByRole('button', { name: /seeInstances/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `${HUB_A}>${LAB}` }));
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaceMap.seeInstances {"count":1}' }));
    await waitFor(() => expect(lastCall()).toEqual({ view: 'usages', environment: 'all', lifecycles: 'active' }));
  });

  it('carries the chosen applications from one view to the other', async () => {
    renderPage(`/it/interface-map?rootIds=${LAB}&depth=1`, (params) => (params.view === 'flows' ? FLOWS : TECHNICAL));
    await waitFor(() => expect(pairs()).toEqual([`${HUB_A}>${LAB}`, `${RECORDS}>${LAB}`].sort()));
    fireEvent.click(tab('environments'));
    await waitFor(() => expect(where()).toContain(`rootIds=${encodeURIComponent([D_NORTH, D_SOUTH, D_QA].join(','))}`));
    expect(where()).toContain('depth=1');
    expect(screen.queryAllByTestId('node').map((node) => node.textContent).sort()).toEqual(['Hub A', 'Lab', 'Lab', 'Lab', 'Records']);
    fireEvent.click(tab('flow'));
    await waitFor(() => expect(where()).toBe(`/it/interface-map?rootIds=${LAB}&depth=1`));
    await waitFor(() => expect(pairs()).toEqual([`${HUB_A}>${LAB}`, `${RECORDS}>${LAB}`].sort()));
  });

  it('keeps the filters of the instances aside when the flows come back', async () => {
    renderPage('/it/interface-map?environment=qa&used_environment=prod', (params) => (params.view === 'flows' ? FLOWS : TECHNICAL));
    await waitFor(() => expect(mapCalls()).toEqual([{ view: 'usages', environment: 'qa', used_environment: 'prod', lifecycles: 'active' }]));
    await waitFor(() => expect(pairs()).toHaveLength(6));
    fireEvent.click(tab('flow'));
    await waitFor(() => expect(pairs()).toEqual(drawn));
    expect(lastCall()).toEqual({ view: 'flows', lifecycles: 'active' });
    expect(new URLSearchParams(where().split('?')[1]).get('view')).toBe('flows');
    fireEvent.click(tab('environments'));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'components.interfaceSelection.environment' })).toHaveTextContent('enums.environment.qa'));
  });

  it.each([['', 'flows'], ['environment=prod', 'flows'], ['environment=all', 'flows'], ['focusInterfaceId=INT-1', 'flows'], ['cross_environment=false', 'flows'],
    ['environment=qa', 'usages'], ['used_environment=prod', 'usages'], ['technical=1', 'usages'], [`focusInstanceId=${id(11)}`, 'usages'],
    [`focusBindingId=${id(401)}`, 'usages'], ['view=flows&environment=qa', 'flows'], ['view=instances', 'usages']])('opens the address "%s" on %s', async (query, view) => {
    renderPage(`/it/interface-map?${query}`, (params) => (params.view === 'flows' ? FLOWS : TECHNICAL));
    await waitFor(() => expect(mapCalls()[0]).toMatchObject({ view }));
  });

  it('opens the interface of the address, an application without instance included', async () => {
    renderPage('/it/interface-map?focusInterfaceId=INT-2', () => FLOWS);
    expect(await screen.findByText('Records → Pharmacy')).toBeVisible();
    await waitFor(() => expect(where()).toContain('focusPairId='));
    const address = where();
    cleanup();
    renderPage(address, () => FLOWS);
    expect(await screen.findByText('Records → Pharmacy')).toBeVisible();
  });

  it('asks which flow when the interface of the address has several', async () => {
    const many = described(1, 'Movements', [flow(1, RECORDS, LAB, [HUB_A]), flow(2, RECORDS, PHARMACY, [HUB_A])]);
    renderPage('/it/interface-map?focusInterfaceId=INT-1&middleware=1', () => flowMap([many]));
    fireEvent.click(await screen.findByRole('button', { name: /^Records → Pharmacy · / }));
    expect(screen.queryByRole('button', { name: /^Records → Lab · / })).toBeNull();
    expect(screen.getByText('Records → Pharmacy')).toBeVisible();
  });

  it.each([['INT-9', 'pages.maps.filtered {"ref":"INT-9"}'], ['INT-5', 'pages.interfaceMap.noFlow {"ref":"INT-5"}']])('explains why %s is not drawn and leads to its flow', async (ref, text) => {
    const incomplete = described(5, 'Draft', [], [], { source_application_ids: [RECORDS] });
    renderPage(`/it/interface-map?focusInterfaceId=${ref}`, () => flowMap([F_MOVEMENTS, incomplete]), () => ({ interface_reference: ref }));
    expect(await screen.findByText(text)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'workspace.interface.tabs.flow' }));
    expect(where()).toBe(`/it/interfaces/${ref}/flow`);
  });

  it('replaces an interface of the address the map does not show with the link clicked', async () => {
    renderPage('/it/interface-map?focusInterfaceId=INT-9', () => FLOWS);
    expect(await screen.findByText('pages.interfaceMap.unavailable')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: `${RECORDS}>${PHARMACY}` }));
    await waitFor(() => expect(where()).toContain('focusInterfaceId=INT-2'));
    expect(screen.queryByText('pages.interfaceMap.unavailable')).toBeNull();
  });

  it('checks access to servers for all deployments of an application each time its panel opens', async () => {
    let allowed = true;
    renderPage('/it/interface-map', () => FLOWS, async () => {
      if (!allowed) throw { response: { status: 403, data: { code: 'MODULE_RIGHT_REQUIRED' } } };
      return { id: HUB_A, name: 'Hub A', assigned_servers: [{ id: LAB, name: 'Restricted server', environment: 'prod' }] };
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Hub A' }));
    await screen.findByText('Restricted server');
    expect(get).toHaveBeenCalledWith(`/applications/${HUB_A}/map-summary`, { params: { view: 'usages' }, signal: expect.any(AbortSignal) });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.close' }));
    allowed = false;
    fireEvent.click(screen.getByRole('button', { name: 'Hub A' }));
    expect(document.body).not.toHaveTextContent('Restricted server');
    await waitFor(() => expect(get.mock.calls.filter(([url]) => url.endsWith('/map-summary'))).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText('pages.maps.loadingDetails')).toBeNull());
    expect(document.body).not.toHaveTextContent('Restricted server');
  });

  it('keeps the interfaces of the chosen types, those without a type included, and says it in the address', async () => {
    renderPage('/it/interface-map?interface_types=partner', (params) => (params.interface_types ? flowMap([F_MOVEMENTS]) : FLOWS));
    await waitFor(() => expect(pairs()).toHaveLength(1));
    expect(lastCall()).toEqual({ view: 'flows', lifecycles: 'active', interface_types: 'partner' });
    const field = screen.getByRole('combobox', { name: 'pages.interfaces.columns.interfaceType' });
    expect(field).toHaveTextContent('Partner');

    fireEvent.mouseDown(field);
    fireEvent.click(await screen.findByRole('option', { name: 'Not set' }));
    await waitFor(() => expect(lastCall().interface_types).toBe('partner,-'));
    expect(new URLSearchParams(where().split('?')[1]).get('interface_types')).toBe('partner,-');

    fireEvent.click(screen.getByRole('option', { name: 'pages.interfaceMap.allTypes' }));
    await waitFor(() => expect(pairs()).toHaveLength(3));
    expect(lastCall()).not.toHaveProperty('interface_types');
    expect(where()).not.toContain('interface_types');
  });

  it('never says "no interface" while the map loads or when it fails', async () => {
    renderPage('/it/interface-map', () => new Promise(() => undefined));
    expect(await screen.findByText('pages.interfaceMap.buildingFlows')).toBeVisible();
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
    cleanup();
    renderPage('/it/interface-map', () => Promise.reject(new Error('Network down')));
    expect(await screen.findByText('Network down')).toBeVisible();
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
  });
});

// The technical part of the same read (`technicalView` of `interface-map-read.ts`): deployments and edges.
const D_REC = id(201), D_HUB = id(202), D_NORTH = id(203), D_SOUTH = id(204), D_QA = id(205), D_PHARMA = id(206);
const SHARED = id(301);
const deployment = (depId: string, appId: string, name: string | null, environment: string, roles: string[], extra: Record<string, unknown> = {}) => ({
  id: depId, application_id: appId, application_name: NODES.find((node) => node.id === appId)?.name ?? null, name, environment,
  companies: [], shared: false, alone: name === null, roles, internal_usages: [], ...extra,
});
const usage = (n: number, interfaceId: string, instanceN: number, legType: string, environment: string, ends: [string, string], extra: Record<string, unknown> = {}) => ({
  id: id(400 + n), interface_id: interfaceId, interface_instance_id: id(instanceN), interface_instance_name: null, interface_leg_id: id(500 + n),
  leg_type: legType, environment, source_environment: ends[0], target_environment: ends[1], cross_environment: ends[0] !== ends[1],
  outside_interface_instance_environment: ends[0] !== environment || ends[1] !== environment, anomalies: [], ...extra,
});
const edge = (edgeId: string, from: string, to: string, usages: ReturnType<typeof usage>[], shared: string | null = null, name: string | null = null) => ({
  id: edgeId, provenance: shared ? 'shared' : 'private', shared_config_id: shared, shared_leg_name: name,
  source_deployment_id: from, target_deployment_id: to, source_environment: usages[0].source_environment,
  target_environment: usages[0].target_environment, cross_environment: usages.some((u) => u.cross_environment),
  outside_interface_instance_environment: usages.some((u) => u.outside_interface_instance_environment), usage_count: usages.length, usages,
});
// One extraction Records Prod → Hub A Prod serves three instances of Movements (two Prod sites and the QA one);
// Lab has two Prod deployments; Prescriptions passes through the same Hub A deployment.
const SITES = { ...MOVEMENTS, instances: [instance(11, 'prod'), QA_ON_PROD, instance(13, 'prod', { name: 'South' })] };
const EXTRACT = edge(`shared:${SHARED}`, D_REC, D_HUB, [usage(1, SITES.id, 11, 'extract', 'prod', ['prod', 'prod']),
  usage(2, SITES.id, 12, 'extract', 'qa', ['prod', 'prod'], { interface_instance_name: 'Lab QA' }),
  usage(3, SITES.id, 13, 'extract', 'prod', ['prod', 'prod'], { interface_instance_name: 'South' })], SHARED, 'Movements');
const LOAD_NORTH = edge(`private:${id(404)}`, D_HUB, D_NORTH, [usage(4, SITES.id, 11, 'load', 'prod', ['prod', 'prod'])]);
const LOAD_SOUTH = edge(`private:${id(405)}`, D_HUB, D_SOUTH, [usage(5, SITES.id, 13, 'load', 'prod', ['prod', 'prod'])]);
const LOAD_QA = edge(`private:${id(406)}`, D_HUB, D_QA, [usage(6, SITES.id, 12, 'load', 'qa', ['prod', 'qa'])]);
const PRESC_IN = edge(`private:${id(407)}`, D_REC, D_HUB, [usage(7, PRESCRIPTIONS.id, 21, 'extract', 'prod', ['prod', 'prod'])]);
const PRESC_OUT = edge(`private:${id(408)}`, D_HUB, D_PHARMA, [usage(8, PRESCRIPTIONS.id, 21, 'load', 'prod', ['prod', 'prod'])]);
const TECHNICAL = {
  environment: 'prod', lifecycles: ['active'], companies: [], nodes: NODES, interfaces: [SITES, PRESCRIPTIONS],
  technical: {
    nodes: [deployment(D_REC, RECORDS, null, 'prod', ['source']),
      deployment(D_HUB, HUB_A, null, 'prod', ['middleware'], { internal_usages: [usage(9, SITES.id, 11, 'transform', 'prod', ['prod', 'prod'])] }),
      deployment(D_NORTH, LAB, 'North', 'prod', ['target']), deployment(D_SOUTH, LAB, 'South', 'prod', ['target']),
      deployment(D_QA, LAB, null, 'qa', ['target']), deployment(D_PHARMA, PHARMACY, null, 'prod', ['target'])],
    edges: [EXTRACT, LOAD_NORTH, LOAD_SOUTH, LOAD_QA, PRESC_IN, PRESC_OUT],
  },
};
const label = (from: string, to: string) => screen.getByRole('button', { name: `${from}>${to}` }).getAttribute('data-label');
const linkCalls = () => get.mock.calls.filter(([url]) => String(url).endsWith('/connection-links'));
const drawnInstances = () => waitFor(() => expect(screen.queryAllByTestId('node').some((node) => node.getAttribute('data-detail'))).toBe(true));
const answer = () => TECHNICAL;

describe('InterfaceMapPage, the view by instance', () => {
  beforeEach(() => { get.mockReset(); });

  it('asks for all once both filters are back to all', async () => {
    renderPage('/it/interface-map?environment=qa&cross_environment=true', answer);
    await drawnInstances();
    expect(mapCalls()[0]).toEqual({ view: 'usages', environment: 'qa', cross_environment: 'true', lifecycles: 'active' });
    for (const [name, all] of [['environment', 'allEnvironments'], ['deployments', 'allDeployments']]) {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: `components.interfaceSelection.${name}` }));
      fireEvent.click(screen.getByRole('option', { name: `components.interfaceSelection.${all}` }));
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    }
    await waitFor(() => expect(lastCall()).toEqual({ view: 'usages', environment: 'all', lifecycles: 'active' }));
    expect(where()).toContain('environment=all');
    expect(where()).toContain('view=instances');
    expect(where()).not.toContain('cross_environment');
  });

  it('clears a refused selection, and shows no map under it', async () => {
    let refuse = true;
    renderPage('/it/interface-map?used_environment=moon', () => (refuse ? Promise.reject(refusal) : TECHNICAL));
    expect(await screen.findByText('components.interfaceSelection.invalid')).toBeVisible();
    expect(screen.queryAllByTestId('link')).toHaveLength(0);
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
    expect(screen.queryByText('pages.interfaceMap.loadFailed')).toBeNull();
    refuse = false;
    const alert = screen.getByText('components.interfaceSelection.invalid').closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(alert).getByRole('button', { name: 'components.interfaceSelection.clear' }));
    await drawnInstances();
    expect(where()).not.toContain('used_environment');
  });

  it('says which environment it builds', async () => {
    renderPage('/it/interface-map?view=instances', () => new Promise(() => undefined));
    expect(await screen.findByText('pages.interfaceMap.building {"env":"enums.environment.prod"}')).toBeVisible();
    cleanup();
    renderPage('/it/interface-map?view=instances&environment=all', () => new Promise(() => undefined));
    expect(await screen.findByText('pages.interfaceMap.buildingAll')).toBeVisible();
  });

  it('reads the same map by instance with its technical part, the whole selection included', async () => {
    renderPage('/it/interface-map?environment=all&used_environment=prod', answer);
    await drawnInstances();
    expect(mapCalls()[mapCalls().length - 1]).toEqual({ view: 'usages', environment: 'all', used_environment: 'prod', lifecycles: 'active' });
  });

  it('draws one node per deployment, two Prod deployments of Lab told apart', async () => {
    renderPage('/it/interface-map?view=instances', answer);
    await drawnInstances();
    const labs = screen.getAllByRole('button', { name: 'Lab' }).map((node) => node.getAttribute('data-detail'));
    expect(labs).toEqual(['it:enums.environment.prod · North', 'it:enums.environment.prod · South', 'it:enums.environment.qa']);
    expect(screen.getAllByTestId('node')).toHaveLength(6);
  });

  it('draws one link per edge: a shared configuration named and counted, a private usage by its interface and leg, gaps written', async () => {
    renderPage('/it/interface-map?view=instances', answer);
    await drawnInstances();
    expect(pairs()).toEqual([`${D_HUB}>${D_NORTH}`, `${D_HUB}>${D_PHARMA}`, `${D_HUB}>${D_QA}`, `${D_HUB}>${D_SOUTH}`, `${D_REC}>${D_HUB}`, `${D_REC}>${D_HUB}`].sort());
    const extract = screen.getAllByRole('button', { name: `${D_REC}>${D_HUB}` }).map((link) => link.getAttribute('data-label'));
    expect(extract).toContain('Movements · pages.interfaceMap.technical.instances {"count":3} · pages.interfaceMap.technical.outside');
    expect(label(D_HUB, D_NORTH)).toBe('MOV-1 · it:enums.legType.load {"defaultValue":"load"}');
    expect(label(D_HUB, D_QA)).toBe('MOV-1 · it:enums.legType.load {"defaultValue":"load"} · enums.environment.prod → enums.environment.qa · pages.interfaceMap.technical.outside');
    // The transformation inside Hub A is not drawn.
    expect(pairs()).not.toContain(`${D_HUB}>${D_HUB}`);
  });

  it('reopens the exact private binding, including the attachment and the second site', async () => {
    renderPage(`/it/interface-map?environment=prod&focusInterfaceId=INT-1&focusInstanceId=${id(13)}&focusBindingId=${id(405)}`, answer);
    expect(await screen.findByRole('button', { name: 'INT-1 · Movements' })).toBeVisible();
    // A single instance is named, not counted.
    expect(screen.queryByText(/technical.instances/)).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' })).toBeNull();
    expect(where()).toContain(`focusBindingId=${id(405)}`);
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_NORTH}` }));
    await waitFor(() => expect(where()).toContain(`focusBindingId=${id(404)}`));
    expect(where()).toContain(`focusInstanceId=${id(11)}`);
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.close' }));
    await waitFor(() => expect(where()).not.toContain('focus'));
  });

  it('opens the requested usage first on a shared edge even when it is below the ten visible cards', async () => {
    const usages = [...Array.from({ length: 10 }, (_, n) => usage(40 + n, SITES.id, 100 + n, 'extract', 'prod', ['prod', 'prod'])), EXTRACT.usages[1]];
    const crowded = { ...TECHNICAL, technical: { ...TECHNICAL.technical, edges: [{ ...EXTRACT, usages, usage_count: 11 }] } };
    renderPage(`/it/interface-map?environment=all&focusInterfaceId=INT-1&focusInstanceId=${id(12)}&focusBindingId=${id(402)}`, () => crowded);
    expect(await screen.findByText('Lab QA')).toBeVisible();
    expect(where()).toContain(`focusBindingId=${id(402)}`);
    // The shared link carries eleven routes: only the one asked for is highlighted.
    expect(screen.getByTestId('map').dataset.paths).toBe(id(12));
    fireEvent.click(screen.getAllByRole('button', { name: 'INT-1 · Movements' })[0]);
    expect(where()).toBe(`/it/interfaces/INT-1/environments?instance=${id(12)}`);
  });

  it.each(['filtered', 'missing', 'unavailable'])('does not silently select a sibling when a binding is %s', async state => {
    const message = { filtered: 'bindingFiltered', missing: 'bindingMissing', unavailable: 'unavailable' }[state]!;
    renderPage(`/it/interface-map?focusInterfaceId=INT-1&focusInstanceId=${id(13)}&focusBindingId=${id(499)}`, answer,
      () => state === 'unavailable' ? Promise.reject({}) : { interface_reference: 'INT-1',
        instances: [{ id: id(13), usages: state === 'filtered' ? [{ id: id(499) }] : [] }] });
    expect(await screen.findByText(new RegExp(`pages.interfaceMap.${message}`))).toBeVisible();
    expect(linkCalls()).toHaveLength(0);
    if (state === 'unavailable') expect(screen.queryByRole('button', { name: 'workspace.interface.tabs.environments' })).toBeNull();
  });

  it('lists the usages of a shared link, opens one, and reads its connections once', async () => {
    const links = { items: [
      { id: id(601), owner: 'shared_config', shared_config_id: SHARED, connection: { id: id(611), connection_reference: 'CONN-4', name: 'DPI to hub',
        protocol_codes: ['sftp'], source_server_name: 'DPI-01', destination_server_id: id(613) },
      usages: [{ interface_binding_id: id(401), interface_instance_name: null, environment: 'prod', leg_type: 'extract' },
        { interface_binding_id: id(403), interface_instance_name: 'South', environment: 'prod', leg_type: 'extract' }] },
      { id: id(602), owner: 'binding', shared_config_id: null, connection: { id: id(612), connection_reference: 'CONN-5', name: 'Other' },
        usages: [{ interface_binding_id: id(404) }] },
    ], withheld: null };
    renderPage('/it/interface-map?view=instances', answer, () => links);
    await drawnInstances();
    const shared = screen.getAllByRole('button', { name: `${D_REC}>${D_HUB}` })
      .find((link) => link.getAttribute('data-label')?.startsWith('Movements'))!;
    fireEvent.click(shared);
    expect(await screen.findByText('pages.interfaceMap.technical.instances {"count":3}')).toBeVisible();
    expect(await screen.findByText('CONN-4')).toBeVisible();
    expect(screen.getByText('pages.interfaceMap.destinationValue {"value":"-"}')).toBeVisible();
    expect(screen.queryByText('CONN-5')).toBeNull();
    expect(screen.getByText('pages.interfaceMap.protocolsValue {"value":"sftp"}')).toBeVisible();
    expect(screen.getByText('pages.interfaceMap.sourceValue {"value":"DPI-01"}')).toBeVisible();
    expect(screen.getByRole('button', { name: 'pages.interfaceMap.viewInConnectionMap' })).toBeVisible();
    expect(screen.getByText('pages.interfaceMap.bindingValue {"env":"enums.environment.prod","leg":"it:enums.legType.extract {\\"defaultValue\\":\\"extract\\"}"}')).toBeVisible();
    expect(screen.getByText('pages.interfaceMap.bindingValue {"env":"South · enums.environment.prod","leg":"it:enums.legType.extract {\\"defaultValue\\":\\"extract\\"}"}')).toBeVisible();
    expect(linkCalls()).toEqual([[`/interfaces/${SITES.id}/connection-links`, expect.objectContaining({ params: { view: 'usages', environment: 'prod' } })]]);
    expect(screen.getAllByRole('button', { name: 'INT-1 · Movements' })).toHaveLength(3);
    fireEvent.click(screen.getAllByRole('button', { name: 'INT-1 · Movements' })[1]);
    expect(where()).toBe(`/it/interfaces/INT-1/environments?instance=${id(12)}`);
  });

  it('keeps the private link of its own usage, and shows ten usages with the rest counted', async () => {
    const many = Array.from({ length: 12 }, (_, n) => usage(20 + n, SITES.id, 11, 'extract', 'prod', ['prod', 'prod']));
    const crowded = { ...TECHNICAL, technical: { ...TECHNICAL.technical, edges: [edge(`shared:${SHARED}`, D_REC, D_HUB, many, SHARED, 'Movements'), LOAD_NORTH] } };
    renderPage('/it/interface-map?view=instances', () => crowded);
    await drawnInstances();
    fireEvent.click(screen.getByRole('button', { name: `${D_REC}>${D_HUB}` }));
    expect(await screen.findByText('pages.interfaceMap.technical.moreUsages {"count":2}')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'INT-1 · Movements' })).toHaveLength(10);
  });

  it('checks access again when two successive technical links belong to the same interface', async () => {
    renderPage('/it/interface-map?view=instances', answer, () => ({ items: [], withheld: 'infrastructure' }));
    await drawnInstances();
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_NORTH}` }));
    await screen.findByText('pages.interfaceMap.technical.connectionsWithheld');
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_SOUTH}` }));
    await waitFor(() => expect(linkCalls()).toHaveLength(2));
  });

  it('says connections withheld or failed, never none', async () => {
    renderPage('/it/interface-map?view=instances', answer, () => ({ items: [], withheld: 'infrastructure' }));
    await drawnInstances();
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_NORTH}` }));
    expect(await screen.findByText('pages.interfaceMap.technical.connectionsWithheld')).toBeVisible();
    expect(screen.queryByText('pages.interfaceMap.technical.noConnections')).toBeNull();
  });

  it('says a failed connection read, never none', async () => {
    renderPage('/it/interface-map?view=instances', answer, (url) => (url.endsWith('/connection-links') ? Promise.reject({}) : {}));
    await drawnInstances();
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_NORTH}` }));
    expect(await screen.findByText('messages.loadConnectionsFailed')).toBeVisible();
    expect(screen.queryByText('pages.interfaceMap.technical.noConnections')).toBeNull();
  });

  it('opens a deployment: its roles, its internal transformation, its servers on this deployment', async () => {
    renderPage('/it/interface-map?view=instances', answer, (url) => (url.endsWith('/map-summary')
      ? { id: HUB_A, reference: 'APP-4', name: 'Hub A', description: null, editor: null, criticality: 'high', assigned_servers: [],
        assigned_servers_withheld: true, business_owners: [], it_owners: [], support_contacts: [] }
      : { items: [], withheld: null }));
    await drawnInstances();
    fireEvent.click(screen.getByRole('button', { name: 'Hub A' }));
    expect(await screen.findByText('pages.interfaceMap.technical.serversWithheld')).toBeVisible();
    expect(get).toHaveBeenCalledWith(`/applications/${HUB_A}/map-summary`, { params: { view: 'usages', app_instance_id: D_HUB }, signal: expect.any(AbortSignal) });
    expect(screen.getByText('pages.interfaceMap.technical.roles {"value":"it:workspace.interface.flow.middleware"}')).toBeVisible();
    expect(screen.getByText('pages.interfaceMap.technical.internal')).toBeVisible();
    expect(screen.getByText('it:enums.legType.transform {"defaultValue":"transform"}')).toBeVisible();
  });

  it('follows declared paths for the depth: two interfaces through the same hub deployment are not neighbours', async () => {
    renderPage('/it/interface-map?view=instances', answer);
    await drawnInstances();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.maps.applications' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Lab · it:enums.environment.prod · North' }));
    await waitFor(() => expect(screen.queryAllByTestId('node').map((node) => node.textContent).sort()).toEqual(['Hub A', 'Lab', 'Records']));
    await waitFor(() => expect(where()).toContain(`rootIds=${D_NORTH}`));
    expect(where()).toContain('depth=1');
    expect(screen.getByRole('combobox', { name: 'pages.maps.depth', hidden: true })).not.toHaveAttribute('aria-disabled');
    // Exactly the path of the North instance: the shared extraction and its load; Prescriptions stops at the hub.
    expect(screen.queryAllByTestId('link').map((link) => link.getAttribute('data-label')).sort()).toEqual([
      'MOV-1 · it:enums.legType.load {"defaultValue":"load"}',
      'Movements · pages.interfaceMap.technical.instances {"count":3} · pages.interfaceMap.technical.outside',
    ]);
    const address = where();
    cleanup();
    renderPage(address, answer);
    expect(screen.queryByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' })).toBeNull();
    await waitFor(() => expect(screen.queryAllByTestId('node').map((node) => node.textContent).sort()).toEqual(['Hub A', 'Lab', 'Records']));
    expect(where()).toBe(address);
  });
});
