import { IconButton } from '@mui/material';
import MailOutline from '@mui/icons-material/MailOutline';
import { useTranslation } from 'react-i18next';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { editor, type Messages } from './flow';

/** Marks an exchange that sends messages: their names on hover, their mapping on click. */
export default function MessageMark({ messages, onOpen }: { messages: Messages['items']; onOpen: (messageId: string) => void }) {
  const { t } = useTranslation('it');
  if (!messages.length) return null;
  const names = messages.map((m) => m.name);
  return (
    <TextTooltip asChild title={names.join('\n')}>
      <IconButton size="small" aria-label={t(editor + 'messages') + ' · ' + names.join(', ')} onClick={() => onOpen(messages[0].id)}>
        <MailOutline sx={{ fontSize: 16 }} />
      </IconButton>
    </TextTooltip>
  );
}
