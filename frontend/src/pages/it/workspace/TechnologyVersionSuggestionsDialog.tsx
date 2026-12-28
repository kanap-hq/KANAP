import { useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Link, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog, WorkingLabel } from '../../../components/design';
import InfoHint from '../../../components/workspace/InfoHint';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { invalidateTechnologyLinks } from '../components/technologyLinkQueries';

/** Versions listed before "Show the older ones". */
const RECENT = 10;

/** Kad reads the web, then the model answers: longer than the other requests. */
const KAD_TIMEOUT_MS = 290_000;

type Suggested = { label: string; source_url?: string | null; kad?: boolean };

const newestFirst = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

const quietSx = { fontSize: 13, color: 'kanap.text.secondary' } as const;

type Props = { technologyId: string; onClose: () => void };

/**
 * The versions a technology without a catalog version may be given, to tick and add in one go: those
 * the published vulnerabilities cite, newest first, then those Kad finds when the person asks him,
 * marked and with their source. Nothing is written before "Add". Mounted while it is open.
 */
export default function TechnologyVersionSuggestionsDialog({ technologyId, onClose }: Props) {
  const { t } = useTranslation(['it', 'common', 'errors']);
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
  // No assistant for this person, or no answer about it: the button is not there.
  const kadState = useQuery({
    queryKey: ['ai', 'technology-versions'],
    queryFn: async () => (await api.get<{ available: boolean; web_search: boolean }>('/ai/technology-versions')).data,
    retry: false,
  });
  const kad = useMutation({
    mutationFn: async () => (await api.post<{ versions: Suggested[]; web_search: boolean }>(`/ai/technology-versions/${technologyId}`, undefined, { timeout: KAD_TIMEOUT_MS })).data,
  });
  const citedVersions: Suggested[] = cited.data ?? [];
  const kadVersions: Suggested[] = (kad.data?.versions ?? []).map((version) => ({ ...version, kad: true }));
  const shownCited = showOlder ? citedVersions : citedVersions.slice(0, RECENT);
  const older = citedVersions.length - shownCited.length;
  const merged = (cites: Suggested[]) => (kadVersions.length ? [...cites, ...kadVersions].sort((a, b) => newestFirst.compare(b.label, a.label)) : cites);
  const shown = merged(shownCited);
  const kadOffered = kadState.data?.available === true && !cited.isPending;

  const toggle = (label: string) => setChosen((before) => {
    const next = new Set(before);
    if (!next.delete(label)) next.add(label);
    return next;
  });

  const add = async () => {
    setSaving(true);
    setRefusal(null);
    try {
      await api.post(`/technologies/${technologyId}/versions/bulk`, { labels: merged(citedVersions).map(({ label }) => label).filter((label) => chosen.has(label)) });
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
          {t(citedVersions.length > 0 ? 'workspace.technology.versions.suggest.cited' : 'workspace.technology.versions.suggest.none')}
          {citedVersions.length === 0 && kadOffered && !kad.isSuccess && ` ${t('workspace.technology.versions.suggest.noneKad')}`}
        </Typography>
      )}
      {shown.length > 0 && (
        <Box component="ul" aria-label={t('workspace.technology.versions.suggest.title')} sx={{ listStyle: 'none', m: 0, mt: 1, p: 0 }}>
          {shown.map(({ label, kad: fromKad, source_url: source }) => (
            <Box component="li" key={label} sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 32 }}>
              <FormControlLabel
                sx={{ m: 0, ml: '-8px' }}
                control={<Checkbox size="small" checked={chosen.has(label)} onChange={() => toggle(label)} sx={{ py: '6px' }} />}
                label={<Box component="span" sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 13 }}>{label}</Box>}
              />
              {fromKad && <Box component="span" sx={{ fontSize: 11, color: 'kanap.text.tertiary' }}>{t('workspace.technology.versions.suggest.kadMark')}</Box>}
              {source && (
                <Link href={source} target="_blank" rel="noopener noreferrer" underline="hover" noWrap sx={{ fontSize: 12, minWidth: 0 }}>
                  {siteOf(source)}
                </Link>
              )}
            </Box>
          ))}
        </Box>
      )}
      {older > 0 && (
        <Button variant="text" size="small" onClick={() => setShowOlder(true)} sx={{ fontSize: 12, minWidth: 0, px: 0.5, mt: 0.5 }}>
          {t('workspace.technology.versions.suggest.older', { count: older })}
        </Button>
      )}
      {kadOffered && !kad.isSuccess && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5 }}>
          <Button variant="action" size="small" onClick={() => kad.mutate()} disabled={kad.isPending} aria-busy={kad.isPending || undefined}>
            <WorkingLabel working={kad.isPending}>{t('workspace.technology.versions.suggest.askKad')}</WorkingLabel>
          </Button>
          <InfoHint text={t(kadState.data?.web_search ? 'workspace.technology.versions.suggest.kadWebHint' : 'workspace.technology.versions.suggest.kadKnownHint')} />
        </Box>
      )}
      {kad.isError && (
        <Typography role="alert" sx={{ ...quietSx, mt: 1 }}>
          {getApiErrorMessage(kad.error, t, t('errors:AI_NO_ANSWER'))}
        </Typography>
      )}
      {kad.isSuccess && (
        <Typography role="status" sx={{ ...quietSx, mt: 1.5 }}>
          {t(kad.data.web_search ? 'workspace.technology.versions.suggest.kadWeb' : 'workspace.technology.versions.suggest.kadKnown')}
          {kadVersions.length === 0 && ` ${t('workspace.technology.versions.suggest.kadNone')}`}
          {kadVersions.length > 0 && !kad.data.web_search && ` ${t('workspace.technology.versions.suggest.kadCheck')}`}
        </Typography>
      )}
    </KanapDialog>
  );
}
