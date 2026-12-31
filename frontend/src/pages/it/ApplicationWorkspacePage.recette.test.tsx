import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { NotifyProvider } from '../../components/notify/NotifyProvider';
import { KanapDialogProvider } from '../../components/design';
import api from '../../api';
import ApplicationWorkspacePage from './ApplicationWorkspacePage';

const auth = vi.hoisted(() => ({ rank: 2 }));
const RANKS: Record<string, number> = { reader: 1, member: 2, manager: 3, admin: 4 };

const translation = {
  t: (key: string, opts?: Record<string, unknown>) => {
    const args = opts ? Object.entries(opts).filter(([k]) => k !== 'defaultValue').map(([k, v]) => `${k}=${v}`).join(',') : '';
    return args ? `${key}(${args})` : key;
  },
  i18n: { language: 'en', resolvedLanguage: 'en' },
};
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { vulnerabilityFeed: false } } }) }));
vi.mock('../../hooks/useApplicationNav', () => ({ useApplicationNav: () => ({ total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }) }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('../../components/workspace/SendLinkButton', () => ({ default: () => null }));
vi.mock('../../components/fields/SupplierSelect', () => ({ default: () => null }));
vi.mock('../../components/fields/ContactSelect', () => ({ default: () => null }));
vi.mock('../../components/fields/TeamMemberMultiSelect', () => ({
  default: ({ label, onChange }: { label: string; onChange: (ids: string[]) => Promise<void> }) => (
    <button type="button" onClick={() => { void onChange(['u-9']); }}>{`pick ${label}`}</button>
  ),
}));
vi.mock('../ForbiddenPage', () => ({ default: () => <div data-testid="forbidden" /> }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (_resource: string, level: string) => auth.rank >= RANKS[level] }) }));
vi.mock('../../components/IntegratedDocumentEditor', () => ({ default: () => <div data-testid="description-editor" /> }));
vi.mock('../../components/EntityKnowledgePanel', () => ({ default: () => <div data-testid="knowledge-panel" /> }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({ data: { businessCriticalityLevels: [{ code: 'high', label: 'High', rank: 1 }], cyberCriticalityLevels: [], dataClasses: [], recoveryWaves: [] } }),
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ byField: { accessMethod: [], applicationCategory: [{ code: 'business', label: 'Business' }, { code: 'erp', label: 'ERP suite' }], lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'retired', label: 'Retired' }] }, labelFor: (_f: string, code: string) => code }),
}));

const mocked = vi.mocked(api);
const SERVER_ERROR = { response: { status: 500, data: {} } };
const application = {
  id: 'app-1', sequential_id: 'APP-1', name: 'Atlas', category: 'business', supplier_id: null, editor: 'Acme', lifecycle: 'active', criticality: 'high',
  version: '2.0', go_live_date: '2026-01-01', owners: [], companies: [], departments: [], data_residency: [], access_methods: [], users_mode: 'it_users',
  support_notes: null, support_contacts: [{ id: 'sc-1', contact_id: 'c-1', role: 'Vendor', contact: { first_name: 'Ada', last_name: 'Lovelace' } }],
  predecessor_id: 'app-0', is_suite: false, deployments: [],
};

const UNTRACKED = { state: 'untracked', software: null, suggestion: null, versions: [], servers: [] };

