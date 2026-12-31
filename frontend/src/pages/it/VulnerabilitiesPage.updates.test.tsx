import '../../i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import VulnerabilitiesPage from './VulnerabilitiesPage';

// The "To update" view of the vulnerabilities page (lot V4b).

vi.mock('../../api', () => ({ default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { vulnerabilityFeed: true } } }) }));
const downloads = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock('../../utils/downloadBlob', async (original) => ({
  ...(await original<object>()),
  downloadBlob: (_blob: Blob, name: string) => { downloads.names.push(name); },
}));
const grid = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: Record<string, any>) => { grid.props = props; return null; },
}));

const getMock = vi.mocked(api.get);
const CVE = 'CVE-2026-1001';
const UPDATE = {
  id: '["tech-1","v-90","9.0.80"]',
  technology: { id: 'tech-1', reference: 'TEC-1', name: 'Tomcat' },
  technology_version_id: 'v-90', version: '9.0', installed_version: '9.0.80', support_end: '2027-03-31',
  target: { version: '9.0', technology_version_id: 'v-90', number: '9.0.121', support_end: '2027-03-31', same_version: true },
  reason: null, action: 'update', may_be_fixed: false,
  next: { version: '11.0', technology_version_id: 'v-11', number: '11.0.23', support_end: null, closed: 2 },
  servers: 2, server_names: ['SRV-WEB-01', 'SRV-WEB-02'], applications: 1, application_names: [{ name: 'Portal', critical: true, external_facing: true }], applications_hidden: 1,
  open: { total: 6, exploited: 1, severe: 4 }, closed: { total: 3, exploited: 1, severe: 2 }, to_confirm: 1, left: 2,
};
const cve = (n: number) => ({ cve_id: `CVE-2026-${n}`, severity: 'high', cvss_score: 8, exploited: false });
const UPDATE_DETAIL = {
  ...UPDATE,
  servers_list: [{ id: 'a-1', name: 'SRV-WEB-01', reference: 'AST-1' }, { id: 'a-2', name: 'SRV-WEB-02', reference: 'AST-2' }],
  applications_list: [{ id: 'app-1', name: 'Portal', reference: 'APP-1', critical: true, external_facing: true }],
  cves: { closed: [{ ...cve(1001), exploited: true }, cve(1002), cve(1003)], to_confirm: [cve(1004)], left: [cve(1005), cve(1006)] },
};
const PACKAGE = {
  ...UPDATE, id: 'package:0b1c', technology: null, technology_version_id: null, version: null, installed_version: '3.0.13-0ubuntu3.4', support_end: null,
  package: { release: 'Ubuntu 24.04', name: 'openssl', packages: ['libssl3t64', 'openssl'], kernel: false, reasons: ['several_fixes'], reserved: { total: 2, exploited: 0, severe: 1, version: '3.0.13-0ubuntu3.18+esm1' } },
  target: { version: '3.0.13-0ubuntu3.18', technology_version_id: null, number: '3.0.13-0ubuntu3.18', support_end: null, same_version: true },
  next: null, servers: 12, open: { total: 9, exploited: 1, severe: 4 }, closed: { total: 6, exploited: 1, severe: 4 }, to_confirm: 1, left: 2,
};
const CVE_DETAIL = {
  cve_id: CVE, summary: 'Spec', cvss_score: 8, severity: 'high', cvss_version: '3.1', published_at: '2026-09-30T00:00:00.000Z',
  technologies: [], servers: 0, applications: 0, cvss_vector: null, reference_urls: [], servers_list: [], applications_list: [],
};
const SEVERITY = { severity: { filterType: 'set', values: ['critical'] } };
const EPSS = { epss: { filterType: 'number', type: 'greaterThanOrEqual', filter: 0.5 } };
const VIEW = '/it/vulnerabilities?view=updates';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}
const themed = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ThemeProvider theme={createAppTheme('light')}>{node}</ThemeProvider></QueryClientProvider>;
function renderPage(path = VIEW) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(themed(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><VulnerabilitiesPage /><LocationProbe /></MemoryRouter>
    </QueryClientProvider>,
  ));
}
const column = (id: string) => (grid.props!.columns as any[]).find((col) => (col.colId ?? col.field) === id);
function textOf(node: React.ReactNode): string | null {
  const drawn = render(themed(<div data-testid="drawn">{node}</div>));
  const text = drawn.getByTestId('drawn').textContent;
  drawn.unmount();
  return text;
}
const cell = (id: string, row: unknown = UPDATE) => {
  const { cellRenderer: Renderer, valueGetter, valueFormatter = ({ value }: any) => value } = column(id);
  return textOf(Renderer ? <Renderer data={row} value={valueGetter?.({ data: row })} /> : valueFormatter({ value: valueGetter({ data: row }) }));
};
const NONE = { total: 0, items: [] };
const NOT_VERIFIED = {
  software: { total: 14, items: [{ id: 't-9', kind: 'technology', name: 'Ansible', reference: 'TEC-9', applications: [] }, { id: 't-8', kind: 'application', name: 'Grafana', reference: null, applications: [{ id: 'a-4', reference: 'APP-4', name: 'Watch' }] }] },
  search_failed: { total: 1, items: [{ id: 't-7', kind: 'technology', name: 'Valkey', reference: 'TEC-7', applications: [] }] },
  applications_to_identify: { total: 2, items: [{ id: 'a-5', name: 'Confluence', reference: 'APP-5' }] },
  servers_without_system: { total: 3, items: [{ id: 'a-9', name: 'VM-9', reference: 'AST-9' }] },
  windows_servers: { total: 10, items: [{ id: 'a-7', name: 'WIN-7', reference: 'AST-7' }] },
  linux_servers: { total: 2, items: [{ id: 'a-8', name: 'LNX-8', reference: null, why: { state: 'no_inventory', release: null } }] },
  containers: { total: 1, items: [{ id: 'c-1', name: 'nginx', version: '1.27', application: { id: 'a-4', name: 'Watch', reference: 'APP-4' }, why: { state: 'not_examined', reason: 'incomplete_advisories', release: 'SUSE Linux Enterprise Server 16' } }] },
  devices: {
    total: 3, cves: 118, exploited: 7,
    items: [
      { id: 'a-15', name: 'FW-15', reference: 'AST-15', system: { id: 't-11', name: 'FortiOS', reference: 'TEC-11' }, version: '7.4', number: null },
      { id: 'a-16', name: 'FW-16', reference: 'AST-16', system: { id: 't-11', name: 'FortiOS', reference: 'TEC-11' }, version: '7.4', number: null },
      { id: 'a-17', name: 'EDGE-17', reference: 'AST-17', system: { id: 't-12', name: 'PAN-OS', reference: 'TEC-12' }, version: null, number: null },
    ],
  },
};
const listed = (filters: object, total = 1) => act(() => grid.props!.onListRequestChange({
  params: { page: 1, limit: 50, sort: 'exploited:DESC', filters: JSON.stringify(filters), alerts: 'included' }, total,
}));

