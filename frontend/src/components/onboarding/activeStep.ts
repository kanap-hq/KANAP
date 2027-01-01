/**
 * The step whose hint is open in this browser tab. The first steps open a step with its key in the
 * address; the key leaves the address as soon as the person opens a record of the list or comes
 * back to it, and the hint must stay until it is closed. Kept in session storage so that a reload
 * keeps it, in memory when the browser refuses storage.
 *
 * `record`: the record the step opened, named in its hint on every tab of that record (`path`, its
 * address without the tab), and no longer once the person opens another one.
 */
export type ActiveStep = { key: string; record?: { name: string; path: string } };

const STORAGE_KEY = 'kanap.onboarding.activeStep';

let memory: ActiveStep | null = null;

export function readActiveStep(): ActiveStep | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) return memory;
    const parsed = JSON.parse(raw) as Partial<ActiveStep> | null;
    if (!parsed || typeof parsed.key !== 'string') return null;
    const { key, record } = parsed;
    return typeof record?.name === 'string' && typeof record.path === 'string' ? { key, record } : { key };
  } catch {
    return memory;
  }
}

export function writeActiveStep(step: ActiveStep | null): void {
  memory = step;
  try {
    if (step) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(step));
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Memory only.
  }
}
