import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import TechnologyWorkspacePage from './TechnologyWorkspacePage';

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const patch = vi.hoisted(() => vi.fn());
const del = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ level: 'admin' }));
const owners = vi.hoisted(() => ({ onChange: {} as Record<string, (ids: string[]) => Promise<void>> }));
const recent = vi.hoisted(() => ({ addToRecent: vi.fn() }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => recent }));

const stableT = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
const RANK: Record<string, number> = { reader: 1, member: 2, admin: 3 };
const features = vi.hoisted(() => ({ vulnerabilityFeed: false, cveNames: false }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (_resource: string, level: string) => RANK[auth.level] >= RANK[level] }),
}));
vi.mock('../../api', () => ({ default: { get, post, patch, delete: del } }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    settings: null,
    byField: { technologyFamily: [{ code: 'database', label: 'Database' }], lifecycleStatus: [{ code: 'active', label: 'Active' }] },
    labelFor: (_field: string, code: string) => code ?? '',
  }),
}));
// The shell's layout is covered by its own tests: here it lays its slots out plainly.
vi.mock('../portfolio/workspace/PortfolioDetailWorkspaceShell', async () => {
  const { SaveStatus } = await import('../../components/design');
  return {
  default: (props: any) => (
    <div>
      <div data-testid="reference">{props.itemReference}</div>
      {props.nav && (
        <div data-testid="nav">
          <button disabled={!props.nav.hasPrev} onClick={props.nav.onPrev}>{props.nav.previousLabel}</button>
          <span>{`${props.nav.currentIndex} / ${props.nav.totalCount}`}</span>
          <button disabled={!props.nav.hasNext} onClick={props.nav.onNext}>{props.nav.nextLabel}</button>
        </div>
      )}
      <h1>{props.title}</h1>
      <div role="tablist">
        {props.tabs.map((tab: any) => <button key={tab.key} role="tab" disabled={tab.disabled} data-badge={tab.badge ?? ''} onClick={() => props.onTabChange(tab.key)}>{tab.label}</button>)}
      </div>
      <div>{props.metadata}</div>
      <div>{props.actions}</div>
      <div data-testid="workspace-notices">{props.notices}</div>
      {/* The save state of the top bar, drawn as the real bar draws it. */}
      <div data-testid="workspace-topbar-status"><SaveStatus status={props.saveStatus} /></div>
      <aside>{props.properties}</aside>
      <main>{props.children}</main>
    </div>
  ),
  };
});
vi.mock('../../components/history/RecordHistoryTab', () => ({
  default: (props: { table: string; recordId: string }) => <div data-testid="record-history">{`${props.table}:${props.recordId}`}</div>,
}));
vi.mock('../../components/fields/TeamMemberMultiSelect', () => ({
  default: (props: any) => {
    owners.onChange[props.label] = props.onChange;
    return <div data-testid={`owners-${props.label}`}>{props.value.map((item: any) => item.user_display_name).join(', ')}</div>;
  },
}));

