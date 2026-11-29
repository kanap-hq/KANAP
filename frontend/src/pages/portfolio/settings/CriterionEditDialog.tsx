import { useEffect, useState } from 'react';
import {
  Box, Button, Checkbox, FormControlLabel, IconButton, Stack, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import InfoHint from '../../../components/workspace/InfoHint';
import { useTranslation } from 'react-i18next';
import { FieldLabel, KanapDialog, PropertyRow } from '../../../components/design';
import FormattedNumberField from '../../../components/inputs/FormattedNumberField';
import { decimalMark } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import api from '../../../api';
import { isDuplicateError } from '../../../utils/apiErrorMessage';
import { SaveRefusal, keepEnterInRow, saveRefusal } from './dialogErrors';
import type { Criterion, CriterionValue } from './types';

const MANDATORY_COLUMN = 110;

/** Create or edit an evaluation criterion: its name, weight, direction and scale. */
export function CriterionEditDialog({
  open,
  criterion,
  onClose,
  onSave,
}: {
  open: boolean;
  criterion: Criterion | null;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const [name, setName] = useState('');
  const [inverted, setInverted] = useState(false);
  const [weight, setWeight] = useState(1);
  const [values, setValues] = useState<CriterionValue[]>([]);
  const [saving, setSaving] = useState(false);
  const [nameTaken, setNameTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const weightValid = Number.isFinite(weight) && weight > 0;

  useEffect(() => {
    if (criterion) {
      setName(criterion.name);
      setInverted(criterion.inverted);
      setWeight(criterion.weight);
      setValues(criterion.values.map((v) => ({ ...v })));
    } else {
      setName('');
      setInverted(false);
      setWeight(1);
      setValues([
        { label: t('settings.scoring.dialog.defaults.low'), triggers_mandatory_bypass: false },
        { label: t('settings.scoring.dialog.defaults.high'), triggers_mandatory_bypass: false },
      ]);
    }
    setNameTaken(false);
    setError(null);
  }, [criterion, open, t]);

  const handleAddValue = () => {
    setValues([...values, { label: '', triggers_mandatory_bypass: false }]);
  };

  const handleRemoveValue = (index: number) => {
    if (values.length <= 2) return;
    setValues(values.filter((_, i) => i !== index));
  };

  const handleValueChange = (index: number, field: keyof CriterionValue, value: any) => {
    setValues(
      values.map((v, i) =>
        i === index ? { ...v, [field]: value } : v
      )
    );
  };

  const handleSave = async () => {
    setNameTaken(false);
    setError(null);
    setSaving(true);

    try {
      const payload = {
        name,
        inverted,
        weight,
        values: values.map((v) => ({
          id: v.id,
          label: v.label,
          triggers_mandatory_bypass: v.triggers_mandatory_bypass,
        })),
      };

      if (criterion) {
        await api.patch(`/portfolio/criteria/${criterion.id}`, payload);
      } else {
        await api.post('/portfolio/criteria', payload);
      }

      onSave();
    } catch (e: any) {
      if (isDuplicateError(e)) setNameTaken(true);
      else setError(saveRefusal(e, t, t('settings.messages.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KanapDialog
      open={open}
      title={criterion ? t('settings.scoring.dialog.editTitle') : t('settings.scoring.dialog.createTitle')}
      onClose={onClose}
      onSave={handleSave}
      saveDisabled={!name.trim() || !weightValid || values.some((v) => !v.label.trim())}
      saveLoading={saving}
      footerLeft={<SaveRefusal message={error} />}
      sx={{ maxWidth: 600 }}
    >
      <Stack spacing={1.5}>
        {/* As wide as the value rows below, past the 480 px a field takes on a wide page. */}
        <PropertyRow label={t('settings.fields.name')} required valueSx={{ maxWidth: 'none' }}>
          <TextField
            variant="standard"
            value={name}
            onChange={(e) => { setNameTaken(false); setName(e.target.value); }}
            error={nameTaken}
            helperText={nameTaken ? t('settings.scoring.messages.duplicateName') : undefined}
            inputProps={{ 'aria-label': t('settings.fields.name') }}
            fullWidth
          />
        </PropertyRow>

        <Stack direction="row" spacing={2} alignItems="flex-start">
          <PropertyRow label={t('settings.scoring.dialog.weight')} sx={{ width: 200 }}>
            <FormattedNumberField
              variant="standard"
              value={weight}
              // portfolio_criteria.weight is numeric(5,2).
              decimals={2}
              decimalSeparator={decimalMark(locale)}
              onChange={(event) => setWeight(Number(event.target.value))}
              inputProps={{ 'aria-label': t('settings.scoring.dialog.weight') }}
              error={!weightValid}
              helperText={weightValid ? undefined : t('settings.scoring.dialog.weightPositive')}
              fullWidth
            />
          </PropertyRow>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={inverted}
                onChange={(e) => setInverted(e.target.checked)}
              />
            }
            label={t('settings.scoring.dialog.inverted')}
            sx={{ mt: '21px', '& .MuiFormControlLabel-label': { fontSize: 13 } }}
          />
        </Stack>

        <Box>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flex: 1 }}>
              <FieldLabel>{t('settings.scoring.dialog.scaleValues')}</FieldLabel>
              <InfoHint text={t('settings.scoring.dialog.scaleValuesDescription')} />
            </Stack>
            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ width: MANDATORY_COLUMN }}>
              <FieldLabel>{t('settings.scoring.dialog.mandatory')}</FieldLabel>
              <InfoHint text={t('settings.scoring.dialog.mandatoryHint')} />
            </Stack>
            <Box sx={{ width: 28 }} />
          </Stack>

          <Stack spacing={1}>
            {values.map((v, idx) => (
              <Stack key={idx} direction="row" spacing={1} alignItems="center">
                <Typography sx={{ width: 20, fontSize: 12, color: 'kanap.text.tertiary' }}>
                  {idx + 1}.
                </Typography>
                <TextField
                  variant="standard"
                  value={v.label}
                  onChange={(e) => handleValueChange(idx, 'label', e.target.value)}
                  onKeyDown={keepEnterInRow}
                  fullWidth
                  placeholder={t('settings.scoring.dialog.valueLabelPlaceholder')}
                  inputProps={{ 'aria-label': `${t('settings.scoring.dialog.valueLabelPlaceholder')} ${idx + 1}` }}
                />
                <Box sx={{ width: MANDATORY_COLUMN, flexShrink: 0 }}>
                  <Checkbox
                    size="small"
                    checked={v.triggers_mandatory_bypass}
                    onChange={(e) => handleValueChange(idx, 'triggers_mandatory_bypass', e.target.checked)}
                    inputProps={{ 'aria-label': `${t('settings.scoring.dialog.mandatory')} ${idx + 1}` }}
                  />
                </Box>
                <IconButton
                  size="small"
                  onClick={() => handleRemoveValue(idx)}
                  disabled={values.length <= 2}
                  aria-label={`${t('common:buttons.delete')} ${idx + 1}`}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
          </Stack>
        </Box>

        <Box>
          <Button startIcon={<AddIcon />} onClick={handleAddValue} size="small">
            {t('settings.actions.addValue')}
          </Button>
        </Box>
      </Stack>
    </KanapDialog>
  );
}
