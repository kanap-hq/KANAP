import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import AdminAuthPage from './AdminAuthPage';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

// `t` names the key and the values it was given, so the test reads which sentence is shown.
const t = vi.hoisted(() => (key: string, options?: Record<string, unknown>) => {
  if (options?.name) return `${key} [${String(options.name)}]`;
  if (options?.count !== undefined) return `${key} (${String(options.count)})`;
  // The status line of the card: the directory and the day it was given, empty when not given.
  if (key.startsWith('auth.entra.') && (options?.directory !== undefined || options?.date !== undefined)) {
    return `${key} [${String(options.directory ?? '')}|${String(options.date ?? '')}]`;
  }
  return key;
});
const features = vi.hoisted(() => ({ email: true, sso: true }));
const tenant = vi.hoisted(() => ({ isPlatformHost: false, oidcSignIn: null as string | null, refreshTenantInfo: vi.fn(async () => undefined) }));
// On site (`isSingleTenant`) or in the cloud.
const site = vi.hoisted(() => ({ singleTenant: false }));
// The reader's rights: every level by default (an Administrator), or the levels listed.
const auth = vi.hoisted(() => {
  const state = {
    rights: null as null | Record<string, string>,
    dataAccess: null as null | { mode: string },
    // The operator of an installation on site is an Administrator (`isGlobalAdmin`).
    claims: null as null | { isGlobalAdmin?: boolean },
    // The workspace is connected to Microsoft (`/auth/me`).
    tenantAuth: { sso_provider: 'entra', sso_enabled: true },
    refreshMe: vi.fn(async () => undefined),
    hasLevel: (resource: string, level: string) => {
      if (!state.rights) return true;
      const rank: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };
      return (rank[state.rights[resource]] ?? 0) >= (rank[level] ?? 0);
    },
  };
  return state;
});

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => tenant }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../api', () => ({ default: api }));
vi.mock('../../components/history/SettingsHistoryButton', () => ({ SettingsHistoryButton: () => null }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features }, isSingleTenant: site.singleTenant }) }));
// The installation's application has its own test (EntraApplicationCard.test.tsx).
vi.mock('../../components/admin/EntraApplicationCard', () => ({ default: () => <div>entra-application-card</div> }));

// The OpenID Connect card has its own test (OidcSignInCard.test.tsx).
vi.mock('../../components/admin/OidcSignInCard', async (original) => ({
  ...await original<typeof import('../../components/admin/OidcSignInCard')>(),
  default: (props: any) => (
    <div>
      {`oidc-card write:${props.canWrite} microsoft:${props.microsoftConnected} test:${JSON.stringify(props.returnedTest)}`}
      <button type="button" onClick={props.onDisconnect}>oidc-disconnect</button>
    </div>
  ),
}));

function settings(directorySync: Record<string, unknown>, metadata: Record<string, unknown> | null = null) {
  return {
    sso_provider: 'entra',
    entra_tenant_id: 'directory',
    sso_enabled: true,
    entra_metadata: metadata,
    directory_sync: {
      status: 'ok',
      message: null,
      last_attempt_at: '2026-11-12T03:00:00Z',
      last_success_at: '2026-11-12T03:00:00Z',
      synced: 4,
      disabled: 0,
      removed: 1,
      kept_administrator: null,
      consent_url: null,
      ...directorySync,
    },
  };
}

const NOT_CONNECTED = { sso_provider: 'none', entra_tenant_id: null, sso_enabled: false, entra_metadata: null, directory_sync: null, disconnect: null };

function renderPage(at = '/admin/auth') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[at]}><AdminAuthPage /><Address /></MemoryRouter>
        </QueryClientProvider>
      </KanapDialogProvider>
    </ThemeProvider>
  );
  const view = render(tree());
  return { ...view, rerenderPage: () => view.rerender(tree()) };
}

function Address() {
  const location = useLocation();
  return <span data-testid="address">{`${location.pathname}${location.search}${location.hash}`}</span>;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  features.email = true;
  features.sso = true;
  tenant.isPlatformHost = false;
  tenant.oidcSignIn = null;
  auth.dataAccess = null;
  auth.rights = null;
  auth.claims = null;
  auth.tenantAuth = { sso_provider: 'entra', sso_enabled: true };
  site.singleTenant = false;
});

