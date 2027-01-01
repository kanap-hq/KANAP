import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import api from '../../api';
import ApplicationWorkspacePage, { OperationsTab, OverviewTab, VulnerabilitiesTab } from './ApplicationWorkspacePage';
import type { ReachVulnerabilities } from './workspace/ReachVulnerabilitiesSection';
import { TITLE_FIELD } from '../../test/titleField';

const features = vi.hoisted(() => ({ vulnerabilityFeed: true }));

const translation = {
  t: (key: string, opts?: Record<string, unknown>) => {
    const args = opts ? Object.entries(opts).filter(([k]) => k !== 'defaultValue').map(([k, v]) => `${k}=${v}`).join(',') : '';
    return args ? `${key}(${args})` : key;
  },
  i18n: { language: 'en', resolvedLanguage: 'en' },
};
vi.mock('react-i18next', () => ({
  useTranslation: () => translation,
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
const appNav = vi.hoisted(() => ({ value: { total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null as string | null, nextId: null as string | null } }));
vi.mock('../../hooks/useApplicationNav', () => ({ useApplicationNav: () => appNav.value }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('../../components/workspace/SendLinkButton', () => ({ default: () => null }));
vi.mock('../../components/fields/SupplierSelect', () => ({ default: () => null }));
vi.mock('../../components/fields/ContactSelect', () => ({ default: () => null }));
vi.mock('../../components/fields/TeamMemberMultiSelect', () => ({ default: () => null }));
const auth = vi.hoisted(() => ({
  hasLevel: (_resource: string, _level: string): boolean => true,
  profile: null as null | { role: string; roles: Array<{ id: string; name: string }> },
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => auth.hasLevel(resource, level), profile: auth.profile }),
}));
vi.mock('../../components/IntegratedDocumentEditor', () => ({ default: () => <div data-testid="description-editor" /> }));
vi.mock('../../components/EntityKnowledgePanel', () => ({ default: () => <div data-testid="knowledge-panel" /> }));
vi.mock('../../components/history/RecordHistoryTab', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => <div data-testid="record-history">{`${table}:${recordId}`}</div>,
}));
const enumOptions = vi.hoisted(() => ({ byField: { accessMethod: [] as Array<{ code: string; label: string; deprecated?: boolean }> } }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ byField: enumOptions.byField, labelFor: (_field: string, code: string) => code }),
}));

const mocked = vi.mocked(api);
const SECTION = 'workspace.application.relations.sections.technologies';
const VULNERABILITIES = 'pages.vulnerabilities.section.title';
const RECORD = 'workspace.application.relations.technologyServers.action';
const BADGE = 'pages.vulnerabilities.severeBadge.hint(count=2)';
const VULNERABILITIES_KEY = ['vulnerabilities', 'application', 'app-1'];

const counts = (open: Partial<ReachVulnerabilities['rows'][number]['open']>) => ({ critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0, ...open });
const reach: ReachVulnerabilities = {
  rows: [
    {
      technology: { id: 'tec-4', name: 'Java', reference: 'TEC-4' },
      version_id: null,
      label: null,
      open: counts({ critical: 1, high: 1 }),
      total: 2,
      severe: 2,
      exploited_severe: 1,
      servers: [],
      declared: true,
    },
  ],
  totals: { open: 2, severe: 2, exploited_severe: 1 },
};
const relationsData = (extra: Record<string, unknown> = {}) => ({
  year: 2026,
  budget_column: { key: 'planned', label: 'Budget' },
  budget_lines: [],
  contracts: [],
  projects: [],
  requests: [],
  tasks: [],
  technologies: [
    {
      id: 'tec-4', reference: 'TEC-4', name: 'Java', family: 'runtime', declared: true, hosted: false, versions: [], version_unknown: true, standard_support_end: null, via: [],
      declarations: [{ link_id: 'lnk-4', technology_version_id: null, version_label: null }],
    },
  ],
  processes: [],
  suggestions: [],
  also: { assets: 0, interfaces: 0, documents: 0 },
  ...extra,
});
const servers = [{ asset_id: 'srv-1', name: 'srv-etl-1', asset_reference: 'AST-1', environments: ['prod'], roles: [] }];

function Location() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}<span data-testid="search">{location.search}</span></div>;
}

