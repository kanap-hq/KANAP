import React from 'react';
import '../../i18n';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import { downloadBlob } from '../../utils/downloadBlob';
import EndOfSupportReportPage, { type DeadlineRow, type GapRow, type ActionRef } from './EndOfSupportReportPage';

vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const auth = vi.hoisted(() => ({ allowed: true, denied: [] as string[], unread: [] as string[] }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ profile: { id: 'me' }, hasLevel: (resource: string, level: string) => auth.allowed && !auth.unread.includes(resource) && !(level === 'member' && auth.denied.includes(resource)) }),
}));
const grid = vi.hoisted(() => ({ columns: [] as any[] }));
// The common grid as a plain table: it asks the page's endpoint and draws the page's own columns.
vi.mock('../../components/ServerDataGrid', async () => {
  const { useEffect, useState } = await import('react');
  const { useLocation: useAddress } = await import('react-router-dom');
  const { default: client } = await import('../../api');
  return {
    DATE_COLUMN_FILTER: { filter: 'agDateColumnFilter' },
    default: ({ columns, endpoint, extraParams, refreshKey, defaultSort, toolbarExtras, emptyState, onCellClicked, onGridApiReady, onListRequestChange, onListAnswer }: any) => {
      grid.columns = columns;
      const [rows, setRows] = useState<any[] | null>(null);
      const filters = new URLSearchParams(useAddress().search).get('filters');
      const shown = columns.filter((column: any) => !column.defaultHidden);
      const id = (column: any) => column.colId ?? column.field;
      useEffect(() => { onGridApiReady({ addEventListener: () => {}, getAllDisplayedColumns: () => shown.map((column: any) => ({ getColId: () => id(column) })) }); });
      useEffect(() => {
        const params = { sort: `${defaultSort.field}:${defaultSort.direction}`, ...extraParams, ...(filters ? { filters } : {}) };
        void client.get(endpoint, { params }).then(({ data }: any) => {
          onListRequestChange({ params, total: data.items.length });
          onListAnswer?.(data);
          setRows(data.items);
        });
      }, [endpoint, extraParams, filters, refreshKey]);
      return (
        <>
          {toolbarExtras}
          {rows?.length === 0 && emptyState}
          <table>
            <thead><tr>{shown.map((column: any) => <th key={id(column)}>{column.headerName}</th>)}</tr></thead>
            <tbody>
              {rows?.map((data) => (
                <tr key={data.key}>
                  {shown.map(({ cellRenderer: Cell, ...column }: any) => {
                    const value = column.valueGetter ? column.valueGetter({ data }) : data[column.field];
                    return <td key={id(column)} onClick={(event) => onCellClicked({ data, event: event.nativeEvent })}>{Cell ? <Cell data={data} /> : column.valueFormatter?.({ value }) ?? value}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    },
  };
});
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
  related_reference: null,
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
  related_reference: null,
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
    if (config?.params?.key) return { data: { items: WITH_ACTIONS.filter((row) => row.key === config.params.key) } } as any;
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
    auth.unread = [];
  });

  const LIST = '/technologies/reports/end-of-support';
  const set = (values: string[]) => ({ filterType: 'set', values });
  const address = () => Object.fromEntries(new URLSearchParams(screen.getByTestId('address').textContent ?? ''));
  const rowOf = async (name: string) => (await screen.findByRole('cell', { name: new RegExp(name) })).closest('tr')!;
  const cellOf = (row: HTMLElement, header: string) => {
    const headers = Array.from(row.closest('table')!.querySelectorAll('th')).map((th) => th.textContent);
    return row.querySelectorAll('td')[headers.indexOf(header)] as HTMLElement;
  };
  const openRow = async (name: string) => {
    fireEvent.click(cellOf(await rowOf(name), 'Item'));
    return screen.findByRole('region', { name });
  };
  const exportAs = async (format: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: format }));
  };
  const COMMON = { language: 'en', tz: expect.any(String) };
  const COLUMNS = 'subject_type,subject_name,version,date,state,server_count,application_count';

  it('lists the deadlines with their state', async () => {
    respond();
    renderPage();
    const sql = await rowOf('SQL Server');
    expect(getMock).toHaveBeenCalledWith(LIST, { params: { sort: 'date:ASC', horizon_months: 12 } });
    expect(Array.from(sql.querySelectorAll('td')).map((td) => td.textContent)).toEqual(['Technology', 'TEC-1 SQL Server', '2016', '14 Jul 26', 'Out of support', '1', '1']);
    // In extended support: the standard end in the date column, the extended one on the state, in full in the panel.
    const extended = await rowOf('Windows Server');
    expect([cellOf(extended, 'End date').textContent, cellOf(extended, 'State').textContent]).toEqual(['10 Oct 23', 'Extended support']);
    expect(cellOf(extended, 'State').querySelector('[aria-description]')!.getAttribute('aria-description')).toBe('until 14 Oct 31');
    expect(cellOf(await rowOf('ESX-09'), 'Version').textContent).toBe('End of life');
    expect(screen.queryByRole('button', { name: /print/i })).toBeNull();
    expect((await openRow('Windows Server')).textContent).toContain('10 Oct 23 Extended support until 14 Oct 31');
  });

  it('opens the addresses of before the list, their choices as column filters', async () => {
    respondWithActions();
    renderPage('/it/technologies/end-of-support?type=operating_system,technology,printer&handling=uncovered,late&horizon_months=24');
    await rowOf('SQL Server');
    const { filters, ...others } = address();
    expect(others).toEqual({ horizon: '24' });
    expect(JSON.parse(filters)).toEqual({ subject_type: set(['operating_system', 'technology']), action_state: set(['uncovered', 'late']) });
    expect(getMock).toHaveBeenCalledWith(LIST, { params: { sort: 'date:ASC', horizon_months: 24, filters } });
    expect(getMock.mock.calls.filter(([url]) => url === LIST)).toHaveLength(1);
    // The horizon keeps the filters of the address.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Horizon' }));
    fireEvent.click(await screen.findByRole('option', { name: '36 months' }));
    await waitFor(() => expect(address()).toEqual({ horizon: '36', filters }));
    await waitFor(() => expect(getMock).toHaveBeenCalledWith(LIST, { params: { sort: 'date:ASC', horizon_months: 36, filters } }));
  });

  it('keeps in the address only the choices this person can make', async () => {
    auth.unread = ['applications', 'portfolio_projects', 'portfolio_requests', 'tasks'];
    respond({ applicationsVisible: false });
    const opened = async (search: string, row = 'SQL Server') => {
      renderPage(`/it/technologies/end-of-support${search}`);
      await rowOf(row);
      const { filters, ...others } = address();
      cleanup();
      return { ...others, ...(filters ? { filters: JSON.parse(filters) } : {}) };
    };
    const inline = (filters: object) => encodeURIComponent(JSON.stringify(filters));
    expect(await opened('?type=application&handling=none')).toEqual({});
    expect(await opened('?type=application,hardware&horizon=24')).toEqual({ horizon: '24', filters: { subject_type: set(['hardware']) } });
    const name = { subject_name: { filterType: 'text', type: 'contains', filter: 'a' } };
    expect(await opened(`?filters=${inline({ ...name, subject_type: set(['application']), application_count: { filterType: 'number', type: 'greaterThan', filter: 1 } })}`)).toEqual({ filters: name });
    expect(await opened(`?view=gaps&type=hardware&filters=${inline({ ...name, gap: set(['application_without_server', 'vm_without_host']) })}`, 'VM-ORPHAN'))
      .toEqual({ view: 'gaps', filters: { ...name, gap: set(['vm_without_host']) } });
    // Nothing went to the server that the list does not follow.
    expect(getMock.mock.calls.filter(([, config]) => /application/.test(String((config as any)?.params?.filters)))).toEqual([]);
  });

  it.each([
    ['', 12, {}], ['?horizon=24', 24, { horizon: '24' }], ['?horizon_months=24', 24, { horizon: '24' }], ['?horizon_months=18', 12, {}],
    ['?horizon=6&horizon_months=24', 6, { horizon: '6' }], ['?type=printer', 12, {}],
  ])('reads the horizon of %s', async (search, months, written) => {
    respond();
    renderPage(`/it/technologies/end-of-support${search}`);
    await rowOf('SQL Server');
    expect(getMock).toHaveBeenCalledWith(LIST, { params: { sort: 'date:ASC', horizon_months: months } });
    expect(screen.getByRole('combobox', { name: 'Horizon' }).textContent).toBe(`${months} months`);
    expect(address()).toEqual(written);
  });

  it('opens a row in the side panel, and leaves the list where it is', async () => {
    respond();
    renderPage();
    const panel = await openRow('SQL Server');
    const link = (name: RegExp | string) => within(panel).getByRole('link', { name }).getAttribute('href');
    expect(link(/SQL Server/)).toBe('/it/technologies/TEC-1');
    expect(link('SRV-SQL-01')).toBe('/it/assets/AST-4');
    expect(link(/ERP/)).toBe('/it/applications/APP-3');
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    // One read of the list, none for the panel: the row has it all.
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('never shows the item itself among what it touches', async () => {
    respond();
    renderPage();
    const panel = await openRow('ESX-09');
    expect(within(panel).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/it/assets/AST-9', '/it/assets/AST-10', '/it/applications/APP-5']);
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    expect(within(await openRow('Legacy HR')).getAllByRole('link')).toHaveLength(1);
  });

  it('hides the applications without the right to read them', async () => {
    respond({ applicationsVisible: false });
    renderPage();
    const panel = await openRow('SQL Server');
    expect(screen.queryByRole('columnheader', { name: 'Applications', hidden: true })).toBeNull();
    expect(within(panel).getByText('Servers')).toBeTruthy();
    expect(within(panel).queryByText('Applications')).toBeNull();
  });

  it.each([[true], [false]])('offers choices about applications to a reader of them only (%s)', async (applicationsVisible) => {
    respond({ applicationsVisible });
    const offered = async (id: string) => (await grid.columns.find((column) => (column.colId ?? column.field) === id).filterParams.getValues()).map(({ value }: any) => value);
    renderPage();
    await rowOf('SQL Server');
    expect(await offered('subject_type')).toEqual(['technology', 'operating_system', ...(applicationsVisible ? ['application'] : []), 'hardware']);
    fireEvent.click(screen.getByRole('tab', { name: 'Missing data' }));
    await rowOf('VM-ORPHAN');
    expect(await offered('subject_type')).toEqual([...(applicationsVisible ? ['application'] : []), 'asset', 'technology']);
    const gaps = await offered('gap');
    expect(gaps).toContain('link_without_version');
    expect([gaps.includes('application_without_server'), gaps.includes('sso_application_without_identity')]).toEqual([applicationsVisible, applicationsVisible]);
  });

  it('lists the missing data and opens the record to complete', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?horizon=24&sort=date%3ADESC&filters=%7B%7D');
    await rowOf('SQL Server');
    fireEvent.click(screen.getByRole('tab', { name: 'Missing data' }));
    const gap = await rowOf('VM-ORPHAN');
    // The search, the sort and the filters of one list say nothing of the other.
    expect(address()).toEqual({ view: 'gaps', horizon: '24' });
    expect(getMock).toHaveBeenCalledWith(`${LIST}/gaps`, { params: { sort: 'gap:ASC' } });
    expect(screen.queryByRole('combobox', { name: 'Horizon' })).toBeNull();
    fireEvent.click(cellOf(gap, 'Missing data'));
    expect(await screen.findByText('Asset page AST-20')).toBeTruthy();
  });

  it('exports the list on screen: its filters, its sort and its columns', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?type=hardware&horizon=36');
    await rowOf('ESX-09');
    await exportAs('Excel (.xlsx)');
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'eos.csv'));
    expect(getMock).toHaveBeenCalledWith(`${LIST}/export`, {
      params: { list: 'deadlines', horizon_months: 36, sort: 'date:ASC', filters: JSON.stringify({ subject_type: set(['hardware']) }), fields: COLUMNS, format: 'xlsx', ...COMMON },
      responseType: 'blob',
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Missing data' }));
    await rowOf('VM-ORPHAN');
    await exportAs('CSV');
    await waitFor(() => expect(getMock).toHaveBeenCalledWith(`${LIST}/export`, {
      params: { list: 'gaps', sort: 'gap:ASC', fields: 'gap,subject_name,related,version', format: 'csv', ...COMMON },
      responseType: 'blob',
    }));
  });

  it('says that the export failed', async () => {
    respond();
    renderPage();
    await rowOf('SQL Server');
    getMock.mockRejectedValue(new Error('down'));
    await exportAs('CSV');
    expect((await screen.findByRole('alert')).textContent).toBe('The export failed. Try again.');
  });

  const ATTACH = 'Attach a project, a request or a task';

  it('names what deals with each deadline, and what its state adds', async () => {
    respondWithActions();
    renderPage();
    const cell = async (name: string) => cellOf(await rowOf(name), 'Handled by');
    const hardware = await cell('ESX-09');
    expect(hardware.textContent).toBe('PRJ-8Ends too late');
    expect(hardware.querySelector('[aria-description]')!.getAttribute('aria-description')).toBe('PRJ-8 Host replacement: Planned end 30 Jun 27\nEnds too late');
    expect((await cell('SQL Server')).textContent).toBe('2 projects, 1 task1 server not covered');
    expect((await cell('Windows Server')).textContent).toBe('Nothing planned');
    expect((await cell('Legacy HR')).textContent).toBe('REQ-9Requested1 item you do not have access to');
  });

  it('lists in the panel what deals with the deadline, where it comes from, and what is only linked', async () => {
    respondWithActions();
    renderPage();
    const panel = await openRow('SQL Server');
    const linesUnder = (title: string) => within(within(panel).getByText(title).parentElement!).getAllByRole('listitem').map((line) => line.textContent);
    expect(linesUnder('Handled by')).toEqual([
      'PRJ-4 Database upgradeOn holdNo planned end0 of 2 servers', 'PRJ-5 Data moveIn progressPlanned end 30 Jun 271 of 2 serversFrom REQ-2', 'T-3 Check backupsOpenDue 31 Mar 271 of 2 servers',
    ]);
    expect(linesUnder('Other linked projects and requests')).toEqual([
      'PRJ-6 Server renewalIn progressPlanned end 30 Jun 271 of 2 serversAttach', 'REQ-7 AuditCandidateWanted by 30 Jun 27Attach',
    ]);
    expect(within(panel).getByText('1 server not covered')).toBeTruthy();
    expect(linesUnder('Servers')).toEqual(['SRV-SQL-01 ', 'SRV-SQL-02 Not covered']);
    // The same "+" as in the row.
    expect(within(panel).getByRole('button', { name: ATTACH })).toBeTruthy();
  });

  const SQL_ACTIONS = '/technologies/reports/end-of-support/technology%3Av16/actions';
  const HOST_ACTIONS = '/technologies/reports/end-of-support/hardware%3Aend_of_life%3Aasset-9/actions';
  const pick = async (name: string) => {
    fireEvent.click(within(await rowOf(name)).getByRole('button', { name: ATTACH }));
    // Its own button: the panel stays closed.
    expect(screen.queryByRole('region')).toBeNull();
    return screen.findByRole('listbox', { name: ATTACH });
  };
  const reads = () => getMock.mock.calls.filter(([url]) => url === '/technologies/reports/end-of-support').length;

  it('attaches one of the open records of the three families, without those already attached', async () => {
    respondWithActions();
    renderPage();
    const listbox = await pick('SQL Server');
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

  it('keeps the panel closed on a click on "+" while something is being written', async () => {
    respondWithActions();
    let written!: () => void;
    postMock.mockReturnValue(new Promise((resolve) => { written = () => resolve({ data: {} } as any); }) as any);
    renderPage();
    fireEvent.click(await within(await pick('SQL Server')).findByRole('option', { name: /Ask for it/ }));
    const plus = within(await rowOf('ESX-09')).getByRole('button', { name: ATTACH }) as HTMLButtonElement;
    await waitFor(() => expect(plus.disabled).toBe(true));
    // A disabled button takes no click: what is around it gets it.
    fireEvent.click(plus.parentElement!);
    expect(screen.queryByRole('region')).toBeNull();
    written();
    await waitFor(() => expect(plus.disabled).toBe(false));
  });

  it('attaches a linked record, and detaches the request a project came out of', async () => {
    respondWithActions();
    renderPage();
    await openRow('SQL Server');
    fireEvent.click(screen.getByRole('button', { name: 'Attach PRJ-6 to this deadline' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith(SQL_ACTIONS, { type: 'project', id: 'project-6' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Detach REQ-2' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Detach REQ-2' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith(`${SQL_ACTIONS}/request/request-2`));
    expect(screen.queryByRole('button', { name: 'Detach PRJ-5' })).toBeNull();
  });

  const open = async (row: string, kind: string) => {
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
    let dialog = await open('ESX-09', 'New project');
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

    dialog = await open('ESX-09', 'New request');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(sent(HOST_ACTIONS)).toHaveLength(2));
    expect(sent('/portfolio/requests')).toEqual([expect.objectContaining({ name: 'End of support: ESX-09', target_delivery_date: '2027-01-31', category_id: 'category-1' })]);
    expect(sent('/portfolio/requests/new/assets/bulk-replace')).toEqual([{ asset_ids: ['asset-10'] }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await free();

    // A task takes its links with it; the date is past: none.
    dialog = await open('SQL Server', 'New task');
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
    const dialog = await open('SQL Server', 'New project');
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
    const dialog = await open('ESX-09', 'New task');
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
    const dialog = await open('ESX-09', 'New project');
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
    await openRow('SQL Server');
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
    const dialog = await open('ESX-09', 'New project');
    const save = within(dialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    fireEvent.click(save);
    await waitFor(() => expect(created).toBeTruthy());
    expect(save.disabled).toBe(true);
    created();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await free();
    const before = searches();
    await pick('SQL Server');
    await waitFor(() => expect(searches()).toBe(before + 1));
  });

  it('keeps the refusal on the page when its row is gone', async () => {
    respondWithActions();
    renderPage();
    const listbox = await pick('ESX-09');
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
    fireEvent.click(within(await open('ESX-09', 'New task')).getByRole('button', { name: 'Create' }));
    expect((await screen.findByRole('alert')).textContent).toBe('End of support: ESX-09 was created but could not be attached.');
  });

  it('offers only what the person may do', async () => {
    auth.denied = ['infrastructure', 'portfolio_projects'];
    respondWithActions(['project', 'task']);
    renderPage();
    expect(within(await rowOf('SQL Server')).queryByRole('button', { name: ATTACH })).toBeNull();
    const panel = await openRow('SQL Server');
    expect(within(panel).queryByRole('button', { name: /^(Attach|Detach|Link servers)/ })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    // An application follows its own right. The families read are searched, those edited are created.
    const listbox = await pick('Legacy HR');
    expect(await within(listbox).findByRole('option', { name: /Other work/ })).toBeTruthy();
    expect(getMock.mock.calls.some(([url]) => url === '/portfolio/requests')).toBe(false);
    expect(within(listbox).getAllByRole('option', { name: /^New/ }).map((option) => option.textContent)).toEqual(['New task']);
  });

  it('reads the list and the open row again on the return to the tab, and shows the row as it is now', async () => {
    respondWithActions();
    renderPage();
    const panel = await openRow('Legacy HR');
    expect(within(panel).getByRole('link', { name: /HR rewrite/ })).toBeTruthy();
    // Meanwhile the request became a project, and the row left the page of the list.
    const base = getMock.getMockImplementation()!;
    getMock.mockImplementation(async (url: string, config?: any) => (url === LIST
      ? { data: { applications_visible: true, action_types: ['project'], items: config.params.key ? [{ ...APPLICATION, action_state: 'planned', hidden_actions: 0, other_actions: [], actions: [project(30, 'HR project')] }] : [] } } as any
      : base(url, config)));
    fireEvent(document, new Event('visibilitychange'));
    expect(await within(panel).findByRole('link', { name: /HR project/ })).toBeTruthy();
    expect(within(panel).queryByRole('link', { name: /HR rewrite/ })).toBeNull();
    expect(screen.getByText('Nothing reaches its end of support within this horizon.')).toBeTruthy();
  });

  it('has no such column for a reader of none of the three families', async () => {
    respond();
    renderPage('/it/technologies/end-of-support?handling=none');
    await rowOf('SQL Server');
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: 'Handled by' })).toBeNull());
    expect(screen.queryByText('Nothing planned')).toBeNull();
    const panel = await openRow('SQL Server');
    expect(within(panel).queryByText('Handled by')).toBeNull();
  });

  it('refuses a reader without the infrastructure right', () => {
    auth.allowed = false;
    respond();
    renderPage();
    expect(screen.getByText('Forbidden')).toBeTruthy();
    expect(getMock).not.toHaveBeenCalled();
  });
});
