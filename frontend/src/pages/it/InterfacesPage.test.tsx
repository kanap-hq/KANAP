import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n', () => ({ default: { t: (key: string) => key, language: 'en' }, resolveSupportedLocale: () => 'en' }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// Every right by default; a test takes the Applications member level or gives a Business Contributor profile.
const auth = vi.hoisted(() => ({ admin: true, member: true, processes: true, profile: undefined as { role?: string } | undefined }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (module: string, level: string) => module === 'business_processes' ? auth.processes : level === 'admin' ? auth.admin : level !== 'member' || auth.member, profile: auth.profile }) }));
vi.mock('../../components/PageHeader', () => ({ default: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</> }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: () => null }));
vi.mock('../../api', () => ({ default: { get: vi.fn(async (url: string) => ({ data: url.endsWith('/duplicate/options') ? { fingerprint: 'copy', companies: [] } : [] })), post: vi.fn() } }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({ data: { businessCriticalityLevels: [{ code: 'business_critical', label: 'Critical' }, { code: 'low', label: 'Low' }] } }),
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: {
      lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'retired', label: 'Retired' }],
      interfaceType: [{ code: 'partner', label: 'Partner' }],
      interfaceDataCategory: [{ code: 'master_data', label: 'Master data' }],
    },
    labelFor: (_field: string, code: string) => ({ active: 'Active', retired: 'Retired', partner: 'Partner', master_data: 'Master data',
      rest_api_sync: 'REST API', soap_webservice: 'SOAP web service', xml: 'XML', csv: 'CSV' } as Record<string, string>)[code] ?? code,
  }),
}));
const exportFile = vi.hoisted(() => vi.fn());
vi.mock('../../components/csv/serverExport', () => ({ downloadServerExport: (...args: unknown[]) => exportFile(...args) }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../components/notify/NotifyProvider', () => ({ useNotify: () => notify }));
const grid = vi.fn();
vi.mock('./components/interface-file-import/InterfaceFileImportDialog', () => ({
  default: ({ open, onImported }: { open: boolean; onImported: () => void }) => (open ? <button type="button" onClick={onImported}>import dialog</button> : null),
}));
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: unknown) => {
    grid(props);
    return null;
  },
}));

import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import InterfacesPage from './InterfacesPage';

type Col = {
  field?: string;
  filter?: unknown;
  filterParams?: { values?: unknown; getValues?: unknown };
  cellRenderer?: React.FC<any>;
};
const lastProps = () => grid.mock.calls[grid.mock.calls.length - 1][0] as { columns: Col[]; onQueryStateChange: (state: any) => void };

