import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../design';
import { SettingsPage } from '../settings';
import OidcSignInCard, { oidcTestOf, returnedOidcTest, type OidcState, type OidcTestOutcome } from './OidcSignInCard';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const refreshMe = vi.hoisted(() => vi.fn(async () => undefined));
const refreshTenantInfo = vi.hoisted(() => vi.fn(async () => undefined));
const t = vi.hoisted(() => (key: string) => key);

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ refreshMe }) }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ refreshTenantInfo }) }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../api', () => ({ default: api }));

const SETTINGS = {
  display_name: 'Keycloak', issuer: 'https://sso.example.test/realms/company', client_id: 'kadratis',
  scopes: 'openid profile email', email_claim: 'email', require_verified_email: true,
};
const EMPTY: OidcState = {
  settings: null, encryption_available: true, email_available: true, tested: false, last_test: null, active: false, sign_in_open: false,
  administrator_has_password: true, redirect_uri: 'https://company.example.test/api/auth/oidc/callback',
};
const SAVED: OidcState = { ...EMPTY, settings: SETTINGS };
const TESTED: OidcState = { ...SAVED, tested: true, last_test: { ok: true, code: null, detail: null, at: '2026-12-24T10:00:00Z' } };
const ON: OidcState = { ...TESTED, active: true, sign_in_open: true };

const onDisconnect = vi.fn();
const originalLocation = window.location;
const assign = vi.fn();

