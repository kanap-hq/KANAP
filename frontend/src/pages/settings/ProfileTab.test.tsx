import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import ProfileTab from './ProfileTab';

vi.mock('react-i18next', async () => {
  const { default: settings } = await import('../../locales/en/settings.json');
  // One stable `t` that renders the English text of settings keys, with interpolation; other keys render as themselves.
  const t = (key: string, options?: Record<string, string>) => {
    const path = key.startsWith('settings:') ? key.slice('settings:'.length) : key;
    const value = path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], settings);
    if (typeof value !== 'string') return key;
    return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => options?.[name] ?? '');
  };
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

// ProfileTab reads the language list from the i18n module, which initialises i18next. The mock above replaces react-i18next, so that module must not load.
vi.mock('../../i18n', () => ({
  SUPPORTED_LANGUAGES: [
    { code: 'en', nativeLabel: 'English' },
    { code: 'fr', nativeLabel: 'Français' },
    { code: 'de', nativeLabel: 'Deutsch' },
    { code: 'es', nativeLabel: 'Español' },
  ],
}));

const api = vi.hoisted(() => ({ patch: vi.fn() }));
vi.mock('../../api', () => ({ default: api }));

const auth = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  tenantAuth: { sso_provider: 'none', sso_enabled: false },
  refreshMe: vi.fn(),
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: () => false,
    isAuthenticating: false,
    profile: auth.profile,
    tenantAuth: auth.tenantAuth,
    refreshMe: auth.refreshMe,
  }),
}));

function renderTab() {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        <KanapDialogProvider>
          <ProfileTab />
        </KanapDialogProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const DIRECTORY_FIELDS = ['First name', 'Last name', 'Job title', 'Business phone', 'Mobile phone'];

describe('ProfileTab', () => {
  beforeEach(() => {
    auth.profile = {
      id: 'user-1',
      email: 'ada@example.com',
      first_name: 'Ada',
      last_name: 'Lovelace',
      job_title: '',
      business_phone: '',
      mobile_phone: '',
      locale: 'en',
      status: 'enabled',
      external_auth_provider: null,
    };
    auth.tenantAuth = { sso_provider: 'none', sso_enabled: false };
    auth.refreshMe.mockReset().mockResolvedValue(undefined);
    api.patch.mockReset().mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows translated phone examples on the empty fields', () => {
    renderTab();

    const business = screen.getByLabelText('Business phone');
    const mobile = screen.getByLabelText('Mobile phone');
    expect(business).toHaveValue('');
    expect(mobile).toHaveValue('');
    expect(business).toHaveAttribute('placeholder', 'e.g., +33 1 23 45 67 89');
    expect(mobile).toHaveAttribute('placeholder', 'e.g., +33 6 12 34 56 78');
  });

  it('saves a text alone when the field is left, with no Save button', async () => {
    renderTab();
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reset/i })).not.toBeInTheDocument();

    const title = screen.getByLabelText('Job title');
    fireEvent.focus(title);
    fireEvent.change(title, { target: { value: '  Engineer ' } });
    fireEvent.blur(title);

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/users/me', { job_title: 'Engineer' });
    await waitFor(() => expect(auth.refreshMe).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('common:status.saved')).toBeInTheDocument();
  });

  it('sends a text after a pause in typing', async () => {
    vi.useFakeTimers();
    renderTab();

    const first = screen.getByLabelText('First name');
    fireEvent.focus(first);
    fireEvent.change(first, { target: { value: 'Augusta' } });
    expect(api.patch).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(api.patch).toHaveBeenCalledWith('/users/me', { first_name: 'Augusta' });
  });

  it('sends nothing for a text typed back to the stored value', async () => {
    renderTab();
    const last = screen.getByLabelText('Last name');
    fireEvent.focus(last);
    fireEvent.change(last, { target: { value: 'Byron' } });
    fireEvent.change(last, { target: { value: 'Lovelace' } });
    fireEvent.blur(last);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('drops a text not sent yet on Escape, and shows the stored value again', async () => {
    vi.useFakeTimers();
    renderTab();
    const last = screen.getByLabelText('Last name');
    fireEvent.focus(last);
    fireEvent.change(last, { target: { value: 'Byron' } });
    fireEvent.keyDown(last, { key: 'Escape' });
    expect(last).toHaveValue('Lovelace');
    fireEvent.blur(last);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows a refusal under its field and the stored value again', async () => {
    api.patch.mockRejectedValueOnce({ response: { status: 400, data: { code: 'INVALID_LOCALE', message: 'Invalid locale.' } } });
    renderTab();

    const mobile = screen.getByLabelText('Mobile phone');
    fireEvent.focus(mobile);
    fireEvent.change(mobile, { target: { value: '+33 6' } });
    fireEvent.blur(mobile);

    expect(await screen.findByText('errors:INVALID_LOCALE')).toBeInTheDocument();
    await waitFor(() => expect(mobile).toHaveValue(''));
    expect(mobile).toHaveAttribute('aria-invalid', 'true');
  });

  it('saves a language at once when it is chosen', async () => {
    // jsdom has no layout: give the menu a height, so a fading menu would take real time to leave.
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    try {
      renderTab();
      const language = screen.getByRole('combobox', { name: 'Language' });
      language.focus();
      fireEvent.mouseDown(language);
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Français' }));

      await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
      expect(api.patch).toHaveBeenCalledWith('/users/me', { locale: 'fr' });
      // The menu leaves at once and gives the focus back to the list.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(screen.queryByRole('listbox', { hidden: true })).not.toBeInTheDocument();
      expect(language).toHaveFocus();
    } finally {
      height.mockRestore();
    }
  });

  it('keeps the directory fields of a Microsoft account read-only, empty ones too, and the language free', async () => {
    auth.profile.external_auth_provider = 'entra';
    auth.tenantAuth = { sso_provider: 'entra', sso_enabled: true };
    renderTab();

    for (const label of DIRECTORY_FIELDS) {
      const input = screen.getByLabelText(label);
      expect(input, label).toHaveAttribute('readonly');
      expect(input, label).not.toHaveAttribute('placeholder');
      fireEvent.change(input, { target: { value: 'Typed' } });
    }
    expect(screen.getAllByLabelText('Managed by your Microsoft directory')).toHaveLength(DIRECTORY_FIELDS.length);
    await act(() => new Promise((resolve) => setTimeout(resolve, 800)));
    expect(api.patch).not.toHaveBeenCalled();

    const language = screen.getByRole('combobox', { name: 'Language' });
    fireEvent.mouseDown(language);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Deutsch' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/me', { locale: 'de' }));
  });

  it('lets a Microsoft account of a workspace without Microsoft sign-in change its fields', () => {
    auth.profile.external_auth_provider = 'entra';
    auth.tenantAuth = { sso_provider: 'entra', sso_enabled: false };
    renderTab();
    for (const label of DIRECTORY_FIELDS) expect(screen.getByLabelText(label), label).not.toHaveAttribute('readonly');
    expect(screen.queryByLabelText('Managed by your Microsoft directory')).not.toBeInTheDocument();
  });
});
