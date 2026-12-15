import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InterfaceInstanceChangePreview, InterfaceInstanceCommand } from '../../api/endpoints/interfaceChanges';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

const api = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }));
vi.mock('../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/endpoints/interfaceChanges')>()),
  previewInterfaceChange: api.preview,
  applyInterfaceChange: api.apply,
}));

import { useInterfaceChange } from './useInterfaceChange';

const COMMAND: InterfaceInstanceCommand = { operation: 'delete_instance', interface_instance_id: 'inst-1' };
const OTHER: InterfaceInstanceCommand = { operation: 'delete_instance', interface_instance_id: 'inst-2' };
const blocker = (code: string) => ({ code, message: `${code} message`, params: {} });
const preview = (fingerprint: string, extra: Partial<InterfaceInstanceChangePreview> = {}): InterfaceInstanceChangePreview => ({
  command: COMMAND, creates: [], removes: [{ table: 'interface_instances', id: 'inst-1' }], usages: [], signals: [],
  gaps: { created: [], changed: [], removed: [] }, blockers: [], requires_confirmation: true, fingerprint, ...extra,
});
const refusal = (status: number, data: Record<string, unknown>) => ({ response: { status, data } });
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function setup() {
  const onApplied = vi.fn();
  const hook = renderHook(() => useInterfaceChange<InterfaceInstanceCommand>(onApplied));
  return { ...hook, onApplied };
}
type Hook = ReturnType<typeof setup>;

async function previewShown(hook: Hook, shown: InterfaceInstanceChangePreview) {
  api.preview.mockResolvedValueOnce(shown);
  act(() => hook.result.current.requestPreview(COMMAND));
  await waitFor(() => expect(hook.result.current.preview).toEqual(shown));
}

