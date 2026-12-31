import React from 'react';
import { Box, Radio, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { FieldLabel, useKanapDialogs } from '../../components/design';
import { useTenant } from '../../tenant/TenantContext';
import { getApiErrorCode } from '../../utils/apiErrorMessage';

/** How the invited person will sign in. Asked only in a workspace with single sign-on. */
export type InviteSignIn = 'microsoft' | 'oidc' | 'password';

/** A confirmed invitation: `signIn` is set when the choice was asked. Null when cancelled. */
export type InviteChoice = { signIn?: InviteSignIn } | null;

type SingleSignOn = { signIn: 'microsoft' | 'oidc'; label: string };

function SignInChoice({ sso, onChange }: { sso: SingleSignOn; onChange: (value: InviteSignIn) => void }) {
  const { t } = useTranslation(['admin']);
  const [value, setValue] = React.useState<InviteSignIn>(sso.signIn);
  const labelId = React.useId();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 2 }}>
      <FieldLabel>
        <span id={labelId}>{t('users.invite.signIn')}</span>
      </FieldLabel>
      <Box role="radiogroup" aria-labelledby={labelId} sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2.5 }}>
        {([sso.signIn, 'password'] as const).map((choice) => (
          <Box key={choice} component="label" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, cursor: 'pointer' }}>
            <Radio
              size="small"
              checked={value === choice}
              onChange={() => { setValue(choice); onChange(choice); }}
              value={choice}
              name="invite-sign-in"
              sx={{ p: 0.25 }}
            />
            <Typography component="span" sx={{ fontSize: 13, color: 'kanap.text.primary', lineHeight: 1.4 }}>
              {choice === 'password' ? t('users.invite.withPassword') : sso.label}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/**
 * Asks before invitations go out. One recipient is named, several are a count. In a workspace with
 * single sign-on (Microsoft, or its own OpenID Connect server) the dialog also asks how they will
 * sign in (single sign-on first); elsewhere an invitation is the password link, with no choice.
 */
export function useInviteConfirm() {
  const { t } = useTranslation(['admin']);
  const dialogs = useKanapDialogs();
  const { tenantAuth } = useAuth();
  const { oidcSignIn } = useTenant();
  const provider = tenantAuth?.sso_enabled ? tenantAuth.sso_provider : null;
  const sso = React.useMemo<SingleSignOn | null>(() => {
    if (provider === 'entra') return { signIn: 'microsoft', label: t('users.invite.withMicrosoft') };
    if (provider === 'oidc') return { signIn: 'oidc', label: t('users.invite.withProvider', { provider: oidcSignIn ?? t('users.accountType.oidc') }) };
    return null;
  }, [oidcSignIn, provider, t]);

  return React.useCallback(async (emails: string[]): Promise<InviteChoice> => {
    const question = t('users.messages.inviteConfirm', {
      count: emails.length,
      ...(emails.length === 1 ? { email: emails[0] ?? '' } : {}),
    });
    const confirmLabel = t('users.actions.sendInvite');
    if (!sso) {
      return (await dialogs.confirm({ message: question, confirmLabel })) ? {} : null;
    }
    let signIn: InviteSignIn = sso.signIn;
    const okToGo = await dialogs.confirm({
      message: (
        <>
          <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{question}</Typography>
          <SignInChoice sso={sso} onChange={(value) => { signIn = value; }} />
        </>
      ),
      confirmLabel,
    });
    return okToGo ? { signIn } : null;
  }, [dialogs, sso, t]);
}

/** Sends one invitation as confirmed. */
export function postInvite(userId: string, choice: NonNullable<InviteChoice>) {
  const url = `/users/${userId}/invite`;
  return choice.signIn ? api.post(url, { sign_in: choice.signIn }) : api.post(url);
}

/** How many invitations of a selection travel at once: each one answers when its email has left. */
const INVITES_AT_ONCE = 4;

/**
 * Sends the invitations of a selection, a few at a time so that none waits behind all the others
 * until its request gives up. Once the hour's limit is reached, the rest is not asked. `left` holds
 * the people not invited, in the order given, `refusals` the answer each of them got, and `limit` the
 * refusal when the limit is the cause.
 */
export async function postInvites<T extends { id: string }>(people: T[], choice: NonNullable<InviteChoice>): Promise<{ left: T[]; refusals: Map<T, any>; limit: unknown }> {
  const invited = new Set<T>();
  const refusals = new Map<T, any>();
  let limit: unknown = null;
  let next = 0;
  const sendNext = async () => {
    while (!limit && next < people.length) {
      const person = people[next++];
      try {
        await postInvite(person.id, choice);
        invited.add(person);
      } catch (error: any) {
        if (getApiErrorCode(error) === 'INVITATIONS_RATE_LIMITED') limit = error;
        else refusals.set(person, error);
      }
    }
  };
  await Promise.all(Array.from({ length: INVITES_AT_ONCE }, sendNext));
  return { left: people.filter((person) => !invited.has(person)), refusals, limit };
}
