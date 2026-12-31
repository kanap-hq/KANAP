import { act } from '@testing-library/react';

/** The person reloads or closes the tab: true when the page makes the browser ask first. */
export function reloadAsks(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  act(() => { window.dispatchEvent(event); });
  return event.defaultPrevented;
}
