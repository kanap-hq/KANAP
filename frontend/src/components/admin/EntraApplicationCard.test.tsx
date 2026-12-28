import '../../i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../design';
import EntraApplicationCard, { type EntraApplicationState } from './EntraApplicationCard';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn());

vi.mock('../../api', () => ({ default: api }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ refresh }) }));

const AUTHORITY = 'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555';
const DEFAULT_REDIRECT = 'https://kadratis.example.test/api/auth/entra/callback';

type Overrides = Partial<{ [K in keyof EntraApplicationState['settings']]: Partial<EntraApplicationState['settings'][K]> }>;

function state(overrides: Overrides = {}, encryption = true): EntraApplicationState {
  const value = (v: string | null, source: 'file' | 'database' | 'default' = v == null ? 'default' : 'database') => ({
    value: v, default: null, source, locked: false, file_unreadable: false, max_length: 400,
  });
  return {
    encryption_available: encryption,
    settings: {
      client_id: { ...value(null), ...overrides.client_id },
      client_secret: { has_value: false, stored_unreadable: false, source: 'default', locked: false, file_unreadable: false, max_length: 1024, ...overrides.client_secret },
      authority: { ...value(null), ...overrides.authority },
      redirect_uri: { ...value(DEFAULT_REDIRECT, 'default'), default: DEFAULT_REDIRECT, ...overrides.redirect_uri },
    },
  };
}

/** The application saved on the screen, its secret included. */
const SAVED: Overrides = {
  client_id: { value: 'app-id', source: 'database' },
  authority: { value: AUTHORITY, source: 'database' },
  client_secret: { has_value: true, source: 'database' },
};

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <KanapDialogProvider>
            <EntraApplicationCard />
          </KanapDialogProvider>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

beforeEach(() => {
  api.get.mockReset();
  api.patch.mockReset();
  api.post.mockReset();
  refresh.mockReset();
  refresh.mockResolvedValue(undefined);
});

describe('EntraApplicationCard', () => {
  it('is folded while nothing is set: its state and Set up, then the form, and Cancel folds it back', async () => {
    api.get.mockResolvedValue({ data: state() });
    renderCard();
    expect(await screen.findByText('Not set up')).toBeTruthy();
    expect(screen.queryByLabelText('Application (client) ID')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();
    fireEvent.click(button('Set up'));
    expect(document.activeElement).toBe(field('Application (client) ID'));
    fireEvent.click(button('Cancel'));
    expect(screen.queryByLabelText('Application (client) ID')).toBeNull();
    expect(button('Set up')).toBeTruthy();
  });

  it('shows an empty application with the default redirect URI in grey, Test inactive', async () => {
    api.get.mockResolvedValue({ data: state() });
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));
    expect(field('Application (client) ID').value).toBe('');
    expect(field('Redirect URI').value).toBe('');
    expect(field('Redirect URI').placeholder).toBe(DEFAULT_REDIRECT);
    expect(screen.getByText('Never tested')).toBeTruthy();
    expect(button('Test').disabled).toBe(true);
  });

  it('never reads the secret back: dots and Replace', async () => {
    api.get.mockResolvedValue({ data: state(SAVED) });
    renderCard();
    expect(await screen.findByRole('button', { name: 'Replace Client secret' })).toBeTruthy();
    expect(field('Client secret').value).not.toContain('secret');
    expect(field('Client secret').disabled).toBe(true);
    expect(button('Test').disabled).toBe(false);
  });

  it('saves a new secret with the authority it was entered for, then follows the features', async () => {
    api.get.mockResolvedValue({ data: state() });
    api.patch.mockResolvedValue({ data: state(SAVED) });
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));
    fireEvent.change(field('Application (client) ID'), { target: { value: ' app-id ' } });
    fireEvent.change(field('Authority'), { target: { value: AUTHORITY } });
    fireEvent.change(field('Client secret'), { target: { value: 'typed-secret' } });
    fireEvent.click(button('Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/admin/installation/entra', { client_id: 'app-id', authority: AUTHORITY, client_secret: 'typed-secret' });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Replace Client secret' })).toBeTruthy();
  });

  it('asks for the secret again when the authority changes', async () => {
    api.get.mockResolvedValue({ data: state(SAVED) });
    renderCard();
    fireEvent.change(await screen.findByLabelText('Authority'), { target: { value: 'https://login.microsoftonline.com/organizations' } });
    expect(field('Client secret').disabled).toBe(false);
    expect(button('Save').disabled).toBe(true);
    expect(button('Test').disabled).toBe(true);
  });

  it('tests the values on screen and shows what Microsoft checked', async () => {
    api.get.mockResolvedValue({ data: state(SAVED) });
    api.post.mockResolvedValue({ data: { ok: true, checked: 'token', tested_at: '2026-12-04T10:00:00Z' } });
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Test' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/admin/installation/entra/test', { client_id: 'app-id', authority: AUTHORITY, redirect_uri: null });
    expect(await screen.findByText(/Microsoft issued a token to the application/)).toBeTruthy();
  });

  it('shows the cause of a refused test with Microsoft own words', async () => {
    api.get.mockResolvedValue({ data: state(SAVED) });
    api.post.mockResolvedValue({ data: { ok: false, checked: 'token', code: 'entra_test_secret_expired', microsoft_error: 'AADSTS7000222: The provided client secret keys are expired.', tested_at: '2026-12-04T10:00:00Z' } });
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Test' }));
    expect(await screen.findByText(/The client secret has expired\. .*\(AADSTS7000222: The provided client secret keys are expired\.\)/)).toBeTruthy();
  });

  it('locks the card on the file, names the variables it misses, and keeps Test', async () => {
    const file = { source: 'file' as const, locked: true };
    api.get.mockResolvedValue({ data: state({
      client_id: { value: 'file-app', ...file },
      authority: { value: null, ...file },
      client_secret: { has_value: false, ...file },
      redirect_uri: { ...file },
    }) });
    api.post.mockResolvedValue({ data: { ok: false, checked: null, code: 'entra_test_incomplete', tested_at: '2026-12-04T10:00:00Z' } });
    renderCard();
    expect(await screen.findByText('Set in the configuration file')).toBeTruthy();
    expect(screen.getByText(/does not set ENTRA_CLIENT_SECRET, ENTRA_AUTHORITY:/)).toBeTruthy();
    expect(field('Application (client) ID').value).toBe('file-app');
    expect(field('Application (client) ID').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replace Client secret' })).toBeNull();
    fireEvent.click(button('Test'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/installation/entra/test', {}));
  });

  it('confirms before removing the application when every field is emptied', async () => {
    api.get.mockResolvedValue({ data: state(SAVED) });
    api.patch.mockResolvedValue({ data: state() });
    renderCard();
    fireEvent.change(await screen.findByLabelText('Application (client) ID'), { target: { value: '' } });
    fireEvent.change(field('Authority'), { target: { value: '' } });
    fireEvent.click(button('Save'));
    const confirm = await screen.findByRole('button', { name: 'Remove' });
    expect(screen.getByText('Remove the Microsoft Entra application?')).toBeTruthy();
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/entra', {
      client_id: null, client_secret: null, authority: null, redirect_uri: null,
    }));
  });

  it('puts a refused value under its field', async () => {
    api.get.mockResolvedValue({ data: state() });
    api.patch.mockRejectedValue({ response: { status: 400, data: { code: 'entra_authority_invalid', setting: 'authority' } } });
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));
    fireEvent.change(field('Authority'), { target: { value: 'http://login.example.test' } });
    fireEvent.click(button('Save'));
    expect(await screen.findByText(/The authority must be an https address/)).toBeTruthy();
  });
});