describe('VulnerabilitiesPage, the updates to make', () => {
  beforeEach(() => {
    grid.props = null;
    downloads.names = [];
    getMock.mockReset();
    getMock.mockImplementation(async (url: string) => {
      if (url === '/vulnerabilities/updates/detail') return { data: UPDATE_DETAIL } as any;
      if (url === `/vulnerabilities/${CVE}`) return { data: CVE_DETAIL } as any;
      if (url === '/vulnerabilities/not-verified') return { data: { software: NONE, search_failed: NONE, applications_to_identify: NONE, servers_without_system: NONE, windows_servers: NONE, linux_servers: NONE, containers: NONE, devices: { ...NONE, cves: 0, exploited: 0 } } } as any;
      if (url === '/vulnerabilities/updates/export') return { data: new Blob(['x']), headers: {} } as any;
      return { data: { items: [] } } as any;
    });
  });

  it('is a view of the page, kept in the address, with the filters of the page', async () => {
    const filters = { ...SEVERITY, state: { filterType: 'set', values: ['handled'] } };
    renderPage('/it/vulnerabilities?alerts=all&exploited=1');
    act(() => grid.props!.onGridApiReady({ getFilterModel: () => filters }));
    expect(grid.props!.endpoint).toBe('/vulnerabilities');
    expect(screen.getByRole('tab', { name: 'Vulnerabilities' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'To update' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities/updates'));
    const address = new URLSearchParams(screen.getByTestId('location').textContent!);
    expect([address.get('view'), address.get('alerts'), address.get('exploited')]).toEqual(['updates', 'all', '1']);
    expect(grid.props!.initialState.filter.filterModel).toEqual(filters);
    // What is in the alerts only, whatever the other view shows.
    expect(grid.props!.extraParams).toEqual({ alerts: 'included', exploited: 'yes' });
    for (const id of ['technology', 'version', 'severity', 'exploited', 'asset', 'application']) expect(column(id).filter, id).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Vulnerabilities' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities'));
    expect(grid.props!.extraParams).toEqual({ alerts: 'all', exploited: 'yes' });
    expect(grid.props!.initialState.filter.filterModel).toEqual(filters);
  });

  it('keeps the critical applications and those open to the Internet, both views alike', async () => {
    renderPage('/it/vulnerabilities?view=updates&application_marks=critical,unknown');
    expect([grid.props!.extraParams, grid.props!.extraNarrows]).toEqual([{ alerts: 'included', application_marks: 'critical' }, true]);
    const toolbar = render(themed(grid.props!.toolbarExtras));
    const field = screen.getByRole('combobox', { name: 'Applications' });
    expect(field).toHaveTextContent('Critical');
    fireEvent.mouseDown(field);
    fireEvent.click(await screen.findByRole('option', { name: 'Open to the Internet' }));
    await waitFor(() => expect(grid.props!.extraParams).toEqual({ alerts: 'included', application_marks: 'critical,external_facing' }));
    expect(new URLSearchParams(screen.getByTestId('location').textContent!.split('?')[1]).get('application_marks')).toBe('critical,external_facing');
    toolbar.unmount();
    fireEvent.click(screen.getByRole('tab', { name: 'Vulnerabilities' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities'));
    expect([grid.props!.extraParams, grid.props!.extraNarrows]).toEqual([{ alerts: 'included', application_marks: 'critical,external_facing' }, true]);
    await column('version').filterParams.getValues({ context: { getQueryState: () => ({ filters: {} }) } });
    expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', expect.objectContaining({ params: { fields: 'version', alerts: 'included', application_marks: 'critical,external_facing' } }));
    act(() => grid.props!.onResetFilters());
    await waitFor(() => expect(grid.props!.extraParams).toEqual({ alerts: 'included' }));
    expect(screen.getByTestId('location')).not.toHaveTextContent('application_marks');
  });

  it('says the version installed, the version to move to and what it closes, in the order of the server', () => {
    renderPage();
    expect((grid.props!.columns as any[]).every((col) => col.sortable === false)).toBe(true);
    expect(['technology', 'version', 'target', 'closed', 'exploited', 'severity', 'to_confirm', 'left', 'asset', 'application'].map((id) => cell(id)))
      .toEqual(['Tomcat', '9.0.80', '9.0.121', '3', '1', '2 of 4', '1', '2', 'SRV-WEB-01+ 1', 'PortalCritical+ 1']);
    // Orange, as on a record: exploited, critical and high.
    for (const [id, orange] of [['exploited', true], ['severity', true], ['to_confirm', false]] as const) {
      const { cellRenderer: Renderer, valueGetter } = column(id);
      const drawn = render(themed(<Renderer data={UPDATE} value={valueGetter({ data: UPDATE })} />));
      expect(!!drawn.container.querySelector('[data-attention]'), id).toBe(orange);
      drawn.unmount();
    }
    const build = { ...UPDATE, version: '2022', installed_version: '10.0.20348.2000', target: { ...UPDATE.target, version: '2022', number: '10.0.20348.6019' } };
    expect([cell('version', build), cell('target', build)]).toEqual(['10.0.20348.2000 (2022)', '10.0.20348.6019']);
    const other = { ...UPDATE, installed_version: null, target: { ...UPDATE.target, version: '10.1', number: '10.1.57', same_version: false } };
    expect([cell('version', other), cell('target', other)]).toEqual(['9.0', 'Move to 10.1.57']);
    // A number that does not begin with its version leaves it beside.
    expect(cell('target', { ...other, target: { ...other.target!, version: '2022', number: '16.0.4155' } })).toBe('Move to 2022 (16.0.4155)');
    const none = { ...UPDATE, target: null, reason: 'no_fix', action: 'none', next: null, closed: { total: 0, exploited: 0, severe: 0 } };
    expect([cell('target', none), cell('closed', none), cell('exploited', none)]).toEqual(['No fix named', '', '0 of 1']);
    expect(cell('target', { ...none, reason: 'version_unknown' })).toBe('Version not recorded');
    // The total row: its text alone.
    const total = { technology: 'Total: 49 rows' };
    expect((grid.props!.columns as any[]).filter((col) => !col.defaultHidden).map((col) => cell(col.colId, total)).join('')).toBe('Total: 49 rows');
    expect(cell('closed', build)).toBe('3');
    expect(cell('closed', { ...build, closed: { total: 5357, exploited: 66, severe: 3933 } })).toBe('5,357');
    expect(grid.props!.rowCountText({ total: 49, cves: 5376, cves_closed: 5012, cves_partly_closed: 40, cves_not_closed: 324 })).toBe('Total: 49 rows');
    // The exact number would settle it.
    const Installed = column('version').cellRenderer;
    const marked = render(themed(<Installed data={{ ...UPDATE, may_be_fixed: true }} value="9.0" />));
    expect(marked.container.querySelector('[data-unknown-number]')).toHaveAttribute('aria-label', 'Exact number unknown: the fix may already be installed');
    marked.unmount();
  });

  it('says beside the total that technologies wait for their vulnerabilities, and reads the list again at the end', async () => {
    vi.useFakeTimers();
    try {
      const reads = () => getMock.mock.calls.filter(([url]) => url === '/vulnerabilities/searching').length;
      let technologies = 12;
      const answer = getMock.getMockImplementation()!;
      getMock.mockImplementation(async (url: string) => (url === '/vulnerabilities/searching' ? { data: { technologies } } as any : answer(url)));
      const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      const listAnswer = (searching: object) => act(() => grid.props!.onListAnswer({ total: 49, searching }));
      for (const [path, said] of [[VIEW, { total: 49, cves: 60, cves_closed: 50 }], ['/it/vulnerabilities?view=list', { total: 49, cves: 60 }]] as const) {
        technologies = 12;
        const page = renderPage(path);
        await wait(0);
        const total = () => grid.props!.rowCountText(said) as string;
        const alone = total();
        const before = reads();
        const { refreshKey } = grid.props!;
        // Nothing waits: nothing is said, and nothing is asked.
        listAnswer({ technologies: 0 });
        await wait(120_000);
        expect([total(), reads() - before], path).toEqual([alone, 0]);

        listAnswer({ technologies: 12 });
        expect(total()).toBe(`${alone} · Search in progress for 12 software products: the list is incomplete.`);
        technologies = 1;
        await wait(5_100);
        expect(total()).toBe(`${alone} · Search in progress for 1 software product: the list is incomplete.`);
        // A minute later it is read less often.
        await wait(55_000);
        expect(reads() - before).toBe(12);
        await wait(25_000);
        expect(reads() - before).toBe(12);
        expect(grid.props!.refreshKey).toBe(refreshKey);
        technologies = 0;
        await wait(10_000);
        expect([total(), reads() - before, grid.props!.refreshKey]).toEqual([alone, 13, refreshKey + 1]);
        listAnswer({ technologies: 0 });
        await wait(120_000);
        expect([total(), reads() - before, grid.props!.refreshKey]).toEqual([alone, 13, refreshKey + 1]);
        // The Linux packages are in the updates alone.
        listAnswer({ technologies: 0, packages: true });
        expect(total()).toBe(path === VIEW ? `${alone} · Search in progress for the Linux packages: the list is incomplete.` : alone);
        listAnswer({ technologies: 2, packages: true });
        expect(total()).toBe(`${alone} · Search in progress for 2 software products${path === VIEW ? ' and the Linux packages' : ''}: the list is incomplete.`);
        page.unmount();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows every default column beside the open menu on a 1440-pixel screen', () => {
    renderPage();
    const shown = (grid.props!.columns as any[]).filter((col) => !col.defaultHidden);
    expect(shown.map((col) => col.colId)).toEqual(['technology', 'version', 'target', 'exploited', 'severity', 'asset', 'application', 'support_end']);
    // One choice away, and in the panel.
    for (const id of ['closed', 'to_confirm', 'left']) expect(column(id), id).toMatchObject({ defaultHidden: true });
    expect(column('left').suppressColumnsToolPanel).toBeFalsy();
    expect(shown.reduce((total, col) => total + (col.width ?? col.minWidth), 0)).toBeLessThanOrEqual(1180);
    // Five digits and their separator: 46 pixels, and 24 of margins.
    for (const col of shown.filter(({ type }) => type === 'rightAligned')) expect(col.width, col.colId).toBeGreaterThanOrEqual(72);
  });

  it('says what the figures leave out: the vulnerabilities of the new version, and the fix of a distribution', async () => {
    const LIMIT = 'Vulnerabilities known only in the new version are not counted.';
    const PACKAGE = /update it from its repository first/;
    renderPage();
    expect(column('target').headerTooltip).toBe(LIMIT);
    const hint = (installed_version: string | null, more = {}) => {
      const Renderer = column('target').cellRenderer;
      const drawn = render(themed(<div data-testid="drawn"><Renderer data={{ ...UPDATE, installed_version, ...more }} /></div>));
      const text = drawn.getByTestId('drawn').querySelector('[aria-description]')?.getAttribute('aria-description') ?? '';
      drawn.unmount();
      return text;
    };
    const packaged = { from_package: true, target: { ...UPDATE.target, version: '10.1', number: '10.1.57', same_version: false } };
    expect(hint('9.0.80-2ubuntu7', packaged)).toMatch(PACKAGE);
    expect(hint('9.0.80-2ubuntu7', packaged)).toContain('Fixed by the publisher in 10.1 (10.1.57).');
    expect(hint('9.0.80-2ubuntu7', packaged)).not.toContain('Another version');
    expect(cell('target', { ...UPDATE, ...packaged })).toBe('Update the package');
    expect(hint('9.0.80-2ubuntu7', { from_package: true, target: null, reason: 'no_fix' })).toMatch(PACKAGE);
    expect(cell('target', { ...UPDATE, from_package: true, target: null, reason: 'no_fix' })).toBe('No fix named');
    for (const number of [null, '9.0.80', '10.0.20348.2000']) expect(hint(number), String(number)).toBe('');

    listed(SEVERITY);
    act(() => grid.props!.onCellClicked({ data: UPDATE }));
    expect(await screen.findByText(LIMIT)).toBeInTheDocument();
    expect(screen.queryByText(PACKAGE)).toBeNull();
    getMock.mockResolvedValue({ data: { ...UPDATE_DETAIL, id: 'package', from_package: true } } as any);
    act(() => grid.props!.onCellClicked({ data: { ...UPDATE, id: 'package', from_package: true } }));
    expect(await screen.findByText(PACKAGE)).toBeInTheDocument();
    // What the repository brings is not known: no number is said to be closed, and why is said once.
    expect(screen.getByTestId('update-summary')).toHaveTextContent(/^6 open vulnerabilities/);
    expect(screen.queryByText(/Closes 3/)).toBeNull();
    expect(screen.queryByText(/The sources do not clearly say/)).toBeNull();
  });

  it('asks for the version, or for the product, when nothing can be compared', async () => {
    renderPage();
    const open = async (more: object) => {
      const row = { ...UPDATE, target: null, next: null, installed_version: null, action: 'none', closed: { total: 0, exploited: 0, severe: 0 }, to_confirm: 6, left: 0, ...more };
      getMock.mockImplementation(async (url: string) => ({ data: url === '/vulnerabilities/updates/detail' ? { ...UPDATE_DETAIL, ...row, servers_list: UPDATE_DETAIL.servers_list.slice(0, 1) } : { items: [] } }) as any);
      act(() => grid.props!.onCellClicked({ data: { ...row, id: JSON.stringify(more) } }));
      await screen.findByRole('link', { name: 'Portal' });
      return row;
    };
    const version = await open({ reason: 'version_unclear', version: 'Cloud Premium' });
    expect(cell('target', version)).toBe('Version to specify');
    expect(screen.getByTestId('update-summary')).toHaveTextContent('"Cloud Premium" cannot be compared with the published versions. Enter the number installed. If the publisher hosts it, take this software out of the alerts. Enter the number');
    expect(screen.getByRole('link', { name: 'Enter the number' })).toHaveAttribute('href', '/it/assets/AST-1/operations');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('update-summary')).toBeNull());
    // What is installed is named, when it is what cannot be compared.
    await open({ reason: 'version_unclear', version: '2022', installed_version: 'latest' });
    expect(screen.getByTestId('update-summary')).toHaveTextContent('"latest" cannot be compared');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('update-summary')).toBeNull());
    const product = await open({ reason: 'product_unclear', version: '8.0' });
    expect(cell('target', product)).toBe('Product to specify');
    expect(screen.getByTestId('update-summary')).toHaveTextContent('This technology gathers vCenter Server and ESXi');
    expect(screen.queryByRole('link', { name: 'Enter the number' })).toBeNull();
  });

  it('asks for a later version when the sources name only the last one affected', async () => {
    renderPage();
    const later = { ...UPDATE, id: 'later', version: '2.4', installed_version: '2.4.52', target: { ...UPDATE.target, version: '2.4', number: '2.4.71', later: true }, next: null };
    expect(cell('target', later)).toBe('After 2.4.71');
    const Renderer = column('target').cellRenderer;
    const drawn = render(themed(<div data-testid="drawn"><Renderer data={later} /></div>));
    expect(drawn.getByTestId('drawn').querySelector('[aria-description]')?.getAttribute('aria-description')).toContain('The sources say that 2.4.71 is still affected: install a later version.');
    drawn.unmount();
    getMock.mockResolvedValue({ data: { ...UPDATE_DETAIL, ...later } } as any);
    act(() => grid.props!.onCellClicked({ data: later }));
    expect(await screen.findByText('Update to a version later than 2.4.71')).toBeInTheDocument();
  });

  it('lists a package of a Linux distribution beside the technologies, with why a fix is not for everyone', async () => {
    renderPage();
    expect(column('technology').headerName).toBe('Software or package');
    expect(['technology', 'version', 'target', 'closed', 'exploited', 'severity', 'to_confirm', 'left', 'asset'].map((id) => cell(id, PACKAGE)))
      .toEqual(['openssl Ubuntu 24.04', '3.0.13-0ubuntu3.4', '3.0.13-0ubuntu3.18', '6', '1', '4', '1', '2', 'SRV-WEB-01+ 11']);
    const reserved = { ...PACKAGE, target: null, reason: 'reserved', closed: { total: 0, exploited: 0, severe: 0 } };
    expect([cell('target', reserved), cell('closed', reserved)]).toEqual(['Fixed by Ubuntu Pro only', '']);

    getMock.mockResolvedValue({ data: { ...UPDATE_DETAIL, ...PACKAGE } } as any);
    act(() => grid.props!.onCellClicked({ data: PACKAGE }));
    expect(await screen.findByRole('link', { name: 'SRV-WEB-02' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'openssl 3.0.13-0ubuntu3.4' })).toBeInTheDocument();
    const summary = screen.getByTestId('update-summary');
    for (const text of ['Closes 6 vulnerabilities of 9', 'Ubuntu 24.04, installed as libssl3t64, openssl', '2 vulnerabilities fixed for Ubuntu Pro subscribers only, in 3.0.13-0ubuntu3.18+esm1']) expect(summary).toHaveTextContent(text);
    expect(within(summary).getByRole('link', { name: 'Source: Ubuntu security notices, Canonical (CC BY-SA 4.0)' })).toHaveAttribute('href', 'https://ubuntu.com/security/notices');
    expect(within(summary).queryByText('Open the technology')).toBeNull();
    expect(summary).not.toHaveTextContent(/may already ship the fix/);
    expect(screen.getByText('The distribution published several fixes, and the installed version is between them.')).toBeInTheDocument();
    expect(screen.getByText('Fixed by Ubuntu Pro only (2)')).toBeInTheDocument();
  });

  it('says that a package is to confirm, and what is missing, when no fix is reserved', async () => {
    renderPage();
    const doubt = { ...PACKAGE, target: null, reason: 'to_confirm', closed: { total: 0, exploited: 0, severe: 0 }, to_confirm: 8, left: 0, package: { ...PACKAGE.package, release: 'Debian 12', name: 'bsdutils', reasons: ['source_version', 'other_build'], reserved: null } };
    expect(cell('target', doubt)).toBe('To confirm');
    getMock.mockImplementation(async (url: string) => (url === '/vulnerabilities/updates/detail'
      ? { data: { ...doubt, servers_list: [], applications_list: [], cves: { closed: [], to_confirm: [cve(1004)], left: [] } } } : { data: { items: [] } }) as any);
    act(() => grid.props!.onCellClicked({ data: doubt }));
    expect(await screen.findByText('The installed version does not say which source version it was built from. The fix is published for another build of this package, which the server may not receive.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'bsdutils 3.0.13-0ubuntu3.4' }).parentElement).toHaveTextContent('To confirm');
    expect(screen.queryByText(/Ubuntu Pro/)).toBeNull();
  });

  it('filters its first column by the technologies and by the packages, as its cells name them', async () => {
    getMock.mockImplementation(async (url: string) => {
      if (url === '/technologies') return { data: { items: [{ reference: 'TEC-1', name: 'Tomcat' }] } } as any;
      if (url === '/utilities') return { data: { items: [] } } as any;
      if (url === '/vulnerabilities/filter-values') return { data: { package: ['openssl (Ubuntu 24.04)'] } } as any;
      return { data: { items: [] } } as any;
    });
    renderPage();
    const values = async () => (await column('technology').filterParams.getValues({})).map((one: { value: string }) => one.value);
    expect(await values()).toEqual(['TEC-1', 'openssl (Ubuntu 24.04)']);
    expect(getMock).toHaveBeenCalledWith('/vulnerabilities/filter-values', { params: { fields: 'package' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Vulnerabilities' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities'));
    expect(await values()).toEqual(['TEC-1']);
  });

  it('names the subscription of SUSE for what its long term support alone fixes', async () => {
    renderPage();
    const suse = {
      ...PACKAGE, target: null, reason: 'reserved', installed_version: '3.1.4-150600.5.24.1', closed: { total: 0, exploited: 0, severe: 0 },
      package: { ...PACKAGE.package, release: 'SUSE Linux Enterprise Server 15 SP6', name: 'openssl-3', reasons: [], reserved: { total: 2, exploited: 0, severe: 1, version: '3.1.4-150600.5.48.1' } },
    };
    expect(cell('target', suse)).toBe('Fixed by SUSE LTSS only');
    getMock.mockResolvedValue({ data: { ...UPDATE_DETAIL, ...suse } } as any);
    act(() => grid.props!.onCellClicked({ data: suse }));
    expect(await screen.findByText('2 vulnerabilities fixed for SUSE LTSS subscribers only, in 3.1.4-150600.5.48.1')).toBeInTheDocument();
    expect(await screen.findByText('Fixed by SUSE LTSS only (2)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Source: SUSE security updates, through OSV.dev (CC BY 4.0)' })).toHaveAttribute('href', 'https://www.suse.com/support/update/');
  });

  it('names the containers of a package under their application, and the source of Alpine', async () => {
    renderPage();
    const alpine = { ...PACKAGE, package: { ...PACKAGE.package, release: 'Alpine Linux 3.20', reasons: ['later_versions'], reserved: null }, servers: 0, containers: 2 };
    getMock.mockResolvedValue({ data: { ...UPDATE_DETAIL, ...alpine, servers_list: [], containers_list: [{ id: 'c-1', name: 'nginx', version: '1.27', application_id: 'app-1' }, { id: 'c-2', name: 'worker', version: null, application_id: 'app-1' }] } } as any);
    act(() => grid.props!.onCellClicked({ data: alpine }));
    expect((await screen.findByRole('link', { name: 'Portal' })).closest('li')).toHaveTextContent('PortalCritical · nginx:1.27, worker');
    expect(screen.getByRole('link', { name: 'Source: Alpine security tracker, through OSV.dev (CC BY-SA 4.0)' })).toHaveAttribute('href', 'https://security.alpinelinux.org/');
    expect(screen.getByText(/names this vulnerability for later versions only/)).toBeInTheDocument();
  });

  it('asks for a restart when the kernel that corrects it is installed already', async () => {
    renderPage();
    const kernel = { ...PACKAGE, package: { ...PACKAGE.package, name: 'linux-hwe-6.14', kernel: true, reasons: ['restart'], reserved: null }, target: { ...PACKAGE.target, version: '7.0.0-34.34', number: '7.0.0-34.34' } };
    getMock.mockResolvedValue({ data: { ...UPDATE_DETAIL, ...kernel } });
    act(() => grid.props!.onCellClicked({ data: kernel }));
    expect(await screen.findByText('Kernel 7.0.0-34.34, or a later one, is installed: restart to run it.')).toBeInTheDocument();
    expect(screen.queryByText(/^Update to/)).toBeNull();
  });

  it('opens on the updates, and an address written for the list on the list', async () => {
    const first = renderPage('/it/vulnerabilities');
    await waitFor(() => expect(grid.props?.endpoint).toBe('/vulnerabilities/updates'));
    expect(screen.getAllByRole('tab').map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([['To update', 'true'], ['Vulnerabilities', 'false']]);
    expect(grid.props!.extraParams).toEqual({ alerts: 'included' });
    expect(screen.getByTestId('location').textContent).toBe('?view=updates');
    first.unmount();
    const cases: Array<[string, string]> = [
      ['?sort=exploited%3ADESC', '/vulnerabilities/updates'], ['?unverified=software', '/vulnerabilities/updates'], ['?view=updates&exploited=1', '/vulnerabilities/updates'],
      ['?digest=0b1c', '/vulnerabilities'], ['?digest=0b1c&cve=CVE-2026-1001', '/vulnerabilities'], ['?period=7&severity=critical', '/vulnerabilities'], ['?asset=AST-1', '/vulnerabilities'],
      ['?technology=TEC-1&match=ruled_out', '/vulnerabilities'], ['?q=CVE-2026-1001&state=all&alerts=all', '/vulnerabilities'], ['?exploited=1&estate=1', '/vulnerabilities'], ['?filters=%7B%7D', '/vulnerabilities'],
    ];
    for (const [search, endpoint] of cases) {
      grid.props = null;
      const page = renderPage(`/it/vulnerabilities${search}`);
      await waitFor(() => expect(grid.props?.endpoint, search).toBe(endpoint));
      page.unmount();
    }
  });

  it('filters by what there is to do', async () => {
    renderPage();
    expect(await column('target').filterParams.getValues({})).toEqual([
      { value: 'update', label: 'Update' }, { value: 'version', label: 'Change of version' }, { value: 'restart', label: 'Restart' }, { value: 'none', label: 'No fix' },
    ]);
    expect([column('target').headerName, !!column('target').filter]).toEqual(['To do', true]);
    listed({ target: { filterType: 'set', values: ['restart', 'version'] } });
    expect(screen.queryByTestId('vulnerabilities-other-filters')).toBeNull();
  });

  it('says in one line what the updates would leave, and opens it in the list', async () => {
    const page = renderPage('/it/vulnerabilities?view=updates&exploited=1');
    expect(screen.queryByTestId('updates-summary')).toBeNull();
    const filters = { ...SEVERITY, target: { filterType: 'set', values: ['update', 'none'] } };
    act(() => grid.props!.onGridApiReady({ getFilterModel: () => filters }));
    listed(filters);
    act(() => grid.props!.onListAnswer({ total: 49, cves: 225, cves_closed: 184, cves_partly_closed: 8, cves_not_closed: 33 }));
    const line = screen.getByTestId('updates-summary');
    expect(line).toHaveTextContent(/^225 exploited · 8 fixable in part · 33 to handle separately$/);
    fireEvent.click(within(line).getByRole('button', { name: '8 fixable in part' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities'));
    // The filters go with it, what there is to do beside them, and the list is about what is to review in the alerts.
    expect(grid.props!.extraParams).toEqual({ alerts: 'included', exploited: 'yes', outcome: 'partly_closed', action: 'update,none' });
    expect(grid.props!.initialState.filter.filterModel).toEqual({ ...SEVERITY, state: { filterType: 'set', values: ['to_review'] } });
    expect(screen.getByTestId('vulnerabilities-outcome')).toHaveTextContent('Fixable in part · To do: Update, No fix · remove');
    expect(screen.queryByTestId('updates-summary')).toBeNull();
    fireEvent.click(within(screen.getByTestId('vulnerabilities-outcome')).getByRole('button', { name: 'remove' }));
    await waitFor(() => expect(grid.props!.extraParams).toEqual({ alerts: 'included', exploited: 'yes' }));
    page.unmount();
    // The way back to the updates gives them their filter again.
    const left = renderPage('/it/vulnerabilities?view=list&outcome=not_closed&action=none');
    act(() => grid.props!.onGridApiReady({ getFilterModel: () => SEVERITY }));
    expect(screen.getByTestId('vulnerabilities-outcome')).toHaveTextContent('To handle separately · To do: No fix · remove');
    fireEvent.click(screen.getByRole('tab', { name: 'To update' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities/updates'));
    expect(grid.props!.initialState.filter.filterModel).toEqual({ ...SEVERITY, target: { filterType: 'set', values: ['none'] } });
    expect(screen.getByTestId('location').textContent).toBe('?view=updates');
    left.unmount();
    // Nothing to say, no line; every vulnerability on screen, without the shortcut.
    renderPage();
    act(() => grid.props!.onListAnswer({ total: 0, cves: 0 }));
    expect(screen.queryByTestId('updates-summary')).toBeNull();
    act(() => grid.props!.onListAnswer({ total: 1, cves: 1, cves_closed: 1 }));
    expect(screen.getByTestId('updates-summary')).toHaveTextContent(/^1 vulnerability$/);
  });

  it('counts the exploited vulnerabilities kept out of the alerts, and opens them in the list', async () => {
    const answer = getMock.getMockImplementation()!;
    let cves = 47;
    getMock.mockImplementation(async (url: string, config?: any) => (url === '/vulnerabilities' ? { data: { items: [], total: 60, cves } } as any : answer(url, config)));
    const page = renderPage();
    const filters = { ...SEVERITY, target: { filterType: 'set', values: ['update'] } };
    act(() => grid.props!.onGridApiReady({ getFilterModel: () => filters }));
    listed(filters);
    const line = await screen.findByTestId('updates-out-of-alerts');
    expect(line).toHaveTextContent('Out of the alerts: 47 exploited vulnerabilities');
    // The filters of the updates, but the one on what there is to do, and what is to review alone.
    const { params } = getMock.mock.calls.find(([url]) => url === '/vulnerabilities')![1] as any;
    expect(params).toMatchObject({ alerts: 'excluded', exploited: 'yes', outcome: 'out_of_alerts', limit: 1 });
    expect(JSON.parse(params.filters)).toEqual({ ...SEVERITY, state: { filterType: 'set', values: ['to_review'] } });
    fireEvent.click(within(line).getByRole('button'));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities'));
    expect(grid.props!.extraParams).toEqual({ alerts: 'excluded', exploited: 'yes', outcome: 'out_of_alerts' });
    const mention = screen.getByTestId('vulnerabilities-outcome');
    expect(mention).toHaveTextContent('Out of the alerts only');
    expect(grid.props!.initialState.filter.filterModel).toEqual({ ...SEVERITY, state: { filterType: 'set', values: ['to_review'] } });
    expect(screen.queryByTestId('updates-out-of-alerts')).toBeNull();
    // Taken off, every row out of the alerts comes back.
    fireEvent.click(within(mention).getByRole('button'));
    await waitFor(() => expect(grid.props!.extraParams).toEqual({ alerts: 'excluded', exploited: 'yes' }));
    page.unmount();
    // None: no line.
    cves = 0;
    renderPage();
    listed(EPSS);
    await waitFor(() => expect(getMock.mock.calls.filter(([url]) => url === '/vulnerabilities').length).toBeGreaterThan(1));
    expect(screen.queryByTestId('updates-out-of-alerts')).toBeNull();
  });

  it('says that what is out of the alerts could not be read, and reads it again on demand', async () => {
    const answer = getMock.getMockImplementation()!;
    let down = true;
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url !== '/vulnerabilities') return answer(url, config);
      if (down) throw new Error('down');
      return { data: { items: [], total: 60, cves: 7 } } as any;
    });
    renderPage();
    listed(SEVERITY);
    const line = await screen.findByRole('alert');
    expect(line).toHaveTextContent('Out of the alerts: could not be read · Retry');
    down = false;
    fireEvent.click(within(line).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByTestId('updates-out-of-alerts')).toHaveTextContent('Out of the alerts: 7 exploited vulnerabilities'));
  });

  it('says that what was not verified could not be read, and reads it again on demand', async () => {
    const answer = getMock.getMockImplementation()!;
    let down = true;
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url !== '/vulnerabilities/not-verified') return answer(url, config);
      if (down) throw new Error('down');
      return { data: NOT_VERIFIED } as any;
    });
    renderPage();
    listed(SEVERITY);
    const line = await screen.findByRole('alert');
    expect(line).toHaveTextContent('Not verified: could not be read · Retry');
    down = false;
    fireEvent.click(within(line).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByTestId('not-verified')).toHaveTextContent('17 software products'));
  });

  it('names, of such a total, the vulnerabilities on Linux packages only, which the list does not hold', async () => {
    const place = (more: object) => ({ id: 'p-1', technology: null, software_of: [], package: { release: 'Ubuntu 24.04', name: 'openssl' }, version: null, installed_version: '3.0.13', servers: 1, server_names: ['PAR-APP-01'], ...more });
    const answers: Record<string, unknown> = {
      partly_closed: { total: 8, items: [{ ...cve(1004), updates: [place({ outcome: 'to_confirm' }), place({ id: 'p-2', server_names: ['SRV-2'], outcome: 'closed' })] }, { ...cve(1001), exploited: true, updates: [place({ outcome: 'left', servers: 3 }), place({ id: 'p-3', server_names: [], outcome: 'to_confirm' })] }] },
      not_closed: { total: 33, items: [{ ...cve(1002), updates: [place({ outcome: 'to_confirm' })] }, { ...cve(1003), updates: [place({ outcome: 'to_confirm' }), place({ id: 'p-4', server_names: ['SRV-9'], outcome: 'left' })] }] },
    };
    const answer = getMock.getMockImplementation()!;
    getMock.mockImplementation(async (url: string, config?: any) => (url === '/vulnerabilities/updates/cves' ? { data: answers[config.params.outcome] } as any : answer(url)));
    const rows = () => within(screen.getByTestId('update-cves')).getAllByRole('listitem').map((row) => row.lastElementChild!.textContent);
    const page = renderPage('/it/vulnerabilities?view=list&outcome=partly_closed');
    listed(SEVERITY);
    act(() => grid.props!.onListAnswer({ total: 49, cves: 225, packages_cves: 8, cves_total: 233 }));
    const line = screen.getByTestId('vulnerabilities-aside');
    expect(line).toHaveTextContent('233 CVE in all, 8 of them on Linux packages only · See them');
    fireEvent.click(within(line).getByRole('button', { name: 'See them' }));
    expect(await screen.findByRole('heading', { name: '8 vulnerabilities fixable in part' })).toBeInTheDocument();
    expect(rows()).toEqual(['To confirm: openssl on PAR-APP-01', 'Left: openssl on PAR-APP-01 + 2, openssl 3.0.13 (to confirm)']);
    expect(getMock.mock.calls.find(([url]) => url === '/vulnerabilities/updates/cves')![1]).toMatchObject({ params: { filters: JSON.stringify(SEVERITY), outcome: 'partly_closed', on: 'packages' } });
    // A CVE opens over the panel, and closes on it.
    fireEvent.click(screen.getByRole('button', { name: CVE }));
    fireEvent.keyDown(await screen.findByRole('heading', { name: CVE }), { key: 'Escape' });
    expect(await screen.findByRole('heading', { name: '8 vulnerabilities fixable in part' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('update-cves')).toBeNull());
    page.unmount();
    renderPage('/it/vulnerabilities?view=list&outcome=not_closed');
    act(() => grid.props!.onListAnswer({ total: 0, cves: 0, packages_cves: 33, cves_total: 33 }));
    fireEvent.click(within(screen.getByTestId('vulnerabilities-aside')).getByRole('button', { name: 'See them' }));
    expect(await screen.findByRole('heading', { name: '33 vulnerabilities to handle separately' })).toBeInTheDocument();
    await waitFor(() => expect(rows()).toEqual(['openssl on PAR-APP-01 · to confirm', 'openssl on PAR-APP-01 (to confirm), openssl on SRV-9']));
  });

  it('loads the vulnerabilities of such a panel to the last one, and comes back to the one opened', async () => {
    const all = Array.from({ length: 450 }, (_, index) => ({ ...cve(2000 + index), updates: [] }));
    const answer = getMock.getMockImplementation()!;
    let down = false;
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url !== '/vulnerabilities/updates/cves') return answer(url, config);
      if (down) throw new Error('down');
      const { offset, limit } = config.params;
      // One closed meanwhile brings the last of a page into the next one.
      return { data: { total: 450, items: all.slice(offset > 0 ? offset - 1 : 0, offset + limit) } } as any;
    });
    const offsets = () => getMock.mock.calls.filter(([url]) => url === '/vulnerabilities/updates/cves').map(([, config]) => (config as any).params.offset);
    renderPage('/it/vulnerabilities?view=list&outcome=partly_closed');
    act(() => grid.props!.onListAnswer({ total: 0, cves: 0, packages_cves: 450, cves_total: 450 }));
    fireEvent.click(within(screen.getByTestId('vulnerabilities-aside')).getByRole('button', { name: 'See them' }));
    const panel = await screen.findByTestId('update-cves');
    const rows = () => panel.querySelectorAll('li').length;
    const more = async (name: string) => fireEvent.click(await within(panel).findByRole('button', { name }));
    await waitFor(() => expect(rows()).toBe(200));
    expect(panel).toHaveTextContent('The first 200 of 450');
    // A page that cannot be read leaves the others, and is asked again.
    down = true;
    await more('Load more');
    expect(await within(panel).findByRole('alert')).toBeInTheDocument();
    expect(rows()).toBe(200);
    down = false;
    await more('Retry');
    await waitFor(() => expect(rows()).toBe(400));
    expect(within(panel).queryByRole('alert')).toBeNull();
    // The 201st opens over the panel, which keeps its place.
    const link = panel.querySelectorAll('li')[200].querySelector('button')!;
    expect(link).toHaveTextContent(all[200].cve_id);
    fireEvent.click(link);
    fireEvent.keyDown(await screen.findByRole('heading', { name: all[200].cve_id }), { key: 'Escape' });
    await waitFor(() => expect(link).toHaveFocus());
    expect(rows()).toBe(400);
    await more('Load more');
    await waitFor(() => expect(rows()).toBe(450));
    expect(within(panel).queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(panel).not.toHaveTextContent('The first');
    expect(offsets().slice(0, 3)).toEqual([0, 200, 200]);
  });

  it('says what was not verified under both views, and lists each of it on its record', async () => {
    const answer = getMock.getMockImplementation()!;
    let data: unknown = NOT_VERIFIED;
    getMock.mockImplementation(async (url: string) => (url === '/vulnerabilities/not-verified' ? { data } as any : answer(url)));
    renderPage();
    expect(screen.queryByTestId('not-verified')).toBeNull();
    listed(SEVERITY, 49);
    const line = await screen.findByTestId('not-verified');
    expect(line).toHaveTextContent('Not verified: 17 software products · 15 servers · 3 devices (7 exploited vulnerabilities possible) · 1 container');
    expect(getMock.mock.calls.find(([url]) => url === '/vulnerabilities/not-verified')![1]).toMatchObject({ params: { filters: JSON.stringify(SEVERITY), alerts: 'included' } });
    const servers = within(line).getByRole('button', { name: '15 servers' });
    expect(servers).toHaveAttribute('aria-description', '10 Windows servers without a patch level\n2 Linux servers whose packages are not examined\n3 servers without an operating system');
    fireEvent.click(servers);
    const panel = () => screen.getByTestId('not-verified-panel');
    const links = () => within(panel()).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links()).toEqual([['WIN-7', '/it/assets/AST-7/vulnerabilities'], ['LNX-8', '/it/assets/a-8/vulnerabilities'], ['VM-9', '/it/assets/AST-9/vulnerabilities']]);
    expect(panel()).toHaveTextContent('10 Windows servers without a patch levelWIN-7and 9 more');
    expect(panel()).toHaveTextContent('LNX-8 · no inventory imported');
    expect(within(panel()).getByTestId('not-verified-why')).toHaveAttribute('aria-description', 'Packages not examined: no inventory of this server was imported. Import one that lists its packages.');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(within(line).getByRole('button', { name: '17 software products' }));
    expect(links()).toEqual([['Ansible', '/it/technologies/TEC-9/vulnerabilities'], ['Watch', '/it/applications/APP-4/vulnerabilities'], ['Valkey', '/it/technologies/TEC-7/vulnerabilities'], ['Confluence', '/it/applications/APP-5/vulnerabilities']]);
    expect(panel()).toHaveTextContent('2 applications whose tracked software is still to be chosenConfluenceand 1 more');
    expect(panel()).toHaveTextContent('1 software product whose search failed');
    fireEvent.keyDown(document, { key: 'Escape' });
    // Each device where its exact version is entered, and the system several of them share.
    const devices = within(line).getByRole('button', { name: '3 devices (7 exploited vulnerabilities possible)' });
    expect(devices).toHaveAttribute('aria-description', '3 devices without their exact version');
    fireEvent.click(devices);
    expect(screen.getByRole('heading', { name: '3 devices without their exact version' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent('7 exploited vulnerabilities possibleUp to 118 vulnerabilities may concern them. They stay out of the alerts until the exact version is entered.');
    expect(links()).toEqual([
      ['Enter the versions of FortiOS', '/it/technologies/TEC-11/servers'],
      ['FW-15', '/it/assets/AST-15/operations'], ['FW-16', '/it/assets/AST-16/operations'], ['EDGE-17', '/it/assets/AST-17/operations'],
    ]);
    expect(panel()).toHaveTextContent('FW-15 · FortiOS 7.4FW-16 · FortiOS 7.4EDGE-17 · PAN-OS');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(within(line).getByRole('button', { name: '1 container' }));
    expect(panel()).toHaveTextContent('nginx:1.27 · Watch · incomplete public advisories for SUSE Linux Enterprise Server 16');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('tab', { name: 'Vulnerabilities' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities'));
    listed(SEVERITY, 4);
    expect(await screen.findByTestId('not-verified')).toHaveTextContent('15 servers');
    // Nothing to say: no line.
    data = { software: NONE, search_failed: NONE, applications_to_identify: NONE, servers_without_system: NONE, windows_servers: NONE, linux_servers: NONE, containers: NONE, devices: { ...NONE, cves: 0, exploited: 0 } };
    listed(EPSS, 4);
    await waitFor(() => expect(screen.queryByTestId('not-verified')).toBeNull());
  });

  it('opens what a record or the home tile counts as not verified, and drops it from the address on close', async () => {
    const answer = getMock.getMockImplementation()!;
    getMock.mockImplementation(async (url: string) => (url === '/vulnerabilities/not-verified' ? { data: NOT_VERIFIED } as any : answer(url)));
    renderPage('/it/vulnerabilities?view=updates&unverified=software');
    listed({}, 3);
    expect(await screen.findByRole('link', { name: 'Ansible' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('not-verified-panel')).toBeNull());
    expect(screen.getByTestId('location').textContent).toBe('?view=updates');
  });

  it('asks for the exact number where it is filled in', async () => {
    renderPage();
    const unknown = { ...UPDATE, may_be_fixed: true, installed_version: null };
    const asked = async (more: object) => {
      getMock.mockImplementation(async (url: string) => ({ data: url === '/vulnerabilities/updates/detail' ? { ...UPDATE_DETAIL, ...unknown, ...more } : { items: [] } }) as any);
      act(() => grid.props!.onCellClicked({ data: { ...unknown, id: JSON.stringify(more) } }));
      await screen.findByRole('link', { name: 'Portal' });
      const href = screen.getByRole('link', { name: 'Enter the number' }).getAttribute('href');
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByTestId('update-summary')).toBeNull());
      return href;
    };
    expect(await asked({})).toBe('/it/technologies/TEC-1/servers');
    expect(await asked({ servers_list: UPDATE_DETAIL.servers_list.slice(0, 1) })).toBe('/it/assets/AST-1/operations');
  });

  it('says on the list what the packages hold, and leads to them', async () => {
    renderPage('/it/vulnerabilities?view=list');
    expect(screen.queryByTestId('vulnerabilities-aside')).toBeNull();
    act(() => grid.props!.onListAnswer({ total: 4, cves: 34, packages_cves: 1200, cves_total: 1234 }));
    const line = screen.getByTestId('vulnerabilities-aside');
    expect(line).toHaveTextContent('1,234 CVE in all, 1,200 of them on Linux packages only, listed by package to update');
    expect(textOf(grid.props!.emptyState)).toBe('No vulnerability to review on other software.');
    fireEvent.click(within(line).getByRole('button', { name: 'See the updates' }));
    await waitFor(() => expect(grid.props!.endpoint).toBe('/vulnerabilities/updates'));
    expect(screen.queryByTestId('vulnerabilities-aside')).toBeNull();
  });

  it('shows the packages that have a vulnerability in its panel, and no empty list of technologies', async () => {
    getMock.mockImplementation(async (url: string) => (url === `/vulnerabilities/${CVE}` ? {
      data: {
        ...CVE_DETAIL, servers: 12,
        packages: [
          { id: 'p-1', release: 'Ubuntu 24.04', name: 'openssl', installed_version: '3.0.13-0ubuntu3.4', target_version: '3.0.13-0ubuntu3.18', reserved_version: null, outcome: 'closed', servers: 12 },
          { id: 'p-2', release: 'Ubuntu 20.04', name: 'openssl', installed_version: '1.1.1f-1ubuntu2.24', target_version: null, reserved_version: '1.1.1f-1ubuntu2.24+esm2', outcome: 'reserved', servers: 1 },
          { id: 'p-4', release: 'SUSE Linux Enterprise Server 15 SP6', name: 'openssl-3', installed_version: '3.1.4-150600.5.24.1', target_version: null, reserved_version: '3.1.4-150600.5.48.1', outcome: 'reserved', servers: 2 },
          { id: 'p-3', release: 'Alpine Linux 3.20', name: 'openssl', installed_version: '3.3.4-r0', target_version: '3.3.6-r0', reserved_version: null, outcome: 'closed', servers: 0, containers: 1 },
          { id: 'p-5', release: 'Debian 12', name: 'bsdutils', installed_version: '1:2.38.1-5', target_version: null, reserved_version: null, outcome: 'to_confirm', servers: 1 },
        ],
        applications_list: [{ application_id: 'app-1', name: 'Shop', reference: 'APP-1', technology_name: 'openssl', version_label: '3.3.4-r0', server_name: null, kind: 'container', container_name: 'nginx:1.27' }],
        servers_list: [{ asset_id: 'a-1', name: 'SRV-WEB-01', reference: 'AST-1', technology_id: null, technology_name: 'openssl', version_label: '3.0.13-0ubuntu3.4', via_asset_name: null }],
      },
    } : { data: { items: [] } }) as any);
    renderPage('/it/vulnerabilities?view=list');
    act(() => grid.props!.onCellClicked({ data: { id: 'r-1', cve_id: CVE }, column: { getColId: () => 'cve_id' } }));
    const items = within(await screen.findByTestId('vulnerability-packages')).getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      'openssl 3.0.13-0ubuntu3.4 · Ubuntu 24.04 · update to 3.0.13-0ubuntu3.18 · 12 servers',
      'openssl 1.1.1f-1ubuntu2.24 · Ubuntu 20.04 · fixed by Ubuntu Pro only, in 1.1.1f-1ubuntu2.24+esm2 · 1 server',
      'openssl-3 3.1.4-150600.5.24.1 · SUSE Linux Enterprise Server 15 SP6 · fixed by SUSE LTSS only, in 3.1.4-150600.5.48.1 · 2 servers',
      'openssl 3.3.4-r0 · Alpine Linux 3.20 · update to 3.3.6-r0 · 1 container',
      'bsdutils 1:2.38.1-5 · Debian 12 · to confirm · 1 server',
    ]);
    expect(screen.getByTestId('vulnerability-applications')).toHaveTextContent('Shop · openssl 3.3.4-r0 · nginx:1.27');
    expect(screen.queryByText('Software and versions')).toBeNull();
    expect(screen.getByTestId('vulnerability-servers')).toHaveTextContent('SRV-WEB-01 · openssl 3.0.13-0ubuntu3.4');
  });

  it('names a filter of the other view, and removes it alone', () => {
    const setFilterModel = vi.fn();
    renderPage();
    act(() => grid.props!.onGridApiReady({ getFilterModel: () => ({ ...SEVERITY, ...EPSS }), setFilterModel }));
    listed({ ...SEVERITY, ...EPSS, state: { filterType: 'set', values: ['to_review'] } });
    const line = screen.getByTestId('vulnerabilities-other-filters');
    expect(line).toHaveTextContent('Also filtered by: EPSS (%)');
    fireEvent.click(within(line).getByRole('button'));
    expect(setFilterModel).toHaveBeenCalledWith(SEVERITY);
    listed(SEVERITY);
    expect(screen.queryByTestId('vulnerabilities-other-filters')).toBeNull();
  });

  it('leads to the servers, the applications and the vulnerabilities of an update, and back from one of them', async () => {
    renderPage();
    listed(SEVERITY);
    act(() => grid.props!.onCellClicked({ data: UPDATE }));
    expect(await screen.findByRole('link', { name: 'SRV-WEB-02' })).toHaveAttribute('href', '/it/assets/AST-2');
    expect(screen.getByRole('link', { name: 'Portal' })).toHaveAttribute('href', '/it/applications/APP-1');
    const sent = getMock.mock.calls.find(([url]) => url === '/vulnerabilities/updates/detail')![1] as any;
    expect(sent.params).toEqual({ filters: JSON.stringify(SEVERITY), alerts: 'included', update: UPDATE.id });
    expect(screen.getByRole('heading', { name: 'Tomcat 9.0.80' })).toBeInTheDocument();
    const summary = screen.getByTestId('update-summary');
    for (const text of ['Closes 3 vulnerabilities of 6', '11.0 (11.0.23) would close 2 more', 'End of support of 9.0:']) expect(summary).toHaveTextContent(text);
    for (const text of ['Closed (3)', 'To confirm (1)', 'Left open (2)', '1 application you cannot view']) expect(screen.getByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: CVE }));
    fireEvent.keyDown(await screen.findByRole('heading', { name: CVE }), { key: 'Escape' });
    expect(await screen.findByRole('heading', { name: 'Tomcat 9.0.80' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Tomcat 9.0.80' })).toBeNull());
  });

  it('keeps its panel behind the vulnerability opened from it, and comes back to that one', async () => {
    renderPage();
    act(() => grid.props!.onCellClicked({ data: UPDATE }));
    const link = await screen.findByRole('button', { name: CVE });
    const summary = screen.getByTestId('update-summary');
    fireEvent.click(link);
    await screen.findByRole('region', { name: CVE });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('region', { name: CVE })).toBeNull());
    // The same panel, not another one from the top.
    expect(screen.getByTestId('update-summary')).toBe(summary);
    expect(link).toHaveFocus();
  });

  it('says by its figures alone that a version closes nothing of what a filter shows', async () => {
    getMock.mockImplementation(async (url: string) => (url === '/vulnerabilities/updates/detail'
      ? { data: { ...UPDATE_DETAIL, ...only, cves: { closed: [], to_confirm: [], left: [cve(1005)] } } } : { data: { items: [] } }) as any);
    const only = { open: { total: 1, exploited: 1, severe: 1 }, closed: { total: 0, exploited: 0, severe: 0 }, to_confirm: 0, left: 1, next: { ...UPDATE.next, closed: 0 } };
    renderPage();
    act(() => grid.props!.onCellClicked({ data: { ...UPDATE, ...only } }));
    expect(await screen.findByText('Left open (1)')).toBeInTheDocument();
    expect(screen.getByText('Update to 9.0.121')).toBeInTheDocument();
    const summary = screen.getByTestId('update-summary');
    expect(summary).toHaveTextContent('Closes 0 vulnerabilities');
    expect(summary).not.toHaveTextContent('would close');
  });

  it('exports the lines on screen, under the name of the view', async () => {
    renderPage();
    listed(SEVERITY);
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /CSV/ }));
    await waitFor(() => expect(downloads.names).toEqual(['vulnerability-updates.csv']));
    const sent = getMock.mock.calls.find(([url]) => url === '/vulnerabilities/updates/export')![1] as any;
    expect([sent.params.filters, sent.params.format, sent.params.language]).toEqual([JSON.stringify(SEVERITY), 'csv', 'en']);
  });

  it('says why nothing is listed: nothing to update, or not looked up yet', () => {
    renderPage();
    act(() => grid.props!.onListAnswer({ total: 0, not_searched: 0 }));
    expect(textOf(grid.props!.emptyState)).toBe('Nothing to update: no vulnerability is to review in the alerts.');
    act(() => grid.props!.onListAnswer({ total: 0, not_searched: 3 }));
    expect(textOf(grid.props!.emptyState)).toBe('No update to show yet: the vulnerabilities of 3 software products have not all been looked up.');
  });
});
