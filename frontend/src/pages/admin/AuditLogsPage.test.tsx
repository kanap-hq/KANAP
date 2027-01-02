import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { downloadBlob } from '../../utils/downloadBlob';
import en from '../../locales/en/admin.json';
import fr from '../../locales/fr/admin.json';
import de from '../../locales/de/admin.json';
import es from '../../locales/es/admin.json';
import {
  AUDIT_EVENT_ACTIONS,
  AUTH_EVENT_REASONS,
  EXPORT_RESOURCE_KEYS,
  IMPORT_LIST_KEYS,
  auditReasonLabel,
  auditTableLabel,
  auditTablesMatchingSearch,
  auditUserLabel,
} from '../../lib/audit/auditLogLabels';
import { DASH } from '../../components/workspace/relations/helpers';
import AuditLogsPage from './AuditLogsPage';

// `admin`: the reader holds organization:reader (and settings:reader); `usersAdmin`: users:admin
// only; `limited`: their data access is limited.
const auth = vi.hoisted(() => ({ admin: true, usersAdmin: false, limited: false, applications: false }));
const grid = vi.hoisted(() => ({ props: null as null | Record<string, any> }));

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => (auth.admin
      && ((resource === 'organization' && level === 'reader') || (resource === 'settings' && level === 'reader')))
      || (auth.usersAdmin && resource === 'users')
      || (auth.applications && resource === 'applications'),
    dataAccess: auth.limited ? { mode: 'limited' } : null,
  }),
}));

vi.mock('../../components/PageHeader', () => ({
  default: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {actions}
    </div>
  ),
}));

vi.mock('../ForbiddenPage', () => ({ default: () => <div>Forbidden</div> }));

vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: Record<string, any>) => {
    grid.props = props;
    return null;
  },
}));

vi.mock('../../utils/downloadBlob', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/downloadBlob')>()),
  downloadBlob: vi.fn(),
}));

const getMock = vi.mocked(api.get);

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <AuditLogsPage />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const column = (field: string) => (grid.props?.columns as any[]).find((col) => col.field === field);
const t = i18n.getFixedT('en', 'admin') as unknown as (key: string, options?: Record<string, unknown>) => string;

function fileResponse(headers: Record<string, string> = {}) {
  return {
    data: new Blob(['file']),
    headers: { 'content-disposition': 'attachment; filename="audit-log-2026-10-09.zip"', ...headers },
  };
}

function auditRow(overrides: Record<string, any> = {}) {
  return {
    id: 'a-1', tenant_id: 't-1', table_name: 'suppliers', record_id: null, action: 'update',
    before_json: null, after_json: null, user_id: null, user_email: null, user_name: null,
    source: 'user', source_ref: null, created_at: '2026-10-16T07:19:02Z', ...overrides,
  };
}

async function openDetail(entry: Record<string, any>) {
  getMock.mockResolvedValue({ data: entry } as any);
  renderPage();
  act(() => {
    grid.props?.onCellClicked({ data: entry });
  });
  const dialog = await screen.findByRole('dialog');
  await screen.findByText(/^Date: /);
  return dialog;
}

/** A table cell whose whole text, spaces collapsed, is this one: a value with a part shown as sent is split across elements. */
const cellText = (text: string) => (_: string, node: Element | null) => node?.tagName === 'TD' && (node.textContent ?? '').replace(/\s+/g, ' ').trim() === text;

