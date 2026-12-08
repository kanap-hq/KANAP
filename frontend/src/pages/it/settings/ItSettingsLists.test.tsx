import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import ItOperationsSettingsPage from '../ItOperationsSettingsPage';
import api from '../../../api';
import i18n from '../../../i18n';
import type { ItOpsSettings } from '../../../services/itOpsSettings';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const patch = (api as unknown as { patch: ReturnType<typeof vi.fn> }).patch;

vi.mock('../../../api', () => ({ default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../NetboxSyncPage', () => ({ NetboxSyncPanel: () => <div>netbox panel</div> }));

const LOCATIONS = [{ id: 'loc-1', location_reference: 'LOC-1', name: 'Site' }];

const settings = {
  applicationCategories: [], dataClasses: [], networkSegments: [{ code: 'lan', label: 'LAN', deprecated: false }], entities: [],
  serverKinds: [], serverProviders: [], serverRoles: [], hostingTypes: [], lifecycleStates: [], interfaceProtocols: [],
  interfaceDataCategories: [], interfaceTriggerTypes: [], interfacePatterns: [], interfaceFormats: [],
  interfaceAuthModes: [], ipAddressTypes: [], accessMethods: [], incidentCategories: [], technologyFamilies: [],
  adminZones: [
    { code: 'zone_b', label: 'Zone B', deprecated: false },
    { code: 'zone_c', label: 'Zone C', deprecated: false },
    { code: 'zone_a', label: 'Zone A', deprecated: false },
  ],
  connectionTypes: [],
  domains: [
    { code: 'workgroup', label: 'Workgroup', dns_suffix: '', deprecated: false, system: true },
    { code: 'corp', label: 'Corp', dns_suffix: 'corp.example', deprecated: false, system: false, forest: 'corp.example', account_count: 1200, machine_count: 300 },
  ],
  subnets: [{ location_id: 'loc-1', cidr: '10.1.0.0/24', vlan_number: 20, network_zone: 'lan', description: 'Office', deprecated: false }],
  businessCriticalityLevels: [
    { code: 'critical', label: 'Critical', description: 'At most four hours', rank: 2, maxMtdMinutes: 240 },
    { code: 'high', label: 'High', description: 'Up to one day', rank: 1, maxMtdMinutes: null },
  ],
  cyberCriticalityLevels: [{ code: 'critical', label: 'Critical', description: 'Catastrophic consequences', rank: 1 }],
  recoveryWaves: [{ code: 'vital', label: 'Vital', description: 'Restore first', order: 1 }],
  lockedCodes: { domains: ['workgroup'] }, protectedCodes: {},
} as unknown as ItOpsSettings;

const it_ = (key: string, options?: Record<string, unknown>) => i18n.t(key, { ns: 'it', ...options }) as string;
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const sent = (id: string) => patch.mock.calls.map((call) => call[1]).filter((body) => Array.isArray(body?.[id]));

function renderPage(stored: ItOpsSettings = settings) {
  get.mockImplementation(async (url: string) => {
    if (url === '/it-ops/settings') return { data: stored };
    if (String(url).startsWith('/locations')) return { data: { items: LOCATIONS } };
    return { data: { total: 0, usage: [] } };
  });
  patch.mockImplementation(async (_url: string, body: Partial<ItOpsSettings>) => ({ data: { ...stored, ...body } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <ItOperationsSettingsPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { invalidate };
}

/** Opens a list once the settings are loaded; returns its panel. */
async function openSection(listId: string) {
  const title = await screen.findByRole('button', { name: new RegExp(`^${it_(`pages.settings.lists.${listId}.title`)}`) });
  await wait(50);
  fireEvent.click(title);
  return title.closest('.MuiAccordion-root') as HTMLElement;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** jsdom lays nothing out: each table row stands 36px under the previous one, so the keyboard sensor finds it. */
function layRowsOut() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const index = this.tagName === 'TR' && this.parentElement ? Array.from(this.parentElement.children).indexOf(this) : -1;
    const top = index < 0 ? 0 : index * 36;
    const height = index < 0 ? 0 : 36;
    return { x: 0, y: top, top, left: 0, width: 400, height, right: 400, bottom: top + height, toJSON() { return {}; } } as DOMRect;
  });
}

/** Picks the row up with Space, moves it once, and drops it. The keyboard sensor listens on the document. */
async function keyboardMove(handle: HTMLElement, arrow: 'ArrowUp' | 'ArrowDown') {
  handle.focus();
  await act(async () => { fireEvent.keyDown(handle, { key: ' ', code: 'Space' }); await tick(); });
  await act(async () => { fireEvent.keyDown(document, { key: arrow, code: arrow }); await tick(); });
  await act(async () => { fireEvent.keyDown(document, { key: ' ', code: 'Space' }); await tick(); });
}

const names = (section: HTMLElement) => within(section).getAllByRole('textbox', { name: 'Name' }).map((field) => (field as HTMLInputElement).value);

describe('The IT landscape lists on the shared editor', () => {
  // The pause of a typed text is a timer: the clock is the test's, `shouldAdvanceTime` leaves the
  // queries of Testing Library running on the wall.
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(async () => {
    vi.useRealTimers();
    get.mockReset();
    patch.mockReset();
    vi.restoreAllMocks();
    await i18n.changeLanguage('en');
  });

  it('shows the classification first, its four catalogs in business order', async () => {
    renderPage();
    const titles = ['businessCriticalityLevels', 'cyberCriticalityLevels', 'dataClasses', 'recoveryWaves', 'adminZones']
      .map((id) => it_(`pages.settings.lists.${id}.title`));
    await screen.findByRole('button', { name: new RegExp(titles[0]) });
    const nodes = [screen.getByText(it_('pages.settings.groups.classification.title')), ...titles.map((title) => screen.getByRole('button', { name: new RegExp(title) }))];
    nodes.slice(1).forEach((node, index) => expect(nodes[index].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
  });

  it('shows the shipped values in the person\'s language, and a port to specify as empty', async () => {
    await i18n.changeLanguage('fr');
    renderPage({
      ...settings,
      adminZones: [{ code: 'tier_0', label: 'Tier 0 (core of trust)', deprecated: false }],
      connectionTypes: [
        { code: 'rdp', label: 'RDP', category: 'Remote Access', typicalPorts: '3389', deprecated: false },
        { code: 'custom_tcp', label: 'Custom TCP', category: 'Generic', typicalPorts: 'specify', deprecated: false },
        { code: 'veeam', label: 'Veeam', category: 'Backup', typicalPorts: 'multiple', deprecated: false },
      ],
    } as unknown as ItOpsSettings);
    const zones = await openSection('adminZones');
    expect(within(zones).getByDisplayValue('Tier 0 (cœur de confiance)')).toBeInTheDocument();
    const types = await openSection('connectionTypes');
    expect(within(types).getByDisplayValue('Accès distant')).toBeInTheDocument();
    const ports = within(types).getByRole('textbox', { name: `${it_('pages.settings.columns.typicalPorts')} Custom TCP` }) as HTMLInputElement;
    expect(ports.value).toBe('');
    expect(within(types).getByDisplayValue('3389')).toBeInTheDocument();
    // Shipped ports in words read in the person's language, and typed back they stay shipped.
    const veeam = within(types).getByRole('textbox', { name: `${it_('pages.settings.columns.typicalPorts')} Veeam` });
    expect(veeam).toHaveValue('plusieurs');
    fireEvent.change(ports, { target: { value: 'plusieurs' } });
    fireEvent.blur(ports);
    await wait(900);
    expect(sent('connectionTypes')[sent('connectionTypes').length - 1].connectionTypes[1].typicalPorts).toBe('multiple');
  });

  it('keeps a typed connection type category under the cursor, and stores a shipped one as shipped', async () => {
    await i18n.changeLanguage('fr');
    renderPage({ ...settings, connectionTypes: [{ code: 'sql', label: 'SQL', category: 'Custom', typicalPorts: '1433', deprecated: false }] } as unknown as ItOpsSettings);
    const section = await openSection('connectionTypes');
    const category = within(section).getByDisplayValue('Custom');
    fireEvent.focus(category);
    fireEvent.change(category, { target: { value: 'Database' } });
    expect(category).toHaveValue('Database');
    fireEvent.change(category, { target: { value: 'Base de données' } });
    expect(category).toHaveValue('Base de données');
    fireEvent.blur(category);
    expect(category).toHaveValue('Base de données');
    await wait(900);
    expect(sent('connectionTypes')[sent('connectionTypes').length - 1].connectionTypes[0].category).toBe('Database');
  });

  it('sends the untouched translation again when a description retyped is refused while the name is retyped', async () => {
    await i18n.changeLanguage('fr');
    const stored = {
      ...settings,
      adminZones: [{ code: 'zone_a', label: 'Zone', description: 'Desc', deprecated: false, translations: { fr: { label: 'Zone FR', description: 'Desc FR' } } }],
    } as unknown as ItOpsSettings;
    renderPage(stored);
    let refuse: (failure: unknown) => void = () => undefined;
    patch.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    const section = await openSection('adminZones');
    const description = within(section).getByDisplayValue('Desc FR');
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'Noyau' } });
    fireEvent.blur(description);
    await waitFor(() => expect(sent('adminZones')).toHaveLength(1));
    const name = within(section).getByDisplayValue('Zone FR');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Zone Y' } });
    fireEvent.blur(name);
    await act(async () => { refuse(Object.assign(new Error('No'), { response: { status: 409, data: { message: 'Description refused.' } } })); });
    await waitFor(() => expect(sent('adminZones')).toHaveLength(2));
    const zone = sent('adminZones')[1].adminZones[0];
    expect([zone.label, zone.description, zone.translations]).toEqual(['Zone Y', 'Desc', { fr: { description: 'Desc FR' } }]);
    expect(description).toHaveValue('Desc FR');
  });

  it('says nothing of a refused description typed over since on a zone stored without one', async () => {
    renderPage();
    let refuse: (failure: unknown) => void = () => undefined;
    patch.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    const section = await openSection('adminZones');
    const description = within(section).getByRole('textbox', { name: 'Description Zone A' });
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'Core' } });
    fireEvent.blur(description);
    await waitFor(() => expect(sent('adminZones')).toHaveLength(1));
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'Core 2' } });
    await act(async () => { refuse(Object.assign(new Error('No'), { response: { status: 409, data: { message: 'Zone refused.' } } })); });
    await wait(50);
    expect(screen.queryByText('Zone refused.')).toBeNull();
    expect(screen.getAllByRole('status').some((node) => node.textContent === 'Not saved')).toBe(false);
    expect(description).toHaveValue('Core 2');
    await wait(800);
    expect(sent('adminZones')).toHaveLength(2);
    expect(sent('adminZones')[1].adminZones.find((zone: { code: string }) => zone.code === 'zone_a').description).toBe('Core 2');
  });

  it('says Not saved while a refused order shows under its list, after another list is saved', async () => {
    renderPage();
    layRowsOut();
    patch.mockImplementationOnce(async () => { throw Object.assign(new Error('No'), { response: { status: 409, data: { message: 'Order refused.' } } }); });
    const zones = await openSection('adminZones');
    await waitFor(() => expect(names(zones)).toEqual(['Zone B', 'Zone C', 'Zone A']));
    await keyboardMove(within(zones).getByRole('button', { name: 'Drag to reorder Zone A' }), 'ArrowUp');
    await waitFor(() => expect(sent('adminZones')).toHaveLength(1));
    expect(await within(zones).findByText('Order refused.')).toBeTruthy();
    await waitFor(() => expect(names(zones)).toEqual(['Zone B', 'Zone C', 'Zone A']));
    const notSaved = () => screen.getAllByRole('status').some((node) => node.textContent === 'Not saved');
    expect(notSaved()).toBe(true);
    // Another list of the page saved: the refusal still shows, the header still says so.
    const subnets = await openSection('subnets');
    const description = within(subnets).getByDisplayValue('Office');
    fireEvent.change(description, { target: { value: 'Head office' } });
    fireEvent.blur(description);
    await waitFor(() => expect(sent('subnets')).toHaveLength(1));
    await wait(100);
    expect(within(zones).getByText('Order refused.')).toBeTruthy();
    expect(notSaved()).toBe(true);
  });

  it('keeps the zones in their order after an edit, and saves a drag as shown', async () => {
    renderPage();
    layRowsOut();
    const section = await openSection('adminZones');
    await waitFor(() => expect(names(section)).toEqual(['Zone B', 'Zone C', 'Zone A']));
    fireEvent.change(within(section).getByRole('textbox', { name: 'Description Zone B' }), { target: { value: 'Identity core' } });
    await waitFor(() => expect(sent('adminZones')).toHaveLength(1));
    expect(sent('adminZones')[0].adminZones.map((zone: { code: string; description?: string }) => [zone.code, zone.description ?? null])).toEqual([
      ['zone_b', 'Identity core'], ['zone_c', null], ['zone_a', null],
    ]);
    await act(async () => { await tick(); });
    expect(names(section)).toEqual(['Zone B', 'Zone C', 'Zone A']);
    await keyboardMove(within(section).getByRole('button', { name: 'Drag to reorder Zone A' }), 'ArrowUp');
    expect(names(section)).toEqual(['Zone B', 'Zone A', 'Zone C']);
    await waitFor(() => expect(sent('adminZones')).toHaveLength(2));
    expect(sent('adminZones')[1].adminZones.map((zone: { label: string }) => zone.label)).toEqual(['Zone B', 'Zone A', 'Zone C']);
    expect(sent('adminZones')[1].adminZones[0].description).toBe('Identity core');
  });

  it('saves a reordered classification catalog alone, and refreshes what shows its levels', async () => {
    const { invalidate } = renderPage();
    layRowsOut();
    const section = await openSection('businessCriticalityLevels');
    await waitFor(() => expect(names(section)).toEqual(['Critical', 'High']));
    await keyboardMove(within(section).getByRole('button', { name: 'Drag to reorder High' }), 'ArrowUp');
    await waitFor(() => expect(sent('businessCriticalityLevels')).toHaveLength(1));
    expect(Object.keys(sent('businessCriticalityLevels')[0])).toEqual(['businessCriticalityLevels']);
    expect(sent('businessCriticalityLevels')[0].businessCriticalityLevels.map((row: { code: string }) => row.code)).toEqual(['high', 'critical']);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['application-classification-catalog'] }));
    const refreshed = invalidate.mock.calls.map((call) => call[0]?.predicate).find(Boolean);
    expect(refreshed?.({ queryKey: ['applications', 'list'] } as never)).toBe(true);
    expect(refreshed?.({ queryKey: ['connections'] } as never)).toBe(true);
    expect(refreshed?.({ queryKey: ['contracts'] } as never)).toBe(false);
  });

  it('says a wrong subnet under its column and sends the list once it is right', async () => {
    renderPage();
    const section = await openSection('subnets');
    fireEvent.click(within(section).getByRole('button', { name: /Add an item/ }));
    const cidr = (await within(section).findAllByPlaceholderText(it_('pages.settings.placeholders.cidr')))[1];
    await waitFor(() => expect(document.activeElement).toBe(cidr));
    // A row just added says nothing yet.
    expect(within(section).queryByText(it_('pages.settings.issues.cidrRequired'))).not.toBeInTheDocument();
    fireEvent.change(cidr, { target: { value: '10.2.0/24' } });
    expect(await within(section).findByText(it_('pages.settings.issues.cidrInvalid'))).toBeInTheDocument();
    // The field at fault is marked in error, its rule describes it.
    expect(cidr).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(cidr.getAttribute('aria-describedby')!)).toHaveTextContent(it_('pages.settings.issues.cidrInvalid'));
    fireEvent.change(cidr, { target: { value: '10.1.0.0/24' } });
    expect(await within(section).findByText(it_('pages.settings.issues.cidrTaken'))).toBeInTheDocument();
    fireEvent.change(cidr, { target: { value: '10.2.0.0/24' } });
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.2.0.0/24' });
    fireEvent.change(vlan, { target: { value: '20' } });
    expect(await within(section).findByText(it_('pages.settings.issues.vlanTaken', { vlan: 20 }))).toBeInTheDocument();
    fireEvent.change(vlan, { target: { value: '5000' } });
    expect(await within(section).findByText(it_('pages.settings.issues.vlanRange'))).toBeInTheDocument();
    expect(vlan).toHaveAttribute('aria-invalid', 'true');
    expect(cidr).toHaveAttribute('aria-invalid', 'false');
    await wait(900);
    expect(sent('subnets')).toHaveLength(0);
    fireEvent.change(vlan, { target: { value: '30' } });
    await wait(900);
    expect(within(section).queryByText(it_('pages.settings.issues.vlanRange'))).not.toBeInTheDocument();
    expect(vlan).toHaveAttribute('aria-invalid', 'false');
    expect(sent('subnets')).toHaveLength(1);
    expect(sent('subnets')[0].subnets[1]).toMatchObject({ location_id: 'loc-1', cidr: '10.2.0.0/24', vlan_number: 30, network_zone: 'lan' });
  });

  it('reads the usage of a subnet under its stored site and CIDR when they were just changed', async () => {
    renderPage();
    get.mockImplementation(async (url: string, options?: { params?: Record<string, string> }) => {
      if (url === '/it-ops/settings') return { data: settings };
      if (String(url).startsWith('/locations')) return { data: { items: LOCATIONS } };
      if (url === '/it-ops/settings/usage' && options?.params?.cidr === '10.1.0.0/24') return { data: { total: 4, usage: [{ record: 'assets', count: 4, listPath: '/it/assets' }] } };
      return { data: { total: 0, usage: [] } };
    });
    const section = await openSection('subnets');
    fireEvent.change(within(section).getByDisplayValue('10.1.0.0/24'), { target: { value: '10.9.0.0/24' } });
    fireEvent.click(within(section).getByRole('button', { name: 'Delete 10.9.0.0/24' }));
    expect(await screen.findByRole('button', { name: 'Stop offering' })).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/it-ops/settings/usage', { params: { list: 'subnets', location_id: 'loc-1', cidr: '10.1.0.0/24' } });
  });

  it('keeps one level offered in a catalog', async () => {
    renderPage();
    const section = await openSection('cyberCriticalityLevels');
    expect(await within(section).findByRole('checkbox', { name: 'Stop offering Critical' })).toBeDisabled();
    fireEvent.click(within(section).getByRole('button', { name: 'Delete Critical' }));
    expect(await within(section).findByText('Keep at least one value offered.')).toBeInTheDocument();
    await wait(900);
    expect(patch).not.toHaveBeenCalled();
  });

  it('takes the maximum downtime as whole minutes, and an emptied one as no limit', async () => {
    renderPage();
    const section = await openSection('businessCriticalityLevels');
    const downtime = await within(section).findByRole('spinbutton', { name: `${it_('pages.settings.columns.maxDowntime')} Critical` });
    expect((downtime as HTMLInputElement).value).toBe('240');
    fireEvent.change(downtime, { target: { value: '0' } });
    expect(await within(section).findByText(it_('pages.settings.issues.durationInvalid'))).toBeInTheDocument();
    expect(downtime).toHaveAttribute('aria-invalid', 'true');
    await wait(900);
    expect(patch).not.toHaveBeenCalled();
    fireEvent.change(downtime, { target: { value: '' } });
    await wait(900);
    expect(sent('businessCriticalityLevels')).toHaveLength(1);
    expect(sent('businessCriticalityLevels')[0].businessCriticalityLevels[0]).toMatchObject({ code: 'critical', maxMtdMinutes: null });
  });

  it('names the domain counts plainly, says where to find each value, and shows a system domain as text', async () => {
    renderPage();
    const section = await openSection('domains');
    const accounts = await within(section).findByRole('spinbutton', { name: 'Number of accounts Corp' }) as HTMLInputElement;
    expect(accounts.value).toBe('1200');
    expect(within(section).getByRole('spinbutton', { name: 'Number of computers Corp' })).toHaveValue(300);
    // Each count column keeps at least 110 px: the example stays readable.
    expect(getComputedStyle(within(section).getByText('Number of accounts').closest('th') as HTMLElement).minWidth).toBe('110px');
    fireEvent.mouseOver(within(section).getByText('Number of accounts'));
    expect((await screen.findByRole('tooltip')).textContent).toBe(it_('pages.settings.hints.accountCount'));
    fireEvent.mouseLeave(within(section).getByText('Number of accounts'));
    fireEvent.mouseOver(within(section).getByText('Forest'));
    expect(await screen.findByText(it_('pages.settings.hints.forest'))).toBeInTheDocument();
    // A system domain: its name as text, nothing to change on it.
    expect(within(section).getByText('Workgroup')).toBeInTheDocument();
    expect(within(section).queryByDisplayValue('Workgroup')).not.toBeInTheDocument();
    expect(within(section).queryByRole('checkbox', { name: 'Stop offering Workgroup' })).not.toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: 'Translate Workgroup' })).not.toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: 'Delete Workgroup' })).not.toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: `${it_('pages.settings.columns.trusts')} Corp` }));
    expect(await screen.findByText(it_('pages.settings.trusts.title', { name: 'Corp' }))).toBeInTheDocument();
  });

  it('fills the DNS suffix of a new domain from its name', async () => {
    renderPage();
    const section = await openSection('domains');
    fireEvent.click(within(section).getByRole('button', { name: /Add an item/ }));
    await waitFor(() => expect(within(section).getAllByRole('textbox', { name: 'Name' })).toHaveLength(2));
    fireEvent.change(within(section).getAllByRole('textbox', { name: 'Name' })[1], { target: { value: 'Lab Net' } });
    expect(within(section).getByRole('textbox', { name: `${it_('pages.settings.columns.dnsSuffix')} Lab Net` })).toHaveValue('labnet');
  });
});
