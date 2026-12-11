import React from 'react';
import { Box, CircularProgress } from '@mui/material';

/**
 * The label of a button that works for a moment (an export, an import). While `working`, a
 * spinner in the label's colour sits over the label, which keeps its place, invisible: the button
 * keeps its width and nothing beside it moves. The label stays the button's accessible name; the
 * button says `aria-busy`. The spinner centres on the button (MUI buttons are positioned), so an
 * icon of the button hides with the label (`workingIconSx`).
 */
export function WorkingLabel({ working, children }: { working: boolean; children: React.ReactNode }) {
  return (
    <>
      <Box component="span" sx={working ? workingIconSx : undefined}>{children}</Box>
      {working && <CircularProgress size={14} color="inherit" sx={{ position: 'absolute', inset: 0, m: 'auto' }} />}
    </>
  );
}

/** Hides what the spinner covers while it keeps its place. */
export const workingIconSx = { color: 'transparent' } as const;
