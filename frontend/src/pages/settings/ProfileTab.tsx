import React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Link, MenuItem, Select, TextField, Typography, useTheme } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import {
  SettingField,
  SettingsSection,
  useRequestedValues,
  useSettingsAutosave,
  type RequestedValues,
  type SettingsAutosave,
} from '../../components/settings';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { SUPPORTED_LANGUAGES } from '../../i18n';
import { selectKeepsFocus } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

/** The fields Microsoft Entra writes for an account of its directory; the language is not one. */
type TextFieldName = 'first_name' | 'last_name' | 'job_title' | 'business_phone' | 'mobile_phone';

const pairSx = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  columnGap: 2,
  '@media (max-width: 760px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
} as const;

/** The stored form of a text: trimmed, empty as null. */
const storedForm = (text: string | null | undefined): string | null => (text ?? '').trim() || null;

type ProfileTextProps = {
  field: TextFieldName;
  label: string;
  placeholder?: string;
  stored: string | null | undefined;
  /** Written by the Microsoft directory: read-only, with the icon that says so. */
  fromDirectory: boolean;
  autosave: SettingsAutosave;
  requested: RequestedValues;
  onSaved: () => Promise<unknown>;
};

/** A text of the profile: sent after a pause or when the field is left, alone. */
function ProfileText({ field, label, placeholder, stored, fromDirectory, autosave, requested, onSaved }: ProfileTextProps) {
  const { t } = useTranslation(['settings', 'common']);
  const { draft, setDraft, onFocus, onBlur, revert } = useFieldDraft(stored ?? '', (text) => text.trim());
  const refusal = autosave.errorOf(field);

  const onType = (text: string) => {
    if (fromDirectory) return;
    setDraft(text);
    const value = storedForm(text);
    // Nothing is sent for the value the server holds or was last asked for.
    if (value === requested.held(field, storedForm(stored))) {
      autosave.type(field, null);
      return;
    }
    autosave.type(field, () => requested.send(field, value, async () => {
      try {
        await api.patch('/users/me', { [field]: value });
        await onSaved();
      } catch (failure) {
        // Refused: the stored value shows again, unless something else was typed since.
        if (!isTransientSaveFailure(failure)) revert(text);
        throw failure;
      }
    }));
  };

  return (
    <SettingField
      label={label}
      hint={fromDirectory ? t('settings:profile.fromDirectory') : undefined}
      error={refusal ? getApiErrorMessage(refusal, t, t('settings:profile.messages.saveFailed')) : null}
    >
      {({ readOnly, error, aria }) => (
        <TextField
          variant="standard"
          fullWidth
          value={draft}
          placeholder={fromDirectory ? undefined : placeholder}
          error={error}
          InputProps={{ readOnly: readOnly || fromDirectory }}
          inputProps={{ 'aria-label': label, ...aria }}
          onFocus={onFocus}
          onBlur={() => {
            onBlur();
            autosave.commit();
          }}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => {
            // Escape drops what was typed and not sent yet: the stored value shows again.
            if (event.key !== 'Escape' || fromDirectory) return;
            autosave.type(field, null);
            revert(draft);
          }}
        />
      )}
    </SettingField>
  );
}

/**
 * The person's own profile, saved field by field (a text after a pause or when it is left, the
 * language at once), with one save state. For a Microsoft account of a workspace that signs in with
 * Microsoft, the directory writes the names, the job title and the phones: they are read-only,
 * even when the directory leaves them empty; the language stays the person's.
 */
