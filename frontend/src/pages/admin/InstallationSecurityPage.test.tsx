import React from 'react';
import '../../i18n';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InstallationSecurityPage from './InstallationSecurityPage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { confirmLeave, useInAppLinkGuard } from '../../hooks/leaveGuard';

// The installation's Security page: three durations and the retention of sign-in events, saved
// field by field. A value of the configuration file is locked; a shorter retention is confirmed
// first, and Escape keeps the stored value; the server's refusal shows under its field.

vi.mock('../../api', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
const features = vi.hoisted(() => ({ singleTenant: true }));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({ isSingleTenant: features.singleTenant }),
}));

type Setting = {
  value: number; default: number; source: 'file' | 'database' | 'default'; locked: boolean; file_unreadable: boolean; min: number; max: number;
};
type Key = 'session_idle_seconds' | 'password_reset_link_seconds' | 'invitation_link_seconds' | 'sign_in_event_retention_days';

/** The bounds and defaults of the server (security-installation-settings.domain.ts), nothing set. */
const DEFAULTS: Record<Key, Setting> = {
  session_idle_seconds: { value: 14_400, default: 14_400, source: 'default', locked: false, file_unreadable: false, min: 900, max: 2_592_000 },
  password_reset_link_seconds: { value: 3600, default: 3600, source: 'default', locked: false, file_unreadable: false, min: 300, max: 604_800 },
  invitation_link_seconds: { value: 604_800, default: 604_800, source: 'default', locked: false, file_unreadable: false, min: 3600, max: 2_592_000 },
  sign_in_event_retention_days: { value: 365, default: 365, source: 'default', locked: false, file_unreadable: false, min: 30, max: 3650 },
};

function stateWith(changes: Partial<Record<Key, Partial<Setting>>> = {}) {
  const settings = Object.fromEntries(
    (Object.keys(DEFAULTS) as Key[]).map((key) => [key, { ...DEFAULTS[key], ...changes[key] }]),
  ) as Record<Key, Setting>;
  return { encryption_available: true, settings };
}

let state: ReturnType<typeof stateWith>;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <InstallationSecurityPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

/** The app around the page: the dialogs stay when the page goes, as on the browser's way back. */
let goBack: () => void = () => undefined;
function AppWithPage() {
  const [shown, setShown] = React.useState(true);
  goBack = () => setShown(false);
  return shown ? <InstallationSecurityPage /> : <p>Users</p>;
}
function renderInApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <AppWithPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

/** The app with its menu: a link of the menu goes through the app's guard of in-app links. */
function MenuGuard() {
  useInAppLinkGuard(useNavigate());
  return null;
}
function renderWithMenu() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/admin/installation/security']}>
          <KanapDialogProvider>
            <MenuGuard />
            <Link to="/admin/users">Users</Link>
            <Routes>
              <Route path="/admin/installation/security" element={<InstallationSecurityPage />} />
              <Route path="/admin/users" element={<p>Users page</p>} />
            </Routes>
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}
/** A click on a link of the menu, as the browser does it: the press takes the focus to the link. */
function clickTheLink(link: HTMLElement) {
  fireEvent.pointerDown(link);
  act(() => link.focus());
  fireEvent.pointerUp(link);
  fireEvent.click(link);
}

const field = (name: string) => screen.findByRole('textbox', { name }) as Promise<HTMLInputElement>;
const retention = () => field('Sign-in events');
const CLOUD_LINE = 'These durations apply to every workspace of the platform.';
const NOTE = 'A new duration applies to links sent afterwards and to each session at its next renewal.';

/** What `PATCH` answers: the state with the values sent, as the database holds them. */
function answerPatch() {
  vi.mocked(api.patch).mockImplementation(async (_url: string, payload?: unknown) => {
    const changes = Object.fromEntries(Object.entries(payload as Record<Key, number | null>).map(([key, value]) => [
      key,
      value === null ? { value: DEFAULTS[key as Key].default, source: 'default' as const } : { value, source: 'database' as const },
    ]));
    state = stateWith(changes);
    return { data: state };
  });
}

beforeEach(() => {
  features.singleTenant = true;
  state = stateWith();
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/admin/installation/security') return { data: state };
    throw new Error(`unexpected ${url}`);
  });
  answerPatch();
});

afterEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.patch).mockReset();
});

