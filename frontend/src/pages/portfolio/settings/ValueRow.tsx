import type { ReactNode } from 'react';
import { Box, IconButton, Stack, Switch, Tooltip, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import { useTranslation } from 'react-i18next';

/**
 * A value of a list of the portfolio settings (source, stream, task type, team, contract type):
 * its switch, its name and description, what it counts, then Edit and Delete, each named after
 * the value. A reader sees the switch disabled and no button. Without `onDelete`, no Delete (a
 * built-in contract type, marked by `builtIn`). `trailing` closes the row, after the buttons, so
 * that it lines up from row to row (a contract type's daily cost).
 */
export function ValueRow({
  label,
  description,
  meta,
  builtIn = false,
  active,
  canEdit,
  onToggle,
  onEdit,
  onDelete,
  trailing,
}: {
  label: string;
  description?: string | null;
  meta?: ReactNode;
  builtIn?: boolean;
  active: boolean;
  canEdit: boolean;
  /** The switch turned over: the tab shows the value chosen and saves it (`useSettingSwitches`). */
  onToggle: () => void;
  onEdit: () => void;
  onDelete?: () => void;
  trailing?: ReactNode;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1}
      sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1, opacity: active ? 1 : 0.6 }}
    >
      <Switch
        checked={active}
        onChange={onToggle}
        size="small"
        disabled={!canEdit}
        inputProps={{ 'aria-label': t('settings.labels.offer', { name: label }) }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography>{label}</Typography>
        {description && (
          <Typography variant="caption" color="text.secondary">{description}</Typography>
        )}
      </Box>
      {meta !== undefined && (
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8125rem' }}>{meta}</Typography>
      )}
      {builtIn && (
        <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{t('settings.labels.system')}</Typography>
      )}
      {canEdit && (
        <>
          <Tooltip title={t('common:buttons.edit')}>
            <IconButton size="small" aria-label={`${t('common:buttons.edit')} ${label}`} onClick={onEdit}>
              <EditIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          {onDelete && (
            <Tooltip title={t('common:buttons.delete')}>
              <IconButton size="small" color="error" aria-label={`${t('common:buttons.delete')} ${label}`} onClick={onDelete}>
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </>
      )}
      {trailing}
    </Stack>
  );
}
