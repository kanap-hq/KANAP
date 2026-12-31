import type React from 'react';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import { Box, CircularProgress, IconButton } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryKad } from '../../../api/endpoints/inventory';
import { K } from './inventoryText';

/** In place of the questions: Kad is at work, then what he did, until the person closes it. */
export default function KadProgress({ kad, done, suggested, action, onClose }: { kad: InventoryKad; /** What still waits for a yes on this source: his pass covers them all. */ suggested: number; /** While he works. */ action?: React.ReactNode; /** The pass that ended while the page was open. */ done: InventoryKad['last']; onClose: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const running = kad.state === 'running';
  if (!running && !done) return null;
  const counts = done ? [
    done.settled > 0 && t(`${K}kad.done.settled`, { count: done.settled }),
    suggested > 0 && t(`${K}kad.done.suggested`, { count: suggested }),
  ].filter(Boolean) : [];
  const nothing = done?.settled === 0 && done.suggested === 0;
  return (
    <Box
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.25, mb: 1, px: 1.5, minHeight: 40, fontSize: 13, color: 'kanap.text.primary',
        border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '8px', bgcolor: 'kanap.bg.primary',
      }}
    >
      {running ? <CircularProgress size={16} aria-hidden /> : <CheckIcon aria-hidden sx={{ fontSize: 18, color: 'success.main' }} />}
      <Box role="status" sx={{ flex: 1, py: 1 }}>
        {running ? (
          <>
            <span>{kad.remaining > 0 ? t(`${K}kad.remaining`, { count: kad.remaining }) : t(`${K}kad.running`)}</span>
            <Box component="span" sx={{ ml: 1, color: 'kanap.text.secondary' }}>{t(`${K}kad.keepWorking`)}</Box>
          </>
        ) : [t(`${K}kad.done.title`), ...(counts.length > 0 || !nothing ? counts : [t(`${K}kad.done.nothing`)])].join(' · ')}
      </Box>
      {running && action}
      {!running && <IconButton size="small" aria-label={t('common:buttons.close')} onClick={onClose}><CloseIcon sx={{ fontSize: 16 }} /></IconButton>}
    </Box>
  );
}
