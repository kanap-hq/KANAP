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
const app = (appId: string, name: string, isBusiness: boolean, isMiddleware: boolean) => ({
  id: appId, name, lifecycle: 'active', criticality: 'high', external_facing: false, is_business: isBusiness, is_middleware: isMiddleware,
  in_degree: 0, out_degree: 0, total_interfaces: 0,
});
const instance = (n: number, environment: string, extra: Record<string, unknown> = {}) => ({
  interface_instance_id: id(n), environment, name: null, lifecycle: 'active', used_environments: [environment],
  cross_environment: false, outside_interface_instance_environment: false, usage_count: 2, continuity: 'continuous', anomalies: [], ...extra,
});
const route = (n: number, name: string, source: string, target: string, middlewares: string[], instances: unknown[]) => ({
  id: id(100 + n), interface_id: `MOV-${n}`, interface_reference: `INT-${n}`, name, source_application_id: source, target_application_id: target,
  lifecycle: 'active', criticality: 'high', classification_incomplete: false, interface_type: null, data_category: 'operational', contains_pii: false,
  integration_route_type: middlewares.length ? 'via_middleware' : 'direct', bindings_count: 2, has_middleware: middlewares.length > 0,
  middleware_application_ids: middlewares, instances,
});
// The QA instance of Movements uses the extraction of Prod.
const QA_ON_PROD = instance(12, 'qa', {
  name: 'Lab QA', used_environments: ['prod', 'qa'], cross_environment: true, outside_interface_instance_environment: true, continuity: 'discontinuous',
});
const MOVEMENTS = route(1, 'Movements', RECORDS, LAB, [HUB_A, HUB_B], [instance(11, 'prod'), QA_ON_PROD]);
const PRESCRIPTIONS = route(2, 'Prescriptions', RECORDS, PHARMACY, [HUB_B], [instance(21, 'prod')]);
// Hub A relays Movements and is the business source of its report: a business node.
const REPORT = route(3, 'Relay report', HUB_A, LAB, [], [instance(31, 'prod')]);
const INVOICES = route(4, 'Invoices', LAB, BILLING, [HUB_B], [instance(41, 'prod')]);
const NODES = [app(RECORDS, 'Records', true, false), app(LAB, 'Lab', true, false), app(PHARMACY, 'Pharmacy', true, false),
  app(HUB_A, 'Hub A', true, true), app(HUB_B, 'Hub B', false, true)];
const target = (interfaces: unknown[], nodes: unknown[] = NODES, environment = 'prod') => ({ environment, lifecycles: ['active'], companies: [], nodes, interfaces });
const THREE = target([MOVEMENTS, PRESCRIPTIONS, REPORT]);
const FOUR = target([MOVEMENTS, PRESCRIPTIONS, REPORT, INVOICES], [...NODES, app(BILLING, 'Billing', true, false)]);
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

