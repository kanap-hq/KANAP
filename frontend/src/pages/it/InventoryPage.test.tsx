import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { NotifyProvider } from '../../components/notify/NotifyProvider';
import { createAppTheme } from '../../config/ThemeContext';
import { aDifference, aServer, aSoftware, FakeInventory, PROPOSED } from '../../test/fakeInventoryServer';
import InventoryPage from './InventoryPage';

const net = vi.hoisted(() => ({ server: null as null | { handle: (...args: any[]) => { status: number; data: any } } }));
const access = vi.hoisted(() => ({ infrastructure: 'admin' as 'admin' | 'reader', applications: true, settings: true, cveNames: true, aiSettings: true }));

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
      put: (url: string, body?: any) => call('PUT', url, undefined, body),
    },
  };
});
/** The searches of the picker and the file import. */
const web = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('../../api', () => ({ default: web, api: web }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => (resource === 'applications' ? access.applications : resource === 'settings' ? access.settings : resource !== 'infrastructure' || level !== 'admin' || access.infrastructure === 'admin') }),
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { cveNames: access.cveNames, vulnerabilityFeed: true, importXlsx: true, aiSettings: true } } }) }));
vi.mock('../../ai/useAiCapabilities', () => ({ useAiCapabilities: () => ({ data: { surfaces: { settings: { available: access.aiSettings } } } }) }));
const enums = vi.hoisted(() => ({
  settings: null, byField: { serverKind: [{ code: 'virtual', label: 'Virtual machine' }] }, labelFor: (_field: string, code: string) => (code === 'virtual' ? 'Virtual machine' : code), entityName: () => '',
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => enums, useItOpsEnumOptions: () => enums }));
const places = vi.hoisted(() => ({ list: [{ id: 'loc-1' }, { id: 'loc-2' }] as Array<{ id: string }> }));
vi.mock('../../hooks/useLocationOptions', () => ({ useLocationOptions: () => ({ data: places.list }) }));
vi.mock('../../components/fields/LocationSelect', () => ({
  default: ({ value, label, placeholder, helperText, pending, onChange, onNew }: { value: string | null; label: string; placeholder?: string; helperText?: string; pending?: { name: string }; onChange: (id: string) => void; onNew?: (site: { name: string; hosting_type: string }) => void }) => (
    <>
      <button type="button" aria-label={label} onClick={() => onChange('loc-2')}>{value ?? pending?.name ?? placeholder}</button>
      <button type="button" aria-label={`New for ${label}`} onClick={() => onNew?.({ name: 'Lyon site', hosting_type: 'on_prem' })} />
      {helperText}
    </>
  ),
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

const questions = () => Array.from(document.querySelectorAll('[data-question]')).map((node) => within(node as HTMLElement).getByRole('button', { name: /^Details of / }).textContent);
const question = async (name: string) => within((await screen.findByRole('group', { name: new RegExp(`^${name}: `) })));
const change = async (name: string) => (await screen.findByRole('button', { name: `Details of ${name}` })).closest('[data-change]') as HTMLElement;
const group = (name: string | RegExp) => within(screen.getByRole('group', { name }));
const heading = (name: string | RegExp) => screen.findByRole('heading', { name });
const answer = async (name: string, label: string) => fireEvent.click((await question(name)).getByRole('button', { name: `${label}: ${name}` }));
const writeButton = (count: number) => screen.findByRole('button', { name: `Update Kadratis (${count})` });
const sent = (route: string) => server.calls.filter((call) => call.route === route).map((call) => call.sent);
const drop = (file: File) => fireEvent.change(screen.getByLabelText('Choose a file', { selector: 'input' }), { target: { files: [file] } });
const REPORT = { ok: true, dryRun: false, total: 4, inserted: 4, updated: 0, unchanged: 0, errors: [], warnings: [], ignoredColumns: [] };

const GRAFANA = () => aSoftware('s1', 'Grafana', { known_cves: 9, servers: 4 });
const NGINX = () => aSoftware('s2', 'Nginx', { known_cves: 5 });
const ODDITY = () => aSoftware('s3', 'Oddity', { candidates: [], reason: 'unknown', known_cves: null });
const CANDIDATE = { choice: 'asset:a1', id: 'a1', reference: 'AST-7', name: 'LYO-01', operating_system: 'Debian 12', retired: false, same_serial: null, same_fqdn: null, same_name: true, taken: false };
const LYO = () => aServer('h2', 'SRV-LYO-01', { reason: 'short_name', candidates: [CANDIDATE] });
const NEW = (id = 'h1', name = 'SRV-PAR-01', asset = PROPOSED) => aServer(id, name, { state: 'ready', proposal: { action: 'create', asset } });
const REDIS = (more: Parameters<typeof aSoftware>[2] = {}) => aSoftware('r1', 'redis-server', { state: 'ready', reason: 'rule', target: { kind: 'technology', id: 't9', reference: 'TEC-26', name: 'Redis', editor: null }, versions: [{ version: '7.2.4', servers: 1 }], ...more });

const LAST_SOURCE = 'kanap-record-tab:acme:anon:inventory-import';

describe('Inventory import', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    Object.assign(access, { infrastructure: 'admin', applications: true, settings: true, cveNames: true, aiSettings: true });
    places.list = [{ id: 'loc-1' }, { id: 'loc-2' }];
    web.get.mockReset().mockResolvedValue({ data: { items: [] } });
    web.post.mockReset();
    web.patch.mockReset().mockImplementation(async (_url: string, body: { utilities_inventoried: boolean }) => { server.utilities = body.utilities_inventoried; return { data: body }; });
    server = new FakeInventory([GRAFANA(), NGINX(), ODDITY(), REDIS()], [LYO(), NEW()]);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('refuses someone who only reads the infrastructure, without a request', () => {
    access.infrastructure = 'reader';
    show();
    expect(server.calls).toEqual([]);
    expect(screen.getByText(/You need the “Admin” right on “Infrastructure”/)).toBeInTheDocument();
  });

  it('shows on one page what it asks and what will change, with one button', async () => {
    show();
    await heading('Your input (4)');
    expect(questions()).toEqual(['SRV-LYO-01', 'Grafana', 'Nginx', 'Oddity']);
    await heading('What will change (2)');
    expect(screen.getByRole('group', { name: 'New servers (1)' })).toBeInTheDocument();
    expect(group('Technologies (1)').getByText('Redis')).toBeInTheDocument();
    expect(await change('redis-server')).toHaveTextContent('redis-server7.2.4→RedisTEC-26SRV-01Change');
    expect(await writeButton(2)).toBeEnabled();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByText(/^inventory\.csv, read on .* · 2 servers, 4 programs$/)).toBeInTheDocument();
    expect(sent('GET /inventory/software')[0]).toMatchObject({ source: 'file', state: 'to_decide', sort: 'vulnerabilities', page: 1, limit: 50 });
  });

  it('sorts by servers when the list of CVE.org is off', async () => {
    access.cveNames = false;
    show();
    await question('Grafana');
    expect(sent('GET /inventory/software')[0]).toMatchObject({ sort: 'servers' });
  });

  describe('the questions', () => {
    it('asks in plain words, with the reason, the version and the servers', async () => {
      server.software[2].publisher = 'Oddity Maintainers <pkg@lists.example.org>';
      show();
      const grafana = await question('Grafana');
      expect([grafana.getByText('Is this Grafana?'), grafana.getByText('A close name.'), grafana.getByText('on 4 servers')]).toHaveLength(3);
      expect(grafana.getAllByRole('button').filter((node) => node.hasAttribute('data-answer')).map((node) => node.textContent)).toEqual(['Yes, Grafana', 'Something else', 'Ignore']);
      expect((await question('Nginx')).getByText('on SRV-01')).toBeInTheDocument();
      const oddity = await question('Oddity');
      expect(oddity.getByText('A utility?')).toBeInTheDocument();
      expect(oddity.getAllByRole('button').slice(1).map((node) => node.textContent)).toEqual(['Yes, a utility', 'Something else', 'Ignore']);
      expect(oddity.getByText('No known product has this name. Publisher: Oddity Maintainers')).toBeInTheDocument();
      const lyo = await question('SRV-LYO-01');
      expect(lyo.getByText('Is this your server LYO-01 (AST-7)?')).toBeInTheDocument();
      expect(lyo.getByText(/12 programs wait for this answer\./)).toBeInTheDocument();
      fireEvent.click(lyo.getByRole('button', { name: '12 programs wait for this answer.' }));
      const detail = within(await screen.findByRole('dialog'));
      expect(await detail.findByRole('heading', { name: /programs? read$/ })).toBeInTheDocument();
      expect(detail.getByRole('cell', { name: server.software[0].name })).toBeInTheDocument();
      fireEvent.click(detail.getAllByRole('button', { name: 'Close' })[0]);
    });

    it('offers no new application to a person who cannot create one', async () => {
      access.applications = false;
      show();
      await answer('Oddity', 'Something else');
      expect((await screen.findAllByRole('option')).map((node) => node.firstChild?.textContent)).toEqual(['New technology', 'New utility']);
    });

    it('moves an accepted row to what will change, and Undo brings the question back', async () => {
      show();
      await answer('Grafana', 'Yes, Grafana');
      expect(await screen.findByText('Grafana: accepted')).toBeInTheDocument();
      await heading('What will change (3)');
      expect(questions()).not.toContain('Grafana');
      expect(within(await change('Grafana')).getByRole('combobox', { name: 'Type of Grafana' })).toHaveTextContent('New technology');
      expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['s1'], decision: { action: 'accept' }, choices: { s1: 'cve:s1' } }]);
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      await question('Grafana');
      expect(sent('POST /inventory/software/undo')).toEqual([{ ids: ['s1'] }]);
      await writeButton(2);
    });

    it('takes an answer back from its own row', async () => {
      show();
      await answer('Oddity', 'Something else');
      fireEvent.click(await screen.findByRole('option', { name: /^New application/ }));
      expect(within(await change('Oddity')).getByRole('combobox')).toHaveTextContent('New application');
      expect(sent('POST /inventory/software/decide')[0]).toMatchObject({ decision: { action: 'link', target: { kind: 'new_application', name: 'Oddity', editor: 'Example Corp' } } });
      fireEvent.click(within(await change('Oddity')).getByRole('button', { name: 'Undo: Oddity' }));
      await question('Oddity');
    });

    it('gives the keyboard the next question after an answer', async () => {
      show();
      await question('Grafana');
      const button = (await question('Grafana')).getByRole('button', { name: 'Yes, Grafana: Grafana' });
      button.focus();
      fireEvent.click(button);
      await waitFor(() => expect(document.activeElement).toHaveAccessibleName('Yes, Nginx: Nginx'));
    });

    it('chooses something else from the search, or ignores the row', async () => {
      web.get.mockResolvedValue({ data: { items: [] } });
      show();
      await answer('Nginx', 'Something else');
      const picker = within(await screen.findByRole('dialog', { name: 'What is Nginx?' }));
      fireEvent.click(picker.getAllByRole('option', { name: /New technology/ }).slice(-1)[0]);
      expect(await screen.findByText('Nginx: new technology')).toBeInTheDocument();
      await answer('Grafana', 'Ignore');
      expect(await screen.findByText('Grafana: ignored')).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: 'See what is left aside (1)' })).toBeInTheDocument();
    });

    it('creates a server with what is proposed, or asks when the workspace has no location', async () => {
      show();
      await answer('SRV-LYO-01', 'New server');
      await waitFor(() => expect(sent('POST /inventory/servers/decide')).toEqual([{ ids: ['h2'], decision: { action: 'create' } }]));
      await screen.findByRole('group', { name: 'New servers (2)' });
      cleanup();
      places.list = [];
      server = new FakeInventory([], [LYO()]);
      show();
      await answer('SRV-LYO-01', 'New server');
      expect(await screen.findByRole('dialog', { name: 'New server: SRV-LYO-01' })).toBeInTheDocument();
      expect(sent('POST /inventory/servers/decide')).toEqual([]);
    });

    it('puts a question back when the server refuses the answer, and says why', async () => {
      show();
      await question('SRV-LYO-01');
      server.once.set('POST /inventory/servers/decide', { status: 409, data: { statusCode: 409, code: 'record_taken', message: 'Taken' } });
      await answer('SRV-LYO-01', 'Yes, AST-7');
      expect(await screen.findByText('1 left unchanged: another machine of the source has the record.')).toBeInTheDocument();
      await question('SRV-LYO-01');
    });

    it('does not offer a record another machine of the source already has', async () => {
      server = new FakeInventory([], [aServer('h1', 'SRV-LYO-01', { reason: 'record_taken', candidates: [{ ...CANDIDATE, taken: true }] })]);
      show();
      const row = await question('SRV-LYO-01');
      expect(row.queryByRole('button', { name: /^Yes, AST-7/ })).toBeNull();
      expect(row.getByRole('button', { name: /^New server/ })).toBeInTheDocument();
    });

    it('says the links left on the records in a sentence of its own', async () => {
      server.leftLinks = 2;
      show();
      await answer('Grafana', 'Ignore');
      expect(await screen.findByText('Grafana: ignored. 2 links already written stay on the record.')).toBeInTheDocument();
    });

    it('says an application the person cannot see', async () => {
      server = new FakeInventory([
        aSoftware('s1', 'Payroll', { candidates: [], candidates_withheld: 1 }),
        aSoftware('s2', 'Ledger', { state: 'ready', reason: 'person', decided_by: 'person', target: { kind: 'application', withheld: true } }),
      ]);
      show();
      expect((await question('Payroll')).getByText(/1 application you cannot see\./)).toBeInTheDocument();
      expect(await change('Ledger')).toHaveTextContent('An application you cannot see');
    });

    it('says why a record refused, and that two records are possible for one server', async () => {
      const candidate = (id: string) => ({ ...CANDIDATE, choice: id, id, reference: null, name: id });
      server = new FakeInventory([aSoftware('s1', 'Grafana', { reason: 'refused', for_person: true, decision_note: 'This version is retired.' })], [aServer('h2', 'SRV-02', { reason: 'record_differs', candidates: [candidate('A'), candidate('B')] })]);
      show();
      expect((await question('Grafana')).getByText('Its record refused it. This version is retired.')).toBeInTheDocument();
      expect((await question('SRV-02')).getByText(/The serial number is one record's, the name another's\./)).toBeInTheDocument();
    });

    it('searches in both lists on the server, the button keeping the whole', async () => {
      server = new FakeInventory(Array.from({ length: 120 }, (_, index) => aSoftware(`s${index}`, `Tool ${String(index).padStart(4, '0')}`)).concat(REDIS()));
      show();
      await question('Tool 0000');
      expect(questions()).toHaveLength(50);
      expect(screen.getByText('50 of 120 shown')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Show the next ones' }));
      await waitFor(() => expect(questions()).toHaveLength(100));
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'tool 0119' } });
      await waitFor(() => expect(questions()).toEqual(['Tool 0119']));
      await heading('Your input (1)');
      expect(screen.queryByRole('heading', { name: /What will change/ })).not.toBeInTheDocument();
      expect(await writeButton(1)).toBeEnabled();
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'nothing like it' } });
      expect(await screen.findByText('Nothing matches this search.')).toBeInTheDocument();
    });
  });

  describe('the new servers', () => {
    const list = (name: string) => screen.getByRole('combobox', { name });
    const pick = async (name: string, option: string) => { fireEvent.mouseDown(list(name)); fireEvent.click(await screen.findByRole('option', { name: option })); };
    beforeEach(() => { server = new FakeInventory([], [NEW(), NEW('h3', 'SRV-PAR-02', { ...PROPOSED, environment: 'test' })]); });

    it('shows what is proposed, and keeps a value as it is chosen', async () => {
      show();
      await change('SRV-PAR-01');
      expect(list('Environment: SRV-PAR-01')).toHaveTextContent('Prod');
      expect(list('Environment: For all of them')).toHaveTextContent('Several values');
      expect(list('Type: For all of them')).toHaveTextContent('Virtual machine');
      await pick('Environment: SRV-PAR-01', 'Test');
      expect(list('Environment: SRV-PAR-01')).toHaveTextContent('Test');
      await waitFor(() => expect(sent('POST /inventory/servers/decide')).toEqual([{ ids: ['h1'], decision: { action: 'create', asset: { ...PROPOSED, environment: 'test' } } }]));
      // Seen in place: no notice.
      expect(screen.queryByText(/SRV-PAR-01: /)).not.toBeInTheDocument();
      await waitFor(() => expect(list('Environment: For all of them')).toHaveTextContent('Test'));
      await writeButton(2);
    });

    it('sets one value for all of them, and leaves the others', async () => {
      show();
      await change('SRV-PAR-01');
      fireEvent.click(screen.getByRole('button', { name: 'Location: For all of them' }));
      await waitFor(() => expect(sent('POST /inventory/servers/decide').map(({ ids, decision }: any) => [ids, decision.asset])).toEqual([
        [['h1'], { ...PROPOSED, location_id: 'loc-2' }], [['h3'], { ...PROPOSED, environment: 'test', location_id: 'loc-2' }],
      ]));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Location: SRV-PAR-02' })).toHaveTextContent('loc-2'));
    });

    it('keeps two quick choices on one server', async () => {
      show();
      await change('SRV-PAR-01');
      await pick('Environment: SRV-PAR-01', 'Test');
      fireEvent.click(screen.getByRole('button', { name: 'Location: SRV-PAR-01' }));
      await waitFor(() => expect(sent('POST /inventory/servers/decide')).toHaveLength(2));
      expect(sent('POST /inventory/servers/decide')[1]).toMatchObject({ decision: { asset: { ...PROPOSED, environment: 'test', location_id: 'loc-2' } } });
    });

    it('writes a value for all of them before the button does, however fast it is pressed', async () => {
      show();
      await change('SRV-PAR-01');
      fireEvent.click(screen.getByRole('button', { name: 'Location: For all of them' }));
      fireEvent.click(screen.getByRole('button', { name: /^Update Kadratis/ }));
      await waitFor(() => expect(sent('POST /inventory/apply')).toHaveLength(1));
      const order = server.calls.map(({ route }) => route).filter((route) => /decide|apply/.test(route));
      expect(order).toEqual(['POST /inventory/servers/decide', 'POST /inventory/servers/decide', 'POST /inventory/apply']);
    });

    it('keeps a value for all of them and a value of one of them given right after', async () => {
      show();
      await change('SRV-PAR-01');
      fireEvent.click(screen.getByRole('button', { name: 'Location: For all of them' }));
      await pick('Environment: SRV-PAR-01', 'Test');
      await waitFor(() => expect(sent('POST /inventory/servers/decide')).toHaveLength(3));
      expect(sent('POST /inventory/servers/decide')[2]).toMatchObject({ ids: ['h1'], decision: { asset: { ...PROPOSED, environment: 'test', location_id: 'loc-2' } } });
    });

    it('sets a value for those the search shows, and no other', async () => {
      server = new FakeInventory([], [...Array.from({ length: 30 }, (_, index) => NEW(`h${index + 1}`, `SRV-PAR-${index}`)), NEW('l1', 'LYO-01'), NEW('l2', 'LYO-02')]);
      show();
      await change('SRV-PAR-1');
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'LYO' } });
      await change('LYO-01');
      await waitFor(() => expect(screen.queryByText('SRV-PAR-1')).not.toBeInTheDocument());
      fireEvent.click(screen.getByRole('button', { name: 'Location: For all of them' }));
      await waitFor(() => expect(sent('POST /inventory/servers/decide').flatMap(({ ids }: any) => ids)).toEqual(['l1', 'l2']));
    });

    it('ignores one with its software, or gives it a record that exists', async () => {
      web.get.mockResolvedValue({ data: { items: [] } });
      show();
      fireEvent.click(within(await change('SRV-PAR-01')).getByRole('button', { name: 'Ignore: SRV-PAR-01' }));
      expect(await screen.findByText('SRV-PAR-01: ignored, with its software')).toBeInTheDocument();
      await writeButton(1);
      fireEvent.click(within(await change('SRV-PAR-02')).getByRole('button', { name: 'Change: SRV-PAR-02' }));
      expect(await screen.findByRole('dialog', { name: 'Which server is SRV-PAR-02?' })).toBeInTheDocument();
    });
  });

  describe('the places', () => {
    const AT = (id: string, name: string, place: string, source = 'glpi') => aServer(id, name, { source, place, reason: 'site_unknown' });
    const inGlpi = (...rows: ReturnType<typeof AT>[]) => {
      server = new FakeInventory([], rows);
      server.glpi = { connected: true, enabled: true, auto_sync: false, read_once: true, last: { status: 'success', trigger: 'manual', started_at: '2026-12-29T08:00:00Z', finished_at: '2026-12-29T08:01:00Z', applied: null, notices: [], error_code: null } };
      show('/it/inventory?source=glpi');
    };
    const LYON = 'Lyon';
    const asked = () => Array.from(document.querySelectorAll('[data-question]')).map((node) => node.getAttribute('data-question'));

    it('asks once for a place, whatever its servers, and takes the answer back', async () => {
      inGlpi(...[1, 2, 3, 4].map((n) => AT(`h${n}`, `SRV-${n}`, LYON)), AT('h9', 'SRV-9', 'Brest'));
      await heading('Your input (2)');
      expect(asked()).toEqual(['places:Brest', 'places:Lyon']);
      const lyon = await question(LYON);
      expect(lyon.getByText('4 servers')).toBeInTheDocument();
      expect(lyon.getByText('SRV-1, SRV-2, SRV-3 · 1 other')).toBeInTheDocument();
      expect(lyon.getByRole('button', { name: 'Confirm: Lyon' })).toBeDisabled();
      fireEvent.click(lyon.getByRole('button', { name: 'Location: Lyon' }));
      await answer(LYON, 'Confirm');
      expect(await screen.findByText('Lyon: location chosen')).toBeInTheDocument();
      expect(sent('PUT /inventory/glpi/places')).toEqual([{ place: LYON, site: { location_id: 'loc-2' } }]);
      await heading('Your input (1)');
      expect(screen.getByRole('button', { name: 'Location: SRV-4' })).toHaveTextContent('loc-2');
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      await heading('Your input (2)');
      expect(sent('PUT /inventory/glpi/places')[1]).toEqual({ place: LYON, site: null });
    });

    it('answers for the places beside it when asked to, with a location to create', async () => {
      inGlpi(AT('h1', 'SRV-1', 'Nice > Room 1'), AT('h2', 'SRV-2', 'Nice > Room 2'));
      const room = await question('Nice > Room 1');
      fireEvent.click(room.getByRole('checkbox', { name: 'Also for the other place in Nice' }));
      fireEvent.click(room.getByRole('button', { name: 'New for Location: Nice > Room 1' }));
      expect(room.getByRole('button', { name: 'Location: Nice > Room 1' })).toHaveTextContent('Lyon site');
      await answer('Nice > Room 1', 'Confirm');
      await screen.findByRole('button', { name: 'Location: SRV-2' });
      expect(sent('PUT /inventory/glpi/places')).toEqual([{ place: 'Nice', site: { new_location: { name: 'Lyon site', hosting_type: 'on_prem' } } }]);
      expect(asked()).toEqual([]);
    });

    it('ignores every server of a place', async () => {
      inGlpi(...[1, 2, 3, 4].map((n) => AT(`h${n}`, `SRV-${n}`, LYON)));
      await answer(LYON, 'Ignore');
      expect(await screen.findByText('Lyon: its servers are ignored')).toBeInTheDocument();
      expect(sent('POST /inventory/servers/decide')).toEqual([{ ids: ['h1', 'h2', 'h3', 'h4'], decision: { action: 'set_aside' } }]);
    });

    it('answers at once for the servers between the same two sites', async () => {
      server = new FakeInventory([], [aServer('h1', 'SRV-1', { state: 'applied' })]);
      const moved = (n: number, read = 'Lyon') => aDifference(`location:h${n}`, { kind: 'location_differs', technology: null, server: { id: `h${n}`, name: `SRV-${n}`, asset: null }, recorded: { version: 'Nice', installed_version: null, source: null }, read: { version: read } });
      server.differences = [moved(1), moved(2), moved(3), moved(4, 'Metz')];
      show();
      expect((await question('SRV-4')).queryByRole('checkbox')).not.toBeInTheDocument();
      fireEvent.click((await question('SRV-2')).getByRole('checkbox', { name: 'Also for the other servers in this case' }));
      await answer('SRV-2', 'Take Lyon');
      expect(await screen.findByText('3 records will follow the inventory')).toBeInTheDocument();
      expect(sent('POST /inventory/differences/answer')).toMatchObject([{ keys: ['location:h1', 'location:h2', 'location:h3'], answer: 'take' }]);
      await heading('Your input (1)');
    });

    it('keeps the answer of a file on its servers', async () => {
      server = new FakeInventory([], [AT('h1', 'SRV-1', LYON, 'file'), AT('h2', 'SRV-2', LYON, 'file'), AT('h3', 'SRV-3', 'Lyon > Room 1', 'file')]);
      show();
      const lyon = await question(LYON);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      fireEvent.click(lyon.getByRole('button', { name: 'Location: Lyon' }));
      await answer(LYON, 'Confirm');
      await waitFor(() => expect(sent('POST /inventory/servers/decide')).toEqual([{ ids: ['h1', 'h2'], decision: { action: 'create', site: { location_id: 'loc-2' } } }]));
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(sent('POST /inventory/servers/undo')).toEqual([{ ids: ['h1', 'h2'] }]));
    });

    it('says that GLPI gives no place: once when none has one, else on the row', async () => {
      inGlpi(...['1', '2'].map((n) => aServer(`h${n}`, `SRV-${n}`, { source: 'glpi', state: 'ready', place: null, proposal: { action: 'create', asset: PROPOSED } })));
      await change('SRV-1');
      expect(screen.getAllByText('No location in GLPI')).toHaveLength(1);
      cleanup();
      inGlpi(aServer('h1', 'SRV-1', { source: 'glpi', state: 'ready', place: LYON, proposal: { action: 'create', asset: PROPOSED } }), aServer('h2', 'SRV-2', { source: 'glpi', state: 'ready', place: null, proposal: { action: 'create', asset: PROPOSED } }));
      expect(await change('SRV-2')).toHaveTextContent('No location in GLPI');
      expect(await change('SRV-1')).not.toHaveTextContent('No location in GLPI');
    });
  });

  describe('the types', () => {
    const CATALOG = (id: string, name: string, more: Parameters<typeof aSoftware>[2] = {}) => aSoftware(id, name, { state: 'ready', reason: 'rule', target: { kind: 'catalog', key: name.toLowerCase(), name, editor: 'Example Corp', as: 'technology' }, ...more });
    const CHROME = () => aSoftware('u1', 'Google Chrome', { state: 'ready', reason: 'cve_name', target: { kind: 'cve_name', vendor: 'google', product: 'chrome', name: 'Google Chrome', editor: 'Google', as: 'utility' } });
    const PRTG = () => aSoftware('a1', 'PRTG Network Monitor', { state: 'ready', reason: 'application_name', target: { kind: 'application', id: 'app1', reference: 'APP-26', name: 'PRTG' } });
    beforeEach(() => { server = new FakeInventory([CHROME(), PRTG(), CATALOG('t1', 'MariaDB')], []); });
    const choose = async (name: string, option: string) => {
      fireEvent.mouseDown(await screen.findByRole('combobox', { name: `Type of ${name}` }));
      fireEvent.click(await screen.findByRole('option', { name: option }));
    };

    it('groups what changes by type, and says a record that exists by its reference alone', async () => {
      show();
      await heading('What will change (3)');
      expect(screen.getAllByRole('group').map((node) => node.getAttribute('aria-label'))).toEqual(['Applications (1)', 'Technologies (1)', 'Utilities (1)']);
      expect(group('Applications (1)').getByText('APP-26')).toBeInTheDocument();
      expect(group('Applications (1)').queryByRole('combobox')).not.toBeInTheDocument();
      expect(group('Utilities (1)').getByRole('combobox')).toHaveTextContent('New utility');
    });

    it('changes the type of a new line, which Undo puts back', async () => {
      show();
      await choose('Google Chrome', 'New application');
      await waitFor(() => expect(sent('POST /inventory/software/decide')).toEqual([{
        ids: ['u1'], decision: { action: 'link', target: { kind: 'new_application', name: 'Google Chrome', editor: 'Google', product: { kind: 'cve_name', vendor: 'google', product: 'chrome' } } },
      }]));
      expect(await screen.findByRole('group', { name: 'Applications (2)' })).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: /^Utilities/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(await screen.findByRole('group', { name: 'Utilities (1)' })).toBeInTheDocument();
      await choose('MariaDB', 'New utility');
      await waitFor(() => expect(sent('POST /inventory/software/decide')[1]).toEqual({ ids: ['t1'], decision: { action: 'link', target: { kind: 'catalog', key: 'mariadb', as: 'utility' } } }));
    });

    it('offers no application to a person who cannot create one, and shows why Kad chose a type', async () => {
      access.applications = false;
      Object.assign(server.software[0], { decided_by: 'kad', decision_note: 'A browser, installed for administration.' });
      show();
      expect(await change('Google Chrome')).toHaveTextContent('Kad A browser, installed for administration.');
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Type of Google Chrome' }));
      expect((await screen.findAllByRole('option')).map((node) => node.textContent)).toEqual(['New technology', 'New utility']);
    });

    it('stops recording utilities from their group, with Undo, and records them again from what is left aside', async () => {
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Stop recording utilities' }));
      expect(await screen.findByText('Utilities will no longer be recorded. You can change this in the settings.')).toBeInTheDocument();
      expect(web.patch).toHaveBeenCalledWith('/it-ops/settings/vulnerabilities', { utilities_inventoried: false });
      await heading('What will change (2)');
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      await heading('What will change (3)');
      expect(web.patch).toHaveBeenLastCalledWith('/it-ops/settings/vulnerabilities', { utilities_inventoried: true });

      fireEvent.click(await screen.findByRole('button', { name: 'Stop recording utilities' }));
      fireEvent.click(await screen.findByRole('button', { name: 'See what is left aside (1)' }));
      fireEvent.click(await screen.findByRole('button', { name: /^Utilities, which you do not record/ }));
      // One of them alone, then all.
      expect(await screen.findByRole('button', { name: 'Take back: Google Chrome' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Record utilities again' }));
      await heading('What will change (3)');
    });

    it('takes back one utility among those left aside', async () => {
      server.utilities = false;
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'See what is left aside (1)' }));
      fireEvent.click(await screen.findByRole('button', { name: /^Utilities, which you do not record/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Take back: Google Chrome' }));
      await waitFor(() => expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['u1'], decision: { action: 'link', target: { kind: 'cve_name', vendor: 'google', product: 'chrome', as: 'utility' } } }]));
    });

    it('leaves the setting to the people who may change it', async () => {
      access.settings = false;
      show();
      await screen.findByRole('group', { name: 'Utilities (1)' });
      expect(screen.queryByRole('button', { name: 'Stop recording utilities' })).not.toBeInTheDocument();
    });

    it('confirms the utility Kad suggests, or records one he did not see', async () => {
      server = new FakeInventory([ODDITY(), aSoftware('s9', 'Npcap OEM', { candidates: [], reason: 'unknown', known_cves: null, suggested: 'utility', decision_note: 'A packet capture library.' })], []);
      show();
      expect((await question('Npcap OEM')).getByText('A packet capture library. Publisher: Example Corp')).toBeInTheDocument();
      await answer('Npcap OEM', 'Yes, a utility');
      await answer('Oddity', 'Yes, a utility');
      await waitFor(() => expect(sent('POST /inventory/software/decide')).toEqual([
        { ids: ['s9'], decision: { action: 'accept' }, choices: { s9: 'utility' } },
        { ids: ['s3'], decision: { action: 'link', target: { kind: 'new', name: 'Oddity', editor: 'Example Corp', as: 'utility' } } },
      ]));
      expect(await screen.findByRole('group', { name: 'Utilities (2)' })).toBeInTheDocument();
    });

    it('gives one line to a record that an entry of the catalog completes', async () => {
      web.get.mockImplementation(async (url: string) => ({ data: { items: ({
        '/utilities': [{ id: 'u70', reference: 'UTI-70', name: 'WinRAR', editor: 'Win-Rar' }, { id: 'u71', reference: 'UTI-71', name: 'WinRAR themes', editor: null }],
        '/technologies/catalog': [{ key: 'winrar', kind: 'utility', name: 'WinRAR', editor: 'RARLAB', completes: 'UTI-70', completes_id: 'u70' }],
        '/technologies/cve-names': [{ vendor: 'win-rar', product: 'winrar', name: 'WinRAR', editor: 'Win-Rar', technology: { id: 'u70', reference: 'UTI-70', name: 'WinRAR' } }],
      } as Record<string, unknown[]>)[url] ?? [] } }));
      server = new FakeInventory([ODDITY()], []);
      show();
      await answer('Oddity', 'Something else');
      fireEvent.change(await screen.findByRole('combobox', { name: 'Technology, utility or application' }), { target: { value: 'winrar' } });
      const line = await screen.findByRole('option', { name: /Completes UTI-70/ });
      expect(line).toHaveTextContent('WinRARCompletes UTI-70 · Publisher: RARLAB');
      expect(screen.getAllByText(/UTI-70/)).toHaveLength(1);
      expect(screen.getByRole('option', { name: /WinRAR themes/ })).toHaveTextContent('UTI-71');
      fireEvent.click(line);
      await waitFor(() => expect(sent('POST /inventory/software/decide')).toEqual([{ ids: ['s3'], decision: { action: 'link', target: { kind: 'catalog', key: 'winrar', as: 'utility' } } }]));
    });

    it('says the workstations left aside beside the reading, and takes them back', async () => {
      server.servers = [aServer('w1', 'DESK-01', { state: 'set_aside', reason: 'workstation', os: { name: 'Windows 11', version: null, build: null } })].map((row) => ({ ...row, ruled: { ...row } }));
      show();
      expect(await screen.findByText(/1 Windows 11 workstation left aside/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Take back: Workstations' }));
      await screen.findByRole('group', { name: 'New servers (1)' });
      expect(sent('POST /inventory/servers/decide')).toEqual([{ ids: ['w1'], decision: { action: 'create' } }]);
      expect(screen.getByText('1 workstation taken back')).toBeInTheDocument();
    });

    it('says the technology an operating system adds, before and after', async () => {
      server = new FakeInventory([], [NEW()]);
      server.systems = ['Debian'];
      show();
      await heading('What will change (2)');
      expect(screen.getByRole('group', { name: 'New servers (1)' })).toBeInTheDocument();
      expect(group('Technologies (1)').getByText('Debian').closest('[data-change]')).toHaveTextContent('DebianOperating system→New technology1 server');
      fireEvent.click(await writeButton(2));
      expect(await screen.findByText('Kadratis is up to date: 1 server created, 1 operating system technology created.')).toBeInTheDocument();
    });

    it('says it no more once its server is left aside', async () => {
      server = new FakeInventory([], [NEW()]);
      server.systems = ['Debian'];
      show();
      await screen.findByRole('group', { name: 'Technologies (1)' });
      fireEvent.click(screen.getByRole('button', { name: 'Ignore: SRV-PAR-01' }));
      await waitFor(() => expect(screen.queryByRole('group', { name: /^Technologies/ })).not.toBeInTheDocument());
    });

    it('counts on the button all that will be written, whatever is searched', async () => {
      server = new FakeInventory([], Array.from({ length: 11 }, (_, index) => NEW(`h${index}`, `CEN-${index + 10}`)));
      server.systems = ['CentOS Stream'];
      show();
      await writeButton(12);
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'cen-13' } });
      await heading('What will change (1)');
      expect(await writeButton(12)).toBeEnabled();
    });

    it('counts the technologies of the operating systems apart from the software linked', async () => {
      server = new FakeInventory([aSoftware('n1', 'Collector', { state: 'ready', reason: 'person', target: { kind: 'new', name: 'Collector', editor: null } })], [NEW()]);
      server.systems = ['Debian', 'Rocky Linux'];
      show();
      await screen.findByRole('group', { name: 'Technologies (3)' });
      fireEvent.click(await writeButton(4));
      expect(await screen.findByText('Kadratis is up to date: 1 server created, 2 operating system technologies created, 1 program linked (1 new technology).')).toBeInTheDocument();
    });

    it('says what was made of each type, and leads to the utilities', async () => {
      show();
      fireEvent.click(await writeButton(3));
      expect(await screen.findByText('Kadratis is up to date: 3 programs linked (1 new technology, 1 new utility).')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'See the utilities' })).toHaveAttribute('href', '/it/utilities');
    });
  });

  describe('the differences', () => {
    beforeEach(() => { server = new FakeInventory(); server.servers = new FakeInventory([], [aServer('h1', 'SRV-01', { state: 'applied' })]).servers; });

    it('asks which version is right; taking it goes with what will change, and can be undone there', async () => {
      server.differences = [aDifference('k1')];
      show();
      const php = await screen.findByRole('group', { name: 'PHP: Which version is the right one?' });
      expect(within(php).getByText('Your record: 8.3.1, entered by hand. Inventory: 8.3.6.')).toBeInTheDocument();
      fireEvent.click(within(php).getByRole('button', { name: 'Take 8.3.6: PHP' }));
      await heading('What will change (1)');
      expect(group('Records updated (1)').getByText('8.3.1 → 8.3.6')).toBeInTheDocument();
      expect(sent('POST /inventory/differences/answer')).toEqual([{ keys: ['k1'], answer: 'take', values: { k1: 'v1' } }]);
      expect(server.reports).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Undo: PHP' }));
      await screen.findByRole('group', { name: 'PHP: Which version is the right one?' });
      expect(sent('POST /inventory/differences/answer')[1]).toEqual({ keys: ['k1'], answer: null, values: { k1: 'v1' } });
    });

    it('keeps the record, among what is left aside, until it is taken back', async () => {
      server.differences = [aDifference('k1')];
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Keep 8.3.1: PHP' }));
      expect(await screen.findByText('Kadratis is up to date with this file.')).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: 'See what is left aside (1)' }));
      fireEvent.click(await screen.findByRole('button', { name: /Records kept as they are/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Take back: PHP' }));
      await screen.findByRole('group', { name: 'PHP: Which version is the right one?' });
    });

    it('has one question for the rows of one answer', async () => {
      server.differences = [aDifference('k1'), aDifference('k1', { technology: { id: 't1', reference: 'TEC-1', name: 'PHP' }, read: { version: '8.4.1' }, server: { id: 'h9', name: 'SRV-01', asset: null } })];
      show();
      await heading('Your input (1)');
      expect(await screen.findByText('Your record: 8.3.1, entered by hand. Inventory: 8.3.6, 8.4.1.')).toBeInTheDocument();
    });

    it('shows every version read of one technology on one server', async () => {
      server.differences = [aDifference('k1', { read: { version: '8.4.1' } }), aDifference('k1', { read: { version: '8.4.2' } })];
      show();
      expect(await screen.findByText('Your record: 8.3.1, entered by hand. Inventory: 8.4.1, 8.4.2.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Show/ })).not.toBeInTheDocument();
    });

    it('leaves the question, and does not write, when the inventory was read again meanwhile', async () => {
      server.differences = [aDifference('k1'), aDifference('k2', { technology: { id: 't2', reference: 'TEC-2', name: 'Redis' }, answer: 'take' })];
      show();
      await writeButton(1);
      const take = await screen.findByRole('button', { name: 'Take 8.3.6: PHP' });
      server.differences[0] = aDifference('k1', { read: { version: '8.3.9' }, value: 'v2' });
      fireEvent.click(take);
      fireEvent.click(screen.getByRole('button', { name: /^Update Kadratis/ }));
      expect(await screen.findByText('1 left unchanged: the proposal has changed since, look at it again.')).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: 'Take 8.3.9: PHP' })).toBeInTheDocument();
      expect(sent('POST /inventory/apply')).toEqual([]);
    });

    it('does not offer to retire what GLPI still reads', async () => {
      server.differences = [aDifference('s', { kind: 'server_missing', technology: null, recorded: null, read: null, in_glpi: true, can_take: false })];
      show();
      expect(await screen.findByText('GLPI still lists it.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Retire/ })).not.toBeInTheDocument();
    });

    it('leads to the record for what is settled there, and asks before removing or retiring', async () => {
      server.differences = [
        aDifference('n', { kind: 'numbers_differ', can_take: false, technology: { id: 't3', reference: 'TEC-3', name: 'MariaDB' }, read: { version: '10.11.13, 10.11.14' } }),
        aDifference('m', { kind: 'software_missing', since: '2026-12-20T10:00:00Z', technology: { id: 't4', reference: 'TEC-4', name: 'MySQL' }, read: null }),
        aDifference('s', { kind: 'server_missing', technology: null, recorded: null, read: null }),
        aDifference('d', { kind: 'no_deployment', technology: null, application: { kind: 'application', withheld: true }, can_take: false, recorded: null, read: null }),
      ];
      show();
      await heading('Your input (4)');
      const answers = (name: RegExp) => within(screen.getByRole('group', { name })).getAllByText(/./, { selector: 'button, a' }).map((node) => node.textContent);
      expect(answers(/^MariaDB/)).toEqual(['Open the record', 'Keep']);
      expect(screen.getByRole('link', { name: 'Open the record: MariaDB' })).toHaveAttribute('href', '/it/assets/AST-1');
      expect(answers(/^MySQL/)).toEqual(['Remove', 'Keep']);
      expect(screen.getByText(/^Not read since 20 Dec 26\.$/)).toBeInTheDocument();
      expect(answers(/^SRV-01/)).toEqual(['Retire the record', 'Keep']);
      expect(answers(/^An application you cannot see/)).toEqual(['Open the record', 'Ignore']);
    });
  });

  describe('the deployment of an application', () => {
    const PROD = { id: 'i1', environment: 'prod', name: null, companies: null, shared: false, alone: true };
    const COMPANIES = [{ id: 'c1', name: 'Armor SA' }, { id: 'c2', name: 'Bretagne SAS' }];
    const asks = (key: string, more: Parameters<typeof aDifference>[1] = {}) => aDifference(key, {
      kind: 'no_deployment', technology: null, application: { kind: 'application', id: 'p1', reference: 'APP-26', name: 'SonarQube', editor: null } as any, recorded: null, read: null,
      deployments: { environment: 'qa', in_service: [PROD], new_in: ['test', 'dev'], companies: COMPANIES, chosen: { id: 'i1' } }, ...more,
    });
    const ASK = 'SonarQube: Which deployment is this server in?';
    const menu = () => screen.findByRole('combobox', { name: 'Deployment: SonarQube' });
    const choose = async (option: string) => { fireEvent.mouseDown(await menu()); fireEvent.click(await screen.findByRole('option', { name: option })); };
    beforeEach(() => { server = new FakeInventory(); server.servers = new FakeInventory([], [aServer('h1', 'SRV-01', { state: 'applied' })]).servers; });

    it('asks in which deployment the server is, says it with what will change, and asks again with the same choice', async () => {
      server.differences = [asks('k1')];
      show();
      await screen.findByRole('group', { name: ASK });
      expect(await menu()).toHaveTextContent('Prod');
      fireEvent.mouseDown(await menu());
      expect((await screen.findAllByRole('option')).map((node) => node.textContent)).toEqual(['Prod', 'New deployment: Test', 'New deployment: Dev', 'Other deployment…']);
      fireEvent.click(screen.getByRole('option', { name: 'New deployment: Test' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm: SonarQube' }));
      await heading('What will change (1)');
      expect(sent('POST /inventory/differences/answer')).toEqual([{ keys: ['k1'], answer: 'take', values: { k1: 'v1' }, deployments: { k1: { environment: 'test' } } }]);
      expect(group('Records updated (1)').getByText('New deployment: Test')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Undo: SonarQube' }));
      await screen.findByRole('group', { name: ASK });
      expect(await menu()).toHaveTextContent('New deployment: Test');
    });

    it('answers at once for the servers in the same case: the same application, the same environment', async () => {
      const on = (key: string, more: Partial<ReturnType<typeof aDifference>> = {}) => asks(key, { server: { id: key, name: `SRV-${key}`, asset: null }, ...more });
      server.differences = [on('k1'), on('k2'), on('k3', { deployments: { ...asks('k3').deployments!, environment: 'dev' } }), on('k4', { application: { kind: 'application', id: 'p2', reference: 'APP-27', name: 'Grafana', editor: null } as any })];
      show();
      const asked = await screen.findAllByRole('group', { name: ASK });
      expect(asked.map((node) => within(node).queryByRole('checkbox', { name: /^Also for the other servers in this case/ }) !== null)).toEqual([true, true, false]);
      fireEvent.click(within(asked[0]).getByRole('checkbox', { name: /^Also for the other servers in this case/ }));
      fireEvent.click(within(asked[0]).getByRole('button', { name: 'Confirm: SonarQube' }));
      expect(await screen.findByText('SonarQube: Deployment: Prod')).toBeInTheDocument();
      expect(sent('POST /inventory/differences/answer')).toEqual([{ keys: ['k1', 'k2'], answer: 'take', values: { k1: 'v1', k2: 'v1' }, deployments: { k1: { id: 'i1' }, k2: { id: 'i1' } } }]);
      await waitFor(() => expect(screen.getAllByRole('group', { name: ASK })).toHaveLength(1));
    });

    it('proposes the only deployment, and names it by its environment', async () => {
      server.differences = [asks('k1')];
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Confirm: SonarQube' }));
      expect(await screen.findByText('Deployment: Prod')).toBeInTheDocument();
      expect(sent('POST /inventory/differences/answer')[0]).toMatchObject({ deployments: { k1: { id: 'i1' } } });
    });

    it('waits for a choice when several deployments are alike, told apart by their name', async () => {
      server.differences = [asks('k1', { kind: 'several_deployments', deployments: { environment: 'prod', in_service: [{ ...PROD, alone: false, companies: [{ id: 'c1', name: 'Example SA' }] }, { ...PROD, id: 'i2', alone: false, name: 'Europe' }], new_in: ['test'], companies: COMPANIES, chosen: null } })];
      show();
      expect(await menu()).toHaveTextContent('Choose a deployment');
      expect(screen.getByRole('button', { name: 'Confirm: SonarQube' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Ignore: SonarQube' })).toBeEnabled();
      await choose('Prod · Europe');
      fireEvent.click(screen.getByRole('button', { name: 'Confirm: SonarQube' }));
      expect(await screen.findByText('Deployment: Prod · Europe')).toBeInTheDocument();
      expect(sent('POST /inventory/differences/answer')[0]).toMatchObject({ deployments: { k1: { id: 'i2' } } });
    });

    describe('without a question', () => {
      const APP = { kind: 'application', id: 'p1', reference: 'APP-26', name: 'SonarQube', editor: null } as any;
      const goes = (key: string, name: string) => asks(key, {
        kind: 'deployment_proposed', server: { id: key, name, asset: null }, deployments: { environment: 'prod', in_service: [{ ...PROD, companies: [], shared: true }], new_in: ['test'], companies: COMPANIES, chosen: { id: 'i1' } },
      });
      const dialog = () => screen.findByRole('dialog', { name: 'Other deployment of SonarQube' });
      const line = async () => within(await change('sonarqube'));
      const pick = async (field: RegExp | string, options: string[]) => {
        fireEvent.mouseDown(within(await dialog()).getByRole('combobox', { name: field }));
        for (const option of options) fireEvent.click(await screen.findByRole('option', { name: option }));
        if (options.length > 1 || field === 'Companies' || field === 'Servers') fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      };
      beforeEach(() => {
        server.software = new FakeInventory([aSoftware('s1', 'sonarqube', { state: 'ready', target: APP, decided_by: 'person' })]).software;
        server.differences = [goes('k1', 'SRV-01'), goes('k2', 'SRV-02')];
      });

      it('says where the servers go, and moves them all at once, with a way back', async () => {
        show();
        const place = await (await line()).findByRole('combobox', { name: 'Deployment: SonarQube' });
        expect(place).toHaveTextContent('Deployment: Prod');
        expect((await line()).queryByText('SRV-01, SRV-02')).not.toBeInTheDocument();
        expect(screen.queryByRole('group', { name: ASK })).not.toBeInTheDocument();
        fireEvent.mouseDown(place);
        fireEvent.click(await screen.findByRole('option', { name: 'New deployment: Test' }));
        expect(await screen.findByText('SonarQube: New deployment: Test')).toBeInTheDocument();
        expect(sent('POST /inventory/differences/answer')).toEqual([{ keys: ['k1', 'k2'], answer: 'take', values: { k1: 'v1', k2: 'v1' }, deployments: { k1: { environment: 'test' }, k2: { environment: 'test' } } }]);
        await waitFor(async () => expect(await menu()).toHaveTextContent('New deployment: Test'));
        await writeButton(1);
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
        await waitFor(async () => expect(await menu()).toHaveTextContent('Deployment: Prod'));
        expect(sent('POST /inventory/differences/answer')[1]).toMatchObject({ keys: ['k1', 'k2'], answer: null });
      });

      it('gives one of them a second deployment in the same environment, for one company', async () => {
        show();
        await (await line()).findByRole('combobox', { name: 'Deployment: SonarQube' });
        await choose('Other deployment…');
        const save = () => screen.getByRole('button', { name: 'Confirm' });
        expect(within(await dialog()).getByText(/already has a Prod deployment/)).toBeInTheDocument();
        expect(save()).toBeDisabled();
        await pick('Servers', ['SRV-01']);
        await pick('Companies', ['Bretagne SAS']);
        fireEvent.change(within(await dialog()).getByRole('textbox', { name: 'Name' }), { target: { value: ' Bretagne ' } });
        expect(within(await dialog()).queryByText(/already has a Prod deployment/)).not.toBeInTheDocument();
        fireEvent.click(save());
        expect(await screen.findByRole('combobox', { name: 'Deployment: SonarQube (SRV-02)' })).toHaveTextContent('New deployment: Prod · Bretagne · Bretagne SAS');
        expect(screen.getByRole('combobox', { name: 'Deployment: SonarQube (SRV-01)' })).toHaveTextContent('Deployment: Prod');
        expect(sent('POST /inventory/differences/answer')).toEqual([{ keys: ['k2'], answer: 'take', values: { k2: 'v1' }, deployments: { k2: { environment: 'prod', name: 'Bretagne', company_ids: ['c2'] } } }]);
      });

      it('names the servers it speaks of when the software is on others too', async () => {
        server.software = new FakeInventory([aSoftware('s1', 'sonarqube', { state: 'ready', target: APP, decided_by: 'person', servers: 3 })]).software;
        show();
        expect(await (await line()).findByRole('combobox', { name: 'Deployment: SonarQube (SRV-01, SRV-02)' })).toHaveTextContent('Deployment: Prod');
        expect((await line()).getByText('SRV-01, SRV-02')).toBeInTheDocument();
      });

      it('keeps the deployment said when the answer is refused', async () => {
        show();
        await (await line()).findByRole('combobox', { name: 'Deployment: SonarQube' });
        server.once.set('POST /inventory/differences/answer', { status: 200, data: { updated: 0, skipped: [{ id: 'k1', reason: 'deployment_environment_taken' }, { id: 'k2', reason: 'deployment_environment_taken' }] } });
        await choose('New deployment: Test');
        expect(await screen.findByText('2 left unchanged: the application already has this deployment, in service or retired.')).toBeInTheDocument();
        await waitFor(async () => expect(await menu()).toHaveTextContent('Deployment: Prod'));
      });
    });

    it('answers a question with another deployment, and asks again with it', async () => {
      server.differences = [asks('k1')];
      show();
      await choose('Other deployment…');
      const window = within(await screen.findByRole('dialog', { name: 'Other deployment of SonarQube' }));
      expect(window.queryByRole('combobox', { name: 'Servers' })).not.toBeInTheDocument();
      expect(window.getByRole('combobox', { name: 'Environment' })).toHaveTextContent('QA');
      fireEvent.click(window.getByRole('button', { name: 'Confirm' }));
      await heading('What will change (1)');
      expect(sent('POST /inventory/differences/answer')[0]).toMatchObject({ deployments: { k1: { environment: 'qa', name: null, company_ids: [] } } });
      expect(group('Records updated (1)').getByText('New deployment: QA · all companies')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Undo: SonarQube' }));
      await screen.findByRole('group', { name: ASK });
      expect(await menu()).toHaveTextContent('New deployment: QA · all companies');
    });

    it('says the environments a new application gets', async () => {
      const target = { kind: 'new_application', name: 'Cheese Control', editor: null } as any;
      server.software = new FakeInventory([aSoftware('s1', 'cheese-control', { state: 'ready', target, decided_by: 'person' })]).software;
      server.deployments = [{ application: target, environment: 'test' }, { application: target, environment: 'prod' }, { application: { kind: 'application', withheld: true }, environment: 'dev' }];
      show();
      expect(await within(await change('cheese-control')).findByText('Deployments: Prod, Test')).toBeInTheDocument();
    });

    it('says the records it completes, and counts them on the button', async () => {
      server.identified = [{ id: 't1', as: 'utility', reference: 'UTI-3', name: 'My Notepad', product: 'Notepad++', editor: 'Notepad++ Team' }, { id: 't2', as: 'technology', reference: 'TEC-4', name: 'Redis', product: 'Redis', editor: null }];
      show();
      await writeButton(2);
      await screen.findByText('To complete: publisher Notepad++ Team, identifiers of Notepad++');
      expect(group('Records updated (2)').getByText('To complete: identifiers of Redis')).toBeInTheDocument();
      fireEvent.click(await writeButton(2));
      expect(await screen.findByText('Kadratis is up to date: 2 records corrected.')).toBeInTheDocument();
      expect(screen.queryByText('My Notepad')).not.toBeInTheDocument();
    });
  });

  describe('the agent', () => {
    const SUGGESTED = () => aSoftware('k1', 'Zabbix agent', { suggested: 'cve:k1', decision_note: 'It reports to Zabbix.' });
    const ASIDE = () => aSoftware('k2', 'libfoo', { suggested: 'set_aside', candidates: [], decision_note: 'A library.' });

    it('marks his answer with his reason, which waits for a person', async () => {
      server = new FakeInventory([SUGGESTED(), ASIDE()]);
      show();
      const row = await question('Zabbix agent');
      expect([row.getByText('Kad'), row.getByText('It reports to Zabbix.')]).toHaveLength(2);
      const aside = await question('libfoo');
      expect(aside.getByText('Ignore it?')).toBeInTheDocument();
      await answer('libfoo', 'Yes, ignore');
      expect(await screen.findByText('libfoo: ignored')).toBeInTheDocument();
    });

    it('accepts all he suggests, and nothing else', async () => {
      server = new FakeInventory([SUGGESTED(), ASIDE(), GRAFANA()]);
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Accept the 2 suggestions of Kad' }));
      expect(await screen.findByText('2 accepted')).toBeInTheDocument();
      expect(sent('POST /inventory/software/decide')[0]).toMatchObject({ decision: { action: 'accept' }, choices: { k1: 'cve:k1', k2: 'set_aside' } });
      await waitFor(() => expect(questions()).toEqual(['Grafana']));
      expect(screen.queryByRole('button', { name: /^Accept the/ })).not.toBeInTheDocument();
    });

    it('leaves a row whose suggestion changed meanwhile', async () => {
      server = new FakeInventory([SUGGESTED()]);
      show();
      await question('Zabbix agent');
      server.software[0].suggested = 'set_aside';
      await answer('Zabbix agent', 'Yes, Zabbix agent');
      expect(await screen.findByText('1 left unchanged: the proposal has changed since, look at it again.')).toBeInTheDocument();
    });

    it('marks what he settled, which a person can correct', async () => {
      server = new FakeInventory([REDIS({ decided_by: 'kad', reason: 'kad', decision_note: 'The server of Redis.' })]);
      show();
      const row = within(await change('redis-server'));
      expect(row.getByText('Kad')).toBeInTheDocument();
      fireEvent.click(row.getByRole('button', { name: 'Change: redis-server' }));
      const picker = within(await screen.findByRole('dialog', { name: 'What is redis-server?' }));
      fireEvent.click(picker.getByRole('option', { name: /^Ignore/ }));
      expect(await screen.findByText('redis-server: ignored')).toBeInTheDocument();
    });

    it('works in place of the questions, which can be seen without waiting, and says what he did', async () => {
      server.kad = { state: 'running', remaining: 3 };
      show();
      expect(await screen.findByText('Kad is checking… 3 left')).toBeInTheDocument();
      await heading('What will change (2)');
      expect(questions()).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'See the questions without waiting' }));
      await question('Grafana');
      Object.assign(server.software[0], { state: 'ready', reason: 'kad', decided_by: 'kad', target: { kind: 'catalog', key: 'grafana', name: 'Grafana Labs', editor: null } });
      server.kad = { state: 'idle', remaining: 0, last: { id: 'p1', settled: 1, suggested: 0 } as any };
      await act(async () => { await client.invalidateQueries({ queryKey: ['inventory', 'summary'] }); });
      expect(await screen.findByText('Kad has finished · 1 row settled')).toBeInTheDocument();
      await heading('What will change (3)');
      await waitFor(() => expect(questions()).not.toContain('Grafana'));
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByText(/Kad has finished/)).not.toBeInTheDocument();
    });

    it('counts the suggestions of this source, whatever his pass covered', async () => {
      server.kad = { state: 'running', remaining: 1 };
      show();
      await screen.findByText('Kad is checking… 1 left');
      server.software.push({ ...SUGGESTED(), ruled: {} });
      server.kad = { state: 'idle', remaining: 0, last: { id: 'p1', settled: 2, suggested: 4 } as any };
      await act(async () => { await client.invalidateQueries({ queryKey: ['inventory', 'summary'] }); });
      expect(await screen.findByText('Kad has finished · 2 rows settled · 1 suggestion to confirm')).toBeInTheDocument();
    });

    it('keeps the questions in place while he settles the ones above', async () => {
      server.kad = { state: 'running', remaining: 3 };
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'See the questions without waiting' }));
      await question('Grafana');
      Object.assign(server.software[0], { state: 'ready', reason: 'kad', decided_by: 'kad', target: { kind: 'catalog', key: 'grafana', name: 'Grafana Labs', editor: null } });
      server.kad = { state: 'running', remaining: 2 };
      await act(async () => { await client.invalidateQueries({ queryKey: ['inventory', 'summary'] }); });
      await heading('What will change (3)');
      expect(questions()).toContain('Grafana');
    });

    it('says why he stopped, and offers to go on', async () => {
      server.kad = { state: 'idle', remaining: 3, problem: 'model' };
      show();
      expect(await screen.findByText(/^Kad stopped: the AI model does not answer/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Let Kad check' }));
      await waitFor(() => expect(sent('POST /inventory/kad/run')).toHaveLength(1));
      expect(await screen.findByText(/^Kad is checking/)).toBeInTheDocument();
    });

    it('says that the AI model is no longer set up, with nothing to start, and nothing once he is done', async () => {
      server.kad = { state: 'off', remaining: 0, problem: 'setup' };
      const first = show();
      expect(await screen.findByText(/no longer set up/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Let Kad check' })).not.toBeInTheDocument();
      first.unmount();
      server.kad = { state: 'idle', remaining: 0 };
      show();
      await question('Grafana');
      expect(screen.queryByRole('button', { name: 'Let Kad check' })).not.toBeInTheDocument();
    });
  });

  describe('the button', () => {
    it('writes at one click, and says what it did and what is left', async () => {
      show();
      fireEvent.click(await writeButton(2));
      expect(await screen.findByText('Kadratis is up to date: 1 server created, 1 program linked. 4 questions are waiting.')).toBeInTheDocument();
      expect(sent('POST /inventory/apply')).toEqual([{ digest: 'v1', source: 'file' }]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Update Kadratis/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'See the details' }));
      const report = within(await screen.findByRole('dialog', { name: 'Import report' }));
      expect(report.getByText('server created').closest('li')).toHaveTextContent(/^1/);
    });

    it('waits for the last answer, and writes the plan that holds it', async () => {
      show();
      await writeButton(2);
      await answer('Grafana', 'Yes, Grafana');
      fireEvent.click(screen.getByRole('button', { name: /^Update Kadratis/ }));
      expect(await screen.findByText(/^Kadratis is up to date: 1 server created, 2 programs linked \(1 new technology\)\./)).toBeInTheDocument();
      expect(sent('POST /inventory/apply')).toEqual([{ digest: 'v2', source: 'file' }]);
    });

    it('writes nothing when the inventory changed, and shows the lists again', async () => {
      show();
      await writeButton(2);
      await waitFor(() => expect(sent('POST /inventory/preview')).toHaveLength(1));
      // Another person decides meanwhile.
      server.handle('POST', '/inventory/software/decide', undefined, { ids: ['s1'], decision: { action: 'accept' } });
      fireEvent.click(await writeButton(2));
      expect(await screen.findByText('The inventory has changed in the meantime. Nothing was written: check the list and start again.')).toBeInTheDocument();
      expect(server.reports).toEqual([]);
      fireEvent.click(await writeButton(3));
      expect(await screen.findByText(/^Kadratis is up to date/)).toBeInTheDocument();
    });

    const applied = async (more: Record<string, unknown>) => {
      show();
      await writeButton(2);
      server.once.set('POST /inventory/apply', { status: 200, data: { id: 'r1', ...server.handle('POST', '/inventory/preview').data as object, ...more } });
      fireEvent.click(await writeButton(2));
      fireEvent.click(await screen.findByRole('button', { name: 'See the details' }));
      return within(await screen.findByRole('dialog', { name: 'Import report' }));
    };

    it('names what a record refused, with why', async () => {
      const report = await applied({ refused: { total: 4, items: [
        { kind: 'server', id: 'h1', name: 'SRV-01', code: 'asset_name_taken', message: 'An asset already has this name: AST-6' },
        { kind: 'software', id: 'r1', name: 'Apache', code: 'asset_location_required', message: 'RAW' },
        { kind: 'operating_system', id: 'h1', name: 'SRV-02', code: null, message: 'This version is retired.' },
      ] } });
      expect(screen.getByText(/4 rows could not be written\./)).toBeInTheDocument();
      const refused = within(report.getByRole('alert'));
      // A sentence that needs a value the report does not keep: the one of the server.
      expect(refused.getByText('SRV-01: An asset already has this name: AST-6')).toBeInTheDocument();
      expect(refused.getByText('Apache: Choose a location.')).toBeInTheDocument();
      expect(refused.getByText('SRV-02, operating system: This version is retired. The next update tries it again.')).toBeInTheDocument();
      expect(refused.getByText('and 1 more')).toBeInTheDocument();
    });

    it('says the servers asked again, the applications left out, the server two sources share and the records retired', async () => {
      const report = await applied({
        servers: { created: 0, linked: 1, asked: 2, items: [{ id: 'h1', name: 'SRV-01', action: 'link', asset: null, same_as: { id: 'h2', name: 'srv-01.lan' } }] },
        applications: { assigned: 0, withheld: 1, items: [] },
        retired: { servers: 1, items: [{ id: 'h7', name: 'SRV-OLD', asset: null }] },
      });
      expect(report.getByText('SRV-01 (same server as srv-01.lan, seen by another source)')).toBeInTheDocument();
      expect(report.getByText(/^servers to ask about again/).closest('li')).toHaveTextContent(/^2/);
      expect(report.getByText(/^server left out/).closest('li')).toHaveTextContent(/^1/);
      expect(report.getByText('record retired').closest('li')).toHaveTextContent('SRV-OLD');
    });

    it('says a failure, and writes nothing', async () => {
      show();
      await writeButton(2);
      server.once.set('POST /inventory/apply', { status: 500, data: {} });
      fireEvent.click(await writeButton(2));
      expect(await screen.findByText('Nothing was written. Try again.')).toBeInTheDocument();
      expect(await writeButton(2)).toBeEnabled();
    });
  });

  it('shows the servers it recognises and what the button completes on a record', async () => {
    const asset = { id: 'a9', reference: 'AST-9', name: 'SRV-DB-01' };
    server = new FakeInventory([
      REDIS({ target: { kind: 'technology', id: 't1', reference: 'TEC-1', name: 'Redis', editor: null }, fills: { items: [{ number: '10.11.13', servers: 3 }, { number: '10.11.9', servers: 1 }], total: 4 }, versions: [{ version: 'latest', servers: 2, unreadable: true }] }),
    ], [
      aServer('h7', 'SRV-DB-01', { state: 'ready', reason: 'serial', asset, proposal: { action: 'link' }, updates: { operating_system: { from: 'Debian 12', to: 'Debian 12 (12.0)', number: '12.0' } } }),
      aServer('h8', 'SRV-DB-02', { state: 'applied', reason: 'name', asset, updates: { operating_system: { from: 'Windows Server 2022 (10.0.20348.4405)', to: 'Windows Server 2022 (10.0.20348.5000)' } } }),
      aServer('h9', 'SRV-DB-03', { state: 'applied', reason: 'name', asset, updates: { fields: [{ field: 'serial_number', to: 'CZC55501XY' }, { field: 'address', to: '10.99.0.5' }] } }),
    ]);
    show();
    await heading('What will change (4)');
    expect(group('Servers already in Kadratis (1)').getByText('Same serial number.')).toBeInTheDocument();
    expect(await change('SRV-DB-01')).toHaveTextContent('Debian 12, exact number to fill: 12.0');
    expect(group('Records updated (2)').getByText('Windows Server 2022 (10.0.20348.4405) → Windows Server 2022 (10.0.20348.5000)')).toBeInTheDocument();
    expect(await change('SRV-DB-03')).toHaveTextContent('To complete: serial number CZC55501XY, IP address 10.99.0.5');
    expect(await change('redis-server')).toHaveTextContent('Exact number to fill: 10.11.13, 10.11.9 · 2 other versions');
    expect(await change('redis-server')).toHaveTextContent('latest: not a version number, ignored');
  });

  it('folds what is left aside by reason, and takes back what a rule left aside by asking what it is', async () => {
    web.get.mockResolvedValue({ data: { items: [] } });
    server = new FakeInventory([aSoftware('a1', 'libc6', { state: 'set_aside', reason: 'library', candidates: [] }), aSoftware('a2', 'Notes', { state: 'set_aside', reason: 'person', decided_by: 'person', decided_by_name: 'Ada Example' })]);
    server.software[1].ruled = { state: 'to_decide', reason: 'unknown', decided_by: 'rule' };
    show('/it/inventory?list=set_aside');
    fireEvent.click(await screen.findByRole('button', { name: /^Libraries and add-ons/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Take back: libc6' }));
    expect(await screen.findByRole('dialog', { name: 'What is libc6?' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^Ignored by a person/ }));
    expect(await change('Notes')).toHaveTextContent('Decided by Ada Example.');
    fireEvent.click(screen.getByRole('button', { name: 'Take back: Notes' }));
    await question('Notes');
  });

  describe('GLPI beside the files', () => {
    const last = { status: 'success' as const, trigger: 'manual' as const, started_at: '2026-12-26T10:42:00Z', finished_at: '2026-12-26T10:43:00Z', applied: null, notices: [], error_code: null };
    const connected = (more: Partial<FakeInventory['glpi']> = {}) => { server.glpi = { connected: true, enabled: true, auto_sync: false, read_once: true, last, ...more }; };
    const source = (name: string) => within(screen.getByRole('tablist', { name: 'Inventory source' })).getByRole('tab', { name });
    beforeEach(() => {
      server = new FakeInventory([GRAFANA(), aSoftware('g1', 'Redis', { sources: ['glpi'], state: 'ready', target: { kind: 'catalog', key: 'redis', name: 'Redis', editor: null } })], [LYO(), aServer('h9', 'SRV-GLPI', { source: 'glpi', netbox: 'unknown' })]);
      connected();
    });

    it('has a view of its own, and reads and writes it alone', async () => {
      show('/it/inventory?source=glpi');
      expect((await question('SRV-GLPI')).getByText(/Netbox does not know it\./)).toBeInTheDocument();
      expect(questions()).toEqual(['SRV-GLPI']);
      expect(source('GLPI')).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText(/^GLPI, read on .* · 1 server, 1 program$/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Another file' })).not.toBeInTheDocument();
      fireEvent.click(await writeButton(1));
      await waitFor(() => expect(sent('POST /inventory/apply')).toEqual([{ digest: 'v1', source: 'glpi' }]));
      expect(sent('POST /inventory/preview').every((body) => body.source === 'glpi')).toBe(true);
      expect(sent('GET /inventory/software').every((params) => params.source === 'glpi')).toBe(true);
    });

    it('opens on the source chosen last, whatever the workspace would open on', async () => {
      const first = show();
      await question('SRV-LYO-01');
      fireEvent.click(source('GLPI'));
      await question('SRV-GLPI');
      first.unmount();
      const second = show();
      await question('SRV-GLPI');
      expect(source('GLPI')).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(source('File'));
      await question('SRV-LYO-01');
      second.unmount();
      // An address that names a source wins, and is not a choice.
      const third = show('/it/inventory?source=glpi');
      await question('SRV-GLPI');
      third.unmount();
      show();
      await question('SRV-LYO-01');
    });

    it('leaves a remembered source that is no longer connected', async () => {
      localStorage.setItem(LAST_SOURCE, 'glpi');
      server = new FakeInventory([GRAFANA()], [LYO()]);
      const first = show();
      await question('SRV-LYO-01');
      first.unmount();
      localStorage.setItem(LAST_SOURCE, 'netbox');
      show();
      await question('SRV-LYO-01');
      expect(screen.queryByText(/not connected/)).not.toBeInTheDocument();
    });

    it('keeps the files on their view', async () => {
      show();
      await question('SRV-LYO-01');
      expect(source('File')).toHaveAttribute('aria-selected', 'true');
      expect(questions()).toEqual(['SRV-LYO-01', 'Grafana']);
      expect(screen.getByRole('button', { name: 'Another file' })).toBeInTheDocument();
      fireEvent.click(source('GLPI'));
      await question('SRV-GLPI');
      expect(screen.getByRole('link', { name: 'Mappings' })).toHaveAttribute('href', '/it/settings/glpi');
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
      await question('SRV-GLPI');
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

    it('leads to the setting when GLPI is not read, or says who can turn it on', async () => {
      server = new FakeInventory([GRAFANA()], [LYO()]);
      connected({ enabled: false });
      show('/it/inventory?source=glpi');
      expect(await screen.findByText(/^The inventory of GLPI is not read/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open the integration settings' })).toHaveAttribute('href', '/admin/integrations');
      cleanup();
      access.aiSettings = false;
      show('/it/inventory?source=glpi');
      expect(await screen.findByText(/An administrator of the AI settings can turn it on/)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Open the integration settings' })).not.toBeInTheDocument();
    });

    it('waits for a person after a new address, who confirms even with nothing to write', async () => {
      server = new FakeInventory([], [aServer('h9', 'SRV-GLPI', { source: 'glpi', state: 'applied' })]);
      connected({ last: { ...last, trigger: 'scheduled', applied: 0, notices: [{ code: 'apply_first' }] } });
      show('/it/inventory?source=glpi');
      expect(await screen.findByText(/^The address of GLPI has changed: nothing is written automatically/)).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: 'Confirm these servers' }));
      await waitFor(() => expect(sent('POST /inventory/apply')).toEqual([{ digest: 'v1', source: 'glpi' }]));
      expect(await screen.findByText('Kadratis is up to date: your records already said all of this.')).toBeInTheDocument();
    });

    it('shows no GLPI view when it is not connected', async () => {
      server = new FakeInventory([GRAFANA()], [LYO()]);
      show('/it/inventory?source=glpi');
      await question('Grafana');
      expect(screen.queryByRole('tab', { name: 'GLPI' })).not.toBeInTheDocument();
    });
  });

  describe('the file', () => {
    it('is read as soon as it is given, then shows what it holds', async () => {
      const full = server;
      server = new FakeInventory();
      server.read = false;
      show();
      expect(await screen.findByText('Drop the export of your inventory tool here')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Report the servers missing from this file' }));
      let answered = () => {};
      const waiting = new Promise<void>((resolve) => { answered = resolve; });
      web.post.mockImplementation(async () => { await waiting; Object.assign(server, { software: full.software, servers: full.servers, read: true }); return { data: { ...REPORT, ignoredColumns: ['Commentaire'] } }; });
      fireEvent.drop(screen.getByTestId('inventory-file-drop'), { dataTransfer: { files: [new File(['x'], 'inventory.csv')] } });
      expect(await screen.findByText('Reading inventory.csv…')).toBeInTheDocument();
      answered();
      await question('Grafana');
      expect(web.post).toHaveBeenCalledTimes(1);
      expect(web.post).toHaveBeenCalledWith('/inventory/file/import', expect.any(FormData), { params: expect.objectContaining({ dryRun: false, complete: true, language: 'en' }) });
      expect(screen.getByText('Ignored columns: Commentaire.')).toBeInTheDocument();
      expect(screen.queryByTestId('inventory-file-drop')).not.toBeInTheDocument();
    });

    it('says in place why a file is refused, and nothing is loaded', async () => {
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Another file' }));
      web.post.mockResolvedValue({ data: { ...REPORT, ok: false, inserted: 0, errors: Array.from({ length: 7 }, (_, index) => ({ row: index + 2, message: `Bad row ${index + 2}` })) } });
      drop(new File(['x'], 'bad.csv'));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('bad.csv');
      expect(alert).toHaveTextContent('Bad row 2');
      expect(alert).not.toHaveTextContent('Bad row 8');
      expect(screen.getByTestId('inventory-file-drop')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Update Kadratis/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }));
      await question('Grafana');
    });

    it('refuses a file over 20 MB before sending it, and says the same when a server on the way does', async () => {
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Another file' }));
      const sized = (size: number) => { const file = new File(['x'], 'inventory.csv'); Object.defineProperty(file, 'size', { value: size }); return file; };
      const said = 'This file is larger than 20 MB. Split it into several files, and leave "Report the servers missing from this file" unchecked.';
      drop(sized(20 * 1024 * 1024 + 1));
      expect(await screen.findByText(said)).toBeInTheDocument();
      expect(web.post).not.toHaveBeenCalled();
      web.post.mockRejectedValue({ response: { status: 413, data: '<html><body>413 Request Entity Too Large</body></html>' }, message: 'Request failed with status code 413' });
      drop(sized(20 * 1024 * 1024));
      await waitFor(() => expect(web.post).toHaveBeenCalled());
      expect(await screen.findByText(said)).toBeInTheDocument();
    });
  });

  it('says in the reports what each one changed, the links updated too', async () => {
    const none = { servers_created: 0, servers_linked: 0, technologies: 0, versions: 0, links_created: 0, links_updated: 0, operating_systems: 0, applications: 0, waiting: 0, differences: 0, refused: 0 };
    const read = { servers: 29, software: 40, installations: 300, added: 0, updated: 0, missing: 0, servers_added: 0, servers_missing: 0 };
    const head = { at: '2026-12-26T10:42:00Z', by: null, source: 'file', filename: 'v2.csv' };
    server.reports = [
      { ...head, id: 'r1', kind: 'apply', counts: { ...none, links_updated: 3 } }, { ...head, id: 'r2', kind: 'apply', counts: none }, { ...head, id: 'r5', kind: 'apply', counts: { ...none, servers_retired: 1 } },
      { ...head, id: 'r3', kind: 'read', counts: { ...read, updated: 2 } }, { ...head, id: 'r4', kind: 'read', counts: read },
    ];
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'History' }));
    for (const text of ['3 links updated', 'no change', '1 record retired', '29 servers, 2 changed versions', '29 servers, no change']) expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('says a failed reading and tries again, for the page and for one list', async () => {
    const answers = server.handle.bind(server);
    let down = '/inventory/summary';
    server.handle = (method, path, ...sentWith) => (path === down ? { status: 500, data: {} } : answers(method, path, ...sentWith));
    show();
    expect(await screen.findByText('The inventory could not be loaded.')).toBeInTheDocument();
    down = '/inventory/differences';
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(sent('GET /inventory/software').length).toBeGreaterThan(0));
    expect(await screen.findByText('The inventory could not be loaded.')).toBeInTheDocument();
    down = '';
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await question('Grafana');
  });

  it('opens a software on its servers and the decisions taken', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Details of Grafana' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Grafana' }));
    expect(await dialog.findByText('SRV-01')).toBeInTheDocument();
    expect(dialog.getByText('Question → Ready, Grafana')).toBeInTheDocument();
  });
});
