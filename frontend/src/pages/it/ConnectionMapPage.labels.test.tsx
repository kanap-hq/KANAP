import { formatDocumentDate } from '../../lib/dateFormat';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';
import ConnectionMapPage from './ConnectionMapPage';

// jsdom lacks the SVG dimensions d3-zoom reads when centering the selected connection.
Object.defineProperty(SVGSVGElement.prototype, 'width', { configurable: true, get: () => ({ baseVal: { value: 800 } }) });
Object.defineProperty(SVGSVGElement.prototype, 'height', { configurable: true, get: () => ({ baseVal: { value: 600 } }) });

// Nor does it measure a drawing or watch the size of its box.
Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({ x: 0, y: 0, width: 400, height: 200 }) });
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const get = vi.hoisted(() => vi.fn());
vi.mock('../../api', () => ({ default: { get } }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({ data: { businessCriticalityLevels: [{ code: 'low', label: 'Faible' }] } }),
}));

const settings = vi.hoisted(() => ({
  data: {
    lifecycleStates: [{ code: 'active', label: 'Active' }],
    interfacePatterns: [{ code: 'rest_api_sync', label: 'REST API (sync)' }],
    entities: [],
    connectionTypes: [{ code: 'tcp', label: 'TCP (personnalisé)' }],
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
    { id: 'srv-1', name: 'SRV-A', kind: 'server', environment: 'prod', network_segment: null, hosting_category: 'cloud' },
    { id: 'srv-2', name: 'SRV-B', kind: 'server', environment: 'prod', network_segment: null, hosting_category: 'on_prem' },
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
    protocol_codes: ['tcp'],
    protocol_labels: ['tcp'],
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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (theme: ReturnType<typeof createAppTheme>) => (
    <ThemeProvider theme={theme}>
      <KanapDialogProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/it/connection-map?focusConnectionId=c-1']}>
            <Routes>
              <Route path="/it/connection-map" element={<ConnectionMapPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </KanapDialogProvider>
    </ThemeProvider>
  );
  const view = render(page(createAppTheme('light')));
  return { ...view, setTheme: (theme: ReturnType<typeof createAppTheme>) => view.rerender(page(theme)) };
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

  it('names a protocol as the list of connections does', async () => {
    const { container } = renderPage();
    await screen.findByText('TCP (personnalisé)');
    expect(container).not.toHaveTextContent(/\btcp\b/);
  });

  it('repaints the map and its selected connection in place when the theme changes', async () => {
    const { container, setTheme } = renderPage();
    await screen.findByText(/Flux\s*: Direct · Instance\s*: North/);
    const node = container.querySelector('[data-node-id="srv-1"]')!;
    const shape = node.querySelector('rect')!;
    const lightFill = shape.getAttribute('fill');
    const dark = createAppTheme('dark');
    setTheme(dark);

    expect(container.querySelector('[data-node-id="srv-1"]')).toBe(node);
    expect(shape.getAttribute('fill')).not.toBe(lightFill);
    expect(shape.getAttribute('fill')).not.toBe(container.querySelector('[data-node-id="srv-2"] rect')?.getAttribute('fill'));
    expect(node.querySelector('text')).toHaveAttribute('fill', dark.palette.kanap.text.primary);
    expect(container.querySelector('.link-labels text')).toHaveAttribute('stroke', dark.palette.background.default);
    expect(container.querySelector('.links .visual')).toHaveAttribute('stroke', dark.palette.kanap.text.primary);
    expect(container.querySelector('#arrow-selected path')).toHaveAttribute('fill', dark.palette.kanap.text.primary);

    setTheme(createAppTheme('light'));
    expect(shape).toHaveAttribute('fill', lightFill);
  });

  it('exports the drawing in the active theme, with its arrows and the date', async () => {
    const { container, setTheme } = renderPage();
    await screen.findByText(/Flux\s*: Direct · Instance\s*: North/);
    const dark = createAppTheme('dark');
    setTheme(dark);
    const serializer = vi.spyOn(XMLSerializer.prototype, 'serializeToString');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const original = window.URL;
    vi.stubGlobal('URL', class extends original {
      static createObjectURL() { return 'blob:map'; }
      static revokeObjectURL() {}
    });
    try {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('it:pages.maps.exportSvg') }));
      fireEvent.click(screen.getByRole('button', { name: i18n.t('it:pages.maps.exportPng') }));
      expect(serializer.mock.results).toHaveLength(2);
      for (const result of serializer.mock.results) {
        const image = new DOMParser().parseFromString(result.value, 'image/svg+xml').documentElement;
        const end = container.querySelector('.links .visual')!.getAttribute('marker-end')!;
        expect(image.querySelector('.links .visual')?.getAttribute('marker-end')).toBe(end);
        expect(image.querySelector(`marker${end.slice(4, -1)}`)).toBeTruthy();
        expect(image.firstElementChild?.getAttribute('fill')).toBe(dark.palette.background.default);
        expect(image.getAttribute('font-family')).toBe('sans-serif');
        expect(image.lastElementChild?.textContent).toBe(formatDocumentDate(new Date(), 'fr'));
      }
      // jsdom draws nothing: the page says that the picture was not written.
      expect(await screen.findByText(i18n.t('common:messages.exportFailed'))).toBeInTheDocument();
    } finally {
      vi.stubGlobal('URL', original);
      serializer.mockRestore();
      canvas.mockRestore();
      click.mockRestore();
    }
  });

  it('shows an application lifecycle by its label in the picker', async () => {
    renderPage();
    const picker = await screen.findByRole('combobox', { name: 'Applications' });
    fireEvent.mouseDown(picker);
    const option = await screen.findByRole('option', { name: /CheeseTrack/ });
    expect(option).toHaveTextContent('Actif · Prod, QA');
    expect(option.textContent).not.toMatch(/\bactive\b/);
  });

  it('shows a linked usage by translated step and instance', async () => {
    renderPage();
    expect(await screen.findByText(/Flux\s*: Direct · Instance\s*: North/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('DIRECT');
  });
});
