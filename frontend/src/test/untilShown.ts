import { act } from '@testing-library/react';

/**
 * Polls like waitFor, with a short failure message (a failed DOM matcher prints the whole page).
 * The default deadline is long because a busy machine can take more than a second to draw, and the
 * poll stops the moment the check passes.
 */
export async function until(check: () => void, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    try { check(); return; } catch (error) {
      if (Date.now() > end) throw error;
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)); });
    }
  }
}