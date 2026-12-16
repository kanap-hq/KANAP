import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import InterfaceMapPage from './InterfaceMapPage';

const get = vi.hoisted(() => vi.fn());
const flag = vi.hoisted(() => ({ on: true }));
// The key, then the values it receives, so a test reads what the sentence names.
const translation = vi.hoisted(() => ({
  t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
  i18n: { language: 'en', resolvedLanguage: 'en' },
}));
vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => undefined }, useTranslation: () => translation }));
vi.mock('../../api', () => ({ default: { get } }));
vi.mock('../../config/useInterfaceTargetModel', () => ({ useInterfaceTargetModel: () => flag.on }));
const catalog = vi.hoisted(() => ({ data: undefined }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => catalog }));
const enums = vi.hoisted(() => ({ settings: null, byField: {}, labelFor: () => '', entityName: (_code: string, fallback?: string) => fallback ?? '' }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => enums }));
// The graph is a canvas: a button per node, and a button per link naming its two ends.
vi.mock('./components/InterfaceMapGraph', async () => {
  const actual = await vi.importActual<typeof import('./components/InterfaceMapGraph')>('./components/InterfaceMapGraph');
  return {
    resolveLinkLabel: actual.resolveLinkLabel,
    default: (props: React.ComponentProps<typeof actual.default>) => (
      <div>
        {props.nodes.map((node) => <span key={node.id} data-testid="node">{node.name}</span>)}
        {props.links.map((link) => (
          <button key={link.id} data-testid="link" onClick={() => props.onSelectLink?.(link.id)}>
            {`${String(link.source)}>${String(link.target)}`}
          </button>
        ))}
      </div>
    ),
  };
});

// The shapes of `GET /interfaces/map?view=usages` (`interface-map-read.ts`), on the § 2.4 and § 2.5 cases of its spec.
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
  id: id(100 + n), interface_id: null, interface_reference: `INT-${n}`, name, source_application_id: source, target_application_id: target,
  lifecycle: 'active', criticality: 'high', classification_incomplete: false, data_category: 'operational', contains_pii: false,
  integration_route_type: middlewares.length ? 'via_middleware' : 'direct', bindings_count: 2, has_middleware: middlewares.length > 0,
  middleware_application_ids: middlewares, instances,
});
// The QA instance of Movements uses the extraction of Prod (§ 2.4).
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
const LEGACY = { environment: 'prod', lifecycles: ['active'], nodes: [], interfaces: [], bindings: [] };
// The map of before (`historicalMap`): no `is_business`, no instances.
const LEGACY_LINKED = {
  ...LEGACY,
  nodes: [RECORDS, LAB].map((appId, n) => ({ id: appId, name: n ? 'Lab' : 'Records', lifecycle: 'active', criticality: 'high',
    external_facing: false, is_middleware: false, in_degree: n, out_degree: 1 - n, total_interfaces: 1 })),
  interfaces: [{ id: MOVEMENTS.id, interface_id: null, interface_reference: 'INT-1', name: 'Movements', source_application_id: RECORDS,
    target_application_id: LAB, lifecycle: 'active', criticality: 'high', data_category: 'operational', contains_pii: false,
    integration_route_type: 'direct', bindings_count: 1, has_middleware: false, middleware_application_ids: [] }],
};

