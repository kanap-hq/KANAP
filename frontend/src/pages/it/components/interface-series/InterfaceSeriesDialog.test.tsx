import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceSeriesDialog from './InterfaceSeriesDialog';
import { newIdempotencyKey } from './seriesDraft';

const get = vi.fn();
const post = vi.fn();
vi.mock('../../../../api', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock('../../../../api/client', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));
vi.mock('../../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ labelFor: (_field: string, code?: string | null) => ({ scheduled: 'Scheduled', event: 'On event' } as Record<string, string>)[code ?? ''] ?? '' }),
}));

// Real UUIDs (version 4 form), as the server reads and answers them.
const id = (n: number) => `6f1c2a3e-4b5d-4e6f-8a7b-${String(n).padStart(12, '0')}`;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const APP = { dpi: id(1), labo: id(2), pharma: id(3), radio: id(4), eai: id(5) };
const MODEL = id(10);
const INT12 = id(12);
const LEGS = [
  { id: id(21), leg_type: 'extract', from_role: 'source', to_role: 'middleware', order_index: 0 },
  { id: id(22), leg_type: 'transform', from_role: 'middleware', to_role: 'middleware', order_index: 1 },
  { id: id(23), leg_type: 'load', from_role: 'middleware', to_role: 'target', order_index: 2 },
];
const deployment = (n: number, application: string, environment: string) => ({
  id: id(n), application_id: application, environment, name: null, companies: [], shared: true, alone: true,
});
const DEP = {
  dpiProd: deployment(31, APP.dpi, 'prod'), dpiQa: deployment(32, APP.dpi, 'qa'), eaiProd: deployment(33, APP.eai, 'prod'), eaiQa: deployment(34, APP.eai, 'qa'),
  laboProd: deployment(35, APP.labo, 'prod'), pharmaProd: deployment(36, APP.pharma, 'prod'), pharmaQa: deployment(37, APP.pharma, 'qa'), radioProd: deployment(38, APP.radio, 'prod'),
};
const NAMES: Record<string, string> = { [APP.dpi]: 'DPI', [APP.eai]: 'EAI', [APP.labo]: 'Labo' };
const usage = (n: number, instance: number, leg: number, environment: string, source: typeof DEP.dpiProd, target: typeof DEP.dpiProd) => ({
  id: id(n), interface_instance_id: id(instance), interface_leg_id: LEGS[leg].id, environment, status: 'active', shared_config_id: null, shared_leg_name: null,
  leg_type: LEGS[leg].leg_type, source_application_name: NAMES[source.application_id], target_application_name: NAMES[target.application_id],
  source_environment: source.environment, target_environment: target.environment, source_deployment: source, target_deployment: target,
  cross_environment: false, outside_interface_instance_environment: false,
});
const instance = (n: number, name: string | null, environment: string, usages: ReturnType<typeof usage>[]) => ({
  id: id(n), name, environment, lifecycle: 'active', usages, covered_legs: usages.length, total_legs: 3, continuity: 'incomplete',
  restriction: [], effective_companies: [],
});
// The model, read with `include=instances,legs`: DPI → Labo through EAI, a Nord production instance and a QA one without loading.
const NORD = instance(41, 'Nord', 'prod', [usage(51, 41, 0, 'prod', DEP.dpiProd, DEP.eaiProd), usage(52, 41, 2, 'prod', DEP.eaiProd, DEP.laboProd)]);
const QA = instance(42, null, 'qa', [usage(53, 42, 0, 'qa', DEP.dpiQa, DEP.eaiQa)]);
const READ = {
  id: MODEL, interface_reference: 'INT-10', name: 'DPI → Labo', source_application_id: APP.dpi, target_application_id: APP.labo,
  source_application_name: 'DPI', target_application_name: 'Labo', integration_route_type: 'via_middleware', middleware_application_ids: [APP.eai],
  legs: LEGS, instances: [NORD, QA], unassigned_bindings: [],
};
const APPLICATIONS = [
  { id: APP.dpi, name: 'DPI' }, { id: APP.labo, name: 'Labo' }, { id: APP.pharma, name: 'Pharma' }, { id: APP.radio, name: 'Radio' },
  ...Array.from({ length: 50 }, (_, k) => ({ id: id(100 + k), name: `Store ${String(k).padStart(2, '0')}` })),
];
// The kept application's interfaces (one entry per interface and environment): the model and DPI → Pharma through EAI.
const BY_APPLICATION = [
  { id: MODEL, interface_reference: 'INT-10', name: 'DPI → Labo', source_application_id: APP.dpi, target_application_id: APP.labo, middleware_application_ids: [APP.eai] },
  { id: INT12, interface_reference: 'INT-12', name: 'DPI → Pharma', source_application_id: APP.dpi, target_application_id: APP.pharma, middleware_application_ids: [APP.eai] },
  { id: INT12, interface_reference: 'INT-12', name: 'DPI → Pharma', source_application_id: APP.dpi, target_application_id: APP.pharma, middleware_application_ids: [APP.eai] },
];

