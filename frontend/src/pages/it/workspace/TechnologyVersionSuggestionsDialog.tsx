import { useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Link, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog } from '../../../components/design';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { invalidateTechnologyLinks } from '../components/technologyLinkQueries';

/** Versions listed before "Show the older ones". */
const RECENT = 10;

const quietSx = { fontSize: 13, color: 'kanap.text.secondary' } as const;

type Props = { technologyId: string; onClose: () => void };

/**
 * The versions a technology without a catalog version may be given, to tick and add in one go: those
 * the published vulnerabilities cite, newest first. Mounted while it is open.
 */
export default function TechnologyVersionSuggestionsDialog({ technologyId, onClose }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [showOlder, setShowOlder] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const cited = useQuery({
    // Under `technolog…`: read again with the versions of the technology.
    queryKey: ['technology-version-suggestions', technologyId],
    queryFn: async () => (await api.get<{ versions: Array<{ label: string }> }>(`/technologies/${technologyId}/version-suggestions`)).data.versions,
  });
  const versions = cited.data ?? [];
  const shown = showOlder ? versions : versions.slice(0, RECENT);
  const older = versions.length - shown.length;

  const toggle = (label: string) => setChosen((before) => {
    const next = new Set(before);
    if (!next.delete(label)) next.add(label);
    return next;
  });

  const add = async () => {
    setSaving(true);
    setRefusal(null);
    try {
      await api.post(`/technologies/${technologyId}/versions/bulk`, { labels: versions.map(({ label }) => label).filter((label) => chosen.has(label)) });
      await invalidateTechnologyLinks(queryClient);
      onClose();
    } catch (err) {
      setRefusal(getApiErrorMessage(err, t, t('workspace.technology.messages.saveFailed')));
      setSaving(false);
    }
  };

  return (
    <KanapDialog
      open
      title={t('workspace.technology.versions.suggest.title')}
      onClose={onClose}
      closeDisabled={saving}
      disableEscapeKeyDown={saving}
      onSave={add}
      saveLabel={t('workspace.technology.versions.suggest.add', { count: chosen.size })}
      saveDisabled={chosen.size === 0}
      saveLoading={saving}
      notice={refusal ? <Alert severity="error">{refusal}</Alert> : undefined}
    >
      {cited.isPending && <Typography role="status" sx={quietSx}>{t('common:status.loading')}</Typography>}
      {cited.isError && (
        <Typography role="alert" sx={quietSx}>
          {t('workspace.technology.versions.suggest.loadFailed')}{' '}
          <Link component="button" type="button" underline="hover" onClick={() => void cited.refetch()} sx={{ fontSize: 13, verticalAlign: 'baseline' }}>
            {t('common:buttons.retry')}
          </Link>
        </Typography>
      )}
      {cited.isSuccess && (
        <Typography sx={quietSx}>
          {t(versions.length > 0 ? 'workspace.technology.versions.suggest.cited' : 'workspace.technology.versions.suggest.none')}
        </Typography>
      )}
      {shown.length > 0 && (
        <Box component="ul" aria-label={t('workspace.technology.versions.suggest.title')} sx={{ listStyle: 'none', m: 0, mt: 1, p: 0 }}>
          {shown.map(({ label }) => (
            <Box component="li" key={label} sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 32 }}>
              <FormControlLabel
                sx={{ m: 0, ml: '-8px' }}
                control={<Checkbox size="small" checked={chosen.has(label)} onChange={() => toggle(label)} sx={{ py: '6px' }} />}
                label={<Box component="span" sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 13 }}>{label}</Box>}
              />
            </Box>
          ))}
        </Box>
      )}
      {older > 0 && (
        <Button variant="text" size="small" onClick={() => setShowOlder(true)} sx={{ fontSize: 12, minWidth: 0, px: 0.5, mt: 0.5 }}>
          {t('workspace.technology.versions.suggest.older', { count: older })}
        </Button>
      )}
    </KanapDialog>
  );
}
