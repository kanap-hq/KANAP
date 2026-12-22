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
import type { ItOpsSettings } from '../../../services/itOpsSettings';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const patch = (api as unknown as { patch: ReturnType<typeof vi.fn> }).patch;

vi.mock('../../../api', () => ({ default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../NetboxSyncPage', () => ({ NetboxSyncPanel: () => <div>netbox panel</div> }));

// Every list of subnets the page hands to its editor, in render order.
const handed = vi.hoisted(() => ({ subnets: [] as Array<Array<Record<string, unknown>>> }));
vi.mock('../../../components/settings/EnumEditor', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../components/settings/EnumEditor')>();
  const Real = original.default;
  function Recording(props: React.ComponentProps<typeof Real>) {
    const rows = props.items as unknown as Array<Record<string, unknown>>;
    if (rows.some((row) => 'cidr' in row)) handed.subnets.push(rows);
    return <Real {...props} />;
  }
  return { ...original, default: Recording, EnumEditor: Recording };
});

const LOCATIONS = [{ id: 'loc-1', location_reference: 'LOC-1', name: 'Site' }];
const settings = {
  applicationCategories: [], dataClasses: [], networkSegments: [{ code: 'lan', label: 'LAN', deprecated: false }], entities: [],
  serverKinds: [], serverProviders: [], serverRoles: [], hostingTypes: [], lifecycleStates: [], interfaceProtocols: [],
  interfaceTypes: [], interfaceDataCategories: [], interfaceTriggerTypes: [], interfacePatterns: [], interfaceFormats: [],
  interfaceAuthModes: [], ipAddressTypes: [], accessMethods: [], incidentCategories: [], technologyFamilies: [],
  adminZones: [], connectionTypes: [], domains: [],
  subnets: [{ location_id: 'loc-1', cidr: '10.1.0.0/24', vlan_number: 20, network_zone: 'lan', description: 'Office', deprecated: false }],
  businessCriticalityLevels: [], cyberCriticalityLevels: [], recoveryWaves: [],
  lockedCodes: {}, protectedCodes: {},
} as unknown as ItOpsSettings;

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** Runs `step` outside `act`, as a keystroke or a server answer in the browser: React renders it on its own schedule. */
async function outsideAct(step: () => void) {
  const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = scope.IS_REACT_ACT_ENVIRONMENT;
  scope.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    step();
    await Promise.resolve();
    await Promise.resolve();
  } finally {
    scope.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}

function typeInto(field: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('A save answered while another field of the list is typed', () => {
  // The pause of a typed text is a timer: the clock is the test's, `shouldAdvanceTime` leaves the
  // queries of Testing Library running on the wall.
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    get.mockReset();
    patch.mockReset();
    handed.subnets.length = 0;
  });

  /** The page with its stored settings; every PATCH waits for `answer()`, which replies to the latest one. */
  async function openSubnets(stored: ItOpsSettings = settings) {
    get.mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: stored };
      if (String(url).startsWith('/locations')) return { data: { items: LOCATIONS } };
      return { data: { total: 0, usage: [] } };
    });
    // `answer(storedForm)` replies with the rows as the server stores them (by default, as sent).
    const server = { answer: (_storedForm?: (body: any) => any) => undefined as void, refuse: (_failure: unknown) => undefined as void };
    patch.mockImplementation((_url: string, body: Partial<ItOpsSettings>) => new Promise((resolve, reject) => {
      server.answer = (storedForm = (sent) => sent) => resolve({ data: { ...stored, ...storedForm(body) } });
      server.refuse = reject;
    }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <KanapDialogProvider>
              <ItOperationsSettingsPage />
            </KanapDialogProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const title = await screen.findByRole('button', { name: /^Subnets/ });
    await wait(50);
    fireEvent.click(title);
    return {
      section: title.closest('.MuiAccordion-root') as HTMLElement,
      answer: (storedForm?: (body: any) => any) => server.answer(storedForm),
      refuse: (failure: unknown) => server.refuse(failure),
      queryClient,
    };
  }

  const vlanOf = (call: number) => (patch.mock.calls[call][1] as { subnets: Array<{ vlan_number: unknown }> }).subnets[0].vlan_number;

  it('sends a VLAN typed while the CIDR left before is on its way once, after its pause', async () => {
    const { section, answer } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.3.0.0/24' }) as HTMLInputElement;
    fireEvent.focus(vlan);
    fireEvent.change(vlan, { target: { value: '1' } });
    await act(async () => { answer(); });
    await wait(100);
    fireEvent.change(vlan, { target: { value: '12' } });
    await wait(100);
    fireEvent.change(vlan, { target: { value: '125' } });
    await wait(800);
    await act(async () => { answer(); });
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    expect(vlanOf(1)).toBe(125);
    expect(vlan.value).toBe('125');
  });

  it('puts the refused CIDR back and keeps the VLAN typed meanwhile, which goes with the stored CIDR', async () => {
    const { section } = await openSubnets();
    // The server refuses every save with this CIDR (a CIDR it takes for invalid or taken).
    patch.mockImplementation(async (_url: string, body: Partial<ItOpsSettings>) => {
      if ((body.subnets ?? []).some((row) => row.cidr === '10.3.0.0/24')) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        throw Object.assign(new Error('Bad Request'), { response: { status: 400, data: { message: 'CIDR refused.' } } });
      }
      return { data: { ...settings, ...body } };
    });
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.3.0.0/24' }) as HTMLInputElement;
    fireEvent.focus(vlan);
    fireEvent.change(vlan, { target: { value: '125' } });
    await wait(400);
    expect(within(section).getByDisplayValue('10.1.0.0/24')).toBeTruthy();
    expect(vlan.value).toBe('125');
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(1);
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    const second = (patch.mock.calls[1][1] as { subnets: Array<{ cidr: string; vlan_number: unknown }> }).subnets[0];
    expect([second.cidr, second.vlan_number]).toEqual(['10.1.0.0/24', 125]);
    expect(vlan.value).toBe('125');
  });

  it('shows the stored subnets again when the CIDR is refused and nothing was typed since', async () => {
    const { section, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(Object.assign(new Error('Bad Request'), { response: { status: 400, data: { message: 'CIDR refused.' } } })); });
    await wait(800);
    expect(within(section).getByDisplayValue('10.1.0.0/24')).toBeTruthy();
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(1);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  /** The reasons written under the cells (the list reads them out apart, out of sight). */
  const shownReasons = (scope: HTMLElement, text: string) => within(scope).queryAllByText(text).filter((node) => !node.closest('[role="alert"]'));
  const refusal = (message: string, status = 400) => Object.assign(new Error(message), { response: { status, data: { message } } });
  const describedText = (field: HTMLElement) => (field.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');

  it('marks the refused cell and ties it to the reason, under the cell', async () => {
    const { section, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('CIDR refused.')); });
    await wait(50);
    const back = within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' });
    expect(back).toHaveValue('10.1.0.0/24');
    expect(back.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(back)).toContain('CIDR refused.');
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(1);
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.1.0.0/24' });
    expect(vlan.getAttribute('aria-invalid')).not.toBe('true');
  });

  it('keeps the mark and the reason while another cell is saved, and drops them once the cell is changed', async () => {
    const { section, answer, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('CIDR refused.')); });
    await wait(50);
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.1.0.0/24' });
    fireEvent.change(vlan, { target: { value: '21' } });
    fireEvent.blur(vlan);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    await act(async () => { answer(); });
    await wait(50);
    const back = within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' });
    expect(back.getAttribute('aria-invalid')).toBe('true');
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(1);
    fireEvent.change(back, { target: { value: '10.4.0.0/24' } });
    await wait(50);
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.4.0.0/24' }).getAttribute('aria-invalid')).not.toBe('true');
    expect(within(section).queryByText('CIDR refused.')).toBeNull();
  });

  it('marks two refused cells, each with its own reason written once', async () => {
    const { section, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('CIDR refused.')); });
    await wait(50);
    const description = within(section).getByDisplayValue('Office');
    fireEvent.change(description, { target: { value: 'Head office' } });
    fireEvent.blur(description);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    await act(async () => { refuse(refusal('Description refused.')); });
    await wait(50);
    const back = within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' });
    const office = within(section).getByDisplayValue('Office');
    expect(back.getAttribute('aria-invalid')).toBe('true');
    expect(office.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(back)).toContain('CIDR refused.');
    expect(describedText(office)).toContain('Description refused.');
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(1);
    expect(shownReasons(section, 'Description refused.')).toHaveLength(1);
  });

  const twoSubnets = {
    ...settings,
    networkSegments: [...settings.networkSegments, { code: 'dmz', label: 'DMZ', deprecated: false }],
    subnets: [
      ...settings.subnets,
      { location_id: 'loc-1', cidr: '10.2.0.0/24', vlan_number: 30, network_zone: 'lan', description: 'Lab', deprecated: false },
    ],
  } as unknown as ItOpsSettings;

  /** Types `text` at the end of the focused field one key at a time, as a person does. */
  async function typeKeys(field: HTMLInputElement, text: string) {
    for (const key of text) {
      fireEvent.change(field, { target: { value: field.value + key } });
      await wait(110);
    }
  }

  async function refuseCidrOfFirstRow(section: HTMLElement, refuse: (failure: unknown) => void) {
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(50);
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' }).getAttribute('aria-invalid')).toBe('true');
  }

  it('puts back a description refused after its pause while the field keeps the focus and another refusal stands', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    const lab = within(section).getByDisplayValue('Lab') as HTMLInputElement;
    fireEvent.focus(lab);
    await typeKeys(lab, ' x');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    const sent = (patch.mock.calls[1][1] as { subnets: Array<{ cidr: string; description: string }> }).subnets;
    expect(sent.map((row) => [row.cidr, row.description])).toEqual([['10.1.0.0/24', 'Office'], ['10.2.0.0/24', 'Lab x']]);
    await act(async () => { refuse(refusal('Description refused.', 409)); });
    await wait(50);
    expect(lab.value).toBe('Lab');
    expect(lab.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(lab)).toContain('Description refused.');
    expect(shownReasons(section, 'Description refused.')).toHaveLength(1);
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' }).getAttribute('aria-invalid')).toBe('true');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
  });

  it('puts back a description refused after its pause while the field keeps the focus, with no other refusal', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    const lab = within(section).getByDisplayValue('Lab') as HTMLInputElement;
    fireEvent.focus(lab);
    await typeKeys(lab, ' x');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(1);
    await act(async () => { refuse(refusal('Description refused.', 409)); });
    await wait(50);
    expect(lab.value).toBe('Lab');
    expect(lab.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(lab)).toContain('Description refused.');
  });

  it('puts back a description refused after its pause in the row whose CIDR was refused before', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    const office = within(section).getByDisplayValue('Office') as HTMLInputElement;
    fireEvent.focus(office);
    await typeKeys(office, ' x');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    await act(async () => { refuse(refusal('Description refused.', 409)); });
    await wait(50);
    expect(office.value).toBe('Office');
    expect(office.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(office)).toContain('Description refused.');
    expect(describedText(within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' }))).toContain('CIDR refused.');
  });

  it('puts back a refused box and a refused zone of another row while another refusal stands', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    const retired = within(section).getByRole('checkbox', { name: /10\.2\.0\.0\/24$/ }) as HTMLInputElement;
    fireEvent.click(retired);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    await act(async () => { refuse(refusal('Box refused.', 409)); });
    await wait(50);
    expect(retired.checked).toBe(false);
    expect(retired.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(retired)).toContain('Box refused.');
    const zone = within(section).getAllByRole('combobox').find((box) => /zone/i.test(box.getAttribute('aria-label') ?? '') && /10\.2\.0\.0\/24$/.test(box.getAttribute('aria-label') ?? ''))!;
    fireEvent.mouseDown(zone);
    fireEvent.click(await screen.findByRole('option', { name: 'DMZ' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(3));
    await act(async () => { refuse(refusal('Zone refused.', 409)); });
    await wait(50);
    expect(zone.textContent).toBe('LAN');
    expect(zone.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(zone)).toContain('Zone refused.');
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' }).getAttribute('aria-invalid')).toBe('true');
  });

  // The server stores a description without its outer spaces.
  const trimmed = (body: any) => ({ ...body, subnets: body.subnets.map((row: any) => ({ ...row, description: row.description.trim() })) });
  const descriptionsSent = (call: number) => (patch.mock.calls[call][1] as { subnets: Array<{ description: string }> }).subnets.map((row) => row.description);

  it('keeps the text under the cursor when the save answered stores it in another form, until the field is left', async () => {
    const { section, answer } = await openSubnets(twoSubnets);
    const lab = within(section).getByDisplayValue('Lab') as HTMLInputElement;
    fireEvent.focus(lab);
    await typeKeys(lab, ' ');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(descriptionsSent(0)).toEqual(['Office', 'Lab ']);
    await act(async () => { answer(trimmed); });
    await wait(50);
    expect(lab.value).toBe('Lab ');
    await typeKeys(lab, 'x');
    expect(lab.value).toBe('Lab x');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    expect(descriptionsSent(1)).toEqual(['Office', 'Lab x']);
    await act(async () => { answer(trimmed); });
    await wait(50);
    expect(lab.value).toBe('Lab x');
  });

  it('shows the stored form of a text answered while the cursor stayed once the field is left', async () => {
    const { section, answer } = await openSubnets(twoSubnets);
    const lab = within(section).getByDisplayValue('Lab') as HTMLInputElement;
    fireEvent.focus(lab);
    await typeKeys(lab, ' ');
    await wait(800);
    await act(async () => { answer(trimmed); });
    await wait(50);
    expect(lab.value).toBe('Lab ');
    fireEvent.blur(lab);
    await wait(50);
    expect(lab.value).toBe('Lab');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('keeps the text typed since when the answer of an earlier save of the same cell comes back', async () => {
    const { section, answer } = await openSubnets(twoSubnets);
    const lab = within(section).getByDisplayValue('Lab') as HTMLInputElement;
    fireEvent.focus(lab);
    await typeKeys(lab, ' ');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(1);
    await typeKeys(lab, 'x');
    await act(async () => { answer(trimmed); });
    await wait(50);
    expect(lab.value).toBe('Lab x');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    expect(descriptionsSent(1)).toEqual(['Office', 'Lab x']);
    expect(lab.value).toBe('Lab x');
  });

  it('keeps the text under the cursor when the list is loaded again while it is typed, or as stored once its save is answered', async () => {
    const { section, answer, queryClient } = await openSubnets(twoSubnets);
    const lab = within(section).getByDisplayValue('Lab') as HTMLInputElement;
    fireEvent.focus(lab);
    await typeKeys(lab, ' ');
    // Someone else renamed the first row meanwhile: the list loaded again says so.
    const elsewhere = { ...twoSubnets, subnets: [{ ...twoSubnets.subnets[0], description: 'Head office' }, twoSubnets.subnets[1]] } as unknown as ItOpsSettings;
    get.mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: elsewhere };
      if (String(url).startsWith('/locations')) return { data: { items: LOCATIONS } };
      return { data: { total: 0, usage: [] } };
    });
    await act(async () => { await queryClient.refetchQueries({ queryKey: ['it-ops-settings'] }); });
    await wait(50);
    expect(lab.value).toBe('Lab ');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(1);
    await act(async () => { answer(trimmed); });
    await wait(50);
    expect(lab.value).toBe('Lab ');
    // Loaded again once the save is answered: the list as the save stored it.
    const answered = { ...twoSubnets, ...trimmed(patch.mock.calls[0][1]) } as ItOpsSettings;
    get.mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: answered };
      if (String(url).startsWith('/locations')) return { data: { items: LOCATIONS } };
      return { data: { total: 0, usage: [] } };
    });
    await act(async () => { await queryClient.refetchQueries({ queryKey: ['it-ops-settings'] }); });
    await wait(50);
    expect(lab.isConnected).toBe(true);
    expect(lab.value).toBe('Lab ');
    await typeKeys(lab, 'x');
    expect(lab.value).toBe('Lab x');
  });

  it('says nothing of a refused value typed over since, and sends the value typed since', async () => {
    const { section, answer, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24') as HTMLInputElement;
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    fireEvent.focus(cidr);
    fireEvent.change(cidr, { target: { value: '10.4.0.0/24' } });
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(50);
    expect(within(section).queryByText('CIDR refused.')).toBeNull();
    expect(cidr.value).toBe('10.4.0.0/24');
    expect(cidr.getAttribute('aria-invalid')).not.toBe('true');
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    expect((patch.mock.calls[1][1] as { subnets: Array<{ cidr: string }> }).subnets[0].cidr).toBe('10.4.0.0/24');
    await act(async () => { answer(); });
    await wait(50);
    expect(within(section).queryByText('CIDR refused.')).toBeNull();
    expect(cidr.value).toBe('10.4.0.0/24');
  });

  it('never says Saved when a refused value was typed over since with a value that cannot go', async () => {
    const { section, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24') as HTMLInputElement;
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    fireEvent.focus(cidr);
    fireEvent.change(cidr, { target: { value: '10.3' } });
    const shown: string[] = [];
    const observer = new MutationObserver(() => shown.push(screen.getByRole('status').textContent ?? ''));
    observer.observe(screen.getByRole('status'), { childList: true, characterData: true, subtree: true });
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(900);
    observer.disconnect();
    shown.push(screen.getByRole('status').textContent ?? '');
    expect(patch).toHaveBeenCalledTimes(1);
    expect(within(section).queryByText('CIDR refused.')).toBeNull();
    expect(shown).not.toContain('Saved');
  });

  it('writes the reason under every cell a refusal marks, read out once', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    const office = within(section).getByDisplayValue('Office') as HTMLInputElement;
    const lab = within(section).getByDisplayValue('Lab') as HTMLInputElement;
    fireEvent.change(office, { target: { value: 'Head office' } });
    fireEvent.change(lab, { target: { value: 'Lab 2' } });
    fireEvent.blur(lab);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('Descriptions refused.', 409)); });
    await wait(50);
    const ids = (field: HTMLElement) => (field.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    for (const field of [office, lab]) {
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(ids(field).length).toBeGreaterThan(0);
      for (const id of ids(field)) expect(document.getElementById(id)).not.toBeNull();
      expect(describedText(field)).toContain('Descriptions refused.');
    }
    expect(shownReasons(section, 'Descriptions refused.')).toHaveLength(2);
    expect(screen.getAllByRole('alert').filter((one) => one.textContent === 'Descriptions refused.')).toHaveLength(1);
    // The first cell corrected: the other one keeps its reason, which is not read out again.
    fireEvent.change(office, { target: { value: 'Office 2' } });
    await wait(50);
    expect(shownReasons(section, 'Descriptions refused.')).toHaveLength(1);
    expect(screen.queryAllByRole('alert').filter((one) => one.textContent === 'Descriptions refused.')).toHaveLength(0);
    expect(describedText(lab)).toContain('Descriptions refused.');
  });

  it('reads out the refusal of a row a long list does not render, once, also when the row comes back into view', async () => {
    const many = {
      ...settings,
      subnets: Array.from({ length: 30 }, (_, index) => ({ location_id: 'loc-1', cidr: `10.${index + 1}.0.0/24`, vlan_number: index + 1, network_zone: 'lan', description: `Net ${index + 1}`, deprecated: false })),
    } as unknown as ItOpsSettings;
    const { section, refuse } = await openSubnets(many);
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.99.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    // The first rows scrolled out of view.
    const box = section.querySelector('.MuiTableContainer-root') as HTMLElement;
    box.scrollTop = 900;
    fireEvent.scroll(box);
    await wait(50);
    expect(within(section).queryByDisplayValue('10.99.0.0/24')).toBeNull();
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(50);
    const alerts = () => screen.queryAllByRole('alert').filter((one) => one.textContent === 'CIDR refused.');
    expect(alerts()).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Not saved');
    const first = alerts()[0];
    // Back into view: the cell shows its reason, the announcement is the same one.
    box.scrollTop = 0;
    fireEvent.scroll(box);
    await wait(50);
    const back = within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' });
    expect(describedText(back)).toContain('CIDR refused.');
    expect(alerts()).toEqual([first]);
  });

  it('reads out a second refusal with the same reason as one still marked, without reading the first again', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    const alerts = () => screen.queryAllByRole('alert').filter((one) => one.textContent === 'CIDR refused.');
    expect(alerts()).toHaveLength(1);
    const first = alerts()[0];
    const second = within(section).getByDisplayValue('10.2.0.0/24');
    fireEvent.change(second, { target: { value: '10.5.0.0/24' } });
    fireEvent.blur(second);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(50);
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.2.0.0/24' }).getAttribute('aria-invalid')).toBe('true');
    // One announcement per refusal: the first stays as it was, the second is a node of its own.
    expect(alerts()).toHaveLength(2);
    expect(alerts()[0]).toBe(first);
  });

  it('keeps a row added and still empty, with the cursor, when a save is refused', async () => {
    const { section, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    fireEvent.click(within(section).getByRole('button', { name: 'Add an item' }));
    await wait(50);
    const cidrs = () => within(section).getAllByRole('textbox', { name: /^CIDR/ }) as HTMLInputElement[];
    expect(cidrs()).toHaveLength(2);
    const blank = cidrs()[1];
    expect(document.activeElement).toBe(blank);
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(50);
    expect(cidrs().map((field) => field.value)).toEqual(['10.1.0.0/24', '']);
    expect(document.activeElement).toBe(cidrs()[1]);
  });

  const header = () => screen.getByRole('status');

  const fold = async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Subnets/ }));
    await wait(600);
  };

  it('does not say Not saved while the section of a marked cell is folded, and says it again once it is open', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    expect(header()).toHaveTextContent('Not saved');
    await fold();
    expect(header()).not.toHaveTextContent('Not saved');
    await fold();
    expect(header()).toHaveTextContent('Not saved');
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' }).getAttribute('aria-invalid')).toBe('true');
  });

  it('does not say Not saved while the section of a reason under its list is folded, and says it again once it is open', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('Server down.', 500)); });
    await wait(50);
    expect(header()).toHaveTextContent('Not saved');
    await fold();
    expect(header()).not.toHaveTextContent('Not saved');
    await fold();
    expect(header()).toHaveTextContent('Not saved');
  });

  const subnetsOpen = () => screen.getByRole('button', { name: /^Subnets/ }).getAttribute('aria-expanded') === 'true';

  it('opens a folded section when a refusal comes for it, reads it out once and says Not saved', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await fold();
    expect(subnetsOpen()).toBe(false);
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(600);
    expect(subnetsOpen()).toBe(true);
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' }).getAttribute('aria-invalid')).toBe('true');
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(1);
    expect(screen.getAllByRole('alert').filter((one) => one.textContent === 'CIDR refused.')).toHaveLength(1);
    expect(header()).toHaveTextContent('Not saved');
    // Folded again by the person: the refusal says nothing more, and again once open.
    await fold();
    expect(header()).not.toHaveTextContent('Not saved');
    await fold();
    expect(header()).toHaveTextContent('Not saved');
  });

  it('opens a folded section when its whole list is refused, says it under the list once and says Not saved', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await fold();
    expect(subnetsOpen()).toBe(false);
    await act(async () => { refuse(refusal('Server down.', 500)); });
    await wait(600);
    expect(subnetsOpen()).toBe(true);
    expect(shownReasons(section, 'Failed to update settings')).toHaveLength(1);
    expect(screen.queryAllByRole('alert').filter((one) => one.textContent === 'Failed to update settings')).toHaveLength(1);
    expect(header()).toHaveTextContent('Not saved');
  });

  it('keeps a section folded by the person after a whole-list refusal, with nothing in the header, when the page renders again', async () => {
    const { section, refuse, queryClient } = await openSubnets(twoSubnets);
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('Server down.', 500)); });
    await wait(50);
    expect(header()).toHaveTextContent('Not saved');
    await fold();
    expect(subnetsOpen()).toBe(false);
    await act(async () => { await queryClient.refetchQueries({ queryKey: ['it-ops-settings'] }); });
    await wait(600);
    expect(subnetsOpen()).toBe(false);
    expect(header().textContent).toBe('');
  });

  it('opens the folded section of a list refused while the other tab shows, for the return to the lists', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await fold();
    fireEvent.click(screen.getByRole('tab', { name: 'Netbox' }));
    await screen.findByText('netbox panel');
    await act(async () => { refuse(refusal('CIDR refused.', 409)); });
    await wait(50);
    expect(screen.getByRole('tab', { name: 'Netbox', selected: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }));
    await wait(600);
    expect(subnetsOpen()).toBe(true);
    expect(within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' }).getAttribute('aria-invalid')).toBe('true');
    expect(header()).toHaveTextContent('Not saved');
  });

  it('says Not saved while a refused cell stays marked, after another cell is saved, until the cell is accepted', async () => {
    const { section, answer, refuse } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    expect(header()).toHaveTextContent('Not saved');
    const lab = within(section).getByDisplayValue('Lab');
    fireEvent.change(lab, { target: { value: 'Lab 2' } });
    fireEvent.blur(lab);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(header()).toHaveTextContent('Saving…');
    await act(async () => { answer(); });
    await wait(50);
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(1);
    expect(header()).toHaveTextContent('Not saved');
    await wait(1600);
    expect(header()).toHaveTextContent('Not saved');
    const cidr = within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' });
    fireEvent.change(cidr, { target: { value: '10.4.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(3));
    await act(async () => { answer(); });
    await wait(50);
    expect(within(section).queryByText('CIDR refused.')).toBeNull();
    expect(header()).toHaveTextContent('Saved');
  });

  const notSaved = () => screen.queryAllByRole('status').some((node) => node.textContent === 'Not saved');

  it('no longer says Not saved once the list loaded again has other rows, which no mark names', async () => {
    const { section, refuse, queryClient } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    expect(notSaved()).toBe(true);
    const elsewhere = { ...twoSubnets, subnets: [{ ...twoSubnets.subnets[0], cidr: '10.8.0.0/24' }, twoSubnets.subnets[1]] } as unknown as ItOpsSettings;
    get.mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: elsewhere };
      if (String(url).startsWith('/locations')) return { data: { items: LOCATIONS } };
      return { data: { total: 0, usage: [] } };
    });
    await act(async () => { await queryClient.refetchQueries({ queryKey: ['it-ops-settings'] }); });
    await wait(50);
    expect(within(section).getByDisplayValue('10.8.0.0/24')).toBeTruthy();
    expect(shownReasons(section, 'CIDR refused.')).toHaveLength(0);
    expect(notSaved()).toBe(false);
  });

  it('says Not saved while the lists tab shows a refusal, not on the other tab', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    await refuseCidrOfFirstRow(section, refuse);
    expect(notSaved()).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Netbox' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Netbox', selected: true })).toBeTruthy());
    expect(notSaved()).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Lists', selected: true })).toBeTruthy());
    expect(notSaved()).toBe(true);
  });

  it('says Not saved while a refusal of the whole list shows under it, a change typed back included', async () => {
    const { section, refuse } = await openSubnets(twoSubnets);
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('Server down.', 500)); });
    await wait(50);
    expect(within(section).getByText('Failed to update settings')).toBeTruthy();
    expect(header()).toHaveTextContent('Not saved');
    // A change of the list typed back to what is stored before its pause: nothing goes, the reason stays.
    const lab = within(section).getByDisplayValue('Lab');
    fireEvent.change(lab, { target: { value: 'Lab x' } });
    fireEvent.change(lab, { target: { value: 'Lab' } });
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(within(section).getByText('Failed to update settings')).toBeTruthy();
    expect(header()).toHaveTextContent('Not saved');
  });

  it('says a refusal of the whole save under the list, marks no cell, and drops it at the next save that goes through', async () => {
    const { section, answer, refuse } = await openSubnets();
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await act(async () => { refuse(refusal('Server failure.', 500)); });
    await wait(50);
    const back = within(section).getByRole('textbox', { name: 'CIDR 10.1.0.0/24' });
    expect(back.getAttribute('aria-invalid')).not.toBe('true');
    expect(within(section).getByText('Failed to update settings')).toBeTruthy();
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.1.0.0/24' });
    fireEvent.change(vlan, { target: { value: '21' } });
    await wait(50);
    expect(within(section).getByText('Failed to update settings')).toBeTruthy();
    fireEvent.blur(vlan);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    await act(async () => { answer(); });
    await wait(50);
    expect(within(section).queryByText('Failed to update settings')).toBeNull();
  });

  it('sends the stored VLAN again when it is typed back while the VLAN before is on its way', async () => {
    const { section, answer } = await openSubnets();
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.1.0.0/24' }) as HTMLInputElement;
    fireEvent.focus(vlan);
    fireEvent.change(vlan, { target: { value: '21' } });
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(vlanOf(0)).toBe(21);
    fireEvent.change(vlan, { target: { value: '20' } });
    await act(async () => { answer(); });
    await wait(800);
    expect(patch).toHaveBeenCalledTimes(2);
    expect(vlanOf(1)).toBe(20);
    expect(vlan.value).toBe('20');
  });

  it('never hands the editor rows older than the value just typed', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/it-ops/settings') return { data: settings };
      if (String(url).startsWith('/locations')) return { data: { items: LOCATIONS } };
      return { data: { total: 0, usage: [] } };
    });
    let answer: () => void = () => undefined;
    patch.mockImplementation((_url: string, body: Partial<ItOpsSettings>) => new Promise((resolve) => {
      answer = () => resolve({ data: { ...settings, ...body } });
    }));
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <KanapDialogProvider>
              <ItOperationsSettingsPage />
            </KanapDialogProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const title = await screen.findByRole('button', { name: /^Subnets/ });
    await wait(50);
    fireEvent.click(title);
    const section = title.closest('.MuiAccordion-root') as HTMLElement;
    // The CIDR is corrected and left: its save goes and waits for the server.
    const cidr = within(section).getByDisplayValue('10.1.0.0/24');
    fireEvent.change(cidr, { target: { value: '10.3.0.0/24' } });
    fireEvent.blur(cidr);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    // The VLAN is typed, and the CIDR's answer arrives before React has rendered the keystroke.
    const vlan = within(section).getByRole('spinbutton', { name: 'VLAN 10.3.0.0/24' }) as HTMLInputElement;
    fireEvent.focus(vlan);
    const from = handed.subnets.length;
    await outsideAct(() => typeInto(vlan, '7'));
    await outsideAct(() => answer());
    await wait(50);
    const after = handed.subnets.slice(from);
    expect(after.length).toBeGreaterThan(0);
    expect(after.map((rows) => rows[0].vlan_number)).toEqual(after.map(() => 7));
    expect(vlan.value).toBe('7');
  });
});
