import { useEffect, useState } from 'react';
import { Autocomplete, Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../components/design';
import api from '../../../api';
import { getApiErrorMessage, isDuplicateError } from '../../../utils/apiErrorMessage';
import { keepEnterInRow } from './CriterionEditDialog';
import type { Skill } from './types';

/** Create or edit a skill: its category, picked or typed, and its name. */
export function SkillEditDialog({
  open,
  skill,
  existingCategories,
  onClose,
  onSave,
}: {
  open: boolean;
  skill: Skill | null;
  existingCategories: string[];
  onClose: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const [category, setCategory] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (skill) {
      setCategory(skill.category);
      setName(skill.name);
    } else {
      setCategory('');
      setName('');
    }
    setError(null);
  }, [skill, open]);

  const handleSave = async () => {
    setError(null);
    setSaving(true);

    try {
      if (skill) {
        await api.patch(`/portfolio/skills/${skill.id}`, { category, name });
      } else {
        await api.post('/portfolio/skills', { category, name });
      }
      onSave();
    } catch (e: any) {
      setError(isDuplicateError(e)
        ? t('settings.skills.messages.duplicateName')
        : getApiErrorMessage(e, t, t('settings.messages.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KanapDialog
      open={open}
      title={skill ? t('settings.skills.dialog.editTitle') : t('settings.skills.dialog.createTitle')}
      onClose={onClose}
      onSave={handleSave}
      saveDisabled={!category.trim() || !name.trim()}
      saveLoading={saving}
    >
      <Stack spacing={1.5}>
        <PropertyRow label={t('settings.skills.dialog.category')} required>
          <Autocomplete
            freeSolo
            options={existingCategories}
            value={category}
            onChange={(_, v) => { setError(null); setCategory(v || ''); }}
            onInputChange={(_, v) => { setError(null); setCategory(v); }}
            // Enter picks the option highlighted, or keeps the category typed: it never saves.
            onKeyDown={keepEnterInRow}
            renderInput={(params) => (
              <TextField
                {...params}
                variant="standard"
                placeholder={t('settings.skills.dialog.categoryPlaceholder')}
                inputProps={{ ...params.inputProps, 'aria-label': t('settings.skills.dialog.category') }}
              />
            )}
          />
        </PropertyRow>

        <PropertyRow label={t('settings.skills.dialog.name')} required>
          <TextField
            variant="standard"
            value={name}
            onChange={(e) => { setError(null); setName(e.target.value); }}
            error={!!error}
            helperText={error ?? undefined}
            inputProps={{ 'aria-label': t('settings.skills.dialog.name') }}
            fullWidth
          />
        </PropertyRow>
      </Stack>
    </KanapDialog>
  );
}
