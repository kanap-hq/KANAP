import React from 'react';
import '../../i18n';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InstallationFeedsPage from './InstallationFeedsPage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import type { FeedReadStates, FeedSwitchKey, InstallationFeedsState } from './installationFeedsApi';

// The installation's External feeds page: five switches saved one by one, the menus of the person
// refreshed after each; a value of the configuration file is locked; the CVE.org list, the Kadratis
// feed and the Linux packages wait for the vulnerabilities; in the cloud, turning the vulnerabilities off is confirmed first. The NVD key
// card tests the key and says in one sentence what the NVD answered.

vi.mock('../../api', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
const features = vi.hoisted(() => ({ singleTenant: true, refresh: vi.fn(async () => undefined) }));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({ isSingleTenant: features.singleTenant, refresh: features.refresh }),
}));

const SWITCH_KEYS: FeedSwitchKey[] = ['vulnerability_feed_enabled', 'cve_list_feed_enabled', 'kadratis_feed_enabled', 'linux_packages_feed_enabled', 'technology_catalog_sync_enabled'];

function stateWith(values: Partial<Record<FeedSwitchKey, boolean>> = {}, locked: FeedSwitchKey[] = [], keySet = false): InstallationFeedsState {
  const settings = Object.fromEntries(SWITCH_KEYS.map((key) => [key, {
    value: values[key] ?? false,
    default: false,
    source: locked.includes(key) ? 'file' : values[key] === undefined ? 'default' : 'database',
    locked: locked.includes(key),
    file_unreadable: false,
  }])) as unknown as InstallationFeedsState['settings'];
  settings.nvd_api_key = { has_value: keySet, stored_unreadable: false, source: keySet ? 'database' : 'default', locked: false, file_unreadable: false, max_length: 256 };
  return { encryption_available: true, settings };
}

const READ_NEVER = { last_success_at: null, last_failure_at: null, last_error: null, running: false, task_enabled: true };
let state: InstallationFeedsState;
let status: FeedReadStates;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <InstallationFeedsPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const vulnerabilities = () => screen.findByLabelText('Vulnerabilities (NVD, CISA, EPSS, ENISA)') as Promise<HTMLInputElement>;
const cveList = () => screen.findByLabelText('Published CVE list (CVE.org)') as Promise<HTMLInputElement>;
const kadratisFeed = () => screen.findByLabelText('Fixes announced by vendors, by Kadratis (CC BY-SA 4.0)') as Promise<HTMLInputElement>;
const linuxPackages = () => screen.findByLabelText('Linux packages') as Promise<HTMLInputElement>;
const catalog = () => screen.findByLabelText('Technology catalog (endoflife.date)') as Promise<HTMLInputElement>;

beforeEach(() => {
  features.singleTenant = true;
  features.refresh.mockClear();
  state = stateWith();
  status = { vulnerabilities: READ_NEVER, cve_list: READ_NEVER, technology_catalog: READ_NEVER };
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/admin/installation/feeds') return { data: state };
    if (url === '/admin/installation/feeds/status') return { data: status };
    throw new Error(`unexpected ${url}`);
  });
  vi.mocked(api.patch).mockImplementation(async (_url: string, payload?: unknown) => {
    const sent = payload as Record<string, boolean | string | null>;
    const values = Object.fromEntries(SWITCH_KEYS.map((key) => [key, typeof sent[key] === 'boolean' ? sent[key] : state.settings[key].value]));
    const keySet = 'nvd_api_key' in sent ? typeof sent.nvd_api_key === 'string' : state.settings.nvd_api_key.has_value;
    state = stateWith(values as Partial<Record<FeedSwitchKey, boolean>>, [], keySet);
    return { data: state };
  });
});

afterEach(() => {
  cleanup();
  vi.mocked(api.get).mockReset();
  vi.mocked(api.patch).mockReset();
  vi.mocked(api.post).mockReset();
});

