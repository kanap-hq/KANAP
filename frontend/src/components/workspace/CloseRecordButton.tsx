import { IconButton } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import TextTooltip from './TextTooltip';

/** The cross at the end of a record's actions: back to its list, as the link of the top bar. */
export default function CloseRecordButton({ onClose }: { onClose: () => unknown }) {
  const { t } = useTranslation(['common']);
  const label = t('common:buttons.close');
  return (
    <TextTooltip asChild title={label}>
      <IconButton aria-label={label} size="small" onClick={() => { void onClose(); }}>
        <CloseIcon />
      </IconButton>
    </TextTooltip>
  );
}
