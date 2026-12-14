import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import i18n from '../../../i18n';
import en from '../../../locales/en/it.json';
import fr from '../../../locales/fr/it.json';
import de from '../../../locales/de/it.json';
import es from '../../../locales/es/it.json';
import InterfaceBindingsMatrix from './InterfaceBindingsMatrix';

const get = vi.hoisted(() => vi.fn());
const patch = vi.hoisted(() => vi.fn());
vi.mock('../../../api', () => ({ default: { get, post: vi.fn(), patch, delete: vi.fn() } }));

const settings = vi.hoisted(() => ({
  data: {
    lifecycleStates: [{ code: 'active', label: 'Active' }] as Array<{ code: string; label: string; deprecated?: boolean }>,
    interfacePatterns: [{ code: 'rest_api_sync', label: 'REST API (sync)' }],
  },
}));
vi.mock('../../../hooks/useItOpsSettings', () => ({
  useItOpsSettings: () => ({ data: settings.data }),
  default: () => ({ data: settings.data }),
}));

vi.mock('../../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({
    data: {
      businessCriticalityLevels: [{ code: 'business_critical', label: 'Critique' }],
    },
  }),
}));

const CONNECTION = {
  id: 'cnx-1',
  connection_reference: 'CNX-4',
  name: 'Facturation',
  topology: 'server_to_server',
  lifecycle: 'active',
  criticality: 'business_critical',
};

const INTERFACE_LINK = {
  id: 'link-1',
  binding_id: 'bind-1',
  connection: {
    id: CONNECTION.id,
    connection_reference: CONNECTION.connection_reference,
    name: CONNECTION.name,
    topology: CONNECTION.topology,
    lifecycle: CONNECTION.lifecycle,
    criticality: CONNECTION.criticality,
    data_class: 'internal',
    contains_pii: false,
  },
};

const BINDING = {
  id: 'bind-1',
  interface_id: 'iface-1',
  interface_leg_id: 'leg-1',
  leg_type: 'direct',
  order_index: 0,
  environment: 'prod',
  source_instance_id: 'inst-src',
  target_instance_id: 'inst-tgt',
  status: 'active',
  source_endpoint: 'https://src.fromage',
  target_endpoint: 'https://tgt.compta',
  trigger_details: null,
  env_job_name: null,
  authentication_mode: null,
  monitoring_url: null,
  env_notes: null,
  integration_tool_application_id: null,
  created_at: '2026-10-01T00:00:00.000Z',
  updated_at: '2026-10-01T00:00:00.000Z',
  source_application_id: 'app-src',
  target_application_id: 'app-tgt',
};

type RenderOptions = {
  canManage?: boolean;
  bindings?: Array<typeof BINDING & Record<string, unknown>>;
  connectionLinks?: typeof INTERFACE_LINK[];
  /** `GET /interfaces/:id/binding-deployments`, production by default. */
  bindingDeployments?: unknown[];
  legs?: unknown[];
  middlewareApplicationIds?: string[];
  integrationRouteType?: 'direct' | 'via_middleware';
  /** The environments of each application's own deployments (`GET /applications/:id/deployments`). */
  ownDeployments?: Record<string, string[]>;
};

const deploymentOption = (id: string, applicationId: string, extra: Record<string, unknown> = {}) => ({
  id, application_id: applicationId, environment: 'prod', name: null, companies: [], shared: true, alone: true, ...extra,
});
const LEG = {
  id: 'leg-1',
  interface_id: 'iface-1',
  leg_type: 'direct',
  from_role: 'source',
  to_role: 'target',
  trigger_type: 'event_based',
  integration_pattern: 'rest_api_sync',
  data_format: 'json',
  job_name: null,
  order_index: 0,
};

function bindingLinksPayload(bindingId: string, connectionLinks: typeof INTERFACE_LINK[]) {
  return connectionLinks
    .filter((link) => link.binding_id === bindingId)
    .map((link) => ({
      id: link.id,
      interface_binding_id: link.binding_id,
      connection_id: link.connection.id,
      notes: null,
      connection: link.connection,
    }));
}

