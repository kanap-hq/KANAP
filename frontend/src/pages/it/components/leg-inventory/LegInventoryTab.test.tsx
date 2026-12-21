import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import { NotifyProvider } from '../../../../components/notify/NotifyProvider';
import LegInventoryTab from './LegInventoryTab';
import type { InventoryDeployment, LegInventoryPage, LegLine } from './types';

const get = vi.hoisted(() => vi.fn());
const exportFile = vi.hoisted(() => vi.fn());
const mocks = vi.hoisted(() => ({ admin: { on: false }, preview: vi.fn(), apply: vi.fn() }));
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock('../../../../components/csv/serverExport', () => ({ downloadServerExport: (...args: unknown[]) => exportFile(...args) }));
vi.mock('../../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (_: string, level: string) => level !== 'admin' || mocks.admin.on }) }));
vi.mock('../../../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../api/endpoints/interfaceChanges')>()),
  previewInterfaceChange: (...args: unknown[]) => mocks.preview(...args),
  applyInterfaceChange: (...args: unknown[]) => mocks.apply(...args),
}));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: {}, labelFor: (_field: string, code?: string | null) => code || '' }) }));
vi.mock('../../../../components/history/RecordHistoryButton', () => ({ default: () => null }));

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const EAI = '4f8a2c1e-6b3d-4e9f-a7c5-1d2e3f4a5b6c';
const DPI = '5a9b3d2f-7c4e-4f0a-b8d6-2e3f4a5b6c7d';
const LAB = '6b0c4e3a-8d5f-4a1b-9c7e-3f4a5b6c7d8e';
const deployment = (id: string, applicationId: string, name: string, reference: string, environment: string): InventoryDeployment => ({
  id, application_id: applicationId, environment, name: null, companies: [], shared: true, alone: true,
  application_name: name, application_reference: reference,
});
const DPI_PROD = deployment('7c1d5f4b-9e6a-4b2c-8d8f-4a5b6c7d8e9f', DPI, 'DPI', 'APP-1', 'prod');
const EAI_PROD = deployment('8d2e6a5c-0f7b-4c3d-9e9a-5b6c7d8e9f0a', EAI, 'EAI', 'APP-3', 'prod');
const LAB_PROD = deployment('9e3f7b6d-1a8c-4d4e-8f0b-6c7d8e9f0a1b', LAB, 'Laboratoire', 'APP-2', 'prod');
const LAB_QA = deployment('0f4a8c7e-2b9d-4e5f-9a1c-7d8e9f0a1b2c', LAB, 'Laboratoire', 'APP-2', 'qa');
const INT31 = { id: '1a5b9d8f-3c0e-4f6a-8b2d-8e9f0a1b2c3d', interface_reference: 'INT-31', name: 'Movements' };
const INT32 = { id: '2b6c0e9a-4d1f-4a7b-9c3e-9f0a1b2c3d4e', interface_reference: 'INT-32', name: 'Stock' };
const INT34 = { id: '3c7d1f0b-5e2a-4b8c-8d4f-0a1b2c3d4e5f', interface_reference: 'INT-34', name: 'Results' };
const usage = (bindingId: string, item: typeof INT31, instanceId: string, instanceName: string | null, environment: string) => ({
  interface_binding_id: bindingId, interface: item, interface_instance_id: instanceId, interface_instance_name: instanceName, environment,
});
const counts = (usage_count: number, interface_count: number, interface_instance_count: number) => ({ usage_count, interface_count, interface_instance_count });
const line = (over: Partial<LegLine>): LegLine => ({
  kind: 'definition', shared_leg_id: null, shared_leg_name: null, interface_leg_id: null, interface: null, side: 'source',
  business_application: { id: DPI, name: 'DPI' }, flow_count: 0, configurations: [], private_cells: [], unbound_interfaces: [],
  ...counts(0, 0, 0), ...over,
});

