import React from 'react';
import '../../i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import { downloadBlob } from '../../utils/downloadBlob';
import EndOfSupportReportPage, { type DeadlineRow, type GapRow, type ActionRef } from './EndOfSupportReportPage';

vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const auth = vi.hoisted(() => ({ allowed: true, denied: [] as string[] }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ profile: { id: 'me' }, hasLevel: (resource: string, level: string) => auth.allowed && !(level === 'member' && auth.denied.includes(resource)) }),
}));
vi.mock('../ForbiddenPage', () => ({ default: () => <div>Forbidden</div> }));
vi.mock('../../utils/downloadBlob', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/downloadBlob')>()),
  downloadBlob: vi.fn(),
}));

const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);
const patchMock = vi.mocked(api.patch);
const deleteMock = vi.mocked(api.delete);

const UNREAD = { actions: null, hidden_actions: null, other_actions: null, action_state: null, uncovered_servers: null };
const SQL: DeadlineRow = {
  ...UNREAD,
  key: 'technology:v16',
  type: 'technology',
  item_id: 'tech-1',
  item_name: 'SQL Server',
  item_reference: 'TEC-1',
  version: '2016',
  milestone: null,
  date: '2026-07-14',
  standard_support_end: null,
  extended_support_end: null,
  state: 'out_of_support',
  server_count: 1,
  servers: [{ id: 'asset-1', name: 'SRV-SQL-01', reference: 'AST-4' }],
  application_count: 1,
  applications: [{ id: 'app-1', name: 'ERP', reference: 'APP-3' }],
};
const HARDWARE: DeadlineRow = {
  ...UNREAD,
  key: 'hardware:end_of_life:asset-9',
  type: 'hardware',
  item_id: 'asset-9',
  item_name: 'ESX-09',
  item_reference: 'AST-9',
  version: null,
  milestone: 'end_of_life',
  date: '2027-01-31',
  standard_support_end: null,
  extended_support_end: null,
  state: 'upcoming',
  server_count: 2,
  servers: [{ id: 'asset-9', name: 'ESX-09', reference: 'AST-9' }, { id: 'asset-10', name: 'VM-APP-10', reference: 'AST-10' }],
  application_count: 1,
  applications: [{ id: 'app-2', name: 'CRM', reference: 'APP-5' }],
};
const APPLICATION: DeadlineRow = {
  ...UNREAD,
  key: 'application:app-7',
  type: 'application',
  item_id: 'app-7',
  item_name: 'Legacy HR',
  item_reference: 'APP-7',
  version: null,
  milestone: null,
  date: '2027-03-31',
  standard_support_end: null,
  extended_support_end: null,
  state: 'upcoming',
  server_count: 0,
  servers: [],
  application_count: 1,
  applications: [{ id: 'app-7', name: 'Legacy HR', reference: 'APP-7' }],
};
const OS: DeadlineRow = {
  ...UNREAD,
  key: 'operating_system:win2012',
  type: 'operating_system',
  item_id: 'tech-os',
  item_name: 'Windows Server',
  item_reference: 'TEC-12',
  version: '2012',
  milestone: null,
  date: '2031-10-14',
  standard_support_end: '2023-10-10',
  extended_support_end: '2031-10-14',
  state: 'extended_support',
  server_count: 1,
  servers: [{ id: 'asset-1', name: 'SRV-SQL-01', reference: 'AST-4' }],
  application_count: 0,
  applications: [],
};
const GAP_BARE: GapRow = {
  key: 'database_server_without_dbms:asset-6',
  gap: 'database_server_without_dbms',
  subject_type: 'asset',
  subject_id: 'asset-6',
  subject_name: 'DB-EMPTY',
  subject_reference: null,
  related_type: null,
  related_id: null,
  related_name: null,
  version: null,
};
const GAP: GapRow = {
  key: 'vm_without_host:asset-5',
  gap: 'vm_without_host',
  subject_type: 'asset',
  subject_id: 'asset-5',
  subject_name: 'VM-ORPHAN',
  subject_reference: 'AST-20',
  related_type: null,
  related_id: null,
  related_name: null,
  version: null,
};