function renderMatrix({
  canManage = true,
  bindings = [],
  connectionLinks = [INTERFACE_LINK],
  bindingDeployments = [{ environment: 'prod', source: [deploymentOption('inst-src', 'app-src')], target: [deploymentOption('inst-tgt', 'app-tgt')], middleware: [] }],
  legs = [LEG],
  middlewareApplicationIds = [],
  integrationRouteType = 'direct',
  ownDeployments = {},
}: RenderOptions = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === '/interfaces/iface-1/bindings') return { data: { items: bindings } };
    if (url === '/interfaces/iface-1/connection-links') return { data: { items: connectionLinks } };
    const bindingLinks = /^\/interface-bindings\/([^/]+)\/connection-links$/.exec(url);
    if (bindingLinks) return { data: { items: bindingLinksPayload(bindingLinks[1], connectionLinks) } };
    if (url === '/interfaces/iface-1/binding-deployments') return { data: { items: bindingDeployments } };
    if (url === '/connections') return { data: { items: [CONNECTION] } };
    const own = /^\/applications\/([^/]+)\/deployments$/.exec(url);
    if (own) return { data: (ownDeployments[own[1]] ?? []).map((environment) => ({ environment })) };
    return { data: { items: [] } };
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <InterfaceBindingsMatrix
            interfaceId="iface-1"
            canManage={canManage}
            interfaceName="Commandes"
            sourceApplicationId="app-src"
            targetApplicationId="app-tgt"
            sourceApplicationName="Fromage"
            targetApplicationName="Compta"
            middlewareApplicationIds={middlewareApplicationIds}
            legs={legs as never}
            integrationRouteType={integrationRouteType}
          />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

async function openBindingPanel() {
  const status = await screen.findByText('Actif');
  const cell = status.closest('[role="button"]');
  if (!cell) throw new Error('Binding cell is not a button');
  fireEvent.click(cell);
  return cell;
}

