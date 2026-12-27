import React from 'react';
import { usePageTitle } from '../tenant/workspaceTitle';
import { Box, Typography, Stack } from '@mui/material';

/**
 * Title row of a list, report or administration page. No breadcrumb: the left
 * navigation already leads back to the section.
 */
export default function PageHeader({
  title,
  titleContent,
  actions,
}: {
  title: string;
  /** Replaces the title typography when the page needs an inline editor. */
  titleContent?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  usePageTitle(title);
  return (
    <Stack spacing={1} sx={{ mb: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0, maxWidth: '100%', flex: '1 1 auto' }}>
          {titleContent ?? <Typography variant="h5">{title}</Typography>}
        </Stack>
        {/* Too many actions for a phone go to a second line; the page never slides sideways. */}
        <Box sx={{ display: 'contents', '& > .MuiStack-root': { flexWrap: 'wrap', gap: 1, maxWidth: '100%', '& > :not(style) ~ :not(style)': { ml: 0 } } }}>{actions}</Box>
      </Stack>
    </Stack>
  );
}