describe('InstallationFeedsPage', () => {
  it('locks a switch set in the configuration file', async () => {
    state = stateWith({ technology_catalog_sync_enabled: true }, ['technology_catalog_sync_enabled']);
    renderPage();
    const box = await catalog();
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
    expect(screen.getByText('Set in the configuration file')).toBeInTheDocument();
    expect(await vulnerabilities()).not.toBeDisabled();
  });

  it('saves a switch at once, refreshes the menus and says the first reading has started', async () => {
    renderPage();
    fireEvent.click(await catalog());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { technology_catalog_sync_enabled: true }));
    await waitFor(() => expect(features.refresh).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('The first reading has started. It can take several minutes.')).toBeInTheDocument();
    expect(await catalog()).toBeChecked();
  });

  it('keeps the CVE.org list unavailable while the vulnerabilities are off', async () => {
    renderPage();
    expect(await cveList()).toBeDisabled();
    fireEvent.click(await vulnerabilities());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { vulnerability_feed_enabled: true }));
    await waitFor(async () => expect(await cveList()).not.toBeDisabled());
  });

  it('in the cloud, asks before turning the vulnerabilities off; Escape sends nothing', async () => {
    features.singleTenant = false;
    state = stateWith({ vulnerability_feed_enabled: true, cve_list_feed_enabled: true });
    renderPage();
    expect(await screen.findByText('These feeds serve every workspace of the platform.')).toBeInTheDocument();
    fireEvent.click(await vulnerabilities());
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Turn off the vulnerabilities?');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.patch).not.toHaveBeenCalled();
    expect(await vulnerabilities()).toBeChecked();

    fireEvent.click(await vulnerabilities());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { vulnerability_feed_enabled: false }));
  });

  it('on site, turns the vulnerabilities off without asking', async () => {
    state = stateWith({ vulnerability_feed_enabled: true });
    renderPage();
    fireEvent.click(await vulnerabilities());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { vulnerability_feed_enabled: false }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the state of each reading and a scheduled task turned off', async () => {
    status = {
      vulnerabilities: { ...READ_NEVER, last_success_at: '2026-11-30T08:15:00.000Z', last_failure_at: '2026-11-30T09:15:00.000Z', last_error: 'HTTP 503' },
      cve_list: READ_NEVER,
      technology_catalog: { ...READ_NEVER, task_enabled: false },
    };
    renderPage();
    expect(await screen.findByText(/^Last read on /)).toBeInTheDocument();
    expect(screen.getByText(/^Failed on .*: HTTP 503$/)).toBeInTheDocument();
    expect(screen.getAllByText('Not read yet')).toHaveLength(2);
    expect(screen.getByText('Scheduled task turned off: readings run on demand only.')).toBeInTheDocument();
    // The server says when a source has not been read for too long, as beside the title of the page.
    cleanup();
    status = { ...status, vulnerabilities: { ...status.vulnerabilities, stale: true } };
    renderPage();
    expect(await screen.findByText(/^Last read on .*: this data is too old$/)).toBeInTheDocument();
  });

  it('turns the Kadratis feed off and on by its own switch, and says what the source adds', async () => {
    state = stateWith({ vulnerability_feed_enabled: true, kadratis_feed_enabled: true });
    status = { ...status, kadratis: { ...READ_NEVER, generated_at: null, stale: false } };
    renderPage();
    expect(await kadratisFeed()).toBeChecked();
    expect(screen.getByLabelText(/^The Kadratis source adds vendor fixes: Amazon Corretto, Cisco, .* and others\.$/)).toBeInTheDocument();
    fireEvent.click(await kadratisFeed());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { kadratis_feed_enabled: false }));
    await waitFor(async () => expect(await kadratisFeed()).not.toBeChecked());
    fireEvent.click(await kadratisFeed());
    expect(within(await screen.findByTestId('kadratis-reading')).getByText('Not read yet')).toBeInTheDocument();
    // Read in seconds: the page looks again soon, and promises no minutes.
    status = { ...status, kadratis: { ...READ_NEVER, last_success_at: '2026-12-26T08:15:00.000Z', generated_at: '2026-12-26T07:30:00Z', stale: false } };
    expect(await screen.findByText(/^File written on 26 Dec 26/, {}, { timeout: 4_000 })).toBeInTheDocument();
    expect(screen.queryByText(/^The first reading has started/)).toBeNull();
    cleanup();
    state = stateWith({ vulnerability_feed_enabled: false });
    renderPage();
    expect(await kadratisFeed()).toBeDisabled();
    // The Kadratis feed and the Linux packages, each on its switch.
    expect(screen.getAllByLabelText('This source is read with the vulnerabilities: turn them on first.')).toHaveLength(2);
  });

  it('shows the reading of the Kadratis feed while it is on, and warns when its file is over a day old', async () => {
    state = stateWith({ vulnerability_feed_enabled: true, kadratis_feed_enabled: true });
    const kadratis = { ...READ_NEVER, last_success_at: '2026-12-26T08:15:00.000Z', generated_at: '2026-12-26T07:30:00Z', stale: false };
    status = { ...status, kadratis };
    renderPage();
    const reading = within(await screen.findByTestId('kadratis-reading'));
    expect(reading.getByText(/^File written on 26 Dec 26 at \d\d:\d\d( [AP]M)?$/)).toBeInTheDocument();
    cleanup();
    status = { ...status, kadratis: { ...kadratis, generated_at: '2026-12-24T07:30:00Z', stale: true } };
    renderPage();
    expect(await screen.findByText(/^File written on 24 Dec 26 .*over 24 hours old/)).toBeInTheDocument();
    cleanup();
    state = stateWith({ vulnerability_feed_enabled: true, kadratis_feed_enabled: false });
    renderPage();
    await screen.findAllByText('Not read yet');
    expect(screen.queryByTestId('kadratis-reading')).toBeNull();
  });

  it.each([
    ['accepted', true, 'The NVD accepts the key.'],
    ['refused', false, 'The NVD refuses the key.'],
    ['unreachable', false, 'The NVD does not answer. Try again later.'],
  ] as const)('tests the typed NVD key and says it is %s', async (outcome, ok, sentence) => {
    vi.mocked(api.post).mockResolvedValue({ data: { ok, outcome, tested_at: new Date().toISOString() } });
    renderPage();
    fireEvent.change(await screen.findByLabelText('NVD API key'), { target: { value: 'typed-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/installation/feeds/test-nvd-key', { nvd_api_key: 'typed-key' }));
    expect(await screen.findByText((content) => content.includes(sentence))).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  /** A saved key: Replace, then Save with the field left empty, removes it. */
  async function removeTheSavedKey() {
    fireEvent.click(await screen.findByRole('button', { name: /^Replace/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { nvd_api_key: null }));
  }

  it('turns the Linux packages off and on by their own switch, says what the source adds, and waits for the vulnerabilities', async () => {
    state = stateWith({ vulnerability_feed_enabled: true, linux_packages_feed_enabled: true });
    status = { ...status, distributions: [{ source: 'ubuntu', last_success_at: '2026-12-26T06:00:00.000Z', last_failure_at: null, last_error: null }] };
    renderPage();
    expect(await linuxPackages()).toBeChecked();
    expect(screen.getByLabelText('This source adds the fixes of the Linux distributions: Ubuntu, Debian, Red Hat, AlmaLinux, SUSE and Alpine.')).toBeInTheDocument();
    expect(await screen.findByTestId('distribution-readings')).toBeInTheDocument();
    fireEvent.click(await linuxPackages());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { linux_packages_feed_enabled: false }));
    await waitFor(async () => expect(await linuxPackages()).not.toBeChecked());
    // Off: no reading, whatever the last answer said.
    expect(screen.queryByTestId('distribution-readings')).toBeNull();
    fireEvent.click(await linuxPackages());
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/admin/installation/feeds', { linux_packages_feed_enabled: true }));
    expect(await screen.findByTestId('distribution-readings')).toBeInTheDocument();
    cleanup();
    state = stateWith({ vulnerability_feed_enabled: false });
    renderPage();
    expect(await linuxPackages()).toBeDisabled();
    expect(screen.getAllByLabelText('This source is read with the vulnerabilities: turn them on first.')).toHaveLength(2);
  });

  it('shows each Linux distribution read, with its licence and its failure, while its switch is on', async () => {
    state = stateWith({ vulnerability_feed_enabled: true, cve_list_feed_enabled: true, linux_packages_feed_enabled: true });
    status = {
      ...status,
      distributions: [
        { source: 'ubuntu', last_success_at: '2026-12-26T06:00:00.000Z', last_failure_at: null, last_error: null },
        { source: 'redhat', last_success_at: null, last_failure_at: '2026-12-26T06:10:00.000Z', last_error: 'HTTP 503' },
        { source: 'suse', last_success_at: '2026-12-26T06:00:00.000Z', last_failure_at: null, last_error: null, undated: true },
      ],
    };
    renderPage();
    const block = await screen.findByTestId('distribution-readings');
    for (const text of ['Ubuntu, by Canonical (CC BY-SA 4.0)', 'Red Hat, through OSV.dev (CC BY 4.0)', 'Not read yet']) expect(within(block).getByText(text)).toBeInTheDocument();
    expect(block).toHaveTextContent(/Last read on/);
    expect(block).toHaveTextContent(/Failed on .*: HTTP 503/);
    expect(within(block).getAllByText('Date of the files unknown: the mirror does not give it')).toHaveLength(1);
    expect(block).not.toHaveTextContent('Debian,');
  });

  it('says how many vulnerability emails wait and why the last one failed, and nothing once they left', async () => {
    state = stateWith({ vulnerability_feed_enabled: true });
    status = { ...status, emails: { waiting: 2, last_failure_at: '2026-12-30T08:15:00.000Z', last_error: 'email_test_connection_refused' } };
    renderPage();
    const line = await screen.findByTestId('waiting-emails');
    expect(line).toHaveTextContent('2 emails waiting to be sent');
    expect(line).toHaveTextContent(/Failed on .*: The server refused the connection or cannot be reached on this port\./);
    cleanup();
    status = { ...status, emails: { waiting: 1, last_failure_at: '2026-12-30T08:15:00.000Z', last_error: 'email_app_address_missing' } };
    renderPage();
    expect(await screen.findByTestId('waiting-emails')).toHaveTextContent(/1 email waiting to be sent.*The application address is not configured\./);
    cleanup();
    // Given up after a week: the cause stays.
    status = { ...status, emails: { waiting: 0, last_failure_at: '2026-12-30T08:15:00.000Z', last_error: 'email_test_connection_refused' } };
    renderPage();
    expect(await screen.findByTestId('waiting-emails')).toHaveTextContent(/^Some vulnerability emails were not sentFailed on .*: The server refused the connection/);
    cleanup();
    status = { ...status, emails: { waiting: 0, last_failure_at: null, last_error: null } };
    renderPage();
    await vulnerabilities();
    await waitFor(() => expect(screen.getAllByText('Not read yet').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('waiting-emails')).toBeNull();
  });

  it('shows nothing of the Linux distributions when none was read', async () => {
    state = stateWith({ vulnerability_feed_enabled: true, cve_list_feed_enabled: true, linux_packages_feed_enabled: true });
    status = { ...status, distributions: [] };
    renderPage();
    await vulnerabilities();
    expect(screen.queryByTestId('distribution-readings')).toBeNull();
  });

  it('says the NVD key is removed when Replace then an empty field removes it', async () => {
    state = stateWith({}, [], true);
    renderPage();
    await removeTheSavedKey();
    expect(await screen.findByText('Key removed.')).toBeInTheDocument();
    expect(screen.queryByText('Key saved.')).toBeNull();
  });

  it('forgets the last test of the key once the key is removed: never tested', async () => {
    state = stateWith({}, [], true);
    vi.mocked(api.post).mockResolvedValue({ data: { ok: false, outcome: 'refused', tested_at: new Date().toISOString() } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Test' }));
    expect(await screen.findByText(/The NVD refuses the key\./)).toBeInTheDocument();
    await removeTheSavedKey();
    expect(await screen.findByText('Never tested')).toBeInTheDocument();
    expect(screen.queryByText(/The NVD refuses the key\./)).toBeNull();
    expect(screen.queryByText(/^Last test failed/)).toBeNull();
  });

  it('saves the NVD key and never shows it back', async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText('NVD API key'), { target: { value: 'typed-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/feeds', { nvd_api_key: 'typed-key' }));
    expect(await screen.findByText('Key saved.')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('typed-key')).toBeNull();
  });
});
