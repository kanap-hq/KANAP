import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import InstallationEmailPage from './InstallationEmailPage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';

// The installation's Email page: on site the choice of provider above one card, in the cloud
// Resend alone; a provider set in the configuration file is locked, says what it lacks and keeps
// Test. A new password always goes with the server address, port and TLS mode; a change of one of
// them asks for the password again; Replace then Escape sends nothing.

vi.mock('../../api', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
const features = vi.hoisted(() => ({ singleTenant: true, refresh: null as null | (() => Promise<boolean>) }));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({ isSingleTenant: features.singleTenant, refresh: features.refresh }),
}));

type Setting = Record<string, unknown>;
const value = (v: unknown, extra: Setting = {}): Setting => ({
  value: v, default: null, source: v == null ? 'default' : 'database', locked: false, file_unreadable: false, ...extra,
});
const secret = (hasValue: boolean, extra: Setting = {}): Setting => ({
  has_value: hasValue, stored_unreadable: false, source: hasValue ? 'database' : 'default', locked: false, file_unreadable: false, ...extra,
});
const RESEND_DEFAULT = 'Kadratis <no-reply@kadratis.com>';

/** As `GET admin/installation/email` answers on site, nothing set. */
function siteState(settings: Record<string, Setting> = {}, encryption = true) {
  return {
    encryption_available: encryption,
    settings: {
      smtp_host: value(null, { max_length: 253 }),
      smtp_port: { value: 587, default: 587, source: 'default', locked: false, file_unreadable: false, min: 1, max: 65535 },
      smtp_secure: { value: false, default: false, source: 'default', locked: false, file_unreadable: false },
      smtp_user: value(null, { max_length: 320 }),
      smtp_password: secret(false, { max_length: 1024 }),
      smtp_from: value(null, { max_length: 400 }),
      resend_api_key: secret(false, { max_length: 512 }),
      resend_from_email: { value: RESEND_DEFAULT, default: RESEND_DEFAULT, source: 'default', locked: false, file_unreadable: false, max_length: 400 },
      provider: value(null, { values: ['smtp', 'resend'] }),
      ...settings,
    },
  };
}

/** An SMTP server saved on the screen, with a user and its password. */
const STORED_SMTP = {
  provider: value('smtp', { values: ['smtp', 'resend'] }),
  smtp_host: value('mail.example.test', { max_length: 253 }),
  smtp_port: { value: 2525, default: 587, source: 'database', locked: false, file_unreadable: false, min: 1, max: 65535 },
  smtp_user: value('mailer', { max_length: 320 }),
  smtp_password: secret(true, { max_length: 1024 }),
  smtp_from: value('Kadratis <noreply@example.test>', { max_length: 400 }),
};

