import React from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { K } from './inventoryText';

/** In place of a list with no row: why, and the one thing to do next. */
export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Box sx={{ py: 5, px: 2, textAlign: 'center', border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '8px', bgcolor: 'kanap.bg.primary' }}>
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{children}</Typography>
      {action && <Box sx={{ mt: 1.5 }}>{action}</Box>}
    </Box>
  );
}

export function KeysLegend() {
  const { t } = useTranslation('it');
  const key = (name: string) => (
    <Box component="kbd" sx={{ px: 0.5, border: '1px solid', borderColor: 'kanap.border.strong', borderRadius: '4px', fontFamily: MONO_FONT_FAMILY, fontSize: 11 }}>{name}</Box>
  );
  return (
    <Box aria-label={t(`${K}keys.label`)} role="note" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25, fontSize: 12, color: 'kanap.text.tertiary' }}>
      <span>{key('↑')} {key('↓')} {t(`${K}keys.move`)}</span>
      <span>{key('A')} {t(`${K}keys.accept`)}</span>
      <span>{key('C')} {t(`${K}keys.choose`)}</span>
      <span>{key('E')} {t(`${K}keys.setAside`)}</span>
      <span>{key('Z')} {t(`${K}keys.undo`)}</span>
    </Box>
  );
}

/** The line above a list. With a selection, its gestures follow the rows (16 px: the page's own margin). */
export const toolbarSx = (withSelection: boolean) => ({
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, minHeight: 46,
  ...(withSelection ? { position: 'sticky', top: -16, zIndex: 2, bgcolor: 'background.default' } : {}),
}) as const;