function show(state: OidcState, props: { canWrite?: boolean; microsoftConnected?: boolean; returnedTest?: OidcTestOutcome | null } = {}) {
  api.get.mockResolvedValue({ data: state });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const canWrite = props.canWrite ?? true;
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <SettingsPage title="page" readOnly={!canWrite}>
              <OidcSignInCard canWrite={canWrite} microsoftConnected={props.microsoftConnected ?? false} returnedTest={props.returnedTest ?? null} onDisconnect={onDisconnect} />
            </SettingsPage>
          </MemoryRouter>
        </QueryClientProvider>
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

const field = (name: string) => screen.findByLabelText(`auth.oidc.${name}`) as Promise<HTMLInputElement>;
const type = async (name: string, value: string) => fireEvent.change(await field(name), { target: { value } });
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const setUp = async () => fireEvent.click(await screen.findByRole('button', { name: 'auth.oidc.setUp' }));
const has = (name: string) => screen.queryByRole('button', { name }) !== null;

beforeAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, assign } });
});
afterAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});
beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe('OidcSignInCard', () => {
  it('shows its state and one button while nothing is saved; the form opens and closes', async () => {
    show(EMPTY);
    expect(await screen.findByText('auth.oidc.status.notSetUp')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getAllByRole('button').map((item) => item.textContent).filter(Boolean)).toEqual(['auth.oidc.setUp']);
    await setUp();
    expect(document.activeElement).toBe(await field('displayName'));
    fireEvent.click(button('common:buttons.cancel'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(has('auth.oidc.setUp')).toBe(true);
  });

  it('says the workspace signs in with Microsoft, and lets the settings be prepared', async () => {
    show(EMPTY, { microsoftConnected: true });
    expect(await screen.findByText('auth.oidc.status.notSetUpOther')).toBeTruthy();
    expect(button('auth.oidc.setUp').disabled).toBe(false);
  });

  it('gives a reader the state alone while nothing is saved', async () => {
    show(EMPTY, { canWrite: false });
    expect(await screen.findByText('auth.oidc.status.notSetUp')).toBeTruthy();
    expect(has('auth.oidc.setUp')).toBe(false);
  });

  it('saves what is typed, then sends the administrator to the server', async () => {
    show(EMPTY);
    await setUp();
    expect(button('common:connectionCard.test').disabled).toBe(true);
    expect((await field('returnAddress')).value).toBe(EMPTY.redirect_uri);
    await type('displayName', ' Keycloak ');
    await type('issuer', SETTINGS.issuer);
    await type('clientId', 'kadratis');
    expect(button('auth.oidc.saveAndTest').disabled).toBe(true);
    await type('clientSecret', 's3cret');
    api.put.mockResolvedValue({ data: SAVED });
    api.post.mockResolvedValue({ data: { url: 'https://sso.example.test/authorize?x=1' } });
    fireEvent.click(button('auth.oidc.saveAndTest'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://sso.example.test/authorize?x=1'));
    expect(returnedOidcTest('#oidcTest={"ok":true}')).toEqual({ ok: true });
    expect(api.put).toHaveBeenCalledWith('/admin/auth/oidc', {
      display_name: 'Keycloak', issuer: SETTINGS.issuer, client_id: 'kadratis', client_secret: 's3cret', scopes: '', email_claim: '', require_verified_email: true,
    });
    expect(api.post).toHaveBeenCalledWith('/admin/auth/oidc/test', {});
  });

  it('puts a refused address under its field, and starts no test', async () => {
    show(SAVED);
    await type('issuer', 'http://sso.example.test');
    await type('clientSecret', 's3cret');
    api.put.mockRejectedValue({ response: { status: 400, data: { code: 'oidc_https_required', message: 'x' } } });
    fireEvent.click(button('auth.oidc.saveAndTest'));
    await waitFor(async () => expect((await field('issuer')).getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText('errors:oidc_https_required')).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    expect((await field('issuer')).value).toBe('http://sso.example.test');
  });

  it('says the cause of a failed test, with the words of the server and the guide', async () => {
    show(SAVED);
    await field('issuer');
    api.post.mockResolvedValue({ data: { ok: false, code: 'oidc_client_refused', detail: 'invalid_client' } });
    fireEvent.click(button('common:connectionCard.test'));
    expect(await screen.findByText(/errors:oidc_client_refused \(invalid_client\)/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'auth.oidc.guide' }).getAttribute('href')).toContain('on-premise/sso-openid-connect');
    expect(assign).not.toHaveBeenCalled();
  });

  it('shows the fields received on the return, then turns the sign-in on', async () => {
    show(TESTED, { returnedTest: { ok: true, claims: [['email', 'alice@example.test'], ['email_verified', 'true']] } });
    const received = await screen.findByRole('table', { name: 'auth.oidc.fieldsReceived' });
    expect(within(received).getByText('alice@example.test')).toBeTruthy();
    expect(screen.getByText('auth.oidc.testPassed')).toBeTruthy();
    api.post.mockResolvedValue({ data: ON });
    const reread = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    fireEvent.click(button('auth.oidc.turnOn'));
    expect(await screen.findByText('auth.oidc.status.on')).toBeTruthy();
    expect(api.post).toHaveBeenCalledWith('/admin/auth/oidc/activate', {});
    // The page reads its settings again: Disconnect and the Microsoft card depend on them.
    expect(reread).toHaveBeenCalledWith({ queryKey: ['admin-auth-settings'] });
    reread.mockRestore();
    await waitFor(() => expect(refreshTenantInfo).toHaveBeenCalled());
    expect(refreshMe).toHaveBeenCalled();
  });

  it('warns before turning on while no administrator has a password', async () => {
    show({ ...TESTED, administrator_has_password: false });
    await field('issuer');
    fireEvent.click(button('auth.oidc.turnOn'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('auth.oidc.noPasswordMessage')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(button('auth.oidc.turnOn').disabled).toBe(false));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('waits for the Microsoft disconnect before turning on', async () => {
    show(TESTED, { microsoftConnected: true });
    expect(await screen.findByText('auth.oidc.status.testedOther')).toBeTruthy();
    expect(button('auth.oidc.turnOn').disabled).toBe(true);
    expect(button('common:connectionCard.test').disabled).toBe(false);
  });

  it('locks the server address while people sign in with it, and offers Disconnect', async () => {
    show(ON);
    expect((await field('issuer')).readOnly).toBe(true);
    expect((await field('scopes')).readOnly).toBe(false);
    expect(has('auth.oidc.turnOn')).toBe(false);
    expect(has('common:buttons.remove')).toBe(false);
    fireEvent.click(button('auth.actions.disconnect'));
    expect(onDisconnect).toHaveBeenCalled();
  });

  it('does not say all is well while the last test failed', async () => {
    show({ ...ON, last_test: { ok: false, code: 'oidc_redirect_refused', detail: null, at: '2026-12-24T11:00:00Z' } });
    expect(await screen.findByText('auth.oidc.status.onFailed')).toBeTruthy();
    expect(screen.queryByText('auth.oidc.status.on')).toBeNull();
  });

  it('says the sign-in is closed after a change of its settings', async () => {
    show({ ...ON, tested: false, sign_in_open: false, last_test: null });
    expect(await screen.findByText('auth.oidc.status.closed')).toBeTruthy();
  });

  it('asks for the secret again with another server, and keeps the saved one otherwise', async () => {
    show(SAVED);
    await type('displayName', 'Company');
    api.put.mockResolvedValue({ data: { ...SAVED, settings: { ...SETTINGS, display_name: 'Company' } } });
    fireEvent.click(button('common:buttons.save'));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1]).not.toHaveProperty('client_secret');
    await waitFor(() => expect(has('common:buttons.save')).toBe(false));
    await type('issuer', 'https://other.example.test');
    expect(button('common:buttons.save').disabled).toBe(true);
  });

  it('shows a reader the settings, without any action', async () => {
    show(SAVED, { canWrite: false });
    expect((await field('issuer')).readOnly).toBe(true);
    for (const name of ['common:connectionCard.test', 'common:buttons.save', 'common:buttons.remove', 'auth.oidc.turnOn']) {
      expect(has(name), name).toBe(false);
    }
  });

  it('names the missing encryption key before anything is typed', async () => {
    show({ ...EMPTY, encryption_available: false });
    await setUp();
    expect(await screen.findByText(/errors:OIDC_ENCRYPTION_KEY_MISSING/)).toBeTruthy();
    expect(screen.queryByText(/auth\.oidc\.noEmail/)).toBeNull();
  });

  it('says what a missing e-mail service prevents', async () => {
    show({ ...EMPTY, email_available: false });
    await setUp();
    expect(await screen.findByText(/auth\.oidc\.noEmail/)).toBeTruthy();
  });
});

describe('oidcTestOf', () => {
  const hash = (value: unknown) => `#${new URLSearchParams({ oidcTest: typeof value === 'string' ? value : JSON.stringify(value) })}`;
  it('reads a result, and drops what is not one', () => {
    expect(oidcTestOf(hash({ ok: true, claims: [['sub', '1'], ['x', 2], 'y'] }))).toEqual({ ok: true, claims: [['sub', '1']] });
    expect(oidcTestOf(hash({ ok: false, code: 'forbidden', detail: 'd' }))).toEqual({ ok: false, detail: 'd' });
    expect(oidcTestOf(hash('not json'))).toBeNull();
    expect(oidcTestOf(hash({ ok: 'yes' }))).toBeNull();
    expect(oidcTestOf('')).toBeNull();
  });
  it('shows nothing in a tab that started no test: anyone can write a link', () => {
    expect(returnedOidcTest(hash({ ok: true }))).toBeNull();
  });
});
