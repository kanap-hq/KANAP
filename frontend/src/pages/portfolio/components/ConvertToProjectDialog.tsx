import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, CircularProgress, Stack, TextField, Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../components/design';
import DateEUField from '../../../components/fields/DateEUField';
import FormattedNumberField from '../../../components/inputs/FormattedNumberField';
import { decimalMark } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import api from '../../../api';
import { itemAddress } from '../../../utils/item-ref';
import { MarkdownContent } from '../../../components/MarkdownContent';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';

interface ConvertToProjectDialogProps {
  open: boolean;
  onClose: () => void;
  request: {
    id: string;
    name: string;
    target_delivery_date?: string | null;
  };
  /** The new project's address segment: its reference (`PRJ-12`), else its uuid. */
  onSuccess: (projectAddress: string) => void;
}

export default function ConvertToProjectDialog({
  open,
  onClose,
  request,
  onSuccess,
}: ConvertToProjectDialogProps) {
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const locale = useLocale();
  const [name, setName] = useState(request.name);
  const [plannedStart, setPlannedStart] = useState<string>('');
  const [plannedEnd, setPlannedEnd] = useState<string>('');
  const [deadline, setDeadline] = useState<string>('');
  const [effortIt, setEffortIt] = useState<number | null>(null);
  const [effortBusiness, setEffortBusiness] = useState<number | null>(null);
  const [loadingEffort, setLoadingEffort] = useState(false);
  const [loadingPurpose, setLoadingPurpose] = useState(false);
  const [purposePreview, setPurposePreview] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load estimated effort and current managed purpose when dialog opens.
  // Depend on `open` and `request.id` only — not the request object, which is
  // recreated on every parent render and would reset the user-edited name.
  useEffect(() => {
    if (open && request.id) {
      setName(request.name);
      setPlannedStart('');
      setPlannedEnd('');
      // The request's target delivery date is offered as the project's deadline.
      setDeadline((request.target_delivery_date || '').slice(0, 10));
      setError(null);
      setPurposePreview('');

      const loadEffort = async () => {
        setLoadingEffort(true);
        try {
          const res = await api.get(`/portfolio/requests/${request.id}/estimated-effort`);
          setEffortIt(res.data?.estimated_effort_it ?? null);
          setEffortBusiness(res.data?.estimated_effort_business ?? null);
        } catch (e) {
          console.error('Failed to load estimated effort', e);
          setEffortIt(null);
          setEffortBusiness(null);
        } finally {
          setLoadingEffort(false);
        }
      };

      const loadPurpose = async () => {
        setLoadingPurpose(true);
        try {
          const res = await api.get(`/portfolio/requests/${request.id}/integrated-documents/purpose`);
          setPurposePreview(res.data?.content_markdown || '');
        } catch (e) {
          console.error('Failed to load managed request purpose', e);
          setPurposePreview('');
        } finally {
          setLoadingPurpose(false);
        }
      };

      loadEffort();
      loadPurpose();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, request.id]);

  const handleSubmit = useCallback(async () => {
    setError(null);
    setSaving(true);

    try {
      const body: any = {
        name: name.trim(),
      };
      if (plannedStart) body.planned_start = plannedStart;
      if (plannedEnd) body.planned_end = plannedEnd;
      if (deadline) body.deadline = deadline;
      if (effortIt != null) body.estimated_effort_it = effortIt;
      if (effortBusiness != null) body.estimated_effort_business = effortBusiness;

      const res = await api.post(`/portfolio/requests/${request.id}/convert`, body);

      onSuccess(itemAddress('project', res.data));
    } catch (e: any) {
      setError(getApiErrorMessage(
        e,
        t,
        t('portfolio:dialogs.convertToProject.messages.convertFailed'),
      ));
    } finally {
      setSaving(false);
    }
  }, [request.id, name, plannedStart, plannedEnd, deadline, effortIt, effortBusiness, onSuccess, t]);

  return (
    <KanapDialog
      open={open}
      title={t('portfolio:dialogs.convertToProject.title')}
      onClose={onClose}
      onSave={handleSubmit}
      saveLabel={saving
        ? t('portfolio:dialogs.convertToProject.actions.converting')
        : t('portfolio:dialogs.convertToProject.actions.create')}
      saveDisabled={loadingEffort || !name.trim()}
      saveLoading={saving}
      noValidate
      sx={{ maxWidth: 600 }}
    >
      <Stack spacing={2}>
        {error && <Alert severity="error">{error}</Alert>}

        <TextField
          label={t('portfolio:dialogs.convertToProject.fields.projectName')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          fullWidth
          required
        />

        {(loadingPurpose || purposePreview) && (
          <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
              {t('portfolio:dialogs.convertToProject.sections.purpose')}
            </Typography>
            <Box
              sx={{
                border: 1,
                borderColor: 'divider',
                borderRadius: 1,
                p: 1.5,
                maxHeight: 150,
                overflow: 'auto',
                bgcolor: 'action.hover',
              }}
            >
              {loadingPurpose ? (
                <Stack direction="row" alignItems="center" spacing={1}>
                  <CircularProgress size={16} />
                  <span>{t('portfolio:dialogs.convertToProject.states.loadingPurpose')}</span>
                </Stack>
              ) : (
                <MarkdownContent content={purposePreview} variant="compact" />
              )}
            </Box>
          </Box>
        )}

        {loadingEffort ? (
          <Stack direction="row" alignItems="center" spacing={1}>
            <CircularProgress size={16} />
            <span>{t('portfolio:dialogs.convertToProject.states.loadingEffort')}</span>
          </Stack>
        ) : (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 2,
            }}
          >
            <DateEUField
              label={t('portfolio:dialogs.convertToProject.fields.plannedStart')}
              valueYmd={plannedStart}
              onChangeYmd={setPlannedStart}
            />
            <DateEUField
              label={t('portfolio:dialogs.convertToProject.fields.plannedEnd')}
              valueYmd={plannedEnd}
              onChangeYmd={setPlannedEnd}
            />
            <DateEUField
              label={t('portfolio:dialogs.convertToProject.fields.deadline')}
              valueYmd={deadline}
              onChangeYmd={setDeadline}
            />
            <Box />
            <FormattedNumberField
              label={t('portfolio:dialogs.convertToProject.fields.effortIt')}
              value={effortIt ?? ''}
              // Person-days are stored as numeric(10,2).
              decimals={2}
              decimalSeparator={decimalMark(locale)}
              onChange={(event) => setEffortIt(event.target.value === '' ? null : Number(event.target.value))}
              helperText={t('portfolio:dialogs.convertToProject.helper.effortIt')}
            />
            <FormattedNumberField
              label={t('portfolio:dialogs.convertToProject.fields.effortBusiness')}
              value={effortBusiness ?? ''}
              decimals={2}
              decimalSeparator={decimalMark(locale)}
              onChange={(event) => setEffortBusiness(event.target.value === '' ? null : Number(event.target.value))}
              helperText={t('portfolio:dialogs.convertToProject.helper.effortBusiness')}
            />
          </Box>
        )}
      </Stack>
    </KanapDialog>
  );
}