describe('InterfaceMapPage, business view of the interface model', () => {
  beforeEach(() => { get.mockReset(); });

  it('checks access to servers for all deployments of a business node each time its panel opens', async () => {
    let allowed = true;
    renderPage('/it/interface-map', () => THREE, async () => {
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
    renderPage('/it/interface-map?interface_types=partner', (params) => (params.interface_types ? target([MOVEMENTS]) : THREE));
    await waitFor(() => expect(pairs()).toHaveLength(1));
    expect(lastCall()).toEqual({ view: 'usages', environment: 'prod', lifecycles: 'active', includeBindings: false, interface_types: 'partner' });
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

  it('asks for the instances of Prod by default, with the usage view and without the technical part', async () => {
    renderPage('/it/interface-map', () => THREE);
    await waitFor(() => expect(pairs()).toHaveLength(3));
    expect(mapCalls()).toEqual([{ view: 'usages', environment: 'prod', lifecycles: 'active', includeBindings: false }]);
    expect(screen.getByRole('combobox', { name: 'components.interfaceSelection.environment' })).toHaveTextContent('enums.environment.prod');
    expect(screen.getByRole('combobox', { name: 'pages.interfaces.columns.interfaceType' })).toHaveTextContent('pages.interfaceMap.allTypes');
    // The depth counts from chosen applications: none is chosen yet.
    expect(screen.getByRole('combobox', { name: 'pages.maps.depth' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('draws three then four business relations, never a pair between middlewares', async () => {
    renderPage('/it/interface-map', () => THREE);
    await waitFor(() => expect(pairs()).toEqual([`${HUB_A}>${LAB}`, `${RECORDS}>${LAB}`, `${RECORDS}>${PHARMACY}`].sort()));
    expect(screen.getAllByTestId('node').map((node) => node.textContent)).toEqual(['Records', 'Lab', 'Pharmacy', 'Hub A']);
  });

  it('draws the fourth relation and no other couple', async () => {
    renderPage('/it/interface-map', () => FOUR);
    await waitFor(() => expect(pairs()).toEqual([`${HUB_A}>${LAB}`, `${LAB}>${BILLING}`, `${RECORDS}>${LAB}`, `${RECORDS}>${PHARMACY}`].sort()));
  });

  it('draws the same relations whatever the order of the middlewares', async () => {
    const permuted = target([{ ...MOVEMENTS, middleware_application_ids: [HUB_B, HUB_A] }, PRESCRIPTIONS, REPORT]);
    renderPage('/it/interface-map', () => permuted);
    await waitFor(() => expect(pairs()).toEqual([`${HUB_A}>${LAB}`, `${RECORDS}>${LAB}`, `${RECORDS}>${PHARMACY}`].sort()));
  });

  it('sends the selection of the address, keeps the QA instance that uses Prod and marks it in the panel', async () => {
    renderPage('/it/interface-map?environment=qa&used_environment=prod', () => target([{ ...MOVEMENTS, instances: [QA_ON_PROD] }]));
    fireEvent.click(await screen.findByRole('button', { name: `${RECORDS}>${LAB}` }));
    expect(mapCalls()[0]).toEqual({ view: 'usages', environment: 'qa', used_environment: 'prod', lifecycles: 'active', includeBindings: false });
    const card = screen.getByRole('button', { name: 'Lab QA' }).parentElement!;
    expect(within(card).getByText('pages.interfaceMap.instances.attachment {"env":"enums.environment.qa"}')).toBeVisible();
    expect(within(card).getByText('pages.interfaceMap.instances.used {"envs":"enums.environment.prod, enums.environment.qa"}')).toBeVisible();
    for (const mark of ['components.interfacePath.gaps.crossEnvironment', 'components.interfacePath.gaps.outsideInstance',
      'components.interfacePath.gaps.productionOutsideProduction', 'workspace.interface.instances.discontinuous']) {
      expect(within(card).getByText(mark)).toBeVisible();
    }
  });

  it('lists the instances of a link, named or by their environment, and opens one in its interface', async () => {
    renderPage('/it/interface-map', () => THREE);
    fireEvent.click(await screen.findByRole('button', { name: `${RECORDS}>${LAB}` }));
    expect(screen.getByText('workspace.interface.instances.count {"count":2}')).toBeVisible();
    expect(screen.getByText('Movements')).toBeVisible();
    // The Prod instance has no name and no gap; the QA one is marked once.
    const prodCard = screen.getByRole('button', { name: 'enums.environment.prod' }).parentElement!;
    expect(within(prodCard).queryByText(/components\.interfacePath\.gaps/)).toBeNull();
    // Without a name, the title already says the attachment: no second line for it.
    expect(within(prodCard).queryByText(/pages\.interfaceMap\.instances\.attachment/)).toBeNull();
    expect(screen.getAllByText('components.interfacePath.gaps.outsideInstance')).toHaveLength(1);
    // The address names the interface in view.
    await waitFor(() => expect(where()).toContain('focusInterfaceId=INT-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Lab QA' }));
    expect(where()).toBe(`/it/interfaces/INT-1/environments?instance=${id(12)}`);
  });

  it('opens the interface of the address again', async () => {
    renderPage('/it/interface-map?focusInterfaceId=INT-2', () => THREE);
    expect(await screen.findByRole('button', { name: 'enums.environment.prod' })).toBeVisible();
    expect(screen.getByText('workspace.interface.instances.count {"count":1}')).toBeVisible();
  });

  it('asks for every attachment with "all"', async () => {
    renderPage('/it/interface-map?environment=all', () => target([MOVEMENTS], NODES, 'all'));
    await waitFor(() => expect(pairs()).toHaveLength(1));
    expect(mapCalls()[0]).toMatchObject({ view: 'usages', environment: 'all' });
    expect(screen.getByRole('combobox', { name: 'components.interfaceSelection.environment' })).toHaveTextContent('components.interfaceSelection.allEnvironments');
  });

  it('asks for all once both filters are back to all', async () => {
    renderPage('/it/interface-map?environment=qa&cross_environment=true', (params) => target([MOVEMENTS], NODES, String(params.environment)));
    await waitFor(() => expect(pairs()).toHaveLength(1));
    expect(mapCalls()[0]).toEqual({ view: 'usages', environment: 'qa', cross_environment: 'true', lifecycles: 'active', includeBindings: false });
    for (const [name, all] of [['environment', 'allEnvironments'], ['deployments', 'allDeployments']]) {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: `components.interfaceSelection.${name}` }));
      fireEvent.click(screen.getByRole('option', { name: `components.interfaceSelection.${all}` }));
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    }
    await waitFor(() => expect(lastCall()).toEqual({ view: 'usages', environment: 'all', lifecycles: 'active', includeBindings: false }));
    expect(where()).toContain('environment=all');
    expect(where()).not.toContain('cross_environment');
  });

  it('says a refused selection with its clear button, and shows no map under it', async () => {
    let refuse = true;
    renderPage('/it/interface-map?used_environment=moon', () => (refuse ? Promise.reject(refusal) : THREE));
    expect(await screen.findByText('components.interfaceSelection.invalid')).toBeVisible();
    expect(screen.queryAllByTestId('link')).toHaveLength(0);
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
    expect(screen.queryByText('pages.interfaceMap.loadFailed')).toBeNull();
    refuse = false;
    const alert = screen.getByText('components.interfaceSelection.invalid').closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(alert).getByRole('button', { name: 'components.interfaceSelection.clear' }));
    await waitFor(() => expect(pairs()).toHaveLength(3));
    expect(where()).not.toContain('used_environment');
  });

  it('never says "no interface" while the map loads', async () => {
    renderPage('/it/interface-map', () => new Promise(() => undefined));
    expect(await screen.findByText('pages.interfaceMap.building {"env":"enums.environment.prod"}')).toBeVisible();
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
  });

  it('never says "no interface" when the map fails', async () => {
    renderPage('/it/interface-map', () => Promise.reject(new Error('Network down')));
    expect(await screen.findByText('Network down')).toBeVisible();
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
  });

  it('replaces an interface of the address the map does not show with the link clicked', async () => {
    renderPage('/it/interface-map?focusInterfaceId=INT-9', () => THREE);
    expect(await screen.findByText('pages.interfaceMap.unavailable')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: `${RECORDS}>${PHARMACY}` }));
    await waitFor(() => expect(where()).toContain('focusInterfaceId=INT-2'));
    expect(screen.queryByText('pages.interfaceMap.unavailable')).toBeNull();
  });

  it('says it builds the map of every environment', async () => {
    renderPage('/it/interface-map?environment=all', () => new Promise(() => undefined));
    expect(await screen.findByText('pages.interfaceMap.buildingAll')).toBeVisible();
  });

  it('reads the connections of a business link by instance, with the selection', async () => {
    renderPage('/it/interface-map?environment=qa&used_environment=prod', () => THREE);
    fireEvent.click(await screen.findByRole('button', { name: `${RECORDS}>${LAB}` }));
    await waitFor(() => expect(get).toHaveBeenCalledWith(`/interfaces/${MOVEMENTS.id}/connection-links`,
      expect.objectContaining({ params: { view: 'usages', environment: 'qa', used_environment: 'prod' } })));
    expect(get.mock.calls.filter(([url]) => String(url).endsWith('/connection-links'))).toHaveLength(1);
    expect(await screen.findByText('pages.interfaceMap.technical.noConnections')).toBeVisible();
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
  ...target([SITES, PRESCRIPTIONS]),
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
const showTechnical = async () => {
  await waitFor(() => expect(screen.queryAllByTestId('link').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' }));
  await waitFor(() => expect(screen.queryAllByTestId('node').some((node) => node.getAttribute('data-detail'))).toBe(true));
};
const answer = (params: Record<string, unknown>) => (params.includeBindings ? TECHNICAL : THREE);

describe('InterfaceMapPage, technical view of the interface model', () => {
  beforeEach(() => { get.mockReset(); });

  it('reads the same map by instance with its technical part, the whole selection included', async () => {
    renderPage('/it/interface-map?environment=all&used_environment=prod', answer);
    await showTechnical();
    expect(mapCalls()[mapCalls().length - 1]).toEqual({ view: 'usages', environment: 'all', used_environment: 'prod', lifecycles: 'active', includeBindings: true });
  });

  it('draws one node per deployment, two Prod deployments of Lab told apart', async () => {
    renderPage('/it/interface-map', answer);
    await showTechnical();
    const labs = screen.getAllByRole('button', { name: 'Lab' }).map((node) => node.getAttribute('data-detail'));
    expect(labs).toEqual(['it:enums.environment.prod · North', 'it:enums.environment.prod · South', 'it:enums.environment.qa']);
    expect(screen.getAllByTestId('node')).toHaveLength(6);
  });

  it('draws one link per edge: a shared configuration named and counted, a private usage by its interface and leg, gaps written', async () => {
    renderPage('/it/interface-map', answer);
    await showTechnical();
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
    expect(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' })).toBeChecked();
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
    renderPage('/it/interface-map', answer, () => links);
    await showTechnical();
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
    renderPage('/it/interface-map', (params) => (params.includeBindings ? crowded : THREE));
    await showTechnical();
    fireEvent.click(screen.getByRole('button', { name: `${D_REC}>${D_HUB}` }));
    expect(await screen.findByText('pages.interfaceMap.technical.moreUsages {"count":2}')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'INT-1 · Movements' })).toHaveLength(10);
  });

  it('checks access again when two successive technical links belong to the same interface', async () => {
    renderPage('/it/interface-map', answer, () => ({ items: [], withheld: 'infrastructure' }));
    await showTechnical();
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_NORTH}` }));
    await screen.findByText('pages.interfaceMap.technical.connectionsWithheld');
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_SOUTH}` }));
    await waitFor(() => expect(linkCalls()).toHaveLength(2));
  });

  it('says connections withheld or failed, never none', async () => {
    renderPage('/it/interface-map', answer, () => ({ items: [], withheld: 'infrastructure' }));
    await showTechnical();
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_NORTH}` }));
    expect(await screen.findByText('pages.interfaceMap.technical.connectionsWithheld')).toBeVisible();
    expect(screen.queryByText('pages.interfaceMap.technical.noConnections')).toBeNull();
  });

  it('says a failed connection read, never none', async () => {
    renderPage('/it/interface-map', answer, (url) => (url.endsWith('/connection-links') ? Promise.reject({}) : {}));
    await showTechnical();
    fireEvent.click(screen.getByRole('button', { name: `${D_HUB}>${D_NORTH}` }));
    expect(await screen.findByText('messages.loadConnectionsFailed')).toBeVisible();
    expect(screen.queryByText('pages.interfaceMap.technical.noConnections')).toBeNull();
  });

  it('opens a deployment: its roles, its internal transformation, its servers on this deployment', async () => {
    renderPage('/it/interface-map', answer, (url) => (url.endsWith('/map-summary')
      ? { id: HUB_A, reference: 'APP-4', name: 'Hub A', description: null, editor: null, criticality: 'high', assigned_servers: [],
        assigned_servers_withheld: true, business_owners: [], it_owners: [], support_contacts: [] }
      : { items: [], withheld: null }));
    await showTechnical();
    fireEvent.click(screen.getByRole('button', { name: 'Hub A' }));
    expect(await screen.findByText('pages.interfaceMap.technical.serversWithheld')).toBeVisible();
    expect(get).toHaveBeenCalledWith(`/applications/${HUB_A}/map-summary`, { params: { view: 'usages', app_instance_id: D_HUB }, signal: expect.any(AbortSignal) });
    expect(screen.getByText('pages.interfaceMap.technical.roles {"value":"it:workspace.interface.flow.middleware"}')).toBeVisible();
    expect(screen.getByText('pages.interfaceMap.technical.internal')).toBeVisible();
    expect(screen.getByText('it:enums.legType.transform {"defaultValue":"transform"}')).toBeVisible();
  });

  it('follows declared paths for the depth: two interfaces through the same hub deployment are not neighbours', async () => {
    renderPage('/it/interface-map', answer);
    await showTechnical();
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
    expect(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' })).toBeChecked();
    await waitFor(() => expect(screen.queryAllByTestId('node').map((node) => node.textContent).sort()).toEqual(['Hub A', 'Lab', 'Records']));
    expect(where()).toBe(address);
  });

  it('says a refused selection, with no map under it', async () => {
    renderPage('/it/interface-map?used_environment=moon', (params) => (params.includeBindings ? Promise.reject(refusal) : THREE));
    await waitFor(() => expect(screen.queryAllByTestId('link').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' }));
    expect(await screen.findByText('components.interfaceSelection.invalid')).toBeVisible();
    expect(screen.queryAllByTestId('link')).toHaveLength(0);
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
  });
});
