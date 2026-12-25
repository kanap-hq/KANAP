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

// The server writes a decision and its note in one text, in English.
const REVIEW_NOTE = /^(Changes requested by|Approved as) [^:]+:\s*([\s\S]+)$/;

/** What people wrote: the comments, and the notes of the review decisions. The rest is in the History tab. */
function commentsOf(activities: any[]) {
  return activities.flatMap((activity) => {
    const content = String(activity.content || '').trim();
    if (activity.type === 'comment') return [{ ...activity, content, decision: null }];
    const note = activity.type === 'decision' ? REVIEW_NOTE.exec(content) : null;
    return note ? [{ ...activity, content: note[2], decision: note[1] === 'Approved as' ? 'approved' : 'changesRequested' }] : [];
  });
}

/** The comments of a document. */
export default function KnowledgeCommentsTab({ activities, canComment, text, onTextChange, onPost, posting }: Props) {
  const { t } = useTranslation(['knowledge']);
  const locale = useLocale();
  const comments = commentsOf(activities);
  return (
    <Stack spacing={2.5} sx={{ pt: 1 }}>
      {canComment && (
        <Stack spacing={1} alignItems="flex-end" sx={{ maxWidth: 900 }}>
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
      {comments.map((comment) => (
        <Box key={comment.id}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            {comment.author_name || t('shared.unknown')}
            {comment.decision && ` • ${t(`sidebar.workflow.values.${comment.decision}`)}`}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {formatShortDateTime(comment.created_at, locale)}
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>{comment.content}</Typography>
        </Box>
      ))}
      {comments.length === 0 && (
        <Typography variant="body2" sx={{ color: 'kanap.text.tertiary' }}>{t('sidebar.comments.empty')}</Typography>
      )}
    </Stack>
  );
}