describe('AuditLogsPage', () => {
  beforeEach(async () => {
    auth.admin = true;
    auth.usersAdmin = false;
    auth.limited = false;
    auth.applications = false;
    grid.props = null;
    getMock.mockReset();
    vi.mocked(downloadBlob).mockReset();
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('offers an administrator the export of the list, zipped CSV or Excel', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(screen.getByRole('menuitem', { name: 'CSV (zipped)' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Excel (.xlsx)' })).toBeTruthy();
  });

  it('shows nothing of the log without the organization reader level, users admin included', () => {
    auth.admin = false;
    auth.usersAdmin = true;
    renderPage();
    expect(screen.getByText('Forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('shows nothing of the log to an organization reader whose data access is limited', () => {
    auth.limited = true;
    renderPage();
    expect(screen.getByText('Forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it("exports with the list's filters, search and sort, in one format whatever the screen language", async () => {
    await i18n.changeLanguage('fr');
    getMock.mockResolvedValue(fileResponse() as any);
    renderPage();
    const filterModel = { table_name: { filterType: 'set', values: ['auth'] } };
    act(() => {
      grid.props?.onQueryStateChange({ sort: 'created_at:ASC', filterModel, q: 'alice' });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV (zippé)' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(getMock).toHaveBeenCalledWith('/audit-logs/export', {
      params: { format: 'zip', sort: 'created_at:ASC', q: 'alice', filters: JSON.stringify(filterModel) },
      responseType: 'blob',
      timeout: 0,
    });
    expect(vi.mocked(downloadBlob).mock.calls[0][1]).toBe('audit-log-2026-10-09.zip');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when the workbook stopped at its row limit, and that the zipped CSV is complete', async () => {
    getMock.mockResolvedValue(fileResponse({ 'x-export-truncated': '100000' }) as any);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Excel (.xlsx)' }));
    expect(await screen.findByText('The Excel file holds the first 100,000 entries. The zipped CSV holds them all.')).toBeTruthy();
  });

  it('says when exports come too fast, and when one fails', async () => {
    getMock.mockRejectedValueOnce({ response: { status: 429 } });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV (zipped)' }));
    expect(await screen.findByText('Too many exports in a short time. Try again in a minute.')).toBeTruthy();
    getMock.mockRejectedValueOnce({ response: { status: 500 } });
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV (zipped)' }));
    expect(await screen.findByText('The audit log could not be exported.')).toBeTruthy();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it('labels sign-in, session and export rows in plain language, names only', () => {
    renderPage();
    const user = column('user_email');
    expect(user.valueGetter({ data: { table_name: 'auth', user_id: null, source: 'user' } })).toBe('Unknown account');
    expect(user.valueGetter({ data: { table_name: 'suppliers', user_id: null, source: 'system' } })).toBe('System');
    expect(user.valueGetter({ data: { table_name: 'auth', user_id: 'u-1', user_name: 'Alice Admin', user_email: 'alice@example.com' } })).toBe('Alice Admin');
    expect(column('table_name').valueFormatter({ data: { table_name: 'export', after_json: { resource: 'incidents/report' } } })).toBe('Incident report');
    expect(column('table_name').valueFormatter({ data: { table_name: 'auth' } })).toBe('Sign-in and session');
    expect(column('table_name').valueFormatter({ data: { table_name: 'suppliers' } })).toBe('Suppliers');
    expect(column('table_name').filterParams.labelFormatter('export')).toBe('Export');
    expect(column('action').filterParams.labelFormatter('login_failed')).toBe('Failed sign-in');
    expect(column('source_ref').valueFormatter({ data: { table_name: 'auth', source_ref: 'bad_password' } })).toBe('Wrong password');
    expect(auditReasonLabel({ table_name: 'auth', source_ref: 'unknown_user' }, t)).toBe('No account with this address');
    // Another row: where its change came from, in the words of its detail; a technical reference is not shown.
    for (const [source_ref, text] of [
      ['netbox', 'Netbox'], ['entra-sync:deleted', 'Microsoft Entra directory'],
      ['99999999-9999-4999-8999-999999999999', ''], ['import-7', ''], [null, ''],
    ]) {
      expect(column('source_ref').valueFormatter({ data: { table_name: 'suppliers', source_ref } }), String(source_ref)).toBe(text);
    }
    expect(auditTableLabel({ table_name: 'export', after_json: { resource: 'something-new' } }, t)).toBe('Export');
    // An import Plaid ran: the list it filled, as its export names it.
    expect(column('table_name').valueFormatter({ data: { table_name: 'import', after_json: { list: 'technology_asset_links' } } })).toBe('Servers and technologies');
    expect(auditTableLabel({ table_name: 'import', after_json: { list: 'something-new' } }, t)).toBe('Import');
    expect(column('action').filterParams.labelFormatter('import')).toBe('Import');
    expect(auditUserLabel({ table_name: 'auth', user_id: null }, t)).toBe('Unknown account');
  });

  it('names the tables in the reader language in the list, the filter and the detail', async () => {
    await i18n.changeLanguage('fr');
    const row = {
      id: 'a-1', tenant_id: 't-1', table_name: 'contract_links', record_id: 'r-1', action: 'create',
      before_json: null, after_json: { id: 'r-1' }, user_id: null, user_email: null, user_name: null,
      source: 'user', source_ref: null, created_at: '2026-10-15T08:00:00Z',
    };
    getMock.mockResolvedValue({ data: row } as any);
    renderPage();
    expect(column('table_name').valueFormatter({ data: { table_name: 'suppliers' } })).toBe('Fournisseurs');
    expect(column('table_name').filterParams.labelFormatter('spend_items')).toBe('Lignes OPEX');
    expect(column('table_name').filterParams.labelFormatter('some_new_table')).toBe('some_new_table');
    act(() => {
      grid.props?.onCellClicked({ data: row });
    });
    expect(await screen.findByText('Table : Liens de contrat')).toBeTruthy();
    expect(screen.queryByText(/contract_links/)).toBeNull();
  });

  it('names the budget file import source, and dates the detail like the list', async () => {
    await i18n.changeLanguage('fr');
    const row = {
      id: 'a-2', tenant_id: 't-1', table_name: 'suppliers', record_id: 'r-1', action: 'update',
      before_json: null, after_json: { id: 'r-1' }, user_id: null, user_email: null, user_name: null,
      source: 'budget_file', source_ref: null, created_at: '2026-10-16T07:19:02Z',
    };
    getMock.mockResolvedValue({ data: row } as any);
    renderPage();
    expect(column('source').valueFormatter({ value: 'budget_file' })).toBe('Import du fichier budgétaire');
    expect(column('source').filterParams.labelFormatter('budget_file')).toBe('Import du fichier budgétaire');
    expect(column('source').valueFormatter({ value: 'ai_chat' })).toBe('Assistant IA');
    // The removal of a company from an application, with what it takes from its deployments and interfaces.
    expect(column('source').valueFormatter({ value: 'company_removal' })).toBe("Retrait d'une société");
    expect(column('source').filterParams.labelFormatter('company_removal')).toBe("Retrait d'une société");
    const listDate = column('created_at').valueFormatter({ value: row.created_at });
    act(() => {
      grid.props?.onCellClicked({ data: row });
    });
    expect(await screen.findByText('Source : Import du fichier budgétaire')).toBeTruthy();
    expect(screen.getByText(`Date : ${listDate}`)).toBeTruthy();
  });

  it('says where a change came from in words, and never shows its technical reference', async () => {
    const id = '99999999-9999-4999-8999-999999999999';
    for (const [source_ref, text] of [
      ['netbox', 'Source: System (Netbox)'],
      ['glpi-inventory', 'Source: System (GLPI inventory)'],
      ['technology-catalog', 'Source: System (technology catalog)'],
      ['entra-sync:deleted', 'Source: System (Microsoft Entra directory)'],
      [id, 'Source: System'],
      [`roadmap-version:${id}`, 'Source: System'],
      ['preview-7', 'Source: System'],
    ]) {
      const dialog = await openDetail(auditRow({ source: 'system', source_ref, before_json: { notes: 'a' }, after_json: { notes: 'b' } }));
      expect(within(dialog).getByText(text), source_ref).toBeTruthy();
      expect(dialog.textContent, source_ref).not.toContain(source_ref);
      cleanup();
    }
  });

  it('names the list an import filled in place of a table called Import', async () => {
    const entry = (list: string) => auditRow({ table_name: 'import', action: 'import', source: 'user', source_ref: '99999999-9999-4999-8999-999999999999', after_json: { list, rows: 12 } });
    const dialog = await openDetail(entry('technology_asset_links'));
    expect(within(dialog).getByText('Imported: Servers and technologies')).toBeTruthy();
    expect(dialog.textContent).not.toContain('Table:');
    expect(dialog.textContent).not.toContain('99999999');
    cleanup();
    // A list without a name: the action says it is an import.
    const unknown = await openDetail(entry('something-new'));
    expect(unknown.textContent).not.toMatch(/Table:|Imported:/);
    expect(within(unknown).getByText('Action: Import')).toBeTruthy();
  });

  it('shows the changed fields in a table and the raw JSON only on demand', async () => {
    const entry = auditRow({
      before_json: { status: 'draft', go_live_date: null, mfa_supported: false, name: 'Same name' },
      after_json: { status: 'active', go_live_date: '2020-11-01', mfa_supported: true, name: 'Same name' },
    });
    await openDetail(entry);

    expect(screen.getByRole('columnheader', { name: 'Field' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Before' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'After' })).toBeTruthy();
    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByText('Go-live date')).toBeTruthy();
    expect(screen.getByText('MFA supported')).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('1 Nov 20')).toBeTruthy();
    expect(screen.getByText('No')).toBeTruthy();
    expect(screen.getByText('Yes')).toBeTruthy();
    expect(screen.queryByText('Name')).toBeNull();
    expect(document.querySelector('pre')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'View raw data' }));
    const pre = document.querySelector('pre');
    expect(pre?.textContent).toContain('"status": "draft"');
    expect(screen.getByRole('button', { name: 'Hide raw data' })).toBeTruthy();
  });

  it('shows an incident status with the incident label', async () => {
    const entry = auditRow({
      table_name: 'incidents',
      before_json: { status: 'open' },
      after_json: { status: 'resolved' },
    });
    await openDetail(entry);
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByText('Resolved')).toBeTruthy();
  });

  it('shows one value column for a create, without the technical id fields', async () => {
    const entry = auditRow({
      action: 'create',
      after_json: {
        id: '11111111-1111-4111-8111-111111111111',
        tenant_id: '22222222-2222-4222-8222-222222222222',
        name: 'Acme',
        status: 'active',
        created_at: '2026-10-16T07:19:02Z',
        updated_at: '2026-10-16T07:19:02Z',
      },
    });
    await openDetail(entry);

    expect(screen.getByRole('columnheader', { name: 'Value' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Before' })).toBeNull();
    expect(screen.getByText('Name')).toBeTruthy();
    expect(screen.getByText('Created on')).toBeTruthy();
    expect(screen.queryByText('id')).toBeNull();
    expect(screen.queryByText('tenant_id')).toBeNull();
    expect(screen.queryByText('updated_at')).toBeNull();
  });

  it('shows an unknown field under its stored name', async () => {
    const entry = auditRow({
      before_json: { foo_bar: 'before' },
      after_json: { foo_bar: 'after' },
    });
    await openDetail(entry);
    expect(screen.getByText('foo_bar')).toBeTruthy();
  });

  it('never shows an id without a readable neighbour', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const entry = auditRow({
      before_json: { company_id: null },
      after_json: { company_id: id },
    });
    await openDetail(entry);

    expect(screen.getByText('Identifier')).toBeTruthy();
    expect(screen.queryByText(id)).toBeNull();
    expect(document.querySelectorAll(`[aria-description="${id}"]`).length).toBeGreaterThan(0);
  });

  it('names the people of its fields from the detail, with no lookup a reader of the log may be refused', async () => {
    const previousOwner = '22222222-2222-4222-8222-222222222222';
    const nextOwner = '44444444-4444-4444-8444-444444444444';
    const entry = auditRow({
      table_name: 'tasks',
      before_json: { owner_user_id: previousOwner },
      after_json: { owner_user_id: nextOwner, assignee_user_id: nextOwner },
    });
    getMock.mockImplementation(async (url: string) => {
      if (url === '/users/lookup') throw Object.assign(new Error('Forbidden'), { response: { status: 403 } });
      return {
        data: {
          ...entry,
          referenced_records: {
            [previousOwner]: { ref: null, name: 'Alice Martin' },
            [nextOwner]: { ref: null, name: 'Bob Durand' },
          },
        },
      };
    });
    renderPage();
    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });

    expect(await screen.findByText('Alice Martin')).toBeTruthy();
    expect((await screen.findAllByText('Bob Durand')).length).toBe(2);
    expect(getMock.mock.calls.filter(([url]) => url === '/users/lookup')).toHaveLength(0);
    expect(getMock.mock.calls.map(([url]) => url)).toEqual(['/audit-logs/a-1']);
    expect(screen.queryByText(previousOwner)).toBeNull();
    expect(screen.queryByText(nextOwner)).toBeNull();
  });

  it('names the record with its item number when the table has one', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    const entry = auditRow({
      table_name: 'tasks',
      record_id: id,
      before_json: { status: 'draft' },
      after_json: { status: 'active', item_number: 4 },
    });
    await openDetail(entry);

    expect(screen.getByText('Record: T-4')).toBeTruthy();
    expect(screen.queryByText(id)).toBeNull();
  });

  it('shows no record line when nothing names the record, never its uuid, and no tenant line', async () => {
    const id = '55555555-5555-4555-8555-555555555555';
    const entry = auditRow({
      table_name: 'suppliers',
      record_id: id,
      tenant_id: '77777777-7777-4777-8777-777777777777',
      before_json: { status: 'draft' },
      after_json: { status: 'active' },
    });
    await openDetail(entry);

    expect(screen.queryByText(/^Record: /)).toBeNull();
    expect(screen.queryByText('Record: Identifier')).toBeNull();
    expect(screen.queryByText(id)).toBeNull();
    expect(screen.queryByText(/Tenant:/)).toBeNull();
    expect(screen.queryByText(entry.tenant_id)).toBeNull();
  });

  it('names a request and both its sources from the detail the API returns', async () => {
    const id = '55555555-5555-4555-8555-555555555555';
    const sourceA = '12121212-1212-4121-8121-121212121212';
    const sourceB = '34343434-3434-4343-8343-343434343434';
    const entry = auditRow({
      table_name: 'portfolio_requests',
      record_id: id,
      before_json: { source_id: sourceA },
      after_json: { source_id: sourceB },
    });
    await openDetail({
      ...entry,
      referenced_records: {
        [id]: { ref: 'REQ-7', name: 'New CRM' },
        [sourceA]: { ref: null, name: 'Business request' },
        [sourceB]: { deleted: true },
      },
    });

    expect(await screen.findByText('Record: REQ-7 New CRM')).toBeTruthy();
    expect(screen.getByText('Business request')).toBeTruthy();
    expect(screen.getByText('Deleted record')).toBeTruthy();
    expect(screen.queryByText('Identifier')).toBeNull();
  });

  it('names the main role of a person by its name when it alone changes', async () => {
    const roles = [
      { id: '66666666-6666-4666-8666-666666666666', name: 'Budget administrator' },
      { id: '77777777-7777-4777-8777-777777777777', name: 'Budget reader' },
    ];
    const entry = auditRow({
      table_name: 'user_roles',
      record_id: '88888888-8888-4888-8888-888888888888',
      before_json: { roles, primary_role: 'Budget reader' },
      after_json: { roles, primary_role: 'Budget administrator' },
    });
    const dialog = await openDetail(entry);

    const row = (await within(dialog).findByText('Primary role')).closest('tr') as HTMLElement;
    expect(within(row).getByText('Budget reader')).toBeTruthy();
    expect(within(row).getByText('Budget administrator')).toBeTruthy();
    expect(within(dialog).queryByText(/^Roles/)).toBeNull();
    expect(within(dialog).queryByText('Identifier')).toBeNull();
  });

  it('reads the settings of a workspace as lines, never as JSON', async () => {
    const entry = auditRow({
      table_name: 'tenants',
      record_id: '55555555-5555-4555-8555-555555555555',
      before_json: { labels: { planned: null, committed: null }, enabled: { planned: true, forecast: false }, default_column: 'planned' },
      after_json: { labels: { planned: 'Initial budget', committed: null }, enabled: { planned: true, forecast: true }, default_column: 'committed' },
    });
    await openDetail(entry);

    expect(await screen.findByText('Labels › Budget')).toBeTruthy();
    expect(screen.getByText('Initial budget')).toBeTruthy();
    expect(screen.getByText('Enabled › Forecast')).toBeTruthy();
    expect(screen.getByText('Default column')).toBeTruthy();
    expect(screen.getByText('Revision')).toBeTruthy();
    expect(screen.queryByText(/\{"/)).toBeNull();
    expect(screen.queryByText(/^Record: /)).toBeNull();
  });

  it('closes with its one Close button, or with Escape', async () => {
    const entry = auditRow({ before_json: { status: 'draft' }, after_json: { status: 'active' } });
    const dialog = await openDetail(entry);
    const buttons = within(dialog).getAllByRole('button').map((button) => button.textContent?.trim() || button.getAttribute('aria-label'));
    expect(buttons.filter((label) => label === 'Close')).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'View raw data' })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });
    const reopened = await screen.findByRole('dialog');
    fireEvent.keyDown(reopened, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('names an application and an asset by their stored reference', async () => {
    const id = '66666666-6666-4666-8666-666666666666';
    const application = auditRow({
      table_name: 'applications',
      record_id: id,
      tenant_id: '77777777-7777-4777-8777-777777777777',
      before_json: { name: 'Atlas' },
      after_json: { name: 'Atlas', sequential_id: 'APP-12' },
    });
    await openDetail(application);
    expect(screen.getByText('Record: APP-12 Atlas')).toBeTruthy();
    expect(screen.queryByText(id)).toBeNull();
    expect(screen.queryByText(application.tenant_id)).toBeNull();

    const assetId = '88888888-8888-4888-8888-888888888888';
    const asset = auditRow({
      id: 'a-asset',
      table_name: 'assets',
      record_id: assetId,
      tenant_id: application.tenant_id,
      before_json: { name: 'db01' },
      after_json: { name: 'db01', asset_reference: 'AST-31' },
    });
    getMock.mockResolvedValue({ data: asset } as any);
    act(() => {
      grid.props?.onCellClicked({ data: asset });
    });
    expect(await screen.findByText('Record: AST-31 db01')).toBeTruthy();
    expect(screen.queryByText('Record: APP-12 Atlas')).toBeNull();
    expect(screen.queryByText(assetId)).toBeNull();
    expect(screen.queryByText(/Tenant:/)).toBeNull();
  });

  it('lists the fields in alphabetical order of their label, in the reader language', async () => {
    const entry = auditRow({
      table_name: 'applications',
      before_json: { status: 'draft', name: 'Old', description: 'a', lifecycle: 'active', criticality: 'low' },
      after_json: { status: 'active', name: 'New', description: 'b', lifecycle: 'retired', criticality: 'high' },
    });
    const labels = () => Array.from(document.querySelectorAll('tbody tr td:first-child')).map((cell) => cell.textContent);
    const sorted = (values: Array<string | null>, locale: string) => [...values].sort((a, b) => new Intl.Collator(locale, { sensitivity: 'base' }).compare(a ?? '', b ?? ''));

    await openDetail(entry);
    const english = labels();
    expect(english).toHaveLength(5);
    expect(english).toEqual(sorted(english, 'en'));
    cleanup();

    await i18n.changeLanguage('fr');
    getMock.mockResolvedValue({ data: entry } as any);
    renderPage();
    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });
    await waitFor(() => expect(labels()).toHaveLength(5));
    const french = labels();
    expect(french).toEqual(sorted(french, 'fr'));
    expect(french).not.toEqual(english);
  });

  it("names a workspace catalog value with the workspace's label", async () => {
    const entry = auditRow({
      table_name: 'applications',
      before_json: { category: 'line_of_business' },
      after_json: { category: 'custom_cat' },
    });
    getMock.mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') {
        return { data: { applicationCategories: [{ code: 'custom_cat', label: 'Shop floor' }], accessMethods: [], serverRoles: [] } } as never;
      }
      return { data: entry } as never;
    });
    renderPage();
    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });

    expect(await screen.findByText('Shop floor')).toBeTruthy();
    expect(screen.queryByText('custom_cat')).toBeNull();
  });

  it.each([
    ['without', false, 'High', 0, false],
    ['with', true, 'Cheese critical', 1, false],
    ['without', false, 'High', 0, true],
    ['with', true, 'Cheese critical', 1, true],
  ])('reads the classification catalog %s the right to read it (as the History tab: %s)', async (_label, applications, shown, reads, asHistory) => {
    auth.applications = applications;
    const entry = auditRow({
      table_name: 'applications', action: 'create', before_json: null, after_json: { name: 'CheeseTrack', criticality: 'high' },
      ...(asHistory ? {
        history: {
          table: 'applications',
          item: {
            id: 'a-1', at: '2026-10-16T07:19:02Z', action: 'create', actor: { kind: 'user', name: null },
            subject: { kind: 'record' }, changes: [{ field: 'criticality', before: null, after: 'high' }],
          },
        },
      } : {}),
    });
    getMock.mockImplementation(async (url: string) => {
      if (url === '/applications/classification-catalog') {
        return { data: { businessCriticalityLevels: [{ code: 'high', label: 'Cheese critical', rank: 2 }], cyberCriticalityLevels: [], recoveryWaves: [] } } as never;
      }
      if (url === '/it-ops/settings') return { data: { applicationCategories: [], accessMethods: [], serverRoles: [] } } as never;
      return { data: entry } as never;
    });
    renderPage();
    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.textContent).toContain(shown));
    expect(getMock.mock.calls.filter(([url]) => url === '/applications/classification-catalog')).toHaveLength(reads);
    expect(dialog.textContent).not.toContain('auditLogs.');
    auth.applications = false;
  });

  it("names the records of a budget line's links, with no id and no raw JSON", async () => {
    const technology = '33333333-3333-4333-8333-333333333333';
    const gone = '55555555-5555-4555-8555-555555555555';
    const entry = auditRow({
      table_name: 'technology_spend_items',
      before_json: [gone],
      after_json: [gone, technology],
      linked_records: { [technology]: { ref: 'TEC-4', name: 'Oracle Database' } },
    });
    await openDetail(entry);

    expect(screen.getByText('Linked records')).toBeTruthy();
    expect(screen.getByText(/TEC-4 Oracle Database/)).toBeTruthy();
    expect(screen.getAllByText(/Deleted record/)).toHaveLength(2);
    expect(document.body.textContent).not.toContain(technology);
    expect(document.body.textContent).not.toContain(gone);
    expect(document.querySelector('pre')).toBeNull();
  });

  it('shows the raw JSON directly when a payload is not an object', async () => {
    const entry = auditRow({
      action: 'update',
      before_json: ['before'],
      after_json: ['after'],
    });
    await openDetail(entry);

    expect(screen.queryByRole('columnheader', { name: 'Field' })).toBeNull();
    expect(document.querySelector('pre')?.textContent).toContain('"before"');
    expect(screen.queryByRole('button', { name: 'View raw data' })).toBeNull();
  });

  it("reads a child row as the record's History tab does, the raw data behind its button", async () => {
    const assetId = '33333333-3333-4333-8333-333333333333';
    const entry = auditRow({
      table_name: 'incident_assets',
      before_json: [],
      after_json: [assetId],
      history: {
        table: 'incidents',
        item: {
          id: 'a-1', at: '2026-10-16T07:19:02Z', action: 'update', actor: { kind: 'user', name: null },
          subject: { kind: 'asset' },
          changes: [
            { field: 'asset', event: 'added', after: { kind: 'asset', id: assetId, label: 'SRV-01' } },
            { field: 'asset', event: 'added', after: { hidden: true, kind: 'asset' } },
          ],
        },
      },
    });
    const dialog = await openDetail(entry);

    expect(within(dialog).getByText('Fields')).toBeTruthy();
    expect(within(dialog).getByText('Asset added: SRV-01')).toBeTruthy();
    expect(within(dialog).getByText('Asset added: an asset')).toBeTruthy();
    expect(within(dialog).queryByText(assetId)).toBeNull();
    expect(document.querySelector('pre')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'View raw data' }));
    expect(Array.from(document.querySelectorAll('pre'), (node) => node.textContent).join('\n')).toContain(assetId);
  });

  it.each([
    ['app_asset_assignments', 'applications', 'server_role', 'db', { serverRoles: [{ code: 'db', label: 'Cheese cellar' }] }, 'Database server'],
    ['connection_legs', 'connections', 'function_code', 'firewall', { pathHopFunctions: [{ code: 'firewall', label: 'Edge filter' }] }, 'Firewall'],
  ])('names a catalog value of a child row the History tab presents (%s) with the workspace label', async (label, table, field, code, settings, shipped) => {
    const assetId = '33333333-3333-4333-8333-333333333333';
    const entry = auditRow({
      table_name: label,
      before_json: { ids: [] },
      after_json: { ids: [assetId] },
      history: {
        table,
        item: {
          id: 'a-1', at: '2026-10-16T07:19:02Z', action: 'update', actor: { kind: 'user', name: null },
          subject: { kind: 'record' },
          changes: [{ field, before: null, after: code }],
        },
      },
    });
    getMock.mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: { applicationCategories: [], accessMethods: [], serverRoles: [], ...settings } } as never;
      return { data: entry } as never;
    });
    renderPage();
    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });
    const dialog = await screen.findByRole('dialog');
    const workspaceLabel = (Object.values(settings)[0] as Array<{ label: string }>)[0].label;
    await waitFor(() => expect(dialog.textContent).toContain(workspaceLabel), { timeout: 1500 });
    expect(dialog.textContent).not.toContain(shipped);
  });

  it("reads a budget line's month amounts in a change table, as its History tab words them", async () => {
    const entry = auditRow({
      table_name: 'spend_amounts',
      before_json: [{ period: '2026-03-01', planned: 100 }],
      after_json: [{ period: '2026-03-01', planned: 250 }],
      history: {
        table: 'spend_items',
        item: {
          id: 'a-1', at: '2026-10-16T07:19:02Z', action: 'update', actor: { kind: 'user', name: null },
          subject: { kind: 'amounts' },
          changes: [{ field: 'planned', column: 'planned', year: 2026, before: '100.00', after: '250.00', months: ['2026-03'] }],
        },
      },
    });
    const dialog = await openDetail(entry);

    const rows = within(within(dialog).getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['Amount 2026, Budget', '100', '250 (changed month: March 2026)'],
    ]);
  });

  it('closes the detail with Escape and with the close button', async () => {
    await i18n.changeLanguage('en');
    const row = {
      id: 'a-3', tenant_id: 't-1', table_name: 'suppliers', record_id: 'r-1', action: 'update',
      before_json: null, after_json: { id: 'r-1' }, user_id: null, user_email: null, user_name: null,
      source: 'user', source_ref: null, created_at: '2026-10-16T07:19:02Z',
    };
    getMock.mockResolvedValue({ data: row } as any);
    renderPage();
    const open = async () => {
      act(() => {
        grid.props?.onCellClicked({ data: row });
      });
      return screen.findByRole('dialog');
    };

    fireEvent.keyDown(await open(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('searches the table labels of the reader language: the list, the filter values and the export send their codes', async () => {
    await i18n.changeLanguage('fr');
    getMock.mockResolvedValue(fileResponse() as any);
    renderPage();
    // The grid adds these parameters to its request when the search box holds the text.
    expect(grid.props?.searchParams('fournisseur')).toEqual({ q_tables: 'supplier_contacts,suppliers' });
    expect(grid.props?.searchParams('Liens de contrat')).toEqual({ q_tables: 'contract_links' });
    expect(grid.props?.searchParams('zzz')).toEqual({});
    expect(grid.props?.searchParams('e')).toEqual({});
    getMock.mockResolvedValueOnce({ data: { table_name: [] } } as any);
    await column('table_name').filterParams.getValues({ context: { getQueryState: () => ({ q: 'Fournisseurs', filters: {} }) } });
    expect(getMock).toHaveBeenCalledWith('/audit-logs/filter-values', { params: { fields: 'table_name', q: 'Fournisseurs', q_tables: 'suppliers' } });
    act(() => {
      grid.props?.onQueryStateChange({ sort: 'created_at:DESC', filterModel: {}, q: 'Fournisseurs' });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV (zippé)' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(getMock).toHaveBeenCalledWith('/audit-logs/export', {
      params: { format: 'zip', sort: 'created_at:DESC', q: 'Fournisseurs', q_tables: 'suppliers' },
      responseType: 'blob',
      timeout: 0,
    });
    // Accents and case aside, as the server folds a search.
    expect(auditTablesMatchingSearch('societes', i18n.getFixedT('fr', 'admin') as any)).toContain('companies');
  });

  const ctxId = '33333333-3333-4333-8333-333333333333';
  const costCenterId = '44444444-4444-4444-8444-444444444444';

  function exportEntry(resource: string, path: string, query: Record<string, unknown>, format: string) {
    return auditRow({
      id: `export-${resource}`,
      table_name: 'export',
      action: 'export',
      after_json: { resource, path, query, format, rows: 4 },
    });
  }

  async function openExport(entry: Record<string, any>) {
    getMock.mockResolvedValue({ data: entry } as any);
    renderPage();
    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/^(Exported|Exporté) ?:/);
    return dialog;
  }

  // A change of one's own password, as its writer stores it (`change-password-http.integration.spec.ts`):
  // a sign-in and session row, the reason of a refusal in `source_ref`, the address and browser in `after_json`.
  async function openPasswordEvent(action: string, reason: string | null) {
    const entry = auditRow({
      id: `auth-${action}-${reason}`,
      table_name: 'auth',
      action,
      source_ref: reason,
      before_json: null,
      after_json: { ip: '203.0.113.7', user_agent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' },
    });
    getMock.mockResolvedValue({ data: entry } as any);
    renderPage();
    act(() => {
      grid.props?.onCellClicked({ data: entry });
    });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.textContent).toMatch(/Password change/));
    return dialog;
  }

  it('reads a change of one\'s own password in words, with nothing before or after', async () => {
    const dialog = await openPasswordEvent('password_changed', null);
    const text = dialog.textContent ?? '';
    expect(text).toContain('Password changed');
    expect(text).toContain('203.0.113.7');
    for (const word of ['password_changed', 'Before', 'After', 'Identifier']) expect(text).not.toContain(word);
  });

  it('reads a refused change of one\'s own password and its reason in words', async () => {
    const dialog = await openPasswordEvent('password_change_failed', 'bad_password');
    const text = dialog.textContent ?? '';
    expect(text).toContain('Password change refused');
    expect(text).toContain('Wrong password');
    for (const word of ['password_change_failed', 'bad_password', 'Before', 'After', 'Identifier']) expect(text).not.toContain(word);
  });

  // A link send, as its writer stores it (`audit/share-events.interceptor.ts`): the record, how many
  // people the mail went to, and the address and the browser of the sender, as an export and a
  // sign-in row carry them. No recipient address.
  it('reads a link send with the address and the browser of its sender', async () => {
    const entry = auditRow({
      id: 'share-1',
      table_name: 'share',
      action: 'share',
      record_id: '77777777-7777-7777-7777-777777777777',
      before_json: null,
      after_json: { recipients: 3, ip: '203.0.113.7', user_agent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' },
    });
    const dialog = await openDetail(entry);
    const text = dialog.textContent ?? '';
    expect(text).toContain('Link sent');
    expect(text).toContain('Recipients');
    expect(text).toContain('IP address');
    expect(text).toContain('203.0.113.7');
    expect(text).toContain('Browser');
    expect(text).toContain('Mozilla/5.0');
    for (const word of ['recipients', 'user_agent', 'record_id']) expect(text).not.toContain(word);
    cleanup();
  });

  it('names a budget file export and folds the route under the raw data', async () => {
    const entry = exportEntry(
      'budget-lines/budget-file',
      '/budget-lines/budget-file/export',
      {
        amountYears: '2025,2026',
        columns: 'budget,forecast,actual',
        ctx: ctxId,
        detail: 'yearly',
        filters: JSON.stringify({
          status: { filterType: 'set', values: ['enabled'] },
          name: { filterType: 'text', type: 'contains', filter: 'Acme' },
        }),
        format: 'xlsx',
        language: 'en',
        q: 'hosting',
      },
      'xlsx',
    );
    const parameters = [
      'Years: 2025, 2026',
      'Columns: Budget, Forecast, Actuals',
      'Detail: Yearly totals',
      'Status: Enabled',
      'Name: Contains Acme',
      'Format: Excel (.xlsx)',
      'Language: English',
      'Search: hosting',
      'Other parameters: ctx=Identifier',
    ].join(' ');

    const dialog = await openExport(entry);
    expect(within(dialog).getByText('Exported: Budget file')).toBeTruthy();
    expect(within(dialog).getByText('Budget file')).toBeTruthy();
    expect(within(dialog).getByText(cellText(parameters))).toBeTruthy();
    expect(within(dialog).getByText('Excel (.xlsx)')).toBeTruthy();
    expect(within(dialog).queryByText('Route')).toBeNull();
    expect(dialog.textContent).not.toContain('/budget-lines/budget-file/export');
    expect(dialog.textContent).not.toContain(ctxId);

    fireEvent.click(within(dialog).getByRole('button', { name: 'View raw data' }));
    const raw = Array.from(dialog.querySelectorAll('pre'), (node) => node.textContent).join('\n');
    expect(raw).toContain('/budget-lines/budget-file/export');
    expect(raw).toContain(ctxId);

    cleanup();
    await i18n.changeLanguage('fr');
    const french = await openExport(entry);
    expect(within(french).getByText('Exporté : Fichier budgétaire')).toBeTruthy();
    expect(within(french).getByText('Fichier budgétaire')).toBeTruthy();
    expect(within(french).getByText(cellText([
      'Années : 2025, 2026',
      'Colonnes : Budget, Prévision, Réalisé',
      'Détail : Totaux annuels',
      'Statut : Activé',
      'Nom : Contient Acme',
      'Format : Excel (.xlsx)',
      'Langue : English',
      'Recherche : hosting',
      'Autres paramètres : ctx=Identifiant',
    ].join(' ')))).toBeTruthy();
    expect(within(french).queryByText('Route')).toBeNull();
    expect(french.textContent).not.toContain('/budget-lines/budget-file/export');
    fireEvent.click(within(french).getByRole('button', { name: 'Voir les données brutes' }));
    expect(Array.from(french.querySelectorAll('pre'), (node) => node.textContent).join('\n')).toContain('/budget-lines/budget-file/export');
  });

  it('names the amount column a budget export is sorted on, with the year of the entry', async () => {
    const dialog = await openExport(exportEntry('budget-lines/budget-file', '/budget-lines/budget-file/export', { sort: 'yBudget:DESC' }, 'csv'));
    expect(dialog.textContent).toContain('Sort: Budget Y (2026), descending');
  });

  it('names a report export and keeps an identifier out of the parameter text', async () => {
    const entry = exportEntry(
      'reports/budget/top-lines',
      '/reports/budget/top-lines/export',
      {
        costCenter: costCenterId,
        ctx: ctxId,
        format: 'csv',
        language: 'fr',
        measure: 'amount',
        metric: 'budget',
        runBuild: 'run',
        scope: 'opex',
        top: '10',
        tz: 'Europe/Paris',
        year: '2026',
      },
      'csv',
    );
    const parameters = [
      'Cost center: Identifier',
      'Format: CSV',
      'Language: Français',
      'Measure: Amount',
      'Metric: Budget',
      'Run or build: Run',
      'Scope: OPEX',
      'Lines shown: 10',
      'Time zone: Europe/Paris',
      'Year: 2026',
      'Other parameters: ctx=Identifier',
    ].join(' ');

    const dialog = await openExport(entry);
    expect(within(dialog).getByText('Exported: Top lines report')).toBeTruthy();
    expect(within(dialog).getByText('Top lines report')).toBeTruthy();
    expect(within(dialog).getByText(cellText(parameters))).toBeTruthy();
    expect(dialog.querySelector(`[aria-description^="${costCenterId}"]`)).toHaveAttribute('aria-description', `${costCenterId}\n${ctxId}`);
    expect(dialog.querySelector(`[aria-description="${ctxId}"]`)).toBeNull();
    expect(dialog.textContent).not.toContain(costCenterId);
    expect(dialog.textContent).not.toContain(ctxId);
    expect(within(dialog).queryByText('Route')).toBeNull();
    expect(dialog.textContent).not.toContain('/reports/budget/top-lines/export');

    fireEvent.click(within(dialog).getByRole('button', { name: 'View raw data' }));
    expect(Array.from(dialog.querySelectorAll('pre'), (node) => node.textContent).join('\n')).toContain('/reports/budget/top-lines/export');

    cleanup();
    await i18n.changeLanguage('fr');
    const french = await openExport(entry);
    expect(within(french).getByText('Exporté : Rapport du top lignes')).toBeTruthy();
    expect(within(french).getByText('Rapport du top lignes')).toBeTruthy();
    expect(within(french).getByText(cellText([
      'Centre de coûts : Identifiant',
      'Format : CSV',
      'Langue : Français',
      'Mesure : Montant',
      'Métrique : Budget',
      'Run ou build : Run',
      'Périmètre : OPEX',
      'Nombre de lignes affichées : 10',
      'Fuseau horaire : Europe/Paris',
      'Année : 2026',
      'Autres paramètres : ctx=Identifiant',
    ].join(' ')))).toBeTruthy();
    expect(french.querySelector(`[aria-description^="${costCenterId}"]`)).toHaveAttribute('aria-description', `${costCenterId}\n${ctxId}`);
    expect(french.textContent).not.toContain(costCenterId);
    expect(french.textContent).not.toContain(ctxId);
  });

  it('has every audit log text in the four languages', () => {
    const flatten = (value: unknown, prefix = ''): Record<string, string> => {
      if (typeof value === 'string') return { [prefix]: value };
      return Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>(
        (acc, [key, child]) => ({ ...acc, ...flatten(child, prefix ? `${prefix}.${key}` : key) }),
        {},
      );
    };
    const locales = { en, fr, de, es } as Record<string, any>;
    const english = flatten(en.auditLogs);
    const required = [
      ...AUDIT_EVENT_ACTIONS.map((action) => `actions.${action}`),
      ...AUTH_EVENT_REASONS.map((reason) => `reasons.${reason}`),
      ...Object.values(EXPORT_RESOURCE_KEYS).map((key) => `exportResources.${key}`),
      ...Object.values(IMPORT_LIST_KEYS).map((key) => `exportResources.${key}`),
      'values.unknownAccount', 'tableNames.auth', 'tableNames.export', 'tableNames.import', 'tableNames.share',
      'export.failed', 'export.tooMany', 'export.truncated', 'export.zippedCsv',
      'details.reason', 'details.exported', 'details.imported', 'details.sourceOrigin',
    ];
    for (const key of required) expect(english[key], key).toBeTruthy();
    const variables = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const [language, locale] of Object.entries(locales)) {
      const texts = flatten(locale.auditLogs);
      expect(Object.keys(texts).sort(), language).toEqual(Object.keys(english).sort());
      for (const [key, text] of Object.entries(texts)) {
        expect(text, `${language} ${key}`).toBeTruthy();
        expect(variables(text), `${language} ${key}`).toEqual(variables(english[key]));
      }
    }
  });

  describe('the detail of a child row, a flag and the raw data', () => {
    it('names the person a row of roles belongs to, and a record by its reference and its name', async () => {
      const person = '88888888-8888-4888-8888-888888888888';
      await openDetail(auditRow({
        table_name: 'user_roles', record_id: person,
        before_json: { roles: [] }, after_json: { roles: [{ id: '66666666-6666-4666-8666-666666666666', name: 'Budget Reader' }] },
        record_parent: { ref: null, name: 'Camille Roux' },
      }));
      expect(screen.getByText('Record: Camille Roux')).toBeTruthy();
      cleanup();

      const supplier = '55555555-5555-4555-8555-555555555555';
      const entry = auditRow({ table_name: 'suppliers', record_id: supplier, before_json: { name: 'Adobe', notes: 'a' }, after_json: { name: 'Adobe', notes: 'b' } });
      await openDetail({ ...entry, referenced_records: { [supplier]: { ref: 'SUP-25', name: 'Adobe' } } });
      expect(screen.getByText('Record: SUP-25 Adobe')).toBeTruthy();
      cleanup();

      // A reader the API names nothing for still reads the name the row holds.
      await openDetail(entry);
      expect(screen.getByText('Record: Adobe')).toBeTruthy();
    });

    it('reads a flag as its label across the row, with no empty value and no "Yes"', async () => {
      const dialog = await openDetail(auditRow({
        table_name: 'interfaces',
        before_json: { name: 'Orders' }, after_json: { name: 'Orders', protocols_changed: true },
      }));
      const cell = within(dialog).getByText('Protocols changed').closest('td') as HTMLElement;
      expect(cell).toHaveAttribute('colspan', '3');
      const row = cell.closest('tr') as HTMLElement;
      expect(within(row).getAllByRole('cell')).toHaveLength(1);
      expect(within(dialog).queryByText(DASH)).toBeNull();
      expect(within(dialog).queryByText('Yes')).toBeNull();
    });

    it('keeps both raw panes inside the dialog: a long line wraps in its pane', async () => {
      const long = 'x'.repeat(400);
      const dialog = await openDetail(auditRow({ before_json: { notes: long }, after_json: { notes: `${long}y` } }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'View raw data' }));
      const panes = dialog.querySelectorAll('pre');
      expect(panes).toHaveLength(2);
      // jsdom lays nothing out: the styles that keep the panes inside the dialog are what is checked.
      for (const pane of Array.from(panes)) {
        expect(getComputedStyle(pane).whiteSpace).toBe('pre-wrap');
        expect(getComputedStyle(pane).overflowWrap).toBe('anywhere');
        expect(getComputedStyle(pane.parentElement as HTMLElement).minWidth).toBe('0px');
      }
      // The two columns sit under a breakpoint, which jsdom does not apply: their rule is read as written.
      const rules = Array.from(document.querySelectorAll('style')).map((style) => style.textContent ?? '').join('');
      expect(rules).toContain('grid-template-columns:minmax(0, 1fr)');
      expect(rules).toContain('grid-template-columns:repeat(2, minmax(0, 1fr))');
    });
  });
});
