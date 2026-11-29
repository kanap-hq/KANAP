import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
/** What the throttler answers past the limit of tests: no code, an English message. */
const throttled = () => Object.assign(new Error('Request failed with status code 429'), {
  code: 'ERR_BAD_REQUEST',
  response: { status: 429, data: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' } },
});
/** A failure without a known code: the screen's sentence, never the server's. */
const crashed = () => Object.assign(new Error('Request failed with status code 500'), {
  code: 'ERR_BAD_RESPONSE',
  response: { status: 500, data: { statusCode: 500, message: 'Internal server error' } },
});
/** A refusal whose code the screen does not know: its English message never shows. */
const unknownRefusal = () => Object.assign(new Error('Request failed with status code 400'), {
  code: 'ERR_BAD_REQUEST',
  response: { status: 400, data: { statusCode: 400, code: 'some_new_code', message: 'An English sentence of the server.' } },
});

type Gesture = 'emptyUser' | 'typePassword' | 'typeUser' | 'changeHost';
const permutations = <T,>(items: T[]): T[][] => (items.length <= 1 ? [items]
  : items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest])));
/** The orders of three gestures, each also with a change of address second or third: 18 suites. */
const GESTURE_SEQUENCES: Gesture[][] = permutations<Gesture>(['emptyUser', 'typePassword', 'typeUser']).flatMap((order) => [
  order,
  [order[0], 'changeHost', order[1], order[2]],
  [order[0], order[1], 'changeHost', order[2]],
]);
const PASSWORD_REMOVED_NOTE = 'The saved password is removed with the user name.';

/** The card states of the reference table, as `GET` answers them, and the answer of a removal. */
type CardState = 'nothing saved' | 'SMTP saved without a user' | 'SMTP with a user and a password' | 'SMTP with an unreadable password'
  | 'Resend with a key' | 'Resend with an unreadable key' | 'locked by the file' | 'Resend locked by the file';
type CardGesture = 'empty the address' | 'empty the sender' | 'empty the port' | 'empty the user name' | 'Replace, then an empty field'
  | 'Replace, type, then erase' | 'change the address';
type Expected = {
  /** Save after the gesture: on, off, or not shown (a card set in the file). */
  save: 'on' | 'off' | 'absent';
  /** Save asks the removal confirmation (answered Remove). */
  confirm?: boolean;
  /** The body Save sends; null: no request. */
  body: Record<string, unknown> | null;
  /** A text the card shows after Save (or after the gesture when nothing is sent). */
  after?: string;
  /** A field and the value it shows after the gesture (a card set in the file keeps the file's). */
  shown?: [string, string];
  /** The body Test sends after the gesture. */
  test?: Record<string, unknown>;
};
const NEVER_TESTED = 'Never tested';
const SAVED = 'Saved, not tested yet';
const NEEDS_SENDER = 'An SMTP server needs a sender.';
const ASKS_PASSWORD = 'The address changed: enter it again.';
const EMPTY_CARD = { smtp_host: null, smtp_port: null, smtp_secure: null, smtp_user: null, smtp_password: null, smtp_from: null };
const OFF: Expected = { save: 'off', body: null };
const FILE_SMTP: Expected = { save: 'absent', body: null, shown: ['Server address', 'file.example.test'], test: {} };
const FILE_RESEND: Expected = { save: 'absent', body: null, shown: ['Sender', 'Kadratis <file@example.test>'], test: {} };
const ASKS_USER_PASSWORD = 'Enter the password for this user.';
const UNREADABLE_KEY_REMOVED: Expected = { save: 'on', confirm: true, body: { resend_api_key: null }, after: NEVER_TESTED };

