import '../../i18n';
import { Children, type ReactElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';
import { formatShortDate } from '../../lib/dateFormat';
import VulnerabilitiesPage, { estateFromSearch, FeedAge, filterModelFromSearch, publishedFromSearch, publishedRange, type VulnerabilityRow } from './VulnerabilitiesPage';
import { MatchCell, formatEpssCell, formatEpssPercent, formatEpssPercentInput, parseEpssPercent, type VulnerabilityDetail } from './vulnerabilities/vulnerabilityTypes';

vi.mock('../../api', () => ({ default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
const auth = vi.hoisted(() => ({ level: 'member' as 'reader' | 'member' | 'none', denied: [] as string[] }));
const RANK: Record<string, number> = { none: 0, reader: 1, member: 2, admin: 3 };
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => !auth.denied.includes(resource) && RANK[auth.level] >= RANK[level] }),
}));
const features = vi.hoisted(() => ({ vulnerabilityFeed: true }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
vi.mock('../ForbiddenPage', () => ({ default: () => <div>Forbidden</div> }));
// The grid: its props, and the selection column drawn for the rows of `grid.rows` (header box and
// row boxes), inside the page as AG Grid draws them.
// `grid.toolbar`: the toolbar's extras drawn above it too, as the grid does.
const grid = vi.hoisted(() => ({ props: null as null | Record<string, any>, rows: [] as any[], toolbar: false }));
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: Record<string, any>) => {
    grid.props = props;
    const toolbar = grid.toolbar ? <div data-testid="toolbar">{props.toolbarExtras}</div> : null;
    const select = (props.columns as any[]).find((col) => col.colId === 'select');
    if (!select) return toolbar;
    const Header = select.headerComponent;
    const Cell = select.cellRenderer;
    return <>{toolbar}<div data-testid="grid"><Header />{grid.rows.map((row) => <Cell key={row.id} data={row} />)}</div></>;
  },
}));

const getMock = vi.mocked(api.get);
const patchMock = vi.mocked(api.patch);
const postMock = vi.mocked(api.post);
const CVE = 'CVE-2026-1001';

