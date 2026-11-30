import React from 'react';
import { Box, Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { PASSWORD_MIN_LENGTH } from '../../auth/passwordRules';
import { OperationPanel, SettingField, SettingsSection } from '../../components/settings';
import { getApiErrorCode, getApiErrorMessage } from '../../utils/apiErrorMessage';

type Field = 'current' | 'next' | 'confirm';

/** The refusals the server ties to a field; any other failure is written beside the button. */
const FIELD_OF_CODE: Record<string, Field> = {
  CURRENT_PASSWORD_INVALID: 'current',
  PASSWORD_TOO_SHORT: 'next',
  PASSWORD_UNCHANGED: 'next',
};

/**
 * The person changes their own password: the current one, the new one twice, then one operation.
 * Nothing saves as it is typed. A refusal stays under its field with what was typed; a change
 * empties the fields and says so beside the button. The other sessions of the person end within
 * the life of their access token; connected applications and API keys stay.
 */
export default function SecurityTab() {
  const { t } = useTranslation(['settings', 'errors', 'validation', 'common']);
  const [values, setValues] = React.useState<Record<Field, string>>({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = React.useState<Partial<Record<Field, string>>>({});
  const [result, setResult] = React.useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const onChange = (field: Field, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setResult(null);
  };

  const run = async () => {
    if (busy) return;
    setResult(null);
    if (values.next.length < PASSWORD_MIN_LENGTH) {
      setErrors({ next: t('errors:PASSWORD_TOO_SHORT') });
      return;
    }
    if (values.next !== values.confirm) {
      setErrors({ confirm: t('validation:passwordMismatch') });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await api.post('/auth/change-password', { current_password: values.current, new_password: values.next });
      setValues({ current: '', next: '', confirm: '' });
      setResult({
        ok: true,
        message: t(res.data?.session_kept === false ? 'settings:security.changedAllSessions' : 'settings:security.changed'),
      });
    } catch (error) {
      const message = getApiErrorMessage(error, t, t('settings:security.failed'));
      const field = FIELD_OF_CODE[getApiErrorCode(error as any)];
      if (field) setErrors({ [field]: message });
      else setResult({ ok: false, message });
    } finally {
      setBusy(false);
    }
  };

  const ready = !!values.current && !!values.next && !!values.confirm;

  const passwordField = (field: Field, label: string, autoComplete: string) => (
    <SettingField label={label} error={errors[field] ?? null}>
      {({ error, aria }) => (
        <TextField
          variant="standard"
          fullWidth
          type="password"
          value={values[field]}
          error={error}
          autoComplete={autoComplete}
          inputProps={{ 'aria-label': label, ...aria }}
          onChange={(event) => onChange(field, event.target.value)}
          onKeyDown={(event) => {
            // Enter submits the form, as the button does; a browser then offers to save the new password.
            if (event.key !== 'Enter') return;
            event.preventDefault();
            (event.target as HTMLInputElement).form?.requestSubmit();
          }}
        />
      )}
    </SettingField>
  );

  return (
    <SettingsSection variant="flat" title={t('settings:security.sections.password')}>
      <Box
        component="form"
        noValidate
        aria-label={t('settings:security.sections.password')}
        onSubmit={(event: React.FormEvent) => {
          event.preventDefault();
          if (ready && !busy) void run();
        }}
      >
      <OperationPanel
        options={(
          <Stack spacing={1.5} sx={{ width: '100%' }}>
            {passwordField('current', t('settings:security.fields.current'), 'current-password')}
            {passwordField('next', t('settings:security.fields.new'), 'new-password')}
            {passwordField('confirm', t('settings:security.fields.confirm'), 'new-password')}
          </Stack>
        )}
        consequence={t('settings:security.consequence')}
        action={{
          label: t('settings:security.change'),
          intent: 'primary',
          disabled: !ready,
          busy,
          onRun: run,
        }}
        result={result}
      />
      </Box>
    </SettingsSection>
  );
}