const project = (number: number, name: string, over: Partial<ActionRef> = {}): ActionRef => ({
  type: 'project', id: `project-${number}`, name, reference: `PRJ-${number}`, status: 'in_progress', end: '2027-06-30', source: null, server_count: null, ...over,
});
/** The rows as a reader of every project, request and task gets them. */
const WITH_ACTIONS: DeadlineRow[] = [
  {
    ...SQL, server_count: 2, servers: [...SQL.servers, { id: 'asset-2', name: 'SRV-SQL-02', reference: 'AST-5' }], uncovered_servers: [{ id: 'asset-2', name: 'SRV-SQL-02', reference: 'AST-5' }],
    action_state: 'planned', hidden_actions: 0,
    actions: [
      project(4, 'Database upgrade', { status: 'on_hold', end: null, server_count: 0 }),
      project(5, 'Data move', { source: { type: 'request', id: 'request-2', reference: 'REQ-2' }, server_count: 1 }),
      { type: 'task', id: 'task-3', name: 'Check backups', reference: 'T-3', status: 'open', end: '2027-03-31', source: null, server_count: 1 },
    ],
    other_actions: [{ ...project(6, 'Server renewal'), server_count: 1 }, { ...project(7, 'Audit'), type: 'request', reference: 'REQ-7', status: 'candidate', server_count: null }],
  },
  { ...HARDWARE, action_state: 'late', hidden_actions: 0, actions: [project(8, 'Host replacement')], other_actions: [] },
  { ...OS, action_state: 'none', uncovered_servers: OS.servers, hidden_actions: 0, actions: [], other_actions: [] },
  {
    ...APPLICATION, action_state: 'requested', hidden_actions: 1, other_actions: [],
    actions: [{ type: 'request', id: 'request-9', name: 'HR rewrite', reference: 'REQ-9', status: 'approved', end: '2027-02-28', source: null, server_count: null }],
  },
];

function respondWithActions(types = ['project', 'request', 'task']) {
  respond();
  const base = getMock.getMockImplementation()!;
  getMock.mockImplementation(async (url: string, config?: any) => {
    const answer: any = await base(url, config);
    if (url === '/portfolio/team-members/me') return { data: { default_category_id: 'category-1' } } as any;
    if (url === '/portfolio/classification/task-types') return { data: [{ id: 'type-bug', code: 'bug', is_active: true }, { id: 'type-task', code: 'task', is_active: true }] } as any;
    if (url === '/portfolio/projects') return { data: { items: [{ id: 'project-4', name: 'Database upgrade', item_number: 4 }, { id: 'project-20', name: 'Other work', item_number: 20 }] } } as any;
    if (url === '/portfolio/requests') return { data: { items: [{ id: 'request-2', name: 'Move the data', item_number: 2 }, { id: 'request-21', name: 'Ask for it', item_number: 21 }] } } as any;
    if (url === '/tasks') return { data: { items: [{ id: 'task-22', title: 'Do it', item_number: 22 }] } } as any;
    return url === '/technologies/reports/end-of-support'
      ? { data: { ...answer.data, action_types: types, items: WITH_ACTIONS } } as any
      : answer;
  });
}

function respond({ applicationsVisible = true } = {}) {
  getMock.mockImplementation(async (url: string, config?: any) => {
    if (url.endsWith('/export')) return { data: new Blob(['a;b']), headers: { 'content-disposition': 'attachment; filename="eos.csv"' } } as any;
    if (url.endsWith('/gaps')) return { data: { applications_visible: applicationsVisible, items: [GAP, GAP_BARE] } } as any;
    const rows = applicationsVisible
      ? [SQL, HARDWARE, APPLICATION, OS]
      : [SQL, HARDWARE, OS].map((row) => ({ ...row, application_count: null, applications: null }));
    return { data: { horizon_months: config?.params?.horizon_months ?? 12, today: '2026-10-16', until: '2027-10-16', applications_visible: applicationsVisible, action_types: [], items: rows } } as any;
  });
}

function Opened({ label }: { label: string }) {
  const { id } = useParams();
  return <div>{label} {id}</div>;
}

function Address() {
  const { search } = useLocation();
  return <div data-testid="address">{search}</div>;
}

