import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import type { NetboxPlanRow, NetboxPreviewResult, NetboxRecordRow, NetboxStatus, NetboxSyncInput } from '../../../api/endpoints/netbox';
import { KanapDialogProvider } from '../../../components/design';
import { NotifyProvider } from '../../../components/notify/NotifyProvider';
import { createAppTheme } from '../../../config/ThemeContext';
import InventoryPage from '../InventoryPage';

const net = vi.hoisted(() => ({ handle: (_method: string, _url: string, _sent: any): unknown => null }));
vi.mock('../../../api/client', () => {
  const call = async (method: string, url: string, sent?: any) => {
    const answer = await net.handle(method, url, sent);
    return answer === undefined ? undefined : JSON.parse(JSON.stringify(answer));
  };
  return {
    api: {
      get: (url: string, config?: any) => call('GET', url, config?.params),
      paginated: (url: string, params?: any) => call('GET', url, params),
      post: (url: string, body?: any) => call('POST', url, body),
    },
  };
});
vi.mock('../../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { cveNames: true, importXlsx: true } } }) }));
const enums = vi.hoisted(() => ({ settings: null, byField: {}, labelFor: (_field: string, code: string) => code, entityName: () => '' }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => enums, useItOpsEnumOptions: () => enums }));

const STATUS: NetboxStatus = {
  configured: true,
  enabled: true,
  auto_sync: false,
  sync: {
    status: 'success', trigger: 'manual', started_at: '2026-09-19T08:00:00.000Z', finished_at: '2026-09-19T08:00:12.000Z', duration_ms: 12000,
    counts: { create: 2, update: 3, unchanged: 10, ambiguous: 1, skipped: 4, missing: 1, error: 0 }, error: null,
  },
  records: { linked: 0, ambiguous: 0, missing: 0, ignored: 0, error: 0 },
};

const record = (id: string, name: string, more: Partial<NetboxRecordRow> = {}): NetboxRecordRow => ({
  id, external_type: 'device', external_id: id, external_name: name, external_url: `https://netbox.example/dcim/devices/${id}/`, state: 'ambiguous', asset: null,
  candidates: [], message: null, last_seen_at: '2026-09-19T08:00:00.000Z', last_synced_at: null, ...more,
});
const LINKED = () => record('70', 'par-nas-01', {
  state: 'linked', asset: { id: 'asset-2', name: 'PAR-NAS-01', asset_reference: 'AST-9', status: 'active', kind: 'network_switch', kind_label: 'Network switch' },
});
const MISSING = () => record('71', 'par-old-01', {
  state: 'missing', asset: { id: 'asset-8', name: 'PAR-OLD-01', asset_reference: 'AST-8', status: 'active', kind_label: 'Server' },
  message: { code: 'missing_from_netbox', params: {}, text: 'SERVER ENGLISH, SHOULD NOT BE SHOWN' },
});

const object = (id: string, name: string, more: Partial<NetboxPlanRow> = {}): NetboxPlanRow => ({
  external_type: 'device', external_id: id, external_name: name, external_url: `https://netbox.example/dcim/devices/${id}/`, action: 'create', asset: null,
  matched_by: null, candidates: [], diffs: [], skip_reason: null, warnings: [], ...more,
});
const PREVIEW: NetboxPreviewResult = {
  ok: true,
  message: null,
  // A current server always says what the batch holds; its absence means an old one.
  batch: { listed: 5, remaining: 0 },
  counts: { create: 1, update: 1, unchanged: 5, ambiguous: 2, skipped: 1, missing: 0, error: 0 },
  rows: [
    object('12', 'par-sw-02'),
    object('13', 'par-esx-02', {
      action: 'update', asset: { id: 'asset-3', name: 'PAR-ESX-02', asset_reference: 'AST-7' }, matched_by: 'serial',
      diffs: [{ field: 'serial_number', before: 'OLD1', after: 'NEW1' }],
      warnings: [{ code: 'os_not_in_catalog', params: { value: 'Photon OS' }, text: 'os fallback' }],
    }),
    object('14', 'par-pdu-01', { action: 'skipped', skip_reason: 'unmapped_role' }),
    // Two objects with exactly one suggestion each: one gesture settles both.
    object('15', 'par-esx-03', {
      action: 'ambiguous', candidates: [{ id: 'asset-5', name: 'PAR-ESX-03', asset_reference: 'AST-11' }],
      warnings: [{ code: 'ip_match_candidates', params: { value: '10.1.2.3' }, text: 'ip fallback' }],
    }),
    object('16', 'par-esx-04', { action: 'ambiguous', candidates: [{ id: 'asset-6', name: 'PAR-ESX-04', asset_reference: 'AST-12' }] }),
  ],
  rows_truncated: false,
  missing: [],
};

let status: NetboxStatus;
let records: NetboxRecordRow[];
/** What the server plans, from what it is asked. */
let plan: (input: NetboxSyncInput) => unknown;
let answers: Record<string, (sent: any) => unknown>;
let calls: Array<{ route: string; sent: any }>;
let sources: unknown[];

