/**
 * The height the first-steps line takes under the top bar (`StepHint`), the one source for a page
 * sized to the window: `calc(100vh - 220px - ${STEP_LINE_HEIGHT})`. Zero while no line is shown.
 * A page that measures its room in script listens with `subscribeStepLineHeight`.
 */
const STEP_LINE_HEIGHT_VAR = '--kanap-step-line-height';

export const STEP_LINE_HEIGHT = `var(${STEP_LINE_HEIGHT_VAR}, 0px)`;

let current = 0;
const listeners = new Set<() => void>();

/** Written by the line only, after layout. Rounded up, so a page never overflows by a fraction. */
export function publishStepLineHeight(px: number): void {
  const next = px > 0 ? Math.ceil(px) : 0;
  if (next === current) return;
  current = next;
  const { style } = document.documentElement;
  if (next > 0) style.setProperty(STEP_LINE_HEIGHT_VAR, `${next}px`);
  else style.removeProperty(STEP_LINE_HEIGHT_VAR);
  listeners.forEach((listener) => listener());
}

/** Called each time the line appears, changes height or goes. Returns the unsubscribe. */
export function subscribeStepLineHeight(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
