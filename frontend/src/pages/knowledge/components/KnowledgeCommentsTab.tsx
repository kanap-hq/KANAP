import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { longFormSurfaceFieldSx } from '../../../theme/formSx';

type Props = {
  activities: any[];
  /** The person may comment, writing the document or not. */
  canComment: boolean;
  /** The comment being typed, kept by the page. */
  text: string;
  onTextChange: (text: string) => void;
  onPost: () => void;
  posting: boolean;
};

/** The comments of a document and what happened to it. */
export default function KnowledgeCommentsTab({ activities, canComment, text, onTextChange, onPost, posting }: Props) {
  const { t } = useTranslation(['knowledge']);
  const locale = useLocale();
  return (
    <Stack spacing={2.5} sx={{ pt: 1 }}>
      {canComment && (
        <Stack spacing={1} alignItems="flex-end">
          <TextField
            multiline
            minRows={2}
            variant="standard"
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            fullWidth
            placeholder={t('sidebar.comments.fields.addComment')}
            inputProps={{ 'aria-label': t('sidebar.comments.fields.addComment') }}
            sx={[longFormSurfaceFieldSx, { '& .MuiInputBase-root': { minHeight: 0 } }]}
          />
          <Button size="small" variant="action" onClick={onPost} disabled={!text.trim() || posting}>
            {t('sidebar.comments.actions.post')}
          </Button>
        </Stack>
      )}
      {activities.map((activity) => (
        <Box key={activity.id}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            {activity.author_name || t('shared.unknown')} - {activity.type}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {formatShortDateTime(activity.created_at, locale)}
          </Typography>
          {!!activity.content && (
            <Typography variant="body2" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>{activity.content}</Typography>
          )}
        </Box>
      ))}
      {activities.length === 0 && (
        <Typography variant="body2" sx={{ color: 'kanap.text.tertiary' }}>{t('sidebar.comments.empty')}</Typography>
      )}
    </Stack>
  );
}