const refuse = (code: number, data: unknown) => { throw Object.assign(new Error('refused'), { response: { status: code, data } }); };
net.handle = (method, url, sent) => {
  const route = `${method} ${url}`;
  calls.push({ route, sent });
  if (answers[route]) return answers[route](sent);
  if (route === 'GET /netbox/status') {
    const count = (state: string) => records.filter((row) => row.state === state).length;
    return { ...status, records: { linked: count('linked'), ambiguous: count('ambiguous'), missing: count('missing'), ignored: count('ignored'), error: count('error') } };
  }
  if (route === 'GET /netbox/records') {
    const items = records.filter((row) => row.state === sent.state && (sent.kept === undefined || !!row.kept === sent.kept) && (!sent.q || row.external_name?.includes(sent.q)));
    return { items: items.slice((sent.page - 1) * sent.limit, sent.page * sent.limit), total: items.length, page: sent.page, limit: sent.limit };
  }
  if (route === 'POST /netbox/sync/preview') return plan(sent);
  if (route === 'POST /netbox/sync') { status = { ...status, sync: { ...status.sync, status: 'running' } }; return status; }
  if (route === 'GET /inventory/summary') return { sources, software: {}, servers: {}, ready_types: {}, utilities_inventoried: true, workstations: { total: 0, systems: [] }, decided_by_kad: { software: 0, servers: 0 }, set_aside_reasons: {} };
  if (route === 'GET /inventory/differences') return { items: [], total: 0 };
  if (route === 'POST /netbox/objects/ignore') {
    const row = record(`i${sent.external_id}`, `object ${sent.external_id}`, { external_id: sent.external_id, state: 'ignored' });
    records = [...records, row];
    return row;
  }
  const gesture = /^POST \/netbox\/records\/([^/]+)\/(resolve|unignore|keep|unkeep)$/.exec(route);
  if (gesture) {
    const row = records.find(({ id }) => id === gesture[1])!;
    if (gesture[2] === 'resolve') row.state = 'ignored';
    else if (gesture[2] === 'unignore') records = records.filter((other) => other !== row);
    else row.kept = gesture[2] === 'keep';
    return row;
  }
  throw new Error(`Unexpected ${route}`);
};

function Where() {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{`${pathname}${search}`}</div>;
}
let client: QueryClient;
function show(path = '/it/inventory?source=netbox', { keep = false } = {}) {
  if (!keep) client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}><NotifyProvider><InventoryPage /></NotifyProvider><Where /></MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const sent = (route: string) => calls.filter((call) => call.route === route).map((call) => call.sent);
const question = async (name: string) => within(await screen.findByRole('group', { name: new RegExp(`^${name}: `) }));
const change = async (name: string) => (await screen.findByRole('link', { name })).closest('[data-change]') as HTMLElement;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const writeButton = (count: number) => screen.findByRole('button', { name: `Update Kadratis (${count})` });
const previews = () => sent('POST /netbox/sync/preview');
const answered = (count: number) => waitFor(() => expect(previews()).toHaveLength(count), { timeout: 3000 });
const answer = async (name: string, label: string) => fireEvent.click((await question(name)).getByRole('button', { name: `${label}: ${name}` }));
/** Opens the review and waits for its first plan. */
async function open() {
  show();
  await question('par-esx-03');
}
const planned = (more: Partial<NetboxPreviewResult>) => { plan = () => ({ ...PREVIEW, ...more }); };
/** A server that plans what it is asked: the decided objects leave the questions. */
const planning = (input: NetboxSyncInput) => ({
  ...PREVIEW,
  rows: PREVIEW.rows.map((row) => {
    const decision = input.decisions?.find(({ external_id }) => external_id === row.external_id);
    return decision ? { ...row, action: decision.action, decision: decision.action } : row;
  }),
});