function renderTab(accessMethods: string[] = []) {
  mocked.get.mockImplementation(async (url: string) => {
    if (url === '/applications/app-1/relations') {
      return {
        data: {
          year: 2026,
          budget_column: { key: 'planned', label: 'Budget' },
          budget_lines: [],
          contracts: [],
          projects: [],
          requests: [],
          tasks: [],
          technologies: [
            { id: 'tec-4', reference: 'TEC-4', name: 'Java', family: 'runtime', declared: true, hosted: false, versions: [], version_unknown: true, standard_support_end: null, via: [] },
          ],
          processes: [],
          suggestions: [],
          also: { assets: 0, interfaces: 0, documents: 0 },
        },
      } as never;
    }
    throw new Error(`unexpected GET ${url}`);
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <OperationsTab
            app={{ id: 'app-1', access_methods: accessMethods, support_contacts: [], support_notes: null, external_facing: false, etl_enabled: false, is_suite: false } as never}
            canManage
            onPatch={async () => undefined}
          />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocked.get.mockReset();
  mocked.post.mockReset();
  features.vulnerabilityFeed = true;
  appNav.value = { total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null };
  enumOptions.byField.accessMethod = [];
  auth.hasLevel = () => true;
  auth.profile = null;
});

describe('Operations tab access methods', () => {
  it('shows every access method the application holds, marks a retired one and offers it only to it (rule P7)', async () => {
    enumOptions.byField.accessMethod = [
      { code: 'web', label: 'Web' },
      { code: 'vdi', label: 'VDI', deprecated: true },
      { code: 'mobile', label: 'Mobile' },
      { code: 'fat_client', label: 'Fat client', deprecated: true },
    ];
    renderTab(['web', 'citrix', 'vdi']);
    await screen.findByRole('heading', { name: 'workspace.application.technical.sectionTitle' });
    const field = screen.getByRole('combobox');
    expect(field.textContent).toBe('citrix, Web, VDI (common:enumEditor.retiredSuffix)');
    fireEvent.mouseDown(field);
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual(['citrix', 'Web', 'VDI (common:enumEditor.retiredSuffix)', 'Mobile']);
  });
});

describe('Operations tab', () => {
  it('shows technical information, then technologies, and no support sections', async () => {
    renderTab();
    const section = await screen.findByRole('region', { name: SECTION });
    await screen.findByText('Java');
    const technical = screen.getByRole('heading', { name: 'workspace.application.technical.sectionTitle' });
    expect(technical.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'workspace.application.technical.support' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'workspace.application.technical.supportNotes' })).toBeNull();
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/applications/app-1/relations'));
  });
});