function renderPage(path = '/it/applications/app-1/overview', detail: () => unknown = () => application, software: unknown = UNTRACKED) {
  mocked.get.mockImplementation(async (url: string) => {
    if (url === '/applications/app-1') return { data: detail() } as never;
    if (url === '/applications/app-1/software') return { data: software } as never;
    if (url === '/companies/lookup') return { data: { items: [{ id: 'co-1', name: 'Fromage SA' }, { id: 'co-2', name: 'Kaas BV' }], has_more: false } } as never;
    if (url === '/departments/lookup') return { data: { items: [{ id: 'd-1', company_id: 'co-1', name: 'Finance' }], has_more: false } } as never;
    if (url === '/applications/app-1/version-lineage') {
      return { data: { predecessors: [{ id: 'app-0', sequential_id: 'APP-3', name: 'Atlas 1' }], successors: [{ id: 'app-2', sequential_id: 'APP-9', name: 'Atlas 3' }] } } as never;
    }
    if (url === '/applications/app-1/suites') return { data: { items: [{ id: 'su-1', name: 'Office suite' }] } } as never;
    if (url === '/interfaces/by-application/app-1') return { data: { items: [] } } as never;
    if (url === '/applications/app-1/relations') return { data: { processes: [] } } as never;
    return { data: { items: [], total: 0 } } as never;
  });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotifyProvider>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/it/applications" element={<div data-testid="application-list" />} />
              <Route path="/it/applications/:id/:tab" element={<ApplicationWorkspacePage />} />
              <Route path="/it/utilities/UTI-7" element={<div data-testid="utility" />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
        </NotifyProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('Application workspace, recette C1a', () => {
  beforeEach(() => {
    cleanup();
    auth.rank = 2;
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => undefined) }, configurable: true });
  });

  it('refuses the creation screen to a reader', async () => {
    auth.rank = 1;
    renderPage('/it/applications/new/overview');
    expect(await screen.findByTestId('forbidden')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it.each([
    [404, 'workspace.application.notFound'],
    [500, 'messages.loadApplicationFailed'],
  ])('leads back to the list when the application does not open (%i)', async (status, message) => {
    renderPage(undefined, () => { throw { response: { status, data: {} } }; });
    expect(await screen.findByText(message)).toBeVisible();
    fireEvent.click(screen.getByRole('link'));
    expect(await screen.findByTestId('application-list')).toBeVisible();
  });

  it('goes to the record the application became, in place of its old address', async () => {
    renderPage(undefined, () => { throw { response: { status: 404, data: { code: 'SOFTWARE_TYPE_CHANGED', moved_to: { kind: 'utility', reference: 'UTI-7' } } } }; });
    expect(await screen.findByTestId('utility')).toBeInTheDocument();
  });

  it('shows the versions of the tracked software in place of the typed one, which no longer changes here', async () => {
    const version = { link_id: 'l-1', asset: null, label: '3.1', installed_version: null, source: 'manual', source_ref: null, observed_at: null, standard_support_end: null, extended_support_end: null, vulnerabilities: null };
    renderPage(undefined, () => ({ ...application, shown_version: '3.1' }), { ...UNTRACKED, state: 'tracked', software: { id: 's-1', name: 'Atlas', editor: null, vulnerability_alerts: true, shared_with: [] }, versions: [version] });
    expect(await screen.findByRole('button', { name: 'v3.1' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByDisplayValue('2.0')).toBeNull());
    expect(screen.getByText('3.1')).toBeInTheDocument();
  });

  it('shows a reader no new version button, no menu chips and no support notes hint', async () => {
    auth.rank = 1;
    renderPage();
    await screen.findByText('Active');
    expect(screen.queryByRole('button', { name: 'workspace.application.createNewVersion' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Active' })).toBeNull();
    expect(screen.queryByRole('button', { name: /v2\.0/ })).toBeNull();
    expect(screen.queryByPlaceholderText('workspace.application.technical.supportNotesPlaceholder')).toBeNull();
  });

  it('names the previous and next versions and the suites the application is included in', async () => {
    renderPage();
    const previous = await screen.findByRole('link', { name: 'APP-3 Atlas 1' });
    // The versions open by their reference.
    expect(previous.getAttribute('href')).toBe('/it/applications/APP-3');
    expect(screen.getByRole('link', { name: 'APP-9 Atlas 3' }).getAttribute('href')).toBe('/it/applications/APP-9');
    expect(await screen.findByRole('link', { name: 'Office suite' })).toBeTruthy();
    expect(screen.getByLabelText('workspace.application.overview.includedIn')).toBeTruthy();
  });

  it('removes a suite link, replaces the list and offers to undo', async () => {
    mocked.post.mockResolvedValue({ data: { ok: true } } as never);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'workspace.application.relations.remove(name=Office suite)' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/applications/app-1/suites/bulk-replace', { suite_ids: [] }));
    fireEvent.click(await screen.findByRole('button', { name: 'buttons.undo' }));
    await waitFor(() => expect(mocked.post).toHaveBeenLastCalledWith('/applications/app-1/suites/bulk-replace', { suite_ids: ['su-1'] }));
  });

  it('tells the person when the owners cannot be saved', async () => {
    mocked.post.mockRejectedValue(SERVER_ERROR);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'pick workspace.application.ownership.businessOwners' }));
    expect(await screen.findByText('messages.saveOwnersFailed')).toBeTruthy();
  });

  it('removes a support contact with a message and an undo, and tells the person of a refusal', async () => {
    mocked.post.mockResolvedValueOnce({ data: [] } as never);
    renderPage();
    const row = (await screen.findByText('Ada Lovelace')).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /removeContact/ }));
    expect(await screen.findByText('workspace.application.undo.contactRemoved')).toBeTruthy();
    mocked.post.mockResolvedValueOnce({ data: [] } as never);
    fireEvent.click(screen.getByRole('button', { name: 'buttons.undo' }));
    await waitFor(() => expect(mocked.post).toHaveBeenLastCalledWith('/applications/app-1/support-contacts/bulk-replace', { contacts: [{ contact_id: 'c-1', role: 'Vendor' }] }));

    mocked.post.mockRejectedValueOnce(SERVER_ERROR);
    fireEvent.click(within(row).getByRole('button', { name: /removeContact/ }));
    expect(await screen.findByText('messages.saveSupportContactsFailed')).toBeTruthy();
  });

  it('says "Copied" after the reference is copied and reports a refused clipboard', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('APP-1'));
    expect(await screen.findByText('workspace.application.referenceCopied')).toBeTruthy();
    (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mockRejectedValueOnce(SERVER_ERROR);
    fireEvent.click(screen.getByText('APP-1'));
    expect(await screen.findByText('messages.copyReferenceFailed')).toBeTruthy();
  });

  it('saves the companies and departments in one call and tells the person of a refusal', async () => {
    mocked.put.mockRejectedValueOnce({ response: { status: 400, data: { code: 'APPLICATION_COMPANY_INACTIVE', message: 'disabled', params: { name: 'Kaas BV' } } } });
    renderPage();
    const field = await screen.findByRole('combobox', { name: 'workspace.application.ownership.companies' });
    fireEvent.mouseDown(field);
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    await waitFor(() => expect(mocked.put).toHaveBeenCalledWith('/applications/app-1/companies-and-departments', { all_companies: false, company_ids: ['co-2'], department_ids: [] }));
    expect((await screen.findAllByText('errors:APPLICATION_COMPANY_INACTIVE(name=Kaas BV)')).length).toBeGreaterThan(0);
    // The field is back on the saved value, which has no company.
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'selects.multiChoiceSearch' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'workspace.application.ownership.companies' }).textContent).toBe('common:selects.notSet'));
    expect(mocked.post.mock.calls.filter(([url]) => /companies|departments/.test(String(url)))).toEqual([]);
  });

  it('asks before a removed company changes interfaces, then saves again with the fingerprint of what it showed', async () => {
    const removal = {
      companies: [{ id: 'co-1', name: 'Fromage SA' }],
      items: [{ type: 'interface', action: 'delete', id: 'i-1', reference: 'INT-1', name: 'Armor feed', companies: [{ id: 'co-1', name: 'Fromage SA' }], contents: { legs: 1 } }],
      blockers: [],
      fingerprint: 'fp-1',
    };
    mocked.put.mockRejectedValueOnce({ response: { status: 409, data: { code: 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', params: { name: 'Fromage SA' }, removal } } });
    mocked.put.mockResolvedValueOnce({ data: { all_companies: false, companies: [{ company_id: 'co-2' }], departments: [] } } as never);
    renderPage(undefined, () => ({ ...application, companies: [{ company_id: 'co-1' }, { company_id: 'co-2' }] }));
    const field = await screen.findByRole('combobox', { name: 'workspace.application.ownership.companies' });
    await waitFor(() => expect(field.textContent).toBe('Fromage SA, Kaas BV'));
    fireEvent.mouseDown(field);
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage SA' }));
    await waitFor(() => expect(mocked.put).toHaveBeenCalledTimes(1));
    expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/companies-and-departments', { all_companies: false, company_ids: ['co-2'], department_ids: [] });
    // The refusal is not shown as an error: the window says what the removal takes along.
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Armor feed' })).toHaveAttribute('href', '/it/interfaces/INT-1');
    expect(screen.queryByText(/errors:APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS/)).toBeNull();
    const interfaceReads = () => mocked.get.mock.calls.filter(([url]) => url === '/interfaces/by-application/app-1').length;
    const readsBefore = interfaceReads();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.remove' }));
    await waitFor(() => expect(mocked.put).toHaveBeenCalledTimes(2));
    expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/companies-and-departments', { all_companies: false, company_ids: ['co-2'], department_ids: [], removal_fingerprint: 'fp-1' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The Interfaces tab and its count read the interfaces again, without a reload.
    await waitFor(() => expect(interfaceReads()).toBe(readsBefore + 1));
  });

  it('reads the chosen departments from the lookup route, never from the department record', async () => {
    renderPage(undefined, () => ({ ...application, companies: [{ company_id: 'co-1' }], departments: [{ department_id: 'd-1' }] }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'workspace.application.ownership.departments' }).textContent).toBe('Finance'));
    expect(mocked.get).toHaveBeenCalledWith('/departments/lookup', { params: { ids: 'd-1' }, signal: expect.anything() });
    expect(mocked.get.mock.calls.filter(([url]) => /^\/departments\/[^/]+$/.test(String(url)) && url !== '/departments/lookup')).toEqual([]);
  });

  it('shows the number of users as one line that opens the calculation method', async () => {
    renderPage(undefined, () => ({ ...application, users_mode: 'manual', users_override: 1250 }));
    const line = await screen.findByRole('button', { name: /usersCount/ });
    expect(line.textContent).toContain('count=1250');
    expect(screen.queryByText('workspace.application.ownership.manualUsers')).toBeNull();
    fireEvent.click(line);
    expect(screen.getByText('workspace.application.ownership.calculationMethod')).toBeTruthy();
    expect(screen.getByText('workspace.application.ownership.manualUsers')).toBeTruthy();
  });

  it('leaves the companies and departments read only for a reader', async () => {
    auth.rank = 1;
    renderPage();
    const field = await screen.findByRole('combobox', { name: 'workspace.application.ownership.companies' });
    expect(field).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('combobox', { name: 'workspace.application.ownership.departments' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('says why the users are 0 when the audience is departments without a headcount', async () => {
    renderPage(undefined, () => ({ ...application, departments: [{ department_id: 'd-1' }], derived_total_users: 0 }));
    expect(await screen.findByText('workspace.application.ownership.usersNoDepartmentHeadcount')).toBeTruthy();
  });

  it('keeps ETL checked and names the interfaces when a middleware is still in use', async () => {
    mocked.patch.mockRejectedValueOnce({ response: { status: 400, data: {
      code: 'APPLICATION_ETL_IN_USE', params: { records: 'INT-1 · Analyses' },
    } } });
    renderPage('/it/applications/app-1/operations', () => ({ ...application, etl_enabled: true }));
    const checkbox = await screen.findByRole('checkbox', { name: /dataIntegrationEtl/ }) as HTMLInputElement;
    fireEvent.click(checkbox);
    await screen.findByText('errors:APPLICATION_ETL_IN_USE(records=INT-1 · Analyses)');
    expect(mocked.patch).toHaveBeenCalledWith('/applications/app-1', { etl_enabled: false });
    expect(checkbox.checked).toBe(true);
  });

  it('shows a refused category without an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    const nodeProcess = (globalThis as unknown as { process: {
      on(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
      off(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
    } }).process;
    nodeProcess.on('unhandledRejection', onUnhandled);
    try {
      mocked.patch.mockRejectedValueOnce({ response: { status: 400, data: { code: 'catalog_value_retired', message: 'retired', params: { value: 'ERP suite', allowed: 'Business' } } } });
      renderPage();
      fireEvent.mouseDown((await screen.findByText('Business')).closest('[role="combobox"]') as HTMLElement);
      fireEvent.click(await screen.findByRole('option', { name: 'ERP suite' }));
      await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/applications/app-1', { category: 'erp' }));
      expect((await screen.findAllByText('errors:catalog_value_no_longer_offered(value=ERP suite,allowed=Business)')).length).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      nodeProcess.off('unhandledRejection', onUnhandled);
    }
  });

  it('shows a refused lifecycle without an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    const nodeProcess = (globalThis as unknown as { process: {
      on(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
      off(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
    } }).process;
    nodeProcess.on('unhandledRejection', onUnhandled);
    try {
      mocked.patch.mockRejectedValueOnce({ response: { status: 400, data: { code: 'catalog_value_retired', message: 'retired', params: { value: 'Retired', allowed: 'Active' } } } });
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Active' }));
      fireEvent.click(await screen.findByText('Retired'));
      await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/applications/app-1', { lifecycle: 'retired' }));
      expect((await screen.findAllByText('errors:catalog_value_no_longer_offered(value=Retired,allowed=Active)')).length).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      nodeProcess.off('unhandledRejection', onUnhandled);
    }
  });

  it('keeps an empty title open with the message', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('Atlas'));
    const input = screen.getByDisplayValue('Atlas');
    fireEvent.change(input, { target: { value: '  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toBe('messages.nameRequired');
    expect(input.isConnected && input.getAttribute('aria-invalid')).toBe('true');
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  /** Holds the write, so the test sees the state while it is on its way and chooses its end. */
  function holdPatch() {
    let settleLand: (value: unknown) => void = () => undefined;
    let settleRefuse: (reason: unknown) => void = () => undefined;
    mocked.patch.mockImplementation(() => new Promise((resolve, fail) => {
      settleLand = () => resolve({ data: { ...application, category: 'erp' } });
      settleRefuse = fail;
    }));
    return {
      land: (value: unknown) => settleLand(value),
      refuse: (reason: unknown) => settleRefuse(reason),
    };
  }

  /** Chooses a category the application does not hold: one field, one write. */
  async function pickCategory() {
    fireEvent.mouseDown((await screen.findByText('Business')).closest('[role="combobox"]') as HTMLElement);
    fireEvent.click(await screen.findByRole('option', { name: 'ERP suite' }));
  }

  it('says Saving, then Saved, in the top bar when a category saves', async () => {
    const write = holdPatch();
    renderPage();
    await pickCategory();
    expect(await screen.findByText('common:status.saving')).toBeInTheDocument();
    await act(async () => write.land(undefined));
    expect(await screen.findByText('common:status.saved')).toBeInTheDocument();
    expect(screen.queryByText('common:status.saving')).toBeNull();
  });

  it('does not say Saved when the category is refused', async () => {
    const write = holdPatch();
    renderPage();
    await pickCategory();
    expect(await screen.findByText('common:status.saving')).toBeInTheDocument();
    await act(async () => write.refuse({ response: { status: 400, data: { code: 'catalog_value_retired', message: 'retired', params: { value: 'ERP suite', allowed: 'Business' } } } }));
    expect((await screen.findAllByText('errors:catalog_value_no_longer_offered(value=ERP suite,allowed=Business)')).length).toBeGreaterThan(0);
    expect(screen.queryByText('common:status.saved')).toBeNull();
    expect(screen.queryByText('common:status.saving')).toBeNull();
  });
});
