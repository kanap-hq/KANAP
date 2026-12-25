import React from 'react';
import { Box, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';

type TextTooltipProps = { title?: string | null } & (
  | { asChild: true; children: React.ReactElement<{ disabled?: boolean; fullWidth?: boolean }> }
  | { asChild?: false; children: React.ReactNode; cutOnly?: boolean; sx?: SxProps<Theme> }
);

/**
 * Keep the trigger's accessible name and its place in a flex row or table. MUI's describeChild
 * installs a browser title for strings, so pass the description as a node. A disabled button
 * cannot receive pointer events itself. Keep its wrapper when enabled so the button stays mounted. RelationsTable leaves marked content alone.
 */
export default function TextTooltip(props: TextTooltipProps) {
  const [cut, setCut] = React.useState(false);
  const cutOnly = !props.asChild && props.cutOnly;
  const title = cutOnly && !cut ? null : props.title;
  const trigger = props.asChild ? props.children : (
    <Box
      component="span"
      sx={props.sx}
      onMouseEnter={cutOnly ? (event) => {
        // A field cuts its text itself: its box is as wide as its place.
        const text = event.currentTarget.querySelector('input') ?? event.currentTarget;
        setCut(text.scrollWidth > text.clientWidth);
      } : undefined}
    >
      {props.children}
    </Box>
  );

  return (
    <Tooltip
      title={title ? <span style={{ whiteSpace: 'pre-line' }}>{title}</span> : null}
      describeChild
      placement="bottom-start"
      aria-description={title || undefined}
      data-own-tooltip={props.title ? '' : undefined}
    >
      {props.asChild && 'disabled' in props.children.props
        ? <span style={{ display: props.children.props.fullWidth ? 'flex' : 'inline-flex' }}>{trigger}</span>
        : trigger}
    </Tooltip>
  );
}
