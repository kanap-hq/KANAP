import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';
import ConnectionMapPage from './ConnectionMapPage';
import { CONNECTION_ID, LINKS, LINKS_WITH_UNUSED, LINKS_WITHOUT_HALF_INTERFACE, UUID, WITHHELD } from './components/connection-interface-links/connectionInterfaceLinks.testData';

const get = vi.hoisted(() => vi.fn());
const features = vi.hoisted(() => ({ interfaceTargetModel: true }));
vi.mock('../../api', () => ({ default: { get } }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features }, isLoading: false }) }));
vi.mock('./components/ConnectionMapGraph', () => ({ default: () => <div data-testid="connection-map-graph" /> }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({ data: { businessCriticalityLevels: [{ code: 'low', label: 'Low' }] } }),
}));
const settings = vi.hoisted(() => ({
  data: { lifecycleStates: [{ code: 'active', label: 'Active' }], interfacePatterns: [], entities: [], connectionTypes: [] },
}));
vi.mock('../../hooks/useItOpsSettings', () => ({
  useItOpsSettings: () => ({ data: settings.data }),
  default: () => ({ data: settings.data }),
}));

const MAP = {
  environment: 'prod',
  lifecycles: ['active'],
  nodes: [
    { id: 'a1b2c3d4-0000-4000-8000-000000000001', name: 'SRV-A', kind: 'server', environment: 'prod', network_segment: null, hosting_category: null },
    { id: 'a1b2c3d4-0000-4000-8000-000000000002', name: 'SRV-B', kind: 'server', environment: 'prod', network_segment: null, hosting_category: null },
  ],
  connections: [{
    id: CONNECTION_ID, connection_reference: 'CONN-4', name: 'Orders path', purpose: null, topology: 'server_to_server',
    lifecycle: 'active', criticality: 'low', data_class: 'internal', contains_pii: false, protocol_codes: [], protocol_labels: [],
    source_asset_id: 'a1b2c3d4-0000-4000-8000-000000000001', destination_asset_id: 'a1b2c3d4-0000-4000-8000-000000000002',
    server_ids: ['a1b2c3d4-0000-4000-8000-000000000001', 'a1b2c3d4-0000-4000-8000-000000000002'],
  }],
};
const HISTORICAL = [{
  id: 'e1d2c3b4-a596-4877-8695-a4b3c2d1e001', binding_id: 'b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c01',
  interface_id: '6a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c01', interface_reference: 'INT-1', interface_name: 'Orders', environment: 'prod',
  leg_type: 'direct', source_endpoint: null, target_endpoint: null, pattern: '', binding_status: 'enabled',
  interface_lifecycle: 'active', interface_criticality: 'low', interface_data_class: 'internal', interface_contains_pii: false,
}];

function Probe() {
  const location = useLocation();
  return <p>{`opened ${location.pathname}${location.search}`}</p>;
}

function renderPage(links: () => Promise<unknown>) {
  get.mockImplementation(async (url: string) => {
    if (url === '/connections/map') return { data: MAP };
    if (url === `/connections/${CONNECTION_ID}/interface-links`) return { data: await links() };
    return { data: { items: [] } };
  });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/it/connection-map?focusConnectionId=${CONNECTION_ID}`]}>
          <Routes>
            <Route path="/it/connection-map" element={<ConnectionMapPage />} />
            <Route path="/it/interface-map" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}
const linkCalls = () => get.mock.calls.filter((call) => call[0] === `/connections/${CONNECTION_ID}/interface-links`);

describe('ConnectionMapPage, linked interfaces by usage', () => {
  beforeEach(async () => {
    get.mockReset();
    features.interfaceTargetModel = true;
    await i18n.changeLanguage('en');
  });
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('model closed: the call and panel of today', async () => {
    features.interfaceTargetModel = false;
    renderPage(async () => ({ items: HISTORICAL }));
    expect(await screen.findByText('Interface leg: Direct · Env: PROD')).toBeInTheDocument();
    expect(linkCalls()).toEqual([[`/connections/${CONNECTION_ID}/interface-links`]]);
  });

  it('lists each usage with its instance, and opens the interface map on the instance attachment', async () => {
    renderPage(async () => LINKS);
    expect(await screen.findByText('Shared configuration · half-interface Orders extract (Extract) · 3 usages')).toBeInTheDocument();
    expect(linkCalls()[0][1]).toEqual({ params: { view: 'usages' }, signal: expect.any(AbortSignal) });
    expect(screen.getByText('Leg: Direct · Instance: North')).toBeInTheDocument();
    expect(screen.getByText('Leg: Extract · Instance: South')).toBeInTheDocument();
    expect(screen.getByText('EAI · Prod → ERP · Prod')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(UUID);
    // The second card is the QA instance of the shared configuration.
    fireEvent.click(screen.getAllByText('View in interface map')[1]);
    const opened = await screen.findByText(/^opened \/it\/interface-map/);
    const params = new URLSearchParams(opened.textContent!.split('?')[1]);
    expect(Object.fromEntries(params)).toEqual({
      environment: 'qa', lifecycles: 'active', focusInterfaceId: 'INT-1', depth: '1',
      focusBindingId: LINKS.items[1].usages[0].interface_binding_id,
      focusInstanceId: LINKS.items[1].usages[0].interface_instance_id,
      rootIds: 'd1a2b3c4-d5e6-4f70-8192-a3b4c5d6e703,d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e702',
    });
  });

  it('names a shared configuration no instance uses', async () => {
    renderPage(async () => LINKS_WITH_UNUSED);
    expect(await screen.findByText('Shared configuration · half-interface Stock load (Load) · unused')).toBeInTheDocument();
  });

  it('without the half-interface in the answer, a shared configuration keeps its plain line', async () => {
    renderPage(async () => LINKS_WITHOUT_HALF_INTERFACE);
    expect(await screen.findByText('Shared configuration · 3 usages')).toBeInTheDocument();
    expect(screen.getByText('Shared configuration · unused')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/undefined|half-interface|\{\{/);
  });

  it('without Applications: not readable, never none', async () => {
    renderPage(async () => WITHHELD);
    expect(await screen.findByText('Interfaces not readable with your access.')).toBeInTheDocument();
    expect(screen.queryByText('No interfaces linked to this connection yet.')).toBeNull();
  });

  it('a reading in progress or failed is never none', async () => {
    renderPage(() => new Promise(() => undefined));
    expect(await screen.findByText('Loading linked interfaces…')).toBeInTheDocument();
    expect(screen.queryByText('No interfaces linked to this connection yet.')).toBeNull();
    cleanup();
    renderPage(async () => { throw new Error('Internal server error'); });
    expect(await screen.findByText('Failed to load linked interfaces')).toBeInTheDocument();
    expect(screen.queryByText('No interfaces linked to this connection yet.')).toBeNull();
    expect(screen.queryByText('Internal server error')).toBeNull();
  });
});