const DETAIL = {
  id: 'tech-1',
  reference: 'TEC-3',
  name: 'Microsoft SQL Server',
  editor: 'Microsoft',
  family: 'database',
  hosting_type: 'on_prem',
  lifecycle: 'active',
  description: 'Main database engine',
  notes: null,
  cpe_products: ['a:microsoft:sql_server'],
  replaced_by_id: null,
  replaced_by: null,
  versions: [
    { id: 'v2', label: '2022', cpe_version: null, build_prefixes: [], standard_support_end: '2099-01-11', extended_support_end: null, notes: null, servers: 0, applications: 0 },
    { id: 'v3', label: '2019', cpe_version: null, build_prefixes: [], standard_support_end: '2020-01-01', extended_support_end: '2099-01-01', notes: null, servers: 0, applications: 0 },
    { id: 'v1', label: '2012', cpe_version: null, build_prefixes: [], standard_support_end: '2017-07-11', extended_support_end: '2022-07-12', notes: null, servers: 2, applications: 0 },
  ],
  owners: [
    { user_id: 'u-1', owner_type: 'it', full_name: 'Ada Lovelace' },
    { user_id: 'u-9', owner_type: 'business', full_name: 'Grace Hopper' },
  ],
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(entry = '/it/technologies/TEC-3/overview') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/it/technologies/:id/:tab" element={<TechnologyWorkspacePage />} />
              <Route path="/it/technologies/TEC-9/:tab" element={<LocationProbe />} />
              <Route path="/it/technologies" element={<div>list page</div>} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** The page on its own routes, with the address shown beside it. */
function renderAddressed(entries: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
            <LocationProbe />
            <Routes>
              <Route path="/it/technologies/:id" element={<TechnologyWorkspacePage />} />
              <Route path="/it/technologies/:id/:tab" element={<TechnologyWorkspacePage />} />
              <Route path="/it/technologies" element={<div>list page</div>} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** The CPE identifiers sit in the identifiers group, folded when the technology has one. */
async function openIdentifiers() {
  fireEvent.click(await screen.findByRole('button', { name: /workspace\.technology\.identifiers\.title/ }));
}

describe('TechnologyWorkspacePage', () => {
  beforeEach(() => {
    auth.level = 'admin';
    get.mockReset();
    post.mockReset();
    patch.mockReset();
    del.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/TEC-3') return { data: DETAIL };
      if (url === '/technologies/tech-1/relations') {
        return { data: { year: 2026, budget_column: { key: 'budget', label: 'Budget' }, budget_lines: null, contracts: [{ id: 'ct-1' }], projects: [], incidents: null, documents: [{ id: 'd-1' }], links: [{ id: 'l-1' }] } };
      }
      return { data: { items: [], has_more: false } };
    });
    patch.mockImplementation(async (_url: string, body: any) => ({ data: { ...DETAIL, ...body } }));
  });

  it.each([
    [404, 'workspace.technology.notFound'],
    [500, 'common:messages.loadFailed'],
  ])('leads back to the list it came from when the technology does not open (%i)', async (status, message) => {
    get.mockRejectedValue({ response: { status, data: {} } });
    renderPage('/it/technologies/TEC-404/overview?sort=name%3AASC');
    expect(await screen.findByText(message)).toBeVisible();
    fireEvent.click(screen.getByRole('link'));
    expect(await screen.findByText('list page')).toBeVisible();
  });

  it('goes to the record the technology became, in place of its old address', async () => {
    get.mockRejectedValue({ response: { status: 404, data: { code: 'SOFTWARE_TYPE_CHANGED', moved_to: { kind: 'application', reference: 'APP-7' } } } });
    renderAddressed(['/it/technologies/TEC-4/servers']);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/it/applications/APP-7'));
    expect(screen.queryByText('workspace.technology.notFound')).toBeNull();
  });

  it('shows the position in the list and opens the next technology on the same tab, with the list sort and filters', async () => {
    const base = get.getMockImplementation()!;
    get.mockImplementation(async (url: string, config?: any) => {
      if (url === '/technologies/ids') return { data: { ids: ['tech-0', 'tech-1', 'tech-9'], refs: ['TEC-1', 'TEC-3', 'TEC-9'], total: 3 } };
      return base(url, config);
    });
    const filters = JSON.stringify({ family: { filterType: 'set', values: ['database'] } });
    renderPage(`/it/technologies/TEC-3/servers?sort=editor%3ADESC&filters=${encodeURIComponent(filters)}`);

    const nav = await screen.findByTestId('nav');
    expect(within(nav).getByText('2 / 3')).toBeInTheDocument();
    const idsCall = get.mock.calls.find(([url]) => url === '/technologies/ids')!;
    expect(idsCall[1].params).toMatchObject({ sort: 'editor:DESC', filters });
    expect(within(nav).getByRole('button', { name: 'workspace.technology.previous' })).toBeEnabled();

    fireEvent.click(within(nav).getByRole('button', { name: 'workspace.technology.next' }));
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/it/technologies/TEC-9/servers?sort=editor%3ADESC&filters=${encodeURIComponent(filters)}`,
    );
  });

  it('moves an address by uuid to the reference, tab and list context kept, and keeps it on a tab change', async () => {
    const base = get.getMockImplementation()!;
    get.mockImplementation(async (url: string, config?: any) => (url === '/technologies/tech-1' ? { data: DETAIL } : base(url, config)));
    renderAddressed(['/it/technologies', '/it/technologies/tech-1/servers?sort=name%3AASC']);

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/it/technologies/TEC-3/servers?sort=name%3AASC'));
    expect(await screen.findByRole('heading', { name: 'Microsoft SQL Server' })).toBeInTheDocument();
    expect(get.mock.calls.filter(([url]) => url === '/technologies/tech-1')).toHaveLength(1);

    fireEvent.click(screen.getByRole('tab', { name: 'workspace.technology.tabs.applications' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/it/technologies/TEC-3/applications?sort=name%3AASC'));
    expect(screen.getByRole('heading', { name: 'Microsoft SQL Server' })).toBeInTheDocument();
  });

  it('moves an address by uuid without a tab and a lower-case reference to the reference', async () => {
    const base = get.getMockImplementation()!;
    get.mockImplementation(async (url: string, config?: any) => (
      url === '/technologies/tech-1' || url === '/technologies/tec-3' ? { data: DETAIL } : base(url, config)
    ));
    renderAddressed(['/it/technologies/tech-1']);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/it\/technologies\/TEC-3\/overview$/));

    renderAddressed(['/it/technologies/tec-3/overview']);
    await waitFor(() => expect(screen.getAllByTestId('location')[1]).toHaveTextContent('/it/technologies/TEC-3/overview'));
  });

  it('keeps the open technology in the recent records by its id, with its reference', async () => {
    recent.addToRecent.mockClear();
    renderAddressed(['/it/technologies/TEC-3/overview']);
    await waitFor(() => expect(recent.addToRecent).toHaveBeenCalledWith('technology', 'tech-1', 'Microsoft SQL Server', 'TEC-3'));
  });

  it('stays on the next technology while it loads, never back on the one it leaves', async () => {
    const base = get.getMockImplementation()!;
    let release: () => void = () => undefined;
    const next = { ...DETAIL, id: 'tech-9', reference: 'TEC-9', name: 'PostgreSQL' };
    get.mockImplementation(async (url: string, config?: any) => {
      if (url === '/technologies/ids') return { data: { ids: ['tech-1', 'tech-9'], refs: ['TEC-3', 'TEC-9'], total: 2 } };
      if (url === '/technologies/TEC-9') return new Promise((resolve) => { release = () => resolve({ data: next }); });
      return base(url, config);
    });
    renderAddressed(['/it/technologies/TEC-3/overview']);

    const nav = await screen.findByTestId('nav');
    await waitFor(() => expect(within(nav).getByRole('button', { name: 'workspace.technology.next' })).toBeEnabled());
    fireEvent.click(within(nav).getByRole('button', { name: 'workspace.technology.next' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/it/technologies/TEC-9/overview'));
    // The previous technology stays on screen while the next one loads: the address keeps the next one.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('location')).toHaveTextContent('/it/technologies/TEC-9/overview');
    release();
    expect(await screen.findByRole('heading', { name: 'PostgreSQL' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/it/technologies/TEC-9/overview');
  });

  it('shows the reference, the name and the tabs, without Vulnerabilities while the feed is off', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Microsoft SQL Server' })).toBeTruthy();
    expect(screen.getByTestId('reference').textContent).toBe('TEC-3');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => [tab.textContent, (tab as HTMLButtonElement).disabled])).toEqual([
      ['workspace.technology.tabs.overview', false],
      ['workspace.technology.tabs.servers', false],
      ['workspace.technology.tabs.applications', false],
      ['workspace.technology.tabs.operations', false],
      ['workspace.technology.tabs.compliance', false],
      ['workspace.technology.tabs.relations', false],
      ['workspace.technology.tabs.history', false],
    ]);
    // The Relations badge counts the rows of the sections the caller sees.
    await waitFor(() => expect(tabs[5].getAttribute('data-badge')).toBe('3'));
    expect(screen.getByTestId('owners-workspace.technology.fields.itOwners').textContent).toBe('Ada Lovelace');
    expect(screen.queryByTestId('owners-workspace.technology.fields.businessOwners')).toBeNull();
    expect(screen.queryByText(/Grace Hopper/)).toBeNull();
  });

  it('gathers its vulnerabilities and what they are searched on in one tab, which counts those to review', async () => {
    features.vulnerabilityFeed = true;
    try {
      get.mockImplementation(async (url: string) => {
        if (url === '/technologies/TEC-3') return { data: DETAIL };
        if (url === '/technologies/tech-1/vulnerabilities/summary') return { data: { technology: { id: 'tech-1', reference: 'TEC-3' }, search: 'no_identifier', to_review: 4, excluded: 0, cves: 4, versions: [] } };
        if (url === '/technologies/tech-1/catalog-suggestion') return { data: { suggestion: null } };
        return { data: { items: [], has_more: false } };
      });
      renderPage('/it/technologies/TEC-3/vulnerabilities');
      const tab = await screen.findByRole('tab', { name: 'workspace.technology.tabs.vulnerabilities' });
      await waitFor(() => expect(tab.getAttribute('data-badge')).toBe('4'));
      const identifiers = screen.getByRole('button', { name: /workspace\.technology\.identifiers\.title/ });
      expect(identifiers).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(await screen.findByRole('link', { name: 'pages.vulnerabilities.section.addIdentifier' }));
      expect(identifiers).toHaveAttribute('aria-expanded', 'true');
      // One read for the badge and the section.
      expect(get.mock.calls.filter(([url]) => url === '/technologies/tech-1/vulnerabilities/summary')).toHaveLength(1);
    } finally {
      features.vulnerabilityFeed = false;
    }
  });

  it('says on the Vulnerabilities tab of a distribution where its publisher lists them by package', async () => {
    features.vulnerabilityFeed = true;
    try {
      get.mockImplementation(async (url: string) => {
        if (url === '/technologies/TEC-3') return { data: { ...DETAIL, catalog_security_tracker: 'https://alas.aws.amazon.com' } };
        if (url === '/technologies/tech-1/catalog-suggestion') return { data: { suggestion: null } };
        return { data: { items: [], has_more: false } };
      });
      renderPage('/it/technologies/TEC-3/vulnerabilities');
      expect(await screen.findByTestId('security-tracker-note')).toBeInTheDocument();
    } finally {
      features.vulnerabilityFeed = false;
    }
  });

  it('renders the technology history on the History tab', async () => {
    renderPage('/it/technologies/TEC-3/history');
    expect(await screen.findByTestId('record-history')).toHaveTextContent('technologies:tech-1');
    expect(screen.getByRole('tab', { name: 'workspace.technology.tabs.history' })).toBeInTheDocument();
  });

  it('counts the distinct servers in service it is installed on and the distinct applications in the tab badges', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/TEC-3') return { data: DETAIL };
      if (url === '/technologies/tech-1/assets') {
        return { data: { items: [
          { kind: 'installed', link_id: 'l-1', asset_id: 'a1', asset_status: 'active' },
          { kind: 'installed', link_id: 'l-2', asset_id: 'a1', asset_status: 'active' },
          { kind: 'installed', link_id: 'l-3', asset_id: 'a2', asset_status: 'retired' },
          { kind: 'carried', link_id: null, asset_id: 'a3', asset_status: 'active' },
          { kind: 'carried', link_id: null, asset_id: 'a1', asset_status: 'active' },
        ] } };
      }
      if (url === '/technologies/tech-1/applications') {
        return { data: { items: [{ kind: 'hosted', application_id: 'erp' }, { kind: 'declared', application_id: 'erp' }, { kind: 'declared', application_id: 'crm' }] } };
      }
      return { data: { items: [], has_more: false } };
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Microsoft SQL Server' });
    // a1 once; neither the retired a2 nor the carried a3.
    await waitFor(() => expect(screen.getByRole('tab', { name: 'workspace.technology.tabs.servers' }).getAttribute('data-badge')).toBe('1'));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'workspace.technology.tabs.applications' }).getAttribute('data-badge')).toBe('2'));
    // One read per tab.
    expect(get.mock.calls.filter(([url]) => url === '/technologies/tech-1/assets')).toHaveLength(1);
  });

  it('shows no applications badge when the applications cannot be read', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/TEC-3') return { data: DETAIL };
      if (url === '/technologies/tech-1/applications') return { data: { technology: {}, items: null } };
      return { data: { items: [], has_more: false } };
    });
    renderPage();
    await waitFor(() => expect(get).toHaveBeenCalledWith('/technologies/tech-1/applications'));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'workspace.technology.tabs.servers' }).getAttribute('data-badge')).toBe('0'));
    expect(screen.getByRole('tab', { name: 'workspace.technology.tabs.applications' }).getAttribute('data-badge')).toBe('');
  });

  it('lists the versions in the order of the API with their shared support state', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'workspace.technology.versions.title' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.querySelector('td')?.textContent)).toEqual(['2022', '2019', '2012']);
    expect(Array.from(table.querySelectorAll('[data-status]')).map((el) => el.getAttribute('data-status'))).toEqual(['supported', 'extended', 'ended']);
    expect(within(table).getByText('workspace.technology.versions.status.ended')).toBeTruthy();
  });

  it('saves the description when the field loses focus', async () => {
    renderPage();
    const field = await screen.findByLabelText('workspace.technology.fields.description');
    fireEvent.change(field, { target: { value: 'Engine of the finance applications' } });
    fireEvent.blur(field);
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/technologies/tech-1', { description: 'Engine of the finance applications' }));
  });

  /** Holds the write, so the test sees the state while it is on its way and chooses its end. */
  function holdPatch() {
    let settleLand: (value: unknown) => void = () => {};
    patch.mockImplementation(() => new Promise((resolve) => {
      settleLand = () => resolve({ data: DETAIL });
    }));
    return { land: (value: unknown) => settleLand(value) };
  }

  const topBar = () => screen.getByTestId('workspace-topbar-status').textContent;
  const waitsForTopBar = (word: string) => waitFor(() => expect(topBar()).toBe(word));

  function typeDescription(value: string) {
    return screen.findByLabelText('workspace.technology.fields.description').then((field) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
    });
  }

  it('says Saving, then Saved, in the top bar when the description saves', async () => {
    const write = holdPatch();
    renderPage();
    await typeDescription('Engine of the finance applications');
    await waitsForTopBar('common:status.saving');
    await act(async () => write.land({ data: DETAIL }));
    await waitsForTopBar('common:status.saved');
    expect(screen.queryByText('common:status.saving')).toBeNull();
  });

  it('adds a CPE identifier in the part:vendor:product form only', async () => {
    renderPage();
    await openIdentifiers();
    const field = await screen.findByLabelText('workspace.technology.cpe.add');
    fireEvent.change(field, { target: { value: 'sql server' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByText('workspace.technology.cpe.invalid')).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'A:Microsoft:SQL_Server_Express' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/technologies/tech-1', {
      cpe_products: ['a:microsoft:sql_server', 'a:microsoft:sql_server_express'],
    }));
  });

  it('adds, edits and deletes versions in the table', async () => {
    post.mockResolvedValue({ data: {} });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'workspace.technology.versions.add' }));
    fireEvent.change(screen.getByLabelText('workspace.technology.versions.label'), { target: { value: '2025' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/technologies/tech-1/versions', { label: '2025', standard_support_end: null, extended_support_end: null }));

    fireEvent.click(screen.getAllByRole('button', { name: 'workspace.technology.versions.edit' })[2]);
    patch.mockResolvedValueOnce({ data: {} });
    fireEvent.change(screen.getByLabelText('workspace.technology.versions.label'), { target: { value: '2012 SP4' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/technologies/tech-1/versions/v1', {
      label: '2012 SP4', standard_support_end: '2017-07-11', extended_support_end: '2022-07-12',
    }));

    // Every version asks first. Cancel leaves it; a used version names a different confirm action.
    del.mockResolvedValue({ data: {} });
    const removeButtons = screen.getAllByRole('button', { name: 'workspace.technology.versions.remove' });
    fireEvent.click(removeButtons[0]);
    const unusedDialog = await screen.findByRole('dialog');
    expect(within(unusedDialog).getByText('workspace.technology.versions.deleteUnused')).toBeTruthy();
    fireEvent.click(within(unusedDialog).getByRole('button', { name: 'buttons.cancel' }));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(removeButtons[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/technologies/tech-1/versions/v2'));
    fireEvent.click(removeButtons[2]);
    const usedDialog = await screen.findByRole('dialog');
    expect(within(usedDialog).getByText('workspace.technology.versions.deleteUsed')).toBeTruthy();
    fireEvent.click(within(usedDialog).getByRole('button', { name: 'workspace.technology.deleteAnyway' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/technologies/tech-1/versions/v1'));
  });

  it('replaces the IT owners', async () => {
    post.mockResolvedValueOnce({ data: [{ user_id: 'u-2', owner_type: 'it', full_name: 'Alan Turing' }] });
    renderPage();
    await screen.findByRole('heading', { name: 'Microsoft SQL Server' });
    await owners.onChange['workspace.technology.fields.itOwners'](['u-2']);
    // The business owners the API holds are kept: the screen writes the IT owners only.
    expect(post).toHaveBeenCalledWith('/technologies/tech-1/owners/bulk-replace', {
      owners: [{ user_id: 'u-9', owner_type: 'business' }, { user_id: 'u-2', owner_type: 'it' }],
    });
    await waitFor(() => expect(screen.getByTestId('owners-workspace.technology.fields.itOwners').textContent).toBe('Alan Turing'));
  });

  it('deletes after a confirmation that counts the usages', async () => {
    post.mockResolvedValueOnce({ data: { refused: [], removes: [{ type: 'assets', total: 2 }] } });
    del.mockResolvedValueOnce({ data: {} });
    renderPage();
    const actions = await screen.findAllByRole('button', { name: 'common:buttons.delete' });
    fireEvent.click(actions[0]);
    expect(await screen.findByText('workspace.technology.deleteMessageWithUsages')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'workspace.technology.deleteAnyway' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/technologies/tech-1'));
    expect(post).toHaveBeenCalledWith('/technologies/delete-check', { ids: ['tech-1'] });
    expect(await screen.findByText('list page')).toBeTruthy();
  });

  it('does not offer the delete when its check fails', async () => {
    post.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    renderPage();
    const actions = await screen.findAllByRole('button', { name: 'common:buttons.delete' });
    fireEvent.click(actions[0]);
    expect(await screen.findByText('workspace.technology.messages.deleteCheckFailed')).toBeTruthy();
    expect(screen.queryByText('workspace.technology.deleteMessage')).toBeNull();
    expect(del).not.toHaveBeenCalled();
  });

  it('says when the owners could not be saved', async () => {
    post.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    renderPage();
    await screen.findByRole('heading', { name: 'Microsoft SQL Server' });
    await owners.onChange['workspace.technology.fields.itOwners'](['u-2']);
    expect(await screen.findByText('workspace.technology.messages.saveFailed')).toBeTruthy();
  });

  it('refuses a CPE identifier the server would refuse', async () => {
    renderPage();
    await openIdentifiers();
    const field = await screen.findByLabelText('workspace.technology.cpe.add');
    fireEvent.change(field, { target: { value: 'a:vendor:prod+' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByText('workspace.technology.cpe.invalid')).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
  });

  it('accepts the punctuation the NVD escapes in its names', async () => {
    renderPage();
    await openIdentifiers();
    const field = await screen.findByLabelText('workspace.technology.cpe.add');
    fireEvent.change(field, { target: { value: 'a:veeam:veeam_backup_\\&_replication' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/technologies/tech-1', {
      cpe_products: ['a:microsoft:sql_server', 'a:veeam:veeam_backup_\\&_replication'],
    }));
  });

  it('shows no writing control to a reader', async () => {
    auth.level = 'reader';
    renderPage();
    await screen.findByRole('heading', { name: 'Microsoft SQL Server' });
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'workspace.technology.versions.add' })).toBeNull();
    await openIdentifiers();
    expect(screen.queryByLabelText('workspace.technology.cpe.add')).toBeNull();
    expect(screen.queryAllByRole('button', { name: 'workspace.technology.versions.edit' })).toEqual([]);
    expect((screen.getByLabelText('workspace.technology.fields.description') as HTMLTextAreaElement).disabled).toBe(true);
  });
});
