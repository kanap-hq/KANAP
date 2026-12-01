import { act, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * Goes through the titles of a real AG Grid with the keyboard: into the grid by its tab guard as Tab from
 * the page does, then from each title (where a click puts it) three times forwards and three times
 * backwards. Returns what broke on the way (an error thrown in a key handler, or one written in the
 * console) and how many titles were reached.
 */
export function walkGridHeader(container: HTMLElement): { errors: string[]; reached: number } {
  const errors: string[] = [];
  const onError = (event: ErrorEvent) => { errors.push(String(event.error?.message ?? event.message)); event.preventDefault(); };
  window.addEventListener('error', onError);
  const consoleError = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')); });
  try {
    const titles = [...container.querySelectorAll<HTMLElement>('.ag-header-cell, .ag-header-group-cell')];
    const reached = new Set<Element>();
    const press = (shiftKey: boolean) => {
      fireEvent.keyDown(document.activeElement!, { key: 'Tab', code: 'Tab', shiftKey });
      if (titles.includes(document.activeElement as HTMLElement)) reached.add(document.activeElement!);
    };
    act(() => container.querySelector<HTMLElement>('.ag-tab-guard-top')!.focus());
    for (let i = 0; i < 3; i += 1) act(() => press(false));
    for (const start of titles) {
      act(() => { fireEvent.mouseDown(start); start.focus(); });
      reached.add(start);
      for (let i = 0; i < 3; i += 1) act(() => press(false));
      act(() => { fireEvent.mouseDown(start); start.focus(); });
      for (let i = 0; i < 3; i += 1) act(() => press(true));
    }
    return { errors, reached: reached.size };
  } finally {
    window.removeEventListener('error', onError);
    consoleError.mockRestore();
  }
}
