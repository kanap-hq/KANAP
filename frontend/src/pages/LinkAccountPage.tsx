import { useEffect, useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../api';
import AuthFrame from '../components/AuthFrame';
import { getApiErrorMessage } from '../utils/apiErrorMessage';

type LinkedAccount = { account: string | null; provider: string | null };

/**
 * The account that asked for the link, as the link names it: display name and sign-in name, and
 * the name of the server it signs in with. Shown only; the server checks the link itself.
 */
export function linkedAccountOf(token: string | null): LinkedAccount {
  try {
    const part = (token ?? '').split('.')[1] ?? '';
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    const name = typeof payload?.name === 'string' ? payload.name : '';
    const username = typeof payload?.username === 'string' ? payload.username : '';
    const provider = typeof payload?.provider === 'string' ? payload.provider.trim() : '';
    return { account: name && username ? `${name} (${username})` : name || username || null, provider: provider || null };
  } catch {
    return { account: null, provider: null };
  }
}

/** The refusals the sign-in page explains (the first when the answer names none), and the texts. */
const KINDS = {
  entra: { refusals: ['ENTRA_LINK_INVALID', 'ENTRA_ACCOUNT_LINKED'], linked: { microsoftLinked: true }, texts: 'linkMicrosoft', failed: 'login.ssoFailed' },
  oidc: { refusals: ['SSO_LINK_INVALID', 'SSO_ACCOUNT_LINKED'], linked: { accountLinked: true }, texts: 'linkAccount', failed: 'login.externalFailed' },
} as const;

/**
 * Landing of the link e-mailed to an existing account after a sign-in with its address, with
 * Microsoft (`entra`) or with the workspace's OpenID Connect server (`oidc`).
 * The link is confirmed by a click, never on opening: mail filters that open links do not confirm it.
 */
export default function LinkAccountPage({ provider }: { provider: keyof typeof KINDS }) {
  const kind = KINDS[provider];
  const { t } = useTranslation(['auth', 'errors']);
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(location.hash.replace(/^#/, '')).get('token'));
  const [linked] = useState(() => linkedAccountOf(token));
  const names = { provider: linked.provider ?? t('auth:login.singleSignOn') };
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The token stays out of the address bar and the history.
    if (location.hash) window.history.replaceState(null, '', location.pathname);
    if (!token) navigate(`/login?ssoError=${kind.refusals[0]}`, { replace: true });
    // Once, on landing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onConfirm = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await api.post(`/auth/${provider}/link`, { token });
      navigate('/login', { replace: true, state: kind.linked });
    } catch (err: any) {
      const code = err?.response?.data?.message;
      if (err?.response?.status === 400) {
        navigate(`/login?ssoError=${(kind.refusals as readonly string[]).includes(code) ? code : kind.refusals[0]}`, { replace: true });
        return;
      }
      setError(getApiErrorMessage(err, t, t(`auth:${kind.failed}`)));
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame>
      <Paper elevation={4} sx={{ width: '100%', maxWidth: 420, p: { xs: 3, md: 4 }, borderRadius: 3 }}>
        <Stack spacing={3}>
          <Stack spacing={1}>
            <Typography variant="h5" sx={{ fontWeight: 500 }}>
              {t(`auth:${kind.texts}.title`, names)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t(`auth:${kind.texts}.subtitle`, names)}
            </Typography>
          </Stack>
          {linked.account && (
            <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
              {t(`auth:${kind.texts}.account`, { ...names, account: linked.account })}
            </Typography>
          )}
          {error && (
            <Alert severity="error" role="alert">
              {error}
            </Alert>
          )}
          <Button variant="contained" fullWidth disabled={!token || submitting} onClick={onConfirm}>
            {t(`auth:${kind.texts}.confirm`, names)}
          </Button>
        </Stack>
      </Paper>
    </AuthFrame>
  );
}