const VERSION_980 = {
  id: 'row-1', technology_version_id: 'v-980', version_label: '9.0.80', potential: false, match_basis: 'version_in_range',
  matching: true, state: 'to_review' as const, note: null, state_changed_at: null, state_changed_by_name: null,
};
const VERSION_UNKNOWN = { ...VERSION_980, id: 'row-2', technology_version_id: null, version_label: null, potential: true, match_basis: 'version_unknown' };
/** Two grid rows of one CVE: Tomcat 9.0.80, and Tomcat without a recorded version. */
const ROW: VulnerabilityRow = {
  id: 'row-1',
  cve_id: CVE,
  summary: 'Remote code execution in the connector',
  cvss_score: 9.8,
  severity: 'critical',
  cvss_version: '3.1',
  published_at: '2026-09-30T00:00:00.000Z',
  technology: { id: 'tech-1', reference: 'TEC-1', name: 'Tomcat' },
  editor: 'Apache',
  version: '9.0.80',
  technology_version_id: 'v-980',
  potential: false,
  state: 'to_review',
  note: null,
  servers: 1,
  applications: null,
};
const ROW_NONE: VulnerabilityRow = { ...ROW, id: 'row-2', version: null, technology_version_id: null, potential: true };
const DETAIL: VulnerabilityDetail = {
  cve_id: CVE,
  summary: ROW.summary,
  cvss_score: 9.8,
  severity: 'critical',
  cvss_version: '3.1',
  published_at: ROW.published_at,
  technologies: [{ technology_id: 'tech-1', reference: 'TEC-1', name: 'Tomcat', editor: 'Apache', versions: [VERSION_980, VERSION_UNKNOWN] }],
  servers: 2,
  applications: null,
  cvss_vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
  reference_urls: ['https://example.com/advisory'],
  servers_list: [
    { asset_id: 'a-1', name: 'SRV-WEB-01', reference: null, technology_id: 'tech-1', technology_name: 'Tomcat', version_label: '9.0.80', via_asset_name: null },
    { asset_id: 'a-2', name: 'VM-APP-02', reference: null, technology_id: 'tech-1', technology_name: 'Tomcat', version_label: null, via_asset_name: 'ESX-01' },
  ],
  applications_list: null,
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(path = '/it/vulnerabilities?view=list', withLocation = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <VulnerabilitiesPage />
          {withLocation ? <LocationProbe /> : null}
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const column = (key: string) => (grid.props!.columns as any[]).find((col) => (col.field ?? col.colId) === key);
const FILTERS = JSON.stringify({ state: { filterType: 'set', values: ['to_review'] } });
const OTHER_FILTERS = JSON.stringify({ state: { filterType: 'set', values: ['handled'] } });
const listed = (total: number, filters = FILTERS, sort = 'severity:DESC') => act(() => grid.props!.onListRequestChange({ params: { page: 1, limit: 50, sort, filters }, total }));
const NOTHING_UNVERIFIED = Object.fromEntries(['software', 'search_failed', 'applications_to_identify', 'servers_without_system', 'windows_servers', 'linux_servers', 'containers', 'devices'].map((key) => [key, { total: 0, items: [] }]));
const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const ROW_BOX = 'Select CVE-2026-1001, Tomcat 9.0.80';
const ROW_NONE_BOX = 'Select CVE-2026-1001, Tomcat Not recorded';
const ALL_BOX = 'Select every row of the filter';

describe('VulnerabilitiesPage', () => {
  beforeEach(() => {
    grid.props = null;
    grid.rows = [ROW, ROW_NONE];
    grid.toolbar = false;
    getMock.mockReset();
    patchMock.mockReset();
    postMock.mockReset();
    auth.level = 'member';
    auth.denied = [];
    features.vulnerabilityFeed = true;
    getMock.mockImplementation(async (url: string) => {
      if (url === `/vulnerabilities/${CVE}`) return { data: DETAIL } as any;
      if (url === '/technologies') return { data: { items: [{ id: 'tech-1', reference: 'TEC-1', name: 'Tomcat' }] } } as any;
      if (url === '/utilities') return { data: { items: [{ id: 'tech-2', reference: 'UTI-2', name: '7-Zip' }] } } as any;
      if (url === '/vulnerabilities/filter-values') return { data: { version: ['9.0.80', '10.1.5', null] } } as any;
      throw new Error(`unexpected ${url}`);
    });
  });

  it('shows nothing and reads nothing while the vulnerability feed is off', () => {
    features.vulnerabilityFeed = false;
    const { container } = renderPage();
    expect(container.textContent).toBe('');
    expect(grid.props).toBeNull();
    expect(getMock).not.toHaveBeenCalled();
  });

  it('refuses a user without the infrastructure read right', () => {
    auth.level = 'none';
    renderPage();
    expect(screen.getByText('Forbidden')).toBeTruthy();
  });

  it('formats the severity score in the language of the report', async () => {
    const language = i18n.language;
    await i18n.changeLanguage('fr');
    try {
      renderPage();
      expect(column('cvss_score').valueFormatter({ value: 9.8 })).toBe('9,8');
      expect(column('cvss_score').valueFormatter({ value: 0 })).toBe('0,0');
      expect(column('cvss_score').valueFormatter({ value: null })).toBe('');
      const Severity = column('severity').cellRenderer;
      render(<ThemeProvider theme={createAppTheme('light')}><Severity data={ROW} /></ThemeProvider>);
      expect(document.querySelector('[data-severity="critical"]')).toHaveTextContent('9,8');
    } finally {
      await i18n.changeLanguage(language);
    }
  });

  it('lists one row per technology, version and CVE, to review by default, with filters per column', async () => {
    renderPage();
    expect(grid.props!.endpoint).toBe('/vulnerabilities');
    expect(grid.props!.columnPreferencesKey).toBe('it-vulnerabilities');
    expect(grid.props!.defaultSort).toEqual({ field: 'exploited', direction: 'DESC' });
    // Reset filters goes back to this opening: rows to review, exploited first. The sort reset is
    // opt-in, so the other lists keep the sort the user chose.
    expect(grid.props!.defaultFilterModel).toEqual({ state: { filterType: 'set', values: ['to_review'] } });
    expect(grid.props!.resetSortOnReset).toBe(true);
    expect(grid.props!.getRowId(ROW_NONE)).toBe('row-2');
    expect(grid.props!.initialState.filter.filterModel).toEqual({ state: { filterType: 'set', values: ['to_review'] } });
    expect((grid.props!.columns as any[]).map((col) => col.field ?? col.colId)).toEqual([
      'select', 'cve_id', 'severity', 'exploited', 'cvss_score', 'epss', 'summary', 'technology', 'kind', 'version', 'verdict_fixed_version', 'match_sources', 'editor', 'asset', 'application', 'state', 'note', 'published_at', 'match_basis',
    ]);
    expect(column('published_at').filter).toBe('agDateColumnFilter');
    expect(column('published_at').sortable).not.toBe(false);
    // EPSS is shown as a percentage only. The exploited column stays hidden: the icon next to the severity carries that signal.
    const shown = (grid.props!.columns as any[]).filter((col) => !col.defaultHidden);
    expect(shown.map((col) => col.field ?? col.colId)).toEqual(['select', 'cve_id', 'severity', 'epss', 'technology', 'version', 'verdict_fixed_version', 'asset', 'application', 'state', 'published_at', 'match_basis']);
    // Beside the open menu on a 1440-pixel screen, the servers and the applications show without scrolling.
    const place = shown.findIndex((col) => col.colId === 'application');
    expect(shown.slice(0, place + 1).reduce((sum, col) => sum + (col.width ?? col.minWidth), 0)).toBeLessThanOrEqual(1180);
    expect(column('verdict_fixed_version')).toMatchObject({ headerName: 'Fixed in', sortable: false, filter: false });
    expect(column('exploited').defaultHidden).toBe(true);
    expect(column('cvss_score').defaultHidden).toBe(true);
    expect(column('select')).toMatchObject({ suppressColumnsToolPanel: true, filter: false, sortable: false, width: 44 });
    expect(grid.props!.enableRowSelection).toBeFalsy();
    // The source, the type and the summary are one choice away.
    for (const key of ['summary', 'kind', 'match_sources']) expect(column(key).defaultHidden, key).toBe(true);
    expect(column('application').flex).toBe(1);
    // The total in rows and in CVE, as the counters of the technologies list speak in CVE.
    expect(grid.props!.showRowCount).toBe(true);
    expect(grid.props!.rowCountText({ total: 31, cves: 12 })).toBe('Total: 31 rows (12 CVE)');
    expect(grid.props!.rowCountText({ total: 1, cves: 1 })).toBe('Total: 1 row (1 CVE)');
    expect(column('asset').valueGetter({ data: ROW })).toBe(1);
    expect(column('application').valueGetter({ data: ROW })).toBeNull();
    expect(await column('technology').filterParams.getValues({})).toEqual([{ value: 'TEC-1', label: 'TEC-1 Tomcat' }, { value: 'UTI-2', label: 'UTI-2 7-Zip' }]);
    expect(column('technology').valueFormatter({ data: ROW })).toBe('TEC-1 Tomcat');
    // The software of an application goes by its applications.
    const shared: VulnerabilityRow = {
      ...ROW,
      technology: { id: 'tech-9', kind: 'application', reference: null, name: 'Grafana Enterprise' },
      software_of: [{ id: 'a-4', reference: 'APP-4', name: 'Grafana' }, { id: 'a-9', reference: 'APP-9', name: 'Supervision' }],
    };
    expect(column('technology').valueFormatter({ data: shared })).toBe('APP-4 Grafana +1');
    expect(column('technology').tooltipValueGetter({ data: shared })).toBe('APP-4 Grafana, APP-9 Supervision');
    expect(column('kind').valueFormatter({ value: column('kind').valueGetter({ data: shared }) })).toBe('Application');
    expect((await column('kind').filterParams.getValues({})).map((v: any) => v.label)).toEqual(['Technology', 'Utility', 'Application']);
    expect((await column('state').filterParams.getValues({})).map((v: any) => v.label)).toEqual(['To review', 'Handled', 'Not affected']);
    expect((await column('severity').filterParams.getValues({})).map((v: any) => v.label)).toEqual(['Critical', 'High', 'Medium', 'Low', 'None', 'Not rated']);
    // Critical in orange.
    const Severity = column('severity').cellRenderer;
    render(<ThemeProvider theme={createAppTheme('light')}><Severity data={ROW} /></ThemeProvider>);
    const severity = document.querySelector('[data-severity="critical"]') as HTMLElement;
    expect(severity.textContent).toBe('Critical9.8');
    expect(getComputedStyle(severity).color).toBe('rgb(180, 83, 9)');
  });

  it('names the servers and the applications, the most critical first, and the version that fixes the CVE', () => {
    renderPage();
    const drawn = (key: string, data: Partial<VulnerabilityRow>) => {
      const Cell = column(key).cellRenderer;
      const view = render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('dark')}><Cell data={{ ...ROW, ...data }} /></ThemeProvider></QueryClientProvider>);
      const said = [view.container.textContent, view.container.querySelector('[aria-description]')?.getAttribute('aria-description') ?? null, !!view.container.querySelector('[aria-label="Open to the Internet"]')];
      view.unmount();
      return said;
    };
    const plain = { critical: false, external_facing: false };
    expect(drawn('asset', { servers: 1, server_names: ['SRV-1'] })).toEqual(['SRV-1', 'SRV-1', false]);
    expect(drawn('asset', { servers: 12, server_names: ['SRV-1', 'SRV-2'] })).toEqual(['SRV-1+ 11', 'SRV-1\nSRV-2\nand 10 more', false]);
    expect(drawn('asset', { servers: 0, server_names: [] })).toEqual(['–', null, false]);
    expect(drawn('application', { applications: 2, application_names: [{ name: 'Shop', critical: true, external_facing: true }, { name: 'Mine', ...plain }] })).toEqual(['ShopCritical+ 1', 'Shop\nMine', true]);
    expect(drawn('application', { applications: 1, application_names: [{ name: 'Mine', ...plain }] })).toEqual(['Mine', 'Mine', false]);
    // Without the right to read the applications, nothing at all.
    expect(drawn('application', { applications: null, application_names: null })).toEqual(['', null, false]);
    expect(drawn('verdict_fixed_version', { verdict_fixed_version: '9.0.121' })[0]).toBe('9.0.121');
    expect(drawn('verdict_fixed_version', { verdict_fixed_version: null, match_basis: 'version_not_comparable' })[0]).toBe('To confirm');
    // Concerned for sure: only the fix is not known.
    expect(drawn('verdict_fixed_version', { verdict_fixed_version: null, match_basis: 'version_in_range' })[0]).toBe('Not given');
  });

  it('leads to the packages a CVE is on, and says that nothing can be looked up for a software without identifier', async () => {
    renderPage('/it/vulnerabilities?q=CVE-2025-39682&state=all', true);
    const empty = (key = 'filteredEmptyState') => render(<MemoryRouter><ThemeProvider theme={createAppTheme('light')}>{grid.props![key]}</ThemeProvider></MemoryRouter>);
    act(() => grid.props!.onListRequestChange({ params: { page: 1, limit: 50, filters: JSON.stringify({ cve_id: { filterType: 'text', type: 'contains', filter: 'cve-2025-39682' } }), alerts: 'all' }, total: 0 }));
    act(() => grid.props!.onListAnswer({ total: 0, packages_cves: 1, cves_total: 1, packages_updates: 5 }));
    expect(screen.queryByTestId('vulnerabilities-aside')).toBeNull();
    const found = empty();
    expect(found.container).toHaveTextContent('CVE-2025-39682 affects 5 Linux packages.');
    fireEvent.click(within(found.container).getByRole('button', { name: 'See the 5 updates' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities/updates'));
    expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?q=CVE-2025-39682&state=all&view=updates');
    found.unmount();

    const ansible = { id: 't-9', kind: 'technology', name: 'Ansible', reference: 'TEC-9', applications: [] };
    const grafana = { id: 't-8', kind: 'application', name: 'Grafana', reference: null, applications: [{ id: 'a-4', reference: 'APP-4', name: 'Watch' }] };
    act(() => grid.props!.onListAnswer({ total: 0, without_identifier: [ansible, grafana] }));
    const nothing = empty();
    expect(nothing.container).toHaveTextContent('Kadratis cannot look up anything for these software products.');
    expect(within(nothing.container).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Link Ansible', '/it/technologies/TEC-9/vulnerabilities'], ['Link Watch', '/it/applications/APP-4/vulnerabilities'],
    ]);
  });

  it('gives its new columns to whoever never chose any, and keeps the others', () => {
    renderPage();
    const { migrate } = grid.props!.columnLayoutStamp;
    const hidden = ['exploited', 'cvss_score', 'editor', 'note'];
    const former = ['select', 'cve_id', 'severity', 'exploited', 'cvss_score', 'epss', 'summary', 'technology', 'version', 'source', 'editor', 'asset', 'application', 'state', 'note', 'published_at']
      .map((colId) => ({ colId, hide: hidden.includes(colId), width: 100 }));
    expect(migrate(former, null)).toEqual([]);
    expect(migrate(former.filter(({ colId }) => colId !== 'application' && colId !== 'select'), null)).toEqual([]);
    const shown = former.map((col) => (col.colId === 'editor' ? { ...col, hide: false } : col));
    const moved = [former[0], former[2], former[1], ...former.slice(3)];
    expect([migrate(shown, null), migrate(moved, null)]).toEqual([shown, moved]);
  });

  it('names what is installed by its exact number, and says where it is not recorded', async () => {
    const version = { ...VERSION_980, version_label: '2.4', numbers: { names: ['2.4.52-1ubuntu4.6'], total: 1, unknown: true } };
    const server = (asset_id: string, installed_version: string | null) => ({ asset_id, name: asset_id, reference: null, technology_id: 'tech-1', technology_name: 'Tomcat', version_label: '2.4', via_asset_name: null, installed_version });
    const show = async (versions: object[]) => {
      getMock.mockImplementation(async () => ({ data: { ...DETAIL, technologies: [{ ...DETAIL.technologies[0], versions }], servers_list: [server('SRV-1', '2.4.52-1ubuntu4.6'), server('SRV-2', null)] } }) as any);
      const page = renderPage();
      act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
      const panel = await screen.findByTestId('vulnerability-detail');
      const said = [screen.queryByTestId('vulnerability-installed')?.textContent ?? null, ...within(screen.getByTestId('vulnerability-servers')).getAllByRole('listitem').map((row) => row.textContent)];
      const text = panel.textContent;
      page.unmount();
      return { said, text };
    };
    expect((await show([version])).said).toEqual(['Installed: 2.4.52-1ubuntu4.6 · 2.4 (exact number unknown)', 'SRV-1 · Tomcat 2.4.52-1ubuntu4.6', 'SRV-2 · Tomcat 2.4 (exact number unknown)']);
    // One number alone takes the place of the version; nothing else to say of it.
    const alone = await show([{ ...version, numbers: { names: ['2.4.52-1ubuntu4.6'], total: 1, unknown: false } }]);
    expect(alone.said[0]).toBeNull();
    expect(alone.text).toContain('2.4.52-1ubuntu4.6');
    expect(alone.said[2]).toBe('SRV-2 · Tomcat 2.4');
  });

  it('says beside the state of a version how many servers it holds for', async () => {
    const server = (asset_id: string, version_label: string | null, via_asset_name: string | null = null) => ({ asset_id, name: asset_id, reference: null, technology_id: 'tech-1', technology_name: 'Tomcat', version_label, via_asset_name });
    getMock.mockImplementation(async () => ({ data: { ...DETAIL, servers_list: [server('a-1', '9.0.80'), server('a-2', '9.0.80'), server('a-2', '9.0.80'), server('a-3', '9.0.80', 'ESX-01'), server('a-4', null), { ...server('a-5', '9.0.80'), technology_id: 'tech-2' }, { ...server('a-6', '9.0.80'), is_cluster: true }] } }) as any);
    const scopes = () => screen.queryAllByTestId('vulnerability-state-scope').map((line) => line.textContent);
    const open = () => act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
    const page = renderPage();
    open();
    await screen.findByTestId('vulnerability-detail');
    expect(scopes()).toEqual(['Applies to the 2 servers on 9.0.80', 'Applies to the server without a version']);
    page.unmount();
    // Who cannot change it has nothing to be told.
    auth.level = 'reader';
    renderPage();
    open();
    await screen.findByTestId('vulnerability-detail');
    expect(scopes()).toEqual([]);
  });

  it('opens again on the filters the list wrote on the address, a cleared opening one included', () => {
    const cleared = renderPage(`/it/vulnerabilities?filters=${encodeURIComponent(JSON.stringify({ state: null }))}`);
    expect(grid.props!.initialState.filter.filterModel.state).toBeUndefined();
    cleared.unmount();
    const model = { state: { filterType: 'set', values: ['handled'] }, severity: { filterType: 'set', values: ['high'] } };
    const chosen = renderPage(`/it/vulnerabilities?technology=TEC-1&filters=${encodeURIComponent(JSON.stringify(model))}`);
    expect(grid.props!.initialState.filter.filterModel, 'the technology of the link was removed since').toEqual(model);
    chosen.unmount();
  });

  it('shows a version not recorded in quiet text, potentially concerned, and filters by version', async () => {
    renderPage();
    const Version = column('version').cellRenderer;
    const { container } = render(<ThemeProvider theme={createAppTheme('light')}><Version data={ROW} /><Version data={ROW_NONE} /></ThemeProvider>);
    expect(container.textContent).toBe('9.0.80Not recorded');
    // The exact numbers in place stand for the version, which stays where none is recorded.
    const cell = (numbers: object, version = '2.4') => {
      const { container: shown, unmount } = render(<ThemeProvider theme={createAppTheme('light')}><Version data={{ ...ROW, version, numbers }} /></ThemeProvider>);
      const said = [shown.textContent, shown.querySelector('[aria-description]')?.getAttribute('aria-description') ?? null];
      unmount();
      return said;
    };
    expect(cell({ names: ['2.4.52-1ubuntu4.6'], total: 1, unknown: false })).toEqual(['2.4.52-1ubuntu4.6', null]);
    expect(cell({ names: ['2.4.52-1ubuntu4.6'], total: 1, unknown: true })).toEqual(['2.4.52-1ubuntu4.6+ 1', '2.4.52-1ubuntu4.6\n2.4 (exact number unknown)']);
    expect(cell({ names: ['10.0.14393.9784', '10.0.14393.9060'], total: 3, unknown: false }, '2016')).toEqual(['10.0.14393.9784 (2016)+ 2', '10.0.14393.9784 (2016)\n10.0.14393.9060 (2016)\nand 1 more']);
    expect(cell({ names: [], total: 0, unknown: true })).toEqual(['2.4', null]);
    expect(screen.getByLabelText('No version recorded: potentially concerned').textContent).toBe('Not recorded');
    // The labels the other filters reach, then "Not recorded"; the column's own filter left out.
    const filters = { state: { filterType: 'set', values: ['to_review'] }, version: { filterType: 'set', values: ['9.0.80'] } };
    const values = await column('version').filterParams.getValues({ context: { getQueryState: () => ({ q: '', filters }) } });
    expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', expect.objectContaining({
      params: { fields: 'version', filters: FILTERS, alerts: 'included' },
    }));
    expect(values).toEqual([{ value: '9.0.80', label: '9.0.80' }, { value: '10.1.5', label: '10.1.5' }, { value: null, label: 'Not recorded' }]);
    expect(column('version').filterParams.emptyLabel).toBe('Not recorded');
  });

  it('turns the entries by publisher, technology, version and CVE into grid filters', () => {
    expect(filterModelFromSearch('?editor=Oracle&technology=TEC-1&state=all&q=CVE-2026-1001')).toEqual({
      editor: { filterType: 'set', values: ['Oracle'] },
      technology: { filterType: 'set', values: ['TEC-1'] },
      cve_id: { filterType: 'text', type: 'contains', filter: 'CVE-2026-1001' },
    });
    expect(filterModelFromSearch('?state=handled&severity=high&version=9.0.80')).toEqual({
      state: { filterType: 'set', values: ['handled'] },
      version: { filterType: 'set', values: ['9.0.80'] },
      severity: { filterType: 'set', values: ['high'] },
    });
    expect(filterModelFromSearch('?kind=utility,application,unknown').kind).toEqual({ filterType: 'set', values: ['utility', 'application'] });
    expect(filterModelFromSearch('?version=none').version).toEqual({ filterType: 'set', values: [null] });
    expect(filterModelFromSearch('?severity=unknown').severity).toEqual({ filterType: 'set', values: ['unknown'] });
    expect(filterModelFromSearch('?severity=urgent').severity).toBeUndefined();
    // The technology record's link: the row of that CVE for that technology and version, whatever its state.
    expect(filterModelFromSearch('?technology=TEC-4&version=none&state=all&q=CVE-2026-1001')).toEqual({
      technology: { filterType: 'set', values: ['TEC-4'] },
      version: { filterType: 'set', values: [null] },
      cve_id: { filterType: 'text', type: 'contains', filter: 'CVE-2026-1001' },
    });
  });

  it('leaves the text of the quick filter to the grid, as a reload and the link of a package bring it back', () => {
    const state = { filterType: 'set', values: ['to_review'] };
    expect(filterModelFromSearch('?q=Windows+Server')).toEqual({ state });
    expect(filterModelFromSearch('?view=updates&q=openssl')).toEqual({ state });
    expect(filterModelFromSearch('?q=CVE-2026')).toEqual({ state });
    expect(filterModelFromSearch('?q=cve-2026-1001').cve_id).toEqual({ filterType: 'text', type: 'contains', filter: 'cve-2026-1001' });
  });

  it('turns the asset and application of the address into Servers and Applications column filters', () => {
    const set = (values: string[]) => ({ filterType: 'set', values });
    expect(filterModelFromSearch('?asset=ast-12')).toEqual({ state: set(['to_review']), asset: set(['AST-12']) });
    expect(filterModelFromSearch('?application=APP-3&asset=AST-12&state=all')).toEqual({ asset: set(['AST-12']), application: set(['APP-3']) });
    // A subject without reference comes by its id, in lower case as the options carry it.
    expect(filterModelFromSearch('?application=0A1B2C3D-0000-4000-8000-00000000000F').application).toEqual(set(['0a1b2c3d-0000-4000-8000-00000000000f']));
    expect(filterModelFromSearch('?asset=&application=')).toEqual({ state: set(['to_review']) });
  });

  describe('Servers and Applications column filters', () => {
    const SERVERS = [
      { id: 'a-7', reference: 'AST-7', name: 'PAR-DB-02' },
      { id: 'a-12', reference: 'AST-12', name: 'PAR-ESX-01' },
    ];
    const APPS = [{ id: 'app-3', reference: 'APP-3', name: 'Payroll' }];
    const set = (values: string[]) => ({ filterType: 'set', values });
    const stateOf = (filters: Record<string, unknown>) => ({ context: { getQueryState: () => ({ filters }) } });
    const optionsMock = (servers = SERVERS, apps = APPS) => getMock.mockImplementation(async (url: string, config?: any) => {
      if (url === '/vulnerabilities/filter-values') {
        const fields = String(config?.params?.fields);
        if (fields === 'asset') return { data: { asset: servers } } as any;
        if (fields === 'application') return { data: { application: apps } } as any;
        return { data: { version: [] } } as any;
      }
      if (url === '/vulnerabilities/export') return { data: new Blob(['x']), headers: {} } as any;
      if (url === '/assets/by-ref/AST-40') return { data: { id: 'a-40', name: 'PAR-OLD-04' } } as any;
      if (url === '/applications/APP-9') throw Object.assign(new Error('forbidden'), { response: { status: 403 } });
      throw new Error(`unexpected ${url}`);
    });

    it('filters in the column headers, by name only, searched by name or reference, with no selector in the toolbar', async () => {
      optionsMock();
      grid.toolbar = true;
      renderPage();
      expect(screen.queryByRole('combobox', { name: 'Server' })).toBeNull();
      expect(screen.queryByRole('combobox', { name: 'Application' })).toBeNull();
      expect(column('asset')).toMatchObject({ headerName: 'Servers', sortable: false });
      expect(column('asset').filter).not.toBe(false);
      expect(column('asset').floatingFilterComponent).toBeTruthy();
      expect(await column('asset').filterParams.getValues(stateOf({}))).toEqual([
        { value: 'AST-7', label: 'PAR-DB-02', keywords: 'AST-7' },
        { value: 'AST-12', label: 'PAR-ESX-01', keywords: 'AST-12' },
      ]);
      expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', { params: { fields: 'asset' } });
      expect(await column('application').filterParams.getValues(stateOf({}))).toEqual([{ value: 'APP-3', label: 'Payroll', keywords: 'APP-3' }]);
      expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', { params: { fields: 'application' } });
      // Nothing on the address: the grid model carries the subjects.
      expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    });

    it('opens a link ?asset= with the Servers column filtered, and resets it with the other filters', async () => {
      optionsMock();
      renderPage('/it/vulnerabilities?asset=AST-12&technology=TEC-1', true);
      expect(grid.props!.initialState.filter.filterModel).toEqual({
        state: set(['to_review']),
        technology: set(['TEC-1']),
        asset: set(['AST-12']),
      });
      expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
      expect(grid.props!.extraNarrows).toBe(false);
      // The value of the link is one of the options: ticked as it is, nothing else read.
      const values = await column('asset').filterParams.getValues(stateOf({ asset: set(['AST-12']) }));
      expect(values.map((v: any) => v.label)).toEqual(['PAR-DB-02', 'PAR-ESX-01']);
      expect(getMock).not.toHaveBeenCalledWith('/assets/by-ref/AST-12');
      act(() => grid.props!.onResetFilters());
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list'));
    });

    it('sends several servers and an application through the grid model to the version values, the export and the change of state', async () => {
      optionsMock();
      renderPage('/it/vulnerabilities?application=APP-3');
      expect(grid.props!.initialState.filter.filterModel.application).toEqual(set(['APP-3']));
      const filters = { state: set(['to_review']), asset: set(['AST-7', 'AST-12']), application: set(['APP-3']) };
      await column('version').filterParams.getValues(stateOf(filters));
      expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', expect.objectContaining({
        params: { fields: 'version', filters: JSON.stringify(filters), alerts: 'included' },
      }));
      postMock.mockImplementation(async (_url: string, body: any) => ({
        data: body.dry_run ? { rows: 3, cves: 2, changes: 3, as_of: '2026-10-18T10:00:02.000Z' } : { ok: true, changed: 3 },
      }) as any);
      listed(3, JSON.stringify(filters), 'exploited:DESC');
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
      await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities/export', expect.objectContaining({
        params: { format: 'csv', language: 'en', sort: 'exploited:DESC', filters: JSON.stringify(filters) },
      })));
      fireEvent.click(box(ALL_BOX));
      fireEvent.click(screen.getByRole('button', { name: 'Change state (3)' }));
      await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', {
        state: 'handled', all: true, filters: { sort: 'exploited:DESC', filters: JSON.stringify(filters) }, dry_run: true,
      }));
    });

    it('lists a value of the column outside the options first, by its name, or by its reference when unreadable', async () => {
      optionsMock([], []);
      renderPage();
      expect(await column('asset').filterParams.getValues(stateOf({ asset: set(['AST-40']) }))).toEqual([
        { value: 'AST-40', label: 'PAR-OLD-04', keywords: 'AST-40' },
      ]);
      expect(await column('application').filterParams.getValues(stateOf({ application: set(['APP-9']) }))).toEqual([
        { value: 'APP-9', label: 'APP-9', keywords: 'APP-9' },
      ]);
    });

    it('gives the Applications column no filter without the applications read right, and drops its link', () => {
      optionsMock();
      auth.denied = ['applications'];
      renderPage('/it/vulnerabilities?asset=AST-12&application=APP-3');
      expect(column('application').filter).toBe(false);
      expect(column('application').filterParams).toBeUndefined();
      expect(column('asset').filter).not.toBe(false);
      expect(grid.props!.initialState.filter.filterModel).toEqual({ state: set(['to_review']), asset: set(['AST-12']) });
    });
  });

  it('reads estate=1 from the address, sends it to the API and names it alone on the line under the toolbar', async () => {
    expect(estateFromSearch('?estate=1')).toBe(true);
    expect(estateFromSearch('?estate=0')).toBe(false);
    expect(estateFromSearch('')).toBe(false);
    getMock.mockImplementation(async (url: string) => {
      if (url === '/assets/by-ref/AST-12') return { data: { id: 'a-12', name: 'PAR-ESX-01' } } as any;
      if (url === '/vulnerabilities/filter-values') return { data: { version: [] } } as any;
      throw new Error(`unexpected ${url}`);
    });
    renderPage('/it/vulnerabilities?asset=AST-12&estate=1&exploited=1', true);
    expect(grid.props!.extraParams).toEqual({ alerts: 'included', exploited: 'yes', estate: '1' });
    expect(grid.props!.initialState.filter.filterModel.asset).toEqual({ filterType: 'set', values: ['AST-12'] });
    expect(grid.props!.extraNarrows).toBe(true);
    // The asset is in its column filter; the line names the estate only.
    const estate = screen.getByTestId('vulnerabilities-estate');
    expect(estate.textContent).toBe('In use in the estate · remove');
    expect(estate.parentElement!.textContent).toBe('In use in the estate · remove');
    expect(screen.queryByTestId('vulnerabilities-subject')).toBeNull();

    await column('version').filterParams.getValues({ context: { getQueryState: () => ({ filters: {} }) } });
    expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', expect.objectContaining({
      params: { fields: 'version', alerts: 'included', exploited: 'yes', estate: '1' },
    }));

    // "remove" drops estate only.
    fireEvent.click(within(estate).getByRole('button', { name: 'remove' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?asset=AST-12&exploited=1&view=list'));
    expect(screen.queryByTestId('vulnerabilities-estate')).toBeNull();
    expect(grid.props!.extraParams).toEqual({ alerts: 'included', exploited: 'yes' });
  });

  it('resets estate with the other filters', async () => {
    renderPage('/it/vulnerabilities?estate=1', true);
    expect(grid.props!.extraParams).toEqual({ alerts: 'included', estate: '1' });
    expect(screen.getByTestId('vulnerabilities-estate').textContent).toBe('In use in the estate · remove');
    act(() => grid.props!.onResetFilters());
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?view=list'));
    expect(grid.props!.extraNarrows).toBe(false);
    expect(screen.queryByTestId('vulnerabilities-estate')).toBeNull();
  });

  it('opens exactly the vulnerabilities of one email, in every state and alert, and removes that filter', async () => {
    const digest = '3f0c9a52-7a1e-4c55-9d0e-0a1b2c3d4e5f';
    getMock.mockImplementation(async (url: string) => {
      if (url === '/vulnerabilities/filter-values') return { data: { version: [] } } as any;
      throw new Error(`unexpected ${url}`);
    });
    renderPage(`/it/vulnerabilities?digest=${digest}`, true);
    expect(grid.props!.extraParams).toEqual({ alerts: 'all', digest });
    expect(grid.props!.initialState.filter.filterModel).toEqual({});
    expect(grid.props!.extraNarrows).toBe(true);
    const mention = screen.getByTestId('vulnerabilities-digest');
    expect(mention.textContent).toBe('Announced by one email · remove');
    await column('version').filterParams.getValues({ context: { getQueryState: () => ({ filters: {} }) } });
    expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', expect.objectContaining({ params: { fields: 'version', alerts: 'all', digest } }));

    fireEvent.click(within(mention).getByRole('button', { name: 'remove' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?view=list'));
    expect(screen.queryByTestId('vulnerabilities-digest')).toBeNull();
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
  });

  it('keeps the alerts chosen on an email, and resets that email with the other filters', async () => {
    renderPage('/it/vulnerabilities?digest=abc&alerts=included', true);
    expect(grid.props!.extraParams).toEqual({ alerts: 'included', digest: 'abc' });
    act(() => grid.props!.onResetFilters());
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?view=list'));
    expect(screen.queryByTestId('vulnerabilities-digest')).toBeNull();
  });

  it('says that an email is unknown when it opens an empty list', () => {
    renderPage('/it/vulnerabilities?digest=abc', true);
    act(() => grid.props!.onListRequestChange({ params: { alerts: 'all', digest: 'abc' }, total: 0 }));
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.filteredEmptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toMatch(/^Nothing to show for this email\./);
    // Another filter may be what hides the rows: the grid's own line, with its Clear all.
    act(() => grid.props!.onListRequestChange({ params: { alerts: 'all', digest: 'abc', q: 'zzz' }, total: 0 }));
    expect(grid.props!.filteredEmptyState).toBeUndefined();
  });

  it('opens the CVE an email names, and drops it from the address on close', async () => {
    getMock.mockImplementation(() => new Promise(() => {}) as any);
    renderPage('/it/vulnerabilities?digest=abc&cve=cve-2026-1234', true);
    const panel = await screen.findByRole('region', { name: 'CVE-2026-1234' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?digest=abc&view=list'));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'CVE-2026-1234' })).toBeNull());
  });

  it('reads the emails\' period as the email does: from now less its days, in UTC', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // The email of 18 October 09:30 UTC lists the CVE published since 18 September 09:30 UTC.
      vi.setSystemTime(new Date('2026-10-18T09:30:00Z'));
      expect(filterModelFromSearch('?period=30')).toEqual({
        state: { filterType: 'set', values: ['to_review'] },
        // After 17 September: from 18 September, the day of that instant.
        published_at: { filterType: 'date', type: 'greaterThan', dateFrom: '2026-09-17 00:00:00', dateTo: null },
      });
      // Just after midnight UTC, whatever the local day.
      vi.setSystemTime(new Date('2026-10-18T00:10:00Z'));
      expect((filterModelFromSearch('?period=1').published_at as any).dateFrom).toBe('2026-10-16 00:00:00');
      expect(filterModelFromSearch('?period=abc').published_at).toBeUndefined();
      expect(filterModelFromSearch('?period=-3').published_at).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says beside the alerts filter that the page covers the software of the estate', () => {
    renderPage('/it/vulnerabilities?alerts=all', true);
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.toolbarExtras}</ThemeProvider>);
    const hint = screen.getByRole('img', { name: /linked to your servers and your applications/ });
    expect(hint.parentElement).toContainElement(screen.getByRole('combobox', { name: 'Alerts' }));
  });

  it('filters the rows by alerts and keeps the choice in the address', async () => {
    renderPage('/it/vulnerabilities?technology=TEC-1', true);
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    expect(grid.props!.getRowClass({ data: { alerts: false } })).toBeUndefined();
    const open = () => {
      const view = render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.toolbarExtras}</ThemeProvider>);
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Alerts' }));
      return view;
    };
    let view = open();
    fireEvent.click(await screen.findByRole('option', { name: 'Excluded' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list&alerts=excluded'));
    expect(grid.props!.extraParams).toEqual({ alerts: 'excluded' });
    // Every row is out of the alerts here: none is muted.
    expect(grid.props!.getRowClass({ data: { alerts: false } })).toBeUndefined();
    expect(grid.props!.getRowClass({ data: { alerts: true } })).toBeUndefined();
    view.unmount();

    view = open();
    fireEvent.click(await screen.findByRole('option', { name: 'All' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list&alerts=all'));
    expect(grid.props!.getRowClass({ data: { alerts: false } })).toBe('vulnerability-row-muted');
    view.unmount();

    view = open();
    fireEvent.click(await screen.findByRole('option', { name: 'Included' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list'));
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    view.unmount();
  });

  it('dims the rows that stay out of the alerts when the address already asks for them', () => {
    renderPage('/it/vulnerabilities?alerts=all&state=all');
    expect(grid.props!.extraParams).toEqual({ alerts: 'all' });
    expect(grid.props!.getRowClass({ data: { alerts: false } })).toBe('vulnerability-row-muted');
    expect(grid.props!.initialState.filter.filterModel.state).toBeUndefined();
  });

  it('says what to do when nothing is to review', () => {
    renderPage();
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.emptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toContain('CPE identifiers');
  });

  it('offers the excluded rows when the same filters reach some, and keeps those filters', async () => {
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url === '/vulnerabilities' && config?.params?.alerts === 'excluded') return { data: { items: [], total: 4 } } as any;
      throw new Error(`unexpected ${url}`);
    });
    // Arrival: "To review" is on, so the empty list is a filtered one. Excluded rows of that filter are offered.
    renderPage('/it/vulnerabilities?technology=TEC-1', true);
    act(() => grid.props!.onListRequestChange({
      params: { page: 3, limit: 50, sort: 'severity:DESC', alerts: 'included', filters: FILTERS, q: 'tomcat' },
      total: 0,
    }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities', {
      params: { sort: 'severity:DESC', filters: FILTERS, q: 'tomcat', alerts: 'excluded', page: 1, limit: 1 },
    }));
    // The page builds the line again once the count is in: the line and its button.
    await waitFor(() => expect(Children.count((grid.props!.emptyState as ReactElement<{ children: ReactNode }>).props.children)).toBe(2));
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.emptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toContain('No vulnerability is in the alerts.');
    fireEvent.click(screen.getByRole('button', { name: 'Show the excluded ones' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list&alerts=excluded'));
  });

  it('says the utilities are out of the alerts when they alone are asked for, and shows them all', async () => {
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url === '/vulnerabilities' && config?.params?.alerts === 'excluded') return { data: { items: [], total: 4 } } as any;
      throw new Error(`unexpected ${url}`);
    });
    renderPage('/it/vulnerabilities?kind=utility', true);
    listed(0, JSON.stringify({ kind: { filterType: 'set', values: ['utility'] } }));
    await waitFor(() => expect(Children.count((grid.props!.emptyState as ReactElement<{ children: ReactNode }>).props.children)).toBe(2));
    // The grid shows it although a filter is on.
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.filteredEmptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toContain('The utilities are not in your alerts.');
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?kind=utility&view=list&alerts=all'));
  });

  it('keeps the filtered empty line when no excluded row matches the same filters', async () => {
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url === '/vulnerabilities' && config?.params?.alerts === 'excluded') return { data: { items: [], total: 0 } } as any;
      throw new Error(`unexpected ${url}`);
    });
    renderPage();
    act(() => grid.props!.onListRequestChange({
      params: { page: 1, limit: 50, sort: 'severity:DESC', alerts: 'included', filters: FILTERS },
      total: 0,
    }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities', {
      params: { sort: 'severity:DESC', filters: FILTERS, alerts: 'excluded', page: 1, limit: 1 },
    }));
    await act(async () => undefined);
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.emptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toBe('No vulnerability matches these filters.');
    expect(screen.queryByRole('button', { name: 'Show the excluded ones' })).toBeNull();
  });

  it('keeps the first-use line when nothing exists outside the alerts either', async () => {
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url === '/vulnerabilities' && config?.params?.alerts === 'excluded') return { data: { items: [], total: 0 } } as any;
      throw new Error(`unexpected ${url}`);
    });
    renderPage('/it/vulnerabilities?state=all');
    act(() => grid.props!.onListRequestChange({ params: { page: 1, limit: 50, sort: 'severity:DESC', alerts: 'included' }, total: 0 }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities', {
      params: { sort: 'severity:DESC', alerts: 'excluded', page: 1, limit: 1 },
    }));
    await act(async () => undefined);
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.emptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toContain('CPE identifiers');
    expect(screen.queryByRole('button', { name: 'Show the excluded ones' })).toBeNull();
  });

  it('counts the alerts filter as a filter, and resets it with the others', async () => {
    renderPage('/it/vulnerabilities?technology=TEC-1&alerts=excluded', true);
    expect(grid.props!.extraNarrows).toBe(true);
    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.emptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toBe('No vulnerability matches these filters.');
    act(() => grid.props!.onResetFilters());
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list'));
    expect(grid.props!.extraNarrows).toBe(false);
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
  });

  it('opens the CVE of any of its rows in the side panel, and refreshes the grid after a change there', async () => {
    renderPage();
    listed(40);
    fireEvent.click(box(ROW_BOX));
    expect(screen.getByTestId('vulnerabilities-selection').textContent).toBe('1 row selected');
    // A click in the selection column opens nothing.
    act(() => grid.props!.onCellClicked({ data: ROW_NONE, column: { getColId: () => 'select' } }));
    expect(screen.queryByTestId('vulnerability-detail')).toBeNull();
    act(() => grid.props!.onCellClicked({ data: ROW_NONE, column: { getColId: () => 'version' } }));
    const detail = await screen.findByTestId('vulnerability-detail');
    expect(getMock).toHaveBeenCalledWith(`/vulnerabilities/${CVE}`);
    expect(screen.getByRole('region', { name: CVE })).toBeTruthy();
    expect(detail.textContent).toContain('CVSS:3.1/AV:N');
    expect(within(detail).getByRole('link', { name: 'SRV-WEB-01' }).getAttribute('href')).toBe('/it/assets/a-1');
    // A server reached through another asset shows once asked for.
    fireEvent.click(within(detail).getByRole('button', { name: 'Also show the server reached through another asset' }));
    expect(detail.textContent).toContain('VM-APP-02 · Tomcat Version not recorded (potentially concerned) · through ESX-01');
    expect(detail.textContent).toContain('The applications are hidden');
    // No exploitation signal on this CVE: the block stays out.
    expect(within(detail).queryByText('Exploitation')).toBeNull();
    expect(within(detail).queryByRole('link', { name: 'EPSS: FIRST' })).toBeNull();
    expect(within(detail).queryByRole('link', { name: 'See on the European vulnerability database (ENISA)' })).toBeNull();
    // A member changes the state of one version there.
    patchMock.mockResolvedValue({ data: { ok: true } } as any);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'State of 9.0.80' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Handled' }));
    await waitFor(() => expect(patchMock).toHaveBeenCalledWith(`/technologies/tech-1/vulnerabilities/${CVE}`, { state: 'handled', technology_version_id: 'v-980' }));
    await waitFor(() => expect(grid.props!.refreshKey).toBe(1));
    expect(screen.getByTestId('vulnerability-detail')).toBeTruthy();
    // The selection is cleared with the change.
    expect(screen.queryByTestId('vulnerabilities-selection')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('vulnerability-detail')).toBeNull());
  });

  it('shows a finding note of two lines readably and writes nothing on a click that types nothing', async () => {
    getMock.mockImplementation(async (url: string) => (url === `/vulnerabilities/${CVE}`
      ? { data: { ...DETAIL, technologies: [{ ...DETAIL.technologies[0], versions: [{ ...VERSION_980, note: 'Patched\nAsk the vendor' }] }] } }
      : { data: {} }) as any);
    renderPage();
    act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
    await screen.findByTestId('vulnerability-detail');
    const note = screen.getByRole('textbox', { name: 'Note on 9.0.80' }) as HTMLInputElement;
    expect(note.value).toBe('Patched · Ask the vendor');
    fireEvent.focus(note);
    fireEvent.blur(note);
    expect(patchMock).not.toHaveBeenCalled();
  });

  it('places the drawer under the application bar and closes it on escape', async () => {
    renderPage();
    act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
    await screen.findByTestId('vulnerability-detail');
    const paper = document.querySelector('.MuiDrawer-paper') as HTMLElement;
    expect(getComputedStyle(paper).top).toBe('48px');
    const note = screen.getByRole('textbox', { name: 'Note on 9.0.80' });
    act(() => { note.focus(); });
    fireEvent.keyDown(note, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('region', { name: CVE })).toBeNull());
  });

  it('names how many servers and applications raise an alert, and dims the others', async () => {
    getMock.mockImplementation(async (url: string) => {
      if (url === `/vulnerabilities/${CVE}`) {
        return {
          data: {
            ...DETAIL,
            technologies: [{ ...DETAIL.technologies[0], versions: [{ ...VERSION_980, alerts: true }, { ...VERSION_UNKNOWN, alerts: false }] }],
            servers: 3,
            applications: 2,
            alerting: { servers: 1, applications: 1 },
            servers_list: [
              { ...DETAIL.servers_list[0], alerts: true },
              { ...DETAIL.servers_list[1], alerts: false },
              { asset_id: 'a-3', name: 'SRV-QUIET', reference: 'SRV-3', technology_id: 'tech-1', technology_name: 'Tomcat', version_label: '8.5', via_asset_name: null, alerts: false },
            ],
            applications_list: [
              { application_id: 'app-1', name: 'Billing', reference: 'APP-1', technology_name: 'Tomcat', version_label: '9.0.80', server_name: null, alerts: true },
              { application_id: 'app-2', name: 'Archive', reference: 'APP-2', technology_name: 'Tomcat', version_label: '8.5', server_name: null, alerts: false },
            ],
          },
        } as any;
      }
      if (url === '/technologies' || url === '/utilities') return { data: { items: [] } } as any;
      throw new Error(`unexpected ${url}`);
    });
    renderPage();
    act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
    const detail = await screen.findByTestId('vulnerability-detail');
    expect(detail.textContent).toContain('3 servers, 1 in alerts');
    expect(detail.textContent).toContain('2 applications, 1 in alerts');
    const quietVersion = detail.querySelector('[aria-description="Version not recorded (potentially concerned) · Excluded from alerts"]') as HTMLElement;
    expect(getComputedStyle(quietVersion).color).toBe('rgb(108, 116, 130)');
    expect(getComputedStyle(detail.querySelector('[aria-description="9.0.80"]') as HTMLElement).color).not.toBe('rgb(108, 116, 130)');
    const quiet = within(detail).getByRole('link', { name: 'SRV-QUIET' });
    const loud = within(detail).getByRole('link', { name: 'SRV-WEB-01' });
    // A server and an application open by their reference, a server without one by its id.
    expect(quiet.getAttribute('href')).toBe('/it/assets/SRV-3');
    expect(loud.getAttribute('href')).toBe('/it/assets/a-1');
    expect(within(detail).getByRole('link', { name: /Billing/ }).getAttribute('href')).toBe('/it/applications/APP-1');
    expect(getComputedStyle(quiet).color).toBe('rgb(108, 116, 130)');
    expect(getComputedStyle(loud).color).not.toBe('rgb(108, 116, 130)');
    expect(getComputedStyle(within(detail).getByRole('link', { name: 'APP-2 Archive' })).color).toBe('rgb(108, 116, 130)');
  });

  it('selects every row of the filter from the header box, unticked rows left out, and changes them after the count', async () => {
    postMock.mockImplementation(async (_url: string, body: any) => ({
      data: body.dry_run ? { rows: 279, cves: 90, changes: 279, as_of: '2026-10-18T10:00:01.000Z' } : { ok: true, changed: 279 },
    }) as any);
    renderPage();
    listed(280);
    expect((screen.getByRole('button', { name: 'Change state' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(box(ALL_BOX));
    expect(screen.getByTestId('vulnerabilities-selection').textContent).toBe('280 rows selected, whole filter');
    expect(box(ALL_BOX).checked).toBe(true);
    expect(box(ROW_BOX).checked && box(ROW_NONE_BOX).checked).toBe(true);
    // One row unticked: still the whole filter, but that row.
    fireEvent.click(box(ROW_BOX));
    expect(screen.getByTestId('vulnerabilities-selection').textContent).toBe('279 rows selected, whole filter');
    expect(box(ALL_BOX).checked).toBe(false);
    expect(box(ALL_BOX).getAttribute('data-indeterminate')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Change state (279)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(dialog.textContent).toContain('Every row of the current filter but 1.');
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toBe('This changes the state of 279 rows of 279, on 90 vulnerabilities.'));
    expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', {
      state: 'handled', all: true, filters: { sort: 'severity:DESC', filters: FILTERS }, exclude_ids: ['row-1'], dry_run: true,
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change state' }));
    await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', {
      state: 'handled', all: true, filters: { sort: 'severity:DESC', filters: FILTERS }, exclude_ids: ['row-1'], as_of: '2026-10-18T10:00:01.000Z', expected_rows: 279,
    }));
    await waitFor(() => expect(grid.props!.refreshKey).toBe(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByTestId('vulnerabilities-selection')).toBeNull();
    expect(box(ALL_BOX).checked).toBe(false);
  });

  it('changes the ticked rows by their ids, and clears the selection when the filter changes', async () => {
    postMock.mockImplementation(async (_url: string, body: any) => ({
      data: body.dry_run ? { rows: 2, cves: 1, changes: 2, as_of: '2026-10-18T10:00:00.000Z' } : { ok: true, changed: 2 },
    }) as any);
    renderPage();
    listed(40);
    fireEvent.click(box(ROW_BOX));
    fireEvent.click(box(ROW_NONE_BOX));
    expect(screen.getByTestId('vulnerabilities-selection').textContent).toBe('2 rows selected');
    expect(box(ALL_BOX).getAttribute('data-indeterminate')).toBe('true');
    // Another sort keeps the selection; another filter clears it.
    listed(40, FILTERS, 'cve_id:ASC');
    expect(screen.getByTestId('vulnerabilities-selection').textContent).toBe('2 rows selected');
    fireEvent.click(screen.getByRole('button', { name: 'Change state (2)' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('The 2 selected rows.');
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toBe('This changes the state of 2 rows of 2, on 1 vulnerability.'));
    expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', { state: 'handled', ids: ['row-1', 'row-2'], dry_run: true });
    // The note counts nothing again.
    const counts = postMock.mock.calls.length;
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Common note' }), { target: { value: 'Patched in March' } });
    expect(dialog.textContent).toContain('The note goes on the 2 rows.');
    expect(postMock.mock.calls.length).toBe(counts);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    listed(12, OTHER_FILTERS);
    expect(screen.queryByTestId('vulnerabilities-selection')).toBeNull();
    expect(box(ROW_BOX).checked).toBe(false);
    // A row ticked again, then the whole filter, then the header box again: nothing selected.
    fireEvent.click(box(ROW_BOX));
    fireEvent.click(box(ALL_BOX));
    expect(screen.getByTestId('vulnerabilities-selection').textContent).toBe('12 rows selected, whole filter');
    fireEvent.click(box(ALL_BOX));
    expect(screen.queryByTestId('vulnerabilities-selection')).toBeNull();
    fireEvent.click(box(ROW_NONE_BOX));
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByTestId('vulnerabilities-selection')).toBeNull();
  });

  it('counts again when the list changed between the count and the change (409)', async () => {
    let counts = 0;
    postMock.mockImplementation(async (_url: string, body: any) => {
      if (body.dry_run) {
        counts += 1;
        return { data: counts === 1 ? { rows: 40, cves: 12, changes: 40, as_of: '2026-10-18T10:00:00.000Z' } : { rows: 41, cves: 13, changes: 41, as_of: '2026-10-18T10:00:05.000Z' } } as any;
      }
      if (body.expected_rows === 40) throw Object.assign(new Error('409'), { response: { status: 409 } });
      return { data: { ok: true, changed: 41 } } as any;
    });
    renderPage();
    listed(40);
    fireEvent.click(box(ALL_BOX));
    fireEvent.click(screen.getByRole('button', { name: 'Change state (40)' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toContain('40 rows of 40'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change state' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('The list changed since the count. Check the new count, then confirm again.');
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toContain('41 rows of 41'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change state' }));
    await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', expect.objectContaining({ as_of: '2026-10-18T10:00:05.000Z', expected_rows: 41 })));
    await waitFor(() => expect(grid.props!.refreshKey).toBe(1));
  });

  it('refuses a change over the cap with a line that says to narrow the filters', async () => {
    postMock.mockRejectedValue(Object.assign(new Error('400'), { response: { status: 400, data: { code: 'bulk_too_many', message: 'These filters reach 9000 rows' } } }));
    renderPage();
    listed(9000);
    fireEvent.click(box(ALL_BOX));
    fireEvent.click(screen.getByRole('button', { name: 'Change state (9000)' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toContain('More than 5,000 rows'));
    expect((within(dialog).getByRole('button', { name: 'Change state' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says the reason of another refusal of the count', async () => {
    postMock.mockRejectedValue(Object.assign(new Error('400'), { response: { status: 400, data: { message: 'The publication date filter must be a day (YYYY-MM-DD).' } } }));
    renderPage();
    listed(40);
    fireEvent.click(box(ALL_BOX));
    fireEvent.click(screen.getByRole('button', { name: 'Change state (40)' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toBe('The publication date filter must be a day (YYYY-MM-DD).'));
  });

  it('says a count failed apart from the cap, and starts afresh at each opening', async () => {
    postMock.mockRejectedValueOnce(Object.assign(new Error('503'), { response: { status: 503 } }));
    postMock.mockResolvedValue({ data: { rows: 1, cves: 1, changes: 1, as_of: '2026-10-17T10:00:00.000Z' } } as any);
    renderPage();
    listed(40);
    fireEvent.click(box(ROW_BOX));
    fireEvent.click(screen.getByRole('button', { name: 'Change state (1)' }));
    let dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toBe('The rows could not be counted. Try again.'));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Common note' }), { target: { value: 'Old note' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Change state (1)' }));
    dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('textbox', { name: 'Common note' }) as HTMLInputElement).value).toBe('');
  });

  it('exports and changes the rows of the alerts filter on screen', async () => {
    getMock.mockImplementation(async (url: string) => (url.endsWith('/export') ? { data: new Blob(['x']), headers: {} } : { data: NOTHING_UNVERIFIED }) as any);
    postMock.mockImplementation(async (_url: string, body: any) => ({
      data: body.dry_run ? { rows: 3, cves: 2, changes: 3, as_of: '2026-10-18T10:00:02.000Z' } : { ok: true, changed: 3 },
    }) as any);
    renderPage('/it/vulnerabilities?alerts=excluded');
    act(() => grid.props!.onListRequestChange({ params: { page: 1, limit: 50, sort: 'severity:DESC', filters: FILTERS, alerts: 'excluded' }, total: 3 }));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith(
      '/vulnerabilities/export',
      expect.objectContaining({ params: { format: 'csv', language: 'en', sort: 'severity:DESC', filters: FILTERS, alerts: 'excluded' }, responseType: 'blob' }),
    ));
    fireEvent.click(box(ALL_BOX));
    fireEvent.click(screen.getByRole('button', { name: 'Change state (3)' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', {
      state: 'handled', all: true, filters: { sort: 'severity:DESC', filters: FILTERS, alerts: 'excluded' }, dry_run: true,
    }));
    expect(within(dialog).getByRole('status').textContent).toContain('3 rows');
  });

  it('exports the current filters through the list context', async () => {
    getMock.mockImplementation(async (url: string) => (url.endsWith('/export') ? { data: new Blob(['x']), headers: {} } : { data: NOTHING_UNVERIFIED }) as any);
    renderPage();
    act(() => grid.props!.onListRequestChange({ params: { page: 1, limit: 50, filters: FILTERS }, total: 40 }));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities/export', expect.objectContaining({ params: { format: 'csv', language: 'en', filters: FILTERS }, responseType: 'blob' })));
  });

  it('turns each publication period into inclusive UTC days', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-10-20T00:30:00Z'));
      expect(publishedRange('all')).toEqual({});
      // Exactly N days, today included: 14 to 20 October is 7 days.
      expect(publishedRange('7d')).toEqual({ from: '2026-10-14', to: '2026-10-20' });
      expect(publishedRange('30d')).toEqual({ from: '2026-09-21', to: '2026-10-20' });
      expect(publishedRange('90d')).toEqual({ from: '2026-07-23', to: '2026-10-20' });
      expect(publishedRange('1y')).toEqual({ from: '2025-10-21', to: '2026-10-20' });
      expect(publishedRange('older1y')).toEqual({ to: '2025-10-20' });
      // A leap day: the year before has no 29 February, the two windows still meet without a gap.
      vi.setSystemTime(new Date('2028-02-29T12:00:00Z'));
      expect(publishedRange('1y')).toEqual({ from: '2027-03-02', to: '2028-02-29' });
      expect(publishedRange('older1y')).toEqual({ to: '2027-03-01' });
      expect(publishedRange('7d')).toEqual({ from: '2028-02-23', to: '2028-02-29' });
      expect(publishedFromSearch('')).toBe('all');
      expect(publishedFromSearch('?published=nope')).toBe('all');
      expect(publishedFromSearch('?published=30d')).toBe('30d');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the publication window relative, and sends it to the list, the export and the reset', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-10-20T00:30:00Z'));
      renderPage('/it/vulnerabilities?technology=TEC-1&published=30d', true);
      expect(grid.props!.extraParams).toEqual({ alerts: 'included', from: '2026-09-21', to: '2026-10-20' });
      expect(grid.props!.extraNarrows).toBe(true);
      render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.emptyState}</ThemeProvider>);
      expect(screen.getByTestId('vulnerabilities-empty').textContent).toBe('No vulnerability matches these filters.');

      const openPublished = () => {
        const view = render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.toolbarExtras}</ThemeProvider>);
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Published' }));
        return view;
      };
      let view = openPublished();
      fireEvent.click(await screen.findByRole('option', { name: 'Less than 7 days' }));
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&published=7d&view=list'));
      expect(grid.props!.extraParams).toEqual({ alerts: 'included', from: '2026-10-14', to: '2026-10-20' });
      view.unmount();

      view = openPublished();
      fireEvent.click(await screen.findByRole('option', { name: 'More than a year' }));
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&published=older1y&view=list'));
      expect(grid.props!.extraParams).toEqual({ alerts: 'included', to: '2025-10-20' });
      view.unmount();

      // Changing the alerts keeps the relative period.
      view = render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.toolbarExtras}</ThemeProvider>);
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Alerts' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Excluded' }));
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&published=older1y&view=list&alerts=excluded'));
      view.unmount();

      await column('version').filterParams.getValues({ context: { getQueryState: () => ({ filters: {} }) } });
      expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', expect.objectContaining({
        params: { fields: 'version', alerts: 'excluded', to: '2025-10-20' },
      }));

      getMock.mockImplementation(async (url: string) => (url.endsWith('/export') ? { data: new Blob(['x']), headers: {} } : { data: NOTHING_UNVERIFIED }) as any);
      postMock.mockImplementation(async (_url: string, body: any) => ({
        data: body.dry_run ? { rows: 3, cves: 2, changes: 3, as_of: '2026-10-18T10:00:02.000Z' } : { ok: true, changed: 3 },
      }) as any);
      act(() => grid.props!.onListRequestChange({
        params: { page: 1, limit: 50, sort: 'severity:DESC', filters: FILTERS, ...grid.props!.extraParams },
        total: 3,
      }));
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
      await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities/export', expect.objectContaining({
        params: { format: 'csv', language: 'en', sort: 'severity:DESC', filters: FILTERS, alerts: 'excluded', to: '2025-10-20' },
        responseType: 'blob',
      })));
      fireEvent.click(box(ALL_BOX));
      fireEvent.click(screen.getByRole('button', { name: 'Change state (3)' }));
      await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', {
        state: 'handled', all: true, filters: { sort: 'severity:DESC', filters: FILTERS, alerts: 'excluded', to: '2025-10-20' }, dry_run: true,
      }));

      act(() => grid.props!.onResetFilters());
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list'));
      expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
      expect(grid.props!.extraNarrows).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads an unknown publication period as every date', () => {
    renderPage('/it/vulnerabilities?published=nope');
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    expect(grid.props!.extraNarrows).toBe(false);
  });

  const TIP = 'Actively exploited: listed by CISA (United States) and/or the European Union.';
  const RANSOM = 'Used in ransomware campaigns';

  it('shows an actively exploited icon next to the severity, in light and dark', async () => {
    renderPage();
    const Severity = column('severity').cellRenderer;
    const light = render(
      <ThemeProvider theme={createAppTheme('light')}>
        <Severity data={{ ...ROW, exploited: true, kev_ransomware: false }} />
        <Severity data={ROW} />
      </ThemeProvider>,
    );
    const badge = screen.getByRole('img', { name: TIP });
    expect(badge.querySelector('svg')).toBeTruthy();
    expect(badge.textContent).toBe('');
    expect(document.querySelectorAll('[data-exploited]')).toHaveLength(1);
    expect(getComputedStyle(badge).color).toBe('rgb(180, 83, 9)');
    expect(getComputedStyle(badge).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(badge).cursor).not.toBe('help');
    fireEvent.mouseOver(badge);
    expect((await screen.findByRole('tooltip')).textContent).toBe(TIP);
    expect(screen.queryByRole('tooltip')?.textContent).not.toContain(RANSOM);
    light.unmount();

    const named = render(
      <ThemeProvider theme={createAppTheme('light')}>
        <Severity data={{ ...ROW, exploited: true, cisa_kev: true, eu_kev: true }} />
        <Severity data={{ ...ROW, exploited: true, cisa_kev: true, kev_ransomware: true }} />
        <Severity data={{ ...ROW, exploited: true, kev_sources: ['eu'] }} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('img', { name: 'Actively exploited: CISA, European Union' })).toBeTruthy();
    expect(screen.getByRole('img', { name: `Actively exploited: CISA ${RANSOM}` })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Actively exploited: European Union' })).toBeTruthy();
    named.unmount();

    render(
      <ThemeProvider theme={createAppTheme('dark')}>
        <Severity data={{ ...ROW, exploited: true, kev_ransomware: true }} />
      </ThemeProvider>,
    );
    const darkBadge = screen.getByRole('img', { name: `${TIP} ${RANSOM}` });
    expect(darkBadge.querySelector('svg')).toBeTruthy();
    expect(getComputedStyle(darkBadge).color).toBe('rgb(240, 168, 48)');
    expect(getComputedStyle(darkBadge).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    fireEvent.mouseOver(darkBadge);
    expect((await screen.findByRole('tooltip')).textContent).toBe(`${TIP} ${RANSOM}`);
  });

  it('shows the Servers column without a header tooltip', async () => {
    renderPage();
    expect(column('asset').headerName).toBe('Servers');
    expect(column('asset').headerTooltip).toBeUndefined();
  });

  it('formats the EPSS cell as a percentage, and keeps the percentile for the detail', async () => {
    renderPage();
    const epss = column('epss');
    expect(epss.defaultHidden).toBeFalsy();
    expect(epss.sortable).not.toBe(false);
    expect(epss.headerName).toBe('EPSS (%)');
    expect(epss.filter).toBe('agNumberColumnFilter');
    expect(epss.filterParams).toMatchObject({
      suppressAndOrCondition: true,
      maxNumConditions: 1,
      buttons: ['clear'],
      filterOptions: ['greaterThanOrEqual'],
      defaultOption: 'greaterThanOrEqual',
      allowedCharPattern: '\\d\\,\\.',
    });
    // Typed as a percentage, stored as the probability the API compares.
    expect(epss.filterParams.numberParser('90')).toBe(0.9);
    expect(epss.filterParams.numberParser('90,5')).toBe(0.905);
    expect(epss.filterParams.numberParser('14.2')).toBeCloseTo(0.142);
    expect(epss.filterParams.numberParser('0,5')).toBe(0.005);
    expect(epss.filterParams.numberParser('')).toBeNull();
    expect(epss.filterParams.numberParser('150')).toBe(1);
    expect(epss.filterParams.numberFormatter(0.9)).toBe('90');
    expect(epss.filterParams.numberFormatter(0.142)).toBe('14.2');
    expect(parseEpssPercent('90')).toBe(0.9);
    expect(formatEpssPercentInput(0.905, 'fr')).toBe('90,5');
    expect(formatEpssPercentInput(0.142, 'de')).toBe('14,2');
    expect(epss.headerTooltip).toBe('Minimum probability, from 0 to 100');
    // The grid omits the percentile even when the row has one. The drawer keeps it (formatEpssCell).
    expect(epss.valueFormatter({ value: 0.153, data: { epss: 0.153, epss_percentile: 0.92 } })).toBe('15.3%');
    expect(epss.valueFormatter({ value: 0.142, data: { epss: 0.142, epss_percentile: 0.5 } })).toBe('14.2%');
    expect(epss.valueFormatter({ value: 0.153, data: { epss: 0.153, epss_percentile: null } })).toBe('15.3%');
    expect(epss.valueFormatter({ value: null, data: { epss: null } })).toBe('');
    expect(formatEpssPercent(0.142, 'fr')).toBe('14,2\u00a0%');
    expect((await column('exploited').filterParams.getValues({})).map((value: { value: string }) => value.value)).toEqual(['yes', 'no']);
    const t = (key: string, options?: Record<string, unknown>) => String(i18n.t(key, { ...options, lng: 'fr', ns: 'it' }));
    expect(formatEpssCell(0.153, 0.92, 'fr', t)).toBe('15,3\u00a0% (92e centile)');
    expect(formatEpssCell(0.153, 0.92, 'de', (key, options) => String(i18n.t(key, { ...options, lng: 'de', ns: 'it' })))).toBe('15,3\u00a0% (92. Perzentil)');
    expect(formatEpssCell(0.153, 0.92, 'es', (key, options) => String(i18n.t(key, { ...options, lng: 'es', ns: 'it' })))).toBe('15,3\u00a0% (percentil 92)');
  });

  it('keeps exploited only in the address, the list, the export and the reset', async () => {
    renderPage('/it/vulnerabilities?technology=TEC-1', true);
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    expect(grid.props!.extraNarrows).toBe(false);
    const view = render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.toolbarExtras}</ThemeProvider>);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Exploited only' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list&exploited=1'));
    expect(grid.props!.extraParams).toEqual({ alerts: 'included', exploited: 'yes' });
    expect(grid.props!.extraNarrows).toBe(true);
    view.unmount();

    render(<ThemeProvider theme={createAppTheme('light')}>{grid.props!.emptyState}</ThemeProvider>);
    expect(screen.getByTestId('vulnerabilities-empty').textContent).toBe('No vulnerability matches these filters.');

    await column('version').filterParams.getValues({ context: { getQueryState: () => ({ filters: {} }) } });
    expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', expect.objectContaining({
      params: { fields: 'version', alerts: 'included', exploited: 'yes' },
    }));

    getMock.mockImplementation(async (url: string) => (url.endsWith('/export') ? { data: new Blob(['x']), headers: {} } : { data: NOTHING_UNVERIFIED }) as any);
    postMock.mockImplementation(async (_url: string, body: any) => ({
      data: body.dry_run ? { rows: 3, cves: 2, changes: 3, as_of: '2026-10-18T10:00:02.000Z' } : { ok: true, changed: 3 },
    }) as any);
    act(() => grid.props!.onListRequestChange({
      params: { page: 1, limit: 50, sort: 'exploited:DESC', filters: FILTERS, ...grid.props!.extraParams },
      total: 3,
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Excel (.xlsx)' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities/export', expect.objectContaining({
      params: { format: 'xlsx', language: 'en', sort: 'exploited:DESC', filters: FILTERS, alerts: 'included', exploited: 'yes' },
      responseType: 'blob',
    })));
    fireEvent.click(box(ALL_BOX));
    fireEvent.click(screen.getByRole('button', { name: 'Change state (3)' }));
    await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', {
      state: 'handled', all: true, filters: { sort: 'exploited:DESC', filters: FILTERS, alerts: 'included', exploited: 'yes' }, dry_run: true,
    }));

    act(() => grid.props!.onResetFilters());
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/it/vulnerabilities?technology=TEC-1&view=list'));
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    expect(grid.props!.extraNarrows).toBe(false);
  });

  it('reads only exploited=1 as the shortcut', () => {
    const { unmount } = renderPage('/it/vulnerabilities?exploited=yes');
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    expect(grid.props!.extraNarrows).toBe(false);
    unmount();
    renderPage('/it/vulnerabilities?exploited=1&published=7d');
    expect(grid.props!.extraParams.exploited).toBe('yes');
    expect(grid.props!.extraNarrows).toBe(true);
  });

  it('shows the exploitation block when a signal, a score or a European identifier is present', async () => {
    const added = formatShortDate('2024-03-12', 'en');
    const scored = formatShortDate('2026-10-18', 'en');
    getMock.mockImplementation(async (url: string) => {
      if (url === `/vulnerabilities/${CVE}`) {
        return {
          data: {
            ...DETAIL,
            kev_sources: ['cisa', 'eu'],
            kev_added_at: '2024-03-12',
            kev_ransomware: true,
            epss: 0.153,
            epss_percentile: 0.92,
            epss_date: '2026-10-18',
            euvd_id: 'EUVD-2024-1234',
            euvd_url: 'https://euvd.enisa.europa.eu/vulnerability/EUVD-2024-1234',
          },
        } as any;
      }
      throw new Error(`unexpected ${url}`);
    });
    renderPage();
    act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
    const detail = await screen.findByTestId('vulnerability-detail');
    const region = screen.getByRole('region', { name: CVE });
    expect(within(region).getByRole('heading', { name: CVE })).toBeTruthy();
    expect(within(region).getByRole('img', { name: `Actively exploited: CISA, European Union ${RANSOM}` })).toBeTruthy();
    expect(within(detail).getByText('Exploitation')).toBeTruthy();
    expect(detail.textContent).toContain('Sources CISA, European Union');
    expect(detail.textContent).toContain(`Added to the CISA list ${added}`);
    expect(detail.textContent).toContain(RANSOM);
    expect(detail.textContent).toContain(`EPSS 15.3% (92nd percentile) as of ${scored}`);
    const first = within(detail).getByRole('link', { name: 'EPSS: FIRST' });
    expect(first.getAttribute('href')).toBe('https://www.first.org/epss');
    expect(first.getAttribute('target')).toBe('_blank');
    expect(first.getAttribute('rel')).toBe('noopener noreferrer');
    expect(first.className).toContain('MuiLink-underlineHover');
    expect(detail.textContent).toContain('EUVD-2024-1234');
    const euvd = within(detail).getByRole('link', { name: 'See on the European vulnerability database (ENISA)' });
    expect(euvd.getAttribute('href')).toBe('https://euvd.enisa.europa.eu/vulnerability/EUVD-2024-1234');
    expect(euvd.getAttribute('target')).toBe('_blank');
    expect(detail.textContent).toContain('Source: ENISA, European vulnerability database');
  });

  it('gives a reader neither selection nor change of state', () => {
    auth.level = 'reader';
    renderPage();
    expect(column('select')).toBeUndefined();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Change state/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  describe('detail panel', () => {
    const openDetail = async (detail: VulnerabilityDetail) => {
      getMock.mockImplementation(async (url: string) => {
        if (url === `/vulnerabilities/${CVE}`) return { data: detail } as any;
        throw new Error(`unexpected ${url}`);
      });
      renderPage();
      act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
      return screen.findByTestId('vulnerability-detail');
    };
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const server = (id: string, name: string, via: string | null) => (
      { asset_id: id, name, reference: null, technology_id: 'tech-1', technology_name: 'Tomcat', version_label: '9.0.80', via_asset_name: via }
    );
    const app = (id: string, name: string, kind: 'hosted' | 'declared', serverName: string | null, via: string | null) => (
      { application_id: id, name, reference: null, technology_name: 'Tomcat', version_label: '9.0.80', server_name: serverName, kind, via_asset_name: via }
    );

    it('puts the technologies and versions first, then the description, the sources, the exploitation and the reach', async () => {
      const detail = await openDetail({ ...DETAIL, cisa_kev: true, exploited: true, kev_sources: ['cisa'] });
      const versions = within(detail).getByText('Software and versions');
      const summary = within(detail).getByTestId('vulnerability-summary');
      const feeds = within(detail).getByTestId('vulnerability-feeds');
      const exploitation = within(detail).getByText('Exploitation');
      const servers = within(detail).getByTestId('vulnerability-servers');
      expect([before(versions, summary), before(summary, feeds), before(feeds, exploitation), before(exploitation, servers)]).toEqual([true, true, true, true]);
      // The state of a version is the first control of the panel.
      expect(before(screen.getByRole('combobox', { name: 'State of 9.0.80' }), summary)).toBe(true);
    });

    it('cuts the summary at three lines, with see more only when it overflows', async () => {
      const heights = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.dataset.testid === 'vulnerability-summary' && this.textContent!.startsWith('Long') ? 200 : 0;
      });
      try {
        let detail = await openDetail({ ...DETAIL, summary: 'Short summary' });
        expect(within(detail).queryByRole('button', { name: 'See more' })).toBeNull();
        cleanup();
        detail = await openDetail({ ...DETAIL, summary: 'Long summary that runs past three lines' });
        const summary = within(detail).getByTestId('vulnerability-summary');
        const clamp = () => getComputedStyle(summary).getPropertyValue('-webkit-line-clamp');
        expect(clamp()).toBe('3');
        fireEvent.click(within(detail).getByRole('button', { name: 'See more' }));
        // jsdom 30.1.3 reports the initial value 'none' where older versions report ''.
        expect(['', 'none']).toContain(clamp());
        fireEvent.click(within(detail).getByRole('button', { name: 'See less' }));
        expect(within(detail).getByRole('button', { name: 'See more' }).getAttribute('aria-expanded')).toBe('false');
        // The vector and the references stay visible under the cut summary.
        expect(detail.textContent).toContain('CVSS:3.1/AV:N');
        expect(within(detail).getByRole('link', { name: 'example.com/advisory' })).toBeTruthy();
      } finally {
        heights.mockRestore();
      }
    });

    it('links the NVD page of the CVE', async () => {
      const detail = await openDetail({ ...DETAIL, nvd_status: 'Analyzed' });
      const link = within(within(detail).getByTestId('vulnerability-feeds')).getByRole('link', { name: 'NVD page' });
      expect(link.getAttribute('href')).toBe(`https://nvd.nist.gov/vuln/detail/${CVE}`);
      expect(link.getAttribute('target')).toBe('_blank');
    });

    it('lists the direct servers and applications first, and the others behind a button after a rule', async () => {
      const detail = await openDetail({
        ...DETAIL,
        servers: 4,
        applications: 3,
        servers_list: [server('a-1', 'SRV-WEB-01', null), server('a-2', 'VM-APP-02', 'ESX-01'), server('a-3', 'VM-APP-03', 'ESX-01'), server('a-4', 'SRV-DB-01', null)],
        applications_list: [
          app('app-1', 'Billing', 'hosted', 'SRV-WEB-01', null),
          app('app-2', 'Portal', 'declared', null, null),
          app('app-3', 'Guest', 'hosted', 'VM-APP-02', 'ESX-01'),
        ],
      });
      const servers = within(detail).getByTestId('vulnerability-servers');
      expect(within(servers).getAllByRole('link').map((link) => link.textContent)).toEqual(['SRV-WEB-01', 'SRV-DB-01']);
      expect(servers.querySelector('[data-indirect]')).toBeNull();
      const show = within(servers).getByRole('button', { name: 'Also show the 2 servers reached through another asset' });
      expect(show.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(show);
      const group = servers.querySelector('[data-indirect]') as HTMLElement;
      expect(getComputedStyle(group).borderTopStyle).toBe('solid');
      expect(group.textContent).toContain('Through another asset');
      expect(group.textContent).toContain('VM-APP-02 · Tomcat 9.0.80 · through ESX-01');
      expect(within(servers).getAllByRole('link').map((link) => link.textContent)).toEqual(['SRV-WEB-01', 'SRV-DB-01', 'VM-APP-02', 'VM-APP-03']);
      fireEvent.click(within(servers).getByRole('button', { name: 'Hide the 2 servers reached through another asset' }));
      expect(servers.querySelector('[data-indirect]')).toBeNull();

      const apps = within(detail).getByTestId('vulnerability-applications');
      expect(within(apps).getAllByRole('link').map((link) => link.textContent)).toEqual(['Billing', 'Portal']);
      fireEvent.click(within(apps).getByRole('button', { name: 'Also show the application reached through another asset' }));
      expect((apps.querySelector('[data-indirect]') as HTMLElement).textContent).toContain('Guest · Tomcat 9.0.80 · VM-APP-02 through ESX-01');
    });

    it('groups an application reached by several servers into one line per technology version', async () => {
      const detail = await openDetail({
        ...DETAIL,
        servers: 5,
        applications: 2,
        alerting: { servers: 5, applications: 2 },
        applications_list: [
          { ...app('app-27', 'VMware vSphere', 'hosted', 'PAR-VCENTER-01', null), reference: 'APP-27' },
          { ...app('app-27', 'VMware vSphere', 'hosted', 'PAR-ESX-01', null), reference: 'APP-27' },
          { ...app('app-27', 'VMware vSphere', 'hosted', 'PAR-ESX-02', null), reference: 'APP-27' },
          { ...app('app-27', 'VMware vSphere', 'hosted', 'PAR-VM-07', 'PAR-ESX-02'), reference: 'APP-27' },
          // The same server twice (two instances) counts once.
          app('app-9', 'Intranet', 'hosted', 'SRV-A', null),
          app('app-9', 'Intranet', 'hosted', 'SRV-A', null),
          app('app-9', 'Intranet', 'hosted', 'SRV-B', null),
          app('app-9', 'Intranet', 'hosted', 'SRV-C', null),
          app('app-9', 'Intranet', 'hosted', 'SRV-D', null),
          app('app-9', 'Intranet', 'hosted', 'SRV-E', null),
          { ...app('app-9', 'Intranet', 'declared', null, null), version_label: '8.0' },
        ],
      });
      const apps = within(detail).getByTestId('vulnerability-applications');
      const lines = () => Array.from(apps.querySelectorAll('li')).map((li) => li.textContent);
      expect(lines()).toEqual([
        'APP-27 VMware vSphere · Tomcat 9.0.80 · PAR-VCENTER-01, PAR-ESX-01, PAR-ESX-02',
        'Intranet · Tomcat 9.0.80 · SRV-A, SRV-B, SRV-C and 2 more',
        'Intranet · Tomcat 8.0',
      ]);
      // The indirect part counts distinct applications, and holds only the servers reached through another asset.
      fireEvent.click(within(apps).getByRole('button', { name: 'Also show the application reached through another asset' }));
      expect((apps.querySelector('[data-indirect]') as HTMLElement).textContent)
        .toBe('Through another assetAPP-27 VMware vSphere · Tomcat 9.0.80 · PAR-VM-07 through PAR-ESX-02');
      // The alerts line keeps counting distinct applications, as the server does.
      expect(detail.textContent).not.toContain('in alerts');
    });

    it('says when nothing is directly concerned, and shows no button without indirect rows', async () => {
      const detail = await openDetail({
        ...DETAIL,
        servers: 1,
        applications: 1,
        servers_list: [server('a-2', 'VM-APP-02', 'ESX-01')],
        applications_list: [app('app-1', 'Billing', 'hosted', 'SRV-WEB-01', null)],
      });
      const servers = within(detail).getByTestId('vulnerability-servers');
      expect(servers.textContent).toBe('No server directly concerned.Also show the server reached through another asset');
      expect(within(servers).queryByRole('link')).toBeNull();
      const apps = within(detail).getByTestId('vulnerability-applications');
      expect(within(apps).queryByRole('button')).toBeNull();
      expect(within(apps).getByRole('link', { name: 'Billing' })).toBeTruthy();
    });
  });

  describe('feeds', () => {
    const openDetail = async (detail: VulnerabilityDetail) => {
      getMock.mockImplementation(async (url: string) => {
        if (url === `/vulnerabilities/${CVE}`) return { data: detail } as any;
        throw new Error(`unexpected ${url}`);
      });
      renderPage();
      act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
      return screen.findByTestId('vulnerability-detail');
    };

    it('shows the feeds of each row as badges, and filters them on the server', async () => {
      renderPage();
      const source = column('match_sources');
      expect(source).toMatchObject({ colId: 'source', headerName: 'Source', sortable: false, width: 130 });
      expect(source.defaultHidden).toBe(true);
      expect(source.headerTooltip).toBe('NVD: the US vulnerability database. Publisher: the record the publisher released on CVE.org.');
      expect(await source.filterParams.getValues({})).toEqual([
        { value: 'nvd', label: 'NVD' },
        { value: 'cve_org', label: 'Publisher' },
        { value: 'both', label: 'Both' },
      ]);
      const Source = source.cellRenderer;
      render(
        <ThemeProvider theme={createAppTheme('light')}>
          <Source data={{ ...ROW, match_sources: ['nvd'] }} />
          <Source data={{ ...ROW, match_sources: ['cve_org'] }} />
          <Source data={{ ...ROW, match_sources: ['cve_org', 'nvd'] }} />
          <Source data={ROW} />
        </ThemeProvider>,
      );
      const cells = Array.from(document.querySelectorAll('[data-sources]')) as HTMLElement[];
      expect(cells.map((cell) => cell.textContent)).toEqual(['NVD', 'Publisher', 'NVDPublisher']);
      expect(cells[2].getAttribute('aria-label')).toBe('Source: NVD, Publisher');
      fireEvent.mouseOver(cells[1]);
      expect((await screen.findByRole('tooltip')).textContent).toContain('the record the publisher released on CVE.org');
      // The filter model carries `source`: the export and the change in bulk send it as the list does.
      getMock.mockImplementation(async (url: string) => (url.endsWith('/export') ? { data: new Blob(['x']), headers: {} } : { data: NOTHING_UNVERIFIED }) as any);
      const filters = JSON.stringify({ state: { filterType: 'set', values: ['to_review'] }, source: { filterType: 'set', values: ['cve_org'] } });
      act(() => grid.props!.onListRequestChange({ params: { page: 1, limit: 50, filters }, total: 2 }));
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
      await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities/export', expect.objectContaining({ params: { format: 'csv', language: 'en', filters } })));
      postMock.mockResolvedValue({ data: { rows: 2, cves: 1, changes: 2, as_of: '2026-10-21T08:00:00.000Z' } } as any);
      fireEvent.click(box(ALL_BOX));
      fireEvent.click(screen.getByRole('button', { name: 'Change state (2)' }));
      await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/vulnerabilities/bulk-state', { state: 'handled', all: true, filters: { filters }, dry_run: true }));
    });

    it('marks a score the publisher gave, in the grid and in the panel header', async () => {
      renderPage();
      const Severity = column('severity').cellRenderer;
      const MARK = 'Score released by the publisher: the NVD has not assessed it yet';
      const cells = render(
        <ThemeProvider theme={createAppTheme('dark')}>
          <Severity data={{ ...ROW, score_source: 'cve_org' }} />
          <Severity data={{ ...ROW, score_source: 'nvd' }} />
          <Severity data={{ ...ROW, score_source: null }} />
        </ThemeProvider>,
      );
      expect(screen.getAllByRole('img', { name: MARK })).toHaveLength(1);
      fireEvent.mouseOver(screen.getByRole('img', { name: MARK }));
      expect((await screen.findByRole('tooltip')).textContent).toBe(MARK);
      cells.unmount();
      await openDetail({ ...DETAIL, score_source: 'cve_org' });
      const header = screen.getByRole('heading', { name: CVE }).parentElement as HTMLElement;
      expect(within(header).getByRole('img', { name: MARK })).toBeTruthy();
    });

    it('says how far the NVD went for each status', async () => {
      const cases: Array<[string | null, string]> = [
        ['Analyzed', 'analyzed'], ['Modified', 'analyzed'],
        ['Awaiting Analysis', 'awaiting analysis'], ['Undergoing Analysis', 'awaiting analysis'], ['Received', 'awaiting analysis'],
        ['Deferred', 'not analyzed'], ['Rejected', 'rejected'], [null, 'not linked to this product yet'],
      ];
      for (const [status, text] of cases) {
        await openDetail({ ...DETAIL, nvd_status: status, record: null });
        const feeds = screen.getByTestId('vulnerability-feeds');
        expect(feeds.textContent).toBe(`NVD: ${text} · NVD page`);
        // No record: the second line stays out, and the NVD page is the only link.
        expect(within(feeds).getAllByRole('link').map((link) => link.textContent)).toEqual(['NVD page']);
        cleanup();
      }
    });

    it('names the publisher record, its dates and its CVE.org page', async () => {
      await openDetail({
        ...DETAIL,
        nvd_status: 'Awaiting Analysis',
        record: { assigner: 'apache', published_at: '2026-09-30T10:00:00.000Z', updated_at: '2026-10-02T10:00:00.000Z', state: 'PUBLISHED' },
      });
      const feeds = screen.getByTestId('vulnerability-feeds');
      const published = formatShortDate('2026-09-30T10:00:00.000Z', 'en');
      const updated = formatShortDate('2026-10-02T10:00:00.000Z', 'en');
      expect(feeds.textContent).toContain(`Publisher record: released by apache on ${published}, updated on ${updated} · See on CVE.org`);
      const link = within(feeds).getByRole('link', { name: 'See on CVE.org' });
      expect(link.getAttribute('href')).toBe(`https://www.cve.org/CVERecord?id=${CVE}`);
      expect(link.getAttribute('target')).toBe('_blank');
      cleanup();
      await openDetail({ ...DETAIL, record: { assigner: null, published_at: null, updated_at: null, state: null } });
      expect(screen.getByTestId('vulnerability-feeds').textContent).toContain('Publisher record: available · See on CVE.org');
    });

    it('lists why a version is a row, closed until asked', async () => {
      await openDetail({
        ...DETAIL,
        technologies: [{
          ...DETAIL.technologies[0],
          versions: [{
            ...VERSION_980,
            match_sources: ['cve_org', 'nvd'],
            matches: [
              { source: 'cve_org', vendor: 'Apache Software Foundation', product: 'Apache Tomcat', cpe: null, default_status: 'unaffected',
                versions: [{ version: '9.0.0.M1', status: 'affected', lessThan: null, lessThanOrEqual: '9.0.98', changes: [] }], versions_total: 1 },
              { source: 'nvd', cpe: 'a:apache:tomcat', versions: [{ end: '9.0.99', end_including: false }] },
            ],
          }, VERSION_UNKNOWN],
        }],
      });
      const detail = screen.getByTestId('vulnerability-detail');
      expect(Array.from(detail.querySelectorAll('[data-sources]')).map((node) => node.textContent)).toEqual(['NVDPublisher']);
      const toggle = within(detail).getByRole('button', { name: 'Why this row: 9.0.80' });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(detail.textContent).not.toContain('CPE identifier');
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      const list = document.getElementById(toggle.getAttribute('aria-controls')!) as HTMLElement;
      expect(Array.from(list.querySelectorAll('li')).map((li) => li.textContent)).toEqual([
        'CVE.org: Apache Software Foundation · Apache Tomcat: versions 9.0.0.M1 to 9.0.98 affected; all other versions: not affected',
        'NVD: CPE identifier a:apache:tomcat: versions before 9.0.99',
      ]);
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      // A version from an answer that names no feed shows neither badges nor toggle.
      expect(within(detail).queryByRole('button', { name: /Version not recorded/ })).toBeNull();
    });

    it('shows the fix a vendor announces, its page and its words, as plain text', async () => {
      const vendor = (patch: Record<string, unknown> = {}) => ({
        source: 'kadratis', fixed_version: '9.0.99', fixed_versions: ['9.0.99', '10.1.35'], source_url: 'https://vendor.example/9.0.99',
        quote: '<img src=x onerror=alert(1)> $t(common) {{version}} Fix', ...patch,
      });
      const open = async (matches: any[]) => {
        await openDetail({
          ...DETAIL,
          technologies: [{ ...DETAIL.technologies[0], versions: [{ ...VERSION_980, match_sources: ['kadratis'], matches }] }],
        });
        fireEvent.click(screen.getByRole('button', { name: 'Why this row: 9.0.80' }));
        return screen.getByTestId('vulnerability-detail');
      };
      let detail = await open([vendor()]);
      expect(detail.querySelector('[data-sources]')?.textContent).toBe('Kadratis');
      expect(detail.textContent).toContain('Kadratis: fixed in 9.0.99');
      expect(within(detail).getByRole('link', { name: "Vendor's announcement" }).getAttribute('href')).toBe('https://vendor.example/9.0.99');
      expect(within(detail).getByTestId('vendor-quote').textContent).toBe('<img src=x onerror=alert(1)> $t(common) {{version}} Fix');
      expect(detail.querySelector('img')).toBeNull();
      cleanup();
      detail = await open([vendor({ fixed_version: null, source_url: 'javascript:alert(1)' })]);
      expect(detail.textContent).toContain('Kadratis: fixed in 9.0.99, 10.1.35');
      expect(within(detail).queryByRole('link', { name: "Vendor's announcement" })).toBeNull();
      cleanup();
      detail = await open([vendor({ fixed_version: null, next_fixed_version: '9.0.99' })]);
      expect(detail.textContent).toContain('Kadratis: fixed from 9.0.99. Your version, 9.0.80, is older.');
      cleanup();
      detail = await open([vendor({ fixed_version: null, next_fixed_version: '10.1.35' })]);
      expect(detail.textContent).toContain('Kadratis: fixed in 9.0.99 and from 10.1.35. Your version, 9.0.80, is between the two.');
    });

    it('offers the Kadratis source in the filter where the feed exists', async () => {
      const usual = getMock.getMockImplementation()!;
      getMock.mockImplementation(async (url: string, ...rest: any[]) => (url === '/vulnerabilities/sources'
        ? { data: { items: [{ source: 'kadratis', last_success_at: null, last_attempt_at: null, failing: false, enabled: true }] } } as any
        : (usual as any)(url, ...rest)));
      renderPage();
      await waitFor(async () => expect(await column('match_sources').filterParams.getValues({})).toEqual([
        { value: 'nvd', label: 'NVD' }, { value: 'cve_org', label: 'Publisher' }, { value: 'kadratis', label: 'Kadratis' }, { value: 'both', label: 'NVD and publisher' },
      ]));
    });

    it('says when each feed was read, and warns on a failed or old read', async () => {
      const at = (iso: string) => {
        const date = new Date(iso);
        return `${formatShortDate(date, 'en')} at ${new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit' }).format(date)}`;
      };
      const item = (entry: Record<string, unknown>) => ({ source: 'nvd', last_success_at: null, last_attempt_at: null, failing: false, enabled: true, ...entry }) as any;
      const line = (items: any[], dark = false) => {
        const view = render(<ThemeProvider theme={createAppTheme(dark ? 'dark' : 'light')}><FeedAge items={items} failed={items.length === 0} /></ThemeProvider>);
        const node = screen.queryByTestId('vulnerability-feed-age');
        const hint = node?.querySelector('[role="img"]')?.getAttribute('aria-label');
        return { node, hint, view };
      };
      const NVD = '2026-10-21T02:20:00.000Z';
      const ORG = '2026-10-21T02:21:00.000Z';
      let shown = line([item({ last_success_at: NVD }), item({ source: 'cve_org', last_success_at: ORG })]);
      expect(shown.hint).toBe(`Data read:\nNVD on ${at(NVD)}\nPublishers (CVE.org) on ${at(ORG)}`);
      expect(shown.node!.textContent, 'the dates stay in the tooltip').toBe('');
      expect(shown.node!.querySelector('[data-feed-warning]')).toBeNull();
      shown.view.unmount();
      // A feed that is off is left out; one never read says so.
      shown = line([item({ last_success_at: NVD }), item({ source: 'cve_org', enabled: false, last_success_at: ORG })]);
      expect(shown.hint).toBe(`Data read:\nNVD on ${at(NVD)}`);
      shown.view.unmount();
      shown = line([item({ last_success_at: NVD }), item({ source: 'cve_org' })]);
      expect(shown.hint).toBe(`Data read:\nNVD on ${at(NVD)}\nPublishers (CVE.org) not read yet`);
      shown.view.unmount();
      // Both off: no line.
      shown = line([item({ enabled: false }), item({ source: 'cve_org', enabled: false })]);
      expect(shown.node).toBeNull();
      shown.view.unmount();
      // More than three days, then a failed last read, in the warning color beside the icon.
      shown = line([item({ last_success_at: NVD }), item({ source: 'cve_org', last_success_at: '2026-10-16T07:00:00.000Z', warning: { state: 'stale', days: 5 } })]);
      const stale = shown.node!.querySelector('[data-feed-warning]') as HTMLElement;
      expect(stale.textContent).toBe('CVE.org has not been read for 5 days');
      expect(stale.querySelector('svg')).toBeTruthy();
      expect(getComputedStyle(stale).color).toBe('rgb(180, 83, 9)');
      expect(shown.hint).toMatch(/^CVE\.org has not been read for 5 days\nData read:/);
      shown.view.unmount();
      shown = line([item({ last_success_at: NVD }), item({ source: 'cve_org', last_success_at: ORG, failing: true, warning: { state: 'failing', days: 0 } })], true);
      const failing = shown.node!.querySelector('[data-feed-warning]') as HTMLElement;
      expect(failing.textContent).toBe('The last read of CVE.org failed');
      expect(getComputedStyle(failing).color).toBe('rgb(240, 168, 48)');
      shown.view.unmount();
      // Several warnings: their number, and each of them in the tooltip.
      shown = line([item({ last_success_at: NVD, warning: { state: 'failing', days: 0 } }), item({ source: 'cve_org', last_success_at: ORG, warning: { state: 'failing', days: 0 } })]);
      expect(shown.node!.textContent).toBe('2 sources to check');
      expect(shown.hint).toMatch(/^The last read of the NVD failed\nThe last read of CVE\.org failed\nData read:/);
      shown.view.unmount();
      // Their state itself could not be read.
      shown = line([]);
      expect([shown.node!.textContent, shown.hint]).toEqual(['State of the sources unavailable', undefined]);
      shown.view.unmount();
    });

    it('reads the feeds once on the page, and says when that read fails', async () => {
      getMock.mockImplementation(async (url: string) => {
        if (url === '/vulnerabilities/sources') {
          return { data: { items: [
            { source: 'nvd', last_success_at: new Date().toISOString(), last_attempt_at: null, failing: false, enabled: true },
            { source: 'cve_org', last_success_at: null, last_attempt_at: null, failing: false, enabled: true },
          ], signals: [
            { source: 'cisa_kev', last_success_at: '2026-10-21T02:22:00.000Z', last_attempt_at: null, failing: false, enabled: true, score_date: null },
            { source: 'eu_kev', last_success_at: '2026-10-21T02:22:00.000Z', last_attempt_at: null, failing: false, enabled: false, score_date: null },
            { source: 'epss', last_success_at: '2026-10-21T03:00:00.000Z', last_attempt_at: null, failing: false, enabled: true, score_date: '2026-10-19' },
            { source: 'euvd', last_success_at: null, last_attempt_at: null, failing: false, enabled: true, score_date: null },
          ] } } as any;
        }
        throw new Error(`unexpected ${url}`);
      });
      renderPage();
      const age = (await screen.findByTestId('vulnerability-feed-age')).querySelector('[role="img"]')?.getAttribute('aria-label') ?? '';
      expect(age).toContain('Publishers (CVE.org) not read yet');
      expect(age).toContain('CISA KEV on');
      expect(age).toContain('EPSS scores of');
      expect(age).toContain('EUVD not read yet');
      expect(age).not.toContain('EU KEV');
      cleanup();
      getMock.mockRejectedValue(new Error('down'));
      renderPage();
      await waitFor(() => expect(getMock).toHaveBeenCalledWith('/vulnerabilities/sources'));
      expect(await screen.findByText('State of the sources unavailable')).toBeInTheDocument();
    });
  });

  describe('a handled vulnerability back to review', () => {
    const open = async (version: Record<string, unknown>) => {
      getMock.mockImplementation(async (url: string) => (url === `/vulnerabilities/${CVE}`
        ? { data: { ...DETAIL, technologies: [{ ...DETAIL.technologies[0], versions: [{ ...VERSION_980, ...version }] }] } }
        : { data: { items: [] } }) as any);
      renderPage();
      act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
      await screen.findByLabelText('Note on 9.0.80');
    };

    it('says when and for which versions', async () => {
      const at = '2026-12-27T02:00:00.000Z';
      await open({ state_changed_at: at, reopened_for: ['13.2.1', null] });
      expect(screen.getByTestId('vulnerability-reopened').textContent)
        .toBe(`Back to review on ${formatShortDate(at, 'en')}, newly concerned: 13.2.1, 9.0.80`);
    });

    it('says nothing when a person chose the state', async () => {
      await open({ state_changed_at: '2026-12-27T02:00:00.000Z', reopened_for: null });
      expect(screen.queryByTestId('vulnerability-reopened')).toBeNull();
    });
  });

  describe('the verdict of the matching', () => {
    const verdict = (extra: Record<string, unknown>) => ({ ...VERSION_980, matching: true, verdict_source: 'nvd' as const, verdict_at: '2026-12-27T02:00:00.000Z', verdict_fixed_version: null, ...extra });
    const day = () => formatShortDate('2026-12-27T02:00:00.000Z', 'en');
    const openPanel = async (version: Record<string, unknown>) => {
      getMock.mockImplementation(async (url: string) => {
        if (url === `/vulnerabilities/${CVE}`) return { data: { ...DETAIL, technologies: [{ ...DETAIL.technologies[0], versions: [version] }] } } as any;
        return { data: { items: [] } } as any;
      });
      renderPage();
      act(() => grid.props!.onCellClicked({ data: ROW, column: { getColId: () => 'cve_id' } }));
      return (await screen.findByTestId('vulnerability-verdict')).textContent;
    };
    const matches = [
      { source: 'cve_org', vendor: 'Apache', product: 'Tomcat', cpe: null, container: 'cna', default_status: null, versions: [{ version: '9.0.0', status: 'affected', lessThan: '9.0.79', lessThanOrEqual: null }], versions_total: 1 },
      { source: 'nvd', cpe: 'a:apache:tomcat', versions: [{ end: '9.0.85', end_including: false }] },
    ];

    it('says who ruled a row out, when and the fix, on a quiet line without badges', async () => {
      const text = await openPanel(verdict({ matching: false, verdict_source: 'cve_org', verdict_fixed_version: '9.0.79', match_sources: ['nvd'], matches }));
      expect(text).toBe(`Ruled out by CVE.org on ${day()}: fixed in 9.0.79`);
      expect(document.querySelector('[data-sources]')).toBeNull();
    });

    it('says that a version is older than the first fix the vendor names', async () => {
      const text = await openPanel(verdict({ match_basis: 'version_not_comparable', match_sources: ['kadratis'], verdict_source: 'kadratis', verdict_fixed_version: '10.1.35' }));
      expect(text).toBe(`To confirm since ${day()}: fixed from 10.1.35, and this version is older`);
      cleanup();
      expect(await openPanel(verdict({ match_basis: 'version_not_comparable', match_sources: ['kadratis'], verdict_source: 'kadratis', verdict_fixed_version: null })))
        .toBe(`To confirm since ${day()}: the vendor's announcements do not say whether this version has the fix`);
    });

    it('says the month of the Windows update that fixed a vulnerability no source bounds', async () => {
      const text = await openPanel(verdict({ matching: false, verdict_source: 'cve_org', verdict_fixed_version: '10.0.17763.1577', verdict_update_month: '2019-05', match_sources: ['nvd'], matches: [] }));
      expect(text).toBe(`Ruled out on ${day()}. Microsoft fixed it in its update of May 2019; the installed build is more recent.`);
    });

    it('opens both readings when the sources disagree', async () => {
      const text = await openPanel(verdict({ match_basis: 'sources_disagree', match_sources: ['nvd'], matches }));
      expect(text).toBe(`To confirm since ${day()}: concerned according to the NVD, CVE.org says it is not`);
      expect(screen.getByRole('button', { name: 'Why this row: 9.0.80' })).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText(/^NVD: .*versions before 9\.0\.85/)).toBeInTheDocument();
      expect(screen.getByText(/^CVE\.org: .*9\.0\.79/)).toBeInTheDocument();
    });

    it('names the source that rules a disputed row out, and none when the list cannot tell', async () => {
      const vendor = { source: 'kadratis', fixed_versions: ['9.0.79'], fixed_version: '9.0.79', next_fixed_version: null, quote: 'Fixed in 9.0.79', source_url: null };
      expect(await openPanel(verdict({ match_basis: 'sources_disagree', match_sources: ['nvd'], matches: [matches[1], vendor] })))
        .toBe(`To confirm since ${day()}: concerned according to the NVD, Kadratis says it is not`);
      const reason = (sources: string[], kadratisShown: boolean) => {
        const { container, unmount } = render(<ThemeProvider theme={createAppTheme('light')}><MatchCell row={{ ...ROW, ...verdict({ match_basis: 'sources_disagree', match_sources: sources }) } as any} kadratisShown={kadratisShown} /></ThemeProvider>);
        const text = container.querySelector('[data-match]')!.getAttribute('aria-description');
        unmount();
        return text;
      };
      expect(reason(['nvd'], false)).toContain('CVE.org says it is not');
      expect(reason(['nvd', 'cve_org'], true)).toContain('Kadratis says it is not');
      expect(reason(['nvd'], true)).toBe(`To confirm since ${day()}: concerned according to the NVD, another source says it is not`);
    });

    const missing = { match_basis: 'version_in_range', verdict_fixed_version: '9.0.85', may_be_fixed: true };
    const where = { on: 'assets', names: ['SRV-A', 'SRV-B', 'SRV-C'], total: 5 };
    const missingHint = 'The exact number is missing on SRV-A, SRV-B, SRV-C and 2 more. The fix (9.0.85) may already be there: enter the number to know.';

    it('marks in the panel a version whose missing exact number may settle it, beside its fix', async () => {
      expect(await openPanel(verdict({ ...missing, without_number: where }))).toBe(`Concerned according to the NVD, since ${day()}: fixed in 9.0.85`);
      expect(screen.getByText('Exact number unknown')).toHaveAttribute('aria-description', missingHint);
      cleanup();
      // Whoever may not read the records that lack it is told no name.
      await openPanel(verdict({ ...missing, without_number: null }));
      expect(screen.getByText('Exact number unknown').getAttribute('aria-description')).toMatch(/^The exact number is missing on some records\./);
      cleanup();
      await openPanel(verdict({ ...missing, may_be_fixed: false }));
      expect(screen.queryByText('Exact number unknown')).toBeNull();
    });

    it('marks it in the list too, in the Match column and beside the version', () => {
      renderPage();
      const show = (cell: React.ReactNode) => render(<ThemeProvider theme={createAppTheme('dark')}>{cell}</ThemeProvider>);
      const Version = column('version').cellRenderer;
      const data = (extra: Record<string, unknown>) => ({ ...ROW, version: '9.0', ...verdict({ ...missing, without_number: where, ...extra }), id: 'row-1' });
      const certain = show(column('match_basis').cellRenderer({ data: data({}) }));
      expect(certain.container.textContent).toBe('Exact number unknown');
      expect(certain.container.querySelector('[data-match]')!.getAttribute('aria-description')).toBe(`Concerned according to the NVD, since ${day()}: fixed in 9.0.85\n${missingHint}`);
      certain.unmount();
      const beside = show(<Version data={data({})} />);
      expect(beside.container.querySelector('[data-doubt="may_be_fixed"]')).toHaveAttribute('aria-label', missingHint);
      beside.unmount();
      // The sources disagree as well: that is the label, and both reasons show on hover.
      const both = show(column('match_basis').cellRenderer({ data: data({ match_basis: 'sources_disagree' }) }));
      expect(both.container.textContent).toBe('Sources disagree');
      expect(both.container.querySelector('[data-match]')!.getAttribute('aria-description')).toContain(missingHint);
      expect(filterModelFromSearch('?match=may_be_fixed').match).toEqual({ filterType: 'set', values: ['may_be_fixed'] });
    });

    it('shows the match in the list, filters on it, and mutes a row that no longer matches', async () => {
      renderPage();
      const match = column('match_basis');
      expect(match.colId).toBe('match');
      const values = await match.filterParams.getValues({});
      expect(values.map((option: any) => option.label)).toEqual([
        'Concerned', 'To confirm: the sources disagree', 'To confirm: version not comparable', 'Potentially concerned', 'Exact number unknown', 'Ruled out', 'No longer matches',
      ]);
      const cell = (extra: Record<string, unknown>) => {
        const { container, unmount } = render(<ThemeProvider theme={createAppTheme('light')}>{match.cellRenderer({ data: { ...ROW, ...verdict(extra), id: 'row-1' } })}</ThemeProvider>);
        const text = container.textContent;
        unmount();
        return text;
      };
      // A short label that fits the column; the full reason on hover.
      expect(cell({ match_basis: 'sources_disagree' })).toBe('Sources disagree');
      expect(cell({ match_basis: 'version_not_comparable' })).toBe('To confirm');
      expect(cell({ match_basis: 'version_unknown' })).toBe('Potential');
      // A certain row says nothing.
      expect(cell({ match_basis: 'version_in_range' })).toBe('');
      const { container } = render(<ThemeProvider theme={createAppTheme('light')}>{match.cellRenderer({ data: { ...ROW, ...verdict({ match_basis: 'sources_disagree' }), id: 'row-1' } })}</ThemeProvider>);
      expect(container.querySelector('[data-match]')).toHaveAttribute('aria-description', `To confirm since ${day()}: concerned according to the NVD, CVE.org says it is not`);
      // The column comes last: a mark beside the version says it without scrolling, with the same reason.
      const doubt = (extra: Record<string, unknown>) => {
        const Version = column('version').cellRenderer;
        const { container: at, unmount } = render(<ThemeProvider theme={createAppTheme('light')}><Version data={{ ...ROW, version: '9.0', ...verdict(extra) }} /></ThemeProvider>);
        const mark = at.querySelector('[data-doubt]')?.getAttribute('aria-label') ?? null;
        unmount();
        return mark;
      };
      expect(doubt({ match_basis: 'sources_disagree' })).toBe(`To confirm since ${day()}: concerned according to the NVD, CVE.org says it is not`);
      expect(doubt({ match_basis: 'version_not_comparable' })).toContain('To confirm');
      expect(doubt({ match_basis: 'version_in_range' })).toBeNull();
      expect(doubt({ match_basis: 'sources_disagree', matching: false })).toBeNull();
      expect(cell({ matching: false })).toBe('Ruled out');
      expect(cell({ matching: false, verdict_source: null })).toBe('No longer matches');
      expect(grid.props!.getRowClass({ data: { ...ROW, matching: false } })).toBe('vulnerability-row-muted');
      expect(grid.props!.getRowClass({ data: ROW })).toBeUndefined();
      expect(filterModelFromSearch('?match=ruled_out').match).toEqual({ filterType: 'set', values: ['ruled_out'] });
    });
  });
});