/** The states of the table and, for a removal, the state the server answers. */
function tableState(name: CardState) {
  const provider = (v: string) => value(v, { values: ['smtp', 'resend'] });
  const resendFrom = { value: 'Kadratis <mail@example.test>', default: RESEND_DEFAULT, source: 'database', locked: false, file_unreadable: false, max_length: 400 };
  switch (name) {
    case 'nothing saved': return { card: 'SMTP server', state: siteState(), removed: siteState() };
    case 'SMTP saved without a user': return {
      card: 'SMTP server',
      state: siteState({
        provider: provider('smtp'),
        smtp_host: value('mail.example.test', { max_length: 253 }),
        smtp_port: { value: 2525, default: 587, source: 'database', locked: false, file_unreadable: false, min: 1, max: 65535 },
        smtp_from: value('Kadratis <noreply@example.test>', { max_length: 400 }),
      }),
      removed: siteState({ provider: provider('smtp') }),
    };
    case 'SMTP with a user and a password': return { card: 'SMTP server', state: siteState(STORED_SMTP), removed: siteState({ provider: provider('smtp') }) };
    case 'SMTP with an unreadable password': return {
      card: 'SMTP server',
      state: siteState({ ...STORED_SMTP, smtp_password: secret(false, { stored_unreadable: true, source: 'database', max_length: 1024 }) }),
      removed: siteState({ provider: provider('smtp') }),
    };
    case 'Resend with an unreadable key': return {
      card: 'Resend',
      state: siteState({ provider: provider('resend'), resend_api_key: secret(false, { stored_unreadable: true, max_length: 512 }), resend_from_email: resendFrom }),
      removed: siteState({ provider: provider('resend'), resend_from_email: resendFrom }),
    };
    case 'Resend locked by the file': {
      const locked = siteState({
        provider: value('resend', { source: 'default', locked: true, values: ['smtp', 'resend'] }),
        resend_api_key: secret(true, { source: 'file', locked: true }),
        resend_from_email: { value: 'Kadratis <file@example.test>', default: RESEND_DEFAULT, source: 'file', locked: true, file_unreadable: false, max_length: 400 },
      });
      return { card: 'Resend', state: locked, removed: locked };
    }
    case 'Resend with a key': return {
      card: 'Resend',
      state: siteState({ provider: provider('resend'), resend_api_key: secret(true, { max_length: 512 }), resend_from_email: resendFrom }),
      removed: siteState({ provider: provider('resend'), resend_from_email: resendFrom }),
    };
    case 'locked by the file': {
      const locked = siteState({
        provider: value('smtp', { source: 'default', locked: true, values: ['smtp', 'resend'] }),
        smtp_host: value('file.example.test', { source: 'file', locked: true }),
        smtp_port: { value: 587, default: 587, source: 'default', locked: true, file_unreadable: false, min: 1, max: 65535 },
        smtp_secure: { value: false, default: false, source: 'default', locked: true, file_unreadable: false },
        smtp_user: value('mailer', { source: 'file', locked: true }),
        smtp_password: secret(true, { source: 'file', locked: true }),
        smtp_from: value('Kadratis <file@example.test>', { source: 'file', locked: true }),
      });
      return { card: 'SMTP server', state: locked, removed: locked };
    }
  }
}