afterEach(() => {
  auth.rights = null;
});

describe('AdminAuthPage status line', () => {
  it('names the directory, its domain and the day of the connection, never the person who made it', async () => {
    api.get.mockResolvedValue({ data: settings({}, { display_name: 'Alice Martin', directory_name: 'Contoso', primary_domain: 'contoso.com', connected_at: '2026-11-12T10:00:00Z' }) });
    renderPage();
    expect(await screen.findByText('auth.entra.connectedToSince [Contoso (contoso.com)|12 Nov 26]')).toBeTruthy();
    expect(screen.queryByText(/Alice Martin/)).toBeNull();
    expect((screen.getByLabelText('auth.entra.tenantId') as HTMLInputElement).value).toBe('directory');
    expect(screen.getByLabelText('auth.entra.tenantId').hasAttribute('readonly')).toBe(true);
  });

  it('says the domain and the day when Microsoft gave no directory name', async () => {
    api.get.mockResolvedValue({ data: settings({}, { display_name: 'Alice Martin', primary_domain: 'contoso.com', connected_at: '2026-11-12T10:00:00Z' }) });
    renderPage();
    expect(await screen.findByText('auth.entra.connectedToSince [contoso.com|12 Nov 26]')).toBeTruthy();
  });

  it('says what is known of a connection made before the domain and the day were kept', async () => {
    api.get.mockResolvedValue({ data: settings({}, null) });
    renderPage();
    expect(await screen.findByText('auth.entra.connected')).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it('says the day alone when the domain is unknown, and the domain alone when the day is', async () => {
    api.get.mockResolvedValue({ data: settings({}, { connected_at: '2026-11-12T10:00:00Z' }) });
    const first = renderPage();
    expect(await screen.findByText('auth.entra.connectedSince [|12 Nov 26]')).toBeTruthy();
    first.unmount();
    api.get.mockResolvedValue({ data: settings({}, { primary_domain: 'contoso.com', connected_at: 'not a date' }) });
    renderPage();
    expect(await screen.findByText('auth.entra.connectedTo [contoso.com|]')).toBeTruthy();
  });

  it('says a workspace not connected is not, and offers Connect alone', async () => {
    api.get.mockResolvedValue({ data: NOT_CONNECTED });
    renderPage();
    expect(await screen.findByText('auth.entra.notConnected')).toBeTruthy();
    expect(button('auth.actions.connect').disabled).toBe(false);
    for (const name of ['auth.actions.testSignIn', 'auth.actions.disconnect']) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
    expect(screen.queryByLabelText('auth.entra.tenantId')).toBeNull();
    expect(screen.queryByText('auth.sync.title')).toBeNull();
  });

  it('says the installation lost its Microsoft application, and keeps only Disconnect', async () => {
    features.sso = false;
    // Without the application the server gives no sync state.
    api.get.mockResolvedValue({ data: { ...settings({}, { primary_domain: 'contoso.com' }), directory_sync: null, disconnect: { keep_password: 1, need_password: 0, password_required: false } } });
    renderPage();
    expect(await screen.findByText('auth.entra.appMissing')).toBeTruthy();
    for (const name of ['auth.actions.reconnect', 'auth.actions.connect', 'auth.actions.testSignIn', 'auth.sync.syncNow']) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
    expect(screen.queryByText('auth.sync.title')).toBeNull();
    expect(button('auth.actions.disconnect').disabled).toBe(false);
  });
});

describe('AdminAuthPage directory sync report', () => {
  it('names the administrator the last sync kept active', async () => {
    api.get.mockResolvedValue({ data: settings({ kept_administrator: 'Alice Martin' }) });
    renderPage();
    expect(await screen.findByText('auth.sync.lastSynced auth.sync.keptAdministrator [Alice Martin]')).toBeTruthy();
  });

  it('shows no such line when nobody was kept', async () => {
    api.get.mockResolvedValue({ data: settings({}) });
    renderPage();
    expect(await screen.findByText('auth.sync.lastSynced')).toBeTruthy();
    expect(screen.queryByText(/auth\.sync\.keptAdministrator/)).toBeNull();
  });

  it('says a sync is already running when Sync now finds one in progress', async () => {
    api.get.mockResolvedValue({ data: settings({}) });
    // The server refuses a second run: 409 with its code.
    api.post.mockRejectedValue({
      response: { status: 409, data: { statusCode: 409, code: 'DIRECTORY_SYNC_RUNNING', message: 'A sync is already running.' } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'auth.sync.syncNow' }));
    expect(await screen.findByText('auth.sync.alreadyRunning')).toBeTruthy();
    expect(screen.queryByText(/auth\.sync\.error/)).toBeNull();
  });

  it('keeps the sync inside the Microsoft card', async () => {
    api.get.mockResolvedValue({ data: settings({}) });
    renderPage();
    const card = await screen.findByRole('region', { name: 'auth.entra.title' });
    expect(within(card).getByRole('region', { name: 'auth.sync.title' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'auth.sync.syncNow' })).toBeTruthy();
  });

  it('runs Sync now without a confirmation', async () => {
    api.get.mockResolvedValue({ data: settings({}) });
    api.post.mockResolvedValue({ data: { status: 'ok', synced: 5, disabled: 1, removed: 0 } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'auth.sync.syncNow' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/auth/directory-sync', {}));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

function dailySwitch(): HTMLInputElement {
  // Found by its accessible name: it shows no label of its own.
  return screen.getByLabelText('auth.sync.daily') as HTMLInputElement;
}

describe('AdminAuthPage daily sync switch', () => {
  it('saves the choice on its own; off, the state line says so and Sync now is inactive', async () => {
    api.get.mockResolvedValue({ data: settings({}) });
    api.post.mockResolvedValue({ data: { enabled: false } });
    renderPage();
    expect(await screen.findByText('auth.sync.lastSynced')).toBeTruthy();
    expect(dailySwitch().checked).toBe(true);
    expect(dailySwitch().tagName).toBe('INPUT');
    expect(screen.queryByText('auth.sync.daily'), 'no visible label').toBeNull();
    expect(button('auth.sync.syncNow').disabled).toBe(false);
    fireEvent.click(dailySwitch());
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/auth/directory-sync/settings', { enabled: false }));
    expect(dailySwitch().checked).toBe(false);
    expect(screen.getByText('auth.sync.off')).toBeTruthy();
    expect(screen.queryByText('auth.sync.lastSynced')).toBeNull();
    expect(button('auth.sync.syncNow').disabled).toBe(true);
  });

  it('reads an off sync from the server', async () => {
    api.get.mockResolvedValue({ data: settings({ enabled: false }) });
    renderPage();
    expect(await screen.findByText('auth.sync.off')).toBeTruthy();
    expect(dailySwitch().checked).toBe(false);
    expect(button('auth.sync.syncNow').disabled).toBe(true);
  });

  it('puts the switch back when the server refuses the choice', async () => {
    api.get.mockResolvedValue({ data: settings({}) });
    api.post.mockRejectedValue({ response: { status: 409, data: { code: 'SSO_NOT_CONNECTED' } } });
    renderPage();
    await screen.findByText('auth.sync.lastSynced');
    fireEvent.click(dailySwitch());
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dailySwitch().checked).toBe(true));
    expect(screen.queryByText('auth.sync.off')).toBeNull();
    // The refusal under the switch, tied to it.
    expect(dailySwitch().getAttribute('aria-describedby')).toBe('auth-daily-sync-error');
    expect(document.getElementById('auth-daily-sync-error')?.textContent).toBeTruthy();
  });
});

describe('AdminAuthPage disconnect', () => {
  function connected(disconnect: Record<string, unknown>) {
    return { ...settings({}), disconnect };
  }

  it('gives the two numbers from the server and asks nothing more of an administrator with a password', async () => {
    api.get.mockResolvedValue({ data: connected({ keep_password: 3, need_password: 2, password_required: false }) });
    api.post.mockResolvedValue({ data: { ok: true } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'auth.actions.disconnect' }));
    expect(await screen.findByText('auth.disconnect.keepPassword (3)')).toBeTruthy();
    expect(screen.getByText('auth.disconnect.needPassword (2)')).toBeTruthy();
    expect(screen.queryByLabelText('auth.disconnect.ownPassword')).toBeNull();
    const buttons = screen.getAllByRole('button', { name: 'auth.actions.disconnect' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/auth/disconnect', {}));
  });

  it('asks an administrator without a password for one of at least 8 characters', async () => {
    api.get.mockResolvedValue({ data: connected({ keep_password: 1, need_password: 0, password_required: true }) });
    api.post.mockResolvedValue({ data: { ok: true } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'auth.actions.disconnect' }));
    const field = await screen.findByLabelText('auth.disconnect.ownPassword');
    const confirm = () => {
      const buttons = screen.getAllByRole('button', { name: 'auth.actions.disconnect' });
      return buttons[buttons.length - 1] as HTMLButtonElement;
    };
    fireEvent.change(field, { target: { value: 'short' } });
    expect(confirm().disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'Long-enough-1' } });
    expect(confirm().disabled).toBe(false);
    fireEvent.click(confirm());
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/auth/disconnect', { password: 'Long-enough-1' }));
  });

  it('reads the settings again after a refusal: a password asked by the server shows its field', async () => {
    api.get
      .mockResolvedValueOnce({ data: connected({ keep_password: 1, need_password: 0, password_required: false }) })
      .mockResolvedValue({ data: connected({ keep_password: 1, need_password: 0, password_required: true }) });
    api.post.mockRejectedValue({ response: { status: 400, data: { code: 'LOCAL_PASSWORD_REQUIRED' } } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'auth.actions.disconnect' }));
    expect(screen.queryByLabelText('auth.disconnect.ownPassword')).toBeNull();
    const buttons = screen.getAllByRole('button', { name: 'auth.actions.disconnect' });
    fireEvent.click(buttons[buttons.length - 1]);
    expect(await screen.findByLabelText('auth.disconnect.ownPassword')).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('reads the settings again after a refusal: a workspace disconnected meanwhile shows as such', async () => {
    api.get
      .mockResolvedValueOnce({ data: connected({ keep_password: 2, need_password: 0, password_required: false }) })
      .mockResolvedValue({ data: NOT_CONNECTED });
    api.post.mockRejectedValue({ response: { status: 409, data: { code: 'SSO_NOT_CONNECTED' } } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'auth.actions.disconnect' }));
    const buttons = screen.getAllByRole('button', { name: 'auth.actions.disconnect' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryAllByRole('button', { name: 'auth.actions.disconnect' })).toHaveLength(0));
    expect(screen.getByText('auth.entra.notConnected')).toBeTruthy();
  });

  it('points to the administrator reset when the installation sends no e-mail', async () => {
    features.email = false;
    api.get.mockResolvedValue({ data: connected({ keep_password: 0, need_password: 4, password_required: false }) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'auth.actions.disconnect' }));
    expect(await screen.findByText('auth.disconnect.needPasswordNoEmail (4)')).toBeTruthy();
    expect(screen.queryByText(/auth\.disconnect\.needPassword \(/)).toBeNull();
  });
});

describe('AdminAuthPage rights', () => {
  const INACTIVE = ['auth.actions.reconnect', 'auth.actions.testSignIn', 'auth.actions.disconnect', 'auth.sync.syncNow', 'auth.sync.grantAccess'];

  function withConsent() {
    return { ...settings({ status: 'consent_required', consent_url: null }), disconnect: { keep_password: 1, need_password: 0, password_required: false } };
  }

  it('shows an organization reader every element, inactive', async () => {
    auth.rights = { organization: 'reader', users: 'admin' };
    api.get.mockResolvedValue({ data: withConsent() });
    renderPage();
    expect(await screen.findByText('auth.sync.consentNeeded')).toBeTruthy();
    for (const name of INACTIVE) expect(button(name).disabled, name).toBe(true);
    expect(screen.queryByRole('link', { name: 'auth.sync.grantAccess' })).toBeNull();
    expect(screen.getByLabelText('auth.entra.tenantId').hasAttribute('readonly')).toBe(true);
    expect(dailySwitch().disabled, 'the daily sync switch').toBe(true);
  });

  // Connect, Reconnect and the consent lead to a sync, which writes persons: as Sync and Disconnect,
  // they need users:admin too. Disconnect and Sync now are drawn only for who administers users.
  it('shows an organization administrator without users:admin the connection inactive, without Disconnect and Sync now', async () => {
    auth.rights = { organization: 'admin' };
    api.get.mockResolvedValue({ data: withConsent() });
    renderPage();
    expect(await screen.findByText('auth.sync.consentNeeded')).toBeTruthy();
    for (const name of ['auth.actions.reconnect', 'auth.actions.testSignIn', 'auth.sync.grantAccess']) {
      expect(button(name).disabled, name).toBe(true);
    }
    for (const name of ['auth.actions.disconnect', 'auth.sync.syncNow']) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
  });

  it('shows an administrator whose data access is limited neither Disconnect nor Sync now', async () => {
    auth.dataAccess = { mode: 'limited' };
    api.get.mockResolvedValue({ data: { ...settings({}), disconnect: { keep_password: 1, need_password: 0, password_required: false } } });
    renderPage();
    expect(await screen.findByText('auth.entra.connected')).toBeTruthy();
    for (const name of ['auth.actions.disconnect', 'auth.sync.syncNow']) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
    for (const name of ['auth.actions.reconnect', 'auth.actions.testSignIn']) {
      expect(button(name).disabled, name).toBe(true);
    }
  });

  it('gives every action to an organization administrator who also administers users', async () => {
    auth.rights = { organization: 'admin', users: 'admin' };
    api.get.mockResolvedValue({ data: { ...withConsent(), directory_sync: { ...withConsent().directory_sync, consent_url: 'https://login.example.test/adminconsent' } } });
    renderPage();
    expect((await screen.findByRole('button', { name: 'auth.actions.reconnect' }) as HTMLButtonElement).disabled).toBe(false);
    expect(button('auth.actions.testSignIn').disabled).toBe(false);
    expect(screen.getByRole('link', { name: 'auth.sync.grantAccess' }).getAttribute('href')).toBe('https://login.example.test/adminconsent');
    expect(button('auth.actions.disconnect').disabled).toBe(false);
    expect(button('auth.sync.syncNow').disabled).toBe(false);
  });

  it('refuses the page to users:admin alone, without reading the settings', async () => {
    auth.rights = { users: 'admin' };
    renderPage();
    expect(await screen.findByText('forbidden.title')).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('refuses the page on the platform host, without reading the settings', async () => {
    tenant.isPlatformHost = true;
    renderPage();
    expect(await screen.findByText('forbidden.title')).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
  });

  // The hooks run before the refusal: a right or a host that changes between two renders changes
  // nothing in their order (a real useQuery; React would throw on a different hook count).
  it('opens and closes as the right or the host changes, with the same hooks', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      auth.rights = { users: 'admin' };
      api.get.mockResolvedValue({ data: settings({}) });
      const { rerenderPage } = renderPage();
      expect(await screen.findByText('forbidden.title')).toBeTruthy();
      auth.rights = { organization: 'reader' };
      rerenderPage();
      expect(await screen.findByText('auth.sync.lastSynced')).toBeTruthy();
      tenant.isPlatformHost = true;
      rerenderPage();
      expect(await screen.findByText('forbidden.title')).toBeTruthy();
      tenant.isPlatformHost = false;
      rerenderPage();
      expect(await screen.findByText('auth.sync.lastSynced')).toBeTruthy();
      auth.rights = { users: 'admin' };
      rerenderPage();
      expect(await screen.findByText('forbidden.title')).toBeTruthy();
      const hookErrors = errors.mock.calls.filter((call) => /hook/i.test(String(call[0])));
      expect(hookErrors).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });
});

describe('AdminAuthPage with an OpenID Connect server', () => {
  const OIDC = { ...NOT_CONNECTED, sso_provider: 'oidc', sso_enabled: true, disconnect: { keep_password: 2, need_password: 1, password_required: false } };

  it('says which sign-in the workspace has, and keeps Connect off', async () => {
    tenant.oidcSignIn = 'Keycloak';
    api.get.mockResolvedValue({ data: OIDC });
    renderPage();
    expect(await screen.findByText('auth.entra.otherProvider')).toBeTruthy();
    expect(button('auth.actions.connect').disabled).toBe(true);
    expect(screen.getByText(/oidc-card write:true microsoft:false test:null/)).toBeTruthy();
  });

  it('disconnects it with the same confirmation, then reads the workspace again', async () => {
    api.get.mockResolvedValue({ data: OIDC });
    api.post.mockResolvedValue({ data: { ok: true, accounts_made_local: 3 } });
    auth.refreshMe.mockClear();
    renderPage();
    fireEvent.click(await screen.findByText('oidc-disconnect'));
    expect(await screen.findByText('auth.disconnect.titleOther')).toBeTruthy();
    expect(screen.getByText('auth.disconnect.keepPassword (2)')).toBeTruthy();
    fireEvent.click(button('auth.actions.disconnect'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/auth/disconnect', {}));
    await waitFor(() => expect(auth.refreshMe).toHaveBeenCalled());
    expect(tenant.refreshTenantInfo).toHaveBeenCalled();
  });

  it('hands the result of a test to the card and takes it out of the address', async () => {
    api.get.mockResolvedValue({ data: NOT_CONNECTED });
    window.sessionStorage.setItem('kanap.oidcTestStarted', '1');
    renderPage(`/admin/auth?keep=1#${new URLSearchParams({ oidcTest: JSON.stringify({ ok: false, code: 'oidc_clock', detail: '<b>300 s</b>' }) })}`);
    expect(await screen.findByText(/test:\{"ok":false,"code":"oidc_clock","detail":"<b>300 s<\/b>"\}/)).toBeTruthy();
    expect(screen.getByTestId('address').textContent).toBe('/admin/auth?keep=1');
  });

  it('gives the card to a reader without the right to write', async () => {
    auth.rights = { organization: 'reader' };
    api.get.mockResolvedValue({ data: NOT_CONNECTED });
    renderPage();
    expect(await screen.findByText(/oidc-card write:false/)).toBeTruthy();
  });
});

describe('AdminAuthPage on site', () => {
  // An installation without its Microsoft application, never connected: the page exists for the
  // operator to set the application.
  function withoutApplication() {
    site.singleTenant = true;
    features.sso = false;
    auth.tenantAuth = { sso_provider: 'none', sso_enabled: false };
    api.get.mockResolvedValue({ data: NOT_CONNECTED });
  }

  it('shows the operator of the installation the card of the application', async () => {
    withoutApplication();
    auth.claims = { isGlobalAdmin: true };
    renderPage();
    expect(await screen.findByText('entra-application-card')).toBeTruthy();
    expect(screen.getByText('auth.entra.appMissing')).toBeTruthy();
  });

  it('shows an organization administrator who is not the operator the missing application, without the card', async () => {
    withoutApplication();
    auth.rights = { organization: 'admin', users: 'admin' };
    renderPage();
    expect(await screen.findByText('auth.entra.appMissing')).toBeTruthy();
    expect(screen.queryByText('entra-application-card')).toBeNull();
  });

  it('keeps the card from an Administrator whose data access is limited', async () => {
    withoutApplication();
    auth.claims = { isGlobalAdmin: true };
    auth.dataAccess = { mode: 'limited' };
    renderPage();
    expect(await screen.findByText('auth.entra.appMissing')).toBeTruthy();
    expect(screen.queryByText('entra-application-card')).toBeNull();
  });

  it('never shows the card in the cloud', async () => {
    auth.claims = { isGlobalAdmin: true };
    api.get.mockResolvedValue({ data: settings({}) });
    renderPage();
    expect(await screen.findByText('auth.entra.connected')).toBeTruthy();
    expect(screen.queryByText('entra-application-card')).toBeNull();
  });
});
