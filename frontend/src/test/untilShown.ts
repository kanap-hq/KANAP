import { act } from '@testing-library/react';

/**
 * Polls like waitFor, with a short failure message (a failed DOM matcher prints the whole page).
 * The default deadline covers the drawing time of a busy machine while staying under the five-second
 * timeout of a test, so a check that fails shows its own message.
 */
export async function until(check: () => void, ms = 4_000) {
  const end = Date.now() + ms;
  for (;;) {
    try { check(); return; } catch (error) {
      if (Date.now() > end) throw error;
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)); });
    }
  }
}