/** The reference: every state of the card against every gesture. */
const CARD_TABLE: Array<[CardState, CardGesture, Expected]> = [
  ['nothing saved', 'empty the address', OFF],
  ['nothing saved', 'empty the sender', OFF],
  ['nothing saved', 'empty the port', OFF],
  ['nothing saved', 'empty the user name', OFF],
  ['nothing saved', 'Replace, then an empty field', OFF],
  ['nothing saved', 'Replace, type, then erase', OFF],
  ['nothing saved', 'change the address', { save: 'on', body: null, after: NEEDS_SENDER }],
  ['SMTP saved without a user', 'empty the address', { save: 'on', confirm: true, body: EMPTY_CARD, after: NEVER_TESTED }],
  ['SMTP saved without a user', 'empty the sender', { save: 'on', body: null, after: NEEDS_SENDER }],
  ['SMTP saved without a user', 'empty the port', { save: 'on', body: { provider: 'smtp', smtp_port: null }, after: SAVED }],
  ['SMTP saved without a user', 'empty the user name', OFF],
  ['SMTP saved without a user', 'Replace, then an empty field', OFF],
  ['SMTP saved without a user', 'Replace, type, then erase', OFF],
  ['SMTP saved without a user', 'change the address', { save: 'on', body: { provider: 'smtp', smtp_host: 'other.example.test' }, after: SAVED }],
  ['SMTP with a user and a password', 'empty the address', { save: 'on', confirm: true, body: EMPTY_CARD, after: NEVER_TESTED }],
  ['SMTP with a user and a password', 'empty the sender', { save: 'on', body: null, after: NEEDS_SENDER }],
  ['SMTP with a user and a password', 'empty the port', { save: 'off', body: null, after: ASKS_PASSWORD }],
  ['SMTP with a user and a password', 'empty the user name', { save: 'on', body: { provider: 'smtp', smtp_user: null, smtp_password: null }, after: SAVED }],
  ['SMTP with a user and a password', 'Replace, then an empty field', OFF],
  ['SMTP with a user and a password', 'Replace, type, then erase', OFF],
  ['SMTP with a user and a password', 'change the address', { save: 'off', body: null, after: ASKS_PASSWORD }],
  ['SMTP with an unreadable password', 'empty the address', { save: 'on', confirm: true, body: EMPTY_CARD, after: NEVER_TESTED }],
  // The password that cannot be read is asked first: the user has none that applies.
  ['SMTP with an unreadable password', 'empty the sender', { save: 'on', body: null, after: ASKS_USER_PASSWORD }],
  ['SMTP with an unreadable password', 'empty the port', { save: 'on', body: null, after: ASKS_USER_PASSWORD }],
  ['SMTP with an unreadable password', 'empty the user name', { save: 'on', body: { provider: 'smtp', smtp_user: null, smtp_password: null }, after: SAVED }],
  ['SMTP with an unreadable password', 'Replace, then an empty field', OFF],
  ['SMTP with an unreadable password', 'Replace, type, then erase', OFF],
  ['SMTP with an unreadable password', 'change the address', { save: 'on', body: null, after: ASKS_USER_PASSWORD }],
  ['Resend with a key', 'empty the address', OFF],
  ['Resend with a key', 'empty the sender', { save: 'on', body: { provider: 'resend', resend_from_email: null }, after: SAVED }],
  ['Resend with a key', 'empty the port', OFF],
  ['Resend with a key', 'empty the user name', OFF],
  ['Resend with a key', 'Replace, then an empty field', { save: 'on', confirm: true, body: { resend_api_key: null }, after: NEVER_TESTED }],
  ['Resend with a key', 'Replace, type, then erase', { save: 'on', confirm: true, body: { resend_api_key: null }, after: NEVER_TESTED }],
  ['Resend with a key', 'change the address', OFF],
  // An unreadable key: Save removes it from the start; the gestures of the SMTP card do not apply.
  ['Resend with an unreadable key', 'empty the address', UNREADABLE_KEY_REMOVED],
  ['Resend with an unreadable key', 'empty the sender', { ...UNREADABLE_KEY_REMOVED, body: { resend_from_email: null, resend_api_key: null } }],
  ['Resend with an unreadable key', 'empty the port', UNREADABLE_KEY_REMOVED],
  ['Resend with an unreadable key', 'empty the user name', UNREADABLE_KEY_REMOVED],
  ['Resend with an unreadable key', 'Replace, then an empty field', UNREADABLE_KEY_REMOVED],
  ['Resend with an unreadable key', 'Replace, type, then erase', UNREADABLE_KEY_REMOVED],
  ['Resend with an unreadable key', 'change the address', UNREADABLE_KEY_REMOVED],
  ['locked by the file', 'empty the address', FILE_SMTP],
  ['locked by the file', 'empty the sender', FILE_SMTP],
  ['locked by the file', 'empty the port', FILE_SMTP],
  ['locked by the file', 'empty the user name', FILE_SMTP],
  ['locked by the file', 'Replace, then an empty field', FILE_SMTP],
  ['locked by the file', 'Replace, type, then erase', FILE_SMTP],
  ['locked by the file', 'change the address', FILE_SMTP],
  ['Resend locked by the file', 'empty the address', FILE_RESEND],
  ['Resend locked by the file', 'empty the sender', FILE_RESEND],
  ['Resend locked by the file', 'empty the port', FILE_RESEND],
  ['Resend locked by the file', 'empty the user name', FILE_RESEND],
  ['Resend locked by the file', 'Replace, then an empty field', FILE_RESEND],
  ['Resend locked by the file', 'Replace, type, then erase', FILE_RESEND],
  ['Resend locked by the file', 'change the address', FILE_RESEND],
];

/** The field each gesture writes in, and what it writes; null: Replace. */
const GESTURE_FIELD: Record<CardGesture, [string, string] | null> = {
  'empty the address': ['Server address', ''],
  'empty the sender': ['Sender', ''],
  'empty the port': ['Port', ''],
  'empty the user name': ['User name', ''],
  'Replace, then an empty field': null,
  'Replace, type, then erase': null,
  'change the address': ['Server address', 'other.example.test'],
};

