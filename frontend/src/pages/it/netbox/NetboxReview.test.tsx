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
    const items = records.filter((row) => row.state === sent.state && (!sent.q || row.external_name?.includes(sent.q)));
    return { items: items.slice((sent.page - 1) * sent.limit, sent.page * sent.limit), total: items.length };
  }
  if (route === 'POST /netbox/sync/preview') return plan(sent);
  if (route === 'POST /netbox/sync') { status = { ...status, sync: { ...status.sync, status: 'running' } }; return status; }
  if (route === 'GET /inventory/summary') return { sources, software: {}, servers: {}, decided_by_kad: { software: 0, servers: 0 }, set_aside_reasons: {} };
  if (route === 'GET /inventory/differences') return { items: [], total: 0 };
  const gesture = /^POST \/netbox\/records\/([^/]+)\/(resolve|unignore|retire-asset)$/.exec(route);
  if (gesture) {
    const row = records.find(({ id }) => id === gesture[1])!;
    if (gesture[2] === 'resolve') row.state = 'ignored';
    else records = records.filter((other) => other !== row);
    return { ...row, message: gesture[2] === 'unignore' ? { code: 'reevaluate_next_sync', params: {}, text: 'reevaluate fallback' } : row.message };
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
const previews = () => sent('POST /netbox/sync/preview');
const rowOf = async (name: string) => within((await screen.findByRole('link', { name })).closest('tr')!);
const openTab = async (name: RegExp) => fireEvent.click(await screen.findByRole('tab', { name }));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const answered = (count: number) => waitFor(() => expect(previews()).toHaveLength(count), { timeout: 3000 });
/** Opens the review and waits for its first plan. */
async function open() {
  show();
  await rowOf('par-esx-03');
}
async function openApply() {
  await waitFor(() => expect(button(/^Apply/)).toBeEnabled());
  fireEvent.click(button(/^Apply/));
  return within(await screen.findByRole('dialog'));
}
const planned = (more: Partial<NetboxPreviewResult>) => { plan = () => ({ ...PREVIEW, ...more }); };

describe('Netbox in the inventory import', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    status = STATUS;
    records = [];
    plan = () => PREVIEW;
    answers = {};
    calls = [];
    sources = [{ source: 'file', last_read_at: '2026-12-26T08:00:00.000Z', servers: 1, installations: 1 }];
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  describe('the source', () => {
    it('is offered beside the files once Netbox is connected, and named in the address', async () => {
      show('/it/inventory');
      expect(await screen.findByText(/^File, read on/)).toBeInTheDocument();
      expect(previews()).toHaveLength(0);
      fireEvent.click(await screen.findByRole('tab', { name: 'Netbox' }));
      await rowOf('par-esx-03');
      expect(screen.getByTestId('where')).toHaveTextContent('/it/inventory?source=netbox');
      fireEvent.click(screen.getByRole('tab', { name: 'Servers and software' }));
      expect(await screen.findByText(/^File, read on/)).toBeInTheDocument();
    });

    it('is the one the page opens on when no file was ever loaded', async () => {
      sources = [];
      show('/it/inventory');
      await rowOf('par-esx-03');
    });

    it('is absent while Netbox is not connected; its own address says where to connect it', async () => {
      status = { ...STATUS, configured: false };
      show('/it/inventory');
      expect(await screen.findByText(/^File, read on/)).toBeInTheDocument();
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
      await rowOf('par-old-01');
      // The plan cannot take a decision on it: what is left is to set it aside.
      const late = await rowOf('par-late-01');
      expect(late.queryByRole('button', { name: /^Accept/ })).not.toBeInTheDocument();
      expect(late.getByRole('button', { name: 'Set aside par-late-01' })).toBeInTheDocument();
      expect(previews()).toHaveLength(0);
      expect(button('Read Netbox again')).toBeDisabled();
      expect(button('Apply')).toBeDisabled();
    });
  });

  describe('to decide', () => {
    it('shows the first preview without reuse_inventory and puts the decision notice on the row', async () => {
      await open();
      expect(previews()).toEqual([{}]);
      const row = await rowOf('par-esx-03');
      expect(row.getByText('An asset already uses the address 10.1.2.3. Choose whether it is the same equipment.')).toBeInTheDocument();
      expect(row.getByRole('link', { name: 'PAR-ESX-03' })).toHaveAttribute('href', '/it/assets/AST-11');
      expect(screen.getByRole('link', { name: 'par-esx-03' })).toHaveAttribute('href', 'https://netbox.example/dcim/devices/15/');
      expect(screen.getByRole('tab', { name: 'To decide (2)' })).toHaveAttribute('aria-selected', 'true');
    });

    it('holds the answer to an object an earlier run recorded, and writes nothing before Apply', async () => {
      records = [record('15', 'par-esx-03', { candidates: PREVIEW.rows[3].candidates, message: { code: 'ambiguous_candidates', params: {}, text: '' } })];
      await open();
      // Once, not as a record and as an object of the plan.
      expect(screen.getAllByRole('link', { name: 'par-esx-03' })).toHaveLength(1);
      fireEvent.click(button('Accept par-esx-03'));
      expect(await screen.findByText('par-esx-03: accepted')).toBeInTheDocument();
      await answered(2);
      expect(previews()[1].decisions).toEqual([{ external_type: 'device', external_id: '15', action: 'link', asset_id: 'asset-5' }]);
      expect(calls.some(({ route }) => /resolve|retire|POST \/netbox\/sync$/.test(route))).toBe(false);
    });

    it('links every object that has a single suggestion in one go, and names what it leaves', async () => {
      plan = () => ({ ...PREVIEW, rows: [...PREVIEW.rows, object('17', 'par-esx-05', { action: 'ambiguous', candidates: [...PREVIEW.rows[3].candidates, ...PREVIEW.rows[4].candidates] })] });
      await open();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select every row shown' }));
      fireEvent.click(button('Accept'));
      await answered(2);
      expect(previews()[1]).toEqual({
        decisions: [
          { external_type: 'device', external_id: '15', action: 'link', asset_id: 'asset-5' },
          { external_type: 'device', external_id: '16', action: 'link', asset_id: 'asset-6' },
        ],
        reuse_inventory: true,
      });
      expect(screen.getByText('1 left unchanged: several proposals, choose one.')).toBeInTheDocument();
    });

    it('answers from the keyboard, and Z puts the last decision back', async () => {
      await open();
      press('ArrowDown');
      press('a');
      expect(await screen.findByRole('tab', { name: 'To decide (1)' })).toBeInTheDocument();
      press('z');
      expect(await screen.findByRole('tab', { name: 'To decide (2)' })).toBeInTheDocument();
      await answered(2);
      expect(previews()[1]).toEqual({ decisions: [], reuse_inventory: true });
    });

    it('drops the refused decision and shows what the backend said', async () => {
      plan = (input) => (input.decisions?.length
        ? refuse(409, { statusCode: 409, code: 'NETBOX_ASSET_ALREADY_LINKED', message: 'PAR-ESX-03 is already linked to par-esx-99.' })
        : PREVIEW);
      await open();
      fireEvent.click(button('Accept par-esx-03'));
      expect(await screen.findByText('PAR-ESX-03 is already linked to par-esx-99.', undefined, { timeout: 3000 })).toBeInTheDocument();
      await rowOf('par-esx-03');
      // The plan on screen is already the one of what is left: no further preview is asked for.
      await act(() => new Promise((resolve) => { setTimeout(resolve, 900); }));
      expect(previews()).toHaveLength(2);
    });

    it('keeps the decisions when the server gives no answer, without applying a plan that ignores them', async () => {
      plan = (input) => { if (input.reuse_inventory) throw new Error('network'); return PREVIEW; };
      await open();
      fireEvent.click(button('Accept par-esx-03'));
      expect(await screen.findByText('The preview could not be prepared.', undefined, { timeout: 3000 })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'To decide (1)' })).toBeInTheDocument();
      const dialog = await openApply();
      expect(dialog.getByRole('button', { name: 'Apply' })).toBeDisabled();
      fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      plan = () => PREVIEW;
      fireEvent.click(button('Read Netbox again'));
      await answered(3);
      expect(previews()[2]).toEqual({ decisions: [{ external_type: 'device', external_id: '15', action: 'link', asset_id: 'asset-5' }] });
    });

    it('finds the decisions again after leaving the page', async () => {
      await open();
      fireEvent.click(button('Accept par-esx-03'));
      await answered(2);
      cleanup();
      show(undefined, { keep: true });
      expect(await screen.findByRole('tab', { name: 'To decide (1)' })).toBeInTheDocument();
      await openTab(/^Ready/);
      expect((await rowOf('par-esx-03')).getByText('Linked by you to PAR-ESX-03')).toBeInTheDocument();
      expect(previews()).toHaveLength(2);
    });

    it('warns before a reload loses the decisions, and only then', async () => {
      const reload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
      await open();
      expect(reload()).toBe(false);
      fireEvent.click(button('Set aside par-esx-03'));
      expect(reload()).toBe(true);
      press('z');
      await waitFor(() => expect(reload()).toBe(false));
    });

    it('writes a decision to leave aside even when nothing else is ready', async () => {
      planned({ rows: [object('12', 'par-sw-02')] });
      show();
      await openTab(/^Ready \(1\)/);
      fireEvent.click(await screen.findByRole('button', { name: 'Set aside par-sw-02' }));
      expect(await screen.findByRole('tab', { name: 'Ready (0)' })).toBeInTheDocument();
      await answered(2);
      await waitFor(() => expect(button('Apply')).toBeEnabled());
    });

    it('retires an asset at once, says so before, and offers no undo after', async () => {
      records = [MISSING()];
      await open();
      fireEvent.click(button('Accept par-esx-03'));
      await answered(2);
      const row = await rowOf('par-old-01');
      expect(row.getByText('PAR-OLD-01')).toBeInTheDocument();
      expect(screen.queryByText(/SHOULD NOT BE SHOWN/)).not.toBeInTheDocument();
      fireEvent.click(row.getByRole('button', { name: 'Retire par-old-01 now' }));
      const dialog = within(await screen.findByRole('dialog'));
      expect(dialog.getByText(/^PAR-OLD-01 is no longer in Netbox/)).toBeInTheDocument();
      expect(dialog.getByText('This is written as soon as you confirm, without waiting for Apply.')).toBeInTheDocument();
      expect(sent('POST /netbox/records/71/retire-asset')).toHaveLength(0);
      fireEvent.click(dialog.getByRole('button', { name: 'Mark as retired' }));
      expect(await screen.findByText('PAR-OLD-01: retired')).toBeInTheDocument();
      expect(sent('POST /netbox/records/71/retire-asset')).toHaveLength(1);
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
      // Z does not undo the gesture before it either.
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      press('z');
      expect(screen.getByRole('tab', { name: 'To decide (1)' })).toBeInTheDocument();
    });

    it('sets a missing object aside, and takes it back from there', async () => {
      records = [MISSING()];
      await open();
      fireEvent.click(button('Set aside par-old-01'));
      expect(await screen.findByText('par-old-01: set aside')).toBeInTheDocument();
      expect(sent('POST /netbox/records/71/resolve')).toEqual([{ action: 'ignore' }]);
      await openTab(/^Set aside/);
      fireEvent.click(await screen.findByRole('button', { name: /Ignored by you/ }));
      fireEvent.click((await rowOf('par-old-01')).getByRole('button', { name: 'Take back par-old-01' }));
      await waitFor(() => expect(sent('POST /netbox/records/71/unignore')).toHaveLength(1));
      // The server says what happens to it next.
      expect(await screen.findByText(i18n.t('it:pages.netbox.notices.reevaluate_next_sync'))).toBeInTheDocument();
    });

    it('shows what could not be saved, with its reason, and says Apply tries it again', async () => {
      records = [record('12', 'par-sw-02', { state: 'error', message: { code: 'validation_failed', params: { detail: 'Name is taken.' }, text: 'raw' } })];
      await open();
      const row = await rowOf('par-sw-02');
      expect(row.getByText(/Name is taken\.$/)).toBeInTheDocument();
      expect(row.getByText('Tried again on the next Apply.')).toBeInTheDocument();
      expect(row.getByText('New asset')).toBeInTheDocument();
      // Listed once: with the rest of what is ready only after a decision.
      expect(screen.getByRole('tab', { name: 'Ready (1)' })).toBeInTheDocument();
      expect((await openApply()).getByText('Including 1 object that could not be saved last time.')).toBeInTheDocument();
    });

    it('falls back to the server text for a notice code this build does not know', async () => {
      records = [record('99', 'par-new-01', { message: { code: 'something_new_from_the_backend' as never, params: {}, text: 'A newer server explained this.' } })];
      await open();
      expect((await rowOf('par-new-01')).getByText('A newer server explained this.')).toBeInTheDocument();
    });

    it('reads the missing objects page by page, and searches them from the first page', async () => {
      records = Array.from({ length: 120 }, (_, index) => ({ ...MISSING(), id: `m${index}`, external_name: `par-old-${index}` }));
      await open();
      fireEvent.click(await screen.findByRole('button', { name: 'Next page' }));
      const asked = () => sent('GET /netbox/records').filter(({ state }) => state === 'missing').slice(-1)[0];
      await waitFor(() => expect(asked().page).toBe(2));
      fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'par-old-119' } });
      await rowOf('par-old-119');
      expect(asked()).toEqual({ state: 'missing', q: 'par-old-119', page: 1, limit: 50 });
      // The objects of the plan follow the same words.
      await waitFor(() => expect(screen.queryByRole('link', { name: 'par-esx-03' })).not.toBeInTheDocument());
    });

    it('links an object to an existing asset through the shared picker', async () => {
      answers['GET /assets'] = () => ({ items: [{ id: 'asset-9', name: 'PAR-SW-02', asset_reference: 'AST-20' }], total: 1 });
      await open();
      await openTab(/^Ready/);
      fireEvent.click(button('Choose something else for par-sw-02'));
      const picker = within(await screen.findByRole('dialog'));
      // Nothing to choose there: a new asset is what is proposed already.
      expect(picker.queryByText('New asset')).not.toBeInTheDocument();
      fireEvent.change(picker.getByRole('combobox'), { target: { value: 'par' } });
      fireEvent.click(await picker.findByRole('option', { name: /PAR-SW-02/ }, { timeout: 3000 }));
      expect((await rowOf('par-sw-02')).getByText('Linked by you to PAR-SW-02')).toBeInTheDocument();
      await answered(2);
      expect(previews()[1]).toEqual({
        decisions: [{ external_type: 'device', external_id: '12', action: 'link', asset_id: 'asset-9' }],
        reuse_inventory: true,
      });
    });

    it('creates an asset instead of the suggestion', async () => {
      await open();
      fireEvent.click(button('Choose something else for par-esx-03'));
      fireEvent.click(await screen.findByRole('option', { name: /New asset/ }));
      await answered(2);
      expect(previews()[1].decisions).toEqual([{ external_type: 'device', external_id: '15', action: 'create' }]);
    });
  });

  describe('ready', () => {
    it('groups what will happen and shows the field differences', async () => {
      await open();
      await openTab(/^Ready \(2\)/);
      await rowOf('par-sw-02');
      expect(screen.getByText('To create (1)')).toBeInTheDocument();
      expect(screen.getByText('To update (1)')).toBeInTheDocument();
      expect(screen.getByText('Serial number: OLD1 → NEW1')).toBeInTheDocument();
      expect(screen.getByLabelText('Nothing is changed yet. These values are written when you press Apply.')).toBeInTheDocument();
    });

    it('offers no choice on an object an earlier run already linked, and says how a first match was made', async () => {
      planned({
        rows: [...PREVIEW.rows, object('99', 'par-web-01', {
          action: 'update', asset: { id: 'asset-9', name: 'PAR-WEB-01', asset_reference: 'AST-11' }, matched_by: 'link',
          diffs: [{ field: 'operating_system', before: 'Ubuntu 22.04 LTS', after: 'NixOS 25.05' }],
        })],
      });
      await open();
      await openTab(/^Ready/);
      const linked = await rowOf('par-web-01');
      expect(linked.getByText('Operating system: Ubuntu 22.04 LTS → NixOS 25.05')).toBeInTheDocument();
      expect(linked.queryByRole('button')).not.toBeInTheDocument();
      expect(linked.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.getByText('Recognised by its serial number.')).toBeInTheDocument();
      expect(button('Choose something else for par-esx-02')).toBeInTheDocument();
    });

    it('sends the decision taken on a new object in the next preview, and undoing it takes it out', async () => {
      await open();
      await openTab(/^Ready/);
      fireEvent.click(button('Set aside par-sw-02'));
      // It leaves the count of what is ready at once, before the new plan comes back.
      expect(screen.getByRole('tab', { name: 'Ready (1)' })).toBeInTheDocument();
      expect(button('Apply (1)')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'par-sw-02' })).not.toBeInTheDocument();
      await openTab(/^Set aside \(2\)/);
      fireEvent.click(await screen.findByRole('button', { name: /Ignored by you/ }));
      expect(screen.getByText('Left aside from the next Apply (1)')).toBeInTheDocument();
      expect((await rowOf('par-sw-02')).getByText('Will not be imported')).toBeInTheDocument();
      await answered(2);
      expect(previews()[1]).toEqual({ decisions: [{ external_type: 'device', external_id: '12', action: 'ignore' }], reuse_inventory: true });
      fireEvent.click(button('Take back par-sw-02'));
      expect(screen.queryByText('Will not be imported')).not.toBeInTheDocument();
      await answered(3);
      expect(previews()[2]).toEqual({ decisions: [], reuse_inventory: true });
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
      await openTab(/^Ready/);
      expect(await screen.findByText('Cluster: GOU-VSPHERE-CL01 → PAR-VSPHERE-CL01')).toBeInTheDocument();
      expect(screen.getByText('Placement: PAR-ESX-01 → PAR-VSPHERE-CL01')).toBeInTheDocument();
      // A machine the run creates shows the cluster it joins.
      expect((await rowOf('new-app-01')).getByText(/^Cluster: .+ → GOU-VSPHERE-CL01$/)).toBeInTheDocument();
      const dialog = await openApply();
      expect(dialog.getByText('The Netbox cluster "Parma vSphere" is not matched with a cluster, so its virtual machines will not be attached to one.')).toBeInTheDocument();
      expect(dialog.getByText('The virtual machine "par-app-01" is also placed in GOU-VSPHERE-CL01. That relation will be kept: remove it by hand if it is out of date.')).toBeInTheDocument();
    });

    it('lists what has just left Netbox: Apply notes it, and nothing is asked before', async () => {
      planned({ missing: [LINKED()] });
      await open();
      await openTab(/^Ready \(3\)/);
      const row = await rowOf('par-nas-01');
      expect(row.getByText('Apply notes it. You then retire the asset, or set it aside.')).toBeInTheDocument();
      expect(row.queryByRole('button')).not.toBeInTheDocument();
    });
  });

  describe('set aside and linked', () => {
    it('counts the objects out of scope by reason, names the first ones and says how many are left', async () => {
      planned({ skipped_by_reason: { unmapped_site: 3, unnamed: 1 }, skipped_names: { unmapped_site: ['par-pdu-01', ''], unnamed: [''] } });
      await open();
      await openTab(/^Set aside \(4\)/);
      const site = await screen.findByRole('button', { name: /^Site not mapped/ });
      expect(site).toHaveTextContent('Site not mapped3');
      fireEvent.click(site);
      expect(screen.getByText('par-pdu-01')).toBeInTheDocument();
      expect(screen.getByText('Without a name')).toBeInTheDocument();
      expect(screen.getByText('And 1 more')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open the mappings' })).toHaveAttribute('href', '/it/settings/netbox');
      fireEvent.click(button(/^No name in Netbox/));
      expect(screen.getAllByText('Without a name')).toHaveLength(1);
    });

    it('honours the list of the address, with the type of the asset and not the one of Netbox', async () => {
      records = [LINKED(), { ...LINKED(), id: '73', external_name: 'par-nas-02', asset: null, message: { code: 'netbox_status_attention', params: { value: 'failed' }, text: 'SERVER ENGLISH, SHOULD NOT BE SHOWN' } }];
      show('/it/inventory?source=netbox&list=linked');
      const row = await rowOf('par-nas-01');
      expect(screen.getByRole('tab', { name: 'Linked (2)' })).toHaveAttribute('aria-selected', 'true');
      expect(row.getByText('AST-9')).toBeInTheDocument();
      expect(row.getByText('Network switch')).toBeInTheDocument();
      // Every switch and every server is a "Device" on the Netbox side: useless here.
      expect(row.queryByText('Device')).not.toBeInTheDocument();
      const other = await rowOf('par-nas-02');
      expect(other.getByText('Device')).toHaveClass('quiet');
      expect(other.getByText('Netbox reports this object as failed.')).toBeInTheDocument();
      expect(screen.queryByText(/SHOULD NOT BE SHOWN/)).not.toBeInTheDocument();
    });
  });

  describe('Apply', () => {
    it('sends the decisions and every row of the plan, then reads the next batch once the run is over', async () => {
      await open();
      await openTab(/^Ready/);
      fireEvent.click(button('Set aside par-sw-02'));
      await answered(2);
      // The search finds a row, it leaves none out.
      fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'par-esx-02' } });
      const dialog = await openApply();
      await waitFor(() => expect(dialog.getByRole('button', { name: 'Apply' })).toBeEnabled());
      fireEvent.click(dialog.getByRole('button', { name: 'Apply' }));
      expect(await screen.findByText('A synchronisation is running.')).toBeInTheDocument();
      expect(sent('POST /netbox/sync')).toEqual([{
        decisions: [{ external_type: 'device', external_id: '12', action: 'ignore' }],
        reviewed: PREVIEW.rows.map((row) => ({ external_type: row.external_type, external_id: row.external_id })),
      }]);
      expect(previews()).toHaveLength(2);
      status = STATUS;
      await act(() => client.invalidateQueries({ queryKey: ['netbox-status'] }));
      await answered(3);
      expect(previews()[2]).toEqual({});
    });

    it('says exactly what it is about to write, with the warnings', async () => {
      await open();
      const dialog = await openApply();
      expect(dialog.getByText('Applying writes the 2 creations and updates listed here, and nothing else.')).toBeInTheDocument();
      expect(dialog.getByText('1 to create, 1 to update, 5 unchanged.')).toBeInTheDocument();
      expect(dialog.getByText('The operating system "Photon OS" is not in your catalogue, so it will be left unchanged.')).toBeInTheDocument();
      expect(dialog.queryByText(/^Sub-locations/)).not.toBeInTheDocument();
    });

    it('does not announce writes when the plan lists none', async () => {
      planned({ rows: PREVIEW.rows.filter(({ action }) => action !== 'create' && action !== 'update') });
      await open();
      const dialog = await openApply();
      expect(dialog.getByText(/^Nothing to create or update here/)).toBeInTheDocument();
      expect(dialog.queryByText(/and nothing else/)).not.toBeInTheDocument();
    });

    it('presents a large inventory as a batch and applies that batch only', async () => {
      status = { ...STATUS, review_pending: 830 };
      planned({
        counts: { ...PREVIEW.counts, create: 640, update: 310, skipped: 600 }, rows_truncated: true,
        batch: { listed: PREVIEW.rows.length, remaining: 830 }, skipped_by_reason: { unmapped_role: 600 },
      });
      await open();
      expect(screen.getByText('830 objects are still waiting for review. Automatic synchronisation is on hold until they are reviewed.')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Set aside (600)' })).toBeInTheDocument();
      await openTab(/^Ready/);
      // The titles say how much of each group this batch holds.
      expect(await screen.findByText('To create (1 / 640)')).toBeInTheDocument();
      expect(screen.getByText('To update (1 / 310)')).toBeInTheDocument();
      const dialog = await openApply();
      expect(dialog.getByText(/^This is one batch\. 830 more objects are waiting/)).toBeInTheDocument();
      fireEvent.click(dialog.getByRole('button', { name: 'Apply this batch' }));
      await waitFor(() => expect(sent('POST /netbox/sync')[0].reviewed).toHaveLength(PREVIEW.rows.length));
    });

    it('points at the mappings when no match is saved, and cannot be used', async () => {
      planned({ rows: [], counts: { ...PREVIEW.counts, create: 0, update: 0, unchanged: 0 }, saved_matches: { roles: 0, sites: 2 } });
      show();
      expect(await screen.findByText(/^No role match is saved yet/)).toBeInTheDocument();
      // Applying would import nothing and still open the automatic runs.
      expect(button('Apply')).toBeDisabled();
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
      expect(screen.queryByText('Nothing to decide.')).not.toBeInTheDocument();
      expect(button('Apply')).toBeDisabled();
      // Asked once: the person asks again.
      expect(previews()).toHaveLength(1);
    });

    it('is refused against a server that would ignore the reviewed list', async () => {
      const { batch: _batch, ...older } = PREVIEW;
      plan = () => ({ ...older, rows_truncated: true });
      await open();
      expect(screen.getByText(/^The server is older than this page/)).toBeInTheDocument();
      expect(button(/^Apply/)).toBeDisabled();
    });

    it('lists the sub-locations a run changes, once each', async () => {
      const change = { sub_item_id: null, previous_name: null, description: null, asset_count: 0, location_id: 'loc-1', location_name: 'Paris Data Center' };
      planned({
        // The row says where the asset goes, in words: never the raw key of the difference.
        rows: PREVIEW.rows.map((row) => (row.external_id === '13' ? { ...row, diffs: [{ field: 'sub_location', before: null, after: 'Salle serveurs' }] } : row)),
        sub_locations: {
          available: true,
          changes: [
            { ...change, action: 'create', external_id: '6', external_url: 'https://netbox.example/dcim/locations/6/', name: 'Salle serveurs', asset_count: 12 },
            { ...change, action: 'rename', external_id: '7', external_url: 'https://netbox.example/dcim/locations/7/', name: 'Salle B', previous_name: 'Salle A' },
            { ...change, action: 'conflict', external_id: '9', external_url: 'https://netbox.example/dcim/locations/9/', name: 'Local technique', asset_count: 1 },
          ],
        },
      });
      await open();
      await openTab(/^Ready/);
      expect(await screen.findByText(/^Sub-location: .* → Salle serveurs$/)).toBeInTheDocument();
      const dialog = await openApply();
      expect(dialog.getByText('Sub-locations (3)')).toBeInTheDocument();
      expect(dialog.getByText('New')).toBeInTheDocument();
      // A rename reads as one shared row changing, not as every asset moving.
      expect(dialog.getByText('Salle A → Salle B')).toBeInTheDocument();
      expect(dialog.getByText('Will be renamed')).toBeInTheDocument();
      expect(dialog.getByText('Name already used, will be left unchanged')).toBeInTheDocument();
      expect(dialog.getByText('12 assets')).toBeInTheDocument();
      // A shared row nobody ends up in shows no count at all.
      expect(dialog.queryByText('0 assets')).not.toBeInTheDocument();
      expect(dialog.getByRole('link', { name: 'Salle serveurs' })).toHaveAttribute('href', 'https://netbox.example/dcim/locations/6/');
    });

    it('says why sub-locations are left alone when Netbox refused its locations', async () => {
      planned({ sub_locations: { available: false, changes: [] } });
      await open();
      expect((await openApply()).getByText('Netbox did not return its locations. Sub-locations will be left unchanged.')).toBeInTheDocument();
    });

    it('says a run already goes, and follows it', async () => {
      answers['POST /netbox/sync'] = () => refuse(409, { statusCode: 409, code: 'NETBOX_SYNC_RUNNING', message: 'raw' });
      await open();
      fireEvent.click((await openApply()).getByRole('button', { name: 'Apply' }));
      expect(await screen.findByText('A synchronisation is already running.')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
  });
});