describe('InterfacesPage', () => {
  it('filters lifecycle, criticality, type, data category, PII and business process on codes, with the cell labels', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const column = (field: string) => lastProps().columns.find((c) => c.field === field)!;
    for (const field of ['lifecycle', 'criticality', 'interface_type', 'data_category', 'contains_pii', 'business_process_id']) {
      expect(column(field).filter).toBe(CheckboxSetFilter);
    }
    expect(column('lifecycle').filterParams?.values).toEqual([{ value: 'active', label: 'Active' }, { value: 'retired', label: 'Retired' }]);
    expect(column('criticality').filterParams?.values).toEqual([
      { value: 'business_critical', label: 'Critical' },
      { value: 'low', label: 'Low' },
      { value: null },
    ]);
    expect(column('interface_type').filterParams?.values).toEqual([{ value: 'partner', label: 'Partner' }, { value: null }]);
    expect(column('data_category').filterParams?.values).toEqual([{ value: 'master_data', label: 'Master data' }, { value: null }]);
    expect(column('contains_pii').filterParams?.values).toEqual([
      { value: 'true', label: 'enums.yesNo.yes' },
      { value: 'false', label: 'enums.yesNo.no' },
    ]);
    expect(typeof column('business_process_id').filterParams?.getValues).toBe('function');
  });

  it('names, filters and sorts the business process for its readers only', () => {
    auth.processes = false;
    try {
      render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
      const column = lastProps().columns.find((c) => c.field === 'business_process_id') as any;
      expect(column).toMatchObject({ filter: false, sortable: false, withheld: true });
      expect(column.valueFormatter({ data: { business_process_hidden: true } })).toBe('common:selects.valueUnavailable');
      expect(column.valueFormatter({ data: {} })).toBe('');
      expect(column.valueFormatter({ data: { business_process_name: 'Billing' } })).toBe('Billing');
    } finally {
      auth.processes = true;
    }
  });

  it('shows the route and filters each middleware application by reference, including namesakes', async () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const route = lastProps().columns.find((c) => c.field === 'integration_route_type') as any;
    const middleware = lastProps().columns.find((c) => c.field === 'middleware') as any;
    for (const column of [route, middleware]) {
      expect(column.defaultHidden).toBeUndefined();
      expect(column.filter).toBe(CheckboxSetFilter);
    }
    expect(route.filterParams.values).toEqual([
      { value: 'direct', label: 'enums.routeType.direct' },
      { value: 'via_middleware', label: 'enums.routeType.viaMiddleware' },
    ]);
    for (const { value, label } of route.filterParams.values) expect(route.valueFormatter({ value })).toBe(label);

    const data = { middleware: [{ name: 'Alpha', reference: 'APP-1' }, { name: 'Bridge', reference: 'APP-2' }] };
    expect(middleware.valueFormatter({ data })).toBe('Alpha, Bridge');
    expect(middleware.tooltipValueGetter({ data })).toBe('Alpha (APP-1), Bridge (APP-2)');
    expect(middleware.valueFormatter({ data: { middleware: [] } })).toBe('—');
    vi.mocked(api.get).mockResolvedValueOnce({ data: [
      { value: 'APP-2', label: 'Bridge' }, { value: 'APP-8', label: 'Bridge' }, { value: null, label: null },
    ] });
    expect(await middleware.filterParams.getValues()).toEqual([
      { value: 'APP-2', label: 'Bridge (APP-2)' },
      { value: 'APP-8', label: 'Bridge (APP-8)' },
      { value: null, label: 'pages.interfaces.noMiddleware' },
    ]);
    expect(api.get).toHaveBeenLastCalledWith('/interfaces/filter-values/middleware');
  });

  it('gives the whole criticality text in the tooltip of its cell', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const column = lastProps().columns.find((c) => c.field === 'criticality') as any;
    for (const [value, incomplete, text] of [
      ['low', false, 'Low'],
      ['business_critical', true, 'Critical (it:classification.incomplete_inheritance)'],
      [null, false, 'it:classification.not_set'],
    ] as const) {
      const valueFormatted = column.valueFormatter({ value, data: { classification_incomplete: incomplete } });
      expect(valueFormatted).toBe(text);
      expect(column.tooltipValueGetter({ value, valueFormatted })).toBe(text);
    }
  });

  it('filters on each flow code and shows the same labels in the cells and tooltips', async () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const pattern = lastProps().columns.find((c) => c.field === 'integration_pattern') as any;
    const format = lastProps().columns.find((c) => c.field === 'data_format') as any;
    const data = { integration_pattern: ['soap_webservice', 'rest_api_sync'], data_format: ['xml', 'csv'] };
    expect(pattern.valueFormatter({ data })).toBe('SOAP web service +1');
    const gridApi = { getFilterModel: () => ({ integration_pattern: { values: ['rest_api_sync'] }, data_format: { values: ['csv'] } }) };
    expect(pattern.valueFormatter({ data, api: gridApi })).toBe('REST API +1');
    expect(format.valueFormatter({ data, api: gridApi })).toBe('CSV, XML');
    expect(pattern.cellRendererParams.tooltip(data)).toBe('SOAP web service, REST API');
    expect(format.valueFormatter({ data })).toBe('XML, CSV');
    for (const column of [pattern, format]) {
      expect(column.filter).toBe(CheckboxSetFilter);
      expect(column.valueFormatter({ data: {} })).toBe('—');
      const codes = data[column.field as keyof typeof data];
      vi.mocked(api.get).mockResolvedValueOnce({ data: [...codes, 'custom', null] });
      const values = await column.filterParams.getValues();
      expect(api.get).toHaveBeenLastCalledWith(`/interfaces/filter-values/flow/${column.field}`);
      expect(values.map((v: any) => v.value)).toEqual([...codes, 'custom', null]);
      expect(values.slice(0, 2).map((v: any) => v.label).join(', ')).toBe(column.cellRendererParams.tooltip(data));
      expect(values[2].label).toBe('custom');
    }
  });

  it('shows the companies of an interface: the first one and "+N", a dash for none', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const column = lastProps().columns.find((c) => c.field === 'companies') as any;
    expect(column.headerName).toBe('pages.interfaces.columns.companies');
    expect(column.defaultHidden).toBeUndefined();
    const text = (companies: string[]) => {
      const Cell = column.cellRenderer as React.FC<any>;
      const { container, unmount } = render(
        <MemoryRouter><Cell value={companies} valueFormatted={column.valueFormatter({ value: companies })} data={{ id: 'i-1', interface_reference: 'INT-7' }} /></MemoryRouter>,
      );
      const shown = container.textContent;
      unmount();
      return shown;
    };
    expect(text([])).toBe('—');
    expect(text(['Fromage SA'])).toBe('Fromage SA');
    expect(text(['Fromage SA', 'Kaas BV', 'Lait SRL'])).toBe('Fromage SA +2');
    expect(column.valueFormatter({ value: ['Fromage SA', 'Kaas BV'], data: { whole_group: true } })).toBe('workspace.application.ownership.wholeGroup');
  });

  it('filters the companies by name, "None" standing for the interfaces without any', async () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const column = lastProps().columns.find((c) => c.field === 'companies') as any;
    expect(column.filter).toBe(CheckboxSetFilter);
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: [{ value: 'Fromage SA', label: 'Fromage SA' }, { value: null, label: null }] }) as any);
    const options = await column.filterParams.getValues();
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/interfaces/filter-values/companies');
    expect(options).toEqual([{ value: 'Fromage SA', label: 'Fromage SA' }, { value: null, label: 'pages.applications.noCompany' }]);
  });

  it('keeps what the restriction names and whether it is outside the applications as hidden columns', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const restricted = lastProps().columns.find((c) => c.field === 'restricted_companies') as any;
    expect(restricted.defaultHidden).toBe(true);
    expect(restricted.filter).toBe(CheckboxSetFilter);
    const outOfRule = lastProps().columns.find((c) => c.field === 'companies_out_of_rule') as any;
    expect(outOfRule.defaultHidden).toBe(true);
    expect(outOfRule.filterParams.values).toEqual([
      { value: 'true', label: 'enums.yesNo.yes' },
      { value: 'false', label: 'enums.yesNo.no' },
    ]);
  });

  it('sends the filter model, not flattened parameters', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    expect((lastProps() as any).extraParams).toEqual({ view: 'usages' });
  });

  it('carries sort, search and filters into the workspace link, so prev/next walks the filtered set', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const filters = {
      lifecycle: { filterType: 'set', values: ['active'] },
      integration_route_type: { filterType: 'set', values: ['via_middleware'] },
      integration_pattern: { filterType: 'set', values: ['rest_api_sync', 'soap_webservice'] },
      data_format: { filterType: 'set', values: ['csv'] },
      middleware: { filterType: 'set', values: ['APP-2', 'APP-8'] },
    };
    act(() => {
      lastProps().onQueryStateChange({ sort: 'name:ASC', q: 'pay', filterModel: filters });
    });
    const Cell = lastProps().columns.find((c) => c.field === 'name')!.cellRenderer!;
    const { container } = render(
      <MemoryRouter>
        <Cell value="Payslips" data={{ id: 'i-1', interface_reference: 'INT-7', name: 'Payslips' }} />
      </MemoryRouter>,
    );
    const href = container.querySelector('a')?.getAttribute('href') ?? '';
    expect(href.startsWith('/it/interfaces/INT-7?')).toBe(true);
    const params = new URLSearchParams(href.split('?')[1]);
    expect(params.get('sort')).toBe('name:ASC');
    expect(params.get('q')).toBe('pay');
    expect(JSON.parse(params.get('filters') ?? '{}')).toEqual(filters);
  });

  it('shows the translated environment label in the Environments column, not the raw code', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const Cell = lastProps().columns.find((c) => c.field === 'binding_environments')!.cellRenderer!;
    const { container } = render(
      <MemoryRouter>
        <Cell
          value={['prod', 'pre_prod']}
          data={{ id: 'i-1', interface_reference: 'INT-7', interface_instance_environments: ['prod', 'pre_prod', 'QA'] }}
        />
      </MemoryRouter>,
    );
    expect(container.textContent).toContain('enums.environment.prod');
    expect(container.textContent).toContain('enums.environment.preProd');
    expect(container.textContent).toContain('enums.environment.qa');
    expect(container.textContent).not.toMatch(/PROD|PRE-PROD|PRE_PROD/);
  });

  it('keeps the duplicate dialog open while the copy is on its way, then closes as before', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    let fail: () => void = () => undefined;
    apiPost.mockImplementation(() => new Promise((_resolve, reject) => { fail = () => reject(new Error('down')); }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<MemoryRouter><ThemeProvider theme={createAppTheme('light')}><InterfacesPage /></ThemeProvider></MemoryRouter>);
    act(() => {
      (lastProps() as any).onSelectionChanged([{ id: 'i-1', name: 'Payslips' }]);
    });
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.duplicateInterface' }));
    const dialogName = { name: 'it:pages.interfaces.duplicateDialogTitle' };
    await waitFor(() => expect(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
    expect(await screen.findByRole('button', { name: 'it:pages.interfaces.duplicate', busy: true })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'labels.closeDialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
    fireEvent.keyDown(screen.getByRole('dialog', dialogName), { key: 'Escape' });
    // Longer than the closing transition: a dialog closed here would be gone.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
    expect(screen.getByRole('dialog', dialogName)).toBeInTheDocument();

    // The copy fails: the dialog is still there with the error, and Escape now closes it.
    await act(async () => { fail(); });
    expect(await screen.findByText('messages.duplicateInterfaceFailed')).toBeInTheDocument();
    expect(screen.getByRole('dialog', dialogName)).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog', dialogName), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', dialogName)).toBeNull());
  });

  // The copy comes back after the await: the page may have left the list in the meantime.
  const duplicate = async (gridApi: unknown) => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockResolvedValue({ data: { id: 'i-2', name: 'Payslips copy' } });
    render(<MemoryRouter><ThemeProvider theme={createAppTheme('light')}><InterfacesPage /></ThemeProvider></MemoryRouter>);
    act(() => { (lastProps() as any).onSelectionChanged([{ id: 'i-1', name: 'Payslips' }]); });
    act(() => { (lastProps() as any).onGridApiReady(gridApi); });
    fireEvent.click(screen.getByRole('button', { name: 'pages.interfaces.duplicateInterface' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
    // The list asks for its rows again: the copy came back, and the grid is touched after that.
    await waitFor(() => expect((lastProps() as any).refreshKey).toBe(1));
  };

  it('leaves the selection of a grid the page left while the copy was on its way alone', async () => {
    const deselectAll = vi.fn();
    await duplicate({ isDestroyed: () => true, deselectAll });
    expect(deselectAll).not.toHaveBeenCalled();
  });

  it('clears the selection of a grid still there when the copy comes back', async () => {
    const deselectAll = vi.fn();
    await duplicate({ isDestroyed: () => false, deselectAll });
    expect(deselectAll).toHaveBeenCalledTimes(1);
  });
});

