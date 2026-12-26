import React from 'react';
import type { ReviewAction } from './ReviewTable';

const KEYS: Record<string, ReviewAction> = { a: 'accept', c: 'choose', e: 'set_aside' };

/** A field where a letter is typed: the shortcuts stay out of it. A check box is not one. */
function typesText(target: HTMLElement): boolean {
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) return target.type !== 'checkbox';
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.getAttribute('role') === 'combobox';
}

/**
 * The keyboard of a review: the arrows move from row to row, A, C and E answer the current one, Z
 * puts the last decision back. Only while the focus is on the review or nowhere: a dialog, a menu or
 * the assistant beside the page keep their own keys.
 */
export function useReviewKeys({ rootRef, enabled, onMove, onAction, onUndo }: {
  rootRef: React.RefObject<HTMLElement | null>;
  enabled: boolean;
  onMove: (step: 1 | -1) => void;
  onAction: (action: ReviewAction) => void;
  onUndo: () => void;
}) {
  const handler = React.useRef<(event: KeyboardEvent) => void>(() => undefined);
  handler.current = (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const target = event.target as HTMLElement;
    // What holds the review counts as nowhere: the page's scroller takes the focus on arrival.
    const root = rootRef.current;
    if (!root || !(root.contains(target) || target.contains(root))) return;
    if (typesText(target)) return;
    const key = event.key.toLowerCase();
    if (key === 'arrowdown' || key === 'arrowup') {
      event.preventDefault();
      onMove(key === 'arrowdown' ? 1 : -1);
    } else if (key === 'z') {
      event.preventDefault();
      if (!event.repeat) onUndo();
    } else if (KEYS[key]) {
      event.preventDefault();
      if (!event.repeat) onAction(KEYS[key]);
    }
  };
  React.useEffect(() => {
    if (!enabled) return undefined;
    const listener = (event: KeyboardEvent) => handler.current(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [enabled]);
}
