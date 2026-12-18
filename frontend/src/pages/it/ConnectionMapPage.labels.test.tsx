import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';
import ConnectionMapPage from './ConnectionMapPage';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../api', () => ({ default: { get } }));
vi.mock('./components/ConnectionMapGraph', () => ({
  default: () => <div data-testid="connection-map-graph" />,
}));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({ data: { businessCriticalityLevels: [{ code: 'low', label: 'Faible' }] } }),
}));

const settings = vi.hoisted(() => ({
  data: {
    lifecycleStates: [{ code: 'active', label: 'Active' }],
    interfacePatterns: [{ code: 'rest_api_sync', label: 'REST API (sync)' }],
    entities: [],
    connectionTypes: [],
  },
}));
vi.mock('../../hooks/useItOpsSettings', () => ({
  useItOpsSettings: () => ({ data: settings.data }),
  default: () => ({ data: settings.data }),
}));

const MAP = {
  environment: 'prod',
  lifecycles: ['active'],
  nodes: [
    { id: 'srv-1', name: 'SRV-A', kind: 'server', environment: 'prod', network_segment: null, hosting_category: null },
    { id: 'srv-2', name: 'SRV-B', kind: 'server', environment: 'prod', network_segment: null, hosting_category: null },
  ],
  connections: [{
    id: 'c-1',
    connection_reference: 'CNX-1',
    name: 'Facturation',
    purpose: null,
    topology: 'server_to_server',
    lifecycle: 'active',
    criticality: 'low',
    data_class: 'internal',
    contains_pii: false,
    protocol_codes: [],
    protocol_labels: [],
    source_asset_id: 'srv-1',
    destination_asset_id: 'srv-2',
    server_ids: ['srv-1', 'srv-2'],
  }],
};

const APPS = [{ id: 'app-1', name: 'CheeseTrack', lifecycle: 'active', environments: ['prod', 'qa'] }];

import { LINKS } from './components/connection-interface-links/connectionInterfaceLinks.testData';

function renderPage() {
  get.mockImplementation(async (url: string) => {
    if (url === '/connections/map') return { data: MAP };
    if (url === '/applications/with-server-assignments') return { data: { items: APPS } };
    if (url === '/connections/c-1/interface-links') return { data: LINKS };
    return { data: { items: [] } };
  });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/it/connection-map?focusConnectionId=c-1']}>
          <Routes>
            <Route path="/it/connection-map" element={<ConnectionMapPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('ConnectionMapPage labels', () => {
  beforeEach(async () => {
    get.mockReset();
    await i18n.changeLanguage('fr');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('shows an application lifecycle by its label in the picker', async () => {
    renderPage();
    const picker = await screen.findByRole('combobox', { name: 'Applications' });
    fireEvent.mouseDown(picker);
    const option = await screen.findByRole('option', { name: /CheeseTrack/ });
    expect(option).toHaveTextContent('Actif · PROD, QA');
    expect(option.textContent).not.toMatch(/\bactive\b/);
  });

  it('shows a linked usage by translated step and instance', async () => {
    renderPage();
    expect(await screen.findByText(/Tronçon\s*: Direct · Instance\s*: North/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('DIRECT');
  });
});