describe('useInterfaceChange', () => {
  afterEach(() => { api.preview.mockReset(); api.apply.mockReset(); });

  it('asks for the preview and shows it, writing nothing', async () => {
    const hook = setup();
    api.preview.mockReturnValueOnce(new Promise(() => undefined));
    act(() => hook.result.current.requestPreview(COMMAND));
    expect(hook.result.current).toMatchObject({ open: true, loading: true, preview: null });
    await previewShown(hook, preview('fp-1'));
    expect(hook.result.current).toMatchObject({ open: true, loading: false, changed: false, blockers: [] });
    expect(api.apply).not.toHaveBeenCalled();
  });

  it('shows only the last preview asked for, whatever order the answers come in', async () => {
    const hook = setup();
    const first = deferred<InterfaceInstanceChangePreview>();
    const second = deferred<InterfaceInstanceChangePreview>();
    api.preview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    act(() => hook.result.current.requestPreview(COMMAND));
    act(() => hook.result.current.requestPreview(OTHER));
    await act(async () => second.resolve(preview('fp-2')));
    await act(async () => first.resolve(preview('fp-1')));
    expect(hook.result.current.preview?.fingerprint).toBe('fp-2');
  });

  it('sends a preview refused as a concurrent write once more', async () => {
    const hook = setup();
    api.preview.mockRejectedValueOnce(refusal(409, { code: 'retry' }));
    await previewShown(hook, preview('fp-1'));
    expect(api.preview).toHaveBeenCalledTimes(2);
  });

  it('confirms with the fingerprint of the preview shown, and keeps it while the window closes', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockResolvedValueOnce(null);
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledWith(COMMAND, 'fp-1');
    expect(hook.onApplied).toHaveBeenCalledWith(null);
    expect(hook.result.current).toMatchObject({ open: false, preview: { fingerprint: 'fp-1' } });
  });

  it('writes at once a change that needs no confirmation', async () => {
    const hook = setup();
    api.apply.mockResolvedValueOnce(null);
    await act(() => hook.result.current.apply(COMMAND));
    expect(api.apply).toHaveBeenCalledWith(COMMAND, undefined);
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
    expect(hook.result.current.open).toBe(false);
  });

  it('opens on the preview a direct write needs confirmed, with no banner, then sends its fingerprint', async () => {
    const hook = setup();
    api.apply.mockRejectedValueOnce(refusal(409, { code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', preview: preview('fp-2') }));
    await act(() => hook.result.current.apply(COMMAND));
    expect(hook.result.current).toMatchObject({ open: true, changed: false, preview: { fingerprint: 'fp-2' } });
    api.apply.mockResolvedValueOnce(null);
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenLastCalledWith(COMMAND, 'fp-2');
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('replaces a preview that changed with a banner, then confirms the new one', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValueOnce(refusal(409, { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: preview('fp-3') }));
    await act(() => hook.result.current.confirm());
    expect(hook.result.current).toMatchObject({ open: true, changed: true, applying: false, preview: { fingerprint: 'fp-3' } });
    api.apply.mockResolvedValueOnce(null);
    await act(() => hook.result.current.confirm());
    expect(api.apply.mock.calls.map((call) => call[1])).toEqual(['fp-1', 'fp-3']);
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('sends a concurrent write once more, then succeeds', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValueOnce(refusal(409, { code: 'retry' })).mockResolvedValueOnce(null);
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledTimes(2);
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('gives the refusal after a second concurrent write', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValue(refusal(409, { code: 'retry', message: 'Changed meanwhile.' }));
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledTimes(2);
    expect(api.preview).toHaveBeenCalledTimes(1);
    expect(hook.result.current).toMatchObject({ open: true, applying: false, error: 'Changed meanwhile.' });
    expect(hook.onApplied).not.toHaveBeenCalled();
  });

  it('shows the blockers of a refused write, then those of the preview read again', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    const fresh = deferred<InterfaceInstanceChangePreview>();
    api.preview.mockReturnValueOnce(fresh.promise);
    api.apply.mockRejectedValueOnce(refusal(400, { ...blocker('B1'), blockers: [blocker('B1')] }));
    await act(() => hook.result.current.confirm());
    expect(hook.result.current).toMatchObject({ open: true, loading: true, blockers: [blocker('B1')], error: null });
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledTimes(1);
    await act(async () => fresh.resolve(preview('fp-4', { blockers: [blocker('B2')] })));
    expect(hook.result.current).toMatchObject({ loading: false, blockers: [blocker('B2')], preview: { fingerprint: 'fp-4' } });
  });

  it('stays on the refusal when the preview read again fails', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.preview.mockRejectedValueOnce(refusal(500, {}));
    api.apply.mockRejectedValueOnce(refusal(400, { ...blocker('B1'), blockers: [blocker('B1')] }));
    await act(() => hook.result.current.confirm());
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    expect(hook.result.current).toMatchObject({ blockers: [blocker('B1')], error: null, preview: { fingerprint: 'fp-1' } });
  });

  it('keeps the error of a 409 without preview and reads the preview again', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.preview.mockResolvedValueOnce(preview('fp-5', { blockers: [blocker('deployment_environment_taken')] }));
    api.apply.mockRejectedValueOnce(refusal(409, { code: 'deployment_environment_taken', message: 'Taken.' }));
    await act(() => hook.result.current.confirm());
    await waitFor(() => expect(hook.result.current.preview?.fingerprint).toBe('fp-5'));
    expect(hook.result.current).toMatchObject({ error: 'Taken.', blockers: [blocker('deployment_environment_taken')] });
  });

  it('confirms nothing on a preview with blockers', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1', { blockers: [blocker('X')] }));
    await act(() => hook.result.current.confirm());
    expect(api.apply).not.toHaveBeenCalled();
  });

  it('reads any other refusal through the shared fallback', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValueOnce(refusal(403, { message: 'You may not change this interface.' }));
    await act(() => hook.result.current.confirm());
    expect(hook.result.current).toMatchObject({ open: true, applying: false, blockers: [], error: 'You may not change this interface.' });
    expect(api.preview).toHaveBeenCalledTimes(1);
  });

  it('sends one write for two confirmations in the same tick', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockResolvedValue(null);
    await act(async () => {
      const { confirm } = hook.result.current;
      await Promise.all([confirm(), confirm()]);
    });
    expect(api.apply).toHaveBeenCalledTimes(1);
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('never drops a write: a close or a new preview meanwhile does nothing', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    const answer = deferred<null>();
    api.apply.mockReturnValueOnce(answer.promise);
    act(() => { void hook.result.current.confirm(); });
    act(() => hook.result.current.close());
    act(() => hook.result.current.requestPreview(OTHER));
    expect(hook.result.current).toMatchObject({ open: true, applying: true });
    expect(api.preview).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve(null));
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('follows a write to its end after an unmount', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    const answer = deferred<null>();
    api.apply.mockReturnValueOnce(answer.promise);
    act(() => { void hook.result.current.confirm(); });
    hook.unmount();
    await act(async () => answer.resolve(null));
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('drops a preview loading on an unmount or a close', async () => {
    const hook = setup();
    const first = deferred<InterfaceInstanceChangePreview>();
    api.preview.mockReturnValueOnce(first.promise);
    act(() => hook.result.current.requestPreview(COMMAND));
    act(() => hook.result.current.close());
    await act(async () => first.resolve(preview('fp-1')));
    expect(hook.result.current).toMatchObject({ open: false, preview: null, loading: false });
    api.preview.mockReturnValueOnce(new Promise(() => undefined));
    act(() => hook.result.current.requestPreview(COMMAND));
    const { signal } = api.preview.mock.calls[1][1] as { signal: AbortSignal };
    hook.unmount();
    expect(signal.aborted).toBe(true);
  });
});
