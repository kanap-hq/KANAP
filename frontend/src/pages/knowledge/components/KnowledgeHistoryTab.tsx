import React from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { RECORD_HISTORY_TAB_KEY } from '../../../components/history/recordHistoryTabKey';
import { WorkspaceTabBoundary, retryableLazy } from '../../../components/workspace/WorkspaceTabBoundary';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { versionChangeNote } from './versionChangeNote';

const recordHistoryTab = retryableLazy(() => import('../../../components/history/RecordHistoryTab'));
const RecordHistoryTab = recordHistoryTab.Component;

const sectionLabelSx = { fontSize: 12, fontWeight: 500, color: 'kanap.text.secondary' } as const;

type Props = {
  documentId: string;
  /** The versions of the document, the last one first. The automatic ones, given only to who can write it, have no number. */
  versions: any[];
  /** The name of who wrote an automatic version, when it is known. */
  authorName?: (userId: string) => string | undefined;
  /** Goes back to a version, by its number or the id of an automatic one; absent, the person is not writing the document. */
  onRevertVersion?: (version: number | string) => void;
  reverting: boolean;
};

/** The versions of a document, what was kept automatically, then every change made to it (the common record history). */
export default function KnowledgeHistoryTab({ documentId, versions, authorName, onRevertVersion, reverting }: Props) {
  const { t } = useTranslation(['knowledge']);
  const locale = useLocale();
  const numbered = versions.filter((version) => version.version_number != null);
  const automatic = versions.filter((version) => version.version_number == null);

  const renderVersion = (version: any, name: string, details: Array<string | undefined>, ref: number | string) => (
    <Box key={version.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>{name}</Typography>
        <Typography variant="caption" color="text.secondary">
          {[...details, version.change_note ? versionChangeNote(String(version.change_note), (key, options) => t(key, options)) : undefined].filter((part) => part !== undefined).join(' - ')}
        </Typography>
      </Box>
      {onRevertVersion && (
        <Button size="small" variant="action" onClick={() => onRevertVersion(ref)} disabled={reverting}>
          {t('sidebar.versions.actions.revert')}
        </Button>
      )}
    </Box>
  );

  return (
    <Stack spacing={3} sx={{ pt: 1 }}>
      <Box>
        <Typography sx={sectionLabelSx}>{t('sidebar.sections.versions')}</Typography>
        <Stack spacing={0.75} sx={{ mt: 1 }}>
          {numbered.map((version) => renderVersion(
            version,
            `v${version.version_number}`,
            [formatShortDateTime(version.created_at, locale)],
            Number(version.version_number),
          ))}
          {numbered.length === 0 && (
            <Typography variant="body2" sx={{ color: 'kanap.text.tertiary' }}>{t('sidebar.versions.empty')}</Typography>
          )}
        </Stack>
      </Box>
      {automatic.length > 0 && (
        <Box>
          <Typography sx={sectionLabelSx}>{t('sidebar.versions.automatic.title')}</Typography>
          <Stack spacing={0.75} sx={{ mt: 1 }}>
            {automatic.map((version) => renderVersion(
              version,
              formatShortDateTime(version.created_at, locale),
              [version.created_by ? authorName?.(String(version.created_by)) : undefined],
              String(version.id),
            ))}
          </Stack>
        </Box>
      )}
      <Box>
        <Typography sx={sectionLabelSx}>{t('sidebar.sections.changes')}</Typography>
        <WorkspaceTabBoundary resetKey={RECORD_HISTORY_TAB_KEY} onRetry={() => recordHistoryTab.retry()}>
          <React.Suspense fallback={null}>
            <RecordHistoryTab table="documents" recordId={documentId} />
          </React.Suspense>
        </WorkspaceTabBoundary>
      </Box>
    </Stack>
  );
}