function Where() {
  const location = useLocation();
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(entry: string, answer: (params: Record<string, unknown>) => Promise<unknown> | unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  get.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
    if (url === '/interfaces/map') return { data: await answer(config?.params ?? {}) };
    return { data: { items: [] } };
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
  beforeEach(() => { get.mockReset(); flag.on = true; });

  it('asks for the instances of Prod by default, with the usage view and without the technical part', async () => {
    renderPage('/it/interface-map', () => THREE);
    await waitFor(() => expect(pairs()).toHaveLength(3));
    expect(mapCalls()).toEqual([{ view: 'usages', environment: 'prod', lifecycles: 'active', includeBindings: false }]);
    expect(screen.queryByRole('combobox', { name: 'common.environment' })).toBeNull();
    expect(screen.getByRole('button', { name: /components\.interfaceSelection\.buttonCount/ })).toBeVisible();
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
    expect(screen.getByRole('button', { name: 'components.interfaceSelection.button' })).toBeVisible();
  });

  it('asks for all once the selection is cleared', async () => {
    renderPage('/it/interface-map?environment=qa&cross_environment=true', (params) => target([MOVEMENTS], NODES, String(params.environment)));
    await waitFor(() => expect(pairs()).toHaveLength(1));
    expect(mapCalls()[0]).toEqual({ view: 'usages', environment: 'qa', cross_environment: 'true', lifecycles: 'active', includeBindings: false });
    fireEvent.click(await screen.findByRole('button', { name: 'components.interfaceSelection.clear' }));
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

  it('keeps the map of before for the technical view, for one attachment', async () => {
    renderPage('/it/interface-map?environment=qa', (params) => (params.view ? THREE : LEGACY));
    await waitFor(() => expect(pairs()).toHaveLength(3));
    fireEvent.click(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' }));
    await waitFor(() => expect(lastCall()).toEqual({ environment: 'qa', lifecycles: 'active', includeBindings: true }));
    expect(screen.queryAllByTestId('link')).toHaveLength(0);
    expect(screen.queryByText('pages.interfaceMap.technicalAttachmentOnly')).toBeNull();
  });

  it('says the technical view keeps the attachment only when another setting is in use', async () => {
    renderPage('/it/interface-map?environment=qa&used_environment=prod', (params) => (params.view ? THREE : LEGACY));
    await waitFor(() => expect(pairs()).toHaveLength(3));
    expect(screen.queryByText('pages.interfaceMap.technicalAttachmentOnly')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' }));
    expect(await screen.findByText('pages.interfaceMap.technicalAttachmentOnly')).toBeVisible();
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

  it('asks the technical view for one attachment instead of all', async () => {
    renderPage('/it/interface-map?environment=all', (params) => (params.view ? THREE : LEGACY));
    await waitFor(() => expect(pairs()).toHaveLength(3));
    fireEvent.click(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' }));
    expect(await screen.findByText('pages.interfaceMap.technicalOneEnvironment')).toBeVisible();
    expect(mapCalls()).toHaveLength(1);
    expect(screen.queryByText(/pages\.interfaceMap\.empty/)).toBeNull();
  });
});

describe('InterfaceMapPage, switch off', () => {
  beforeEach(() => { get.mockReset(); flag.on = false; });

  it('asks for the map of today, with its environment picker and no instance selection', async () => {
    renderPage('/it/interface-map?used_environment=prod&cross_environment=true', () => LEGACY);
    await waitFor(() => expect(mapCalls()).toEqual([{ environment: 'prod', lifecycles: 'active', includeBindings: true }]));
    expect(screen.getByRole('combobox', { name: 'common.environment' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /components\.interfaceSelection/ })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'pages.interfaceMap.showMiddleware' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The same key for both views: no second call.
    expect(mapCalls()).toHaveLength(1);
  });

  it('keeps the cache key, the graph and the connection call of before, whatever the address holds', async () => {
    const client = renderPage('/it/interface-map?environment=all&used_environment=prod', () => LEGACY_LINKED);
    await waitFor(() => expect(pairs()).toEqual([`${RECORDS}>${LAB}`]));
    expect(client.getQueryCache().findAll({ queryKey: ['interface-map'] }).map((query) => query.queryKey))
      .toEqual([['interface-map', 'all', 'active', '']]);
    expect(mapCalls()).toEqual([{ environment: 'all', lifecycles: 'active', includeBindings: true }]);
    fireEvent.click(screen.getByRole('button', { name: `${RECORDS}>${LAB}` }));
    await waitFor(() => expect(get).toHaveBeenCalledWith(`/interfaces/${MOVEMENTS.id}/connection-links`, { params: { environment: 'all' } }));
    expect(screen.queryByText(/workspace\.interface\.instances\.count/)).toBeNull();
    expect(where()).not.toContain('focusInterfaceId');
  });
});
