import React from 'react';
import { Box, Tooltip } from '@mui/material';
import { visuallyHiddenSx } from '../../../../components/design/FieldLabel';

export interface BoardTipHandle {
  /** Opens the tooltip on `anchor`: at once from the keyboard (and announced when `announce`), after a delay on hover. */
  show(anchor: HTMLElement, text: string, options?: { immediate?: boolean; announce?: boolean }): void;
  hide(): void;
}

const HOVER_DELAY_MS = 400;

/**
 * The one tooltip of a board zone, anchored to the bar, diamond or cell under the pointer or
 * the keyboard. Only this component renders when it moves: the board does not.
 */
const BoardTip = React.forwardRef<BoardTipHandle, { onClose: () => void }>(function BoardTip({ onClose }, ref) {
  const [tip, setTip] = React.useState<{ anchor: HTMLElement; text: string } | null>(null);
  const [spoken, setSpoken] = React.useState('');
  const timer = React.useRef<number | undefined>(undefined);

  React.useImperativeHandle(ref, () => ({
    show(anchor, text, options) {
      window.clearTimeout(timer.current);
      if (options?.announce) setSpoken(text);
      if (options?.immediate) {
        setTip({ anchor, text });
        return;
      }
      timer.current = window.setTimeout(() => setTip({ anchor, text }), HOVER_DELAY_MS);
    },
    hide() {
      window.clearTimeout(timer.current);
      setTip(null);
    },
  }), []);

  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <>
      {tip && tip.anchor.isConnected && (
        <Tooltip
          open
          onClose={onClose}
          title={tip.text}
          placement="top"
          PopperProps={{ anchorEl: tip.anchor }}
          componentsProps={{ tooltip: { sx: { whiteSpace: 'pre-line' } } }}
        >
          <span style={{ display: 'none' }} />
        </Tooltip>
      )}
      <Box sx={visuallyHiddenSx} aria-live="polite">{spoken}</Box>
    </>
  );
});

export default BoardTip;
