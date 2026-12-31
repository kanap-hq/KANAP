import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api';
import ResetPasswordPage from './ResetPasswordPage';

vi.mock('../api', () => ({
  default: {
    post: vi.fn(),
  },
}));

vi.mock('../components/AuthFrame', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const i18n = vi.hoisted(() => {
  const labels: Record<string, string> = {
    'errors:rate_limited': 'Too many attempts. Wait a few minutes and try again.',
    'errors:PASSWORD_LINK_INVALID': 'This link is invalid or has expired. Request a new one.',
  };
  // A stable t: a new function on each render would loop effects.
  const t = (key: string) => labels[key] ?? key;
  return { t };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: i18n.t }),
}));

async function submitRefused(error: unknown) {
  vi.mocked(api.post).mockRejectedValueOnce(error);
  render(
    <MemoryRouter initialEntries={[{ pathname: '/link', hash: '#token=link-token' }]}>
      <Routes>
        <Route path="/link" element={<ResetPasswordPage />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText(/auth:reset\.newPassword/), { target: { value: 'New-password-2026' } });
  fireEvent.change(screen.getByLabelText(/auth:reset\.confirmPassword/), { target: { value: 'New-password-2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'auth:reset.submit' }));
  return screen.findByRole('alert');
}

describe('ResetPasswordPage errors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the translated rate limit sentence on a 429, not the server text', async () => {
    const alert = await submitRefused({
      response: { status: 429, data: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' } },
    });
    expect(alert).toHaveTextContent('Too many attempts. Wait a few minutes and try again.');
    expect(alert).not.toHaveTextContent('ThrottlerException');
    expect(api.post).toHaveBeenCalledWith('/auth/password-reset/complete', { token: 'link-token', password: 'New-password-2026' });
  });

  it('translates an answer that carries a code', async () => {
    const alert = await submitRefused({
      response: { status: 400, data: { code: 'PASSWORD_LINK_INVALID', message: 'invalid or expired token' } },
    });
    expect(alert).toHaveTextContent('This link is invalid or has expired. Request a new one.');
    expect(alert).not.toHaveTextContent('invalid or expired token');
  });

  it('shows the page sentence for an answer without a message', async () => {
    const alert = await submitRefused({ response: { status: 500, data: {} } });
    expect(alert).toHaveTextContent('auth:reset.serverError');
  });
});

describe('ResetPasswordPage titles', () => {
  const renderAt = (hash: string) => render(
    <MemoryRouter initialEntries={[{ pathname: '/link', hash }]}>
      <Routes>
        <Route path="/link" element={<ResetPasswordPage />} />
      </Routes>
    </MemoryRouter>,
  );

  it('sets the first password of a new trial workspace, from its activation', () => {
    renderAt('#token=link-token&first=1');
    expect(screen.getByText('auth:invite.title')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'auth:invite.submit' })).toBeInTheDocument();
    expect(screen.queryByText('auth:reset.title')).not.toBeInTheDocument();
  });

  it('resets a password from a reset link', () => {
    renderAt('#token=link-token');
    expect(screen.getByText('auth:reset.title')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'auth:reset.submit' })).toBeInTheDocument();
  });
});

describe('ResetPasswordPage after the password is saved', () => {
  function LoginState() {
    return <div data-testid="login-state">{JSON.stringify(useLocation().state)}</div>;
  }

  async function submitAt(hash: string, button: string) {
    vi.mocked(api.post).mockResolvedValueOnce({ data: {} });
    render(
      <MemoryRouter initialEntries={[{ pathname: '/link', hash }]}>
        <Routes>
          <Route path="/link" element={<ResetPasswordPage />} />
          <Route path="/login" element={<LoginState />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText(/auth:reset\.newPassword/), { target: { value: 'New-password-2026' } });
    fireEvent.change(screen.getByLabelText(/auth:reset\.confirmPassword/), { target: { value: 'New-password-2026' } });
    fireEvent.click(screen.getByRole('button', { name: button }));
    return (await screen.findByTestId('login-state', {}, { timeout: 3000 })).textContent;
  }

  it('says the account is ready after a first password', async () => {
    expect(await submitAt('#token=link-token&first=1', 'auth:invite.submit')).toBe('{"inviteAccepted":true}');
  });

  it('says the password was updated after a reset', async () => {
    expect(await submitAt('#token=link-token', 'auth:reset.submit')).toBe('{"passwordResetSuccess":true}');
  });
});