// The common extraction of INT-31 and INT-32 (Prod and QA instances on one Prod pair), a definition with an unused
// configuration and an interface attached without binding, a definition without flow, and INT-31's private load
// whose QA instance runs through the production middleware.
const LINES: LegLine[] = [
  line({
    shared_leg_id: '4d8e2a1c-6f3b-4c9d-9e5a-1b2c3d4e5f6a', shared_leg_name: 'DPI movements', flow_count: 2, ...counts(3, 2, 3),
    configurations: [{
      id: '5e9f3b2d-7a4c-4d0e-8f6b-2c3d4e5f6a7b', scope: 'shared', status: 'active', source_deployment: DPI_PROD, target_deployment: EAI_PROD,
      usages: [
        usage('6f0a4c3e-8b5d-4e1f-9a7c-3d4e5f6a7b8c', INT31, 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', 'North', 'prod'),
        usage('7a1b5d4f-9c6e-4f2a-8b8d-4e5f6a7b8c9d', INT31, 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e', null, 'qa'),
        usage('8b2c6e5a-0d7f-4a3b-9c9e-5f6a7b8c9d0e', INT32, 'c3d4e5f6-a7b8-4c9d-8e1f-2a3b4c5d6e7f', null, 'prod'),
      ],
      ...counts(3, 2, 3),
    }],
  }),
  line({
    shared_leg_id: '9c3d7f6b-1e8a-4b4c-8d0f-6a7b8c9d0e1f', shared_leg_name: 'Lab results', side: 'target', flow_count: 1,
    business_application: { id: LAB, name: 'Laboratoire' },
    configurations: [{ id: '0d4e8a7c-2f9b-4c5d-9e1a-7b8c9d0e1f2a', scope: 'shared', status: 'active', source_deployment: EAI_PROD,
      target_deployment: LAB_PROD, usages: [], ...counts(0, 0, 0) }],
    unbound_interfaces: [INT34],
  }),
  line({ shared_leg_id: '1e5f9b8d-3a0c-4d6e-8f2b-8c9d0e1f2a3b', shared_leg_name: 'Orders' }),
  line({
    kind: 'private_leg', interface_leg_id: '2f6a0c9e-4b1d-4e7f-9a3c-9d0e1f2a3b4c', interface: INT31, side: 'target', flow_count: 1,
    business_application: { id: LAB, name: 'Laboratoire' }, ...counts(2, 1, 2),
    private_cells: [
      { ...usage('3a7b1d0f-5c2e-4f8a-8b4d-0e1f2a3b4c5d', INT31, 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', null, 'prod'),
        scope: 'private', status: 'active', source_deployment: EAI_PROD, target_deployment: LAB_PROD },
      { ...usage('4b8c2e1a-6d3f-4a9b-9c5e-1f2a3b4c5d6e', INT31, 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e', 'Acceptance', 'qa'),
        scope: 'private', status: 'active', source_deployment: EAI_PROD, target_deployment: LAB_QA },
    ],
  }),
];
const page = (over: Partial<LegInventoryPage> = {}): { data: LegInventoryPage } => ({ data: { items: LINES, total: LINES.length, limit: 50, offset: 0, ...over } });
const refusal = (status: number) => Object.assign(new Error(`status ${status}`), { response: { status, data: {} } });
// A refused download: the server's JSON error arrives as a blob.
const blobRefusal = (status: number, body: Record<string, unknown>) => Object.assign(new Error(`status ${status}`), {
  response: { status, data: new Blob([JSON.stringify(body)], { type: 'application/json' }) },
});

function Location() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderTab(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}><NotifyProvider>
        <MemoryRouter initialEntries={[`/it/applications/APP-3/legs${search}`]}>
          <Routes>
            <Route path="/it/applications/:id/:tab" element={<>
              <LegInventoryTab applicationId={EAI} interfaceHref={(id) => `/it/interfaces/${id}/environments`} />
              <Location />
            </>} />
          </Routes>
        </MemoryRouter>
      </NotifyProvider></ThemeProvider>
    </QueryClientProvider>,
  );
}

/** The reads of the half-interface card, by address; the inventory's page for the rest. */
function serve(routes: Record<string, unknown>) {
  get.mockImplementation(async (url: string) => {
    if (url === '/interface-shared-legs/inventory') return page();
    if (url in routes) return { data: typeof routes[url] === 'function' ? (routes[url] as () => unknown)() : routes[url] };
    if (url.endsWith('/usages')) return { data: { items: [], unbound_interfaces: [] } };
    if (url.endsWith('/configurations')) return { data: { items: [] } };
    throw refusal(404);
  });
}
const card = (id: string, name: string, legCount: number) => ({
  id, name, leg_type: 'extract', side: 'source', business_application: { id: DPI, name: 'DPI' }, middleware_application: { id: EAI, name: 'EAI' },
  trigger_type: 'batch', integration_pattern: 'file', data_format: 'csv', job_name: null, leg_count: legCount, interface_count: 0, interface_instance_count: 0,
});
const sharingPreview = (command: unknown, removes: Array<{ table: string; id: string }>) => ({
  command, creates: [], updates: [], removes, differences: [], losses: [], gaps: [], links_to_check: [], blockers: [], requires_confirmation: true,
  fingerprint: 'fp-1', scope: { interface_ids: [], interface_instances: [], environments: [], interface_count: 0, interface_instance_count: 0, environment_count: 0 },
});
const inventoryReads = () => get.mock.calls.filter(([url]) => url === '/interface-shared-legs/inventory').length;
const params = () => get.mock.calls.map(([url, options]) => [url, (options as { params: unknown }).params]);
const lineRow = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').slice(1).map((cell) => cell.textContent);

describe('LegInventoryTab', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    get.mockReset();
    exportFile.mockReset();
    mocks.admin.on = false;
    mocks.preview.mockReset();
    mocks.apply.mockReset();
  });
  afterEach(() => cleanup());

  it('lists a line per half-interface or private leg, with its kind, direction, business application and distinct counts', async () => {
    get.mockResolvedValue(page());
    renderTab();
    expect(await screen.findByText('DPI movements')).toBeInTheDocument();
    expect(cells(lineRow('DPI movements'))).toEqual(['DPI movements', 'Half-interface', 'To the middleware', 'DPI', '2', '3']);
    expect(cells(lineRow('Lab results'))).toEqual(['Lab results', 'Half-interface', 'From the middleware', 'Laboratoire', '0', '0']);
    // A half-interface without interface or configuration stays.
    expect(cells(lineRow('Orders'))).toEqual(['Orders', 'Half-interface', 'To the middleware', 'DPI', '0', '0']);
    const privateLeg = screen.getByRole('link', { name: /Movements/ });
    expect(privateLeg.getAttribute('href')).toBe('/it/interfaces/INT-31/environments');
    expect(cells(privateLeg.closest('tr') as HTMLElement)).toEqual(['INT-31Movements', 'Private leg', 'From the middleware', 'Laboratoire', '1', '2']);
    expect(screen.getByText('4 legs')).toBeInTheDocument();
    expect(params()).toEqual([['/interface-shared-legs/inventory', { middleware_application_id: EAI, limit: 50, offset: 0 }]]);
  });

  it('unfolds a line on the data already read: used and unused configurations, private bindings, interfaces without binding', async () => {
    get.mockResolvedValue(page());
    renderTab();
    await screen.findByText('DPI movements');
    for (const name of ['DPI movements', 'Lab results', 'Orders']) fireEvent.click(lineRow(name));
    fireEvent.click(screen.getByRole('button', { name: 'Details of Movements' }));
    expect(screen.getAllByRole('heading', { name: 'Shared configurations' })).toHaveLength(2);
    expect(screen.getByText('3 usages')).toBeInTheDocument();
    expect(screen.getByText('Unused')).toBeInTheDocument();
    expect(screen.getAllByText((_, node) => node?.tagName === 'TD' && node.textContent === 'DPI · Prod → EAI · Prod')).toHaveLength(1);
    // The interface attached without binding is not an unused configuration.
    expect(screen.getByRole('heading', { name: 'Interfaces attached without binding' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Results/ }).getAttribute('href')).toBe('/it/interfaces/INT-34/environments');
    expect(screen.getByText('No shared configuration and no binding.')).toBeInTheDocument();
    // The private bindings: the instance by its name, else its attachment, and the QA one using production marked.
    expect(screen.getByRole('heading', { name: 'Private bindings' })).toBeInTheDocument();
    expect(screen.getByText('Acceptance')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Environment QA, uses a Prod deployment' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /uses a/ })).toHaveLength(1);
    const unfolded = screen.getAllByRole('button', { expanded: true });
    expect(unfolded).toHaveLength(4);
    for (const button of unfolded) expect(document.getElementById(button.getAttribute('aria-controls') ?? '')).not.toBeNull();
    // Unfolding reads nothing more, and no identifier shows.
    expect(get).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toMatch(UUID);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Orders' }));
    expect(screen.queryByText('No shared configuration and no binding.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Details of Orders' }).getAttribute('aria-controls')).toBeNull();
  });

  it('says a private leg without usage has no binding', async () => {
    const INT36 = { id: '5d9e3a2c-7f4b-4c0d-8e6a-2b3c4d5e6f7a', interface_reference: 'INT-36', name: 'Samples' };
    get.mockResolvedValue(page({ items: [line({ kind: 'private_leg', interface_leg_id: '6e0f4b3d-8a5c-4d1e-9f7b-3c4d5e6f7a8b', interface: INT36, flow_count: 1 })], total: 1 }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Details of Samples' }));
    expect(screen.getByText('No binding.')).toBeInTheDocument();
    expect(screen.queryByText('No shared configuration and no binding.')).toBeNull();
  });

  it('brings a page beyond the last back to the last one, and an empty list back to the first', async () => {
    get.mockImplementation(async (_url: string, options: { params: { offset: number } }) => (options.params.offset >= 100
      ? page({ items: [], total: 60, offset: options.params.offset }) : page({ total: 60, offset: options.params.offset })));
    renderTab('?legs_page=5&q=billing');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?legs_page=2&q=billing'));
    expect(await screen.findByText('51 to 54 of 60')).toBeInTheDocument();
    expect(screen.queryByText(/No leg/)).toBeNull();
    cleanup();
    get.mockReset();
    get.mockResolvedValue(page({ items: [], total: 0 }));
    renderTab('?legs_page=3');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(''));
    expect(await screen.findByText('No leg yet.')).toBeInTheDocument();
    expect(params()[params().length - 1]).toEqual(['/interface-shared-legs/inventory', { middleware_application_id: EAI, limit: 50, offset: 0 }]);
  });

  it('sends the search and the direction to the server, keeps them in the address and reads nothing in the browser', async () => {
    get.mockResolvedValue(page());
    renderTab();
    await screen.findByText('DPI movements');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search the legs' }), { target: { value: 'mouv' } });
    await waitFor(() => expect(params()).toContainEqual(['/interface-shared-legs/inventory', { middleware_application_id: EAI, limit: 50, offset: 0, q: 'mouv' }]));
    expect(screen.getByTestId('location').textContent).toBe('?legs_q=mouv');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Direction' }));
    fireEvent.click(await screen.findByRole('option', { name: 'From the middleware' }));
    await waitFor(() => expect(params()).toContainEqual(['/interface-shared-legs/inventory', { middleware_application_id: EAI, limit: 50, offset: 0, q: 'mouv', side: 'target' }]));
    expect(new URLSearchParams(screen.getByTestId('location').textContent ?? '').get('legs_side')).toBe('target');
    // The server's answer is shown as is.
    expect(await screen.findByText('Orders')).toBeInTheDocument();
  });

  it('pages on the server, with its total, from the page in the address', async () => {
    get.mockResolvedValue(page({ total: 120, offset: 50 }));
    renderTab('?legs_page=2&q=billing');
    await screen.findByText('DPI movements');
    expect(params()).toEqual([['/interface-shared-legs/inventory', { middleware_application_id: EAI, limit: 50, offset: 50 }]]);
    expect(screen.getByText('51 to 54 of 120')).toBeInTheDocument();
    expect(screen.getByText('120 legs')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(params()).toContainEqual(['/interface-shared-legs/inventory', { middleware_application_id: EAI, limit: 50, offset: 100 }]));
    expect(screen.getByTestId('location').textContent).toBe('?legs_page=3&q=billing');
    fireEvent.click(await screen.findByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?legs_page=2&q=billing'));
    fireEvent.click(await screen.findByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?q=billing'));
  });

  it('exports the register of the middleware alone, without the search or the direction', async () => {
    get.mockResolvedValue(page());
    exportFile.mockResolvedValue(undefined);
    renderTab('?legs_q=mouv&legs_side=source');
    await screen.findByText('DPI movements');
    const button = screen.getByRole('button', { name: 'Export the register' });
    const hint = 'The file holds the interfaces of this middleware that the instance selection keeps, whatever the search and the direction.';
    // The tooltip is the button's own, and gives way to the menu of formats.
    expect(button.getAttribute('aria-description')).toBe(hint);
    fireEvent.mouseOver(button);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(hint);
    fireEvent.click(button);
    const csv = await screen.findByRole('menuitem', { name: 'CSV' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    fireEvent.mouseOver(csv);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(csv);
    await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1));
    expect(exportFile.mock.calls[0][0]).toEqual({
      url: '/interface-files/export', format: 'csv', language: 'en', params: { middleware_application_id: EAI, file_version: 'auto' }, fileBase: 'interfaces',
    });
    exportFile.mockRejectedValueOnce(refusal(500));
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    expect(await screen.findByText('The register could not be exported.')).toBeInTheDocument();
  });

  it('says why the server refuses the register, in the screen language, without its code or its English', async () => {
    get.mockResolvedValue(page());
    renderTab();
    await screen.findByText('DPI movements');
    const refusals: Array<[Error, string]> = [
      [blobRefusal(400, { code: 'INTERFACE_FILE_TOO_LARGE', message: 'The file would hold more than 10000 rows. Export fewer interfaces.', params: { max: '10000' } }),
        'The register holds too many rows for one file.'],
      [blobRefusal(404, { statusCode: 404, message: 'Application not found' }), 'This middleware no longer exists.'],
      [blobRefusal(403, { code: 'MODULE_RIGHT_REQUIRED', message: 'Applications reader required' }), 'Your access does not allow exporting this register.'],
      [blobRefusal(400, { code: 'SOMETHING_ELSE', message: 'Other' }), 'The register could not be exported.'],
    ];
    for (const [error, sentence] of refusals) {
      exportFile.mockRejectedValueOnce(error);
      fireEvent.click(screen.getByRole('button', { name: 'Export the register' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
      expect(await screen.findByText(sentence)).toBeInTheDocument();
      expect(screen.queryByText(/INTERFACE_FILE_TOO_LARGE|MODULE_RIGHT_REQUIRED|not found|rows\. Export/)).toBeNull();
    }
    await i18n.changeLanguage('fr');
    exportFile.mockRejectedValueOnce(refusals[0][0]);
    fireEvent.click(screen.getByRole('button', { name: 'Exporter le registre' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    expect(await screen.findByText('Le registre compte trop de lignes pour un seul fichier.')).toBeInTheDocument();
  });

  it('says an application gone, without offering to try again', async () => {
    get.mockRejectedValue(refusal(404));
    renderTab();
    expect(await screen.findByText('This application no longer exists.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByText(/No leg/)).toBeNull();
  });

  it('says a read in progress, offers to retry a failed one, and never reads either as no leg', async () => {
    get.mockReturnValueOnce(new Promise(() => undefined));
    renderTab();
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('No leg yet.')).toBeNull();
    cleanup();
    get.mockReset();
    get.mockRejectedValueOnce(refusal(500)).mockResolvedValueOnce(page({ items: [], total: 0 }));
    renderTab();
    expect(await screen.findByText('The legs could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('No leg yet.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No leg yet.')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('names a refusal of access, and clears the filters the server refuses', async () => {
    get.mockRejectedValue(refusal(403));
    renderTab();
    expect(await screen.findByText('Legs not readable with your access.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export the register' })).toBeNull();
    cleanup();
    get.mockReset();
    get.mockImplementation(async (_url: string, options: { params: Record<string, unknown> }) => {
      if (options.params.side === 'left') throw refusal(400);
      return page({ items: [], total: 0 });
    });
    renderTab('?legs_side=left&legs_q=x&legs_environment=qa&q=billing');
    expect(await screen.findByText('These filters cannot be read.')).toBeInTheDocument();
    expect(screen.queryByText(/No leg/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(await screen.findByText('No leg yet.')).toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toBe('?q=billing');
    expect(params()[params().length - 1]).toEqual(['/interface-shared-legs/inventory', { middleware_application_id: EAI, limit: 50, offset: 0 }]);
  });

  it('sends the instance selection of its address to the inventory and the export, says the warnings of the file, and clears it', async () => {
    get.mockResolvedValue(page());
    exportFile.mockResolvedValue({ warnings: ['INTERFACE_FILE_LINKS_WITHHELD'] });
    renderTab('?legs_environment=qa&legs_used_environment=prod&legs_page=2&environment=prod');
    await screen.findByText('DPI movements');
    expect(params()[0]).toEqual(['/interface-shared-legs/inventory', {
      middleware_application_id: EAI, limit: 50, offset: 50, environment: 'qa', used_environment: 'prod',
    }]);
    expect(screen.getByRole('button', { name: 'Instances (2)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export the register' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1));
    expect(exportFile.mock.calls[0][0].params).toEqual({ middleware_application_id: EAI, file_version: 'auto', environment: 'qa', used_environment: 'prod' });
    expect(await screen.findByText('The file holds no network link: your access does not include Infrastructure.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/INTERFACE_FILE_LINKS_WITHHELD/);

    // A setting of the menu goes to the address under the tab's names and back to the first page.
    fireEvent.click(screen.getByRole('button', { name: 'Instances (2)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Crosses environments' }));
    const address = () => Object.fromEntries(new URLSearchParams(screen.getByTestId('location').textContent ?? ''));
    await waitFor(() => expect(address()).toEqual({
      environment: 'prod', legs_environment: 'qa', legs_used_environment: 'prod', legs_cross_environment: 'true',
    }));
    await waitFor(() => expect(params()[params().length - 1][1]).toEqual({
      middleware_application_id: EAI, limit: 50, offset: 0, environment: 'qa', used_environment: 'prod', cross_environment: 'true',
    }));
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Instances' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear the instance selection' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?environment=prod'));
    expect(screen.getByRole('button', { name: 'Instances' })).toBeInTheDocument();
  }, 20_000);

  it('opens the card of any half-interface from its name, used or not, and reads the inventory again once it is deleted', async () => {
    mocks.admin.on = true;
    const ORDERS = LINES[2].shared_leg_id!;
    serve({
      [`/interface-shared-legs/${ORDERS}`]: card(ORDERS, 'Orders', 0),
      [`/interface-shared-legs/${LINES[0].shared_leg_id}`]: card(LINES[0].shared_leg_id!, 'DPI movements', 2),
    });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'DPI movements' }));
    const used = await screen.findByRole('dialog', { name: /DPI movements/ });
    expect(await within(used).findByText('No interface uses this half-interface.')).toBeInTheDocument();
    // A half-interface in use is only shown; its name does not unfold its line.
    expect(within(used).queryByRole('button', { name: 'Delete' })).toBeNull();
    // Read with the rest of the page, hidden while the card is open.
    expect(screen.queryByRole('heading', { name: 'Shared configurations', hidden: true })).toBeNull();
    fireEvent.keyDown(used, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Orders' }));
    const unused = await screen.findByRole('dialog', { name: /Orders/ });
    mocks.preview.mockImplementation((command: unknown) => Promise.resolve(sharingPreview(command, [{ table: 'interface_shared_legs', id: ORDERS }])));
    mocks.apply.mockResolvedValue({ creates: [], updates: [], removes: [{ table: 'interface_shared_legs', id: ORDERS }] });
    fireEvent.click(await within(unused).findByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete the half-interface' });
    expect(await within(confirm).findByText('The half-interface Orders is deleted.')).toBeInTheDocument();
    expect(mocks.preview).toHaveBeenCalledWith({ operation: 'delete_shared_leg', shared_leg_id: ORDERS }, expect.anything());
    const cardReads = () => get.mock.calls.filter(([url]) => String(url).startsWith(`/interface-shared-legs/${ORDERS}`));
    const before = cardReads();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({ operation: 'delete_shared_leg', shared_leg_id: ORDERS }, 'fp-1'));
    await waitFor(() => expect(inventoryReads()).toBe(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(cardReads()).toEqual(before);
    expect(document.body.textContent).not.toMatch(UUID);
  });

  it('shows a reader the card without its deletion, and no deletion of an unused configuration', async () => {
    const ORDERS = LINES[2].shared_leg_id!;
    serve({ [`/interface-shared-legs/${ORDERS}`]: card(ORDERS, 'Orders', 0) });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Orders' }));
    const shown = await screen.findByRole('dialog', { name: /Orders/ });
    expect(await within(shown).findByText('No interface uses this half-interface.')).toBeInTheDocument();
    expect(within(shown).queryByRole('button', { name: 'Delete' })).toBeNull();
    fireEvent.click(within(shown).getByRole('button', { name: 'Close' }));
    fireEvent.click(lineRow('Lab results'));
    expect(screen.getByText('Unused')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('deletes an unused shared configuration on its preview, naming the network links it takes, and only an unused one', async () => {
    mocks.admin.on = true;
    const CONFIG = LINES[1].configurations[0].id;
    serve({});
    mocks.preview.mockImplementation((command: unknown) => Promise.resolve(sharingPreview(command, [
      { table: 'interface_shared_configs', id: CONFIG }, { table: 'interface_connection_links', id: '7e1f5c4a-9b6d-4e2f-8a0c-4d5e6f7a8b9c' },
      { table: 'interface_connection_links', id: '8f2a6d5b-0c7e-4f3a-9b1d-5e6f7a8b9c0d' },
    ])));
    mocks.apply.mockResolvedValue({ creates: [], updates: [], removes: [{ table: 'interface_shared_configs', id: CONFIG }] });
    renderTab();
    await screen.findByText('DPI movements');
    fireEvent.click(lineRow('DPI movements'));
    fireEvent.click(lineRow('Lab results'));
    // The configuration in use has no deletion; the unused one's names its two deployments, with the tooltip Delete.
    const remove = within(screen.getByText('Unused').closest('tr') as HTMLElement).getByRole('button', { name: 'Delete the shared configuration EAI · Prod → Laboratoire · Prod' });
    expect(screen.getAllByRole('button', { name: /^Delete the shared configuration/ })).toEqual([remove]);
    expect(remove.getAttribute('aria-description')).toBe('Delete');
    fireEvent.click(remove);
    const confirm = await screen.findByRole('dialog', { name: 'Delete the shared configuration' });
    expect(mocks.preview).toHaveBeenCalledWith({ operation: 'delete_shared_config', shared_config_id: CONFIG }, expect.anything());
    expect(within(confirm).getByText('EAI · Prod → Laboratoire · Prod')).toBeInTheDocument();
    expect(await within(confirm).findByText('2 network links are deleted with it.')).toBeInTheDocument();
    expect(within(confirm).queryByText(/manual risk/)).toBeNull();
    expect(document.body.textContent).not.toMatch(UUID);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({ operation: 'delete_shared_config', shared_config_id: CONFIG }, 'fp-1'));
    await waitFor(() => expect(inventoryReads()).toBe(2));
  });

  it('says a configuration used or deleted meanwhile in its own words, and reads the inventory again; Escape cancels', async () => {
    mocks.admin.on = true;
    serve({});
    mocks.preview.mockImplementationOnce((command: unknown) => Promise.resolve({ ...sharingPreview(command, []), blockers: [{
      code: 'INTERFACE_SHARED_CONFIG_IN_USE', message: 'This configuration is in use. Make its usages independent first.',
      params: { interfaces: 1, interface_instances: 1 } }] }));
    renderTab();
    await screen.findByText('Lab results');
    fireEvent.click(lineRow('Lab results'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete the shared configuration EAI · Prod → Laboratoire · Prod' }));
    let confirm = await screen.findByRole('dialog', { name: 'Delete the shared configuration' });
    expect(await within(confirm).findByText('This shared configuration is now in use. Make its usages independent first.')).toBeInTheDocument();
    expect(within(confirm).getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.queryByText(/This configuration is in use/)).toBeNull();
    await waitFor(() => expect(inventoryReads()).toBe(2));
    fireEvent.keyDown(confirm, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    mocks.preview.mockRejectedValueOnce(Object.assign(new Error('status 404'), {
      response: { status: 404, data: { code: 'INTERFACE_SHARED_CONFIG_NOT_FOUND', message: 'Shared configuration not found' } } }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete the shared configuration EAI · Prod → Laboratoire · Prod' }));
    confirm = await screen.findByRole('dialog', { name: 'Delete the shared configuration' });
    expect(await within(confirm).findByText('This shared configuration no longer exists.')).toBeInTheDocument();
    expect(screen.queryByText(/not found/)).toBeNull();
    await waitFor(() => expect(inventoryReads()).toBe(3));
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('says a refusal at the confirmation in its own words: used meanwhile, or a right lost', async () => {
    mocks.admin.on = true;
    serve({});
    const inUse = { code: 'INTERFACE_SHARED_CONFIG_IN_USE', message: 'This configuration is in use. Make its usages independent first.',
      params: { interfaces: 1, interface_instances: 1 } };
    mocks.preview.mockImplementationOnce((command: unknown) => Promise.resolve(sharingPreview(command, [])))
      .mockImplementationOnce((command: unknown) => Promise.resolve({ ...sharingPreview(command, []), blockers: [inUse] }));
    mocks.apply.mockRejectedValueOnce(Object.assign(new Error('status 400'), { response: { status: 400, data: { ...inUse, blockers: [inUse] } } }));
    renderTab();
    await screen.findByText('Lab results');
    fireEvent.click(lineRow('Lab results'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete the shared configuration EAI · Prod → Laboratoire · Prod' }));
    let confirm = await screen.findByRole('dialog', { name: 'Delete the shared configuration' });
    fireEvent.click(await within(confirm).findByRole('button', { name: 'Delete' }));
    expect(await within(confirm).findByText('This shared configuration is now in use. Make its usages independent first.')).toBeInTheDocument();
    await waitFor(() => expect(inventoryReads()).toBe(2));
    expect(screen.queryByText(/This configuration is in use/)).toBeNull();
    fireEvent.keyDown(confirm, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // A right lost between the reading and the click: the sentence on rights, not the general one, nor the server's English.
    mocks.preview.mockImplementationOnce((command: unknown) => Promise.resolve(sharingPreview(command, [])));
    mocks.apply.mockRejectedValueOnce(Object.assign(new Error('status 403'), { response: { status: 403,
      data: { code: 'MODULE_RIGHT_REQUIRED', message: 'Applications admin required', params: { resource: 'applications', level: 'admin' } } } }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete the shared configuration EAI · Prod → Laboratoire · Prod' }));
    confirm = await screen.findByRole('dialog', { name: 'Delete the shared configuration' });
    fireEvent.click(await within(confirm).findByRole('button', { name: 'Delete' }));
    expect(await within(confirm).findByText(/Ask an administrator of your workspace/)).toBeInTheDocument();
    expect(screen.queryByText(/The change could not be made|Applications admin required/)).toBeNull();
  });

  it('says a half-interface gone since the inventory was read, and reads the inventory again', async () => {
    serve({});
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Orders' }));
    const shown = await screen.findByRole('dialog');
    expect(await within(shown).findByText('This half-interface no longer exists.')).toBeInTheDocument();
    expect(screen.queryByText('Failed to load data')).toBeNull();
    await waitFor(() => expect(inventoryReads()).toBe(2));
  });

  it('reads the card and the inventory again when the half-interface is used meanwhile, its deletion then gone', async () => {
    mocks.admin.on = true;
    const ORDERS = LINES[2].shared_leg_id!;
    let reads = 0;
    serve({ [`/interface-shared-legs/${ORDERS}`]: () => card(ORDERS, 'Orders', (reads += 1) > 1 ? 1 : 0) });
    mocks.preview.mockImplementation((command: unknown) => Promise.resolve({ ...sharingPreview(command, []), blockers: [{
      code: 'INTERFACE_SHARED_LEG_IN_USE', message: 'Steps of interfaces use this shared leg.', params: { interfaces: 1 } }] }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Orders' }));
    const shown = await screen.findByRole('dialog', { name: /Orders/ });
    fireEvent.click(await within(shown).findByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete the half-interface' });
    expect(await within(confirm).findByText('1 interface still uses this half-interface. Make its leg independent first.')).toBeInTheDocument();
    await waitFor(() => expect(inventoryReads()).toBe(2));
    await waitFor(() => expect(reads).toBe(2));
    fireEvent.keyDown(confirm, { key: 'Escape' });
    await waitFor(() => expect(within(shown).queryByRole('button', { name: 'Delete' })).toBeNull());
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    get.mockResolvedValue(page());
    renderTab();
    await screen.findByText('DPI movements');
    expect(cells(lineRow('DPI movements'))).toEqual(['DPI movements', 'Demi-interface', 'Vers le middleware', 'DPI', '2', '3']);
    expect(screen.getByRole('columnheader', { name: 'Type' })).toBeInTheDocument();
    expect(screen.getByText('Tronçon privé')).toBeInTheDocument();
    fireEvent.click(lineRow('Lab results'));
    expect(screen.getByText('Inutilisée')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Interfaces rattachées sans liaison' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exporter le registre' })).toBeInTheDocument();
  });
});