describe('InterfaceBindingsMatrix connection picker', () => {
  beforeEach(async () => {
    get.mockReset();
    patch.mockReset();
    await i18n.changeLanguage('fr');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('shows each cell connection and the missing-connection warning before a cell is opened', async () => {
    renderMatrix({
      bindings: [
        BINDING,
        {
          ...BINDING,
          id: 'bind-2',
          environment: 'dev',
        },
      ],
      connectionLinks: [INTERFACE_LINK],
    });

    expect(await screen.findByText('CNX-4 · Facturation')).toBeInTheDocument();
    expect(screen.getByText('Connexion manquante')).toBeInTheDocument();
    expect(screen.getByText("Aucune connexion d'infrastructure liée")).toBeInTheDocument();
    expect(screen.getByText('Actif')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/interfaces/iface-1/connection-links');
    expect(get.mock.calls.some(([url]) => String(url).startsWith('/interface-bindings/'))).toBe(false);

    const linkedCell = screen.getByText('CNX-4 · Facturation').closest('[role="button"]');
    if (!linkedCell) throw new Error('Linked cell is not a button');
    fireEvent.click(linkedCell);
    await waitFor(() => {
      expect(get).toHaveBeenCalledWith('/interface-bindings/bind-1/connection-links');
    });
    expect(get).not.toHaveBeenCalledWith('/interface-bindings/bind-2/connection-links');
  });

  it('shows topology, lifecycle and criticality by their labels', async () => {
    renderMatrix();
    const addEnvironment = await screen.findByRole('button', { name: 'Ajouter un environnement' });
    await waitFor(() => expect(addEnvironment).toBeEnabled());
    fireEvent.click(addEnvironment);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Ajouter$/ }));

    fireEvent.click(await screen.findByRole('button', { name: /Cliquez pour ajouter/ }));
    const search = await screen.findByPlaceholderText('Rechercher une connexion');
    fireEvent.mouseDown(search);
    const option = await screen.findByRole('option', { name: /CNX-4/ });
    expect(option).toHaveTextContent('Serveur à serveur · Actif · Critique');
    expect(option.textContent).not.toMatch(/server_to_server|business_critical/);
    expect(option.textContent).not.toMatch(/\bactive\b/);
  });

  it('offers a retired status only to the binding that holds it (rule P7)', async () => {
    const before = settings.data;
    settings.data = { ...before, lifecycleStates: [{ code: 'active', label: 'Active' }, { code: 'legacy', label: 'Legacy', deprecated: true }] };
    try {
      renderMatrix({ bindings: [BINDING] });
      await openBindingPanel();
      const statusSelect = screen.getAllByRole('combobox').find((node) => node.textContent === 'Actif')!;
      fireEvent.mouseDown(statusSelect);
      const listbox = await screen.findByRole('listbox');
      expect(within(listbox).getByRole('option', { name: 'Actif' })).toBeInTheDocument();
      expect(within(listbox).queryByRole('option', { name: /Legacy/ })).toBeNull();
      cleanup();
      renderMatrix({ bindings: [{ ...BINDING, status: 'legacy' }] });
      const held = await screen.findByText(/^Legacy/);
      fireEvent.click(held.closest('[role="button"]')!);
      const heldSelect = (await screen.findAllByRole('combobox')).find((node) => node.textContent?.includes('Legacy'))!;
      fireEvent.mouseDown(heldSelect);
      expect(within(await screen.findByRole('listbox')).getByRole('option', { name: /Legacy/ })).toBeInTheDocument();
    } finally {
      settings.data = before;
    }
  });

  it('shows no modification action to a reader and opens a binding read-only', async () => {
    renderMatrix({ canManage: false, bindings: [BINDING] });

    await openBindingPanel();

    expect(screen.queryByRole('button', { name: 'Ajouter un environnement' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Supprimer la liaison' })).toBeNull();
    expect(screen.queryByRole('button', { name: "Supprimer l'environnement" })).toBeNull();
    expect(screen.queryByText('Cliquez pour ajouter')).toBeNull();
    expect(screen.queryByText('Modifier la liaison')).toBeNull();
    expect(screen.getByText(/^Liaison en /)).toBeInTheDocument();

    const endpoint = screen.getByDisplayValue('https://src.fromage');
    expect(endpoint).toBeDisabled();
    fireEvent.change(endpoint, { target: { value: 'https://changed.fromage' } });
    fireEvent.blur(endpoint);

    await waitFor(() => expect(patch).not.toHaveBeenCalled());
  });

  it('shows the management actions to an Applications member', async () => {
    renderMatrix({ canManage: true, bindings: [BINDING] });

    await openBindingPanel();

    expect(screen.getByRole('button', { name: 'Ajouter un environnement' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Supprimer la liaison' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Supprimer l'environnement" })).toBeInTheDocument();

    const endpoint = screen.getByDisplayValue('https://src.fromage');
    expect(endpoint).toBeEnabled();
    fireEvent.change(endpoint, { target: { value: 'https://changed.fromage' } });
    fireEvent.blur(endpoint);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Modifier la liaison')).toBeInTheDocument();
  });
});

describe('InterfaceBindingsMatrix empty environments', () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('names the deployments of a binding when the environment holds several, and flags one out of rule', async () => {
    await i18n.changeLanguage('en');
    renderMatrix({
      bindings: [{
        ...BINDING,
        source_deployment: { environment: 'prod', name: null, companies: [{ id: 'c-1', name: 'Fromage SA' }], shared: false, alone: false },
        target_deployment: { environment: 'prod', name: null, companies: [], shared: true, alone: true },
        out_of_rule: true,
        out_of_rule_sides: ['source'],
      }],
    });
    expect(await screen.findByText('Prod · Fromage SA → Prod')).toBeInTheDocument();
    expect(screen.getByTestId('binding-out-of-rule')).toHaveAttribute('aria-label', "The deployment of Fromage serves none of the interface's companies.");
  });

  it('offers on each side the deployments the server allows, by their label', async () => {
    await i18n.changeLanguage('en');
    renderMatrix({
      bindings: [{ ...BINDING, source_instance_id: 'inst-src', target_instance_id: 'inst-mid-1' }],
      legs: [{ ...LEG, from_role: 'source', to_role: 'middleware', leg_type: 'extract' }, { ...LEG, id: 'leg-2', from_role: 'middleware', to_role: 'target', leg_type: 'load', order_index: 1 }],
      middlewareApplicationIds: ['app-mid'],
      integrationRouteType: 'via_middleware',
      bindingDeployments: [{
        environment: 'prod',
        source: [deploymentOption('inst-src', 'app-src')],
        target: [deploymentOption('inst-tgt', 'app-tgt')],
        middleware: [
          deploymentOption('inst-mid-1', 'app-mid', { name: 'Europe', shared: false, alone: false, companies: [{ id: 'c-1', name: 'Fromage SA' }] }),
          deploymentOption('inst-mid-2', 'app-mid', { name: 'Benelux', shared: false, alone: false, companies: [{ id: 'c-2', name: 'Kaas BV' }] }),
        ],
      }],
    });
    fireEvent.click(await screen.findByText('Click to add'));
    await screen.findByText('Source deployment');
    const source = (await screen.findAllByRole('combobox')).find((node) => node.textContent?.startsWith('Middleware - '))!;
    expect(source.textContent).toBe('Middleware - Prod · Europe · Fromage SA');
    fireEvent.mouseDown(source);
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Middleware - Prod · Europe · Fromage SA',
      'Middleware - Prod · Benelux · Kaas BV',
    ]);
  });

  it('shows one line when the interface has no environments', async () => {
    await i18n.changeLanguage('en');
    renderMatrix();

    await waitFor(() => {
      expect(get).toHaveBeenCalledWith('/interfaces/iface-1/bindings');
      expect(screen.getByText('No environments yet.')).toBeInTheDocument();
    });
    expect(screen.getByText('No environments yet.').closest('[role="alert"]')).toBeNull();
    expect(screen.queryByText(/Click "Add environment"/)).not.toBeInTheDocument();
    expect(en.workspace.interface.bindings.noEnvironments).toBe('No environments yet.');
    expect(fr.workspace.interface.bindings.noEnvironments).toBe("Aucun environnement pour l'instant.");
    expect(de.workspace.interface.bindings.noEnvironments).toBe('Noch keine Umgebungen.');
    expect(es.workspace.interface.bindings.noEnvironments).toBe('Todavía no hay entornos.');
  });
});

describe('InterfaceBindingsMatrix add environment', () => {
  beforeEach(async () => {
    get.mockReset();
    patch.mockReset();
    await i18n.changeLanguage('en');
  });

  afterEach(() => cleanup());

  it('explains how to keep a newly added environment before the user leaves', async () => {
    renderMatrix();
    const add = await screen.findByRole('button', { name: 'Add environment' });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.click(add);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Add a binding to keep this environment.')).toBeVisible();
  });

  const reasonOf = async () => {
    const button = await screen.findByRole('button', { name: 'Add environment' });
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.mouseOver(button.parentElement as HTMLElement);
    return (await screen.findByRole('tooltip')).textContent;
  };
  const sides = (source: unknown[], target: unknown[], middleware: unknown[] = []) => [{ environment: 'prod', source, target, middleware }];

  it('says which application has no deployment', async () => {
    renderMatrix({ bindingDeployments: sides([deploymentOption('inst-src', 'app-src'), deploymentOption('inst-src-qa', 'app-src', { environment: 'qa' })], []), ownDeployments: { 'app-src': ['prod', 'qa'], 'app-tgt': [] } });
    expect(await reasonOf()).toBe('Compta has no deployment.');
  });

  it('says the middleware has no deployment', async () => {
    renderMatrix({
      integrationRouteType: 'via_middleware',
      middlewareApplicationIds: ['app-mw'],
      ownDeployments: { 'app-src': ['prod'], 'app-tgt': ['prod'] },
    });
    expect(await reasonOf()).toBe('The middleware has no deployment.');
  });

  it('says the applications have no environment in common', async () => {
    renderMatrix({
      bindingDeployments: [
        { environment: 'prod', source: [deploymentOption('inst-src', 'app-src')], target: [], middleware: [] },
        { environment: 'qa', source: [], target: [deploymentOption('inst-tgt', 'app-tgt', { environment: 'qa' })], middleware: [] },
      ],
      ownDeployments: { 'app-src': ['prod'], 'app-tgt': ['qa'] },
    });
    expect(await reasonOf()).toBe('The applications have no environment in common.');
  });

  it('says no deployment serves a company of the interface', async () => {
    renderMatrix({ bindingDeployments: sides([deploymentOption('inst-src', 'app-src')], []), ownDeployments: { 'app-src': ['prod'], 'app-tgt': ['prod'] } });
    expect(await reasonOf()).toBe('No deployment serves a company of the interface.');
  });

  it('says every possible environment is already added', async () => {
    renderMatrix({ bindings: [BINDING] });
    expect(await reasonOf()).toBe('Every possible environment is already added.');
    expect(get).not.toHaveBeenCalledWith('/applications/app-src/deployments', expect.anything());
  });

  it('keeps the button active and without a reason when an environment can be added', async () => {
    renderMatrix();
    const button = await screen.findByRole('button', { name: 'Add environment' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.mouseOver(button.parentElement as HTMLElement);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
