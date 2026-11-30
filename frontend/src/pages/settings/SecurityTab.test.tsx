import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import SecurityTab from './SecurityTab';

vi.mock('react-i18next', async () => {
  const { default: settings } = await import('../../locales/en/settings.json');
  const { default: errors } = await import('../../locales/en/errors.json');
  const { default: validation } = await import('../../locales/en/validation.json');
  const trees: Record<string, unknown> = { settings, errors, validation };
  // One stable `t` that renders the English text of the settings, errors and validation keys.
  const t = (key: string, options?: { defaultValue?: string }) => {
    const [ns, path] = key.includes(':') ? key.split(':') : ['settings', key];
    const value = path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], trees[ns]);
    return typeof value === 'string' ? value : options?.defaultValue ?? key;
  };
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

// The settings components reach the i18n module, which initialises i18next; the mock above replaces react-i18next, so that module must not load.
vi.mock('../../i18n', () => ({ SUPPORTED_LANGUAGES: [{ code: 'en', nativeLabel: 'English' }] }));

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('../../api', () => ({ default: api }));

// The answers of the route, as `change-password-http.integration.spec.ts` asserts them, in the
// shape axios gives a refusal (its own `code` beside the answer).
const BLOCKED_BODY = { statusCode: 429, message: 'ThrottlerException: Too Many Requests' };
const refused = (status: number, code?: string) => ({
  isAxiosError: true,
  code: 'ERR_BAD_REQUEST',
  message: `Request failed with status code ${status}`,
  response: { status, data: code ? { statusCode: status, code, message: code } : BLOCKED_BODY },
});

function renderTab() {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <SecurityTab />
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fill(current: string, next: string, confirm = next) {
  type('Current password', current);
  type('New password', next);
  type('Confirm new password', confirm);
}

const changeButton = () => screen.getByRole('button', { name: 'Change password' });

describe('SecurityTab', () => {
  beforeEach(() => {
    api.post.mockReset();
  });

  it('says what a change keeps, and offers the change once the three fields are typed', () => {
    renderTab();
    expect(screen.getByText('Your other devices will be signed out within 15 minutes. Connected applications and API keys stay active.')).toBeInTheDocument();
    expect(changeButton()).toBeDisabled();
    fill('Old-pass-1', 'New-pass-1');
    expect(changeButton()).toBeEnabled();
    for (const label of ['Current password', 'New password', 'Confirm new password']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('type', 'password');
    }
    // A browser's password manager knows which field is which.
    expect(screen.getByLabelText('Current password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByLabelText('New password')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('Confirm new password')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('Current password').closest('form')).not.toBeNull();
  });

  it('changes the password on Enter in a field, as the button does', async () => {
    api.post.mockResolvedValue({ data: { ok: true, session_kept: true } });
    renderTab();
    fill('Old-pass-1', 'New-pass-1');
    fireEvent.keyDown(screen.getByLabelText('Confirm new password'), { key: 'Enter' });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/auth/change-password', { current_password: 'Old-pass-1', new_password: 'New-pass-1' }));
  });

  it('sends nothing on Enter while a field is empty or the confirmation differs', () => {
    renderTab();
    type('Current password', 'Old-pass-1');
    type('New password', 'New-pass-1');
    fireEvent.keyDown(screen.getByLabelText('New password'), { key: 'Enter' });
    type('Confirm new password', 'New-pass-2');
    fireEvent.keyDown(screen.getByLabelText('Confirm new password'), { key: 'Enter' });
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('changes the password, empties the fields and says so', async () => {
    api.post.mockResolvedValue({ data: { ok: true, session_kept: true } });
    renderTab();
    fill('Old-pass-1', 'New-pass-1');
    fireEvent.click(changeButton());

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Password changed.'));
    expect(api.post).toHaveBeenCalledWith('/auth/change-password', { current_password: 'Old-pass-1', new_password: 'New-pass-1' });
    for (const label of ['Current password', 'New password', 'Confirm new password']) expect(screen.getByLabelText(label)).toHaveValue('');
  });

  it('says that this device is signed out too when the request had no session of the person', async () => {
    api.post.mockResolvedValue({ data: { ok: true, session_kept: false } });
    renderTab();
    fill('Old-pass-1', 'New-pass-1');
    fireEvent.click(changeButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('This device will also be signed out within 15 minutes.'));
  });

  it('shows a wrong current password under its field and keeps what was typed', async () => {
    api.post.mockRejectedValue(refused(400, 'CURRENT_PASSWORD_INVALID'));
    renderTab();
    fill('Wrong-pass', 'New-pass-1');
    fireEvent.click(changeButton());

    expect(await screen.findByText('The current password is not correct.')).toBeInTheDocument();
    const current = screen.getByLabelText('Current password');
    expect(current).toHaveValue('Wrong-pass');
    expect(current).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('New password')).toHaveValue('New-pass-1');
    // Typing again takes the refusal away.
    type('Current password', 'Wrong-pass-2');
    expect(screen.queryByText('The current password is not correct.')).not.toBeInTheDocument();
  });

  it('shows a new password equal to the current one under the new password', async () => {
    api.post.mockRejectedValue(refused(400, 'PASSWORD_UNCHANGED'));
    renderTab();
    fill('Same-pass-1', 'Same-pass-1');
    fireEvent.click(changeButton());
    expect(await screen.findByText('The new password must be different from the current one.')).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toHaveAttribute('aria-invalid', 'true');
  });

  it('refuses a short password and two different new passwords without sending anything', () => {
    renderTab();
    fill('Old-pass-1', 'short');
    fireEvent.click(changeButton());
    expect(screen.getByText('Password must be at least 8 characters long.')).toBeInTheDocument();

    fill('Old-pass-1', 'New-pass-1', 'New-pass-2');
    fireEvent.click(changeButton());
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm new password')).toHaveAttribute('aria-invalid', 'true');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('says that too many attempts were made, beside the button', async () => {
    api.post.mockRejectedValue(refused(429));
    renderTab();
    fill('Wrong-pass', 'New-pass-1');
    fireEvent.click(changeButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Too many attempts. Wait a few minutes and try again.'));
    expect(screen.getByLabelText('Current password')).toHaveValue('Wrong-pass');
  });
});
