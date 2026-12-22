import React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, InputAdornment, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SettingsPage, SettingsSection } from '../../components/settings';
import { PRODUCT_NAME } from '../../config/product';
import { useLocale } from '../../i18n/useLocale';
import { settingsPageHref } from '../../settings/pages';
import { neutralLinkSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { normalizeSearchText, useOpenableSettingsPages } from './AllSettingsPage';
import {
  installationConfigurationFileApi,
  type ConfigurationFileState,
  type ConfigurationSource,
  type ConfigurationVariable,
} from './installationConfigurationFileApi';
import { formatDateInWords } from '../../lib/dateFormat';

export const INSTALLATION_CONFIGURATION_FILE_QUERY_KEY = ['admin-installation-configuration-file'] as const;

type Language = keyof ConfigurationVariable['description'];

/** Where a value comes from, in words. */
const SOURCE_LABELS: Record<ConfigurationSource, string> = {
  file: 'configurationFile.source.file',
  database: 'configurationFile.source.database',
  default: 'configurationFile.source.default',
};

/** The language of the texts the server sends in four languages. */
function language(i18nLanguage: string): Language {
  return i18nLanguage.slice(0, 2) as Language;
}

function descriptionOf(variable: ConfigurationVariable, i18nLanguage: string): string {
  return variable.description[language(i18nLanguage)] || variable.description.en;
}

/** A value goes to the line wherever it must: a long address stays inside its column. */
const VALUE_SX = { fontSize: 13, overflowWrap: 'anywhere', wordBreak: 'break-word' } as const;

/**
 * The value as the page shows it: a masked one says only whether it applies. A literal value (from
 * the file, the screen or the default) is set in a fixed-width font; a phrase in the regular one.
 */
function ShownValue({ variable }: { variable: ConfigurationVariable }) {
  const { t, i18n } = useTranslation(['admin']);
  if (variable.masked) {
    return (
      <Typography data-value sx={{ ...VALUE_SX, color: 'kanap.text.primary' }}>
        {t(variable.source === 'default' ? 'configurationFile.notSet' : 'configurationFile.set')}
      </Typography>
    );
  }
  if (variable.value !== null) {
    return (
      <Typography data-value sx={{ ...VALUE_SX, fontFamily: 'monospace', color: 'kanap.text.primary' }}>
        {variable.value}
      </Typography>
    );
  }
  if (variable.default_text) {
    return (
      <Typography data-value sx={{ ...VALUE_SX, color: 'kanap.text.secondary' }}>
        {variable.default_text[language(i18n.language)] || variable.default_text.en}
      </Typography>
    );
  }
  if (variable.default !== null) {
    return (
      <Typography data-value sx={{ ...VALUE_SX, fontFamily: 'monospace', color: 'kanap.text.secondary' }}>
        {variable.default}
      </Typography>
    );
  }
  return (
    <Typography data-value sx={{ ...VALUE_SX, color: 'kanap.text.primary' }}>
      {t('configurationFile.notSet')}
    </Typography>
  );
}

/**
 * Administration > Installation > Configuration file: every variable the installation's operator
 * sets, by subject, with where its value comes from (the file, the screen, the default) and the
 * value when it is not secret. Read only: the server never sends a secret, the credentials of an
 * address or a variable it does not know.
 */
export default function InstallationConfigurationFilePage() {
  const { t, i18n } = useTranslation(['admin', 'common', 'nav']);
  const locale = useLocale();
  const { pages } = useOpenableSettingsPages();
  const [filter, setFilter] = React.useState('');
  const query = useQuery<ConfigurationFileState>({
    queryKey: INSTALLATION_CONFIGURATION_FILE_QUERY_KEY,
    queryFn: () => installationConfigurationFileApi.get(),
  });
  const state = query.data;

  const words = normalizeSearchText(filter).split(' ').filter(Boolean);
  const shown = (state?.variables ?? []).filter((variable) => {
    if (words.length === 0) return true;
    const haystack = normalizeSearchText(`${variable.name} ${descriptionOf(variable, i18n.language)}`);
    return words.every((word) => haystack.includes(word));
  });
  // The subjects in the order the server gives the variables (the order of its registry).
  const domains = [...new Set(shown.map((variable) => variable.domain))];

  const startedAt = state
    ? formatDateInWords(new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }), new Date(state.started_at), locale)
    : '';

  return (
    <SettingsPage
      title={t('configurationFile.title')}
      loading={query.isLoading}
      error={query.isError ? getApiErrorMessage(query.error, t, t('configurationFile.loadFailed')) : undefined}
    >
      {state ? (
        <>
          <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {t('configurationFile.rule', { product: PRODUCT_NAME, date: startedAt })}
          </Typography>
          <TextField
            variant="standard"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t('configurationFile.filterPlaceholder')}
            inputProps={{ 'aria-label': t('configurationFile.filter') }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ fontSize: 16, color: 'kanap.text.tertiary' }} />
                </InputAdornment>
              ),
            }}
            sx={{ mt: 2, width: '100%', maxWidth: 480 }}
          />
          {domains.length === 0 && (
            <Typography sx={{ mt: 3, fontSize: 13, color: 'kanap.text.tertiary' }}>
              {t('configurationFile.noMatch', { query: filter.trim() })}
            </Typography>
          )}
          {domains.map((domain) => (
            <SettingsSection key={domain} variant="flat" title={t(`configurationFile.domains.${domain}`)}>
              <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {shown.filter((variable) => variable.domain === domain).map((variable) => {
                  const page = variable.screen ? pages.find((entry) => entry.id === variable.screen) : undefined;
                  return (
                    <Box
                      component="li"
                      key={variable.name}
                      aria-label={variable.name}
                      sx={{
                        display: 'flex',
                        gap: 2,
                        py: '7px',
                        borderBottom: '1px solid',
                        borderColor: 'kanap.border.soft',
                      }}
                    >
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: 13, fontFamily: 'monospace', color: 'kanap.text.primary', wordBreak: 'break-all' }}>
                          {variable.name}
                        </Typography>
                        <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
                          {variable.former_name_of
                            ? t('configurationFile.formerName', { name: variable.former_name_of })
                            : descriptionOf(variable, i18n.language)}
                        </Typography>
                      </Box>
                      <Box data-value-column sx={{ width: 300, minWidth: 0, flexShrink: 0 }}>
                        <ShownValue variable={variable} />
                        <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
                          {t(SOURCE_LABELS[variable.source])}
                          {page && (
                            <>
                              {' · '}
                              <Box component={RouterLink} to={settingsPageHref(page)} sx={{ ...neutralLinkSx(false), fontSize: 12 }}>
                                {t(page.labelKey)}
                              </Box>
                            </>
                          )}
                        </Typography>
                        {variable.file_unreadable && (
                          <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
                            {t('common:durationField.fileUnreadable')}
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </SettingsSection>
          ))}
        </>
      ) : null}
    </SettingsPage>
  );
}