let state: ReturnType<typeof siteState>;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <InstallationEmailPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const card = (name: string) => screen.findByRole('region', { name });
const button = (region: HTMLElement, name: string) => within(region).getByRole('button', { name }) as HTMLButtonElement;
const typeIn = (label: string, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const refusal = (code: string, setting: string) => Object.assign(new Error('Bad Request'), {
  response: { status: 400, data: { statusCode: 400, code, setting, message: 'An English sentence of the server.' } },
});

describe('InstallationEmailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    features.singleTenant = true;
    features.refresh = vi.fn(async () => true);
    state = siteState();
    (api.get as any).mockImplementation((url: string) => {
      if (url === '/admin/installation/email') return Promise.resolve({ data: state });
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });
    (api.patch as any).mockImplementation(async () => ({ data: state }));
    (api.post as any).mockImplementation(async () => ({ data: { ok: true, tested_at: '2026-11-29T10:42:00.000Z' } }));
  });

  it('on site, saves the SMTP server with its provider, then refreshes the public configuration', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    expect(screen.getByRole('radiogroup', { name: 'Send through' })).toBeTruthy();
    expect((screen.getByLabelText('Port') as HTMLInputElement).placeholder).toBe('587');
    expect(button(smtp, 'Save').disabled).toBe(true);
    expect(button(smtp, 'Test').disabled).toBe(true);
    typeIn('Server address', 'relay.example.test');
    typeIn('Sender', 'Kadratis <noreply@example.test>');
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', {
      provider: 'smtp', smtp_host: 'relay.example.test', smtp_from: 'Kadratis <noreply@example.test>',
    });
    await waitFor(() => expect(features.refresh).toHaveBeenCalledTimes(1));
  });

  it('sends a typed password with the server address, port and TLS mode, to Test and to Save', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('User name', 'mailer');
    typeIn('Password', 'typed-secret');
    typeIn('Sender', 'S <s@example.test>');
    fireEvent.click(button(smtp, 'Test'));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/admin/installation/email/test', {
      provider: 'smtp', smtp_host: 'relay.example.test', smtp_port: null, smtp_secure: null, smtp_user: 'mailer',
      smtp_from: 'S <s@example.test>', smtp_password: 'typed-secret',
    });
    expect(await within(smtp).findByText('Test message sent to your address')).toBeTruthy();
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect((api.patch as any).mock.calls[0][1]).toMatchObject({ smtp_password: 'typed-secret', smtp_host: 'relay.example.test', smtp_port: null, smtp_secure: null });
    expect(Object.keys((api.patch as any).mock.calls[0][1])).toEqual(expect.arrayContaining(['smtp_host', 'smtp_port', 'smtp_secure', 'smtp_password']));
  });

  it('asks for the password again when the server changes, and sends it with the new server', async () => {
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    expect(within(smtp).getByRole('button', { name: /Replace/ })).toBeTruthy();
    typeIn('Server address', 'other.example.test');
    expect(within(smtp).getByText('The address changed: enter it again.')).toBeTruthy();
    expect(button(smtp, 'Save').disabled).toBe(true);
    expect(button(smtp, 'Test').disabled).toBe(true);
    // The same server written another way keeps the password.
    typeIn('Server address', ' MAIL.example.test ');
    expect(within(smtp).queryByText('The address changed: enter it again.')).toBeNull();
    // Implicit TLS is part of the destination too.
    fireEvent.click(within(smtp).getByLabelText('Implicit TLS'));
    expect(within(smtp).getByText('The address changed: enter it again.')).toBeTruthy();
    fireEvent.click(within(smtp).getByLabelText('Implicit TLS'));
    typeIn('Server address', 'other.example.test');
    typeIn('Password', 'new-secret');
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', {
      // TLS switched on and off again: written as off, which it already was.
      provider: 'smtp', smtp_host: 'other.example.test', smtp_port: 2525, smtp_secure: false, smtp_password: 'new-secret',
    });
  });

  it('reads the refusal of the password under its field, in the words of the screen', async () => {
    state = siteState(STORED_SMTP);
    (api.patch as any).mockRejectedValueOnce(refusal('email_smtp_password_required', 'smtp_password'));
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('User name', 'other-user');
    fireEvent.click(button(smtp, 'Save'));
    expect(await within(smtp).findByText('Enter the password: a saved password does not follow a new server, port or TLS mode.')).toBeTruthy();
    expect(within(smtp).queryByText('An English sentence of the server.')).toBeNull();
    expect(screen.getByLabelText('User name')).toHaveProperty('value', 'other-user');
  });

  it('Replace then Escape goes back to the saved password and sends nothing; Replace then empty sends nothing', async () => {
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    fireEvent.click(within(smtp).getByRole('button', { name: /Replace/ }));
    const field = await within(smtp).findByLabelText('Password');
    expect((field as HTMLInputElement).value).toBe('');
    expect(button(smtp, 'Save').disabled).toBe(true);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(await within(smtp).findByRole('button', { name: /Replace/ })).toBeTruthy();
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('without an encryption key, refuses a typed password on the screen and still tests it', async () => {
    state = siteState({}, false);
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('User name', 'mailer');
    typeIn('Password', 'typed-secret');
    expect(within(smtp).getByText('To save a password here, add the encryption key to the configuration file.')).toBeTruthy();
    expect(button(smtp, 'Save').disabled).toBe(true);
    expect(button(smtp, 'Test').disabled).toBe(false);
    fireEvent.click(button(smtp, 'Test'));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect((api.post as any).mock.calls[0][1]).toMatchObject({ smtp_password: 'typed-secret' });
  });

  it('refuses a port outside its bounds on the screen, without sending it', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('Port', '70000');
    expect(within(smtp).getByText('Enter a whole number from 1 to 65535.')).toBeTruthy();
    expect(button(smtp, 'Save').disabled).toBe(true);
    expect(button(smtp, 'Test').disabled).toBe(true);
    typeIn('Port', '2525');
    expect(within(smtp).queryByText('Enter a whole number from 1 to 65535.')).toBeNull();
    expect(button(smtp, 'Save').disabled).toBe(false);
  });

  it('says why a test failed, from its code', async () => {
    (api.post as any).mockResolvedValueOnce({ data: { ok: false, code: 'email_test_auth_rejected', tested_at: '2026-11-29T10:42:00.000Z' } });
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    fireEvent.click(button(smtp, 'Test'));
    expect(await within(smtp).findByText(/The server refused the user name or the password\./)).toBeTruthy();
  });

  it('switches to Resend and saves the provider with the card', async () => {
    state = siteState(STORED_SMTP);
    renderPage();
    await card('SMTP server');
    fireEvent.click(screen.getByLabelText('Resend'));
    const resend = await card('Resend');
    expect((screen.getByLabelText('Sender') as HTMLInputElement).placeholder).toBe(RESEND_DEFAULT);
    fireEvent.click(button(resend, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { provider: 'resend' }));
  });

  it('shows a provider set in the configuration file alone, locked, with what it lacks and Test', async () => {
    state = siteState({
      provider: value('smtp', { source: 'default', locked: true, values: ['smtp', 'resend'] }),
      smtp_host: value('file.example.test', { source: 'file', locked: true }),
      smtp_port: { value: 587, default: 587, source: 'default', locked: true, file_unreadable: false, min: 1, max: 65535 },
      smtp_secure: { value: false, default: false, source: 'default', locked: true, file_unreadable: false },
      smtp_user: value(null, { locked: true }),
      smtp_password: secret(false, { locked: true }),
      smtp_from: value(null, { locked: true }),
    });
    renderPage();
    const smtp = await card('SMTP server');
    expect(screen.queryByRole('radiogroup', { name: 'Send through' })).toBeNull();
    expect(within(smtp).getByText('Set in the configuration file')).toBeTruthy();
    expect(within(smtp).getByText('The sender (SMTP_FROM) is missing from the configuration file: no email is sent.')).toBeTruthy();
    expect((screen.getByLabelText('Server address') as HTMLInputElement).value).toBe('file.example.test');
    expect(within(smtp).queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.click(button(smtp, 'Test'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/installation/email/test', {}));
  });

  it('in the cloud, shows Resend alone; set in the file, it is locked and tested on the file', async () => {
    features.singleTenant = false;
    state = {
      encryption_available: true,
      settings: {
        resend_api_key: secret(true, { source: 'file', locked: true }),
        resend_from_email: { value: 'Kadratis <mail@kadratis.test>', default: RESEND_DEFAULT, source: 'file', locked: true, file_unreadable: false, max_length: 400 },
      },
    } as any;
    (api.post as any).mockResolvedValueOnce({ data: { ok: false, code: 'email_test_resend_key_rejected', tested_at: '2026-11-29T10:42:00.000Z' } });
    renderPage();
    const resend = await card('Resend');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('region', { name: 'SMTP server' })).toBeNull();
    expect(within(resend).getByText('Set in the configuration file')).toBeTruthy();
    fireEvent.click(button(resend, 'Test'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/installation/email/test', {}));
    expect(await within(resend).findByText(/Resend refused the API key\./)).toBeTruthy();
  });

  it('in the cloud, saves a typed Resend key without a provider', async () => {
    features.singleTenant = false;
    state = { encryption_available: true, settings: { resend_api_key: secret(false), resend_from_email: siteState().settings.resend_from_email } } as any;
    renderPage();
    const resend = await card('Resend');
    typeIn('API key', 're_typed');
    fireEvent.click(button(resend, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { resend_api_key: 're_typed' }));
  });
});
