import React from 'react';
import { createTextMeasurer, type TextMeasurer } from '../../../reports/reportValueWidth';

/**
 * Widths of the phase and milestone tables of a project's Timeline tab. Every column but the name
 * (and the milestone's phase) has a fixed width holding its content in the four languages, measured
 * in Chromium at 150 %: a whole date ("30 Sept. 2026", 88px at 13px) with the field's padding, border
 * and calendar button; the longest status ("Abgeschlossen", 94px) with its dot and the select's arrow;
 * the header "Meilenstein"; the action buttons.
 *
 * The name takes the width of the longest name of its table, never under 240px, and no more: the
 * free width stays empty on the right. When the frame is too narrow the name gives way first, down
 * to 240px, then the milestone's phase (cut with an ellipsis), then the frame scrolls sideways.
 */
export const NAME_MIN_WIDTH = 240;
export const PHASE_COLUMNS = { index: 38, expand: 52, start: 121, end: 121, status: 144, milestone: 70, actions: 52 } as const;
/** The milestone table: its status has no dot; one action. */
export const MILESTONE_COLUMNS = { targetDate: 130, status: 136, actions: 40 } as const;

/**
 * What a name cell adds to its text: the cell's padding (2px a side in the phase table, 4px in the
 * milestone table), the field's border (1px a side) and padding (4px a side in the phase table, as
 * its date fields; 6px in the milestone table), and 1px for the caret.
 */
export const PHASE_NAME_FIELD_PADDING = 4;
export const PHASE_NAME_CHROME = 2 * 2 + 2 * (1 + PHASE_NAME_FIELD_PADDING) + 1;
export const MILESTONE_NAME_CHROME = 2 * 4 + 2 * (1 + 6) + 1;
/** A phase's anomaly icon at the end of its name: 4px of margin and the 18px icon. */
export const ANOMALY_ICON_WIDTH = 4 + 18;
/** The milestone's phase is plain text in a cell with 4px of padding a side. */
export const PHASE_TEXT_CHROME = 2 * 4;

/** The sum of a table's fixed columns. */
export const fixedWidth = (columns: Record<string, number>) => Object.values(columns).reduce((sum, width) => sum + width, 0);

export type FittedColumns = { name: number; phase: number | null; width: number };

/**
 * Fits the name (and the milestone's phase) into the frame. `name` and `phase` are the widths their
 * longest content needs; `frame` the frame's width, 0 while it is not measured (nothing gives way).
 */
export function fitNameColumns({ fixed, name, phase = null, phaseMin = 0, frame }: {
  fixed: number;
  name: number;
  phase?: number | null;
  phaseMin?: number;
  frame: number;
}): FittedColumns {
  const wanted = Math.ceil(Math.max(NAME_MIN_WIDTH, name));
  const wantedPhase = phase == null ? null : Math.ceil(Math.max(phaseMin, phase));
  const room = frame > 0 ? frame : Number.POSITIVE_INFINITY;
  const nameWidth = Math.max(NAME_MIN_WIDTH, Math.min(wanted, Math.floor(room - fixed - (wantedPhase ?? 0))));
  const phaseWidth = wantedPhase == null
    ? null
    : Math.max(Math.ceil(phaseMin), Math.min(wantedPhase, Math.floor(room - fixed - nameWidth)));
  return { name: nameWidth, phase: phaseWidth, width: fixed + nameWidth + (phaseWidth ?? 0) };
}

const measurers = new Map<string, TextMeasurer>();

/**
 * The page's measurer of a font (`400 13px Inter`), made once. A text field shows tabular figures:
 * it counts each digit as wide as a zero.
 */
export function textMeasurer(font: string, fontSize: number): TextMeasurer {
  let measure = measurers.get(font);
  if (!measure) {
    measure = createTextMeasurer(font, fontSize);
    measurers.set(font, measure);
  }
  return measure;
}

/** Changes once the page's fonts have loaded, so that texts measured before are measured again. */
export function useFontsLoaded(): number {
  const [loaded, setLoaded] = React.useState(0);
  React.useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts) return undefined;
    let active = true;
    const bump = () => { if (active) setLoaded((count) => count + 1); };
    fonts.ready.then(bump).catch(() => undefined);
    fonts.addEventListener?.('loadingdone', bump);
    return () => {
      active = false;
      fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);
  return loaded;
}

/**
 * The inner width of an element, followed as the page resizes; 0 until it is measured. Returns the
 * ref to put on the element (a callback: the element may appear after the first render).
 */
export function useElementWidth(): [(node: HTMLElement | null) => void, number] {
  const [node, setNode] = React.useState<HTMLElement | null>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    if (!node) {
      setWidth(0);
      return undefined;
    }
    setWidth(node.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, width];
}