function serve(read: object = READ) {
  get.mockImplementation(async (url: string) => {
    if (url === `/interfaces/${MODEL}`) return { data: read };
    if (url === '/applications') return { data: { items: APPLICATIONS } };
    if (url === `/interfaces/by-application/${APP.dpi}`) return { data: { items: BY_APPLICATION } };
    if (url === `/applications/${APP.pharma}/deployments`) return { data: [DEP.pharmaProd, DEP.pharmaQa] };
    if (url === `/applications/${APP.radio}/deployments`) return { data: [DEP.radioProd] };
    return { data: [] };
  });
}

const onClose = vi.fn();
const onApplied = vi.fn();
function renderDialog() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <InterfaceSeriesDialog interfaceId={MODEL} onClose={onClose} onApplied={onApplied} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const pick = async (combobox: string, option: string | RegExp) => {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: combobox }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
async function chooseApplications(...names: string[]) {
  fireEvent.click(await screen.findByRole('radio', { name: 'Feeds several targets' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Applications on the other side' }));
  for (const name of names) fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${name}$`) }));
  // The list closes on Escape, the dialog stays.
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}
/** Pharma completes INT-12, Radio is created with a business code; every deployment chosen, sharing on. */
async function compose() {
  renderDialog();
  await chooseApplications('Pharma', 'Radio');
  await pick('Interface DPI → Pharma', 'INT-12 · DPI → Pharma');
  await pick('Deployment of Pharma for Prod · Nord', 'Prod');
  await pick('Deployment of Pharma for QA', 'QA');
  await pick('Deployment of Radio for Prod · Nord', 'Prod');
  const others = screen.getAllByRole('button', { name: 'See other environments' });
  fireEvent.click(others[others.length - 1]);
  await pick('Deployment of Radio for QA', 'Prod');
  fireEvent.change(screen.getByRole('textbox', { name: 'Business code of DPI → Radio' }), { target: { value: 'RAD-1' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Share the common leg' }));
}

const binding = (leg: string, source: string, target: string, flags: Partial<Record<'cross_environment' | 'outside_interface_instance_environment' | 'shared', boolean>> = {}) => ({
  leg_type: leg, shared_config_id: null, shared: false, source_environment: source, target_environment: target,
  cross_environment: false, outside_interface_instance_environment: false, ...flags,
});
// A preview as the series service answers it: created objects without ids, a completion with its replaced values, a row blocked.
const ROW_PHARMA = {
  row: 0, interface: { id: INT12, interface_reference: 'INT-12', created: false },
  instances: [
    { id: null, environment: 'prod', name: 'Nord', created: true, signals: [], bindings: [binding('extract', 'prod', 'prod', { shared: true }), binding('load', 'prod', 'prod')] },
    { id: null, environment: 'qa', name: null, created: true, signals: ['INTERFACE_PATH_MISSING_RELAY'], bindings: [binding('extract', 'qa', 'qa', { shared: true }), binding('load', 'qa', 'qa')] },
  ],
  shared_leg_change: { differences: [{ field: 'trigger_type', before: 'scheduled', after: 'event' }], interface_instances: [{ id: id(61), environment: 'prod' }] },
  to_complete: [{ interface_instance_id: null, environment: 'prod', leg_type: 'transform' }],
  not_copied: [],
};
const ROW_RADIO = {
  row: 1, interface: { id: null, interface_reference: null, created: true },
  instances: [
    { id: null, environment: 'prod', name: 'Nord', created: true, signals: [], bindings: [binding('extract', 'prod', 'prod', { shared: true }), binding('load', 'prod', 'prod')] },
    { id: null, environment: 'qa', name: null, created: true, signals: [],
      bindings: [binding('extract', 'qa', 'qa', { shared: true }), binding('load', 'qa', 'prod', { cross_environment: true, outside_interface_instance_environment: true })] },
  ],
  shared_leg_change: null,
  to_complete: [{ interface_instance_id: null, environment: null, leg_type: 'transform' }],
  not_copied: ['endpoints', 'transformation', 'mapping', 'network_links', 'dependencies'],
};
const SHARED_LEG = {
  id: null, promoted: true, model_binding_ids: [id(51), id(53)], interface_instances: [{ id: NORD.id, environment: 'prod' }, { id: QA.id, environment: 'qa' }],
  links_moved: [{ model_binding_id: id(51), link_count: 2 }],
};
const preview = (rows: object[], blockers: object[] = [], fingerprint = 'fp-1') => ({
  command: { operation: 'create_interface_series', interface_id: MODEL, side: 'targets', share_leg: true, rows: [] }, shared_leg: SHARED_LEG, rows, blockers, requires_confirmation: true, fingerprint,
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  get.mockReset();
  post.mockReset();
  onClose.mockReset();
  onApplied.mockReset();
  serve();
});
afterEach(() => cleanup());

describe('InterfaceSeriesDialog', () => {
  it('makes one row per application chosen, removes one, and asks for the interface to complete explicitly', async () => {
    renderDialog();
    await chooseApplications('Pharma', 'Radio');
    expect(await screen.findByText('DPI → Pharma')).toBeInTheDocument();
    expect(screen.getByText('DPI → Radio')).toBeInTheDocument();
    // An interface of the same route exists for Pharma: nothing is chosen; Radio's is a new one, with its proposed name.
    expect(await screen.findByRole('combobox', { name: 'Interface DPI → Pharma' })).toHaveTextContent('Create or complete an interface');
    expect(screen.queryByRole('combobox', { name: 'Interface DPI → Radio' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Name of DPI → Radio' })).toHaveValue('DPI → Radio');
    // Instances proposed from the model, no deployment chosen.
    expect(await screen.findByRole('combobox', { name: 'Deployment of Pharma for Prod · Nord' })).toHaveTextContent('Choose a deployment');
    expect(screen.getByRole('combobox', { name: 'Deployment of Pharma for QA' })).toHaveTextContent('Choose a deployment');
    expect(screen.getByRole('checkbox', { name: 'Share the common leg' })).not.toBeChecked();
    expect(button('Check')).toBeDisabled();
    fireEvent.click(button('Remove DPI → Radio'));
    expect(screen.queryByText('DPI → Radio')).toBeNull();
    fireEvent.click(button('Remove the instance QA'));
    expect(screen.queryByRole('combobox', { name: 'Deployment of Pharma for QA' })).toBeNull();
    expect(get.mock.calls.map(([url]) => url)).not.toContain(`/applications/${APP.labo}/deployments`);
    expect(document.body.textContent).not.toMatch(UUID);
  });

  it('lists the deployments of the instance environment first, the others on request', async () => {
    renderDialog();
    await chooseApplications('Radio');
    // Radio has no QA deployment: the QA instance says so, then shows the others with their real environment.
    const qa = await screen.findByText('No deployment in this environment');
    expect(qa).toBeInTheDocument();
    fireEvent.click(button('See other environments'));
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Deployment of Radio for QA' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Choose a deployment', 'Prod']);
    fireEvent.click(screen.getByRole('option', { name: 'Prod' }));
    // Escape closes like Cancel.
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sends the exact command, shows the preview row by row and keeps the confirmation off while a row is blocked', async () => {
    post.mockResolvedValueOnce(preview([ROW_PHARMA, ROW_RADIO], [{ code: 'INTERFACE_SERIES_CODE_TAKEN', message: 'This business code is already used.', params: { code: 'RAD-1', row: 1 } }]));
    await compose();
    fireEvent.click(button('Check'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const loadFrom = (relay: typeof DEP.dpiProd, target: typeof DEP.dpiProd) => ({ leg_type: 'load', source_instance_id: relay.id, target_instance_id: target.id });
    expect(post).toHaveBeenCalledWith('/interfaces/changes/preview', { command: {
      operation: 'create_interface_series', interface_id: MODEL, side: 'targets', share_leg: true, rows: [
        { source_application_id: APP.dpi, target_application_id: APP.pharma, interface_id: INT12, instances: [
          { environment: 'prod', name: 'Nord', bindings: [{ leg_type: 'extract', model_binding_id: id(51) }, loadFrom(DEP.eaiProd, DEP.pharmaProd)] },
          { environment: 'qa', bindings: [{ leg_type: 'extract', model_binding_id: id(53) }, loadFrom(DEP.eaiQa, DEP.pharmaQa)] },
        ] },
        { source_application_id: APP.dpi, target_application_id: APP.radio, name: 'DPI → Radio', business_code: 'RAD-1', instances: [
          { environment: 'prod', name: 'Nord', bindings: [{ leg_type: 'extract', model_binding_id: id(51) }, loadFrom(DEP.eaiProd, DEP.radioProd)] },
          { environment: 'qa', bindings: [{ leg_type: 'extract', model_binding_id: id(53) }, loadFrom(DEP.eaiQa, DEP.radioProd)] },
        ] },
      ] } }, expect.objectContaining({ signal: expect.any(AbortSignal) }));

    const [pharma, radio] = await screen.findAllByTestId('series-preview-row');
    // The shared leg: what becomes common, the model's instances by name, the links that move.
    expect(screen.getByText('The Extract leg of this interface becomes a half-interface shared by the series.')).toBeInTheDocument();
    expect(screen.getByText('2 bindings of this interface become shared configurations')).toBeInTheDocument();
    expect(screen.getByText('2 instances of this interface are reached: Prod · Nord, QA')).toBeInTheDocument();
    expect(screen.getByText('2 links to network connections move to the shared configuration')).toBeInTheDocument();
    // A completed interface: its replaced values and its instances; a signal in words.
    expect(within(pharma).getByText('Completes INT-12 · DPI → Pharma')).toBeInTheDocument();
    expect(within(pharma).getByText('Trigger type: Scheduled → On event')).toBeInTheDocument();
    expect(within(pharma).getByText('1 instance of this interface uses it: Prod')).toBeInTheDocument();
    expect(within(pharma).getByText('The extraction and the loading go through two different deployments of the middleware.')).toBeInTheDocument();
    expect(within(pharma).getByText('Prod instance: Transform leg to bind')).toBeInTheDocument();
    // A created one: its bindings with their real environments and gaps in words, what is not copied, its blocker on its row.
    expect(within(radio).getByText('New interface DPI → Radio')).toBeInTheDocument();
    expect(within(radio).getByText(/^Load: EAI QA → Radio Prod/)).toBeInTheDocument();
    expect(within(radio).getByText('Joins two different environments')).toBeInTheDocument();
    expect(within(radio).getByText('Production used outside production')).toBeInTheDocument();
    expect(within(radio).getByText('Transform leg to describe')).toBeInTheDocument();
    expect(within(radio).getByText('Not copied: addresses, transformation, mapping, network links, dependencies')).toBeInTheDocument();
    expect(within(within(radio).getByRole('alert')).getByText('The business code RAD-1 is already used.')).toBeInTheDocument();
    expect(within(pharma).queryByRole('alert')).toBeNull();
    expect(button('Create 1 interface')).toBeDisabled();
    expect(document.body.textContent).not.toMatch(UUID);

    // Removing the blocked row lifts it.
    fireEvent.click(button('Back'));
    fireEvent.click(button('Remove DPI → Radio'));
    post.mockResolvedValueOnce(preview([ROW_PHARMA]));
    fireEvent.click(button('Check'));
    await waitFor(() => expect(button('Complete the interfaces')).toBeEnabled());
  });

  it('sends one idempotency key with every confirmation, lists what it wrote and lets each interface open', async () => {
    post.mockResolvedValueOnce(preview([ROW_PHARMA, ROW_RADIO]));
    await compose();
    fireEvent.click(button('Check'));
    await waitFor(() => expect(button('Create 1 interface')).toBeEnabled());
    // A lost answer, then a stale preview, then the confirmation: three sends of the same key.
    let release: (value: unknown) => void = () => undefined;
    post.mockImplementationOnce(() => new Promise((_, reject) => { release = reject; }));
    fireEvent.click(button('Create 1 interface'));
    fireEvent.click(button('Create 1 interface'));
    // While the write runs, Escape keeps the dialog.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    release(new Error('Network Error'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: preview([ROW_PHARMA, ROW_RADIO], [], 'fp-2') } } });
    fireEvent.click(button('Create 1 interface'));
    expect(await screen.findByText('The situation changed. Check this preview before confirming.')).toBeInTheDocument();
    const created = { ...ROW_RADIO, interface: { id: id(70), interface_reference: 'INT-41', created: true } };
    post.mockResolvedValueOnce({ shared_leg_id: id(80), rows: [ROW_PHARMA, created] });
    fireEvent.click(button('Create 1 interface'));

    const link = await screen.findByRole('link', { name: 'INT-41 · DPI → Radio' });
    expect(link).toHaveAttribute('href', '/it/interfaces/INT-41');
    expect(screen.getByRole('link', { name: 'INT-12 · DPI → Pharma' })).toHaveAttribute('href', '/it/interfaces/INT-12');
    expect(onApplied).toHaveBeenCalledTimes(1);
    const applies = post.mock.calls.filter(([url]) => url === '/interfaces/changes/apply');
    expect(applies.map(([, body]) => body.fingerprint)).toEqual(['fp-1', 'fp-1', 'fp-2']);
    const keys = applies.map(([, body]) => body.idempotency_key);
    expect(keys[0]).toMatch(UUID);
    expect(new Set(keys).size).toBe(1);
    expect(document.body.textContent).not.toMatch(UUID);
    fireEvent.click(link);
    expect(onClose).toHaveBeenCalled();
  });

  it('draws a version 4 key without the secure-context generator too', () => {
    const native = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: native, configurable: true });
    }
  });

  it('refuses a 51st application with its sentence', async () => {
    serve({ ...READ, instances: [] });
    renderDialog();
    await chooseApplications(...APPLICATIONS.slice(3, 54).map((app) => app.name));
    expect(await screen.findByText('A series takes 50 interfaces at most.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(50);
    expect(screen.getAllByText('No instance')).toHaveLength(50);
  }, 30_000);
});