describe('InstallationEmailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A one-time answer a test queued and did not use must not reach the next test.
    for (const method of [api.get, api.patch, api.post]) (method as any).mockReset();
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
      // TLS switched on and off again: back to what the port gives, it follows the port (null).
      provider: 'smtp', smtp_host: 'other.example.test', smtp_port: 2525, smtp_secure: null, smtp_password: 'new-secret',
    });
  });

  it('reads a refusal of the server under its field, in the words of the screen, and keeps the entry', async () => {
    // The configuration file set the server meanwhile: the server refuses the typed password so.
    (api.patch as any).mockRejectedValueOnce(refusal('installation_setting_destination_required', 'smtp_password'));
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('User name', 'mailer');
    typeIn('Password', 'typed-secret');
    typeIn('Sender', 'S <s@example.test>');
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(await within(smtp).findByText('The server settings changed meanwhile: reload the page, then enter the password again.')).toBeTruthy();
    expect(within(smtp).queryByText('An English sentence of the server.')).toBeNull();
    expect(screen.getByLabelText('Server address')).toHaveProperty('value', 'relay.example.test');
  });

  /** The sentence an input is described by (its field's error line). */
  const descriptionOf = (label: string) => (screen.getByLabelText(label).getAttribute('aria-describedby') ?? '')
    .split(' ').filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');

  it('reads a refusal of the sender under the sender: another session removed the server meanwhile', async () => {
    // The page still shows the saved server; the row has no sender any more, so the new address alone is refused.
    state = siteState({
      provider: value('smtp', { values: ['smtp', 'resend'] }),
      smtp_host: value('mail.example.test', { max_length: 253 }),
      smtp_from: value('Kadratis <noreply@example.test>', { max_length: 400 }),
    });
    (api.patch as any).mockRejectedValueOnce(refusal('email_smtp_from_required', 'smtp_from'));
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'other.example.test');
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { provider: 'smtp', smtp_host: 'other.example.test' }));
    await waitFor(() => expect(descriptionOf('Sender')).toContain('An SMTP server needs a sender.'));
    expect(descriptionOf('Server address')).not.toContain('An SMTP server needs a sender.');
    expect(screen.queryByText('An English sentence of the server.')).toBeNull();
    expect(screen.getByLabelText('Server address')).toHaveProperty('value', 'other.example.test');
  });

  it('reads a refusal of the Resend sender under that field, and keeps the entry', async () => {
    state = siteState({ provider: value('resend', { values: ['smtp', 'resend'] }), resend_api_key: secret(true, { max_length: 512 }) });
    (api.patch as any).mockRejectedValueOnce(refusal('installation_setting_invalid', 'resend_from_email'));
    renderPage();
    const resend = await card('Resend');
    typeIn('Sender', 'not an address');
    fireEvent.click(button(resend, 'Save'));
    await waitFor(() => expect(descriptionOf('Sender')).toContain('This value is not accepted.'));
    expect(screen.queryByText('An English sentence of the server.')).toBeNull();
    expect(screen.getByLabelText('Sender')).toHaveProperty('value', 'not an address');
  });

  it('refuses a server without a sender on the screen, under the sender, without a request', async () => {
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Sender', '');
    fireEvent.click(button(smtp, 'Save'));
    expect(await within(smtp).findByText('An SMTP server needs a sender.')).toBeTruthy();
    expect(api.patch).not.toHaveBeenCalled();
    // The refusal goes as soon as the sender or the address that causes it changes.
    typeIn('Server address', 'other.example.test');
    expect(within(smtp).queryByText('An SMTP server needs a sender.')).toBeNull();
  });

  it('removes the saved SMTP server once confirmed: the whole card empty, back to never tested', async () => {
    state = siteState(STORED_SMTP);
    (api.patch as any).mockImplementationOnce(async () => ({ data: siteState({ provider: STORED_SMTP.provider }) }));
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', '');
    // Not a change of address that asks for the password: a removal.
    expect(within(smtp).queryByText('The address changed: enter it again.')).toBeNull();
    expect(within(smtp).getByText('The saved password is removed with the server.')).toBeTruthy();
    expect(button(smtp, 'Test').disabled).toBe(true);
    expect(button(smtp, 'Save').disabled).toBe(false);
    fireEvent.click(button(smtp, 'Save'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove the SMTP server connection?')).toBeTruthy();
    expect(within(dialog).getByText('Its address, user name, password and sender are deleted. No email is sent until another way of sending is set.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', {
      smtp_host: null, smtp_port: null, smtp_secure: null, smtp_user: null, smtp_password: null, smtp_from: null,
    });
    expect(await within(await card('SMTP server')).findByText('Never tested')).toBeTruthy();
    expect((screen.getByLabelText('Server address') as HTMLInputElement).value).toBe('');
  });

  it('removes the saved Resend key with Replace and an empty field, once confirmed; its sender stays', async () => {
    state = siteState({
      provider: value('resend', { values: ['smtp', 'resend'] }),
      resend_api_key: secret(true, { max_length: 512 }),
      resend_from_email: { value: 'Kadratis <mail@example.test>', default: RESEND_DEFAULT, source: 'database', locked: false, file_unreadable: false, max_length: 400 },
    });
    (api.patch as any).mockImplementationOnce(async () => ({ data: siteState({ provider: value('resend', { values: ['smtp', 'resend'] }), resend_from_email: state.settings.resend_from_email }) }));
    renderPage();
    const resend = await card('Resend');
    expect(button(resend, 'Save').disabled).toBe(true);
    fireEvent.click(within(resend).getByRole('button', { name: /Replace/ }));
    expect(button(resend, 'Save').disabled).toBe(false);
    expect(button(resend, 'Test').disabled).toBe(true);
    fireEvent.click(button(resend, 'Save'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove the Resend connection?')).toBeTruthy();
    expect(within(dialog).getByText('The saved API key is deleted. No email is sent through Resend until a key is set.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { resend_api_key: null });
    const after = await card('Resend');
    expect(await within(after).findByText('Never tested')).toBeTruthy();
    expect(within(after).queryByRole('button', { name: /Replace/ })).toBeNull();
    expect((screen.getByLabelText('Sender') as HTMLInputElement).value).toBe('Kadratis <mail@example.test>');
  });

  it('reads an unreadable Resend key as saved, and removes it with an empty field once confirmed', async () => {
    state = siteState({
      provider: value('resend', { values: ['smtp', 'resend'] }),
      resend_api_key: secret(false, { stored_unreadable: true, max_length: 512 }),
    });
    renderPage();
    const resend = await card('Resend');
    expect(within(resend).getByText('Saved, not tested yet')).toBeTruthy();
    expect(within(resend).queryByText('Never tested')).toBeNull();
    expect(button(resend, 'Save').disabled).toBe(false);
    fireEvent.click(button(resend, 'Save'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { resend_api_key: null });
  });

  it('replaces an unreadable Resend key with a typed one, without a confirmation', async () => {
    state = siteState({
      provider: value('resend', { values: ['smtp', 'resend'] }),
      resend_api_key: secret(false, { stored_unreadable: true, max_length: 512 }),
    });
    renderPage();
    const resend = await card('Resend');
    typeIn('API key', 're_new');
    fireEvent.click(button(resend, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { provider: 'resend', resend_api_key: 're_new' });
  });

  it('reads an SMTP server with an unreadable password as saved', async () => {
    state = siteState({ ...STORED_SMTP, smtp_password: secret(false, { stored_unreadable: true, max_length: 1024 }) });
    renderPage();
    const smtp = await card('SMTP server');
    expect(within(smtp).getByText('Saved, not tested yet')).toBeTruthy();
  });

  it('opens one removal confirmation for a double click on Save, on both cards', async () => {
    state = siteState({ ...STORED_SMTP, resend_api_key: secret(true, { max_length: 512 }) });
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', '');
    const smtpSave = button(smtp, 'Save');
    fireEvent.click(smtpSave);
    fireEvent.click(smtpSave);
    await screen.findByRole('dialog');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Once answered, Save asks again.
    fireEvent.click(smtpSave);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByLabelText('Resend'));
    const resend = await card('Resend');
    fireEvent.click(within(resend).getByRole('button', { name: /Replace/ }));
    const resendSave = button(resend, 'Save');
    fireEvent.click(resendSave);
    fireEvent.click(resendSave);
    await screen.findByRole('dialog');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('keeps the saved Resend key when its removal is cancelled, or on Escape in the field', async () => {
    state = siteState({ provider: value('resend', { values: ['smtp', 'resend'] }), resend_api_key: secret(true, { max_length: 512 }) });
    renderPage();
    const resend = await card('Resend');
    fireEvent.click(within(resend).getByRole('button', { name: /Replace/ }));
    fireEvent.click(button(resend, 'Save'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.keyDown(within(resend).getByLabelText('API key'), { key: 'Escape' });
    expect(await within(resend).findByRole('button', { name: /Replace/ })).toBeTruthy();
    expect(button(resend, 'Save').disabled).toBe(true);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('sends nothing when the removal of the SMTP server is cancelled, and keeps the entry', async () => {
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', '');
    fireEvent.click(button(smtp, 'Save'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.patch).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Server address') as HTMLInputElement).value).toBe('');
  });

  it('refuses a user name without a password on the screen, under the password field, without a request', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('User name', 'mailer');
    typeIn('Sender', 'S <s@example.test>');
    fireEvent.click(button(smtp, 'Save'));
    expect(await within(smtp).findByText('Enter the password for this user.')).toBeTruthy();
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByLabelText('User name')).toHaveProperty('value', 'mailer');
    typeIn('Password', 'typed-secret');
    expect(within(smtp).queryByText('Enter the password for this user.')).toBeNull();
  });

  it('says that emptying the user name removes the saved password, and sends its removal', async () => {
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('User name', '');
    expect(within(smtp).getByText('The saved password is removed with the user name.')).toBeTruthy();
    expect(within(smtp).queryByRole('button', { name: /Replace/ })).toBeNull();
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { provider: 'smtp', smtp_user: null, smtp_password: null }));
  });

  it('removes an unreadable saved password with the user name', async () => {
    state = siteState({ ...STORED_SMTP, smtp_password: secret(false, { stored_unreadable: true, source: 'database', max_length: 1024 }) });
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('User name', '');
    expect(within(smtp).getByText('The saved password is removed with the user name.')).toBeTruthy();
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { provider: 'smtp', smtp_user: null, smtp_password: null });
  });

  it.each(GESTURE_SEQUENCES.map((sequence) => [sequence.join(' > '), sequence] as const))(
    'shows in the password field what Save would send: %s',
    async (_name, sequence) => {
      state = siteState(STORED_SMTP);
      renderPage();
      const smtp = await card('SMTP server');
      let typed = '';
      for (const gesture of sequence) {
        if (gesture === 'emptyUser') typeIn('User name', '');
        if (gesture === 'typeUser') typeIn('User name', 'new-user');
        if (gesture === 'changeHost') typeIn('Server address', 'other.example.test');
        if (gesture === 'typePassword') {
          typed = 'new-secret';
          // Typed into the open field, one character first, as a person types.
          if (within(smtp).queryByRole('button', { name: /Replace/ })) fireEvent.click(within(smtp).getByRole('button', { name: /Replace/ }));
          typeIn('Password', 'n');
          typeIn('Password', typed);
        }
        const label = `${sequence.join(' > ')} (after ${gesture})`;
        const dots = !!within(smtp).queryByRole('button', { name: /Replace/ });
        const shown = dots ? null : (within(smtp).getByLabelText('Password') as HTMLInputElement).value;
        const note = !!within(smtp).queryByText(PASSWORD_REMOVED_NOTE);
        // A typed password always shows, open, with its text.
        if (typed) expect([dots, shown], label).toEqual([false, typed]);
        // What Save would send: a refused save keeps the card as it is.
        const calls = (api.patch as any).mock.calls.length;
        (api.patch as any).mockRejectedValueOnce(crashed());
        const save = button(smtp, 'Save');
        if (!save.disabled) {
          await act(async () => { fireEvent.click(save); });
        }
        const body = (api.patch as any).mock.calls.length > calls ? (api.patch as any).mock.calls.at(-1)[1] : undefined;
        if (body) {
          if (!('smtp_password' in body)) expect([shown ?? '', note], label).toEqual(['', false]);
          else if (body.smtp_password === null) expect([dots, shown, note], label).toEqual([false, '', true]);
          else expect([dots, shown, note], label).toEqual([false, body.smtp_password, false]);
        }
        if (dots) expect(body && 'smtp_password' in body, label).toBeFalsy();
      }
    },
  );

  /** A saved Resend key, replaced: the field shows the typed key, after a change of sender too. */
  async function replaceResendKey() {
    state = siteState({ provider: value('resend', { values: ['smtp', 'resend'] }), resend_api_key: secret(true, { max_length: 512 }) });
    renderPage();
    const resend = await card('Resend');
    expect(within(resend).getByRole('button', { name: /Replace/ })).toBeTruthy();
    fireEvent.click(within(resend).getByRole('button', { name: /Replace/ }));
    typeIn('API key', 'r');
    typeIn('API key', 're_new');
    typeIn('Sender', 'Other <other@example.test>');
    return resend;
  }

  it('shows in the Resend key field the key typed after Replace, open', async () => {
    const resend = await replaceResendKey();
    expect(within(resend).queryByRole('button', { name: /Replace/ })).toBeNull();
    expect((within(resend).getByLabelText('API key') as HTMLInputElement).value).toBe('re_new');
  });

  it('sends the Resend key the field shows', async () => {
    const resend = await replaceResendKey();
    fireEvent.click(button(resend, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect((api.patch as any).mock.calls[0][1]).toMatchObject({ resend_api_key: 're_new' });
  });

  it.each(CARD_TABLE)('%s, %s', async (stateName, gesture, expected) => {
    const { card: cardName, state: initial, removed } = tableState(stateName);
    state = initial;
    if (expected.confirm) (api.patch as any).mockImplementationOnce(async () => ({ data: removed }));
    renderPage();
    const region = await card(cardName);
    const field = GESTURE_FIELD[gesture];
    if (field) {
      // A field the card does not have: the gesture does not apply.
      if (screen.queryByLabelText(field[0])) typeIn(field[0], field[1]);
    } else {
      const replace = within(region).queryByRole('button', { name: /Replace/ });
      if (replace) fireEvent.click(replace);
      if (gesture === 'Replace, type, then erase') {
        const secretLabel = cardName === 'Resend' ? 'API key' : 'Password';
        typeIn(secretLabel, 'typed-value');
        typeIn(secretLabel, '');
      }
    }
    const save = within(region).queryByRole('button', { name: 'Save' }) as HTMLButtonElement | null;
    expect(save === null ? 'absent' : save.disabled ? 'off' : 'on').toBe(expected.save);
    if (save && !save.disabled) {
      await act(async () => { fireEvent.click(save); });
      if (expected.confirm) {
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
      } else {
        expect(screen.queryByRole('dialog')).toBeNull();
      }
    }
    if (expected.body) {
      await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
      expect((api.patch as any).mock.calls[0][1]).toEqual(expected.body);
    } else {
      expect(api.patch).not.toHaveBeenCalled();
    }
    if (expected.after) expect(await within(await card(cardName)).findByText(expected.after)).toBeTruthy();
    if (expected.shown) expect((screen.getByLabelText(expected.shown[0]) as HTMLInputElement).value).toBe(expected.shown[1]);
    if (expected.test) {
      fireEvent.click(button(region, 'Test'));
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      expect((api.post as any).mock.calls[0][1]).toEqual(expected.test);
    }
  });

  it('keeps the TLS mode following the port when the switch goes back to what the port gives', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('Sender', 'S <s@example.test>');
    const tls = within(smtp).getByLabelText('Implicit TLS') as HTMLInputElement;
    fireEvent.click(tls);
    fireEvent.click(tls);
    typeIn('Port', '465');
    expect((within(smtp).getByLabelText('Implicit TLS') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect((api.patch as any).mock.calls[0][1]).not.toHaveProperty('smtp_secure');
  });

  it('reads a saved TLS mode equal to the port\'s as following the port: nothing to save on opening', async () => {
    state = siteState({ ...STORED_SMTP, smtp_port: { value: 587, default: 587, source: 'database', locked: false, file_unreadable: false, min: 1, max: 65535 }, smtp_secure: value(false) });
    renderPage();
    const smtp = await card('SMTP server');
    expect(button(smtp, 'Save').disabled).toBe(true);
    expect(within(smtp).queryByRole('button', { name: 'Cancel' })).toBeNull();
    // A new port gives its own mode: the saved explicit mode is sent back to following the port.
    typeIn('Port', '465');
    expect((within(smtp).getByLabelText('Implicit TLS') as HTMLInputElement).checked).toBe(true);
    typeIn('Password', 'new-secret');
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect((api.patch as any).mock.calls[0][1]).toMatchObject({ smtp_port: 465, smtp_secure: null });
  });

  it('keeps the password field open while a password is typed after emptying the user, and refuses it without a user', async () => {
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('User name', '');
    typeIn('Password', 'x');
    expect((within(smtp).getByLabelText('Password') as HTMLInputElement).value).toBe('x');
    expect(within(smtp).queryByRole('button', { name: /Replace/ })).toBeNull();
    fireEvent.click(button(smtp, 'Save'));
    expect(await within(smtp).findByText('A password needs a user name.')).toBeTruthy();
    expect(api.patch).not.toHaveBeenCalled();
    expect((within(smtp).getByLabelText('Password') as HTMLInputElement).value).toBe('x');
  });

  it('drops a refusal of the screen as soon as its field or the field it pairs with changes', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('User name', 'mailer');
    fireEvent.click(button(smtp, 'Save'));
    expect(await within(smtp).findByText('Enter the password for this user.')).toBeTruthy();
    typeIn('User name', '');
    expect(within(smtp).queryByText('Enter the password for this user.')).toBeNull();
    typeIn('Password', 'typed-secret');
    fireEvent.click(button(smtp, 'Save'));
    expect(await within(smtp).findByText('A password needs a user name.')).toBeTruthy();
    typeIn('Password', '');
    expect(within(smtp).queryByText('A password needs a user name.')).toBeNull();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('saves a TLS mode contrary to the port', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('Sender', 'S <s@example.test>');
    fireEvent.click(within(smtp).getByLabelText('Implicit TLS'));
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect((api.patch as any).mock.calls[0][1]).toMatchObject({ smtp_secure: true });
  });

  it('says in its own words that the tests are over their limit, on both cards', async () => {
    (api.post as any).mockRejectedValue(throttled());
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    fireEvent.click(button(smtp, 'Test'));
    expect(await within(smtp).findByText(/Too many attempts\. Wait a few minutes and try again\./)).toBeTruthy();
    expect(screen.queryByText(/ThrottlerException/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Resend'));
    const resend = await card('Resend');
    typeIn('API key', 're_typed');
    fireEvent.click(button(resend, 'Test'));
    expect(await within(resend).findByText(/Too many attempts\. Wait a few minutes and try again\./)).toBeTruthy();
    expect(screen.queryByText(/ThrottlerException/)).toBeNull();
  });

  it('shows the sentence of the screen for a failure without a known code, never the server\'s', async () => {
    (api.patch as any).mockRejectedValue(crashed());
    (api.post as any).mockRejectedValue(crashed());
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('Sender', 'S <s@example.test>');
    fireEvent.click(button(smtp, 'Save'));
    expect(await within(smtp).findByText('The email settings could not be saved.')).toBeTruthy();
    fireEvent.click(button(smtp, 'Test'));
    expect(await within(smtp).findByText(/The test could not run\./)).toBeTruthy();
    expect(screen.queryByText(/Internal server error/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Resend'));
    const resend = await card('Resend');
    typeIn('API key', 're_typed');
    fireEvent.click(button(resend, 'Save'));
    expect(await within(resend).findByText('The email settings could not be saved.')).toBeTruthy();
    expect(screen.queryByText(/Internal server error/)).toBeNull();
    (api.post as any).mockRejectedValue(unknownRefusal());
    fireEvent.click(button(resend, 'Test'));
    expect(await within(resend).findByText(/The test could not run\./)).toBeTruthy();
    expect(screen.queryByText(/An English sentence of the server/)).toBeNull();
  });

  it('sends one request for a double click on Save', async () => {
    (api.patch as any).mockImplementation(() => new Promise(() => undefined));
    renderPage();
    const smtp = await card('SMTP server');
    typeIn('Server address', 'relay.example.test');
    typeIn('Sender', 'S <s@example.test>');
    const save = button(smtp, 'Save');
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('sends one request for a double click on Test', async () => {
    (api.post as any).mockImplementation(() => new Promise(() => undefined));
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    const test = button(smtp, 'Test');
    fireEvent.click(test);
    fireEvent.click(test);
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('bounds the server address, the user name and the sender', async () => {
    renderPage();
    const smtp = await card('SMTP server');
    expect((screen.getByLabelText('Server address') as HTMLInputElement).maxLength).toBe(253);
    expect((screen.getByLabelText('User name') as HTMLInputElement).maxLength).toBe(320);
    expect((screen.getByLabelText('Sender') as HTMLInputElement).maxLength).toBe(400);
    // A longer text (pasted past the bound) is refused on the screen, never sent.
    typeIn('Server address', 'a'.repeat(254));
    typeIn('Sender', 'S <s@example.test>');
    expect(within(smtp).getByText('At most 253 characters.')).toBeTruthy();
    expect(button(smtp, 'Save').disabled).toBe(true);
    expect(button(smtp, 'Test').disabled).toBe(true);
  });

  it('says when the test message went to the override address of the configuration file', async () => {
    (api.post as any).mockResolvedValueOnce({ data: { ok: true, redirected: true, tested_at: '2026-11-29T10:42:00.000Z' } });
    state = siteState(STORED_SMTP);
    renderPage();
    const smtp = await card('SMTP server');
    fireEvent.click(button(smtp, 'Test'));
    expect(await within(smtp).findByText('Test message sent to the override address of the configuration file (EMAIL_OVERRIDE)')).toBeTruthy();
    expect(within(smtp).queryByText('Test message sent to your address')).toBeNull();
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
    // Replace, the field left empty, then Save with another change: the saved password stays.
    fireEvent.click(within(smtp).getByRole('button', { name: /Replace/ }));
    expect((await within(smtp).findByLabelText('Password') as HTMLInputElement).value).toBe('');
    typeIn('Sender', 'Other <other@example.test>');
    fireEvent.click(button(smtp, 'Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/email', { provider: 'smtp', smtp_from: 'Other <other@example.test>' });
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