describe('Overview tab notes', () => {
  const NOTES = 'workspace.application.overview.notes';
  function overview(app: Record<string, unknown>, canManage: boolean, onPatch: () => Promise<undefined>) {
    return (
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <OverviewTab
            app={{ support_contacts: [], support_notes: null, ...app } as never}
            canEditManagedDocs={canManage}
            canCreateKnowledge={false}
            canManage={canManage}
            editorRef={React.createRef()}
            connections={{ type: 'none' } as never}
            onOpenApplication={() => undefined}
            onShowInterfaces={() => undefined}
            onPatch={onPatch}
            onRefresh={async () => undefined}
          />
        </MemoryRouter>
      </ThemeProvider>
    );
  }

  it('shows the notes above the knowledge when the application has some, and saves them', () => {
    const onPatch = vi.fn(async () => undefined);
    const { rerender } = render(overview({ id: 'app-1', notes: 'Shared spreadsheet' }, true, onPatch));
    const heading = screen.getByRole('heading', { name: NOTES });
    expect(heading.compareDocumentPosition(screen.getByTestId('knowledge-panel')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const field = screen.getByRole('textbox', { name: NOTES });
    expect(field).toHaveValue('Shared spreadsheet');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(onPatch).toHaveBeenCalledWith({ notes: null }, 'app-1');
    // Emptied, the field stays for what the person types next; another application without notes has none.
    rerender(overview({ id: 'app-1', notes: null }, true, onPatch));
    expect(screen.getByRole('textbox', { name: NOTES })).toBeInTheDocument();
    rerender(overview({ id: 'app-2', notes: null }, true, onPatch));
    expect(screen.queryByRole('heading', { name: NOTES })).toBeNull();
  });

  it('shows nothing without notes, and lets a reader read them only', () => {
    const { rerender } = render(overview({ id: 'app-1', notes: null }, false, async () => undefined));
    expect(screen.queryByRole('heading', { name: NOTES })).toBeNull();
    rerender(overview({ id: 'app-1', notes: 'Shared spreadsheet' }, false, async () => undefined));
    expect(screen.getByRole('textbox', { name: NOTES })).toHaveValue('Shared spreadsheet');
    expect(screen.getByRole('textbox', { name: NOTES })).toBeDisabled();
  });
});

describe('Overview tab support', () => {
  const contact = { id: 'sc-1', contact_id: 'c-1', role: 'Vendor', contact: { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' } };

  function renderOverview(onPatch = vi.fn(async () => undefined), onRefresh = vi.fn(async () => undefined)) {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <OverviewTab
            app={{ id: 'app-1', support_contacts: [contact], support_notes: 'Call the vendor' } as never}
            canEditManagedDocs
            canCreateKnowledge
            canManage
            editorRef={React.createRef()}
            connections={{ type: 'none' } as never}
            onOpenApplication={() => undefined}
            onShowInterfaces={() => undefined}
            onPatch={onPatch}
            onRefresh={onRefresh}
          />
        </MemoryRouter>
      </ThemeProvider>,
    );
    return { onPatch, onRefresh };
  }

  it('shows support contacts and support notes at the bottom', () => {
    renderOverview();
    const support = screen.getByRole('heading', { name: 'workspace.application.technical.support' });
    const notes = screen.getByRole('heading', { name: 'workspace.application.technical.supportNotes' });
    const knowledge = screen.getByTestId('knowledge-panel');
    expect(knowledge.compareDocumentPosition(support) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(support.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Call the vendor')).toBeInTheDocument();
  });

  it('saves support notes and contacts through the same calls', async () => {
    mocked.post.mockResolvedValue({ data: [] } as never);
    const { onPatch, onRefresh } = renderOverview();
    const notes = screen.getByDisplayValue('Call the vendor');
    fireEvent.change(notes, { target: { value: 'Call the desk' } });
    expect(onPatch).not.toHaveBeenCalled();
    fireEvent.blur(notes);
    expect(onPatch).toHaveBeenCalledWith({ support_notes: 'Call the desk' }, 'app-1');
    const row = screen.getByText('Ada Lovelace').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /removeContact/ }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/applications/app-1/support-contacts/bulk-replace', { contacts: [] }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
  });
});

describe('Vulnerabilities tab', () => {
  function renderVulnerabilities(vulnerabilities: ReachVulnerabilities | undefined, relations = relationsData(), failed = false) {
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/applications/app-1/relations') return { data: relations } as never;
      throw new Error(`unexpected GET ${url}`);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(VULNERABILITIES_KEY, vulnerabilities);
    render(
      <QueryClientProvider client={client}>
        <KanapDialogProvider>
          <ThemeProvider theme={createAppTheme('light')}>
            <MemoryRouter>
              <VulnerabilitiesTab app={{ id: 'app-1', sequential_id: 'APP-1' }} canManage vulnerabilities={vulnerabilities} failed={failed} onError={vi.fn()} />
            </MemoryRouter>
          </ThemeProvider>
        </KanapDialogProvider>
      </QueryClientProvider>,
    );
    return client;
  }

  it('lists the vulnerabilities, without the technologies themselves', async () => {
    renderVulnerabilities(reach);
    const vulnerabilities = await screen.findByRole('region', { name: VULNERABILITIES });
    expect(screen.queryByRole('region', { name: SECTION })).toBeNull();
    expect(within(vulnerabilities).getByRole('link', { name: 'pages.vulnerabilities.section.see' }).getAttribute('href'))
      .toBe('/it/vulnerabilities?application=APP-1&technology=TEC-4');
  });

  it('says why there is no list: out of service, or a read that failed', async () => {
    renderVulnerabilities({ rows: [], totals: null });
    expect(await screen.findByText('pages.vulnerabilities.reach.outOfService.application')).toBeInTheDocument();
    cleanup();
    renderVulnerabilities(undefined, relationsData(), true);
    expect(await screen.findByText('pages.vulnerabilities.section.loadFailed')).toBeInTheDocument();
    cleanup();
    renderVulnerabilities(undefined);
    expect(screen.queryByRole('region', { name: VULNERABILITIES })).toBeNull();
  });

  it('records a declared line on a server and reads the vulnerabilities again', async () => {
    mocked.post.mockResolvedValue({ data: { ok: true } } as never);
    const client = renderVulnerabilities(reach, relationsData({ deployment_servers: servers }));
    const vulnerabilities = await screen.findByRole('region', { name: VULNERABILITIES });
    fireEvent.click(await within(vulnerabilities).findByRole('button', { name: RECORD }));
    expect(await screen.findByText('workspace.application.relations.technologyServers.proposalUnknown(technology=Java)')).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /srv-etl-1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'workspace.application.relations.technologyServers.recordOn(count=1)' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/applications/app-1/relations/technologies', { id: 'tec-4', technology_version_id: null, asset_ids: ['srv-1'] }));
    await waitFor(() => expect(client.getQueryState(VULNERABILITIES_KEY)?.isInvalidated).toBe(true));
  });

  it('offers no recording without deployment servers', async () => {
    renderVulnerabilities(reach);
    const vulnerabilities = await screen.findByRole('region', { name: VULNERABILITIES });
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/applications/app-1/relations'));
    expect(within(vulnerabilities).getByText('workspace.application.relations.technologyLink.declared')).toBeInTheDocument();
    expect(within(vulnerabilities).queryByRole('button', { name: RECORD })).toBeNull();
  });
});

describe('Application workspace vulnerabilities', () => {
  const APP = {
    id: 'app-1', sequential_id: 'APP-1', name: 'Billing', category: 'business', lifecycle: 'active', criticality: null,
    supplier_id: null, editor: null, version: null, go_live_date: null, end_of_support_date: null, retired_date: null,
    external_facing: false, is_suite: false, etl_enabled: false, access_methods: [], owners: [], companies: [], departments: [],
    data_residency: [], support_contacts: [], support_notes: null, deployments: [],
  };

  function renderPage(
    path: string,
    vulnerabilities: ReachVulnerabilities | (() => Promise<unknown>) = reach,
    application: (() => Promise<unknown>) | null = null,
    interfaces: unknown[] | (() => Promise<unknown>) = [],
    cachedInterfaces?: unknown[],
  ) {
    mocked.get.mockImplementation(async (called: string) => {
      // An application read by its uuid answers as the fixture's.
      const url = appUuid ? called.split(appUuid).join('app-1') : called;
      if (url === '/applications/app-1/vulnerabilities') {
        return (typeof vulnerabilities === 'function' ? vulnerabilities() : { data: vulnerabilities }) as never;
      }
      if (url === '/applications/app-1/relations') return { data: relationsData() } as never;
      if (url === '/applications/app-1/relations-count') return { data: { total: 0 } } as never;
      if (url === '/interfaces/by-application/app-1') return (typeof interfaces === 'function' ? interfaces() : { data: { items: interfaces } }) as never;
      if (url === '/incidents') return { data: { items: [], total: 0 } } as never;
      if (/^\/applications\/[^/]+$/.test(url)) return (application ? application() : { data: APP }) as never;
      throw new Error(`unexpected GET ${url}`);
    });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    if (cachedInterfaces) {
      client.setQueryData(['application-workspace', 'APP-1'], { ...APP, id: appUuid });
      client.setQueryData(['application-workspace-interfaces', appUuid, 'usages'], cachedInterfaces);
    }
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={[path]}>
              <Routes>
                <Route path="/it/applications/:id" element={<><ApplicationWorkspacePage /><Location /></>} />
                <Route path="/it/applications/:id/:tab" element={<><ApplicationWorkspacePage /><Location /></>} />
                <Route path="*" element={<Location />} />
              </Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  let client: QueryClient;
  let appUuid: string | null = null;
  const vulnerabilityCalls = () => mocked.get.mock.calls.filter(([url]) => String(url).endsWith('/vulnerabilities'));
  const interfaceCalls = () => mocked.get.mock.calls.filter(([url]) => String(url).startsWith('/interfaces/by-application/'));
  const interfaceKeys = (id = 'app-1') => client.getQueryCache().findAll({ queryKey: ['application-workspace-interfaces', id] }).map((query) => query.queryKey);

  beforeEach(() => {
    appUuid = null;
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
    });
  });

  it('opens an interface and its counterpart through real links, and does not name the open application as its middleware', async () => {
    const base = {
      environment: 'prod', source_application_id: 'app-1', source_application_name: 'Billing',
      interface_instance_id: 'instance', roles: ['source'], deployment: { id: 'd', environment: 'prod', companies: [], shared: true, alone: true },
      target_application_id: 'app-2', target_application_name: 'ERP', via_middleware: true,
    };
    renderPage('/it/applications/app-1/interfaces', reach, null, [
      { ...base, id: 'int-1', name: 'Orders', interface_reference: 'INT-1', target_application_reference: 'APP-2', middleware_application_ids: ['app-1'], middleware_application_names: ['Billing'] },
      { ...base, id: 'int-2', name: 'Invoices', interface_reference: 'INT-2', middleware_application_ids: ['app-1', 'mw-1'], middleware_application_names: ['Billing', 'Hub'] },
    ]);
    const orders = await screen.findByRole('link', { name: /Orders/ });
    expect(orders.getAttribute('href')).toBe('/it/interfaces/INT-1/environments');
    // The counterpart opens by its reference, by its id only when it has none.
    expect(screen.getAllByRole('link', { name: 'ERP' }).map((link) => link.getAttribute('href'))).toEqual(['/it/applications/APP-2', '/it/applications/app-2']);
    expect(screen.getByText('workspace.application.interfaces.viaNames(names=Hub)')).toBeInTheDocument();
    expect(screen.queryByText(/names=Billing/)).toBeNull();
    expect(screen.getAllByText('enums.environment.prod')[0]).toBeInTheDocument();
  });

  it('opens a connected application of the overview by its reference, by its id when it has none', async () => {
    const row = { environment: 'prod', via_middleware: false, middleware_application_ids: [], middleware_application_names: [] };
    renderPage('/it/applications/app-1/overview', reach, null, [
      { ...row, id: 'int-1', name: 'Orders', interface_reference: 'INT-1', source_application_id: 'app-1', source_application_name: 'Billing', target_application_id: 'app-2', target_application_name: 'ERP', target_application_reference: 'APP-2' },
      { ...row, id: 'int-2', name: 'Leads', interface_reference: 'INT-2', source_application_id: 'app-3', source_application_name: 'CRM', target_application_id: 'app-1', target_application_name: 'Billing' },
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'ERP' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toContain('/it/applications/APP-2/overview'));
    fireEvent.click(await screen.findByRole('button', { name: 'CRM' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toContain('/it/applications/app-3/overview'));
  });

  it('opens a connected application on the last tab used on an application', async () => {
    localStorage.setItem('kanap-record-tab:acme:anon:application', 'operations');
    renderPage('/it/applications/app-1/overview', reach, null, [{
      id: 'int-1', name: 'Orders', interface_reference: 'INT-1', environment: 'prod', via_middleware: false, middleware_application_ids: [], middleware_application_names: [],
      source_application_id: 'app-1', source_application_name: 'Billing', target_application_id: 'app-2', target_application_name: 'ERP', target_application_reference: 'APP-2',
    }]);
    fireEvent.click(await screen.findByRole('button', { name: 'ERP' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toContain('/it/applications/APP-2/operations'));
  });

  it('says the interfaces could not be loaded and reads them again on retry', async () => {
    let calls = 0;
    renderPage('/it/applications/app-1/interfaces', reach, null, async () => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
      return { data: { items: [] } };
    });
    expect(await screen.findByText('workspace.application.interfaces.loadFailed')).toBeInTheDocument();
    expect(screen.queryByText('workspace.application.interfaces.noInterfaces')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.retry' }));
    expect(await screen.findByText('workspace.application.interfaces.noInterfaces')).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('hides previously displayed interfaces and their count after access is refused', async () => {
    let allowed = true;
    renderPage('/it/applications/app-1/interfaces', reach, null, async () => {
      if (!allowed) throw { response: { status: 403 } };
      return { data: { items: [{ id: 'int-1', name: 'Orders', interface_reference: 'INT-1', source_application_id: 'app-1' }] } };
    });
    expect(await screen.findByRole('link', { name: /Orders/ })).toBeInTheDocument();
    allowed = false;
    await act(async () => { await client.invalidateQueries({ queryKey: ['application-workspace-interfaces', 'app-1'] }); });
    expect(await screen.findByText('workspace.application.interfaces.instances.withheld')).toBeInTheDocument();
    expect(screen.queryByText('Orders')).toBeNull();
    expect(screen.getByRole('tab', { name: /workspace\.application\.tabs\.interfaces/ }).textContent).not.toMatch(/1$/);
  });

  it('does not read the interfaces of a Business Contributor, and says they are withheld', async () => {
    const contributor = { id: 'r-1', name: 'Business Contributor' };
    const refused = async () => { throw { response: { status: 403 } }; };
    auth.profile = { role: contributor.name, roles: [contributor] };
    renderPage('/it/applications/app-1/interfaces', reach, null, refused);
    expect(await screen.findByText('workspace.application.interfaces.instances.withheld')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(interfaceCalls()).toEqual([]);
    cleanup();
    // Another role may open them: the server says.
    auth.profile = { role: contributor.name, roles: [contributor, { id: 'r-2', name: 'Application reader' }] };
    renderPage('/it/applications/app-1/interfaces', reach, null, refused);
    expect(await screen.findByText('workspace.application.interfaces.instances.withheld')).toBeInTheDocument();
    expect(interfaceCalls()).toHaveLength(1);
  });

  it('counts distinct interfaces and lists the unbound ones last, without environment', async () => {
    const row = (id: string, name: string, environment: string | null) => ({
      id, name, environment, interface_reference: id.toUpperCase(), via_middleware: false,
      interface_instance_id: environment && id + '-' + environment, roles: environment ? ['source'] : [],
      deployment: environment ? { id: environment, environment, companies: [], shared: true, alone: true } : null,
      source_application_id: 'app-1', source_application_name: 'Billing', target_application_id: 'app-2', target_application_name: 'ERP',
    });
    renderPage('/it/applications/app-1/interfaces', reach, null, [
      row('int-1', 'Orders', 'prod'), row('int-1', 'Orders', 'test'), row('int-2', 'Invoices', null),
    ]);
    const unbound = await screen.findByText('workspace.application.interfaces.instances.noBindingHere');
    const test = screen.getAllByText('enums.environment.test')[0];
    expect(screen.getAllByText('enums.environment.prod')[0].compareDocumentPosition(test) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(test.compareDocumentPosition(unbound) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText('Orders')).toHaveLength(2);
    expect(screen.getAllByText('Invoices')).toHaveLength(1);
    const tab = screen.getByRole('tab', { name: /workspace\.application\.tabs\.interfaces/ });
    expect(tab.textContent).toMatch(/2$/);
    expect(interfaceCalls()).toEqual([['/interfaces/by-application/app-1', { params: { view: 'usages' }, signal: expect.any(AbortSignal) }]]);
    expect(interfaceKeys()).toEqual([['application-workspace-interfaces', 'app-1', 'usages']]);
    expect(screen.getAllByRole('link', { name: /Orders/ })[0].getAttribute('href')).toBe('/it/interfaces/INT-1/environments');
  });

  it('reads one row per instance and deployment, counts interfaces and opens their environments', async () => {
    appUuid = '5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e';
    const erp = '6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f';
    const deployment = { id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', application_id: appUuid, environment: 'prod', name: null, companies: [], shared: true, alone: true };
    const row = (id: string, name: string, reference: string, instance: string | null, instanceName: string | null) => ({
      id, interface_reference: reference, interface_id: null, name,
      source_application_id: appUuid, source_application_name: 'Billing', source_application_reference: 'APP-1',
      target_application_id: erp, target_application_name: 'ERP', target_application_reference: 'APP-2',
      middleware_application_ids: [], middleware_application_names: [], via_middleware: false,
      interface_instance_id: instance, interface_instance_name: instanceName, environment: instance ? 'prod' : null,
      deployment: instance ? deployment : null, roles: instance ? ['source'] : [], integration_tools: [],
    });
    const orders = '8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a';
    renderPage(`/it/applications/${appUuid}/interfaces`, reach, async () => ({ data: { ...APP, id: appUuid } }), [
      row(orders, 'Orders', 'INT-1', '0b9a3c8e-1d2f-4e5a-9b6c-7d8e9f0a1b2c', 'Nord'),
      row(orders, 'Orders', 'INT-1', '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', 'Sud'),
      row('9e0f1a2b-3c4d-4e5f-9a6b-7c8d9e0f1a2b', 'Invoices', 'INT-2', null, null),
    ]);
    expect(await screen.findByText('Nord')).toBeInTheDocument();
    expect(screen.getByText('Sud')).toBeInTheDocument();
    expect(screen.getByText('workspace.application.interfaces.instances.noBindingHere')).toBeInTheDocument();
    expect(interfaceCalls()).toEqual([[`/interfaces/by-application/${appUuid}`, { params: { view: 'usages' }, signal: expect.any(AbortSignal) }]]);
    expect(interfaceKeys(appUuid)).toEqual([['application-workspace-interfaces', appUuid, 'usages']]);
    const tab = screen.getByRole('tab', { name: /workspace\.application\.tabs\.interfaces/ });
    expect(tab.textContent).toMatch(/2$/);
    expect(screen.getAllByRole('link', { name: /Orders/ }).map((link) => link.getAttribute('href')))
      .toEqual(['/it/interfaces/INT-1/environments', '/it/interfaces/INT-1/environments']);
    fireEvent.click(screen.getByText('Sud'));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toContain('/it/interfaces/INT-1/environments'));
  });

  it('opens the overview at the old address of the Legs tab', async () => {
    renderPage('/it/applications/APP-1/legs', reach);
    expect(await screen.findByRole('tab', { name: /workspace\.application\.tabs\.overview/, selected: true })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /workspace\.application\.tabs\.legs/ })).toBeNull();
  });

  it('links the severe badge to the Vulnerabilities page filtered on the application', async () => {
    renderPage('/it/applications/app-1/overview');
    const badge = await screen.findByRole('link', { name: BADGE });
    expect(badge.getAttribute('href')).toBe('/it/vulnerabilities?application=APP-1');
    expect(screen.getByTestId('vulnerability-severe-badge').querySelector('[data-severity="critical"]')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'pages.vulnerabilities.severeBadge.exploited(count=1)' })).toBeInTheDocument();
    expect(vulnerabilityCalls()).toHaveLength(1);
  });

  it('shows the metadata bar in one go, once the vulnerabilities have arrived', async () => {
    let answer: (value: unknown) => void = () => undefined;
    renderPage('/it/applications/app-1/overview', () => new Promise((resolve) => { answer = resolve; }));
    await waitFor(() => expect(vulnerabilityCalls()).toHaveLength(1));
    expect(screen.getByTestId('metadata-pending')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('link', { name: BADGE })).toBeNull();
    answer({ data: reach });
    expect(await screen.findByRole('link', { name: BADGE })).toBeInTheDocument();
    expect(screen.queryByTestId('metadata-pending')).toBeNull();
  });

  it('shows the metadata bar without the badge when the vulnerabilities cannot be read', async () => {
    renderPage('/it/applications/app-1/overview', () => Promise.reject(new Error('down')));
    await waitFor(() => expect(vulnerabilityCalls()).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('metadata-pending')).toBeNull());
    expect(screen.getByText('workspace.application.meta.goLive')).toBeInTheDocument();
    expect(screen.queryByTestId('vulnerability-severe-badge')).toBeNull();
  });

  it('shows the metadata bar without waiting while the vulnerability feed is off', async () => {
    features.vulnerabilityFeed = false;
    renderPage('/it/applications/app-1/overview');
    expect(await screen.findByText('workspace.application.meta.goLive')).toBeInTheDocument();
    expect(screen.queryByTestId('metadata-pending')).toBeNull();
    expect(vulnerabilityCalls()).toHaveLength(0);
  });

  it('links the section count to the Vulnerabilities page filtered on the application', async () => {
    renderPage('/it/applications/app-1/vulnerabilities');
    const count = await screen.findByTestId('reach-vulnerabilities-count');
    expect(count.textContent).toBe('2');
    expect(count.getAttribute('href')).toBe('/it/vulnerabilities?application=APP-1');
  });

  it('shows no badge for an application out of service, and its tab says why', async () => {
    renderPage('/it/applications/app-1/vulnerabilities', { rows: [], totals: null });
    expect(await screen.findByText('pages.vulnerabilities.reach.outOfService.application')).toBeInTheDocument();
    expect(vulnerabilityCalls()).toHaveLength(1);
    expect(screen.queryByTestId('vulnerability-severe-badge')).toBeNull();
  });

  it('reads nothing while the vulnerability feed is off', async () => {
    features.vulnerabilityFeed = false;
    renderPage('/it/applications/app-1/vulnerabilities');
    // Without the feed there is no such tab: the overview opens.
    await waitFor(() => expect(screen.getByRole('tab', { name: 'workspace.application.tabs.overview' })).toHaveAttribute('aria-selected', 'true'));
    expect(screen.queryByRole('tab', { name: /tabs\.vulnerabilities/ })).toBeNull();
    expect(vulnerabilityCalls()).toHaveLength(0);
    expect(screen.queryByTestId('vulnerability-severe-badge')).toBeNull();
    expect(screen.queryByRole('region', { name: VULNERABILITIES })).toBeNull();
  });

  it('shows no untitled title while the application loads', async () => {
    let answer: (value: unknown) => void = () => undefined;
    renderPage('/it/applications/app-1/overview', reach, () => new Promise((resolve) => { answer = resolve; }));
    await waitFor(() => expect(mocked.get.mock.calls.some(([url]) => url === '/applications/app-1')).toBe(true));
    expect(screen.queryByText('workspace.application.untitled')).toBeNull();
    answer({ data: { ...APP, name: '' } });
    expect(await screen.findByText('workspace.application.untitled')).toBeInTheDocument();
  });

  it('shows the History tab last and renders the application history by its id, from an APP-N route', async () => {
    renderPage('/it/applications/APP-1/history');
    const history = await screen.findByTestId('record-history');
    // The route names the reference; the history reads the uuid the page loaded.
    expect(history.textContent).toBe('applications:app-1');
    const tabs = screen.getAllByRole('tab');
    expect(tabs[tabs.length - 1].textContent).toContain('workspace.application.tabs.history');
    expect(screen.getByTestId('location').textContent).toBe('/it/applications/APP-1/history');
  });

  it('keeps the History tab disabled while creating an application', async () => {
    renderPage('/it/applications/new/overview');
    await screen.findByRole('textbox', { name: TITLE_FIELD });
    const history = screen.getByRole('tab', { name: /workspace\.application\.tabs\.history/ });
    expect(history).toBeDisabled();
    expect(screen.queryByTestId('record-history')).toBeNull();
  });

  it('reads nothing while creating an application', async () => {
    renderPage('/it/applications/new/overview');
    await screen.findByRole('textbox', { name: TITLE_FIELD });
    expect(vulnerabilityCalls()).toHaveLength(0);
    expect(screen.queryByTestId('vulnerability-severe-badge')).toBeNull();
  });
});

describe('Application page reads only the routes the person may open', () => {
  const RELATIONS = 4;
  const INCIDENTS = 2;
  const APPLICATION = {
    id: 'app-1', sequential_id: 'APP-1', name: 'Billing', category: 'business', lifecycle: 'active', criticality: null,
    supplier_id: null, editor: null, version: null, go_live_date: null, end_of_support_date: null, retired_date: null,
    external_facing: false, is_suite: false, etl_enabled: false, access_methods: [], owners: [], companies: [] as Array<{ company_id: string }>,
    departments: [] as Array<{ department_id: string }>,
    data_residency: [], support_contacts: [], support_notes: null, deployments: [],
  };

  function callsTo(url: string) {
    return mocked.get.mock.calls.filter(([called]) => called === url);
  }

  function renderApplication(application: typeof APPLICATION = APPLICATION) {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
    });
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/applications/app-1/vulnerabilities') return { data: reach } as never;
      if (url === '/applications/app-1/relations') return { data: relationsData() } as never;
      if (url === '/applications/app-1/relations-count') return { data: { total: RELATIONS } } as never;
      if (url === '/interfaces/by-application/app-1') return { data: { items: [] } } as never;
      if (url === '/incidents') return { data: { items: [{ id: 'inc-1' }], total: INCIDENTS } } as never;
      if (url === '/companies/lookup' || url === '/departments/lookup') return { data: { items: [], has_more: false } } as never;
      if (/^\/applications\/[^/]+$/.test(url)) return { data: application } as never;
      throw new Error(`unexpected GET ${url}`);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={['/it/applications/app-1/overview']}>
              <Routes>
                <Route path="/it/applications/:id/:tab" element={<ApplicationWorkspacePage />} />
              </Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  function relationsTab() {
    return screen.getByRole('tab', { name: /workspace\.application\.tabs\.relations/ });
  }

  it('counts only the relations and does not read incidents without the incidents reader level', async () => {
    auth.hasLevel = (resource) => resource !== 'incidents';
    renderApplication();
    await waitFor(() => expect(relationsTab().textContent).toBe(`workspace.application.tabs.relations${RELATIONS}`));
    expect(callsTo('/incidents')).toHaveLength(0);
  });

  it('adds the incident count with one request when the person reads incidents', async () => {
    renderApplication();
    await waitFor(() => expect(relationsTab().textContent).toBe(`workspace.application.tabs.relations${RELATIONS + INCIDENTS}`));
    expect(callsTo('/incidents')).toHaveLength(1);
    expect(mocked.get).toHaveBeenCalledWith('/incidents', { params: { application_id: 'app-1', limit: 1 } });
  });
});
