import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { NotifyContext, NotifyProvider } from '../../components/notify/NotifyProvider';
import { createAppTheme } from '../../config/ThemeContext';
import { aServer, aSoftware, FakeInventory } from '../../test/fakeInventoryServer';
import { useInventoryDecisions } from './inventory/useInventoryDecisions';
import InventoryPage from './InventoryPage';

const net = vi.hoisted(() => ({ server: null as null | { handle: (...args: any[]) => { status: number; data: any } } }));
const access = vi.hoisted(() => ({ infrastructure: 'admin' as 'admin' | 'reader', cveNames: true, aiSettings: true }));

vi.mock('../../api/client', () => {
  const call = async (method: string, url: string, params?: any, body?: any) => {
    const { status, data } = net.server!.handle(method, url, params, body);
    if (status >= 400) throw Object.assign(new Error(`status ${status}`), { response: { status, data } });
    return JSON.parse(JSON.stringify(data));
  };
  return {
    api: {
      get: (url: string, config?: any) => call('GET', url, config?.params),
      paginated: (url: string, params?: any) => call('GET', url, params),
      post: (url: string, body?: any) => call('POST', url, undefined, body),
    },
  };
});
/** The searches of the picker and the file import. */
const web = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../api', () => ({ default: web, api: web }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => resource !== 'infrastructure' || level !== 'admin' || access.infrastructure === 'admin' }),
}));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { cveNames: access.cveNames, importXlsx: true, aiSettings: true } } }) }));
vi.mock('../../ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ data: { surfaces: { settings: { available: access.aiSettings } } } }) }));
const enums = vi.hoisted(() => ({
  settings: null, byField: { serverKind: [{ code: 'virtual', label: 'Virtual machine' }] }, labelFor: (_field: string, code: string) => (code === 'virtual' ? 'Virtual machine' : code), entityName: () => '',
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => enums, useItOpsEnumOptions: () => enums }));
vi.mock('../../components/fields/LocationSelect', () => ({
  default: ({ value, onChange }: { value: string | null; onChange: (id: string) => void }) => <button type="button" onClick={() => onChange('loc-1')}>{value ? 'Paris' : 'Pick a location'}</button>,
}));

let server: FakeInventory;
let client: QueryClient;

function show(path = '/it/inventory') {
  net.server = server;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <NotifyProvider><InventoryPage /></NotifyProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const names = () => screen.queryAllByRole('button', { name: /^Details of / }).map((node) => node.textContent);
const rowOf = async (name: string) => (await screen.findByRole('button', { name: `Details of ${name}` })).closest('tr')!;
const tab = (name: RegExp) => screen.findByRole('tab', { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const current = () => document.querySelector('tr[aria-current="true"]')?.querySelector('button')?.textContent ?? null;
const sent = (route: string) => server.calls.filter((call) => call.route === route).map((call) => call.sent);

const GRAFANA = () => aSoftware('s1', 'Grafana', { known_cves: 9, known_exploited: 2, servers: 4 });
const NGINX = () => aSoftware('s2', 'Nginx', { known_cves: 5, to_confirm: true });
const ODDITY = () => aSoftware('s3', 'Oddity', { candidates: [], reason: 'unknown', known_cves: null, known_exploited: null });
const PAR = () => aServer('h1', 'SRV-PAR-01');
const LYO = () => aServer('h2', 'SRV-LYO-01', {
  reason: 'short_name',
  candidates: [{ choice: 'asset:a1', id: 'a1', reference: 'AST-7', name: 'LYO-01', operating_system: 'Debian 12', retired: false, same_serial: null, same_fqdn: null, same_name: true, taken: false }],
});

describe('Inventory import', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    access.infrastructure = 'admin';
    access.cveNames = true;
    access.aiSettings = true;
    web.get.mockReset().mockResolvedValue({ data: { items: [] } });
    web.post.mockReset();
    server = new FakeInventory([GRAFANA(), NGINX(), ODDITY()], [PAR(), LYO()]);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('refuses someone who only reads the infrastructure, without a request', () => {
    access.infrastructure = 'reader';
    show();
    expect(server.calls).toEqual([]);
    expect(screen.getByText(/You need the “Admin” right on “Infrastructure”/)).toBeInTheDocument();
    expect(screen.queryByText('Inventory import')).not.toBeInTheDocument();
  });

  it('opens on what is left to decide, the servers first, then the software with most vulnerabilities', async () => {
    show();
    await rowOf('Grafana');
    expect(await tab(/To decide \(5\)/)).toHaveAttribute('aria-selected', 'true');
    expect(names()).toEqual(['SRV-LYO-01', 'SRV-PAR-01', 'Grafana', 'Nginx', 'Oddity']);
    expect(screen.getByText(/^File, read on .*: 2 servers, 973 installations$/)).toBeInTheDocument();
    expect(sent('GET /inventory/software')[0]).toMatchObject({ state: 'to_decide', sort: 'vulnerabilities', page: 1, limit: 50 });
  });

  it('shows the name of a publisher without its address, and the full text in the detail', async () => {
    server.software[0].publisher = 'Example Nginx Maintainers <pkg-nginx@lists.example.org>';
    show();
    const row = within(await rowOf('Grafana'));
    expect(row.getByText('Example Nginx Maintainers')).toBeInTheDocument();
    fireEvent.click(row.getByRole('button', { name: 'Choose something else for Grafana' }));
    const picker = within(await screen.findByRole('dialog'));
    expect(picker.getAllByText(/Example Nginx Maintainers/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain('lists.example.org');
    fireEvent.click(picker.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(row.getByRole('button', { name: 'Details of Grafana' }));
    expect(await screen.findByText('Example Nginx Maintainers <pkg-nginx@lists.example.org>')).toBeInTheDocument();
  });

  it('says what a row is: proposal, reason, servers, vulnerabilities', async () => {
    show();
    const grafana = within(await rowOf('Grafana'));
    expect(grafana.getByText('New technology, name on CVE.org')).toBeInTheDocument();
    expect(grafana.getByText('A close name.')).toBeInTheDocument();
    expect(grafana.getByText('4')).toBeInTheDocument();
    expect(grafana.getByText('9')).toBeInTheDocument();
    expect(grafana.getByText('2 exploited')).toBeInTheDocument();
    expect(within(await rowOf('Nginx')).getByText('To confirm')).toBeInTheDocument();
    const oddity = within(await rowOf('Oddity'));
    expect(oddity.getByText('No proposal')).toBeInTheDocument();
    // Never "none" for what was not counted.
    expect(oddity.getByText('Not counted')).toBeInTheDocument();
    expect(oddity.queryByRole('button', { name: 'Accept Oddity' })).not.toBeInTheDocument();
  });

  it('shows no vulnerability column when the CVE.org list is off, and sorts by servers', async () => {
    access.cveNames = false;
    show();
    await rowOf('Grafana');
    expect(screen.queryByRole('columnheader', { name: 'Vulnerabilities' })).not.toBeInTheDocument();
    expect(sent('GET /inventory/software')[0]).toMatchObject({ sort: 'servers' });
  });

  it('says an application the person cannot see, never "no proposal"', async () => {
    server = new FakeInventory([
      aSoftware('s1', 'Payroll', { candidates: [], candidates_withheld: 1 }),
      aSoftware('s2', 'Ledger', { state: 'ready', reason: 'person', decided_by: 'person', target: { kind: 'application', withheld: true } }),
    ]);
    show();
    expect(within(await rowOf('Payroll')).getByText('1 application you cannot see')).toBeInTheDocument();
    fireEvent.click(await tab(/Ready/));
    expect(within(await rowOf('Ledger')).getByText('An application you cannot see')).toBeInTheDocument();
  });

  it('accepts a proposal, and Undo brings the row back', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Accept Grafana' }));
    await waitFor(() => expect(names()).not.toContain('Grafana'));
    expect(await screen.findByText('Grafana: accepted')).toBeInTheDocument();
    expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['s1'], decision: { action: 'accept' }, choices: { s1: 'cve:s1' } }]);
    await tab(/Ready \(1\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(names()).toContain('Grafana'));
    expect(sent('POST /inventory/software/undo')).toEqual([{ ids: ['s1'] }]);
    await waitFor(() => expect(current()).toBe('Grafana'));
  });

  it('puts a row back when the server refuses the decision, and says why', async () => {
    show();
    await rowOf('SRV-LYO-01');
    server.once.set('POST /inventory/servers/decide', { status: 409, data: { statusCode: 409, code: 'record_taken', message: 'Taken' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accept SRV-LYO-01' }));
    expect(await screen.findByText('1 left unchanged: another machine of the source has the record.')).toBeInTheDocument();
    await rowOf('SRV-LYO-01');
    server.once.set('POST /inventory/servers/decide', { status: 409, data: { statusCode: 409, code: 'asset_name_taken', message: 'Taken' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accept SRV-LYO-01' }));
    expect(await screen.findByText('1 left unchanged: an asset, or another server to create, has this name.')).toBeInTheDocument();
    await rowOf('SRV-LYO-01');
    // A new file makes it out of date.
    fireEvent.click(screen.getByRole('button', { name: 'Load a file' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Load an inventory file' }));
    web.post.mockImplementation((_url: string, _form: FormData, { params }: any) => Promise.resolve({ data: { ok: true, dryRun: params.dryRun, total: 1, inserted: 1, updated: 0, unchanged: 0, errors: [], warnings: [], ignoredColumns: [] } }));
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'inventory.csv')] } });
    fireEvent.click(dialog.getByRole('button', { name: 'Preflight check' }));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Load' })).toBeEnabled());
    fireEvent.click(dialog.getByRole('button', { name: 'Load' }));
    await waitFor(() => expect(screen.queryByText(/left unchanged/)).not.toBeInTheDocument());
  });

  it('asks type, environment and location once for a group with new servers', async () => {
    show();
    await rowOf('SRV-PAR-01');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every row shown' }));
    expect(screen.getByText('5 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'New server: SRV-PAR-01' }));
    expect(dialog.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Virtual machine' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Pick a location' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(names()).toEqual(['Oddity']));
    expect(sent('POST /inventory/servers/decide')).toEqual([
      { ids: ['h1'], decision: { action: 'create', asset: { kind: 'virtual', environment: 'prod', location_id: 'loc-1' } } },
      { ids: ['h2'], decision: { action: 'accept' }, choices: { h2: 'asset:a1' } },
    ]);
    expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['s1', 's2'], decision: { action: 'accept' }, choices: { s1: 'cve:s1', s2: 'cve:s2' } }]);
    expect(await screen.findByText('1 left unchanged: no proposal.')).toBeInTheDocument();
    expect(await screen.findByText('4 accepted')).toBeInTheDocument();
  });

  it('chooses something else from the search, a new technology included', async () => {
    web.get.mockImplementation(async (url: string) => ({
      data: { items: url === '/technologies' ? [{ id: 't1', reference: 'TEC-4', name: 'Oddity Server', editor: 'Odd Ltd' }] : [] },
    }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose something else for Oddity' }));
    const search = await screen.findByRole('combobox', { name: 'Technology or application' });
    fireEvent.change(search, { target: { value: 'odd' } });
    await screen.findByRole('option', { name: /Oddity Server/ });
    expect(screen.getByRole('option', { name: /New technology.*odd/ })).toBeInTheDocument();
    await waitFor(() => { fireEvent.keyDown(search, { key: 'Enter' }); expect(sent('POST /inventory/software/decide')).toHaveLength(1); });
    expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['s3'], decision: { action: 'link', target: { kind: 'technology', id: 't1' } } }]);
  });

  it('makes a software a new application, or a new technology, for Apply to create', async () => {
    web.get.mockResolvedValue({ data: { items: [] } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose something else for Oddity' }));
    fireEvent.click(await screen.findByRole('option', { name: /New application.*Oddity.*Created by Apply/ }));
    expect(await screen.findByText('Oddity: Apply will create this application')).toBeInTheDocument();
    expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['s3'], decision: { action: 'link', target: { kind: 'new_application', name: 'Oddity', editor: 'Example Corp' } } }]);
    expect(web.post).not.toHaveBeenCalled();
    // It is with the rest of what Apply writes.
    fireEvent.click(await tab(/Ready \(1\)/));
    expect(within(await rowOf('Oddity')).getByText('New application')).toBeInTheDocument();
  });

  it('chooses the record of a server among those that look like it, or creates it', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose something else for SRV-LYO-01' }));
    expect(await screen.findByRole('option', { name: /LYO-01.*AST-7 · Debian 12 · Same name/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /SRV-LYO-01.*New server/ }));
    expect(await screen.findByRole('dialog', { name: 'New server: SRV-LYO-01' })).toBeInTheDocument();
  });

  describe('keyboard', () => {
    it('moves, accepts, sets aside and undoes', async () => {
      server = new FakeInventory([GRAFANA(), NGINX(), ODDITY()]);
      show();
      await rowOf('Grafana');
      press('ArrowDown');
      expect(current()).toBe('Grafana');
      press('ArrowDown');
      expect(current()).toBe('Nginx');
      press('ArrowUp');
      press('a');
      // The next row is in hand before the server answers.
      expect(current()).toBe('Nginx');
      press('e');
      expect(current()).toBe('Oddity');
      await waitFor(() => expect(sent('POST /inventory/software/decide')).toEqual([
        { ids: ['s1'], decision: { action: 'accept' }, choices: { s1: 'cve:s1' } }, { ids: ['s2'], decision: { action: 'set_aside' } },
      ]));
      await tab(/To decide \(1\)/);
      press('z');
      await waitFor(() => expect(names()).toEqual(['Nginx', 'Oddity']));
      await waitFor(() => expect(current()).toBe('Nginx'));
      press('z');
      await waitFor(() => expect(names()).toEqual(['Grafana', 'Nginx', 'Oddity']));
    });

    it('takes the notice away with its own decision, and leaves the one before alone', async () => {
      show();
      await rowOf('Grafana');
      press('ArrowDown');
      press('ArrowDown');
      press('ArrowDown');
      expect(current()).toBe('Grafana');
      press('a');
      expect(await screen.findByText('Grafana: accepted')).toBeInTheDocument();
      press('e');
      expect(await screen.findByText('Nginx: set aside')).toBeInTheDocument();
      press('z');
      await waitFor(() => expect(sent('POST /inventory/software/undo')).toEqual([{ ids: ['s2'] }]));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument());
      expect(screen.queryByText('Nginx: set aside')).not.toBeInTheDocument();
      expect(server.software.find(({ id }) => id === 's1')!.state).toBe('ready');
    });

    it('says the links left on the records in a sentence of its own', async () => {
      server.leftLinks = 20;
      show();
      await rowOf('Grafana');
      press('ArrowDown');
      press('ArrowDown');
      press('ArrowDown');
      press('e');
      expect(await screen.findByText('Grafana: set aside. 20 links already written stay on the record.')).toBeInTheDocument();
    });

    it('undoes from a notice the decision it names, even when another was taken since', async () => {
      const shown: Array<{ message: string; undo?: () => void | Promise<void> }> = [];
      const Probe = () => {
        const { decide } = useInventoryDecisions({ onRestored: () => undefined });
        return <>{server.software.map((row) => <button key={row.id} type="button" onClick={() => void decide([{ kind: 'software', rows: [{ ...row }], decision: { action: 'set_aside' } }], () => row.name)}>{row.name}</button>)}</>;
      };
      net.server = server;
      render(
        <QueryClientProvider client={new QueryClient()}>
          <NotifyContext.Provider value={(options) => { shown.push(options); return () => undefined; }}><Probe /></NotifyContext.Provider>
        </QueryClientProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Grafana' }));
      await waitFor(() => expect(shown.map(({ message }) => message)).toEqual(['Grafana']));
      fireEvent.click(screen.getByRole('button', { name: 'Nginx' }));
      await waitFor(() => expect(shown.map(({ message }) => message)).toEqual(['Grafana', 'Nginx']));
      await act(async () => { await shown[0].undo!(); });
      expect(sent('POST /inventory/software/undo')).toEqual([{ ids: ['s1'] }]);
      // Once: it does not go on to the others.
      await act(async () => { await shown[0].undo!(); });
      expect(sent('POST /inventory/software/undo')).toEqual([{ ids: ['s1'] }]);
    });

    it('opens the choice with C and gives nothing to A without a proposal', async () => {
      server = new FakeInventory([ODDITY()]);
      show();
      await rowOf('Oddity');
      press('ArrowDown');
      press('a');
      press('c');
      expect(await screen.findByRole('dialog', { name: 'What is Oddity?' })).toBeInTheDocument();
      expect(sent('POST /inventory/software/decide')).toEqual([]);
    });

    it('answers when the scroller around the page holds the focus, not another part of the screen', async () => {
      server = new FakeInventory([GRAFANA()]);
      show();
      await rowOf('Grafana');
      const beside = document.body.appendChild(document.createElement('button'));
      fireEvent.keyDown(beside, { key: 'ArrowDown' });
      expect(current()).toBeNull();
      beside.remove();
      fireEvent.keyDown(document.querySelector('table')!.closest('body > div')!, { key: 'ArrowDown' });
      expect(current()).toBe('Grafana');
    });

    it('stays out of the search field', async () => {
      show();
      await rowOf('Grafana');
      fireEvent.click(await rowOf('Grafana'));
      const search = screen.getByRole('textbox', { name: 'Search' });
      search.focus();
      fireEvent.keyDown(search, { key: 'a' });
      fireEvent.keyDown(search, { key: 'e' });
      fireEvent.keyDown(search, { key: 'z' });
      await act(async () => { await Promise.resolve(); });
      expect(server.calls.filter(({ route }) => route.startsWith('POST'))).toEqual([]);
    });
  });

  it('reads the lists page by page, and searches on the server', async () => {
    server = new FakeInventory(Array.from({ length: 5000 }, (_, index) => aSoftware(`s${index}`, `Tool ${String(index).padStart(4, '0')}`)));
    show();
    await rowOf('Tool 0000');
    expect(names()).toHaveLength(50);
    expect(screen.getByText('1 to 50 of 5,000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await rowOf('Tool 0050');
    expect(names()).toHaveLength(50);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'tool 4999' } });
    await rowOf('Tool 4999');
    expect(names()).toEqual(['Tool 4999']);
    // One request, on the first page of what is found.
    expect(sent('GET /inventory/software').filter(({ q }) => q)).toEqual([expect.objectContaining({ q: 'tool 4999', page: 1 })]);
  });

  it('goes back a page when the last one is emptied', async () => {
    server = new FakeInventory(Array.from({ length: 51 }, (_, index) => aSoftware(`s${index}`, `Tool ${String(index).padStart(2, '0')}`)));
    show();
    await rowOf('Tool 00');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set aside Tool 50' }));
    await rowOf('Tool 00');
    expect(names()).toHaveLength(50);
  });

  describe('ready and set aside', () => {
    beforeEach(() => {
      server = new FakeInventory([
        aSoftware('r1', 'Apache', { state: 'ready', reason: 'rule', target: { kind: 'technology', id: 't1', reference: 'TEC-1', name: 'Apache HTTP Server', editor: null } }),
        aSoftware('k1', 'KeePassXC', { state: 'ready', reason: 'kad', decided_by: 'kad', decision_note: 'One product has this name.', target: { kind: 'new', name: 'KeePassXC', editor: null } }),
        aSoftware('k2', 'Npcap', { state: 'set_aside', reason: 'kad', decided_by: 'kad', decision_note: 'Installed by the probe.' }),
        aSoftware('l1', 'libfoo', { state: 'set_aside', reason: 'library' }),
        aSoftware('l2', 'libbar', { state: 'set_aside', reason: 'library' }),
      ]);
      server.kad = { state: 'idle', remaining: 0 };
    });

    it('marks what the agent decided with his reason, and keeps only that on demand', async () => {
      show('/it/inventory?list=ready');
      expect((await rowOf('KeePassXC')).textContent).toContain('Kad · One product has this name.');
      // A rule leaves nothing to take back.
      expect(within(await rowOf('Apache')).queryByRole('button', { name: /Take back/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: "Kad's decisions only" }));
      await waitFor(() => expect(names()).toEqual(['KeePassXC']));
      expect(sent('GET /inventory/software').slice(-1)[0]).toMatchObject({ decided_by: 'kad' });
      fireEvent.click(screen.getByRole('button', { name: 'Take back KeePassXC' }));
      await waitFor(() => expect(sent('POST /inventory/software/undo')).toEqual([{ ids: ['k1'] }]));
    });

    it('folds what was set aside by reason, and reads a group when it opens', async () => {
      show('/it/inventory?list=set_aside');
      const groups = await screen.findAllByRole('button', { expanded: false });
      expect(groups.map((node) => node.textContent)).toEqual(['Set aside by Kad1', 'Libraries and add-ons2']);
      expect(sent('GET /inventory/software')).toEqual([]);
      fireEvent.click(groups[1]);
      await rowOf('libfoo');
      expect(sent('GET /inventory/software')).toEqual([expect.objectContaining({ state: 'set_aside', reason: 'library' })]);
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'bar' } });
      await waitFor(() => expect(names()).toEqual(['libbar']));
    });

    it('takes back what a rule set aside by asking what it is, and undoes it', async () => {
      show('/it/inventory?list=set_aside');
      fireEvent.click(await screen.findByRole('button', { name: /Libraries/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Take back libfoo' }));
      fireEvent.click(await screen.findByRole('option', { name: /libfoo.*name on CVE.org/ }));
      await waitFor(() => expect(sent('POST /inventory/software/decide')).toHaveLength(1));
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(sent('POST /inventory/software/undo')).toEqual([{ ids: ['l1'] }]));
      await rowOf('libfoo');
    });
  });

  describe('what the agent suggests', () => {
    const NOTE = 'Suggested, to confirm (another publisher): The same product, bought since.';
    const cand = (id: string, name: string) => ({ kind: 'technology' as const, id, reference: `TEC-${id}`, name, editor: null, choice: `technology:${id}`, same_publisher: false, exact_name: false, known_cves: null, known_exploited: null });
    beforeEach(() => {
      server = new FakeInventory([
        aSoftware('s1', 'Grafana', { suggested: 'technology:2', decision_note: NOTE, candidates: [cand('2', 'Grafana OSS'), cand('1', 'Grafana Agent')] }),
        aSoftware('s2', 'Shim', { suggested: 'set_aside', decision_note: NOTE, candidates: [cand('3', 'Shim Server')] }),
        aSoftware('s4', 'Zlib', { suggested: 'set_aside', decision_note: NOTE, candidates: [] }),
        ODDITY(),
      ], [aServer('h2', 'SRV-LYO-01', { ...LYO(), suggested: 'asset:a1', decision_note: NOTE })]);
      server.kad = { state: 'idle', remaining: 0 };
    });

    it('says it on the row, which stays to decide, and never proposes the first product for one to set aside', async () => {
      show();
      const grafana = await rowOf('Grafana');
      expect(grafana.textContent).toContain('Grafana OSS');
      expect(grafana.textContent).toContain(NOTE);
      const shim = await rowOf('Shim');
      expect(within(shim).getByText('Set aside', { selector: 'div' })).toBeInTheDocument();
      expect(shim.textContent).not.toContain('Shim Server');
      expect(shim.textContent).toContain('1 other possible');
      expect(await tab(/To decide \(5\)/)).toBeInTheDocument();
    });

    it('sets aside on Accept what is suggested to be, even with no product, and says so', async () => {
      show();
      await rowOf('Zlib');
      fireEvent.click(screen.getByRole('button', { name: 'Accept Zlib' }));
      expect(await screen.findByText('Zlib: set aside')).toBeInTheDocument();
      expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['s4'], decision: { action: 'accept' }, choices: { s4: 'set_aside' } }]);
      await tab(/Set aside \(1\)/);
    });

    it('keeps the suggestions alone on demand, and accepts them together', async () => {
      show();
      await rowOf('Oddity');
      fireEvent.click(screen.getByRole('checkbox', { name: "Kad's suggestions only" }));
      await waitFor(() => expect(names()).toEqual(['SRV-LYO-01', 'Grafana', 'Shim', 'Zlib']));
      expect(sent('GET /inventory/software').slice(-1)[0]).toMatchObject({ state: 'to_decide', suggested: true });
      expect(sent('GET /inventory/servers').slice(-1)[0]).toMatchObject({ state: 'to_decide', suggested: true });
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select every row shown' }));
      fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
      await waitFor(() => expect(sent('POST /inventory/software/decide')).toEqual([
        { ids: ['s1', 's2', 's4'], decision: { action: 'accept' }, choices: { s1: 'technology:2', s2: 'set_aside', s4: 'set_aside' } },
      ]));
      expect(sent('POST /inventory/servers/decide')).toEqual([{ ids: ['h2'], decision: { action: 'accept' }, choices: { h2: 'asset:a1' } }]);
      expect(server.software.map(({ state, target }) => [state, target && 'id' in target ? target.id : null])).toEqual([['ready', '2'], ['set_aside', null], ['set_aside', null], ['to_decide', null]]);
      expect(await screen.findByText('Kad suggests nothing here.')).toBeInTheDocument();
    });

    it('leaves a row whose suggestion changed meanwhile', async () => {
      show();
      await rowOf('Shim');
      server.software[1].suggested = null;
      fireEvent.click(screen.getByRole('button', { name: 'Accept Shim' }));
      expect(await screen.findByText('1 left unchanged: the proposal has changed since, look at it again.')).toBeInTheDocument();
      expect(server.software[1].state).toBe('to_decide');
    });
  });

  describe('the agent', () => {
    it('shows nothing of him while the server says nothing of him', async () => {
      server = new FakeInventory([aSoftware('s1', 'Grafana', { for_person: true, reason: 'target_deleted' })]);
      show();
      await rowOf('Grafana');
      expect(screen.queryByText(/Kad/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Yours to decide/)).not.toBeInTheDocument();
    });

    it('offers to let him check only when he does not do it by himself', async () => {
      server.kad = { state: 'off', remaining: 3 };
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Let Kad check' }));
      expect(await screen.findByText('Kad is checking… 3 left')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Let Kad check' })).not.toBeInTheDocument();
    });

    it('offers nothing once he has looked at every row', async () => {
      server.kad = { state: 'off', remaining: 0 };
      show('/it/inventory?list=to_decide');
      expect(await screen.findByRole('tab', { name: /To decide/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Let Kad check' })).not.toBeInTheDocument();
    });

    it('says why he stopped, and offers to go on', async () => {
      server.kad = { state: 'idle', remaining: 3, problem: 'model' };
      show();
      expect(await screen.findByText('Kad stopped: the AI model does not answer. The rows stay for you to decide.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Let Kad check' }));
      expect(await screen.findByText('Kad is checking… 3 left')).toBeInTheDocument();
      expect(screen.queryByText(/Kad stopped/)).not.toBeInTheDocument();
    });

    it('says what he did once he has finished, however fast, until the person closes it', async () => {
      const past = { id: 'run-1', at: '2026-12-26T10:00:00Z', settled: 9, suggested: 0 };
      server.kad = { state: 'off', remaining: 3, last: past };
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Let Kad check' }));
      vi.useFakeTimers({ shouldAdvanceTime: true });
      expect(await screen.findByText('Kad is checking… 3 left')).toBeInTheDocument();
      expect(screen.queryByText(/Kad has finished/)).not.toBeInTheDocument();
      server.kad = { state: 'off', remaining: 0, last: { id: 'run-2', at: '2026-12-26T11:00:00Z', settled: 2, suggested: 1 } };
      await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
      expect(await screen.findByText('Kad has finished · 2 rows settled · 1 suggestion to confirm')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByText(/Kad has finished/)).not.toBeInTheDocument();
    });

    it('says that the AI model is no longer set up, with nothing to start', async () => {
      server.kad = { state: 'unavailable', remaining: 0, problem: 'setup' };
      show();
      expect(await screen.findByText('Kad stopped: the AI model is no longer set up. The rows stay for you to decide.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Let Kad check' })).not.toBeInTheDocument();
    });

    it('says why a question comes back to the person', async () => {
      server = new FakeInventory([], [aServer('h1', 'SRV-01', { reason: 'record_differs', for_person: true })]);
      server.kad = { state: 'idle', remaining: 0 };
      show();
      expect(within(await rowOf('SRV-01')).getByText('Yours to decide: linking it could merge two servers.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Let Kad check' })).not.toBeInTheDocument();
    });

    it('keeps every row in its place while he settles the ones above', async () => {
      server = new FakeInventory([GRAFANA(), NGINX(), ODDITY()]);
      server.kad = { state: 'running', remaining: 3 };
      vi.useFakeTimers({ shouldAdvanceTime: true });
      show();
      fireEvent.click(await rowOf('Nginx'));
      Object.assign(server.software[0], { state: 'ready', decided_by: 'kad', decision_note: 'Only one product.' });
      server.kad = { state: 'running', remaining: 2 };
      await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
      expect(await screen.findByText('Kad is checking… 2 left')).toBeInTheDocument();
      await waitFor(() => expect(document.querySelector('tr[data-row="software:s1"]')?.textContent).toContain('Kad · Settled'));
      expect(names()).toEqual(['Grafana', 'Nginx', 'Oddity']);
      expect(current()).toBe('Nginx');
      expect(screen.queryByRole('button', { name: 'Accept Grafana' })).not.toBeInTheDocument();
      // The person's own decision leaves at once, and moves nothing else back.
      press('a');
      await waitFor(() => expect(names()).toEqual(['Grafana', 'Oddity']));
    });
  });

  describe('apply', () => {
    const READY = () => new FakeInventory([
      aSoftware('r1', 'Apache', { state: 'ready', servers: 2, target: { kind: 'catalog', key: 'apache', name: 'Apache HTTP Server', editor: null } }),
    ], [aServer('h1', 'SRV-01', { state: 'ready', proposal: { action: 'create', asset: { kind: 'virtual', environment: 'prod', location_id: 'loc-1' } } })]);

    it('proposes to apply once everything is decided, shows what will change, then the report', async () => {
      server = READY();
      show();
      expect(await screen.findByText('Everything is decided.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }));
      const plan = within(await screen.findByRole('dialog', { name: 'What will change' }));
      expect((await plan.findByText('server created')).closest('li')).toHaveTextContent('1server createdSRV-01');
      expect(plan.getByText('technology created').closest('li')).toHaveTextContent('Apache HTTP Server');
      expect(plan.getByText(/created between/).closest('li')).toHaveTextContent('Apache HTTP Server 2.4.58 (SRV-01)');
      expect(plan.getByText(/^operating systems? updated/).closest('li')).toHaveTextContent('Debian 13 (SRV-01)');
      expect(sent('POST /inventory/apply')).toEqual([]);
      fireEvent.click(plan.getByRole('button', { name: 'Apply' }));
      const report = within(await screen.findByRole('dialog', { name: 'Import report' }));
      expect(sent('POST /inventory/apply')).toEqual([{ digest: 'v1' }]);
      fireEvent.click(report.getByRole('button', { name: 'Close' }));
      expect(await screen.findByText('Nothing new in the inventory.')).toBeInTheDocument();
      // The report stays at hand.
      fireEvent.click(screen.getByRole('button', { name: 'History' }));
      expect(await screen.findByText('Changes applied')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
      expect(await screen.findByText('technology created')).toBeInTheDocument();
    });

    it('shows the new plan when the inventory changed, and writes nothing before a second yes', async () => {
      server = READY();
      show();
      await screen.findByText('Everything is decided.');
      fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }));
      await screen.findByText('technology created');
      server.handle('POST', '/inventory/software/decide', {}, { ids: ['r1'], decision: { action: 'set_aside' } });
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      expect(await screen.findByText('The inventory has changed. Here is what will change now.')).toBeInTheDocument();
      expect(screen.queryByText('technology created')).not.toBeInTheDocument();
      expect(server.reports).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      await screen.findByRole('dialog', { name: 'Import report' });
      expect(sent('POST /inventory/apply')).toEqual([{ digest: 'v1' }, { digest: 'v2' }]);
    });

    const apply = async (applied: Record<string, unknown>) => {
      server = READY();
      show();
      await screen.findByText('Everything is decided.');
      fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }));
      await screen.findByText('technology created');
      server.once.set('POST /inventory/apply', { status: 200, data: { id: 'r1', ...server.handle('POST', '/inventory/preview').data as object, ...applied } });
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      return within(await screen.findByRole('dialog', { name: 'Import report' }));
    };

    it('names what a record refused, with why, and where it goes', async () => {
      const report = await apply({ refused: { total: 4, items: [
        { kind: 'server', id: 'h1', name: 'SRV-01', code: 'asset_name_taken', message: 'An asset already has this name: AST-6' },
        { kind: 'software', id: 'r1', name: 'Apache', code: 'asset_location_required', message: 'RAW' },
        { kind: 'operating_system', id: 'h1', name: 'SRV-02', code: null, message: 'This version is retired.' },
      ] } });
      const refused = within(report.getByRole('alert'));
      expect(refused.getByText('4 not written:')).toBeInTheDocument();
      // A sentence that needs a value the report does not keep: the one of the server.
      expect(refused.getByText('SRV-01: An asset already has this name: AST-6')).toBeInTheDocument();
      expect(refused.getByText('Apache: Choose a location.')).toBeInTheDocument();
      expect(refused.getByText('SRV-02, operating system: This version is retired. The next Apply tries it again.')).toBeInTheDocument();
      expect(refused.getByText('and 1 more')).toBeInTheDocument();
      expect(refused.getByText(/back in "To decide", with the reason/)).toBeInTheDocument();
    });

    it('says the servers asked again, the applications left out and the server two sources share', async () => {
      const report = await apply({
        servers: { created: 0, linked: 1, asked: 2, items: [{ id: 'h1', name: 'SRV-01', action: 'link', asset: null, same_as: { id: 'h2', name: 'srv-01.lan' } }] },
        applications: { assigned: 0, withheld: 1, items: [] },
      });
      expect(report.getByText('SRV-01 (same server as srv-01.lan, seen by another source)')).toBeInTheDocument();
      expect(report.getByText('servers back to be decided: they may already have a record').closest('li')).toHaveTextContent(/^2/);
      expect(report.getByText('server left out: you cannot see its application, or change its servers').closest('li')).toHaveTextContent(/^1/);
      expect(report.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('still applies when the records already say everything, so that the row leaves the list', async () => {
      server = READY();
      show();
      await screen.findByText('Everything is decided.');
      const plan = server.handle('POST', '/inventory/preview').data as object;
      server.once.set('POST /inventory/preview', { status: 200, data: {
        ...plan, servers: { created: 0, linked: 0, asked: 0, items: [] }, technologies: { created: 0, items: [] }, links: { created: 0, updated: 0, unchanged: 1 }, operating_systems: { written: 0, unchanged: 0 },
      } });
      fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }));
      expect(await screen.findByText('The records already say all of this. Apply takes note of it.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    });

    it('says a failed preview, and offers nothing to apply', async () => {
      server = READY();
      server.once.set('POST /inventory/preview', { status: 500, data: {} });
      show();
      await screen.findByText('Everything is decided.');
      fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }));
      expect(await screen.findByText('The preview could not be calculated. Try again.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    });
  });

  it('counts and shows the servers that keep their record and change of operating system', async () => {
    server = new FakeInventory([], [aServer('h9', 'SRV-DB-01', {
      state: 'applied', reason: 'name', asset: { id: 'a9', reference: 'AST-9', name: 'SRV-DB-01' }, pending: 0,
      updates: { operating_system: { from: 'Windows Server 2022 (10.0.20348.4405)', to: 'Windows Server 2022 (10.0.20348.5000)' } },
    })]);
    show('/it/inventory?list=ready');
    expect(await screen.findByText('Servers to update (1)')).toBeInTheDocument();
    expect(await rowOf('SRV-DB-01')).toHaveTextContent('Windows Server 2022 (10.0.20348.4405) becomes Windows Server 2022 (10.0.20348.5000)');
    expect(await tab(/^Ready \(1\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply (1)' }));
    const plan = within(await screen.findByRole('dialog', { name: 'What will change' }));
    expect(await plan.findByText(/operating system/)).toBeInTheDocument();
    fireEvent.click(plan.getByRole('button', { name: 'Apply' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Import report' })).getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('button', { name: 'Apply (0)' })).toBeDisabled();
    expect(screen.queryByText(/Servers to update/)).not.toBeInTheDocument();
  });

  it('names what Apply completes on a record, and the number a server had before', async () => {
    server = new FakeInventory([], [aServer('h9', 'SRV-DB-01', {
      state: 'applied', reason: 'name', asset: { id: 'a9', reference: 'AST-9', name: 'SRV-DB-01' }, pending: 0,
      updates: { fields: [{ field: 'serial_number', to: 'CZC55501XY' }, { field: 'address', to: '10.99.0.5' }] },
    })]);
    const answers = server.handle.bind(server);
    const said = (number: string) => ({ state: 'applied', asset: { id: 'a9', reference: 'AST-9', name: 'SRV-DB-01' }, number, decided_by: 'rule', note: null });
    server.handle = (method, path, ...sentWith) => {
      const answer = answers(method, path, ...sentWith);
      return path === '/inventory/servers/h9' ? { ...answer, data: { ...(answer.data as object), history: [{ at: '2026-12-26T10:00:00Z', by: null, before: said('12'), after: said('40') }] } } : answer;
    };
    show('/it/inventory?list=ready');
    const row = await rowOf('SRV-DB-01');
    expect(row).toHaveTextContent('To complete: serial number CZC55501XY, IP address 10.99.0.5');
    expect(screen.getByRole('button', { name: 'Apply (1)' })).toBeEnabled();
    fireEvent.click(within(row).getByRole('button', { name: 'Details of SRV-DB-01' }));
    expect(await screen.findByText('Applied, SRV-DB-01, number 12 in the source → Applied, SRV-DB-01, number 40 in the source')).toBeInTheDocument();
  });

  it('lists apart what waits for a decision on its servers, in the count of the tab and out of the one of Apply', async () => {
    server = new FakeInventory([
      aSoftware('r1', 'Apache', { state: 'ready', target: { kind: 'catalog', key: 'apache', name: 'Apache HTTP Server', editor: null } }),
      aSoftware('w1', 'nginx', { state: 'applied', reason: 'rule', pending: 3, servers: 3, servers_to_decide: 3, target: { kind: 'catalog', key: 'nginx', name: 'NGINX', editor: null } }),
      aSoftware('p1', 'Redis', { state: 'applied', reason: 'rule', pending: 1, written: 4, servers_to_decide: 1, target: { kind: 'catalog', key: 'redis', name: 'Redis', editor: null } }),
    ], [aServer('h1', 'SRV-01')]);
    show();
    await rowOf('SRV-01');
    expect(screen.getByRole('button', { name: 'Apply (1)' })).toBeInTheDocument();
    fireEvent.click(await tab(/Ready \(2\)/));
    expect(await screen.findByText('Waiting for a server (1)')).toBeInTheDocument();
    await waitFor(() => expect(names()).toEqual(['Apache', 'nginx']));
    expect(within(await rowOf('nginx')).getByText('Waits for 3 servers to decide.')).toBeInTheDocument();
    expect(within(await rowOf('nginx')).queryByRole('button', { name: /^Accept/ })).not.toBeInTheDocument();
    // It may be set aside, or be something else, as the rest of the list.
    fireEvent.click(screen.getByRole('button', { name: 'Set aside nginx' }));
    await waitFor(() => expect(names()).toEqual(['Apache']));
    expect(screen.queryByText(/Waiting for a server/)).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    fireEvent.click(await screen.findByRole('button', { name: '1 server to decide' }));
    await rowOf('SRV-01');
  });

  it('says why a record refused, and that two records are possible for one server', async () => {
    const candidate = (id: string) => ({ choice: id, id, reference: null, name: id, operating_system: null, retired: false, same_serial: null, same_fqdn: null, same_name: true, taken: false });
    server = new FakeInventory([aSoftware('s1', 'Grafana', { reason: 'refused', for_person: true, decision_note: 'This version is retired.' })], [
      aServer('h1', 'SRV-01', { reason: 'record_differs', candidates: [candidate('A')] }),
      aServer('h2', 'SRV-02', { reason: 'record_differs', candidates: [candidate('A'), candidate('B')] }),
    ]);
    show();
    expect(within(await rowOf('Grafana')).getByText('Its record refused it.')).toBeInTheDocument();
    expect(within(await rowOf('Grafana')).getByText('This version is retired.')).toBeInTheDocument();
    expect(within(await rowOf('SRV-01')).getByText('The record found has another serial number or another full name.')).toBeInTheDocument();
    expect(within(await rowOf('SRV-02')).getByText("The serial number is one record's, the name another's.")).toBeInTheDocument();
  });

  it('shows the differences when there are some, nothing otherwise', async () => {
    const first = show();
    await rowOf('Grafana');
    expect(screen.queryByRole('tab', { name: /Differences/ })).not.toBeInTheDocument();
    first.unmount();
    server.differences = [{
      kind: 'version_differs', server: { id: 'h1', name: 'SRV-01', asset: { id: 'a1', reference: 'AST-1', name: 'SRV-01' } }, technology: { id: 't1', reference: 'TEC-1', name: 'PHP' },
      application: null, recorded: { version: '8.3', installed_version: '8.3.1', source: 'manual' }, read: { version: '8.3.6' }, since: null, update: 'software:h1:t1',
    }, {
      kind: 'operating_system_removed', server: { id: 'h1', name: 'SRV-01', asset: null }, technology: { id: 't2', reference: 'TEC-2', name: 'Debian' }, application: null, recorded: null, read: { version: '13' }, since: null, update: 'system:h1',
    }, {
      kind: 'numbers_differ', server: { id: 'h1', name: 'SRV-01', asset: null }, technology: { id: 't3', reference: 'TEC-3', name: 'MariaDB' }, application: null, recorded: { version: '10.11', installed_version: null, source: 'manual' }, read: { version: '10.11.13, 10.11.14' }, since: null, update: null,
    }, {
      kind: 'no_deployment', server: { id: 'h1', name: 'SRV-01', asset: null }, technology: null, application: { kind: 'application', withheld: true }, recorded: null, read: null, since: null, update: null,
    }];
    show();
    fireEvent.click(await tab(/Differences \(4\)/));
    const row = within((await screen.findByRole('link', { name: 'PHP' })).closest('tr')!);
    expect(row.getByText('Another version')).toBeInTheDocument();
    expect(row.getByText('8.3.1')).toBeInTheDocument();
    expect(row.getByText('8.3.6')).toBeInTheDocument();
    const number = within(screen.getByRole('link', { name: 'MariaDB' }).closest('tr')!);
    expect([number.getByText('Several exact numbers read'), number.getByText('10.11'), number.getByText('10.11.13, 10.11.14')]).toHaveLength(3);
    expect(screen.getByText('An application you cannot see')).toBeInTheDocument();
    expect(screen.getByText('Operating system deleted by a person')).toBeInTheDocument();
    // What is settled on the record has no gesture here.
    expect(number.queryByRole('button', { name: /^Update/ })).not.toBeInTheDocument();
    expect(number.queryByRole('checkbox')).not.toBeInTheDocument();

    // One row: what will change first, then the record.
    fireEvent.click(row.getByRole('button', { name: /^Update from the inventory: SRV-01, Another version/ }));
    let dialog = within(await screen.findByRole('dialog', { name: 'What will change' }));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Update' })).toBeEnabled());
    expect([sent('POST /inventory/preview'), sent('POST /inventory/apply')]).toEqual([[{ differences: ['software:h1:t1'] }], []]);
    fireEvent.click(dialog.getByRole('button', { name: 'Update' }));
    dialog = within(await screen.findByRole('dialog', { name: 'Records updated' }));
    expect(sent('POST /inventory/apply')).toEqual([expect.objectContaining({ differences: ['software:h1:t1'] })]);
    fireEvent.click(dialog.getByText('Close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Several at once: those that can be.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all the rows that can be updated' }));
    fireEvent.click(within(screen.getByText('2 selected').parentElement!).getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(sent('POST /inventory/preview')[1]).toEqual({ differences: ['software:h1:t1', 'system:h1'] }));
    // The last ones: the list goes, the report stays.
    dialog = within(await screen.findByRole('dialog', { name: 'What will change' }));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Update' })).toBeEnabled());
    server.differences = [];
    fireEvent.click(dialog.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(screen.queryByRole('tab', { name: /Differences/, hidden: true })).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Records updated' })).toBeInTheDocument();
  });

  describe('GLPI beside the files', () => {
    const last = { status: 'success' as const, trigger: 'manual' as const, started_at: '2026-12-26T10:42:00Z', finished_at: '2026-12-26T10:43:00Z', applied: null, notices: [], error_code: null };
    const connected = (more: Partial<FakeInventory['glpi']> = {}) => { server.glpi = { connected: true, enabled: true, auto_sync: false, read_once: true, last, ...more }; };
    const source = (name: string) => within(screen.getByRole('tablist', { name: 'Inventory source' })).getByRole('tab', { name });
    beforeEach(() => {
      server = new FakeInventory([GRAFANA(), aSoftware('g1', 'Redis', { sources: ['glpi'], state: 'ready', target: { kind: 'catalog', key: 'redis', name: 'Redis', editor: null } })], [PAR(), aServer('h9', 'SRV-GLPI', { source: 'glpi', netbox: 'unknown' })]);
      connected();
    });

    it('has a view of its own, and reads, previews and applies it alone', async () => {
      show('/it/inventory?source=glpi');
      const row = within(await rowOf('SRV-GLPI'));
      expect(row.getByText('Netbox does not know it.')).toBeInTheDocument();
      expect(names()).toEqual(['SRV-GLPI']);
      expect(source('GLPI')).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText(/^GLPI, read on .*: 1 server, 973 installations$/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Load a file' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Apply (1)' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'What will change' }));
      await waitFor(() => expect(dialog.getByRole('button', { name: 'Apply' })).toBeEnabled());
      fireEvent.click(dialog.getByRole('button', { name: 'Apply' }));
      await waitFor(() => expect(sent('POST /inventory/apply')).toEqual([{ digest: 'v1', source: 'glpi' }]));
      expect(sent('POST /inventory/preview')).toEqual([{ source: 'glpi' }]);
      expect(sent('GET /inventory/software').every((params) => params.source === 'glpi')).toBe(true);
    });

    it('keeps the files on their view', async () => {
      show();
      await rowOf('SRV-PAR-01');
      expect(source('File')).toHaveAttribute('aria-selected', 'true');
      expect(names()).toEqual(['SRV-PAR-01', 'Grafana']);
      expect(screen.getByRole('button', { name: 'Load a file' })).toBeInTheDocument();
      fireEvent.click(source('GLPI'));
      await rowOf('SRV-GLPI');
    });

    it('reads GLPI on demand, follows the reading, then shows what it found', async () => {
      server = new FakeInventory();
      server.read = false;
      connected({ read_once: false, last: { ...last, status: 'never', trigger: null, started_at: null, finished_at: null } });
      show();
      expect(await screen.findByText(/^Read GLPI: Kadratis recognises/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Read now' }));
      expect(await screen.findByText('Reading GLPI…')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Read now' })).toBeDisabled();
      server.servers = [{ ...aServer('h9', 'SRV-GLPI', { source: 'glpi' }), ruled: {} }];
      server.read = true;
      connected({ last: { ...last, notices: [{ code: 'partial_account' }, { code: 'hidden_software', count: 4 }] } });
      await act(async () => { await client.invalidateQueries({ queryKey: ['glpi-inventory'] }); });
      await rowOf('SRV-GLPI');
      expect(screen.getByText(/does not see every computer/)).toBeInTheDocument();
      expect(screen.getByText(/^4 installations are of software/)).toBeInTheDocument();
    });

    it('says why a reading failed, and a refusal to start another', async () => {
      connected({ last: { ...last, status: 'failure', error_code: 'glpi_inventory_right_missing' } });
      server.once.set('POST /inventory/glpi/read', { status: 409, data: { statusCode: 409, code: 'glpi_inventory_running', message: 'x' } });
      show('/it/inventory?source=glpi');
      expect(await screen.findByText(/^The last reading, on .*, failed\. The GLPI account cannot read the inventory\./)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Read now' }));
      expect(await screen.findByText('An inventory is already being read. Wait for it to finish.')).toBeInTheDocument();
    });

    it('leads to the setting when the inventory of a connected GLPI is not read', async () => {
      server = new FakeInventory([GRAFANA()], [PAR()]);
      connected({ enabled: false });
      show('/it/inventory?source=glpi');
      expect(await screen.findByText(/^The inventory of GLPI is not read/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open the integration settings' })).toHaveAttribute('href', '/admin/integrations');
      expect(screen.queryByRole('button', { name: 'Read now' })).not.toBeInTheDocument();
    });

    it('says who can turn it on to a person without the card of GLPI', async () => {
      access.aiSettings = false;
      connected({ enabled: false });
      show('/it/inventory?source=glpi');
      expect(await screen.findByText(/An administrator of the AI settings can turn it on/)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Open the integration settings' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Read now' })).not.toBeInTheDocument();
    });

    it('says that a new address waits for a person, and why a reading was too large', async () => {
      connected({ last: { ...last, trigger: 'scheduled', applied: 0, notices: [{ code: 'apply_first' }] } });
      show('/it/inventory?source=glpi');
      expect(await screen.findByText(/^The address of GLPI has changed: nothing is written automatically/)).toBeInTheDocument();
      connected({ last: { ...last, status: 'failure', error_code: 'glpi_inventory_too_large' } });
      await act(async () => { await client.invalidateQueries({ queryKey: ['glpi-inventory'] }); });
      expect(await screen.findByText(/larger than one reading takes/)).toBeInTheDocument();
    });

    it('shows no GLPI view when it is not connected', async () => {
      server = new FakeInventory([GRAFANA()], [PAR()]);
      show('/it/inventory?source=glpi');
      await rowOf('Grafana');
      expect(screen.queryByRole('tab', { name: 'GLPI' })).not.toBeInTheDocument();
    });
  });

  it('starts with a file when nothing was ever read', async () => {
    server = new FakeInventory();
    server.read = false;
    show();
    expect(await screen.findByText(/^Load an inventory file/)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /To decide/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load a file' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Load an inventory file' }));
    web.post.mockResolvedValue({ data: { ok: true, dryRun: true, total: 4, inserted: 4, updated: 0, unchanged: 0, errors: [], warnings: [], ignoredColumns: [] } });
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Report the servers missing from this file' }));
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'inventory.csv')] } });
    fireEvent.click(dialog.getByRole('button', { name: 'Preflight check' }));
    await waitFor(() => expect(web.post).toHaveBeenCalledWith('/inventory/file/import', expect.any(FormData), { params: expect.objectContaining({ dryRun: true, complete: true }) }));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Load' })).toBeEnabled());
    expect(dialog.getByText('Preflight OK: 4 rows. You can now load.')).toBeInTheDocument();
    // Another choice asks for another check.
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Report the servers missing from this file' }));
    expect(dialog.getByRole('button', { name: 'Load' })).toBeDisabled();
  });

  it('names the columns it leaves out, and says the rows loaded', async () => {
    show();
    await rowOf('Grafana');
    fireEvent.click(screen.getByRole('button', { name: 'Load a file' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Load an inventory file' }));
    web.post.mockImplementation((_url: string, _form: FormData, { params }: any) => Promise.resolve({ data: { ok: true, dryRun: params.dryRun, total: 1300, inserted: 1200, updated: 0, unchanged: 100, errors: [], warnings: [], ignoredColumns: ['Commentaire'] } }));
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'inventory.csv')] } });
    fireEvent.click(dialog.getByRole('button', { name: 'Preflight check' }));
    expect(await dialog.findByText('Ignored columns: Commentaire.')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Load' }));
    expect(await dialog.findByText('1,300 rows loaded. 100 installations already known.')).toBeInTheDocument();
    expect(dialog.queryByText(/created/)).not.toBeInTheDocument();
  });

  it('does not say that Kad settled what the new file did', async () => {
    server.kad = { state: 'running', remaining: 3 };
    show();
    await rowOf('Oddity');
    fireEvent.click(screen.getByRole('button', { name: 'Load a file' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Load an inventory file' }));
    web.post.mockImplementation(async (_url: string, _form: FormData, { params }: any) => {
      if (!params.dryRun) Object.assign(server.software[2], { state: 'ready', reason: 'rule' });
      return { data: { ok: true, dryRun: params.dryRun, total: 1, inserted: 1, updated: 0, unchanged: 0, errors: [], warnings: [], ignoredColumns: [] } };
    });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'inventory.csv')] } });
    fireEvent.click(dialog.getByRole('button', { name: 'Preflight check' }));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Load' })).toBeEnabled());
    fireEvent.click(dialog.getByRole('button', { name: 'Load' }));
    await waitFor(() => expect(document.querySelector('tr[data-row="software:s3"]')).toBeNull());
    expect(document.querySelector('tr[data-row="software:s1"]')).not.toBeNull();
  });

  it('refuses a file over 20 MB before sending it, and says the same when a server on the way does', async () => {
    show();
    await rowOf('Grafana');
    fireEvent.click(screen.getByRole('button', { name: 'Load a file' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Load an inventory file' }));
    const pick = (size: number) => {
      const file = new File(['x'], 'inventory.csv');
      Object.defineProperty(file, 'size', { value: size });
      fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
    };
    const said = 'This file is larger than 20 MB. Split it into several files, and leave "Report the servers missing from this file" unchecked.';
    web.post.mockClear();
    pick(20 * 1024 * 1024 + 1);
    expect(dialog.getByText(said)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Preflight check' })).toBeDisabled();
    expect(web.post).not.toHaveBeenCalled();
    pick(20 * 1024 * 1024);
    expect(dialog.queryByText(said)).not.toBeInTheDocument();
    web.post.mockRejectedValue({ response: { status: 413, data: '<html><body>413 Request Entity Too Large</body></html>' }, message: 'Request failed with status code 413' });
    fireEvent.click(dialog.getByRole('button', { name: 'Preflight check' }));
    expect(await dialog.findByText(said)).toBeInTheDocument();
  });

  it('says in the reports what each one changed, the links updated too', async () => {
    const none = { servers_created: 0, servers_linked: 0, technologies: 0, versions: 0, links_created: 0, links_updated: 0, operating_systems: 0, applications: 0, waiting: 0, differences: 0, refused: 0 };
    const read = { servers: 29, software: 40, installations: 300, added: 0, updated: 0, missing: 0, servers_added: 0, servers_missing: 0 };
    const head = { at: '2026-12-26T10:42:00Z', by: null, source: 'file', filename: 'v2.csv' };
    server.reports = [
      { ...head, id: 'r1', kind: 'apply', counts: { ...none, links_updated: 3 } }, { ...head, id: 'r2', kind: 'apply', counts: none },
      { ...head, id: 'r3', kind: 'read', counts: { ...read, updated: 2 } }, { ...head, id: 'r4', kind: 'read', counts: read },
    ];
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'History' }));
    for (const text of ['3 links updated', 'no change', '29 servers, 2 changed versions', '29 servers, no change']) expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('says a version that is no version, before Apply', async () => {
    server = new FakeInventory([aSoftware('s9', 'Redis', { state: 'ready', target: { kind: 'catalog', key: 'redis', name: 'Redis', editor: null }, versions: [{ version: 'latest', servers: 2, unreadable: true }] })], []);
    show();
    fireEvent.click(await tab(/Ready/));
    expect(within(await rowOf('Redis')).getByText('latest: not a version number, ignored')).toBeInTheDocument();
  });

  it('says the exact number Apply fills on a link of a person, for a software and for an operating system', async () => {
    const target = { kind: 'technology' as const, id: 't1', reference: 'TEC-1', name: 'Grafana', editor: null };
    server = new FakeInventory([
      aSoftware('s1', 'Grafana', { state: 'ready', target, fills: { items: [{ number: '13.2.9', servers: 1 }], total: 1 } }),
      aSoftware('s2', 'MariaDB', { state: 'ready', target, fills: { items: [{ number: '10.11.13', servers: 3 }, { number: '10.11.9', servers: 1 }], total: 4 } }),
    ], [aServer('h9', 'SRV-DB-01', {
      state: 'applied', reason: 'name', asset: { id: 'a9', reference: 'AST-9', name: 'SRV-DB-01' }, pending: 0,
      updates: { operating_system: { from: 'Ubuntu 22.04 LTS', to: 'Ubuntu 22.04 LTS (22.04.5)', number: '22.04.5' } },
    }), aServer('h10', 'SRV-NEW-02', {
      state: 'ready', reason: 'name', asset: { id: 'a10', reference: 'AST-10', name: 'SRV-NEW-02' }, proposal: { action: 'link' },
      updates: { operating_system: { from: 'Debian 12', to: 'Debian 12 (12.0)', number: '12.0' } },
    })]);
    show('/it/inventory?list=ready');
    expect(await rowOf('Grafana')).toHaveTextContent('Exact number to fill: 13.2.9');
    expect(await rowOf('MariaDB')).toHaveTextContent('Exact number to fill: 10.11.13, 10.11.9 · 2 other versions');
    expect(await rowOf('SRV-DB-01')).toHaveTextContent('Ubuntu 22.04 LTS, exact number to fill: 22.04.5');
    expect(await rowOf('SRV-NEW-02')).toHaveTextContent('Debian 12, exact number to fill: 12.0');
  });

  it('says a failed reading and tries again', async () => {
    const answers = server.handle.bind(server);
    let down = true;
    server.handle = (method, path, ...sentWith) => (down && path === '/inventory/summary' ? { status: 500, data: {} } : answers(method, path, ...sentWith));
    show();
    expect(await screen.findByText('The inventory could not be loaded.')).toBeInTheDocument();
    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await rowOf('Grafana');
  });

  it('opens a software on its servers and the decisions taken', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Details of Grafana' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Grafana' }));
    expect(await dialog.findByText('SRV-01')).toBeInTheDocument();
    expect(dialog.getByText('To decide → Ready, Grafana')).toBeInTheDocument();
  });
});
