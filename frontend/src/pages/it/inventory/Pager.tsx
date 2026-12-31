import { Box, IconButton } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useTranslation } from 'react-i18next';
import { K } from './inventoryText';

const iconButtonSx = { width: 28, height: 26, borderRadius: '6px', color: 'kanap.text.secondary', '& svg': { fontSize: 17 } } as const;

/** The two arrows of a list read page by page, and where the page stands. Nothing on a single page. */
export function Pager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (page: number) => void }) {
  const { t } = useTranslation('it');
  if (total <= limit) return null;
  const last = Math.ceil(total / limit);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, fontSize: 12, fontWeight: 400, color: 'kanap.text.tertiary' }}>
      <span>{t(`${K}pager.range`, { from: (page - 1) * limit + 1, to: Math.min(page * limit, total), total })}</span>
      <IconButton size="small" aria-label={t(`${K}pager.previous`)} disabled={page <= 1} onClick={() => onPage(page - 1)} sx={iconButtonSx}>
        <ChevronLeftIcon />
      </IconButton>
      <IconButton size="small" aria-label={t(`${K}pager.next`)} disabled={page >= last} onClick={() => onPage(page + 1)} sx={iconButtonSx}>
        <ChevronRightIcon />
      </IconButton>
    </Box>
  );
}