export default function ProfileTab() {
  const { t } = useTranslation(['common', 'settings']);
  const { hasLevel, isAuthenticating, profile, tenantAuth, refreshMe } = useAuth();
  const theme = useTheme();
  const autosave = useSettingsAutosave();
  const requested = useRequestedValues();

  const [locale, setLocale] = React.useState(profile?.locale ?? '');
  const storedLocale = profile?.locale ?? '';
  const storedLocaleRef = React.useRef(storedLocale);
  storedLocaleRef.current = storedLocale;
  React.useEffect(() => {
    setLocale(storedLocale);
  }, [storedLocale]);

  const hasAnyPortfolioReader = (
    hasLevel('tasks', 'reader') ||
    hasLevel('portfolio_requests', 'reader') ||
    hasLevel('portfolio_projects', 'reader') ||
    hasLevel('portfolio_planning', 'reader') ||
    hasLevel('portfolio_reports', 'reader') ||
    hasLevel('portfolio_settings', 'reader')
  );

  if (isAuthenticating || !profile) {
    return <Typography>{t('common:status.loading')}</Typography>;
  }

  // The condition of the person's record: an Entra account, and the workspace signs in with Entra.
  const fromDirectory = profile.external_auth_provider === 'entra'
    && tenantAuth?.sso_provider === 'entra'
    && tenantAuth?.sso_enabled === true;
  const onSaved = () => refreshMe();
  const text = (field: TextFieldName, labelKey: string, placeholderKey?: string) => (
    <ProfileText
      field={field}
      label={t(`settings:profile.fields.${labelKey}`)}
      placeholder={placeholderKey ? t(`settings:profile.placeholders.${placeholderKey}`) : undefined}
      stored={profile[field]}
      fromDirectory={fromDirectory}
      autosave={autosave}
      requested={requested}
      onSaved={onSaved}
    />
  );

  const onLocale = (value: string) => {
    setLocale(value);
    if (value === requested.held('locale', storedLocale)) {
      autosave.choose('locale', null);
      return;
    }
    autosave.choose('locale', () => requested.send('locale', value, async () => {
      try {
        await api.patch('/users/me', { locale: value || null });
        await refreshMe();
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) setLocale(storedLocaleRef.current);
        throw failure;
      }
    }));
  };
  const localeRefusal = autosave.errorOf('locale');
  const languageLabel = t('settings:profile.fields.language');

  // The frame of the settings page (`SettingsPage`) sets the width.
  return (
    <>
      <SettingsSection variant="flat" title={t('settings:profile.sections.accountInformation')} status={autosave.status}>
        <SettingField label={t('common:labels.email')}>
          {() => (
            <TextField
              variant="standard"
              fullWidth
              value={profile.email}
              InputProps={{ readOnly: true }}
              inputProps={{ 'aria-label': t('common:labels.email') }}
            />
          )}
        </SettingField>
        <Box sx={pairSx}>
          {text('first_name', 'firstName')}
          {text('last_name', 'lastName')}
        </Box>
        {text('job_title', 'jobTitle')}
        <Box sx={pairSx}>
          {text('business_phone', 'businessPhone', 'businessPhone')}
          {text('mobile_phone', 'mobilePhone', 'mobilePhone')}
        </Box>
        <SettingField
          label={languageLabel}
          error={localeRefusal ? getApiErrorMessage(localeRefusal, t, t('settings:profile.messages.saveFailed')) : null}
        >
          {({ error, aria }) => (
            <Select
              variant="standard"
              fullWidth
              value={locale}
              displayEmpty
              error={error}
              SelectDisplayProps={{ 'aria-label': languageLabel, ...aria } as React.HTMLAttributes<HTMLDivElement>}
              onChange={(event) => onLocale(String(event.target.value))}
              // Close at once, and give the focus back to the list so Tab goes on.
              MenuProps={{
                ...selectKeepsFocus.MenuProps,
                transitionDuration: { enter: theme.transitions.duration.enteringScreen, exit: 0 },
              }}
              renderValue={(value) => (value
                ? SUPPORTED_LANGUAGES.find((language) => language.code === value)?.nativeLabel ?? value
                : t('settings:profile.locale.autoDetect'))}
            >
              <MenuItem value="">{t('settings:profile.locale.autoDetect')}</MenuItem>
              {SUPPORTED_LANGUAGES.map((language) => (
                <MenuItem key={language.code} value={language.code}>
                  {language.nativeLabel}
                </MenuItem>
              ))}
            </Select>
          )}
        </SettingField>
      </SettingsSection>

      {hasAnyPortfolioReader && (
        <SettingsSection variant="flat" title={t('settings:profile.sections.portfolioContributor')}>
          <Link
            component={RouterLink}
            to="/portfolio/contributors/me"
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: 13 }}
          >
            {t('settings:profile.actions.viewContributorProfile')}
            <ArrowForwardIcon fontSize="small" />
          </Link>
        </SettingsSection>
      )}
    </>
  );
}