function renderPage(path = '/it/technologies/end-of-support', client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/it/technologies/end-of-support" element={<><EndOfSupportReportPage /><Address /></>} />
            <Route path="/it/assets/:id" element={<Opened label="Asset page" />} />
            <Route path="/it/technologies/:id" element={<Opened label="Technology page" />} />
            <Route path="/it/applications/:id" element={<Opened label="Application page" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('EndOfSupportReportPage', () => {
  beforeEach(() => {
    getMock.mockReset();
    vi.mocked(downloadBlob).mockReset();
    postMock.mockReset().mockResolvedValue({ data: { id: 'new' } } as any);
    patchMock.mockReset().mockResolvedValue({ data: {} } as any);
    deleteMock.mockReset().mockResolvedValue({ data: {} } as any);
    auth.allowed = true;
    auth.denied = [];
  });

  it('lists the deadlines with their state, and filters by type', async () => {
    respond();
    renderPage();
    expect(await screen.findByText('SQL Server')).toBeTruthy();
    expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support', { params: { horizon_months: 12 } });
    expect(screen.getByText('Out of support')).toBeTruthy();
    expect(screen.getAllByText('Ends soon')).toHaveLength(2);
    // In extended support: the standard end in the date column, the extended one beside the state.
    const extended = screen.getByText('Extended support').closest('tr')!;
    expect(extended.textContent).toMatch(/Oct 23Extended support\s*until.*Oct 31/);
    expect(screen.getByText('End of life')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Applications' })).toBeTruthy();

    const typeField = () => screen.getByRole('combobox', { name: 'Type' });
    expect(typeField().textContent).toBe('All types');
    fireEvent.mouseDown(typeField());
    const listbox = await screen.findByRole('listbox');
    fireEvent.click(within(listbox).getByRole('option', { name: 'Hardware' }));
    await waitFor(() => expect(screen.queryByText('SQL Server')).toBeNull());
    expect(screen.getByText('ESX-09')).toBeTruthy();
    expect(screen.getByTestId('address').textContent).toBe('?type=hardware');
    // Several types: the rows of any of them, in the address in the order of the list.
    fireEvent.click(within(listbox).getByRole('option', { name: 'Application' }));
    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe('?type=application%2Chardware'));
    expect(screen.getByText('Legacy HR')).toBeTruthy();
    expect(screen.getByText('ESX-09')).toBeTruthy();
    expect(screen.queryByText('Windows Server')).toBeNull();
    // Unticked one by one, back to every type.
    fireEvent.click(within(listbox).getByRole('option', { name: 'Hardware' }));
    fireEvent.click(within(listbox).getByRole('option', { name: 'Application' }));
    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe(''));
    expect(screen.getByText('SQL Server')).toBeTruthy();
    // The request does not change with the type: the page narrows what the server sent.
    expect(getMock.mock.calls.filter(([url]) => url === '/technologies/reports/end-of-support')).toHaveLength(1);
  });

  it('opens an address of one type as before, and one of several types', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?type=operating_system,technology,printer');
    expect(await screen.findByText('Windows Server')).toBeTruthy();
    expect(screen.getByText('SQL Server')).toBeTruthy();
    expect(screen.queryByText('ESX-09')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Type' }).textContent).toContain('Technology');
    fireEvent.click(screen.getByRole('button', { name: 'Export table' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support/export', {
      params: { list: 'deadlines', horizon_months: 12, type: 'technology,operating_system', format: 'csv', language: 'en', tz: expect.any(String) },
      responseType: 'blob',
    }));
  });

  it('asks the chosen horizon', async () => {
    respond();
    renderPage();
    await screen.findByText('SQL Server');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Horizon' }));
    fireEvent.click(await screen.findByRole('option', { name: '24 months' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support', { params: { horizon_months: 24 } }));
    expect(screen.getByTestId('address').textContent).toBe('?horizon=24');
  });

  it('reads horizon_months from the address, and lets horizon win', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?horizon_months=24');
    await screen.findByText('SQL Server');
    expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support', { params: { horizon_months: 24 } });
    expect(screen.getByRole('combobox', { name: 'Horizon' }).textContent).toBe('24 months');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Horizon' }));
    fireEvent.click(await screen.findByRole('option', { name: '36 months' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support', { params: { horizon_months: 36 } }));
    expect(screen.getByTestId('address').textContent).toBe('?horizon=36');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Horizon' }));
    fireEvent.click(await screen.findByRole('option', { name: '12 months' }));
    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe(''));
    expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support', { params: { horizon_months: 12 } });
  });

  it('falls back to 12 months for an unknown horizon_months', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?horizon_months=18');
    await screen.findByText('SQL Server');
    expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support', { params: { horizon_months: 12 } });
    expect(screen.getByRole('combobox', { name: 'Horizon' }).textContent).toBe('12 months');
  });

  it('keeps horizon when the address also carries horizon_months', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?horizon=6&horizon_months=24');
    await screen.findByText('SQL Server');
    expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support', { params: { horizon_months: 6 } });
    expect(screen.getByRole('combobox', { name: 'Horizon' }).textContent).toBe('6 months');
  });

  it('links each item to its record and opens a row on what it touches', async () => {
    respond();
    renderPage();
    const item = await screen.findByRole('link', { name: /SQL Server/ });
    expect(item.getAttribute('href')).toBe('/it/technologies/TEC-1');
    expect(screen.getByRole('link', { name: /Legacy HR/ }).getAttribute('href')).toBe('/it/applications/APP-7');
    expect(screen.getByRole('link', { name: /ESX-09/ }).getAttribute('href')).toBe('/it/assets/AST-9');
    expect(screen.getByRole('link', { name: /Windows Server/ }).getAttribute('href')).toBe('/it/technologies/TEC-12');
    expect(screen.queryByText(/^Open the/)).toBeNull();

    const row = item.closest('tr')!;
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('link', { name: 'SRV-SQL-01' }).getAttribute('href')).toBe('/it/assets/AST-4');
    expect(screen.getByRole('link', { name: /ERP/ }).getAttribute('href')).toBe('/it/applications/APP-3');
    fireEvent.click(row);
    expect(screen.queryByRole('link', { name: 'SRV-SQL-01' })).toBeNull();

    fireEvent.click(item);
    expect(await screen.findByText('Technology page TEC-1')).toBeTruthy();
  });

  it('never shows the item itself in its detail, and opens nothing empty', async () => {
    respond();
    renderPage();
    const hardware = (await screen.findByRole('link', { name: /ESX-09/ })).closest('tr')!;
    fireEvent.click(hardware);
    const detail = hardware.nextElementSibling as HTMLElement;
    expect(within(detail).getByRole('link', { name: 'VM-APP-10' }).getAttribute('href')).toBe('/it/assets/AST-10');
    expect(within(detail).getByRole('link', { name: /CRM/ }).getAttribute('href')).toBe('/it/applications/APP-5');
    expect(within(detail).queryByRole('link', { name: /ESX-09/ })).toBeNull();

    const application = screen.getByRole('link', { name: /Legacy HR/ }).closest('tr')!;
    expect(application.hasAttribute('aria-expanded')).toBe(false);
    expect(application.getAttribute('tabindex')).toBeNull();
    expect(application.querySelector('svg')).toBeNull();
    fireEvent.click(application);
    expect(document.querySelectorAll('tr.detail')).toHaveLength(1);
  });

  it('shows the servers count the server gives, the one the detail lists', async () => {
    respond();
    renderPage();
    const row = (await screen.findByRole('link', { name: /SQL Server/ })).closest('tr')!;
    const headers = Array.from(row.closest('table')!.querySelectorAll('thead th')).map((th) => th.textContent);
    const servers = row.querySelectorAll('td')[headers.indexOf('Servers')];
    expect(servers.textContent).toBe(String(SQL.server_count));
    fireEvent.click(row);
    expect(within(row.nextElementSibling as HTMLElement).getAllByRole('link', { name: /^SRV-/ })).toHaveLength(SQL.server_count);
  });

  it('shows the short type label, the full one on hover', async () => {
    respond();
    renderPage();
    const cell = await screen.findByText('OS');
    expect(cell.getAttribute('aria-description')).toBe('Operating system');
  });

  it('hides the application column and lists without the applications right', async () => {
    respond({ applicationsVisible: false });
    renderPage();
    const row = (await screen.findByRole('link', { name: /SQL Server/ })).closest('tr')!;
    expect(screen.queryByRole('columnheader', { name: 'Applications' })).toBeNull();
    fireEvent.click(row);
    const detail = row.nextElementSibling as HTMLElement;
    expect(within(detail).getByText('Servers')).toBeTruthy();
    expect(within(detail).queryByText('Applications')).toBeNull();
  });

  it('lists the missing data and opens the record to complete', async () => {
    respond();
    renderPage();
    await screen.findByText('SQL Server');
    fireEvent.click(screen.getByRole('tab', { name: 'Missing data' }));
    const gap = await screen.findByText('Virtual machine without a host');
    expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support/gaps');
    expect(screen.queryByRole('combobox', { name: 'Horizon' })).toBeNull();
    expect(gap.closest('tr')!.getAttribute('data-href')).toBe('/it/assets/AST-20');
    const bare = screen.getByText('Database server without a database technology').closest('tr')!;
    expect(bare.getAttribute('data-href')).toBe('/it/assets/asset-6');
    fireEvent.click(within(gap.closest('tr')!).getByText('VM-ORPHAN'));
    expect(await screen.findByText('Asset page AST-20')).toBeTruthy();
  });

  it('exports the list on screen', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?type=hardware&horizon=36');
    await screen.findByText('ESX-09');
    fireEvent.click(screen.getByRole('button', { name: 'Export table' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Excel (.xlsx)' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'eos.csv'));
    expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support/export', {
      params: { list: 'deadlines', horizon_months: 36, type: 'hardware', format: 'xlsx', language: 'en', tz: expect.any(String) },
      responseType: 'blob',
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Missing data' }));
    await screen.findByText('VM-ORPHAN');
    fireEvent.click(screen.getByRole('button', { name: 'Export table' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support/export', {
      params: { list: 'gaps', format: 'csv', language: 'en', tz: expect.any(String) },
      responseType: 'blob',
    }));
  });

  const ATTACH = 'Attach a project, a request or a task';

  it('names what deals with each deadline, and what its state adds', async () => {
    respondWithActions();
    renderPage();
    const row = async (name: RegExp) => (await screen.findByRole('link', { name })).closest('tr')!;
    const cell = (tr: HTMLElement) => {
      const headers = Array.from(tr.closest('table')!.querySelectorAll('thead th')).map((th) => th.textContent);
      return tr.querySelectorAll('td')[headers.indexOf('Handled by')] as HTMLElement;
    };
    const hardware = cell(await row(/ESX-09/));
    expect(within(hardware).getByRole('link', { name: /Host replacement/ }).getAttribute('href')).toBe('/portfolio/projects/PRJ-8');
    expect(within(hardware).getByText('Ends too late').getAttribute('aria-description')).toBe('Planned end 30 Jun 27');
    expect(cell(await row(/SQL Server/)).textContent).toBe('2 projects, 1 task1 server not covered');
    expect(cell(await row(/Windows Server/)).textContent).toBe('Nothing planned');
    const application = cell(await row(/Legacy HR/));
    expect(within(application).getByRole('link', { name: /HR rewrite/ }).getAttribute('href')).toBe('/portfolio/requests/REQ-9');
    expect(within(application).getByText('Requested').getAttribute('aria-description')).toBe('Wanted by 28 Feb 27');
    expect(within(application).getByText('1 item you do not have access to')).toBeTruthy();
  });

  it('lists what deals with an open row, where it comes from, and what is only linked', async () => {
    respondWithActions();
    renderPage();
    const sql = (await screen.findByRole('link', { name: /SQL Server/ })).closest('tr')!;
    fireEvent.click(sql);
    const detail = sql.nextElementSibling as HTMLElement;
    const linesUnder = (title: string) => within(within(detail).getByText(title).parentElement!).getAllByRole('listitem').map((line) => line.textContent);
    expect(linesUnder('Handled by')).toEqual([
      'PRJ-4 Database upgradeOn holdNo planned end0 of 2 servers', 'PRJ-5 Data moveIn progressPlanned end 30 Jun 271 of 2 serversFrom REQ-2', 'T-3 Check backupsOpenDue 31 Mar 271 of 2 servers',
    ]);
    expect(linesUnder('Other linked projects and requests')).toEqual([
      'PRJ-6 Server renewalIn progressPlanned end 30 Jun 271 of 2 serversAttach', 'REQ-7 AuditCandidateWanted by 30 Jun 27Attach',
    ]);
    expect(within(detail).getByRole('link', { name: 'SRV-SQL-02' }).parentElement!.textContent).toBe('SRV-SQL-02Not covered');
    expect(within(detail).getByRole('link', { name: 'SRV-SQL-01' }).parentElement!.textContent).toBe('SRV-SQL-01');
    // Neither a server nor another application, but a request: the row opens too.
    const application = screen.getByRole('link', { name: /Legacy HR/ }).closest('tr')!;
    expect(application.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(application);
    expect(within(application.nextElementSibling as HTMLElement).getByRole('link', { name: /HR rewrite/ })).toBeTruthy();
  });

  const SQL_ACTIONS = '/technologies/reports/end-of-support/technology%3Av16/actions';
  const HOST_ACTIONS = '/technologies/reports/end-of-support/hardware%3Aend_of_life%3Aasset-9/actions';
  const pick = async (name: RegExp) => {
    const row = (await screen.findByRole('link', { name })).closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: ATTACH }));
    // Its own button: the row stays closed.
    expect(row.getAttribute('aria-expanded')).not.toBe('true');
    return screen.findByRole('listbox', { name: ATTACH });
  };
  const reads = () => getMock.mock.calls.filter(([url]) => url === '/technologies/reports/end-of-support').length;

  it('attaches one of the open records of the three families, without those already attached', async () => {
    respondWithActions();
    renderPage();
    const listbox = await pick(/SQL Server/);
    await within(listbox).findByRole('option', { name: /Other work/ });
    // PRJ-4 is attached, and so is REQ-2, whose project the row shows.
    expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual(['PRJ-20Other work', 'REQ-21Ask for it', 'T-22Do it', 'New task', 'New request', 'New project']);
    const statuses = (list: string) => JSON.parse((getMock.mock.calls.find(([url]) => url === list)![1] as any).params.filters).status.values;
    expect(statuses('/portfolio/projects')).toEqual(['waiting_list', 'planned', 'in_progress', 'in_testing', 'on_hold']);
    expect(statuses('/portfolio/requests')).toEqual(['pending_review', 'candidate', 'approved', 'on_hold']);
    expect(statuses('/tasks')).toEqual(['open', 'in_progress', 'pending', 'in_testing']);
    // Three attached: as many more are asked, so that they take no place in the list.
    expect((getMock.mock.calls.find(([url]) => url === '/tasks')![1] as any).params.limit).toBe(6);
    const before = reads();
    fireEvent.click(within(listbox).getByRole('option', { name: /Ask for it/ }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith(SQL_ACTIONS, { type: 'request', id: 'request-21' }));
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('attaches a linked record, and detaches the request a project came out of', async () => {
    respondWithActions();
    renderPage();
    fireEvent.click((await screen.findByRole('link', { name: /SQL Server/ })).closest('tr')!);
    fireEvent.click(screen.getByRole('button', { name: 'Attach PRJ-6 to this deadline' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith(SQL_ACTIONS, { type: 'project', id: 'project-6' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Detach REQ-2' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Detach REQ-2' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith(`${SQL_ACTIONS}/request/request-2`));
    expect(screen.queryByRole('button', { name: 'Detach PRJ-5' })).toBeNull();
  });

  const open = async (row: RegExp, kind: string) => {
    const listbox = await pick(row);
    fireEvent.click(await within(listbox).findByRole('option', { name: kind }));
    return screen.findByRole('dialog', { name: kind });
  };
  const box = (dialog: HTMLElement, name: string) => within(dialog).getByRole('checkbox', { name }) as HTMLInputElement;
  const free = () => waitFor(() => expect(screen.getAllByRole('button', { name: ATTACH }).every((button) => !(button as HTMLButtonElement).disabled)).toBe(true));
  const sent = (url: string) => postMock.mock.calls.filter(([to]) => to === url).map(([, body]) => body);

  it('creates in one click a project, a request or a task linked to every server and application of the row', async () => {
    respondWithActions();
    renderPage();
    let dialog = await open(/ESX-09/, 'New project');
    expect(postMock).not.toHaveBeenCalled();
    // The item itself is not one of the choices: attaching links it.
    expect(within(dialog).queryByRole('checkbox', { name: 'ESX-09' })).toBeNull();
    for (const name of ['VM-APP-10', 'APP-5 CRM']) expect(box(dialog, name).checked).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(sent(HOST_ACTIONS)).toEqual([{ type: 'project', id: 'new' }]));
    expect(sent('/portfolio/projects')).toEqual([expect.objectContaining({ origin: 'fast_track', name: 'End of support: ESX-09', deadline: '2027-01-31', category_id: 'category-1' })]);
    expect(sent('/portfolio/projects/new/assets/bulk-replace')).toEqual([{ asset_ids: ['asset-10'] }]);
    expect(sent('/portfolio/projects/new/applications/bulk-replace')).toEqual([{ application_ids: ['app-2'] }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await free();

    dialog = await open(/ESX-09/, 'New request');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(sent(HOST_ACTIONS)).toHaveLength(2));
    expect(sent('/portfolio/requests')).toEqual([expect.objectContaining({ name: 'End of support: ESX-09', target_delivery_date: '2027-01-31', category_id: 'category-1' })]);
    expect(sent('/portfolio/requests/new/assets/bulk-replace')).toEqual([{ asset_ids: ['asset-10'] }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await free();

    // A task takes its links with it; the date is past: none.
    dialog = await open(/SQL Server/, 'New task');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(sent(SQL_ACTIONS)).toEqual([{ type: 'task', id: 'new' }]));
    const [body] = sent('/tasks/standalone');
    expect(body).toMatchObject({
      title: 'End of support: SQL Server 2016', assignee_user_id: 'me', task_type_id: 'type-task', category_id: 'category-1', asset_ids: ['asset-1', 'asset-2'], application_ids: ['app-1'],
    });
    expect(body).not.toHaveProperty('due_date');
    expect(patchMock).not.toHaveBeenCalled();
  });

  it('links only what stays ticked, under the name given', async () => {
    respondWithActions();
    renderPage();
    const dialog = await open(/SQL Server/, 'New project');
    fireEvent.click(box(dialog, 'SRV-SQL-01'));
    expect([box(dialog, 'Servers').checked, box(dialog, 'Servers').dataset.indeterminate]).toEqual([false, 'true']);
    // The title of a list ticks the whole list, then clears it.
    fireEvent.click(box(dialog, 'Applications'));
    expect(box(dialog, 'APP-3 ERP').checked).toBe(false);
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: '  ' } });
    expect((within(dialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(name, { target: { value: 'Move the virtual machine' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(sent(SQL_ACTIONS)).toHaveLength(1));
    expect(sent('/portfolio/projects')).toEqual([expect.objectContaining({ name: 'Move the virtual machine' })]);
    expect(sent('/portfolio/projects/new/assets/bulk-replace')).toEqual([{ asset_ids: ['asset-2'] }]);
    expect(postMock.mock.calls.some(([url]) => url.includes('/applications/'))).toBe(false);
  });

  it('keeps the window and what was typed when the creation is refused, and creates nothing when it is closed', async () => {
    respondWithActions();
    postMock.mockRejectedValueOnce(new Error('refused'));
    renderPage();
    const dialog = await open(/ESX-09/, 'New task');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Mine' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('The creation failed.');
    expect((within(dialog).getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Mine');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('says that the servers and applications could not be linked, and attaches all the same', async () => {
    respondWithActions();
    postMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/bulk-replace')) throw new Error('refused');
      return { data: { id: 'new' } } as any;
    });
    renderPage();
    const dialog = await open(/ESX-09/, 'New project');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect((await screen.findByRole('alert')).textContent).toBe('End of support: ESX-09 was created and attached, but its servers and applications could not be linked.');
    expect(sent(HOST_ACTIONS)).toHaveLength(1);
    expect(sent('/portfolio/projects')).toHaveLength(1);
  });

  it('links the servers left out to a project or a task already attached, and keeps the links it has', async () => {
    respondWithActions();
    const base = getMock.getMockImplementation()!;
    getMock.mockImplementation(async (url: string, config?: any) => {
      if (url === '/portfolio/projects/project-5/relations') return { data: { assets: [{ id: 'asset-1' }, { id: 'asset-77' }], applications: [{ id: 'app-1' }] } } as any;
      if (url === '/tasks/task-3') return { data: { asset_ids: ['asset-1'], application_ids: null } } as any;
      return base(url, config);
    });
    renderPage();
    fireEvent.click((await screen.findByRole('link', { name: /SQL Server/ })).closest('tr')!);
    fireEvent.click(screen.getByRole('button', { name: 'Link servers and applications to PRJ-5' }));
    let dialog = await screen.findByRole('dialog', { name: 'Link servers and applications to PRJ-5' });
    expect([box(dialog, 'SRV-SQL-01').disabled, box(dialog, 'SRV-SQL-02').disabled, box(dialog, 'SRV-SQL-02').checked, box(dialog, 'APP-3 ERP').disabled]).toEqual([true, false, true, true]);
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(sent('/portfolio/projects/project-5/assets/bulk-replace')).toEqual([{ asset_ids: ['asset-1', 'asset-77', 'asset-2'] }]));
    expect(postMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const taskButton = () => screen.getByRole('button', { name: 'Link servers and applications to T-3' }) as HTMLButtonElement;
    await waitFor(() => expect(taskButton().disabled).toBe(false));
    fireEvent.click(taskButton());
    dialog = await screen.findByRole('dialog', { name: 'Link servers and applications to T-3' });
    fireEvent.click(box(dialog, 'APP-3 ERP'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/tasks/task-3', { asset_ids: ['asset-1', 'asset-2'] }));
  });

  it('waits for a creation before another, then searches again', async () => {
    respondWithActions();
    let created!: () => void;
    postMock.mockImplementation((url: string) => (url === '/portfolio/projects'
      ? new Promise((resolve) => { created = () => resolve({ data: { id: 'new' } } as any); })
      : Promise.resolve({ data: {} } as any)));
    renderPage();
    const searches = () => getMock.mock.calls.filter(([url]) => url === '/portfolio/projects').length;
    const dialog = await open(/ESX-09/, 'New project');
    const save = within(dialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    fireEvent.click(save);
    await waitFor(() => expect(created).toBeTruthy());
    expect(save.disabled).toBe(true);
    created();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await free();
    const before = searches();
    await pick(/SQL Server/);
    await waitFor(() => expect(searches()).toBe(before + 1));
  });

  it('keeps the refusal on the page when its row is gone', async () => {
    respondWithActions();
    renderPage('/it/technologies/end-of-support?type=hardware');
    const listbox = await pick(/ESX-09/);
    const option = await within(listbox).findByRole('option', { name: /Other work/ });
    postMock.mockRejectedValue(new Error('gone'));
    const base = getMock.getMockImplementation()!;
    getMock.mockImplementation(async (url: string, config?: any) => {
      const answer: any = await base(url, config);
      return url === '/technologies/reports/end-of-support' ? { data: { ...answer.data, items: [] } } as any : answer;
    });
    fireEvent.click(option);
    expect(await screen.findByText('Nothing reaches its end of support within this horizon.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('The link could not be made.');
  });

  it('says that the record was created when only the attachment failed', async () => {
    respondWithActions();
    postMock.mockImplementation(async (url: string) => {
      if (url === '/tasks/standalone') return { data: { id: 'new' } } as any;
      throw new Error('refused');
    });
    renderPage();
    fireEvent.click(within(await open(/ESX-09/, 'New task')).getByRole('button', { name: 'Create' }));
    expect((await screen.findByRole('alert')).textContent).toBe('End of support: ESX-09 was created but could not be attached.');
  });

  it('offers only what the person may do', async () => {
    auth.denied = ['infrastructure', 'portfolio_projects'];
    respondWithActions(['project', 'task']);
    renderPage();
    const sql = (await screen.findByRole('link', { name: /SQL Server/ })).closest('tr')!;
    expect(within(sql).queryByRole('button', { name: ATTACH })).toBeNull();
    fireEvent.click(sql);
    expect(screen.queryByRole('button', { name: /^(Attach PRJ|Detach|Link servers)/ })).toBeNull();
    // An application follows its own right. The families read are searched, those edited are created.
    const listbox = await pick(/Legacy HR/);
    expect(await within(listbox).findByRole('option', { name: /Other work/ })).toBeTruthy();
    expect(getMock.mock.calls.some(([url]) => url === '/portfolio/requests')).toBe(false);
    expect(within(listbox).getAllByRole('option', { name: /^New/ }).map((option) => option.textContent)).toEqual(['New task']);
  });

  it('filters by state, in the address and in the export', async () => {
    respondWithActions();
    renderPage('/it/technologies/end-of-support?handling=late');
    expect(await screen.findByText('ESX-09')).toBeTruthy();
    expect(screen.queryByText('SQL Server')).toBeNull();
    const field = screen.getByRole('combobox', { name: 'Handled by' });
    expect(field.textContent).toContain('Ends too late');
    fireEvent.mouseDown(field);
    const listbox = await screen.findByRole('listbox');
    fireEvent.click(within(listbox).getByRole('option', { name: 'Nothing planned' }));
    fireEvent.click(within(listbox).getByRole('option', { name: 'Requested' }));
    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe('?handling=none%2Crequested%2Clate'));
    expect(screen.getByText('Windows Server')).toBeTruthy();
    expect(screen.getByText('Legacy HR')).toBeTruthy();
    expect(screen.queryByText('SQL Server')).toBeNull();
    // All three ticked is not every deadline: the field names them.
    expect(field.textContent).not.toContain('All');
    fireEvent.click(within(listbox).getByRole('option', { name: 'Ends too late' }));
    fireEvent.click(within(listbox).getByRole('option', { name: 'Requested' }));
    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe('?handling=none'));
    fireEvent.click(screen.getByRole('button', { name: 'Export table', hidden: true }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support/export', {
      params: { list: 'deadlines', horizon_months: 12, handling: 'none', format: 'csv', language: 'en', tz: expect.any(String) },
      responseType: 'blob',
    }));
  });

  it('reads the deadlines again on every return, however recent the last read', async () => {
    respondWithActions();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } });
    const { unmount } = renderPage(undefined, client);
    await screen.findByRole('link', { name: /HR rewrite/ });
    unmount();
    // Meanwhile the request became a project.
    const base = getMock.getMockImplementation()!;
    getMock.mockImplementation(async (url: string, config?: any) => {
      const answer: any = await base(url, config);
      return url === '/technologies/reports/end-of-support'
        ? { data: { ...answer.data, items: WITH_ACTIONS.map((row) => (row.key === APPLICATION.key ? { ...row, action_state: 'planned', actions: [project(30, 'HR project')] } : row)) } } as any
        : answer;
    });
    renderPage(undefined, client);
    expect(await screen.findByRole('link', { name: /HR project/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /HR rewrite/ })).toBeNull();
    const before = reads();
    fireEvent(window, new Event('visibilitychange'));
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  it('filters the deadlines that leave servers out', async () => {
    respondWithActions();
    renderPage('/it/technologies/end-of-support?handling=uncovered');
    expect(await screen.findByText('SQL Server')).toBeTruthy();
    // Nothing planned at all is another filter.
    expect(screen.queryByText('Windows Server')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Handled by' }).textContent).toContain('Servers not covered');
  });

  it('says that no deadline matches the filter', async () => {
    respondWithActions();
    renderPage('/it/technologies/end-of-support?type=application&handling=none');
    expect(await screen.findByText('No deadline matches this filter.')).toBeTruthy();
  });

  it('has no such column, filter or export parameter for a reader of none of the three families', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?handling=none');
    expect(await screen.findByText('SQL Server')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Handled by' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Handled by' })).toBeNull();
    expect(screen.queryByText('Nothing planned')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Export table' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/reports/end-of-support/export', {
      params: { list: 'deadlines', horizon_months: 12, format: 'csv', language: 'en', tz: expect.any(String) },
      responseType: 'blob',
    }));
  });

  it('refuses a reader without the infrastructure right', () => {
    auth.allowed = false;
    respond();
    renderPage();
    expect(screen.getByText('Forbidden')).toBeTruthy();
    expect(getMock).not.toHaveBeenCalled();
  });
});
