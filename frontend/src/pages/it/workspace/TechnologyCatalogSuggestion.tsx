import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { useLocale } from '../../../i18n/useLocale';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { invalidateTechnologyLinks } from '../components/technologyLinkQueries';

/** `GET /technologies/:id/catalog-suggestion`: one entry, or none. */
type Suggestion = { key: string; name: string; editor: string } | null;

/**
 * A hand-typed technology that looks like a catalog entry, with what the entry brings and the gesture
 * that attaches it (the technology keeps its name). First on the Overview and Compliance tabs: without
 * the entry, both miss its versions, its dates and its identifiers. Nothing when the server proposes
 * nothing, for a reader, on a retired technology and on one that has its entry.
 */
export default function TechnologyCatalogSuggestion({ technology, canManage, onAttached, onError }: {
  technology: { id: string; name: string; editor?: string | null; catalog_key?: string | null; lifecycle?: string };
  canManage: boolean;
  onAttached: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  // A rename or a new publisher asks again.
  const enabled = canManage && !technology.catalog_key && technology.lifecycle !== 'retired';
  const query = useQuery({
    queryKey: ['technology-catalog-suggestion', technology.id, technology.name, technology.editor ?? null],
    queryFn: async () => (await api.get<{ suggestion: Suggestion }>(`/technologies/${technology.id}/catalog-suggestion`)).data,
    enabled,
  });
  const suggestion = enabled ? query.data?.suggestion : null;
  if (!suggestion) return null;

  const attach = async () => {
    setBusy(true);
    try {
      await api.post(`/technologies/${technology.id}/catalog-link`, { catalog_key: suggestion.key, language: locale });
      await onAttached();
      await invalidateTechnologyLinks(queryClient);
    } catch (err) {
      onError(getApiErrorMessage(err, t, t('workspace.technology.messages.saveFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      data-testid="technology-catalog-suggestion"
      sx={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 1.5,
        px: 1.5,
        py: 1.25,
        border: 1,
        borderColor: 'kanap.border.default',
        borderRadius: '8px',
        bgcolor: 'kanap.bg.drawer',
      }}
    >
      <AutoAwesomeOutlinedIcon aria-hidden sx={{ fontSize: 18, color: 'kanap.text.secondary', flexShrink: 0 }} />
      <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 500, lineHeight: 1.4, color: 'kanap.text.primary' }}>
          {t('workspace.technology.suggestion.line', { name: suggestion.name, editor: suggestion.editor })}
        </Typography>
        <Typography sx={{ fontSize: 13, lineHeight: 1.4, color: 'kanap.text.secondary' }}>
          {t('workspace.technology.suggestion.hint')}
        </Typography>
      </Box>
      <Button variant="action-primary" size="small" onClick={() => void attach()} disabled={busy}>
        {t('workspace.technology.suggestion.attach')}
      </Button>
    </Box>
  );
}
