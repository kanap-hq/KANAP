import React from 'react';
import { Box, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';

/**
 * A text with the app's tooltip, in place of the browser's own `title`. `cutOnly` shows it only
 * when the ellipsis cuts the text (a picker row); without it the tooltip always says more (a path).
 * `data-own-tooltip` tells a relations table that this cell already has one.
 */
export default function TextTooltip({
  title,
  cutOnly = false,
  sx,
  children,
}: {
  title: string;
  cutOnly?: boolean;
  sx?: SxProps<Theme>;
  children: React.ReactNode;
}) {
  const [cut, setCut] = React.useState(false);
  return (
    <Tooltip title={!cutOnly || cut ? title : ''} describeChild placement="bottom-start">
      <Box
        component="span"
        data-own-tooltip=""
        sx={sx}
        onMouseEnter={cutOnly ? (event: React.MouseEvent<HTMLElement>) => setCut(event.currentTarget.scrollWidth > event.currentTarget.clientWidth) : undefined}
      >
        {children}
      </Box>
    </Tooltip>
  );
}
