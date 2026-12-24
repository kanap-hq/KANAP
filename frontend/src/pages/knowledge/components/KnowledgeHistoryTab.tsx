import React from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { RECORD_HISTORY_TAB_KEY } from '../../../components/history/recordHistoryTabKey';
import { WorkspaceTabBoundary, retryableLazy } from '../../../components/workspace/WorkspaceTabBoundary';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';

const recordHistoryTab = retryableLazy(() => import('../../../components/history/RecordHistoryTab'));
const RecordHistoryTab = recordHistoryTab.Component;

const sectionLabelSx = { fontSize: 12, fontWeight: 500, color: 'kanap.text.secondary' } as const;

// The server stores these version notes in English. They are shown in the reader's language,
// existing versions included. A note someone typed is shown as written.
const SYSTEM_VERSION_NOTES: Record<string, string> = {
  'Initial version': 'sidebar.versions.notes.initial',
  'Imported from legacy request field': 'sidebar.versions.notes.importedRequest',
  'Imported from legacy interface fields': 'sidebar.versions.notes.importedInterfaces',
  'Imported from legacy application description': 'sidebar.versions.notes.importedApplication',
  'Imported from legacy incident fields': 'sidebar.versions.notes.importedIncident',
  'Imported from legacy project field': 'sidebar.versions.notes.importedProject',
};

const REVERT_VERSION_NOTE = /^Revert to version (\d+)$/;

function versionChangeNote(
  note: string,
  translate: (key: string, options?: { version: string }) => string,
): string {
  if (Object.prototype.hasOwnProperty.call(SYSTEM_VERSION_NOTES, note)) {
    return translate(SYSTEM_VERSION_NOTES[note]);
  }
  const revert = REVERT_VERSION_NOTE.exec(note);
  if (revert) return translate('sidebar.versions.notes.revert', { version: revert[1] });
  return note;
}

type Props = {
  documentId: string;
  versions: any[];
  /** Goes back to a version; absent, the person is not writing the document. */
  onRevertVersion?: (versionNumber: number) => void;
  reverting: boolean;
};

/** The versions of a document, then every change made to it (the common record history). */
export default function KnowledgeHistoryTab({ documentId, versions, onRevertVersion, reverting }: Props) {
  const { t } = useTranslation(['knowledge']);
  const locale = useLocale();
  return (
    <Stack spacing={3} sx={{ pt: 1 }}>
      <Box>
        <Typography sx={sectionLabelSx}>{t('sidebar.sections.versions')}</Typography>
        <Stack spacing={0.75} sx={{ mt: 1 }}>
          {versions.map((version) => (
            <Box key={version.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>v{version.version_number}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatShortDateTime(version.created_at, locale)}
                  {version.change_note ? ` - ${versionChangeNote(String(version.change_note), (key, options) => t(key, options))}` : ''}
                </Typography>
              </Box>
              {onRevertVersion && (
                <Button size="small" variant="action" onClick={() => onRevertVersion(Number(version.version_number))} disabled={reverting}>
                  {t('sidebar.versions.actions.revert')}
                </Button>
              )}
            </Box>
          ))}
          {versions.length === 0 && (
            <Typography variant="body2" sx={{ color: 'kanap.text.tertiary' }}>{t('sidebar.versions.empty')}</Typography>
          )}
        </Stack>
      </Box>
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