describe('InstallationSecurityPage', () => {
  it('on site, shows the defaults in grey in their unit and the one sentence of the section, without the cloud line', async () => {
    renderPage();
    expect((await field('Inactivity before sign-out')).placeholder).toBe('4');
    expect((await field('Password reset link')).placeholder).toBe('1');
    expect((await field('Invitation link')).placeholder).toBe('7');
    expect((await retention()).placeholder).toBe('365');
    expect(screen.getByRole('heading', { name: 'Sessions and links' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Retention' })).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(screen.queryByText(CLOUD_LINE)).toBeNull();
  });

  it('in the cloud, says the durations apply to every workspace', async () => {
    features.singleTenant = false;
    renderPage();
    expect(await screen.findByText(CLOUD_LINE)).toBeInTheDocument();
  });

  it('sends a duration in seconds, and an emptied one as null', async () => {
    state = stateWith({ invitation_link_seconds: { value: 3 * 86_400, source: 'database' } });
    renderPage();
    const invitation = await field('Invitation link');
    expect(invitation.value).toBe('3');
    fireEvent.focus(invitation);
    fireEvent.change(invitation, { target: { value: '14' } });
    fireEvent.blur(invitation);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/security', { invitation_link_seconds: 14 * 86_400 }));
    fireEvent.focus(invitation);
    fireEvent.change(invitation, { target: { value: '' } });
    fireEvent.blur(invitation);
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/admin/installation/security', { invitation_link_seconds: null }));
  });

  it('sends whole minutes only: no unit under the minute is offered', async () => {
    state = stateWith({ password_reset_link_seconds: { value: 2 * 3600, source: 'database' } });
    renderPage();
    const reset = await field('Password reset link');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Unit of Password reset link' }));
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(options).toEqual(['minutes', 'hours', 'days']);
    fireEvent.click(screen.getByRole('option', { name: 'minutes' }));
    // The list gave the focus back to the unit: the person clicks the number, then elsewhere.
    act(() => reset.focus());
    fireEvent.change(reset, { target: { value: '7' } });
    act(() => reset.blur());
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/admin/installation/security', { password_reset_link_seconds: 7 * 60 }));
    for (const [, payload] of vi.mocked(api.patch).mock.calls) {
      for (const seconds of Object.values(payload as Record<string, number>)) expect(seconds % 60).toBe(0);
    }
  });

  it('refuses an inactivity under 15 minutes on the screen and sends nothing', async () => {
    state = stateWith({ session_idle_seconds: { value: 30 * 60, source: 'database' } });
    renderPage();
    const idle = await field('Inactivity before sign-out');
    fireEvent.focus(idle);
    fireEvent.change(idle, { target: { value: '10' } });
    fireEvent.blur(idle);
    expect(await screen.findByText('From 15 minutes to 30 days.')).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows a value of the configuration file locked, in seconds when no unit holds it whole, and an unreadable one as ignored', async () => {
    state = stateWith({
      password_reset_link_seconds: { value: 90, source: 'file', locked: true },
      session_idle_seconds: { file_unreadable: true },
    });
    renderPage();
    const reset = await field('Password reset link');
    expect(reset.value).toBe('90');
    expect(reset).toHaveAttribute('readonly');
    expect(screen.getByText('seconds')).toBeInTheDocument();
    expect(screen.getByText('Set in the configuration file')).toBeInTheDocument();
    expect(screen.getByText('The value in the configuration file cannot be read and is ignored.')).toBeInTheDocument();
  });

  it('asks before a shorter retention, on site for the organization; Escape keeps the stored value and sends nothing', async () => {
    renderPage();
    const days = await retention();
    fireEvent.focus(days);
    fireEvent.change(days, { target: { value: '90' } });
    fireEvent.blur(days);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Shorten the retention?');
    // Nothing is under way before the person confirms.
    expect(screen.getAllByRole('status', { hidden: true }).map((status) => status.textContent)).not.toContain('Saving…');
    expect(dialog).toHaveTextContent('Sign-in events older than 90 days will be deleted tonight, in the organization. They cannot be recovered.');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(days.value).toBe(''));
    expect(api.patch).not.toHaveBeenCalled();

    fireEvent.focus(days);
    fireEvent.change(days, { target: { value: '90' } });
    fireEvent.blur(days);
    fireEvent.click(await screen.findByRole('button', { name: 'Shorten' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/security', { sign_in_event_retention_days: 90 }));
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('on the way back of the browser, drops a shorter retention not left, unasked and unsent; another field still goes', async () => {
    // The browser's order: the address changes, the field loses the focus, then the page goes.
    const back = () => act(() => {
      window.history.pushState({}, '', '/admin/users');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    try {
      renderInApp();
      const days = await retention();
      act(() => days.focus());
      fireEvent.change(days, { target: { value: '60' } });
      back();
      act(() => days.blur());
      expect(days.isConnected).toBe(true);
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
      act(() => goBack());
      await screen.findByText('Users');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(api.patch).not.toHaveBeenCalled();

      cleanup();
      window.history.pushState({}, '', '/');
      renderInApp();
      const idle = await field('Inactivity before sign-out');
      act(() => idle.focus());
      fireEvent.change(idle, { target: { value: '6' } });
      back();
      act(() => idle.blur());
      await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
      expect(Object.keys(vi.mocked(api.patch).mock.calls[0][1] as object)).toEqual(['session_idle_seconds']);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('through a link of the app, asks a shorter retention not left on the page itself, before it goes', async () => {
    renderInApp();
    const days = await retention();
    act(() => days.focus());
    fireEvent.change(days, { target: { value: '90' } });
    let allowed: boolean | null = null;
    void confirmLeave().then((value) => { allowed = value; });
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Shorten the retention?');
    expect(screen.getByRole('textbox', { name: 'Sign-in events', hidden: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Shorten' }));
    await waitFor(() => expect(allowed).toBe(true));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/security', { sign_in_event_retention_days: 90 });
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('a link of the menu with a shorter retention not left: asked on the page, Shorten sends once and the move goes on', async () => {
    renderWithMenu();
    const days = await retention();
    act(() => days.focus());
    fireEvent.change(days, { target: { value: '60' } });
    clickTheLink(screen.getByRole('link', { name: 'Users' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Shorten the retention?');
    expect(screen.queryByText('Users page')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Shorten' }));
    await screen.findByText('Users page');
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/security', { sign_in_event_retention_days: 60 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a link of the menu with a shorter retention not left: Escape stays on the page, with the stored value, and sends nothing', async () => {
    renderWithMenu();
    const days = await retention();
    act(() => days.focus());
    fireEvent.change(days, { target: { value: '60' } });
    clickTheLink(screen.getByRole('link', { name: 'Users' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
    expect(screen.queryByText('Users page')).toBeNull();
    expect((await retention()).value).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('in the cloud, names every organization of the installation in the confirmation', async () => {
    features.singleTenant = false;
    renderPage();
    const days = await retention();
    fireEvent.focus(days);
    fireEvent.change(days, { target: { value: '60' } });
    fireEvent.blur(days);
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Sign-in events older than 60 days will be deleted tonight, in every organization of the installation. They cannot be recovered.',
    );
  });

  it('sends a longer retention without asking, and asks when emptying it goes back to a shorter default', async () => {
    state = stateWith({ sign_in_event_retention_days: { value: 730, source: 'database' } });
    renderPage();
    const days = await retention();
    fireEvent.focus(days);
    fireEvent.change(days, { target: { value: '1000' } });
    fireEvent.blur(days);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/security', { sign_in_event_retention_days: 1000 }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.focus(days);
    fireEvent.change(days, { target: { value: '' } });
    fireEvent.blur(days);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Sign-in events older than 365 days will be deleted tonight');
  });

  it('shows the refusal of the server under its field, and the stored value again', async () => {
    state = stateWith({ password_reset_link_seconds: { value: 2 * 3600, source: 'database' } });
    vi.mocked(api.patch).mockRejectedValue(Object.assign(new Error('Request failed with status code 400'), {
      response: { status: 400, data: { statusCode: 400, code: 'installation_setting_locked', setting: 'password_reset_link_seconds', message: 'An English sentence.' } },
    }));
    renderPage();
    const reset = await field('Password reset link');
    fireEvent.focus(reset);
    fireEvent.change(reset, { target: { value: '3' } });
    fireEvent.blur(reset);
    expect(await screen.findByText('This value is set in the configuration file.')).toBeInTheDocument();
    await waitFor(() => expect(reset.value).toBe('2'));
    expect(screen.queryByText('An English sentence.')).toBeNull();
  });

  it('says so when the settings cannot be loaded, with no field', async () => {
    vi.mocked(api.get).mockRejectedValue(Object.assign(new Error('Request failed with status code 500'), {
      response: { status: 500, data: { statusCode: 500, message: 'Internal server error' } },
    }));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the security settings.');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
