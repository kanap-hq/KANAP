import React from 'react';
import { Box, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { Incident } from '../../../api/endpoints/incidents';
import IntegratedDocumentEditor, {
  type IntegratedDocumentEditorHandle,
  type IntegratedDocumentSaveStatus,
} from '../../../components/IntegratedDocumentEditor';
import IncidentAttachmentsSection from './IncidentAttachmentsSection';
import { incidentComposerSx, incidentSectionLabelSx } from './incidentWorkspace';

type Props = {
  incident: Incident;
  readOnly: boolean;
  lockedBanner: string | null;
  /** Save state of the short description autosave, said beside its section title. */
  descriptionSaveStatus: IntegratedDocumentSaveStatus;
  /** Save state of the incident review document, said beside its section title. */
  reviewSaveStatus: IntegratedDocumentSaveStatus;
  reviewEditorRef: React.RefObject<IntegratedDocumentEditorHandle>;
  onReviewSaveStateChange: (status: IntegratedDocumentSaveStatus, error: string | null) => void;
  onPatchDebounced: (patch: Partial<Incident>) => void;
  /** Same right as the old Attachments tab: upload and delete need the incident to be editable. */
  canManageAttachments: boolean;
  onAttachmentsCountChange: (count: number) => void;
  /**
   * Bumped by the page when it reloaded the incident after a refused save or a
   * discard: the description shows the incident's value again (the stored one,
   * or the text still waiting to be saved).
   */
  descriptionResync?: number;
};

/** A section title, with "Saving…" then "Saved" at its right while its text is saved. */
function SectionLabel({ label, status }: { label: string; status: IntegratedDocumentSaveStatus }) {
  const { t } = useTranslation('common');
  const hint = status === 'saving' || status === 'pending'
    ? t('common:status.saving')
    : status === 'saved'
      ? t('common:status.saved')
      : null;
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <Typography component="label" sx={incidentSectionLabelSx}>{label}</Typography>
      {hint && <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary' }}>{hint}</Typography>}
    </Box>
  );
}

export default function IncidentOverviewTab({
  incident,
  readOnly,
  lockedBanner,
  descriptionSaveStatus,
  reviewSaveStatus,
  reviewEditorRef,
  onReviewSaveStateChange,
  onPatchDebounced,
  canManageAttachments,
  onAttachmentsCountChange,
  descriptionResync = 0,
}: Props) {
  const { t } = useTranslation('it');
  const [description, setDescription] = React.useState(incident.description || '');
  const incidentDescription = incident.description || '';
  React.useEffect(() => {
    if (descriptionResync) setDescription(incidentDescription);
    // Only on a resync request: the field keeps what the user types otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [descriptionResync]);

  const handleDescriptionChange = (value: string) => {
    setDescription(value);
    onPatchDebounced({ description: value.trim().length > 0 ? value : null });
  };

  return (
    <Stack spacing={3} sx={{ pt: 1, maxWidth: 900 }}>
      {lockedBanner && (
        <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{lockedBanner}</Typography>
      )}

      <Box data-creation-description={readOnly ? undefined : ''}>
        <SectionLabel label={t('workspace.incident.overview.description')} status={descriptionSaveStatus} />
        <TextField
          value={description}
          onChange={(event) => handleDescriptionChange(event.target.value)}
          multiline
          minRows={2}
          maxRows={4}
          fullWidth
          variant="standard"
          placeholder={readOnly
            ? t('workspace.incident.drawer.notSet')
            : t('workspace.incident.overview.descriptionPlaceholder')}
          InputProps={{ readOnly }}
          sx={incidentComposerSx}
        />
      </Box>

      <Box>
        <SectionLabel label={t('workspace.incident.overview.review')} status={reviewSaveStatus} />
        <IntegratedDocumentEditor
          ref={reviewEditorRef}
          entityType="incidents"
          entityId={incident.id}
          slotKey="review"
          label={t('workspace.incident.overview.review')}
          hideHeaderLabel
          showManagedDocChip={false}
          showDocumentControls={false}
          editModeBehavior="auto"
          autosaveEnabled
          surface
          hideToolbarUntilFocus
          disabled={readOnly}
          minRows={10}
          placeholder={t('workspace.incident.overview.reviewPlaceholder')}
          onSaveStateChange={onReviewSaveStateChange}
        />
      </Box>

      <IncidentAttachmentsSection
        incidentId={incident.id}
        canManage={canManageAttachments}
        onCountChange={onAttachmentsCountChange}
      />
    </Stack>
  );
}