describe('Netbox in the inventory import', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    status = STATUS;
    records = [];
    plan = () => PREVIEW;
    answers = {};
    calls = [];
    sources = [{ source: 'file', filename: 'inventory.csv', last_read_at: '2026-12-26T08:00:00.000Z', servers: 1, installations: 1 }];
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  describe('the source', () => {
    it('is offered beside the files once Netbox is connected, and named in the address', async () => {
      show('/it/inventory');
      expect(await screen.findByText(/^inventory\.csv, read on/)).toBeInTheDocument();
      expect(previews()).toHaveLength(0);
      fireEvent.click(await screen.findByRole('tab', { name: 'Netbox' }));
      await question('par-esx-03');
      expect(screen.getByTestId('where')).toHaveTextContent('/it/inventory?source=netbox');
      fireEvent.click(screen.getByRole('tab', { name: 'File' }));
      expect(await screen.findByText(/^inventory\.csv, read on/)).toBeInTheDocument();
    });

    it('is the one the page opens on again once chosen, and the address then names it', async () => {
      const first = show('/it/inventory');
      fireEvent.click(await screen.findByRole('tab', { name: 'Netbox' }));
      await question('par-esx-03');
      first.unmount();
      show('/it/inventory');
      await question('par-esx-03');
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/it/inventory?source=netbox'));
    });

    it('is the one the page opens on when no file was ever loaded', async () => {
      sources = [];
      show('/it/inventory');
      await question('par-esx-03');
    });

    it('is absent while Netbox is not connected; its own address says where to connect it', async () => {
      status = { ...STATUS, configured: false };
      show('/it/inventory');
      expect(await screen.findByText(/^inventory\.csv, read on/)).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'Netbox' })).not.toBeInTheDocument();
      cleanup();
      show();
      expect(await screen.findByText('Netbox is not connected yet.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open the integration settings' })).toHaveAttribute('href', '/admin/integrations');
    });

    it('says when it was synchronised, how long it took and what came of it, the failure translated', async () => {
      status = { ...STATUS, sync: { ...STATUS.sync, status: 'failure', counts: null, error: 'raw english', error_code: 'netbox_unreachable' } };
      await open();
      expect(screen.getByText(/^Netbox, last synchronisation on .*: Failed · 12 seconds$/)).toBeInTheDocument();
      expect(screen.getByText('The Netbox server could not be reached.')).toBeInTheDocument();
      expect(screen.queryByText('raw english')).not.toBeInTheDocument();
    });

    it('is not read while the connection is turned off, and still lists its records', async () => {
      status = { ...STATUS, enabled: false };
      records = [MISSING(), record('72', 'par-late-01', { candidates: [{ id: 'asset-5', name: 'PAR-LATE-01', asset_reference: 'AST-2' }] })];
      show();
      await question('par-old-01');
      // No plan can take an answer on it: what is left is to ignore it.
      const late = await question('par-late-01');
      expect(late.getAllByRole('button').map((node) => node.textContent)).toEqual(['Ignore']);
      expect(previews()).toHaveLength(0);
      expect(screen.queryByRole('button', { name: 'Read Netbox again' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Update Kadratis/ })).not.toBeInTheDocument();
    });
  });

  describe('the questions', () => {
    it('asks about each object in plain words, with why and its page in Netbox', async () => {
      await open();
      expect(previews()).toEqual([{}]);
      expect(screen.getByRole('heading', { name: 'Your input (2)' })).toBeInTheDocument();
      const row = await question('par-esx-03');
      expect(row.getByText('Is this your asset PAR-ESX-03 (AST-11)?')).toBeInTheDocument();
      expect(row.getByText('An asset already uses the address 10.1.2.3. Choose whether it is the same equipment.')).toBeInTheDocument();
      expect(row.getByRole('link', { name: 'par-esx-03' })).toHaveAttribute('href', 'https://netbox.example/dcim/devices/15/');
      expect(row.getAllByRole('button').map((node) => node.textContent)).toEqual(['Yes, AST-11', 'New asset', 'Something else', 'Ignore']);
    });

    it('offers each asset when a few are possible, and says when none is', async () => {
      planned({ rows: [
        object('17', 'par-esx-05', { action: 'ambiguous', candidates: [...PREVIEW.rows[3].candidates, ...PREVIEW.rows[4].candidates] }),
        object('18', 'par-esx-06', { action: 'ambiguous' }),
      ] });
      show();
      const several = await question('par-esx-05');
      expect(several.getByText('Which asset is it?')).toBeInTheDocument();
      expect(several.getAllByRole('button').map((node) => node.textContent)).toEqual(['PAR-ESX-03 (AST-11)', 'PAR-ESX-04 (AST-12)', 'New asset', 'Something else', 'Ignore']);
      expect((await question('par-esx-06')).getByText('No asset matches it. It is…')).toBeInTheDocument();
      fireEvent.click(several.getByRole('button', { name: 'PAR-ESX-04 (AST-12): par-esx-05' }));
      await answered(2);
      expect(previews()[1].decisions).toEqual([{ external_type: 'device', external_id: '17', action: 'link', asset_id: 'asset-6' }]);
    });

    it('holds the answer to an object an earlier run recorded, and writes nothing before the button', async () => {
      plan = planning;
      records = [record('15', 'par-esx-03', { candidates: PREVIEW.rows[3].candidates, message: { code: 'ambiguous_candidates', params: {}, text: '' } })];
      await open();
      // Once, not as a record and as an object of the plan.
      expect(screen.getAllByRole('link', { name: 'par-esx-03' })).toHaveLength(1);
      await answer('par-esx-03', 'Yes, AST-11');
      await answered(2);
      expect(previews()[1]).toEqual({ decisions: [{ external_type: 'device', external_id: '15', action: 'link', asset_id: 'asset-5' }], reuse_inventory: true });
      expect(calls.some(({ route }) => /resolve|ignore|POST \/netbox\/sync$/.test(route))).toBe(false);
      expect(await change('par-esx-03')).toHaveTextContent('PAR-ESX-03');
      await writeButton(3);
      // Taken back from its own row.
      fireEvent.click(within(await change('par-esx-03')).getByRole('button', { name: 'Undo: par-esx-03' }));
      await question('par-esx-03');
      await answered(3);
      expect(previews()[2]).toEqual({ decisions: [], reuse_inventory: true });
    });

    it('drops the refused answer and shows what the backend said', async () => {
      plan = (input) => (input.decisions?.length
        ? refuse(409, { statusCode: 409, code: 'NETBOX_ASSET_ALREADY_LINKED', message: 'PAR-ESX-03 is already linked to par-esx-99.' })
        : PREVIEW);
      await open();
      await answer('par-esx-03', 'Yes, AST-11');
      expect(await screen.findByText('PAR-ESX-03 is already linked to par-esx-99.', undefined, { timeout: 3000 })).toBeInTheDocument();
      await question('par-esx-03');
      // The plan on screen is already the one of what is left: no further preview is asked for.
      await act(() => new Promise((resolve) => { setTimeout(resolve, 900); }));
      expect(previews()).toHaveLength(2);
    });

    it('keeps the answers when the server says nothing, and the button reads Netbox again before it writes', async () => {
      let down = true;
      plan = (input) => { if (down && input.decisions?.length) throw new Error('network'); return planning(input); };
      await open();
      await answer('par-esx-03', 'Yes, AST-11');
      expect(await screen.findByText('The preview could not be prepared.', undefined, { timeout: 3000 })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Your input (1)' })).toBeInTheDocument();
      // Still down: the reason comes back, and nothing is written.
      fireEvent.click(await writeButton(3));
      await answered(3);
      expect(await screen.findByText('The preview could not be prepared.')).toBeInTheDocument();
      expect(sent('POST /netbox/sync')).toEqual([]);
      down = false;
      fireEvent.click(await writeButton(3));
      await waitFor(() => expect(sent('POST /netbox/sync')).toHaveLength(1));
      expect(previews()[3]).toEqual({ decisions: [{ external_type: 'device', external_id: '15', action: 'link', asset_id: 'asset-5' }] });
    });

    it('finds the answers again after leaving the page, and warns before a reload loses them', async () => {
      const reload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
      plan = planning;
      await open();
      expect(reload()).toBe(false);
      await answer('par-esx-03', 'Yes, AST-11');
      await answered(2);
      expect(reload()).toBe(true);
      cleanup();
      show(undefined, { keep: true });
      expect(await screen.findByRole('heading', { name: 'Your input (1)' })).toBeInTheDocument();
      await change('par-esx-03');
      expect(previews()).toHaveLength(2);
    });

    it('keeps "Ignore" at once, for an object of the plan as for a record, and takes it back', async () => {
      records = [record('72', 'par-late-01')];
      await open();
      await answer('par-esx-03', 'Ignore');
      expect(await screen.findByText('par-esx-03: ignored')).toBeInTheDocument();
      expect(sent('POST /netbox/objects/ignore')).toEqual([{ external_type: 'device', external_id: '15' }]);
      await answer('par-late-01', 'Ignore');
      await waitFor(() => expect(sent('POST /netbox/records/72/resolve')).toEqual([{ action: 'ignore' }]));
      expect(await screen.findByText('par-late-01: ignored')).toBeInTheDocument();
      expect(sent('POST /netbox/sync')).toEqual([]);
      fireEvent.click(await screen.findByRole('button', { name: /^See what is left aside/ }));
      fireEvent.click(await screen.findByRole('button', { name: /^Ignored by you/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Take back: par-late-01' }));
      await waitFor(() => expect(sent('POST /netbox/records/72/unignore')).toHaveLength(1));
    });

    it('retires what Netbox no longer lists with the button, and not before', async () => {
      records = [MISSING()];
      await open();
      const row = await question('par-old-01');
      expect(row.getByText('Netbox no longer lists it. Retire its record?')).toBeInTheDocument();
      expect(screen.queryByText(/SHOULD NOT BE SHOWN/)).not.toBeInTheDocument();
      await answer('par-old-01', 'Retire the record');
      expect(await screen.findByText('PAR-OLD-01: the record will be retired')).toBeInTheDocument();
      expect(within(screen.getByRole('group', { name: 'Records retired (1)' })).getByText('record retired')).toBeInTheDocument();
      fireEvent.click(await writeButton(3));
      await waitFor(() => expect(sent('POST /netbox/sync')[0]).toMatchObject({ decisions: [], retire: ['71'] }));
    });

    it('keeps a record Netbox no longer lists among what is left aside, until it is taken back', async () => {
      records = [MISSING()];
      await open();
      await answer('par-old-01', 'Keep');
      expect(await screen.findByText('par-old-01: your record stays as it is')).toBeInTheDocument();
      expect(sent('POST /netbox/records/71/keep')).toHaveLength(1);
      fireEvent.click(await screen.findByRole('button', { name: /^See what is left aside/ }));
      fireEvent.click(await screen.findByRole('button', { name: /^Records kept as they are/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Take back: par-old-01' }));
      await question('par-old-01');
      expect(sent('POST /netbox/records/71/unkeep')).toHaveLength(1);
    });

    it('asks nothing of a record whose asset is in use again', async () => {
      records = [MISSING(), record('72', 'par-old-02', { ...MISSING(), id: '72', external_name: 'par-old-02' })];
      plan = () => ({ ...PREVIEW, rows: [], back: ['71'] });
      show();
      expect(await screen.findByRole('group', { name: /^par-old-02/ })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('group', { name: /^par-old-01/ })).not.toBeInTheDocument());
      expect(screen.getByRole('heading', { name: 'Your input (1)' })).toBeInTheDocument();
    });

    it('waits for an object being ignored before it writes', async () => {
      let answer = () => {};
      answers['POST /netbox/objects/ignore'] = (sent) => new Promise((resolve) => { answer = () => { records = [...records, record('i12', 'par-sw-02', { external_id: sent.external_id, state: 'ignored' })]; resolve(records[records.length - 1]); }; });
      show();
      fireEvent.click(await screen.findByRole('button', { name: 'Ignore: par-sw-02' }));
      fireEvent.click(await screen.findByRole('button', { name: /^Update Kadratis/ }));
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 50); }); });
      expect(sent('POST /netbox/sync')).toEqual([]);
      await act(async () => { answer(); });
      await waitFor(() => expect(sent('POST /netbox/sync')).toHaveLength(1));
    });

    it('does not offer to retire what GLPI still reads', async () => {
      records = [{ ...MISSING(), seen_by_glpi: true, message: { code: 'something_new_from_the_backend' as never, params: {}, text: 'GLPI still reads it.' } }];
      await open();
      const row = await question('par-old-01');
      // A notice this build does not know keeps the words of the server.
      expect(row.getByText('GLPI still reads it.')).toBeInTheDocument();
      expect(row.getAllByRole('button').map((node) => node.textContent)).toEqual(['Keep']);
    });

    it('shows on its row what could not be saved, once, and asks when the plan no longer holds it', async () => {
      const failed = (id: string, name: string) => record(id, name, { state: 'error', message: { code: 'validation_failed', params: { detail: 'Name is taken.' }, text: 'raw' } });
      records = [failed('12', 'par-sw-02'), failed('98', 'par-sw-98')];
      await open();
      expect(await change('par-sw-02')).toHaveTextContent(/Failed last time: .*Name is taken\./);
      expect(screen.getAllByRole('link', { name: 'par-sw-02' })).toHaveLength(1);
      expect((await question('par-sw-98')).getByText('It could not be written last time.')).toBeInTheDocument();
    });

    it('reads the missing objects part by part, and searches them on the server', async () => {
      records = Array.from({ length: 120 }, (_, index) => ({ ...MISSING(), id: `m${index}`, external_id: `m${index}`, external_name: `par-old-${index}` }));
      await open();
      await question('par-old-0');
      expect(screen.getByRole('heading', { name: 'Your input (122)' })).toBeInTheDocument();
      fireEvent.click(button('Show the next ones'));
      await question('par-old-51');
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'par-old-119' } });
      await question('par-old-119');
      expect(sent('GET /netbox/records').filter(({ state, kept, limit }) => state === 'missing' && kept === false && limit > 1).slice(-1)[0]).toMatchObject({ q: 'par-old-119', page: 1 });
      // The objects of the plan follow the same words.
      await waitFor(() => expect(screen.queryByRole('link', { name: 'par-esx-03' })).not.toBeInTheDocument());
      // The button still says all it writes.
      await writeButton(2);
    });

    it('creates an asset, or links another one through the shared picker', async () => {
      answers['GET /assets'] = () => ({ items: [{ id: 'asset-9', name: 'PAR-SW-02', asset_reference: 'AST-20' }], total: 1 });
      plan = planning;
      await open();
      await answer('par-esx-03', 'New asset');
      await answered(2);
      expect(previews()[1].decisions).toEqual([{ external_type: 'device', external_id: '15', action: 'create' }]);
      fireEvent.click(within(await change('par-sw-02')).getByRole('button', { name: 'Change: par-sw-02' }));
      const picker = within(await screen.findByRole('dialog'));
      // A new asset is what is proposed already.
      expect(picker.queryByText('New asset')).not.toBeInTheDocument();
      fireEvent.change(picker.getByRole('combobox'), { target: { value: 'par' } });
      fireEvent.click(await picker.findByRole('option', { name: /PAR-SW-02/ }, { timeout: 3000 }));
      await answered(3);
      expect(previews()[2].decisions).toContainEqual({ external_type: 'device', external_id: '12', action: 'link', asset_id: 'asset-9' });
      expect(within(screen.getByRole('group', { name: 'Records updated (2)' })).getByText('PAR-SW-02')).toBeInTheDocument();
    });
  });

  describe('what will change', () => {
    it('says what a new asset starts with, and ignores it from its row', async () => {
      planned({ rows: [object('90', 'par-new-01', { diffs: [{ field: 'kind', before: null, after: 'Server' }, { field: 'location', before: null, after: 'Paris DC' }] })] });
      show();
      const row = within(await change('par-new-01'));
      expect(row.getByText('Server · Paris DC')).toBeInTheDocument();
      fireEvent.click(row.getByRole('button', { name: 'Ignore: par-new-01' }));
      expect(await screen.findByText('par-new-01: ignored')).toBeInTheDocument();
      expect(sent('POST /netbox/objects/ignore')).toEqual([{ external_type: 'device', external_id: '90' }]);
    });

    it('groups what will happen, with the values that change and how a record was found', async () => {
      await open();
      expect(screen.getByRole('heading', { name: 'What will change (2)' })).toBeInTheDocument();
      expect(within(screen.getByRole('group', { name: 'New assets (1)' })).getByRole('link', { name: 'par-sw-02' })).toBeInTheDocument();
      const updated = within(screen.getByRole('group', { name: 'Records updated (1)' }));
      expect(updated.getByText('Serial number: OLD1 → NEW1')).toBeInTheDocument();
      expect(updated.getByText('Recognised by its serial number.')).toBeInTheDocument();
      expect(updated.getByRole('link', { name: 'PAR-ESX-02' })).toHaveAttribute('href', '/it/assets/AST-7');
      expect(screen.getByText('The operating system "Photon OS" is not in your catalogue, so it will be left unchanged.')).toBeInTheDocument();
    });

    it('offers no correction on an object an earlier run already linked', async () => {
      planned({
        rows: [...PREVIEW.rows, object('99', 'par-web-01', {
          action: 'update', asset: { id: 'asset-9', name: 'PAR-WEB-01', asset_reference: 'AST-11' }, matched_by: 'link',
          diffs: [{ field: 'operating_system', before: 'Ubuntu 22.04 LTS', after: 'NixOS 25.05' }],
        })],
      });
      await open();
      const linked = await change('par-web-01');
      expect(linked).toHaveTextContent('Operating system: Ubuntu 22.04 LTS → NixOS 25.05');
      expect(within(linked).queryByRole('button')).not.toBeInTheDocument();
      expect(button('Change: par-esx-02')).toBeInTheDocument();
    });

    it('shows the cluster a virtual machine joins and the clusters nobody matched', async () => {
      planned({
        rows: [
          ...PREVIEW.rows,
          object('50', 'par-app-01', {
            external_type: 'vm', action: 'update', asset: { id: 'asset-50', name: 'par-app-01', asset_reference: 'AST-50' }, matched_by: 'link',
            diffs: [{ field: 'cluster', before: 'GOU-VSPHERE-CL01', after: 'PAR-VSPHERE-CL01' }, { field: 'placement', before: 'PAR-ESX-01', after: 'PAR-VSPHERE-CL01' }],
            warnings: [{ code: 'cluster_other_present', params: { name: 'par-app-01', value: 'GOU-VSPHERE-CL01' }, text: 'other fallback' }],
          }),
          object('54', 'new-app-01', { external_type: 'vm', diffs: [{ field: 'cluster', before: null, after: 'GOU-VSPHERE-CL01' }] }),
        ],
        notices: [{ code: 'cluster_not_mapped', params: { value: 'Parma vSphere' }, text: 'unmapped fallback' }],
      });
      await open();
      expect(screen.getByText('Cluster: GOU-VSPHERE-CL01 → PAR-VSPHERE-CL01')).toBeInTheDocument();
      expect(screen.getByText('Placement: PAR-ESX-01 → PAR-VSPHERE-CL01')).toBeInTheDocument();
      expect(await change('new-app-01')).toHaveTextContent('GOU-VSPHERE-CL01');
      expect(screen.getByText('The Netbox cluster "Parma vSphere" is not matched with a cluster, so its virtual machines will not be attached to one.')).toBeInTheDocument();
      expect(screen.getByText('The virtual machine "par-app-01" is also placed in GOU-VSPHERE-CL01. That relation will be kept: remove it by hand if it is out of date.')).toBeInTheDocument();
    });

    it('lists the sub-locations a run changes, and counts what it writes', async () => {
      const place = { sub_item_id: null, previous_name: null, description: null, asset_count: 0, location_id: 'loc-1', location_name: 'Paris Data Center' };
      planned({
        sub_locations: {
          available: true,
          changes: [
            { ...place, action: 'create', external_id: '6', external_url: 'https://netbox.example/dcim/locations/6/', name: 'Salle serveurs', asset_count: 12 },
            { ...place, action: 'rename', external_id: '7', external_url: 'https://netbox.example/dcim/locations/7/', name: 'Salle B', previous_name: 'Salle A' },
            { ...place, action: 'conflict', external_id: '9', external_url: 'https://netbox.example/dcim/locations/9/', name: 'Local technique', asset_count: 1 },
          ],
        },
      });
      await open();
      const group = within(screen.getByRole('group', { name: 'Sub-locations (3)' }));
      expect(group.getByText('New')).toBeInTheDocument();
      expect(group.getByText('Paris Data Center · 12 assets')).toBeInTheDocument();
      // A shared row nobody ends up in shows no count at all.
      expect(await change('Salle A')).toHaveTextContent('Salle A→Salle BParis Data Center');
      expect(group.getByText('Name already used, will be left unchanged')).toBeInTheDocument();
      await writeButton(4);
    });

    it('says why sub-locations are left alone when Netbox refused its locations', async () => {
      planned({ sub_locations: { available: false, changes: [] } });
      await open();
      expect(screen.getByText('Netbox did not return its locations. Sub-locations will be left unchanged.')).toBeInTheDocument();
    });

    it('asks about what has just left Netbox', async () => {
      planned({ missing: [LINKED()] });
      await open();
      expect((await question('par-nas-01')).getByText('Netbox no longer lists it. Retire its record?')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Your input (3)' })).toBeInTheDocument();
    });
  });

  describe('left aside and linked', () => {
    it('counts the objects out of scope by reason, names the first ones and says how many are left', async () => {
      planned({ skipped_by_reason: { unmapped_site: 3, unnamed: 1 }, skipped_names: { unmapped_site: ['par-pdu-01', ''], unnamed: [''] } });
      await open();
      fireEvent.click(button('See what is left aside (4)'));
      const site = await screen.findByRole('button', { name: /^Site not mapped/ });
      fireEvent.click(site);
      expect(screen.getByText('par-pdu-01')).toBeInTheDocument();
      expect(screen.getByText('Without a name')).toBeInTheDocument();
      expect(screen.getByText('And 1 more')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open the mappings' })).toHaveAttribute('href', '/it/settings/netbox');
    });

    it('honours the list of the address, with the type of the asset and not the one of Netbox', async () => {
      records = [LINKED(), { ...LINKED(), id: '73', external_name: 'par-nas-02', asset: null, message: { code: 'netbox_status_attention', params: { value: 'failed' }, text: 'SERVER ENGLISH, SHOULD NOT BE SHOWN' } }];
      show('/it/inventory?source=netbox&list=linked');
      const row = within((await screen.findByRole('link', { name: 'par-nas-01' })).closest('tr')!);
      expect(button('Hide the 2 records linked to Netbox')).toHaveAttribute('aria-expanded', 'true');
      expect(row.getByText('AST-9')).toBeInTheDocument();
      expect(row.getByText('Network switch')).toBeInTheDocument();
      // Every switch and every server is a "Device" on the Netbox side: useless here.
      expect(row.queryByText('Device')).not.toBeInTheDocument();
      const other = within(screen.getByRole('link', { name: 'par-nas-02' }).closest('tr')!);
      expect(other.getByText('Device')).toHaveClass('quiet');
      expect(other.getByText('Netbox reports this object as failed.')).toBeInTheDocument();
      expect(screen.queryByText(/SHOULD NOT BE SHOWN/)).not.toBeInTheDocument();
    });
  });

  describe('the button', () => {
    it('writes at one click every row of the plan, then says what it did and reads the next part', async () => {
      plan = planning;
      await open();
      await answer('par-esx-03', 'Yes, AST-11');
      // Pressed before the plan of that answer: it waits for it.
      fireEvent.click(await writeButton(3));
      expect(await screen.findByText('A synchronisation is running.', undefined, { timeout: 3000 })).toBeInTheDocument();
      expect(previews()).toHaveLength(2);
      expect(sent('POST /netbox/sync')).toEqual([{
        decisions: [{ external_type: 'device', external_id: '15', action: 'link', asset_id: 'asset-5' }],
        reviewed: [...PREVIEW.rows, PREVIEW.rows[3]].map((row) => ({ external_type: row.external_type, external_id: row.external_id })),
      }]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      status = { ...STATUS, sync: { ...STATUS.sync, counts: { create: 1, update: 2, unchanged: 5, ambiguous: 1, skipped: 1, missing: 0, error: 1, retired: 1 } } };
      await act(() => client.invalidateQueries({ queryKey: ['netbox-status'] }));
      expect(await screen.findByText(/^Kadratis is up to date: 1 asset created, 2 records updated, 1 record retired\. 1 row could not be written\./)).toBeInTheDocument();
      await answered(3);
      expect(previews()[2]).toEqual({});
    });

    it('says which objects were settled meanwhile, in the language of the person', async () => {
      await i18n.changeLanguage('fr');
      plan = planning;
      show();
      await answer('par-esx-03', 'Nouvel actif');
      fireEvent.click(await screen.findByRole('button', { name: 'Mettre à jour Kadratis (3)' }));
      expect(await screen.findByText('Une synchronisation est en cours.', undefined, { timeout: 3000 })).toBeInTheDocument();
      const settled = (name: string) => ({ code: 'object_settled_meanwhile' as const, params: { value: name }, text: 'SERVER ENGLISH, SHOULD NOT BE SHOWN' });
      // Two objects may have the same name, and a whole review may have been settled: the first ones are named.
      const names = ['par-esx-03', 'par-esx-03', ...Array.from({ length: 21 }, (_, index) => `par-app-${index}`)];
      status = { ...STATUS, sync: { ...STATUS.sync, counts: { create: 0, update: 0, unchanged: 5, ambiguous: 0, skipped: 1, missing: 0, error: 0 }, warnings: names.map(settled) } };
      await act(() => client.invalidateQueries({ queryKey: ['netbox-status'] }));
      expect(await screen.findByText('par-esx-03 a été traité entre-temps et a été laissé tel quel.')).toBeInTheDocument();
      expect(screen.getAllByText(/a été traité entre-temps/)).toHaveLength(20);
      expect(screen.getByText('et 2 de plus')).toBeInTheDocument();
      expect(screen.queryByText(/SERVER ENGLISH/)).not.toBeInTheDocument();
      expect(screen.queryByText(/pas pu être écrite/)).not.toBeInTheDocument();
    });

    it('is absent when nothing is ready; the first synchronisation links what already matches', async () => {
      planned({ rows: [PREVIEW.rows[3]] });
      records = [LINKED()];
      await open();
      expect(screen.getByText('Nothing ready for now.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Update Kadratis/ })).not.toBeInTheDocument();
      cleanup();
      planned({ rows: [] });
      show();
      expect(await screen.findByText('Kadratis is up to date with Netbox.')).toBeInTheDocument();
      cleanup();
      records = [];
      show();
      expect(await screen.findByText(/^Your records already match Netbox\./)).toBeInTheDocument();
      fireEvent.click(button('Link the records'));
      await waitFor(() => expect(sent('POST /netbox/sync')).toEqual([{ decisions: [], reviewed: [] }]));
    });

    it('presents a large inventory part by part and writes that part only', async () => {
      status = { ...STATUS, review_pending: 830 };
      planned({
        counts: { ...PREVIEW.counts, create: 640, update: 310, skipped: 600 }, rows_truncated: true,
        batch: { listed: PREVIEW.rows.length, remaining: 830 }, skipped_by_reason: { unmapped_role: 600 },
      });
      await open();
      expect(screen.getByText('830 more objects are waiting: you will find them here after this update.')).toBeInTheDocument();
      expect(button('See what is left aside (600)')).toBeInTheDocument();
      fireEvent.click(await writeButton(2));
      await waitFor(() => expect(sent('POST /netbox/sync')[0].reviewed).toHaveLength(PREVIEW.rows.length));
    });

    it('points at the mappings when no match is saved, and is not offered', async () => {
      planned({ rows: [], counts: { ...PREVIEW.counts, create: 0, update: 0, unchanged: 0 }, saved_matches: { roles: 0, sites: 2 } });
      show();
      expect(await screen.findByText(/^No role match is saved yet/)).toBeInTheDocument();
      // Writing would import nothing and still open the automatic runs.
      expect(screen.queryByRole('button', { name: /^(Update Kadratis|Link the records)/ })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open the mappings' })).toHaveAttribute('href', '/it/settings/netbox');
    });

    it('shows only the translated error when Netbox cannot be read', async () => {
      plan = () => ({
        ...PREVIEW, ok: false, code: 'netbox_unreachable', message: 'connect ECONNREFUSED 192.0.2.9:8999', rows: [], batch: { listed: 0, remaining: 0 },
        counts: { create: 0, update: 0, unchanged: 0, ambiguous: 0, skipped: 0, missing: 0, error: 0 },
      });
      show();
      expect(await screen.findByText('The Netbox server could not be reached.')).toBeInTheDocument();
      expect(screen.queryByText(/ECONNREFUSED|192\.0\.2/)).not.toBeInTheDocument();
      expect(screen.queryByText(/up to date|Nothing ready/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Update Kadratis/ })).not.toBeInTheDocument();
      // Asked once: the person asks again.
      expect(previews()).toHaveLength(1);
    });

    it('is not offered against a server that would ignore the reviewed list', async () => {
      const { batch: _batch, ...older } = PREVIEW;
      plan = () => ({ ...older, rows_truncated: true });
      await open();
      expect(screen.getByText(/^The server is older than this page/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Update Kadratis/ })).not.toBeInTheDocument();
    });

    it('says a run already goes', async () => {
      answers['POST /netbox/sync'] = () => refuse(409, { statusCode: 409, code: 'NETBOX_SYNC_RUNNING', message: 'raw' });
      await open();
      fireEvent.click(await writeButton(2));
      expect(await screen.findByText('A synchronisation is already running.')).toBeInTheDocument();
    });
  });
});
