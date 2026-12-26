import React from 'react';
import { Box } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useTranslation } from 'react-i18next';
import type { InventorySummary } from '../../../api/endpoints/inventory';
import { formatCount } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { K } from './inventoryText';

const groupSx = (theme: Theme) => ({
  display: 'flex', alignItems: 'center', gap: 1, width: '100%', p: '9px 12px', border: 0, bgcolor: 'transparent',
  color: theme.palette.kanap.text.primary, font: 'inherit', fontSize: 13, textAlign: 'left', cursor: 'pointer',
  '&:hover, &:focus-visible': { bgcolor: theme.palette.kanap.bg.hover },
});

/** What was set aside, by reason, folded: a list is read when its group opens. People's choices and Kad's come first. */
export default function SetAsideGroups({ reasons, labelOf, open, onOpen, children }: {
  reasons: InventorySummary['set_aside_reasons'];
  /** The words of a reason, on a source that has its own. */
  labelOf?: (reason: string) => string;
  open: string | null;
  onOpen: (reason: string | null) => void;
  /** The rows of the open group. */
  children: React.ReactNode;
}) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const counts = new Map<string, number>();
  [reasons?.servers, reasons?.software].forEach((group) => Object.entries(group ?? {}).forEach(([reason, count]) => (
    counts.set(reason, (counts.get(reason) ?? 0) + count)
  )));
  const rank = (reason: string) => (reason === 'person' || reason === 'ignored' ? 2 : reason === 'kad' ? 1 : 0);
  const groups = Array.from(counts).filter(([reason, count]) => count > 0 || reason === open)
    .sort(([a, m], [b, n]) => rank(b) - rank(a) || n - m || a.localeCompare(b));
  if (groups.length === 0) return <Box sx={{ py: 4, fontSize: 13, textAlign: 'center', color: 'kanap.text.tertiary' }}>{t(`${K}empty.setAside`)}</Box>;
  return (
    <Box sx={{ border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '8px', bgcolor: 'kanap.bg.primary', overflow: 'hidden' }}>
      {groups.map(([reason, count]) => {
        const shown = reason === open;
        return (
          <Box key={reason} sx={{ '& + &': { borderTop: '1px solid', borderColor: 'kanap.border.soft' } }}>
            <Box component="button" type="button" aria-expanded={shown} onClick={() => onOpen(shown ? null : reason)} sx={groupSx}>
              <ExpandMoreIcon aria-hidden sx={{ fontSize: 18, color: 'kanap.text.tertiary', transform: shown ? 'none' : 'rotate(-90deg)' }} />
              <Box component="span" sx={{ flex: 1, fontWeight: 500 }}>{labelOf?.(reason) ?? t(`${K}groups.${reason}`, { defaultValue: t(`${K}groups.other`) })}</Box>
              <Box component="span" sx={{ color: 'kanap.text.secondary', fontVariantNumeric: 'tabular-nums' }}>{formatCount(count, locale)}</Box>
            </Box>
            {shown && <Box sx={{ px: 1.5, pb: 1.5 }}>{children}</Box>}
          </Box>
        );
      })}
    </Box>
  );
}
