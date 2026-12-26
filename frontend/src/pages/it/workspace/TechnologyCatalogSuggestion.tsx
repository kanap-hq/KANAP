import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import InfoHint from '../../../components/workspace/InfoHint';
import { useLocale } from '../../../i18n/useLocale';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';

/** `GET /technologies/:id/catalog-suggestion`: one entry, or none. */
type Suggestion = { key: string; name: string; editor: string } | null;

/**
 * One quiet line on a hand-typed technology that looks like a catalog entry, with the gesture that
 * attaches it (the technology keeps its name). Nothing when the server proposes nothing.
 */
export default function TechnologyCatalogSuggestion({ technology, onAttached, onError }: {
  technology: { id: string; name: string; editor?: string | null };
  onAttached: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  // A rename or a new publisher asks again.
  const query = useQuery({
    queryKey: ['technology-catalog-suggestion', technology.id, technology.name, technology.editor ?? null],
    queryFn: async () => (await api.get<{ suggestion: Suggestion }>(`/technologies/${technology.id}/catalog-suggestion`)).data,
  });
  const suggestion = query.data?.suggestion;
  if (!suggestion) return null;

  const attach = async () => {
    setBusy(true);
    try {
      await api.post(`/technologies/${technology.id}/catalog-link`, { catalog_key: suggestion.key, language: locale });
      await onAttached();
      await queryClient.invalidateQueries({ queryKey: ['vulnerabilities'] });
      await queryClient.invalidateQueries({ queryKey: ['technology-catalog-suggestion', technology.id] });
    } catch (err) {
      onError(getApiErrorMessage(err, t, t('workspace.technology.messages.saveFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box data-testid="technology-catalog-suggestion" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
        {t('workspace.technology.suggestion.line', { name: suggestion.name, editor: suggestion.editor })}
      </Typography>
      <InfoHint text={t('workspace.technology.suggestion.hint')} />
      <Button variant="text" size="small" onClick={() => void attach()} disabled={busy} sx={{ fontSize: 12, minWidth: 0, px: 1 }}>
        {t('workspace.technology.suggestion.attach')}
      </Button>
    </Box>
  );
}
