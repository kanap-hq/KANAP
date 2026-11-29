import { useEffect, useState } from 'react';
import {
  Box, Button, Checkbox, FormControlLabel, IconButton, Stack, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import InfoHint from '../../../components/workspace/InfoHint';
import { useTranslation } from 'react-i18next';
import { FieldLabel, KanapDialog, PropertyRow } from '../../../components/design';
import api from '../../../api';
import { isDuplicateError } from '../../../utils/apiErrorMessage';
import { SaveRefusal, keepEnterInRow, saveRefusal } from './dialogErrors';
import type { PhaseTemplate, PhaseTemplateItem } from './types';

/** Create or edit a phase template: its name and its phases, each with an optional milestone. */
export function PhaseTemplateEditDialog({
  open,
  template,
  onClose,
  onSave,
}: {
  open: boolean;
  template: PhaseTemplate | null;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const [name, setName] = useState('');
  const [items, setItems] = useState<PhaseTemplateItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [nameTaken, setNameTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (template) {
      setName(template.name);
      setItems(template.items.map((i) => ({ ...i })));
    } else {
      setName('');
      setItems([
        {
          name: t('settings.phaseTemplates.dialog.defaults.phaseName', { number: 1 }),
          has_milestone: true,
          milestone_name: t('settings.phaseTemplates.dialog.defaults.milestoneName', { number: 1 }),
        },
      ]);
    }
    setNameTaken(false);
    setError(null);
  }, [template, open, t]);

  const handleAddItem = () => {
    setItems([...items, { name: '', has_milestone: true, milestone_name: '' }]);
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, i) => i !== index));
  };

  const handleItemChange = (
    index: number,
    field: keyof PhaseTemplateItem,
    value: any
  ) => {
    setItems(
      items.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  const handleSave = async () => {
    setNameTaken(false);
    setError(null);
    setSaving(true);

    try {
      const payload = {
        name,
        items: items.map((item) => ({
          id: item.id,
          name: item.name,
          has_milestone: item.has_milestone,
          milestone_name: item.has_milestone ? item.milestone_name : null,
        })),
      };

      if (template) {
        await api.patch(`/portfolio/phase-templates/${template.id}`, payload);
      } else {
        await api.post('/portfolio/phase-templates', payload);
      }

      onSave();
    } catch (e: any) {
      if (isDuplicateError(e)) setNameTaken(true);
      else setError(saveRefusal(e, t, t('settings.messages.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const isValid =
    name.trim() &&
    items.length > 0 &&
    items.every((item) => item.name.trim());

  return (
    <KanapDialog
      open={open}
      title={template ? t('settings.phaseTemplates.dialog.editTitle') : t('settings.phaseTemplates.dialog.createTitle')}
      onClose={onClose}
      onSave={handleSave}
      saveDisabled={!isValid}
      saveLoading={saving}
      footerLeft={<SaveRefusal message={error} />}
      sx={{ maxWidth: 760 }}
    >
      <Stack spacing={1.5}>
        {/* As wide as the phase rows below, past the 480 px a field takes on a wide page. */}
        <PropertyRow label={t('settings.phaseTemplates.dialog.templateName')} required valueSx={{ maxWidth: 'none' }}>
          <TextField
            variant="standard"
            value={name}
            onChange={(e) => { setNameTaken(false); setName(e.target.value); }}
            error={nameTaken}
            helperText={nameTaken ? t('settings.phaseTemplates.messages.duplicateName') : undefined}
            inputProps={{ 'aria-label': t('settings.phaseTemplates.dialog.templateName') }}
            fullWidth
          />
        </PropertyRow>

        <Box>
          <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mb: 0.5 }}>
            <FieldLabel>{t('settings.phaseTemplates.dialog.phases')}</FieldLabel>
            <InfoHint text={t('settings.phaseTemplates.dialog.phasesDescription')} />
          </Stack>

          <Stack spacing={1}>
            {items.map((item, idx) => (
              <Stack key={idx} direction="row" spacing={1} alignItems="center">
                <Typography sx={{ width: 20, fontSize: 12, color: 'kanap.text.tertiary' }}>
                  {idx + 1}.
                </Typography>
                <TextField
                  variant="standard"
                  value={item.name}
                  onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                  onKeyDown={keepEnterInRow}
                  placeholder={t('settings.phaseTemplates.dialog.phaseNamePlaceholder')}
                  inputProps={{ 'aria-label': `${t('settings.phaseTemplates.dialog.phaseNamePlaceholder')} ${idx + 1}` }}
                  sx={{ flex: 1 }}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={item.has_milestone}
                      onChange={(e) => handleItemChange(idx, 'has_milestone', e.target.checked)}
                    />
                  }
                  label={t('settings.phaseTemplates.dialog.milestone')}
                  sx={{ minWidth: 100, mr: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
                />
                <Box sx={{ width: 220, flexShrink: 0 }}>
                  {item.has_milestone && (
                    <TextField
                      variant="standard"
                      value={item.milestone_name || ''}
                      onChange={(e) => handleItemChange(idx, 'milestone_name', e.target.value)}
                      onKeyDown={keepEnterInRow}
                      placeholder={t('settings.phaseTemplates.dialog.milestoneNamePlaceholder')}
                      inputProps={{ 'aria-label': `${t('settings.phaseTemplates.dialog.milestoneNamePlaceholder')} ${idx + 1}` }}
                      fullWidth
                    />
                  )}
                </Box>
                <IconButton
                  size="small"
                  onClick={() => handleRemoveItem(idx)}
                  disabled={items.length <= 1}
                  aria-label={`${t('common:buttons.delete')} ${idx + 1}`}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
          </Stack>
        </Box>

        <Box>
          <Button startIcon={<AddIcon />} onClick={handleAddItem} size="small">
            {t('settings.actions.addPhase')}
          </Button>
        </Box>
      </Stack>
    </KanapDialog>
  );
}
