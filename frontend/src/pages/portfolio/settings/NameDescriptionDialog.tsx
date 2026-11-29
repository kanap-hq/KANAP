import { useEffect, useState } from 'react';
import { Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../components/design';
import { isDuplicateError } from '../../../utils/apiErrorMessage';
import { SaveRefusal, saveRefusal } from './dialogErrors';

export type NameDescriptionDialogProps = {
  open: boolean;
  title: string;
  /** The values the dialog opens with: empty for a creation. */
  initialName?: string;
  initialDescription?: string | null;
  /** Without it, the dialog has the name alone (contract types). */
  withDescription?: boolean;
  /** A line under the name while it is typed (a shipped name shown in each user's language), or nothing. */
  nameHint?: (name: string) => string | undefined;
  /** The sentence under the name when the list already holds it. */
  duplicateMessage: string;
  /** Writes the value; the dialog says a refusal. The description is sent only `withDescription`. */
  save: (name: string, description: string) => Promise<unknown>;
  onClose: () => void;
  onSaved: () => void;
};

/**
 * Create or edit a value of a portfolio settings list that has a name and an optional description
 * (sources, categories, streams, task types, teams; contract types have the name alone). Enter
 * saves from the name, never from the description; Escape cancels. A taken name is said under the
 * name, any other refusal in the footer.
 */
export function NameDescriptionDialog({
  open,
  title,
  initialName = '',
  initialDescription = null,
  withDescription = true,
  nameHint,
  duplicateMessage,
  save,
  onClose,
  onSaved,
}: NameDescriptionDialogProps) {
  const { t } = useTranslation(['portfolio', 'common']);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [nameTaken, setNameTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(initialName);
    setDescription(initialDescription ?? '');
    setNameTaken(false);
    setError(null);
  }, [open, initialName, initialDescription]);

  const handleSave = async () => {
    setNameTaken(false);
    setError(null);
    setSaving(true);
    try {
      await save(name, description);
      onSaved();
    } catch (e: unknown) {
      if (isDuplicateError(e)) setNameTaken(true);
      else setError(saveRefusal(e, t, t('settings.messages.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const hint = nameTaken ? duplicateMessage : nameHint?.(name);

  return (
    <KanapDialog
      open={open}
      title={title}
      onClose={onClose}
      onSave={handleSave}
      saveDisabled={!name.trim()}
      saveLoading={saving}
      footerLeft={<SaveRefusal message={error} />}
    >
      <Stack spacing={1.5}>
        <PropertyRow label={t('settings.fields.name')} required>
          <TextField
            variant="standard"
            value={name}
            onChange={(e) => { setNameTaken(false); setName(e.target.value); }}
            error={nameTaken}
            helperText={hint}
            inputProps={{ 'aria-label': t('settings.fields.name') }}
            fullWidth
          />
        </PropertyRow>
        {withDescription && (
          <PropertyRow label={t('settings.fields.description')}>
            <TextField
              variant="standard"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              inputProps={{ 'aria-label': t('settings.fields.description') }}
              fullWidth
              multiline
              minRows={2}
            />
          </PropertyRow>
        )}
      </Stack>
    </KanapDialog>
  );
}