// Real ids, as the server answers them.
const INT_7 = '3f2b8c1d-9a4e-4b7f-8c2d-1e5f6a7b8c9d';
const SELECTED = '?environment=qa&used_environment=prod&outside_interface_instance_environment=true&cross_environment=true';

function Where() {
  return <div data-testid="where">{useLocation().search}</div>;
}
const renderList = (search = '') => render(
  <MemoryRouter initialEntries={[`/it/interfaces${search}`]}>
    <ThemeProvider theme={createAppTheme('light')}><InterfacesPage /><Where /></ThemeProvider>
  </MemoryRouter>,
);
const hrefOf = () => {
  const Cell = lastProps().columns.find((c) => c.field === 'name')!.cellRenderer!;
  const { container, unmount } = render(<MemoryRouter><Cell value="Payslips" data={{ id: INT_7, interface_reference: 'INT-7', name: 'Payslips' }} /></MemoryRouter>);
  const href = container.querySelector('a')?.getAttribute('href') ?? '';
  unmount();
  return href;
};
const blobRefusal = (status: number, body: Record<string, unknown>) => Object.assign(new Error(`status ${status}`), {
  response: { status, data: new Blob([JSON.stringify(body)], { type: 'application/json' }) },
});

describe('InterfacesPage, interface model', () => {
  afterEach(() => { auth.admin = true; auth.member = true; auth.profile = undefined; exportFile.mockReset(); notify.mockReset(); });

  it('lets a member select an interface for a copy without granting deletion', () => {
    auth.admin = false;
    renderList();
    expect((lastProps() as any).enableRowSelection).toBe(true);
    act(() => { (lastProps() as any).onSelectionChanged([{ id: 'i-1', name: 'Payslips' }]); });
    expect(screen.getByRole('button', { name: 'pages.interfaces.duplicateInterface' })).toBeEnabled();
  });

  it('reads the usage projection, under the selection of its address', () => {
    renderList();
    expect((lastProps() as any).extraParams).toEqual({ view: 'usages' });
    expect((lastProps() as any).extraNarrows).toBe(false);
    cleanup();
    renderList(SELECTED);
    expect((lastProps() as any).extraParams).toEqual({
      view: 'usages', environment: 'qa', used_environment: 'prod', outside_interface_instance_environment: 'true', cross_environment: 'true',
    });
    expect((lastProps() as any).extraNarrows).toBe(true);
    // The workspace link carries it, so prev/next walks the same rows and the way back keeps it.
    const params = new URLSearchParams(hrefOf().split('?')[1]);
    expect([params.get('environment'), params.get('used_environment'), params.get('cross_environment')]).toEqual(['qa', 'prod', 'true']);
  });

  it('writes each setting of its menu into the address and the request, and clears it', async () => {
    renderList('?sort=name:ASC');
    const toolbar = render(<ThemeProvider theme={createAppTheme('light')}>{(lastProps() as any).toolbarExtras}</ThemeProvider>);
    fireEvent.mouseDown(toolbar.getByRole('combobox', { name: 'components.interfaceSelection.deployments' }));
    fireEvent.click(screen.getByRole('option', { name: 'components.interfaceSelection.crossing' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('?sort=name%3AASC&cross_environment=true'));
    expect((lastProps() as any).extraParams).toEqual({ view: 'usages', cross_environment: 'true' });
    act(() => { (lastProps() as any).onResetFilters(); });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('?sort=name%3AASC'));
    expect((lastProps() as any).extraParams).toEqual({ view: 'usages' });
  });

  it('reads the counts of the selection under the column ids of today, and adds the instances', () => {
    renderList();
    const column = (field: string) => lastProps().columns.find((c) => c.field === field) as any;
    const data = { environment_coverage: 3, bindings_count: 9, environment_count: 1, interface_instance_count: 2, usage_count: 4 };
    expect(column('environment_coverage').valueFormatter({ value: 3, data })).toBe('1');
    expect(column('bindings_count').valueFormatter({ value: 9, data })).toBe('4');
    expect(column('interface_instance_count').defaultHidden).toBe(true);
    expect(column('interface_instance_count').sortable).not.toBe(false);
    expect(column('interface_instance_count').valueFormatter({ value: 2, data })).toBe('2');
    for (const field of ['environment_coverage', 'bindings_count', 'interface_instance_count']) {
      expect(column(field).headerTooltip).toBe('components.interfaceSelection.counted');
    }
  });

  it('shows the attachments of the instances kept, as the server lists them, with and without a selection', () => {
    const shown = (data: Record<string, unknown>) => {
      const Cell = lastProps().columns.find((c) => c.field === 'binding_environments')!.cellRenderer!;
      const { container, unmount } = render(<MemoryRouter><Cell data={{ id: INT_7, interface_reference: 'INT-7', ...data }} /></MemoryRouter>);
      const text = container.textContent;
      unmount();
      return text;
    };
    const row = { binding_environments: ['prod', 'qa'], environment_count: 1, interface_instance_environments: ['qa'] };
    renderList();
    expect(shown({ ...row, interface_instance_environments: ['prod', 'qa'], environment_count: 2 })).toBe('enums.environment.prodenums.environment.qa');
    cleanup();
    renderList('?used_environment=prod');
    // A row kept by its QA instance alone: QA only, as the Environments count says 1.
    expect(shown(row)).toBe('enums.environment.qa');
    expect(shown({ ...row, interface_instance_environments: ['prod', 'qa'], environment_count: 2 })).toBe('enums.environment.prodenums.environment.qa');
    expect(shown({ ...row, interface_instance_environments: [] })).toBe('');
  });

  it('sorts the three count columns on the server field', () => {
    const sortable = () => ['environment_coverage', 'bindings_count'].map((field) => (lastProps().columns.find((c) => c.field === field) as any).sortable);
    renderList();
    expect(sortable()).toEqual([true, true]);
    const { serverSort } = lastProps() as any;
    expect(['environment_coverage:DESC', 'bindings_count:ASC', 'interface_instance_count:ASC'].map(serverSort))
      .toEqual(['environment_count:DESC', 'usage_count:ASC', 'interface_instance_count:ASC']);
  });

  it('words a selection the server refuses and offers to clear it, never the English of the server', async () => {
    renderList('?environment=nowhere&q=pay');
    const { renderLoadError } = lastProps() as any;
    const refused = Object.assign(new Error('Request failed with status code 400'), {
      response: { status: 400, data: { code: 'INTERFACE_QUERY_INVALID', message: 'Invalid environment "nowhere"', params: { field: 'environment' } } },
    });
    expect(renderLoadError(Object.assign(new Error('down'), { response: { status: 500, data: {} } }))).toBeNull();
    const alert = render(<ThemeProvider theme={createAppTheme('light')}>{renderLoadError(refused)}</ThemeProvider>);
    expect(alert.getByText('components.interfaceSelection.invalid')).toBeInTheDocument();
    expect(alert.queryByText(/Invalid environment/)).toBeNull();
    fireEvent.click(alert.getByRole('button', { name: 'components.interfaceSelection.clear' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('?q=pay'));
  });

  it('offers the import of the file to an Applications member, opens it and reloads the list after a load', async () => {
    renderList();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.import' }));
    fireEvent.click(screen.getByRole('button', { name: 'import dialog' }));
    await waitFor(() => expect((lastProps() as any).refreshKey).toBe(1));
    cleanup();
    auth.member = false;
    renderList();
    expect(screen.queryByRole('button', { name: 'common:buttons.import' })).toBeNull();
    cleanup();
    auth.member = true;
    auth.profile = { role: 'Business Contributor' };
    renderList();
    expect(screen.queryByRole('button', { name: 'common:buttons.import' })).toBeNull();
  });

  it('exports the interfaces of its search, filters and selection, and says the warnings of the file', async () => {
    exportFile.mockResolvedValue({ warnings: ['INTERFACE_FILE_LINKS_WITHHELD'] });
    renderList('?environment=qa&used_environment=prod');
    const filters = { lifecycle: { filterType: 'set', values: ['active'] } };
    act(() => { lastProps().onQueryStateChange({ sort: 'name:ASC', q: 'pay', filterModel: filters }); });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.export' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'ops:reports.shared.exportCsv' }));
    await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1));
    expect(exportFile.mock.calls[0][0]).toEqual({
      url: '/interface-files/export', format: 'csv', language: 'en', fileBase: 'interfaces',
      params: { q: 'pay', filters: JSON.stringify(filters), environment: 'qa', used_environment: 'prod', file_version: 'auto' },
    });
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ message: 'components.interfaceSelection.linksWithheld', tone: 'info' }));

    const refusals: Array<[Error, string]> = [
      [blobRefusal(400, { code: 'INTERFACE_QUERY_INVALID', message: 'Invalid used_environment "x"' }), 'pages.interfaces.exportErrors.invalid'],
      [blobRefusal(400, { code: 'INTERFACE_FILE_TOO_LARGE', message: 'Too many rows' }), 'pages.interfaces.exportErrors.exportTooLarge'],
      [blobRefusal(403, { message: 'Forbidden resource' }), 'pages.interfaces.exportErrors.exportForbidden'],
      [blobRefusal(404, { message: 'Not found' }), 'pages.interfaces.exportErrors.exportFailed'],
    ];
    for (const [error, sentence] of refusals) {
      exportFile.mockRejectedValueOnce(error);
      fireEvent.click(screen.getByRole('button', { name: 'common:buttons.export' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'ops:reports.shared.exportCsv' }));
      expect(await screen.findByText(sentence)).toBeInTheDocument();
      expect(screen.queryByText(/Invalid used|Too many rows|Forbidden resource|Not found/)).toBeNull();
    }
  });
});
