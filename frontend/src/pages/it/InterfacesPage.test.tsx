import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n', () => ({ default: { t: (key: string) => key, language: 'en' } }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../components/PageHeader', () => ({ default: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</> }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: () => null }));
vi.mock('../../api', () => ({ default: { get: vi.fn(async () => ({ data: [] })), post: vi.fn() } }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({ data: { businessCriticalityLevels: [{ code: 'business_critical', label: 'Critical' }, { code: 'low', label: 'Low' }] } }),
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    byField: {
      lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'retired', label: 'Retired' }],
      interfaceDataCategory: [{ code: 'master_data', label: 'Master data' }],
    },
    labelFor: (_field: string, code: string) => ({ active: 'Active', retired: 'Retired', master_data: 'Master data',
      rest_api_sync: 'REST API', soap_webservice: 'SOAP web service', xml: 'XML', csv: 'CSV' } as Record<string, string>)[code] ?? code,
  }),
}));
const grid = vi.fn();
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
  it('filters lifecycle, criticality, data category, PII and business process on codes, with the cell labels', () => {
    render(<MemoryRouter><InterfacesPage /></MemoryRouter>);
    const column = (field: string) => lastProps().columns.find((c) => c.field === field)!;
    for (const field of ['lifecycle', 'criticality', 'data_category', 'contains_pii', 'business_process_id']) {
      expect(column(field).filter).toBe(CheckboxSetFilter);
    }
    expect(column('lifecycle').filterParams?.values).toEqual([{ value: 'active', label: 'Active' }, { value: 'retired', label: 'Retired' }]);
    expect(column('criticality').filterParams?.values).toEqual([
      { value: 'business_critical', label: 'Critical' },
      { value: 'low', label: 'Low' },
      { value: null },
    ]);
    expect(column('contains_pii').filterParams?.values).toEqual([
      { value: 'true', label: 'enums.yesNo.yes' },
      { value: 'false', label: 'enums.yesNo.no' },
    ]);
    expect(typeof column('business_process_id').filterParams?.getValues).toBe('function');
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
    expect((lastProps() as any).extraParams).toBeUndefined();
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
    expect(href.startsWith('/it/interfaces/INT-7/overview?')).toBe(true);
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
          data={{ id: 'i-1', interface_reference: 'INT-7', binding_environments: ['prod', 'pre_prod', 'QA'] }}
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
